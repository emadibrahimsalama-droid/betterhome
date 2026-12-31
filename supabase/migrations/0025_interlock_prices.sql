-- 0025: the interlock price that belongs to a thickness
--
-- «لأن ده بسعر وده بسعر»: a 6 cm paver and an 8 cm paver are not the same
-- price. The price is remembered per thickness and per company, so the next
-- time he picks 8 cm the app offers what he last paid for 8 cm instead of what
-- he paid for 6. It is a suggestion only: the line keeps whatever he types, and
-- the figure he finally uses is the one stored for next time.

create table if not exists public.interlock_prices (
    org_id       uuid not null references public.organisations (id) on delete cascade,
    thickness_cm numeric(6, 2) not null check (thickness_cm > 0),
    price        numeric(12, 2) not null check (price > 0),
    updated_by   uuid references auth.users (id),
    updated_at   timestamptz not null default now(),
    primary key (org_id, thickness_cm)
);

comment on table public.interlock_prices is
    'The last unit price used for an interlock thickness, per company. A suggestion for the next line, never a lock.';

alter table public.interlock_prices enable row level security;

drop policy if exists interlock_prices_select on public.interlock_prices;
create policy interlock_prices_select on public.interlock_prices
    for select to authenticated using (public.is_org_member(org_id));

revoke insert, update, delete, truncate on public.interlock_prices from authenticated, anon;
grant select on public.interlock_prices to authenticated;

-- every thickness the company has priced, as [{ thk, price }]
create or replace function public.interlock_rates()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
    select coalesce(
        jsonb_agg(jsonb_build_object('thk', r.thickness_cm, 'price', r.price) order by r.thickness_cm),
        '[]'::jsonb
    )
    from public.interlock_prices r
    where r.org_id = public.my_org_id();
$$;

create or replace function public.interlock_rate_save(p_thickness numeric, p_price numeric)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org   uuid := public.my_org_id();
    v_thk   numeric := round(coalesce(p_thickness, 0), 2);
    v_price numeric := round(coalesce(p_price, 0), 2);
begin
    if v_org is null then
        raise exception 'مش عضو في شركة' using errcode = '42501';
    end if;
    if v_thk <= 0 then
        raise exception 'سماكة الإنترلوك لازم تكون أكبر من صفر' using errcode = '22023';
    end if;
    if v_price <= 0 then
        raise exception 'سعر المتر لازم يكون أكبر من صفر' using errcode = '22023';
    end if;
    insert into public.interlock_prices (org_id, thickness_cm, price, updated_by, updated_at)
    values (v_org, v_thk, v_price, auth.uid(), now())
    on conflict (org_id, thickness_cm) do update
        set price = excluded.price,
            updated_by = excluded.updated_by,
            updated_at = now();
    return jsonb_build_object('thk', v_thk, 'price', v_price);
end;
$$;

revoke all on function public.interlock_rates() from anon;
revoke all on function public.interlock_rate_save(numeric, numeric) from anon;
grant execute on function public.interlock_rates() to authenticated;
grant execute on function public.interlock_rate_save(numeric, numeric) to authenticated;
