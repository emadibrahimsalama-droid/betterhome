-- 0023: the stock count at the end of the day
--
-- The balances the report prints are computed from the ledger. A جرد is the
-- other side of that: what the storekeeper actually counted on the shelf, and
-- the difference between the two. One count per item per day, recorded with who
-- counted it and when, and never allowed to rewrite the ledger: a variance is
-- shown, not applied.

create table if not exists public.warehouse_counts (
    id          uuid primary key default gen_random_uuid(),
    org_id      uuid not null references public.organisations (id) on delete cascade,
    item_id     uuid not null references public.warehouse_items (id) on delete cascade,
    on_date     date not null default current_date,
    counted     numeric(14, 3) not null check (counted >= 0),
    note        text,
    created_by  uuid not null references auth.users (id),
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now(),
    unique (org_id, item_id, on_date)
);

create index if not exists warehouse_counts_day_idx on public.warehouse_counts (org_id, on_date desc);

alter table public.warehouse_counts enable row level security;

drop policy if exists warehouse_counts_select on public.warehouse_counts;
create policy warehouse_counts_select on public.warehouse_counts
    for select to authenticated using (public.is_org_member(org_id));

revoke insert, update, delete, truncate on public.warehouse_counts from authenticated, anon;
grant select on public.warehouse_counts to authenticated;

create or replace function public.warehouse_set_count(
    p_item_id uuid,
    p_counted numeric,
    p_on date default null,
    p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
    v_item public.warehouse_items;
    v_on date := coalesce(p_on, current_date);
    v_counted numeric := round(coalesce(p_counted, 0), 3);
    v_id uuid;
begin
    v_org := public.warehouse_guard(true);
    select * into v_item from public.warehouse_items i where i.id = p_item_id and i.org_id = v_org;
    if v_item.id is null then
        raise exception 'الصنف مش موجود في شركتك' using errcode = '42501';
    end if;
    if v_counted < 0 then
        raise exception 'الكمية المجرودة مش ينفع تكون بالسالب' using errcode = '22023';
    end if;
    insert into public.warehouse_counts (org_id, item_id, on_date, counted, note, created_by)
    values (v_org, p_item_id, v_on, v_counted, nullif(btrim(coalesce(p_note, '')), ''), auth.uid())
    on conflict (org_id, item_id, on_date) do update
        set counted = excluded.counted,
            note = excluded.note,
            created_by = excluded.created_by,
            updated_at = now()
    returning id into v_id;
    return jsonb_build_object('id', v_id, 'item_id', p_item_id, 'counted', v_counted, 'on_date', v_on);
end;
$$;

grant execute on function public.warehouse_set_count(uuid, numeric, date, text) to authenticated;

-- the day's report, now with the count and the variance against it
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
            'variances', (select count(*) from public.warehouse_counts c where c.org_id = v_org and c.on_date = v_on and c.counted <> 0)
        )
    ) into v;

    return v;
end;
$$;

grant execute on function public.warehouse_daily_report(date) to authenticated;
