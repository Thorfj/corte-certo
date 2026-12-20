-- ============================================================
-- Fechamento do caixa do dia (Financeiro › Caixa do dia)
--
-- Regras do dia (horário de Brasília):
--   entradas  = atendimentos pagos com pago_em nesse dia, por forma de
--               pagamento (sem pago_em, vale a data do atendimento)
--   a receber = atendimentos do dia que já aconteceram, sem falta, ainda
--               pendentes
--   faltas    = atendimentos do dia marcados "não compareceu"
-- Conferência do dinheiro: esperado na gaveta = troco inicial + dinheiro
-- recebido; diferença = contado - esperado.
--
-- Os totais são sempre calculados aqui (nunca vêm do navegador).
-- Só o dono (acesso admin) vê e fecha o caixa da própria barbearia.
-- ============================================================
create table if not exists public.caixa_fechamentos (
  id bigint generated always as identity primary key,
  barbearia_id bigint not null references public.barbearias (id) on delete cascade,
  dia date not null,
  resumo jsonb not null,
  troco_inicial numeric(12, 2) not null default 0 check (troco_inicial >= 0),
  dinheiro_contado numeric(12, 2) not null check (dinheiro_contado >= 0),
  diferenca numeric(12, 2) not null,
  observacao text check (observacao is null or length(observacao) <= 1000),
  fechado_por bigint references public.profissionais (id) on delete set null,
  fechado_em timestamptz not null default now(),
  unique (barbearia_id, dia)
);

alter table public.caixa_fechamentos enable row level security;

drop policy if exists caixa_fechamentos_dono_le on public.caixa_fechamentos;
create policy caixa_fechamentos_dono_le on public.caixa_fechamentos
  for select to authenticated
  using (exists (
    select 1 from public.profissionais p
    where p.auth_user_id = (select auth.uid())
      and p.removido_em is null
      and p.acesso = 'admin'
      and p.barbearia_id = caixa_fechamentos.barbearia_id
  ));

revoke all on public.caixa_fechamentos from anon;
grant select on public.caixa_fechamentos to authenticated;

-- Cálculo interno (não exposto)
create or replace function public._caixa_calcular(p_barb bigint, p_dia date)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with agora as (
    select (now() at time zone 'America/Sao_Paulo') as local
  ),
  ent as (
    select coalesce(a.forma_pagamento, 'nao_informada') as forma,
           sum(coalesce(a.custo, 0)) as valor,
           count(*) as qtd
    from atendimentos a
    where a.barbearia_id = p_barb
      and a.pagamento = 'pago'
      and coalesce((a.pago_em at time zone 'America/Sao_Paulo')::date, a.data_agend) = p_dia
    group by 1
  ),
  dia as (
    select a.*, (a.data_agend + coalesce(a.horario, time '00:00')) <= (select local from agora) as ja_foi
    from atendimentos a
    where a.barbearia_id = p_barb and a.data_agend = p_dia
  )
  select jsonb_build_object(
    'dia', p_dia,
    'entradas', coalesce((select jsonb_object_agg(forma, jsonb_build_object('valor', valor, 'qtd', qtd)) from ent), '{}'::jsonb),
    'recebido', coalesce((select sum(valor) from ent), 0),
    'recebido_qtd', coalesce((select sum(qtd) from ent), 0),
    'dinheiro', coalesce((select valor from ent where forma = 'dinheiro'), 0),
    'pendente_valor', coalesce((select sum(coalesce(custo, 0)) from dia where ja_foi and compareceu is distinct from false and pagamento = 'pendente'), 0),
    'pendente_qtd', (select count(*) from dia where ja_foi and compareceu is distinct from false and pagamento = 'pendente'),
    'faltas', (select count(*) from dia where compareceu = false),
    'atendimentos', (select count(*) from dia where ja_foi and compareceu is distinct from false),
    'agendados', (select count(*) from dia where not ja_foi and compareceu is distinct from false)
  );
$$;
revoke all on function public._caixa_calcular(bigint, date) from public, anon, authenticated;

-- Resumo do dia + fechamento salvo (se houver)
create or replace function public.caixa_resumo(p_dia date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  eu public.profissionais;
  f jsonb;
begin
  select * into eu from profissionais
  where auth_user_id = auth.uid() and removido_em is null limit 1;
  if eu.id is null or eu.acesso <> 'admin' then
    return jsonb_build_object('ok', false, 'reason', 'sem_acesso');
  end if;
  if p_dia is null then
    return jsonb_build_object('ok', false, 'reason', 'dia_invalido');
  end if;

  select jsonb_build_object(
           'resumo', c.resumo,
           'troco_inicial', c.troco_inicial,
           'dinheiro_contado', c.dinheiro_contado,
           'diferenca', c.diferenca,
           'observacao', c.observacao,
           'fechado_em', c.fechado_em,
           'fechado_por', p.nome)
    into f
  from caixa_fechamentos c
  left join profissionais p on p.id = c.fechado_por
  where c.barbearia_id = eu.barbearia_id and c.dia = p_dia;

  return jsonb_build_object('ok', true, 'atual', _caixa_calcular(eu.barbearia_id, p_dia), 'fechamento', f);
end;
$$;
revoke all on function public.caixa_resumo(date) from public, anon;
grant execute on function public.caixa_resumo(date) to authenticated;

-- Fecha (ou fecha de novo) o caixa do dia
create or replace function public.caixa_fechar(p_dia date, p_troco numeric, p_contado numeric, p_obs text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  eu public.profissionais;
  v_resumo jsonb;
  v_troco numeric := round(coalesce(p_troco, 0), 2);
  v_contado numeric := round(p_contado, 2);
  v_obs text := nullif(trim(coalesce(p_obs, '')), '');
begin
  select * into eu from profissionais
  where auth_user_id = auth.uid() and removido_em is null limit 1;
  if eu.id is null or eu.acesso <> 'admin' then
    return jsonb_build_object('ok', false, 'reason', 'sem_acesso');
  end if;
  if p_dia is null or p_dia > (now() at time zone 'America/Sao_Paulo')::date then
    return jsonb_build_object('ok', false, 'reason', 'dia_invalido');
  end if;
  if v_contado is null or v_contado < 0 or v_contado > 10000000 or v_troco < 0 or v_troco > 10000000 then
    return jsonb_build_object('ok', false, 'reason', 'valor_invalido');
  end if;
  if v_obs is not null and length(v_obs) > 1000 then
    v_obs := left(v_obs, 1000);
  end if;

  v_resumo := _caixa_calcular(eu.barbearia_id, p_dia);

  insert into caixa_fechamentos (barbearia_id, dia, resumo, troco_inicial, dinheiro_contado, diferenca, observacao, fechado_por, fechado_em)
  values (eu.barbearia_id, p_dia, v_resumo, v_troco, v_contado,
          v_contado - (v_troco + (v_resumo->>'dinheiro')::numeric), v_obs, eu.id, now())
  on conflict (barbearia_id, dia) do update
    set resumo = excluded.resumo,
        troco_inicial = excluded.troco_inicial,
        dinheiro_contado = excluded.dinheiro_contado,
        diferenca = excluded.diferenca,
        observacao = excluded.observacao,
        fechado_por = excluded.fechado_por,
        fechado_em = excluded.fechado_em;

  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.caixa_fechar(date, numeric, numeric, text) from public, anon;
grant execute on function public.caixa_fechar(date, numeric, numeric, text) to authenticated;
