# Roadmap and Build Progress

Phase plan from master spec §31. This file is the live status board — update it as phases land.

Legend: ☐ not started · ◐ in progress · ☑ done

---

## Phase 0 — Repo and tooling ☑

- [x] Monorepo (npm workspaces), TypeScript strict base config
- [x] ESLint flat config, Prettier
- [x] Vitest projects: unit / rls / extension
- [x] `docs/` — spec + ARCHITECTURE, DATABASE, SECURITY, AI_PIPELINE, EXTENSION, FORM_ENGINE,
      DEVELOPMENT_RULES, QA_CHECKLIST, PRD, and this roadmap
- [x] CI workflow with a dedicated safety job (no submit / captcha / otp / payment)
- [x] `npm run check:sql` — parses every migration with the real Postgres grammar, no Docker needed
- [ ] **Product owner task:** interview 20 operators, record top 10 forms, time per application,
      error rates and willingness to pay. Pick the top 5 MVP workflows.
      _This is the one Phase 0 item code cannot do, and Phase 5 adapters should not be
      finalised without it._

## Phase 1 — Foundation ◐

Done:

- [x] `packages/core` — roles, the full permission matrix, Indian field registry, validation and
      normalisation, duplicate detection, application status machine, plans and entitlements,
      audit catalogue, masking, redaction, AES-256-GCM field encryption (89 unit tests)
- [x] `packages/ui` — Button, Field/Input/Select/Textarea, Alert/Badge/Card/Stat/EmptyState, Table
- [x] Migrations 0001–0011: 25 tables, tenancy helpers, triggers, every RLS policy, storage
      policies, and the `create_organization` / `accept_invitation` / `search_customers` /
      `dashboard_summary` RPCs
- [x] Next.js 15 App Router shell, Supabase server/browser/admin clients, middleware session refresh
- [x] Sign up / sign in / forgot password, email-confirmation callback
- [x] Organization creation, first-run checklist, members list, invitations, role changes, removal
- [x] Dashboard home with live counters, settings, landing page
- [x] Hindi/English localisation with full `en` + `hi` dictionaries and an in-place switcher
- [x] `/api/me`, `/api/organizations/current`
- [x] Request context that resolves cookie sessions and extension bearer tokens identically

Done (added since):

- [x] `packages/database/seed` — demo organization, four roles, ~30 fake customers, wired to
      `npm run db:seed` via `scripts/seed-demo-data.ts`. Document fixtures deliberately deferred
      to Phase 3: a `documents` row without real uploaded bytes would 404 in the CRM UI.
- [x] `packages/database/rls-tests` — cross-org denial, viewer write denial, billing_admin
      document/customer_field_values denial, audit immutability, anonymous access. Written and
      typechecked; not yet run against a live Supabase (blocked below).

Remaining:

- [ ] Apply the migrations against a live Supabase (blocked: Docker not installed on this machine)
      — this also blocks actually _running_ `npm run db:seed` and `npm run test:rls` for the
      first time, not just writing them.
- [ ] `npm run db:types` and wire the generated `Database` type into the Supabase clients
- [x] Password reset completion page (`/reset-password`) — recovery link → `/auth/callback` →
      new-password form; signs out other sessions and audits `auth.password_changed`.
- [x] Sessions & devices roster at `/settings/sessions` (rest of AUTH-05): every member sees their
      own sessions (browser, OS, approximate location, signed in, last active), signs one out or all others, audited
      `auth.session_revoked`. Migration 0031; server-side auth calls now forward the browser's
      User-Agent / IP to Supabase Auth. `sessions.test.ts` (RLS) written, not yet run — same
      Docker blocker as above.
- [x] Settings redesign; `/settings/organization`, `/settings/security`, `/settings/data` and
      `/settings/extension` built (they were linked but 404ed). A test checks every settings link has a
      page. `/settings/data` is read-only until `retention.sweep` has a handler.
- [ ] Legal pages, pricing page, demo request page

Acceptance: user signs up and creates an org · owner invites an operator · operator cannot reach
billing settings · cross-org access blocked by test.

## Phase 2 — Customer CRM ☑

