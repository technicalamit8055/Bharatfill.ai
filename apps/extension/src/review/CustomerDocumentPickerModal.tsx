import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  fileMatchesAccept,
  type DocumentCategory,
  type DocumentPresetSummary,
} from '@assistigo/form-engine';
import { send } from '../shared/send';
import { DocumentPreviewModal, type PreviewTarget } from './DocumentPreviewModal';
import {
  AlertIcon,
  CheckIcon,
  CloseIcon,
  DownloadIcon,
  EyeIcon,
  FileTextIcon,
  FolderIcon,
  GradCapIcon,
  IdCardIcon,
  ImageIcon,
  PortraitIcon,
  SearchIcon,
  ShieldIcon,
  SignatureIcon,
} from '../shared/Brand';
import { copyFor, type Copy, type Locale } from '../shared/i18n';
import type { CustomerDocument } from '../shared/messages';

/**
 * The upload box a pick is being made for, or `null` to browse the vault with nothing to attach
 * to. Everything here is metadata the latest detection already reported — `accept` is the
 * portal's own word on what it will take, and it is the only thing that can veto a manual pick.
 */
export type PickerSlot = {
  signature: string;
  label: string;
  accept: string | null;
  /** What the matcher inferred this box wants, when it could infer anything. */
  category: DocumentCategory | null;
  preset: DocumentPresetSummary | null;
};

/**
 * The chip groups, in the order they are shown. Labels come from the locale's copy
 * (`copy.vault.groups`), so a missing Hindi label is a compile error.
 */
const GROUP_KEYS = ['all', 'identity', 'education', 'media', 'other'] as const;

type GroupKey = (typeof GROUP_KEYS)[number];
type FileGroupKey = Exclude<GroupKey, 'all'>;

const IDENTITY_TYPES = new Set([
  'aadhaar_like',
  'pan',
  'voter_id',
  'residence_certificate',
  'caste_certificate',
  'income_certificate',
]);
const EDUCATION_TYPES = new Set(['marksheet_10', 'marksheet_12', 'marksheet_graduation']);

/**
 * Which chip a file sits under.
 *
 * `documentType` wins over `toolType` when both are known: a passport photo cropped out of an
 * Aadhaar scan carries `toolType: 'photo'` but belongs under Identity, which is where an
 * operator looking for the customer's Aadhaar will look for it.
 */
function documentGroup(doc: CustomerDocument): FileGroupKey {
  const type = doc.documentType;
  if (type) {
    if (IDENTITY_TYPES.has(type)) return 'identity';
    if (EDUCATION_TYPES.has(type)) return 'education';
    if (type === 'photo' || type === 'signature') return 'media';
    return 'other';
  }
  if (doc.toolType === 'photo' || doc.toolType === 'signature') return 'media';
  return 'other';
}

/**
 * `documents.document_type` in the operator's language, or null for a type this build does not
 * know. A local copy in `i18n.ts` rather than `DOCUMENT_TYPE_LABELS` from `@assistigo/core`:
 * that barrel also carries the customer schema, billing plans and scheme catalogue, which are
 * not worth putting into the side panel bundle for one label map.
 */
export function documentTypeName(type: string | null | undefined, copy: Copy): string | null {
  if (!type) return null;
  return (copy.vault.docTypes as Record<string, string | undefined>)[type] ?? null;
}

/** What the file is, in the operator's words: its classified type, or what tool prepared it. */
function documentTypeLabel(doc: CustomerDocument, copy: Copy): string {
  const fromType = documentTypeName(doc.documentType, copy);
  if (fromType) return fromType;
  const fromTool = doc.toolType
    ? (copy.vault.toolTypes as Record<string, string | undefined>)[doc.toolType]
    : undefined;
  return fromTool ?? copy.vault.documentFallback;
}

/** The coloured tile on each card: what kind of paper this is, at a glance. */
function FileTile({ doc, chosen }: { doc: CustomerDocument; chosen: boolean }) {
  const group = documentGroup(doc);
  const isSignature = doc.documentType === 'signature' || doc.toolType === 'signature';
  const tone = group === 'media' ? (isSignature ? 'sign' : 'photo') : group;

  let icon: ReactNode;
  if (group === 'identity') icon = <IdCardIcon size={20} />;
  else if (group === 'education') icon = <GradCapIcon size={20} />;
  else if (isSignature) icon = <SignatureIcon size={20} />;
  else if (group === 'media') icon = <PortraitIcon size={20} />;
  else if (doc.mimeType.startsWith('image/')) icon = <ImageIcon size={20} />;
  else icon = <FileTextIcon size={20} />;

  return (
    <span className={`vtile vtile-${tone}`} aria-hidden="true">
      {icon}
      {chosen ? (
        <span className="vtile__check">
          <CheckIcon size={10} />
        </span>
      ) : null}
    </span>
  );
}

