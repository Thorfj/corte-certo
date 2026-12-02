-- Formulário de setup (/cadastro-setup/): depois de comprar o setup, a barbearia
-- preenche um formulário com tudo o que a equipe precisa para configurar a conta.
-- Cada envio vira uma linha em pedidos_setup (a "ordem de trabalho").
-- O público só ENVIA (pela função enviar_pedido_setup); só a equipe interna lê.
-- Fotos (tabela de serviços, logo/fachada) vão para o bucket privado
-- "pedidos-setup", numa pasta com o token do envio.

create table if not exists public.pedidos_setup (
  id bigint generated always as identity primary key,
  criado_em timestamptz not null default now(),
  status text not null default 'novo'
    check (status in ('novo', 'em_andamento', 'concluido', 'cancelado')),
  token uuid not null unique,
  barbearia text not null,
  cnpj text,
  responsavel text not null,
  whatsapp text not null,
  email text not null,
  gmail text,
  whatsapp_barbearia text not null,
  endereco text not null,
  instagram text,
  horario text not null,
  funcionarios int not null check (funcionarios between 1 and 200),
  dono_atende boolean not null default true,
  equipe text,
  servicos text,
  anexos_servicos text[] not null default '{}',
  anexos_marca text[] not null default '{}',
  observacoes text
);

alter table public.pedidos_setup enable row level security;

drop policy if exists "equipe lê pedidos de setup" on public.pedidos_setup;
create policy "equipe lê pedidos de setup" on public.pedidos_setup
  for select to authenticated
  using (exists (select 1 from public.equipe_interna e where e.auth_user_id = (select auth.uid())));
drop policy if exists "equipe atualiza pedidos de setup" on public.pedidos_setup;
create policy "equipe atualiza pedidos de setup" on public.pedidos_setup
  for update to authenticated
  using (exists (select 1 from public.equipe_interna e where e.auth_user_id = (select auth.uid())));

revoke all on public.pedidos_setup from anon;

create or replace function public.enviar_pedido_setup(p jsonb)
 returns bigint
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_token uuid := (p->>'token')::uuid;
  v_id bigint;
  t text;
  v_anexos_servicos text[] := coalesce(array(select jsonb_array_elements_text(coalesce(p->'anexos_servicos', '[]'))), '{}');
  v_anexos_marca text[] := coalesce(array(select jsonb_array_elements_text(coalesce(p->'anexos_marca', '[]'))), '{}');
begin
  -- obrigatórios
  foreach t in array array['barbearia', 'responsavel', 'whatsapp', 'email', 'whatsapp_barbearia', 'endereco', 'horario'] loop
    if coalesce(btrim(p->>t), '') = '' then
      raise exception 'campo obrigatório: %', t using errcode = '22023';
    end if;
  end loop;
  if coalesce(btrim(p->>'servicos'), '') = '' and cardinality(v_anexos_servicos) = 0 then
    raise exception 'informe os serviços (texto ou foto)' using errcode = '22023';
  end if;
  -- tamanhos (evita textos gigantes)
  if length(p::text) > 20000 or cardinality(v_anexos_servicos) > 10 or cardinality(v_anexos_marca) > 5 then
    raise exception 'pedido grande demais' using errcode = '22023';
  end if;
  -- anexos só da pasta deste envio
  if exists (select 1 from unnest(v_anexos_servicos || v_anexos_marca) a where a not like v_token::text || '/%') then
    raise exception 'anexo inválido' using errcode = '22023';
  end if;

  insert into public.pedidos_setup (
    token, barbearia, cnpj, responsavel, whatsapp, email, gmail, whatsapp_barbearia,
    endereco, instagram, horario, funcionarios, dono_atende, equipe, servicos,
    anexos_servicos, anexos_marca, observacoes
  ) values (
    v_token,
    btrim(p->>'barbearia'), nullif(btrim(p->>'cnpj'), ''), btrim(p->>'responsavel'),
    btrim(p->>'whatsapp'), lower(btrim(p->>'email')), nullif(lower(btrim(p->>'gmail')), ''),
    btrim(p->>'whatsapp_barbearia'), btrim(p->>'endereco'), nullif(btrim(p->>'instagram'), ''),
    btrim(p->>'horario'), greatest(1, least(200, coalesce((p->>'funcionarios')::int, 1))),
    coalesce((p->>'dono_atende')::boolean, true), nullif(btrim(p->>'equipe'), ''),
    nullif(btrim(p->>'servicos'), ''), v_anexos_servicos, v_anexos_marca,
    nullif(btrim(p->>'observacoes'), '')
  )
  returning id into v_id;
  return v_id;
end;
$function$;
revoke all on function public.enviar_pedido_setup(jsonb) from public;
grant execute on function public.enviar_pedido_setup(jsonb) to anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pedidos-setup', 'pedidos-setup', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- qualquer um envia arquivo, mas só numa pasta com cara de token (uuid); ninguém de fora lê
drop policy if exists "pedidos-setup: público envia" on storage.objects;
create policy "pedidos-setup: público envia" on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'pedidos-setup'
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  );
drop policy if exists "pedidos-setup: equipe lê" on storage.objects;
create policy "pedidos-setup: equipe lê" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'pedidos-setup'
    and exists (select 1 from public.equipe_interna e where e.auth_user_id = (select auth.uid()))
  );

-- aviso no WhatsApp (workflow n8n "Barbozap - Aviso de ordem de serviço (setup)"):
-- marca quando a ordem já foi avisada
alter table public.pedidos_setup add column if not exists avisado_em timestamptz;
create index if not exists pedidos_setup_sem_aviso on public.pedidos_setup (criado_em) where avisado_em is null;
