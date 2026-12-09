# Moving Supabase from Tokyo to Mumbai

Status: in progress. Mumbai project `Assistigofill-mumbai` (ref `uzcgzodvdpgzxfihymlz`) created and
its Auth and Database settings matched to the old project, 2026-12-09.

Facts recorded from the old project (2026-12-09): **Free plan, Nano compute**; dashboard on
Vercel (site URL `https://bharatfill.vercel.app`); default email templates, no custom SMTP; the
phone provider is on with **placeholder Twilio values** (Supabase never sent real SMS, and Firebase
does that now); SSL not enforced. On the Free plan the dashboard offers no backup download, so the
step 1 offline backup is the `supabase db dump` files themselves.

## Why

The production Supabase project (`cyyhvgtwytcziozmphgf`, "Assistigofill") runs in
**`ap-northeast-1` (Tokyo)**. Every request from an Indian centre or phone goes to Japan and back,
and Indian citizens' documents are stored there. Moving to **`ap-south-1` (Mumbai)** cuts that
round trip and keeps citizen data in India, which is easier to explain to citizens, partners and
Google Play.

Supabase cannot change a project's region in place. The move means making a new project in Mumbai,
copying everything into it, and switching the dashboard and app over.

## When

**Before the BharatDoc Play Store launch.** The app has the Supabase URL built in
(`EXPO_PUBLIC_SUPABASE_URL`). Today only test builds carry it. After launch, every installed copy
would point at Tokyo until users update.

Pick a quiet window for the cutover, for example **01:00–04:00 IST**. Plan for **1–2 hours** of
downtime. Measure the real time in the rehearsal (step 3).

## What moves, and what does not

| Thing | Moves how |
| --- | --- |
| Tables, functions, RLS, triggers, extensions (`pg_trgm`, `pgcrypto`) | Database dump and restore |
| Auth users (operators by email, citizens by phone), MFA factors, sessions | Included in the data dump (`auth` schema). User ids stay the same. |
| Storage files in `customer-documents`, `citizen-vault`, `scheme-logos` | **Not** in the dump. Copied with a script (step 5). |
| Auth settings: site URL, redirect URLs, SMTP, email templates, phone provider, MFA, rate limits | Recreated by hand in the new dashboard (step 2) |
| API keys (anon, service role) and JWT signing keys | **New ones.** Every place that uses them changes (step 7). |
| `VAULT_MASTER_KEY`, `FIELD_ENCRYPTION_KEY` | Unchanged. They live in the dashboard env, not in Supabase. Encrypted data stays readable because user ids and files are copied exactly. |
| Firebase phone sign-in | No change in Firebase. The new project needs its **phone provider enabled**, or the sign-in exchange fails. |
| Chrome extension | No change. It only talks to the dashboard. |
| GitHub `job-runner` workflow | No change. It calls the dashboard (`APP_URL`), not Supabase. |

Storage policies decide access from the file path (`org_id_from_storage_path(name)`), not from the
uploader, so files copied with the service key keep the same access rules.

## Step 1: Preparation (any day, no downtime)

1. Note the current Supabase plan and compute size. The new project needs the same or larger.
2. Measure what has to move. In the old project's SQL editor:
   ```sql
   select pg_size_pretty(pg_database_size('postgres'));
   select bucket_id, count(*), pg_size_pretty(sum((metadata->>'size')::bigint))
   from storage.objects group by bucket_id;
   select count(*) from auth.users;
   ```
3. Download a full backup of the old project (Dashboard → Database → Backups) and keep it offline.
4. Install `psql` (PostgreSQL 17 client) and update the Supabase CLI (`npx supabase --version`).
5. Write down every Supabase setting you changed by hand (step 2 lists them). Take screenshots
   of each Auth and Storage settings page in the old project.

## Step 2: Create the Mumbai project (no downtime)

