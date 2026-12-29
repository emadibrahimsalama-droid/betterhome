-- Reading and writing a whole takeoff in one call.
-- The app edits a nested document; these two functions translate between that
-- document and the tables, so a save is one round trip and one transaction
-- instead of dozens of statements that can half-fail.

create or replace function public.create_project(p_name text default 'مشروع جديد')
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
    v_id uuid;
    v_section text;
    v_pos smallint := 0;
begin
    if auth.uid() is null then
        raise exception 'sign in first' using errcode = '28000';
    end if;

    insert into public.projects (owner_id, name)
    values (auth.uid(), coalesce(nullif(btrim(p_name), ''), 'مشروع جديد'))
    returning id into v_id;

    foreach v_section in array array['dig', 'fill', 'rebar', 'concrete', 'elec', 'finishing'] loop
        insert into public.project_sections (project_id, section_id, position, settings)
        values (v_id, v_section, v_pos, '{}'::jsonb);
        v_pos := v_pos + 1;
    end loop;

    return v_id;
end;
$$;

create or replace function public.get_project_doc(p_project_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
    v_doc jsonb;
begin
    if not exists (select 1 from public.projects p where p.id = p_project_id and p.owner_id = auth.uid()) then
        raise exception 'project not found' using errcode = 'P0002';
    end if;

    select jsonb_build_object(
        'project', jsonb_build_object(
            'id', p.id,
            'name', p.name,
            'client', p.client,
            'location', p.location,
            'notes', p.notes,
            'currency', p.currency,
            'updated_at', p.updated_at
        ),
        'sections', coalesce((
            select jsonb_object_agg(s.section_id, jsonb_build_object(
                'position', s.position,
                'activeBracketId', s.active_bracket_id,
                'settings', s.settings
            ))
            from public.project_sections s where s.project_id = p.id
        ), '{}'::jsonb),
        'brackets', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', b.id, 'section_id', b.section_id, 'name', b.name, 'position', b.position
            ) order by b.position)
            from public.brackets b where b.project_id = p.id
        ), '[]'::jsonb),
        'lines', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', l.id, 'bracket_id', l.bracket_id, 'section_id', l.section_id,
                'position', l.position, 'data', l.data
            ) order by l.position)
            from public.lines l where l.project_id = p.id
        ), '[]'::jsonb)
    )
    into v_doc
    from public.projects p
    where p.id = p_project_id;

    return v_doc;
end;
$$;

create or replace function public.save_project_doc(p_project_id uuid, p_doc jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
    v_owner uuid;
    v_section jsonb;
    v_key text;
    v_bracket jsonb;
    v_line jsonb;
    v_pos integer;
begin
    select owner_id into v_owner from public.projects where id = p_project_id;
    if v_owner is null or v_owner <> auth.uid() then
        raise exception 'project not found' using errcode = 'P0002';
    end if;

    -- project header
    update public.projects p set
        name     = coalesce(nullif(btrim(p_doc -> 'project' ->> 'name'), ''), p.name),
        client   = p_doc -> 'project' ->> 'client',
        location = p_doc -> 'project' ->> 'location',
        notes    = p_doc -> 'project' ->> 'notes',
        currency = coalesce(p_doc -> 'project' ->> 'currency', p.currency)
    where p.id = p_project_id;

    -- section settings
    for v_key, v_section in select key, value from jsonb_each(coalesce(p_doc -> 'sections', '{}'::jsonb)) loop
        insert into public.project_sections (project_id, section_id, position, active_bracket_id, settings)
        values (
            p_project_id,
            v_key,
            coalesce((v_section ->> 'position')::smallint, 0),
            nullif(v_section ->> 'activeBracketId', ''),
            coalesce(v_section -> 'settings', '{}'::jsonb)
        )
        on conflict (project_id, section_id) do update set
            position = excluded.position,
            active_bracket_id = excluded.active_bracket_id,
            settings = excluded.settings;
    end loop;

    -- children are replaced wholesale: the app sends the full document
    delete from public.lines where project_id = p_project_id;
    delete from public.brackets where project_id = p_project_id;

    for v_bracket in select value from jsonb_array_elements(coalesce(p_doc -> 'brackets', '[]'::jsonb)) loop
        insert into public.brackets (id, project_id, section_id, name, position)
        values (
            v_bracket ->> 'id',
            p_project_id,
            v_bracket ->> 'section_id',
            nullif(v_bracket ->> 'name', ''),
            coalesce((v_bracket ->> 'position')::integer, 0)
        );
    end loop;

    v_pos := 0;
    for v_line in select value from jsonb_array_elements(coalesce(p_doc -> 'lines', '[]'::jsonb)) loop
        insert into public.lines (id, project_id, bracket_id, section_id, position, data)
        values (
            v_line ->> 'id',
            p_project_id,
            v_line ->> 'bracket_id',
            v_line ->> 'section_id',
            coalesce((v_line ->> 'position')::integer, v_pos),
            coalesce(v_line -> 'data', '{}'::jsonb)
        );
        v_pos := v_pos + 1;
    end loop;

    return jsonb_build_object('saved_at', now());
end;
$$;

revoke all on function public.create_project(text) from anon;
revoke all on function public.get_project_doc(uuid) from anon;
revoke all on function public.save_project_doc(uuid, jsonb) from anon;
grant execute on function public.create_project(text) to authenticated;
grant execute on function public.get_project_doc(uuid) to authenticated;
grant execute on function public.save_project_doc(uuid, jsonb) to authenticated;
