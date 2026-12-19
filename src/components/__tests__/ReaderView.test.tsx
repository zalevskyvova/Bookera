import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';
import { nativeReader, type VolumeKey } from '../../services/nativeReader';
import { ReaderView } from '../ReaderView';
import { DEFAULT_SETTINGS, type Chapter } from '../../types/book';
import { parseTxtContent } from '../../services/parsers/txtParser';
import { getChapter, updateReadingProgress } from '../../services/storage';

vi.mock('../../services/storage', () => ({
  getChapter: vi.fn(),
  getBookmarksForBook: async () => [],
  updateReadingProgress: vi.fn(async () => {}),
}));

test('the reader loads only the selected chapter and ignores a late response', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  let press: (key: VolumeKey) => void;
  const remove = vi.fn();
  vi.spyOn(nativeReader, 'onVolumeKey').mockImplementation(handler => {
    press = handler;
    return remove;
  });
  const back = vi.fn();
  const host = document.createElement('div');
  const root = createRoot(host);
  const book = parseTxtContent('reader', 'Chapter 1\nOne\nChapter 2\nTwo\nChapter 3\nThree');
  const chapters = book.chapters;
  book.chapterMetas = chapters.map(({ id, title, order }) => ({ id, title, order }));
  book.chapters = [];
  let resolveSecond: (chapter: Chapter) => void;
  const second = new Promise<Chapter>(resolve => { resolveSecond = resolve; });
  vi.mocked(getChapter).mockImplementation(async (_, index) => index === 1 ? second : chapters[index]);
  try {
    await act(async () => root.render(
      <ReaderView book={book} initialSettings={{ ...DEFAULT_SETTINGS, language: 'en', volumeKeyNavigation: true, volumeKeyInvert: true }} onBack={back} />
    ));
    expect(host.querySelector('p')?.textContent).toBe('One');
    expect(getChapter).toHaveBeenCalledExactlyOnceWith(book.id, 0);
    const next = host.querySelector<HTMLButtonElement>('button[title="Next"]')!;
    await act(async () => press('up'));
    expect(host.querySelector('p')).toBeNull();
    await act(async () => next.click());
    expect(host.querySelector('p')?.textContent).toBe('Three');
    await act(async () => resolveSecond(chapters[1]));
    expect(host.querySelector('p')?.textContent).toBe('Three');
    expect(updateReadingProgress).toHaveBeenLastCalledWith(book.id, 'ch_3', 2, 0, 0);
    vi.mocked(updateReadingProgress).mockClear();
    await act(async () => { window.dispatchEvent(new Event('pagehide')); });
    expect(updateReadingProgress).toHaveBeenCalledTimes(1);
    let finish: () => void;
    vi.mocked(updateReadingProgress).mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; }));
    await act(async () => host.querySelector<HTMLButtonElement>('button[title]')!.click());
    expect(back).not.toHaveBeenCalled();
    await act(async () => finish());
    expect(back).toHaveBeenCalledOnce();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
  expect(remove).toHaveBeenCalled();
  expect(updateReadingProgress).toHaveBeenCalledTimes(2);
});

test('visibility saves progress and reacquires a released screen lock', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const release = vi.fn();
  const lock = { released: false, release };
  const request = vi.fn(async () => lock);
  const nativeScreen = vi.spyOn(nativeReader, 'setKeepScreenOn');
  vi.stubGlobal('navigator', { wakeLock: { request } });
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  const book = parseTxtContent('test', 'hello');
  vi.mocked(getChapter).mockResolvedValue(book.chapters[0]);
  vi.mocked(updateReadingProgress).mockClear();
  const root = createRoot(document.createElement('div'));
  try {
    await act(async () => root.render(
      <ReaderView book={book} initialSettings={{ ...DEFAULT_SETTINGS, keepScreenOn: true }} onBack={() => {}} />
    ));
    expect(nativeScreen).toHaveBeenCalledWith(true);
    expect(request).toHaveBeenCalledExactlyOnceWith('screen');
    hidden.mockReturnValue(true);
    lock.released = true;
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(updateReadingProgress).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledOnce();
    hidden.mockReturnValue(false);
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(request).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
  expect(release).toHaveBeenCalledOnce();
  expect(nativeScreen).toHaveBeenLastCalledWith(false);
});
