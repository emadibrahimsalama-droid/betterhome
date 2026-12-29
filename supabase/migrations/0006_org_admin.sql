-- Member lifecycle, run from the database.
--
-- Creating an account, replacing a password, banning and deleting normally need
-- the service role key. Instead of shipping that key anywhere, these functions
-- are security definer: they check that the caller owns the company and then act
-- only on members of that company. The browser keeps calling them with the anon
-- key and its own token.

create or replace function public.admin_guard(p_target uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
    v_role text;
begin
    v_org := public.my_org_id();
    if v_org is null or not public.is_org_owner(v_org) then
        raise exception 'not an owner' using errcode = '42501';
    end if;
    if p_target is not null then
        select m.role into v_role from public.memberships m
        where m.org_id = v_org and m.user_id = p_target;
        if v_role is null then
            raise exception 'not a member of this company' using errcode = '42501';
        end if;
        if v_role = 'owner' then
            raise exception 'the owner account is not managed from here' using errcode = '42501';
        end if;
    end if;
    return v_org;
end;
$$;

create or replace function public.admin_create_member(p_email text, p_password text)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
    v_org uuid;
    v_email text;
    v_id uuid := gen_random_uuid();
begin
    v_org := public.admin_guard(null);
    v_email := lower(btrim(coalesce(p_email, '')));
    if position('@' in v_email) < 2 then
        raise exception 'اكتب إيميل صحيح' using errcode = '22023';
    end if;
    if length(coalesce(p_password, '')) < 6 then
        raise exception 'كلمة السر لازم 6 حروف أو أرقام على الأقل' using errcode = '22023';
    end if;
    if exists (select 1 from auth.users u where lower(u.email) = v_email) then
        raise exception 'الإيميل ده متسجل قبل كده' using errcode = '23505';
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
        '{}'::jsonb,
        '', '', '', ''
    );

    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (
        v_id, v_id, v_id::text,
        jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true),
        'email', now(), now(), now()
    );

    -- the signup trigger created the profile and a membership; pin the membership here
    insert into public.memberships (org_id, user_id, role)
    values (v_org, v_id, 'member')
    on conflict (org_id, user_id) do nothing;

    return jsonb_build_object('user_id', v_id, 'email', v_email);
end;
$$;

create or replace function public.admin_set_member_password(p_user_id uuid, p_password text)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
begin
    perform public.admin_guard(p_user_id);
    if length(coalesce(p_password, '')) < 6 then
        raise exception 'كلمة السر لازم 6 حروف أو أرقام على الأقل' using errcode = '22023';
    end if;
    update auth.users u
    set encrypted_password = crypt(p_password, gen_salt('bf')),
        updated_at = now()
    where u.id = p_user_id;
    return jsonb_build_object('ok', true);
end;
$$;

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
    return jsonb_build_object('ok', true, 'disabled', coalesce(p_disabled, false));
end;
$$;

create or replace function public.admin_delete_member(p_user_id uuid, p_keep_projects boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
    v_org uuid;
    v_owner uuid := auth.uid();
    v_kept integer := 0;
begin
    v_org := public.admin_guard(p_user_id);

    if coalesce(p_keep_projects, true) then
        update public.projects p
        set owner_id = v_owner
        where p.owner_id = p_user_id and p.org_id = v_org;
        get diagnostics v_kept = row_count;
    else
        delete from public.projects p where p.owner_id = p_user_id and p.org_id = v_org;
    end if;

    delete from public.memberships m where m.org_id = v_org and m.user_id = p_user_id;
    delete from auth.users u where u.id = p_user_id;

    return jsonb_build_object('ok', true, 'kept_projects', v_kept, 'deleted_projects', not coalesce(p_keep_projects, true));
end;
$$;

revoke all on function public.admin_guard(uuid) from anon;
revoke all on function public.admin_create_member(text, text) from anon;
revoke all on function public.admin_set_member_password(uuid, text) from anon;
revoke all on function public.admin_set_member_disabled(uuid, boolean) from anon;
revoke all on function public.admin_delete_member(uuid, boolean) from anon;
grant execute on function public.admin_create_member(text, text) to authenticated;
grant execute on function public.admin_set_member_password(uuid, text) to authenticated;
grant execute on function public.admin_set_member_disabled(uuid, boolean) to authenticated;
grant execute on function public.admin_delete_member(uuid, boolean) to authenticated;
