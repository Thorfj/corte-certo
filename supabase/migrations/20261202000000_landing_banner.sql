-- Landing page: o dono pode colocar uma foto de banner no topo da página,
-- no lugar do círculo com a letra. A foto fica no bucket público
-- "landing-banners", numa pasta com o id da barbearia; só os admins da
-- própria barbearia enviam/apagam arquivos ali.

alter table public.barbearias add column if not exists landing_banner_url text;
alter table public.barbearias add column if not exists landing_banner_mostrar_nome boolean not null default true;

-- só aceita fotos do nosso próprio bucket (nada de link externo)
alter table public.barbearias drop constraint if exists barbearias_landing_banner_url_origem;
alter table public.barbearias add constraint barbearias_landing_banner_url_origem
  check (
    landing_banner_url is null
    or landing_banner_url like 'https://jzqiqrymqbzullysukja.supabase.co/storage/v1/object/public/landing-banners/%'
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('landing-banners', 'landing-banners', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.pode_editar_banner(p_nome text)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select exists (
    select 1 from public.profissionais p
    where p.auth_user_id = auth.uid()
      and p.removido_em is null
      and p.acesso = 'admin'
      and (storage.foldername(p_nome))[1] = p.barbearia_id::text
  );
$function$;
revoke all on function public.pode_editar_banner(text) from public, anon;
grant execute on function public.pode_editar_banner(text) to authenticated;

drop policy if exists "banner: admin lê a própria pasta" on storage.objects;
create policy "banner: admin lê a própria pasta" on storage.objects
  for select to authenticated
  using (bucket_id = 'landing-banners' and public.pode_editar_banner(name));

drop policy if exists "banner: admin envia na própria pasta" on storage.objects;
create policy "banner: admin envia na própria pasta" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'landing-banners' and public.pode_editar_banner(name));

drop policy if exists "banner: admin troca na própria pasta" on storage.objects;
create policy "banner: admin troca na própria pasta" on storage.objects
  for update to authenticated
  using (bucket_id = 'landing-banners' and public.pode_editar_banner(name))
  with check (bucket_id = 'landing-banners' and public.pode_editar_banner(name));

drop policy if exists "banner: admin apaga na própria pasta" on storage.objects;
create policy "banner: admin apaga na própria pasta" on storage.objects
  for delete to authenticated
  using (bucket_id = 'landing-banners' and public.pode_editar_banner(name));

create or replace function public.pagina_publica(p_slug text)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select jsonb_build_object(
    'slug', b.slug,
    'empresa', b.empresa,
    'descricao', b.landing_descricao,
    'endereco', b.endereco,
    'instagram', b.instagram,
    'whatsapp', b.whatsapp_barbearia,
    'horario_funcionamento', b.horario_funcionamento,
    'cor_fundo', b.landing_cor_fundo,
    'cor_destaque', b.landing_cor_destaque,
    'banner_url', b.landing_banner_url,
    'banner_mostrar_nome', b.landing_banner_mostrar_nome,
    'agendamento_online', (b.status_fluxo = 'Sim' and b.whatsapp_barbearia is not null),
    'servicos', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'nome', s.nome, 'preco', s.preco, 'duracao_min', s.duracao_min) order by s.nome)
      from public.servicos s where s.barbearia_id = b.id
    ), '[]'::jsonb),
    'profissionais', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome) order by p.nome)
      from public.profissionais p
      where p.barbearia_id = b.id and p.removido_em is null and p.atende_clientes
    ), '[]'::jsonb)
  )
  from public.barbearias b
  where b.slug = lower(p_slug) and b.landing_publicada;
$function$;
