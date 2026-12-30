-- The owner's delete path. A storekeeper can only ask for a correction, but the
-- owner can remove what was entered by mistake: one movement, or an item with
-- everything recorded on it. Deleting really deletes from the store, so the
-- owner's own record keeps a copy of what went, who removed it and when.

create table if not exists public.warehouse_deletions (
    id               uuid primary key default gen_random_uuid(),
    org_id           uuid not null references public.organisations (id) on delete cascade,
    kind             text not null check (kind in ('item', 'movement')),
    label            text,
    payload          jsonb not null default '{}'::jsonb,
    deleted_by       uuid not null references auth.users (id),
    deleted_by_email text,
    deleted_at       timestamptz not null default now()
);

create index if not exists warehouse_deletions_org_idx on public.warehouse_deletions (org_id, deleted_at desc);

alter table public.warehouse_deletions enable row level security;

drop policy if exists warehouse_deletions_owner on public.warehouse_deletions;
create policy warehouse_deletions_owner on public.warehouse_deletions
    for select to authenticated using (public.is_org_owner(org_id));

revoke insert, update, delete, truncate on public.warehouse_deletions from authenticated, anon;
grant select on public.warehouse_deletions to authenticated;

create or replace function public.warehouse_delete_movement(p_movement_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
    v_row public.warehouse_movements;
    v_item public.warehouse_items;
    v_email text;
    v_snapshot jsonb;
begin
    v_org := public.my_org_id();
    if v_org is null or not public.is_org_owner(v_org) then
        raise exception 'الحذف على المالك بس' using errcode = '42501';
    end if;

    select * into v_row from public.warehouse_movements m where m.id = p_movement_id and m.org_id = v_org;
    if v_row.id is null then
        raise exception 'الحركة مش موجودة' using errcode = 'P0002';
    end if;
    select * into v_item from public.warehouse_items i where i.id = v_row.item_id;

    select jsonb_build_object(
        'item', v_item.name, 'unit', v_item.unit, 'kind', v_row.kind, 'qty', v_row.qty,
        'engineer', v_row.engineer, 'place', v_row.place, 'supplier', v_row.supplier,
        'note', v_row.note, 'occurred_on', v_row.occurred_on,
        'created_at', v_row.created_at, 'created_by_email', v_row.created_by_email
    ) into v_snapshot;

    select u.email into v_email from auth.users u where u.id = auth.uid();

    delete from public.warehouse_requests r where r.movement_id = v_row.id;
    delete from public.warehouse_movements m where m.void_of = v_row.id;
    delete from public.warehouse_movements m where m.id = v_row.id;

    insert into public.warehouse_deletions (org_id, kind, label, payload, deleted_by, deleted_by_email)
    values (v_org, 'movement', v_item.name || ' · ' || v_row.kind || ' ' || v_row.qty || ' ' || v_item.unit, v_snapshot, auth.uid(), v_email);

    return jsonb_build_object('ok', true, 'deleted', v_row.id);
end;
$$;

create or replace function public.warehouse_delete_item(p_item_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
    v_item public.warehouse_items;
    v_email text;
    v_count integer;
    v_moves jsonb;
begin
    v_org := public.my_org_id();
    if v_org is null or not public.is_org_owner(v_org) then
        raise exception 'الحذف على المالك بس' using errcode = '42501';
    end if;

    select * into v_item from public.warehouse_items i where i.id = p_item_id and i.org_id = v_org;
    if v_item.id is null then
        raise exception 'الصنف مش موجود' using errcode = 'P0002';
    end if;

    select count(*), coalesce(jsonb_agg(jsonb_build_object(
        'kind', m.kind, 'qty', m.qty, 'engineer', m.engineer, 'place', m.place,
        'note', m.note, 'occurred_on', m.occurred_on, 'created_at', m.created_at,
        'created_by_email', m.created_by_email
    ) order by m.created_at), '[]'::jsonb)
    into v_count, v_moves
    from public.warehouse_movements m where m.item_id = v_item.id;

    select u.email into v_email from auth.users u where u.id = auth.uid();

    delete from public.warehouse_requests r
    where r.movement_id in (select m.id from public.warehouse_movements m where m.item_id = v_item.id);
    delete from public.warehouse_movements m where m.item_id = v_item.id;
    delete from public.warehouse_items i where i.id = v_item.id;

    insert into public.warehouse_deletions (org_id, kind, label, payload, deleted_by, deleted_by_email)
    values (
        v_org, 'item', v_item.name || ' (' || v_item.unit || ')',
        jsonb_build_object('name', v_item.name, 'unit', v_item.unit, 'category', v_item.category,
                           'min_qty', v_item.min_qty, 'movements', v_moves, 'movements_count', v_count),
        auth.uid(), v_email
    );

    return jsonb_build_object('ok', true, 'movements', v_count);
end;
$$;

revoke all on function public.warehouse_delete_movement(uuid) from anon;
revoke all on function public.warehouse_delete_item(uuid) from anon;
grant execute on function public.warehouse_delete_movement(uuid) to authenticated;
grant execute on function public.warehouse_delete_item(uuid) to authenticated;
