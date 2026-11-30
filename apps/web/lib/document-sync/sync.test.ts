/**
 * Document sync between centres and the BharatDoc app (lib/document-sync; migration 0054),
 * against the in-memory service-role stand-in: one citizen with an app row and two centre
 * profiles, real vault encryption with a throwaway master key. Both directions, the follow-
 * through, the recorded failures and the retries. Fixture ids, names and made-up numbers only.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CITIZEN_APP_ORGANIZATION_ID, DERIVATIVE_BUCKET, DOCUMENT_BUCKET } from '@assistigo/core';

const { MASTER } = vi.hoisted(() => ({ MASTER: Buffer.alloc(32, 7).toString('base64') }));
vi.mock('../env', () => ({
  serverEnv: () => ({ VAULT_MASTER_KEY: MASTER, JOB_INLINE_RUNNER: 'off' }),
}));
vi.mock('../jobs/runner', () => ({ runDocumentJob: vi.fn(async () => ({ claimed: false })) }));

import { newDocumentKey, wrapDocumentKey } from '../citizen/secrets';
import { openVaultFile, sealVaultFile } from '../citizen/vault-file';
import { deleteAppCustomer } from '../citizen/app-customer';
import {
  followCentreRetype,
  followVaultUpdate,
  reconcileCitizen,
  reconcileCustomer,
  removeCopies,
  retryCentreFiles,
  shareCentreFile,
  shareVaultDocument,
  withdrawCentreFile,
  type VaultRow,
} from './index';
import { accountForCitizen } from './account';
import { shouldRetryShare } from './hub';
import { asDb, fakeSupabase, type FakeOptions, type Row, type Tables } from './testing/fake-supabase';

const APP = CITIZEN_APP_ORGANIZATION_ID;
const CITIZEN = '11111111-1111-4111-8111-111111111111';
const APP_CUSTOMER = '22222222-2222-4222-8222-222222222222';
const CENTRE_A = '33333333-3333-4333-8333-333333333333';
const CENTRE_B = '44444444-4444-4444-8444-444444444444';
const A_CUSTOMER = '55555555-5555-4555-8555-555555555555';
const B_CUSTOMER = '66666666-6666-4666-8666-666666666666';
const WALK_IN = '77777777-7777-4777-8777-777777777777';
const OPERATOR = '88888888-8888-4888-8888-888888888888';
// Made-up demo number (the 900000000x test range), never a real person's.
const MOBILE = '9000000991';

const PDF = Buffer.from('%PDF-1.4\n% DEMO ONLY - NOT A REAL DOCUMENT\n');
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60, 1)]);

let tables: Tables;
let objects: Map<string, Buffer>;
let key: Buffer;
let fakeOptions: FakeOptions;
let db: ReturnType<typeof fakeSupabase>;

const admin = () => asDb(db);
const rows = (table: string) => (tables[table] ??= []);
const docsIn = (organizationId: string) =>
  rows('documents').filter((d) => d.organization_id === organizationId);

function reset(options: FakeOptions = {}) {
  fakeOptions = options;
  db = fakeSupabase(tables, objects, fakeOptions);
}

beforeEach(() => {
  key = newDocumentKey();
  objects = new Map();
  tables = {
    citizen_accounts: [
      { id: CITIZEN, customer_id: APP_CUSTOMER, cloud_enabled: true, display_name: 'Demo Citizen' },
    ],
    citizen_vault_keys: [{ citizen_id: CITIZEN, wrapped_key: wrapDocumentKey(CITIZEN, key) }],
    customers: [
      { id: APP_CUSTOMER, organization_id: APP, mobile_normalized: MOBILE, deleted_at: null },
      { id: A_CUSTOMER, organization_id: CENTRE_A, mobile_normalized: MOBILE, deleted_at: null },
      { id: B_CUSTOMER, organization_id: CENTRE_B, mobile_normalized: MOBILE, deleted_at: null },
      { id: WALK_IN, organization_id: CENTRE_A, mobile_normalized: MOBILE, deleted_at: null },
    ],
    citizen_centre_customers: [
      { citizen_id: CITIZEN, organization_id: CENTRE_A, customer_id: A_CUSTOMER },
      { citizen_id: CITIZEN, organization_id: CENTRE_B, customer_id: B_CUSTOMER },
    ],
    organizations: [
      { id: CENTRE_A, name: 'Demo Centre A' },
      { id: CENTRE_B, name: 'Demo Centre B' },
    ],
    customer_citizen_locks: [],
    citizen_vault_documents: [],
    documents: [],
    document_derivatives: [],
    vault_access_events: [],
    jobs: [],
  };
  reset();
});

/** A document the phone synced: sealed in the vault, ready, not yet shared. */
function phoneDocument(overrides: Row = {}, bytes: Buffer = PDF): VaultRow & Row {
  const id = crypto.randomUUID();
  const storagePath = `citizen/${CITIZEN}/${id}`;
  const mime = (overrides.mime_type as string | undefined) ?? 'application/pdf';
  objects.set(`citizen-vault/${storagePath}`, sealVaultFile(CITIZEN, id, bytes, key));
  const row = {
    id,
    citizen_id: CITIZEN,
    document_type: 'income_certificate',
    category: 'certificate',
    title: 'Demo income certificate',
    storage_path: storagePath,
    mime_type: mime,
    status: 'ready' as const,
    deleted_at: null,
    share_state: 'pending' as const,
    share_error: null,
    share_attempts: 0,
    origin_document_id: null,
    origin_derivative_id: null,
    added_by_organization_id: null,
    mirror_document_id: null,
    ...overrides,
  };
  rows('citizen_vault_documents').push(row);
  return row;
}

