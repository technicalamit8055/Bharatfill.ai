# Bharatfill Citizen App — Product & Technical Specification

> **Working Title:** BharatDoc / Bharatfill Vault  
> **Positioning:** India's smart personal document scanner and digital vault that connects directly with local Cyber Cafes & CSCs for instant, error-free form filling.  
> **Tagline:** *Aapka Personal Document Scanner & Sarkari Form Vault.*

---

## 1. Executive Summary & Vision

### 1.1 The Core Problem
Every day, millions of Indian citizens visit Jan Seva Kendras, CSCs, and Cyber Cafes to apply for government jobs, scholarships, driver's licenses, and welfare schemes. Today, this process relies on a broken, painful workflow:
1. **The WhatsApp Bottleneck:** The operator asks the citizen: *"Bhaiya WhatsApp pe documents bhejo."*
2. **Poor Image Quality:** Citizens send crooked, tilted photos taken under yellow bulbs, with fingers covering Aadhaar numbers or folded marksheets casting heavy shadows.
3. **Wasted Time & High Rejections:** Operators spend 10–20 minutes per customer in MS Paint or Photoshop cropping, deskewing, and resizing images to strict portal limits (e.g., `< 50 KB JPG` or `200 DPI PDF`). Misread or blurry uploads lead to rejected applications.
4. **Severe Privacy Leaks:** Citizens' Aadhaar cards, caste certificates, and marksheets stay permanently saved in cyber cafe operators' personal WhatsApp galleries and public desktop download folders.

### 1.2 The Solution
The **Bharatfill Citizen App** creates a powerful two-sided ecosystem:
* **For Citizens:** A free, clean, ad-free mobile document scanner (rivaling **vFlat Scan**) and an organized personal digital vault for all official documents.
* **For Cyber Cafe / CSC Operators:** When a customer arrives (or calls), the operator types the customer’s **10-digit mobile number** into the **Bharatfill Chrome Extension**. The customer's pristine, pre-scanned, pre-cropped documents and verified details appear immediately in the vault, ready to autofill and attach to government portals in seconds.

```text
┌─────────────────────────────────────────────────────────────┐
│                 CITIZEN (Mobile App)                        │
│  - vFlat-quality AI Scanner (Auto-crop, flat, magic color)  │
│  - Organized Indian Document Vault (Identity, Education)    │
│  - Linked to citizen's Mobile Number                        │
└──────────────────────────────┬──────────────────────────────┘
                               │
                               ▼ (Direct Cloud Sync via Mobile Number)
┌─────────────────────────────────────────────────────────────┐
│        CSC / CYBER CAFE OPERATOR (Desktop & Extension)      │
│  - Operator searches citizen's Phone Number                 │
│  - Customer profile loads with verified documents           │
│  - Bharatfill Extension injects docs straight into portals  │
│  - Zero WhatsApp mess; Zero local desktop clutter           │
└─────────────────────────────────────────────────────────────┘
```

---

## 2. Value Proposition & Growth Flywheel

### 2.1 The Two-Sided Network Advantage
| For the Citizen | For the CSC / Cyber Cafe Operator |
| :--- | :--- |
| **Pristine Document Scans:** No more rejected government forms due to blurry or dark photos. | **15 Minutes Saved per Form:** No manual cropping, deskewing, or WhatsApp downloading. |
| **Personal Digital Locker:** Always carry Aadhaar, 10th marksheet, caste certificate, photo & signature in one secure vault. | **Higher Throughput & Revenue:** Serve 25–30 customers a day instead of 10–12 during peak exam seasons. |
| **Privacy & Security:** Complete control over who accesses documents; no permanent copies left in cafe WhatsApp chats. | **Clean Business Compliance:** No citizen PII cluttering operator phones or public cyber cafe desktop drives. |
| **Remote Form Filling:** Citizen can sit at home, scan documents, call the cafe, and get their form filled without standing in line. | **Customer Loyalty:** Citizens return to Bharatfill-enabled cafes because their profile is already ready. |

### 2.2 The Zero-CAC Distribution Flywheel
* **Every Cyber Cafe Operator is a Marketing Agent:** Operators will display a Bharatfill table-top banner or counter poster with a QR code:  
  *"Apne documents Bharatfill App mein scan karein — Form 2 minute mein bharega!"*
* **Organic Word-of-Mouth:** Because the app functions as a world-class scanner (like vFlat), users keep and use it for everyday scanning needs even when they are not filling government forms.

---

## 3. Core Product Features

### Feature 1: The vFlat-Grade Scanner Engine

The camera module transforms casual phone snapshots into professional laser-scanned copies.

```text
Camera Capture → Edge Detection → 4-Point Warp → Dewarping → Finger Removal → Magic Color
```

