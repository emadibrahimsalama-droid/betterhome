-- The approval queue. A storekeeper who sees a wrong movement cannot fix it and
-- cannot cancel it: he asks, with a reason and the corrected values, and the
-- request sits in the owner's list. Nothing in the ledger changes until the
-- owner approves. An approval writes the correction as new rows (the original
-- is voided, the corrected movement is added), so both stay visible with who
-- did what and when.

create table if not exists public.warehouse_requests (
    id               uuid primary key default gen_random_uuid(),
    org_id           uuid not null references public.organisations (id) on delete cascade,
    movement_id      uuid not null references public.warehouse_movements (id),
    reason           text not null,
    proposed         jsonb not null default '{}'::jsonb,
    status           text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
    created_by       uuid not null references auth.users (id),
    created_by_email text,
    created_at       timestamptz not null default now(),
    decided_by       uuid references auth.users (id),
    decided_by_email text,
    decided_at       timestamptz,
    decision_note    text,
    constraint warehouse_requests_reason check (length(btrim(reason)) >= 3)
);

create unique index if not exists warehouse_requests_one_pending
    on public.warehouse_requests (movement_id) where status = 'pending';
create index if not exists warehouse_requests_org_idx
    on public.warehouse_requests (org_id, status, created_at desc);

alter table public.warehouse_movements
    add column if not exists request_id uuid references public.warehouse_requests (id);

alter table public.warehouse_requests enable row level security;

drop policy if exists warehouse_requests_select_member on public.warehouse_requests;
create policy warehouse_requests_select_member on public.warehouse_requests
    for select to authenticated using (public.is_org_member(org_id));

revoke insert, update, delete, truncate on public.warehouse_requests from authenticated, anon;
grant select on public.warehouse_requests to authenticated;

