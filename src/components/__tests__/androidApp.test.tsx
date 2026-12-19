import { act, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import App from '../../App';
import { DEFAULT_SETTINGS } from '../../types/book';
import { nativeReader } from '../../services/nativeReader';
import { parseTxtContent } from '../../services/parsers/txtParser';
import * as db from '../../services/storage';
import { version } from '../../../package.json';

const android = vi.hoisted(() => ({
  exitApp: vi.fn(), addListener: vi.fn(), setStyle: vi.fn(), setBackgroundColor: vi.fn(),
}));
vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => 'android', isNativePlatform: () => true, isPluginAvailable: () => true },
}));
vi.mock('@capacitor/app', () => ({ App: android }));
vi.mock('@capacitor/status-bar', () => ({
  StatusBar: { ...android, getInfo: async () => ({ overlays: true, height: 27, visible: true }) },
  Style: { Light: 'LIGHT', Dark: 'DARK' },
}));
vi.mock('../../services/nativeReader', () => ({
  nativeReader: { getPendingFile: vi.fn(), onOpenFile: vi.fn() },
}));
vi.mock('../../services/storage', () => ({
  getAllBooks: vi.fn(), getBookMeta: vi.fn(), getChapter: vi.fn(), loadSettings: vi.fn(),
  getBookmarksForBook: async () => [], updateReadingProgress: vi.fn(), saveSettings: vi.fn(),
  getBookImageBlob: async () => new Blob(['image']), deleteBook: vi.fn(),
}));

const book = parseTxtContent('Example.txt', 'Example text\n[IMG:pic]');
const meta = { ...book, chapters: [], chapterMetas: [{ id: 'ch_1', order: 1, title: 'Chapter 1' }] };
const events = new Map<string, (event?: unknown) => Promise<void>>();
const host = document.createElement('div');
let root: ReturnType<typeof createRoot>;
const click = async (selector: string) => {
  const button = host.querySelector<HTMLElement>(selector);
  expect(button, selector).toBeTruthy();
  await act(async () => button!.click());
};
const back = () => act(async () => { await events.get('backButton')!(); });
const mount = () => act(async () => root.render(<StrictMode><App /></StrictMode>));

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.clearAllMocks();
  events.clear();
  document.body.appendChild(host);
  root = createRoot(host);
  android.addListener.mockImplementation(async (name, cb) => {
    events.set(name, cb);
    return { remove: () => events.delete(name) };
  });
  android.setBackgroundColor.mockResolvedValue(undefined);
  android.setStyle.mockResolvedValue(undefined);
  vi.mocked(db.loadSettings).mockResolvedValue({ ...DEFAULT_SETTINGS, language: 'en', customBgColor: '#ffffff' });
  vi.mocked(db.getAllBooks).mockResolvedValue([meta]);
  vi.mocked(db.getBookMeta).mockImplementation(async id => ({ ...meta, id }));
  vi.mocked(db.getChapter).mockResolvedValue(book.chapters[0]);
  vi.mocked(db.updateReadingProgress).mockResolvedValue(undefined);
  vi.mocked(nativeReader.getPendingFile).mockResolvedValue(undefined);
  vi.mocked(nativeReader.onOpenFile).mockReturnValue(vi.fn());
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('Back closes each overlay, waits for progress and exits only from the library', async () => {
  await mount();
  await click('.group');
  expect(android.setStyle).toHaveBeenCalledWith({ style: 'LIGHT' });
  expect(android.setBackgroundColor).toHaveBeenCalledWith({ color: '#ffffff' });
  for (const selector of ['img', '[title="Search in book"]', '[title="Table of contents"]', '[title="Bookmarks list"]', '[title="Settings"]']) {
    await click(selector);
    expect(host.querySelector('[role="dialog"]')).toBeTruthy();
    await back();
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(host.querySelector('#p-0')).toBeTruthy();
  }
  await act(async () => { await events.get('appStateChange')!({ isActive: false }); });
  expect(db.updateReadingProgress).toHaveBeenCalledOnce();
  let release!: () => void;
  vi.mocked(db.updateReadingProgress).mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
  await act(async () => { void events.get('backButton')!(); });
  expect(host.querySelector('#p-0')).toBeTruthy();
  await act(async () => release());
  expect(db.updateReadingProgress).toHaveBeenCalledTimes(2);
  expect(android.setStyle).toHaveBeenLastCalledWith({ style: 'DARK' });
  for (const selector of ['[title="Settings"]', '[title="Delete"]']) {
    await click(selector);
    await back();
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(android.exitApp).not.toHaveBeenCalled();
  }
  expect(db.deleteBook).not.toHaveBeenCalled();
  await back();
  expect(android.exitApp).toHaveBeenCalledOnce();
});

