-- =============================================================================
-- 0055  Citizen phone lookup for Firebase phone sign-in
-- docs/VAULT_BRIDGE_DESIGN.md §2 (D9, changed 2026-12-09)
--
-- BharatDoc's sign-in SMS is now sent and checked by Firebase Authentication. The phone hands
-- the server a Firebase ID token; the server proves it, then needs the Supabase auth user that
-- owns that number so it can open an ordinary Supabase session for it (everything else — RLS,
-- the citizen API, sign-out, "sign out other phones" — keeps working on auth.users as before).
--
-- GoTrue's admin API cannot look a user up by phone, so this function does, for the service
-- role only. It returns at most one row and says whether that account is a citizen principal
-- (0038's rule), so the caller can refuse a number that belongs to an operator account instead
-- of signing into it.
--
-- Additive: one function, no table or data change.
-- =============================================================================

create or replace function public.citizen_auth_user_for_phone(p_phone text)
returns table (user_id uuid, is_citizen boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, public.is_citizen_principal(u.id)
  from auth.users u
  where u.phone = p_phone
    and u.deleted_at is null
  order by u.created_at
  limit 1;
$$;

revoke execute on function public.citizen_auth_user_for_phone(text) from public, anon, authenticated;
grant execute on function public.citizen_auth_user_for_phone(text) to service_role;

comment on function public.citizen_auth_user_for_phone(text) is
  'Service role only. The auth user that owns an E.164-without-plus phone ("91XXXXXXXXXX"), '
  'and whether it is a citizen principal. Used by POST /api/citizen/auth/firebase.';
