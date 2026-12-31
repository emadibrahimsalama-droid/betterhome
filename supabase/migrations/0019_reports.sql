-- A record of every report made, so old and test ones can be deleted from the app.
--
-- The row records the file that was produced: when, by whom, for which project,
-- and which method the grid figure came from. Deleting a row deletes the record
-- of the report only: the survey, the regions and the quantities behind it are
-- kept, because the report is a snapshot of work, not the work itself.

create table if not exists public.reports (
    id uuid primary key default gen_random_uuid(),
    org_id uuid not null,
    user_id uuid not null default auth.uid(),
    author text not null default '',
    kind text not null default 'pdf',
    project_id uuid,
    project_name text not null default '',
    method text not null default '',
    regions text not null default '',
    total text not null default '',
    -- the moment the session that produced the report signed in, stored as a
    -- fact on the row rather than recomputed later
    signed_in_at timestamptz,
    created_at timestamptz not null default now()
);

alter table public.reports add column if not exists signed_in_at timestamptz;

create index if not exists reports_org_idx on public.reports (org_id, created_at desc);

alter table public.reports enable row level security;

drop policy if exists reports_select on public.reports;
create policy reports_select on public.reports
    for select using (public.is_org_member(org_id));

drop policy if exists reports_insert on public.reports;
create policy reports_insert on public.reports
    for insert with check (public.is_org_member(org_id) and user_id = auth.uid());

-- the owner deletes any report in the organisation, a member only their own
drop policy if exists reports_delete on public.reports;
create policy reports_delete on public.reports
    for delete using (public.is_org_owner(org_id) or user_id = auth.uid());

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
    select coalesce(nullif(btrim(p.username), ''), u.email, '')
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
