/**
 * Guards the sync status copy: every card mark, Vault banner line and action, and every reason
 * Save Document and Document Details give for not sharing, resolves in both catalogues and
 * keeps the placeholders the screens fill in.
 */

import { describe, expect, it } from 'vitest';

import en from '../messages/en.json';
import hi from '../messages/hi.json';
import type { CloudReadiness, SyncBadge, VaultSyncSummary } from '../lib/cloud/sync-plan';
import { CLOUD_HELD_REASONS } from '../lib/vault/vault-index';

const BADGES: readonly SyncBadge[] = ['synced', 'pending', 'failed', 'phone_only'];
const SUMMARIES: readonly VaultSyncSummary['kind'][] = [
  'signed_out',
  'locked',
  'other_account',
  'backup_off',
  'syncing',
  'failed',
  'held',
  'pending',
  'synced',
];
const ACTIONS: readonly (NonNullable<VaultSyncSummary['action']> | 'busy')[] = [
  'sign_in',
  'unlock',
  'retry',
  'busy',
];
/** The reasons a screen gives instead of the sharing switch. */
const BLOCKED: readonly Exclude<CloudReadiness, 'ready' | 'unavailable'>[] = [
  'signed_out',
  'locked',
  'other_account',
  'backup_off',
];

const RENDERED_KEYS = [
  ...BADGES.map((badge) => `vault.sync.badge.${badge}`),
  ...SUMMARIES.map((kind) => `vault.sync.summary.${kind}`),
  ...ACTIONS.map((action) => `vault.sync.action.${action}`),
  'saveDocument.sharing.unavailableTitle',
  ...BLOCKED.map((reason) => `saveDocument.sharing.unavailable.${reason}`),
  ...BLOCKED.map((reason) => `documentDetails.cloud.unavailable.${reason}`),
  'documentDetails.cloud.signIn',
  'documentDetails.cloud.unlock',
];

const PLACEHOLDERS: Record<string, readonly string[]> = {
  'vault.sync.summary.syncing': ['{count}'],
  'vault.sync.summary.failed': ['{count}'],
  'vault.sync.summary.held': ['{count}'],
  'vault.sync.summary.pending': ['{count}'],
};

function lookup(dictionary: unknown, key: string): unknown {
  return key.split('.').reduce<unknown>((current, part) => {
    if (!current || typeof current !== 'object') return undefined;
    return (current as Record<string, unknown>)[part];
  }, dictionary);
}

describe('sync copy', () => {
  it.each([
    ['en', en],
    ['hi', hi],
  ])('resolves every rendered key in %s', (_locale, dictionary) => {
    for (const key of RENDERED_KEYS) {
      const value = lookup(dictionary, key);
      expect(typeof value, key).toBe('string');
      expect((value as string).trim().length, key).toBeGreaterThan(0);
    }
  });

  it.each([
    ['en', en],
    ['hi', hi],
  ])('keeps the interpolation placeholders in %s', (_locale, dictionary) => {
    for (const [key, placeholders] of Object.entries(PLACEHOLDERS)) {
      for (const placeholder of placeholders) {
        expect(lookup(dictionary, key), key).toContain(placeholder);
      }
    }
  });

  it('defines the same sync keys in Hindi as in English', () => {
    const keys = (value: unknown, prefix = ''): string[] =>
      value && typeof value === 'object'
        ? Object.entries(value).flatMap(([key, child]) => keys(child, `${prefix}${key}.`))
        : [prefix.slice(0, -1)];
    expect(keys(hi.vault.sync).sort()).toEqual(keys(en.vault.sync).sort());
    expect(keys(hi.saveDocument.sharing).sort()).toEqual(keys(en.saveDocument.sharing).sort());
    expect(keys(hi.documentDetails.cloud).sort()).toEqual(keys(en.documentDetails.cloud).sort());
  });

  it('tells the citizen what to do about every reason a cafe file can wait', () => {
    // One banner line covers every reason; it must point at a fix for each.
    expect(CLOUD_HELD_REASONS).toEqual([
      'pdf_unsupported',
      'pdf_locked',
      'pdf_unreadable',
      'pdf_too_long',
    ]);
    expect(en.vault.sync.summary.held).toMatch(/photos/);
    expect(en.vault.sync.summary.held).toMatch(/shorter PDF/);
    expect(en.vault.sync.summary.held).toMatch(/password/);
  });
});
