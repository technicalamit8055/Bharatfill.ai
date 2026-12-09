import { describe, expect, it } from 'vitest';
import {
  cacheControlSeconds,
  copyStorage,
  formatBytes,
  LIST_PAGE_SIZE,
  listAllObjects,
  planCopy,
  type BucketInfo,
  type ListEntry,
  type SourceStorage,
  type StoredObject,
  type TargetStorage,
} from './storage-copy';

// Synthetic paths and bytes only — no real customer files.

type FakeFile = { bytes: Uint8Array; contentType: string | null; cacheControl: string | null };

class FakeStorage implements SourceStorage, TargetStorage {
  buckets = new Map<string, { info: BucketInfo; files: Map<string, FakeFile> }>();
  uploads = 0;
  failDownloads = new Map<string, number>();

  addBucket(id: string, files: Record<string, string> = {}) {
    const info: BucketInfo = { id, public: false, fileSizeLimit: 1024, allowedMimeTypes: ['application/pdf'] };
    const map = new Map<string, FakeFile>();
    for (const [path, text] of Object.entries(files)) {
      map.set(path, { bytes: new TextEncoder().encode(text), contentType: 'application/pdf', cacheControl: 'max-age=3600' });
    }
    this.buckets.set(id, { info, files: map });
    return this;
  }

  private bucket(id: string) {
    const b = this.buckets.get(id);
    if (!b) throw new Error(`no bucket ${id}`);
    return b;
  }

  async listBuckets() {
    return [...this.buckets.values()].map((b) => b.info);
  }

  async createBucket(info: BucketInfo) {
    this.buckets.set(info.id, { info, files: new Map() });
  }

  async listFolder(bucket: string, prefix: string, offset: number, limit: number): Promise<ListEntry[]> {
    const entries = new Map<string, ListEntry>();
    const start = prefix === '' ? '' : `${prefix}/`;
    for (const [path, file] of this.bucket(bucket).files) {
      if (!path.startsWith(start)) continue;
      const rest = path.slice(start.length);
      const slash = rest.indexOf('/');
      if (slash >= 0) entries.set(rest.slice(0, slash), { kind: 'folder', name: rest.slice(0, slash) });
      else {
        entries.set(rest, {
          kind: 'file',
          name: rest,
          size: file.bytes.byteLength,
          contentType: file.contentType,
          cacheControl: file.cacheControl,
        });
      }
    }
    return [...entries.values()].sort((a, b) => a.name.localeCompare(b.name)).slice(offset, offset + limit);
  }

  async download(bucket: string, path: string) {
    const failures = this.failDownloads.get(path) ?? 0;
    if (failures > 0) {
      this.failDownloads.set(path, failures - 1);
      throw new Error('network blip');
    }
    const file = this.bucket(bucket).files.get(path);
    if (!file) throw new Error('not found');
    return file.bytes;
  }

  async upload(
    bucket: string,
    path: string,
    bytes: Uint8Array,
    options: { contentType: string | null; cacheControl: string | null; overwrite: boolean },
  ) {
    const files = this.bucket(bucket).files;
    if (files.has(path) && !options.overwrite) return 'exists' as const;
    files.set(path, { bytes, contentType: options.contentType, cacheControl: options.cacheControl });
    this.uploads += 1;
    return 'uploaded' as const;
  }
}

const noSleep = async () => undefined;
const obj = (path: string, size: number): StoredObject => ({ path, size, contentType: null, cacheControl: null });

describe('listAllObjects', () => {
  it('walks nested folders and returns full paths, sorted', async () => {
    const s = new FakeStorage().addBucket('docs', {
      'org-1/cust-1/a.pdf': 'aa',
      'org-1/cust-1/sub/b.pdf': 'bbb',
      'org-2/c.pdf': 'c',
      'root.pdf': 'r',
    });
    const all = await listAllObjects(s, 'docs');
    expect(all.map((o) => [o.path, o.size])).toEqual([
      ['org-1/cust-1/a.pdf', 2],
      ['org-1/cust-1/sub/b.pdf', 3],
      ['org-2/c.pdf', 1],
      ['root.pdf', 1],
    ]);
  });

  it('pages through folders with more than one page of entries', async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < LIST_PAGE_SIZE + 5; i += 1) files[`big/f${String(i).padStart(5, '0')}.pdf`] = 'x';
    const s = new FakeStorage().addBucket('docs', files);
    expect(await listAllObjects(s, 'docs')).toHaveLength(LIST_PAGE_SIZE + 5);
  });
});

describe('planCopy', () => {
  it('sorts files into missing, present, differing and extra', () => {
    const plan = planCopy(
      [obj('a', 1), obj('b', 2), obj('c', 3)],
      [obj('b', 2), obj('c', 99), obj('z', 5)],
    );
    expect(plan.missing.map((o) => o.path)).toEqual(['a']);
    expect(plan.present.map((o) => o.path)).toEqual(['b']);
    expect(plan.differing.map((o) => o.path)).toEqual(['c']);
    expect(plan.extra.map((o) => o.path)).toEqual(['z']);
  });
});

