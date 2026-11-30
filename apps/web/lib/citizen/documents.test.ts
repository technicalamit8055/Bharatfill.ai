/**
 * Document sync service (apps/web/lib/citizen/documents.ts) against an in-memory stand-in for
 * the service-role client (lib/document-sync/testing): the rules that RLS cannot test because the service role bypasses it —
 * the device proof, the sync-off switch, upload verification, and per-citizen scoping.
 * Fixture ids only; no real citizen data.
 */

import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { CITIZEN_DEVICE_HEADER, VAULT_FILE_OVERHEAD_BYTES, isAppError } from '@assistigo/core';
import { fakeSupabase } from '../document-sync/testing/fake-supabase';
import type { CitizenContext } from './context';
import {
  confirmUpload,
  createUploadIntent,
  deleteVaultDocument,
  listVaultDocuments,
  touchDevice,
} from './documents';

type Row = Record<string, unknown>;

const VAULT = 'citizen-vault';

const CITIZEN = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const DEVICE = '33333333-3333-4333-8333-333333333333';
const OTHER_DEVICE = '44444444-4444-4444-8444-444444444444';

let tables: Record<string, Row[]>;
let objects: Map<string, Buffer>;
let context: CitizenContext;

function request(device: string | null): Request {
  return new Request('https://app.test/api/citizen/documents', {
    headers: device ? { [CITIZEN_DEVICE_HEADER]: device } : {},
  });
}

async function messageKeyOf(promise: Promise<unknown>): Promise<string | null> {
  try {
    await promise;
    return null;
  } catch (error) {
    return isAppError(error) ? error.messageKey : 'not-an-app-error';
  }
}

const INTENT = {
  documentType: 'marksheet_10' as const,
  title: 'Demo marksheet',
  mimeType: 'application/pdf' as const,
  sizeBytes: 100,
  pageCount: 2,
};

beforeEach(() => {
  tables = {
    citizen_accounts: [{ id: CITIZEN, cloud_enabled: true, last_active_at: 'before' }],
    citizen_devices: [
      { id: DEVICE, citizen_id: CITIZEN, revoked_at: null, last_seen_at: 'before' },
      { id: OTHER_DEVICE, citizen_id: OTHER, revoked_at: null, last_seen_at: 'before' },
    ],
    citizen_vault_documents: [],
  };
  objects = new Map();
  const admin = fakeSupabase(tables, objects);
  context = {
    citizenId: CITIZEN,
    phone: null,
    supabase: admin as unknown as CitizenContext['supabase'],
    admin: admin as unknown as CitizenContext['admin'],
    ipAddress: null,
    userAgent: null,
  };
});

describe('touchDevice', () => {
  it('accepts this citizen’s own phone and records activity', async () => {
    expect(await touchDevice(context, request(DEVICE))).toBe(DEVICE);
    expect(tables.citizen_accounts?.[0]?.last_active_at).not.toBe('before');
  });

  it('refuses no header, another citizen’s phone, or a revoked phone — without counting activity', async () => {
    expect(await messageKeyOf(touchDevice(context, request(null)))).toBe(
      'errors.vault.device_unknown',
    );
    expect(await messageKeyOf(touchDevice(context, request(OTHER_DEVICE)))).toBe(
      'errors.vault.device_unknown',
    );
    tables.citizen_devices![0]!.revoked_at = 'yesterday';
    expect(await messageKeyOf(touchDevice(context, request(DEVICE)))).toBe(
      'errors.vault.device_unknown',
    );
    expect(tables.citizen_accounts?.[0]?.last_active_at).toBe('before');
  });
});

describe('upload', () => {
  it('creates a pending row in the citizen’s own folder and a signed upload URL', async () => {
    const intent = await createUploadIntent(context, INTENT);
    expect(intent.document.status).toBe('pending');
    expect(intent.document.category).toBe('academic');
    const row = tables.citizen_vault_documents?.[0];
    expect(row?.storage_path).toBe(`citizen/${CITIZEN}/${intent.document.id}`);
    expect(intent.uploadUrl).toContain(`citizen/${CITIZEN}/`);
  });

  it('refuses when the citizen turned cloud backup off', async () => {
    tables.citizen_accounts![0]!.cloud_enabled = false;
    expect(await messageKeyOf(createUploadIntent(context, INTENT))).toBe('errors.vault.sync_off');
    expect(tables.citizen_vault_documents).toHaveLength(0);
  });

  it('marks the document ready when length and SHA-256 match', async () => {
    const { document } = await createUploadIntent(context, INTENT);
    const sealed = Buffer.alloc(INTENT.sizeBytes + VAULT_FILE_OVERHEAD_BYTES, 7);
    objects.set(`${VAULT}/citizen/${CITIZEN}/${document.id}`, sealed);
    const sha = createHash('sha256').update(sealed).digest('hex');

    const confirmed = await confirmUpload(context, document.id, sha);
    expect(confirmed.status).toBe('ready');
    expect(tables.citizen_vault_documents?.[0]?.sha256).toBe(sha);
  });

  it('tells the phone when no centre can use the file yet, and once one can', async () => {
    const { document } = await createUploadIntent(context, INTENT);
    expect(document.shareState).toBe('pending');
    expect(document.shareProblem).toBeNull();

    const row = tables.citizen_vault_documents![0]!;
    row.status = 'ready';
    row.share_state = 'shared';
    const listed = (await listVaultDocuments(context)).documents[0];
    expect(listed?.shareState).toBe('shared');
    expect(listed?.shareProblem).toBeNull();
  });

  it('removes both row and bytes when the upload does not match', async () => {
    const { document } = await createUploadIntent(context, INTENT);
    const path = `citizen/${CITIZEN}/${document.id}`;
    objects.set(`${VAULT}/${path}`, Buffer.alloc(10));

    expect(await messageKeyOf(confirmUpload(context, document.id, 'a'.repeat(64)))).toBe(
      'errors.vault.upload_mismatch',
    );
    expect(objects.has(`${VAULT}/${path}`)).toBe(false);
    expect(tables.citizen_vault_documents).toHaveLength(0);
  });

  it('cannot confirm, list or delete another citizen’s document', async () => {
    tables.citizen_vault_documents!.push({
      id: '55555555-5555-4555-8555-555555555555',
      citizen_id: OTHER,
      storage_path: `citizen/${OTHER}/55555555-5555-4555-8555-555555555555`,
      size_bytes: 1,
      status: 'pending',
      deleted_at: null,
    });
    expect((await listVaultDocuments(context)).documents).toHaveLength(0);
    expect(
      await messageKeyOf(
        confirmUpload(context, '55555555-5555-4555-8555-555555555555', 'a'.repeat(64)),
      ),
    ).toBe('errors.vault.document_missing');
    expect(
      await messageKeyOf(deleteVaultDocument(context, '55555555-5555-4555-8555-555555555555')),
    ).toBe('errors.vault.document_missing');
  });
});

describe('delete', () => {
  it('hides the row at once and removes the bytes', async () => {
    const { document } = await createUploadIntent(context, INTENT);
    const path = `citizen/${CITIZEN}/${document.id}`;
    objects.set(`${VAULT}/${path}`, Buffer.alloc(1));
    await deleteVaultDocument(context, document.id);
    expect(objects.has(`${VAULT}/${path}`)).toBe(false);
    expect((await listVaultDocuments(context)).documents).toHaveLength(0);
  });
});
