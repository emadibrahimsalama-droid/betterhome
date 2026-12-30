-- Warehouse (إدارة المخازن): the company store, kept as a ledger.
--
-- The point of this module is trust, not bookkeeping: the balance of an item is
-- never a number somebody types. It is always the sum of every movement ever
-- recorded for that item, and a movement is written once and never edited or
-- deleted by anyone. A mistake is corrected by the owner with a void movement
-- that points at the original, so the original stays visible with its author,
-- its time and the reason it was cancelled.
--
-- Writes go through security-definer functions and the tables have no insert,
-- update or delete grant for signed-in users, so the browser cannot rewrite
-- history even if somebody tampers with the app.

-- ---------------------------------------------------------------- settings
-- Who may record a movement. The owner can close entry to himself at any time;
-- the default lets the engineers record what they take out, which is the point
-- of the module.
alter table public.organisations
    add column if not exists warehouse_member_entry boolean not null default true;

-- ------------------------------------------------------------------- items
create table if not exists public.warehouse_items (
    id          uuid primary key default gen_random_uuid(),
    org_id      uuid not null references public.organisations (id) on delete cascade,
    name        text not null,
    unit        text not null default 'قطعة',
    category    text,
    min_qty     numeric(14, 3),
    notes       text,
    created_by  uuid not null references auth.users (id),
    created_at  timestamptz not null default now(),
    archived_at timestamptz,
    constraint warehouse_items_name_not_blank check (length(btrim(name)) > 0),
    constraint warehouse_items_unit_not_blank check (length(btrim(unit)) > 0)
);

create unique index if not exists warehouse_items_name_uniq
    on public.warehouse_items (org_id, lower(btrim(name)), lower(btrim(unit)));
create index if not exists warehouse_items_org_idx on public.warehouse_items (org_id, archived_at, name);

-- --------------------------------------------------------------- movements
-- direction is stored so the balance is a plain sum: a delivery adds, an issue
-- subtracts, and a void subtracts the delivery it cancels or adds back the
-- material it returns. Nothing about a movement is ever updated afterwards.
create table if not exists public.warehouse_movements (
    id            uuid primary key default gen_random_uuid(),
    org_id        uuid not null references public.organisations (id) on delete cascade,
    item_id       uuid not null references public.warehouse_items (id) on delete restrict,
    kind          text not null check (kind in ('in', 'out', 'void')),
    direction     smallint not null check (direction in (-1, 1)),
    qty           numeric(14, 3) not null check (qty > 0),
    engineer      text,
    place         text,
    supplier      text,
    note          text,
    occurred_on   date not null default current_date,
    void_of       uuid references public.warehouse_movements (id),
    void_reason   text,
    created_by    uuid not null references auth.users (id),
    created_by_email text,
    created_at    timestamptz not null default now(),
    constraint warehouse_void_shape check (
        (kind = 'void' and void_of is not null and void_reason is not null)
        or (kind <> 'void' and void_of is null)
    )
);

create index if not exists warehouse_movements_item_idx on public.warehouse_movements (item_id, occurred_on desc, created_at desc);
create index if not exists warehouse_movements_org_idx on public.warehouse_movements (org_id, occurred_on desc, created_at desc);

-- ---------------------------------------------------------------- balances
-- delivered = everything that came in, issued = everything that went out,
-- remaining = delivered - issued. A void counts on the side it corrects.
create or replace view public.warehouse_balances
with (security_invoker = true) as
select
    i.id,
    i.org_id,
    i.name,
    i.unit,
    i.category,
    i.min_qty,
    i.archived_at,
    i.created_at,
    coalesce(sum(case when m.direction = 1 then m.qty end), 0)::numeric(14, 3)  as delivered,
    coalesce(sum(case when m.direction = -1 then m.qty end), 0)::numeric(14, 3) as issued,
    coalesce(sum(m.direction * m.qty), 0)::numeric(14, 3)                      as remaining,
    count(m.id)                                                                as movements,
    max(m.created_at)                                                          as last_movement_at
from public.warehouse_items i
left join public.warehouse_movements m on m.item_id = i.id
group by i.id;

-- ------------------------------------------------------------------- RLS
alter table public.warehouse_items enable row level security;
alter table public.warehouse_movements enable row level security;

-- every member of the company sees the store: transparency is the point
drop policy if exists warehouse_items_select_member on public.warehouse_items;
create policy warehouse_items_select_member on public.warehouse_items
    for select to authenticated using (public.is_org_member(org_id));

drop policy if exists warehouse_movements_select_member on public.warehouse_movements;
create policy warehouse_movements_select_member on public.warehouse_movements
    for select to authenticated using (public.is_org_member(org_id));