describe('cacheControlSeconds', () => {
  it('reads max-age, plain seconds, and ignores the rest', () => {
    expect(cacheControlSeconds('max-age=3600')).toBe('3600');
    expect(cacheControlSeconds('no-cache, max-age=60')).toBe('60');
    expect(cacheControlSeconds('120')).toBe('120');
    expect(cacheControlSeconds('no-store')).toBeUndefined();
    expect(cacheControlSeconds(null)).toBeUndefined();
  });
});

describe('formatBytes', () => {
  it('formats sizes', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});

describe('copyStorage', () => {
  it('copies every file with its metadata and creates missing buckets', async () => {
    const source = new FakeStorage().addBucket('citizen-vault', { 'u1/doc.bin': 'secret' }).addBucket('scheme-logos', { 'x.png': 'p' });
    const target = new FakeStorage().addBucket('citizen-vault');
    const reports = await copyStorage(source, target, { sleep: noSleep });

    expect(reports.map((r) => [r.bucket, r.copied, r.failures.length, r.unresolved, r.created])).toEqual([
      ['citizen-vault', 1, 0, 0, false],
      ['scheme-logos', 1, 0, 0, true],
    ]);
    const copied = target.buckets.get('citizen-vault')?.files.get('u1/doc.bin');
    expect(new TextDecoder().decode(copied?.bytes)).toBe('secret');
    expect(copied?.contentType).toBe('application/pdf');
    expect(copied?.cacheControl).toBe('max-age=3600');
    expect(target.buckets.get('scheme-logos')?.info.allowedMimeTypes).toEqual(['application/pdf']);
  });

  it('never writes to the source', async () => {
    const source = new FakeStorage().addBucket('docs', { 'a.pdf': 'a' });
    const target = new FakeStorage().addBucket('docs');
    await copyStorage(source, target, { sleep: noSleep });
    expect(source.uploads).toBe(0);
  });

  it('resumes: files already there with the same size are skipped', async () => {
    const source = new FakeStorage().addBucket('docs', { 'a.pdf': 'a', 'b.pdf': 'bb' });
    const target = new FakeStorage().addBucket('docs', { 'a.pdf': 'a' });
    const [report] = await copyStorage(source, target, { sleep: noSleep });
    expect(report?.plan.present).toHaveLength(1);
    expect(report?.copied).toBe(1);
    expect(target.uploads).toBe(1);
  });

  it('leaves different-size files alone unless asked to overwrite', async () => {
    const source = new FakeStorage().addBucket('docs', { 'a.pdf': 'new-longer' });
    const target = new FakeStorage().addBucket('docs', { 'a.pdf': 'old' });
    const [kept] = await copyStorage(source, target, { sleep: noSleep });
    expect(kept?.copied).toBe(0);
    expect(kept?.unresolved).toBe(1);

    const [replaced] = await copyStorage(source, target, { sleep: noSleep, overwrite: true });
    expect(replaced?.copied).toBe(1);
    expect(replaced?.unresolved).toBe(0);
  });

  it('retries a flaky download, and reports a file that keeps failing', async () => {
    const source = new FakeStorage().addBucket('docs', { 'flaky.pdf': 'f', 'dead.pdf': 'd' });
    source.failDownloads.set('flaky.pdf', 2);
    source.failDownloads.set('dead.pdf', 10);
    const target = new FakeStorage().addBucket('docs');
    const [report] = await copyStorage(source, target, { sleep: noSleep, retries: 3 });
    expect(report?.copied).toBe(1);
    expect(report?.failures.map((f) => f.path)).toEqual(['dead.pdf']);
    expect(report?.unresolved).toBe(1);
  });

  it('dry run writes nothing, not even buckets', async () => {
    const source = new FakeStorage().addBucket('docs', { 'a.pdf': 'a' });
    const target = new FakeStorage();
    const [report] = await copyStorage(source, target, { dryRun: true, sleep: noSleep });
    expect(report?.plan.missing).toHaveLength(1);
    expect(target.buckets.size).toBe(0);
  });

  it('copies only the chosen buckets, and refuses an unknown one', async () => {
    const source = new FakeStorage().addBucket('a', { 'x': '1' }).addBucket('b', { 'y': '2' });
    const target = new FakeStorage();
    const reports = await copyStorage(source, target, { buckets: ['b'], sleep: noSleep });
    expect(reports.map((r) => r.bucket)).toEqual(['b']);
    await expect(copyStorage(source, target, { buckets: ['nope'], sleep: noSleep })).rejects.toThrow(/nope/);
  });
});
