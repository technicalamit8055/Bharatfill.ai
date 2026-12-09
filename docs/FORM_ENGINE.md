# Form Detection and Field Mapping Engine

Derived from master spec §14.

---

## 1. Responsibilities

| Stage            | Where it runs                  | Output                                                     |
| ---------------- | ------------------------------ | ---------------------------------------------------------- |
| Detection        | content script                 | `DetectedField[]` — metadata only, no customer PII         |
| Classification   | `packages/form-engine`         | safety class per field (normal/captcha/otp/payment/submit) |
| Mapping          | server (`POST /api/forms/map`) | `FieldMapping[]` with `customerField`, confidence, reason  |
| Value resolution | server                         | proposed value per mapping, from the selected customer     |
| Review           | side panel                     | operator accepts / edits / skips                           |
| Fill             | content script                 | per-field result, no submit                                |
| Logging          | server                         | `fill_sessions` + `fill_session_fields`                    |

## 2. Detected field schema (§14.2)

The content script sends metadata only:

```ts
{
  signature: string; // stable hash of form+name+id+index
  tagName: 'input' | 'select' | 'textarea';
  inputType: string; // text | email | tel | date | select-one | radio | checkbox | file …
  name: string | null;
  id: string | null;
  placeholder: string | null;
  labelText: string | null;
  ariaLabel: string | null;
  nearbyText: string | null; // trimmed, capped at 120 chars
  sectionHeading: string | null;
  options: {
    value: string;
    label: string;
  }
  [] | null;
  required: boolean;
  maxLength: number | null;
  pattern: string | null;
  accept: string | null; // file inputs only, e.g. "image/*"
  uploadConstraints?: {
    // file inputs only; parsed in the page, never the text itself
    minBytes: number | null;
    maxBytes: number | null;
    formats: ('jpeg' | 'png' | 'pdf' | 'gif' | 'webp' | 'bmp' | 'tiff')[];
  } | null;
  hasValue: boolean; // whether it is already filled — never the value itself
  visible: boolean;
  disabled: boolean;
  readOnly: boolean;
  frame: number; // 0 = top document
  order: number; // index in the detected set, keeps review order stable
}
```

Plus page context: `origin`, `path` (never the query string), `title`, `blockedFrames`. **Full
page HTML is never sent.** Source of truth: `detectedFieldSchema` / `pageContextSchema` in
`packages/form-engine/src/types.ts`.

## 3. Mapping strategy (§14.3)

Resolution order — first hit wins, and the reason is recorded so the operator can see _why_:

1. `adapter` — portal adapter exact mapping for a matching URL pattern
2. `org_custom` — organization-specific override
3. `history` — a mapping previously confirmed for the same portal + field signature
4. `dictionary` — rules-based synonym dictionary (English + Hindi + Hinglish)
5. `ai` — AI-assisted mapping using **field metadata only** (never customer values); §6d
6. `manual` — the operator maps it by hand

## 4. Scoring

The dictionary matcher scores each candidate customer field:

| Signal                                               | Weight                         |
| ---------------------------------------------------- | ------------------------------ |
| exact normalized match on label                      | 1.00                           |
| exact match on `name`/`id` attribute                 | 0.95                           |
| exact match on aria-label / placeholder              | 0.90                           |
| token-subset match on label                          | 0.80                           |
| match on nearby text                                 | 0.65                           |
| match on section heading                             | 0.55                           |
| input-type compatibility                             | ×0.5 penalty when incompatible |
| negative-keyword hit (e.g. "father" for `full_name`) | reject                         |

Nearby text and the section heading are the two signals that read text the field does not own, and
both are traps for container words. An entry can set `ownTextOnly: true` to opt out of them — set
on the printed-address entries, because "Address" is also a section heading with a block of
unrelated fields beneath it, and without it every dropdown in a "Present Address" fieldset was
proposed as the printed-address blob.

A related detector rule: a `<select>`'s `nearbyText` excludes its own `<option>` text. The options
are the field's possible _values_ and travel separately; left in the nearby text they read as part
of the field's name, which is how a "स्थानीय निकाय का प्रकार" dropdown came to claim the panchayat
mapping off the back of a "ग्राम पंचायत" option.

Confidence bands (§14.6):

| Band   | Range       | Behaviour                               |
| ------ | ----------- | --------------------------------------- |
| high   | 0.90 – 1.00 | fillable after preview                  |
| medium | 0.70 – 0.89 | shown in review, pre-checked            |
| low    | < 0.70      | requires explicit operator confirmation |

**Always review regardless of confidence**: Aadhaar-like number, PAN, bank account, category /
caste, income, disability, DOB sourced from low-quality OCR, and any value whose source field is
still `extracted` (unverified).

## 5. Safety classification (§14.5, §14.8, §19.7)

`packages/form-engine/src/safety.ts` exports pure predicates used by both the mapper and the
content script:

- `isCaptchaField(f)` — label/name/id/class contains captcha markers, or the field sits next to a
  captcha image/iframe. Result: **skip, never read**.