- [x] Customer list, search box wired to the `search_customers` RPC
- [x] Add-customer form, minimal fields, duplicate warning wired to `findDuplicates`
      (surfaced, never blocking — `?force=1` records the operator's decision)
- [x] Customer profile rendered from the field registry, section by section
- [x] Sensitive-value reveal flow via `POST /api/customers/:id/reveal`, one field per call, audited
- [x] Audit trail on the profile
- [x] `/api/customers` list/create, `/api/customers/:id` read/update/delete

Acceptance: customer created in under 30 s · search by name/mobile/location · Indian address
fields · sensitive fields masked · changes audited.

## Phase 3 — Documents and OCR ◐

Done:

- [x] `packages/ai` — `OcrProvider` abstraction, mock provider, document classification,
      rules-based field extraction with en/hi/Hinglish labels and negative keywords, confidence
      banding and review rules, fake fixtures with golden tests (53 unit tests)
- [x] Aadhaar safety layer — originally last-four only. **Superseded by f912372 / migration
      0026:** the extractor now also emits the full `customer.aadhaar`, stored in
      `identity_summary_json.aadhaar`; it stays `high_risk` (always reviewed, masked on display,
      reveal audited) and is still never logged, searched or indexed. See `docs/SECURITY.md` §4.
- [x] Upload flow — `POST /api/documents/upload-intent` reserves a row and a one-time signed
      upload URL; bytes go browser → storage directly
- [x] `POST /api/documents/:id/process` — magic-byte sniff against the declared MIME type
      before anything is processed; a file that lied is deleted and marked failed
- [x] Job model: `enqueueJob`, the `ocr.extract` handler, the worker (`claim_jobs` /
      `complete_job`), and `POST /api/jobs/run` gated on `JOB_RUNNER_SECRET` (fails closed)
- [x] `GET /api/documents/:id/extraction`, `POST /api/documents/:id/review`,
      `POST /api/documents/:id/signed-url` (≤300 s, audited), `DELETE /api/documents/:id`
- [x] Review UI — per-field confidence, the reason review is required, the source snippet, and
      accept/edit/reject. Accepting writes to `customers` **and** `customer_field_values`
      (`operator_verified`) with provenance; rejecting records the rejection and never fills.
- [x] Documents list, upload page, document detail, and a documents section on the customer profile
- [x] Migration 0013 — one extraction per document (job idempotency) + `storage_used_bytes`,
      which also wires up the storage entitlement that Phase 1 stubbed at zero
- [x] `en` + `hi` strings for the whole surface
- [x] Paste-text import — `packages/ai/src/text.ts` runs the same dictionary, normalisation,
      confidence banding and Aadhaar gate over text an operator pastes, with no OCR and no
      classification. `POST /api/customers/parse-text` proposes and stores nothing;
      `POST /api/customers/:id/values` is the human gate and re-validates every value.
      Paste panel on the customer profile, prefill on the new-customer form, 34 unit tests.
- [x] Real readers: `local-ocr` and `ai-vision` providers in `packages/ai/src/providers`, with
      dynamic-schema AI escalation and grid-row splitting; Gemini endpoints receive PDFs directly.
- [x] Migration 0017 — per-organization AI vendor settings (`organization_ai_settings`, presets,
      base-URL rules, owner-only); `GET`/`PUT`/`DELETE /api/organizations/ai-settings` and
      `POST …/test-connection`. The org vendor takes precedence over the env config.
- [x] Migration 0019 — `marksheet_graduation` document class with a field allow-list
- [x] Direct document upload from the dashboard; document-type constraint fallback in
      `apps/web/lib/jobs/handlers/ocr-extract.ts`

Remaining:

- [ ] Import-customer-from-document (§9.3): review currently requires the document to be
      attached to an existing customer and refuses otherwise. Needs its own endpoint.
- [ ] Schedule `POST /api/jobs/run` (Vercel Cron or equivalent) and set `JOB_RUNNER_SECRET`
- [ ] `.env.example` still describes `anthropic` as not implemented; update it
- [ ] `retention.sweep` job type has no handler — raw OCR text is nulled at review, but no
      scheduled retention runs
- [ ] Document fixtures in the seed (needs a live Supabase to upload real bytes)

## Phase 4 — Chrome extension (basic) ◐

Done:

- [x] MV3 manifest — originally `activeTab`/`storage`/`scripting`/`sidePanel` with no install-time
      host permissions. **Changed since c8cd42d:** it now also declares `downloads`,
      `host_permissions` for all http/https pages, and a content script on every page and frame.
      This departs from spec §15.2 — see Remaining.
- [x] Zod-validated message contract with sender verification; unknown messages dropped silently
- [x] Storage split: tokens, selected customer and recent customers in `chrome.storage.session`,
      only preferences in `local`
- [x] Field detector — label resolution (label[for] → wrapping → aria-labelledby → previous table
      cell → preceding text), visibility, stable signatures, same-origin frame walking
- [x] Fill executor — native setter + input/change so React/Vue inputs update; select matching by
      value then label; bounded wait for dependent dropdowns; radio/checkbox
- [x] Popup and side panel (customer picker, review table with confidence, edit/skip, results)
- [x] Service worker: pairing auth, message routing, API calls, fill-session recording
- [x] Bundle split so the content script pulls only what it needs (67 kB, 17 kB gzipped)
- [x] 55 extension tests, including 14 that run the real demo forms end to end

- [x] `/api/extension/pair` and `/api/extension/refresh` route handlers, plus
      `/api/extension/pairing-code` which mints the one-time code
- [x] `/extension/connect` dashboard page, gated on an `EXTENSION_ALLOWED_IDS` allowlist so a
      crafted `?ext=` link cannot pair someone else's extension
- [x] `externally_connectable` manifest entry for the dashboard origin
- [x] Extension icons and the branded popup / side panel
- [x] Disconnect button added to the side panel, next to the organization/role row, so the
      operator can end a session without reopening the popup.

Done (added since):

- [x] Direct dashboard access — `OPEN_DASHBOARD` opens the dashboard in a new tab from the side
      panel header, the popup, and the Document Tools / "View application" links (plain tab, not a
      sign-in handoff). `EXTENSION.md` §4a.
- [x] Customer document picker and preview modal — attach either a prepared derivative or an
      original customer document; hidden upload boxes filtered out
      (`CustomerDocumentPickerModal.tsx`, `DocumentPreviewModal.tsx`, 10 tests).
- [x] Roaming customers in the extension — network search by exact 10-digit mobile, link to
      counter, consent-OTP unlock (1 h / 2 h / 4 h), countdown, Lock / End
      (`CustomerPicker.tsx`, `RoamingAuthBanner.tsx`, 5 tests). `EXTENSION.md` §4b.
- [x] Multi-stage / multi-page workflow — after the operator uses the portal's own Proceed button,
      "Scan Stage N+1" maps the next page; "Save as an application" links every stage to one
      application; "Re-fill skipped" retries fields waiting on a parent dropdown. The extension
      never watches navigation or advances the portal. State is in memory only
      (`background/index.ts`, `ReviewPanel.tsx`, 5 tests). `EXTENSION.md` §6b.
- [x] Extension suite: 7 files, 144 tests passing (2026-09-27).

Remaining:

- [ ] **Product owner:** keep or drop the all-pages `host_permissions` + always-on content script
      before any Web Store build (spec §15.2); the stale "on-demand injection" comment in
      `content/index.ts` goes either way
- [x] Removed the dead `chrome.webNavigation` sub-frame sweep (no new permission). Page messages
      go to the top frame only, and same-origin iframe fields now actually fill (the filler only
      looked in frame 0, and `instanceof` failed on the frame's own-realm elements)
- [ ] **Product owner (billing):** "Re-fill skipped" re-PATCHes the same fill session, overwriting
      its counts, duplicating `fill_session_fields` rows and recording a second `fill` usage unit
- [x] "Save as an application" no longer fails silently for roaming customers: the panel explains
      why, and the worker refuses before calling the API
- [ ] **Product owner:** should a visiting centre be able to record an application for a roaming
      customer at all, and in which organization would that row live?
- [x] Roaming grant expiry is checked in the worker too: an expired grant reads as `locked`, so
      the panel stops showing "granted" and disables Detect
- [x] `OPEN_DASHBOARD` `path` must start with a single `/`, and the worker checks the final URL
      stays on the dashboard origin
- [ ] Move hard-coded English strings in `ReviewPanel` / `RoamingAuthBanner` / `CustomerPicker`
      to `en` + `hi` keys
- [ ] UI tests for the multi-stage panel
- [ ] Manual smoke test in a real Chrome profile
- [ ] Set `EXTENSION_ALLOWED_IDS` for staging and production (pairing fails closed until then)
- [ ] Schedule `purge_extension_pairing_codes()` so spent rows do not accumulate

## Phase 5 — Form engine and adapters ◐

Done:

- [x] Detected-field schema — metadata only, values never transmitted
- [x] Safety classifiers for CAPTCHA / OTP / payment / submit, with 52 regression tests
- [x] Mapping dictionary: ~60 entries in English, Hindi and Hinglish, with negative keywords so
      "Father's Name" can never resolve to the applicant's own name
- [x] Scorer with weighted signals, input-type penalty and tie demotion into the review band
- [x] Full resolution order — adapter → org override → history → dictionary
- [x] Adapter schema, glob URL matching, specificity + status ranking
- [x] 20 named transforms, all returning `null` rather than guessing
- [x] Mandatory review for high-risk and unverified fields
- [x] `POST /api/forms/map` and `PATCH /api/fill-sessions/:id`

Done (added since):

- [x] First real portal adapter — `bihar-rtps-serviceonline` for RTPS Bihar / ServicePlus
      (`serviceonline.bihar.gov.in`), covering the income, caste and residence certificate
      forms. One adapter, because the services differ only by `?serviceId=` and §14.2 forbids
      transmitting the query string; label patterns select per form. Labels were read off the
      live portal. 17 end-to-end tests against an RTPS-shaped fixture.
- [x] `BUILT_IN_ADAPTERS` — adapters ship with the build and `POST /api/forms/map` merges the
      database over them, so an unseeded deployment still supports the portals it knows.
      `npm run db:seed:adapters` publishes them into `portal_adapters`.
- [x] Adapter field matching rewritten: longest-match wins rather than first-in-array (labels
      nest in Hindi — `नाम` ⊂ `पिता का नाम`), `negativePatterns`, placeholder/aria matching,
      and the adapter `key` no longer substring-matches label text.
- [x] `dependsOn` wired up — it was schema-only. `MappingProposal.fillOrder` now carries the
      dependency order through the API to the side panel.
- [x] Fixed: named transforms never ran on the real fill path. The review panel built its own
      instruction list, so `date.ddmmyyyy`, `mobile.10digit`, `pin.6digit`, `number.plain` and
      `gender.full` were all no-ops in the product while passing their unit tests. It now calls
      `buildFillInstructions`, which also re-checks safety classes and applies the fill order.
      The review table shows the transformed value, not the raw profile value.
- [x] Fixed: a `<select>`'s nearby text included its own option labels, so options acted as
      naming signals. Plus `ownTextOnly` for dictionary entries whose synonyms are container
      words ("address"), which were claiming every field under a matching section heading.
- [x] `customer.address.sub_division` (and `customer.permanent_address.sub_division`) added to
      the field registry — RTPS needs अनुमंडल to complete the district → sub-division → block
      chain. No migration needed: address parts live in the existing `address_json` JSONB
      column, not a first-class column, so this was a registry entry plus dictionary and adapter
      wiring, not a schema change. `bihar-rtps-serviceonline`'s `block` field now `dependsOn`
      `sub_division` instead of `district` directly. Also added: `customer.bpl_card_number`
      (identity, encrypted) and `customer.certificate.caste.sub_caste` (certificates, high-risk,
      always reviewed like the category it refines).
- [x] Second portal adapter — `ssc-portal.json` for SSC (ssc.gov.in and the OTR subdomain), status
      `testing`, with photo/signature requirements bound to the `ssc.photo` / `ssc.signature`
      presets. `FORM_ENGINE.md` §6a.
- [x] `ssc-portal` 1.2.0 (2026-10-06): Education Details now maps. Generic education boxes
      resolve their qualification level from the label, the heading, the operator's side-panel
      pick, or the profile; a profile guess is always reviewed. Address boxes switch between
      present and permanent by context. Two false matches are fixed: "State/ UT of Board/
      University" no longer gets the customer's home state, and "Have you ever changed your
      name?" no longer gets the full name. The side panel lists recognised fields that are
      missing from the profile. `FORM_ENGINE.md` §6, §6a; `EXTENSION.md` §6f.
- [x] Safety fix (2cb8e14): camelCase names are split before lowercasing, so `otpMobile` is
      classed as OTP rather than a mobile field; mobile/email adapter entries now exclude OTP boxes
      (RTPS and SSC). New regression tests in `safety.test.ts`.
- [x] Adapter/detected-field schema: `slug`, `knownIssues`, `DocumentRequirement`, attachment
      types, and `accept` / `disabled` / `readOnly` / `order` / `blockedFrames` on detected fields.
      Adapters have no stage field — each page of a multi-page form is matched on its own.
- [x] Form-engine suite: 7 files, 248 tests passing (2026-09-27).
- [x] Operator teaching + crowd-sourced mappings (2026-11-27, `FORM_ENGINE.md` §6c). Side panel
      "Not recognised" list and "Wrong field?" on non-adapter rows save an org override (priority 2,
      until now read but never written) and re-map at once. Sharing is ticked by default and sends
      cleaned portal metadata only to `mapping_contributions` (migration 0051, applied). The
      `/admin/forms/contributions` review queue counts distinct centres and flags disagreement.
      Approval writes an exact-label, always-reviewed field into the global adapter. Adapter fields
      gained `labelMatch: 'exact'` and `origin`. `PORTAL_TARGETS` lists the next ~19 portals with a
      coverage table in admin; hosts outside SSC/RTPS are unverified.
- [x] AI-assisted mapping, priority 5 (2026-11-27, `FORM_ENGINE.md` §6d). Only boxes steps 1–4
      left unmapped; cleaned field metadata only; answers restricted to registry keys, capped at
      0.85 and always reviewed; 8 s budget, never fatal; shared cache in `ai_field_mapping_cache`
      (migration 0052, applied). On by default with an `AI_FIELD_MAPPING=off` kill switch, rather
      than the per-org opt-in first planned, to match rule 10.
- [x] Fixed: the extension's "Report this form" sent a body `POST /api/form-reports` rejected, so
      no report from the extension had ever been stored.
- [x] Bihar launch coverage on the generic path (2026-12-09, `FORM_ENGINE.md` §6e). 19 Bihar and
      CSC-heavy national portals added to `PORTAL_TARGETS` (hosts unverified). Dictionary learns
      Bihar wording, ration card / DL / passport / account holder / guardian relation / age, and
      guards for roll code, monthly income, Aadhaar-linked mobile and Hindi place names. Permanent
      address boxes are placed by heading. Hindi option aliases for category, marital status,
      religion, relation and the 38 districts. Safety: Ration / Aadhaar / Job Card Number are no
      longer skipped as payment cards; every other payment marker unchanged.

Remaining:

- [ ] Adapters for the `PORTAL_TARGETS` list, written from real sessions: let contributions
      accumulate, then hand-write each adapter from the live labels (and verify its hosts)
- [ ] Bihar BC / EBC as profile category values (migration on `customers.category`, registry,
      scheme evaluator, OCR) so Bihar state-form category boxes can fill; OBC on central forms
- [ ] Bihar adapters first, in this order, from live sessions: SSPMIS pension, Post-Matric
      Scholarship, 7 Nishchay, ration card, BSSC / CSBC, then the rest of the Bihar targets
- [ ] Live test of the teaching loop: teach a box on a real portal, approve it in /admin, and
      confirm a second centre gets it filled
- [ ] A way for a centre to clear an override back to automatic (today it can only re-teach)
- [ ] Route tests under `apps/web/app/**` are in no vitest project and there is no `@` alias, so
      `customers/search/route.test.ts` never runs

- [ ] Promote `bihar-rtps-serviceonline` from `testing` to `active` after a manual smoke test
      against the live portal — the adapter is written from the portal's rendered labels, and
      only a real run confirms the dependent-dropdown chain, the AJAX timings and the main form →
      Annexure multi-page run
- [ ] Same for `ssc-portal`: live smoke test, then `active` + `lastVerifiedAt`
- [ ] Seed the remaining demo adapters into `portal_adapters`
- [ ] Adapter admin / import UI and the health dashboard
- [ ] `POST /api/form-reports` — accepts and stores reports; field metadata and screenshots are
      not stored yet
- [ ] Measure AI-assisted mapping against `mapping_contributions` (approved contributions are
      labelled examples) before trusting its confidence numbers; live-test it on a real portal
- [ ] Legal review: AI mapping sends cleaned form metadata (no customer values) to the AI vendor,
      on by default like document reading (rule 10)

## Phase 6 — Document tools ◐

Done:

- [x] `packages/document-tools` — pure engine: portal requirement presets for SSC, NTA, UPSC,
      IBPS, Railway RRB, Agniveer, state PSCs, scholarships and general certificate limits
      (each tagged `published` or `commonly_reported` so an operator knows how much to trust the
      number); mm/px/DPI conversion and crop geometry; a target-KB JPEG search (quality first,
      drops a resolution rung only when the overshoot is large, climbs back up if an opening
      guess gave away resolution it did not need) plus JPEG comment-segment padding to reach a
      portal's _minimum_ KB; Otsu-threshold signature cleanup with a feathered ink/paper edge;
      passport/stamp photo sheet layout (centred block, centred short final row, corner-only cut
      marks) and CR-80 wallet-card sheet layout; Aadhaar mask-box geometry and a
      `isMeaningfulRedaction` gate; derivative recipe/filename builder that records operations
      and settings only, never a customer value. 167 unit tests.
- [x] `packages/document-tools/src/browser` — canvas crop/rotate/adjust/stamp/redact/compose and
      a `pdf-lib` + `pdf.js` layer for merge/split/reorder/rotate/rasterise/e-Aadhaar decrypt,
      all client-side; a source document's bytes are never modified or re-uploaded.
- [x] `packages/ui` — `Slider`, `Switch`, `SegmentedControl`, `Tabs`, `NumberField`, `SizeMeter`
      for the tool editors.
- [x] `/document-tools` hub and four editors — Photo & Signature Studio, Passport Photo Grid,
      PVC Card & Aadhaar Mask, PDF Studio — under `apps/web/app/(app)/document-tools/`.
- [x] PDF bundle (`/document-tools/pdf-bundle`, linked from PDF Studio): pick a customer and a
      document set, and their stored documents are merged in order into one PDF, then compressed
      to a target KB. `bundles.ts` holds the sets, the size ladder and `matchBundleSlots`
      (verified first, then newest, never one file twice). `buildPdfBundle` in `browser/pdf.ts`
      puts photos on A4 at ~200 DPI, copies PDF pages losslessly and compresses once for the
      whole bundle. Bytes are fetched only when the operator presses Build, through the audited
      signed-URL route. e-Aadhaar passwords stay in memory. The result saves as a `pdf_studio`
      derivative with `presetCode: null`.
      Sets carry **no portal names**: we found no BPSC or UP Scholarship notice stating a
      combined-PDF order or size, and NSP rejects combined files. Add portal-named sets only
      against a published notice.
- [x] `POST /api/derivatives/upload-intent`, `POST /api/derivatives` (magic-byte + size
      re-verification before the row is written, orphaned object cleanup on insert failure),
      `GET /api/derivatives`, `DELETE /api/derivatives/:id`, `POST /api/derivatives/:id/signed-url`.
- [x] Migration 0016 — `document_derivatives` bytes now count towards `storage_used_bytes`, so
      the storage entitlement Phase 1 wired up does not silently stop applying once prepared
      files start holding real objects.
- [x] Privacy gate: an Aadhaar-class card cannot be saved to a customer profile, downloaded to
      print, or printed until a meaningful redaction box covers the number band — enforced by
      `isMeaningfulRedaction`, not a checkbox the operator could skip.
- [x] `en` + `hi` strings for the whole surface, including per-preset Hindi portal/label/notes.
- [x] Free public tools (`/tools`, product-owner request 2026-11-22): the four editors mounted
      without a session at search-friendly URLs — `/tools/photo-signature-resizer`,
      `/passport-photo-maker`, `/pvc-card-maker`, `/pdf-merge-compress` — inside the landing
      header/footer, as a marketing and SEO entry point. No new processing path: the editors
      already run entirely in the browser, and a guest page makes no API call. What needs an
      account stays behind one: `GuestToolAccess` turns the output panel's save-to-customer box
      into a "Create free account / Sign in" prompt, and the PDF bundle (stored customer
      documents) links to `/sign-in?next=/document-tools/pdf-bundle`. Sign-up buttons go through
      `LaunchCta`, so they open the early-access dialog while `SIGNUPS_ENABLED=off`. "Signed in"
      on a public page is a display hint from the auth cookie's name only (`looksSignedIn`), never
      an access decision. The Aadhaar mask gate applies unchanged. Each page carries canonical,
      Open Graph and schema.org `WebApplication`/`FAQPage` data; `app/sitemap.ts` and
      `app/robots.ts` list the public pages only. The dashboard tool headers and hub grid moved to
      shared components (`tool-headers.tsx`, `tool-card-grid.tsx`) so both copies stay identical.
- [x] Full `en`/`hi` verified with `npm run typecheck`, `npm run lint`, `npm test` (708 tests) and
      `npm run build:web`.

Remaining:

- [ ] Manual QA in a real browser with a signed-in session — blocked on the same thing as Phase 1
      (no local Supabase; Docker not installed on this machine, and `db:seed` refuses to target
      anything but `localhost`/`127.0.0.1` by design). Verified instead via typecheck, lint, the
      167 new unit tests, a production build of all four routes, and an auth-redirect smoke test
      against the dev server.
- [x] Extension suggestions — `packages/form-engine/src/documents.ts` infers a detected file
      field's category (photo/signature/pdf) from its label and `accept` attribute, then, when the
      resolved portal adapter lists `documentRequirements`, picks the one that matches by category
      and label overlap. `POST /api/forms/map` resolves the preset (the adapter's `presetCode`,
      falling back to a portal-name guess against the built-in catalogue) and, gated on
      `document.view`, the customer's up to three best-matching `document_derivatives`. The side
      panel's new "Documents to attach" section shows the portal's stated size/dimensions, a
      one-click download of a suggested file via a signed URL (`DOWNLOAD_DERIVATIVE` →
      `document.download`), and a "Prepare in Document Tools Studio" button that deep-links into
      the photo/signature or PDF editor with that preset pre-loaded (`?customerId=&preset=`) —
      the photo/signature page now also resolves `defaultMode` from the preset's category so a
      signature deep link does not open in photo mode.
- [x] Direct file attachment — a file the operator ticks in that section is attached to the
      upload box by the fill itself, via `DataTransfer` in `attachFiles`
      (`apps/extension/src/content/filler.ts`). It runs as its own channel: the panel sends
      derivative ids, the service worker swaps in bytes fetched from a signed URL, and the page
      never sees an id. `isSupportedInputType('file')` stays false and the mapper still writes no
      value into a file input, so what §7.4.5 asks for is preserved as an explicit tick per box
      rather than a browser limitation: nothing is ticked by default, one file per box, the live
      element is re-checked for CAPTCHA/OTP/payment and re-read for `accept`, and a failed
      assignment reports `failed` rather than a fallback that would look filled but submit
      nothing. Download and the Studio deep link remain for portals with no real
      `<input type="file">` to attach to.
- [x] Auto-fit (docs/EXTENSION.md §6c) — a chosen file outside its box's KB window (or a PNG for
      a JPEG-only box) is fitted in an offscreen document with `encodeToWindow` / `compressPdf`,
      shown to the operator as a before/after card with a preview, and attached only once they
      tick it. Fitted copies are not retained (product-owner decision, 2026-10-06). New
      `offscreen` permission. 29 new tests.
- [ ] Auto-fit: manual QA in a real Chrome build (real canvas + pdf.js in the offscreen
      document), and allowing a convertible PNG from the customer document picker.
- [x] Upload limits stated on the page (docs/EXTENSION.md §6d) — "Between 50 KB and 200 KB",
      "Format: JPEG/PDF", "अधिकतम 100 KB" and table header + cell pairs are parsed in the content
      script into `DetectedField.uploadConstraints` (numbers and a format enum only; the text never
      leaves the page), used when no preset states a window. 68 new tests.
- [ ] Page-stated limits: feed `resolveUploadTarget` into auto-fit once the panel wires
      `useAutoFits`; parse stated pixel dimensions / DPI.
- [x] Pre-selecting unambiguous document matches (docs/EXTENSION.md §6e). `pickAutoMatches`
      ticks a box's file only when exactly one file is prepared for the box's preset, or exactly
      one original upload is the exact document type the box names. That file must also pass
      `accept` and the resolved size window, and must not be the pick for two boxes. Marked
      "Auto-matched" with the reason and size status. Any click overrides it. Fill now attaches
      documents even with no text field ticked. Supersedes the "nothing ticked by default" rule
      above (product-owner decision, 2026-10-06). 10 new tests.
- [ ] Pre-selection: manual QA in a real Chrome build; show a thumbnail without minting an
      audited signed URL per detect (needs a decision on audit volume).
- [ ] Org-level custom presets via `document_requirement_presets` (the table exists and is
      RLS-policied from Migration 0004; the built-in catalogue in `packages/document-tools`
      covers the top portals for now, the same pattern as `BUILT_IN_ADAPTERS` in the form engine).

## Phase 7 — Application tracking ◐

Done:

- [x] Applications list with filters, new-application form, detail page with edit panel, status
      actions, document checklist and delete — `apps/web/app/(app)/applications/`
- [x] `/api/applications`, `/api/applications/:id`, `…/:id/status`, `…/:id/documents`,
      `…/:id/documents/:docId`
- [x] Fill-sessions list + detail with "Create application"; form library with "Report form"
- [x] Multi-stage fills link every stage's fill session to one application (see Phase 4)
- [x] "Documents needed" on the customer's Documents tab: pick a form (adapter
      `documentRequirements`) or a scheme (`requiredDocuments`) and each document shows ready /
      needs resizing (no prepared file for that portal preset) / missing / check yourself, with
      an inline upload of the right type or a Document Tools deep link —
      `packages/form-engine/src/requirement-checklist.ts`, `apps/web/lib/documents/checklist.ts`.
      Not yet clicked through in a browser