-- no direct writes from a client session: the functions below are the only way in
revoke insert, update, delete, truncate on public.warehouse_items from authenticated, anon;
revoke insert, update, delete, truncate on public.warehouse_movements from authenticated, anon;
grant select on public.warehouse_items, public.warehouse_movements to authenticated;
revoke all on public.warehouse_balances from anon;
grant select on public.warehouse_balances to authenticated;

-- -------------------------------------------------------------- guard rails
create or replace function public.warehouse_guard(p_write boolean default false)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
    v_owner boolean;
    v_entry boolean;
begin
    v_org := public.my_org_id();
    if v_org is null or not public.is_org_member(v_org) then
        raise exception 'مش عضو في الشركة' using errcode = '42501';
    end if;
    if p_write then
        v_owner := public.is_org_owner(v_org);
        select coalesce(o.warehouse_member_entry, true) into v_entry
        from public.organisations o where o.id = v_org;
        if not v_owner and not coalesce(v_entry, true) then
            raise exception 'تسجيل الحركات مقفول للمالك بس' using errcode = '42501';
        end if;
    end if;
    return v_org;
end;
$$;

create or replace function public.warehouse_add_item(
    p_name text,
    p_unit text default 'قطعة',
    p_category text default null,
    p_min_qty numeric default null,
    p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
    v_name text := btrim(coalesce(p_name, ''));
    v_unit text := btrim(coalesce(p_unit, ''));
    v_id uuid;
begin
    v_org := public.warehouse_guard(true);
    if length(v_name) < 2 then
        raise exception 'اكتب اسم الصنف' using errcode = '22023';
    end if;
    if length(v_unit) < 1 then
        raise exception 'اكتب وحدة القياس' using errcode = '22023';
    end if;

    insert into public.warehouse_items (org_id, name, unit, category, min_qty, notes, created_by)
    values (v_org, v_name, v_unit, nullif(btrim(coalesce(p_category, '')), ''), p_min_qty, nullif(btrim(coalesce(p_notes, '')), ''), auth.uid())
    on conflict (org_id, lower(btrim(name)), lower(btrim(unit))) do nothing
    returning id into v_id;

    if v_id is null then
        select i.id into v_id from public.warehouse_items i
        where i.org_id = v_org and lower(btrim(i.name)) = lower(v_name) and lower(btrim(i.unit)) = lower(v_unit);
        return jsonb_build_object('id', v_id, 'existing', true);
    end if;

    return jsonb_build_object('id', v_id, 'existing', false);
end;
$$;

-- an item's name, unit or minimum level can be corrected; it never touches a
-- movement. Deleting an item is not offered: it is archived instead.
create or replace function public.warehouse_update_item(
    p_id uuid,
    p_name text default null,
    p_unit text default null,
    p_category text default null,
    p_min_qty numeric default null,
    p_archived boolean default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
begin
    v_org := public.my_org_id();
    if v_org is null or not public.is_org_owner(v_org) then
        raise exception 'التعديل على المالك بس' using errcode = '42501';
    end if;

    update public.warehouse_items i set
        name = coalesce(nullif(btrim(coalesce(p_name, '')), ''), i.name),
        unit = coalesce(nullif(btrim(coalesce(p_unit, '')), ''), i.unit),
        category = coalesce(nullif(btrim(coalesce(p_category, '')), ''), i.category),
        min_qty = coalesce(p_min_qty, i.min_qty),
        archived_at = case when p_archived is null then i.archived_at when p_archived then now() else null end
    where i.id = p_id and i.org_id = v_org;

    return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.warehouse_add_movement(
    p_item_id uuid,
    p_kind text,
    p_qty numeric,
    p_engineer text default null,
    p_place text default null,
    p_supplier text default null,
    p_note text default null,
    p_on date default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
    v_item public.warehouse_items;
    v_remaining numeric;
    v_id uuid;
    v_email text;
    v_qty numeric := round(coalesce(p_qty, 0), 3);
begin
    v_org := public.warehouse_guard(true);

    if p_kind not in ('in', 'out') then
        raise exception 'نوع الحركة غلط' using errcode = '22023';
    end if;
    if v_qty <= 0 then
        raise exception 'الكمية لازم تكون أكبر من صفر' using errcode = '22023';
    end if;

    select * into v_item from public.warehouse_items i where i.id = p_item_id and i.org_id = v_org;
    if v_item.id is null then
        raise exception 'الصنف مش موجود في مخزن الشركة' using errcode = 'P0002';
    end if;
    if v_item.archived_at is not null then
        raise exception 'الصنف ده مؤرشف' using errcode = '22023';
    end if;

    if p_kind = 'out' then
        if length(btrim(coalesce(p_engineer, ''))) < 2 then
            raise exception 'اكتب اسم المهندس اللي استلم' using errcode = '22023';
        end if;
        if length(btrim(coalesce(p_place, ''))) < 2 then
            raise exception 'اكتب مكان الصرف' using errcode = '22023';
        end if;
        select coalesce(sum(m.direction * m.qty), 0) into v_remaining
        from public.warehouse_movements m where m.item_id = v_item.id;
        if v_qty > v_remaining then
            raise exception 'الرصيد المتبقي % % بس، مش ينفع نصرف %', v_remaining, v_item.unit, v_qty using errcode = '22023';
        end if;
    end if;

    select u.email into v_email from auth.users u where u.id = auth.uid();

    insert into public.warehouse_movements (
        org_id, item_id, kind, direction, qty, engineer, place, supplier, note, occurred_on, created_by, created_by_email
    ) values (
        v_org, v_item.id, p_kind, case when p_kind = 'in' then 1 else -1 end, v_qty,
        nullif(btrim(coalesce(p_engineer, '')), ''),
        nullif(btrim(coalesce(p_place, '')), ''),
        nullif(btrim(coalesce(p_supplier, '')), ''),
        nullif(btrim(coalesce(p_note, '')), ''),
        coalesce(p_on, current_date),
        auth.uid(), v_email
    ) returning id into v_id;

    return jsonb_build_object('id', v_id, 'remaining', (select coalesce(sum(m.direction * m.qty), 0) from public.warehouse_movements m where m.item_id = v_item.id));
end;
$$;

-- the owner's correction: the original stays, a void movement cancels it
create or replace function public.warehouse_void_movement(p_movement_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
    v_row public.warehouse_movements;
    v_id uuid;
    v_email text;
begin
    v_org := public.my_org_id();
    if v_org is null or not public.is_org_owner(v_org) then
        raise exception 'الإلغاء على المالك بس' using errcode = '42501';
    end if;
    if length(btrim(coalesce(p_reason, ''))) < 3 then
        raise exception 'اكتب سبب الإلغاء' using errcode = '22023';
    end if;

    select * into v_row from public.warehouse_movements m where m.id = p_movement_id and m.org_id = v_org;
    if v_row.id is null then
        raise exception 'الحركة مش موجودة' using errcode = 'P0002';
    end if;
    if v_row.kind = 'void' then
        raise exception 'مش ينفع تلغي إلغاء' using errcode = '22023';
    end if;
    if exists (select 1 from public.warehouse_movements m where m.void_of = v_row.id) then
        raise exception 'الحركة دي ملغية قبل كده' using errcode = '22023';
    end if;

    select u.email into v_email from auth.users u where u.id = auth.uid();

    insert into public.warehouse_movements (
        org_id, item_id, kind, direction, qty, engineer, place, note, occurred_on, void_of, void_reason, created_by, created_by_email
    ) values (
        v_org, v_row.item_id, 'void', case when v_row.direction = 1 then -1 else 1 end, v_row.qty,
        v_row.engineer, v_row.place, v_row.note, current_date, v_row.id, btrim(p_reason), auth.uid(), v_email
    ) returning id into v_id;

    return jsonb_build_object('id', v_id);
end;
$$;

create or replace function public.warehouse_set_member_entry(p_on boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
begin
    v_org := public.my_org_id();
    if v_org is null or not public.is_org_owner(v_org) then
        raise exception 'الإعداد ده على المالك بس' using errcode = '42501';
    end if;
    update public.organisations o set warehouse_member_entry = coalesce(p_on, true) where o.id = v_org;
    return jsonb_build_object('warehouse_member_entry', coalesce(p_on, true));
end;
$$;

-- ------------------------------------------------------------- read paths
-- everything the warehouse screen needs in one round trip
create or replace function public.warehouse_state(p_limit integer default 200)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
    v jsonb;
begin
    v_org := public.warehouse_guard(false);

    select jsonb_build_object(
        'org', (select o.name from public.organisations o where o.id = v_org),
        'is_owner', public.is_org_owner(v_org),
        'member_entry', (select coalesce(o.warehouse_member_entry, true) from public.organisations o where o.id = v_org),
        'today', current_date,
        'items', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', b.id, 'name', b.name, 'unit', b.unit, 'category', b.category,
                'min_qty', b.min_qty, 'archived_at', b.archived_at,
                'delivered', b.delivered, 'issued', b.issued, 'remaining', b.remaining,
                'movements', b.movements, 'last_movement_at', b.last_movement_at
            ) order by coalesce(b.archived_at, 'infinity'::timestamptz), b.name)
            from public.warehouse_balances b where b.org_id = v_org
        ), '[]'::jsonb),
        'movements', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', m.id, 'item_id', m.item_id, 'item', i.name, 'unit', i.unit,
                'kind', m.kind, 'qty', m.qty, 'engineer', m.engineer, 'place', m.place,
                'supplier', m.supplier, 'note', m.note, 'occurred_on', m.occurred_on,
                'created_at', m.created_at, 'created_by_email', m.created_by_email,
                'void_of', m.void_of, 'void_reason', m.void_reason,
                'voided', exists (select 1 from public.warehouse_movements v where v.void_of = m.id)
            ) order by m.created_at desc)
            from (
                select * from public.warehouse_movements mm
                where mm.org_id = v_org
                order by mm.created_at desc
                limit greatest(coalesce(p_limit, 200), 1)
            ) m
            join public.warehouse_items i on i.id = m.item_id
        ), '[]'::jsonb)
    ) into v;

    return v;
