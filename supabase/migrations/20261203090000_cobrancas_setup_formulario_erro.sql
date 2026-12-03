-- Erro no envio automático do formulário do setup (sem WhatsApp, número recusado,
-- WhatsApp da prospecção desconectado): o n8n grava o motivo e o CRM 2.0 mostra.
alter table public.cobrancas_setup add column if not exists formulario_erro text;

-- CRM 2.0: "Tentar de novo" limpa o erro e o n8n reenvia na próxima rodada.
-- "Já mandei na mão" marca como enviado sem mandar nada.
create or replace function public.formulario_setup_acao(p_id bigint, p_acao text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.eh_equipe_interna() then
    raise exception 'Acesso restrito à equipe interna';
  end if;
  if p_acao = 'reenviar' then
    update cobrancas_setup set formulario_erro = null, formulario_enviado_em = null where id = p_id;
  elsif p_acao = 'manual' then
    update cobrancas_setup set formulario_erro = null, formulario_enviado_em = now() where id = p_id;
  else
    raise exception 'Ação inválida';
  end if;
end;
$$;
revoke execute on function public.formulario_setup_acao(bigint, text) from public, anon;
grant execute on function public.formulario_setup_acao(bigint, text) to authenticated;
