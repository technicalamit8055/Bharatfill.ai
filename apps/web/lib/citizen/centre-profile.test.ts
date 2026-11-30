/**
 * One profile per person at each centre (apps/web/lib/citizen/centre-profile.ts; migration 0053)
 * against an in-memory stand-in for the two Supabase clients: the operator's (whose reads of the
 * centre's customers RLS would scope — here, own centre and not locked) and the service role.
 * Fixture ids, fixture names and made-up numbers only.
 */

import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CITIZEN_APP_ORGANIZATION_ID, DOCUMENT_BUCKET, isAppError } from '@assistigo/core';

vi.mock('../env', () => ({ serverEnv: () => ({ JOB_INLINE_RUNNER: 'off' }) }));
vi.mock('../jobs/runner', () => ({ runDocumentJob: vi.fn(async () => ({ claimed: false })) }));

import { copyMissingToCentres, followVaultUpdate, removeCopies } from '../document-sync';
import {
  attachAppCustomer,
  findCentreProfile,
  loadAttachOffer,
  type CentreProfileContext,
} from './centre-profile';

type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;

/** Unique keys the database enforces, so racing inserts answer 23505 as Postgres would. */
const UNIQUE: Record<string, string[][]> = {
  citizen_centre_customers: [['citizen_id', 'organization_id'], ['customer_id']],
  documents: [['organization_id', 'vault_document_id']],
};

function fakeClient(
  tables: Tables,
  objects: Map<string, Buffer>,
  options: {
    rpc?: Record<string, (args: Row) => unknown>;
    /** What this client may read of a table (RLS for the operator's client). */
    visible?: (table: string, row: Row) => boolean;
  } = {},
) {
  function builder(table: string) {
    const filters: ((row: Row) => boolean)[] = [];
    let op: 'select' | 'insert' | 'update' | 'delete' = 'select';
    let payload: Row = {};
    const rows = () => (tables[table] ??= []);
    const matching = () =>
      rows().filter(
        (row) =>
          (options.visible ? options.visible(table, row) : true) && filters.every((f) => f(row)),
      );

    function run(): { data: Row[] | null; error: { code: string } | null } {
      if (op === 'insert') {
        const row: Row = { id: randomUUID(), deleted_at: null, created_at: 'now', ...payload };
        for (const key of UNIQUE[table] ?? []) {
          if (key.some((k) => row[k] === null || row[k] === undefined)) continue;
          if (rows().some((other) => key.every((k) => other[k] === row[k]))) {
            return { data: null, error: { code: '23505' } };
          }
        }
        rows().push(row);
        return { data: [row], error: null };
      }
      if (op === 'update') {
        const hit = matching();
        for (const row of hit) Object.assign(row, payload);
        return { data: hit, error: null };
      }
      if (op === 'delete') {
        const hit = matching();
        tables[table] = rows().filter((row) => !hit.includes(row));
        return { data: hit, error: null };
      }
      return { data: matching(), error: null };
    }

    const api = {
      select: () => api,
      insert: (row: Row) => ((op = 'insert'), (payload = row), api),
      update: (row: Row) => ((op = 'update'), (payload = row), api),
      delete: () => ((op = 'delete'), api),
      eq: (column: string, value: unknown) => (filters.push((row) => row[column] === value), api),
      is: (column: string, value: unknown) => (
        filters.push((row) => (row[column] ?? null) === value),
        api
      ),
      in: (column: string, values: unknown[]) => (
        filters.push((row) => values.includes(row[column])),
        api
      ),
      order: () => api,
      limit: () => api,
      maybeSingle: async () => {
        const result = run();
        return { data: result.data?.[0] ?? null, error: result.error };
      },
      single: async () => {
        const result = run();
        const row = result.data?.[0];
        return row
          ? { data: row, error: null }
          : { data: null, error: result.error ?? { code: 'PGRST116' } };
      },
      then: (resolve: (value: ReturnType<typeof run>) => unknown) => resolve(run()),
    };
    return api;
  }

  return {
    from: builder,
    rpc: async (name: string, args: Row) => {
      const impl = options.rpc?.[name];
      if (!impl) return { data: null, error: { code: 'PGRST202' } };
      return { data: impl(args), error: null };
    },
    storage: {
      from: (bucket: string) => ({
        copy: async (from: string, to: string) => {
          const bytes = objects.get(`${bucket}/${from}`);
          if (!bytes) return { data: null, error: new Error('missing') };
          objects.set(`${bucket}/${to}`, Buffer.from(bytes));
          return { data: { path: to }, error: null };
        },
        remove: async (paths: string[]) => {
          for (const path of paths) objects.delete(`${bucket}/${path}`);
          return { data: [], error: null };
        },
      }),
    },
  };
}

