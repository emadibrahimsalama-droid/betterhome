-- Hasr Shamel - core schema
-- A project owns its six sections, each section owns brackets (أقواس), and each
-- bracket owns lines (بنود). Line payloads stay as JSON because every band has
-- its own fields (a rebar line has a diameter, a finishing line has a band and
-- a size), while the structure around them is relational.

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------- profiles
create table if not exists public.profiles (
    id          uuid primary key references auth.users (id) on delete cascade,
    full_name   text,
    company     text default 'المباني للمقاولات',
    phone       text,
    locale      text default 'ar',
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now()
);

comment on table public.profiles is 'One row per signed-in user, created automatically on signup.';

-- ---------------------------------------------------------------- projects
create table if not exists public.projects (
    id          uuid primary key default gen_random_uuid(),
    owner_id    uuid not null references auth.users (id) on delete cascade,
    name        text not null default 'مشروع جديد',
    client      text,
    location    text,
    notes       text,
    currency    text not null default 'EGP',
    status      text not null default 'active' check (status in ('active', 'archived')),
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now(),
    constraint projects_name_not_blank check (length(btrim(name)) > 0)
);

create index if not exists projects_owner_idx on public.projects (owner_id, status, updated_at desc);

-- ------------------------------------------------------- project sections
-- The six bands, in the order the app shows them. Settings hold the optional
-- allowances and prices for that band (lap, wastage, ton price, swelling,
-- compaction, concrete mix percentages).
create table if not exists public.project_sections (
    project_id          uuid not null references public.projects (id) on delete cascade,
    section_id          text not null check (section_id in ('dig', 'fill', 'rebar', 'concrete', 'elec', 'finishing')),
    position            smallint not null,
    active_bracket_id   text,
    settings            jsonb not null default '{}'::jsonb,
    primary key (project_id, section_id)
);

-- ---------------------------------------------------------------- brackets
-- Bracket and line ids come from the client (randomUUID in the app), so a
-- line keeps its identity when the same project is opened on another device.
create table if not exists public.brackets (
    id          text primary key,
    project_id  uuid not null references public.projects (id) on delete cascade,
    section_id  text not null check (section_id in ('dig', 'fill', 'rebar', 'concrete', 'elec', 'finishing')),
    name        text,
    position    integer not null default 0,
    created_at  timestamptz not null default now()
);

create index if not exists brackets_project_idx on public.brackets (project_id, section_id, position);

-- ------------------------------------------------------------------- lines
create table if not exists public.lines (
    id          text primary key,
    project_id  uuid not null references public.projects (id) on delete cascade,
    bracket_id  text not null references public.brackets (id) on delete cascade,
    section_id  text not null check (section_id in ('dig', 'fill', 'rebar', 'concrete', 'elec', 'finishing')),
    position    integer not null default 0,
    data        jsonb not null default '{}'::jsonb,
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now()
);

create index if not exists lines_bracket_idx on public.lines (bracket_id, position);
create index if not exists lines_project_section_idx on public.lines (project_id, section_id);
create index if not exists lines_data_idx on public.lines using gin (data jsonb_path_ops);

-- --------------------------------------------------------------- updated_at
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
    new.updated_at = now();
    return new;
end;
$$;

drop trigger if exists projects_touch on public.projects;
create trigger projects_touch before update on public.projects
    for each row execute function public.touch_updated_at();

drop trigger if exists lines_touch on public.lines;
create trigger lines_touch before update on public.lines
    for each row execute function public.touch_updated_at();

drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles
    for each row execute function public.touch_updated_at();

-- ------------------------------------------------------- profile on signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    insert into public.profiles (id, full_name, phone)
    values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''), new.raw_user_meta_data ->> 'phone')
    on conflict (id) do nothing;
    return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
    for each row execute function public.handle_new_user();
