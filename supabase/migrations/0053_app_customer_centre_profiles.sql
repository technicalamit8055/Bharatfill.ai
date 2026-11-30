-- =============================================================================
-- 0053  One profile per person at each centre: BharatDoc app accounts join the centre's own
--       customer record
-- Migrations 0024 (roaming), 0041 (app customers), 0044 (joined list), 0046 (locks),
-- 0047 (centre-added documents); docs/VAULT_BRIDGE_DESIGN.md §18
--
-- The problem: an app account is a `customers` row in the BharatDoc app organization (0041), and
-- a centre reaches it only through a roaming grant. A grant is a time-boxed READ, so an operator
-- serving an app customer had no applications, fill history, portal logins, document tools or
-- edits — and a centre that already had the person as its own customer ended up listing them
-- twice (its own row, plus the 0044 link to the app row).
--
-- The shape:
--
--   1. `citizen_centre_customers` — at most one of the centre's OWN customer rows per app
--      account. Made by the server (apps/web/lib/citizen/centre-profile.ts) only after the
--      citizen has approved that centre (a live grant over the app row: the consent), and only
--      for a row whose mobile is the citizen's verified sign-in number. When the centre already
--      has rows on that number the operator picks which one is this person, or adds them as new
--      — a family sharing one phone is normal, so the server never guesses.
--
--   2. The linked row is an ordinary own customer: every list, picker, policy and feature that
--      reads `organization_id = mine` just works. The citizen keeps the 0046 lever: "Centres
--      that saved your profile" already lists every centre row on their number, and a lock
--      closes this one like any other.
--
--   3. The app's documents are copied into the linked row (`documents.app_source_document_id`
--      names the app-organization document each copy came from). New syncs follow; a rename,
--      retype or delete in the app follows through; deleting the app account removes the
--      copies. Copies are skipped while the citizen has the centre locked.
--
--   4. The linked row replaces the 0044 bookmark: linking deletes the centre's roaming link to
--      the app row, and the grant trigger no longer re-links an app customer the centre has a
--      profile for. The app row's id redirects to the linked row in the dashboard.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. citizen_centre_customers
-- -----------------------------------------------------------------------------
create table if not exists public.citizen_centre_customers (
  citizen_id       uuid not null references public.citizen_accounts (id) on delete cascade,
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  customer_id      uuid not null unique references public.customers (id) on delete cascade,
  linked_by        uuid references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  primary key (citizen_id, organization_id)
);

comment on table public.citizen_centre_customers is
  'The centre''s own customer row for a BharatDoc app account (0053): one per centre, made by the server after the citizen approved that centre. Service role writes only.';

create index if not exists citizen_centre_customers_org_idx
  on public.citizen_centre_customers (organization_id);

-- The row belongs to the named centre, which is a real centre (never the app organization).
create or replace function public.check_citizen_centre_customer()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.organization_id = public.citizen_app_organization_id() or not exists (
    select 1 from public.customers c
    where c.id = new.customer_id
      and c.organization_id = new.organization_id
      and c.deleted_at is null
  ) then
    raise exception 'ASSISTIGO_CENTRE_PROFILE_WRONG_CENTRE: a centre profile is one of that centre''s own customers'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke execute on function public.check_citizen_centre_customer() from public;

drop trigger if exists citizen_centre_customers_check on public.citizen_centre_customers;
create trigger citizen_centre_customers_check
  before insert or update on public.citizen_centre_customers
  for each row execute function public.check_citizen_centre_customer();

alter table public.citizen_centre_customers enable row level security;

-- The centre sees which of its customers use the app. No write policy: the server links.
drop policy if exists citizen_centre_customers_select on public.citizen_centre_customers;
create policy citizen_centre_customers_select on public.citizen_centre_customers
  for select to authenticated
  using (public.is_org_member(organization_id));

-- -----------------------------------------------------------------------------
-- 3. Copies of the app's documents
-- -----------------------------------------------------------------------------
alter table public.documents
  add column if not exists app_source_document_id uuid
    references public.documents (id) on delete set null;

comment on column public.documents.app_source_document_id is
  'The BharatDoc app document this centre copy came from (0053). Server-written; renames and deletes in the app follow it.';

create unique index if not exists documents_app_source_uidx
  on public.documents (organization_id, app_source_document_id)
  where app_source_document_id is not null;

-- -----------------------------------------------------------------------------
-- The centre's profile for an app customer, if it has one
-- -----------------------------------------------------------------------------
create or replace function public.centre_profile_for_app_customer(
  p_app_customer_id uuid,
  p_organization_id uuid
)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select l.customer_id
  from public.citizen_accounts a
  join public.citizen_centre_customers l
    on l.citizen_id = a.id and l.organization_id = p_organization_id
  join public.customers c on c.id = l.customer_id and c.deleted_at is null
  where a.customer_id = p_app_customer_id
    and public.has_org_role(p_organization_id, array['owner', 'manager', 'operator', 'viewer'])
  limit 1;
$$;

comment on function public.centre_profile_for_app_customer(uuid, uuid) is
  'The caller''s centre''s own customer row for this BharatDoc app customer (0053), or null. Member roles only.';

revoke execute on function public.centre_profile_for_app_customer(uuid, uuid) from public;
revoke execute on function public.centre_profile_for_app_customer(uuid, uuid) from anon;
grant execute on function public.centre_profile_for_app_customer(uuid, uuid) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. A grant no longer bookmarks an app customer the centre has a profile for
-- -----------------------------------------------------------------------------
create or replace function public.link_customer_on_grant()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- A centre's own customer needs no link (support or test paths can grant over one, and so
  -- does a citizen's approval for a locked home centre, 0046).
  if exists (
    select 1 from public.customers c
    where c.id = new.customer_id and c.organization_id = new.organization_id
  ) then
    return new;
  end if;

  -- An app customer this centre already holds as its own (0053): that row is the one it works with.
  if exists (
    select 1
    from public.citizen_accounts a
    join public.citizen_centre_customers l
      on l.citizen_id = a.id and l.organization_id = new.organization_id
    where a.customer_id = new.customer_id
  ) then
    return new;
  end if;

  insert into public.customer_roaming_links (organization_id, customer_id, linked_by, last_served_at)
  values (new.organization_id, new.customer_id, new.granted_to_user_id, new.granted_at)
  on conflict (organization_id, customer_id) do update
    set last_served_at = greatest(public.customer_roaming_links.last_served_at, excluded.last_served_at);

  return new;
end;
$$;

comment on function public.link_customer_on_grant() is
  'A roaming grant puts the customer in the visiting centre''s list (0044) unless it is an app customer the centre holds as its own (0053). The link grants no access.';

revoke execute on function public.link_customer_on_grant() from public;
