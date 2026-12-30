-- The store is private to the owner and the storekeeper. An engineer does not
-- see the balances, the movements or the requests at all: the rows are filtered
-- by row level security, so a hand-made request from an engineer's token returns
-- nothing, and the screen hides the band for him too.

create or replace function public.warehouse_allowed(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select public.is_org_owner(p_org) or exists (
        select 1 from public.memberships m
        where m.org_id = p_org and m.user_id = auth.uid() and m.job = 'storekeeper'
    );
$$;

revoke all on function public.warehouse_allowed(uuid) from anon;
grant execute on function public.warehouse_allowed(uuid) to authenticated;

drop policy if exists warehouse_items_select_member on public.warehouse_items;
create policy warehouse_items_select_private on public.warehouse_items
    for select to authenticated using (public.warehouse_allowed(org_id));

drop policy if exists warehouse_movements_select_member on public.warehouse_movements;
create policy warehouse_movements_select_private on public.warehouse_movements
    for select to authenticated using (public.warehouse_allowed(org_id));

drop policy if exists warehouse_requests_select_member on public.warehouse_requests;
create policy warehouse_requests_select_private on public.warehouse_requests
    for select to authenticated using (public.warehouse_allowed(org_id));

-- reads go through the same gate as writes now
create or replace function public.warehouse_guard(p_write boolean default false)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
begin
    v_org := public.my_org_id();
    if v_org is null or not public.is_org_member(v_org) then
        raise exception 'مش عضو في الشركة' using errcode = '42501';
    end if;
    if not public.warehouse_allowed(v_org) then
        raise exception 'المخزن للمالك ومسؤول المخزن بس' using errcode = '42501';
    end if;
    return v_org;
end;
$$;

-- what the app needs to decide whether to show the warehouse at all
create or replace function public.my_access()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
    v_job text;
begin
    v_org := public.my_org_id();
    if v_org is null then
        return jsonb_build_object('is_owner', false, 'job', null, 'warehouse', false);
    end if;
    select m.job into v_job from public.memberships m
    where m.org_id = v_org and m.user_id = auth.uid();
    return jsonb_build_object(
        'is_owner', public.is_org_owner(v_org),
        'job', v_job,
        'warehouse', public.warehouse_allowed(v_org)
    );
end;
$$;

revoke all on function public.warehouse_guard(boolean) from anon;
revoke all on function public.my_access() from anon;
grant execute on function public.warehouse_guard(boolean) to authenticated;
grant execute on function public.my_access() to authenticated;
