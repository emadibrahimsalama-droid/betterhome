-- The cost of what actually happened, project by project.
--
-- Until now the warehouse held quantities and no money: a صرف said who took the
-- material and where, but not which project it went to and not what it cost. A
-- takeoff can only be judged against a real cost when an issue names its project
-- and carries the price of the batch it came from.
--
-- This migration adds that link and that price, a place for the labour and the
-- other expenses he enters, and one function that puts the two sides together:
-- the takeoff total the app already stores on the project, and the actual cost
-- built from issues, labour and expenses.

-- ------------------------------------------------------- the project link
alter table public.warehouse_movements
    add column if not exists project_id uuid references public.projects (id) on delete set null;

-- the purchase price of that batch, on a delivery. An issue is valued at the
-- price of the batch it came from, oldest batch first (FIFO), and falls back to
-- the item's stored price when a delivery was entered without one
alter table public.warehouse_movements
    add column if not exists unit_price numeric(14, 4);

alter table public.warehouse_items
    add column if not exists price numeric(14, 4);

create index if not exists warehouse_movements_project_idx
    on public.warehouse_movements (project_id, occurred_on desc, created_at desc);

-- ------------------------------------------------- labour and other expenses
-- One table, two kinds: مصنعية and مصروف. Both are a simple entry — date, what
-- it was for, the amount, and who was paid — because that is how he records
-- them. Both are what he actually paid, never what the takeoff expected.
create table if not exists public.project_expenses (
    id          uuid primary key default gen_random_uuid(),
    org_id      uuid not null references public.organisations (id) on delete cascade,
    project_id  uuid not null references public.projects (id) on delete cascade,
    kind        text not null check (kind in ('labour', 'expense')),
    label       text not null,
    paid_to     text,
    amount      numeric(14, 2) not null check (amount > 0),
    spent_on    date not null default current_date,
    note        text,
    created_by  uuid not null references auth.users (id),
    created_by_email text,
    created_at  timestamptz not null default now(),
    constraint project_expenses_label_not_blank check (length(btrim(label)) > 0)
);

create index if not exists project_expenses_project_idx
    on public.project_expenses (project_id, spent_on desc, created_at desc);
create index if not exists project_expenses_org_idx
    on public.project_expenses (org_id, spent_on desc);

alter table public.project_expenses enable row level security;

-- the company reads its own costs; the owner and a manager see every project in
-- it, a member sees the projects that are theirs
drop policy if exists project_expenses_select on public.project_expenses;
create policy project_expenses_select on public.project_expenses
    for select to authenticated
    using (
        public.is_org_member(org_id)
        and exists (
            select 1 from public.projects p
            where p.id = project_id
              and (p.owner_id = auth.uid() or public.is_org_manager(p.org_id))
        )
    );

drop policy if exists project_expenses_insert on public.project_expenses;
create policy project_expenses_insert on public.project_expenses
    for insert to authenticated
    with check (
        created_by = auth.uid()
        and exists (
            select 1 from public.projects p
            where p.id = project_id
              and (p.owner_id = auth.uid() or public.is_org_manager(p.org_id))
        )
    );

drop policy if exists project_expenses_delete on public.project_expenses;
create policy project_expenses_delete on public.project_expenses
    for delete to authenticated
    using (created_by = auth.uid() or public.is_org_manager(org_id));

grant select, insert, delete on public.project_expenses to authenticated;

