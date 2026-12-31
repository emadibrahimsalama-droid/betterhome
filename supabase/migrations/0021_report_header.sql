-- 0021: the report header the app prints
--
-- record_report() writes the row and the app reads it back to print the author,
-- the report date and the moment the session signed in. Two things stopped that
-- from reaching the paper:
--   * 0019 created the row level policies but never granted the table, so the
--     read-back failed with "permission denied for table reports"; the app fell
--     back to the signed-in email and printed no sign-in time at all;
--   * the author came from profiles.username, which is empty for the owner, so
--     the header showed his email instead of his name.

grant select, insert, delete on public.reports to authenticated;

create or replace function public.record_report(
    p_kind text,
    p_project_id uuid,
    p_project_name text,
    p_method text default '',
    p_regions text default '',
    p_total text default ''
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_uid uuid := auth.uid();
    v_org uuid := public.my_org_id();
    v_author text;
    v_signed_in timestamptz;
    v_id uuid;
begin
    if v_uid is null then
        raise exception 'not signed in' using errcode = '42501';
    end if;
    if v_org is null then
        raise exception 'no organisation' using errcode = '42501';
    end if;
    -- his name first: the profile's full name, then the username, then the
    -- name on the account itself, and only then the email
    select coalesce(
             nullif(btrim(p.full_name), ''),
             nullif(btrim(p.username), ''),
             nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
             u.email,
             ''
           )
      into v_author
      from auth.users u
      left join public.profiles p on p.id = u.id
     where u.id = v_uid;
    select s.signed_in_at into v_signed_in from public.active_sessions s where s.user_id = v_uid;
    insert into public.reports (org_id, user_id, author, kind, project_id, project_name, method, regions, total, signed_in_at)
    values (v_org, v_uid, coalesce(v_author, ''), coalesce(p_kind, 'pdf'), p_project_id, coalesce(p_project_name, ''), coalesce(p_method, ''), coalesce(p_regions, ''), coalesce(p_total, ''), v_signed_in)
    returning id into v_id;
    return v_id;
end;
$$;

grant execute on function public.record_report(text, uuid, text, text, text, text) to authenticated;