- [x] Counter billing & udhar khata (spec §21.2, §33 V1.5 "Receipts for customers";
      `docs/RD_DAILY_STANDARD_BLUEPRINT.md` §2.1; migration 0050): govt fee + service charge on
      every application, an insert-only `application_payments` ledger (cash / UPI / other; refunds
      owner/manager only, `payment.refund`), DB-derived `amount_paid` / `balance_due` /
      `payment_status` ('partial' added) and a per-centre bill number (B00001…). "Bill & khata"
      card on the application: take payment, refund, 80/58 mm thermal receipt, WhatsApp receipt to
      the customer's own mobile (platform number, same channel as the login slip), on-screen
      UPI QR from the centre's own UPI ID (Settings → Organization). `/khata` day book (cash, UPI,
      refunds, net; outstanding udhar, oldest first) and "Today's counter" on the dashboard —
      `packages/core/src/khata`, `apps/web/lib/khata`. Migration not yet applied; RLS suite
      `counter_khata.test.ts` not yet run; not yet clicked through in a browser
  - Decisions (2026-11-26, delegated): money is never taken or verified by Assistigo — the QR
    opens the citizen's own UPI app and the operator records receipt by hand; no overpayment
    (an advance can never exceed the bill); corrections are refund entries, never edits; rows
    from before 0050 keep their manual payment status until fees are set on them

