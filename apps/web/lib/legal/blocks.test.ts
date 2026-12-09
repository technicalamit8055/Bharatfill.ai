import { describe, expect, it } from 'vitest';

import en from '../../messages/en.json';
import hi from '../../messages/hi.json';
import { legalBlocks } from './blocks';

describe('legalBlocks', () => {
  it('groups bullets and steps and keeps paragraphs apart', () => {
    expect(legalBlocks('Intro line\n- one\n- two\nMiddle\n1. first\n2. second\n\n- three')).toEqual(
      [
        { kind: 'paragraph', text: 'Intro line' },
        { kind: 'bullets', items: ['one', 'two'] },
        { kind: 'paragraph', text: 'Middle' },
        { kind: 'steps', items: ['first', 'second'] },
        { kind: 'bullets', items: ['three'] },
      ],
    );
  });

  it('returns nothing for an empty body', () => {
    expect(legalBlocks('\n  \n')).toEqual([]);
  });
});

describe('app legal copy', () => {
  const sections = (page: Record<string, unknown>) =>
    Object.keys(page).filter((key) => /^s\d+$/.test(key));

  it('has the same sections in English and Hindi', () => {
    expect(sections(hi.legal.appPrivacy)).toEqual(sections(en.legal.appPrivacy));
    expect(sections(hi.legal.deleteAccount)).toEqual(sections(en.legal.deleteAccount));
  });

  it('says it is not a government app, in both languages', () => {
    expect(en.legal.appPrivacy.intro).toMatch(/not a government app/);
    expect(hi.legal.appPrivacy.intro).toMatch(/सरकारी ऐप नहीं/);
  });

  it('keeps the contact placeholder in every language', () => {
    for (const messages of [en, hi]) {
      expect(messages.legal.appPrivacy.s9.body).toContain('{email}');
      expect(messages.legal.deleteAccount.s2.body).toContain('{email}');
    }
  });
});
