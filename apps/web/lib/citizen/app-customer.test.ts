/**
 * BharatDoc app accounts as ordinary customers (apps/web/lib/citizen/app-customer.ts; migration
 * 0041) against the in-memory service-role stand-in: one customer row per account, its name
 * following the app, and account deletion clearing the customer side. The documents themselves
 * are lib/document-sync (sync.test.ts). Fixture ids and made-up numbers only.
 */

import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CITIZEN_APP_ORGANIZATION_ID, DOCUMENT_BUCKET } from '@assistigo/core';

vi.mock('../env', () => ({ serverEnv: () => ({ JOB_INLINE_RUNNER: 'off' }) }));
vi.mock('../jobs/runner', () => ({ runDocumentJob: vi.fn(async () => ({ claimed: false })) }));

import {
  customerNameFrom,
  deleteAppCustomer,
  ensureAppCustomer,
  mobileFromAuthPhone,
  syncAppCustomerName,
} from './app-customer';
import {
  centreDocumentTitle,
  mirrorDocumentType,
  mirrorFilename,
  vaultTypeForCentreFile,
} from '../document-sync/names';
import { asDb, fakeSupabase, type Row, type Tables } from '../document-sync/testing/fake-supabase';

const CITIZEN = '11111111-1111-4111-8111-111111111111';
// Made-up demo number (the 900000000x test range), never a real person's.
const PHONE = '919000000001';

let tables: Tables;
let objects: Map<string, Buffer>;
let db: ReturnType<typeof fakeSupabase>;
const admin = () => asDb(db);

beforeEach(() => {
  objects = new Map();
  tables = {
    citizen_accounts: [{ id: CITIZEN, display_name: 'Demo Citizen', customer_id: null }],
    citizen_vault_documents: [],
    documents: [],
  };
  db = fakeSupabase(tables, objects);
});

describe('pure helpers', () => {
  it('reads the 10-digit mobile from how Supabase Auth stores it', () => {
    expect(mobileFromAuthPhone('919000000001')).toBe('9000000001');
    expect(mobileFromAuthPhone('+91 90000 00001')).toBe('9000000001');
    expect(mobileFromAuthPhone('9000000001')).toBe('9000000001');
    expect(mobileFromAuthPhone('15550000001')).toBeNull();
    expect(mobileFromAuthPhone(null)).toBeNull();
  });

  it('gives customers.full_name its two-character minimum', () => {
    expect(customerNameFrom('  Demo Citizen ')).toBe('Demo Citizen');
    expect(customerNameFrom('D')).toBe('Customer');
  });

  it('builds a safe filename with the real extension', () => {
    expect(mirrorFilename('Income Certificate', 'application/pdf')).toBe('Income Certificate.pdf');
    expect(mirrorFilename('../../etc', 'image/jpeg')).toBe('.. .. etc.jpg');
    expect(mirrorFilename('   ', 'image/png')).toBe('Document.png');
  });

  it('keeps known document classes and maps anything else to unknown', () => {
    expect(mirrorDocumentType('marksheet_graduation')).toBe('marksheet_graduation');
    expect(mirrorDocumentType('library_card')).toBe('unknown');
  });

  it('titles a centre’s file from its filename and files an untyped one as Other', () => {
    expect(centreDocumentTitle('Demo Ration Card.PDF')).toBe('Demo Ration Card');
    expect(centreDocumentTitle('  .pdf')).toBe('Document');
    expect(vaultTypeForCentreFile('unknown')).toBe('generic');
    expect(vaultTypeForCentreFile('pan')).toBe('pan');
    expect(vaultTypeForCentreFile(null)).toBe('generic');
  });
});

describe('ensureAppCustomer', () => {
  it('makes one customer in the BharatDoc app organization, with the verified mobile', async () => {
    const id = await ensureAppCustomer(admin(), { citizenId: CITIZEN, phone: PHONE });
    expect(id).toBeTruthy();
    expect(tables.customers).toHaveLength(1);
    expect(tables.customers?.[0]).toMatchObject({
      id,
      organization_id: CITIZEN_APP_ORGANIZATION_ID,
      full_name: 'Demo Citizen',
      mobile: '9000000001',
    });
    expect(tables.citizen_accounts?.[0]?.customer_id).toBe(id);
  });

  it('is idempotent: the second call returns the same customer and makes no other', async () => {
    const first = await ensureAppCustomer(admin(), { citizenId: CITIZEN, phone: PHONE });
    const second = await ensureAppCustomer(admin(), { citizenId: CITIZEN, phone: PHONE });
    expect(second).toBe(first);
    expect(tables.customers).toHaveLength(1);
  });

  it('makes nothing before sign-up has finished, or without a +91 number', async () => {
    expect(await ensureAppCustomer(admin(), { citizenId: randomUUID(), phone: PHONE })).toBeNull();
    expect(await ensureAppCustomer(admin(), { citizenId: CITIZEN, phone: null })).toBeNull();
    expect(tables.customers ?? []).toHaveLength(0);
  });
});

describe('syncAppCustomerName', () => {
  it('follows the app until a centre has verified the profile', async () => {
    await ensureAppCustomer(admin(), { citizenId: CITIZEN, phone: PHONE });
    const customer = tables.customers?.[0] as Row;
    customer.verification_status = 'unverified';

    await syncAppCustomerName(admin(), CITIZEN, 'Demo Citizen Kumar');
    expect(customer.full_name).toBe('Demo Citizen Kumar');

    customer.verification_status = 'operator_verified';
    await syncAppCustomerName(admin(), CITIZEN, 'Changed Again');
    expect(customer.full_name).toBe('Demo Citizen Kumar');
  });
});

describe('deleteAppCustomer', () => {
  it('removes every app file, linked or not, and the customer row', async () => {
    const customerId = (await ensureAppCustomer(admin(), { citizenId: CITIZEN, phone: PHONE }))!;
    const vaultId = randomUUID();
    tables.citizen_vault_documents!.push({ id: vaultId, citizen_id: CITIZEN, origin_document_id: null });
    for (const [path, link] of [
      ['org/app/c/linked.pdf', vaultId],
      // A visiting centre's walk-in drop for this customer (0025), never linked to the vault.
      ['org/app/c/drop.pdf', null],
    ] as const) {
      objects.set(`${DOCUMENT_BUCKET}/${path}`, Buffer.alloc(1));
      tables.documents!.push({
        id: randomUUID(),
        organization_id: CITIZEN_APP_ORGANIZATION_ID,
        customer_id: customerId,
        storage_bucket: DOCUMENT_BUCKET,
        storage_path: path,
        vault_document_id: link,
      });
    }

    await deleteAppCustomer(admin(), CITIZEN);
    expect(tables.documents).toHaveLength(0);
    expect(tables.customers).toHaveLength(0);
    expect([...objects.keys()].some((k) => k.startsWith(DOCUMENT_BUCKET))).toBe(false);
  });

  it('never touches a customer outside the app organization', async () => {
    tables.citizen_accounts![0]!.customer_id = 'centre-customer';
    tables.customers = [{ id: 'centre-customer', organization_id: 'some-centre' }];
    await deleteAppCustomer(admin(), CITIZEN);
    expect(tables.customers).toHaveLength(1);
  });
});
