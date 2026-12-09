import { describe, expect, it } from 'vitest';

import en from '../messages/en.json';
import hi from '../messages/hi.json';
import { DELETE_ACCOUNT_PATH, legalPageUrl, PRIVACY_POLICY_PATH } from '../lib/legal/links';

describe('legalPageUrl', () => {
  it('builds the page URL on the dashboard origin', () => {
    expect(legalPageUrl('https://app.example.in', PRIVACY_POLICY_PATH)).toBe(
      'https://app.example.in/legal/app-privacy',
    );
    expect(legalPageUrl('https://app.example.in', DELETE_ACCOUNT_PATH)).toBe(
      'https://app.example.in/legal/delete-account',
    );
  });

  it('shows no link in an offline-only build', () => {
    expect(legalPageUrl(null, PRIVACY_POLICY_PATH)).toBeNull();
    expect(legalPageUrl(undefined, PRIVACY_POLICY_PATH)).toBeNull();
    expect(legalPageUrl('', PRIVACY_POLICY_PATH)).toBeNull();
  });

  it('rejects an origin that is not a URL', () => {
    expect(legalPageUrl('not a url', PRIVACY_POLICY_PATH)).toBeNull();
  });
});

describe('About copy', () => {
  it('says in both languages that this is not a government app', () => {
    expect(en.profile.menu.about.disclaimer).toMatch(/not a government app/);
    expect(hi.profile.menu.about.disclaimer).toMatch(/सरकारी ऐप नहीं/);
    expect(en.profile.menu.about.privacy).toBe('Privacy policy');
    expect(hi.profile.menu.about.privacy.length).toBeGreaterThan(0);
  });
});