-- --------------------------------------------- what an issue actually cost
-- FIFO over the deliveries of one item: every issue takes the oldest batch that
-- is still there. Done as ranges rather than a loop — each delivery covers the
-- quantity from its own start to its end in the item's running total, each issue
-- covers its own range, and the overlap is what the issue took from that batch.
create or replace view public.warehouse_issue_cost
with (security_invoker = true) as
with ledger as (
    select
        m.id,
        m.org_id,
        m.item_id,
        m.project_id,
        m.kind,
        m.direction,
        m.qty,
        m.unit_price,
        m.occurred_on,
        m.created_at,
        sum(case when m.kind = 'in' then m.qty else 0 end)
            over (partition by m.item_id order by m.occurred_on, m.created_at, m.id
                  rows between unbounded preceding and current row) as in_end,
        sum(case when m.kind = 'out' then m.qty else 0 end)
            over (partition by m.item_id order by m.occurred_on, m.created_at, m.id
                  rows between unbounded preceding and current row) as out_end
    from public.warehouse_movements m
),
batches as (
    select l.item_id, l.id, l.in_end, l.in_end - l.qty as in_start,
           coalesce(l.unit_price, i.price) as price
    from ledger l
    join public.warehouse_items i on i.id = l.item_id
    where l.kind = 'in'
),
issues as (
    select l.item_id, l.id, l.project_id, l.org_id, l.out_end,
           l.out_end - l.qty as out_start, l.occurred_on
    from ledger l
    where l.kind = 'out'
)
select
    s.id as movement_id,
    s.org_id,
    s.project_id,
    s.item_id,
    s.occurred_on,
    b.id as batch_id,
    greatest(0, least(b.in_end, s.out_end) - greatest(b.in_start, s.out_start)) as qty,
    b.price
from issues s
join batches b
  on b.item_id = s.item_id
 and least(b.in_end, s.out_end) > greatest(b.in_start, s.out_start);

