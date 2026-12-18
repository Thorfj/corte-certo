-- Pedidos da Placa do balcão (QR code). A barbearia pede pela página /app/placa/,
-- o pedido cai no Operacional do CRM 2.0 e a equipe cria o QR code, imprime,
-- monta a placa e envia.

create table if not exists public.pedidos_placa (
  id bigint generated always as identity primary key,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  barbearia_id bigint not null references public.barbearias(id) on delete cascade,
  solicitado_por uuid default auth.uid(),
  status text not null default 'novo'
    check (status in ('novo', 'producao', 'enviado', 'entregue', 'cancelado')),
  responsavel text not null check (length(btrim(responsavel)) between 2 and 120),
  whatsapp text not null check (whatsapp ~ '^[0-9]{10,13}$'),
  cep text not null check (cep ~ '^[0-9]{8}$'),
  endereco_entrega text not null check (length(btrim(endereco_entrega)) between 5 and 300),
  link_google text check (link_google is null or length(link_google) <= 500),
  instagram text check (instagram is null or length(instagram) <= 100),
  observacoes text check (observacoes is null or length(observacoes) <= 1000),
  codigo_rastreio text check (codigo_rastreio is null or length(codigo_rastreio) <= 60)
);

create index if not exists pedidos_placa_barbearia_idx on public.pedidos_placa (barbearia_id);
create index if not exists pedidos_placa_status_idx on public.pedidos_placa (status);

alter table public.pedidos_placa enable row level security;

-- equipe interna: vê e atualiza tudo
drop policy if exists pedidos_placa_equipe on public.pedidos_placa;
create policy pedidos_placa_equipe on public.pedidos_placa
  for all to authenticated
  using (public.eh_equipe_interna())
  with check (public.eh_equipe_interna());

-- barbearia: só lê os próprios pedidos (o pedido é criado pela função abaixo)
drop policy if exists pedidos_placa_barbearia_le on public.pedidos_placa;
create policy pedidos_placa_barbearia_le on public.pedidos_placa
  for select to authenticated
  using (barbearia_id in (select public.minhas_barbearias()));

create or replace function public.pedidos_placa_atualizado()
returns trigger language plpgsql as $$
begin
  new.atualizado_em := now();
  return new;
end $$;

drop trigger if exists pedidos_placa_atualizado on public.pedidos_placa;
create trigger pedidos_placa_atualizado before update on public.pedidos_placa
  for each row execute function public.pedidos_placa_atualizado();

-- Só o dono (acesso admin) pede. Se já houver um pedido em aberto, devolve
-- ele em vez de criar outro.
create or replace function public.solicitar_placa(
  p_responsavel text,
  p_whatsapp text,
  p_cep text,
  p_endereco text,
  p_link_google text default null,
  p_instagram text default null,
  p_observacoes text default null
) returns public.pedidos_placa
language plpgsql security definer set search_path = public as $$
declare
  v_barbearia bigint;
  v_pedido public.pedidos_placa;
  v_whats text := regexp_replace(coalesce(p_whatsapp, ''), '\D', '', 'g');
begin
  select barbearia_id into v_barbearia
    from profissionais
   where auth_user_id = auth.uid() and acesso = 'admin'
   limit 1;
  if v_barbearia is null then
    raise exception 'Só o dono da barbearia pode solicitar a placa.';
  end if;

  select * into v_pedido from pedidos_placa
   where barbearia_id = v_barbearia and status in ('novo', 'producao', 'enviado')
   order by criado_em desc limit 1;
  if found then
    return v_pedido;
  end if;

  if length(v_whats) in (10, 11) then
    v_whats := '55' || v_whats;
  end if;

  insert into pedidos_placa (barbearia_id, responsavel, whatsapp, cep, endereco_entrega,
                             link_google, instagram, observacoes)
  values (v_barbearia, btrim(p_responsavel), v_whats,
          regexp_replace(coalesce(p_cep, ''), '\D', '', 'g'), btrim(p_endereco),
          nullif(btrim(coalesce(p_link_google, '')), ''),
          nullif(btrim(coalesce(p_instagram, '')), ''),
          nullif(btrim(coalesce(p_observacoes, '')), ''))
  returning * into v_pedido;
  return v_pedido;
end $$;

revoke all on function public.solicitar_placa(text, text, text, text, text, text, text) from public, anon;
grant execute on function public.solicitar_placa(text, text, text, text, text, text, text) to authenticated;
