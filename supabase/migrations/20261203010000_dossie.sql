-- ============================================================
-- Dossiê do Barbozap (Core > Dossiê)
-- Links, regras, processos e contatos da operação, editáveis pelo Core.
-- O conteúdo fica só no banco (o repositório do site é público):
-- leitura e edição apenas para a equipe interna.
-- ============================================================
create table if not exists public.dossie_itens (
  id bigint generated always as identity primary key,
  secao text not null default 'Geral' check (length(secao) between 1 and 80),
  titulo text not null check (length(titulo) between 1 and 160),
  conteudo text check (conteudo is null or length(conteudo) <= 10000),
  link text check (link is null or (link ~* '^https?://' and length(link) <= 1000)),
  ordem integer not null default 100,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

alter table public.dossie_itens enable row level security;

create policy dossie_equipe_interna on public.dossie_itens
  for all to authenticated
  using (exists (select 1 from public.equipe_interna e where e.auth_user_id = (select auth.uid())))
  with check (exists (select 1 from public.equipe_interna e where e.auth_user_id = (select auth.uid())));

revoke all on public.dossie_itens from anon;
grant select, insert, update, delete on public.dossie_itens to authenticated;
