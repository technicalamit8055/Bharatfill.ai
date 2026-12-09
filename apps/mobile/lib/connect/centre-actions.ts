/**
 * Pure helpers behind a centre's buttons: the Google Maps directions link, the dialler link, the
 * id an opening alert is scheduled under, and how that alert's time reads.
 *
 * Every link carries only the centre's public listing (its coordinates, place id or listed
 * phone number) — nothing about the citizen, not even where they are: Maps works out the route
 * from the phone's own location.
 */

import type { Translate } from '../i18n';
import { formatTime } from './centre-details';
import { type NearbyCentre, WEEKDAYS, type Weekday } from './connect-screen';

/** Google Maps' cross-platform directions URL, which opens the Maps app when installed. */
export function directionsUrl(centre: Pick<NearbyCentre, 'id' | 'coordinates' | 'source'>): string {
  const { latitude, longitude } = centre.coordinates;
  const destination = `${latitude.toFixed(6)},${longitude.toFixed(6)}`;
  const place =
    centre.source === 'google' ? `&destination_place_id=${encodeURIComponent(centre.id)}` : '';
  return `https://www.google.com/maps/dir/?api=1&destination=${destination}${place}`;
}

/** `tel:` link for a listed number: digits only, keeping a leading +. Null when unusable. */
export function dialUrl(phone: string | null): string | null {
  if (!phone) return null;
  const trimmed = phone.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 6 || digits.length > 15) return null;
  return `tel:${trimmed.startsWith('+') ? '+' : ''}${digits}`;
}

/** The id an opening alert is scheduled under, so asking twice for a centre replaces it. */
export function centreAlertId(centre: Pick<NearbyCentre, 'id'>): string {
  return `centre-open-${centre.id.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 120)}`;
}

/** Day 0 = Sunday, as `Date.getDay()` numbers them. */
const DAY_NAMES: readonly Weekday[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/** "Today at 9:00 AM", "Tomorrow at 9:00 AM" or "Mon at 9:00 AM". */
export function alertTimeLabel(at: Date, now: Date, t: Translate): string {
  const hh = String(at.getHours()).padStart(2, '0');
  const mm = String(at.getMinutes()).padStart(2, '0');
  const time = formatTime(`${hh}:${mm}`, t) ?? `${hh}:${mm}`;
  const startOf = (date: Date) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.round((startOf(at) - startOf(now)) / 86_400_000);
  if (days === 0) return t('connect.alert.today', { time });
  if (days === 1) return t('connect.alert.tomorrow', { time });
  const day = DAY_NAMES[at.getDay()] ?? WEEKDAYS[0];
  return t('connect.alert.onDay', { day: t(`connect.centre.weekdays.${day}`), time });
}
