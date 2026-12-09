/**
 * Words that name the same choice on a form's option list.
 * docs/FORM_ENGINE.md §7 (transforms) — this is the matching half: a transform says what the
 * value is, this says which of a page's options stands for it.
 *
 * Portals caption the same choice in English, Hindi, or both ("पुरुष / Male"), and some only
 * in Hindi ("पुरुष"). The customer profile stores one English key, so without this a Hindi-only
 * option never matches and the operator has to pick it by hand.
 *
 * The rule that matters: **aliases are only ever matched exactly.** A group lists words that
 * mean the same thing and nothing else; a value that is not in any group matches only itself.
 * "Other" is deliberately not an alias of "Third Gender" — they are different answers, and
 * picking one for the other would put a wrong value into a government application.
 */

import { BIHAR_DISTRICT_GROUPS, BIHAR_STATE_GROUP } from './places-bihar';

export const CHOICE_GROUPS: readonly (readonly string[])[] = [
  // Gender. Single letters are portal option codes ("M", "F", "T").
  ['male', 'm', 'man', 'पुरुष', 'पुरूष', 'नर'],
  ['female', 'f', 'woman', 'महिला', 'स्त्री', 'औरत', 'नारी'],
  [
    'transgender',
    't',
    'third gender',
    'तृतीय लिंग',
    'ट्रांसजेंडर',
    'थर्ड जेंडर',
    'किन्नर',
    'उभयलिंगी',
  ],
  // No "O": unlike M/F/T it is not a settled gender code, and portals reuse it for other lists.
  ['other', 'अन्य'],

  /*
   * Reservation category. The `category.code` transform hands over GEN / OBC / SC / ST / EWS.
   *
   * OBC is deliberately NOT an alias of Bihar's BC (पिछड़ा वर्ग, BC-II) or EBC (अत्यंत पिछड़ा
   * वर्ग, BC-I). Bihar's state forms split OBC in two, and the profile cannot say which half a
   * customer is in — so on a Bihar list the box stays empty for the operator to pick, rather than
   * landing on the wrong half of a caste category.
   */
  ['gen', 'general', 'ur', 'unreserved', 'सामान्य', 'सामान्य वर्ग', 'अनारक्षित', 'अनारक्षित वर्ग'],
  ['obc', 'other backward class', 'other backward classes', 'अन्य पिछड़ा वर्ग', 'ओबीसी'],
  ['sc', 'scheduled caste', 'scheduled castes', 'अनुसूचित जाति', 'एससी', 'अ.जा.'],
  ['st', 'scheduled tribe', 'scheduled tribes', 'अनुसूचित जनजाति', 'एसटी', 'अ.ज.जा.'],
  [
    'ews',
    'economically weaker section',
    'economically weaker sections',
    'आर्थिक रूप से कमजोर वर्ग',
    'आर्थिक रूप से कमज़ोर वर्ग',
    'ईडब्ल्यूएस',
  ],

  // Marital status, from the profile's keys. "Separated" has no settled Hindi option word.
  ['single', 'unmarried', 'never married', 'अविवाहित', 'अविवाहिता'],
  ['married', 'विवाहित', 'विवाहिता'],
  ['widowed', 'widow', 'widower', 'विधवा', 'विधुर', 'विधवा/विधुर'],
  ['divorced', 'divorcee', 'तलाकशुदा', 'तलाकशुदा/तलाकशुदा'],

  // Religion, as free text in the profile.
  ['hindu', 'हिन्दू', 'हिंदू'],
  ['muslim', 'islam', 'मुस्लिम', 'इस्लाम'],
  ['christian', 'ईसाई'],
  ['sikh', 'सिख'],
  ['buddhist', 'बौद्ध'],
  ['jain', 'जैन'],

  // Guardian relation, from the profile's keys.
  ['father', 'पिता'],
  ['mother', 'माता', 'माँ'],
  ['husband', 'पति'],
  ['wife', 'पत्नी'],
  ['brother', 'भाई'],
  ['sister', 'बहन'],

  // Places (places-bihar.ts).
  BIHAR_STATE_GROUP,
  ...BIHAR_DISTRICT_GROUPS,
];

export function normaliseChoice(text: string): string {
  return text.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
}

const ALIASES = new Map<string, ReadonlySet<string>>();
for (const group of CHOICE_GROUPS) {
  const set = new Set(group.map(normaliseChoice));
  for (const word of set) ALIASES.set(word, set);
}

/** Every word that names the same choice as `value`, including itself. */
export function choiceAliases(value: string): ReadonlySet<string> {
  const key = normaliseChoice(value);
  return ALIASES.get(key) ?? new Set([key]);
}

/**
 * The forms an option's text can be read in: whole, and each side of a bilingual separator,
 * with a trailing required-marker asterisk dropped. "पुरुष / Male *" reads as
 * `["पुरुष / male", "पुरुष", "male"]`, and Bihar's bracketed captions — "सामान्य (General)",
 * "Saran (Chapra)" — as `["सामान्य (general)", "सामान्य", "general"]`.
 */
export function choiceCandidates(text: string): string[] {
  const whole = normaliseChoice(text.replace(/\*+\s*$/, ''));
  if (!whole) return [];
  const bracket = whole.match(/^(.+?)\s*\((.+)\)$/);
  const pieces = bracket ? [bracket[1] ?? '', bracket[2] ?? ''] : [whole];
  const parts = pieces
    .flatMap((piece) => piece.split(/[/|]/))
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length > 1 || parts[0] !== whole ? [whole, ...parts] : [whole];
}

/** Whether an option's text names exactly the wanted choice, in any language it is captioned in. */
export function isSameChoice(text: string, wanted: string): boolean {
  const aliases = choiceAliases(wanted);
  return choiceCandidates(text).some((candidate) => aliases.has(candidate));
}
