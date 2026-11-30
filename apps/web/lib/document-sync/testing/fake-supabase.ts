/**
 * An in-memory stand-in for the service-role Supabase client, for the document-sync tests and
 * the citizen modules built on it. Enough of supabase-js's query builder and Storage for this
 * code: eq / neq / is / in / gte filters, order and limit, single / maybeSingle, insert / update
 * / delete, rpc, and download / upload / copy / remove / signed URLs.
 *
 * Unique keys are enforced as Postgres would (`23505`), so racing inserts behave. A column in
 * `missingColumns` is refused on write and on select, like a database behind a migration.
 * Test-only: never imported by app code.
 */

import { randomUUID } from 'node:crypto';

export type Row = Record<string, unknown>;
export type Tables = Record<string, Row[]>;

export type FakeOptions = {
  /** Unique keys per table, each a column list. Null in any column skips the check. */
  unique?: Record<string, string[][]>;
  rpc?: Record<string, (args: Row) => unknown>;
  /** What this client may read of a table (RLS for an operator's client). */
  visible?: (table: string, row: Row) => boolean;
  /** Columns the database does not have yet. */
  missingColumns?: Set<string>;
  /** Storage operations that fail, as `<op>:<bucket>`, e.g. `upload:citizen-vault`. */
  failStorage?: Set<string>;
};

export type FakeSupabase = ReturnType<typeof fakeSupabase>;

const DEFAULT_UNIQUE: Record<string, string[][]> = {
  documents: [['organization_id', 'vault_document_id'], ['organization_id', 'app_source_document_id']],
  document_derivatives: [['vault_document_id']],
  citizen_vault_documents: [['origin_document_id'], ['origin_derivative_id'], ['mirror_document_id']],
  citizen_centre_customers: [['citizen_id', 'organization_id'], ['customer_id']],
};

export function fakeSupabase(tables: Tables, objects: Map<string, Buffer>, options: FakeOptions = {}) {
  const unique = { ...DEFAULT_UNIQUE, ...(options.unique ?? {}) };
  const missing = options.missingColumns ?? new Set<string>();

  function builder(table: string) {
    const filters: ((row: Row) => boolean)[] = [];
    let op: 'select' | 'insert' | 'update' | 'delete' = 'select';
    let payload: Row = {};
    let columns = '*';
    let limit = Infinity;
    const rows = () => (tables[table] ??= []);
    const matching = () =>
      rows().filter(
        (row) =>
          (options.visible ? options.visible(table, row) : true) && filters.every((f) => f(row)),
      );

    function missingIn(names: string[]): boolean {
      return names.some((name) => missing.has(name.trim()));
    }

    function run(): { data: Row[] | null; error: { code: string } | null } {
      if ((op === 'insert' || op === 'update') && missingIn(Object.keys(payload))) {
        return { data: null, error: { code: 'PGRST204' } };
      }
      if (op === 'select' && columns !== '*' && missingIn(columns.split(','))) {
        return { data: null, error: { code: '42703' } };
      }
      if (op === 'insert') {
        const row: Row = { id: randomUUID(), deleted_at: null, created_at: new Date().toISOString(), ...payload };
        for (const key of unique[table] ?? []) {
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
      return { data: matching().slice(0, limit), error: null };
    }

    const api = {
      select: (cols = '*') => {
        if (op === 'select') columns = cols;
        return api;
      },
      insert: (row: Row) => ((op = 'insert'), (payload = row), api),
      update: (row: Row) => ((op = 'update'), (payload = row), api),
      delete: () => ((op = 'delete'), api),
      eq: (column: string, value: unknown) => (filters.push((row) => row[column] === value), api),
      neq: (column: string, value: unknown) => (filters.push((row) => row[column] !== value), api),
      gte: (column: string, value: string) => (
        filters.push((row) => typeof row[column] === 'string' && (row[column] as string) >= value),
        api
      ),
      is: (column: string, value: unknown) => (
        filters.push((row) => (row[column] ?? null) === value),
        api
      ),
      in: (column: string, values: unknown[]) => (
        filters.push((row) => values.includes(row[column])),
        api
      ),
      order: () => api,
      limit: (n: number) => ((limit = n), api),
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

  const fails = (opName: string, bucket: string) => options.failStorage?.has(`${opName}:${bucket}`);

  return {
    from: builder,
    rpc: async (name: string, args: Row) => {
      const impl = options.rpc?.[name];
      if (!impl) return { data: null, error: { code: 'PGRST202' } };
      return { data: impl(args), error: null };
    },
    storage: {
      from: (bucket: string) => ({
        download: async (path: string) => {
          const bytes = objects.get(`${bucket}/${path}`);
          return bytes && !fails('download', bucket)
            ? { data: new Blob([new Uint8Array(bytes)]), error: null }
            : { data: null, error: new Error('missing') };
        },
        upload: async (path: string, bytes: Uint8Array) => {
          if (fails('upload', bucket)) return { data: null, error: { statusCode: '500' } };
          objects.set(`${bucket}/${path}`, Buffer.from(bytes));
          return { data: { path }, error: null };
        },
        copy: async (from: string, to: string) => {
          const bytes = objects.get(`${bucket}/${from}`);
          if (!bytes || fails('copy', bucket)) return { data: null, error: new Error('missing') };
          objects.set(`${bucket}/${to}`, Buffer.from(bytes));
          return { data: { path: to }, error: null };
        },
        remove: async (paths: string[]) => {
          for (const path of paths) objects.delete(`${bucket}/${path}`);
          return { data: [], error: null };
        },
        createSignedUploadUrl: async (path: string) => ({
          data: { signedUrl: `https://storage.test/upload/${bucket}/${path}`, token: 't', path },
          error: null,
        }),
        createSignedUrl: async (path: string) => ({
          data: { signedUrl: `https://storage.test/${bucket}/${path}` },
          error: null,
        }),
      }),
    },
  };
}

/** The fake as the app's client type. */
export function asDb(fake: FakeSupabase): never {
  return fake as never;
}
