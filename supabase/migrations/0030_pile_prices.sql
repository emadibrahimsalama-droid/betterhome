-- 0030: the price that belongs to a pile type
--
-- «الخوازيق نوعين»: a concrete pile and a bentonite pile are not the same
-- price, so the price is remembered per type and per company, the same way the
-- interlock price is remembered per thickness. A suggestion only: the line
-- keeps whatever he types, and the figure he finally uses is stored here.
--
-- pile_type is plain text on purpose: a third type is one line in the app's
-- PILE_TYPES and works without another migration.

create table if not exists public.pile_prices (
    org_id     uuid not null references public.organisations (id) on delete cascade,
    pile_type  text not null check (length(btrim(pile_type)) > 0),
    price      numeric(12, 2) not null check (price > 0),
    updated_by uuid references auth.users (id),
    updated_at timestamptz not null default now(),
    primary key (org_id, pile_type)
);

comment on table public.pile_prices is
    'The last price per pile used for each kind of pile, per company. A suggestion for the next line, never a lock.';

alter table public.pile_prices enable row level security;

drop policy if exists pile_prices_select on public.pile_prices;
create policy pile_prices_select on public.pile_prices
    for select to authenticated using (public.is_org_member(org_id));

revoke insert, update, delete, truncate on public.pile_prices from authenticated, anon;
grant select on public.pile_prices to authenticated;

-- every type the company has priced, as [{ pile_type, price }]
create or replace function public.pile_rates()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
    select coalesce(
        jsonb_agg(jsonb_build_object('pile_type', r.pile_type, 'price', r.price) order by r.pile_type),
        '[]'::jsonb
    )
    from public.pile_prices r
    where r.org_id = public.my_org_id();
$$;

create or replace function public.pile_rate_save(p_type text, p_price numeric)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org   uuid := public.my_org_id();
    v_type  text := btrim(coalesce(p_type, ''));
    v_price numeric := round(coalesce(p_price, 0), 2);
begin
    if v_org is null then
        raise exception 'مش عضو في شركة' using errcode = '42501';
    end if;
    if v_type = '' then
        raise exception 'نوع الخازوق مطلوب' using errcode = '22023';
    end if;
    if v_price <= 0 then
        raise exception 'سعر الخازوق لازم يكون أكبر من صفر' using errcode = '22023';
    end if;
    insert into public.pile_prices (org_id, pile_type, price, updated_by, updated_at)
    values (v_org, v_type, v_price, auth.uid(), now())
    on conflict (org_id, pile_type) do update
        set price = excluded.price,
            updated_by = excluded.updated_by,
            updated_at = now();
    return jsonb_build_object('pile_type', v_type, 'price', v_price);
end;
$$;

revoke all on function public.pile_rates() from anon;
revoke all on function public.pile_rate_save(text, numeric) from anon;
grant execute on function public.pile_rates() to authenticated;
grant execute on function public.pile_rate_save(text, numeric) to authenticated;
