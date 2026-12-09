/**
 * Safe Share colour tokens (`SafeShareScreen`): the light branded artwork of Document Details,
 * which it opens from. Text on every surface stays above 4.5:1. Artwork colours, not semantic
 * tokens — do not reuse them elsewhere in the app.
 */

export const safeSharePalette = {
  background: '#F6F9FF',
  surface: '#FFFFFF',
  border: '#E3EAF5',
  heading: '#101C4F',
  textPrimary: '#0F172A',
  textSecondary: '#475569',
  placeholder: '#94A3B8',

  brandBlue: '#1677FF',
  brandBluePressed: '#0B5ED7',
  onBrand: '#FFFFFF',
  disabled: '#A7B4C8',

  backButton: '#E9EEF6',
  backIcon: '#1E2A78',

  chip: '#EEF3FB',
  chipBorder: '#D5DFEE',
  chipSelected: '#1677FF',
  chipText: '#1E293B',

  previewFrame: '#E2E8F0',

  noteSurface: '#EEF6EF',
  noteIcon: '#15803D',
  noteText: '#14532D',
  warnSurface: '#FFF7E6',
  warnIcon: '#B45309',
  warnText: '#7C2D12',

  input: '#F8FAFC',
  inputBorder: '#CBD5E1',
} as const;
