-- Row level security. Every table is owner-only: a row is visible to the user
-- who owns the project it belongs to, and to nobody else. The browser only
-- ever holds the anon key, so these policies are the whole access model.

alter table public.profiles          enable row level security;
alter table public.projects          enable row level security;
alter table public.project_sections  enable row level security;
alter table public.brackets          enable row level security;
alter table public.lines             enable row level security;

-- profiles: read and update your own row only
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
    for select to authenticated using (id = auth.uid());

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
    for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles
    for insert to authenticated with check (id = auth.uid());

-- projects: full control of your own projects
drop policy if exists projects_select_own on public.projects;
create policy projects_select_own on public.projects
    for select to authenticated using (owner_id = auth.uid());

drop policy if exists projects_insert_own on public.projects;
create policy projects_insert_own on public.projects
    for insert to authenticated with check (owner_id = auth.uid());

drop policy if exists projects_update_own on public.projects;
create policy projects_update_own on public.projects
    for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists projects_delete_own on public.projects;
create policy projects_delete_own on public.projects
    for delete to authenticated using (owner_id = auth.uid());

-- child tables: reachable only through a project you own
drop policy if exists sections_all_own on public.project_sections;
create policy sections_all_own on public.project_sections
    for all to authenticated
    using (exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()))
    with check (exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()));

drop policy if exists brackets_all_own on public.brackets;
create policy brackets_all_own on public.brackets
    for all to authenticated
    using (exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()))
    with check (exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()));

drop policy if exists lines_all_own on public.lines;
create policy lines_all_own on public.lines
    for all to authenticated
    using (exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()))
    with check (
        exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid())
        and exists (select 1 from public.brackets b where b.id = bracket_id and b.project_id = lines.project_id)
    );

-- anon visitors get nothing at all
revoke all on public.profiles, public.projects, public.project_sections, public.brackets, public.lines from anon;