1. **Auto-Boundary Detection & Real-Time Shutter:**
   * Automatically detects document borders against any background (table, bedsheet, floor).
   * Visual corner quad overlay with automatic capture as soon as the camera is steady.
   * Manual fine-tune handles with a zoom loupe for millimeter-level corner adjustments.
2. **3D Surface Dewarping & Page Flattening:**
   * Straightens curved book pages, folded certificates, and crumpled paper using neural mesh unwarping (via Google ML Kit / UVDoc).
3. **Finger / Thumb Erasing:**
   * When a user holds a document with their thumb at the edge, the app identifies the skin occlusion, masks the finger, and synthesizes the background paper texture without touching inner text.
4. **"Magic Color" & Background Whitening:**
   * Multi-scale illumination division that eliminates shadows and dingy yellow paper tints.
   * Whitens background to `#FFFFFF` while preserving colored government seals, red stamps, blue ballpoint signatures, and passport photos.
5. **Dedicated Application Asset Presets:**
   * **Passport Photo Mode:** Captures portrait, automatically cleans/replaces background to solid white/light blue, crops to standard Indian 3.5 × 4.5 cm (300 DPI).
   * **Signature Mode:** Isolates black/blue ink on white paper, removes paper shadow, outputs transparent or pure white background.
   * **ID Card Mode:** Dual-shot capture (Front + Back) merged into a single printable A4 or ID card layout.
   * **Multi-Page Booklets:** Merges semester marksheets or multi-page circulars into a single optimized PDF.

---

### Feature 2: Structured Indian Document Vault

Instead of an unorganized photo album, the vault is organized strictly around the categories demanded by Indian recruitment, welfare, and identity portals:

```text
📁 Bharatfill Vault
├── 🪪 1. Identity & Citizenship
│   ├── Aadhaar Card (Front / Back / Full e-Aadhaar)
│   ├── PAN Card
│   ├── Voter ID (EPIC)
│   ├── Driving License
│   └── Passport
├── 🎓 2. Education & Academic
│   ├── 10th (Secondary) Marksheet & Certificate
│   ├── 12th (Senior Secondary) Marksheet & Certificate
│   ├── Graduation / Diploma Degree & Marksheets (Sem 1–8)
│   └── Migration / Transfer Certificate
├── 📜 3. Certificates & Reservations
│   ├── Category / Caste Certificate (SC / ST / OBC-NCL / EWS)
│   ├── Domicile / Resident Certificate (Niwas Praman Patra)
│   ├── Income Certificate (Aay Praman Patra)
│   └── Disability Certificate (UDID) / Ex-Serviceman Docs
└── 📸 4. Ready-to-Fill Form Assets
    ├── Recent Passport Photograph (White background, < 50 KB)
    └── Official Signature (< 20 KB)
```

#### Vault Capabilities:
* **Automatic Field Extraction:** Once scanned, on-device OCR extracts key fields (`name`, `dob`, `roll_number`, `father_name`, `issue_date`) into the customer profile.
* **Offline-First:** Vault documents are cached securely on the device with local SQLite / WatermelonDB.
* **App Lock:** Protected by Biometrics (Fingerprint / Face Unlock / 4-digit PIN).

---

### Feature 3: Seamless Operator Connection (No QR Friction)

#### The Friction-Free Flow:
1. **Citizen Registration:** Citizen registers on the app using their **10-Digit Mobile Number** + SMS OTP.
2. **Automatic Cloud Sync:** Scanned documents and extracted profile details are securely synced to the Bharatfill cloud database (Supabase).
3. **Operator Search in Cafe:**
   * Citizen walks in: *"Bhaiya mera SSC CGL ka form bhardo, number hai 98XXXXXXXX."*
   * Operator opens the **Bharatfill Chrome Extension** or **Dashboard**, enters the 10-digit number.
   * The customer profile opens immediately with all uploaded documents.
4. **Portal Injection:**
   * Operator opens the SSC portal.
   * The Bharatfill side-panel displays: *"Detected required files: Photo (20–50 KB), Signature (10–20 KB), 10th Marksheet (< 200 KB PDF)"*.
   * Operator clicks **"Autofill & Attach"** — Bharatfill automatically selects the pre-sized assets from the vault and attaches them directly into the government portal file inputs.

---

### Feature 4: Privacy & Consent Architecture (DPDP Act 2023 Compliant)

To keep citizens safe and build long-term trust, the app includes robust consent mechanisms:

1. **Instant Activity Alerts:**
   * Whenever an operator accesses the citizen's vault, the citizen receives a push notification:
     > *"Sharma Cyber Cafe accessed your 10th Marksheet and Photo for SSC CGL form filling."*
