-- Fim da Black Friday 2026: sai a regra dos 30 dias (todo mundo volta aos 14 dias de teste,
-- inclusive contas criadas até 30/11 que ainda não ligaram o bot), o aviso no assistente de IA,
-- a função promo_black_friday() e o follow-up "Black Friday" da Central.
-- (Depois, 20261203000000_liberar_acesso_setup.sql passou o período para 30 dias para todos: 1º mês incluso no setup.)

create or replace function public.dias_teste_gratis(p_criado_em timestamptz, p_trial_iniciado_em timestamptz)
returns integer
language sql
immutable
set search_path to 'public'
as $$
  select 14;
$$;

comment on function public.dias_teste_gratis(timestamptz, timestamptz) is
  'Dias de teste grátis, contados a partir de quando o bot é ligado (trial_iniciado_em).';

drop function if exists public.promo_black_friday();

create or replace function public.assistente_info(p_barbearia_id bigint)
returns jsonb
language sql
stable security definer
set search_path to 'public'
as $function$
  select jsonb_build_object(
    'empresa', b.empresa,
    'bot_ligado', b.status_fluxo = 'Sim',
    'assinatura', case when b.cliente then 'ativa' else b.status_assinatura end,
    'teste_gratis', case when b.trial_iniciado_em is not null and not coalesce(b.cliente, false) then jsonb_build_object(
      'dias', public.dias_teste_gratis(b.criado_em, b.trial_iniciado_em),
      'termina_em', (b.trial_iniciado_em + make_interval(days => public.dias_teste_gratis(b.criado_em, b.trial_iniciado_em)))::date,
      'carencia_ate', (b.trial_iniciado_em + make_interval(days => public.dias_teste_gratis(b.criado_em, b.trial_iniciado_em) + 7))::date) end,
    'horario_funcionamento', b.horario_funcionamento,
    'landing_page', case when b.landing_publicada and b.slug is not null
                         then 'barbozap.com.br/b/' || b.slug end,
    'servicos', coalesce((
      select jsonb_agg(jsonb_build_object('nome', s.nome, 'preco', s.preco, 'duracao_min', s.duracao_min) order by s.nome)
      from servicos s where s.barbearia_id = b.id
    ), '[]'::jsonb),
    'profissionais', coalesce((
      select jsonb_agg(jsonb_build_object('nome', p.nome, 'acesso', p.acesso, 'atende_clientes', p.atende_clientes) order by p.nome)
      from profissionais p where p.barbearia_id = b.id and p.removido_em is null
    ), '[]'::jsonb)
  )
  from barbearias b
  where b.id = p_barbearia_id;
$function$;

delete from public.mensagens_prospeccao where automacao = 'black_friday_conta';

alter table public.mensagens_prospeccao drop constraint if exists mensagens_prospeccao_automacao_check;
alter table public.mensagens_prospeccao
  add constraint mensagens_prospeccao_automacao_check
  check (automacao is null or automacao in ('pitch_tempo', 'pitch_resposta', 'apresentacao', 'apresentacao_2'));
