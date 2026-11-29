import { Book, Chapter, Language } from '../../types/book';
import { t } from '../i18n';
import {
  looksLikeChapterHeading,
  learnHeadingPrefixes,
  matchesHeadingPrefix,
  trimDecorativeEdges,
} from './chapterHeading';

type ItemKind = 'heading-tag' | 'para' | 'image';

interface Item {
  kind: ItemKind;
  text: string; // paragraph text or image id
  bold?: boolean; // the whole paragraph is wrapped in <strong>/<emphasis>
}

const GENERIC_TITLES = /^(?:unknown|untitled|no title|без названия|без назви|неизвестно|невідомо|книга|book)$/i;

/** Max paragraphs per chapter when a book has no recognizable chapter headings. */
const FALLBACK_CHUNK = 150;

function decodeEntities(s: string): string {
  if (s.indexOf('&') === -1) return s;
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    switch (e.toLowerCase()) {
      case 'amp': return '&';
      case 'lt': return '<';
      case 'gt': return '>';
      case 'quot': return '"';
      case 'apos': return "'";
      case 'nbsp': return '\u00a0';
      case 'mdash': return '—';
      case 'ndash': return '–';
      case 'laquo': return '«';
      case 'raquo': return '»';
      case 'hellip': return '…';
      default: return m;
    }
  });
}

