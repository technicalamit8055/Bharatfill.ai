/**
 * The optional answers behind "Opportunities for You" — `/opportunity-profile`: birth year,
 * education, state and category. Every one can be left out. They are sealed on the phone and
 * never uploaded.
 */

import {
  birthYearRange,
  EDUCATION_LEVEL_LABELS,
  EDUCATION_LEVELS,
  EMPTY_CITIZEN_PROFILE,
  INDIAN_STATES,
  isEmptyCitizenProfile,
  RESERVATION_CATEGORIES,
  type CitizenOpportunityProfile,
} from '@assistigo/core';
import { useRouter } from 'expo-router';
import { ChevronDown } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ChecklistPage, ChecklistSection } from '../components/checklist/ChecklistPage';
import { homePalette as palette } from '../components/home/palette';
import { OptionSheet, type SheetOption } from '../components/registration/OptionSheet';
import { showDialog } from '../lib/dialog/dialog-store';
import { useTranslation } from '../lib/i18n/I18nProvider';
import { parseBirthYear } from '../lib/opportunities/birth-year';
import { withProfile } from '../lib/opportunities/opportunity-record';
import {
  readOpportunityRecord,
  updateOpportunityRecord,
} from '../lib/opportunities/opportunity-storage';
import { matchingDay } from '../lib/opportunities/opportunity-view';

const UNSET = 'unset';
type Sheet = 'educationLevel' | 'state' | null;

