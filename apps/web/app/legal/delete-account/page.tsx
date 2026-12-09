import type { Metadata } from 'next';
import { LegalPage, supportContact } from '@/components/legal/legal-page';
import { getTranslations } from '@/lib/i18n/server';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslations();
  return {
    title: t('legal.deleteAccount.metaTitle'),
    description: t('legal.deleteAccount.metaDescription'),
  };
}

/**
 * How to delete a citizen app account, in the app or without it. Google Play requires this as a
 * web page for any app that lets people create an account. Retention mirrors
 * `docs/VAULT_BRIDGE_DESIGN.md` §3.4 and D13.
 */
export default async function DeleteAccountPage() {
  const { t } = await getTranslations();
  return (
    <LegalPage
      t={t}
      prefix="legal.deleteAccount"
      sectionCount={4}
      values={{ email: supportContact(t, 'legal.appPrivacy.emailFallback') }}
      footerLink={{ href: '/legal/app-privacy', label: t('legal.deleteAccount.privacyLink') }}
    />
  );
}
