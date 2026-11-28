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

const CHOICE_GROUPS: readonly (readonly string[])[] = [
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
 * `["पुरुष / male", "पुरुष", "male"]`.
 */
export function choiceCandidates(text: string): string[] {
  const whole = normaliseChoice(text.replace(/\*+\s*$/, ''));
  if (!whole) return [];
  const parts = whole
    .split(/[/|]/)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length > 1 ? [whole, ...parts] : [whole];
}

/** Whether an option's text names exactly the wanted choice, in any language it is captioned in. */
export function isSameChoice(text: string, wanted: string): boolean {
  const aliases = choiceAliases(wanted);
  return choiceCandidates(text).some((candidate) => aliases.has(candidate));
}
