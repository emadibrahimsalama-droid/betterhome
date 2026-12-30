-- Members sign in with a username, not an email address.
--
-- Supabase auth needs an email, so a username becomes a fixed internal address
-- (<username>@members.hasr.app) that nobody ever sees. The owner types the
-- username he wants when he creates the account, and the username is what the
-- app shows and what the login field takes. The owner's own login stays an
-- email address.

alter table public.profiles add column if not exists username text;
create unique index if not exists profiles_username_uniq
    on public.profiles (lower(username)) where username is not null;

create or replace function public.username_email(p_username text)
returns text
language sql
immutable
as $$
    select lower(btrim(p_username)) || '@members.hasr.app';
$$;

create or replace function public.username_ok(p_username text)
returns boolean
language sql
immutable
as $$
    select lower(btrim(coalesce(p_username, ''))) ~ '^[a-z0-9][a-z0-9._-]{2,19}$';
$$;

drop function if exists public.admin_create_member(text, text, text);
create or replace function public.admin_create_member(
    p_username text,
    p_password text,
    p_job text default 'engineer'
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
    values (v_org, v_id, 'member', v_job)
    on conflict (org_id, user_id) do update set job = excluded.job;

    update public.profiles p set username = v_username where p.id = v_id;

    return jsonb_build_object('user_id', v_id, 'username', v_username, 'email', v_email, 'job', v_job);
end;
$$;

revoke all on function public.admin_create_member(text, text, text) from anon;
grant execute on function public.admin_create_member(text, text, text) to authenticated;
revoke all on function public.username_email(text) from anon;
revoke all on function public.username_ok(text) from anon;
grant execute on function public.username_email(text) to authenticated;
grant execute on function public.username_ok(text) to authenticated;

-- the owner's list shows the username instead of the internal address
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
                'username', pr.username,
                'role', m.role,
                'job', m.job,
                'created_at', m.created_at,
                'disabled_at', m.disabled_at,
                'last_sign_in_at', u.last_sign_in_at,
                'projects', (select count(*) from public.projects p where p.owner_id = m.user_id and p.org_id = v_org)
            ) order by m.created_at)
            from public.memberships m
            join auth.users u on u.id = m.user_id
            left join public.profiles pr on pr.id = m.user_id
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

revoke all on function public.org_overview() from anon;
grant execute on function public.org_overview() to authenticated;