-- --------------------------------------------------------------- the ask
create or replace function public.warehouse_request_change(
    p_movement_id uuid,
    p_reason text,
    p_qty numeric default null,
    p_engineer text default null,
    p_place text default null,
    p_note text default null,
    p_occurred_on date default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
    v_row public.warehouse_movements;
    v_proposed jsonb := '{}'::jsonb;
    v_id uuid;
    v_email text;
begin
    v_org := public.warehouse_guard(true);

    if length(btrim(coalesce(p_reason, ''))) < 3 then
        raise exception 'اكتب سبب الطلب' using errcode = '22023';
    end if;

    select * into v_row from public.warehouse_movements m
    where m.id = p_movement_id and m.org_id = v_org;
    if v_row.id is null then
        raise exception 'الحركة مش موجودة' using errcode = 'P0002';
    end if;
    if v_row.kind = 'void' then
        raise exception 'مش ينفع تطلب تعديل على إلغاء' using errcode = '22023';
    end if;
    if exists (select 1 from public.warehouse_movements m where m.void_of = v_row.id) then
        raise exception 'الحركة دي ملغية بالفعل' using errcode = '22023';
    end if;
    if exists (select 1 from public.warehouse_requests r where r.movement_id = v_row.id and r.status = 'pending') then
        raise exception 'فيه طلب مفتوح على الحركة دي' using errcode = '22023';
    end if;

    if p_qty is not null then
        if p_qty <= 0 then
            raise exception 'الكمية المصححة لازم تكون أكبر من صفر' using errcode = '22023';
        end if;
        v_proposed := v_proposed || jsonb_build_object('qty', round(p_qty, 3));
    end if;
    if nullif(btrim(coalesce(p_engineer, '')), '') is not null then
        v_proposed := v_proposed || jsonb_build_object('engineer', btrim(p_engineer));
    end if;
    if nullif(btrim(coalesce(p_place, '')), '') is not null then
        v_proposed := v_proposed || jsonb_build_object('place', btrim(p_place));
    end if;
    if nullif(btrim(coalesce(p_note, '')), '') is not null then
        v_proposed := v_proposed || jsonb_build_object('note', btrim(p_note));
    end if;
    if p_occurred_on is not null then
        v_proposed := v_proposed || jsonb_build_object('occurred_on', p_occurred_on);
    end if;

    select u.email into v_email from auth.users u where u.id = auth.uid();

    insert into public.warehouse_requests (org_id, movement_id, reason, proposed, created_by, created_by_email)
    values (v_org, v_row.id, btrim(p_reason), v_proposed, auth.uid(), v_email)
    returning id into v_id;

    return jsonb_build_object('id', v_id);
end;
$$;

-- ------------------------------------------------------------ the decision
create or replace function public.warehouse_decide_request(
    p_request_id uuid,
    p_approve boolean,
    p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
    v_req public.warehouse_requests;
    v_row public.warehouse_movements;
    v_email text;
    v_qty numeric;
    v_note text;
begin
    v_org := public.my_org_id();
    if v_org is null or not public.is_org_owner(v_org) then
        raise exception 'الموافقة على المالك بس' using errcode = '42501';
    end if;

    select * into v_req from public.warehouse_requests r
    where r.id = p_request_id and r.org_id = v_org;
    if v_req.id is null then
        raise exception 'الطلب مش موجود' using errcode = 'P0002';
    end if;
    if v_req.status <> 'pending' then
        raise exception 'الطلب ده اتحسم قبل كده' using errcode = '22023';
    end if;

    select u.email into v_email from auth.users u where u.id = auth.uid();

    if coalesce(p_approve, false) then
        select * into v_row from public.warehouse_movements m where m.id = v_req.movement_id;
        if v_row.id is null then
            raise exception 'الحركة الأصلية مش موجودة' using errcode = 'P0002';
        end if;
        v_note := 'تصحيح معتمد: ' || v_req.reason;

        -- the original is cancelled, never rewritten
        insert into public.warehouse_movements (
            org_id, item_id, kind, direction, qty, engineer, place, note, occurred_on,
            void_of, void_reason, created_by, created_by_email, request_id
        ) values (
            v_org, v_row.item_id, 'void',
            case when v_row.direction = 1 then -1 else 1 end,
            v_row.qty, v_row.engineer, v_row.place, v_row.note, current_date,
            v_row.id, v_note, auth.uid(), v_email, v_req.id
        );

        -- and the corrected movement is a new row, so the history stays whole
        if v_req.proposed <> '{}'::jsonb then
            v_qty := coalesce((v_req.proposed ->> 'qty')::numeric, v_row.qty);
            if v_qty <= 0 then
                raise exception 'الكمية المصححة لازم تكون أكبر من صفر' using errcode = '22023';
            end if;
            insert into public.warehouse_movements (
                org_id, item_id, kind, direction, qty, engineer, place, note, occurred_on,
                created_by, created_by_email, request_id
            ) values (
                v_org, v_row.item_id, v_row.kind, v_row.direction, round(v_qty, 3),
                coalesce(v_req.proposed ->> 'engineer', v_row.engineer),
                coalesce(v_req.proposed ->> 'place', v_row.place),
                coalesce(v_req.proposed ->> 'note', v_row.note),
                coalesce((v_req.proposed ->> 'occurred_on')::date, v_row.occurred_on),
                auth.uid(), v_email, v_req.id
            );
        end if;
    end if;

    update public.warehouse_requests r set
        status = case when coalesce(p_approve, false) then 'approved' else 'rejected' end,
        decided_by = auth.uid(),
        decided_by_email = v_email,
        decided_at = now(),
        decision_note = nullif(btrim(coalesce(p_note, '')), '')
    where r.id = v_req.id;

    return jsonb_build_object('id', v_req.id, 'approved', coalesce(p_approve, false));
end;
$$;

revoke all on function public.warehouse_request_change(uuid, text, numeric, text, text, text, date) from anon;
revoke all on function public.warehouse_decide_request(uuid, boolean, text) from anon;
grant execute on function public.warehouse_request_change(uuid, text, numeric, text, text, text, date) to authenticated;
grant execute on function public.warehouse_decide_request(uuid, boolean, text) to authenticated;

-- ------------------------------------------------ the store screen payload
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
                'decided_by_email', r.decided_by_email, 'decided_at', r.decided_at,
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
