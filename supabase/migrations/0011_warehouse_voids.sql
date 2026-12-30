-- Corrections shown as corrections. A void used to fold into the balance as if
-- it were a delivery (or an issue), which made a cancelled issue look like
-- material that came in. The balance stays the same, but the report now says
-- what really happened: delivered, issued, and cancelled separately.

drop view if exists public.warehouse_balances;

create view public.warehouse_balances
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
    coalesce(sum(case when m.kind = 'in' then m.qty end), 0)::numeric(14, 3)                 as delivered,
    coalesce(sum(case when m.kind = 'out' then m.qty end), 0)::numeric(14, 3)                as issued,
    coalesce(sum(case when m.kind = 'void' and m.direction = 1 then m.qty end), 0)::numeric(14, 3)  as returned,
    coalesce(sum(case when m.kind = 'void' and m.direction = -1 then m.qty end), 0)::numeric(14, 3) as cancelled,
    coalesce(sum(m.direction * m.qty), 0)::numeric(14, 3)                                    as remaining,
    count(m.id)                                                                              as movements,
    max(m.created_at)                                                                        as last_movement_at
from public.warehouse_items i
left join public.warehouse_movements m on m.item_id = i.id
group by i.id;

revoke all on public.warehouse_balances from anon;
grant select on public.warehouse_balances to authenticated;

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
        'job', (select m.job from public.memberships m where m.org_id = v_org and m.user_id = auth.uid()),
        'can_write', public.is_org_owner(v_org) or coalesce((
            select m.job = 'storekeeper' from public.memberships m
            where m.org_id = v_org and m.user_id = auth.uid()
        ), false),
        'today', current_date,
        'items', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', b.id, 'name', b.name, 'unit', b.unit, 'category', b.category,
                'min_qty', b.min_qty, 'archived_at', b.archived_at,
                'delivered', b.delivered, 'issued', b.issued,
                'returned', b.returned, 'cancelled', b.cancelled,
                'remaining', b.remaining,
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
                'returned', coalesce(ret.qty, 0),
                'cancelled', coalesce(can.qty, 0),
                'closing', coalesce(op.qty, 0) + coalesce(inn.qty, 0) + coalesce(ret.qty, 0)
                           - coalesce(outt.qty, 0) - coalesce(can.qty, 0),
                'moved', coalesce(inn.qty, 0) + coalesce(outt.qty, 0)
                         + coalesce(ret.qty, 0) + coalesce(can.qty, 0)
            ) order by i.name)
            from public.warehouse_items i
            left join (
                select m.item_id, sum(m.direction * m.qty) as qty
                from public.warehouse_movements m
                where m.org_id = v_org and m.occurred_on < v_on
                group by m.item_id
            ) op on op.item_id = i.id
            left join (
                select m.item_id, sum(m.qty) as qty from public.warehouse_movements m
                where m.org_id = v_org and m.occurred_on = v_on and m.kind = 'in'
                group by m.item_id
            ) inn on inn.item_id = i.id
            left join (
                select m.item_id, sum(m.qty) as qty from public.warehouse_movements m
                where m.org_id = v_org and m.occurred_on = v_on and m.kind = 'out'
                group by m.item_id
            ) outt on outt.item_id = i.id
            left join (
                select m.item_id, sum(m.qty) as qty from public.warehouse_movements m
                where m.org_id = v_org and m.occurred_on = v_on and m.kind = 'void' and m.direction = 1
                group by m.item_id
            ) ret on ret.item_id = i.id
            left join (
                select m.item_id, sum(m.qty) as qty from public.warehouse_movements m
                where m.org_id = v_org and m.occurred_on = v_on and m.kind = 'void' and m.direction = -1
                group by m.item_id
            ) can on can.item_id = i.id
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
            'in', (select count(*) from public.warehouse_movements m where m.org_id = v_org and m.occurred_on = v_on and m.kind = 'in'),
            'out', (select count(*) from public.warehouse_movements m where m.org_id = v_org and m.occurred_on = v_on and m.kind = 'out'),
            'void', (select count(*) from public.warehouse_movements m where m.org_id = v_org and m.occurred_on = v_on and m.kind = 'void')
        )
    ) into v;

    return v;
end;
$$;

revoke all on function public.warehouse_state(integer) from anon;
revoke all on function public.warehouse_daily_report(date) from anon;
grant execute on function public.warehouse_state(integer) to authenticated;
grant execute on function public.warehouse_daily_report(date) to authenticated;
