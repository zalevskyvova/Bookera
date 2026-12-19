// Shared heuristics for detecting chapter headings in plain-text paragraphs.

// Keywords that must be accompanied by a number ("Глава 5", "Part IV", "Том первый").
const NUMBERED_KEYWORDS = [
  'глава', 'розділ', 'том', 'часть', 'частина', 'книга', 'арка', 'эпизод', 'епізод', 'акт',
  'інтерлюдія', 'интерлюдия', 'chapter', 'part', 'volume', 'vol', 'book', 'arc', 'episode', 'act',
].join('|');

// Keywords that can stand on their own ("Пролог", "Интерлюдия, “Убирк”").
const STANDALONE_KEYWORDS = [
  'пролог', 'эпилог', 'епілог', 'интерлюдия', 'інтерлюдія', 'послесловие', 'післямова',
  'prologue', 'epilogue', 'interlude', 'afterword',
].join('|');

const ORDINALS = [
  'перв(?:ая|ый|а|ий)', 'втор(?:ая|ой)', 'друг(?:а|ий)', 'трет(?:ья|ий|я|ій)',
  'четв[её]рт(?:ая|ый|а|ий)', "п['’]?ят(?:ая|ый|а|ий)", 'шест(?:ая|ой)', 'шост(?:а|ий)',
  'седьм(?:ая|ой)', 'сьом(?:а|ий)', 'восьм(?:ая|ой|а|ий)', "дев['’]?ят(?:ая|ый|а|ий)",
  'десят(?:ая|ый|а|ий)',
  'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth',
  'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
].join('|');

const NUM = `(?:\\d+|[IVXLCDM]+|${ORDINALS})`;
const PUNCT = `_.,:;!?()\\[\\]"'«»“”„—–\\-`;
// The number must end the word: "Глава 5," / "Глава 5 —" / "Глава 5" (end).
const AFTER_NUM = `(?=$|[\\s${PUNCT}])`;
// After a standalone keyword only punctuation, a number or the end may follow.
const AFTER_STANDALONE = `(?=\\s*(?:$|\\d|[${PUNCT}]))`;

const HEADING_RE = new RegExp(
  '^(?:' +
    // "Глава 5", "Арка 8 — Глава 1, “…”", "Part IV", "Том первый"
    `(?:${NUMBERED_KEYWORDS})[\\s.:_–—-]*(?:№\\s*)?(${NUM})${AFTER_NUM}` +
    // "VIII АРКА — …", "2 часть", "Первая глава"
    `|(${NUM})[.)]?\\s*(?:${NUMBERED_KEYWORDS})${AFTER_STANDALONE}` +
    // "Пролог", "Интерлюдия, “Убирк”"
    `|(?:${STANDALONE_KEYWORDS})${AFTER_STANDALONE}` +
  ')',
  'i'
);

/** Invisible "filler" characters that some books use as blank spacer paragraphs. */
const FILLER_RE = /[\u115F\u1160\u3164\uFFA0\u2800\u200B-\u200D\u2060\uFEFF]/g;

/** True if a short paragraph looks like a chapter heading ("Глава 1", "Арка 8 — Глава 1, …", "Пролог"). */
export function looksLikeChapterHeading(text: string, maxLength = 120): boolean {
  const t = text.trim();
  if (!t || t.length > maxLength) return false;
  const m = HEADING_RE.exec(t);
  if (!m) return false;
  // Roman numerals must be upper-case, otherwise "Book did…" or "Part mix…" would match.
  const num = m[1] || m[2];
  if (num && /^[ivxlcdm]+$/i.test(num) && num !== num.toUpperCase()) return false;
  return true;
}

/**
 * Returns the repeating "prefix" of a heading — everything up to and including the first number
 * and the separator after it ("Арка 8 — Глава 1" -> "Арка 8 — "). Books that prefix every heading
 * this way can then have unusual headings ("Арка 8 — Конец, …") detected by the shared prefix.
 */
export function headingPrefixKey(text: string): string | null {
  const m = text.match(/^([^\d]{1,30}?\d+[^\p{L}\p{N}]+)/u);
  if (!m) return null;
  const key = m[1];
  if (!/\p{L}/u.test(key) || key.trim().length < 3) return null;
  return key;
}

/** Collects prefixes shared by at least `minCount` detected headings. */
export function learnHeadingPrefixes(headings: string[], minCount = 3): string[] {
  const counts = new Map<string, number>();
  for (const h of headings) {
    const key = headingPrefixKey(h);
    if (key) counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()].filter(([, n]) => n >= minCount).map(([k]) => k);
}

/** True if the text starts with one of the learned heading prefixes followed by a word. */
export function matchesHeadingPrefix(text: string, prefixes: string[], maxLength = 150): boolean {
  if (prefixes.length === 0 || text.length > maxLength) return false;
  return prefixes.some((p) => text.startsWith(p) && /^\p{L}/u.test(text.slice(p.length)));
}

/** A paragraph without any letters or digits (scene separators "※※※", "* * *", spacers). */
export function isDecorativeParagraph(text: string): boolean {
  if (text.startsWith('[IMG:')) return false;
  return !/[\p{L}\p{N}]/u.test(text.replace(FILLER_RE, ''));
}

/** Removes separators / blank spacers from the beginning and end of a chapter. */
export function trimDecorativeEdges(paragraphs: string[]): string[] {
  let start = 0;
  let end = paragraphs.length;
  while (start < end && isDecorativeParagraph(paragraphs[start])) start++;
  while (end > start && isDecorativeParagraph(paragraphs[end - 1])) end--;
  return start === 0 && end === paragraphs.length ? paragraphs : paragraphs.slice(start, end);
}
