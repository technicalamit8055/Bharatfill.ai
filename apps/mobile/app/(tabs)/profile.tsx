/**
 * Profile tab route. The screen lives in `components/profile/ProfileScreen.tsx`; this route
 * decides whose profile it shows and what each row does.
 *
 * Signed in (cloud builds), the card shows the account's name and the number it signed in with
 * and opens Personal Information; Log Out asks what happens to the documents on this phone
 * (`lib/cloud/use-leave-account.ts`). Changing the language here also updates the account, so
 * notices from Bharatfill arrive in it. Signed out, the card opens mobile-number sign-in.
 *
 * Development builds without a cloud configured show the mockup's sample account
 * (`components/profile/demo.ts`) so the layout can be reviewed; nothing in it is live. Security
 * opens App lock (`app/security.tsx`) and Notifications opens the inbox in every build. Help &
 * Support explains the app with links to email support and the privacy policy; the gear opens
 * the phone's settings for BharatDoc (permissions such as location and notifications). Rows that
 * are still not built (dark mode, plans) say so plainly and change nothing.
 */

import { CircleHelp, Info } from 'lucide-react-native';
import Constants from 'expo-constants';
import { useIsFocused, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Linking } from 'react-native';

import { DEMO_PROFILE } from '../../components/profile/demo';
import { ProfileScreen } from '../../components/profile/ProfileScreen';
import { updateCloudAccount } from '../../lib/cloud/account';
import { cloudConfig } from '../../lib/cloud/config';
import { useCloudProfile } from '../../lib/cloud/use-cloud-profile';
import { useLeaveAccount } from '../../lib/cloud/use-leave-account';
import { type DialogButton, showDialog } from '../../lib/dialog/dialog-store';
import { useTranslation } from '../../lib/i18n/I18nProvider';
import {
  legalPageUrl,
  PRIVACY_POLICY_PATH,
  supportEmail,
  supportMailto,
} from '../../lib/legal/links';
import {
  appVersionOf,
  type ProfileMenuItem,
  type ProfileState,
  SIGNED_OUT_PROFILE,
  signedInProfile,
} from '../../lib/profile/profile-screen';
import { useTheme } from '../../theme';

/** Sample account only in a development build that has no cloud to sign in to. */
const SHOW_DEMO = __DEV__ && cloudConfig() === null;