1. Dashboard → New project → same organization, region **South Asia (Mumbai) `ap-south-1`**.
   Use a new strong database password and store it in your password manager.
2. Same plan and compute as the old one (Free / Nano today). Free projects pause after a week
   without activity and have no downloadable backups, so consider Pro before launch.
3. Recreate the settings by hand, copying from the old project's screenshots:
   - **Auth → URL configuration**: site URL (`https://www.bharatfillai.in`) and every
     redirect URL (including `/auth/callback`).
   - **Auth → Providers**: Email on (same confirm-email setting). **Phone on**: the Firebase
     sign-in exchange needs phone logins enabled. The old project's Twilio values are placeholders;
     enter the same placeholders (any dummy auth token). Supabase never sends SMS here.
   - **Auth → SMTP / Email templates**: the old project uses the defaults (no custom SMTP), so
     leave them. `supabase/templates/` was never applied to production.
   - **Auth → Sessions / rate limits**: JWT expiry 3600 s, refresh-token rotation on, reuse
     interval 10 s (as in `supabase/config.toml`), plus any rate limits you raised.
   - **Auth → MFA**: TOTP enabled (centre owners need it for named centres).
   - **Database → Network**: SSL enforcement and any IP restrictions, as in the old project.
   - **Backups**: point-in-time recovery, if you use it on the old project.
4. Don't create buckets or tables by hand. The restore creates them.

## Step 3: Full rehearsal (no downtime, a few hours)

Do the whole copy once while the old project keeps running, so the real cutover holds no
surprises. Run steps 4 and 5 against the new project without freezing anything, then work
through step 6. Note how long the dump, restore and file copy take: that is your downtime
estimate.

After the rehearsal, **reset the new project's database** (Dashboard → Database → Settings →
Reset, or delete and recreate the project) and empty its buckets, so the cutover restores into a
clean project. Keep the step 2 settings, or redo them.

## Step 4: Copy the database

**Schema from the migrations, data from a dump.** A schema dump of the old project leaves out
the `auth` and `storage` schemas, which Supabase manages. It would silently drop two things the
app depends on: the `tag_citizen_principal` trigger on `auth.users` (0038) and the storage
policies on `storage.objects` (0010, 0025, 0037, 0038, 0046). Building the schema from
`supabase/migrations` creates them, along with the buckets and the migration history. The data
then comes from a data-only dump.