const CENTRE = '22222222-2222-4222-8222-222222222222';
const OTHER_CENTRE = '33333333-3333-4333-8333-333333333333';
const OPERATOR = '44444444-4444-4444-8444-444444444444';
const CITIZEN = '11111111-1111-4111-8111-111111111111';
const APP_CUSTOMER = '55555555-5555-4555-8555-555555555555';
const MOBILE = '9000000991';

let tables: Tables;
let objects: Map<string, Buffer>;
let grantHeld: boolean;
let audit: ReturnType<typeof vi.fn>;

function appDocument(overrides: Row = {}): Row {
  const id = randomUUID();
  const path = `org/${CITIZEN_APP_ORGANIZATION_ID}/customer/${APP_CUSTOMER}/${id}/doc.jpg`;
  objects.set(`${DOCUMENT_BUCKET}/${path}`, Buffer.from(`bytes-${id}`));
  return {
    id,
    organization_id: CITIZEN_APP_ORGANIZATION_ID,
    customer_id: APP_CUSTOMER,
    original_filename: 'Aadhaar card.jpg',
    storage_bucket: DOCUMENT_BUCKET,
    storage_path: path,
    mime_type: 'image/jpeg',
    size_bytes: 1234,
    document_type: 'aadhaar',
    status: 'review_required',
    folder: 'identity',
    label: 'BharatDoc app',
    // The app copy of a vault document (0054): what centre copies are made from.
    vault_document_id: randomUUID(),
    deleted_at: null,
    created_at: 'then',
    ...overrides,
  };
}

function centreCustomer(overrides: Row = {}): Row {
  return {
    id: randomUUID(),
    organization_id: CENTRE,
    full_name: 'Fixture Person',
    mobile_normalized: MOBILE,
    deleted_at: null,
    created_at: '2026-01-05T10:00:00Z',
    ...overrides,
  };
}

function admin() {
  return fakeClient(tables, objects, {
    rpc: { citizen_id_for_mobile: (args) => (args.p_mobile === MOBILE ? CITIZEN : null) },
  });
}

function operatorClient() {
  return fakeClient(tables, objects, {
    rpc: {
      can_review_app_customer: (args) => grantHeld && args.p_customer_id === APP_CUSTOMER,
      centre_profile_for_app_customer: (args) => {
        const account = tables.citizen_accounts?.find(
          (a) => a.customer_id === args.p_app_customer_id,
        );
        const link = tables.citizen_centre_customers?.find(
          (l) => l.citizen_id === account?.id && l.organization_id === args.p_organization_id,
        );
        return (link?.customer_id as string | undefined) ?? null;
      },
    },
    // RLS: the operator reads this centre's customers, not those the citizen locked.
    visible: (table, row) =>
      table !== 'customers' ||
      (row.organization_id === CENTRE &&
        !(tables.customer_citizen_locks ?? []).some((l) => l.customer_id === row.id)),
  });
}

function context(): CentreProfileContext {
  return {
    supabase: operatorClient() as unknown as CentreProfileContext['supabase'],
    admin: admin() as unknown as CentreProfileContext['admin'],
    organizationId: CENTRE,
    operatorId: OPERATOR,
    audit: audit as unknown as CentreProfileContext['audit'],
  };
}

const db = () => admin() as unknown as CentreProfileContext['admin'];
const ACCOUNT = { citizenId: CITIZEN, appCustomerId: APP_CUSTOMER, cloudEnabled: true };

beforeEach(() => {
  objects = new Map();
  grantHeld = true;
  audit = vi.fn(async () => undefined);
  tables = {
    customers: [
      {
        id: APP_CUSTOMER,
        organization_id: CITIZEN_APP_ORGANIZATION_ID,
        full_name: 'Fixture Person',
        mobile_normalized: MOBILE,
        deleted_at: null,
      },
    ],
    citizen_accounts: [{ id: CITIZEN, customer_id: APP_CUSTOMER }],
    customer_roaming_links: [
      { id: randomUUID(), organization_id: CENTRE, customer_id: APP_CUSTOMER },
    ],
    documents: [],
    jobs: [],
    citizen_centre_customers: [],
    customer_citizen_locks: [],
  };
});

async function expectNotFound(promise: Promise<unknown>) {
  const thrown = await promise.then(
    () => null,
    (error: unknown) => error,
  );
  expect(isAppError(thrown) && thrown.code).toBe('NOT_FOUND');
}

