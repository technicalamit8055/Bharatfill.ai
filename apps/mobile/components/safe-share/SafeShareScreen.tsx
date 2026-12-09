/**
 * Safe Share — choose what a copy is for, see it stamped, and share it. The preview is drawn
 * from the same layout as the shared copy (`safeShareLayout`), scaled to the screen: the stamp
 * rows, the covers over the Aadhaar number and the band under the page.
 *
 * Presentational only: the route (`app/safe-share.tsx`) loads the document, finds the numbers
 * and makes the copy.
 */

import type { DocumentType } from '@assistigo/core';
import { StatusBar } from 'expo-status-bar';
import {
  ChevronLeft,
  ChevronRight,
  Share2,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react-native';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTranslation } from '../../lib/i18n/I18nProvider';
import {
  MAX_PURPOSE_LENGTH,
  type NumberCover,
  SAFE_SHARE_PURPOSES,
  type SafeSharePurpose,
  safeShareLayout,
  STAMP_STYLE,
} from '../../lib/vault/safe-share';
import { safeSharePalette as palette } from './palette';

/** A decrypted page for the preview, with its size in pixels. */
export type PreviewPage = { readonly uri: string; readonly width: number; readonly height: number };

export type SafeShareCovers =
  | { readonly status: 'searching' | 'cannotRead' }
  | { readonly status: 'found'; readonly pages: readonly (readonly NumberCover[])[] };

export type SafeShareScreenProps = {
  readonly status: 'loading' | 'notFound' | 'unavailable' | 'ready';
  readonly documentType: DocumentType | null;
  readonly pageCount: number;
  readonly pageIndex: number;
  readonly preview: PreviewPage | null;
  readonly covers: SafeShareCovers;
  readonly purpose: SafeSharePurpose | null;
  readonly customText: string;
  /** The full stamp, or null until a purpose is chosen. */
  readonly stamp: string | null;
  readonly hideNumbers: boolean;
  readonly busy: boolean;
  readonly onBack: () => void;
  readonly onChoosePurpose: (purpose: SafeSharePurpose) => void;
  readonly onChangeCustomText: (text: string) => void;
  readonly onToggleHideNumbers: (hide: boolean) => void;
  readonly onChangePage: (index: number) => void;
  readonly onShare: () => void;
};

const CONTENT_MAX_WIDTH = 560;
const PADDING = 16;

export function SafeShareScreen(props: SafeShareScreenProps) {
  const { t } = useTranslation();
  const { width: windowWidth } = useWindowDimensions();
  const previewWidth = Math.min(windowWidth, CONTENT_MAX_WIDTH) - PADDING * 2;

  const { covers, status } = props;
  const coverCount =
    covers.status === 'found' ? covers.pages.reduce((sum, page) => sum + page.length, 0) : 0;
  const isAadhaar = props.documentType === 'aadhaar_like';
  const pageCovers =
    props.hideNumbers && covers.status === 'found' ? (covers.pages[props.pageIndex] ?? []) : [];
  const canShare =
    status === 'ready' && props.stamp !== null && covers.status !== 'searching' && !props.busy;

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <View style={styles.topBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('safeShare.back')}
            hitSlop={4}
            onPress={props.onBack}
            style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
          >
            <ChevronLeft color={palette.backIcon} size={26} strokeWidth={2.2} />
          </Pressable>
        </View>

        {status !== 'ready' ? (
          <View style={styles.centre}>
            {status === 'loading' ? (
              <ActivityIndicator color={palette.brandBlue} />
            ) : (
              <Text style={styles.subtitle}>
                {t(
                  status === 'unavailable'
                    ? 'safeShare.errors.unavailable'
                    : 'documentDetails.errors.notFound',
                )}
              </Text>
            )}
          </View>
        ) : (
          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Text accessibilityRole="header" style={styles.title}>
              {t('safeShare.title')}
            </Text>
            <Text style={styles.subtitle}>{t('safeShare.body')}</Text>

            <Text style={styles.sectionLabel}>{t('safeShare.purposeLabel')}</Text>
            <View style={styles.chips} accessibilityRole="radiogroup">
              {SAFE_SHARE_PURPOSES.map((purpose) => {
                const selected = props.purpose === purpose;
                return (
                  <Pressable
                    key={purpose}
                    accessibilityRole="radio"
                    accessibilityState={{ selected, disabled: props.busy }}
                    disabled={props.busy}
                    onPress={() => props.onChoosePurpose(purpose)}
                    style={({ pressed }) => [
                      styles.chip,
                      selected && styles.chipSelected,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={[styles.chipLabel, selected && styles.chipLabelSelected]}>
                      {t(`safeShare.purposes.${purpose}.label`)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {props.purpose === 'custom' ? (
              <View style={styles.customField}>
                <TextInput
                  accessibilityLabel={t('safeShare.customLabel')}
                  value={props.customText}
                  onChangeText={props.onChangeCustomText}
                  placeholder={t('safeShare.customPlaceholder')}
                  placeholderTextColor={palette.placeholder}
                  maxLength={MAX_PURPOSE_LENGTH}
                  autoCorrect={false}
                  editable={!props.busy}
                  style={styles.input}
                />
                <Text style={styles.hint}>
                  {t('safeShare.customHint', { max: MAX_PURPOSE_LENGTH })}
                </Text>
              </View>
            ) : null}

            <NumberNotice
              covers={covers}
              coverCount={coverCount}
              isAadhaar={isAadhaar}
              hideNumbers={props.hideNumbers}
              disabled={props.busy}
              onToggle={props.onToggleHideNumbers}
            />

            <Text style={styles.sectionLabel}>{t('safeShare.previewLabel')}</Text>
            {props.stamp === null ? (
              <Text style={styles.hint}>{t('safeShare.choosePurpose')}</Text>
            ) : null}
            <Preview
              page={props.preview}
              width={previewWidth}
              stamp={props.stamp}
              band={t('safeShare.band')}
              covers={pageCovers}
              label={t('safeShare.previewA11y')}
            />
            {props.pageCount > 1 ? (
              <View style={styles.pager}>
                <PagerButton
                  label={t('safeShare.previousPage')}
                  disabled={props.pageIndex === 0}
                  onPress={() => props.onChangePage(props.pageIndex - 1)}
                  icon="previous"
                />
                <Text style={styles.pagerText}>
                  {t('safeShare.pageOf', {
                    number: props.pageIndex + 1,
                    total: props.pageCount,
                  })}
                </Text>
                <PagerButton
                  label={t('safeShare.nextPage')}
                  disabled={props.pageIndex >= props.pageCount - 1}
                  onPress={() => props.onChangePage(props.pageIndex + 1)}
                  icon="next"
                />
              </View>
            ) : null}

            <View style={styles.note}>
              <ShieldCheck color={palette.noteIcon} size={20} strokeWidth={2.1} />
              <Text style={styles.noteText}>{t('safeShare.privacy')}</Text>
            </View>

            {props.busy ? (
              <View style={styles.busy} accessibilityLiveRegion="polite">
                <ActivityIndicator color={palette.brandBlue} />
                <Text style={styles.hint}>{t('safeShare.preparing')}</Text>
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: !canShare }}
                disabled={!canShare}
                onPress={props.onShare}
                style={({ pressed }) => [
                  styles.shareButton,
                  !canShare && styles.shareDisabled,
                  pressed && styles.sharePressed,
                ]}
              >
                <Share2 color={palette.onBrand} size={20} strokeWidth={2.3} />
                <Text style={styles.shareLabel}>{t('safeShare.share')}</Text>
              </Pressable>
            )}
          </ScrollView>
        )}
      </SafeAreaView>
    </View>
  );
}

/** What the phone found to hide, and the switch to hide it. */
function NumberNotice({
  covers,
  coverCount,
  isAadhaar,
  hideNumbers,
  disabled,
  onToggle,
}: {
  readonly covers: SafeShareCovers;
  readonly coverCount: number;
  readonly isAadhaar: boolean;
  readonly hideNumbers: boolean;
  readonly disabled: boolean;
  readonly onToggle: (hide: boolean) => void;
}) {
  const { t } = useTranslation();

  if (covers.status === 'searching') {
    return (
      <View style={styles.busyRow} accessibilityLiveRegion="polite">
        <ActivityIndicator color={palette.brandBlue} size="small" />
        <Text style={styles.hint}>{t('safeShare.searching')}</Text>
      </View>
    );
  }

  if (coverCount > 0) {
    return (
      <View style={styles.card}>
        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>{t('safeShare.hideNumbers')}</Text>
          <Switch
            accessibilityLabel={t('safeShare.hideNumbers')}
            value={hideNumbers}
            onValueChange={onToggle}
            disabled={disabled}
          />
        </View>
        <Text style={styles.hint}>{t('safeShare.hideNumbersHint')}</Text>
      </View>
    );
  }

  // Only worth a warning on an Aadhaar: other documents rarely carry the number.
  if (!isAadhaar) return null;
  return (
    <View style={styles.warn}>
      <ShieldAlert color={palette.warnIcon} size={20} strokeWidth={2.1} />
      <Text style={styles.warnText}>
        {t(covers.status === 'cannotRead' ? 'safeShare.cannotRead' : 'safeShare.notFound')}
      </Text>
    </View>
  );
}

/** The page as it will be shared, scaled to `width`. */
function Preview({
  page,
  width,
  stamp,
  band,
  covers,
  label,
}: {
  readonly page: PreviewPage | null;
  readonly width: number;
  readonly stamp: string | null;
  readonly band: string;
  readonly covers: readonly NumberCover[];
  readonly label: string;
}) {
  if (!page) {
    return (
      <View style={[styles.previewEmpty, { width, height: width * 0.7 }]}>
        <ActivityIndicator color={palette.brandBlue} />
      </View>
    );
  }

  const layout = safeShareLayout(page, stamp ?? '', covers);
  const scale = width / layout.pageWidth;
  const imageHeight = layout.imageHeight * scale;
  const box = layout.stampBox * scale;

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={stamp ? `${label}. ${stamp}` : label}
      style={[styles.previewFrame, { width }]}
    >
      <View style={{ width, height: imageHeight, overflow: 'hidden' }}>
        <Image source={{ uri: page.uri }} style={{ width, height: imageHeight }} />
        {layout.covers.map((cover, index) => (
          <View
            key={index}
            style={[
              styles.cover,
              {
                left: cover.x * width,
                top: cover.y * imageHeight,
                width: cover.width * width,
                height: cover.height * imageHeight,
              },
            ]}
          >
            <Text numberOfLines={1} style={[styles.coverLabel, { fontSize: cover.fontSize * scale }]}>
              {cover.label}
            </Text>
          </View>
        ))}
        {stamp ? (
          <View
            pointerEvents="none"
            style={[
              styles.stamp,
              {
                width: box,
                height: box,
                left: (width - box) / 2,
                top: (imageHeight - box) / 2,
                transform: [{ rotate: `${STAMP_STYLE.angle}deg` }],
              },
            ]}
          >
            {Array.from({ length: layout.stampRows }, (_, index) => (
              <Text
                key={index}
                numberOfLines={1}
                ellipsizeMode="clip"
                style={[
                  styles.stampRow,
                  {
                    fontSize: layout.stampFontSize * scale,
                    marginLeft: index % 2 === 0 ? 0 : -layout.stampFontSize * 4 * scale,
                  },
                ]}
              >
                {layout.stampRow}
              </Text>
            ))}
          </View>
        ) : null}
      </View>
      <View style={[styles.band, { height: layout.bandHeight * scale }]}>
        <Text numberOfLines={1} style={[styles.bandText, { fontSize: layout.bandFontSize * scale }]}>
          {band}
        </Text>
      </View>
    </View>
  );
}

function PagerButton({
  label,
  disabled,
  onPress,
  icon,
}: {
  readonly label: string;
  readonly disabled: boolean;
  readonly onPress: () => void;
  readonly icon: 'previous' | 'next';
}) {
  const Icon = icon === 'previous' ? ChevronLeft : ChevronRight;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.pagerButton,
        disabled && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      <Icon color={palette.backIcon} size={22} strokeWidth={2.2} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.background },
  safeArea: { flex: 1, width: '100%', maxWidth: CONTENT_MAX_WIDTH, alignSelf: 'center' },
  topBar: { flexDirection: 'row', paddingTop: 8, paddingHorizontal: PADDING },
  backButton: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.backButton,
  },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.4 },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  content: { gap: 12, paddingHorizontal: PADDING, paddingTop: 16, paddingBottom: 28 },
  title: { fontSize: 24, fontWeight: '800', color: palette.heading },
  subtitle: { fontSize: 15, lineHeight: 22, color: palette.textSecondary },
  sectionLabel: { marginTop: 6, fontSize: 15.5, fontWeight: '700', color: palette.textPrimary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: palette.chipBorder,
    backgroundColor: palette.chip,
  },
  chipSelected: { borderColor: palette.chipSelected, backgroundColor: palette.chipSelected },
  chipLabel: { fontSize: 14.5, fontWeight: '600', color: palette.chipText },
  chipLabelSelected: { color: palette.onBrand },
  customField: { gap: 6 },
  input: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.inputBorder,
    backgroundColor: palette.input,
    fontSize: 16,
    color: palette.textPrimary,
  },
  hint: { fontSize: 13.5, lineHeight: 19, color: palette.textSecondary },
  card: {
    gap: 6,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  switchLabel: { flex: 1, fontSize: 15.5, fontWeight: '700', color: palette.textPrimary },
  busyRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  warn: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 14,
    borderRadius: 14,
    backgroundColor: palette.warnSurface,
  },
  warnText: { flex: 1, fontSize: 13.5, lineHeight: 19, color: palette.warnText },
  previewEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: palette.previewFrame,
  },
  previewFrame: {
    overflow: 'hidden',
    borderRadius: 4,
    borderWidth: 1,
    borderColor: palette.previewFrame,
    backgroundColor: palette.surface,
  },
  cover: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#000000',
  },
  coverLabel: { color: '#FFFFFF', fontFamily: 'monospace', fontWeight: '700' },
  stamp: { position: 'absolute', justifyContent: 'space-around', overflow: 'hidden' },
  stampRow: { color: STAMP_STYLE.color, opacity: STAMP_STYLE.opacity, fontWeight: '700' },
  band: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#F1F5F9' },
  bandText: { color: '#334155', fontWeight: '600' },
  pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 16 },
  pagerButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.backButton,
  },
  pagerText: { fontSize: 14.5, color: palette.textSecondary },
  note: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 14,
    borderRadius: 14,
    backgroundColor: palette.noteSurface,
  },
  noteText: { flex: 1, fontSize: 13.5, lineHeight: 19, color: palette.noteText },
  busy: { alignItems: 'center', gap: 10, paddingVertical: 12 },
  shareButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 52,
    marginTop: 4,
    borderRadius: 26,
    backgroundColor: palette.brandBlue,
  },
  shareDisabled: { backgroundColor: palette.disabled },
  sharePressed: { backgroundColor: palette.brandBluePressed },
  shareLabel: { fontSize: 16, fontWeight: '700', color: palette.onBrand },
});