Remaining:

- [ ] Counter khata follow-ups: walk-in token queue (blueprint §2.1, not built — needs a spec
      line first); WhatsApp receipts outside Meta's 24-hour window need an approved template;
      GST lines on receipts if a centre is GST-registered

- [ ] Next on the documents-needed track: an honest "saved, not read" state; AI vision for
      citizen-app photos behind the citizen's own consent; server-side Tesseract; "ask the
      customer for missing documents" (needs a spec update first)

- [ ] Customer profile application history, and acceptance pass against spec §9.7
- [ ] Roaming customers cannot have applications created from the extension (see Phase 4)

## Phase 8 — Billing hooks ◐

Done:

- [x] Billing page with plan comparison; `/api/billing/{checkout,plan,usage,webhook}`
- [x] Checkout provider interface with a mock provider (`apps/web/lib/billing/providers`, tested)
- [x] Migration 0018 — plan-code sync

Remaining:

- [ ] Real payment provider; `.env.example` lists `RAZORPAY_*` that nothing reads and omits
      `BILLING_WEBHOOK_SECRET`, which the webhook does read
- [ ] Webhook idempotency tests; `billing.webhook_processed` audit action is defined but never written

## Phase 9 — Security hardening ☐

Full RLS review, audit coverage, consent records, export/delete workflows, sensitive reveal flow,
log redaction verification, support access grants, backup plan, security tests.

