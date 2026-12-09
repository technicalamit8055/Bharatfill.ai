/**
 * Storage copy between two Supabase projects, for the Tokyo → Mumbai move
 * (docs/SUPABASE_MUMBAI_MIGRATION.md, step 5). The CLI is `scripts/copy-storage.ts`.
 *
 * The database dump leaves out `storage.objects` on purpose: uploading each file through the
 * Storage API recreates its row together with the bytes, so the new project never has a row
 * without a file. Paths, content types and cache-control are kept exactly, because document rows
 * and storage policies (`org_id_from_storage_path(name)`) refer to files by path.
 *
 * The source is only ever read (`SourceStorage` has no write methods). Re-running is safe: a file
 * already in the target with the same size is skipped, so an interrupted copy just resumes.
 *
 * Storage paths can contain customer file names, so nothing here prints them; the CLI shows them
 * only when asked (`--show-paths`).
 */

export type BucketInfo = {
  readonly id: string;
  readonly public: boolean;
  readonly fileSizeLimit: number | null;
  readonly allowedMimeTypes: readonly string[] | null;
};

/** One entry of a folder listing: a file, or a sub-folder to descend into. */
export type ListEntry =
  | { readonly kind: 'folder'; readonly name: string }
  | {
      readonly kind: 'file';
      readonly name: string;
      readonly size: number;
      readonly contentType: string | null;
      readonly cacheControl: string | null;
    };

export type StoredObject = {
  readonly path: string;
  readonly size: number;
  readonly contentType: string | null;
  readonly cacheControl: string | null;
};

export interface SourceStorage {
  listBuckets(): Promise<BucketInfo[]>;
  listFolder(bucket: string, prefix: string, offset: number, limit: number): Promise<ListEntry[]>;
  download(bucket: string, path: string): Promise<Uint8Array>;
}

export type UploadOutcome = 'uploaded' | 'exists';

export interface TargetStorage {
  listBuckets(): Promise<BucketInfo[]>;
  createBucket(bucket: BucketInfo): Promise<void>;
  listFolder(bucket: string, prefix: string, offset: number, limit: number): Promise<ListEntry[]>;
  upload(
    bucket: string,
    path: string,
    bytes: Uint8Array,
    options: { contentType: string | null; cacheControl: string | null; overwrite: boolean },
  ): Promise<UploadOutcome>;
}

export const LIST_PAGE_SIZE = 1000;

