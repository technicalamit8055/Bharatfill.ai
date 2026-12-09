import Image from 'next/image';
import Link from 'next/link';
import { LocaleSwitcher } from '@/components/app-shell/locale-switcher';
import type { Translator } from '@/lib/i18n';
import { legalBlocks } from '@/lib/legal/blocks';

/**
 * A public legal page (privacy policy, account deletion) for the citizen app. Google Play links
 * to these, so they render without sign-in (`/legal` is public in middleware) and in the visitor's
 * language. Copy lives in `legal.<page>.*`: `title`, `subtitle`, optional `updated`, optional
 * `intro`, and sections `s1`, `s2`, … each with `title` and `body`.
 */
export function LegalPage({
  t,
  prefix,
  sectionCount,
  values,
  updated,
  hasIntro = false,
  footerLink,
}: {
  t: Translator;
  prefix: string;
  sectionCount: number;
  values: Record<string, string>;
  updated?: string;
  hasIntro?: boolean;
  footerLink: { href: string; label: string };
}) {
  const sections = Array.from({ length: sectionCount }, (_, index) => `${prefix}.s${index + 1}`);

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      <header className="flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-4 sm:px-8">
        <Link href="/" aria-label={t('app.name')}>
          <Image
            src="/Bharatfill-logo.png"
            alt={t('app.name')}
            width={480}
            height={160}
            priority
            className="h-10 w-auto object-contain object-left"
          />
        </Link>
        <LocaleSwitcher />
      </header>

      <main className="mx-auto max-w-3xl px-5 py-10 sm:px-8 sm:py-14">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          {t(`${prefix}.title`)}
        </h1>
        <p className="mt-2 text-base text-slate-600">{t(`${prefix}.subtitle`)}</p>
        {updated ? (
          <p className="mt-1 text-sm text-slate-500">{t(`${prefix}.updated`, { date: updated })}</p>
        ) : null}

        {hasIntro ? (
          <p className="mt-8 text-base leading-7 text-slate-700">{t(`${prefix}.intro`)}</p>
        ) : null}

        {sections.map((key) => (
          <section key={key} className="mt-10">
            <h2 className="text-xl font-semibold">{t(`${key}.title`)}</h2>
            <div className="mt-3 space-y-3 text-base leading-7 text-slate-700">
              {legalBlocks(t(`${key}.body`, values)).map((block, index) => {
                if (block.kind === 'paragraph') return <p key={index}>{block.text}</p>;
                const items = block.items.map((item, i) => <li key={i}>{item}</li>);
                return block.kind === 'bullets' ? (
                  <ul key={index} className="list-disc space-y-2 pl-6">
                    {items}
                  </ul>
                ) : (
                  <ol key={index} className="list-decimal space-y-2 pl-6">
                    {items}
                  </ol>
                );
              })}
            </div>
          </section>
        ))}

        <p className="mt-12 border-t border-slate-200 pt-6 text-sm">
          <Link href={footerLink.href} className="font-medium text-blue-700 hover:underline">
            {footerLink.label}
          </Link>
        </p>
      </main>
    </div>
  );
}

/**
 * Where citizens write about their data: `NEXT_PUBLIC_SUPPORT_EMAIL`, or the wording that points
 * to the Play listing's contact address while no support inbox is set.
 */
export function supportContact(t: Translator, fallbackKey: string): string {
  const email = process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim();
  return email && email.includes('@') ? email : t(fallbackKey);
}
