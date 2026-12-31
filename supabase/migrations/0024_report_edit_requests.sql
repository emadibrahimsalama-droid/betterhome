-- 0024: asking the owner to change a report
--
-- A warehouse report is a snapshot: once it is made, the storekeeper cannot
-- edit or delete it, and the ledger it prints cannot be rewritten by him either.
-- What he can do is ask: «طلب تعديل» on a day's report, saying what is wrong and
-- what it should say. The request reaches the owner with the report date, sits
-- in a log, and only his decision closes it.

create table if not exists public.warehouse_report_requests (
    id               uuid primary key default gen_random_uuid(),
    org_id           uuid not null references public.organisations (id) on delete cascade,
    on_date          date not null default current_date,
    reason           text not null,
    wanted           text,
    status           text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
    created_by       uuid not null references auth.users (id),
    created_by_email text,
    created_at       timestamptz not null default now(),
    decided_by       uuid references auth.users (id),
    decided_by_email text,
    decided_at       timestamptz,
    decision_note    text
);

create index if not exists warehouse_report_requests_org_idx
    on public.warehouse_report_requests (org_id, created_at desc);

alter table public.warehouse_report_requests enable row level security;

drop policy if exists warehouse_report_requests_select on public.warehouse_report_requests;
create policy warehouse_report_requests_select on public.warehouse_report_requests
    for select to authenticated using (public.is_org_member(org_id));

revoke insert, update, delete, truncate on public.warehouse_report_requests from authenticated, anon;
grant select on public.warehouse_report_requests to authenticated;

create or replace function public.warehouse_request_report_edit(
    p_on date,
    p_reason text,
    p_wanted text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
    v_email text;
    v_id uuid;
begin
    v_org := public.warehouse_guard(true);
    if coalesce(btrim(p_reason), '') = '' then
        raise exception 'اكتب سبب طلب التعديل' using errcode = '22023';
    end if;
    select coalesce(u.email, '') into v_email from auth.users u where u.id = auth.uid();
    insert into public.warehouse_report_requests (org_id, on_date, reason, wanted, created_by, created_by_email)
    values (v_org, coalesce(p_on, current_date), btrim(p_reason), nullif(btrim(coalesce(p_wanted, '')), ''), auth.uid(), v_email)
    returning id into v_id;
    return jsonb_build_object('id', v_id, 'status', 'pending');
end;
$$;

grant execute on function public.warehouse_request_report_edit(date, text, text) to authenticated;

create or replace function public.warehouse_decide_report_request(
    p_id uuid,
    p_approve boolean,
    p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid := public.my_org_id();
    v_row public.warehouse_report_requests;
    v_email text;
begin
    if v_org is null or not public.is_org_owner(v_org) then
        raise exception 'الموافقة على طلب تعديل تقرير للمالك بس' using errcode = '42501';
    end if;
    select * into v_row from public.warehouse_report_requests r
     where r.id = p_id and r.org_id = v_org;
    if v_row.id is null then
        raise exception 'الطلب مش موجود' using errcode = '42501';
    end if;
    if v_row.status <> 'pending' then
        raise exception 'الطلب اتحسم قبل كده' using errcode = '22023';
    end if;
    select coalesce(u.email, '') into v_email from auth.users u where u.id = auth.uid();
    update public.warehouse_report_requests r
       set status = case when p_approve then 'approved' else 'rejected' end,
           decided_by = auth.uid(),
           decided_by_email = v_email,
           decided_at = now(),
           decision_note = nullif(btrim(coalesce(p_note, '')), '')
     where r.id = p_id;
    return jsonb_build_object('id', p_id, 'status', case when p_approve then 'approved' else 'rejected' end);
end;
$$;

grant execute on function public.warehouse_decide_report_request(uuid, boolean, text) to authenticated;