2. **Access Control Settings (Citizen's Choice):**
   * **Mode A — Open with Authorized Centers (Fastest):** Operators in the Bharatfill verified network can view documents linked to the phone number.
   * **Mode B — Approval Required (Highest Security):** When an operator searches the phone number, the citizen receives a 1-tap notification: *"Allow Sharma Cyber Cafe to access your documents for 30 minutes? [Approve / Deny]"*.
   * **Mode C — 4-Digit Vault PIN:** Citizen tells the operator a 4-digit temporary PIN shown in their app to unlock access.
3. **Zero Local Desktop Residuals:**
   * The Bharatfill Extension injects file buffers directly into web portal inputs via Blob URLs.
   * Documents are **not** downloaded to the cyber cafe's public Windows desktop hard drive.

---

## 4. Technical Architecture

```text
┌─────────────────────────────────────────────────────────────┐
│                    MOBILE CLIENT (React Native)              │
│                                                             │
│   UI Layer: React Native (Expo) + NativeWind (Tailwind)    │
│   Native Modules: Google Play Services ML Kit Doc Scanner   │
│   Local DB: SQLite / WatermelonDB (Offline Cache)           │
│   Local Security: SecureStore (AES-256 Keys + Biometrics)   │
└──────────────────────────────┬──────────────────────────────┘
                               │ HTTPS / TLS 1.3
                               ▼
┌─────────────────────────────────────────────────────────────┐
│                   BACKEND (Supabase Platform)               │
│                                                             │
│   Auth: Supabase Phone SMS OTP Provider                     │
│   Database: PostgreSQL (Indian Customer Profile Schema)     │
│   Storage: Supabase Private S3 Buckets (Encrypted at Rest)   │
│   Security: Row Level Security (RLS) + Access Token Guards  │
│   Realtime: Event notifications for access requests         │
└──────────────────────────────┬──────────────────────────────┘
                               │ HTTPS / WebSockets
                               ▼
┌─────────────────────────────────────────────────────────────┐
│             OPERATOR CLIENT (Desktop & Extension)           │
│                                                             │
│   Web Dashboard: Next.js 15 (Current Repo: apps/web)        │
│   Browser Extension: Chrome Manifest V3 (apps/extension)    │
│   Shared Packages: @assistigo/core, @assistigo/database     │
└─────────────────────────────────────────────────────────────┘
```

### 4.1 Recommended Technology Stack
* **Mobile Framework:** **React Native with Expo**
  * *Why:* Can be added directly into this repository as `apps/mobile` in the existing Turborepo / npm workspaces setup. Directly imports shared TypeScript vocabularies (document types, Indian states) from `packages/core` (`@assistigo/core`); `packages/database` is not used by the app yet.
* **Scanning Engine:** **Google Play Services ML Kit Document Scanner API**
  * *Why:* Google's official document scanner running on-device. Zero APK size increase; real-time edge detection, auto-crop, shadow removal, and cleaning built by Google.
* **Secondary CV Engine (Dewarp & Finger Removal):** Native C++ / OpenCV bindings (`react-native-fast-opencv`) or MediaPipe Hands.
* **Backend:** Supabase PostgreSQL + Storage (reusing existing backend infrastructure).

---

## 5. Database Schema Extensions

To connect mobile citizens with operator accounts seamlessly, the Supabase schema is extended with:

### 5.1 `citizen_accounts`
Represents the authenticated citizen on the mobile app.
```sql
create table citizen_accounts (
  id uuid primary key default gen_random_uuid(),
  phone_number varchar(15) unique not null,
  full_name text not null,
  avatar_url text,
  vault_pin_hash text,
  access_mode text not null default 'notification_alert', -- 'open_trusted', 'notification_alert', 'pin_required'
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
```

### 5.2 `citizen_vault_documents`
Stores the pristine scanned documents uploaded by the citizen.
```sql
create table citizen_vault_documents (
  id uuid primary key default gen_random_uuid(),
  citizen_id uuid references citizen_accounts(id) on delete cascade not null,
  document_class varchar(50) not null, -- 'aadhaar_front', 'marksheet_10th', 'photo', 'signature', etc.
  category varchar(30) not null,       -- 'identity', 'academic', 'certificate', 'form_asset'
  file_path text not null,             -- Supabase Storage path
  mime_type varchar(50) not null,
  file_size_bytes bigint not null,
  dimensions jsonb,                    -- { width: 1200, height: 1600, dpi: 300 }
  extracted_fields jsonb,              -- { name: "Rahul Kumar", roll_no: "123456", dob: "2001-05-12" }
  is_verified boolean default false,
  created_at timestamptz default now()
);
```

### 5.3 `operator_access_logs`
Full audit trail for DPDP Act compliance whenever an operator accesses documents.
```sql
create table operator_access_logs (
  id uuid primary key default gen_random_uuid(),
  citizen_id uuid references citizen_accounts(id) not null,
  organization_id uuid references organizations(id) not null,
  operator_id uuid references auth.users(id) not null,
  document_ids uuid[] not null,
  portal_name text,                    -- e.g. "SSC CGL 2026", "UP Scholarship"
  accessed_at timestamptz default now()
);
```

---

## 6. Phased Implementation Roadmap

```text
┌────────────────────────┐      ┌────────────────────────┐      ┌────────────────────────┐
│   PHASE 1: SCAN & SAVE │ ───► │  PHASE 2: CLOUD BRIDGE │ ───► │  PHASE 3: SMART TOOLS  │
│   (Standalone Utility) │      │  (Ecosystem Sync)      │      │  (Portal Optimization) │
└────────────────────────┘      └────────────────────────┘      └────────────────────────┘
```

What is built so far, and where it differs from this plan: §8.

**Phase 2 and 3 are designed in `docs/VAULT_BRIDGE_DESIGN.md` (2026-11-11), which supersedes
§3 Feature 4 (access modes, alerts) and §5 (schema) of this document for the bridge.**

### Phase 1: Standalone Scanner & Vault MVP
* Scaffold `apps/mobile` using React Native (Expo).
* Integrate Google ML Kit Document Scanner for high-speed edge detection, auto-crop, and color enhancement.
* Implement the categorized Indian Document Vault with local biometric app lock.
* Multi-page PDF creation and basic export to WhatsApp / Files.

### Phase 2: Phone Authentication & Operator Bridge
* Add Supabase Phone OTP authentication.
* Sync vault documents and extracted key-values to cloud storage.
* Update Bharatfill Chrome Extension & Dashboard (`apps/extension` and `apps/web`) with **Customer Phone Number Search**.
* Allow operators to browse the customer’s cloud vault and attach files directly to government portal inputs.

### Phase 3: Portal Auto-Preparation & Consent Engine
* In-app push notifications for instant access alerts.
* Portal Presets in the mobile app: Export photo directly as "SSC Preset (20–50 KB, 3.5×4.5 cm)" or "UPSC Preset (100–300 KB)".
* Full Hindi + English bilingual localization.

---

## 7. Success Metrics

| Metric | Target (First 6 Months) |
| :--- | :--- |
| **Document Scan Quality Rating** | ≥ 98% accepted on government portals without manual operator edit |
| **Operator Time Saved per Application** | 12 minutes saved per walk-in customer |
| **Customer Retention in Vault** | ≥ 65% of citizens retain the app after initial form filling |
| **Ecosystem Adoption** | ≥ 70% of Bharatfill-partnered cyber cafes have customers walking in with pre-scanned Bharatfill app vaults |

---

## 8. Build status

As of 2026-11-22 (after commit `99daad7`, plus the account and app-lock work of that date). Code: `apps/mobile`; developer notes: `apps/mobile/README.md`.
Release builds show only what is real; development builds fill empty screens with the mockups'
sample content (`components/*/demo.ts(x)`), which is not listed as built below.

### Phase 1 — mostly built, on-device only
* **Built:** Expo app in `apps/mobile`. In-app scanner with live page outline, auto capture,
  manual shutter, torch, multi-page (24 pages) and gallery import; page crop with corner handles,
  quarter turns and a straighten dial; perspective flattening; Magic Color / Original / Grayscale /
  Black & White filters; retake, add and delete pages; a zoom loupe on the corner being dragged.
  A light page on a light, low-contrast desk gets a second, contrast-stretched detection pass.
* **Built (not yet checked on a phone):** on Android, an ordinary document scan opens Google's
  ML Kit Document Scanner (§4, full mode: neural page detection, flattening, shadow, stain and
  finger clean-up, gallery import, up to 24 pages) through a local native module
  (`apps/mobile/modules/platform-scanner`). Its pages join review already cropped and are not
  searched again; they start on the Original filter. Without Play services, on iOS, or if the
  scanner will not open, the in-app camera is used. ID cards and signatures use Google's scanner
  too. A passport photo uses the phone's camera app or gallery, never a page scanner.
* **Built (not yet checked on a phone):** curled-page flattening and finger removal for ordinary
  document pages (`apps/mobile/lib/scan/`; §3 items 2 and 3), on-device OpenCV and plain
  geometry rather than a neural mesh, with no new screen or setting. In-app camera and gallery
  photos: a page whose sides bow (an open book, a rolled certificate) is found by its curved
  edges, each edge is traced, and the page is flattened in 48 strips between them, its width
  measured round the curve with the phone's camera model, so the squeeze near a book's spine is
  undone too (`page-curves.ts`, `curl-strips.ts`). A page without traceable bowed edges —
  including Google's scanner's pages, which it crops but does not unbend — is straightened from
  its text lines; a slant is kept, and a page whose lines already run straight is left alone
  (`text-lines.ts`). Fingers and thumbs on the page's edge are painted out with the paper around
  them, for light to dark skin; a passport photo, red stamp or border printed on the page is
  left (`finger-mask.ts`). Which page gets which is `page-cleanup.ts`: not ID cards, passport
  photos, signatures or PDF pages. Measured on rendered test pages only; nothing is stored or
  sent.
* **Built (not yet checked on a phone):** document checklist (`apps/mobile/lib/checklist`). Home
  shows the everyday documents (Aadhaar, photo, signature, 10th marksheet, PAN) ticked against
  the vault; `/checklist` adds education, state certificates and voter ID; `/form-checklist`
  shows what one catalogue form usually asks for. A row opens the right scanner or Upload with
  the type already chosen, and saving returns to the list. A document past its expiry date does
  not count. Worked out on the phone; nothing is stored or sent. Bank passbook, ration card, EWS,
  disability and birth certificates have no document type yet, so they read "Check this
  yourself". State-wise differences are not built. ID Card, Photo and Signature are no longer
  Home tiles.
* **Built (not yet checked on a phone):** Upload from phone, without opening the camera —
  Home's Upload tile, and Vault's More menu and empty state (`apps/mobile/app/import.tsx`).
  Photos come from the phone's photo picker; PDF, JPG and PNG files from the system file picker
  (Downloads, WhatsApp documents, Drive). Each PDF page is drawn as an image on the phone by
  Android's own PDF renderer (local module `apps/mobile/modules/pdf-pages`; no library, nothing
  sent). A password-locked PDF (e-Aadhaar) asks for its password, used only to open the file and
  never stored or logged; Android 15, or Android 12–14 with the April 2024 system update, can
  open them — older phones are told to add screenshots instead. Pages then go through review
  (crop, filters, Replace) and Save Document like a scan, and are filed as imported. iOS gets
  photos and image files only.
