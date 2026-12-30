-- The owner can end a member's session from the owner page.
--
-- One active session per account means the account has exactly one row in
-- active_sessions. Deleting that row is what signs the member out: their app
-- watches the row and closes itself, and the 15 second check catches the rest.
-- Guarded like the other member functions: the caller must own the company and
-- the target must be one of its members.

create or replace function public.admin_force_signout(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_org uuid;
    v_rows integer := 0;
begin
    v_org := public.admin_guard(p_user_id);
    delete from public.active_sessions s where s.user_id = p_user_id;
    get diagnostics v_rows = row_count;
    return jsonb_build_object('signed_out', v_rows > 0);
end;
$$;

grant execute on function public.admin_force_signout(uuid) to authenticated;