/** A file an operator uploaded at a centre, its bytes verified. */
function centreDocument(
  organizationId: string,
  customerId: string,
  overrides: Row = {},
  bytes: Buffer = PDF,
): Row {
  const id = crypto.randomUUID();
  const storagePath = `${organizationId}/customers/${customerId}/${id}/demo.pdf`;
  objects.set(`${DOCUMENT_BUCKET}/${storagePath}`, bytes);
  const row: Row = {
    id,
    organization_id: organizationId,
    customer_id: customerId,
    original_filename: 'Demo ration card.pdf',
    storage_bucket: DOCUMENT_BUCKET,
    storage_path: storagePath,
    mime_type: 'application/pdf',
    size_bytes: bytes.length,
    document_type: 'unknown',
    status: 'processing',
    label: null,
    folder: null,
    deleted_at: null,
    vault_document_id: null,
    app_sync_state: null,
    app_sync_error: null,
    app_sync_at: null,
    uploaded_by: OPERATOR,
    ...overrides,
  };
  rows('documents').push(row);
  return row;
}

function plaintextOf(vault: Row): Buffer {
  const sealed = objects.get(`citizen-vault/${vault.storage_path as string}`);
  if (!sealed) throw new Error('no vault bytes');
  return openVaultFile(CITIZEN, vault.id as string, sealed, key);
}

async function account() {
  const found = await accountForCitizen(admin(), CITIZEN);
  if (!found) throw new Error('fixture account missing');
  return found;
}

const share = (vault: VaultRow) => async () => shareVaultDocument(admin(), await account(), vault);

const centreShare = (row: Row, organizationId = row.organization_id as string) =>
  shareCentreFile(admin(), {
    file: { kind: 'document', id: row.id as string },
    organizationId,
    operatorId: OPERATOR,
  });

// ---------------------------------------------------------------------------