function GroupIcon({ group }: { group: GroupKey }) {
  if (group === 'identity') return <IdCardIcon size={13} />;
  if (group === 'education') return <GradCapIcon size={13} />;
  if (group === 'media') return <PortraitIcon size={13} />;
  if (group === 'other') return <FileTextIcon size={13} />;
  return <FolderIcon size={13} />;
}

const MIME_GROUP_NOUN: Record<string, string> = {
  image: 'images',
  video: 'videos',
  audio: 'audio files',
  application: 'files',
};

/**
 * The file types an upload box says it takes, read back as a phrase: "images", "PDF",
 * "JPG or PNG". Null when the attribute says nothing usable — which is also exactly when
 * `fileMatchesAccept` accepts everything, so there is nothing to report to the operator.
 */
export function describeAccept(accept: string | null | undefined): string | null {
  const tokens = (accept ?? '')
    .split(',')
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean);

  const names: string[] = [];
  for (const token of tokens) {
    if (token === '*' || token === '*/*') return null;
    if (token.endsWith('/*')) {
      const group = token.slice(0, -2);
      names.push(MIME_GROUP_NOUN[group] ?? `${group} files`);
    } else if (token.startsWith('.')) {
      names.push(token.slice(1).toUpperCase());
    } else if (token.includes('/')) {
      names.push((token.split('/')[1] ?? '').replace(/^x-/, '').toUpperCase());
    }
    // Anything else is a malformed token, which `fileMatchesAccept` also ignores.
  }

  const unique = Array.from(new Set(names.filter(Boolean)));
  if (unique.length === 0) return null;
  if (unique.length === 1) return unique[0]!;
  return `${unique.slice(0, -1).join(', ')} or ${unique[unique.length - 1]!}`;
}

/**
 * Why an upload box would refuse this file, in the operator's words — or null when it would take
 * it. The box's own `accept` attribute is the authority, here and again in the content script.
 */
export function attachRejection(
  accept: string | null | undefined,
  file: { filename: string; mimeType: string },
  copy: Copy = copyFor('en'),
): string | null {
  if (fileMatchesAccept(accept, file)) return null;
  const phrase = describeAccept(accept);
  return phrase ? copy.vault.takesOnly(phrase) : copy.vault.wrongType;
}