* **Built:** a photo quality check after each shot or import — blurred, too dark, or glare on a
  laminated card — shown on review with Retake or Keep. On the phone, nothing logged.
* **Built:** the §3 Feature 1.5 presets, opened by Home's ID Card / Photo / Signature shortcuts:
  ID card front then back, laid out on one A4 page at true ID-1 size at 300 dpi; passport photo
  cut to 35 × 45 mm (413 × 531 px at 300 dpi) with a gentle brightness correction only; signature
  cleaned and cropped tight to its ink.
* **Built (not yet checked on a phone):** studio passport photo. On Android with Google Play
  services, Google's on-device face finder and person mask (ML Kit, local module
  `apps/mobile/modules/on-device-vision`; models downloaded by Play services) frame the photo
  around the face and replace the background with plain White (default) or Light blue, offered
  as the photo's looks on review beside the photo as taken; saved as a JPEG within 50 KB
  (`lib/scan/studio-photo.ts`). Without them, or with no face found, the background is left as
  photographed and review says so.
* **Built (not yet checked on a phone):** on-device OCR and auto-filing (`apps/mobile/lib/ocr`).
  Save Document reads the pages on the phone (English and Devanagari), recognises the document
  with the operator dashboard's classifier, fills in its type, name and folder unless the
  citizen picked one, and shows the name, date of birth, roll / registration number and other
  details it read. Vault search also finds documents by the text printed on them; documents
  saved earlier are read in the background. The text and details stay on the phone, encrypted,
  and are never synced; Aadhaar-like numbers are masked to their last four digits, and identity
  numbers are not kept as details. They are shown, not yet written into the profile.