-- ------------------------------------------------------------ the cost, per project
-- The takeoff side is the total the app already stores on the project: material,
-- labour and wastage exactly as it computed them. The actual side is what came
-- out of the warehouse for that project at batch prices, plus the labour and the
-- expenses he entered. The difference is actual minus takeoff, in money and in
-- percent of the takeoff.
create or replace function public.project_cost(p_project uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
    v_owner uuid;
    v_takeoff numeric := 0;
    v_material numeric := 0;
    v_labour numeric := 0;
    v_expense numeric := 0;
    v_unlinked numeric := 0;
    v_unpriced numeric := 0;
    v_rows jsonb;
begin
    select p.org_id, p.owner_id, coalesce(p.total, 0)
      into v_org, v_owner, v_takeoff
      from public.projects p where p.id = p_project;
    if v_org is null then
        raise exception 'project not found' using errcode = '22023';
    end if;
    if not (public.is_org_manager(v_org) or v_owner = auth.uid()) then
        raise exception 'not allowed' using errcode = '42501';
    end if;

    select coalesce(sum(c.qty * coalesce(c.price, 0)), 0) into v_material
      from public.warehouse_issue_cost c
     where c.project_id = p_project;

    -- issues whose batch had no price at all: they are in the total at zero,
    -- which is a number that would read as free material unless it is said
    select count(distinct c.movement_id) into v_unpriced
      from public.warehouse_issue_cost c
     where c.project_id = p_project and c.price is null;

    select
        coalesce(sum(case when e.kind = 'labour' then e.amount else 0 end), 0),
        coalesce(sum(case when e.kind = 'expense' then e.amount else 0 end), 0)
      into v_labour, v_expense
      from public.project_expenses e
     where e.project_id = p_project;

    -- issues of this company that name no project at all: reported, never
    -- silently costed at zero, so a cost that looks too low has a reason on it
    select coalesce(count(*), 0) into v_unlinked
      from public.warehouse_movements m
     where m.org_id = v_org and m.kind = 'out' and m.project_id is null;

    select coalesce(jsonb_agg(row order by row->>'item'), '[]'::jsonb) into v_rows
      from (
        select jsonb_build_object(
                   'item', i.name,
                   'unit', i.unit,
                   'qty', round(sum(c.qty), 3),
                   'cost', round(sum(c.qty * coalesce(c.price, 0)), 2)
               ) as row
          from public.warehouse_issue_cost c
          join public.warehouse_items i on i.id = c.item_id
         where c.project_id = p_project
         group by i.name, i.unit
      ) s;

    return jsonb_build_object(
        'project_id', p_project,
        'takeoff', round(v_takeoff, 2),
        'material', round(v_material, 2),
        'labour', round(v_labour, 2),
        'expenses', round(v_expense, 2),
        'actual', round(v_material + v_labour + v_expense, 2),
        'difference', round(v_material + v_labour + v_expense - v_takeoff, 2),
        'percent', case when v_takeoff > 0 then round(((v_material + v_labour + v_expense - v_takeoff) / v_takeoff) * 100, 2) else null end,
        'unlinked_issues', v_unlinked,
        'unpriced_issues', v_unpriced,
        'items', v_rows
    );
end;
$$;

revoke all on function public.project_cost(uuid) from anon;
grant execute on function public.project_cost(uuid) to authenticated;

-- every project of the company with its two sides, for the screen and the report
create or replace function public.project_costs()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
    v jsonb;
begin
    v_org := public.my_org_id();
    if v_org is null or not public.is_org_member(v_org) then
        raise exception 'not a member' using errcode = '42501';
    end if;
    select coalesce(jsonb_agg(row order by row->>'updated_at' desc), '[]'::jsonb) into v
      from (
        select jsonb_build_object(
                   'id', p.id,
                   'name', p.name,
                   'owner_email', u.email,
                   'updated_at', p.updated_at,
                   'takeoff', round(coalesce(p.total, 0), 2),
                   'actual', round(coalesce(m.material, 0) + coalesce(e.labour, 0) + coalesce(e.expense, 0), 2),
                   'material', round(coalesce(m.material, 0), 2),
                   'labour', round(coalesce(e.labour, 0), 2),
                   'expenses', round(coalesce(e.expense, 0), 2)
               ) as row
          from public.projects p
          join auth.users u on u.id = p.owner_id
          left join (
              select c.project_id, sum(c.qty * coalesce(c.price, 0)) as material
                from public.warehouse_issue_cost c
               group by c.project_id
          ) m on m.project_id = p.id
          left join (
              select e2.project_id,
                     sum(case when e2.kind = 'labour' then e2.amount else 0 end) as labour,
                     sum(case when e2.kind = 'expense' then e2.amount else 0 end) as expense
                from public.project_expenses e2
               group by e2.project_id
          ) e on e.project_id = p.id
         where p.org_id = v_org
           and p.deleted_at is null
           and (p.owner_id = auth.uid() or public.is_org_manager(v_org))
      ) s;
    return v;
end;
$$;

revoke all on function public.project_costs() from anon;
grant execute on function public.project_costs() to authenticated;

-- an issue has to say which project it fed; the app enforces it on the form and
-- the database refuses an issue that names a project from another company
create or replace function public.warehouse_guard_issue()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
begin
    if new.project_id is null then
        return new;
    end if;
    select p.org_id into v_org from public.projects p where p.id = new.project_id;
    if v_org is null or v_org <> new.org_id then
        raise exception 'المشروع ده مش من نفس الشركة' using errcode = '22023';
    end if;
    return new;
end;
$$;

drop trigger if exists warehouse_movements_project_guard on public.warehouse_movements;
create trigger warehouse_movements_project_guard
    before insert or update of project_id on public.warehouse_movements
    for each row execute function public.warehouse_guard_issue();

-- --------------------------------------- the issue now says where it went
-- Same function as before with two additions: the project an issue fed, and the
-- purchase price of a delivery. An issue must name its project — a صرف that
-- cannot be costed is exactly what this work is here to stop.
drop function if exists public.warehouse_add_movement(uuid, text, numeric, text, text, text, text, date);
create or replace function public.warehouse_add_movement(
    p_item_id uuid,
    p_kind text,
    p_qty numeric,
    p_engineer text default null,
    p_place text default null,
    p_supplier text default null,
    p_note text default null,
    p_on date default null,
    p_project_id uuid default null,
    p_unit_price numeric default null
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
    v_price numeric := nullif(round(coalesce(p_unit_price, 0), 4), 0);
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
        if p_project_id is null then
            raise exception 'الصرف لازم يقول رايح لمشروع إيه' using errcode = '22023';
        end if;
        if not exists (
            select 1 from public.projects p
            where p.id = p_project_id and p.org_id = v_org and p.deleted_at is null
        ) then
            raise exception 'المشروع مش موجود في الشركة' using errcode = '22023';
        end if;
        select coalesce(sum(m.direction * m.qty), 0) into v_remaining
        from public.warehouse_movements m where m.item_id = v_item.id;
        if v_qty > v_remaining then
            raise exception 'الرصيد المتبقي % % بس، مش ينفع نصرف %', v_remaining, v_item.unit, v_qty using errcode = '22023';
        end if;
    end if;

    select u.email into v_email from auth.users u where u.id = auth.uid();

    insert into public.warehouse_movements (
        org_id, item_id, kind, direction, qty, engineer, place, supplier, note, occurred_on,
        project_id, unit_price, created_by, created_by_email
    ) values (
        v_org, v_item.id, p_kind, case when p_kind = 'in' then 1 else -1 end, v_qty,
        nullif(btrim(coalesce(p_engineer, '')), ''),
        nullif(btrim(coalesce(p_place, '')), ''),
        nullif(btrim(coalesce(p_supplier, '')), ''),
        nullif(btrim(coalesce(p_note, '')), ''),
        coalesce(p_on, current_date),
        case when p_kind = 'out' then p_project_id else null end,
        case when p_kind = 'in' then v_price else null end,
        auth.uid(), v_email
    ) returning id into v_id;

    return jsonb_build_object('id', v_id, 'remaining', (select coalesce(sum(m.direction * m.qty), 0) from public.warehouse_movements m where m.item_id = v_item.id));
end;
$$;

revoke all on function public.warehouse_add_movement(uuid, text, numeric, text, text, text, text, date, uuid, numeric) from anon;
grant execute on function public.warehouse_add_movement(uuid, text, numeric, text, text, text, text, date, uuid, numeric) to authenticated;

-- the stored price of an item, set from the warehouse screen
create or replace function public.warehouse_set_item_price(p_item_id uuid, p_price numeric)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
begin
    v_org := public.warehouse_guard(true);
    update public.warehouse_items i
       set price = nullif(round(coalesce(p_price, 0), 4), 0)
     where i.id = p_item_id and i.org_id = v_org;
    if not found then
        raise exception 'الصنف مش موجود' using errcode = 'P0002';
    end if;
    return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.warehouse_set_item_price(uuid, numeric) from anon;
grant execute on function public.warehouse_set_item_price(uuid, numeric) to authenticated;


-- ------------------------------------------- the store screen shows the cost side
-- Same function as 0027 with the fields the cost work needs: the stored price of
-- an item, and on every movement the project it fed and the price of its batch.
-- The screen prints which project each issue went to, so an issue with no
-- project stands out instead of quietly missing from every project's cost.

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
                'movements', b.movements, 'last_movement_at', b.last_movement_at,
                'price', i2.price
            ) order by coalesce(b.archived_at, 'infinity'::timestamptz), b.name)
            from public.warehouse_balances b
            join public.warehouse_items i2 on i2.id = b.id
            where b.org_id = v_org
        ), '[]'::jsonb),
        'movements', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', m.id, 'item_id', m.item_id, 'item', i.name, 'unit', i.unit,
                'kind', m.kind, 'qty', m.qty, 'engineer', m.engineer, 'place', m.place,
                'supplier', m.supplier, 'note', m.note, 'occurred_on', m.occurred_on,
                'created_at', m.created_at, 'created_by_email', m.created_by_email,
                'created_by_name', (select nullif(btrim(p.full_name), '') from public.profiles p where p.id = m.created_by),
                'void_of', m.void_of, 'void_reason', m.void_reason, 'request_id', m.request_id,
                'project_id', m.project_id, 'unit_price', m.unit_price,
                'project', (select p2.name from public.projects p2 where p2.id = m.project_id),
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
