/** What an inbox entry says and where tapping it goes. Pure, so it is unit tested. */

import type { Href } from 'expo-router';

import type { Locale, Translate } from '../i18n';
import { dateLabel } from '../opportunities/opportunity-view';
import type { InboxItem } from './inbox';

export type InboxCopy = { readonly title: string; readonly body: string };

export function inboxCopy(item: InboxItem, t: Translate, locale: Locale): InboxCopy {
  const values: Record<string, string> = {};
  if ('centreName' in item) values.centre = item.centreName;
  if ('documentId' in item) values.document = item.title ?? t('inbox.unnamedDocument');
  if ('date' in item) values.date = dateLabel(item.date, t);
  if ('schemeTitle' in item) values.scheme = item.schemeTitle[locale];
  return {
    title: t(`inbox.items.${item.kind}.title`, values),
    body: t(`inbox.items.${item.kind}.body`, values),
  };
}

export function inboxTarget(item: InboxItem): Href {
  if ('slug' in item) return { pathname: '/opportunity', params: { slug: item.slug } };
  if ('documentId' in item) {
    return { pathname: '/document-details', params: { id: item.documentId } };
  }
  return '/centre-access';
}