describe('loadAttachOffer', () => {
  it('offers nothing without the citizen’s live approval', async () => {
    grantHeld = false;
    expect(await loadAttachOffer(context(), APP_CUSTOMER)).toBeNull();
  });

  it('lists only this centre’s readable, unjoined customers on the verified number', async () => {
    const match = centreCustomer({ full_name: 'Fixture Father' });
    const locked = centreCustomer();
    const taken = centreCustomer();
    tables.customers!.push(
      match,
      locked,
      taken,
      centreCustomer({ mobile_normalized: '9000000992' }),
      centreCustomer({ organization_id: OTHER_CENTRE }),
      centreCustomer({ deleted_at: 'gone' }),
    );
    tables.customer_citizen_locks!.push({ customer_id: locked.id, organization_id: CENTRE });
    tables.citizen_centre_customers!.push({
      citizen_id: randomUUID(),
      organization_id: CENTRE,
      customer_id: taken.id,
    });

    const offer = await loadAttachOffer(context(), APP_CUSTOMER);
    expect(offer).toEqual({
      appName: 'Fixture Person',
      candidates: [
        { customerId: match.id, fullName: 'Fixture Father', createdAt: match.created_at },
      ],
    });
  });

  it('offers nothing once the centre has a profile for the person', async () => {
    const own = centreCustomer();
    tables.customers!.push(own);
    tables.citizen_centre_customers!.push({
      citizen_id: CITIZEN,
      organization_id: CENTRE,
      customer_id: own.id,
    });
    expect(await loadAttachOffer(context(), APP_CUSTOMER)).toBeNull();
    expect(await findCentreProfile(context().supabase, CENTRE, APP_CUSTOMER)).toBe(own.id);
  });

  it('offers nothing when the app row’s number is no longer the citizen’s sign-in number', async () => {
    tables.customers![0]!.mobile_normalized = '9000000999';
    expect(await loadAttachOffer(context(), APP_CUSTOMER)).toBeNull();
  });
});

describe('attachAppCustomer', () => {
  it('adds the person as a new customer, links them once and drops the roaming bookmark', async () => {
    const first = await attachAppCustomer(context(), APP_CUSTOMER, { existingCustomerId: null });
    expect(first.created).toBe(true);

    const row = tables.customers!.find((c) => c.id === first.customerId);
    expect(row).toMatchObject({
      organization_id: CENTRE,
      full_name: 'Fixture Person',
      mobile: MOBILE,
      created_by: OPERATOR,
    });
    expect(tables.citizen_centre_customers).toEqual([
      expect.objectContaining({
        citizen_id: CITIZEN,
        organization_id: CENTRE,
        customer_id: first.customerId,
      }),
    ]);
    expect(tables.customer_roaming_links).toEqual([]);

    // Ids only in the audit line.
    expect(audit).toHaveBeenCalledWith({
      action: 'customer.app_profile_linked',
      entityType: 'customer',
      entityId: first.customerId,
      metadata: { created: true, appCustomerId: APP_CUSTOMER },
    });
    expect(JSON.stringify(audit.mock.calls)).not.toContain(MOBILE);
    expect(JSON.stringify(audit.mock.calls)).not.toContain('Fixture Person');

    // A second press returns the same profile and makes nothing new.
    const again = await attachAppCustomer(context(), APP_CUSTOMER, { existingCustomerId: null });
    expect(again).toEqual({ customerId: first.customerId, created: false, documentsCopied: 0 });
    expect(tables.customers!.filter((c) => c.organization_id === CENTRE)).toHaveLength(1);
  });

  it('joins the customer the operator picked', async () => {
    const own = centreCustomer();
    tables.customers!.push(own);
    const result = await attachAppCustomer(context(), APP_CUSTOMER, {
      existingCustomerId: own.id as string,
    });
    expect(result).toMatchObject({ customerId: own.id, created: false });
    expect(tables.customers!.filter((c) => c.organization_id === CENTRE)).toHaveLength(1);
  });

  it('refuses a pick that is not this centre’s customer on the citizen’s number', async () => {
    const otherNumber = centreCustomer({ mobile_normalized: '9000000992' });
    const otherCentre = centreCustomer({ organization_id: OTHER_CENTRE });
    const locked = centreCustomer();
    tables.customers!.push(otherNumber, otherCentre, locked);
    tables.customer_citizen_locks!.push({ customer_id: locked.id, organization_id: CENTRE });

    for (const pick of [otherNumber.id, otherCentre.id, locked.id, randomUUID()]) {
      await expectNotFound(
        attachAppCustomer(context(), APP_CUSTOMER, { existingCustomerId: pick as string }),
      );
    }
    expect(tables.citizen_centre_customers).toEqual([]);
  });

  it('refuses without the citizen’s live approval, and for a row that is not an app customer', async () => {
    grantHeld = false;
    await expectNotFound(attachAppCustomer(context(), APP_CUSTOMER, { existingCustomerId: null }));
    grantHeld = true;
    tables.customers![0]!.organization_id = OTHER_CENTRE;
    await expectNotFound(attachAppCustomer(context(), APP_CUSTOMER, { existingCustomerId: null }));
    expect(tables.customers!.filter((c) => c.organization_id === CENTRE)).toHaveLength(0);
  });

  it('copies the app documents into the profile and reads them at the centre', async () => {
    const aadhaar = appDocument();
    const photo = appDocument({
      document_type: 'photo',
      status: 'stored',
      folder: 'photo_signature',
    });
    const reserved = appDocument({ status: 'uploaded' });
    const rejected = appDocument({ status: 'failed' });
    const deleted = appDocument({ deleted_at: 'gone' });
    tables.documents!.push(aadhaar, photo, reserved, rejected, deleted);

    const result = await attachAppCustomer(context(), APP_CUSTOMER, { existingCustomerId: null });
    expect(result.documentsCopied).toBe(2);

    const copies = tables.documents!.filter((d) => d.organization_id === CENTRE);
    expect(copies.map((d) => d.app_source_document_id).sort()).toEqual(
      [aadhaar.id, photo.id].sort(),
    );
    for (const copy of copies) {
      expect(copy.customer_id).toBe(result.customerId);
      expect(String(copy.storage_path)).toMatch(
        new RegExp(`^org/${CENTRE}/customer/${result.customerId}/`),
      );
      expect(objects.has(`${DOCUMENT_BUCKET}/${copy.storage_path as string}`)).toBe(true);
      expect(copy.label).toBe('BharatDoc app');
    }
    const aadhaarCopy = copies.find((d) => d.app_source_document_id === aadhaar.id)!;
    const photoCopy = copies.find((d) => d.app_source_document_id === photo.id)!;
    expect(aadhaarCopy).toMatchObject({ status: 'processing', folder: 'identity' });
    // A photo is kept, never read.
    expect(photoCopy.status).toBe('stored');
    expect(tables.jobs).toEqual([
      expect.objectContaining({
        organization_id: CENTRE,
        type: 'ocr.extract',
        payload: { documentId: aadhaarCopy.id, extractionMode: 'auto' },
      }),
    ]);
  });
});