describe('phone → centres', () => {
  it('makes the app copy and one copy at every sharing centre, each read as usual', async () => {
    const vault = phoneDocument();
    expect(await share(vault)()).toEqual({ state: 'shared', error: null });

    const [appCopy] = docsIn(APP);
    expect(appCopy).toMatchObject({
      customer_id: APP_CUSTOMER,
      vault_document_id: vault.id,
      label: 'BharatDoc app',
      folder: 'certificate',
      status: 'processing',
      app_sync_state: 'synced',
    });
    expect(objects.get(`${DOCUMENT_BUCKET}/${appCopy!.storage_path as string}`)).toEqual(PDF);
    for (const [centre, customer] of [
      [CENTRE_A, A_CUSTOMER],
      [CENTRE_B, B_CUSTOMER],
    ]) {
      const copies = docsIn(centre!);
      expect(copies).toHaveLength(1);
      expect(copies[0]).toMatchObject({ customer_id: customer, vault_document_id: vault.id });
      expect(objects.get(`${DOCUMENT_BUCKET}/${copies[0]!.storage_path as string}`)).toEqual(PDF);
    }
    expect(rows('jobs').map((job) => job.organization_id).sort()).toEqual(
      [APP, CENTRE_A, CENTRE_B].sort(),
    );
    expect(vault.share_state).toBe('shared');
    // The pre-0054 pointer stays filled while older code may still be deployed.
    expect(vault.mirror_document_id).toBe(appCopy!.id);
  });

  it('keeps a photo or signature as it is: stored, never read', async () => {
    await share(phoneDocument({ document_type: 'photo', category: 'form_asset', mime_type: 'image/jpeg' }, JPEG))();
    expect(rows('documents').every((d) => d.status === 'stored')).toBe(true);
    expect(rows('jobs')).toHaveLength(0);
  });

  it('is idempotent: sharing again makes nothing new', async () => {
    const vault = phoneDocument();
    await share(vault)();
    await share(vault)();
    expect(rows('documents')).toHaveLength(3);
  });

  it('skips a centre the citizen locked and a row whose number was edited away', async () => {
    rows('customer_citizen_locks').push({ customer_id: A_CUSTOMER });
    rows('customers').find((c) => c.id === B_CUSTOMER)!.mobile_normalized = '9000000992';
    await share(phoneDocument())();
    expect(docsIn(CENTRE_A)).toHaveLength(0);
    expect(docsIn(CENTRE_B)).toHaveLength(0);
    expect(docsIn(APP)).toHaveLength(1);
  });

  it('records the step that failed, and the next sync finishes the job', async () => {
    const wrapped = tables.citizen_vault_keys!;
    tables.citizen_vault_keys = [];
    const vault = phoneDocument();
    expect(await share(vault)()).toEqual({ state: 'failed', error: 'key_lookup' });
    expect(vault).toMatchObject({ share_state: 'failed', share_error: 'key_lookup', share_attempts: 1 });
    expect(rows('documents')).toHaveLength(0);

    tables.citizen_vault_keys = wrapped;
    await reconcileCitizen(admin(), CITIZEN);
    expect(vault.share_state).toBe('shared');
    expect(rows('documents')).toHaveLength(3);
  });

  it('stops retrying a file the server cannot read, and says so', async () => {
    const vault = phoneDocument({}, Buffer.from('<html>not a pdf</html>'));
    expect(await share(vault)()).toEqual({ state: 'failed', error: 'mime_mismatch' });
    expect(shouldRetryShare(vault)).toBe(false);
    await reconcileCitizen(admin(), CITIZEN);
    expect(vault.share_attempts).toBe(1);
    expect(rows('documents')).toHaveLength(0);
  });

  it('gives a centre that joins later the documents it is missing', async () => {
    tables.citizen_centre_customers = [];
    await share(phoneDocument())();
    expect(docsIn(CENTRE_A)).toHaveLength(0);

    rows('citizen_centre_customers').push({
      citizen_id: CITIZEN,
      organization_id: CENTRE_A,
      customer_id: A_CUSTOMER,
    });
    await reconcileCustomer(admin(), CENTRE_A, A_CUSTOMER);
    expect(docsIn(CENTRE_A)).toHaveLength(1);
  });

  it('never copies a document again into a centre that deleted its copy', async () => {
    await share(phoneDocument())();
    docsIn(CENTRE_A)[0]!.deleted_at = '2026-11-29T00:00:00Z';
    await reconcileCitizen(admin(), CITIZEN);
    await reconcileCustomer(admin(), CENTRE_A, A_CUSTOMER);
    expect(docsIn(CENTRE_A)).toHaveLength(1);
  });
});

