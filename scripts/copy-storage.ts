/**
 * Copy Storage files from the old Supabase project to the new one
 * (docs/SUPABASE_MUMBAI_MIGRATION.md, step 5). Logic and tests: `scripts/lib/storage-copy.ts`.
 *
 * Keys come from an env file kept OUTSIDE the repo and OneDrive (it holds two service-role keys):
 *
 *   OLD_SUPABASE_URL=https://<old-ref>.supabase.co
 *   OLD_SUPABASE_SERVICE_ROLE_KEY=...
 *   NEW_SUPABASE_URL=https://<new-ref>.supabase.co
 *   NEW_SUPABASE_SERVICE_ROLE_KEY=...
 *
 * Usage (from the repo root):
 *
 *   npx tsx --env-file=C:/bf-migration/storage.env scripts/copy-storage.ts --dry-run
 *   npx tsx --env-file=C:/bf-migration/storage.env scripts/copy-storage.ts --target <new-ref>
 *
 * Options:
 *   --dry-run            compare only: counts, sizes, what would be copied. Writes nothing.
 *   --target <ref>       required to write: the NEW project's ref, typed out as a check.
 *   --bucket <id>        only this bucket (repeatable). Default: every bucket in the old project.
 *   --overwrite          also replace files whose size differs in the new project.
 *   --concurrency <n>    parallel transfers, 1–16 (default 4).
 *   --show-paths         print the paths of failed or unresolved files (they can contain
 *                        customer file names: local terminal only, never paste them anywhere).
 *
 * The old project is only read. Re-running skips files already copied, so it resumes. Exit code
 * is 1 if any file failed or is still missing afterwards.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  cacheControlSeconds,
  copyStorage,
  formatBytes,
  listAllObjects,
  planCopy,
  type BucketInfo,
  type ListEntry,
  type SourceStorage,
  type TargetStorage,
} from './lib/storage-copy';

type Args = {
  dryRun: boolean;
  target: string | null;
  buckets: string[];
  overwrite: boolean;
  concurrency: number;
  showPaths: boolean;
};

function parseArgs(argv: string[]): Args {
  const args: Args = {
    dryRun: false,
    target: null,
    buckets: [],
    overwrite: false,
    concurrency: 4,
    showPaths: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = () => {
      const v = argv[i + 1];
      if (!v || v.startsWith('--')) fail(`${arg} needs a value`);
      i += 1;
      return v as string;
    };
    if (arg === '--dry-run') args.dryRun = true;
    else if (arg === '--target') args.target = value();
    else if (arg === '--bucket') args.buckets.push(value());
    else if (arg === '--overwrite') args.overwrite = true;
    else if (arg === '--concurrency') args.concurrency = Number(value());
    else if (arg === '--show-paths') args.showPaths = true;
    else fail(`Unknown option ${arg}`);
  }
  if (!Number.isInteger(args.concurrency) || args.concurrency < 1 || args.concurrency > 16) {
    fail('--concurrency must be a whole number from 1 to 16');
  }
  return args;
}

function fail(message: string): never {
  console.error(message);
  process.exit(2);
}

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) fail(`Missing ${name}. Pass the env file with --env-file (see the top of this script).`);
  return value;
}

/** "https://abcd.supabase.co" → "abcd". Only hosted project URLs are accepted. */
function projectRef(url: string): string {
  const match = /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec(url);
  if (!match) fail(`Not a hosted Supabase project URL: ${url}`);
  return match[1] as string;
}

