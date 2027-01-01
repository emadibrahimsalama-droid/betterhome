-- A manager role: someone who runs the work, not the company.
--
-- The owner wanted a second pair of hands with his own reach over the work —
-- projects, items, reports and the warehouse — and nothing over the people:
-- adding a member, removing one or changing a role stays his alone, and the
-- owner row itself can never be managed from the app.
--
-- Two things make this safe rather than merely convenient:
--   * `my_org_id()` ignores a disabled membership, and every org-scoped policy
--     and function starts there, so disabling someone cuts their reach at once;
--   * `admin_guard` keeps asking for `is_org_owner`, so a manager cannot reach
--     any member function even though the work is open to him.

-- ------------------------------------------------------------ the role
alter table public.memberships drop constraint if exists memberships_role_check;
alter table public.memberships
    add constraint memberships_role_check check (role in ('owner', 'manager', 'member'));

-- ------------------------------------------------- a disabled membership is no company
create or replace function public.my_org_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
    select m.org_id from public.memberships m
    where m.user_id = auth.uid() and m.disabled_at is null
    order by m.created_at
    limit 1;
$$;

-- ------------------------------------------------ the working role
create or replace function public.is_org_manager(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1 from public.memberships m
        where m.org_id = p_org
          and m.user_id = auth.uid()
          and m.role in ('owner', 'manager')
          and m.disabled_at is null
    );
$$;

revoke all on function public.my_org_id() from anon;
revoke all on function public.is_org_manager(uuid) from anon;
grant execute on function public.my_org_id() to authenticated;
grant execute on function public.is_org_manager(uuid) to authenticated;

-- ------------------------------------- the company's work, open to the manager
-- The owner's read path over every project in the company becomes the manager's
-- as well. Writing still follows the per-user rules: a project is edited by the
-- person whose it is.
drop policy if exists projects_select_org_owner on public.projects;
drop policy if exists projects_select_org_manager on public.projects;
create policy projects_select_org_manager on public.projects
    for select to authenticated
    using (org_id is not null and public.is_org_manager(org_id));

drop policy if exists sections_select_org_owner on public.project_sections;
drop policy if exists sections_select_org_manager on public.project_sections;
create policy sections_select_org_manager on public.project_sections
    for select to authenticated
    using (exists (
        select 1 from public.projects p
        where p.id = project_id and p.org_id is not null and public.is_org_manager(p.org_id)
    ));

drop policy if exists brackets_select_org_owner on public.brackets;
drop policy if exists brackets_select_org_manager on public.brackets;
create policy brackets_select_org_manager on public.brackets
    for select to authenticated
    using (exists (
        select 1 from public.projects p
        where p.id = project_id and p.org_id is not null and public.is_org_manager(p.org_id)
    ));

drop policy if exists lines_select_org_owner on public.lines;
drop policy if exists lines_select_org_manager on public.lines;
create policy lines_select_org_manager on public.lines
    for select to authenticated
    using (exists (
        select 1 from public.projects p
        where p.id = project_id and p.org_id is not null and public.is_org_manager(p.org_id)
    ));

-- reports: the owner deletes any report in the company, and so does a manager;
-- a member still deletes only their own
drop policy if exists reports_delete on public.reports;
create policy reports_delete on public.reports
    for delete using (public.is_org_manager(org_id) or user_id = auth.uid());