describe('following the citizen', () => {
  it('a rename, retype or move reaches every copy, but not a centre’s own original', async () => {
    const vault = phoneDocument();
    await share(vault)();
    const original = centreDocument(CENTRE_A, A_CUSTOMER);
    await centreShare(original);
    const added = rows('citizen_vault_documents').find((v) => v.origin_document_id === original.id)!;

    await followVaultUpdate(admin(), vault, { title: 'Demo renamed', documentType: 'pan', category: 'identity' });
    for (const copy of rows('documents').filter((d) => d.vault_document_id === vault.id)) {
      expect(copy).toMatchObject({ original_filename: 'Demo renamed.pdf', document_type: 'pan', folder: 'identity' });
    }

    await followVaultUpdate(admin(), added as unknown as VaultRow, { title: 'Citizen name' });
    expect(original.original_filename).toBe('Demo ration card.pdf');
    expect(docsIn(CENTRE_B).find((d) => d.vault_document_id === added.id)!.original_filename).toBe(
      'Citizen name.pdf',
    );
  });

  it('a delete removes every copy and its bytes; a centre’s original stays, marked removed', async () => {
    const original = centreDocument(CENTRE_A, A_CUSTOMER);
    await centreShare(original);
    const vault = rows('citizen_vault_documents')[0]!;
    const copies = rows('documents').filter((d) => d.id !== original.id);
    expect(copies).toHaveLength(2); // the app copy and centre B's

    await removeCopies(admin(), vault as unknown as VaultRow);
    expect(rows('documents')).toEqual([original]);
    for (const copy of copies) {
      expect(objects.has(`${DOCUMENT_BUCKET}/${copy.storage_path as string}`)).toBe(false);
    }
    expect(original).toMatchObject({ app_sync_state: 'removed', deleted_at: null });
  });

  it('deleting the account removes every copy and the app row; centre originals stay', async () => {
    await share(phoneDocument())();
    const original = centreDocument(CENTRE_A, A_CUSTOMER);
    await centreShare(original);

    await deleteAppCustomer(admin(), CITIZEN);
    expect(rows('documents')).toEqual([original]);
    expect(original.app_sync_state).toBe('removed');
    expect(rows('customers').some((c) => c.id === APP_CUSTOMER)).toBe(false);
  });
});