export default function OpportunityProfileRoute() {
  const router = useRouter();
  const { t, locale } = useTranslation();
  const [answers, setAnswers] = useState<CitizenOpportunityProfile | null>(null);
  const [saved, setSaved] = useState(false);
  const [year, setYear] = useState('');
  const [sheet, setSheet] = useState<Sheet>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const years = birthYearRange(matchingDay(new Date()));

  useEffect(() => {
    readOpportunityRecord().then(
      (record) => {
        const profile = record.profile ?? EMPTY_CITIZEN_PROFILE;
        setAnswers(profile);
        setSaved(record.profile !== null);
        setYear(profile.birthYear === null ? '' : String(profile.birthYear));
      },
      () => setFailed(true),
    );
  }, []);

  const back = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/opportunities');
  }, [router]);

  const store = useCallback(
    async (profile: CitizenOpportunityProfile | null) => {
      setBusy(true);
      try {
        await updateOpportunityRecord((record) => withProfile(record, profile));
        back();
      } catch {
        setBusy(false);
        showDialog(
          t('common.errorTitle'),
          t('opportunities.setup.saveFailed'),
          [{ text: t('common.ok') }],
          { tone: 'danger' },
        );
      }
    },
    [back, t],
  );

  const birthYear = parseBirthYear(year, years);
  const yearInvalid = birthYear === 'invalid';

  const save = () => {
    if (!answers || birthYear === 'invalid') return;
    const profile = { ...answers, birthYear };
    void store(isEmptyCitizenProfile(profile) ? null : profile);
  };

  const options = (list: readonly SheetOption<string>[]): SheetOption<string>[] => [
    { value: UNSET, label: t('opportunities.setup.notSet') },
    ...list,
  ];
  const sheetOptions: Record<Exclude<Sheet, null>, SheetOption<string>[]> = {
    educationLevel: options(
      EDUCATION_LEVELS.map((level) => ({
        value: level,
        label: EDUCATION_LEVEL_LABELS[level][locale],
      })),
    ),
    state: options(
      INDIAN_STATES.map((state) => ({ value: state.code, label: state.name[locale] })),
    ),
  };

  const picker = (field: Exclude<Sheet, null>) => {
    const value = answers?.[field] ?? UNSET;
    const label = sheetOptions[field].find((option) => option.value === value)?.label ?? '';
    return (
      <ChecklistSection title={t(`opportunities.setup.${field}`)}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t(`opportunities.setup.${field}`)}, ${label}`}
          onPress={() => setSheet(field)}
          style={({ pressed }) => [styles.field, pressed && styles.pressed]}
        >
          <Text style={styles.value}>{label}</Text>
          <ChevronDown color={palette.textMuted} size={18} strokeWidth={2.2} />
        </Pressable>
      </ChecklistSection>
    );
  };

  return (
    <>
      <ChecklistPage
        title={t('opportunities.setup.title')}
        status={failed ? 'failed' : answers ? 'ready' : 'loading'}
        onBack={back}
      >
        <Text style={styles.privacy}>{t('opportunities.setup.privacy')}</Text>

        <ChecklistSection title={t('opportunities.setup.birthYear')}>
          <TextInput
            accessibilityLabel={t('opportunities.setup.birthYear')}
            value={year}
            onChangeText={setYear}
            keyboardType="number-pad"
            maxLength={4}
            placeholder={t('opportunities.setup.birthYearPlaceholder')}
            placeholderTextColor={palette.textMuted}
            style={[styles.field, styles.value]}
          />
          {yearInvalid && year.length === 4 ? (
            <Text accessibilityLiveRegion="polite" style={styles.error}>
              {t('opportunities.setup.birthYearInvalid', years)}
            </Text>
          ) : null}
        </ChecklistSection>

        {picker('educationLevel')}
        {picker('state')}

        <ChecklistSection
          title={t('opportunities.setup.category')}
          note={t('opportunities.setup.categoryNote')}
        >
          <View style={styles.chips} accessibilityRole="radiogroup">
            {[null, ...RESERVATION_CATEGORIES].map((category) => {
              const selected = answers?.category === category;
              const label = category
                ? t(`opportunities.categories.${category}`)
                : t('opportunities.setup.preferNot');
              return (
                <Pressable
                  key={category ?? UNSET}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  accessibilityLabel={label}
                  onPress={() => setAnswers((current) => current && { ...current, category })}
                  style={[styles.chip, selected && styles.chipSelected]}
                >
                  <Text style={[styles.chipLabel, selected && styles.chipLabelSelected]}>
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </ChecklistSection>

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: busy || yearInvalid, busy }}
          disabled={busy || yearInvalid}
          onPress={save}
          style={({ pressed }) => [
            styles.save,
            (busy || yearInvalid) && styles.disabled,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.saveLabel}>{t('opportunities.setup.save')}</Text>
        </Pressable>
        {saved ? (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void store(null)}
            style={({ pressed }) => [styles.remove, pressed && styles.pressed]}
          >
            <Text style={styles.removeLabel}>{t('opportunities.setup.delete')}</Text>
          </Pressable>
        ) : null}
      </ChecklistPage>

      {sheet ? (
        <OptionSheet
          title={t(`opportunities.setup.${sheet}`)}
          closeLabel={t('common.cancel')}
          options={sheetOptions[sheet]}
          selected={answers?.[sheet] ?? UNSET}
          onSelect={(value) =>
            setAnswers(
              (current) =>
                current && { ...current, [sheet]: value === UNSET ? null : (value as never) },
            )
          }
          onClose={() => setSheet(null)}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  privacy: {
    padding: 14,
    borderRadius: 16,
    fontSize: 13.5,
    lineHeight: 20,
    color: palette.textSecondary,
    backgroundColor: palette.avatarSurface,
  },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 52,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
  },
  value: {
    flex: 1,
    fontSize: 16,
    color: palette.textPrimary,
  },
  error: {
    fontSize: 13,
    lineHeight: 18,
    color: palette.warningText,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
  },
  chipSelected: {
    borderColor: palette.brandBlue,
    backgroundColor: palette.brandBlue,
  },
  chipLabel: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
    color: palette.textPrimary,
  },
  chipLabelSelected: {
    color: palette.onBrand,
  },
  save: {
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 25,
    backgroundColor: palette.brandBlue,
  },
  disabled: {
    opacity: 0.4,
  },
  saveLabel: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
    color: palette.onBrand,
  },
  remove: {
    alignItems: 'center',
    paddingVertical: 10,
  },
  removeLabel: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
    color: palette.textSecondary,
  },
  pressed: {
    opacity: 0.6,
  },
});
