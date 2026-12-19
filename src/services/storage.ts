import { openDB, DBSchema, IDBPDatabase } from 'idb';
import { Book, Chapter, Bookmark, ReaderSettings, DEFAULT_SETTINGS } from '../types/book';

interface BookeraDB extends DBSchema {
  books: {
    key: string;
    value: Book;
    indexes: { 'by-date': number };
  };
  book_chapters: {
    key: string;
    value: Chapter[];
  };
  book_chapter_items: {
    key: string;
    value: Chapter;
  };
  book_images: {
    key: string;
    value: Blob;
  };
  bookmarks: {
    key: string;
    value: Bookmark;
    indexes: { 'by-book': string };
  };
  settings: {
    key: string;
    value: any;
  };
}

const DB_NAME = 'bookera_reader_db';
const DB_VERSION = 3;

let dbPromise: Promise<IDBPDatabase<BookeraDB>> | null = null;

export function getDB() {
  if (!dbPromise) {
    dbPromise = openDB<BookeraDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('books')) {
          const bookStore = db.createObjectStore('books', { keyPath: 'id' });
          bookStore.createIndex('by-date', 'lastReadTimestamp');
        }
        if (!db.objectStoreNames.contains('book_chapters')) {
          db.createObjectStore('book_chapters');
        }
        if (!db.objectStoreNames.contains('book_chapter_items')) {
          db.createObjectStore('book_chapter_items');
        }
        if (!db.objectStoreNames.contains('book_images')) {
          db.createObjectStore('book_images');
        }
        if (!db.objectStoreNames.contains('bookmarks')) {
          const bookmarkStore = db.createObjectStore('bookmarks', { keyPath: 'id' });
          bookmarkStore.createIndex('by-book', 'bookId');
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings');
        }
      },
    });
  }
  return dbPromise;
}

export async function getAllBooks(): Promise<Book[]> {
  const db = await getDB();
  const books: Book[] = [];
  // A v1 record can still contain the entire book. Discard its text before reading the next.
  let cursor = await db.transaction('books').store.index('by-date').openCursor(null, 'prev');
  while (cursor) {
    const { images, ...book } = cursor.value;
    books.push({ ...book, chapters: [] });
    cursor = await cursor.continue();
  }
  return books;
}

function bookRange(id: string) {
  return IDBKeyRange.bound(`${id}::`, `${id}::\uffff`);
}

