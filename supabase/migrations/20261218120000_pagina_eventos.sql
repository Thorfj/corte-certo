-- Relatório da landing page (/b/<link>): visitas e cliques anônimos.
-- A página pública grava pela função pagina_registrar_evento (chave pública);
-- o dono lê os números somados pela função relatorio_pagina.

create table if not exists public.pagina_eventos (
  id bigint generated always as identity primary key,
  criado_em timestamptz not null default now(),
  barbearia_id bigint not null references public.barbearias(id) on delete cascade,
  tipo text not null check (tipo in ('visita', 'clique')),
  alvo text check (alvo is null or alvo in ('agendar', 'whatsapp', 'instagram', 'mapa', 'servico', 'horario', 'agendou')),
  origem text not null default 'direto'
    check (origem in ('bio', 'instagram', 'google', 'whatsapp', 'placa_qr', 'placa_nfc', 'direto', 'outro')),
  visitante uuid
);

create index if not exists pagina_eventos_barbearia_data_idx on public.pagina_eventos (barbearia_id, criado_em);

-- ninguém lê nem grava direto: só pelas funções abaixo
alter table public.pagina_eventos enable row level security;

drop policy if exists pagina_eventos_equipe_le on public.pagina_eventos;
create policy pagina_eventos_equipe_le on public.pagina_eventos
  for select to authenticated using (public.eh_equipe_interna());

create or replace function public.pagina_registrar_evento(
  p_slug text,
  p_tipo text,
  p_alvo text default null,
  p_origem text default 'direto',
  p_visitante uuid default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_barbearia bigint;
  v_origem text := coalesce(p_origem, 'direto');
begin
  if p_tipo not in ('visita', 'clique') then return; end if;
  if p_tipo = 'clique' and (p_alvo is null or p_alvo not in ('agendar', 'whatsapp', 'instagram', 'mapa', 'servico', 'horario', 'agendou')) then return; end if;
  if v_origem not in ('bio', 'instagram', 'google', 'whatsapp', 'placa_qr', 'placa_nfc', 'direto', 'outro') then v_origem := 'outro'; end if;

  select id into v_barbearia from barbearias where slug = lower(p_slug) and landing_publicada is true;
  if v_barbearia is null then return; end if;

  -- trava contra repetição: o mesmo visitante, mesmo evento, em menos de 30 s, não conta de novo
  if p_visitante is not null and exists (
    select 1 from pagina_eventos
     where barbearia_id = v_barbearia and visitante = p_visitante and tipo = p_tipo
       and alvo is not distinct from case when p_tipo = 'visita' then null else p_alvo end
       and criado_em > now() - interval '30 seconds'
  ) then return; end if;

  -- teto de segurança por barbearia e dia
  if (select count(*) from pagina_eventos
       where barbearia_id = v_barbearia and criado_em > now() - interval '1 day') >= 20000 then
    return;
  end if;

  insert into pagina_eventos (barbearia_id, tipo, alvo, origem, visitante)
  values (v_barbearia, p_tipo, case when p_tipo = 'visita' then null else p_alvo end, v_origem, p_visitante);
end $$;

revoke all on function public.pagina_registrar_evento(text, text, text, text, uuid) from public;
grant execute on function public.pagina_registrar_evento(text, text, text, text, uuid) to anon, authenticated;

-- Números somados para o dono (acesso admin) da barbearia logada.
create or replace function public.relatorio_pagina(p_dias integer default 30)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_barbearia bigint;
  v_dias integer := least(greatest(coalesce(p_dias, 30), 1), 365);
  v_desde timestamptz;
  v_resultado jsonb;
begin
  select barbearia_id into v_barbearia
    from profissionais where auth_user_id = auth.uid() and acesso = 'admin' limit 1;
  if v_barbearia is null then
    raise exception 'Acesso restrito ao dono da barbearia.';
  end if;

  v_desde := (date_trunc('day', now() at time zone 'America/Sao_Paulo') - make_interval(days => v_dias - 1))
             at time zone 'America/Sao_Paulo';

  with ev as (
    select * from pagina_eventos where barbearia_id = v_barbearia and criado_em >= v_desde
  ),
  dias as (
    select d::date as dia
      from generate_series((v_desde at time zone 'America/Sao_Paulo')::date,
                           (now() at time zone 'America/Sao_Paulo')::date, interval '1 day') d
  )
  select jsonb_build_object(
    'dias', v_dias,
    'visitas', (select count(*) from ev where tipo = 'visita'),
    'visitantes', (select count(distinct visitante) from ev where tipo = 'visita'),
    'cliques_agendar', (select count(*) from ev where tipo = 'clique' and alvo = 'agendar'),
    'agendamentos', (select count(*) from ev where tipo = 'clique' and alvo = 'agendou'),
    'por_dia', (select coalesce(jsonb_agg(jsonb_build_object('dia', d.dia, 'visitas',
                  (select count(*) from ev where tipo = 'visita'
                     and (ev.criado_em at time zone 'America/Sao_Paulo')::date = d.dia)) order by d.dia), '[]'::jsonb)
                  from dias d),
    'por_botao', (select coalesce(jsonb_object_agg(alvo, n), '{}'::jsonb)
                    from (select alvo, count(*) n from ev where tipo = 'clique' group by alvo) x),
    'por_origem', (select coalesce(jsonb_object_agg(origem, n), '{}'::jsonb)
                     from (select origem, count(*) n from ev where tipo = 'visita' group by origem) x)
  ) into v_resultado;
  return v_resultado;
end $$;

revoke all on function public.relatorio_pagina(integer) from public, anon;
grant execute on function public.relatorio_pagina(integer) to authenticated;
