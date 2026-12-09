/**
 * Public pages about the app, served by the dashboard (`apps/web/app/legal/`): the privacy
 * policy and how to delete an account. Google Play asks for both as web links, and the app links
 * the privacy policy from Profile → About.
 *
 * They live on the same origin as the citizen API, so a build knows them only when it has the
 * cloud values (`lib/cloud/config.ts`). An offline-only build shows no link rather than a guess.
 */

export const PRIVACY_POLICY_PATH = '/legal/app-privacy';
export const DELETE_ACCOUNT_PATH = '/legal/delete-account';

/** Pure: the page's full URL on the dashboard origin, or `null` without one. */
export function legalPageUrl(
  apiOrigin: string | null | undefined,
  path: typeof PRIVACY_POLICY_PATH | typeof DELETE_ACCOUNT_PATH,
): string | null {
  if (!apiOrigin) return null;
  try {
    return new URL(path, apiOrigin).toString();
  } catch {
    return null;
  }
}

/**
 * Pure: the support address for Profile → Help & Support, from `EXPO_PUBLIC_SUPPORT_EMAIL` (the
 * same address the dashboard shows on the privacy page). `null` hides "Email support".
 */
export function parseSupportEmail(raw: string | undefined): string | null {
  const value = raw?.trim() ?? '';
  return /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[A-Za-z]{2,}$/.test(value) ? value : null;
}

/** The build's support address. Expo inlines EXPO_PUBLIC_* only for literal access. */
export function supportEmail(): string | null {
  return parseSupportEmail(process.env.EXPO_PUBLIC_SUPPORT_EMAIL);
}

/** A `mailto:` link with a subject line and nothing about the citizen in it. */
export function supportMailto(email: string, subject: string): string {
  return `mailto:${email}?subject=${encodeURIComponent(subject)}`;
}
