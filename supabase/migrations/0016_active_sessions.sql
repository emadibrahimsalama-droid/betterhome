-- One active session per account, and the owner hears about every takeover.
--
-- Supabase keeps as many sessions as there are devices. A company account that
-- is handed to a storekeeper should not stay open on the old phone, so the app
-- registers one row per account here. Whoever signs in last owns that row; every
-- other open copy of the app sees the row change and closes itself. The previous
-- holder is recorded as a sign-in event so the owner can be told who came back
-- and when.

create table if not exists public.active_sessions (
    user_id      uuid primary key references auth.users (id) on delete cascade,
    session_id   text not null,
    device       text,
    signed_in_at timestamptz not null default now(),
    updated_at   timestamptz not null default now()
);

create table if not exists public.signin_events (
    id         uuid primary key default gen_random_uuid(),
    user_id    uuid not null references auth.users (id) on delete cascade,
    org_id     uuid references public.organisations (id) on delete set null,
    account    text,
    device     text,
    kind       text not null default 'replaced_session',
    created_at timestamptz not null default now(),
    seen_at    timestamptz
);

create index if not exists signin_events_org_idx on public.signin_events (org_id, created_at desc);

-- which way the owner hears about a takeover; the app reads it and the channel
-- can be changed without a new build
create table if not exists public.app_settings (
    key        text primary key,
    value      text not null,
    updated_at timestamptz not null default now()
);

insert into public.app_settings (key, value)
values ('signin_notify_channel', 'in_app')
on conflict (key) do nothing;

alter table public.active_sessions enable row level security;
alter table public.signin_events enable row level security;
alter table public.app_settings enable row level security;

drop policy if exists active_sessions_self on public.active_sessions;
create policy active_sessions_self on public.active_sessions
    for all to authenticated
    using (user_id = auth.uid())
    with check (user_id = auth.uid());

drop policy if exists signin_events_insert_self on public.signin_events;
create policy signin_events_insert_self on public.signin_events
    for insert to authenticated
    with check (user_id = auth.uid());

drop policy if exists signin_events_owner_read on public.signin_events;
create policy signin_events_owner_read on public.signin_events
    for select to authenticated
    using (public.is_org_owner(org_id));

drop policy if exists signin_events_owner_seen on public.signin_events;
create policy signin_events_owner_seen on public.signin_events
    for update to authenticated
    using (public.is_org_owner(org_id))
    with check (public.is_org_owner(org_id));

drop policy if exists app_settings_read on public.app_settings;
create policy app_settings_read on public.app_settings
    for select to authenticated
    using (true);

drop policy if exists app_settings_owner_write on public.app_settings;
create policy app_settings_owner_write on public.app_settings
    for all to authenticated
    using (public.is_org_owner(public.my_org_id()))
    with check (public.is_org_owner(public.my_org_id()));

-- Signing in: claim the account's single session row and, when somebody else
-- held it a moment ago, record who came back so the owner can be told.
create or replace function public.start_session(p_session_id text, p_device text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_uid uuid := auth.uid();
    v_prev text;
    v_org uuid;
    v_account text;
    v_replaced boolean := false;
    v_event uuid;
begin
    if v_uid is null then
        raise exception 'not signed in' using errcode = '42501';
    end if;
    if coalesce(btrim(p_session_id), '') = '' then
        raise exception 'missing session id' using errcode = '22023';
    end if;

    select s.session_id into v_prev from public.active_sessions s where s.user_id = v_uid for update;
    v_replaced := v_prev is not null and v_prev <> p_session_id;

    insert into public.active_sessions (user_id, session_id, device, signed_in_at, updated_at)
    values (v_uid, p_session_id, p_device, now(), now())
    on conflict (user_id) do update
        set session_id = excluded.session_id,
            device = excluded.device,
            signed_in_at = now(),
            updated_at = now();

    if v_replaced then
        v_org := public.my_org_id();
        select coalesce(nullif(btrim(p.username), ''), u.email)
          into v_account
          from auth.users u
          left join public.profiles p on p.id = u.id
         where u.id = v_uid;
        insert into public.signin_events (user_id, org_id, account, device)
        values (v_uid, v_org, v_account, p_device)
        returning id into v_event;
    end if;

    return jsonb_build_object('replaced', v_replaced, 'event_id', v_event);
end;
$$;

-- The other devices ask this to find out whether they still hold the account.
create or replace function public.my_session_alive(p_session_id text)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
    select exists (
        select 1 from public.active_sessions s
        where s.user_id = auth.uid() and s.session_id = p_session_id
    );
$$;

create or replace function public.end_session(p_session_id text)
returns void
language sql
security definer
set search_path = public
as $$
    delete from public.active_sessions s
    where s.user_id = auth.uid() and s.session_id = p_session_id;
$$;

grant execute on function public.start_session(text, text) to authenticated;
grant execute on function public.my_session_alive(text) to authenticated;
grant execute on function public.end_session(text) to authenticated;

-- live updates: the other device closes itself, the owner's badge lights up
do $$
begin
    begin
        alter publication supabase_realtime add table public.active_sessions;
    exception when duplicate_object then null; when undefined_object then null;
    end;
    begin
        alter publication supabase_realtime add table public.signin_events;
    exception when duplicate_object then null; when undefined_object then null;
    end;
end;
$$;

-- row level security decides which rows, these grants decide whether the role
-- may touch the table at all; without them the app sees permission denied
grant select, insert, update, delete on public.active_sessions to authenticated;
grant select, insert, update on public.signin_events to authenticated;
grant select, insert, update, delete on public.app_settings to authenticated;
grant all on public.active_sessions, public.signin_events, public.app_settings to service_role;

-- where the Telegram bridge keeps its own "already sent" marker, separate from
-- the in-app list's seen_at so opening the bell does not hide a notification
alter table public.signin_events add column if not exists notified_at timestamptz;
