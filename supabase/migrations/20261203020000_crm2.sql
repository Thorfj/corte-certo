-- ============================================================
-- CRM 2.0 (Core > CRM 2.0): prospecção ativa/direta (visitas,
-- ligações, Instagram, indicações), separada da Central de Aquisição
-- (prospecção automática por WhatsApp em safras).
-- Só a equipe interna lê e edita.
-- ============================================================
create table if not exists public.crm2_leads (
  id bigint generated always as identity primary key,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  barbearia text not null check (length(barbearia) between 1 and 160),
  contato text check (contato is null or length(contato) <= 120),
  whatsapp text check (whatsapp is null or whatsapp ~ '^[0-9]{10,13}$'),
  instagram text check (instagram is null or length(instagram) <= 80),
  cidade text check (cidade is null or length(cidade) <= 80),
  bairro text check (bairro is null or length(bairro) <= 80),
  origem text not null default 'visita'
    check (origem in ('visita', 'ligacao', 'instagram', 'whatsapp', 'indicacao', 'evento', 'outro')),
  etapa text not null default 'prospect'
    check (etapa in ('prospect', 'contato', 'demonstracao', 'proposta', 'ganho', 'perdido')),
  responsavel_id uuid references public.equipe_interna(auth_user_id) on delete set null,
  proximo_passo text check (proximo_passo is null or length(proximo_passo) <= 200),
  proximo_contato date,
  motivo_perda text check (motivo_perda is null or length(motivo_perda) <= 200),
  notas text check (notas is null or length(notas) <= 5000)
);

create table if not exists public.crm2_atividades (
  id bigint generated always as identity primary key,
  lead_id bigint not null references public.crm2_leads(id) on delete cascade,
  criado_em timestamptz not null default now(),
  autor_id uuid default auth.uid(),
  tipo text not null default 'nota'
    check (tipo in ('nota', 'visita', 'ligacao', 'mensagem', 'reuniao', 'etapa')),
  descricao text not null check (length(descricao) between 1 and 2000)
);

create index if not exists crm2_atividades_lead_idx on public.crm2_atividades (lead_id, criado_em desc);
create index if not exists crm2_leads_whatsapp_idx on public.crm2_leads (whatsapp);

alter table public.crm2_leads enable row level security;
alter table public.crm2_atividades enable row level security;

create policy crm2_leads_equipe on public.crm2_leads
  for all to authenticated
  using (exists (select 1 from public.equipe_interna e where e.auth_user_id = (select auth.uid())))
  with check (exists (select 1 from public.equipe_interna e where e.auth_user_id = (select auth.uid())));

create policy crm2_atividades_equipe on public.crm2_atividades
  for all to authenticated
  using (exists (select 1 from public.equipe_interna e where e.auth_user_id = (select auth.uid())))
  with check (exists (select 1 from public.equipe_interna e where e.auth_user_id = (select auth.uid())));

revoke all on public.crm2_leads, public.crm2_atividades from anon;
grant select, insert, update, delete on public.crm2_leads, public.crm2_atividades to authenticated;
