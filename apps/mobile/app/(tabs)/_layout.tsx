/**
 * Tab shell — the five top-level destinations in the Home mockup: Home, Vault, Scan, Share and
 * Profile. Scan and the vault come from the citizen app spec; Share (labelled Connect) is the
 * home for in-person help from, and sharing with, a Cyber Cafe / CSC (spec §3 Features 3 and 4).
 *
 * The bar itself is `components/navigation/AppTabBar.tsx`, which draws the icons and the raised
 * Scan button. Screens here only give each tab its title and label.
 */

import { Tabs, useRouter } from 'expo-router';
import { useEffect } from 'react';

import { ProfileRequestHost } from '../../components/access/ProfileRequestHost';
import { AppTabBar } from '../../components/navigation/AppTabBar';
import { useVaultSync } from '../../lib/cloud/use-vault-sync';
import { useOpportunityUpkeep } from '../../lib/opportunities/use-opportunities';
import { useTranslation } from '../../lib/i18n/I18nProvider';
import { useShareIntake } from '../../lib/scan/use-share-intake';
import { readAppSettings, updateAppSettings } from '../../lib/settings/settings-storage';
import { useTheme } from '../../theme';

export default function TabsLayout() {
  const { navigation } = useTheme();
  const { t } = useTranslation();
  const router = useRouter();

  // Reaching the app by any path — Skip, or the end of registration — ends onboarding, so the
  // next cold start opens here.
  useEffect(() => {
    if (!readAppSettings().onboardingComplete) void updateAppSettings({ onboardingComplete: true });
  }, []);

  // Cloud builds after sign-up: keep the cloud vault following this phone's vault.
  useVaultSync();

  // Scheme dates, and the alerts that follow them.
  useOpportunityUpkeep();

  // "Share → Bharatfill" from WhatsApp, Files or the gallery opens Upload with those files.
  useShareIntake();

  return (
    <>
      {/* A centre asking to use this citizen's saved details (migration 0039). */}
      <ProfileRequestHost />
      <Tabs screenOptions={navigation.header} tabBar={(props) => <AppTabBar {...props} />}>
        <Tabs.Screen
          name="index"
          options={{
            title: t('home.title'),
            // The dashboard draws its own greeting header.
            headerShown: false,
            tabBarLabel: t('tabs.home'),
          }}
        />
        <Tabs.Screen
          name="vault"
          options={{
            title: t('vault.title'),
            // The vault draws its own "My Documents" header.
            headerShown: false,
            tabBarLabel: t('tabs.vault'),
          }}
        />
        <Tabs.Screen
          name="scan"
          options={{
            title: t('scan.title'),
            tabBarLabel: t('tabs.scan'),
          }}
          listeners={{
            // The scanner is a full-screen modal, not a tab: open it over whichever tab is showing.
            tabPress: (event) => {
              event.preventDefault();
              router.push('/scanner');
            },
          }}
        />
        <Tabs.Screen
          name="share"
          options={{
            title: t('share.title'),
            // Connect draws its own heading with the help button.
            headerShown: false,
            tabBarLabel: t('tabs.share'),
          }}
        />
        <Tabs.Screen
          name="profile"
          options={{
            title: t('profile.title'),
            // Profile draws its own "My Profile" header.
            headerShown: false,
            tabBarLabel: t('tabs.profile'),
          }}
        />
      </Tabs>
    </>
  );
}
