-- ============================================================
-- Agenda no celular do barbeiro
-- Cada profissional já tem uma agenda no Google da barbearia (n8n
-- "Criar agendas dos profissionais"). Aqui o dono, ou o próprio
-- barbeiro, pede para compartilhar essa agenda com um e-mail Google.
-- Com a conta Google no iPhone, os horários aparecem no Calendário e
-- no CarPlay; no Android, no Google Agenda.
--
-- Fluxo: agenda_celular_compartilhar() confere a permissão, grava o
-- pedido e avisa o n8n ("Compartilhar agenda no celular"), que recebe
-- só o id do profissional, lê o resto daqui, compartilha no Google e
-- grava o resultado (enviada | erro).
-- ============================================================
alter table public.profissionais
  add column if not exists agenda_celular_email text,
  add column if not exists agenda_celular_status text,
  add column if not exists agenda_celular_em timestamptz,
  add column if not exists agenda_celular_erro text;

alter table public.profissionais
  drop constraint if exists profissionais_agenda_celular_status_check;
alter table public.profissionais
  add constraint profissionais_agenda_celular_status_check
  check (agenda_celular_status is null or agenda_celular_status in ('enviando', 'enviada', 'erro'));

create or replace function public.agenda_celular_compartilhar(p_prof bigint, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  eu public.profissionais;
  alvo public.profissionais;
  v_email text := lower(trim(coalesce(p_email, '')));
  v_google text;
begin
  select * into eu
  from profissionais
  where auth_user_id = auth.uid() and removido_em is null
  limit 1;
  if eu.id is null then
    return jsonb_build_object('ok', false, 'reason', 'sem_acesso');
  end if;

  select * into alvo from profissionais where id = p_prof and removido_em is null;
  if alvo.id is null
     or alvo.barbearia_id <> eu.barbearia_id
     or (eu.acesso <> 'admin' and eu.id <> alvo.id) then
    return jsonb_build_object('ok', false, 'reason', 'sem_acesso');
  end if;

  if length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    return jsonb_build_object('ok', false, 'reason', 'email_invalido');
  end if;

  select google_calendar_status into v_google from barbearias where id = alvo.barbearia_id;
  if v_google is distinct from 'conectado' then
    return jsonb_build_object('ok', false, 'reason', 'google_desconectado');
  end if;

  if alvo.agendas is null then
    return jsonb_build_object('ok', false, 'reason', 'sem_agenda');
  end if;

  -- evita cliques repetidos (cada envio manda um e-mail do Google)
  if alvo.agenda_celular_em > now() - interval '30 seconds' then
    return jsonb_build_object('ok', false, 'reason', 'aguarde');
  end if;

  update profissionais
  set agenda_celular_email = v_email,
      agenda_celular_status = 'enviando',
      agenda_celular_em = now(),
      agenda_celular_erro = null
  where id = alvo.id;

  -- o pg_net só dispara depois do commit
  perform net.http_post(
    url := 'https://n8n.srv2088418.hstgr.cloud/webhook/agenda-celular',
    body := jsonb_build_object('profissional_id', alvo.id),
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 5000
  );

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.agenda_celular_compartilhar(bigint, text) from public, anon;
grant execute on function public.agenda_celular_compartilhar(bigint, text) to authenticated;