test('cold and warm intents share the worker, including when a reader is open', async () => {
  const files: string[] = [];
  vi.stubGlobal('Worker', class {
    onmessage!: (e: { data: { id: string } }) => void;
    postMessage({ file }: { file: File }) {
      files.push(file.name);
      queueMicrotask(() => this.onmessage({ data: { id: file.name } }));
    }
    terminate() {}
  });
  vi.mocked(nativeReader.getPendingFile).mockResolvedValueOnce(new File(['text'], 'cold.txt'));
  await mount();
  expect(nativeReader.getPendingFile).toHaveBeenCalledOnce();
  expect(db.getBookMeta).toHaveBeenCalledWith('cold.txt');
  const listener = vi.mocked(nativeReader.onOpenFile).mock.calls.at(-1)![0];
  await act(async () => listener(new File(['text'], 'warm.txt')));
  expect(files).toEqual(['cold.txt', 'warm.txt']);
  expect(db.updateReadingProgress).toHaveBeenCalledWith('cold.txt', 'ch_1', 0, 0, 0);
  expect(db.getChapter).toHaveBeenLastCalledWith('warm.txt', 0);
});

test('an oversized Android file leaves the reader open and offers the file picker', async () => {
  await mount();
  await click('.group');
  const failed = vi.mocked(nativeReader.onOpenFile).mock.calls.at(-1)![1]!;
  await act(async () => failed(new Error('Book exceeds the 16777216 byte limit')));
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('16 MiB');
  await back();
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(host.querySelector('#p-0')).toBeTruthy();
});

test('a failed release check still links to the releases page and can be retried', async () => {
  const request = vi.fn().mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(new Response(JSON.stringify({ tag_name: 'v' + version })));
  vi.stubGlobal('fetch', request);
  const open = vi.spyOn(window, 'open').mockReturnValue(window);
  await mount();
  await click('[title="Settings"]');
  await click('[aria-label="Check for updates"]');
  expect(host.textContent).toContain('Could not reach GitHub');
  await click('[aria-label="View releases"]');
  expect(open).toHaveBeenCalledWith('https://github.com/zalevskyvova/Bookera/releases', '_system');
  await click('[aria-label="Check for updates"]');
  expect(host.textContent).toContain('You’re up to date');
  expect(host.querySelector('[aria-label="Download APK from GitHub"]')).toBeNull();
});

test.each([true, false])('updates use the package version and the appropriate GitHub link (APK %s)', async hasApk => {
  const page = 'https://github.com/zalevskyvova/Bookera/releases/tag/v9.0.0';
  const apk = 'https://github.com/zalevskyvova/Bookera/releases/download/v9.0.0/Bookera.apk';
  const request = vi.fn(async () => new Response(JSON.stringify({
    tag_name: 'v9.0.0', html_url: page,
    assets: hasApk ? [{ name: 'Bookera.apk', browser_download_url: apk }] : [],
  })));
  vi.stubGlobal('fetch', request);
  const open = vi.spyOn(window, 'open').mockReturnValue(window);
  await mount();
  await click('[title="Settings"]');
  expect(host.querySelector('[role="dialog"]')?.textContent).toContain(version);
  expect(request).not.toHaveBeenCalled();
  await click('[aria-label="Check for updates"]');
  expect(host.textContent).toContain('9.0.0');
  await click(hasApk ? '[aria-label="Download APK from GitHub"]' : '[aria-label="View releases"]');
  expect(open).toHaveBeenCalledWith(hasApk ? apk : page, '_system');
});
