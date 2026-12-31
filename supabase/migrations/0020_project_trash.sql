-- A recoverable delete for projects.
--
-- A project holds the survey, the regions and every quantity. One tap on a
-- trash icon must not end that, so a delete marks the project and moves it to a
-- bin the owner can restore from for 30 days; only after that is it gone for
-- good. The owner deletes any project in the organisation, a member only their
-- own.

alter table public.projects add column if not exists deleted_at timestamptz;
alter table public.projects add column if not exists deleted_by uuid;

create index if not exists projects_deleted_idx on public.projects (org_id, deleted_at desc);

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
    if not (public.is_org_owner(v_org) or v_owner = v_uid) then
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
    if not (public.is_org_owner(v_org) or v_owner = v_uid) then
        raise exception 'not allowed' using errcode = '42501';
    end if;
    update public.projects
       set deleted_at = null, deleted_by = null
     where id = p_project and deleted_at > now() - interval '30 days';
    return true;
end;
$$;

-- what the bin shows: name, who deleted it, when, and how long is left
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
       and (public.is_org_owner(p.org_id) or p.owner_id = auth.uid())
     order by p.deleted_at desc;
$$;

grant execute on function public.delete_project(uuid) to authenticated;
grant execute on function public.restore_project(uuid) to authenticated;
grant execute on function public.project_bin() to authenticated;