function imageBlob(data: Blob | string): Blob {
  if (typeof data !== 'string') return data;
  const comma = data.indexOf(',');
  const type = data.slice(5, comma).split(';')[0];
  const binary = atob(data.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

// Read legacy data and replace it in the same transaction, so a concurrent
// progress update or deletion cannot be overwritten by a stale copy.
async function writeBook(db: IDBPDatabase<BookeraDB>, id: string, imported?: Book) {
  const tx = db.transaction(['books', 'book_chapters', 'book_chapter_items', 'book_images'], 'readwrite');
  const books = tx.objectStore('books');
  const legacy = tx.objectStore('book_chapters');
  const items = tx.objectStore('book_chapter_items');
  const blobs = tx.objectStore('book_images');
  try {
    const source = imported ?? await books.get(id);
    if (!source || (!imported && source.chapterMetas)) return source;
    const { images, coverUrl, ...book } = source;
    const chapters = imported || book.chapters?.length ? book.chapters : await legacy.get(id) ?? [];
    const assets = new Map(Object.entries(images ?? {}));
    const chapterMetas = chapters.map(({ id, title, order, images }) => {
      for (const [key, data] of Object.entries(images ?? {})) {
        if (!assets.has(key)) assets.set(key, data);
      }
      return { id, title, order };
    });

    const meta: Book = { ...book, chapters: [], chapterMetas, totalChapters: chapters.length };
    if (coverUrl?.startsWith('data:')) {
      let key = [...assets].find(([, data]) => data === coverUrl)?.[0];
      if (!key) {
        key = 'cover';
        while (assets.has(key)) key += '_';
        assets.set(key, coverUrl);
      }
      meta.coverImageKey = key;
    } else if (coverUrl) {
      meta.coverUrl = coverUrl;
    }

    await items.delete(bookRange(id));
    await blobs.delete(bookRange(id));
    for (const [key, data] of assets) {
      await blobs.put(imageBlob(data), `${id}::${key}`);
    }
    for (const [index, { images, ...chapter }] of chapters.entries()) {
      await items.put(chapter, `${id}::${index}`);
    }
    await books.put(meta);
    await legacy.delete(id);
    await tx.done;
    return meta;
  } catch (error) {
    // A synchronous decode error must also roll back earlier writes.
    try { tx.abort(); } catch { /* Already aborted by IndexedDB. */ }
    await tx.done.catch(() => {});
    throw error;
  }
}

export async function saveBook(book: Book): Promise<void> {
  await writeBook(await getDB(), book.id, book);
}

export async function getBookMeta(bookId: string): Promise<Book | undefined> {
  const db = await getDB();
  const book = await db.get('books', bookId);
  if (!book || book.chapterMetas) return book;
  return writeBook(db, bookId);
}

export async function getChapter(bookId: string, chapterIndex: number): Promise<Chapter | undefined> {
  const db = await getDB();
  const key = `${bookId}::${chapterIndex}`;
  const chapter = await db.get('book_chapter_items', key);
  if (chapter) return chapter;
  const book = await getBookMeta(bookId);
  if (book?.chapterMetas?.[chapterIndex]) return db.get('book_chapter_items', key);
}

export async function getBookImageBlob(bookId: string, imageKey: string): Promise<Blob | undefined> {
  const db = await getDB();
  return db.get('book_images', `${bookId}::${imageKey}`);
}

export async function searchBookText(bookId: string, query: string, maxResults = 100, signal?: AbortSignal) {
  const matches: Array<{
    chapterIndex: number; chapterId: string; chapterTitle: string; paragraphIndex: number; snippet: string;
  }> = [];
  const needle = query.trim().toLowerCase();
  if (!needle || maxResults <= 0) return matches;
  const book = await getBookMeta(bookId);
  if (!book) return matches;
  const db = await getDB();
  const store = db.transaction('book_chapter_items').store;
  // String keys sort 10 before 2. Fetch by index to preserve reading order.
  for (let chapterIndex = 0; chapterIndex < book.totalChapters; chapterIndex++) {
    if (signal?.aborted) break;
    const chapter = await store.get(`${bookId}::${chapterIndex}`);
    if (!chapter) continue;
    for (const [paragraphIndex, text] of chapter.content.entries()) {
      if (text.startsWith('[IMG:') && text.endsWith(']')) continue;
      const pos = text.toLowerCase().indexOf(needle);
      if (pos < 0) continue;
      const snippet = text.slice(Math.max(0, pos - 60), pos + needle.length + 60);
      matches.push({ chapterIndex, chapterId: chapter.id, chapterTitle: chapter.title, paragraphIndex, snippet });
      if (matches.length >= maxResults) return matches;
    }
  }
  return matches;
}

// Compatibility API for callers that explicitly need an entire book.
export async function getBookWithChapters(id: string): Promise<Book | undefined> {
  const book = await getBookMeta(id);
  if (!book) return undefined;
  const db = await getDB();
  const images: Record<string, Blob> = Object.create(null);
  let cursor = await db.transaction('book_images').store.openCursor(bookRange(id));
  while (cursor) {
    images[cursor.key.slice(id.length + 2)] = cursor.value;
    cursor = await cursor.continue();
  }
  const chapters: Chapter[] = [];
  for (let i = 0; i < book.totalChapters; i++) {
    const chapter = await getChapter(id, i);
    if (chapter) chapters.push(chapter);
  }
  return { ...book, chapters, images };
}

export async function deleteBook(id: string): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['books', 'book_chapters', 'book_chapter_items', 'book_images', 'bookmarks'], 'readwrite');
  await tx.objectStore('books').delete(id);
  await tx.objectStore('book_chapters').delete(id);
  await tx.objectStore('book_chapter_items').delete(bookRange(id));
  await tx.objectStore('book_images').delete(bookRange(id));

  const bookmarkIndex = tx.objectStore('bookmarks').index('by-book');
  let cursor = await bookmarkIndex.openCursor(IDBKeyRange.only(id));
  while (cursor) {
    await cursor.delete();
    cursor = await cursor.continue();
  }
  await tx.done;
}

