-- 0028: the report-edit request log names the men, not their addresses
--
-- The last card still printing an address was the report-level request list:
-- «اللي طلبه» and «اتحسم». That list is read straight from
-- warehouse_report_requests, and `profiles` is readable own-row only, so the
-- screen could not resolve a name itself. This function returns the same rows
-- with the two names beside the two addresses, the way warehouse_state() and
-- warehouse_daily_report() already do, so one rule holds across the module: a
-- person is printed by name, and the address is only the fallback.
--
-- Read access is the same as the table's policy: any member of the company.

create or replace function public.warehouse_report_requests(p_limit integer default 100)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid := public.my_org_id();
    v jsonb;
begin
    if v_org is null or not public.is_org_member(v_org) then
        raise exception 'مش عضو في شركة' using errcode = '42501';
    end if;

    select coalesce(jsonb_agg(jsonb_build_object(
        'id', r.id,
        'on_date', r.on_date,
        'reason', r.reason,
        'wanted', r.wanted,
        'status', r.status,
        'created_by_email', r.created_by_email,
        'created_by_name', (select nullif(btrim(p.full_name), '') from public.profiles p where p.id = r.created_by),
        'created_at', r.created_at,
        'decided_by_email', r.decided_by_email,
        'decided_by_name', (select nullif(btrim(p.full_name), '') from public.profiles p where p.id = r.decided_by),
        'decided_at', r.decided_at,
        'decision_note', r.decision_note
    ) order by r.created_at desc), '[]'::jsonb)
    into v
    from (
        select * from public.warehouse_report_requests rr
        where rr.org_id = v_org
        order by rr.created_at desc
        limit greatest(coalesce(p_limit, 100), 1)
    ) r;

    return v;
end;
$$;

revoke all on function public.warehouse_report_requests(integer) from anon;
grant execute on function public.warehouse_report_requests(integer) to authenticated;
