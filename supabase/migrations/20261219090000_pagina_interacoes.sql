-- Mapa de calor e rolagem da landing page (/b/<link>), anônimos.
-- Toque: o bloco da página (topo, serviços, agenda...) e a posição relativa
-- dentro dele (x e y de 0 a 1), para o mapa ficar certo em qualquer tela.
-- Rolagem: até onde (0 a 100% da página) cada visitante chegou.

create table if not exists public.pagina_interacoes (
  id bigint generated always as identity primary key,
  criado_em timestamptz not null default now(),
  barbearia_id bigint not null references public.barbearias(id) on delete cascade,
  visitante uuid,
  aparelho text not null check (aparelho in ('celular', 'computador')),
  tipo text not null check (tipo in ('toque', 'rolagem')),
  bloco text check (bloco is null or bloco in ('topo', 'servicos', 'agenda', 'horarios', 'endereco', 'rodape', 'barra')),
  x real check (x is null or (x >= 0 and x <= 1)),
  y real check (y is null or (y >= 0 and y <= 1)),
  profundidade smallint check (profundidade is null or (profundidade between 0 and 100)),
  check ((tipo = 'toque' and bloco is not null and x is not null and y is not null)
      or (tipo = 'rolagem' and profundidade is not null))
);

create index if not exists pagina_interacoes_barbearia_idx
  on public.pagina_interacoes (barbearia_id, criado_em);
create index if not exists pagina_interacoes_visitante_idx
  on public.pagina_interacoes (visitante, tipo, criado_em);

alter table public.pagina_interacoes enable row level security;

drop policy if exists pagina_interacoes_equipe_le on public.pagina_interacoes;
create policy pagina_interacoes_equipe_le on public.pagina_interacoes
  for select to authenticated using (public.eh_equipe_interna());

-- Recebe um lote (até 50 itens) de toques e/ou a rolagem do visitante.
create or replace function public.pagina_registrar_interacoes(
  p_slug text,
  p_visitante uuid,
  p_aparelho text,
  p_itens jsonb
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_barbearia bigint;
  v_item jsonb;
  v_prof smallint;
  v_id bigint;
  v_toques_hoje integer;
begin
  if p_aparelho not in ('celular', 'computador') or jsonb_typeof(p_itens) <> 'array' then return; end if;

  select id into v_barbearia from barbearias where slug = lower(p_slug) and landing_publicada is true;
  if v_barbearia is null then return; end if;

  -- teto de segurança por barbearia e dia
  if (select count(*) from pagina_interacoes
       where barbearia_id = v_barbearia and criado_em > now() - interval '1 day') >= 50000 then
    return;
  end if;

  select count(*) into v_toques_hoje from pagina_interacoes
   where visitante = p_visitante and tipo = 'toque' and criado_em > now() - interval '1 day';

  for v_item in select * from jsonb_array_elements(p_itens) limit 50 loop
    begin
      if v_item->>'tipo' = 'toque' then
        -- no máximo 300 toques por visitante por dia
        if p_visitante is null or v_toques_hoje >= 300 then continue; end if;
        insert into pagina_interacoes (barbearia_id, visitante, aparelho, tipo, bloco, x, y)
        values (v_barbearia, p_visitante, p_aparelho, 'toque', v_item->>'bloco',
                round((v_item->>'x')::numeric, 3), round((v_item->>'y')::numeric, 3));
        v_toques_hoje := v_toques_hoje + 1;
      elsif v_item->>'tipo' = 'rolagem' then
        v_prof := least(greatest(round((v_item->>'profundidade')::numeric), 0), 100);
        -- uma rolagem por visitante a cada 30 min: guarda a maior
        select id into v_id from pagina_interacoes
         where barbearia_id = v_barbearia and visitante = p_visitante and tipo = 'rolagem'
           and criado_em > now() - interval '30 minutes'
         order by criado_em desc limit 1;
        if p_visitante is not null and v_id is not null then
          update pagina_interacoes set profundidade = greatest(profundidade, v_prof) where id = v_id;
        else
          insert into pagina_interacoes (barbearia_id, visitante, aparelho, tipo, profundidade)
          values (v_barbearia, p_visitante, p_aparelho, 'rolagem', v_prof);
        end if;
      end if;
    exception when others then
      -- item inválido (bloco desconhecido, x fora de 0..1...): ignora e segue
      null;
    end;
  end loop;
end $$;

revoke all on function public.pagina_registrar_interacoes(text, uuid, text, jsonb) from public;
grant execute on function public.pagina_registrar_interacoes(text, uuid, text, jsonb) to anon, authenticated;

-- Dados do mapa para o dono (acesso admin) da barbearia logada.
create or replace function public.relatorio_mapa(p_dias integer default 30, p_aparelho text default 'celular')
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_barbearia bigint;
  v_dias integer := least(greatest(coalesce(p_dias, 30), 1), 365);
  v_aparelho text := case when p_aparelho = 'computador' then 'computador' else 'celular' end;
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

  with it as (
    select * from pagina_interacoes
     where barbearia_id = v_barbearia and aparelho = v_aparelho and criado_em >= v_desde
  ),
  rol as (select profundidade from it where tipo = 'rolagem'),
  faixas as (select generate_series(0, 100, 10) as f)
  select jsonb_build_object(
    'dias', v_dias,
    'aparelho', v_aparelho,
    'sessoes', (select count(*) from rol),
    'rolagem', (select coalesce(jsonb_agg(jsonb_build_object('faixa', f,
                  'pct', case when (select count(*) from rol) = 0 then 0
                              else round(100.0 * (select count(*) from rol where profundidade >= f) / (select count(*) from rol)) end)
                  order by f), '[]'::jsonb) from faixas),
    'toques_total', (select count(*) from it where tipo = 'toque'),
    'toques', (select coalesce(jsonb_agg(jsonb_build_object('b', bloco, 'x', gx, 'y', gy, 'n', n)), '[]'::jsonb)
                 from (select bloco, round(x * 50) / 50 as gx, round(y * 50) / 50 as gy, count(*) as n
                         from it where tipo = 'toque' group by 1, 2, 3) g)
  ) into v_resultado;
  return v_resultado;
end $$;

revoke all on function public.relatorio_mapa(integer, text) from public, anon;
grant execute on function public.relatorio_mapa(integer, text) to authenticated;
