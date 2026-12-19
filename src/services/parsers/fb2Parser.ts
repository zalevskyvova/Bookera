import { walkContent } from './chapter';
import { Book, Chapter, Language } from '../../types/book';
import { t } from '../i18n';
import {
  looksLikeChapterHeading,
  learnHeadingPrefixes,
  matchesHeadingPrefix,
  trimDecorativeEdges,
} from './chapterHeading';

type ItemKind = 'heading-tag' | 'para' | 'image' | 'section';

interface Item {
  kind: ItemKind;
  text: string; // paragraph text or image id
  bold?: boolean; // the whole paragraph is wrapped in <strong>/<emphasis>
}

const GENERIC_TITLES = /^(?:unknown|untitled|no title|без названия|без назви|неизвестно|невідомо|книга|book)$/i;

/** Max paragraphs per chapter when a book has no recognizable chapter headings. */
const FALLBACK_CHUNK = 150;

const ENTITIES: Record<string, string> = {
  nbsp: '\u00a0', mdash: '—', ndash: '–', laquo: '«', raquo: '»', hellip: '…',
};

export function parseFb2Content(
  fileName: string, content: string, lang: Language = 'uk', parser = new DOMParser(),
  onProgress?: (current: number, total: number) => void
): Book {
  // XML parsers only decode the predefined XML entities and numeric references.
  content = content.replace(/&(nbsp|mdash|ndash|laquo|raquo|hellip);/gi, (_, name: string) => ENTITIES[name.toLowerCase()]);
  let doc = parser.parseFromString(content, 'text/xml');
  if (doc.querySelector('parsererror')) {
    doc = parser.parseFromString(content, 'text/html');
    // HTML treats the contents of <title> as raw text, including FB2 paragraph tags.
    doc.querySelectorAll('title').forEach(el => {
      const text = el.textContent || '';
      if (/<p[\s>]/i.test(text)) el.textContent = parser.parseFromString(text, 'text/html').body.textContent;
    });
  }

  const description = doc.querySelector('description') || doc;
  const info = description.querySelector('title-info') || description;
  const rawTitle = info.querySelector('book-title')?.textContent?.replace(/\s+/g, ' ').trim();
  const title = rawTitle && !GENERIC_TITLES.test(rawTitle)
    ? rawTitle : fileName.replace(/^.*[\\/]/, '').replace(/\.fb2(?:\.zip)?$|\.[^/.]+$/i, '');
  const writer = info.querySelector('author');
  const author = ['first-name', 'middle-name', 'last-name'].map(tag => writer?.querySelector(tag)?.textContent?.trim())
    .filter(Boolean).join(' ') || writer?.querySelector('nickname')?.textContent?.trim() || t('unknownAuthor', lang);

  const images: Record<string, string> = Object.create(null);
  const binaries = doc.querySelectorAll('binary');
  binaries.forEach((el, index) => {
    const id = el.getAttribute('id');
    const data = el.textContent?.replace(/\s+/g, '');
    const type = el.getAttribute('content-type') || 'image/jpeg';
    if (id && data) images[id] = 'data:' + type + ';base64,' + data;
    onProgress?.(index + 1, binaries.length);
  });
  function imageId(el: Element | null) {
    return Array.from(el?.attributes ?? []).find(a => /(^|:)(href|src)$/i.test(a.name))?.value.replace(/^#/, '') || '';
  }
  const coverUrl = images[imageId(description.querySelector('coverpage image, coverpage img'))] ||
    images.img_0 || images.cover || Object.values(images)[0];

  const items: Item[] = [];
  walkContent(doc.querySelector('body') || doc.documentElement, (text, heading, bold) => {
    items.push({ kind: heading ? 'heading-tag' : 'para', text, bold });
  }, el => {
    const id = imageId(el);
    if (images[id]) items.push({ kind: 'image', text: id });
  }, () => items.push({ kind: 'section', text: '' }));

  // Decide which paragraphs are chapter headings.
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

  // Build chapters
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
    chapters.push({
      id: `ch_${order}`,
      title: chTitle || `${defaultPrefix} ${order}`,
      order,
      content: paragraphs,
    });
  };

  const flush = () => {
    const paragraphs = trimDecorativeEdges(currentParagraphs);
    if (paragraphs.length > 0) {
      pushChapter(currentTitle, paragraphs);
      currentTitle = '';
    }
    currentParagraphs = [];
  };

  items.forEach((it, i) => {
    if (it.kind === 'section' || isHeading[i]) {
      flush();
      if (isHeading[i]) currentTitle = it.text.substring(0, 120);
    } else {
      currentParagraphs.push(it.kind === 'image' ? `[IMG:${it.text}]` : it.text);
    }
  });
  flush();

  // No headings at all: split a giant single chapter into readable parts
  if (chapters.length === 1 && chapters[0].content.length > FALLBACK_CHUNK * 2 && !isHeading.includes(true)) {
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
      title: title || (isEnglish ? 'Chapter 1' : `${t('chapter', lang)} 1`),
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
    images,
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
