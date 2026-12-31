-- 0022: the permits on a store movement
--
-- An إذن توريد or an إذن صرف is a piece of paper (a photo, a scan, a PDF) that
-- proves a movement. It hangs off the movement, never off the item, and it is
-- kept in a private bucket: the file is only readable through a signed link the
-- app asks for as the signed-in user, and only for a member of the company.
--
-- Writes go through warehouse_attach_permit() so the row and the object cannot
-- drift apart, and the object's path is fixed by the function's own prefix.

create table if not exists public.warehouse_movement_files (
    id               uuid primary key default gen_random_uuid(),
    org_id           uuid not null references public.organisations (id) on delete cascade,
    movement_id      uuid not null references public.warehouse_movements (id) on delete cascade,
    path             text not null,
    file_name        text not null,
    mime_type        text not null,
    byte_size        integer,
    uploaded_by      uuid not null references auth.users (id),
    uploaded_by_email text,
    created_at       timestamptz not null default now()
);

create index if not exists warehouse_movement_files_movement_idx
    on public.warehouse_movement_files (movement_id, created_at);
create index if not exists warehouse_movement_files_org_idx
    on public.warehouse_movement_files (org_id, created_at desc);

alter table public.warehouse_movement_files enable row level security;

drop policy if exists warehouse_movement_files_select on public.warehouse_movement_files;
create policy warehouse_movement_files_select on public.warehouse_movement_files
    for select to authenticated using (public.is_org_member(org_id));

revoke insert, update, delete, truncate on public.warehouse_movement_files from authenticated, anon;
grant select on public.warehouse_movement_files to authenticated;

-- ------------------------------------------------------------------ bucket
-- one private bucket; the first folder of every object is the organisation id,
-- which is what the storage policies below check
insert into storage.buckets (id, name, public)
values ('warehouse-permits', 'warehouse-permits', false)
on conflict (id) do nothing;

drop policy if exists warehouse_permits_read on storage.objects;
create policy warehouse_permits_read on storage.objects
    for select to authenticated
    using (
        bucket_id = 'warehouse-permits'
        and public.is_org_member(((storage.foldername(name))[1])::uuid)
    );

drop policy if exists warehouse_permits_write on storage.objects;
create policy warehouse_permits_write on storage.objects
    for insert to authenticated
    with check (
        bucket_id = 'warehouse-permits'
        and public.is_org_member(((storage.foldername(name))[1])::uuid)
    );

drop policy if exists warehouse_permits_delete on storage.objects;
create policy warehouse_permits_delete on storage.objects
    for delete to authenticated
    using (
        bucket_id = 'warehouse-permits'
        and public.is_org_owner(((storage.foldername(name))[1])::uuid)
    );

-- ------------------------------------------------------------- registering
-- The app uploads the object first (the browser holds the bytes), then calls
-- this to record it. The path has to sit under the caller's organisation, and
-- the movement has to be one of that organisation's.
create or replace function public.warehouse_attach_permit(
    p_movement_id uuid,
    p_path text,
    p_file_name text,
    p_mime_type text,
    p_byte_size integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
    v_movement public.warehouse_movements;
    v_email text;
    v_id uuid;
    v_prefix text;
begin
    v_org := public.warehouse_guard(true);
    select * into v_movement from public.warehouse_movements m
     where m.id = p_movement_id and m.org_id = v_org;
    if v_movement.id is null then
        raise exception 'الحركة مش موجودة في شركتك' using errcode = '42501';
    end if;
    v_prefix := v_org::text || '/' || p_movement_id::text || '/';
    if p_path is null or left(p_path, length(v_prefix)) <> v_prefix then
        raise exception 'مسار الملف لازم يكون جوه مجلد الحركة' using errcode = '22023';
    end if;
    if coalesce(btrim(p_file_name), '') = '' then
        raise exception 'اسم الملف مطلوب' using errcode = '22023';
    end if;
    select coalesce(u.email, '') into v_email from auth.users u where u.id = auth.uid();
    insert into public.warehouse_movement_files
        (org_id, movement_id, path, file_name, mime_type, byte_size, uploaded_by, uploaded_by_email)
    values
        (v_org, p_movement_id, p_path, p_file_name, coalesce(nullif(p_mime_type, ''), 'application/octet-stream'),
         p_byte_size, auth.uid(), v_email)
    returning id into v_id;
    return jsonb_build_object('id', v_id, 'path', p_path, 'file_name', p_file_name);
end;
$$;

grant execute on function public.warehouse_attach_permit(uuid, text, text, text, integer) to authenticated;

-- the permits of one movement, for the row and for the report
create or replace function public.warehouse_movement_permits(p_movement_id uuid)
returns jsonb
language sql
security definer
set search_path = public
stable
as $$
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', f.id,
        'path', f.path,
        'file_name', f.file_name,
        'mime_type', f.mime_type,
        'byte_size', f.byte_size,
        'created_at', f.created_at,
        'uploaded_by_email', f.uploaded_by_email
    ) order by f.created_at), '[]'::jsonb)
    from public.warehouse_movement_files f
    join public.warehouse_movements m on m.id = f.movement_id
    where f.movement_id = p_movement_id and public.is_org_member(m.org_id);
