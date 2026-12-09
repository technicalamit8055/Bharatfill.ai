import { useCallback, useEffect, useMemo, useState } from 'react';
import { getCustomerField } from '@assistigo/core';
import {
  AUTO_MATCH_REASON_LABELS,
  SKIP_REASON_LABELS,
  UNTEACHABLE_INPUT_TYPES,
  UPLOAD_SIZE_STATUS_LABELS,
  buildFillInstructions,
  confidenceBand,
  describeUploadConstraints,
  fileMatchesAccept,
  inferFileFieldCategory,
  pickAutoMatches,
  resolveFillValue,
  resolveUploadTarget,
  type AttachmentKind,
  type AutoMatchReason,
  type DetectedField,
  type DetectionPayload,
  type DocumentCategory,
  type DocumentPresetSummary,
  type DocumentSuggestion,
  type EducationLevel,
  type FieldMapping,
  type FileAttachmentRequest,
  type FillResult,
  type UploadSizeStatus,
} from '@assistigo/form-engine';
import { send } from '../shared/send';
import { CustomerPicker } from '../shared/CustomerPicker';
import { RoamingAuthBanner } from '../shared/RoamingAuthBanner';
import { PortalLoginCard } from './PortalLoginCard';
import { DocumentPreviewModal, type PreviewTarget } from './DocumentPreviewModal';
import { AutoFitCard, useAutoFits, type FitTarget } from './AutoFitCard';
import { TEACH_COPY, TeachFieldCard } from './TeachFieldCard';
import {
  CustomerDocumentPickerModal,
  attachRejection,
  documentTypeName,
  describeAccept,
  type PickerSlot,
} from './CustomerDocumentPickerModal';
import {
  AlertIcon,
  ArrowIcon,
  CheckIcon,
  DownloadIcon,
  ExternalIcon,
  EyeIcon,
  FileTextIcon,
  FlagIcon,
  FolderIcon,
  Header,
  Illustration,
  ImageIcon,
  LinkIcon,
  LogoutIcon,
  PaperclipIcon,
  PencilIcon,
  RefreshIcon,
  ScanIcon,
  ShieldIcon,
  SparkIcon,
  Wordmark,
} from '../shared/Brand';
import { copyFor, saveLocale, toLocale, type Copy, type Locale } from '../shared/i18n';
import { LanguageToggle, OverflowMenu, Stepper } from '../shared/PanelChrome';
import type { CustomerDocument, CustomerSummary, SessionState } from '../shared/messages';

/** Faint dot grids and sparkles behind the connect screen's hero. Purely decorative. */
function ConnectDecor() {
  return (
    <svg className="connect-decor" viewBox="0 0 400 300" aria-hidden="true" focusable="false">
      <defs>
        <pattern id="connect-dots" width="14" height="14" patternUnits="userSpaceOnUse">
          <circle cx="1.5" cy="1.5" r="1.5" fill="currentColor" />
        </pattern>
      </defs>
      <rect x="-20" y="10" width="90" height="90" fill="url(#connect-dots)" opacity="0.5" />
      <rect x="330" y="120" width="90" height="90" fill="url(#connect-dots)" opacity="0.5" />
      <path
        d="M56 18l2.5 6 6 2.5-6 2.5-2.5 6-2.5-6-6-2.5 6-2.5Z"
        fill="currentColor"
        opacity="0.35"
      />
      <path d="M300 60l2 5 5 2-5 2-2 5-2-5-5-2 5-2Z" fill="currentColor" opacity="0.3" />
      <path
        d="M250 20l1.6 4 4 1.6-4 1.6-1.6 4-1.6-4-4-1.6 4-1.6Z"
        fill="currentColor"
        opacity="0.3"
      />
    </svg>
  );
}

/** The big tick on the result screen. */
function SuccessBadge({ partial }: { partial: boolean }) {
  return (
    <div className={`success-badge${partial ? ' success-badge-partial' : ''}`} aria-hidden="true">
      <svg viewBox="0 0 64 64">
        <circle cx="32" cy="32" r="30" className="success-ring" />
        <path d="M20 33l8 8 16-17" className="success-tick" />
      </svg>
      <span className="spark spark-1" />
      <span className="spark spark-2" />
      <span className="spark spark-3" />
    </div>
  );
}

type Proposal = {
  fillSessionId: string;
  mappings: FieldMapping[];
  values: Record<string, string>;
  /** Signatures in the order they must be written — parents of dependent dropdowns first. */
  fillOrder?: string[];
  documentSuggestions?: DocumentSuggestion[];
  /** Present when generic education boxes depended on a page-wide qualification level. */
  educationLevel?: {
    level: EducationLevel | null;
    source: 'operator' | 'profile' | null;
    withData: EducationLevel[];
  } | null;
};

const EDUCATION_LEVELS: ReadonlyArray<{
  level: EducationLevel;
  label: (copy: Copy) => string;
}> = [
  { level: 'class10', label: (copy) => copy.qual10 },
  { level: 'class12', label: (copy) => copy.qual12 },
  { level: 'graduation', label: (copy) => copy.qualGrad },
];

function categoryLabel(category: DocumentCategory, copy: Copy): string {
  return category === 'photo'
    ? copy.catPhoto
    : category === 'signature'
      ? copy.catSignature
      : copy.catPdf;
}

function CategoryIcon({ category }: { category: DocumentCategory | null }) {
  return (
    <span className={`doc-icon doc-icon-${category ?? 'other'}`} aria-hidden="true">
      {category === 'photo' || category === 'signature' ? (
        <ImageIcon size={16} />
      ) : category === 'pdf' ? (
        <FileTextIcon size={16} />
      ) : (
        <PaperclipIcon size={16} />
      )}
    </span>
  );
}

/**
 * One upload box's chosen file, as the panel holds it before Fill.
 *
 * More than the id, because two things need the rest of it: `APPLY_FILL` needs `kind` to know
 * which signed-URL route reaches the bytes, and a file chosen out of the customer vault has to
 * be nameable in the card even though it appears in no suggestion list. `manual` is what tells
 * the two apart — a ticked suggestion can be described from the suggestion itself, an override
 * cannot. `auto` is set only on a pick `pickAutoMatches` made when the page was read, and is
 * what the "Auto-matched" badges on the ticked row are drawn from; any click by the operator
 * replaces the choice with one that has no `auto`.
 */
type AttachmentChoice = {
  id: string;
  kind: AttachmentKind;
  filename: string;
  sizeBytes: number;
  mimeType: string;
  manual: boolean;
  auto?: { reason: AutoMatchReason; size: UploadSizeStatus };
};

const SIZE_STATUS_BADGE: Record<UploadSizeStatus, string> = {
  fits: 'badge-ok',
  unstated: 'badge-muted',
  too_small: 'badge-warn',
  too_large: 'badge-warn',
};

/** A file the operator picked out of the vault, in the shape an attachment choice needs. */
function choiceFromDocument(doc: CustomerDocument): AttachmentChoice {
  return {
    id: doc.id,
    kind: doc.kind,
    filename: doc.filename,
    sizeBytes: doc.sizeBytes,
    mimeType: doc.mimeType,
    manual: true,
  };
}

/** The tool that owns a category, and the path its page reads a preset from (§13.2). */
function documentToolPath(
  category: DocumentCategory,
  customerId: string,
  presetCode: string | null,
): string {
  const params = new URLSearchParams({ customerId });
  if (presetCode) params.set('preset', presetCode);
  const tool = category === 'pdf' ? 'pdf-studio' : 'photo-signature';
  return `/document-tools/${tool}?${params.toString()}`;
}

function formatKb(bytes: number): string {
  return `${Math.round(bytes / 1024)} KB`;
}

/** "20–50 KB", "up to 50 KB" or "at least 20 KB" — whatever the notice actually stated. */
function formatSizeRange(preset: DocumentPresetSummary, copy: Copy): string | null {
  if (preset.minBytes && preset.maxBytes)
    return `${formatKb(preset.minBytes)}–${formatKb(preset.maxBytes)}`;
  if (preset.maxBytes) return copy.sizeUpTo(formatKb(preset.maxBytes));
  if (preset.minBytes) return copy.sizeAtLeast(formatKb(preset.minBytes));
  return null;
}

