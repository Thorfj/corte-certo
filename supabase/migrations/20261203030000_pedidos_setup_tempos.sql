-- ============================================================
-- Ordens de serviço: marca quando cada ordem entrou em andamento,
-- foi concluída ou cancelada, para os relatórios de tempo de espera
-- (CRM 2.0 › Relatórios). liberado_em já vem do "Liberar acesso".
-- ============================================================
alter table public.pedidos_setup
  add column if not exists iniciado_em timestamptz,
  add column if not exists concluido_em timestamptz,
  add column if not exists cancelado_em timestamptz;

create or replace function public.pedidos_setup_marcar_tempos()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if new.status is distinct from old.status then
    if new.status in ('em_andamento', 'concluido') and new.iniciado_em is null then
      new.iniciado_em := now();
    end if;
    if new.status = 'concluido' and new.concluido_em is null then
      new.concluido_em := coalesce(new.liberado_em, now());
    end if;
    if new.status = 'cancelado' and new.cancelado_em is null then
      new.cancelado_em := now();
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_pedidos_setup_tempos on public.pedidos_setup;
create trigger trg_pedidos_setup_tempos
  before update of status on public.pedidos_setup
  for each row execute function public.pedidos_setup_marcar_tempos();

-- ordens que já existiam
update public.pedidos_setup set cancelado_em = coalesce(avisado_em, criado_em)
  where status = 'cancelado' and cancelado_em is null;
update public.pedidos_setup set concluido_em = coalesce(liberado_em, criado_em), iniciado_em = coalesce(iniciado_em, liberado_em, criado_em)
  where status = 'concluido' and concluido_em is null;
update public.pedidos_setup set iniciado_em = criado_em
  where status = 'em_andamento' and iniciado_em is null;