* **Built:** Home reads the vault (counts per category, recent documents). The first run and the
  chosen language are remembered on the phone (no personal data), so later launches skip
  onboarding.
* **Built:** categorised vault (the four §3 Feature 2 sections, mapped onto `@assistigo/core`
  `DocumentType`), with name, type, folder, tags, star, search, sort, rename, move and delete.
  Pages and index are AES-256-GCM encrypted on the phone; the key is in the platform keystore.
* **Built:** multi-page PDF and single-image export through the system share sheet, a folder the
  citizen picks, or the print dialog.
* **Built (not yet checked on a phone):** app lock — the phone's fingerprint / face / screen
  lock, or a 4-digit app PIN for phones without one (salted hash in the keystore, separate from
  the Vault PIN). Locks on cold start and after a minute in the background; wrong PINs make the
  citizen wait (30 s doubling to an hour) but never erase anything. Set from registration step 3
  (offline builds) or Profile → Security.
* **Built (not yet checked on a phone):** family profiles, "Ek Phone, Poora Parivar"
  (`docs/RD_DAILY_STANDARD_BLUEPRINT.md` §3.1; `apps/mobile/lib/family`). Up to 8 members
  (relation such as Papa / Mummy / Sister, optional name) kept in the encrypted vault index; each
  document has an optional owner. A switcher (You · Papa · Mummy · + Add) on Home and the Vault
  tab picks whose documents, counts and checklists show; a red dot marks a person with a
  document expired or expiring within 30 days. Save Document files a scan under the person on
  show, with "Whose document" to change it; Document Details → Move to family member moves it
  later. Profile → Family members adds, renames, changes the relation, removes (deleting that
  member's documents after saying how many), and shows each person's document count and
  expired / expiring-soon count. Expiry reminders say whose document it is by relation only
  ("Papa's document expires on …"), never a name or document. The switcher starts on the
  citizen at every cold start. **A family member's documents stay on this phone only**: never
  uploaded, never visible to centres; moving a synced document to a member deletes its cloud
  copy. Sharing family documents with centres or backing them up needs a product-owner and
  legal decision first (see Deviations).
* **Built (not yet checked on a phone):** everyday papers and smart reminders, product owner
  2026-11-26 (`apps/mobile/lib/vault/everyday.ts`). Save Document's type list also offers
  Electricity Bill, Gas Bill, Vehicle RC, Vehicle Insurance, PUC Certificate, School Fee
  Receipt, Land Record (Khatauni / Jamabandi), Medical Prescription and Warranty Card. Each is
  stored as an "Other" document with an `everydayKind` kept only in the encrypted on-phone index,
  so the `VAULT_BRIDGE_DESIGN.md` §15 rule keeps it **only on this phone**: never uploaded, never
  read by the AI reader, never seen by a centre. The citizen can still share one on purpose with
  the Save screen switch (a Khatauni for a PM-Kisan form), as with any "Other" document; the kind
  itself is never synced. The Vault tab has an "Everyday" filter. Reminders are timed per kind:
  bills 3 days before the due date, PUC 7 days, RC 60 days, insurance and certificates 30 days,
  a prescription's follow-up 1 day, falling back to a later lead once one has passed. Insurance,
  PUC and warranty cards start the date picker on a suggested validity (12 / 6 / 12 months) that
  the citizen checks against the paper. A shorter guess only reminds early. Home shows "Coming
  up": up to three dates inside their window ("PUC Certificate · Expires in 7 days"), or recently
  passed (expired papers for 30 days, due dates for 3), with "Renew now" (certificates, RC,
  insurance) or "Pay now" (bills) opening the nearby-centre finder. The lock-screen notification
  still names no document: "A document in your vault expires in 7 days, on …" or "A due date
  saved in your vault is in 3 days, on …". Open: one notification per document (iOS caps an app
  at 64 pending); a reminder date cannot yet be changed after saving.