function formatDimensions(preset: DocumentPresetSummary): string | null {
  if (preset.widthPx && preset.heightPx) return `${preset.widthPx}×${preset.heightPx}px`;
  if (preset.widthMm && preset.heightMm) return `${preset.widthMm}×${preset.heightMm}mm`;
  return null;
}

function formatPresetConstraints(preset: DocumentPresetSummary, copy: Copy): string {
  return [
    formatSizeRange(preset, copy),
    formatDimensions(preset),
    preset.dpi ? `${preset.dpi} DPI` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * The file an operator put into one upload box by hand, named in the card it belongs to.
 *
 * A manual pick has to be shown somewhere: an override for a box that had suggestions is not in
 * the suggestion list, and a box that had none has no list at all. Without this the operator
 * presses Fill with no visible sign of what they chose.
 */
function ChosenFileCard({
  choice,
  badge,
  clearLabel,
  onClear,
  copy,
}: {
  choice: AttachmentChoice;
  badge: string;
  clearLabel: string;
  onClear: () => void;
  copy: Copy;
}) {
  return (
    <div className="file-opt is-on">
      <span className="file-opt__main">
        <span className="file-opt__check" aria-hidden="true">
          <CheckIcon size={12} />
        </span>
        <span className="grow">
          <span className="file-opt__name truncate">{choice.filename}</span>
          <span className="file-opt__meta">
            <span className="badge badge-brand">{badge}</span>
            {choice.kind === 'derivative' ? copy.docPrepared : copy.docOriginal} ·{' '}
            {formatKb(choice.sizeBytes)}
          </span>
        </span>
      </span>
      <button type="button" className="btn-ghost btn-xs" onClick={onClear}>
        {clearLabel}
      </button>
    </div>
  );
}

type Stage = 'idle' | 'detecting' | 'reviewing' | 'filling' | 'done';

const BAND_CLASS: Record<ReturnType<typeof confidenceBand>, string> = {
  high: 'conf-high',
  medium: 'conf-medium',
  low: 'conf-low',
};

/**
 * Confidence, without a percentage on screen: a green dot for a good match, a word for the
 * rest. The number is still there on hover, for anyone who wants it (spec §14.6).
 */
function ConfidenceMark({ confidence, copy }: { confidence: number; copy: Copy }) {
  const band = confidenceBand(confidence);
  const pct = Math.round(confidence * 100);
  const word = band === 'high' ? copy.confHigh : band === 'medium' ? copy.confMedium : copy.confLow;
  return (
    <span
      className={`conf ${BAND_CLASS[band]}`}
      title={copy.confTitle(pct)}
      aria-label={`${word} — ${copy.confTitle(pct)}`}
    >
      <span className="conf-dot" />
      {band === 'high' ? null : <span className="conf-word">{word}</span>}
    </span>
  );
}

function fieldLabel(field: DetectedField | undefined, fallback = 'Unnamed field'): string {
  return field?.labelText ?? field?.ariaLabel ?? field?.placeholder ?? field?.name ?? fallback;
}

/** The customer field a row is mapped to, in words — never the raw key. */
function friendlyFieldName(key: string | null, locale: Locale): string | null {
  if (!key) return null;
  return getCustomerField(key)?.label[locale] ?? null;
}

export function ReviewPanel() {
  const [session, setSession] = useState<SessionState | null>(null);
  /** The operator's language, from settings; switched in the header without a round trip. */
  const [locale, setLocale] = useState<Locale>('en');
  const copy = copyFor(locale);
  const [stage, setStage] = useState<Stage>('idle');
  const [detection, setDetection] = useState<DetectionPayload | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [approved, setApproved] = useState<Set<string>>(new Set());
  /**
   * Which file will go into each upload box, keyed by field signature.
   *
   * Seeded when the page is read with the picks `pickAutoMatches` can defend — one file prepared
   * for this box's own preset, or the one original upload of the exact document the box names —
   * and empty for every other box (docs/EXTENSION.md §6e). Anything weaker is a judgement about
   * what this portal is asking for, so it stays an explicit tick (§7.4.5). Every pick is shown,
   * marked, in the review list, and nothing reaches the page until Fill. One file per box,
   * because a portal's upload input takes one.
   */
  const [attachments, setAttachments] = useState<Record<string, AttachmentChoice>>({});
  const [edits, setEdits] = useState<Record<string, string>>({});
  /**
   * The operator's answer to "which qualification is this page about?", for generic education
   * boxes (SSC's "Roll Number" under the qualifying-qualification block). Null until they pick:
   * the server then guesses from the profile and asks for review on every such row.
   */
  const [educationLevel, setEducationLevel] = useState<EducationLevel | null>(null);
  const [remapping, setRemapping] = useState(false);
  /** The box whose "This box is…" card is open, by signature. One at a time. */
  const [teaching, setTeaching] = useState<string | null>(null);
  const [teachNotice, setTeachNotice] = useState<string | null>(null);
  const [results, setResults] = useState<FillResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reported, setReported] = useState(false);
  /**
   * Which page of a multi-stage portal (main form → annexure → acknowledgement) the operator is
   * on. Display only — nothing here gates what can be filled, it just labels the "next page"
   * button so the operator knows Bharatfill is still tracking the same journey (§ multi-stage
   * form journey).
   */
  const [currentStage, setCurrentStage] = useState(1);
  /**
   * The application this journey is linked to, once the operator has saved one. Carried forward
   * into every later `REQUEST_MAPPING` on this page so a second or third stage's fill session
   * links to the same application instead of starting a disconnected one.
   */
  const [activeApplicationId, setActiveApplicationId] = useState<string | null>(null);
  const [isRetryingSkipped, setIsRetryingSkipped] = useState(false);
  /** File id → transient state, while a row's own Download button is fetching or just finished. */
  const [downloadStates, setDownloadStates] = useState<Record<string, 'working' | 'done'>>({});
  const [previewTarget, setPreviewTarget] = useState<
    (PreviewTarget & { signature: string }) | null
  >(null);
  /**
   * The document picker, when it is open. `slot` null means the operator opened the customer
   * vault to look around rather than to fill a particular upload box.
   */
  const [picker, setPicker] = useState<{ slot: PickerSlot | null } | null>(null);

  const refreshSession = useCallback(async () => {
    const response = await send<SessionState>({ type: 'GET_SESSION' });
    setSession(response.ok ? response.data : null);
    if (response.ok) setLocale(toLocale(response.data.locale));
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  // Pairing happens in a dashboard tab; re-check when the panel regains focus.
  useEffect(() => {
    const onFocus = () => void refreshSession();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refreshSession]);

  // `ui.css` gives Devanagari a taller line-height via `html[lang='hi'] body` (spec §20.3).
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const changeLocale = (next: Locale) => {
    setLocale(next);
    void saveLocale(next);
  };

  const fieldBySignature = useMemo(
    () => new Map((detection?.fields ?? []).map((field) => [field.signature, field])),
    [detection],
  );

  const fillable = useMemo(
    () =>
      (proposal?.mappings ?? []).filter(
        (mapping) =>
          mapping.customerField !== null &&
          (mapping.skipReason === undefined ||
            mapping.skipReason === 'low_confidence' ||
            // Listed so the operator can type the value in the right script; starts unticked.
            mapping.skipReason === 'script_mismatch'),
      ),
    [proposal],
  );

  const blocked = useMemo(
    () => (proposal?.mappings ?? []).filter((mapping) => mapping.safetyClass !== 'normal'),
    [proposal],
  );

  /**
   * Every upload box the operator can see on this page.
   *
   * Not the same set as `documentSuggestions`: the server only suggests for a box whose category
   * it could infer, and a portal that labels one "any other supporting document" — or labels it
   * in Devanagari the category words do not cover — gets no suggestion card at all. Those boxes
   * still exist, and the operator can still put a file in one by hand, so they are listed too.
   *
   * Invisible file inputs are excluded here as they are server-side: a portal's hidden
   * representative-authorization widget is not something anybody can attach to.
   */
  const uploadFields = useMemo(
    () =>
      (detection?.fields ?? []).filter(
        (field) => field.inputType.toLowerCase() === 'file' && field.visible !== false,
      ),
    [detection],
  );

  const suggestedUploadSignatures = useMemo(
    () => new Set((proposal?.documentSuggestions ?? []).map((suggestion) => suggestion.signature)),
    [proposal],
  );

  const unmatchedUploads = useMemo(
    () => uploadFields.filter((field) => !suggestedUploadSignatures.has(field.signature)),
    [uploadFields, suggestedUploadSignatures],
  );

  /** Chosen files Fill will actually attach — only boxes the latest detection still reports. */
  const attachingCount = useMemo(() => {
    const live = new Set(uploadFields.map((field) => field.signature));
    return Object.keys(attachments).filter((signature) => live.has(signature)).length;
  }, [uploadFields, attachments]);

  /**
   * What each upload box holds a chosen file to: the KB window, the types it takes and — when the
   * page or the preset states one — the exact picture size (SSC's signature: 6 × 2 cm at 300 DPI).
   * Everything auto-fit needs to decide whether a chosen file goes in as-is or as a fitted copy.
   */
  const fitTargetFor = useCallback(
    (signature: string): FitTarget | null => {
      const field = fieldBySignature.get(signature);
      if (!field) return null;
      const suggestion = proposal?.documentSuggestions?.find(
        (candidate) => candidate.signature === signature,
      );
      const target = resolveUploadTarget(field, suggestion?.preset);
      // A box with no suggestion card is still read for what it is: a signature box's paper
      // margin is trimmed, a photo is never padded into shape.
      const category = suggestion?.category ?? inferFileFieldCategory(field);
      return {
        accept: target.accept,
        minBytes: target.minBytes,
        maxBytes: target.maxBytes,
        dimensions: target.dimensions
          ? {
              ...target.dimensions,
              subject: category === 'photo' || category === 'signature' ? category : 'document',
            }
          : null,
      };
    },
    [fieldBySignature, proposal],
  );

  const {
    fits,
    confirmFit,
    fitTokenFor,
    resetFits,
    anyWorking: fitting,
  } = useAutoFits(attachments, fitTargetFor, stage === 'reviewing');

  /** Under a chosen file: the fitted copy, its preview and the tick that swaps it in. */
  const fitCardFor = (signature: string) => {
    const fit = fits[signature];
    if (!fit) return null;
    const target = fitTargetFor(signature);
    const window =
      target && (target.minBytes || target.maxBytes)
        ? [
            target.minBytes ? formatKb(target.minBytes) : null,
            target.maxBytes ? formatKb(target.maxBytes) : null,
          ]
            .filter(Boolean)
            .join('–')
        : null;
    const size = target?.dimensions
      ? `${target.dimensions.widthPx}×${target.dimensions.heightPx}px`
      : null;
    return (
      <AutoFitCard
        fit={fit}
        windowLabel={[window, size].filter(Boolean).join(' · ') || null}
        onConfirm={(confirmed) => confirmFit(signature, confirmed)}
      />
    );
  };

  const autoMatchedCount = useMemo(
    () => Object.values(attachments).filter((choice) => choice.auto).length,
    [attachments],
  );

  const detect = async () => {
    setStage('detecting');
    setError(null);
    setResults(null);
    setReported(false);
    // A fresh reading of the page invalidates edits keyed to the previous detection's signatures.
    setEdits({});
    setAttachments({});
    setPreviewTarget(null);
    setPicker(null);

    const detected = await send<DetectionPayload>({ type: 'DETECT_FIELDS' });
    if (!detected.ok) {
      setError(copy.errRead);
      setStage('idle');
      return;
    }
    setDetection(detected.data);
    // A new reading may be a different page; the qualification picked for the last one is stale.
    setEducationLevel(null);

    await requestMapping(detected.data.fields, null, { seedAttachments: true });
  };

  /**
   * Asks the server what goes where, for the detection already in hand.
   *
   * Run again — without reading the page — when the operator picks a qualification level, so
   * the generic education rows re-map. Files already chosen are kept on that re-run: the level
   * says nothing about which document goes in which upload box.
   */
  const requestMapping = async (
    fields: readonly DetectedField[],
    level: EducationLevel | null,
    { seedAttachments }: { seedAttachments: boolean },
  ) => {
    const mapped = await send<Proposal>({
      type: 'REQUEST_MAPPING',
      ...(activeApplicationId ? { applicationId: activeApplicationId } : {}),
      ...(level ? { educationLevel: level } : {}),
    });
    if (!mapped.ok) {
      setError(mapped.error === 'no_customer_selected' ? copy.errNoCustomer : copy.errMapping);
      // A failed re-map keeps the proposal already on screen; only a first mapping has none.
      if (seedAttachments) setStage('idle');
      return;
    }

    setProposal(mapped.data);
    // Edits are keyed by signature, but a re-mapped row may now hold a different field's value.
    setEdits({});
    // Fields that need review start unticked, so the operator has to look at them.
    setApproved(
      new Set(
        mapped.data.mappings
          .filter(
            (mapping) =>
              mapping.customerField !== null &&
              mapping.skipReason === undefined &&
              !mapping.reviewRequired,
          )
          .map((mapping) => mapping.signature),
      ),
    );
    if (!seedAttachments) return;
    // Unambiguous document matches start ticked; the review list marks each one.
    setAttachments(
      Object.fromEntries(
        pickAutoMatches(mapped.data.documentSuggestions ?? [], fields).map((pick) => [
          pick.signature,
          {
            id: pick.file.id,
            kind: pick.file.kind ?? 'derivative',
            filename: pick.file.filename,
            sizeBytes: pick.file.sizeBytes,
            mimeType: pick.file.mimeType,
            manual: false,
            auto: { reason: pick.reason, size: pick.size },
          },
        ]),
      ),
    );
    setStage('reviewing');
  };

  const pickEducationLevel = async (level: EducationLevel) => {
    if (!detection || remapping || level === educationLevel) return;
    setEducationLevel(level);
    setRemapping(true);
    setError(null);
    try {
      await requestMapping(detection.fields, level, { seedAttachments: false });
    } finally {
      setRemapping(false);
    }
  };

  /** Rows the adapter or dictionary recognised, but this customer's profile has no value for. */
  const missingFromProfile = useMemo(
    () =>
      (proposal?.mappings ?? []).filter(
        (mapping) => mapping.customerField !== null && mapping.skipReason === 'no_value',
      ),
    [proposal],
  );

  /**
   * Boxes nothing recognised, that the operator could teach (FORM_ENGINE.md §6c). Safety classes
   * are excluded here and again on the server: a CAPTCHA, OTP or payment box is never taught.
   */
  const unrecognised = useMemo(
    () =>
      (proposal?.mappings ?? []).filter((mapping) => {
        if (mapping.customerField !== null || mapping.skipReason !== 'no_mapping') return false;
        if (mapping.safetyClass !== 'normal') return false;
        const field = fieldBySignature.get(mapping.signature);
        if (!field || field.visible === false || field.disabled || field.readOnly) return false;
        return !UNTEACHABLE_INPUT_TYPES.has(field.inputType.toLowerCase());
      }),
    [proposal, fieldBySignature],
  );

  const teachCopy = TEACH_COPY[locale];

  const onTaught = async (shared: boolean) => {
    setTeaching(null);
    setTeachNotice(shared ? teachCopy.savedShared : teachCopy.savedLocal);
    if (!detection) return;
    // The new override is priority 2 in the resolution order, so a re-map picks it up at once.
    setRemapping(true);
    try {
      await requestMapping(detection.fields, educationLevel, { seedAttachments: false });
    } finally {
      setRemapping(false);
    }
  };

  const fill = async () => {
    if (!proposal) return;
    setStage('filling');

    /*
     * Built by the form engine, not here. Hand-rolling the instruction list in this component
     * meant the named transforms never ran on the real fill path: a date of birth reached the
     * portal as 1998-07-14 instead of 14/07/1998, and a gender as "male" instead of "Male".
     * It also skipped the second safety re-check and the dependent-dropdown ordering.
     */
    const instructions = buildFillInstructions(
      proposal.mappings,
      proposal.values,
      approved,
      detection?.fields ?? [],
      { edits, ...(proposal.fillOrder ? { order: proposal.fillOrder } : {}) },
    );

    /*
     * Only chosen files, and only for upload boxes the latest detection still reports — keyed off
     * the detected fields rather than off `documentSuggestions`, because a file picked out of the
     * customer vault can be assigned to a box the server never suggested anything for.
     *
     * `kind` travels with each one: an original upload and a prepared derivative are reached
     * through different signed-URL routes, and the worker cannot tell which is which from a uuid.
     * The bytes are not here and never reach this panel — the worker fetches each file through a
     * signed URL at the moment of the fill.
     */
    const attachableSignatures = new Set(uploadFields.map((field) => field.signature));
    const attachmentRequests: FileAttachmentRequest[] = Object.entries(attachments).flatMap(
      ([signature, choice]) => {
        if (!attachableSignatures.has(signature)) return [];
        // A fitted copy the operator confirmed goes in place of the original (§6c).
        const fitToken = fitTokenFor(signature);
        return [
          { signature, targetId: choice.id, kind: choice.kind, ...(fitToken ? { fitToken } : {}) },
        ];
      },
    );

    const response = await send<{ results: FillResult[] }>({
      type: 'APPLY_FILL',
      instructions,
      ...(attachmentRequests.length > 0 ? { attachments: attachmentRequests } : {}),
    });

    if (!response.ok) {
      setError(copy.errFill);
      setStage('reviewing');
      return;
    }

    // Confirmed copies were taken by this fill; anything left over is dropped.
    resetFits();
    setResults(response.data.results);
    setStage('done');
  };

  /**
   * Re-sends only the fields the portal itself skipped as `dependent_not_ready` — a dropdown
   * (e.g. प्रखंड / Block) whose options the page only populates after an earlier one (e.g.
   * Sub-Division) is chosen. The signature is recomputed from the live DOM at fill time
   * (`findElementBySignature`), so this needs no fresh detection: the operator picks the parent
   * value on the portal itself, then this resends the same proposed value for just the fields
   * that were waiting on it, leaving everything already filled untouched.
   */
  const retrySkipped = async () => {
    if (!proposal || !results) return;
    const retryable = results.filter(
      (result) => result.action === 'skipped' && result.skipReason === 'dependent_not_ready',
    );
    if (retryable.length === 0) return;

    setIsRetryingSkipped(true);
    setError(null);

    const retrySignatures = new Set(retryable.map((result) => result.signature));
    const instructions = buildFillInstructions(
      proposal.mappings,
      proposal.values,
      retrySignatures,
      detection?.fields ?? [],
      { edits, ...(proposal.fillOrder ? { order: proposal.fillOrder } : {}) },
    );

    const response = await send<{ results: FillResult[] }>({ type: 'APPLY_FILL', instructions });
    setIsRetryingSkipped(false);

    if (!response.ok) {
      setError(copy.errRetry);
      return;
    }

    const updated = new Map(response.data.results.map((result) => [result.signature, result]));
    setResults((current) =>
      (current ?? []).map((result) => updated.get(result.signature) ?? result),
    );
  };

  /**
   * Advances to the next page of a multi-stage portal (RTPS Bihar-style main form → annexure →
   * acknowledgement) without leaving the operator stranded on the stage-1 "done" screen. The
   * portal navigation itself — solving the CAPTCHA, pressing Proceed/Save & Next — is always the
   * operator's own action (§19.7); this only reads whatever page they land on next.
   */
  const scanNextStage = async () => {
    setCurrentStage((stageNumber) => stageNumber + 1);
    await detect();
  };

  /**
   * Creates the parent application the first time, then just remembers its id — a second click
   * (or a second stage's "done" screen) must not create a second row for the same journey
   * (§ multi-stage form journey, zero-migration note: `fill_sessions.application_id`).
   */
  const saveApplication = async () => {
    const response = await send<{ id: string; existing: boolean }>({
      type: 'CREATE_APPLICATION',
      title: detection?.page.title?.slice(0, 160) ?? 'Application',
    });
    if (!response.ok) {
      setError(copy.errSaveApp);
      return;
    }
    setActiveApplicationId(response.data.id);
  };

  // Re-checks the paired session and, if a page has already been read, re-reads it — so a
  // stale customer selection or a form that changed after detection can be caught without a
  // full disconnect/reconnect.
  const refresh = async () => {
    await refreshSession();
    if (proposal) await detect();
  };

  /** Choosing a second file for the same box replaces the first — an upload input takes one. */
  const chooseAttachment = (signature: string, choice: AttachmentChoice) => {
    setAttachments((current) => {
      const next = { ...current };
      if (next[signature]?.id === choice.id) delete next[signature];
      else next[signature] = choice;
      return next;
    });
  };

  /** Reverts a box to attaching nothing, which is also how an override goes back to auto. */
  const clearAttachment = (signature: string) => {
    setAttachments((current) => {
      if (current[signature] === undefined) return current;
      const next = { ...current };
      delete next[signature];
      return next;
    });
  };

  /** The upload box a picker session is about, described from the latest detection. */
  const slotFor = (
    field: DetectedField | undefined,
    suggestion?: DocumentSuggestion,
  ): PickerSlot | null =>
    field
      ? {
          signature: field.signature,
          label: fieldLabel(field),
          accept: field.accept,
          category: suggestion?.category ?? null,
          preset: suggestion?.preset ?? null,
        }
      : null;

  const downloadFile = async (id: string, kind: 'derivative' | 'source_document') => {
    setDownloadStates((current) => ({ ...current, [id]: 'working' }));
    const response =
      kind === 'derivative'
        ? await send({ type: 'DOWNLOAD_DERIVATIVE', derivativeId: id })
        : await send({ type: 'DOWNLOAD_DOCUMENT', documentId: id });

    if (!response.ok) {
      setDownloadStates((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
      return;
    }

    setDownloadStates((current) => ({ ...current, [id]: 'done' }));
    setTimeout(() => {
      setDownloadStates((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
    }, 2500);
  };

  const toggle = (signature: string) => {
    setApproved((current) => {
      const next = new Set(current);
      if (next.has(signature)) next.delete(signature);
      else next.add(signature);
      return next;
    });
  };

  const allSelected = fillable.length > 0 && approved.size === fillable.length;

  const toggleAll = () => {
    setApproved(allSelected ? new Set() : new Set(fillable.map((m) => m.signature)));
  };

  const languageToggle = (
    <LanguageToggle locale={locale} label={copy.language} onChange={changeLocale} />
  );

  if (!session?.connected) {
    return (
      <div className="app">
        <div className="connect-hero">
          <ConnectDecor />

          <div className="connect-top">
            <Wordmark height={60} className="connect-logo__image" />
            {languageToggle}
          </div>

          <div className="connect-copy">
            <h1 className="connect-heading">{copy.connectTitle}</h1>
            <p className="small muted">{copy.connectBody}</p>
          </div>

          <Illustration name="connect" className="connect-art" />

          <ol className="how-steps">
            <li>
              <span>1</span>
              {copy.stepCustomer}
            </li>
            <li>
              <span>2</span>
              {copy.stepRead}
            </li>
            <li>
              <span>3</span>
              {copy.stepFill}
            </li>
          </ol>

          <button
            type="button"
            className="btn-primary btn-block btn-lg"
            onClick={() => void send({ type: 'CONNECT_ACCOUNT' })}
          >
            <LinkIcon size={16} />
            {copy.connectButton}
            <ArrowIcon size={15} />
          </button>

          <div className="safety-card">
            <span className="safety-card__icon">
              <ShieldIcon size={17} />
            </span>
            <div className="safety-card__body">
              <p className="strong">{copy.safeTitle}</p>
              <p className="small muted">{copy.safeBody}</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const filledCount = results?.filter((result) => result.action === 'filled').length ?? 0;
  const skippedCount = results?.filter((result) => result.action === 'skipped').length ?? 0;
  const failedCount = results?.filter((result) => result.action === 'failed').length ?? 0;
  const totalResults = filledCount + skippedCount + failedCount;

  const fillLabel =
    attachingCount === 0
      ? copy.fillFields(approved.size)
      : approved.size === 0
        ? copy.attachDocs(attachingCount)
        : copy.fillAndAttach(approved.size, attachingCount);

  const customer = session.selectedCustomer;
  const vaultLocked = Boolean(customer?.isRoaming && customer.accessStatus !== 'granted');

  const stepIndex = !customer
    ? 0
    : stage === 'idle' || stage === 'detecting'
      ? 1
      : stage === 'done'
        ? 3
        : 2;

  /** Rows the operator must look at: they start unticked, or carry a warning. */
  const needsCheck = (mapping: FieldMapping) =>
    mapping.reviewRequired || mapping.skipReason !== undefined;
  const checkRows = fillable.filter(needsCheck);
  const readyRows = fillable.filter((mapping) => !needsCheck(mapping));

  const blockedNames = [
    ...new Set(
      blocked.map((mapping) =>
        mapping.safetyClass === 'normal'
          ? SKIP_REASON_LABELS[mapping.skipReason ?? 'no_mapping'][locale]
          : copy.safetyShort[mapping.safetyClass],
      ),
    ),
  ];

  const retryableCount =
    results?.filter(
      (result) => result.action === 'skipped' && result.skipReason === 'dependent_not_ready',
    ).length ?? 0;

  const renderFieldRow = (mapping: FieldMapping) => {
    const field = fieldBySignature.get(mapping.signature);
    const label = fieldLabel(field, copy.unnamedField);
    const ticked = approved.has(mapping.signature);
    // What will actually be typed, transform included — not the raw profile value.
    const value = resolveFillValue(mapping, proposal?.values ?? {}, edits) ?? '';
    const scriptMismatch = mapping.skipReason === 'script_mismatch';
    const savedValue = mapping.customerField ? (proposal?.values[mapping.customerField] ?? '') : '';
    const flagged = needsCheck(mapping);
    const mappedTo = friendlyFieldName(mapping.customerField, locale);
    // Not offered on an adapter row: the adapter outranks a centre override (§14.3), so a
    // correction saved there would never take effect. Those are reported instead.
    const teachable = mapping.source !== 'adapter';

    return (
      <div
        key={mapping.signature}
        className={`frow${flagged ? ' frow-check' : ''}${ticked ? '' : ' frow-off'}`}
      >
        <div className="frow-head">
          <label className="frow-label">
            <input
              type="checkbox"
              className="check"
              checked={ticked}
              onChange={() => toggle(mapping.signature)}
            />
            {/* Host-page text, rendered as text — never as markup (§19.6). */}
            <span className="frow-title truncate">{label}</span>
          </label>
          <ConfidenceMark confidence={mapping.confidence} copy={copy} />
          {teachable && teaching !== mapping.signature ? (
            <button
              type="button"
              className="icon-btn icon-btn-sm"
              title={teachCopy.wrong}
              aria-label={`${teachCopy.wrong} — ${label}`}
              disabled={remapping}
              onClick={() => {
                setTeachNotice(null);
                setTeaching(mapping.signature);
              }}
            >
              <PencilIcon size={13} />
            </button>
          ) : null}
        </div>

        <input
          type="text"
          className="frow-input"
          value={value}
          onChange={(event) => {
            const typed = event.target.value;
            setEdits((current) => ({ ...current, [mapping.signature]: typed }));
            // Typing the value yourself is the approval this row was waiting for.
            if (scriptMismatch && typed.trim() !== '' && !ticked) {
              toggle(mapping.signature);
            }
          }}
          placeholder={scriptMismatch ? savedValue : undefined}
          aria-label={copy.valueFor(label)}
        />

        {flagged ? (
          <p className="frow-hint">
            <AlertIcon size={12} />
            <span>
              {scriptMismatch
                ? mapping.expectedScript === 'latin'
                  ? copy.scriptToLatin
                  : copy.scriptToHindi
                : // No vendor or model name here (DEVELOPMENT_RULES rule 10).
                  mapping.source === 'ai'
                  ? teachCopy.aiSuggested
                  : copy.checkThis}
              {mappedTo ? <span className="frow-from"> {copy.fromProfile(mappedTo)}</span> : null}
            </span>
          </p>
        ) : null}

        {teachable && teaching === mapping.signature ? (
          <TeachFieldCard
            signature={mapping.signature}
            boxLabel={label}
            current={mapping.customerField}
            locale={locale}
            onSaved={onTaught}
            onCancel={() => setTeaching(null)}
          />
        ) : null}
      </div>
    );
  };

  return (
    <div className="app">
      <Header
        title="Bharatfill"
        subtitle={session.organizationName}
        right={
          <div className="row" style={{ gap: 4, flexShrink: 0 }}>
            {languageToggle}
            <button
              type="button"
              className="icon-btn"
              title={copy.refresh}
              aria-label={copy.refresh}
              disabled={stage === 'detecting' || stage === 'filling'}
              onClick={() => void refresh()}
            >
              <RefreshIcon size={15} className={stage === 'detecting' ? 'icon-spin' : undefined} />
            </button>
            <OverflowMenu
              label={copy.moreOptions}
              items={[
                {
                  label: copy.openDashboard,
                  icon: <ExternalIcon size={14} />,
                  onSelect: () => void send({ type: 'OPEN_DASHBOARD' }),
                },
                {
                  label: copy.disconnect,
                  icon: <LogoutIcon size={14} />,
                  tone: 'danger',
                  onSelect: () =>
                    void (async () => {
                      await send({ type: 'DISCONNECT' });
                      await refreshSession();
                    })(),
                },
              ]}
            />
          </div>
        }
      />

      <div className="panel stack">
        <Stepper steps={[copy.stepCustomer, copy.stepRead, copy.stepFill]} current={stepIndex} />

        <CustomerPicker
          selected={customer}
          copy={copy}
          onSelect={async (picked: CustomerSummary) => {
            await send({ type: 'SELECT_CUSTOMER', customer: picked });
            await refreshSession();
            setProposal(null);
            setResults(null);
            setStage('idle');
            // A different customer starts a different journey — nothing here should still be
            // linked to whatever application the previous customer's fill was saved as.
            setCurrentStage(1);
            setActiveApplicationId(null);
          }}
        />

        {customer?.isRoaming ? (
          <RoamingAuthBanner customer={customer} onChange={() => void refreshSession()} />
        ) : null}

        {/* Renders only on an allow-listed portal login page (spec §19.7a). */}
        <PortalLoginCard customer={customer} />

        {/*
         * Available before the page has even been read: an operator often wants to check what
         * the citizen already has on file before deciding which form to open. Disabled for a
         * roaming customer until the citizen has consented — their files are not readable yet,
         * and an empty vault would read as "they have none" (migration 0024).
         */}
        {customer ? (
          <button
            type="button"
            className="link-btn"
            disabled={vaultLocked}
            onClick={() => setPicker({ slot: null })}
          >
            <FolderIcon size={14} />
            {copy.customerDocuments}
            <ArrowIcon size={12} />
          </button>
        ) : null}

        {error ? (
          <div className="notice notice-danger" role="alert">
            <AlertIcon size={14} />
            <span>{error}</span>
          </div>
        ) : null}

        {stage === 'idle' || stage === 'detecting' ? (
          <div className={proposal ? undefined : 'hero-card'}>
            {!proposal ? (
              <>
                <Illustration name="read-form" className="hero-art" />
                <p className="hero-card__title">{copy.idleTitle}</p>
                <p className="small muted hero-card__body">
                  {customer ? copy.idleBody : copy.idleNeedCustomer}
                </p>
              </>
            ) : null}

            <button
              type="button"
              className="btn-primary btn-block btn-lg"
              disabled={
                !customer ||
                stage === 'detecting' ||
                // A roaming customer's fields cannot be read until the citizen has consented —
                // detecting is harmless, but requesting the mapping would just fail server-side,
                // so the button stays disabled until the banner above reports an active session.
                vaultLocked
              }
              onClick={() => void detect()}
            >
              {stage === 'detecting' ? (
                <>
                  <span className="spinner" />
                  {copy.reading}
                </>
              ) : (
                <>
                  <ScanIcon size={17} />
                  {currentStage > 1 ? copy.readNextPage(currentStage) : copy.readForm}
                </>
              )}
            </button>
          </div>
        ) : null}

        {proposal && stage !== 'done' && stage !== 'idle' && stage !== 'detecting' ? (
          <>
            <div className="summary-bar">
              <span className="pill pill-ok">
                <CheckIcon size={12} />
                {copy.summaryReady(readyRows.length)}
              </span>
              {checkRows.length > 0 ? (
                <span className="pill pill-warn">
                  <AlertIcon size={12} />
                  {copy.summaryCheck(checkRows.length)}
                </span>
              ) : null}
              {uploadFields.length > 0 ? (
                <span className="pill pill-brand">
                  <PaperclipIcon size={12} />
                  {copy.summaryDocs(uploadFields.length)}
                </span>
              ) : null}
              {currentStage > 1 ? (
                <span className="pill pill-muted">{copy.pageNumber(currentStage)}</span>
              ) : null}
            </div>

            {blockedNames.length > 0 ? (
              <div className="notice notice-warn">
                <ShieldIcon size={14} />
                <span>
                  <strong>{copy.youFillThese}</strong> {blockedNames.join(', ')}
                </span>
              </div>
            ) : null}

            {proposal.educationLevel ? (
              <div className="card stack-sm">
                <p className="strong small">{copy.qualTitle}</p>
                <div className="segmented" role="radiogroup" aria-label={copy.qualLabel}>
                  {EDUCATION_LEVELS.map((choice) => {
                    const on = proposal.educationLevel?.level === choice.level;
                    const hasData = proposal.educationLevel?.withData.includes(choice.level);
                    return (
                      <button
                        key={choice.level}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        disabled={remapping}
                        className={on ? 'is-on' : undefined}
                        onClick={() => void pickEducationLevel(choice.level)}
                      >
                        {choice.label(copy)}
                        {hasData ? null : <span className="segmented__sub">{copy.qualNoData}</span>}
                      </button>
                    );
                  })}
                </div>
                <p className="tiny muted row" style={{ gap: 6 }}>
                  {remapping ? <span className="spinner spinner-ink" /> : null}
                  {proposal.educationLevel.source === 'operator'
                    ? copy.qualOperator
                    : proposal.educationLevel.level
                      ? copy.qualGuessed
                      : copy.qualNone}
                </p>
              </div>
            ) : null}

            {fillable.length === 0 ? (
              <div className="card empty">
                <Illustration name="no-matches" className="empty-illustration" />
                <p className="strong">{copy.noMatchesTitle}</p>
                <p className="tiny muted" style={{ marginTop: 2 }}>
                  {missingFromProfile.length > 0 ? copy.noMatchesMissing : copy.noMatchesNone}
                </p>
              </div>
            ) : (
              <>
                {checkRows.length > 0 ? (
                  <section className="section">
                    <div className="section-head">
                      <h2 className="section-title section-title-warn">
                        <AlertIcon size={13} />
                        {copy.sectionCheck}
                        <span className="count">{checkRows.length}</span>
                      </h2>
                    </div>
                    <div className="card card-flush">{checkRows.map(renderFieldRow)}</div>
                  </section>
                ) : null}

                {readyRows.length > 0 ? (
                  <section className="section">
                    <div className="section-head">
                      <h2 className="section-title">
                        <CheckIcon size={13} />
                        {copy.sectionReady}
                        <span className="count">{readyRows.length}</span>
                      </h2>
                      <button type="button" className="btn-ghost btn-xs" onClick={toggleAll}>
                        {allSelected ? copy.clearAll : copy.selectAll}
                      </button>
                    </div>
                    <div className="card card-flush">{readyRows.map(renderFieldRow)}</div>
                  </section>
                ) : null}
              </>
            )}

            {teachNotice ? (
              <div className="notice notice-ok">
                <CheckIcon size={14} />
                <span>{teachNotice}</span>
              </div>
            ) : null}

            {proposal.documentSuggestions && proposal.documentSuggestions.length > 0 ? (
              <section className="section">
                <div className="section-head">
                  <h2 className="section-title">
                    <PaperclipIcon size={13} />
                    {copy.sectionDocs}
                    <span className="count">{proposal.documentSuggestions.length}</span>
                  </h2>
                </div>
                {autoMatchedCount > 0 ? (
                  <div className="notice notice-info">
                    <SparkIcon size={14} />
                    <span>{copy.docAutoNotice(autoMatchedCount)}</span>
                  </div>
                ) : null}
                <div className="stack-sm">
                  {proposal.documentSuggestions.map((suggestion) => {
                    const docField = fieldBySignature.get(suggestion.signature);
                    const chosen = attachments[suggestion.signature];
                    const constraints = suggestion.preset
                      ? formatPresetConstraints(suggestion.preset, copy)
                      : null;
                    // What the page says beside the box: shown where no preset gives a window, and
                    // whenever the page states a picture size, because that one beats the preset.
                    const docTarget = docField
                      ? resolveUploadTarget(docField, suggestion.preset)
                      : null;
                    const pageStated =
                      docField &&
                      (docTarget?.sizeSource !== 'preset' || docTarget.dimensionSource === 'page')
                        ? describeUploadConstraints(docField.uploadConstraints)
                        : null;
                    const requirement = [
                      suggestion.preset
                        ? [suggestion.preset.portal, constraints].filter(Boolean).join(' · ')
                        : null,
                      pageStated ? copy.pageSays(pageStated) : null,
                    ].filter((line): line is string => Boolean(line));

                    return (
                      <div key={suggestion.signature} className="doc-card">
                        <div className="doc-card__head">
                          <CategoryIcon category={suggestion.category} />
                          <span className="grow">
                            {/* Host-page text, rendered as text — never as markup (§19.6). */}
                            <span className="doc-card__title truncate">
                              {fieldLabel(docField, copy.unnamedField)}
                            </span>
                            {requirement.map((line) => (
                              <span key={line} className="doc-card__req truncate" title={line}>
                                {line}
                              </span>
                            ))}
                          </span>
                          <span className="badge badge-brand">
                            {documentTypeName(suggestion.documentType, copy) ??
                              categoryLabel(suggestion.category, copy)}
                          </span>
                        </div>

                        {suggestion.suggestions.length > 0 ? (
                          <div className="stack-sm">
                            {suggestion.suggestions.map((file) => {
                              // The box's own `accept` decides. A file it would reject can still
                              // be downloaded, but not ticked for attaching.
                              const accepted = fileMatchesAccept(docField?.accept, file);
                              const ticked = chosen?.id === file.id;
                              const downloadState = downloadStates[file.id];
                              const kind = file.kind ?? 'derivative';
                              const auto = ticked ? chosen?.auto : undefined;

                              return (
                                <div
                                  key={file.id}
                                  className={`file-opt${ticked ? ' is-on' : ''}${accepted ? '' : ' is-off'}`}
                                >
                                  <label className="file-opt__main">
                                    <input
                                      type="checkbox"
                                      className="check"
                                      checked={ticked}
                                      disabled={!accepted}
                                      onChange={() =>
                                        chooseAttachment(suggestion.signature, {
                                          id: file.id,
                                          kind,
                                          filename: file.filename,
                                          sizeBytes: file.sizeBytes,
                                          mimeType: file.mimeType,
                                          manual: false,
                                        })
                                      }
                                    />
                                    <span className="grow">
                                      <span className="file-opt__name truncate">
                                        {file.filename}
                                      </span>
                                      <span className="file-opt__meta">
                                        {kind === 'derivative'
                                          ? copy.docPrepared
                                          : copy.docOriginal}{' '}
                                        · {formatKb(file.sizeBytes)}
                                        {file.matchesPreset ? (
                                          <span className="text-ok"> · {copy.docFitsPortal}</span>
                                        ) : null}
                                        {accepted ? null : (
                                          <span className="text-warn">
                                            {' '}
                                            · {copy.docNotAccepted}
                                          </span>
                                        )}
                                      </span>
                                      {auto ? (
                                        <span className="file-opt__badges">
                                          <span className="badge badge-ok">
                                            <SparkIcon size={11} />
                                            {copy.autoMatched}
                                          </span>
                                          <span className="badge badge-muted">
                                            {AUTO_MATCH_REASON_LABELS[auto.reason][locale]}
                                          </span>
                                          <span className={`badge ${SIZE_STATUS_BADGE[auto.size]}`}>
                                            {UPLOAD_SIZE_STATUS_LABELS[auto.size][locale]}
                                          </span>
                                        </span>
                                      ) : null}
                                    </span>
                                  </label>
                                  <span className="file-opt__tools">
                                    <button
                                      type="button"
                                      className="icon-btn icon-btn-sm"
                                      title={copy.preview}
                                      aria-label={`${copy.preview} — ${file.filename}`}
                                      onClick={() =>
                                        setPreviewTarget({
                                          signature: suggestion.signature,
                                          id: file.id,
                                          kind,
                                          filename: file.filename,
                                          sizeBytes: file.sizeBytes,
                                          width: file.width,
                                          height: file.height,
                                          mimeType: file.mimeType,
                                          category: suggestion.category,
                                          preset: suggestion.preset,
                                        })
                                      }
                                    >
                                      <EyeIcon size={14} />
                                    </button>
                                    <button
                                      type="button"
                                      className="icon-btn icon-btn-sm"
                                      title={
                                        downloadState === 'done' ? copy.downloaded : copy.download
                                      }
                                      aria-label={`${copy.download} — ${file.filename}`}
                                      disabled={downloadState === 'working'}
                                      onClick={() => void downloadFile(file.id, kind)}
                                    >
                                      {downloadState === 'working' ? (
                                        <span className="spinner spinner-ink" />
                                      ) : downloadState === 'done' ? (
                                        <CheckIcon size={14} className="text-ok" />
                                      ) : (
                                        <DownloadIcon size={14} />
                                      )}
                                    </button>
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <p className="doc-card__empty">{copy.docNoneOnProfile}</p>
                        )}

                        {/*
                         * An override is not in the list above, so it is named here or nowhere.
                         * Reverting drops back to no attachment, which is where a suggestion
                         * card starts — the suggestions themselves are still right there to tick.
                         */}
                        {chosen?.manual ? (
                          <ChosenFileCard
                            choice={chosen}
                            badge={copy.yourPick}
                            clearLabel={copy.useSuggestion}
                            onClear={() => clearAttachment(suggestion.signature)}
                            copy={copy}
                          />
                        ) : null}

                        {chosen ? fitCardFor(suggestion.signature) : null}

                        {customer ? (
                          <div className="doc-card__actions">
                            <button
                              type="button"
                              className="btn-secondary btn-sm"
                              disabled={!docField}
                              onClick={() => setPicker({ slot: slotFor(docField, suggestion) })}
                            >
                              <FolderIcon size={13} />
                              {copy.chooseFromProfile}
                            </button>
                            <button
                              type="button"
                              className="btn-ghost btn-sm"
                              onClick={() =>
                                void send({
                                  type: 'OPEN_DASHBOARD',
                                  path: documentToolPath(
                                    suggestion.category,
                                    customer.id,
                                    suggestion.preset?.code ?? null,
                                  ),
                                })
                              }
                            >
                              <ExternalIcon size={13} />
                              {copy.prepareInStudio}
                            </button>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </section>
            ) : null}

            {/*
             * Upload boxes the server had nothing to say about — an unlabelled input, a label
             * in a script the category words do not cover, or a portal's own catch-all "any
             * other supporting document". There is no suggestion to offer, but the operator can
             * still put a file in one, and cannot do that at all if the box is never listed.
             */}
            {unmatchedUploads.length > 0 && customer ? (
              <section className="section">
                <div className="section-head">
                  <h2 className="section-title">
                    <PaperclipIcon size={13} />
                    {copy.sectionOtherUploads}
                    <span className="count">{unmatchedUploads.length}</span>
                  </h2>
                </div>
                <div className="stack-sm">
                  {unmatchedUploads.map((field) => {
                    const chosen = attachments[field.signature];
                    const acceptPhrase = describeAccept(field.accept);
                    const pageStated = describeUploadConstraints(field.uploadConstraints);
                    const category = inferFileFieldCategory(field);

                    return (
                      <div key={field.signature} className="doc-card">
                        <div className="doc-card__head">
                          <CategoryIcon category={category} />
                          <span className="grow">
                            {/* Host-page text, rendered as text — never as markup (§19.6). */}
                            <span className="doc-card__title truncate">
                              {fieldLabel(field, copy.unnamedField)}
                            </span>
                            <span className="doc-card__req">
                              {copy.nothingSuggested}
                              {acceptPhrase ? ` ${copy.itAccepts(acceptPhrase)}` : ''}
                            </span>
                            {pageStated ? (
                              <span className="doc-card__req truncate" title={pageStated}>
                                {copy.pageSays(pageStated)}
                              </span>
                            ) : null}
                          </span>
                          <span className="badge badge-muted">{copy.catUpload}</span>
                        </div>

                        {chosen ? (
                          <ChosenFileCard
                            choice={chosen}
                            badge={copy.selectedBadge}
                            clearLabel={copy.remove}
                            onClear={() => clearAttachment(field.signature)}
                            copy={copy}
                          />
                        ) : null}

                        {chosen ? fitCardFor(field.signature) : null}

                        <div className="doc-card__actions">
                          <button
                            type="button"
                            className="btn-secondary btn-sm"
                            onClick={() => setPicker({ slot: slotFor(field) })}
                          >
                            <FolderIcon size={13} />
                            {chosen ? copy.chooseDifferent : copy.chooseFromProfile}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ) : null}

            {unrecognised.length > 0 ? (
              <details className="card fold" open={fillable.length === 0 ? true : undefined}>
                <summary>{teachCopy.unrecognised(unrecognised.length)}</summary>
                <p className="tiny muted" style={{ margin: '6px 0 8px' }}>
                  {teachCopy.unrecognisedHelp}
                </p>
                <div className="stack-sm">
                  {unrecognised.map((mapping) => {
                    const field = fieldBySignature.get(mapping.signature);
                    const label = fieldLabel(field, copy.unnamedField);
                    return (
                      <div key={mapping.signature}>
                        <div className="spread small">
                          {/* Host-page text, rendered as text — never as markup (§19.6). */}
                          <span className="truncate">{label}</span>
                          {teaching === mapping.signature ? null : (
                            <button
                              type="button"
                              className="btn-secondary btn-xs"
                              disabled={remapping}
                              onClick={() => {
                                setTeachNotice(null);
                                setTeaching(mapping.signature);
                              }}
                            >
                              <PencilIcon size={12} />
                              {teachCopy.teach}
                            </button>
                          )}
                        </div>
                        {teaching === mapping.signature ? (
                          <TeachFieldCard
                            signature={mapping.signature}
                            boxLabel={label}
                            current={null}
                            locale={locale}
                            onSaved={onTaught}
                            onCancel={() => setTeaching(null)}
                          />
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </details>
            ) : null}

            {missingFromProfile.length > 0 ? (
              <details className="card fold">
                <summary>{copy.notInProfile(missingFromProfile.length)}</summary>
                <p className="tiny muted" style={{ margin: '6px 0 8px' }}>
                  {copy.notInProfileHelp}
                </p>
                <div className="stack-sm">
                  {missingFromProfile.map((mapping) => (
                    <div key={mapping.signature} className="spread small">
                      {/* Host-page text, rendered as text — never as markup (§19.6). */}
                      <span className="truncate">
                        {fieldLabel(fieldBySignature.get(mapping.signature), copy.unnamedField)}
                      </span>
                      <span className="tiny muted truncate">
                        {friendlyFieldName(mapping.customerField, locale) ?? ''}
                      </span>
                    </div>
                  ))}
                </div>
              </details>
            ) : null}
          </>
        ) : null}

        {stage === 'done' && results ? (
          <>
            <div className="done-hero">
              {failedCount > 0 || filledCount === 0 ? (
                <SuccessBadge partial />
              ) : (
                <div className="done-art">
                  <Illustration name="form-filled" />
                  <SuccessBadge partial={false} />
                </div>
              )}
              <h2 className="done-title">{copy.doneTitle}</h2>
              <p className="small muted">{copy.doneSub(filledCount, totalResults)}</p>
              <div
                className="meter meter-lg"
                role="img"
                aria-label={copy.doneSub(filledCount, totalResults)}
              >
                <span
                  style={{
                    width: totalResults === 0 ? '0%' : `${(filledCount / totalResults) * 100}%`,
                  }}
                />
              </div>
              <div className="stat-grid">
                <div className="stat stat-ok">
                  <div className="stat-value">{filledCount}</div>
                  <div className="stat-label">{copy.filled}</div>
                </div>
                <div className="stat">
                  <div className="stat-value muted">{skippedCount}</div>
                  <div className="stat-label">{copy.skipped}</div>
                </div>
                <div className={`stat${failedCount > 0 ? ' stat-danger' : ''}`}>
                  <div className="stat-value">{failedCount}</div>
                  <div className="stat-label">{copy.failed}</div>
                </div>
              </div>
            </div>

            {/*
             * A failed row is mostly an upload box whose file could not be attached. Naming it
             * matters more than the count does: a ticked document the operator hears nothing
             * about reads as attached, and the application goes in incomplete.
             */}
            {failedCount > 0 ? (
              <div className="notice notice-danger">
                <AlertIcon size={14} />
                <span>
                  <strong>{copy.failedList}</strong>
                  {results
                    .filter((result) => result.action === 'failed')
                    .map((result) => (
                      <span
                        key={result.signature}
                        className="truncate"
                        style={{ display: 'block' }}
                      >
                        • {fieldLabel(fieldBySignature.get(result.signature), copy.unnamedField)}
                      </span>
                    ))}
                </span>
              </div>
            ) : null}

            <div className="card checklist">
              <p className="checklist__title">
                <ShieldIcon size={14} />
                {copy.nextStepsTitle}
              </p>
              <ol>
                <li>{copy.nextCheck}</li>
                <li>{copy.nextCaptcha}</li>
                <li>{copy.nextSubmit}</li>
              </ol>
            </div>

            {results.some((result) => result.action === 'skipped' && result.skipReason) ? (
              <details className="card fold">
                <summary>
                  {copy.skippedList} ({skippedCount})
                </summary>
                <div className="stack-sm" style={{ marginTop: 8 }}>
                  {results
                    .filter((result) => result.action === 'skipped' && result.skipReason)
                    .map((result) => (
                      <p key={result.signature} className="tiny muted truncate">
                        {fieldLabel(fieldBySignature.get(result.signature), copy.unnamedField)} —{' '}
                        {SKIP_REASON_LABELS[result.skipReason!][locale]}
                      </p>
                    ))}
                </div>
              </details>
            ) : null}

            {/*
             * Only `dependent_not_ready` is worth offering a retry for: it means the portal's
             * own dropdown had no options yet, which is exactly what picking the parent value
             * on the portal fixes. The others (no_mapping, captcha_field…) would not change.
             */}
            {retryableCount > 0 ? (
              <button
                type="button"
                className="btn-secondary btn-block"
                disabled={isRetryingSkipped}
                onClick={() => void retrySkipped()}
              >
                {isRetryingSkipped ? (
                  <>
                    <span className="spinner spinner-ink" />
                    {copy.refilling}
                  </>
                ) : (
                  <>
                    <RefreshIcon size={14} />
                    {copy.refillSkipped(retryableCount)}
                  </>
                )}
              </button>
            ) : null}

            <div className="next-page">
              <p className="small">{copy.stageDone(currentStage)}</p>
              <button
                type="button"
                className="btn-primary btn-block btn-lg"
                onClick={() => void scanNextStage()}
              >
                <ScanIcon size={17} />
                {copy.readNextPage(currentStage + 1)}
              </button>
            </div>

            {activeApplicationId ? (
              <div className="spread">
                <span className="badge badge-ok truncate">
                  <CheckIcon size={11} />
                  {copy.appLinked(activeApplicationId.slice(0, 8))}
                </span>
                <button
                  type="button"
                  className="btn-ghost btn-xs"
                  onClick={() =>
                    void send({
                      type: 'OPEN_DASHBOARD',
                      path: `/applications/${activeApplicationId}`,
                    })
                  }
                >
                  <ExternalIcon size={12} />
                  {copy.view}
                </button>
              </div>
            ) : customer?.isRoaming ? (
              /*
               * A roaming grant unlocks the citizen's profile and files, never applications
               * (migration 0024): the row would belong to their home centre, which a visiting
               * centre cannot write to, and the server answers 404.
               */
              <p className="small muted">{copy.roamingNoApp}</p>
            ) : (
              <button
                type="button"
                className="btn-secondary btn-block"
                onClick={() => void saveApplication()}
              >
                <FolderIcon size={14} />
                {copy.saveApplication}
              </button>
            )}

            <button
              type="button"
              className="btn-ghost btn-block"
              onClick={() => setStage('reviewing')}
            >
              {copy.backToReview}
            </button>
          </>
        ) : null}

        {proposal ? (
          <button
            type="button"
            className="link-btn link-btn-muted"
            disabled={reported}
            onClick={async () => {
              const response = await send({
                type: 'REPORT_FORM',
                note: 'Reported from the review panel',
                includeScreenshot: false,
              });
              if (response.ok) setReported(true);
            }}
          >
            <FlagIcon size={13} />
            {reported ? copy.reported : copy.report}
          </button>
        ) : null}
      </div>

      {/* Pinned to the bottom so the one button that matters is never scrolled away. */}
      {proposal && (stage === 'reviewing' || stage === 'filling') ? (
        <div className="action-bar">
          <button
            type="button"
            className="btn-primary btn-block btn-lg"
            // A page that only asks for documents is still worth one press.
            // Not while a file is still being fitted: the original would go in its place.
            disabled={
              (approved.size === 0 && attachingCount === 0) || stage === 'filling' || fitting
            }
            onClick={() => void fill()}
          >
            {stage === 'filling' ? (
              <>
                <span className="spinner" />
                {attachingCount > 0 ? copy.fillingAttaching : copy.filling}
              </>
            ) : fitting ? (
              <>
                <span className="spinner" />
                {copy.fitting}
              </>
            ) : (
              <>
                <CheckIcon size={17} />
                {fillLabel}
              </>
            )}
          </button>
          <p className="action-bar__note">
            <ShieldIcon size={12} />
            {copy.fillNote}
          </p>
        </div>
      ) : null}

      {previewTarget ? (
        <DocumentPreviewModal
          target={previewTarget}
          customerId={customer?.id ?? null}
          attached={attachments[previewTarget.signature]?.id === previewTarget.id}
          attachDisabledReason={attachRejection(
            fieldBySignature.get(previewTarget.signature)?.accept,
            previewTarget,
            copy,
          )}
          onToggleAttach={() =>
            chooseAttachment(previewTarget.signature, {
              id: previewTarget.id,
              kind: previewTarget.kind,
              filename: previewTarget.filename,
              sizeBytes: previewTarget.sizeBytes,
              mimeType: previewTarget.mimeType,
              manual: false,
            })
          }
          onClose={() => setPreviewTarget(null)}
        />
      ) : null}

      {picker && customer ? (
        <CustomerDocumentPickerModal
          customerId={customer.id}
          slot={picker.slot}
          selectedId={picker.slot ? (attachments[picker.slot.signature]?.id ?? null) : null}
          locale={locale}
          onSelect={(doc) => {
            if (!picker.slot) return;
            const { signature } = picker.slot;
            /*
             * A pick that happens to be one of this box's own suggestions is not an override —
             * it ticks the row already on screen. Marking it manual anyway would name the same
             * file twice, once in the list and once in an "Override" card above it.
             */
            const suggested = (proposal?.documentSuggestions ?? [])
              .find((suggestion) => suggestion.signature === signature)
              ?.suggestions.some((file) => file.id === doc.id);
            chooseAttachment(signature, {
              ...choiceFromDocument(doc),
              manual: suggested !== true,
            });
          }}
          onClear={() => {
            if (picker.slot) clearAttachment(picker.slot.signature);
          }}
          onClose={() => setPicker(null)}
        />
      ) : null}
    </div>
  );
}
