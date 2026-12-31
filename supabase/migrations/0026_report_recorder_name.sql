-- 0026: the report names the man who recorded the movement
--
-- The movement row printed his email address where a person belongs. The
-- profile holds his name, so the day's report resolves it once and the PDF and
-- the workbook print «عماد ابراهيم سلامه», falling back to the address only
-- when no name was ever filled in.
--
-- Same pass, one wrong number fixed: «فروق في الجرد» counted every item that
-- was counted at something other than zero, not every item whose count
-- disagreed with the ledger. Counting an empty item at 0 was reported as a
-- variance, and an item counted exactly right at 0 was reported as one too.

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
                'id', i.id,
                'name', i.name, 'unit', i.unit, 'category', i.category,
                'opening', coalesce(op.qty, 0),
                'in', coalesce(inn.qty, 0),
                'out', coalesce(outt.qty, 0),
                'closing', coalesce(op.qty, 0) + coalesce(inn.qty, 0) - coalesce(outt.qty, 0),
                'moved', coalesce(inn.qty, 0) + coalesce(outt.qty, 0),
                'counted', c.counted,
                'variance', case when c.counted is null then null
                                 else c.counted - (coalesce(op.qty, 0) + coalesce(inn.qty, 0) - coalesce(outt.qty, 0)) end,
                'count_note', c.note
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
            left join public.warehouse_counts c on c.item_id = i.id and c.org_id = v_org and c.on_date = v_on
            where i.archived_at is null
               or exists (select 1 from public.warehouse_movements m where m.item_id = i.id and m.occurred_on = v_on)
        ), '[]'::jsonb),
        'movements', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', m.id,
                'item', i.name, 'unit', i.unit, 'kind', m.kind, 'qty', m.qty,
                'engineer', m.engineer, 'place', m.place, 'supplier', m.supplier,
                'note', m.note, 'occurred_on', m.occurred_on, 'created_at', m.created_at,
                'created_by_email', m.created_by_email,
                'created_by_name', (select nullif(btrim(p.full_name), '') from public.profiles p where p.id = m.created_by),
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
            'out', (select count(*) from public.warehouse_movements m where m.org_id = v_org and m.occurred_on = v_on and m.direction = -1),
            'counted', (select count(*) from public.warehouse_counts c where c.org_id = v_org and c.on_date = v_on),
            'variances', (
                select count(*)
                from public.warehouse_counts c
                where c.org_id = v_org and c.on_date = v_on
                  and c.counted <> (
                      coalesce((select sum(m.direction * m.qty) from public.warehouse_movements m
                                where m.item_id = c.item_id and m.org_id = v_org and m.occurred_on < v_on), 0)
                      + coalesce((select sum(m.qty) from public.warehouse_movements m
                                  where m.item_id = c.item_id and m.org_id = v_org and m.occurred_on = v_on and m.direction = 1), 0)
                      - coalesce((select sum(m.qty) from public.warehouse_movements m
                                  where m.item_id = c.item_id and m.org_id = v_org and m.occurred_on = v_on and m.direction = -1), 0)
                  )
            )
        )
    ) into v;

    return v;
end;
$$;

grant execute on function public.warehouse_daily_report(date) to authenticated;
