import { expect, test } from 'vitest';
import JSZip from 'jszip';
import { parseFb2Content } from '../fb2Parser';
import { parseTxtContent } from '../txtParser';
import { parseEpubFile } from '../epubParser';
import { decodeTextBuffer } from '../../encoding';
import { parseImport } from '../../parseImport';
import { calculateBookProgress } from '../../../types/book';

test('encoding declaration takes priority over valid UTF-8, BOM over fallback', () => {
  const xml = '<?xml version="1.0" encoding="cp1251"?>';
  expect(decodeTextBuffer(Uint8Array.of(...new TextEncoder().encode(xml), 0xd0, 0x90).buffer)).toBe(xml + 'Рђ');
  expect(decodeTextBuffer(Uint8Array.of(0xd2, 0xee, 0xec).buffer)).toBe('Том');
  expect(decodeTextBuffer(Uint8Array.of(254, 255, 4, 16).buffer)).toBe('А');
  expect(decodeTextBuffer(Uint8Array.of(255, 254, 16, 4).buffer)).toBe('А');
  expect(decodeTextBuffer(new TextEncoder().encode('\ufeffКиїв').buffer)).toBe('Київ');
  const koi = "<?xml version='1.0' encoding='koi8-r'?>";
  expect(decodeTextBuffer(Uint8Array.of(...new TextEncoder().encode(koi), 0xe1).buffer)).toBe(koi + 'А');
  expect(decodeTextBuffer(new TextEncoder().encode('\ufeff' + xml + 'Київ').buffer)).toBe(xml + 'Київ');
});

test('progress uses the percentage inside a chapter', () => {
  expect(calculateBookProgress(1, 50, 4)).toBe(37.5);
  expect(calculateBookProgress(3, 100, 4)).toBe(100);
  expect(calculateBookProgress(0, 0, 0)).toBe(0);
});

test('only headings split prose', () => {
  const book = parseTxtContent('a', 'Пролог\nНачало\nТом пошел домой\nЧасть людей ушла\nРозділ II\nКінець');
  expect(book.chapters.map(c => c.content)).toEqual([['Начало', 'Том пошел домой', 'Часть людей ушла'], ['Кінець']]);
});

test('a period in dialogue does not make a chapter heading', () => {
  const book = parseTxtContent('a', 'Глава 1\nТом сказал...\nТом... Ты здесь?\nЧасть людей...\nТом II\nФінал');
  expect(book.chapters.map(c => c.content)).toEqual([['Том сказал...', 'Том... Ты здесь?', 'Часть людей...'], ['Фінал']]);
});

test('numbered and ordinal headings work alongside legacy separators', () => {
  const book = parseTxtContent('a', 'Chapter_1\nOne\nPart II\nTwo\nТретя глава\nТри');
  expect(book.chapters.map(c => c.title)).toEqual(['Chapter_1', 'Part II', 'Третя глава']);
});

test('FB2 worker combines metadata, styled headings, section breaks and inline images', async () => {
  const xml = '<FictionBook><description><title-info><book-title>Untitled</book-title>' +
    '<author><nickname>Writer</nickname></author></title-info></description><body>' +
    '<section><title><p>Part I</p><p>Start</p></title><p>Intro</p><p>***</p>' +
    [1, 2, 3, 4].map(n => `<p><strong>Arc ${n}</strong></p><p>Text</p>`).join('') +
    '<p>Chapter 5 was short.</p><p>Before<image href="#pic"/>After</p></section>' +
    '<section><p>Last</p></section></body><binary id="pic">YQ==</binary></FictionBook>';
  const book = await parseImport('My.book.fb2', new TextEncoder().encode(xml).buffer, 'en', () => {});
  expect(book).toMatchObject({ title: 'My.book', author: 'Writer', totalChapters: 6 });
  expect(book.chapters[0]).toMatchObject({ title: 'Part I. Start', content: ['Intro'] });
  expect(book.chapters[4].content).toEqual(['Text', 'Chapter 5 was short.', 'Before', '[IMG:pic]', 'After']);
  expect(book.chapters[5]).toMatchObject({ title: 'Chapter 6', content: ['Last'] });
  expect(book.images?.pic).toBe('data:image/jpeg;base64,YQ==');
});