/** Every file in `bucket`, walking folders page by page. Sorted by path. */
export async function listAllObjects(
  storage: Pick<SourceStorage, 'listFolder'>,
  bucket: string,
): Promise<StoredObject[]> {
  const out: StoredObject[] = [];
  const folders: string[] = [''];
  while (folders.length > 0) {
    const prefix = folders.pop() as string;
    for (let offset = 0; ; offset += LIST_PAGE_SIZE) {
      const page = await storage.listFolder(bucket, prefix, offset, LIST_PAGE_SIZE);
      for (const entry of page) {
        const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
        if (entry.kind === 'folder') folders.push(path);
        else {
          out.push({
            path,
            size: entry.size,
            contentType: entry.contentType,
            cacheControl: entry.cacheControl,
          });
        }
      }
      if (page.length < LIST_PAGE_SIZE) break;
    }
  }
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

export type CopyPlan = {
  /** In the source, not in the target. */
  readonly missing: StoredObject[];
  /** In both, same size: left alone. */
  readonly present: StoredObject[];
  /** In both, different size: copied only with `overwrite`. */
  readonly differing: StoredObject[];
  /** In the target only (e.g. uploaded after the cutover). Never touched. */
  readonly extra: StoredObject[];
};

export function planCopy(source: StoredObject[], target: StoredObject[]): CopyPlan {
  const targetByPath = new Map(target.map((o) => [o.path, o]));
  const sourcePaths = new Set(source.map((o) => o.path));
  const plan: CopyPlan = { missing: [], present: [], differing: [], extra: [] };
  for (const object of source) {
    const there = targetByPath.get(object.path);
    if (!there) plan.missing.push(object);
    else if (there.size === object.size) plan.present.push(object);
    else plan.differing.push(object);
  }
  for (const object of target) if (!sourcePaths.has(object.path)) plan.extra.push(object);
  return plan;
}

/**
 * Storage reports cache-control as a header ("max-age=3600"); upload wants the seconds ("3600").
 * Anything else falls back to the Storage default.
 */
export function cacheControlSeconds(header: string | null): string | undefined {
  if (!header) return undefined;
  const match = /max-age=(\d+)/.exec(header);
  if (match) return match[1];
  return /^\d+$/.test(header.trim()) ? header.trim() : undefined;
}

export function totalBytes(objects: readonly StoredObject[]): number {
  return objects.reduce((sum, o) => sum + o.size, 0);
}

export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${unit === 0 ? value : value.toFixed(1)} ${units[unit]}`;
}

async function withRetry<T>(attempts: number, run: () => Promise<T>, sleep: (ms: number) => Promise<void>) {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await sleep(500 * 2 ** (attempt - 1));
    }
  }
  throw lastError;
}

export type CopyFailure = { readonly path: string; readonly error: string };

export type BucketReport = {
  readonly bucket: string;
  readonly created: boolean;
  readonly sourceCount: number;
  readonly sourceBytes: number;
  readonly plan: CopyPlan;
  readonly copied: number;
  readonly copiedBytes: number;
  readonly failures: CopyFailure[];
  /** Mismatches left after copying (verify): should be zero. */
  readonly unresolved: number;
};

export type CopyOptions = {
  readonly buckets?: readonly string[];
  readonly dryRun?: boolean;
  readonly overwrite?: boolean;
  readonly concurrency?: number;
  readonly retries?: number;
  readonly onProgress?: (bucket: string, done: number, total: number) => void;
  readonly sleep?: (ms: number) => Promise<void>;
};

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  return String(error);
}

async function copyBucket(
  source: SourceStorage,
  target: TargetStorage,
  bucket: BucketInfo,
  targetHasBucket: boolean,
  options: CopyOptions,
): Promise<BucketReport> {
  const dryRun = options.dryRun ?? false;
  let created = false;
  if (!targetHasBucket && !dryRun) {
    await target.createBucket(bucket);
    created = true;
  }

  const sourceObjects = await listAllObjects(source, bucket.id);
  const targetObjects = targetHasBucket ? await listAllObjects(target, bucket.id) : [];
  const plan = planCopy(sourceObjects, targetObjects);
  const queue = [...plan.missing, ...(options.overwrite ? plan.differing : [])];

  const failures: CopyFailure[] = [];
  let copied = 0;
  let copiedBytes = 0;
  let done = 0;

  if (!dryRun) {
    const sleep = options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
    const retries = options.retries ?? 3;
    let next = 0;
    const worker = async () => {
      while (next < queue.length) {
        const object = queue[next] as StoredObject;
        next += 1;
        try {
          const bytes = await withRetry(retries, () => source.download(bucket.id, object.path), sleep);
          if (bytes.byteLength !== object.size) {
            throw new Error(`downloaded ${bytes.byteLength} bytes, listing said ${object.size}`);
          }
          await withRetry(
            retries,
            () =>
              target.upload(bucket.id, object.path, bytes, {
                contentType: object.contentType,
                cacheControl: object.cacheControl,
                overwrite: options.overwrite ?? false,
              }),
            sleep,
          );
          copied += 1;
          copiedBytes += object.size;
        } catch (error) {
          failures.push({ path: object.path, error: errorText(error) });
        }
        done += 1;
        options.onProgress?.(bucket.id, done, queue.length);
      }
    };
    const workers = Math.max(1, Math.min(options.concurrency ?? 4, 16));
    await Promise.all(Array.from({ length: workers }, worker));
  }

  let unresolved = plan.missing.length + plan.differing.length;
  if (!dryRun) {
    const after = planCopy(sourceObjects, await listAllObjects(target, bucket.id));
    unresolved = after.missing.length + after.differing.length;
  }

  return {
    bucket: bucket.id,
    created,
    sourceCount: sourceObjects.length,
    sourceBytes: totalBytes(sourceObjects),
    plan,
    copied,
    copiedBytes,
    failures,
    unresolved,
  };
}

/** Copies (or, with `dryRun`, only compares) every chosen bucket. */
export async function copyStorage(
  source: SourceStorage,
  target: TargetStorage,
  options: CopyOptions = {},
): Promise<BucketReport[]> {
  const sourceBuckets = await source.listBuckets();
  const wanted = options.buckets && options.buckets.length > 0 ? new Set(options.buckets) : null;
  if (wanted) {
    const known = new Set(sourceBuckets.map((b) => b.id));
    const unknown = [...wanted].filter((id) => !known.has(id));
    if (unknown.length > 0) throw new Error(`No such bucket in the source: ${unknown.join(', ')}`);
  }
  const targetBucketIds = new Set((await target.listBuckets()).map((b) => b.id));

  const reports: BucketReport[] = [];
  for (const bucket of sourceBuckets.sort((a, b) => a.id.localeCompare(b.id))) {
    if (wanted && !wanted.has(bucket.id)) continue;
    reports.push(await copyBucket(source, target, bucket, targetBucketIds.has(bucket.id), options));
  }
  return reports;
}
