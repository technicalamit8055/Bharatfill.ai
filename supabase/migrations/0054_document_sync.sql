-- =============================================================================
-- 0054  Document sync between centres and the BharatDoc app: one link, recorded state
-- Migrations 0038 (vault), 0041 (app mirror), 0043 (folders), 0047 (centre-added documents),
-- 0053 (centre profiles); docs/VAULT_BRIDGE_DESIGN.md §19
--
-- Before this, a shared document was tied together by two chains — the vault row named its
-- app-organization copy (`citizen_vault_documents.mirror_document_id`, 0041), and each centre
-- copy named that app copy (`documents.app_source_document_id`, 0053) — and nothing recorded
-- whether a copy was made. A failed mirror, a failed seal or a skipped copy left a log line and
-- nothing else, and a document an operator uploaded on a centre's own profile (0053) never
-- reached the citizen at all.
--
-- The shape now:
--
--   1. The citizen's vault row is the hub. Every customer-side copy of a shared document — the
--      app-organization copy, each centre's copy, and the centre file a vault row was made from
--      — names it in `documents.vault_document_id` (or `document_derivatives.vault_document_id`
--      for a Document Tools file). One copy per organization: the unique index below is also
--      what makes a racing copy fail cleanly, and, because it includes soft-deleted rows, a copy
--      an operator deleted is never made again.
--   2. `citizen_vault_documents.origin_*`: the centre file a vault row was made from (0047 for
--      the app row, and now any centre profile). A citizen's delete leaves that original with the
--      centre (§18) and marks it `removed`.
--   3. State, readable by the side that needs it:
--        documents / document_derivatives.app_sync_state   pending | synced | failed | removed
--          — null for a file with no app account behind its customer. `app_sync_error` is a
--            step code (`seal`, `upload`, …), never a message.
--        citizen_vault_documents.share_state   pending | shared | failed, with `share_error`
--          and `share_attempts`, so a file the server cannot read stops being retried and the
--          phone can say so.
--   4. `citizen_vault_documents.withdrawn_at`: the centre that added a document took it back
--      (an operator deleted it). The phone drops its pulled copy on the next sync.
--   5. Only the server writes any of this (guard trigger). Operators already update their own
--      `documents` rows through RLS; they must not be able to point one at a citizen's vault.
--
-- Additive only. The deployed code still reads `mirror_document_id` and
-- `app_source_document_id`, so both stay, and two transitional triggers fill
-- `vault_document_id` on rows the old code writes. A later migration drops all three.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. The link
-- -----------------------------------------------------------------------------
alter table public.documents
  add column if not exists vault_document_id uuid
    references public.citizen_vault_documents (id) on delete set null;

comment on column public.documents.vault_document_id is
  'The citizen vault document this file is shared as (0054): the app copy, a centre copy, or the centre original. Server-written.';

create unique index if not exists documents_vault_link_uidx
  on public.documents (organization_id, vault_document_id)
  where vault_document_id is not null;

alter table public.document_derivatives
  add column if not exists vault_document_id uuid
    references public.citizen_vault_documents (id) on delete set null;

comment on column public.document_derivatives.vault_document_id is
  'The citizen vault document this prepared file was shared as (0054). Server-written.';

create unique index if not exists document_derivatives_vault_link_uidx
  on public.document_derivatives (vault_document_id)
  where vault_document_id is not null;

alter table public.citizen_vault_documents
  add column if not exists origin_document_id uuid
    references public.documents (id) on delete set null,
  add column if not exists origin_derivative_id uuid
    references public.document_derivatives (id) on delete set null;

comment on column public.citizen_vault_documents.origin_document_id is
  'The centre document this vault row was made from (0047, 0054). Null for a phone upload.';
comment on column public.citizen_vault_documents.origin_derivative_id is
  'The Document Tools file this vault row was made from (0054).';

-- One vault row per centre file: two racing shares of the same upload make one, not two.
create unique index if not exists citizen_vault_documents_origin_document_uidx
  on public.citizen_vault_documents (origin_document_id)
  where origin_document_id is not null;
create unique index if not exists citizen_vault_documents_origin_derivative_uidx
  on public.citizen_vault_documents (origin_derivative_id)
  where origin_derivative_id is not null;

-- -----------------------------------------------------------------------------
-- 2. State
-- -----------------------------------------------------------------------------
alter table public.documents
  add column if not exists app_sync_state text
    check (app_sync_state in ('pending', 'synced', 'failed', 'removed')),
  add column if not exists app_sync_error text
    check (app_sync_error is null or app_sync_error ~ '^[a-z_]{1,40}$'),
  add column if not exists app_sync_at timestamptz;

comment on column public.documents.app_sync_state is
  'Whether this file is in the customer''s BharatDoc app (0054). Null: no app account behind the customer.';
comment on column public.documents.app_sync_error is
  'The step the last sync failed at (0054). A code, never a message.';

alter table public.document_derivatives
  add column if not exists app_sync_state text
    check (app_sync_state in ('pending', 'synced', 'failed', 'removed')),
  add column if not exists app_sync_error text
    check (app_sync_error is null or app_sync_error ~ '^[a-z_]{1,40}$'),
  add column if not exists app_sync_at timestamptz;

alter table public.citizen_vault_documents
  add column if not exists share_state text not null default 'pending'
    check (share_state in ('pending', 'shared', 'failed')),
  add column if not exists share_error text
    check (share_error is null or share_error ~ '^[a-z_]{1,40}$'),
  add column if not exists share_attempts smallint not null default 0
    check (share_attempts between 0 and 1000),
  add column if not exists withdrawn_at timestamptz;