* **Built (product owner request, 2026-11-26; not yet run on a phone with a real e-Aadhaar):**
  DigiLocker / e-Aadhaar import and official QR verification. A layer on top of DigiLocker, not a
  replacement (`MASTER_BUILD_SPEC` §4 non-goal stands): Upload → "DigiLocker or e-Aadhaar PDF"
  picks a downloaded PDF (with a link to DigiLocker to download one first). A locked e-Aadhaar asks
  only for the year of birth; the four name letters of UIDAI's rule are filled in from the
  account name and editable, at most two readings are tried, and nothing typed is stored. Save
  Document then checks the pages' QR code on the phone (`@assistigo/document-tools/qr`):
  an Aadhaar Secure QR is verified against UIDAI's published public keys (all seven certificates
  on uidai.gov.in/en/data-and-download, embedded with their SHA-256 fingerprints; "not
  confirmed", never "fake", when no key matches); the pre-2019 XML QR is shown as unsigned; an
  e-District / DigiLocker certificate's link is shown as official only for `*.gov.in` /
  `*.nic.in` and opened on tap; a PAN QR is pointed to the Income Tax Department's reader.
  The check runs by itself for PDFs, ID-card scans and Aadhaar / PAN / certificate types, and on
  "Check QR code" otherwise; Document Details can check a saved document. Only a summary is kept
  in the encrypted index (`qrCheck`: result, time, link host) — never the code's name, address,
  number or full link — and it is never synced. Operators get the same check in their own
  browser on a walk-in file's preview (Dashboard → document drop → Preview → Check QR code), so
  the dashboard never trusts the phone's claim. The Secure QR byte layout follows UIDAI's
  reference readers (UIDAI's specification PDF is no longer online): to confirm on a real
  e-Aadhaar before release.

* **Built (product owner request, 2026-12-03; not yet checked on a phone):** "Share →
  Bharatfill" (Android). PDFs, JPEGs and PNGs shared from WhatsApp, Gmail, Files or the gallery
  open Upload with those files (`modules/share-intake`, `lib/scan/share-intake.ts`,
  `lib/scan/use-share-intake.ts`); they then go through the same steps as picked files (password
  PDFs, e-Aadhaar, page limit, one report at the end). The native side takes only another app's
  `content://` files — never a `file://` path or this app's own provider, so a share cannot pass
  off the vault's private files — copies at most 24 files of up to 25 MB each into the cache
  under random names, and forgets the share once taken. Nothing happens before onboarding ends
  or while the app is locked; a scan in progress is kept unless the citizen chooses to discard
  it. The share filters reach MainActivity through the module's manifest (manifest merger), so
  `expo prebuild` cannot drop them.
* **Built (product owner request, 2026-12-03; not yet checked on a phone):** Safe Share
  (Android), Document Details → More (`app/safe-share.tsx`, `lib/vault/safe-share.ts`,
  `lib/vault/safe-share-render.ts`). Shares a copy stamped diagonally with what it is for ("Only
  for SIM card · 03-12-2026": SIM card, bank KYC, rent agreement, job application, hotel check-in,
  school admission, or the citizen's own words, up to 40 characters) and a "Shared safely with
  Bharatfill" band under each page. Where the phone's text reader finds an Aadhaar number or
  16-digit VID, a switch (on by default) covers all but its last four digits, as UIDAI's masked
  Aadhaar does; the cover is placed from the reader's line box, so the screen always shows a
  preview and never claims a number was hidden when none was found. Each page is printed to a
  PDF and drawn straight back into a JPEG, so the stamp and cover are part of the picture and
  cannot be lifted off; one page shares as a JPEG, several as one PDF. On the phone only; the
  purpose and the found positions live in screen state, and the copy is deleted when the share
  sheet closes. Not covered: the pre-2019 XML QR on old Aadhaar prints, which holds the full
  number.

### Phase 2 — partly built, switched off by default
Designed in `docs/VAULT_BRIDGE_DESIGN.md`, which replaces §5's schema (migration 0038).
Everything below runs only in builds that set the three `EXPO_PUBLIC_*` cloud values; without
them the app is offline-only and nothing leaves the phone.
* **Built (not yet run against a live SMS sender):** phone OTP sign-in through Supabase Auth,
  sign-up (name + language + Vault PIN + consent), Vault PIN restore on a new phone.
* **Built (not yet run on a phone):** document sync — each document encrypted on the phone and
  uploaded; rename, move and delete follow; "Keep on this phone only" per document. The vault
  is bound to the one account it syncs with, so another person signing in on the same phone
  never receives the first person's documents.
* **Built:** Profile shows the signed-in name and number; Personal Information edits the name;
  Log out and Delete account each ask whether the documents on the phone are removed or kept
  (design D16).
* **Not built:** restore by old-phone approval or the 7-day hold; bringing synced documents back
  onto a restored phone; the sync sweep (needs the jobs scheduler); the app's share-code,
  in-app approval and access-history screens (the server routes for them are built — design
  §6). The operator dashboard's cross-centre lookup
  (roaming customers, `apps/web/app/(app)/customers/roaming-lookup.tsx`) searches
  operator-created customer records; it cannot see this app's vault.

### Phase 3 — partly built
* **Built:** Hindi + English for every screen, switchable in-app and remembered between launches.
* **Built (not yet run on real photos):** portal size presets for photos and signatures —
  Document Details → More → Export for a form.
* **Not built:** access-alert push notifications, access modes A / B / C.

### Opportunities and the inbox (added 2026-11-30, master spec §7.5)

* **Answers** (`lib/opportunities/`, `app/opportunity-profile.tsx`): birth year, education, state
  and category, all optional. Sealed with the vault key in `opportunities.enc` with the alert
  switches and the inbox's seen ids; never uploaded, requested or logged; erased by Log out and
  Delete account.
* **Matching** (`packages/core/src/schemes/citizen.ts`): runs on the phone. A scheme is left out
  only when a given answer rules it out; anything unanswered (and gender, income, disability and
  occupation, which are never asked) is a condition to check. A birth year leaves age uncertain
  by a year, and the result says so near a limit.
* **Dates**: the built-in schemes carry none. Real windows are the published platform rows of
  `schemes_catalog` (Super Admin → Schemes / Deadlines), served by the public
  `GET /api/citizen/schemes` and cached on the phone. A scheme without dates reads "Dates not
  published", never "open". A copy over 7 days old, or a failed refresh, is flagged. Offline
  builds show no dates. A row whose links are not `https:` is left out of the feed.
* **Alerts**: per scheme, "applications open" and "before the last date" (7 days, 2 days, the
  last day), at 9 am local time, at most 15 schemes. Local notifications only, so a changed or
  newly published date is picked up when the app is next opened.
* **Inbox** (`lib/inbox/`, `app/notifications.tsx`, Home's bell): worked out from the vault,
  the follows, the catalogue and the live centre-access list (30 days; sessions and requests, not
  each file a centre opens — the server has no such feed for the app). Only seen ids are stored.
* **Not built:** push notifications for access events, opening a screen straight from a tapped
  notification.
* **On a device, still to check:** the new screens in English and Hindi, reminder delivery and
  lock-screen text, reboot, and cancellation on Log out.

### Other features in the spec, not built
Offering on-device details into the citizen's profile. Crumpled paper (creases in both
directions) is not flattened: the curl flattening handles a page bent one way, as a book or a
roll is.

### Deviations from this spec
* **Uploaded PDFs are kept as page images**, like scans, so the vault viewer, portal-size export
  and crop work on them unchanged. The original PDF file is not kept: its text layer and any
  digital signature (an e-Aadhaar's) are lost, so an export is a copy of the pages, not the
  signed original. Keeping the original file alongside is a possible follow-up.
* **Name:** the app ships as **BharatDoc** (`app.json`, `app.name`; product owner, 2026-12-06),
  matching the splash, onboarding and sign-in wordmark. Bharatfill stays the company and operator
  product name; package `ai.bharatfill.citizen` and scheme `bharatfill` are unchanged.
* **Scanner engine:** the ML Kit Document Scanner for ordinary document scans on Android phones
  with Google Play services; everywhere else — iOS, phones without Play services, and the ID
  card, photo and signature presets — the in-app camera (`react-native-vision-camera`) with
  in-app OpenCV detection and clean-up (`react-native-fast-opencv`, `apps/mobile/lib/scan/`);
  see `docs/SCANNER_VFLAT_QUALITY_PLAN.md` §6. Imported photos inside the in-app flow and the
  crop editor also use the OpenCV pipeline.
* **Privacy (needs product-owner sign-off before release):** ML Kit processes pages on the phone
  and never uploads them, but the library (through Google Play services and its bundled Google
  Data Transport client) sends Google API usage and performance metrics, and Play services
  downloads the scanner module on first use. This is the first Google traffic tied to the app;
  the Play Store data-safety form and the privacy policy must say so.
* **Local storage:** encrypted files plus an encrypted, Zod-validated JSON index, not SQLite /
  WatermelonDB. Styling uses React Native `StyleSheet` with theme tokens, not NativeWind.
* **Added beyond §3:** local expiry reminders (an on-device notification before a document's
  expiry date; no server) and a Connect tab with a nearby-CSC finder and centre details.
* **Built (product owner request, 2026-12-09; not yet run on a phone):** live nearby-CSC finder.
  On "Use my current location" the phone reads its position once (foreground only; background
  location is blocked), rounds it to a 0.01° grid (about 1.1 km) and sends only that to
  `GET /api/citizen/centres/nearby` (public, no token). The dashboard asks Google Places API (New)
  Text Search with a server-only key, caches each grid square for an hour, rate-limits callers
  and never logs the point. Listings (name, address, coordinates, listed phone, opening hours)
  show on a Google map (Android, Maps SDK key at build time) or the illustrated map without one;
  distances are measured on the phone. Directions open Google Maps; Call confirms, then opens the
  dialler; a service shows what to bring; "Notify me" schedules one local notification for the
  next opening; Connect explains the number-and-approve flow (§3 Feature 3) and links to Cyber
  cafe access and the vault. Listings are not marked verified and list no services.
  **Privacy (needs product-owner sign-off before release):** the rounded location reaches our
  server and Google, and the map provider learns roughly where the citizen looks; the privacy
  policy and Play data-safety form ("Approximate location", shared with Google) must say so.
* **Added beyond §3 — family profiles (needs product-owner and legal review):** the citizen
  stores other people's documents, including adults'. These stay on the phone because the cloud
  vault, share codes and centre approvals all belong to one signed-in citizen, so a synced Papa's
  Aadhaar would reach a centre as the citizen's own. Open questions before family documents may
  sync or be shared: whether an adult member must consent (DPDP Act 2023) and how, whether a
  centre may fill a form for a member from the citizen's approval, and how a member's
  documents are kept apart in the cloud vault and the operator dashboard.