Known gaps found while updating the docs (details in `docs/SECURITY.md`):

- [ ] **Product owner:** full Aadhaar is stored for every organization "with customer consent",
      but no code checks a consent record before storing or filling it, and the value sits in
      `identity_summary_json` without field encryption (unlike PAN and bank account)
- [ ] `redact()` does not catch walk-in `sender_id` / `chatId` or roaming mobiles
- [ ] No export route; customer delete is soft-delete only; data export/delete jobs not built
- [ ] Audit actions defined but never written: `organization.security_updated` / `deleted`, `customer.exported`,
      `customer.roaming_access_expired`, `extraction.completed`, `adapter.updated`, `consent.*`,
      `data.*`, `support.*`, `platform.admin_signed_in`
- [ ] Stale comments since 0026: `packages/ai/src/safety.ts` (`maskIdentifiersInText`), 0024
      (`identity_summary_json` "already holds masked"), 0017 (`custom_prompt` masking gate)

## Phase 10 — Pilot beta ☐

5–10 pilot centres, configured workflows, operator training, fill-success monitoring, bug
collection, willingness-to-pay signal, time-saved measurement.

---

## Super Admin panel (`/admin`) ◐

Internal staff surface for spec §6.1 platform roles. Runs alongside the phases above rather than
inside one: it is owner/employee tooling, not part of the operator product.

Done:

- [x] `PLATFORM_ROLES` extended with `content_manager` and `scraper_operator`; platform permission
      matrix in `packages/core/src/platform/permissions.ts`, separate from the tenant `Permission`
      axis and carrying no customer-data permission at all
- [x] Migration 0021 — `platform_admins`, `scraper_sources`, `scraper_runs`,
      `scraped_schemes_queue`, `is_platform_admin()`, and the `platform_metrics()` /
      `platform_tenant_rows()` aggregate RPCs (service_role only)
- [x] Server-side gate (`lib/admin/session.ts`, `lib/admin/context.ts`) resolving the roster plus
      the `ADMIN_EMAILS` bootstrap; non-staff get a 404, not a 403
- [x] Analytics overview, tenant list, scheme catalogue + editor, bulk deadline board, portal
      adapters, scraper sources and run history, review queue with side-by-side diff, team roster
- [x] Scraper ingestion: `manual` / `fixture` / `http` fetchers behind a common contract, staging
      queue with content-hash dedupe, pure diff engine, human-approval-only publish path
- [x] `GET /api/admin/metrics` and `POST /api/admin/scrapers/run` (scheduler entry point, shared
      secret, fails closed)
- [x] 119 unit tests: permission matrix, diff engine, content hashing, notification date reader,
      identity resolution, SSRF/robots gates, staging decisions

Remaining:

- [ ] Run `packages/database/rls-tests/platform.test.ts` against a live local Supabase (blocked by
      the same missing Docker as the rest of the RLS suite)
- [ ] Point a scheduler at `POST /api/admin/scrapers/run` in the deployment config
- [ ] Decide whether `SCRAPER_HTTP_ENABLED` is ever turned on in production, and against which
      domains — currently off, so only `manual` and `fixture` sources do anything
- [ ] The `scraper.run` job type is allowed but has no handler; the scheduler must call the route
- [ ] Apply migration 0030 to the hosted database; run `rls-tests/tenant_management.test.ts`
- [ ] MFA on console sign-in (Supabase TOTP), and a lockout beyond Supabase Auth's rate limits
- [ ] Suspension check on the public walk-in drop endpoints (`/drop/<code>`, the bot webhooks)
- [ ] Jobs monitor screen (`platform.jobs.view` is granted; the overview shows counts only)

Added since: `/admin/channels` — Telegram / WhatsApp bot credentials (see Walk-in document drop).

Console v2 (separate staff sign-in, redesign, tenant management):

- [x] Two portals: `/admin/login` (Super Admin only) and `/staff/login` (the other platform
      roles), one shared server action, `platform.console_access_denied` on refusals and
      `platform.admin_signed_in` on success
- [x] Console session — signed, 12-hour, user- and portal-bound cookie required by every console
      page, action and `/api/admin/*` handler; "continue as" re-auth, lock and sign-out
- [x] Console shell: collapsible icon sidebar, breadcrumbs, ⌘K command palette, account menu with
      session expiry, environment badge; refreshed primitives across every existing screen
- [x] Overview rebuilt around a "needs attention" list, KPI tiles and recent platform activity
- [x] Tenants: status filter, totals and pagination, a detail page (`platform_tenant_detail()`),
      suspend / reactivate and manual plan override (`platform.tenants.manage`,
      `platform.billing.override`, Super Admin only; migration 0030)
