-- Organisations, members and the owner's read path.
--
-- Until now every row belonged to exactly one user. A contracting company needs
-- one more relationship: the company owns the work, members do the takeoff, and
-- the owner reviews everything. This migration adds that layer without touching
-- the per-user rules: a member still sees only their own projects, and the owner
-- gets an additional read path on top.

-- ------------------------------------------------------------ organisations
create table if not exists public.organisations (
    id         uuid primary key default gen_random_uuid(),
    name       text not null,
    created_at timestamptz not null default now()
);

create table if not exists public.memberships (
    org_id      uuid not null references public.organisations (id) on delete cascade,
    user_id     uuid not null references auth.users (id) on delete cascade,
    role        text not null default 'member' check (role in ('owner', 'member')),
    disabled_at timestamptz,
    created_at  timestamptz not null default now(),
    primary key (org_id, user_id)
);

create index if not exists memberships_user_idx on public.memberships (user_id);

-- ------------------------------------------------------- projects in an org
alter table public.projects add column if not exists org_id uuid references public.organisations (id) on delete cascade;
alter table public.projects add column if not exists total numeric(14, 2) not null default 0;
alter table public.projects add column if not exists lines_count integer not null default 0;

create index if not exists projects_org_idx on public.projects (org_id, updated_at desc);

-- Bracket and line ids are generated on the device, so they are only unique
-- inside one project. The first multi-project save proved it: two projects each
-- carry a bracket called "rebar-b1". Scope the keys to the project.
alter table public.lines drop constraint if exists lines_bracket_id_fkey;
alter table public.brackets drop constraint if exists brackets_pkey;
alter table public.brackets add constraint brackets_pkey primary key (project_id, id);
alter table public.lines drop constraint if exists lines_pkey;
alter table public.lines add constraint lines_pkey primary key (project_id, id);
alter table public.lines add constraint lines_bracket_fkey
    foreign key (project_id, bracket_id) references public.brackets (project_id, id) on delete cascade;

-- ------------------------------------------------------------- the company
insert into public.organisations (id, name)
values ('00000000-0000-4000-8000-00000000c0a1', 'المباني للمقاولات')
on conflict (id) do nothing;

-- the owner of the existing work
insert into public.memberships (org_id, user_id, role)
select '00000000-0000-4000-8000-00000000c0a1', u.id, 'owner'
from auth.users u
where u.email = 'emadibrahimsalama@gmail.com'
on conflict (org_id, user_id) do update set role = 'owner';

-- anybody else who already had an account joins as a member
insert into public.memberships (org_id, user_id, role)
select '00000000-0000-4000-8000-00000000c0a1', u.id, 'member'
from auth.users u
where not exists (select 1 from public.memberships m where m.user_id = u.id)
on conflict (org_id, user_id) do nothing;

update public.projects p
set org_id = '00000000-0000-4000-8000-00000000c0a1'
where p.org_id is null;

-- every account that signs up from now on joins the company as a member
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    insert into public.profiles (id, full_name, phone)
    values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''), new.raw_user_meta_data ->> 'phone')
    on conflict (id) do nothing;

    insert into public.memberships (org_id, user_id, role)
    select o.id, new.id, 'member'
    from public.organisations o
    order by o.created_at
    limit 1
    on conflict (org_id, user_id) do nothing;

    return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
    for each row execute function public.handle_new_user();

-- --------------------------------------------------------------- helpers
create or replace function public.my_org_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
    select m.org_id from public.memberships m
    where m.user_id = auth.uid()
    order by m.created_at
    limit 1;
$$;

create or replace function public.is_org_member(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1 from public.memberships m
        where m.org_id = p_org and m.user_id = auth.uid()
    );
$$;

create or replace function public.is_org_owner(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1 from public.memberships m
        where m.org_id = p_org and m.user_id = auth.uid() and m.role = 'owner'
    );
$$;

revoke all on function public.my_org_id() from anon;
revoke all on function public.is_org_member(uuid) from anon;
revoke all on function public.is_org_owner(uuid) from anon;
grant execute on function public.my_org_id() to authenticated;
grant execute on function public.is_org_member(uuid) to authenticated;
grant execute on function public.is_org_owner(uuid) to authenticated;

