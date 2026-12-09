import { useCallback, useEffect, useState } from 'react';
import { send } from '../shared/send';
import { CustomerPicker } from '../shared/CustomerPicker';
import {
  AlertIcon,
  ArrowIcon,
  ExternalIcon,
  Header,
  LogoutIcon,
  PlugIcon,
  ScanIcon,
  ShieldIcon,
  Wordmark,
} from '../shared/Brand';
import { copyFor, saveLocale, toLocale, type Locale } from '../shared/i18n';
import { LanguageToggle, OverflowMenu } from '../shared/PanelChrome';
import type { CustomerSummary, SessionState } from '../shared/messages';

/** Popup (spec §7.4.1): connection status, customer selection, and a way into the side panel. */
export function Popup() {
  const [session, setSession] = useState<SessionState | null>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [locale, setLocale] = useState<Locale>('en');

  const refresh = useCallback(async () => {
    const response = await send<SessionState>({ type: 'GET_SESSION' });
    setSession(response.ok ? response.data : null);
    if (response.ok) setLocale(toLocale(response.data.locale));
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // The connect page pairs in another tab, so the popup re-checks when it regains focus.
  useEffect(() => {
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refresh]);

  // `ui.css` gives Devanagari a taller line-height via `html[lang='hi'] body` (spec §20.3).
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const copy = copyFor(locale);

  const changeLocale = (next: Locale) => {
    setLocale(next);
    void saveLocale(next);
  };

  const selectCustomer = async (customer: CustomerSummary) => {
    await send({ type: 'SELECT_CUSTOMER', customer });
    await refresh();
  };

  const openSidePanel = async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.windowId !== undefined) {
      await chrome.sidePanel.open({ windowId: tab.windowId });
      window.close();
    }
  };

  const languageToggle = (
    <LanguageToggle locale={locale} label={copy.language} onChange={changeLocale} />
  );

  if (loading) {
    return (
      <div className="app">
        <Header />
        <div className="panel row muted small">
          <span className="spinner spinner-ink" />
          {copy.checkingConnection}
        </div>
      </div>
    );
  }

  if (!session?.connected) {
    return (
      <div className="app">
        <div className="panel stack" style={{ paddingTop: 18 }}>
          <div className="spread">
            <Wordmark height={44} />
            {languageToggle}
          </div>

          <div>
            <h1 className="hero-title">{copy.connectTitle}</h1>
            <p className="small muted" style={{ marginTop: 4 }}>
              {copy.connectBody}
            </p>
          </div>

          <button
            type="button"
            className="btn-primary btn-block btn-lg"
            disabled={connecting}
            onClick={() => {
              setConnecting(true);
              void send({ type: 'CONNECT_ACCOUNT' });
            }}
          >
            {connecting ? (
              <>
                <span className="spinner" />
                {copy.connectWaiting}
              </>
            ) : (
              <>
                <PlugIcon size={16} />
                {copy.connectButton}
                <ArrowIcon size={15} />
              </>
            )}
          </button>

          {connecting ? (
            <p className="tiny muted" style={{ textAlign: 'center' }}>
              {copy.connectApprove}
            </p>
          ) : null}

          <div className="notice notice-info">
            <ShieldIcon size={14} />
            <span>{copy.safeBody}</span>
          </div>
        </div>
      </div>
    );
  }

  const ready = Boolean(session.selectedCustomer) && session.canFill;

  return (
    <div className="app">
      <Header
        title="Bharatfill"
        subtitle={session.organizationName}
        right={
          <div className="row" style={{ gap: 4 }}>
            {languageToggle}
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
                      await refresh();
                    })(),
                },
              ]}
            />
          </div>
        }
      />

      <div className="panel stack">
        <CustomerPicker
          selected={session.selectedCustomer}
          onSelect={selectCustomer}
          copy={copy}
        />

        {!session.canFill ? (
          <div className="notice notice-warn">
            <AlertIcon size={14} />
            <span>{copy.roleCannotFill}</span>
          </div>
        ) : null}

        <button
          type="button"
          className="btn-primary btn-block btn-lg"
          disabled={!ready}
          onClick={() => void openSidePanel()}
        >
          <ScanIcon size={17} />
          {copy.startFilling}
          <ArrowIcon size={15} />
        </button>

        {!session.selectedCustomer && session.canFill ? (
          <p className="tiny muted" style={{ textAlign: 'center' }}>
            {copy.pickCustomerToStart}
          </p>
        ) : null}
      </div>
    </div>
  );
}