- [x] AI settings moved from the operator dashboard to `/admin/ai`: one setup for every centre
      (Super Admin only; 0048 closes the tenant write path, 0049 adds the shared row)
- [x] Audit log viewer at `/admin/audit` — platform rows only, filters by event, staff member,
      sensitivity, date and target
- [x] Team page role guide: permissions and sign-in page per role
- [x] Light and dark themes for the console and both sign-in pages (System / Light / Dark,
      cookie-backed so there is no flash). Console code stays dark-first; the slate and accent
      scales are theme-aware CSS variables inside `data-console-theme` (tailwind.config.ts), and
      the operator dashboard keeps Tailwind's own palette

---

## Schemes catalogue and eligibility ◐

- [x] Migration 0020 `schemes_catalog` — global and per-org rows, en/hi copy, application window,
      Zod-checked eligibility JSON, publish flag
- [x] Built-in catalogue, evaluator and state codes in `packages/core/src/schemes/`; server-side
      matching in `apps/web/lib/schemes/service.ts` (nothing sent to any vendor)
- [x] `(app)/schemes` hub, `(app)/schemes/[slug]` with an eligible-customers table, and the
      customer eligibility widget on the profile (server-rendered; no `/api/schemes`)
- [x] Seed adds demo application windows
- [ ] No tenant UI for a centre's own scheme rows (RLS already allows owner/manager writes)

## Cross-operator roaming customer access ◐

A centre can find a customer registered at another centre by mobile number and, with the
customer's consent OTP, get time-boxed read access. `docs/DATABASE.md` (0024, 0025) and
`docs/SECURITY.md` §2 have the design.

- [x] Migration 0024 — links, time-boxed grants (12 h max), OTP challenges, grant-aware read
      policies on `customers`, `customer_field_values`, `documents`, `document_derivatives`;
      service-role-only lookup functions; `roaming_access` consent subject
- [x] `apps/web/lib/roaming/` and routes `GET /api/customers/roaming/search`,
      `POST /api/customers/roaming/link`, `GET /api/customers/:id/roaming`,
      `POST …/:id/roaming/{request-otp,verify-otp,revoke}`
- [x] Dashboard: roaming lookup, roaming customers table, auth modal, locked card with masked
      pre-consent eligibility preview, active banner; extension support (Phase 4)
- [x] Tests: `rls-tests/roaming_access.test.ts`, `packages/core/src/roaming/grants.test.ts`,
      extension `roaming.test.ts`
- [x] Consent by approval in the BharatDoc app (migration 0039, 2026-11-22): the operator picks
      "BharatDoc app" or "OTP" in the extension; in app mode there is no duration picker — the
      citizen sees the centre and purpose in the app, picks 1 h / 2 h / 4 h and taps Approve or
      Deny; the panel polls and unlocks. Delivered only to the account whose verified sign-in
      number is the customer's mobile (re-checked on approve); operator's view is identical
      whether or not the customer uses the app. Grant `auth_method = 'app_approval'`.
      `apps/web/lib/roaming/app-approval.ts` (+ test), `POST/GET/DELETE …/roaming/app-request`,
      `/api/citizen/profile-requests[/:id/approve|deny]`, extension `RoamingAuthBanner`,
      app `components/access/ProfileRequestHost.tsx` (polls every 6 s while open; push is Phase 3)
- [x] Centre access and trusted centres (migration 0042, 2026-11-23): app Connect → Cyber cafe access → Manage (moved from Profile, 2026-11-30)
      lists live and recent roaming sessions with Stop; the citizen can trust a centre for
      30 days (approval sheet or a live session), renew in the last week, ≤ 3 at once.
      `lib/roaming/citizen-sessions.ts` (+ test), `/api/citizen/centre-access[/:id/stop|trust]`,
      app `app/centre-access.tsx`, `lib/access/centre-access.ts` (+ test). Design §14
- [ ] **Product owner / legal:** trusted-centre consent text; owner MFA before 90-day or
      centre-wide trust (design D15); per-access alerts need push
- [ ] App approval: dashboard `roaming-auth-modal` still offers OTP only; RLS test for
      `customer_access_requests`; works only once app phone sign-in has a live SMS sender
- [ ] **Product owner:** OTP goes over WhatsApp only; SMS vendor not chosen
- [ ] Schedule `expire_roaming_access_grants()`
- [ ] Run the roaming RLS suite against a live Supabase (needs Docker)

## Portal credential vault and one-click login ◐

Product owner decision 2026-11-07 (spec §19.7a): keep citizens' OTR/SSO logins on the customer
profile and fill them on the portal's login page, so operators stop losing 15–20 minutes to
"Forgot password". `docs/SECURITY.md` §8 "Portal credential vault" has the controls.

- [x] Spec §19.7 / §19.7a / §28.1 and DEVELOPMENT_RULES rule 11 updated for the decision
- [x] `packages/core/src/portal-credentials/` — portal catalogue (SSC, UPSC, UPPSC, BPSC, Rajasthan
      SSO, Haryana PPP, other), strict host allow-list, password generator + policy check, schemas
- [x] Migration 0036 `customer_portal_credentials` — row-bound ciphertext, home-centre-only RLS
- [x] Routes: list/create, update/delete, per-part reveal, slip (print / WhatsApp),
      `POST /api/portal-credentials/login-fill`; `credential.manage` / `credential.use`; five audit
      actions
- [x] Dashboard "Portal logins" card: masked list, 30 s reveal, generator, thermal slip print,
      WhatsApp send
- [x] Extension "Log in as [customer]" card + `login-filler.ts`; form filler now refuses password
      boxes on the live element too
- [x] Tests: core `portal-credentials.test.ts`, `lib/portal-credentials/rows.test.ts`, extension
      `portal-login.test.ts`, `rls-tests/portal_credentials.test.ts`
- [ ] Run `portal_credentials.test.ts` against a live Supabase (needs Docker) and apply 0036
- [ ] Verify each catalogue host and that each portal accepts a generated password
- [ ] **Product owner / legal:** consent wording for storing a citizen's portal password (DPDP);
      WhatsApp slip needs a Meta-approved template outside the 24-hour customer-service window
- [ ] Chrome Web Store listing: disclose credential handling

## Walk-in document drop ◐

Customers send documents to the counter from their phone (QR / public page, Telegram or WhatsApp);
the operator previews them and saves them to a new, existing or roaming customer.
`docs/ARCHITECTURE.md` §7a.

- [x] Migrations 0022 (sessions + files staging, permanent `counter_drop_code`, 2 h expiry, purge
      on `POST /api/jobs/run`), 0023 (`platform_channel_settings`, encrypted at rest, env fallback),
      0025 (insert-only roaming save, no extraction, audited as critical)
- [x] Public `(public)/drop/[code]` + `POST /api/document-drop/public/:code` — add-only, one file
      per request, 15 MB, 10 files per session, 60 counter sessions per hour
- [x] Operator routes under `/api/document-drop/sessions` — list/create, delete, 5-min audited
      file preview, convert (new, existing, subset of files, or roaming), simulate (404 in prod)
- [x] Bots: `POST /api/webhooks/telegram`, `GET`/`POST /api/webhooks/whatsapp`, secret/signature
      checked, 404 when unconfigured; `/admin/channels` with test + set-webhook
- [x] Dashboard drop modal, queue, customer picker, file preview; `/standee/print` A5 standee
- [ ] RLS tests for the 0022 drop tables and 0023 `platform_channel_settings`
- [ ] Per-IP rate limit on the public upload
- [ ] Point a scheduler at `POST /api/jobs/run` (also needed by Phase 3)
- [ ] Live Meta / Telegram round-trip

## Dashboard revamp ☑