test('FB2 carries a parent title into its first untitled section only', () => {
  const book = parseFb2Content('a.fb2', '<FictionBook><body><section><title>Start</title>' +
    '<section><p>A &mdash; B</p></section><section><p>Next</p></section></section></body></FictionBook>');
  expect(book.chapters.map(c => c.title)).toEqual(['Start', 'Chapter 2']);
  expect(book.chapters[0].content).toEqual(['A — B']);
});

test('FB2 splits long unstructured books without splitting titled chapters', () => {
  const lines = '<p>Text</p>'.repeat(301);
  const parse = (heading: string) => parseFb2Content('a.fb2', `<FictionBook><body>${heading}${lines}</body></FictionBook>`);
  expect(parse('').chapters.map(c => c.content.length)).toEqual([150, 150, 1]);
  expect(parse('<title>Start</title>').totalChapters).toBe(1);
});

test('FB2 handles unbound image prefixes and malformed XML', () => {
  const book = parseFb2Content('b.fb2', '<FictionBook><description><title-info><book-title>A &amp; B</book-title></title-info></description>' +
    '<body><section><title><p>Вступ</p></title><p>One & two</p><image l:href="#a"/></section></body>' +
    '<binary id="a" content-type="image/jpeg">YQ==</binary></FictionBook>');
  expect(book.title).toBe('A & B');
  expect(book.chapters[0]).toMatchObject({ title: 'Вступ', content: ['One & two', '[IMG:a]'] });
});

test('FB2 sections, entities and shared images', () => {
  const book = parseFb2Content('a', '<FictionBook xmlns:l="http://www.w3.org/1999/xlink"><body>' +
    '<section><title><p>Один</p></title><p>A &amp; &quot;B&quot;</p><image l:href="#pic"/><p>Том пошел домой</p></section>' +
    '<section><p>До<image l:href="#pic"/>Після</p></section></body>' +
    '<binary content-type="image/png" id="pic">YQ==</binary></FictionBook>');
  expect(book.chapters.map(c => c.content)).toEqual([['A & "B"', '[IMG:pic]', 'Том пошел домой'], ['До', '[IMG:pic]', 'Після']]);
  expect(book.images?.pic).toBe('data:image/png;base64,YQ==');
  book.chapters.forEach(c => expect(c).not.toHaveProperty('images'));
});

test('EPUB resolves paths from OPF and XHTML and visits quoted paragraphs once', async () => {
  const zip = new JSZip();
  zip.file('META-INF/container.xml', '<container><rootfile full-path="OPS/pkg/book%201.opf"/></container>');
  zip.file('OPS/pkg/book 1.opf', '<package><manifest><item id="c" href="../text/./a.xhtml" media-type="application/xhtml+xml"/>' +
    '<item id="i" href="../img/Я%201.png" properties="cover-image" media-type="image/png"/></manifest><spine><itemref idref="c"/></spine></package>');
  zip.file('OPS/img/Я 1.png', 'a');
  zip.file('OPS/text/a.xhtml', '<body><blockquote><p>Quote</p></blockquote><p>Том пошел домой</p><img src="../img/%D0%AF%201.png"/></body>');
  const book = await parseEpubFile('a', await zip.generateAsync({ type: 'arraybuffer' }));
  expect(book.chapters.map(c => c.content)).toEqual([['Quote', 'Том пошел домой', '[IMG:OPS/img/Я 1.png]']]);
  expect(book.coverUrl).toBe('data:image/png;base64,YQ==');
  expect(book.images).toEqual({ 'OPS/img/Я 1.png': book.coverUrl });
  expect(book.chapters[0]).not.toHaveProperty('images');
});