/** Strips inline markup and normalizes whitespace. */
function cleanText(raw: string): string {
  return decodeEntities(raw.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
}

/** Whole paragraph is bold / emphasized, e.g. `<p><strong>Глава 1</strong></p>`. */
function isWhollyStyled(raw: string): boolean {
  if (!/<(?:strong|emphasis)\b/i.test(raw)) return false;
  const outside = raw.replace(/<(strong|emphasis)\b[^>]*>[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, '');
  return outside.trim() === '';
}

const IMAGE_HREF_RE = /<image\b[^>]*?[\s:](?:href|src)\s*=\s*["']#?([^"']+)["'][^>]*>/gi;

export function parseFb2Content(fileName: string, content: string, lang: Language = 'uk'): Book {
  const baseName = fileName.replace(/^.*[\\/]/, '').replace(/\.fb2(?:\.zip)?$/i, '').replace(/\.[^/.]+$/, '');

  // 1. Metadata (only from <description>, so body text can't be picked up by mistake)
  const descEnd = content.search(/<\/description>/i);
  const description = descEnd > 0 ? content.slice(0, descEnd) : content.slice(0, 20000);
  const titleInfo = description.match(/<title-info[^>]*>([\s\S]*?)<\/title-info>/i)?.[1] ?? description;

  const titleMatch = titleInfo.match(/<book-title[^>]*>([\s\S]*?)<\/book-title>/i);
  let title = titleMatch ? cleanText(titleMatch[1]) : '';
  if (!title || GENERIC_TITLES.test(title)) title = baseName;

  let author = t('unknownAuthor', lang);
  const authorBlock = titleInfo.match(/<author[^>]*>([\s\S]*?)<\/author>/i)?.[1];
  if (authorBlock) {
    const pick = (tag: string) => {
      const m = authorBlock.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
      return m ? cleanText(m[1]) : '';
    };
    const name = [pick('first-name'), pick('middle-name'), pick('last-name')].filter(Boolean).join(' ');
    author = name || pick('nickname') || author;
  }

  // 2. Binary images (attribute order may vary)
  const imagesMap: Record<string, string> = {};
  const binaryRegex = /<binary\b([^>]*)>([\s\S]*?)<\/binary>/gi;
  let bMatch: RegExpExecArray | null;
  while ((bMatch = binaryRegex.exec(content)) !== null) {
    const attrs = bMatch[1];
    const id = attrs.match(/\bid\s*=\s*["']([^"']+)["']/i)?.[1];
    const type = attrs.match(/content-type\s*=\s*["']([^"']+)["']/i)?.[1] || 'image/jpeg';
    const b64 = bMatch[2].replace(/\s+/g, '');
    if (id && b64) imagesMap[id] = `data:${type};base64,${b64}`;
  }

  // Cover image
  let coverUrl: string | undefined;
  const coverMatch = description.match(/<coverpage[^>]*>[\s\S]*?<image\b[^>]*?[\s:](?:href|src)\s*=\s*["']#?([^"']+)["']/i);
  if (coverMatch && imagesMap[coverMatch[1]]) {
    coverUrl = imagesMap[coverMatch[1]];
  } else {
    coverUrl = imagesMap['cover'] || imagesMap['img_0'] || Object.values(imagesMap)[0];
  }

  // 3. Main body (the first <body>; later ones are usually notes)
  const bodyMatch = content.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  let bodyContent = bodyMatch ? bodyMatch[1] : content;
  bodyContent = bodyContent.replace(/<binary\b[^>]*>[\s\S]*?<\/binary>/gi, '');

  // 4. Tokenize into headings / paragraphs / images
  const items: Item[] = [];
  const itemRegex =
    /<(title|subtitle|p|v|text-author)(?=[\s>/])[^>]*>([\s\S]*?)<\/\1>|<image\b[^>]*?[\s:](?:href|src)\s*=\s*["']#?([^"']+)["'][^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = itemRegex.exec(bodyContent)) !== null) {
    if (match[3] !== undefined) {
      // Block-level <image/> directly inside a <section>
      if (imagesMap[match[3]]) items.push({ kind: 'image', text: match[3] });
      continue;
    }

    const tag = match[1].toLowerCase();
    const raw = match[2] || '';

    if (tag === 'title') {
      // <title><p>Глава 1</p><p>Название</p></title> -> "Глава 1. Название"
      const parts = [...raw.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => cleanText(m[1])).filter(Boolean);
      if (parts.length === 0) parts.push(cleanText(raw));
      const text = parts.reduce((acc, p) => (!acc ? p : /[.!?:;,—–-]$/.test(acc) ? `${acc} ${p}` : `${acc}. ${p}`), '');
      if (text) items.push({ kind: 'heading-tag', text });
      continue;
    }

    // Inline images inside a paragraph
    let hasImage = false;
    for (const im of raw.matchAll(IMAGE_HREF_RE)) {
      if (imagesMap[im[1]]) {
        items.push({ kind: 'image', text: im[1] });
        hasImage = true;
      }
    }
    const text = cleanText(hasImage ? raw.replace(IMAGE_HREF_RE, '') : raw);
    if (!text) continue;
    items.push({ kind: 'para', text, bold: tag === 'subtitle' || isWhollyStyled(raw) });
  }

  // 5. Decide which paragraphs are chapter headings.
  //    a) explicit <title> tags; b) short paragraphs that look like "Глава N" / "Арка 8 — Глава N, …" / "Пролог";
  //    c) paragraphs sharing a prefix that most headings use ("Арка 8 — Конец, …").
  const isHeading = new Array<boolean>(items.length).fill(false);
  const candidates: number[] = [];
  items.forEach((it, i) => {
    if (it.kind === 'heading-tag') isHeading[i] = true;
    else if (it.kind === 'para' && looksLikeChapterHeading(it.text)) candidates.push(i);
  });

  // When the book clearly formats its headings in bold, ignore plain-text matches (dialogue etc.).
  const boldCandidates = candidates.filter((i) => items[i].bold).length;
  const requireBold = boldCandidates >= 3 && boldCandidates / candidates.length >= 0.8;
  const accepted = candidates.filter((i) => !requireBold || items[i].bold);
  accepted.forEach((i) => (isHeading[i] = true));

  const prefixes = learnHeadingPrefixes(accepted.map((i) => items[i].text));
  if (prefixes.length > 0) {
    items.forEach((it, i) => {
      if (it.kind === 'para' && !isHeading[i] && matchesHeadingPrefix(it.text, prefixes)) isHeading[i] = true;
    });
  }

  // 6. Build chapters
  const isEnglish = (() => {
    const sample = items.slice(0, 200).map((i) => i.text).join(' ');
    const latin = (sample.match(/[a-z]/gi) || []).length;
    const cyr = (sample.match(/[а-яёіїєґ]/gi) || []).length;
    return latin > cyr;
  })();
  const defaultPrefix = isEnglish ? 'Chapter' : t('chapter', lang);

  const chapters: Chapter[] = [];
  let currentTitle = '';
  let currentParagraphs: string[] = [];

  const pushChapter = (chTitle: string, paragraphs: string[]) => {
    const order = chapters.length + 1;
    const images: Record<string, string> = {};
    for (const p of paragraphs) {
      if (p.startsWith('[IMG:')) {
        const id = p.slice(5, -1);
        if (imagesMap[id]) images[id] = imagesMap[id];
      }
    }
    chapters.push({
      id: `ch_${order}`,
      title: chTitle || `${defaultPrefix} ${order}`,
      order,
      content: paragraphs,
      images,
    });
  };

  const flush = () => {
    const paragraphs = trimDecorativeEdges(currentParagraphs);
    if (paragraphs.length > 0) pushChapter(currentTitle, paragraphs);
    currentParagraphs = [];
  };

  items.forEach((it, i) => {
    if (isHeading[i]) {
      flush();
      currentTitle = it.text.substring(0, 120);
    } else {
      currentParagraphs.push(it.kind === 'image' ? `[IMG:${it.text}]` : it.text);
    }
  });
  flush();

  // No headings at all: split a giant single chapter into readable parts
  if (chapters.length === 1 && chapters[0].content.length > FALLBACK_CHUNK * 2 && !currentTitle) {
    const all = chapters[0].content;
    chapters.length = 0;
    for (let c = 0; c < all.length; c += FALLBACK_CHUNK) {
      const n = Math.floor(c / FALLBACK_CHUNK) + 1;
      pushChapter(isEnglish ? `Part ${n}` : `${t('part', lang)} ${n}`, all.slice(c, c + FALLBACK_CHUNK));
    }
  }

  if (chapters.length === 0) {
    chapters.push({
      id: 'ch_1',
      title: title || `${defaultPrefix} 1`,
      order: 1,
      content: [t('statusEmptyContent', lang)],
    });
  }

  const bookId = 'book_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);

  return {
    id: bookId,
    title,
    author,
    coverUrl,
    format: 'fb2',
    totalChapters: chapters.length,
    currentChapterId: chapters[0].id,
    currentChapterIndex: 0,
    scrollPercentage: 0,
    currentParagraphIndex: 0,
    lastReadTimestamp: Date.now(),
    addedTimestamp: Date.now(),
    chapters,
  };
}