- [x] `(app)/dashboard`: hero, stat cards, customer jump search, recent customers, applications
      pipeline, productivity widget, schemes opportunity radar, power-tools launcher, onboarding
      checklist with extension detection, plus the walk-in drop modal and queue
- [x] `apps/web/lib/dashboard/metrics.ts` (IST days, counts only) with tests
- [x] Public `/roadmap` and `/tasks` serve `public/tasks.html`

## Citizen mobile app (`apps/mobile`) ◐

Spec: `docs/CITIZEN_MOBILE_APP_SPEC.md` (§8 has the build status). Everything real runs on the
phone; the app makes no network calls and uploads nothing (Google Play services' ML Kit traffic
aside, see below). Mobile suite: 45 files, 617 tests passing (2026-11-22).

Built:

- [x] Expo Router scaffold, theme, `en` + `hi`, `@assistigo/core` wiring; five-tab shell (Home,
      Vault, Scan, Connect, Profile) with a custom tab bar
- [x] Camera scanner (`react-native-vision-camera`) with live page outline, auto capture, torch,
      up to 24 pages, gallery import
- [x] OpenCV pipeline (`react-native-fast-opencv`): straight-edge page detection, EXIF upright,
      perspective flattening, Magic Color / Original / Grayscale / B&W with paper-only lighting,
      sharpening and a per-page tone curve (`lib/scan/`, `docs/SCANNER_VFLAT_QUALITY_PLAN.md` §6)
- [x] Google ML Kit Document Scanner for ordinary document scans on Android
      (`lib/scan/platform-scanner.ts`, native module `modules/platform-scanner`): opens from
      Scan, add page and retake; pages skip the page search and start on Original; falls back to
      the in-app camera without Play services or on iOS; presets keep the in-app camera
- [x] Upload from phone (`app/import.tsx`, 2026-11-23): Home's Upload tile and the Vault tab add
      photos (photo picker) or PDF / JPG / PNG files (system file picker) without the camera;
      PDF pages are drawn on the phone by Android's renderer (`modules/pdf-pages`,
      `lib/scan/pdf-pages.ts`), locked PDFs ask for their password (Android 12+ with the 2024
      system update; never stored); then review and Save Document as for a scan
- [x] Scan review: filter cards, pinch zoom, crop editor with a corner loupe, quarter turns and
      ±45° straighten dial, retake, add and delete page
- [x] Photo quality check (blur, dark, glare) with Retake / Keep on review
      (`lib/scan/photo-quality.ts`); low-contrast page detection fallback; steadier live outline;
      auto capture re-arms only after the page is moved, so a page is not shot twice
- [x] Presets from Home (`lib/scan/presets.ts`): ID card front + back on one A4 page at true size,
      passport photo 35 × 45 mm at 300 dpi, signature cropped to its ink
- [x] Save Document (name, type, folder, tags, expiry) into an AES-256-GCM encrypted vault with a
      keystore key and a Zod-validated encrypted index
- [x] Vault tab (search, folders, recent, starred, sort, list/grid), Document Details (viewer,
      rename, tags, move, delete, star), export via share / save / print as multi-page PDF
- [x] Local expiry reminders that never name the document; language switch (remembered) and About
- [x] Home dashboard from the vault: counts per category, recent documents open their details
- [x] First run remembered (`lib/settings/`): later launches skip onboarding; `eas.json` build
      profiles for an installable APK

Screens only (no backend; sample data appears only in `__DEV__` builds):

- [x] Splash, onboarding, mobile-number / OTP / profile registration screens — no SMS is sent,
      no code is checked, the profile is discarded
- [x] Connect / nearby centres / centre details — live from the phone's location via Google
      Places (2026-12-09); not yet run on a phone; privacy policy and data-safety form to update
- [x] Profile account card, Personal Information (edit name), Log out and Delete account —
      both ask what happens to the documents on the phone (design D16); cloud builds only

Remaining:

- [x] **Product owner:** phone OTP sign-in and citizen profile data — decided 2026-11-11/17
      (`docs/VAULT_BRIDGE_DESIGN.md` §1: SMS + WhatsApp fallback; name + language only; no age gate)
- [x] Sign-in SMS through Firebase Authentication (2026-12-09, product owner; design D9):
      Firebase sends and checks the code, `POST /api/citizen/auth/firebase` exchanges its ID
      token for the citizen's Supabase session (migration 0055). No DLT gateway needed.
- [ ] **Product owner:** Firebase project set up for `ai.bharatfill.citizen` (phone provider, India
      SMS region, SHA-1/SHA-256 of debug, upload and Play signing keys, Play Integrity API,
      `google-services.json`, `FIREBASE_PROJECT_ID` on the dashboard — `apps/mobile/README.md`);
      Play data-safety form updated for Firebase Authentication
- [ ] **Product owner:** `VAULT_MASTER_KEY` provisioned; legal review of the cloud vault
      (design §11)
- [ ] **Product owner:** accept ML Kit's Google usage-metrics traffic for the platform scanner,
      and update the Play data-safety form and privacy policy (`CITIZEN_MOBILE_APP_SPEC.md` §8)
- [ ] **On a device:** the platform scanner — open, cancel, retake, add page, 24-page cap, gallery
      import, cache clean-up, and fallback with Play services disabled
- [x] Opportunities for You, opt-in opening and deadline alerts, and the Notification &
      Activity Inbox behind Home's bell; public `GET /api/citizen/schemes` (2026-11-30,
      `CITIZEN_MOBILE_APP_SPEC.md` §8)
- [ ] **Product owner:** legal review of the on-phone category and birth year (`SECURITY.md` §2);
      publish real application windows in Super Admin, and keep them current
- [ ] **On a device:** Opportunities and the inbox in en and hi; reminder delivery, lock-screen
      text, reboot, and cancellation on Log out
- [x] App lock: phone fingerprint / face / screen lock or a 4-digit app PIN, relock after a
      minute away, wrong-PIN waits, Forgot PIN (`lib/security/`, `app/security.tsx`)
- [ ] **On a device:** Upload — photos, a multi-page PDF, a locked e-Aadhaar (right and wrong
      password, skip), a PDF over 24 pages, an unsupported file, Replace from review, cache
      clean-up; the locked-PDF message on an Android 11 phone
- [ ] **On a device:** app lock — with and without biometrics, no screen lock (PIN only), relock
      after Google's scanner and the share sheet, Forgot PIN reset
- [x] Hide the app's screen in Android's recent-apps preview (Android 13+,
      `modules/private-screen`; screenshots still allowed so citizens can keep a copy)
- [x] Vault bound to the one cloud account it syncs with: a second person signing in on the same
      phone never has the first person's documents uploaded into their vault
- [x] Citizen vault schema (migration 0038), core rules, citizen account + PIN-restore API
      (`/api/citizen/account`, `/api/citizen/restore/pin`) — run `test:rls` against it
- [x] Citizen app sign-in / sign-up wired to Supabase phone auth and the account API, Vault PIN
      restore on a new phone (`apps/mobile/lib/cloud/`) — off unless the build sets the
      `EXPO_PUBLIC_*` values
- [ ] **On a device:** phone OTP sign-in, sign-up, restore against a live SMS sender (or test OTPs)
- [ ] Restore by old-phone approval and the 7-day hold (design §3.3)
- [x] Cloud sync (design §3.2): upload intent, encrypted upload, confirm, rename, delete,
      "Keep on this phone only" — not yet run on a device
- [x] Everyday scans stay on the phone (design §15, 2026-11-23): only form documents sync by
      default (`keepsOnPhoneByDefault` in core: a type or folder with a vault section); "Other" and
      untyped scans are never uploaded, so never read. Decided at save in the same write as the
      document; Save screen card "Ready for your cyber cafe" / "Only on this phone" with an
      override switch; moving an Other document into a section shares it. Older documents keep
      syncing — not yet run on a device
