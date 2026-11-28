import { describe, expect, it } from 'vitest';
import { choiceCandidates, isSameChoice } from './choice-aliases';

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

  it('splits bilingual captions and drops the required marker', () => {
    expect(choiceCandidates('पुरुष / Male *')).toEqual(['पुरुष / male', 'पुरुष', 'male']);
    expect(choiceCandidates('Male')).toEqual(['male']);
    expect(choiceCandidates('  ')).toEqual([]);
  });
});
