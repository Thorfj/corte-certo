-- ============================================================
-- Liberar acesso do setup
-- Depois do setup pago, a equipe clica em "Liberar acesso" na ordem de
-- serviço (Core). A Edge Function liberar-acesso convida o e-mail do cliente
-- (ele cria a senha em /app/primeiro-acesso/) e chama esta função, que cria a
-- barbearia + o dono (admin) com os dados da ordem.
-- O 1º mês vem incluso no setup: o período de acesso passa de 14 para 30 dias
-- e começa a contar na liberação.
-- ============================================================

alter table public.pedidos_setup
  add column if not exists barbearia_id bigint references public.barbearias(id) on delete set null,
  add column if not exists liberado_em timestamptz;

-- 1º mês incluso no setup (antes: 14 dias de teste grátis)
create or replace function public.dias_teste_gratis(p_criado_em timestamptz, p_trial_iniciado_em timestamptz)
returns integer
language sql
immutable
set search_path to 'public'
as $$
  select 30;
$$;

create or replace function public.liberar_acesso_setup(p_pedido_id bigint, p_auth_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  o public.pedidos_setup%rowtype;
  v_barbearia_id bigint;
begin
  select * into o from public.pedidos_setup where id = p_pedido_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'ordem_nao_encontrada');
  end if;
  if o.barbearia_id is not null then
    return jsonb_build_object('ok', false, 'reason', 'ja_liberado');
  end if;
  if exists (select 1 from public.barbearias where lower(email) = lower(o.email))
     or exists (select 1 from public.profissionais where auth_user_id = p_auth_user_id) then
    return jsonb_build_object('ok', false, 'reason', 'email_em_uso');
  end if;
  if exists (select 1 from public.barbearias
             where whatsapp_barbearia = public.normalizar_telefone(o.whatsapp_barbearia)) then
    return jsonb_build_object('ok', false, 'reason', 'whatsapp_em_uso');
  end if;

  insert into public.barbearias
    (empresa, email, nome, whatsapp, whatsapp_barbearia, tipo, cnpj, endereco, instagram,
     config_concluida, trial_iniciado_em)
  values
    (o.barbearia, lower(o.email), o.responsavel, o.whatsapp, o.whatsapp_barbearia, 'Barbearia',
     nullif(o.cnpj, ''), nullif(o.endereco, ''), nullif(o.instagram, ''),
     true, now())
  returning id into v_barbearia_id;

  insert into public.profissionais (barbearia_id, auth_user_id, nome, email, acesso, atende_clientes)
  values (v_barbearia_id, p_auth_user_id, o.responsavel, lower(o.email), 'admin', coalesce(o.dono_atende, true));

  update public.pedidos_setup
  set barbearia_id = v_barbearia_id, liberado_em = now(), status = 'concluido'
  where id = p_pedido_id;

  return jsonb_build_object('ok', true, 'barbearia_id', v_barbearia_id);
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'reason', 'whatsapp_em_uso');
end;
$$;

revoke execute on function public.liberar_acesso_setup(bigint, uuid) from public, anon, authenticated;
grant execute on function public.liberar_acesso_setup(bigint, uuid) to service_role;
