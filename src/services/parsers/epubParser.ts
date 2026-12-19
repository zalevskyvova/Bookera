import { walkContent } from './chapter';
import { looksLikeChapterHeading } from './chapterHeading';
import { decodeTextBuffer } from '../encoding';
import JSZip from 'jszip';
import { Book, Chapter, Language } from '../../types/book';
import { t } from '../i18n';

export async function parseEpubFile(
  fileName: string,
  fileData: ArrayBuffer,
  checkCancelled?: () => boolean,
  onProgress?: (current: number, total: number) => void,
  lang: Language = 'uk',
  parser = new DOMParser()
): Promise<Book> {
  const zip = await JSZip.loadAsync(fileData);

  // 1. Find rootfile in container.xml
  const containerXml = await zip.file('META-INF/container.xml')?.async('arraybuffer').then(decodeTextBuffer);
  if (!containerXml) {
    throw new Error(t('errEpubNoContainer', lang));
  }

  const containerDoc = parser.parseFromString(containerXml, 'text/xml');
  const rootfileEl = containerDoc.querySelector('rootfile');
  const opfPath = resolvePath('', rootfileEl?.getAttribute('full-path') || '');
  if (!opfPath) {
    throw new Error(t('errEpubNoFullPath', lang));
  }

  function resolvePath(base: string, href: string) {
    const parts = href.startsWith('/') ? [] : base.split('/').slice(0, -1);
    let path = href.split(/[?#]/)[0];
    try {
      path = decodeURIComponent(path);
    } catch {
      // Some archives contain literal percent signs.
    }
    for (const part of path.split('/')) {
      if (part === '..') parts.pop();
      else if (part && part !== '.') parts.push(part);
    }
    return parts.join('/');
  }

  // 2. Read OPF file
  const opfXml = await zip.file(opfPath)?.async('arraybuffer').then(decodeTextBuffer);
  if (!opfXml) {
    throw new Error(t('errEpubOpfFail', lang, { path: opfPath }));
  }

  const opfDoc = parser.parseFromString(opfXml, 'text/xml');

  const metadata = Array.from(opfDoc.querySelector('metadata')?.children ?? []);
  const field = (name: string) => metadata.find(el => el.localName.split(':').pop() === name)?.textContent?.trim();
  const title = field('title') || fileName.replace(/\.[^/.]+$/, '');
  const author = field('creator') || t('unknownAuthor', lang);

  // Manifest items map: id -> { href, mediaType }
  const manifest: Record<string, { href: string; mediaType: string }> = Object.create(null);
  let coverId = '';
  const itemEls = opfDoc.querySelectorAll('manifest > item');
  itemEls.forEach((el) => {
    const id = el.getAttribute('id');
    const href = el.getAttribute('href');
    const mediaType = el.getAttribute('media-type');
    if (id && href && mediaType) {
      manifest[id] = { href: resolvePath(opfPath, href), mediaType };
      if (el.getAttribute('properties')?.split(/\s+/).includes('cover-image')) coverId = id;
    }
  });

  const images: Record<string, string> = Object.create(null);
  for (const { href, mediaType } of Object.values(manifest)) {
    if (!mediaType.startsWith('image/') || images[href]) continue;
    const file = zip.file(href);
    if (file) images[href] = 'data:' + mediaType + ';base64,' + await file.async('base64');
  }
  coverId ||= opfDoc.querySelector('metadata > meta[name="cover"]')?.getAttribute('content') || 'cover';
  const cover = manifest[coverId] || manifest['cover-image'];
  const coverUrl = images[cover?.href] || Object.entries(images).find(([path]) => /cover/i.test(path))?.[1];

  // 3. Spine (reading order)
  const spineItems = opfDoc.querySelectorAll('spine > itemref');
  const chapters: Chapter[] = [];
  let chIndex = 1;

  for (let i = 0; i < spineItems.length; i++) {
    if (checkCancelled && checkCancelled()) {
      throw new DOMException('Scanning cancelled by user', 'AbortError');
    }
    if (onProgress && (i % 3 === 0 || i === spineItems.length - 1)) {
      onProgress(i + 1, spineItems.length);
    }
    const idref = spineItems[i].getAttribute('idref');
    if (!idref || !manifest[idref]) continue;

    const href = manifest[idref].href;
    const chapterFile = zip.file(href);
    if (!chapterFile) continue;

    const chapterHtml = decodeTextBuffer(await chapterFile.async('arraybuffer'));
    const doc = parser.parseFromString(chapterHtml, 'text/html');

    const isEnglish = /[a-zA-Z]{4,}/.test(title);
    const defaultPrefix = isEnglish ? 'Chapter' : t('chapter', lang);
    let chapterTitle = doc.querySelector('h1, h2, h3, title')?.textContent?.trim() || `${defaultPrefix} ${chIndex}`;
    chapterTitle = chapterTitle.replace(/\s+/g, ' ').substring(0, 80);

    let paragraphs: string[] = [];
    function finish() {
      if (!paragraphs.length) return;
      chapters.push({ id: 'ch_' + chIndex, title: chapterTitle, order: chIndex, content: paragraphs });
      chIndex++;
      paragraphs = [];
    }

    walkContent(doc.querySelector('body') || doc.documentElement, (text, heading) => {
      if (heading || looksLikeChapterHeading(text, 99)) {
        finish();
        chapterTitle = text.slice(0, 80);
      } else {
        paragraphs.push(text);
      }
    }, el => {
      const src = el.getAttribute('src') || el.getAttribute('href') || el.getAttribute('xlink:href');
      if (!src) return;
      const key = resolvePath(href, src);
      if (images[key]) paragraphs.push('[IMG:' + key + ']');
    });
    finish();
  }

  if (chapters.length === 0) {
    chapters.push({
      id: 'ch_1',
      title: title,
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
    format: 'epub',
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