describe('copies follow the app (lib/document-sync)', () => {
  async function linkedProfile(): Promise<string> {
    const own = centreCustomer();
    tables.customers!.push(own);
    tables.citizen_centre_customers!.push({
      citizen_id: CITIZEN,
      organization_id: CENTRE,
      customer_id: own.id,
    });
    return own.id as string;
  }

  it('a later sync copies what is new, once, within its budget', async () => {
    const profile = await linkedProfile();
    tables.documents!.push(appDocument(), appDocument(), appDocument());

    await copyMissingToCentres(db(), ACCOUNT, 2);
    expect(tables.documents!.filter((d) => d.customer_id === profile)).toHaveLength(2);
    await copyMissingToCentres(db(), ACCOUNT, 2);
    await copyMissingToCentres(db(), ACCOUNT, 2);
    expect(tables.documents!.filter((d) => d.customer_id === profile)).toHaveLength(3);
  });

  it('skips a centre the citizen locked, and a row whose number was changed', async () => {
    const profile = await linkedProfile();
    tables.documents!.push(appDocument());

    tables.customer_citizen_locks!.push({ customer_id: profile, organization_id: CENTRE });
    await copyMissingToCentres(db(), ACCOUNT, 5);
    expect(tables.documents!.filter((d) => d.customer_id === profile)).toHaveLength(0);

    tables.customer_citizen_locks = [];
    tables.customers!.find((c) => c.id === profile)!.mobile_normalized = '9000000992';
    await copyMissingToCentres(db(), ACCOUNT, 5);
    expect(tables.documents!.filter((d) => d.customer_id === profile)).toHaveLength(0);
  });

  it('a rename in the app renames the copies; a delete removes them and their bytes', async () => {
    const profile = await linkedProfile();
    const source = appDocument();
    tables.documents!.push(source);
    await copyMissingToCentres(db(), ACCOUNT, 5, { organizationId: CENTRE, customerId: profile });
    const copy = tables.documents!.find((d) => d.app_source_document_id === source.id)!;
    expect(copy.vault_document_id).toBe(source.vault_document_id);

    const vault = {
      id: source.vault_document_id as string,
      mime_type: 'image/jpeg',
      origin_document_id: null,
      origin_derivative_id: null,
    };
    await followVaultUpdate(db(), vault, { title: 'PAN' });
    expect(copy.original_filename).toBe('PAN.jpg');

    await removeCopies(db(), vault);
    expect(tables.documents).toEqual([]);
    expect(objects.has(`${DOCUMENT_BUCKET}/${copy.storage_path as string}`)).toBe(false);
    expect(objects.has(`${DOCUMENT_BUCKET}/${source.storage_path as string}`)).toBe(false);
  });

  it('a database without 0053 changes nothing and fails nothing', async () => {
    const operator = fakeClient(tables, objects);
    expect(
      await findCentreProfile(
        operator as unknown as CentreProfileContext['supabase'],
        CENTRE,
        APP_CUSTOMER,
      ),
    ).toBeNull();
  });
});