/** Which preview surface a file gets. The slot's own category breaks a tie between image kinds. */
function previewCategory(
  doc: CustomerDocument,
  slotCategory: DocumentCategory | null,
): DocumentCategory {
  if (doc.toolType === 'photo' || doc.toolType === 'signature') return doc.toolType;
  if (doc.documentType === 'photo' || doc.documentType === 'signature') return doc.documentType;
  if (doc.mimeType.startsWith('image/')) {
    return slotCategory === 'signature' ? 'signature' : 'photo';
  }
  return 'pdf';
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function formatDate(iso: string, locale: Locale): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(locale === 'hi' ? 'hi-IN' : 'en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Customer document picker and manual fallback (spec §7.4.5).
 *
 * The automated matcher ranks a handful of files per upload box and is right most of the time.
 * This is the other times: the citizen would rather use their Voter ID than the Aadhaar that
 * ranked first, the box is labelled "any other supporting document" so no category could be
 * inferred and no suggestion was offered at all, or the operator is on a step of a multi-page
 * form the matcher never saw. Every file on the profile is listed, and any of them can be put
 * into any detected upload box.
 *
 * The one thing the operator cannot override is the portal's own `accept` attribute. A file the
 * box would reject stays listed, previewable and downloadable — it can still be uploaded by hand
 * — but it cannot be ticked, because attaching it would only produce a `file_type_rejected` skip
 * at fill time, and the operator would find that out after pressing Fill instead of before.
 *
 * No thumbnails, on purpose: each preview mints an audited signed URL, so drawing every card's
 * image would log an access to every file on the profile just for opening the vault. The
 * coloured type tile says what a file is; "View" fetches the bytes for one file the operator
 * actually wants to look at.
 */
export function CustomerDocumentPickerModal({
  customerId,
  slot,
  selectedId,
  locale,
  onSelect,
  onClear,
  onClose,
}: {
  customerId: string;
  /** Null browses the vault read-only, with no upload box to assign anything to. */
  slot: PickerSlot | null;
  selectedId: string | null;
  locale: Locale;
  onSelect: (doc: CustomerDocument) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const copy = copyFor(locale);
  const t = copy.vault;
  const [documents, setDocuments] = useState<CustomerDocument[] | null>(null);
  const [loadError, setLoadError] = useState<'locked' | 'failed' | null>(null);
  const [group, setGroup] = useState<GroupKey>('all');
  const [query, setQuery] = useState('');
  const [preview, setPreview] = useState<PreviewTarget | null>(null);
  const [downloadStates, setDownloadStates] = useState<Record<string, 'working' | 'done'>>({});

  useEffect(() => {
    let cancelled = false;
    setDocuments(null);
    setLoadError(null);

    void send<{ documents: CustomerDocument[] }>({
      type: 'LIST_CUSTOMER_DOCUMENTS',
      customerId,
    }).then((response) => {
      if (cancelled) return;
      if (response.ok) {
        setDocuments(response.data.documents);
        return;
      }
      // Told apart because they ask different things of the operator: a locked roaming customer
      // needs the citizen's consent, everything else needs another try.
      setLoadError(response.error === 'roaming_access_locked' ? 'locked' : 'failed');
    });

    return () => {
      cancelled = true;
    };
  }, [customerId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // The preview sits on top of this dialog, so it is what Escape closes first.
      if (preview) setPreview(null);
      else onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, preview]);

  const counts = useMemo(() => {
    const tally = new Map<GroupKey, number>();
    for (const doc of documents ?? []) {
      tally.set('all', (tally.get('all') ?? 0) + 1);
      const key = documentGroup(doc);
      tally.set(key, (tally.get(key) ?? 0) + 1);
    }
    return tally;
  }, [documents]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (documents ?? []).filter((doc) => {
      if (group !== 'all' && documentGroup(doc) !== group) return false;
      if (needle === '') return true;
      return (
        doc.filename.toLowerCase().includes(needle) ||
        documentTypeLabel(doc, copy).toLowerCase().includes(needle) ||
        // The English name too, so "aadhaar" still finds it with the panel in Hindi.
        documentTypeLabel(doc, copyFor('en')).toLowerCase().includes(needle)
      );
    });
  }, [documents, group, query, copy]);

  /**
   * Picking for a box, the files it would refuse move out of the way into a closed fold at the
   * bottom: they stay one tap away (to view, or to upload by hand), but the files that fit are
   * the ones the operator sees first.
   */
  const { fits, misfits } = useMemo(() => {
    if (!slot) return { fits: visible, misfits: [] as CustomerDocument[] };
    const fit: CustomerDocument[] = [];
    const misfit: CustomerDocument[] = [];
    for (const doc of visible) (fileMatchesAccept(slot.accept, doc) ? fit : misfit).push(doc);
    return { fits: fit, misfits: misfit };
  }, [slot, visible]);

  /**
   * "All" with no search reads as a tidy shelf: one titled section per group. Any narrowing —
   * a chip or a search — is already a single answer, so it is shown as one plain list.
   */
  const sections = useMemo(() => {
    if (group !== 'all' || query.trim() !== '') return [{ key: null, docs: fits }];
    return GROUP_KEYS.filter((key): key is FileGroupKey => key !== 'all')
      .map((key) => ({ key, docs: fits.filter((doc) => documentGroup(doc) === key) }))
      .filter((section) => section.docs.length > 0);
  }, [group, query, fits]);

  const acceptPhrase = slot ? describeAccept(slot.accept) : null;

  /** Why this file cannot go into this box, or null when it can — and in vault mode, never. */
  const rejectionFor = (doc: CustomerDocument): string | null =>
    slot ? attachRejection(slot.accept, doc, copy) : null;

  const download = async (doc: CustomerDocument) => {
    setDownloadStates((current) => ({ ...current, [doc.id]: 'working' }));
    const response =
      doc.kind === 'derivative'
        ? await send({ type: 'DOWNLOAD_DERIVATIVE', derivativeId: doc.id })
        : await send({ type: 'DOWNLOAD_DOCUMENT', documentId: doc.id });

    if (!response.ok) {
      setDownloadStates((current) => {
        const next = { ...current };
        delete next[doc.id];
        return next;
      });
      return;
    }

    setDownloadStates((current) => ({ ...current, [doc.id]: 'done' }));
    setTimeout(() => {
      setDownloadStates((current) => {
        const next = { ...current };
        delete next[doc.id];
        return next;
      });
    }, 2500);
  };

  const openPreview = (doc: CustomerDocument) =>
    setPreview({
      id: doc.id,
      kind: doc.kind,
      filename: doc.filename,
      sizeBytes: doc.sizeBytes,
      width: doc.width,
      height: doc.height,
      mimeType: doc.mimeType,
      category: previewCategory(doc, slot?.category ?? null),
      preset: slot?.preset ?? null,
    });

  const previewedDocument = preview
    ? ((documents ?? []).find((doc) => doc.id === preview.id) ?? null)
    : null;
  const previewRejection = previewedDocument ? rejectionFor(previewedDocument) : null;

  const renderCard = (doc: CustomerDocument) => {
    const rejection = rejectionFor(doc);
    const chosen = selectedId === doc.id;
    const downloadState = downloadStates[doc.id];
    const typeLabel = documentTypeLabel(doc, copy);
    const showDimensions = documentGroup(doc) === 'media' && doc.width && doc.height;

    return (
      <article
        key={`${doc.kind}:${doc.id}`}
        className={`vcard${chosen ? ' vcard-on' : ''}${rejection ? ' vcard-off' : ''}`}
      >
        <button
          type="button"
          className="vcard__main"
          aria-label={t.viewFile(typeLabel)}
          onClick={() => openPreview(doc)}
        >
          <FileTile doc={doc} chosen={chosen} />
          <span className="vcard__text">
            <span className="vcard__title">{typeLabel}</span>
            {/* Stored filename, rendered as text — never as markup. */}
            <span className="vcard__file" title={doc.filename}>
              {doc.filename}
            </span>
            <span className="vcard__meta">
              <span>{formatSize(doc.sizeBytes)}</span>
              {showDimensions ? (
                <span>
                  {doc.width}×{doc.height}
                </span>
              ) : null}
              <span>{formatDate(doc.createdAt, locale)}</span>
              {doc.kind === 'derivative' ? (
                <span className="vcard__ready">
                  <CheckIcon size={10} />
                  {t.portalReady}
                </span>
              ) : null}
            </span>
          </span>
        </button>

        {rejection ? (
          <p className="vcard__warn">
            <AlertIcon size={12} />
            {rejection}
          </p>
        ) : null}

        <div className="vcard__actions">
          <button type="button" className="vbtn" onClick={() => openPreview(doc)}>
            <EyeIcon size={14} />
            {t.view}
          </button>
          <button
            type="button"
            className="vbtn"
            disabled={downloadState === 'working'}
            onClick={() => void download(doc)}
          >
            {downloadState === 'working' ? (
              <span className="spinner spinner-ink" />
            ) : downloadState === 'done' ? (
              <CheckIcon size={14} />
            ) : (
              <DownloadIcon size={14} />
            )}
            {downloadState === 'done' ? t.saved : t.download}
          </button>

          {slot && !rejection ? (
            <button
              type="button"
              className={`vbtn vbtn-use${chosen ? ' vbtn-chosen' : ''}`}
              aria-pressed={chosen}
              onClick={() => (chosen ? onClear() : onSelect(doc))}
            >
              <CheckIcon size={14} />
              {chosen ? t.selected : t.useFile}
            </button>
          ) : null}
        </div>
      </article>
    );
  };

  const total = documents?.length ?? 0;

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="modal-dialog picker-dialog vault"
        role="dialog"
        aria-modal="true"
        aria-label={slot ? `${t.slotTitle}: ${slot.label}` : t.title}
        lang={locale}
      >
        <div className="vault-head">
          <span className="vault-head__icon" aria-hidden="true">
            <FolderIcon size={20} />
          </span>
          <span className="vault-head__text">
            <span className="vault-head__title">{slot ? t.slotTitle : t.title}</span>
            {/* Host-page text, rendered as text — never as markup (§19.6). */}
            <span className="vault-head__sub">
              {slot ? slot.label : documents === null ? t.opening : t.fileCount(total)}
            </span>
          </span>
          <button type="button" className="vault-close" aria-label={t.close} onClick={onClose}>
            <CloseIcon size={16} />
          </button>
        </div>

        {/* Nothing to search or sort until there are files — loading and empty stay calm. */}
        {total > 0 ? (
          <div className="vault-controls">
            <label className="vault-search">
              <SearchIcon size={16} />
              <input
                type="search"
                value={query}
                placeholder={t.search}
                aria-label={t.searchLabel}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>

            <div className="vault-chips" role="tablist" aria-label={t.groupsLabel}>
              {GROUP_KEYS.map((key) => {
                const count = counts.get(key) ?? 0;
                // Empty groups are noise; "All" stays put so the row never collapses to nothing.
                if (key !== 'all' && count === 0) return null;
                const on = group === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    className={`vchip vchip-${key}${on ? ' vchip-on' : ''}`}
                    onClick={() => setGroup(key)}
                  >
                    <GroupIcon group={key} />
                    {t.groups[key]}
                    <span className="vchip__count">{count}</span>
                  </button>
                );
              })}
            </div>

            {slot && acceptPhrase ? (
              <p className="vault-accepts">
                <FileTextIcon size={12} />
                {t.takes(acceptPhrase)}
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="modal-body vault-body">
          {loadError ? (
            <div className="notice notice-danger">
              <AlertIcon size={13} />
              <span>{loadError === 'locked' ? t.lockedError : t.loadError}</span>
            </div>
          ) : documents === null ? (
            <div className="vault-skeleton" aria-busy="true" aria-label={t.opening}>
              {[0, 1, 2].map((index) => (
                <div key={index} className="vault-skeleton__card">
                  <span className="vault-skeleton__tile" />
                  <span className="vault-skeleton__lines">
                    <span />
                    <span />
                  </span>
                </div>
              ))}
            </div>
          ) : documents.length === 0 ? (
            <div className="vault-empty">
              <span className="vault-empty__art">
                <FolderIcon size={26} />
              </span>
              <p className="vault-empty__title">{t.emptyTitle}</p>
              <p className="vault-empty__body">{t.emptyBody}</p>
            </div>
          ) : visible.length === 0 ? (
            <div className="vault-empty">
              <span className="vault-empty__art">
                <SearchIcon size={24} />
              </span>
              <p className="vault-empty__title">{t.noMatchTitle}</p>
              <p className="vault-empty__body">{t.noMatchBody}</p>
            </div>
          ) : (
            <>
              {fits.length === 0 ? (
                <p className="vault-accepts vault-nonefit">
                  <AlertIcon size={13} />
                  {t.noneFit}
                </p>
              ) : (
                sections.map((section) => (
                  <section key={section.key ?? 'list'} className="vault-section">
                    {section.key ? (
                      <h3 className={`vault-section__title vault-section__title-${section.key}`}>
                        <GroupIcon group={section.key} />
                        {t.groups[section.key]}
                        <span className="vault-section__count">{section.docs.length}</span>
                      </h3>
                    ) : null}
                    <div className="vault-list">{section.docs.map(renderCard)}</div>
                  </section>
                ))
              )}

              {misfits.length > 0 ? (
                <details className="vault-fold" open={fits.length === 0}>
                  <summary>
                    <AlertIcon size={13} />
                    {t.wontTake(misfits.length)}
                  </summary>
                  <div className="vault-list">{misfits.map(renderCard)}</div>
                </details>
              ) : null}
            </>
          )}
        </div>

        <div className="vault-foot">
          <p className="vault-foot__note">
            <ShieldIcon size={13} />
            {t.note}
          </p>
          <span className="vault-foot__actions">
            {slot && selectedId ? (
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => {
                  onClear();
                  onClose();
                }}
              >
                {t.clearPick}
              </button>
            ) : null}
            <button type="button" className="btn-primary btn-sm vault-done" onClick={onClose}>
              {t.done}
            </button>
          </span>
        </div>
      </div>

      {preview && previewedDocument ? (
        <DocumentPreviewModal
          target={preview}
          customerId={customerId}
          attached={selectedId === previewedDocument.id}
          attachDisabledReason={previewRejection}
          {...(slot
            ? {
                onToggleAttach: () =>
                  selectedId === previewedDocument.id ? onClear() : onSelect(previewedDocument),
              }
            : {})}
          onClose={() => setPreview(null)}
        />
      ) : null}
    </div>
  );
}
