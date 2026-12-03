-- Página de pagamento própria (/pagamento/?c=<token>): cada cobrança do setup
-- ganha um código secreto para o link, e um contador de tentativas de cartão
-- (a função pública pagar-setup trava depois de muitas recusas).
alter table public.cobrancas_setup
  add column if not exists token uuid not null default gen_random_uuid(),
  add column if not exists tentativas integer not null default 0;
create unique index if not exists cobrancas_setup_token_idx on public.cobrancas_setup (token);
