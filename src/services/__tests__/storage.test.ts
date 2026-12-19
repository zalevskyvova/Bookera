// @vitest-environment node
import 'fake-indexeddb/auto';
import { expect, test, vi } from 'vitest';
import { parseTxtContent } from '../parsers/txtParser';
import {
  deleteBook, getAllBooks, getBookImageBlob, getBookMeta, getBookWithChapters, getChapter,
  getDB, loadSettings, saveBook, searchBookText, updateReadingProgress,
} from '../storage';

const image = 'data:image/png;base64,YQ==';

function fixture(id: string) {
  const book = parseTxtContent(id, 'Глава 1\nПочаток\n[IMG:pic]\nГлава 2\nФінал');
  book.id = id;
  book.coverUrl = image;
  return book;
}

test('v3 stores only metadata, individual chapters and unique binary images', async () => {
  const book = fixture('new');
  book.images = { pic: image, raw: new Blob(['b']) };
  await saveBook(book);
  const db = await getDB();
  expect(db.version).toBe(3);
  const meta = await getBookMeta(book.id);
  expect(meta).toEqual(await db.get('books', book.id));
  expect(meta).toMatchObject({ chapters: [], chapterMetas: [
    { id: 'ch_1', order: 1, title: 'Глава 1' }, { id: 'ch_2', order: 2, title: 'Глава 2' },
  ] });
  expect(meta).not.toHaveProperty('images');
  expect(meta?.coverUrl).toBeUndefined();
  expect(await db.getAllKeys('book_images')).toEqual(['new::pic', 'new::raw']);
  const pic = await getBookImageBlob('new', 'pic');
  expect(pic?.type).toBe('image/png');
  expect(await pic?.text()).toBe('a');
  expect(await (await getBookImageBlob('new', 'raw'))?.text()).toBe('b');
  expect(await db.get('book_chapters', 'new')).toBeUndefined();
  expect(await getChapter('new', 1)).toEqual(book.chapters[1]);
  expect(await getChapter('new', 2)).toBeUndefined();
  expect((await getBookWithChapters('new'))?.chapters).toEqual(book.chapters);
});

test.each([1, 2])('v%i migrates at first access and preserves concurrent progress', async version => {
  const db = await getDB();
  const id = 'old' + version;
  const book = fixture(id);
  for (const ch of book.chapters) ch.images = { pic: image };
  if (version === 2) {
    await db.put('book_chapters', book.chapters, id);
    book.chapters = [];
  }
  await db.put('books', book);
  expect((await getAllBooks()).find(b => b.id === id)?.chapters).toEqual([]);
  const [first] = await Promise.all([getChapter(id, 0), updateReadingProgress(id, 'ch_2', 1, 42, 7)]);
  expect(first?.content).toEqual(['Початок', '[IMG:pic]']);
  expect(first).not.toHaveProperty('images');
  expect(await db.get('book_chapters', id)).toBeUndefined();
  expect(await db.count('book_images', IDBKeyRange.bound(id + '::', id + '::\uffff'))).toBe(1);
  expect(await getBookMeta(id)).toMatchObject({
    currentChapterId: 'ch_2', currentChapterIndex: 1, scrollPercentage: 42, currentParagraphIndex: 7,
    chapterMetas: [{ id: 'ch_1' }, { id: 'ch_2' }], chapters: [],
  });
});

test('search reads one chapter at a time in numeric order and stops at the limit', async () => {
  const book = fixture('search');
  book.chapters = Array.from({ length: 12 }, (_, i) => ({
    id: 'c' + i, title: 'Chapter ' + i, order: i + 1,
    content: ['[IMG:текст]', i < 2 ? '...' : 'Це текст ' + i],
  }));
  await saveBook(book);
  const reads = vi.spyOn(IDBObjectStore.prototype, 'get');
  try {
    expect(await searchBookText('search', '  ТЕКСТ ', 1)).toEqual([
      { chapterIndex: 2, chapterId: 'c2', chapterTitle: 'Chapter 2', paragraphIndex: 1, snippet: 'Це текст 2' },
    ]);
    expect(reads.mock.calls.flat().filter(key => String(key).startsWith('search::')))
      .toEqual(['search::0', 'search::1', 'search::2']);
  } finally {
    reads.mockRestore();
  }
  expect(await searchBookText('search', '   ')).toEqual([]);
  const controller = new AbortController();
  controller.abort();
  expect(await searchBookText('search', 'текст', 100, controller.signal)).toEqual([]);
  expect((await searchBookText('search', 'текст')).map(m => m.chapterIndex)).toEqual([2,3,4,5,6,7,8,9,10,11]);
});

test('replacement and deletion clear only the selected book and its assets', async () => {
  const db = await getDB();
  const a = fixture('item');
  const b = fixture('item2');
  await saveBook({ ...a, images: { pic: image, extra: image } });
  await saveBook({ ...b, images: { pic: image } });
  await saveBook({ ...a, images: { pic: image }, chapters: a.chapters.slice(0, 1) });
  expect(await db.get('book_images', 'item::extra')).toBeUndefined();
  expect(await getChapter('item', 1)).toBeUndefined();
  await deleteBook(a.id);
  expect(await getBookMeta(a.id)).toBeUndefined();
  expect(await db.get('book_chapter_items', 'item::0')).toBeUndefined();
  expect(await getBookImageBlob(a.id, 'pic')).toBeUndefined();
  expect(await getBookImageBlob(b.id, 'pic')).toBeInstanceOf(Blob);
  expect(await getChapter(b.id, 1)).toEqual(b.chapters[1]);
});

test('existing settings receive disabled screen and volume controls', async () => {
  const db = await getDB();
  await db.put('settings', { language: 'en' }, 'user_settings');
  expect(await loadSettings()).toMatchObject({
    language: 'en', keepScreenOn: false, volumeKeyNavigation: false, volumeKeyInvert: false,
  });
});

test('failed image conversion rolls back a replacement including its previous assets', async () => {
  const book = fixture('rollback');
  await saveBook({ ...book, images: { pic: image } });
  await expect(saveBook({
    ...book, title: 'Broken', images: { pic: 'data:image/png;base64,!!!' },
  })).rejects.toThrow();
  expect((await getBookMeta(book.id))?.title).toBe(book.title);
  expect(await getChapter(book.id, 0)).toEqual(book.chapters[0]);
  expect(await (await getBookImageBlob(book.id, 'pic'))?.text()).toBe('a');
});