describe('centre → phone', () => {
  it('seals a centre-profile upload into the vault the phone can open, then fans out', async () => {
    const original = centreDocument(CENTRE_A, A_CUSTOMER);
    expect(await centreShare(original)).toBe('synced');

    const [vault] = rows('citizen_vault_documents');
    expect(vault).toMatchObject({
      citizen_id: CITIZEN,
      status: 'ready',
      document_type: 'generic',
      category: 'other',
      title: 'Demo ration card',
      origin_document_id: original.id,
      added_by_organization_id: CENTRE_A,
      added_by_centre_name: 'Demo Centre A',
      share_state: 'shared',
    });
    expect(plaintextOf(vault!)).toEqual(PDF);
    expect(original).toMatchObject({ vault_document_id: vault!.id, app_sync_state: 'synced', app_sync_error: null });

    // The account's other places get it; the centre that added it is not sent its own file.
    expect(docsIn(APP)).toHaveLength(1);
    expect(docsIn(APP)[0]!.label).toBeNull();
    expect(docsIn(CENTRE_B)).toHaveLength(1);
    expect(docsIn(CENTRE_A)).toEqual([original]);
    expect(rows('vault_access_events')).toEqual([
      expect.objectContaining({ action: 'added', organization_id: CENTRE_A, document_id: vault!.id }),
    ]);
  });

  it('shares nothing for a customer with no app, or a citizen with backup off', async () => {
    const walkIn = centreDocument(CENTRE_A, WALK_IN);
    expect(await centreShare(walkIn)).toBe('not_shared');
    expect(walkIn.app_sync_state).toBeNull();

    tables.citizen_accounts![0]!.cloud_enabled = false;
    const linked = centreDocument(CENTRE_A, A_CUSTOMER);
    expect(await centreShare(linked)).toBe('not_shared');
    expect(linked.app_sync_state).toBeNull();
    expect(rows('citizen_vault_documents')).toHaveLength(0);
  });

  it('shares nothing while the citizen has the centre locked', async () => {
    rows('customer_citizen_locks').push({ customer_id: A_CUSTOMER });
    expect(await centreShare(centreDocument(CENTRE_A, A_CUSTOMER))).toBe('not_shared');
    expect(rows('citizen_vault_documents')).toHaveLength(0);
  });

  it('credits the operator’s centre for an upload on the app row (0047), with no second copy', async () => {
    const upload = centreDocument(APP, APP_CUSTOMER);
    const result = await shareCentreFile(admin(), {
      file: { kind: 'document', id: upload.id as string },
      organizationId: APP,
      centre: { organizationId: CENTRE_A, name: 'Demo Centre A' },
      operatorId: OPERATOR,
    });
    expect(result).toBe('synced');
    const [vault] = rows('citizen_vault_documents');
    expect(vault).toMatchObject({ added_by_organization_id: CENTRE_A, mirror_document_id: upload.id });
    expect(docsIn(APP)).toEqual([upload]);
    expect(docsIn(CENTRE_A)).toHaveLength(1); // centre A's profile gets the copy
  });

  it('records a failed seal with its step, and a retry finishes it', async () => {
    reset({ failStorage: new Set(['upload:citizen-vault']) });
    const original = centreDocument(CENTRE_A, A_CUSTOMER);
    expect(await centreShare(original)).toBe('failed');
    expect(original).toMatchObject({ app_sync_state: 'failed', app_sync_error: 'upload', vault_document_id: null });
    expect(rows('citizen_vault_documents')).toHaveLength(0);

    reset();
    expect(await retryCentreFiles(admin(), CENTRE_A, A_CUSTOMER)).toBe(1);
    expect(original.app_sync_state).toBe('synced');
    expect(rows('citizen_vault_documents')).toHaveLength(1);
  });

  it('the phone’s next sync retries a centre’s failed upload too', async () => {
    reset({ failStorage: new Set(['upload:citizen-vault']) });
    const original = centreDocument(CENTRE_A, A_CUSTOMER);
    await centreShare(original);
    reset();
    await reconcileCitizen(admin(), CITIZEN);
    expect(original.app_sync_state).toBe('synced');
  });

  it('does not retry a file the vault cannot hold', async () => {
    const big = centreDocument(CENTRE_A, A_CUSTOMER, { mime_type: 'image/heic' });
    expect(await centreShare(big)).toBe('failed');
    expect(big.app_sync_error).toBe('unsupported_type');
    expect(await retryCentreFiles(admin(), CENTRE_A, A_CUSTOMER)).toBe(0);
  });

  it('leaves an upload that is still being shared alone, but picks up an interrupted one', async () => {
    const recent = centreDocument(CENTRE_A, A_CUSTOMER, {
      app_sync_state: 'pending',
      app_sync_at: new Date().toISOString(),
    });
    expect(await retryCentreFiles(admin(), CENTRE_A, A_CUSTOMER)).toBe(0);
    recent.app_sync_at = '2026-01-01T00:00:00Z';
    expect(await retryCentreFiles(admin(), CENTRE_A, A_CUSTOMER)).toBe(1);
    expect(recent.app_sync_state).toBe('synced');
  });

  it('two shares of the same upload at once seal one vault copy', async () => {
    const original = centreDocument(CENTRE_A, A_CUSTOMER);
    await Promise.all([centreShare(original), centreShare(original)]);
    expect(rows('citizen_vault_documents')).toHaveLength(1);
    expect(original.vault_document_id).toBe(rows('citizen_vault_documents')[0]!.id);
    expect(docsIn(APP)).toHaveLength(1);
  });

  it('a Document Tools file goes in as the kind of document it was made from', async () => {
    const source = centreDocument(CENTRE_A, A_CUSTOMER, { document_type: 'pan' });
    const derivativeId = crypto.randomUUID();
    const path = `${CENTRE_A}/derivatives/${derivativeId}/demo.jpg`;
    objects.set(`${DERIVATIVE_BUCKET}/${path}`, JPEG);
    const derivative: Row = {
      id: derivativeId,
      organization_id: CENTRE_A,
      customer_id: A_CUSTOMER,
      source_document_id: source.id,
      storage_bucket: DERIVATIVE_BUCKET,
      storage_path: path,
      mime_type: 'image/jpeg',
      filename: 'Demo PAN passport size.jpg',
      vault_document_id: null,
      app_sync_state: null,
      created_by: OPERATOR,
    };
    rows('document_derivatives').push(derivative);

    expect(
      await shareCentreFile(admin(), {
        file: { kind: 'derivative', id: derivativeId },
        organizationId: CENTRE_A,
      }),
    ).toBe('synced');
    const vault = rows('citizen_vault_documents').find((v) => v.origin_derivative_id === derivativeId)!;
    expect(vault).toMatchObject({ document_type: 'pan', category: 'identity', title: 'Demo PAN passport size' });
    expect(plaintextOf(vault)).toEqual(JPEG);
    expect(derivative).toMatchObject({ app_sync_state: 'synced', vault_document_id: vault.id });
  });

  it('the centre’s reader typing an untyped upload types the citizen’s copy too', async () => {
    const original = centreDocument(CENTRE_A, A_CUSTOMER);
    await centreShare(original);
    original.document_type = 'pan';
    await followCentreRetype(admin(), original.id as string);
    const vault = rows('citizen_vault_documents')[0]!;
    expect(vault).toMatchObject({ document_type: 'pan', category: 'identity' });
    expect(docsIn(CENTRE_B)[0]!.document_type).toBe('pan');
  });

  it('never retypes a document the citizen has filed themselves', async () => {
    const original = centreDocument(CENTRE_A, A_CUSTOMER);
    await centreShare(original);
    const vault = rows('citizen_vault_documents')[0]!;
    vault.category = 'certificate';
    original.document_type = 'pan';
    await followCentreRetype(admin(), original.id as string);
    expect(vault.document_type).toBe('generic');
  });
});

