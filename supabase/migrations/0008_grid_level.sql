-- ميزانية شبكية: a grid-levelling excavation band, first in the work order.
-- It has no lines or brackets of its own: the readings, the formation level and
-- the site area live in the section settings, and the arithmetic is done in the
-- app. The tables only need to accept the new section id.

alter table public.project_sections drop constraint if exists project_sections_section_id_check;
alter table public.project_sections add constraint project_sections_section_id_check
    check (section_id in ('grid', 'dig', 'fill', 'rebar', 'concrete', 'elec', 'finishing'));

alter table public.brackets drop constraint if exists brackets_section_id_check;
alter table public.brackets add constraint brackets_section_id_check
    check (section_id in ('grid', 'dig', 'fill', 'rebar', 'concrete', 'elec', 'finishing'));

alter table public.lines drop constraint if exists lines_section_id_check;
alter table public.lines add constraint lines_section_id_check
    check (section_id in ('grid', 'dig', 'fill', 'rebar', 'concrete', 'elec', 'finishing'));

create or replace function public.create_project(p_name text default 'مشروع جديد')
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
    v_id uuid;
    v_org uuid;
    v_section text;
    v_pos smallint := 0;
begin
    if auth.uid() is null then
        raise exception 'sign in first' using errcode = '28000';
    end if;

    v_org := public.my_org_id();

    insert into public.projects (owner_id, name, org_id)
    values (auth.uid(), coalesce(nullif(btrim(p_name), ''), 'مشروع جديد'), v_org)
    returning id into v_id;

    foreach v_section in array array['grid', 'dig', 'fill', 'rebar', 'concrete', 'elec', 'finishing'] loop
        insert into public.project_sections (project_id, section_id, position, settings)
        values (v_id, v_section, v_pos, '{}'::jsonb);
        v_pos := v_pos + 1;
    end loop;

    return v_id;
end;
$$;

revoke all on function public.create_project(text) from anon;
grant execute on function public.create_project(text) to authenticated;
