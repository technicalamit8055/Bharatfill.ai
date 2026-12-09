/**
 * "Share → Bharatfill" (`lib/scan/share-intake.ts`): what the native module reports is
 * validated, a file anywhere but the app's cache is dropped (Upload only handles, and deletes,
 * its own copies), the native caps are asked for, and what a share left out reaches the
 * end-of-upload report. The native module is mocked; no file here is real.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

type FakeIntake = {
  hasPending: () => boolean;
  take: (maxFiles: number, maxBytes: number) => Promise<unknown>;
  discard: () => void;
  addListener: (event: string, listener: () => void) => { remove(): void };
};

let nativeModule: FakeIntake | null = null;

vi.mock('expo', () => ({
  requireOptionalNativeModule: () => nativeModule,
}));

const {
  EMPTY_SHARED_INTAKE,
  addShareListener,
  claimPendingShare,
  discardPendingShare,
  hasPendingShare,
  parseSharedIntake,
  SHARE_MAX_BYTES,
  takeSharedFiles,
} = await import('../lib/scan/share-intake');
const { EMPTY_IMPORT_REPORT, importReportMessages, withShareSkipped } = await import(
  '../lib/scan/file-import'
);
const { MULTI_PAGE_LIMIT } = await import('../lib/scan/scan-session');
const en = (await import('../messages/en.json')).default;
const hi = (await import('../messages/hi.json')).default;

const CACHE = 'file:///data/user/0/ai.bharatfill.citizen/cache/';
const NO_SKIPS = { unsupported: 0, tooLarge: 0, unreadable: 0, overLimit: 0 };

function report(files: unknown[], skipped: Record<string, number> = NO_SKIPS) {
  return { files, skipped };
}

beforeEach(() => {
  nativeModule = null;
  // Clears a claim left by an earlier test.
  discardPendingShare();
});

describe('parseSharedIntake', () => {
  it('keeps the cache copies with their type and name', () => {
    const intake = parseSharedIntake(
      report([
        { uri: `${CACHE}share-intake/a.pdf`, mimeType: 'application/pdf', name: 'EAadhaar_1234.pdf' },
        { uri: `${CACHE}share-intake/b.jpg`, mimeType: 'image/jpeg', name: null },
      ]),
      CACHE,
    );
    expect(intake.files).toEqual([
      { uri: `${CACHE}share-intake/a.pdf`, mimeType: 'application/pdf', name: 'EAadhaar_1234.pdf' },
      { uri: `${CACHE}share-intake/b.jpg`, mimeType: 'image/jpeg', name: null },
    ]);
    expect(intake.skipped).toEqual(NO_SKIPS);
  });

  it('accepts a bare path in the cache as a file URI', () => {
    const intake = parseSharedIntake(
      report([
        {
          uri: '/data/user/0/ai.bharatfill.citizen/cache/share-intake/c.png',
          mimeType: 'image/png',
        },
      ]),
      CACHE.slice(0, -1),
    );
    expect(intake.files[0]?.uri).toBe(`${CACHE}share-intake/c.png`);
  });

  it('drops a file outside the cache, or one that climbs out of it, as unreadable', () => {
    const intake = parseSharedIntake(
      report(
        [
          { uri: 'file:///data/user/0/ai.bharatfill.citizen/files/vault/index.enc', mimeType: 'image/jpeg' },
          { uri: `${CACHE}../files/vault/page-0.enc`, mimeType: 'image/jpeg' },
          { uri: 'content://com.whatsapp.provider/media/1', mimeType: 'image/jpeg' },
        ],
        { ...NO_SKIPS, unreadable: 1 },
      ),
      CACHE,
    );
    expect(intake.files).toEqual([]);
    expect(intake.skipped.unreadable).toBe(4);
  });

  it('refuses a malformed report or a type Upload cannot read', () => {
    expect(() => parseSharedIntake({ files: 'nope' }, CACHE)).toThrow();
    expect(() =>
      parseSharedIntake(report([{ uri: `${CACHE}x.mp4`, mimeType: 'video/mp4' }]), CACHE),
    ).toThrow();
    expect(() =>
      parseSharedIntake(report([], { ...NO_SKIPS, tooLarge: -1 }), CACHE),
    ).toThrow();
  });
});

describe('the native bridge', () => {
  it('does nothing without the module (iOS, older builds)', async () => {
    expect(hasPendingShare()).toBe(false);
    expect(await takeSharedFiles(CACHE)).toBe(EMPTY_SHARED_INTAKE);
    expect(() => discardPendingShare()).not.toThrow();
    expect(() => addShareListener(() => undefined).remove()).not.toThrow();
  });

  it('asks for the page limit and the size cap, and validates the answer', async () => {
    const take = vi.fn(async () =>
      report([{ uri: `${CACHE}share-intake/a.jpg`, mimeType: 'image/jpeg', name: 'a.jpg' }]),
    );
    nativeModule = {
      hasPending: () => true,
      take,
      discard: () => undefined,
      addListener: () => ({ remove: () => undefined }),
    };
    expect(hasPendingShare()).toBe(true);
    const intake = await takeSharedFiles(CACHE);
    expect(take).toHaveBeenCalledWith(MULTI_PAGE_LIMIT, SHARE_MAX_BYTES);
    expect(intake.files).toHaveLength(1);
  });

  it('reads a failing hasPending as no share', () => {
    nativeModule = {
      hasPending: () => {
        throw new Error('native');
      },
      take: async () => report([]),
      discard: () => undefined,
      addListener: () => ({ remove: () => undefined }),
    };
    expect(hasPendingShare()).toBe(false);
  });
});

describe('a claimed share', () => {
  function fake(): { module: FakeIntake; emit: () => void } {
    let listener: () => void = () => undefined;
    const module: FakeIntake = {
      hasPending: () => true,
      take: async () => report([]),
      discard: () => undefined,
      addListener: (_event, next) => {
        listener = next;
        return { remove: () => undefined };
      },
    };
    return { module, emit: () => listener() };
  }

  it('is not offered again until Upload has taken it', async () => {
    const { module } = fake();
    nativeModule = module;
    claimPendingShare();
    expect(hasPendingShare()).toBe(false);
    await takeSharedFiles(CACHE);
    expect(hasPendingShare()).toBe(true);
  });

  it('is released by a new share arriving, or by dropping it', () => {
    const { module, emit } = fake();
    nativeModule = module;
    const seen = vi.fn(() => hasPendingShare());
    addShareListener(seen);
    claimPendingShare();
    emit();
    expect(seen).toHaveReturnedWith(true);

    claimPendingShare();
    discardPendingShare();
    expect(hasPendingShare()).toBe(true);
  });

  it('is released even when taking it fails', async () => {
    const { module } = fake();
    nativeModule = { ...module, take: async () => ({ files: 'broken' }) };
    claimPendingShare();
    await expect(takeSharedFiles(CACHE)).rejects.toThrow();
    expect(hasPendingShare()).toBe(true);
  });
});

describe('what a share left out', () => {
  it('reaches the one message at the end of the upload', () => {
    const merged = withShareSkipped(EMPTY_IMPORT_REPORT, {
      unsupported: 1,
      tooLarge: 2,
      unreadable: 0,
      overLimit: 3,
    });
    expect(importReportMessages(merged, MULTI_PAGE_LIMIT).map((message) => message.key)).toEqual([
      'importFiles.report.overLimit',
      'importFiles.report.tooLarge',
      'importFiles.report.unsupported',
    ]);
  });

  it('adds nothing when the share brought everything in', () => {
    expect(withShareSkipped(EMPTY_IMPORT_REPORT, NO_SKIPS)).toEqual(EMPTY_IMPORT_REPORT);
  });
});

describe('copy', () => {
  const KEYS = [
    'importFiles.report.tooLarge',
    'shareIntake.busyTitle',
    'shareIntake.busyBody',
    'shareIntake.keep',
    'shareIntake.replace',
  ];

  function lookup(catalogue: unknown, key: string): unknown {
    return key
      .split('.')
      .reduce<unknown>(
        (node, part) =>
          typeof node === 'object' && node !== null ? (node as Record<string, unknown>)[part] : undefined,
        catalogue,
      );
  }

  it.each(KEYS)('%s is in English and Hindi', (key) => {
    expect(typeof lookup(en, key)).toBe('string');
    expect(typeof lookup(hi, key)).toBe('string');
    expect(lookup(hi, key)).not.toBe(lookup(en, key));
  });
});