-- ------------------------------------------------------------------- RLS
alter table public.organisations enable row level security;
alter table public.memberships enable row level security;

drop policy if exists orgs_select_member on public.organisations;
create policy orgs_select_member on public.organisations
    for select to authenticated using (public.is_org_member(id));

drop policy if exists memberships_select_visible on public.memberships;
create policy memberships_select_visible on public.memberships
    for select to authenticated using (user_id = auth.uid() or public.is_org_owner(org_id));

-- the owner's extra read path: every project in the company, read only
drop policy if exists projects_select_org_owner on public.projects;
create policy projects_select_org_owner on public.projects
    for select to authenticated using (org_id is not null and public.is_org_owner(org_id));

drop policy if exists sections_select_org_owner on public.project_sections;
create policy sections_select_org_owner on public.project_sections
    for select to authenticated
    using (exists (
        select 1 from public.projects p
        where p.id = project_id and p.org_id is not null and public.is_org_owner(p.org_id)
    ));

drop policy if exists brackets_select_org_owner on public.brackets;
create policy brackets_select_org_owner on public.brackets
    for select to authenticated
    using (exists (
        select 1 from public.projects p
        where p.id = project_id and p.org_id is not null and public.is_org_owner(p.org_id)
    ));

drop policy if exists lines_select_org_owner on public.lines;
create policy lines_select_org_owner on public.lines
    for select to authenticated
    using (exists (
        select 1 from public.projects p
        where p.id = project_id and p.org_id is not null and public.is_org_owner(p.org_id)
    ));

grant select on public.organisations to authenticated;
grant select on public.memberships to authenticated;

-- --------------------------------------------------- project document RPCs
-- create_project now files the project under the caller's company
create or replace function public.create_project(p_name text default 'مشروع جديد')
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
    v_id uuid;
    v_org uuid;
    v_section text;
    v_pos smallint := 0;
begin
    if auth.uid() is null then
        raise exception 'sign in first' using errcode = '28000';
    end if;

    v_org := public.my_org_id();

    insert into public.projects (owner_id, name, org_id)
    values (auth.uid(), coalesce(nullif(btrim(p_name), ''), 'مشروع جديد'), v_org)
    returning id into v_id;

    foreach v_section in array array['dig', 'fill', 'rebar', 'concrete', 'elec', 'finishing'] loop
        insert into public.project_sections (project_id, section_id, position, settings)
        values (v_id, v_section, v_pos, '{}'::jsonb);
        v_pos := v_pos + 1;
    end loop;

    return v_id;
end;
$$;

-- reading: your own project, or any project of a company you own
create or replace function public.get_project_doc(p_project_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
    v_doc jsonb;
begin
    if not exists (
        select 1 from public.projects p
        where p.id = p_project_id
          and (p.owner_id = auth.uid() or (p.org_id is not null and public.is_org_owner(p.org_id)))
    ) then
        raise exception 'project not found' using errcode = 'P0002';
    end if;

    select jsonb_build_object(
        'project', jsonb_build_object(
            'id', p.id,
            'name', p.name,
            'client', p.client,
            'location', p.location,
            'notes', p.notes,
            'currency', p.currency,
            'owner_id', p.owner_id,
            'updated_at', p.updated_at
        ),
        'sections', coalesce((
            select jsonb_object_agg(s.section_id, jsonb_build_object(
                'position', s.position,
                'activeBracketId', s.active_bracket_id,
                'settings', s.settings
            ))
            from public.project_sections s where s.project_id = p.id
        ), '{}'::jsonb),
        'brackets', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', b.id, 'section_id', b.section_id, 'name', b.name, 'position', b.position
            ) order by b.position)
            from public.brackets b where b.project_id = p.id
        ), '[]'::jsonb),
        'lines', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', l.id, 'bracket_id', l.bracket_id, 'section_id', l.section_id,
                'position', l.position, 'data', l.data
            ) order by l.position)
            from public.lines l where l.project_id = p.id
        ), '[]'::jsonb)
    )
    into v_doc
    from public.projects p
    where p.id = p_project_id;

    return v_doc;
