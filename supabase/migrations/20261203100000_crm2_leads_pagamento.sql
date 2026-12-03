-- CRM 2.0: dados de pagamento capturados pelo comercial durante a negociação.
-- Vão direto para a "Nova cobrança" do setup (Operacional).
alter table public.crm2_leads
  add column if not exists pagador_nome text check (pagador_nome is null or length(pagador_nome) <= 120),
  add column if not exists cpf_cnpj text check (cpf_cnpj is null or cpf_cnpj ~ '^([0-9]{11}|[0-9]{14})$'),
  add column if not exists email text check (email is null or (length(email) <= 160 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  add column if not exists cep text check (cep is null or cep ~ '^[0-9]{8}$'),
  add column if not exists numero_endereco text check (numero_endereco is null or length(numero_endereco) <= 20);

-- A ficha deixa de ter "Notas" (ficava ambíguo com o Histórico): o que já estava
-- escrito vira uma nota no histórico de cada lead.
insert into public.crm2_atividades (lead_id, criado_em, autor_id, tipo, descricao)
select id, atualizado_em, null, 'nota', left('Notas da ficha: ' || btrim(notas), 2000)
  from public.crm2_leads
 where notas is not null and btrim(notas) <> '';
update public.crm2_leads set notas = null where notas is not null;
