-- Envio automático do formulário do setup (n8n "Barbozap - Formulário do setup após
-- pagamento"): marca quando o link do /cadastro-setup/ foi mandado ao cliente.
alter table public.cobrancas_setup add column if not exists formulario_enviado_em timestamptz;
-- cobranças já pagas antes da automação não recebem mensagem atrasada
update public.cobrancas_setup set formulario_enviado_em = now()
 where status in ('pago','vinculado') and formulario_enviado_em is null;