**Tools on this PC.** The Supabase CLI runs `pg_dump` inside Docker, and this PC has neither.
Install the PostgreSQL 17 client tools (`pg_dump`, `psql`; version 17 or newer, to match the
server's 17.x), then pipe the CLI's dry-run script to bash so it uses the local `pg_dump`.

Connection strings: Dashboard → Connect → **Session pooler** (port 5432) for each project. Put
them in an env file outside the repo and OneDrive, for example `C:/bf-migration/db.env`:

```sh
OLD_DB_URL='postgresql://postgres.cyyhvgtwytcziozmphgf:<old-password>@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres'
NEW_DB_URL='postgresql://postgres.uzcgzodvdpgzxfihymlz:<new-password>@aws-0-ap-south-1.pooler.supabase.com:5432/postgres'
```

Then, from the repo root in Git Bash:

```sh
set -a; . C:/bf-migration/db.env; set +a
cd C:/bf-migration   # dumps are written here, never inside the repo

# 1. Schema, auth trigger, storage policies, buckets and migration history on the new project.
npx --prefix "$OLDPWD" supabase db push --db-url "$NEW_DB_URL"

# 2. Empty the rows the migrations seeded, so the old project's rows go in without clashes.
psql "$NEW_DB_URL" -v ON_ERROR_STOP=1 -c "
  do \$\$ declare r record; begin
    for r in select tablename from pg_tables where schemaname = 'public' loop
      execute format('truncate table public.%I cascade', r.tablename);
    end loop;
  end \$\$;"

# 3. Data-only dump of the old project (read-only). Files are copied by step 5, and buckets
#    already exist from step 1, so storage.objects and storage.buckets are left out.
npx --prefix "$OLDPWD" supabase db dump --db-url "$OLD_DB_URL" --dry-run \
  --data-only --use-copy -x storage.objects -x storage.buckets | bash > data.sql

# 4. Restore with triggers off, so copied users are not re-tagged and audit triggers stay quiet.
psql "$NEW_DB_URL" --single-transaction -v ON_ERROR_STOP=1 \
  -c 'SET session_replication_role = replica' -f data.sql
```

- These dump files hold every customer's and citizen's data. Keep them only in
  `C:/bf-migration`, outside the repo and OneDrive, and delete them after step 9.
- If step 4 fails, nothing is written (single transaction). Repeat from step 2.

**Check the schemas match.** Compare a schema dump of each project. Only ordering and comments
should differ. A real difference means the old project was changed by hand outside the
migrations; apply that change to the new project before going on.

```sh
npx --prefix "$OLDPWD" supabase db dump --db-url "$OLD_DB_URL" --dry-run | bash > schema-old.sql
npx --prefix "$OLDPWD" supabase db dump --db-url "$NEW_DB_URL" --dry-run | bash > schema-new.sql
diff schema-old.sql schema-new.sql
```

Also compare bucket settings (public flag, size limit, MIME types). The migrations create the
buckets, so a limit changed in the old dashboard won't carry over:

```sql
select id, public, file_size_limit, allowed_mime_types from storage.buckets order by id;
```

## Step 5: Copy the storage files

Copy every object in `customer-documents`, `citizen-vault` and `scheme-logos` from old to new
with `scripts/copy-storage.ts`. It keeps each file's path, content type and cache-control. It only
reads the old project. If a bucket is missing in the new project, it creates it with the same
settings. Re-running skips files already copied, so an interrupted copy just resumes.

Put the two projects' keys in an env file **outside the repo and OneDrive**, for example
`C:/bf-migration/storage.env` (it holds two service-role keys):

```sh
OLD_SUPABASE_URL=https://cyyhvgtwytcziozmphgf.supabase.co
OLD_SUPABASE_SERVICE_ROLE_KEY=...
NEW_SUPABASE_URL=https://<new-ref>.supabase.co
NEW_SUPABASE_SERVICE_ROLE_KEY=...
```

Then, from the repo root:

```sh
# 1. Compare only: counts, sizes, what would be copied. Writes nothing.
npx tsx --env-file=C:/bf-migration/storage.env scripts/copy-storage.ts --dry-run

# 2. Copy. --target must repeat the NEW project's ref, as a check against a wrong env file.
npx tsx --env-file=C:/bf-migration/storage.env scripts/copy-storage.ts --target <new-ref>

# 3. Confirm: a second dry run should show 0 missing and 0 different size in every bucket.
npx tsx --env-file=C:/bf-migration/storage.env scripts/copy-storage.ts --dry-run
```

The script exits with code 1 if any file failed or is still missing; re-run it to retry. Use
`--show-paths` to see which files failed. Paths can contain customer file names, so keep that
output in your terminal and don't paste it anywhere. Other options: `--bucket <id>`,
`--overwrite` (replace files whose size differs), `--concurrency <n>`.

Check counts and sizes per bucket against the step 1 numbers.

## Step 6: Verify the new project

Before switching anything, compare old and new:

- Row counts for every table in `public` and for `auth.users`, `auth.identities` and
  `auth.mfa_factors` (generate the count query from `information_schema.tables`).
- Object count and total size per storage bucket.
- `select public.is_citizen_principal(id) from auth.users where phone is not null limit 5;`
  returns true.
- `select * from public.citizen_auth_user_for_phone('919900012345');` runs (the function from
  migration 0055). Use a test number, not a real one.

Then point a **local** dashboard (`apps/web/.env.local`) and a dev build of the app at the new
project and smoke-test:

- Operator: sign in, open a customer, open a stored document, upload a new one, run reading/OCR.
- Extension: pair with the local dashboard and fill a test form.
- Citizen: sign in with a Firebase test number, restore with the Vault PIN, open a synced
  document. This proves the vault files and the document keys survived.
- Centre access: approve a test centre from the app and open the documents from the
  dashboard.

## Step 7: Cutover (downtime starts)

1. Tell operators in advance (WhatsApp) about the window. They need to sign in again afterwards.
2. Pause the `job-runner` GitHub workflow.
3. Freeze writes on the old project. In its SQL editor:
   ```sql
   alter database postgres set default_transaction_read_only = on;
   ```
   Then restart it (Dashboard → Settings → Restart) so open connections pick this up. Sign-ins
   and uploads now fail cleanly instead of writing data that would be lost.
4. Run step 4 (database) and step 5 (files) again for real, then step 6's counts.
5. Switch the dashboard deployment (Vercel or Netlify, whichever serves www.bharatfillai.in):
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
     (and `SUPABASE_DB_URL` if set) → the new project's values.
   - Move the server functions to Mumbai so they sit next to the database. On Vercel, add
     `"regions": ["bom1"]` to `vercel.json`. On Netlify, set the functions region in site
     settings, if your plan allows it.
   - **Redeploy.** The `NEXT_PUBLIC_*` values are built into the bundle, so a restart is not
     enough.
6. Update the local setup: `apps/web/.env.local`, `apps/mobile/.env`, and
   `npx supabase link --project-ref <new-ref>`.
7. BharatDoc app: put the new `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` in
   the EAS environments (development, preview, production), make a new build, and install it on
   the test phones.
8. Smoke-test production: operator sign-in, document open and upload, extension fill, citizen
   sign-in and restore on the new build.
9. Turn the `job-runner` workflow back on. Downtime ends.

Sessions: operators are signed out, because the browser cookie is named after the old project.
Phones on the new build may keep their session, because refresh tokens were copied. Don't count
on it: anyone signed out just signs in again, and their documents restore with the Vault PIN.

## Step 8: Rollback (if step 7 fails)

The old project is untouched apart from read-only mode.

1. Put the old values back in the dashboard deployment and redeploy.
2. On the old project: `alter database postgres set default_transaction_read_only = off;`,
   then restart it.
3. Resume the `job-runner` workflow.

Anything written to the new project after the switch would be lost, so decide on rollback within
the window, before real users start writing.

## Step 9: Afterwards

- Keep the old project paused (read-only) for **14 days** as a fallback.
- Then download a final backup, store it offline with an expiry date, and **delete** the old
  project. This stops billing and removes the copy of citizen data in Tokyo.
- Delete the local `roles.sql`, `schema.sql` and `data.sql` dump files and any downloaded storage
  files.
- Update `supabase/.temp` (done by `supabase link`), and record the move in `docs/ROADMAP.md`.
- Optional, after legal review: say in the privacy policy (`legal.appPrivacy`) that data is
  stored in India.

## Cost

Both projects bill while they overlap, for about two to three weeks (the rehearsal through
step 9). After that, cost is the same as today. Mumbai pricing is the same as Tokyo's on
Supabase's standard plans.

## Checklist

- [ ] Step 1: sizes measured, offline backup taken, settings photographed
- [ ] Step 2: Mumbai project created, plan and compute matched, auth/storage settings recreated
- [x] Storage copy script written and tested (`scripts/copy-storage.ts`, 12 unit tests)
- [ ] Storage copy run in the rehearsal
- [ ] Step 3: rehearsal done, timings noted, new project reset
- [ ] Operators told about the window
- [ ] Step 7: cutover done, production smoke test passed
- [ ] New app build with the Mumbai URL on test phones (before Play launch)
- [ ] Step 9: old project deleted after 14 days, dump files deleted
