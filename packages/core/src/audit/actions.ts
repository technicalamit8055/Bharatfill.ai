/**
 * Audit action catalogue.
 * Master spec §19.5 (minimum audit events), §18.2 (audit_logs).
 *
 * Audit rows are insert-only. There is no update or delete policy for any role.
 */

export const AUDIT_SENSITIVITY = ['normal', 'sensitive', 'critical'] as const;
export type AuditSensitivity = (typeof AUDIT_SENSITIVITY)[number];

export const AUDIT_ACTOR_TYPES = ['user', 'extension', 'system', 'support', 'webhook'] as const;
export type AuditActorType = (typeof AUDIT_ACTOR_TYPES)[number];

export type AuditActionDef = {
  action: string;
  entityType: string;
  sensitivity: AuditSensitivity;
  description: string;
};

const define = <T extends readonly AuditActionDef[]>(actions: T) => actions;

export const AUDIT_ACTIONS = define([
  // --- auth / membership ---------------------------------------------------
  {
    action: 'auth.login_failed',
    entityType: 'user',
    sensitivity: 'sensitive',
    description: 'Failed sign-in attempt',
  },
  {
    action: 'auth.session_revoked',
    entityType: 'user',
    sensitivity: 'sensitive',
    description: 'Session revoked',
  },
  {
    // The password was replaced through the emailed recovery link. Never carries the password,
    // only how the change was authorised and how many other sessions were signed out with it.
    action: 'auth.password_changed',
    entityType: 'user',
    sensitivity: 'sensitive',
    description: 'Password changed',
  },
  {
    // Recorded when the operator authorises the browser extension from the dashboard, which is
    // the moment they grant it their session (docs/EXTENSION.md §3).
    action: 'extension.paired',
    entityType: 'user',
    sensitivity: 'sensitive',
    description: 'Browser extension paired with this account',
  },
  {
    action: 'member.invited',
    entityType: 'organization_member',
    sensitivity: 'sensitive',
    description: 'Member invited',
  },
  {
    action: 'member.accepted',
    entityType: 'organization_member',
    sensitivity: 'normal',
    description: 'Invitation accepted',
  },
  {
    action: 'member.removed',
    entityType: 'organization_member',
    sensitivity: 'sensitive',
    description: 'Member removed',
  },
  {
    action: 'member.role_changed',
    entityType: 'organization_member',
    sensitivity: 'critical',
    description: 'Member role changed',
  },

  // --- organization --------------------------------------------------------
  {
    action: 'organization.created',
    entityType: 'organization',
    sensitivity: 'normal',
    description: 'Organization created',
  },
  {
    action: 'organization.updated',
    entityType: 'organization',
    sensitivity: 'normal',
    description: 'Organization settings updated',
  },
  {
    action: 'organization.security_updated',
    entityType: 'organization',
    sensitivity: 'critical',
    description: 'Security settings changed',
  },
  {
    action: 'organization.ai_settings_updated',
    entityType: 'organization',
    sensitivity: 'critical',
    description: 'AI vendor settings changed',
  },
  {
    action: 'organization.deleted',
    entityType: 'organization',
    sensitivity: 'critical',
    description: 'Organization deleted',
  },

  // --- customers -----------------------------------------------------------
  {
    action: 'customer.created',
    entityType: 'customer',
    sensitivity: 'normal',
    description: 'Customer created',
  },
  {
    action: 'customer.updated',
    entityType: 'customer',
    sensitivity: 'normal',
    description: 'Customer updated',
  },
  {
    action: 'customer.deleted',
    entityType: 'customer',
    sensitivity: 'critical',
    description: 'Customer deleted',
  },
  {
    action: 'customer.sensitive_revealed',
    entityType: 'customer',
    sensitivity: 'critical',
    description: 'Sensitive field revealed',
  },
  // --- portal credential vault (0036, spec §19.7a) ------------------------------
  // `metadata` carries the portal key and which parts changed — never a login ID, password or
  // security answer.
  {
    action: 'customer.portal_credential_saved',
    entityType: 'customer',
    sensitivity: 'sensitive',
    description: 'Portal login saved to the customer vault',
  },
  {
    action: 'customer.portal_credential_deleted',
    entityType: 'customer',
    sensitivity: 'sensitive',
    description: 'Portal login removed from the customer vault',
  },
  {
    action: 'customer.portal_credential_revealed',
    entityType: 'customer',
    sensitivity: 'critical',
    description: 'Portal login detail revealed',
  },
  {
    // The extension typed the login ID and password into an allow-listed portal page.
    // `metadata.host` is the portal host, which is public; the page path is not kept.
    action: 'customer.portal_login_filled',
    entityType: 'customer',
    sensitivity: 'critical',
    description: 'Portal login filled by the extension',
  },
  {
    action: 'customer.portal_credential_slip_issued',
    entityType: 'customer',
    sensitivity: 'critical',
    description: 'Portal login slip printed or sent to the customer',
  },
  {
    action: 'customer.exported',
    entityType: 'customer',
    sensitivity: 'critical',
    description: 'Customer data exported',
  },

  // --- cross-centre roaming access (migration 0024) -------------------------
  // The only path in the product by which one tenant reads another tenant's citizen, so the
  // whole sequence is recorded — including the lookup that found nothing, because a pattern of
  // those is what an operator fishing for numbers looks like.
  {
    action: 'customer.roaming_lookup',
    entityType: 'customer',
    sensitivity: 'normal',
    description: 'Looked up a customer across the Assistigo network by mobile',
  },
  {
    action: 'customer.roaming_linked',
    entityType: 'customer_roaming_link',
    sensitivity: 'normal',
    description: 'Customer registered at another centre linked to this counter',
  },
  {
    action: 'customer.roaming_otp_requested',
    entityType: 'customer',
    sensitivity: 'sensitive',
    description: 'Consent OTP sent to a roaming customer',
  },
  {
    action: 'customer.roaming_approval_requested',
    entityType: 'customer',
    sensitivity: 'sensitive',
    description: 'Roaming customer asked to approve access in the BharatDoc app',
  },
  {
    action: 'customer.roaming_approval_denied',
    entityType: 'customer',
    sensitivity: 'normal',
    description: 'Roaming customer denied access in the BharatDoc app',
  },
  {
    // Critical: this is the moment another centre's citizen record becomes readable here.
    action: 'customer.roaming_access_granted',
    entityType: 'customer_access_grant',
    sensitivity: 'critical',
    description: 'Time-limited access to a roaming customer granted after consent',
  },
  {
    // The citizen locked the centre that created their record, from the BharatDoc app (0046).
    action: 'customer.citizen_locked',
    entityType: 'customer',
    sensitivity: 'sensitive',
    description: 'Customer locked this centre out of their profile in the BharatDoc app',
  },
  {
    action: 'customer.citizen_unlocked',
    entityType: 'customer',
    sensitivity: 'sensitive',
    description: 'Customer unlocked this centre in the BharatDoc app',
  },
  {
    // The citizen approved this centre and the operator joined their BharatDoc app account to
    // one of the centre's own customers, or added them as one (0053).
    action: 'customer.app_profile_linked',
    entityType: 'customer',
    sensitivity: 'sensitive',
    description: 'BharatDoc app account joined to a customer profile at this centre',
  },
  {
    action: 'customer.roaming_access_revoked',
    entityType: 'customer_access_grant',
    sensitivity: 'sensitive',
    description: 'Roaming access session ended early',
  },
  {
    action: 'customer.roaming_access_expired',
    entityType: 'customer_access_grant',
    sensitivity: 'normal',
    description: 'Roaming access session expired on its timer',
  },

  // --- Citizen Vault bridge (migration 0038, docs/VAULT_BRIDGE_DESIGN.md) ------
  // The centre's side of the story. The citizen's side — which documents were opened — is
  // vault_access_events, which the citizen can read. Neither ever carries the mobile number,
  // the code, the citizen's name or a document title.
  {
    // Every lookup, including one for a number with no vault: a run of these is fishing.
    action: 'vault.lookup',
    entityType: 'vault_access_request',
    sensitivity: 'sensitive',
    description: 'Asked a citizen for vault access by mobile number',
  },
  {
    action: 'vault.unlock_failed',
    entityType: 'vault_access_request',
    sensitivity: 'sensitive',
    description: 'Wrong or expired citizen share code entered',
  },
  {
    // Critical: the moment a citizen's documents become readable at this counter.
    action: 'vault.grant_created',
    entityType: 'vault_access_grant',
    sensitivity: 'critical',
    description: 'Citizen granted this operator time-limited access to their vault',
  },
  {
    action: 'vault.grant_ended',
    entityType: 'vault_access_grant',
    sensitivity: 'normal',
    description: 'Operator finished with a citizen vault before it expired',
  },
  {
    action: 'vault.document_opened',
    entityType: 'vault_access_grant',
    sensitivity: 'sensitive',
    description: 'A citizen vault document was viewed or attached',
  },
  {
    // Critical: a copy now lives in this centre's own records, under its own retention.
    action: 'vault.copy_saved',
    entityType: 'document',
    sensitivity: 'critical',
    description: 'A citizen vault document was copied into a customer file with consent',
  },

  // --- documents -----------------------------------------------------------
  {
    action: 'document.uploaded',
    entityType: 'document',
    sensitivity: 'sensitive',
    description: 'Document uploaded',
  },
  {
    action: 'document.downloaded',
    entityType: 'document',
    sensitivity: 'sensitive',
    description: 'Signed URL issued for a document',
  },
  {
    action: 'document.deleted',
    entityType: 'document',
    sensitivity: 'critical',
    description: 'Document deleted',
  },
  {
    action: 'extraction.completed',
    entityType: 'document_extraction',
    sensitivity: 'normal',
    description: 'OCR extraction completed',
  },
  {
    action: 'extraction.accepted',
    entityType: 'document_extraction',
    sensitivity: 'sensitive',
    description: 'Extracted fields accepted into the profile',
  },
  {
    action: 'extraction.rejected',
    entityType: 'document_extraction',
    sensitivity: 'normal',
    description: 'Extracted fields rejected',
  },
  {
    action: 'derivative.created',
    entityType: 'document_derivative',
    sensitivity: 'normal',
    description: 'Prepared file generated',
  },

  // --- walk-in document drop (§9.1) ----------------------------------------
  {
    // Opening a drop session publishes a code that, until it expires, lets anyone who can read
    // it send documents into this organization. Worth a row for that reason alone.
    action: 'drop_session.created',
    entityType: 'document_drop_session',
    sensitivity: 'sensitive',
    description: 'Walk-in document drop session opened',
  },
  {
    // The moment staged intake becomes customer data: a profile appears, documents are created
    // and extraction is queued. Critical because it is the only step that crosses that line.
    action: 'drop_session.converted',
    entityType: 'document_drop_session',
    sensitivity: 'critical',
    description: 'Walk-in drop session converted into a customer and documents',
  },
  {
    action: 'drop_session.discarded',
    entityType: 'document_drop_session',
    sensitivity: 'sensitive',
    description: 'Walk-in drop session discarded without intake',
  },
  {
    // Reading staged bytes before the citizen is a customer. Every other route to a document's
    // contents is audited (document.downloaded), and an identity document is no less sensitive
    // for sitting in staging — so previewing one is a row here too.
    action: 'drop_file.previewed',
    entityType: 'document_drop_file',
    sensitivity: 'sensitive',
    description: 'Signed URL issued for a staged walk-in drop file',
  },
  {
    // A visiting centre writing into a citizen's home organization under a consent grant. The
    // only write in the product that crosses a tenant boundary, so it is critical and carries
    // the grant it was performed under.
    action: 'drop_file.saved_to_roaming',
    entityType: 'customer',
    sensitivity: 'critical',
    description: 'Walk-in drop files saved to a roaming customer at their home centre',
  },

  // --- form filling --------------------------------------------------------
  {
    action: 'fill_session.started',
    entityType: 'fill_session',
    sensitivity: 'sensitive',
    description: 'Form detection started',
  },
  {
    action: 'fill_session.completed',
    entityType: 'fill_session',
    sensitivity: 'sensitive',
    description: 'Fields filled on a form',
  },
  {
    action: 'form_report.created',
    entityType: 'form_report',
    sensitivity: 'normal',
    description: 'Unsupported form reported',
  },
  {
    action: 'adapter.updated',
    entityType: 'portal_adapter',
    sensitivity: 'normal',
    description: 'Portal adapter changed',
  },
  {
    // An operator mapped a box the engine did not recognise (org override, §14.3 priority 2).
    // Metadata is the portal origin and customer field key only — never a value.
    action: 'field_mapping.taught',
    entityType: 'org_field_mapping',
    sensitivity: 'normal',
    description: 'Field mapping taught for this centre',
  },

  // --- applications --------------------------------------------------------
  {
    action: 'application.created',
    entityType: 'application',
    sensitivity: 'normal',
    description: 'Application created',
  },
  {
    action: 'application.updated',
    entityType: 'application',
    sensitivity: 'normal',
    description: 'Application updated',
  },
  {
    action: 'application.status_changed',
    entityType: 'application',
    sensitivity: 'normal',
    description: 'Application status changed',
  },
  {
    action: 'application.deleted',
    entityType: 'application',
    sensitivity: 'sensitive',
    description: 'Application deleted',
  },
  {
    action: 'application.document_updated',
    entityType: 'application_document',
    sensitivity: 'normal',
    description: 'Application document checklist updated',
  },
  {
    // Which fee lines changed, never the customer.
    action: 'application.fees_set',
    entityType: 'application',
    sensitivity: 'normal',
    description: 'Counter bill fees set',
  },
  {
    action: 'application.payment_recorded',
    entityType: 'application',
    sensitivity: 'normal',
    description: 'Counter payment recorded in the khata',
  },
  {
    // Money going back out of the drawer is what an owner reviews first.
    action: 'application.refund_recorded',
    entityType: 'application',
    sensitivity: 'sensitive',
    description: 'Counter refund recorded in the khata',
  },
  {
    action: 'application.bill_sent',
    entityType: 'application',
    sensitivity: 'normal',
    description: 'Counter bill sent to the customer on WhatsApp',
  },

  // --- billing -------------------------------------------------------------
  {
    action: 'billing.plan_changed',
    entityType: 'subscription',
    sensitivity: 'sensitive',
    description: 'Plan changed',
  },
  {
    action: 'billing.webhook_processed',
    entityType: 'subscription',
    sensitivity: 'normal',
    description: 'Billing webhook processed',
  },

  // --- privacy -------------------------------------------------------------
  {
    action: 'consent.granted',
    entityType: 'consent_record',
    sensitivity: 'sensitive',
    description: 'Consent recorded',
  },
  {
    action: 'consent.withdrawn',
    entityType: 'consent_record',
    sensitivity: 'sensitive',
    description: 'Consent withdrawn',
  },
  {
    action: 'data.export_requested',
    entityType: 'data_request',
    sensitivity: 'critical',
    description: 'Data export requested',
  },
  {
    action: 'data.delete_requested',
    entityType: 'data_request',
    sensitivity: 'critical',
    description: 'Data deletion requested',
  },
  {
    action: 'data.deleted',
    entityType: 'data_request',
    sensitivity: 'critical',
    description: 'Data deleted',
  },

  // --- support -------------------------------------------------------------
  {
    action: 'support.access_granted',
    entityType: 'support_access_grant',
    sensitivity: 'critical',
    description: 'Support access granted',
  },
  {
    action: 'support.access_used',
    entityType: 'support_access_grant',
    sensitivity: 'critical',
    description: 'Support access used',
  },
  {
    action: 'support.access_revoked',
    entityType: 'support_access_grant',
    sensitivity: 'critical',
    description: 'Support access revoked',
  },

  // --- platform (Super Admin panel, §6.1) ----------------------------------
  // These rows carry organization_id = null: they are platform-wide acts, not tenant acts. Every
  // one of them changes what centres across the country see, so none is `normal`.
  {
    action: 'platform.admin_signed_in',
    entityType: 'platform_admin',
    sensitivity: 'sensitive',
    description: 'Internal staff opened the admin panel',
  },
  {
    action: 'platform.admin_granted',
    entityType: 'platform_admin',
    sensitivity: 'critical',
    description: 'Platform admin access granted',
  },
  {
    action: 'platform.admin_role_changed',
    entityType: 'platform_admin',
    sensitivity: 'critical',
    description: 'Platform admin role changed',
  },
  {
    action: 'platform.admin_revoked',
    entityType: 'platform_admin',
    sensitivity: 'critical',
    description: 'Platform admin access revoked',
  },
  {
    action: 'platform.scheme_created',
    entityType: 'schemes_catalog',
    sensitivity: 'sensitive',
    description: 'Global scheme created',
  },
  {
    action: 'platform.scheme_updated',
    entityType: 'schemes_catalog',
    sensitivity: 'sensitive',
    description: 'Global scheme updated',
  },
  {
    // Split from scheme_updated because it is the highest-frequency change and the one most
    // likely to be wrong in a way a citizen feels — a countdown that closes a day early.
    action: 'platform.scheme_deadline_updated',
    entityType: 'schemes_catalog',
    sensitivity: 'sensitive',
    description: 'Global scheme application window changed',
  },
  {
    // Split from scheme_updated because the upload path is separate and a logo is the one piece
    // of the catalogue that is an image rather than a claim — worth finding on its own.
    action: 'platform.scheme_logo_updated',
    entityType: 'schemes_catalog',
    sensitivity: 'normal',
    description: 'Global scheme logo uploaded or removed',
  },
  {
    // The detail page's banner and illustration (0028). Kept apart from the logo's action so its
    // history reads as before; `metadata.kind` says which image changed.
    action: 'platform.scheme_artwork_updated',
    entityType: 'schemes_catalog',
    sensitivity: 'normal',
    description: 'Global scheme banner or illustration uploaded or removed',
  },
  {
    action: 'platform.scheme_published',
    entityType: 'schemes_catalog',
    sensitivity: 'critical',
    description: 'Global scheme published or unpublished',
  },
  {
    action: 'platform.scheme_deleted',
    entityType: 'schemes_catalog',
    sensitivity: 'critical',
    description: 'Global scheme deleted',
  },
  {
    action: 'platform.adapter_updated',
    entityType: 'portal_adapter',
    sensitivity: 'sensitive',
    description: 'Global portal adapter changed',
  },
  {
    // A centre's taught mapping promoted into a global adapter — it now reaches every centre.
    action: 'platform.mapping_contribution_approved',
    entityType: 'mapping_contribution',
    sensitivity: 'critical',
    description: 'Operator mapping approved into a global portal adapter',
  },
  {
    action: 'platform.mapping_contribution_rejected',
    entityType: 'mapping_contribution',
    sensitivity: 'sensitive',
    description: 'Operator mapping contribution rejected',
  },
  {
    action: 'platform.scraper_source_updated',
    entityType: 'scraper_source',
    sensitivity: 'sensitive',
    description: 'Scraper source created, changed or removed',
  },
  {
    action: 'platform.scraper_run_triggered',
    entityType: 'scraper_run',
    sensitivity: 'sensitive',
    description: 'Scraper run triggered',
  },
  {
    action: 'platform.queue_item_approved',
    entityType: 'scraped_schemes_queue',
    sensitivity: 'critical',
    description: 'Scraped scheme approved and published to the live catalogue',
  },
  {
    action: 'platform.queue_item_rejected',
    entityType: 'scraped_schemes_queue',
    sensitivity: 'sensitive',
    description: 'Scraped scheme rejected',
  },
  {
    // Every centre's walk-in intake shares one WhatsApp/Telegram bot, so a change here is
    // platform-wide and touches a stored secret — critical for the same reason
    // organization.ai_settings_updated is.
    action: 'platform.channel_settings_updated',
    entityType: 'platform_channel_settings',
    sensitivity: 'critical',
    description: 'WhatsApp/Telegram channel settings changed',
  },
  {
    action: 'platform.plan_created',
    entityType: 'plans',
    sensitivity: 'critical',
    description: 'Billing plan created',
  },
  {
    // Critical: a limit changed here applies to every organization on the plan at once, and a
    // retired plan disappears from every centre's catalogue.
    action: 'platform.plan_updated',
    entityType: 'plans',
    sensitivity: 'critical',
    description: 'Billing plan changed, retired or reactivated',
  },
  {
    action: 'platform.channel_webhook_registered',
    entityType: 'platform_channel_settings',
    sensitivity: 'sensitive',
    description: 'Telegram webhook registered with Telegram',
  },
  {
    // A real account presented valid credentials at a console sign-in page and was turned away:
    // not staff, revoked, or at the wrong portal for its role. Wrong passwords never reach this —
    // there is no account to attribute them to — so a run of these is somebody who *can* sign in
    // probing a door they were not given.
    action: 'platform.console_access_denied',
    entityType: 'user',
    sensitivity: 'sensitive',
    description: 'Console sign-in refused for a signed-in account',
  },
  {
    // Critical: every member of the centre loses the dashboard and the extension at once.
    action: 'platform.tenant_suspended',
    entityType: 'organization',
    sensitivity: 'critical',
    description: 'Organization suspended by platform staff',
  },
  {
    action: 'platform.tenant_reactivated',
    entityType: 'organization',
    sensitivity: 'critical',
    description: 'Suspended organization reactivated by platform staff',
  },
  {
    // Critical: decides which outside vendor every centre's documents may be sent to, and can
    // replace a stored key. `metadata` carries field names only.
    action: 'platform.ai_settings_updated',
    entityType: 'platform_ai_settings',
    sensitivity: 'critical',
    description: 'AI settings for all centres changed',
  },
  {
    // A billing override (spec §6.1): the plan a centre is on changed without the centre paying
    // for it or asking. `metadata` carries the from/to plan codes and the stated reason.
    action: 'platform.tenant_plan_overridden',
    entityType: 'organization',
    sensitivity: 'critical',
    description: 'Organization plan set manually by platform staff',
  },
  {
    // The early-access list left the console as a CSV. `metadata` carries the row count only.
    action: 'platform.launch_leads_exported',
    entityType: 'launch_lead',
    sensitivity: 'sensitive',
    description: 'Launch early-access list exported by platform staff',
  },
  {
    // An operator was taken off the early-access list. The number itself is never recorded.
    action: 'platform.launch_lead_deleted',
    entityType: 'launch_lead',
    sensitivity: 'sensitive',
    description: 'Launch early-access lead removed by platform staff',
  },
] as const);

export type AuditAction = (typeof AUDIT_ACTIONS)[number]['action'];

export const AUDIT_ACTION_BY_NAME: ReadonlyMap<string, AuditActionDef> = new Map(
  AUDIT_ACTIONS.map((definition) => [definition.action, definition]),
);

export function auditSensitivityFor(action: AuditAction): AuditSensitivity {
  return AUDIT_ACTION_BY_NAME.get(action)?.sensitivity ?? 'sensitive';
}

export function isAuditAction(value: unknown): value is AuditAction {
  return typeof value === 'string' && AUDIT_ACTION_BY_NAME.has(value);
}

/**
 * Shape of an audit entry. `metadata` must already be redacted — build it with
 * `redact()` from ../privacy/redact.js.
 */
export type AuditEntry = {
  organizationId: string | null;
  actorUserId: string | null;
  actorType: AuditActorType;
  action: AuditAction;
  entityType: string;
  entityId: string | null;
  sensitivity: AuditSensitivity;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown>;
};
