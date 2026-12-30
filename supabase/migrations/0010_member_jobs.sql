-- Two jobs in the company: an engineer, and the storekeeper who moves the
-- material. The owner picks the job when he creates the account and can change
-- it later; only the storekeeper (and the owner) can record a movement.

alter table public.memberships
    add column if not exists job text;

alter table public.memberships drop constraint if exists memberships_job_check;
alter table public.memberships
    add constraint memberships_job_check check (job is null or job in ('engineer', 'storekeeper'));

update public.memberships set job = 'engineer' where job is null and role = 'member';
alter table public.memberships alter column job set default 'engineer';

comment on column public.memberships.job is 'engineer = reads the store, storekeeper = records deliveries and issues. The owner is neither and does everything.';

-- ---------------------------------------------------------- the owner picks
drop function if exists public.admin_create_member(text, text);
create or replace function public.admin_create_member(p_email text, p_password text, p_job text default 'engineer')
returns jsonb
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
    v_org uuid;
    v_email text;
    v_job text := case when p_job = 'storekeeper' then 'storekeeper' else 'engineer' end;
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

    -- the signup trigger created the profile and a membership; pin it here with its job
    insert into public.memberships (org_id, user_id, role, job)
    values (v_org, v_id, 'member', v_job)
    on conflict (org_id, user_id) do update set job = excluded.job;

    return jsonb_build_object('user_id', v_id, 'email', v_email, 'job', v_job);
end;
$$;

create or replace function public.admin_set_member_job(p_user_id uuid, p_job text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
    v_job text := case when p_job = 'storekeeper' then 'storekeeper' else 'engineer' end;
begin
    v_org := public.admin_guard(p_user_id);
    update public.memberships m set job = v_job
    where m.org_id = v_org and m.user_id = p_user_id;
    return jsonb_build_object('user_id', p_user_id, 'job', v_job);
end;
$$;

revoke all on function public.admin_create_member(text, text, text) from anon;
revoke all on function public.admin_set_member_job(uuid, text) from anon;
grant execute on function public.admin_create_member(text, text, text) to authenticated;
grant execute on function public.admin_set_member_job(uuid, text) to authenticated;

-- the store screen reports the job instead of the old open/closed switch
create or replace function public.warehouse_guard(p_write boolean default false)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
    v_owner boolean;
    v_job text;
begin
    v_org := public.my_org_id();
    if v_org is null or not public.is_org_member(v_org) then
        raise exception 'مش عضو في الشركة' using errcode = '42501';
    end if;
    if p_write then
        v_owner := public.is_org_owner(v_org);
        select m.job into v_job from public.memberships m
        where m.org_id = v_org and m.user_id = auth.uid();
        -- only the storekeeper moves material; the owner always can
        if not v_owner and coalesce(v_job, '') <> 'storekeeper' then
            raise exception 'تسجيل الحركات من مسؤول المخزن بس' using errcode = '42501';
        end if;
    end if;
    return v_org;
end;
$$;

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
                'delivered', b.delivered, 'issued', b.issued, 'remaining', b.remaining,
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
                'void_of', m.void_of, 'void_reason', m.void_reason,
                'voided', exists (select 1 from public.warehouse_movements v where v.void_of = m.id)
            ) order by m.created_at desc)
            from (
                select * from public.warehouse_movements mm
                where mm.org_id = v_org
                order by mm.created_at desc
                limit greatest(coalesce(p_limit, 200), 1)
            ) m
            join public.warehouse_items i on i.id = m.item_id
        ), '[]'::jsonb)
    ) into v;

    return v;
end;
$$;

drop function if exists public.warehouse_set_member_entry(boolean);

revoke all on function public.warehouse_guard(boolean) from anon;
revoke all on function public.warehouse_state(integer) from anon;
grant execute on function public.warehouse_state(integer) to authenticated;

-- the owner's member list carries the job so the panel can show and change it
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
                'job', m.job,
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

revoke all on function public.org_overview() from anon;
grant execute on function public.org_overview() to authenticated;
