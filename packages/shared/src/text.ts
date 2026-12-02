// Allowlist: ASCII, Latin, Greek, Cyrillic, dashes and quotes. Everything else, including zero-width and
// bidi controls, is rejected. Explicit ranges because Hermes support for \p{...} is not dependable.
const ALLOWED = /^[ -~À-ɏͰ-ϿЀ-ԯḀ-῿‐-―‘-‟]*$/;
const LATIN = /[A-Za-zÀ-ɏḀ-ỿ]/;
const CYRILLIC = /[Ѐ-ԯ]/;
const GREEK = /[Ͱ-Ͽἀ-῿]/;
const WORD_BREAK = /[ -@[-`{-~‐-―‘-‟]+/;

/** NFKC + trim. Returns null for disallowed characters or a word that mixes scripts (homograph). */
export function cleanText(input: string): string | null {
  const value = input.normalize('NFKC').trim();
  if (!ALLOWED.test(value)) return null;
  const mixed = value
    .split(WORD_BREAK)
    .some((word) => [LATIN, CYRILLIC, GREEK].filter((script) => script.test(word)).length > 1);
  return mixed ? null : value;
}

/** Canonical form used for uniqueness of emails, user names and organisation names. */
export function canonicalize(input: string): string | null {
  return cleanText(input)?.toLowerCase() ?? null;
}

/** Bulgarian BULSTAT / EIK check digits (9 or 13 digits). */
export function isValidEik(eik: string): boolean {
  if (eik.length !== 9 && eik.length !== 13) return false;
  const d = Array.from(eik, Number);
  if (d.some((n) => !Number.isInteger(n))) return false;
  const check = (from: number, first: number[], second: number[]) => {
    const sum = (weights: number[]) => weights.reduce((acc, w, i) => acc + w * d[from + i]!, 0) % 11;
    const a = sum(first);
    return a < 10 ? a : sum(second) % 10;
  };
  if (check(0, [1, 2, 3, 4, 5, 6, 7, 8], [3, 4, 5, 6, 7, 8, 9, 10]) !== d[8]) return false;
  return eik.length === 9 || check(8, [2, 7, 3, 5], [4, 9, 5, 7]) === d[12];
}
