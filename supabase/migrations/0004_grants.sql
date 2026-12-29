-- Table privileges for signed-in users.
-- RLS decides which rows a user may touch; these grants decide whether the role
-- may touch the table at all. Both are needed: a policy without a grant still
-- answers "permission denied".

grant usage on schema public to authenticated;

grant select, insert, update, delete on public.profiles         to authenticated;
grant select, insert, update, delete on public.projects         to authenticated;
grant select, insert, update, delete on public.project_sections to authenticated;
grant select, insert, update, delete on public.brackets         to authenticated;
grant select, insert, update, delete on public.lines            to authenticated;

-- nothing for anon: the app has no anonymous surface
revoke all on all tables in schema public from anon;
