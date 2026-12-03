-- CEP e número do endereço do cliente, preenchidos pela equipe ao gerar a
-- cobrança do setup (o Asaas exige no pagamento com cartão). Assim a página
-- de pagamento não precisa pedir esses dados ao cliente.
alter table public.cobrancas_setup
  add column if not exists cep text,
  add column if not exists numero_endereco text;