end;
$$;

-- the 10 o'clock report: opening balance, what moved today, closing balance
create or replace function public.warehouse_daily_report(p_on date default current_date)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
    v_on date := coalesce(p_on, current_date);
    v jsonb;
begin
    v_org := public.warehouse_guard(false);

    select jsonb_build_object(
        'org', (select o.name from public.organisations o where o.id = v_org),
        'date', v_on,
        'items', coalesce((
            select jsonb_agg(jsonb_build_object(
                'name', i.name, 'unit', i.unit, 'category', i.category,
                'opening', coalesce(op.qty, 0),
                'in', coalesce(inn.qty, 0),
                'out', coalesce(outt.qty, 0),
                'closing', coalesce(op.qty, 0) + coalesce(inn.qty, 0) - coalesce(outt.qty, 0),
                'moved', coalesce(inn.qty, 0) + coalesce(outt.qty, 0)
            ) order by i.name)
            from public.warehouse_items i
            left join (
                select m.item_id, sum(m.direction * m.qty) as qty
                from public.warehouse_movements m
                where m.org_id = v_org and m.occurred_on < v_on
                group by m.item_id
            ) op on op.item_id = i.id
            left join (
                select m.item_id, sum(m.qty) as qty
                from public.warehouse_movements m
                where m.org_id = v_org and m.occurred_on = v_on and m.direction = 1
                group by m.item_id
            ) inn on inn.item_id = i.id
            left join (
                select m.item_id, sum(m.qty) as qty
                from public.warehouse_movements m
                where m.org_id = v_org and m.occurred_on = v_on and m.direction = -1
                group by m.item_id
            ) outt on outt.item_id = i.id
            where i.archived_at is null
               or exists (select 1 from public.warehouse_movements m where m.item_id = i.id and m.occurred_on = v_on)
        ), '[]'::jsonb),
        'movements', coalesce((
            select jsonb_agg(jsonb_build_object(
                'item', i.name, 'unit', i.unit, 'kind', m.kind, 'qty', m.qty,
                'engineer', m.engineer, 'place', m.place, 'supplier', m.supplier,
                'note', m.note, 'occurred_on', m.occurred_on, 'created_at', m.created_at,
                'created_by_email', m.created_by_email,
                'void_reason', m.void_reason
            ) order by m.created_at)
            from public.warehouse_movements m
            join public.warehouse_items i on i.id = m.item_id
            where m.org_id = v_org and m.occurred_on = v_on
        ), '[]'::jsonb),
        'totals', jsonb_build_object(
            'items', (select count(*) from public.warehouse_items i where i.org_id = v_org and i.archived_at is null),
            'movements', (select count(*) from public.warehouse_movements m where m.org_id = v_org and m.occurred_on = v_on),
            'in', (select count(*) from public.warehouse_movements m where m.org_id = v_org and m.occurred_on = v_on and m.direction = 1),
            'out', (select count(*) from public.warehouse_movements m where m.org_id = v_org and m.occurred_on = v_on and m.direction = -1)
        )
    ) into v;

    return v;
end;
$$;

revoke all on function public.warehouse_guard(boolean) from anon;
revoke all on function public.warehouse_add_item(text, text, text, numeric, text) from anon;
revoke all on function public.warehouse_update_item(uuid, text, text, text, numeric, boolean) from anon;
revoke all on function public.warehouse_add_movement(uuid, text, numeric, text, text, text, text, date) from anon;
revoke all on function public.warehouse_void_movement(uuid, text) from anon;
revoke all on function public.warehouse_set_member_entry(boolean) from anon;
revoke all on function public.warehouse_state(integer) from anon;
revoke all on function public.warehouse_daily_report(date) from anon;

grant execute on function public.warehouse_add_item(text, text, text, numeric, text) to authenticated;
grant execute on function public.warehouse_update_item(uuid, text, text, text, numeric, boolean) to authenticated;
grant execute on function public.warehouse_add_movement(uuid, text, numeric, text, text, text, text, date) to authenticated;
grant execute on function public.warehouse_void_movement(uuid, text) to authenticated;
grant execute on function public.warehouse_set_member_entry(boolean) to authenticated;
grant execute on function public.warehouse_state(integer) to authenticated;
grant execute on function public.warehouse_daily_report(date) to authenticated;