-- the warehouse: a manager runs the store the way the owner does
create or replace function public.warehouse_allowed(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select public.is_org_manager(p_org) or exists (
        select 1 from public.memberships m
        where m.org_id = p_org and m.user_id = auth.uid() and m.job = 'storekeeper' and m.disabled_at is null
    );
$$;

revoke all on function public.warehouse_allowed(uuid) from anon;
grant execute on function public.warehouse_allowed(uuid) to authenticated;

-- ---------------------------------------------------------------- the bin
-- Deleting a project into the bin is work and it is recoverable, so a manager
-- does it; the rows themselves stay exactly as they are, with their author.
create or replace function public.delete_project(p_project uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
    v_uid uuid := auth.uid();
    v_org uuid;
    v_owner uuid;
begin
    if v_uid is null then
        raise exception 'not signed in' using errcode = '42501';
    end if;
    select p.org_id, p.owner_id into v_org, v_owner from public.projects p where p.id = p_project;
    if v_org is null then
        raise exception 'project not found' using errcode = '22023';
    end if;
    if not (public.is_org_manager(v_org) or v_owner = v_uid) then
        raise exception 'not allowed' using errcode = '42501';
    end if;
    update public.projects
       set deleted_at = now(), deleted_by = v_uid
     where id = p_project and deleted_at is null;
    return true;
end;
$$;

create or replace function public.restore_project(p_project uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
    v_uid uuid := auth.uid();
    v_org uuid;
    v_owner uuid;
begin
    if v_uid is null then
        raise exception 'not signed in' using errcode = '42501';
    end if;
    select p.org_id, p.owner_id into v_org, v_owner from public.projects p where p.id = p_project;
    if v_org is null then
        raise exception 'project not found' using errcode = '22023';
    end if;
    if not (public.is_org_manager(v_org) or v_owner = v_uid) then
        raise exception 'not allowed' using errcode = '42501';
    end if;
    update public.projects
       set deleted_at = null, deleted_by = null
     where id = p_project and deleted_at > now() - interval '30 days';
    return true;
end;
$$;

create or replace function public.project_bin()
returns table (id uuid, name text, owner_email text, deleted_at timestamptz, days_left int)
language sql
security definer
set search_path = public
as $$
    select p.id, p.name, u.email, p.deleted_at,
           greatest(0, 30 - floor(extract(epoch from (now() - p.deleted_at)) / 86400)::int)
      from public.projects p
      join auth.users u on u.id = p.owner_id
     where p.deleted_at is not null
       and p.deleted_at > now() - interval '30 days'
       and (public.is_org_manager(p.org_id) or p.owner_id = auth.uid())
     order by p.deleted_at desc;
$$;

grant execute on function public.delete_project(uuid) to authenticated;
grant execute on function public.restore_project(uuid) to authenticated;
grant execute on function public.project_bin() to authenticated;

-- ------------------------------------------- ending access, and the app's view
-- Disabling a member bans the sign-in; it also ends the sessions they already
-- hold, so a live token cannot outlast the decision.
create or replace function public.admin_set_member_disabled(p_user_id uuid, p_disabled boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
    v_org uuid;
begin
    v_org := public.admin_guard(p_user_id);
    update auth.users u
    set banned_until = case when coalesce(p_disabled, false) then now() + interval '100 years' else null end,
        updated_at = now()
    where u.id = p_user_id;
    update public.memberships m
    set disabled_at = case when coalesce(p_disabled, false) then now() else null end
    where m.org_id = v_org and m.user_id = p_user_id;
    if coalesce(p_disabled, false) then
        perform public.admin_force_signout(p_user_id);
    end if;
    return jsonb_build_object('ok', true, 'disabled', coalesce(p_disabled, false));
end;
$$;

-- the role, so the app knows who may open the member panel at all
create or replace function public.my_access()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
    v_job text;
    v_role text;
begin
    v_org := public.my_org_id();
    if v_org is null then
        return jsonb_build_object('is_owner', false, 'is_manager', false, 'role', null, 'job', null, 'warehouse', false);
    end if;
    select m.job, m.role into v_job, v_role from public.memberships m
    where m.org_id = v_org and m.user_id = auth.uid();
    return jsonb_build_object(
        'is_owner', public.is_org_owner(v_org),
        'is_manager', public.is_org_manager(v_org),
        'role', v_role,
        'job', v_job,
        'warehouse', public.warehouse_allowed(v_org)
    );
end;
$$;

revoke all on function public.my_access() from anon;
grant execute on function public.my_access() to authenticated;

-- setting a role is an owner action like the rest of member management
create or replace function public.admin_set_member_role(p_user_id uuid, p_role text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
begin
    if p_role not in ('manager', 'member') then
        raise exception 'role must be manager or member' using errcode = '22023';
    end if;
    v_org := public.admin_guard(p_user_id);
    update public.memberships m
    set role = p_role
    where m.org_id = v_org and m.user_id = p_user_id and m.role <> 'owner';
    return jsonb_build_object('ok', true, 'role', p_role);
end;
$$;

revoke all on function public.admin_set_member_role(uuid, text) from anon;
grant execute on function public.admin_set_member_role(uuid, text) to authenticated;

-- a new member can be created as a manager in the same call; the role is checked
-- here rather than trusted from the browser
drop function if exists public.admin_create_member(text, text, text);
create or replace function public.admin_create_member(
    p_username text,
    p_password text,
    p_job text default 'engineer',
    p_role text default 'member'
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
    v_org uuid;
    v_username text := lower(btrim(coalesce(p_username, '')));
    v_email text;
    v_job text := case when p_job = 'storekeeper' then 'storekeeper' else 'engineer' end;
    v_role text := case when p_role = 'manager' then 'manager' else 'member' end;
    v_id uuid := gen_random_uuid();
begin
    v_org := public.admin_guard(null);
    if not public.username_ok(v_username) then
        raise exception 'اسم المستخدم من 3 لـ20 حرف إنجليزي أو أرقام أو . _ -' using errcode = '22023';
    end if;
    if length(coalesce(p_password, '')) < 6 then
        raise exception 'كلمة السر لازم 6 حروف أو أرقام على الأقل' using errcode = '22023';
    end if;
    v_email := public.username_email(v_username);
    if exists (select 1 from auth.users u where lower(u.email) = v_email) then
        raise exception 'اسم المستخدم ده محجوز، اختار غيره' using errcode = '23505';
    end if;
    if exists (select 1 from public.profiles p where lower(p.username) = v_username) then
        raise exception 'اسم المستخدم ده محجوز، اختار غيره' using errcode = '23505';
    end if;

    insert into auth.users (
        instance_id, id, aud, role, email, encrypted_password,
        email_confirmed_at, created_at, updated_at,
        raw_app_meta_data, raw_user_meta_data,
        confirmation_token, recovery_token, email_change_token_new, email_change
    ) values (
        '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
        crypt(p_password, gen_salt('bf')), now(), now(), now(),
        jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email')),
        jsonb_build_object('username', v_username),
        '', '', '', ''
    );

    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (
        v_id, v_id, v_id::text,
        jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true),
        'email', now(), now(), now()
    );

    insert into public.memberships (org_id, user_id, role, job)
    values (v_org, v_id, v_role, v_job)
    on conflict (org_id, user_id) do update set job = excluded.job, role = excluded.role;

    update public.profiles p set username = v_username where p.id = v_id;

    return jsonb_build_object('user_id', v_id, 'username', v_username, 'email', v_email, 'job', v_job, 'role', v_role);
end;
$$;

revoke all on function public.admin_create_member(text, text, text, text) from anon;
grant execute on function public.admin_create_member(text, text, text, text) to authenticated;