$$;

grant execute on function public.warehouse_movement_permits(uuid) to authenticated;

-- ------------------------------------------------- the day's report, with ids
-- The report has to name each movement so a permit can be shown beside it, and
-- the movements it returns had no id of their own.
create or replace function public.warehouse_daily_report(p_on date default current_date)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
    v_on date := coalesce(p_on, current_date);
    v jsonb;
begin
    v_org := public.warehouse_guard(false);

    select jsonb_build_object(
        'org', (select o.name from public.organisations o where o.id = v_org),
        'date', v_on,
        'items', coalesce((
            select jsonb_agg(jsonb_build_object(
                'name', i.name, 'unit', i.unit, 'category', i.category,
                'opening', coalesce(op.qty, 0),
                'in', coalesce(inn.qty, 0),
                'out', coalesce(outt.qty, 0),
                'closing', coalesce(op.qty, 0) + coalesce(inn.qty, 0) - coalesce(outt.qty, 0),
                'moved', coalesce(inn.qty, 0) + coalesce(outt.qty, 0)
            ) order by i.name)
            from public.warehouse_items i
            left join (
                select m.item_id, sum(m.direction * m.qty) as qty
                from public.warehouse_movements m
                where m.org_id = v_org and m.occurred_on < v_on
                group by m.item_id
            ) op on op.item_id = i.id
            left join (
                select m.item_id, sum(m.qty) as qty
                from public.warehouse_movements m
                where m.org_id = v_org and m.occurred_on = v_on and m.direction = 1
                group by m.item_id
            ) inn on inn.item_id = i.id
            left join (
                select m.item_id, sum(m.qty) as qty
                from public.warehouse_movements m
                where m.org_id = v_org and m.occurred_on = v_on and m.direction = -1
                group by m.item_id
            ) outt on outt.item_id = i.id
            where i.archived_at is null
               or exists (select 1 from public.warehouse_movements m where m.item_id = i.id and m.occurred_on = v_on)
        ), '[]'::jsonb),
        'movements', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', m.id,
                'item', i.name, 'unit', i.unit, 'kind', m.kind, 'qty', m.qty,
                'engineer', m.engineer, 'place', m.place, 'supplier', m.supplier,
                'note', m.note, 'occurred_on', m.occurred_on, 'created_at', m.created_at,
                'created_by_email', m.created_by_email,
                'void_reason', m.void_reason
            ) order by m.created_at)
            from public.warehouse_movements m
            join public.warehouse_items i on i.id = m.item_id
            where m.org_id = v_org and m.occurred_on = v_on
        ), '[]'::jsonb),
        'totals', jsonb_build_object(
            'items', (select count(*) from public.warehouse_items i where i.org_id = v_org and i.archived_at is null),
            'movements', (select count(*) from public.warehouse_movements m where m.org_id = v_org and m.occurred_on = v_on),
            'in', (select count(*) from public.warehouse_movements m where m.org_id = v_org and m.occurred_on = v_on and m.direction = 1),
            'out', (select count(*) from public.warehouse_movements m where m.org_id = v_org and m.occurred_on = v_on and m.direction = -1)
        )
    ) into v;

    return v;
end;
$$;

grant execute on function public.warehouse_daily_report(date) to authenticated;