comment on column public.citizen_vault_documents.share_state is
  'Whether the customer-side copy was made (0054): pending, shared, or failed (share_error says where).';
comment on column public.citizen_vault_documents.withdrawn_at is
  'The centre that added this document deleted it (0054); deleted_at is set with it.';

create index if not exists citizen_vault_documents_share_retry_idx
  on public.citizen_vault_documents (citizen_id)
  where deleted_at is null and status = 'ready' and share_state <> 'shared';

create index if not exists documents_app_sync_retry_idx
  on public.documents (organization_id, customer_id)
  where deleted_at is null and app_sync_state in ('pending', 'failed');

-- The citizen's history says when a centre took back what it added.
alter table public.vault_access_events
  drop constraint if exists vault_access_events_action_check;
alter table public.vault_access_events
  add constraint vault_access_events_action_check
  check (action in (
    'granted', 'listed', 'viewed', 'attached', 'copied', 'ended',
    'restored', 'restore_refused', 'pin_changed', 'added', 'withdrawn'));

-- -----------------------------------------------------------------------------
-- 3. Backfill from the two old chains
-- -----------------------------------------------------------------------------
-- App-organization copies (0041), and centre uploads on the app row (0047).
update public.documents d
set vault_document_id = v.id,
    app_sync_state = 'synced'
from public.citizen_vault_documents v
where v.mirror_document_id = d.id
  and d.vault_document_id is null;

update public.citizen_vault_documents v
set origin_document_id = v.mirror_document_id
where v.added_by_organization_id is not null
  and v.mirror_document_id is not null
  and v.origin_document_id is null;

-- Centre-profile copies (0053), through the app copy they were made from.
update public.documents d
set vault_document_id = src.vault_document_id,
    app_sync_state = 'synced'
from public.documents src
where d.app_source_document_id = src.id
  and src.vault_document_id is not null
  and d.vault_document_id is null;

update public.citizen_vault_documents
set share_state = case when mirror_document_id is null then 'pending' else 'shared' end
where status = 'ready' and deleted_at is null;

-- -----------------------------------------------------------------------------
-- 4. Only the server writes the link and the state
-- -----------------------------------------------------------------------------
create or replace function public.guard_document_sync_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.vault_document_id is not null or new.app_sync_state is not null
       or new.app_sync_error is not null then
      raise exception 'document_sync_columns_locked' using errcode = 'insufficient_privilege';
    end if;
  elsif new.vault_document_id is distinct from old.vault_document_id
     or new.app_sync_state is distinct from old.app_sync_state
     or new.app_sync_error is distinct from old.app_sync_error then
    raise exception 'document_sync_columns_locked' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

comment on function public.guard_document_sync_columns() is
  'Operators update their own documents through RLS; the vault link and sync state are the server''s (0054).';

drop trigger if exists documents_guard_sync_columns on public.documents;
create trigger documents_guard_sync_columns
  before insert or update on public.documents
  for each row execute function public.guard_document_sync_columns();

drop trigger if exists document_derivatives_guard_sync_columns on public.document_derivatives;
create trigger document_derivatives_guard_sync_columns
  before insert or update on public.document_derivatives
  for each row execute function public.guard_document_sync_columns();

-- -----------------------------------------------------------------------------
-- 5. Transitional: rows the pre-0054 code writes get the link too
-- -----------------------------------------------------------------------------
-- A centre-profile copy (0053) names its app copy; take that copy's vault link.
create or replace function public.documents_vault_link_from_app_source()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.vault_document_id is null and new.app_source_document_id is not null then
    select src.vault_document_id into new.vault_document_id
    from public.documents src
    where src.id = new.app_source_document_id;
    if new.vault_document_id is not null and new.app_sync_state is null then
      new.app_sync_state := 'synced';
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.documents_vault_link_from_app_source() from public;

-- Named to sort after the guard: it only ever runs on a row the server is writing.
drop trigger if exists documents_vault_link_legacy on public.documents;
create trigger documents_vault_link_legacy
  before insert or update of app_source_document_id on public.documents
  for each row execute function public.documents_vault_link_from_app_source();

-- A vault row that names its app copy (0041, 0047) has been shared...
create or replace function public.vault_mirror_marks_shared()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.mirror_document_id is not null and new.status = 'ready'
     and new.share_state = 'pending' then
    new.share_state := 'shared';
  end if;
  return new;
end;
$$;

revoke execute on function public.vault_mirror_marks_shared() from public;

drop trigger if exists citizen_vault_documents_mirror_shared on public.citizen_vault_documents;
create trigger citizen_vault_documents_mirror_shared
  before insert or update of mirror_document_id on public.citizen_vault_documents
  for each row execute function public.vault_mirror_marks_shared();

-- ...and the copy links back to it. After the row exists, for the foreign key.
create or replace function public.vault_mirror_link_to_document()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.mirror_document_id is not null then
    update public.documents
    set vault_document_id = new.id,
        app_sync_state = coalesce(app_sync_state, 'synced')
    where id = new.mirror_document_id
      and vault_document_id is null;
  end if;
  return null;
end;
$$;

revoke execute on function public.vault_mirror_link_to_document() from public;

drop trigger if exists citizen_vault_documents_mirror_link on public.citizen_vault_documents;
create trigger citizen_vault_documents_mirror_link
  after insert or update of mirror_document_id on public.citizen_vault_documents
  for each row execute function public.vault_mirror_link_to_document();