export default function ProfileRoute() {
  const router = useRouter();
  const { t, locale } = useTranslation();
  const { scheme } = useTheme();
  const isFocused = useIsFocused();
  const { profile, reload } = useCloudProfile();

  const appVersion = appVersionOf(Constants.expoConfig?.version);

  const state = useMemo<ProfileState>(() => {
    if (SHOW_DEMO) return DEMO_PROFILE;
    if (profile.status === 'signed_out') return SIGNED_OUT_PROFILE;
    return signedInProfile({
      displayName: profile.account?.displayName ?? null,
      phoneNumber: profile.phoneNumber,
    });
  }, [profile]);

  const comingSoon = useCallback(
    (reason: string) => {
      showDialog(
        t('common.comingSoon'),
        t(`profile.unavailable.${reason}`),
        [{ text: t('common.ok') }],
        { tone: 'brand' },
      );
    },
    [t],
  );

  const { busy, confirmLogOut } = useLeaveAccount(
    useCallback(() => {
      reload();
      // Straight on to sign-in, so another number can be used right away.
      showDialog(t('profile.leave.log_out.doneTitle'), t('profile.leave.log_out.doneBody'), [
        { text: t('common.ok'), onPress: () => router.push('/(auth)/mobile-number') },
      ]);
    }, [reload, router, t]),
  );

  const canLogOut =
    SHOW_DEMO ||
    profile.status === 'signed_in' ||
    (profile.status === 'signed_out' && profile.sessionOnPhone === true);

  // A language picked here also becomes the account's, once — not on every focus or reload.
  const signedIn = profile.status === 'signed_in' ? profile : null;
  const lastLocale = useRef(locale);
  useEffect(() => {
    if (lastLocale.current === locale) return;
    lastLocale.current = locale;
    if (signedIn?.account && signedIn.account.preferredLocale !== locale) {
      // Best effort: the app already switched; the account catches up next time if this fails.
      void updateCloudAccount({ preferredLocale: locale });
    }
  }, [locale, signedIn]);

  const openAccount = useCallback(() => {
    if (SHOW_DEMO) comingSoon('personal');
    else if (state.status === 'signed_out') router.push('/(auth)/mobile-number');
    else router.push('/account-details');
  }, [comingSoon, router, state.status]);

  const openHelp = useCallback(() => {
    const email = supportEmail();
    const privacyUrl = legalPageUrl(cloudConfig()?.apiUrl, PRIVACY_POLICY_PATH);
    const open = (url: string) => () => {
      Linking.openURL(url).catch(() => undefined);
    };
    const okButton: DialogButton = { text: t('common.ok'), style: 'cancel' };
    const links: DialogButton[] = [];
    if (email) {
      links.push({
        text: t('profile.help.email'),
        onPress: open(supportMailto(email, t('profile.help.subject'))),
      });
    }
    if (privacyUrl) links.push({ text: t('profile.help.privacy'), onPress: open(privacyUrl) });
    const [first = okButton, ...rest] = [...links, okButton];
    showDialog(t('profile.help.title'), t('profile.help.body'), [first, ...rest], {
      tone: 'brand',
      icon: CircleHelp,
    });
  }, [t]);

  const openSettings = useCallback(() => {
    Linking.openSettings().catch(() => {
      showDialog(t('common.errorTitle'), t('profile.settingsFailed'), [{ text: t('common.ok') }], {
        tone: 'danger',
      });
    });
  }, [t]);

  const select = useCallback(
    (item: Exclude<ProfileMenuItem, 'language'>) => {
      if (item === 'personal' && !SHOW_DEMO && state.status === 'signed_in') {
        router.push('/account-details');
        return;
      }
      // Family members live in the on-phone vault: signed in or not, in every build.
      if (item === 'family') {
        router.push('/family');
        return;
      }
      // App lock is on the phone alone, so it works signed in or not, and in every build.
      if (item === 'security') {
        router.push('/security');
        return;
      }
      if (item === 'notifications') {
        router.push('/notifications');
        return;
      }
      if (item === 'help') {
        openHelp();
        return;
      }
      if (item !== 'about') {
        comingSoon(item);
        return;
      }
      // Google Play asks apps that show government schemes to say plainly they are not a
      // government app, and to link the privacy policy from inside the app.
      const privacyUrl = legalPageUrl(cloudConfig()?.apiUrl, PRIVACY_POLICY_PATH);
      const ok: DialogButton = { text: t('common.ok'), style: 'cancel' };
      showDialog(
        t('app.name'),
        `${t('app.tagline')}\n\n${t('profile.menu.about.disclaimer')}\n\n${
          appVersion
            ? t('profile.menu.about.subtitle', { version: appVersion })
            : t('profile.menu.about.subtitleUnknown')
        }`,
        privacyUrl
          ? [
              {
                text: t('profile.menu.about.privacy'),
                onPress: () => {
                  Linking.openURL(privacyUrl).catch(() => undefined);
                },
              },
              ok,
            ]
          : [ok],
        { tone: 'brand', icon: Info },
      );
    },
    [appVersion, comingSoon, openHelp, router, state.status, t],
  );

  return (
    <>
      {/* Profile is light-only artwork; claim the status bar only while this tab is showing. */}
      {isFocused ? <StatusBar style="dark" /> : null}
      <ProfileScreen
        state={state}
        scheme={scheme}
        appVersion={appVersion}
        onOpenSettings={openSettings}
        onOpenAccount={openAccount}
        {...(SHOW_DEMO ? { onChangePhoto: () => comingSoon('photo') } : {})}
        onUpgrade={() => comingSoon('plan')}
        onSelect={select}
        onLogOut={SHOW_DEMO ? () => comingSoon('logout') : confirmLogOut}
        canLogOut={canLogOut}
        loggingOut={busy === 'logging_out'}
      />
    </>
  );
}
