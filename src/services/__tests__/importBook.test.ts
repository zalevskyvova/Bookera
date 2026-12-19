// @vitest-environment node
import JSZip from 'jszip';
import { expect, test, vi } from 'vitest';
import { parseImport } from '../parseImport';

test('worker decodes Windows-1251 TXT without browser globals', async () => {
  expect(typeof DOMParser).toBe('undefined');
  const book = await parseImport('a.txt', Uint8Array.of(0xd2, 0xee, 0xec).buffer, 'uk', vi.fn());
  expect(book.chapters[0].content).toEqual(['Том']);
});

test('worker extracts FB2 from ZIP with entities and image keys', async () => {
  const zip = new JSZip();
  zip.file('dir/read.fb2', '<FictionBook xmlns:l="http://www.w3.org/1999/xlink"><body><section><p>Кіт &amp; пес</p><image l:href="#a"/></section></body><binary id="a">YQ==</binary></FictionBook>');
  const progress = vi.fn();
  const book = await parseImport('a.zip', await zip.generateAsync({ type: 'arraybuffer' }), 'uk', progress);
  expect(book.chapters[0].content).toEqual(['Кіт & пес', '[IMG:a]']);
  expect(progress).toHaveBeenCalledWith(expect.stringContaining('ZIP 100%'));
  expect(progress).toHaveBeenCalledWith(expect.stringContaining('FB2: 1'));
});

test('worker reports text import progress without flooding the UI', async () => {
  const progress = vi.fn();
  await parseImport('long.txt', new TextEncoder().encode('line\n'.repeat(12000)).buffer, 'en', progress);
  expect(progress).toHaveBeenCalledWith(expect.stringContaining('TXT: 12001'));
  expect(progress.mock.calls.length).toBeLessThan(110);
});

test('worker reads EPUB paths, DC metadata and nested text without DOMParser', async () => {
  const zip = new JSZip();
  zip.file('META-INF/container.xml', '<container><rootfile full-path="dir/book.opf"/></container>');
  zip.file('dir/book.opf', '<package><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Книга</dc:title></metadata><manifest><item id="c" href="../c%201.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c"/></spine></package>');
  zip.file('c 1.xhtml', '<body><blockquote><p>One &amp; two</p></blockquote></body>');
  const book = await parseImport('a.epub', await zip.generateAsync({ type: 'arraybuffer' }), 'uk', vi.fn());
  expect(book.title).toBe('Книга');
  expect(book.chapters[0].content).toEqual(['One & two']);
});