function client(url: string, key: string): SupabaseClient {
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

type FileObjectLike = { name: string; id: string | null; metadata: Record<string, unknown> | null };

function toEntry(item: FileObjectLike): ListEntry {
  // Folders come back without an id or metadata.
  if (item.id === null || item.metadata === null) return { kind: 'folder', name: item.name };
  const meta = item.metadata;
  return {
    kind: 'file',
    name: item.name,
    size: typeof meta.size === 'number' ? meta.size : Number(meta.size ?? 0),
    contentType: typeof meta.mimetype === 'string' ? meta.mimetype : null,
    cacheControl: typeof meta.cacheControl === 'string' ? meta.cacheControl : null,
  };
}

async function listBuckets(supabase: SupabaseClient): Promise<BucketInfo[]> {
  const { data, error } = await supabase.storage.listBuckets();
  if (error) throw error;
  return data.map((b) => ({
    id: b.id,
    public: b.public,
    fileSizeLimit: b.file_size_limit ?? null,
    allowedMimeTypes: b.allowed_mime_types ?? null,
  }));
}

async function listFolder(
  supabase: SupabaseClient,
  bucket: string,
  prefix: string,
  offset: number,
  limit: number,
): Promise<ListEntry[]> {
  const { data, error } = await supabase.storage
    .from(bucket)
    .list(prefix, { limit, offset, sortBy: { column: 'name', order: 'asc' } });
  if (error) throw error;
  return (data as FileObjectLike[]).map(toEntry);
}

function sourceStorage(supabase: SupabaseClient): SourceStorage {
  return {
    listBuckets: () => listBuckets(supabase),
    listFolder: (bucket, prefix, offset, limit) => listFolder(supabase, bucket, prefix, offset, limit),
    async download(bucket, path) {
      const { data, error } = await supabase.storage.from(bucket).download(path);
      if (error) throw error;
      return new Uint8Array(await data.arrayBuffer());
    },
  };
}

function targetStorage(supabase: SupabaseClient): TargetStorage {
  return {
    listBuckets: () => listBuckets(supabase),
    listFolder: (bucket, prefix, offset, limit) => listFolder(supabase, bucket, prefix, offset, limit),
    async createBucket(bucket) {
      const { error } = await supabase.storage.createBucket(bucket.id, {
        public: bucket.public,
        fileSizeLimit: bucket.fileSizeLimit ?? undefined,
        allowedMimeTypes: bucket.allowedMimeTypes ? [...bucket.allowedMimeTypes] : undefined,
      });
      if (error) throw error;
    },
    async upload(bucket, path, bytes, options) {
      const { error } = await supabase.storage.from(bucket).upload(path, bytes, {
        contentType: options.contentType ?? undefined,
        cacheControl: cacheControlSeconds(options.cacheControl),
        upsert: options.overwrite,
      });
      if (!error) return 'uploaded';
      const status = String((error as { statusCode?: unknown }).statusCode ?? '');
      if (status === '409' || /already exists/i.test(error.message)) return 'exists';
      throw error;
    },
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const oldUrl = requireEnv('OLD_SUPABASE_URL');
  const newUrl = requireEnv('NEW_SUPABASE_URL');
  const oldRef = projectRef(oldUrl);
  const newRef = projectRef(newUrl);
  if (oldRef === newRef) fail('OLD_SUPABASE_URL and NEW_SUPABASE_URL are the same project.');
  if (!args.dryRun && args.target !== newRef) {
    fail(`To write, add --target ${newRef} (the NEW project's ref), or use --dry-run.`);
  }

  const source = sourceStorage(client(oldUrl, requireEnv('OLD_SUPABASE_SERVICE_ROLE_KEY')));
  const target = targetStorage(client(newUrl, requireEnv('NEW_SUPABASE_SERVICE_ROLE_KEY')));

  console.log(
    `${args.dryRun ? 'Comparing' : 'Copying'} storage ${oldRef} → ${newRef}` +
      (args.buckets.length ? ` (buckets: ${args.buckets.join(', ')})` : ' (all buckets)'),
  );

  let lastLine = 0;
  const reports = await copyStorage(source, target, {
    buckets: args.buckets,
    dryRun: args.dryRun,
    overwrite: args.overwrite,
    concurrency: args.concurrency,
    onProgress(bucket, done, total) {
      const now = Date.now();
      if (done === total || now - lastLine > 5000) {
        lastLine = now;
        console.log(`  ${bucket}: ${done}/${total}`);
      }
    },
  });

  let problems = 0;
  for (const r of reports) {
    const { missing, present, differing, extra } = r.plan;
    console.log(`\n${r.bucket}${r.created ? ' (bucket created)' : ''}`);
    console.log(`  old project:   ${r.sourceCount} files, ${formatBytes(r.sourceBytes)}`);
    console.log(
      `  before:        ${present.length} already there, ${missing.length} missing, ` +
        `${differing.length} different size, ${extra.length} only in new`,
    );
    if (args.dryRun) {
      const toCopy = [...missing, ...(args.overwrite ? differing : [])];
      console.log(`  would copy:    ${toCopy.length} files, ${formatBytes(toCopy.reduce((s, o) => s + o.size, 0))}`);
    } else {
      console.log(`  copied:        ${r.copied} files, ${formatBytes(r.copiedBytes)}`);
      console.log(`  failed:        ${r.failures.length}`);
      console.log(`  still missing or different afterwards: ${r.unresolved}`);
      if (differing.length > 0 && !args.overwrite) {
        console.log('  (different-size files were left alone; re-run with --overwrite to replace them)');
      }
      problems += r.failures.length + r.unresolved;
      if (args.showPaths) {
        for (const f of r.failures) console.log(`    FAILED ${f.path}: ${f.error}`);
        if (r.unresolved > 0) {
          const after = planCopy(await listAllObjects(source, r.bucket), await listAllObjects(target, r.bucket));
          for (const o of [...after.missing, ...after.differing]) console.log(`    UNRESOLVED ${o.path}`);
        }
      } else if (r.failures.length > 0) {
        const reasons = new Map<string, number>();
        for (const f of r.failures) reasons.set(f.error, (reasons.get(f.error) ?? 0) + 1);
        for (const [reason, count] of reasons) console.log(`    ${count} × ${reason}`);
      }
    }
  }

  console.log(problems === 0 ? '\nDone: no problems.' : `\nDone with ${problems} problem(s). Re-run to retry.`);
  process.exit(problems === 0 ? 0 : 1);
}

main().catch((error: unknown) => {
  console.error('Storage copy stopped:', error instanceof Error ? error.message : error);
  process.exit(1);
});