describe('a centre taking back what it added', () => {
  it('removes it from the citizen’s vault and every other copy, and tells the citizen', async () => {
    const original = centreDocument(CENTRE_A, A_CUSTOMER);
    await centreShare(original);
    const vault = rows('citizen_vault_documents')[0]!;

    expect(
      await withdrawCentreFile(admin(), {
        file: { kind: 'document', id: original.id as string },
        organizationId: CENTRE_A,
        operatorId: OPERATOR,
      }),
    ).toBe('withdrawn');
    expect(vault.deleted_at).toEqual(expect.any(String));
    expect(vault.withdrawn_at).toEqual(vault.deleted_at);
    expect(objects.has(`citizen-vault/${vault.storage_path as string}`)).toBe(false);
    // The route deletes the centre's own file; everything else is gone already.
    expect(rows('documents')).toEqual([original]);
    expect(rows('vault_access_events').map((e) => e.action)).toEqual(['added', 'withdrawn']);
  });

  it('a centre deleting its copy of the citizen’s own document leaves the vault alone', async () => {
    const vault = phoneDocument();
    await share(vault)();
    const copy = docsIn(CENTRE_A)[0]!;
    expect(
      await withdrawCentreFile(admin(), {
        file: { kind: 'document', id: copy.id as string },
        organizationId: CENTRE_A,
        operatorId: OPERATOR,
      }),
    ).toBe('kept');
    expect(vault.deleted_at).toBeNull();
    expect(docsIn(APP)).toHaveLength(1);
  });

  it('another centre cannot take back what centre A added', async () => {
    const original = centreDocument(CENTRE_A, A_CUSTOMER);
    await centreShare(original);
    const copyAtB = docsIn(CENTRE_B)[0]!;
    expect(
      await withdrawCentreFile(admin(), {
        file: { kind: 'document', id: copyAtB.id as string },
        organizationId: CENTRE_B,
        operatorId: OPERATOR,
      }),
    ).toBe('kept');
    expect(rows('citizen_vault_documents')[0]!.deleted_at ?? null).toBeNull();
  });
});