export async function updateReadingProgress(
  bookId: string,
  chapterId: string,
  chapterIndex: number,
  scrollPercentage: number,
  paragraphIndex: number
): Promise<void> {
  const db = await getDB();
  const tx = db.transaction('books', 'readwrite');
  const book = await tx.store.get(bookId);
  if (book) {
    await tx.store.put({
      ...book,
      currentChapterId: chapterId,
      currentChapterIndex: chapterIndex,
      scrollPercentage: Math.max(0, Math.min(100, scrollPercentage)),
      currentParagraphIndex: paragraphIndex,
      lastReadTimestamp: Date.now(),
    });
  }
  await tx.done;
}

export async function getBookmarksForBook(bookId: string): Promise<Bookmark[]> {
  const db = await getDB();
  const bookmarks = await db.getAllFromIndex('bookmarks', 'by-book', bookId);
  bookmarks.sort((a, b) => b.timestamp - a.timestamp);

  // Deduplicate bookmarks at the same chapter + paragraph
  const seen = new Set<string>();
  const unique: Bookmark[] = [];
  const duplicateIds: string[] = [];

  for (const bm of bookmarks) {
    const key = `${bm.chapterId}_${bm.paragraphIndex}`;
    if (seen.has(key)) {
      duplicateIds.push(bm.id);
    } else {
      seen.add(key);
      unique.push(bm);
    }
  }

  if (duplicateIds.length > 0) {
    const tx = db.transaction('bookmarks', 'readwrite');
    for (const dupId of duplicateIds) {
      await tx.store.delete(dupId);
    }
    await tx.done;
  }

  return unique;
}

export async function addBookmark(bookmark: Bookmark): Promise<boolean> {
  const db = await getDB();
  const existing = await db.getAllFromIndex('bookmarks', 'by-book', bookmark.bookId);
  const duplicate = existing.find(
    (b) => b.chapterId === bookmark.chapterId && b.paragraphIndex === bookmark.paragraphIndex
  );
  if (duplicate) {
    return false;
  }
  await db.put('bookmarks', bookmark);
  return true;
}

export async function removeBookmark(bookmarkId: string): Promise<void> {
  const db = await getDB();
  await db.delete('bookmarks', bookmarkId);
}

export async function isDemoInitialized(): Promise<boolean> {
  const db = await getDB();
  const val = await db.get('settings', 'demo_initialized');
  return Boolean(val);
}

export async function markDemoInitialized(): Promise<void> {
  const db = await getDB();
  await db.put('settings', true, 'demo_initialized');
}

export async function loadSettings(): Promise<ReaderSettings> {
  const db = await getDB();
  const saved = (await db.get('settings', 'user_settings')) as ReaderSettings | undefined;
  if (!saved) return DEFAULT_SETTINGS;

  const migratedV5 = await db.get('settings', 'default_colors_migrated_v5');
  const merged: ReaderSettings = { ...DEFAULT_SETTINGS, ...saved };

  // Ensure hex colors always start with '#'
  if (merged.customBgColor && !merged.customBgColor.startsWith('#')) {
    merged.customBgColor = '#' + merged.customBgColor.replace(/[^0-9a-fA-F]/g, '');
  }
  if (merged.customTextColor && !merged.customTextColor.startsWith('#')) {
    merged.customTextColor = '#' + merged.customTextColor.replace(/[^0-9a-fA-F]/g, '');
  }

  if (!migratedV5) {
    const bgLower = merged.customBgColor.toLowerCase();
    const textLower = merged.customTextColor.toLowerCase();
    if (bgLower === '#000000' || bgLower === '#141414') {
      merged.customBgColor = '#0a0a0a';
    }
    if (textLower === '#ffffff' || textLower === '#dddddd' || textLower === '#d4d4d4') {
      merged.customTextColor = '#bdbdbd';
    }
    await db.put('settings', merged, 'user_settings');
    await db.put('settings', true, 'default_colors_migrated_v5');
  }

  return merged;
}

export async function saveSettings(settings: ReaderSettings): Promise<void> {
  const db = await getDB();
  await db.put('settings', settings, 'user_settings');
}
