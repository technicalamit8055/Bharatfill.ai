'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, Card } from '@assistigo/ui';
import { formatIndianDate } from '@assistigo/core';
import { useTranslations } from '@/lib/i18n/client';

type Candidate = { customerId: string; fullName: string; createdAt: string };

const NEW = 'new';

/**
 * Shown while the citizen's approval is live on a BharatDoc app customer (migration 0053): make
 * the person one of this centre's own customers, so applications, fills, portal logins and
 * document tools all work and they are listed once.
 *
 * When the centre already has customers on the citizen's verified number, the operator says
 * which one this is — a family often shares one phone, and only the person at the counter knows.
 */
export function AppProfileAttachCard({
  appCustomerId,
  offer,
  canCreate,
  canLinkExisting,
}: {
  appCustomerId: string;
  offer: { appName: string; candidates: Candidate[] };
  canCreate: boolean;
  canLinkExisting: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const candidates = canLinkExisting ? offer.candidates : [];
  const [choice, setChoice] = useState<string>(candidates[0]?.customerId ?? (canCreate ? NEW : ''));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (candidates.length === 0 && !canCreate) return null;

  async function attach() {
    if (!choice) return;
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/customers/${appCustomerId}/roaming/attach`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ existingCustomerId: choice === NEW ? null : choice }),
      });
      const json = (await response.json().catch(() => null)) as {
        data?: { customerId?: string };
        error?: { messageKey: string };
      } | null;
      const customerId = json?.data?.customerId;
      if (!response.ok || !customerId) {
        setError(json?.error?.messageKey ?? 'errors.internal');
        setPending(false);
        return;
      }
      router.replace(`/customers/${customerId}`);
      router.refresh();
    } catch {
      setError('errors.internal');
      setPending(false);
    }
  }

  return (
    <Card
      title={t('customers.appProfile.title')}
      description={
        candidates.length > 0
          ? t('customers.appProfile.matchHelp')
          : t('customers.appProfile.newHelp', { name: offer.appName })
      }
    >
      <div className="space-y-3 px-5 py-4">
        {candidates.length > 0 ? (
          <fieldset className="space-y-2">
            <legend className="sr-only">{t('customers.appProfile.whichOne')}</legend>
            {candidates.map((candidate) => (
              <label
                key={candidate.customerId}
                className="flex cursor-pointer items-center gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm hover:bg-slate-50"
              >
                <input
                  type="radio"
                  name="app-profile"
                  value={candidate.customerId}
                  checked={choice === candidate.customerId}
                  onChange={() => setChoice(candidate.customerId)}
                />
                <span className="font-medium text-slate-900">{candidate.fullName}</span>
                <span className="text-slate-500">
                  {t('customers.appProfile.addedOn', {
                    date: formatIndianDate(candidate.createdAt.slice(0, 10)) ?? '',
                  })}
                </span>
              </label>
            ))}
            {canCreate ? (
              <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm hover:bg-slate-50">
                <input
                  type="radio"
                  name="app-profile"
                  value={NEW}
                  checked={choice === NEW}
                  onChange={() => setChoice(NEW)}
                />
                <span className="text-slate-900">
                  {t('customers.appProfile.addNewNamed', { name: offer.appName })}
                </span>
              </label>
            ) : null}
          </fieldset>
        ) : null}

        <p className="text-xs text-slate-500">{t('customers.appProfile.documentsNote')}</p>

        <Button loading={pending} disabled={!choice} onClick={() => void attach()}>
          {choice === NEW
            ? t('customers.appProfile.addNew')
            : t('customers.appProfile.linkExisting')}
        </Button>
        {error ? <Alert tone="danger">{t(error)}</Alert> : null}
      </div>
    </Card>
  );
}
