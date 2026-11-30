/** The birth year field: empty is allowed (the answer is optional). Pure. */
export function parseBirthYear(
  text: string,
  range: { readonly min: number; readonly max: number },
): number | null | 'invalid' {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  if (!/^\d{4}$/.test(trimmed)) return 'invalid';
  const year = Number(trimmed);
  return year >= range.min && year <= range.max ? year : 'invalid';
}
