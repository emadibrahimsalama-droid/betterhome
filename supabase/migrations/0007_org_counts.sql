-- Line counts in the owner's lists are counted live, so projects saved before
-- the column existed still report the truth. The stored total fills in on the
-- next save of that project.

create or replace function public.org_overview()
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
    if v_org is null or not public.is_org_owner(v_org) then
        raise exception 'not an owner' using errcode = '42501';
    end if;

    select jsonb_build_object(
        'org', jsonb_build_object('id', o.id, 'name', o.name),
        'members', coalesce((
            select jsonb_agg(jsonb_build_object(
                'user_id', m.user_id,
                'email', u.email,
                'role', m.role,
                'created_at', m.created_at,
                'disabled_at', m.disabled_at,
                'last_sign_in_at', u.last_sign_in_at,
                'projects', (select count(*) from public.projects p where p.owner_id = m.user_id and p.org_id = v_org)
            ) order by m.created_at)
            from public.memberships m
            join auth.users u on u.id = m.user_id
            where m.org_id = v_org
        ), '[]'::jsonb),
        'projects', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', p.id,
                'name', p.name,
                'owner_id', p.owner_id,
                'owner_email', u.email,
                'created_at', p.created_at,
                'updated_at', p.updated_at,
                'total', p.total,
                'lines', (select count(*) from public.lines l where l.project_id = p.id)
            ) order by p.updated_at desc)
            from public.projects p
            join auth.users u on u.id = p.owner_id
            where p.org_id = v_org
        ), '[]'::jsonb)
    )
    into v
    from public.organisations o
    where o.id = v_org;

    return v;
end;
$$;

create or replace function public.org_digest(p_since timestamptz default now() - interval '1 day')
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
    if v_org is null or not public.is_org_owner(v_org) then
        raise exception 'not an owner' using errcode = '42501';
    end if;

    select jsonb_build_object(
        'org', (select o.name from public.organisations o where o.id = v_org),
        'since', p_since,
        'members', (select count(*) from public.memberships m where m.org_id = v_org),
        'new_members', coalesce((
            select jsonb_agg(jsonb_build_object('email', u.email, 'joined_at', m.created_at) order by m.created_at)
            from public.memberships m join auth.users u on u.id = m.user_id
            where m.org_id = v_org and m.created_at >= p_since
        ), '[]'::jsonb),
        'new_projects', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', p.id, 'name', p.name, 'owner_email', u.email,
                'created_at', p.created_at, 'total', p.total,
                'lines', (select count(*) from public.lines l where l.project_id = p.id)
            ) order by p.created_at desc)
            from public.projects p join auth.users u on u.id = p.owner_id
            where p.org_id = v_org and p.created_at >= p_since
        ), '[]'::jsonb),
        'updated_projects', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', p.id, 'name', p.name, 'owner_email', u.email,
                'updated_at', p.updated_at, 'total', p.total,
                'lines', (select count(*) from public.lines l where l.project_id = p.id)
            ) order by p.updated_at desc)
            from public.projects p join auth.users u on u.id = p.owner_id
            where p.org_id = v_org and p.updated_at >= p_since and p.created_at < p_since
        ), '[]'::jsonb)
    )
    into v;

    return v;
end;
$$;

revoke all on function public.org_overview() from anon;
revoke all on function public.org_digest(timestamptz) from anon;
grant execute on function public.org_overview() to authenticated;
grant execute on function public.org_digest(timestamptz) to authenticated;