- `isOtpField(f)` — otp / one time password / verification code / ओटीपी. Result: **skip**.
- `isPaymentField(f)` — card number, cvv, expiry, upi id, netbanking credentials. Result:
  **never filled in MVP**. Government identity cards are not payment cards: the whole phrase
  "Ration / Aadhaar / Job / Voter / e-Shram / Ayushman Card Number" (and the Hindi राशन कार्ड
  संख्या etc.) is removed before the markers run, so those boxes fill. Only the whole phrase is
  removed, so any other payment signal in the same box ("Debit card", "CVV", a bare "Card
  Number", "Kisan Credit Card") still skips it. Bank and payment card words never go in that list.
- `isSubmitControl(el)` — `type=submit` / `image` / `reset`, any `<button>` without an explicit
  `type="button"` (it submits by default), or text/name/id matching submit / proceed / pay /
  confirm / final (English and Hindi). Result: **never clicked**.

The fill executor refuses these classes even if a mapping somehow proposes them. This is
belt-and-braces on purpose.

### Tokenising the haystack (commit 2cb8e14)

Every predicate above matches against one normalised string built from `inputType`, `name`, `id`,
`className`, `placeholder`, `labelText`, `ariaLabel`, `nearbyText` and `autocomplete`. The
normaliser used to lowercase first and split camelCase second, which left nothing to split:
`otpMobile` became `otpmobile`, the whole-token `\botp\b` test never fired, and an OTP box named
in camelCase classified as a normal mobile field — exactly the field the adapter's `mobile` entry
would then claim. The order is now:

1. `_`, `-`, `.` → space;
2. split lower→upper and lower→digit (`otpMobile` → `otp Mobile`, `mobileOtp2` → `mobile Otp 2`);
3. split a capital run before a capitalised word (`SMSCode` → `SMS Code`, not `smsc ode`);
4. split digit→letter (`otp1x` → `otp 1 x`);
5. lowercase, collapse whitespace.

No marker list changed; this only makes the existing OTP (and CAPTCHA/payment) markers see
camelCase, PascalCase and digit-suffixed names. `safety.test.ts` pins it with 16
mobile/email-flavoured OTP shapes (`otpMobile`, `mobileOTP`, `txtOtpMobile`, `OTP_MOBILE`,
"Enter 6-digit Mobile OTP", "मोबाइल सत्यापन कोड", …) that must classify as `otp`, a check that
`optional` / `optOut` do not, and a check that genuine `mobileNumber` / `mobile_no` / `emailId`
fields stay `normal`.

This is tier two. Tier one is the adapter's own `negativePatterns`: in both built-in adapters the
`mobile` and `email` entries carry `otp`, `ओटीपी`, `one time password`, `verification`, `verify`,
`सत्यापन` and `alternate`, and `adapterFieldMatchScore` runs the negatives before the selector and
key shortcuts. `adapters.test.ts` ("contact fields never claim an OTP input") asserts that per
adapter and per attribute.

## 6. Adapter schema (§14.7)

```ts
type PortalAdapter = {
  id: string; // uuid — fill_sessions.portal_adapter_id is a uuid foreign key
  slug: string; // merge key against portal_adapters rows
  portalName: string;
  formName: string;
  region?: string;
  // Scheme-catalogue category, for the Form Library filter only; the mapper never reads it.
  // No portal_adapters column yet: a database row inherits it from the built-in with its slug.
  category?: 'recruitment' | 'welfare' | 'scholarship' | 'certificate' | 'business_loan';
  urlPatterns: string[]; // glob-ish: * within a segment, ** across; https://demo.example/*/apply
  version: string;
  status: 'draft' | 'testing' | 'active' | 'deprecated';
  lastVerifiedAt?: string;
  fields: AdapterField[];
  documentRequirements: DocumentRequirement[]; // defaults to []
  notes?: string; // ≤1000 chars
  knownIssues?: string; // ≤1000 chars — what the adapter deliberately leaves to the operator
};

type DocumentRequirement = {
  key: string;
  label: string;
  presetCode?: string; // a @assistigo/document-tools preset, e.g. ssc.photo
  required: boolean; // defaults to true
  notes?: string;
};

type AdapterField = {
  key: string; // adapter-local id; matched as a whole token against name/id
  customerField: string; // customer.full_name
  selector?: string; // CSS selector, preferred when stable
  labelPatterns?: string[]; // fallback when selectors drift
  negativePatterns?: string[]; // disqualifiers; outrank every positive signal
  inputType: string;
  transform?: string; // named transform, see §7
  required?: boolean;
  reviewRequired?: boolean;
  dependsOn?: string; // adapter key that must be filled first
  script?: 'latin' | 'devanagari'; // §7a
  // Context-picked alternatives to customerField (§6 "Context and qualification level")
  contextVariants?: { patterns: string[]; customerField: string }[];
  educationLevels?: { class10?: string; class12?: string; graduation?: string };
};
```

Source of truth: `portalAdapterSchema` in `packages/form-engine/src/adapters.ts`. When several
adapters match a URL, `selectAdapter` ranks by status (active > testing > draft) and then by
pattern specificity; a `deprecated` adapter never matches.

**There is no stage or page field.** An adapter describes the fields it can recognise, not the
order of a portal's pages; each page of a multi-page journey is detected and matched on its own,
against the same URL patterns. Which page a document requirement is uploaded on is recorded only
as prose in its `notes` (RTPS Bihar does this, §6a). Linking the stages of one journey happens in
the extension and the API — `REQUEST_MAPPING.applicationId` and `fill_sessions.application_id` —
see docs/EXTENSION.md §6b.

Adapters are data, not code — stored in `portal_adapters` and seeded from
`packages/form-engine/src/adapters/*.json`. A selector that no longer matches degrades to
`labelPatterns`, then to dictionary mapping, and raises an adapter-health warning.

`packages/form-engine/src/adapter-registry.ts` parses those JSON files at import and exports them
as `BUILT_IN_ADAPTERS`. `POST /api/forms/map` merges them under the database rows by slug
(`mergeAdapters`), so a deployment whose seed has not run still maps supported portals, and a
corrected row in `portal_adapters` still wins. Publish them with
`npm run db:seed:adapters` (add `-- --confirm-remote` for a non-local project). A built-in that is
not yet a row still maps the form; it just cannot be named in `fill_sessions.portal_adapter_id`,
which is a foreign key.

### Matching

`findAdapterField` picks the **highest-scoring** adapter field, not the first one that matches.
This matters on a Hindi form, where labels nest — `नाम` is a substring of `पिता का नाम`, so
first-match-wins would hand the applicant's name field to whichever entry happened to be written
earlier in the JSON. Scores, highest first: a selector baked into the signature, the `key` as a
whole token in `name`/`id`, then the longest matching `labelPattern`.

`negativePatterns` disqualifies a field outright and outranks every positive signal. An adapter
matches against `name`, `id`, `labelText`, `placeholder` and `ariaLabel` — never `nearbyText`,
because an adapter match is treated as near-certain and may only look at text that belongs to the
one control.

### Context and qualification level

Matching decides _which adapter field_ claims a box. Two optional properties then decide _which
customer field_ that adapter field means for this particular box. They are resolved in
`adapterCustomerField` (`mapper.ts`). Matching still reads only the box's own text.

**`contextVariants`** suits a generic box whose meaning comes from its block, like "Address Line 1"
under "Present Address" or under "Permanent Address". The first variant with a pattern in the box's
own label, placeholder or aria-label wins. Only if none does is the section heading tried.
Otherwise `customerField` applies. Own text comes first so that a "Permanent Address Line 1" label
beats a heading the detector borrowed from the next block (`contextualCustomerField` in
`adapters.ts`).

**`educationLevels`** suits a generic education box ("Roll Number", "Passing Year", "Name of
Board/ University") whose qualification is chosen by another dropdown on the page. SSC's
"Details of Qualifying Educational Qualification" is the case that forced it. The detector never
reads a page value, so the level comes from `education-level.ts`, strongest first:

1. the box's own label, placeholder or aria-label naming one level ("Matriculation", "12th",
   "Higher Secondary (10+2)", "Graduation"). Text naming two levels names none, and "University"
   is not a level word, because SSC labels a class-12 board box "Board/ University";
2. its section heading naming one;
3. the operator's pick in the side panel (`REQUEST_MAPPING.educationLevel`, docs/EXTENSION.md §6f);
4. the highest level the customer's profile has any `customer.education.<level>.*` value for.
   This is a guess, so the row is always `reviewRequired`.

A level the adapter field does not list is never used. If no level can be decided, the field
falls back to `customerField`. Each mapping records `educationLevel: { level, source }`, where
`source` is `label`, `operator` or `profile`. `MappingProposal.educationLevel` (`{ level, source,
withData }`) is non-null when some generic box depended on the page-wide level, and that is what
makes the panel offer the picker.

`adapter-registry.test.ts` checks every variant and level target the same way it checks
`customerField`: each must exist, none may be forbidden, and a level may only point into its own
`customer.education.<level>.` block.

### Fill order

`dependsOn` names the adapter field that must be written first. `proposeMappings` turns the chain
into `MappingProposal.fillOrder`, which the API returns and the side panel passes to
`buildFillInstructions`. Without it, dependent dropdowns worked only on portals whose DOM order
happens to put the parent above the child.

### Attachment types (`types.ts`, commit af8e8e9)

A customer's files live in two tables, so every attachment and suggestion now says which one:

```ts
const ATTACHMENT_KINDS = ['derivative', 'source_document'] as const;

// side panel → worker, per upload box: an id, never bytes
type FileAttachmentRequest = {
  signature: string;
  targetId: string; // uuid
  kind: 'derivative' | 'source_document'; // defaults to 'derivative'
};

// one entry of documentSuggestions[].suggestions (max 5 per upload box)
type DerivativeSuggestion = {
  /* id, filename, sizeBytes, width, height, createdAt, mimeType, matchesPreset — as before */
  kind: 'derivative' | 'source_document'; // defaults to 'derivative'
  documentType?: string; // documents.document_type, source documents only
};
```

`kind` picks the signed-URL route (`/api/derivatives/:id/signed-url` or
`/api/documents/:id/signed-url`). `fileAttachmentRequestSchema` still accepts the old
`{ signature, derivativeId }` shape and rewrites it to `targetId` with the default kind, so an
older panel build keeps working against a newer worker. `FileFillInstruction` (worker → content:
`signature`, `filename`, `mimeType`, `dataBase64`) is unchanged. Pinned by `types.test.ts`.

`documents.ts` changed in the same commit: `CATEGORY_WORDS.pdf` also recognises Aadhaar, PAN,
voter, identity / ID proof, address proof, income, caste, domicile, residence and ration labels,
and `matchDocumentRequirements` skips any field with `visible === false`. A file field with no
text signal and no usable `accept` still infers `null`, so it gets no suggestion card.

### Slot classifier: specific document types (`documents.ts`)

`inferFileFieldSlot` returns `{ category, documentType }`. `category` is still `photo` /
`signature` / `pdf`, the bucket that picks a Document Tools tool and a `document_derivatives`
row. `documentType` is the specific `documents.document_type` the box names, from
`SLOT_DOCUMENT_TYPES` in `types.ts`: core's `DOCUMENT_TYPES` minus `generic`, `application_pdf`
and `unknown`, which describe a stored file, never what a box asks for. It is checked against
core with a type-only import, so the content script never loads the core barrel.

- Each text source is classified on its own, strongest first: label, aria-label, placeholder,
  name, id, nearby text, then section heading. The first source with any signal fixes the
  category. A weaker source can still name the type inside that category ("Certificate" label,
  "Income" in the row), but it never overrules the category.
- The section heading can set the category but never the type. On RTPS Bihar it is the form's
  own title ("Income certificate application") over every box.
- Labels that name no single document ("Address proof", "Marksheet", "Ration card") stay
  `pdf` with `documentType: null`. An `accept`-only inference never names a type.
- `name`/`id` are split on camelCase and `_-.` first, so `casteCertFile` reads as caste.

`DocumentFieldMatch` and `DocumentSuggestion` carry `documentType` (nullable; a suggestion from
an older server defaults it to `null`). `matchDocumentRequirements` tries requirements of the
same type first, then the same category, then all of them. In `POST /api/forms/map`, a slot with
a specific pdf type is offered only source documents of that type, plus `unknown`/`generic` ones,
ranked after exact matches. A customer's income certificate is no longer suggested for the caste
box. The side panel's suggestion badge shows the type ("Caste certificate") in place of "PDF".

## 6a. Supported portals

| Adapter slug               | Portal                                                 | Forms                                                         | Status  |
| -------------------------- | ------------------------------------------------------ | ------------------------------------------------------------- | ------- |
| `bihar-rtps-serviceonline` | RTPS Bihar / ServicePlus, `serviceonline.bihar.gov.in` | Income, caste and residence certificate                       | testing |
| `ssc-portal`               | Staff Selection Commission, `ssc.gov.in` + subdomains  | One-Time Registration; CGL / CHSL / GD Constable applications | testing |

Both are registered in `BUILT_IN_ADAPTERS` (`adapter-registry.ts`). Both are `testing`: covered
by unit tests and fixtures, not yet promoted to `active`, and neither sets `lastVerifiedAt`.

### RTPS Bihar

One adapter covers all three certificate services, because the only thing that distinguishes them
is `?serviceId=463/464/465` and §14.2 forbids transmitting the query string. Per-field
`labelPatterns` do the selecting instead: the annual-income field simply does not match on a caste
form.

Matching is label-driven with no selectors. ServicePlus generates its `name`/`id` attributes
(`attr_1003`), so a hand-written selector would be a guess that rots silently; the bilingual
labels are the stable part.

What the adapter deliberately does **not** fill, and why:

| Field                                                  | Why                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| आधार संख्या / Aadhaar Number                           | The adapter has no field of its own for it; `customer.aadhaar` is left to the dictionary fallback, which maps and fills it when the customer has a stored value (see `apps/extension/tests/bihar-rtps.test.ts`). Asserted by a test that this adapter's own JSON stays silent on it. |
| जाति / Caste                                           | The registry holds a reservation _category_ (SC/ST/OBC), not a caste name. Filling one from the other would be a confident wrong answer.                                                                                                                                             |
| अभिवादन, सेवा का प्रकार, पेशा, स्थानीय निकाय का प्रकार | Portal-specific choices, not customer data.                                                                                                                                                                                                                                          |

अनुमंडल / Sub-Division now maps to `customer.address.sub_division` and sits between district and block in both the registry and the adapter's `dependsOn` chain. **प्रखंड / Block** still reports `dependent_not_ready` until the operator picks the sub-division on the portal; the side panel then offers **Re-fill N skipped field(s)** for just those fields (docs/EXTENSION.md §6b) — that AJAX behaviour is the portal's, not a mapping gap.

Since commit 2cb8e14 the `mobile` and `email` entries carry the full OTP/verification/alternate
`negativePatterns` set (§5), so an "OTP sent to mobile" box can no longer be claimed at adapter
level.

RTPS is a multi-page journey. The `documentRequirements` notes record where each upload happens:
the photograph is the only upload on `renderApplicationForm.do` (Step 1); address proof and the
self declaration are uploaded on the Annexure page (Step 2), a separate detection pass. The
adapter has no stage field (§6); the extension links the passes (docs/EXTENSION.md §6b).

### SSC

`packages/form-engine/src/adapters/ssc-portal.json`, slug `ssc-portal`, version 1.2.0, status
`testing`, region All India. URL patterns `https://ssc.gov.in/**` and `https://*.ssc.gov.in/**`
(the OTR form lives on a subdomain; a look-alike host such as `notssc.gov.in` does not match).

One adapter covers One-Time Registration and the CGL / CHSL / GD Constable application forms,
because SSC reuses the OTR profile across examinations and re-displays the registered particulars.
Matching is label-driven with no selectors: SSC's Angular front end generates control names
(`formcontrolname="ctrl_12"`).

| Adapter key                                        | Customer field                                                                                 | Notes                                                                                               |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `candidate_name`                                   | `customer.full_name`                                                                           | claims "as per Matriculation Certificate"; never "Have you ever changed your name?"; script `latin` |
| `candidate_name_hi`                                | `customer.full_name_hi`                                                                        | explicit "name in Hindi" labels only; script `devanagari`                                           |
| `father_name`, `mother_name`                       | `customer.father_name`, `customer.mother_name`                                                 | each excludes the other parent and the candidate; script `latin`                                    |
| `date_of_birth`                                    | `customer.date_of_birth`                                                                       | `date.ddmmyyyy`, review required                                                                    |
| `gender`                                           | `customer.gender`                                                                              | select, `gender.full`                                                                               |
| `category`                                         | `customer.category`                                                                            | select, `category.code`, review required; excludes age-relaxation codes                             |
| `nationality`                                      | `customer.nationality`                                                                         | select                                                                                              |
| `aadhaar_last4`                                    | `customer.aadhaar_last4`                                                                       | review required; negatives exclude full / 12-digit / enrolment / OTP                                |
| `mobile`, `alternate_mobile`, `email`              | `customer.mobile`, `customer.mobile_alt`, `customer.email`                                     | `mobile.10digit`; full OTP negatives on all three; email also excludes confirm / re-enter           |
| `roll_number`, `passing_year`, `board_university`  | `customer.education.<level>.roll_number` / `passing_year` / `board` (graduation: `university`) | `educationLevels` (§6); an explicit "Matriculation …" label resolves to class 10                    |
| `percentage`, `marks_obtained`                     | `customer.education.<level>.marks_percentage` / `aggregate_marks`                              | `educationLevels`; marks exclude maximum / full marks                                               |
| `school_college`, `stream`                         | `<level>.school` (graduation: `college`), `<level>.stream_faculty` (graduation: `course`)      | `educationLevels`                                                                                   |
| `permanent_address_line1`, `address_line2`, `city` | `customer.permanent_address.house_number` / `street` / `village_town_city`                     | `contextVariants`: present / correspondence / current → `customer.address.*`                        |
| `permanent_state` → `permanent_district`           | `customer.permanent_address.state` / `.district`                                               | selects; district `dependsOn` state; `contextVariants` as above; never a board's state              |
| `permanent_pincode`                                | `customer.permanent_address.pincode`                                                           | `pin.6digit`; `contextVariants` as above                                                            |

Every address field excludes "same as", so the "present address same as permanent" checkbox is
never claimed. `permanent_state` and `permanent_district` exclude board, university, school,
college, institute, domicile and exam-centre labels. Before 1.2.0, "State/ UT of Board/
University" on Education Details was mapped to the customer's home state.

Education Details is the page `educationLevels` was built for. Q19 "Highest Educational
Qualification", Q20 "Details of Qualifying Educational Qualification" and Q20.1 "EQ Status" are
portal choices the operator answers. Q20.2–20.6 are generic boxes about whichever qualification
Q20 names. The side panel shows the level it used and lets the operator change it
(docs/EXTENSION.md §6f).

Document requirements:

| Key         | Label                                                       | Preset          | Notes                                                                                             |
| ----------- | ----------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------- |
| `photo`     | Applicant photograph (20–50 KB JPEG, name and date stamped) | `ssc.photo`     | webcam step at OTR or upload; rejected without name + capture date, or if older than three months |
| `signature` | Signature (10–20 KB JPEG, 6.0 × 2.0 cm at 300 DPI)          | `ssc.signature` | black or blue ink on white, 709 × 237 px; rejected at any other size, blurred, or in capitals      |

Both presets exist in `packages/document-tools/src/presets.ts`.

What the adapter deliberately does **not** fill (from its `knownIssues`):

| Field                                         | Why                                                                                                       |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Identification marks                          | No equivalent in the customer field registry. Adding one is a product decision under docs/SECURITY.md §4. |
| State/ UT of Board/ University                | No registry field. Proposing the home state would be a confident wrong answer.                            |
| Highest / Qualifying qualification, EQ status | Portal choices, not customer data.                                                                        |
| Marital status                                | SSC's "Unmarried / Married" does not match the registry's `single / married …` options.                   |
| Disability, ex-servicemen questions           | No yes/no registry fields for them.                                                                       |
| Full Aadhaar                                  | Only the last-4 control SSC's OTR shows is mapped.                                                        |
| CAPTCHA, OTP step                             | Never touched (§5).                                                                                       |

Asserted by the `ssc-portal adapter` block in `adapters.test.ts` (schema, URL match incl.
subdomain and look-alike, parent-name separation, state → district order, preset codes, last-4
only, review on every high-risk field), and by `ssc-portal.test.ts`. That file runs the real mapper
over the Education Details labels from the bug report and over the personal and address blocks.
The registry checks in `adapter-registry.test.ts` also apply. **Not yet smoke-tested on the live
portal.** A `portal_adapters` row for `ssc-portal` still beats this file (§6), so a database seeded
with 1.1.0 keeps the old mapping until `npm run db:seed:adapters` is run again.

## 6c. Operator teaching and contributions (§14.3 priorities 2 and 6)

How adapters grow past the two hand-written ones without anybody guessing label patterns for a
portal they cannot see. Code: `contributions.ts`, `portal-targets.ts`; route
`POST /api/forms/org-mappings`; table `mapping_contributions` (migration 0051); review at
`/admin/forms/contributions`.

1. **Teach.** In the side panel, a box nothing recognised is listed under **Not recognised**
   (safety classes, file, password, hidden, disabled and read-only boxes are excluded). A box the
   dictionary, history or an override got wrong has **Wrong field?** on its row. Adapter rows do not:
   the adapter outranks an override, so a correction there would never take effect. The operator
   picks a registry field. The worker sends the box's metadata from the tab's detection, never a value.
2. **Override.** The route re-runs the safety classifier (`unteachableReason`), checks the key is in
   the registry, and upserts `org_field_mappings` with the dictionary's transform for that field
   (none on a native date box). The panel re-maps at once, so the box fills on this visit.
3. **Share** (ticked by default). `buildMappingContribution` keeps the portal side only: label,
   aria-label, placeholder and section heading through `sanitiseContributionText` (text containing an
   email or a PAN-shaped token is dropped whole; runs of 4+ digits become `#`), `name`/`id` only when
   developer-named (`ctrl_12`, `mat-input-3` and long-number ids are dropped), and the path with
   id-like segments as `*`. `nearbyText` is never stored. One row per centre per box; a changed
   answer goes back to `pending`.
4. **Review.** Groups are keyed by origin + first match text + customer field and show the number of
   distinct centres, never their names. A box centres disagree on shows the other answers as a conflict.
5. **Approve.** `mergeContributionIntoAdapter` adds one field to the adapter the page would use today
   (global row, else the built-in, which is inserted whole so its hand-written fields survive, else a
   new `crowd-<host>` adapter in `testing`). Approved fields are always `labelMatch: 'exact'` (adapters.ts;
   a contributed "Name" must not claim "Father's Name"), always `reviewRequired`, keyed `crowd_*` so they
   never token-match a portal's `name`, and tagged `origin: 'contribution'`. A hand-written field that
   already claims the box wins, and approval is refused. The patch version is bumped.

`PORTAL_TARGETS` lists the next portals to cover (NTA, RRB, IBPS, UPSC, Sarathi, Vahan, PAN via
Protean and UTIITSL, Passport Seva, EPFO, PM-JAY, NSP, and the UP, MP, Rajasthan, Maharashtra and
Jharkhand e-District portals). The admin page shows adapter coverage and contribution counts per
target. Hosts other than SSC and RTPS are `hostsVerified: false`: they were written from public
knowledge, not from a live session.

## 6d. AI-assisted mapping (§14.3 priority 5)

Code: `ai-mapping.ts` (pure: candidates, request, prompt, parser), `mapper.ts` step 5,
`apps/web/lib/forms/ai-mapping.ts` (vendor call, time budget, cache), `POST /api/forms/map`.

- **When.** After steps 1–4, only for boxes left `no_mapping` that are visible, editable and pass
  `unteachableReason` (no CAPTCHA, OTP, payment, submit, file, password or hidden box). At most 40
  per request. The mapper then runs again with the answers.
- **What is sent.** Per box: tag, input type, label, aria-label, placeholder, section heading,
  nearby text (160 chars), developer-named `name`/`id`, option *labels* (25), required, maxLength.
  Every text goes through `sanitiseContributionText` (§6c). Also the portal host and the path with
  id-like segments as `*`. Never a customer value, option values, the query string or the field
  signature (the reply refers to `f1`, `f2` …, mapped back on the server).
- **What is trusted.** `parseAiMappingResponse` keeps only registry keys and refs that were asked
  about. Answers under 0.5 are dropped; the rest are capped at 0.85, below the high band. With
  `source === 'ai'` also forcing review, an AI mapping is never filled without the operator's tick.
  The safety classifier still runs before step 5, so a model answer can never reach a CAPTCHA/OTP box.
- **Vendor.** The shared AI setup used for document reading (`platform_ai_settings`, then a
  centre's earlier row, then the environment), through `AiVisionOcrProvider.completeText`. The
  organization's document prompt is not used. On by default like AI document reading (rule 10);
  `AI_FIELD_MAPPING=off` is a deployment kill switch. The panel says "Suggested by AI" and names no vendor.
- **Budget.** 8 s. Any failure (no key, timeout, garbled reply, cache outage) returns the proposal
  without AI rows; it is never an error for the operator.
- **Cache.** `ai_field_mapping_cache` (migration 0052, service-role only, no policies) stores one
  answer per sha256 of prompt version + host + box description, shared by every centre, for 30
  days. "No match" is cached too. Only boxes the model actually answered are written, and the cache
  is read even when no vendor key is configured.
- **Correcting it.** AI rows have **Wrong field?** (§6c), which saves an override (priority 2, so it
  wins next time) and can be shared for review like any other taught mapping.
- **Audit.** `fill_session.started` metadata carries counts only: asked, cached, suggested, status.

## 6e. Bihar launch coverage (generic path)

Bihar is the launch state. Only RTPS (`bihar-rtps-serviceonline`) has an adapter; every other
popular Bihar form runs on the generic path (dictionary → teaching → AI), so that path carries
the Bihar vocabulary. Adapters are still written only from live labels (§6c); nothing here
guesses a portal's markup. Fixtures: `bihar-forms.test.ts`.

- **Coverage list.** `PORTAL_TARGETS` lists the Bihar portals CSC operators file most —
  BPSC, BSSC, CSBC, BPSSC, BCECE Board, BSEB, OFSS, Post-Matric Scholarship, Medhasoft / e-Kalyan,
  7 Nishchay (Student Credit Card, Swayam Sahayata Bhatta, KYP), SSPMIS pensions, ration card
  (RCMS), DBT Agriculture, Udyami, BOCW, Bihar Bhumi — plus PM-Kisan, e-Shram and CRS. Hosts
  other than RTPS are unverified, and a test keeps them so.
- **Dictionary.** Bihar wording: लाभुक / आवेदिका / प्रार्थी (applicant), पिता/पति, कोटि (category),
  प्रखण्ड, टोला, गांव, जिले, थाना, जन्मतिथि, मो. नं., खाताधारी. New entries for ration card,
  driving licence, passport, bank account holder, guardian relation and age. Guards: a Bihar
  Board **roll code** never takes the roll number, a **monthly** income box never takes the annual
  income, an **Aadhaar-linked mobile** box is not the Aadhaar number, "passport size photo" is not
  a passport number, head-of-family (मुखिया) and account-holder boxes never take the applicant's
  name, and Hindi place and institution words ("गांव का नाम") are not a person's name.
- **Permanent address.** Each current-address entry without a hand-written permanent twin gets
  one derived (`withPermanentAddress`): "permanent" / स्थायी / स्थाई plus the same synonyms, and
  current entries reject those words. A bare box under a "Permanent Address" / स्थायी पता heading
  is moved to the permanent block by the mapper (`placeAddressByHeading`), capped at 0.89 so it is
  reviewed; a box whose own text says present, or a heading naming both blocks, stays current.
- **Ties.** Equal dictionary scores are ordered by the longer matched synonym ("ग्राम/मोहल्ला" is
  the village compound, not the street word), and the winner is still demoted into review.
- **Option lists** (`choice-aliases.ts`, `places-bihar.ts`). Hindi category (सामान्य, अनारक्षित,
  अनुसूचित जाति…), marital status, religion, relation, बिहार, and all 38 districts with their
  common spellings; "Saran (Chapra)" style bracketed captions are split. **OBC is never matched to
  Bihar's BC or EBC** — the profile cannot say which, so that box is left for the operator.

Known gap: the profile's category has no BC / EBC value (DB check constraint, migration 0003),
so Bihar state-form category boxes are always picked by hand. Adding it is a schema and
scheme-eligibility change, not done here.

## 7. Transforms

Named, pure, unit-tested functions in `packages/form-engine/src/transforms.ts`:

| Group        | Transforms                                                                                                                   |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| dates        | `date.ddmmyyyy` (03/04/1990) · `date.ddmmyyyy_dash` · `date.yyyymmdd` · `date.iso` · `date.day` · `date.month` · `date.year` |
| text         | `text.upper` · `text.lower` · `text.titlecase` (never applied to a name by default) · `text.nospace`                         |
| identifiers  | `mobile.10digit` · `mobile.e164` (+91…) · `pin.6digit` · `aadhaar.last4`                                                     |
| enumerations | `gender.full` · `gender.mf` · `category.code` · `category.full`                                                              |
| numbers      | `number.plain` (strips `,`, spaces and `₹`: "1,20,000" → "120000")                                                           |

That is the whole `TRANSFORMS` map. The earlier list named a `name.initials` that does not exist,
and missed seven that do.

Transforms never invent data. If input is missing, the transform returns `null` and the field is
skipped rather than filled with a guess. An unknown transform name also returns `null` (skip, not
raw value), and `adapter-registry.test.ts` fails any built-in adapter that names one.

## 7a. Script (Hindi vs English)

A profile can hold a name in Devanagari while the portal only takes English (SSC OTR), or the
reverse. `packages/form-engine/src/script.ts` decides what a text box wants, strongest first:

1. the adapter field's `script` (`latin` | `devanagari`);
2. the label, aria-label, placeholder or help text ("in English", "(English)", "capital letters",
   "in Hindi", "हिंदी") — a label offering both says nothing;
3. the field's own `pattern`, when it rejects the Devanagari value;
4. _inferred_: the box and its section are labelled in English alone.

Names are stored in both scripts where the profile has them (`NAME_SCRIPT_PAIRS` in
`@assistigo/core`): `full_name` ↔ `full_name_hi`, `father_name` ↔ `father_name_hi`,
`mother_name` ↔ `mother_name_hi` (migration 0032). The unsuffixed field is the English spelling.
When the mapped one is empty the other stands in, so a profile saved before the split — Hindi in
`father_name` — still fills a Hindi box. Extraction files a parent's name under the key its script
says (`keyForScript` in packages/ai); the applicant's `full_name` is never re-keyed, because a
profile cannot be created without it.

On a mismatch the mapper uses the other rendering of the same fact when the profile has one. Otherwise an explicit rule (1–3) gives `skipReason:
'script_mismatch'` with `expectedScript`: the side panel lists the row unticked with the saved value
as a placeholder, and `buildFillInstructions` fills it only from what the operator typed, in the
expected script. An inferred rule (4) only forces review. Nothing is transliterated: a guessed
spelling that differs from the certificate is a confident wrong answer.

## 8. Dependent dropdowns

State → district → sub-division → block chains are filled sequentially: set the parent, dispatch `change`, wait
for the child's option list to change (bounded wait, ~1.5 s), then match the child. If the child
never populates, the field is marked `skipped` with reason `dependent_not_ready` — never forced.

## 9. Fill execution rules

- Set value via the native property setter, then dispatch `input` and `change` with `bubbles:true`
  so React/Angular/Vue controlled inputs update.
- Never dispatch `submit`, never click a submit control, never press Enter in a form.
- Never touch a field that is disabled, readonly, hidden, or already filled — unless the operator
  explicitly chose "overwrite".
- Radio/checkbox: match by option value, then option label, then normalized label; otherwise skip.
- File inputs: never carry a mapped value — `isSupportedInputType('file')` is false, so the
  mapper skips every one of them with `unsupported_type`. Not a browser limit (Chromium does let
  a content script assign `input.files` from a `DataTransfer`) but a product rule: which document
  belongs in which upload slot is the operator's judgement. The side panel pre-ticks only an
  unambiguous match (`pickAutoMatches`, docs/EXTENSION.md §6e), and leaves every other box for an
  explicit tick. Files travel a separate path, `attachFiles` rather than `applyFill`
  (spec §7.4.5, docs/EXTENSION.md §6a).
- Every field produces a result row: `filled | skipped | edited | failed` plus a reason.

### 9a. Field types the executor writes to

Native controls (`text`, `email`, `tel`, `number`, `search`, `url`, `date`, `datetime-local`,
`month`, `week`, `time`, `color`, `range`, `textarea`, `checkbox`, `radio`, `<select>`,
`<select multiple>`), `[contenteditable]` rich text, and the ARIA roles a component library uses
when it rebuilds a control out of divs (`combobox`, `listbox`, `select`, `checkbox`, `radio`,
`switch`, `slider`, `spinbutton`, `textbox`). `password`, `file` and every submit-shaped control
stay out, as do CAPTCHA, OTP and payment fields regardless of type (§5 above). `applyFill`
re-checks the password rule on the live element too. A saved portal login (spec §19.7a) is typed
by the extension's separate login filler (docs/EXTENSION.md §5a), never through a mapping.

Three rules follow from writing to widgets rather than plain text boxes:

- **The value is formatted to what the control accepts, or the fill is refused.** A date, time,
  month, week or colour is normalised first (`15/08/1995` → `1995-08-15`, `5:30 PM` → `17:30`,
  `abcdef` → `#abcdef`) and a slider is clamped to its bounds. These types replace a value they
  reject instead of clearing it, so a filled-looking field is not evidence of a successful write —
  they are verified by exact comparison and reported `failed` otherwise.
- **A browser default is not an operator's value.** A slider reports its midpoint and a colour
  swatch reports `#000000` untouched, so for those two the detector asks whether the _page_ set a
  value rather than what the widget currently reads. Otherwise every slider and colour picker
  would be permanently `already_filled`.
- **A click target that was not vetted is not clicked.** Filling a custom dropdown or an ARIA
  radio group means clicking an element the mapper never classified. Those are checked against
  `isSubmitControl` on structure alone — a `<button>` with no `type` submits its form, so it is
  refused; naming and label text are deliberately ignored, because an option legitimately reads
  "I confirm the above". A custom dropdown with no matching option reports `skipped/no_value`
  rather than claiming success.

## 10. Unsupported forms and reports (§9.6)

Generic mapping still runs. Anything below the low threshold requires confirmation. The operator
can file a form report containing URL origin + path, anonymised field metadata, adapter id if any,
browser/extension version, and a free-text note. **No customer values are included by default**,
and a screenshot is attached only if the operator explicitly opts in for that report.

As built, `POST /api/form-reports` stores origin, path, title and note only. The extension sent
`{ page, fields, … }` until 2026-11-27, which failed the route's schema, so no extension report had
ever arrived. Field metadata is not sent until the route stores it. A single unrecognised box is
better taught (§6c) than reported.
