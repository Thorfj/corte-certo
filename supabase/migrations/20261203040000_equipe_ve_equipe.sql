-- Equipe interna: cada membro passa a ver todos os membros (nome), para o
-- CRM 2.0 listar responsáveis e mostrar quem fez cada atividade.
-- Helper SECURITY DEFINER evita recursão de RLS na própria tabela.
create or replace function public.eh_equipe_interna()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.equipe_interna e where e.auth_user_id = auth.uid());
$$;

revoke all on function public.eh_equipe_interna() from public, anon;
grant execute on function public.eh_equipe_interna() to authenticated;

drop policy if exists "membros leem a equipe" on public.equipe_interna;
create policy "membros leem a equipe"
  on public.equipe_interna
  for select
  to authenticated
  using ((select public.eh_equipe_interna()));
