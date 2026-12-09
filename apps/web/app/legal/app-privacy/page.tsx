import type { Metadata } from 'next';
import { LegalPage, supportContact } from '@/components/legal/legal-page';
import { getTranslations } from '@/lib/i18n/server';

/** Shown as "Last updated"; change it with any change to `legal.appPrivacy.*`. */
const UPDATED = '2026-12-09';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslations();
  return {
    title: t('legal.appPrivacy.metaTitle'),
    description: t('legal.appPrivacy.metaDescription'),
  };
}

/**
 * Privacy policy for the citizen app (`apps/mobile`). Its URL goes in the Play Console and the
 * app's Profile → About (`apps/mobile/lib/legal/links.ts`). Every statement here mirrors
 * `docs/VAULT_BRIDGE_DESIGN.md` and `docs/CITIZEN_MOBILE_APP_SPEC.md`; change them together.
 */
export default async function AppPrivacyPage() {
  const { locale, t } = await getTranslations();
  const updated = new Intl.DateTimeFormat(locale === 'hi' ? 'hi-IN' : 'en-IN', {
    dateStyle: 'long',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(`${UPDATED}T00:00:00+05:30`));

  return (
    <LegalPage
      t={t}
      prefix="legal.appPrivacy"
      sectionCount={9}
      hasIntro
      updated={updated}
      values={{ email: supportContact(t, 'legal.appPrivacy.emailFallback') }}
      footerLink={{ href: '/legal/delete-account', label: t('legal.appPrivacy.deleteLink') }}
    />
  );
}
