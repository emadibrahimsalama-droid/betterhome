-- Which device signed in.
--
-- "signed in from another device" is only useful if the owner can tell a new
-- device from one this account already used. The app now keeps a device id of
-- its own (a random value stored on the device) and sends it with the session,
-- so every sign-in can be recognised afterwards.

alter table public.active_sessions add column if not exists device_id text;
alter table public.signin_events add column if not exists device_id text;

create index if not exists signin_events_device_idx on public.signin_events (user_id, device_id, created_at desc);

drop function if exists public.start_session(text, text);

create or replace function public.start_session(p_session_id text, p_device text default null, p_device_id text default null)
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

    insert into public.active_sessions (user_id, session_id, device, device_id, signed_in_at, updated_at)
    values (v_uid, p_session_id, p_device, p_device_id, now(), now())
    on conflict (user_id) do update
        set session_id = excluded.session_id,
            device = excluded.device,
            device_id = coalesce(excluded.device_id, public.active_sessions.device_id),
            signed_in_at = now(),
            updated_at = now();

    if v_replaced then
        v_org := public.my_org_id();
        select coalesce(nullif(btrim(p.username), ''), u.email)
          into v_account
          from auth.users u
          left join public.profiles p on p.id = u.id
         where u.id = v_uid;
        insert into public.signin_events (user_id, org_id, account, device, device_id)
        values (v_uid, v_org, v_account, p_device, p_device_id)
        returning id into v_event;
    end if;

    return jsonb_build_object('replaced', v_replaced, 'event_id', v_event);
end;
$$;

grant execute on function public.start_session(text, text, text) to authenticated;
