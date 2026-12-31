-- 0027: the store screen names the man, not his address
--
-- The day's report already resolves the recorder's name inside
-- warehouse_daily_report(); the screen reads warehouse_state() and still printed
-- the address on the movement card. `profiles` is readable own-row only, so the
-- screen cannot join it itself: this function is security definer and returns
-- the name beside the address for each movement and each request, and the screen
-- falls back to the address when a profile has no name.
--
-- Same shape as before, one field added per row; nothing else changes.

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
                'created_by_name', (select nullif(btrim(p.full_name), '') from public.profiles p where p.id = m.created_by),
                'void_of', m.void_of, 'void_reason', m.void_reason, 'request_id', m.request_id,
                'voided', exists (select 1 from public.warehouse_movements v where v.void_of = m.id),
                'pending_request', exists (
                    select 1 from public.warehouse_requests r
                    where r.movement_id = m.id and r.status = 'pending'
                )
            ) order by m.created_at desc)
            from (
                select * from public.warehouse_movements mm
                where mm.org_id = v_org
                order by mm.created_at desc
                limit greatest(coalesce(p_limit, 200), 1)
            ) m
            join public.warehouse_items i on i.id = m.item_id
        ), '[]'::jsonb),
        'requests', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', r.id, 'movement_id', r.movement_id, 'reason', r.reason,
                'proposed', r.proposed, 'status', r.status,
                'created_by_email', r.created_by_email, 'created_at', r.created_at,
                'created_by_name', (select nullif(btrim(p.full_name), '') from public.profiles p where p.id = r.created_by),
                'decided_by_email', r.decided_by_email, 'decided_at', r.decided_at,
                'decided_by_name', (select nullif(btrim(p.full_name), '') from public.profiles p where p.id = r.decided_by),
                'decision_note', r.decision_note,
                'item', i.name, 'unit', i.unit, 'kind', m.kind, 'qty', m.qty,
                'engineer', m.engineer, 'place', m.place, 'occurred_on', m.occurred_on
            ) order by r.created_at desc)
            from (
                select * from public.warehouse_requests rr
                where rr.org_id = v_org
                order by rr.created_at desc
                limit 50
            ) r
            join public.warehouse_movements m on m.id = r.movement_id
            join public.warehouse_items i on i.id = m.item_id
        ), '[]'::jsonb)
    ) into v;

    return v;
end;
$$;

revoke all on function public.warehouse_state(integer) from anon;
grant execute on function public.warehouse_state(integer) to authenticated;