end;
$$;

-- saving stays strictly owner-only; the total is stored so lists and the daily
-- digest do not have to recompute the arithmetic in SQL
drop function if exists public.save_project_doc(uuid, jsonb);
create function public.save_project_doc(p_project_id uuid, p_doc jsonb, p_total numeric default 0)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
    v_owner uuid;
    v_section jsonb;
    v_key text;
    v_bracket jsonb;
    v_line jsonb;
    v_pos integer;
    v_lines integer := 0;
begin
    select owner_id into v_owner from public.projects where id = p_project_id;
    if v_owner is null or v_owner <> auth.uid() then
        raise exception 'project not found' using errcode = 'P0002';
    end if;

    update public.projects p set
        name     = coalesce(nullif(btrim(p_doc -> 'project' ->> 'name'), ''), p.name),
        client   = p_doc -> 'project' ->> 'client',
        location = p_doc -> 'project' ->> 'location',
        notes    = p_doc -> 'project' ->> 'notes',
        currency = coalesce(p_doc -> 'project' ->> 'currency', p.currency),
        total    = coalesce(p_total, 0),
        lines_count = jsonb_array_length(coalesce(p_doc -> 'lines', '[]'::jsonb))
    where p.id = p_project_id;

    for v_key, v_section in select key, value from jsonb_each(coalesce(p_doc -> 'sections', '{}'::jsonb)) loop
        insert into public.project_sections (project_id, section_id, position, active_bracket_id, settings)
        values (
            p_project_id,
            v_key,
            coalesce((v_section ->> 'position')::smallint, 0),
            nullif(v_section ->> 'activeBracketId', ''),
            coalesce(v_section -> 'settings', '{}'::jsonb)
        )
        on conflict (project_id, section_id) do update set
            position = excluded.position,
            active_bracket_id = excluded.active_bracket_id,
            settings = excluded.settings;
    end loop;

    delete from public.lines where project_id = p_project_id;
    delete from public.brackets where project_id = p_project_id;

    for v_bracket in select value from jsonb_array_elements(coalesce(p_doc -> 'brackets', '[]'::jsonb)) loop
        insert into public.brackets (id, project_id, section_id, name, position)
        values (
            v_bracket ->> 'id',
            p_project_id,
            v_bracket ->> 'section_id',
            nullif(v_bracket ->> 'name', ''),
            coalesce((v_bracket ->> 'position')::integer, 0)
        );
    end loop;

    v_pos := 0;
    for v_line in select value from jsonb_array_elements(coalesce(p_doc -> 'lines', '[]'::jsonb)) loop
        insert into public.lines (id, project_id, bracket_id, section_id, position, data)
        values (
            v_line ->> 'id',
            p_project_id,
            v_line ->> 'bracket_id',
            v_line ->> 'section_id',
            coalesce((v_line ->> 'position')::integer, v_pos),
            coalesce(v_line -> 'data', '{}'::jsonb)
        );
        v_pos := v_pos + 1;
        v_lines := v_lines + 1;
    end loop;

    return jsonb_build_object('saved_at', now(), 'lines', v_lines);
end;
$$;

revoke all on function public.create_project(text) from anon;
revoke all on function public.get_project_doc(uuid) from anon;
revoke all on function public.save_project_doc(uuid, jsonb, numeric) from anon;
grant execute on function public.create_project(text) to authenticated;
grant execute on function public.get_project_doc(uuid) to authenticated;
grant execute on function public.save_project_doc(uuid, jsonb, numeric) to authenticated;

-- ------------------------------------------------------- the owner's screen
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
                'lines', p.lines_count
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

-- what the daily summary email needs: everything that moved since a moment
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
                'created_at', p.created_at, 'total', p.total, 'lines', p.lines_count
            ) order by p.created_at desc)
            from public.projects p join auth.users u on u.id = p.owner_id
            where p.org_id = v_org and p.created_at >= p_since
        ), '[]'::jsonb),
        'updated_projects', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', p.id, 'name', p.name, 'owner_email', u.email,
                'updated_at', p.updated_at, 'total', p.total, 'lines', p.lines_count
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
