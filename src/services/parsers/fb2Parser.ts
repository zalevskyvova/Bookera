import { chapterRegex, walkContent } from './chapter';
import { Book, Chapter, Language } from '../../types/book';
import { t } from '../i18n';

export function parseFb2Content(
  fileName: string, content: string, lang: Language = 'uk', parser = new DOMParser(),
  onProgress?: (current: number, total: number) => void
): Book {
  let doc = parser.parseFromString(content, 'text/xml');
  if (doc.querySelector('parsererror')) {
    doc = parser.parseFromString(content, 'text/html');
    // HTML treats the contents of <title> as raw text, including FB2 paragraph tags.
    doc.querySelectorAll('title').forEach(el => {
      const text = el.textContent || '';
      if (/<p[\s>]/i.test(text)) el.textContent = parser.parseFromString(text, 'text/html').body.textContent;
    });
  }

  const title = doc.querySelector('book-title')?.textContent?.trim() || fileName.replace(/\.[^/.]+$/, '');
  const writer = doc.querySelector('author');
  const author = ['first-name', 'last-name'].map(tag => writer?.querySelector(tag)?.textContent?.trim())
    .filter(Boolean).join(' ') || t('unknownAuthor', lang);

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
  const coverUrl = images[imageId(doc.querySelector('coverpage image, coverpage img'))] ||
    images.img_0 || images.cover || Object.values(images)[0];

  const isEnglish = /[a-zA-Z]{4,}/.test(title);
  const defaultPrefix = isEnglish ? 'Chapter' : t('chapter', lang);

  const chapters: Chapter[] = [];
  let currentTitle = '';
  let paragraphs: string[] = [];
  function finish() {
    if (!paragraphs.length) return;
    const order = chapters.length + 1;
    chapters.push({ id: 'ch_' + order, order, title: currentTitle || defaultPrefix + ' ' + order, content: paragraphs });
    currentTitle = '';
    paragraphs = [];
  }

  walkContent(doc.querySelector('body') || doc.documentElement, (text, heading) => {
    if (heading || (text.length < 100 && chapterRegex.test(text))) {
      finish();
      currentTitle = text.slice(0, 80);
    } else {
      paragraphs.push(text);
    }
  }, el => {
    const id = imageId(el);
    if (images[id]) paragraphs.push('[IMG:' + id + ']');
  }, finish);
  finish();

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