- [x] One profile per person at each centre (design §18, migration 0053): after the citizen
      approves, the app account joins the centre's own customer on the verified number (picked
      by the operator when the centre already has someone on it, otherwise added at once); the
      app's documents are copied in and follow renames and deletes; one listing, app-row ids
      redirect (`lib/citizen/centre-profile.ts`, `centre-profile.test.ts`,
      `rls-tests/citizen_centre_profiles.test.ts`)
- [x] One sync structure for shared documents (design §19, migration 0054, applied): every copy
      links to the vault row; uploads from every operator entry point and the joined row reach
      the app; app uploads reach every joined centre; renames, moves and deletes follow both
      ways; sync state shown with Retry on both sides (`lib/document-sync`, `sync.test.ts`,
      `apps/mobile/tests/cloud-sync.test.ts`) — not yet run on a device
- [ ] Drop the legacy `mirror_document_id` / `app_source_document_id` columns once no old build
      writes them (design §19 Transitional)
- [x] Play Store groundwork (2026-12-06, `docs/PLAY_STORE_RELEASE.md`): launcher, adaptive,
      themed and notification icons; blocked permissions; EAS remote version codes, build
      environments and internal-track submit; public `/legal/app-privacy` and
      `/legal/delete-account` (en + hi); About shows "not a government app" and the policy link
- [ ] **Product owner:** Play release blockers in `docs/PLAY_STORE_RELEASE.md` §2: legal review
      of the privacy policy, `/api/jobs/run` scheduled, SMS gateway, `VAULT_MASTER_KEY`, web
      deployed with `NEXT_PUBLIC_SUPPORT_EMAIL`, Play Console + EAS accounts, device passes,
      feature graphic and screenshots
- [ ] Legal: approval and WhatsApp-code wording for centres keeping copies of synced documents;
      whether a lock should also remove existing copies (design §18 Open)
- [x] Centres add documents for app customers (design §17, migration 0047): an operator with a
      live grant uploads onto the app customer's record; the server seals a copy into the
      citizen's cloud vault and the phone pulls it in ("Added by <centre>"). Migration not yet
      applied; not yet run on a device
- [x] Roaming customers join the centre's customer list (migration 0044): linked on every grant,
      listed with own customers (masked until access is live, approval each visit); customer
      codes hidden everywhere in favour of the masked mobile; same-mobile duplicate warning
      covers the whole centre — run 0044 and `npm run test:rls`
- [x] Customers stay with the centre; the citizen can lock it (migration 0046, design §16,
      2026-11-23): copying dropped (0045 undone); one "Request access" goes to the BharatDoc app
      or, without one, a WhatsApp code (`lib/roaming/request-access.ts` + test, dashboard and
      extension); linked customers stay listed with no "other centre" tag and their schemes after
      the session ends; app Centre access → "Centres that saved your profile" with Lock / Unlock
      (`lib/roaming/citizen-locks.ts` + test); locked customers stay listed, masked — run 0045
      and 0046, then `npm run test:rls` (`citizen_centre_locks.test.ts`)
- [ ] **Product owner / legal:** approval-sheet wording for the permanent listing; whether a
      lock should also block writes that skip reading the record
- [x] Document folders on the dashboard (migration 0043): the customer's Documents tab in the
      app's folders, the phone's folder synced on upload and on move, "From BharatDoc app" tag,
      live refresh for app customers; "Just save — don't read" for any typed upload
      (`docs/AI_PIPELINE.md`) — run 0043 against the database
- [ ] Sync sweep: unconfirmed uploads and failed byte deletions (needs the jobs scheduler)
- [ ] Bring synced documents back onto a restored phone
- [x] Share-code vault bridge removed (2026-11-29): superseded by design §13 (app accounts are
      ordinary customers, reached through the roaming approval). Operator `/api/vault/*`, citizen
      share-code / request / grant routes, the app's share-code screen and the extension's
      `VAULT_*` messages are gone; Connect → Share Document says it is not live yet
- [ ] Consent access modes, access history — design: `docs/VAULT_BRIDGE_DESIGN.md`
- [ ] Centre directory, location, directions; Connect & Share
- [x] Portal size presets for photos and signatures: Document Details → More → Export for a
      form (`lib/vault/portal-presets.ts`, `portal-export.ts`, presets from `document-tools`)
- [ ] **On a device:** Export for a form on real photos and signatures — size within the
      portal's KB window, framing, DPI
- [x] Studio passport photo (`lib/scan/studio-photo.ts`, local module
      `modules/on-device-vision`): Google's on-device face finder and person mask (ML Kit through
      Play services, no APK growth) frame the photo around the face — head about 74% of the
      height, a clear margin above the crown — cut it to 35 × 45 mm at 300 dpi, and lay the
      person on plain White or Light blue (new photo looks on review, starting on White). Saved as
      the best JPEG within 50 KB. No face or no Play services: the photo keeps its own background
      and review says so
- [x] On-device OCR and auto-filing (`lib/ocr`): Save Document reads the pages (English and
      Devanagari models), classifies them with `@assistigo/ai`'s classifier
      (`@assistigo/ai/on-device`), fills in the type, name and folder until the citizen picks
      their own, and shows the details read (name, father / mother, DOB, roll / registration
      number, passing year, certificate number and date). Identity numbers are not kept as
      details; Aadhaar-like numbers are masked to the last four in the stored text. Details go in
      the encrypted index, the text in an encrypted `text.enc` beside the pages; neither syncs.
      Vault search matches the text inside documents (numbers however spaced) and says "Found in
      the document's text"; documents saved earlier are read in the background from the Vault tab
      (decrypted pages go to the reader as base64, never to disk). Document Details shows the
      details
- [ ] **On a device:** studio photo framing and hair edges on real selfies (white wall, patterned
      wall, glasses, two people), the 50 KB cap, light blue on prints; OCR accuracy on real
      marksheets, Aadhaar and certificates in English and Hindi; first-run model download
- [ ] On-device details are shown, not yet offered into the citizen's profile (needs a review
      step like the operator side's)
- [x] Dewarping (curled and book pages, from traced edges or text lines) and finger removal,
      for ordinary document pages; crumpled paper is not flattened
- [ ] **On a device:** curl flattening and finger removal on real book pages, rolled
      certificates and held pages, and the time each adds per page
- [ ] **On a device:** check the new OpenCV paths (low-contrast fallback, ID card sheet, photo
      and signature presets) and the quality thresholds on real photos — tests cover only the
      pure parts
- [ ] Persist saved centres; dark mode for branded screens

---

## Deferred, by decision

- Physical E-card and card reader (spec §4.3) — revisit only against the criteria listed there.
- Customer portal, public API, WhatsApp notifications (V2/V3). WhatsApp is used today only for
  walk-in document intake and the roaming consent OTP, not for notifications.
- ~~Citizen mobile app~~ — un-deferred by the product owner. Built as `apps/mobile`
  (Expo + Expo Router); see the Citizen mobile app section above.
- Regional languages beyond the Hindi/English foundation.

---

## Known deviations from spec §26

| Spec says                      | Built as                                              | Why                                                                                       |
| ------------------------------ | ----------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `packages/database/migrations` | `supabase/migrations`                                 | CLI-native path; avoids a synced second copy that would drift                             |
| —                              | `apps/web/app/(app)/…` route group                    | Keeps `/dashboard`, `/customers` at the top level while sharing one authenticated shell   |
| Product name Assistigo.ai      | UI says "Bharatfill"; mobile artwork says "BharatDoc" | Branding in flux (`docs/DOMAIN_STRATEGY.md`); code, packages and docs still use Assistigo |
