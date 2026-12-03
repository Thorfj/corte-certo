-- ============================================================
-- Cobrança do setup com recorrência no cartão
-- Cada cliente novo ganha uma assinatura própria no Asaas
-- (R$ 67/mês) cuja 1ª fatura é de R$ 200 (R$ 133 de setup + R$ 67
-- do 1º mês). Criada pelo Core (Edge Function cobranca-setup) antes
-- de a barbearia existir; o "Liberar acesso" liga a assinatura à
-- barbearia e joga a 2ª cobrança para 30 dias depois da liberação.
-- ============================================================
create table if not exists public.cobrancas_setup (
  id bigint generated always as identity primary key,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  criado_por uuid default auth.uid(),
  lead_id bigint references public.crm2_leads(id) on delete set null,
  nome text not null,
  cpf_cnpj text not null,
  email text not null,
  whatsapp text,
  forma text not null default 'cartao' check (forma in ('cartao', 'cartao_pix')),
  valor numeric not null default 200,
  status text not null default 'aguardando'
    check (status in ('aguardando', 'pago', 'vinculado', 'cancelado')),
  asaas_status text,
  asaas_customer_id text,
  asaas_subscription_id text,
  asaas_payment_id text,
  fatura_url text,
  pago_em timestamptz,
  pagamento jsonb,
  barbearia_id bigint references public.barbearias(id) on delete set null,
  pedido_id bigint references public.pedidos_setup(id) on delete set null,
  vinculado_em timestamptz
);

create index if not exists cobrancas_setup_subscription_idx on public.cobrancas_setup (asaas_subscription_id);

alter table public.cobrancas_setup enable row level security;
revoke all on public.cobrancas_setup from anon;

-- equipe interna só lê; quem escreve são as Edge Functions (service_role)
drop policy if exists "equipe le cobrancas do setup" on public.cobrancas_setup;
create policy "equipe le cobrancas do setup"
  on public.cobrancas_setup
  for select
  to authenticated
  using ((select public.eh_equipe_interna()));

-- ------------------------------------------------------------
-- atualizar_status_pagantes: a cobrança do mês seguinte nasce
-- PENDING (status null) alguns dias antes do vencimento. Antes ela
-- virava "a mais recente" e derrubava o assinante (cliente = false)
-- até ser paga. Agora só contam cobranças já decididas (pagante /
-- não pagante): pendente dentro do prazo não muda nada.
-- ------------------------------------------------------------
create or replace function public.atualizar_status_pagantes()
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  -- Volta para pagante quando a cobrança for paga
  update public.asaas
  set status = 'pagante', atualizado_em = now()
  where asaas_status in ('RECEIVED', 'CONFIRMED')
    and status is distinct from 'pagante';

  -- Torna não pagante após 7 dias completos de atraso
  update public.asaas
  set status = 'não pagante', atualizado_em = now()
  where asaas_status in ('OVERDUE', 'PENDING')
    and data_vencimento < current_date - 7
    and status is distinct from 'não pagante';

  -- Propaga a cobrança decidida mais recente de cada barbearia para
  -- status_assinatura, exceto se a assinatura já estiver cancelada
  -- na Asaas (aí quem manda é o cancelamento feito pelo webhook).
  with ultima_cobranca as (
    select distinct on (barbearia_id)
      barbearia_id,
      status as status_cobranca
    from public.asaas
    where status is not null
    order by barbearia_id, data_vencimento desc nulls last, criado_em desc
  )
  update public.barbearias b
  set status_assinatura = uc.status_cobranca
  from ultima_cobranca uc
  where uc.barbearia_id = b.id
    and coalesce(b.subscription_status, '') not in ('INACTIVE', 'EXPIRED')
    and b.status_assinatura is distinct from uc.status_cobranca;

  -- Espelha em barbearias.cliente
  update public.barbearias
  set cliente = coalesce(status_assinatura = 'pagante', false)
  where cliente is distinct from coalesce(status_assinatura = 'pagante', false);
end;
$function$;
