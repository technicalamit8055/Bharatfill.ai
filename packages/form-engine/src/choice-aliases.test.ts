import { describe, expect, it } from 'vitest';
import { CHOICE_GROUPS, choiceCandidates, isSameChoice, normaliseChoice } from './choice-aliases';

describe('choice aliases — Hindi and English names for the same option', () => {
  it.each([
    ['पुरुष', 'Male'],
    ['पुरूष', 'Male'],
    ['पुरुष / Male', 'Male'],
    ['M', 'Male'],
    ['महिला', 'Female'],
    ['स्त्री / Female', 'Female'],
    ['तृतीय लिंग / Third Gender', 'Transgender'],
    ['ट्रांसजेंडर', 'Transgender'],
    ['किन्नर', 'Transgender'],
    ['अन्य', 'Other'],
  ])('reads %s as %s', (text, wanted) => {
    expect(isSameChoice(text, wanted)).toBe(true);
  });

  it.each([
    ['महिला', 'Male'],
    ['Female', 'Male'],
    ['स्त्री / Female', 'Male'],
    ['पुरुष', 'Female'],
    ['अन्य', 'Transgender'],
    ['तृतीय लिंग', 'Other'],
    ['O', 'Other'],
  ])('never reads %s as %s', (text, wanted) => {
    expect(isSameChoice(text, wanted)).toBe(false);
  });

  it('matches a value outside every group only against itself', () => {
    expect(isSameChoice('Bihar', 'bihar')).toBe(true);
    expect(isSameChoice('पुरुष', 'Bihar')).toBe(false);
  });

  it.each([
    // Category, as `category.code` hands it over.
    ['सामान्य', 'GEN'],
    ['अनारक्षित', 'GEN'],
    ['सामान्य (General)', 'GEN'],
    ['अनुसूचित जाति', 'SC'],
    ['Scheduled Caste', 'SC'],
    ['अनुसूचित जनजाति / ST', 'ST'],
    ['अन्य पिछड़ा वर्ग', 'OBC'],
    ['आर्थिक रूप से कमजोर वर्ग', 'EWS'],
    // Marital status, religion and relation, from the profile's keys.
    ['अविवाहित', 'single'],
    ['Unmarried', 'single'],
    ['विवाहित', 'married'],
    ['विधवा', 'widowed'],
    ['हिन्दू', 'hindu'],
    ['मुस्लिम', 'Muslim'],
    ['पिता', 'father'],
    ['पति', 'husband'],
    // Bihar places.
    ['बिहार', 'Bihar'],
    ['पटना', 'Patna'],
    ['पूर्णियाँ', 'Purnia'],
    ['Purnea', 'Purnia'],
    ['पूर्वी चम्पारण', 'East Champaran'],
    ['Purbi Champaran', 'East Champaran'],
    ['Gaya Ji', 'Gaya'],
    ['मुज़फ़्फ़रपुर', 'Muzaffarpur'],
    ['Saran (Chapra)', 'Saran'],
    ['Kaimur (Bhabua)', 'Kaimur'],
  ])('reads %s as %s', (text, wanted) => {
    expect(isSameChoice(text, wanted)).toBe(true);
  });

  it.each([
    // Bihar splits OBC into BC and EBC; the profile cannot say which, so neither is OBC.
    ['पिछड़ा वर्ग', 'OBC'],
    ['अत्यंत पिछड़ा वर्ग', 'OBC'],
    ['BC', 'OBC'],
    ['EBC', 'OBC'],
    ['BC-I', 'OBC'],
    ['अनुसूचित जनजाति', 'SC'],
    ['अनुसूचित जाति', 'ST'],
    ['सामान्य', 'EWS'],
    ['विवाहित', 'single'],
    ['पश्चिमी चंपारण', 'East Champaran'],
    ['Saran (Chapra)', 'Siwan'],
    ['पटना', 'Gaya'],
  ])('never reads %s as %s', (text, wanted) => {
    expect(isSameChoice(text, wanted)).toBe(false);
  });

  it('puts no word in two choice groups', () => {
    // Groups are exact synonyms. A word in two would silently make two different answers one.
    const owner = new Map<string, number>();
    CHOICE_GROUPS.forEach((group, index) => {
      for (const word of new Set(group.map(normaliseChoice))) {
        expect(owner.get(word), word).toBeUndefined();
        owner.set(word, index);
      }
    });
  });

  it('splits bracketed captions', () => {
    expect(choiceCandidates('सामान्य (General)')).toEqual([
      'सामान्य (general)',
      'सामान्य',
      'general',
    ]);
    expect(choiceCandidates('Kaimur (Bhabua)')).toEqual(['kaimur (bhabua)', 'kaimur', 'bhabua']);
  });

  it('splits bilingual captions and drops the required marker', () => {
    expect(choiceCandidates('पुरुष / Male *')).toEqual(['पुरुष / male', 'पुरुष', 'male']);
    expect(choiceCandidates('Male')).toEqual(['male']);
    expect(choiceCandidates('  ')).toEqual([]);
  });
});
