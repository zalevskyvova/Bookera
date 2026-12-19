import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, memo } from 'react';
import {
  Search,
  ArrowLeft,
  Bookmark as BookmarkIcon,
  Sliders,
  ListOrdered,
  ChevronLeft,
  ChevronRight,
  BookmarkCheck,
  CheckCircle2,
} from 'lucide-react';
import { TopStatusBarSpacer, statusBarHeight } from './TopStatusBarSpacer';
import { Book, Chapter, ReaderSettings, Bookmark, Language, calculateBookProgress } from '../types/book';
import { BookImage } from './BookImage';
import { RanobeSettingsModal } from './RanobeSettingsModal';
import { BookmarksDrawer } from './BookmarksDrawer';
import { TableOfContentsDrawer } from './TableOfContentsDrawer';
import { nativeReader } from '../services/nativeReader';
import { BookSearchDrawer } from './BookSearchDrawer';
import { ImageViewerModal } from './ImageViewerModal';
import { t } from '../services/i18n';
import {
  updateReadingProgress,
  getChapter,
  addBookmark,
  removeBookmark,
  getBookmarksForBook,
  saveSettings,
} from '../services/storage';

export interface ReaderActions {
  back(): Promise<void>;
  saveProgress(): Promise<void>;
}

interface ReaderViewProps {
  ref?: React.Ref<ReaderActions>;
  onSettingsChange?: (settings: ReaderSettings) => void;
  book: Book;
  onBack: () => void | Promise<void>;
  initialSettings: ReaderSettings;
}

interface ChapterBodyProps {
  bookId: string;
  chapter: Chapter | undefined;
  hideChapterHeader: boolean;
  disableImages: boolean;
  paragraphSpacing: number;
  language: Language;
  onOpenImage: (src: string) => void;
}

const ChapterBody: React.FC<ChapterBodyProps> = memo(
  ({
    chapter,
    bookId,
    hideChapterHeader,
    disableImages,
    paragraphSpacing,
    language,
    onOpenImage,
  }) => {
    if (!chapter) return null;

    return (
      <>
        {!hideChapterHeader && (
          <div className="pt-4 pb-6 border-b border-neutral-700/30 mb-6 text-center">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
              {chapter.title}
            </h1>
          </div>
        )}

        <div className="space-y-0">
          {chapter.content.map((paragraph, idx) => {
            if (paragraph.startsWith('[IMG:') && paragraph.endsWith(']')) {
              if (disableImages) {
                return (
                  <div
                    key={idx}
                    className="p-3 my-4 bg-black/20 rounded border border-neutral-700/20 text-center text-xs opacity-50 italic"
                  >
                    {t('imagesDisabled', language)}
                  </div>
                );
              }
              const imgKey = paragraph.slice(5, -1);
              return (
                <div key={idx} id={`p-${idx}`} className="my-6 flex justify-center">
                  <BookImage
                    bookId={bookId}
                    imageKey={imgKey}
                    alt={t('illustration', language)}
                    loading="lazy"
                    decoding="async"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenImage(e.currentTarget.src);
                    }}
                    className="max-w-full rounded-lg shadow-md max-h-[70vh] object-contain cursor-zoom-in active:opacity-90 transition-opacity"
                  />
                </div>
              );
            }

            return (
              <p
                key={idx}
                id={`p-${idx}`}
                data-paragraph-index={idx}
                className="select-text"
                style={{
                  marginBottom: `${paragraphSpacing}px`,
                }}
              >
                {paragraph}
              </p>
            );
          })}
        </div>
      </>
    );
  }
);

function findVisibleParagraphIndex(container: HTMLElement): { index: number; text: string } {
  const pElements = container.querySelectorAll<HTMLElement>('[data-paragraph-index]');
  if (pElements.length === 0) return { index: 0, text: '' };

  const targetY = window.innerHeight / 2;
  let low = 0;
  let high = pElements.length - 1;
  let bestIdx = 0;

  while (low <= high) {
    const mid = (low + high) >>> 1;
    const rect = pElements[mid].getBoundingClientRect();
    if (rect.top <= targetY) {
      bestIdx = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  const chosen = pElements[bestIdx];
  const parsedIdx = parseInt(chosen.getAttribute('data-paragraph-index') || '0', 10);
  return { index: parsedIdx, text: chosen.textContent || '' };
}

export const ReaderView: React.FC<ReaderViewProps> = ({ ref, book, onBack, initialSettings, onSettingsChange }) => {
  const [settings, setSettings] = useState<ReaderSettings>(initialSettings);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isBookmarksOpen, setIsBookmarksOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isTocOpen, setIsTocOpen] = useState(false);
  const [zoomedImageSrc, setZoomedImageSrc] = useState<string | null>(null);
  const [showBars, setShowBars] = useState(true);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [currentChapterIndex, setCurrentChapterIndex] = useState(book.currentChapterIndex || 0);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);
  const lastScrollY = useRef(0);
  const scrollSaveTimerRef = useRef<number | null>(null);
  const toastTimer = useRef<number>(undefined);
  const tapTimer = useRef<number>(undefined);
  const tappedParagraph = useRef<string>(undefined);
  const leaving = useRef(false);
  const highlightTarget = useRef(false);
  const isAddingBookmarkRef = useRef(false);

  const chapters = book.chapterMetas ?? book.chapters;
  const [currentChapter, setCurrentChapter] = useState<Chapter | null>();
  const [scrollPercentage, setScrollPercentage] = useState(book.scrollPercentage || 0);
  const targetParagraph = useRef(book.currentParagraphIndex ?? 0);

  useEffect(() => {
    let cancelled = false;
    getChapter(book.id, currentChapterIndex).then(chapter => {
      if (!cancelled) setCurrentChapter(chapter ?? null);
    }).catch(() => {
      if (!cancelled) setCurrentChapter(null);
    });
    return () => { cancelled = true; };
  }, [book.id, currentChapterIndex]);

  const restorePosition = useCallback(() => {
    const target = targetParagraph.current;
    const el = document.getElementById(`p-${target}`);
    if (target === -1) {
      containerRef.current?.scrollTo({ top: containerRef.current.scrollHeight });
    } else if (el && (target > 0 || highlightTarget.current)) {
      el.scrollIntoView({ block: 'center' });
      if (highlightTarget.current) {
        el.animate?.([{ backgroundColor: 'rgba(250, 190, 50, .55)' }, { backgroundColor: 'transparent' }], 2000);
      }
    } else {
      containerRef.current?.scrollTo({ top: 0 });
    }
    highlightTarget.current = false;
    lastScrollY.current = containerRef.current?.scrollTop ?? 0;
  }, []);

  useLayoutEffect(() => {
    if (!currentChapter) return;
    restorePosition();
    const el = containerRef.current;
    if (el && el.scrollHeight <= el.clientHeight) setShowBars(true);
  }, [currentChapter, restorePosition]);

  // Load bookmarks for current book
  const loadBookmarks = useCallback(async () => {
    const list = await getBookmarksForBook(book.id);
    setBookmarks(list);
  }, [book.id]);

  useEffect(() => {
    loadBookmarks();
  }, [loadBookmarks]);

  const showToast = useCallback((msg: string) => {
    window.clearTimeout(toastTimer.current);
    setToastMessage(msg);
    toastTimer.current = window.setTimeout(() => setToastMessage(null), 2200);
  }, []);

  const saveCurrentProgress = useCallback(async () => {
    if (scrollSaveTimerRef.current !== null) {
      window.clearTimeout(scrollSaveTimerRef.current);
      scrollSaveTimerRef.current = null;
    }
    if (!containerRef.current || !currentChapter) return;
    const { scrollTop: st, scrollHeight, clientHeight } = containerRef.current;
    const maxScroll = scrollHeight - clientHeight;
    const pct = maxScroll > 0 ? (st / maxScroll) * 100 : 0;
    const { index: visiblePIndex } = findVisibleParagraphIndex(containerRef.current);
    setScrollPercentage(pct);
    await updateReadingProgress(book.id, currentChapter.id, currentChapterIndex, pct, visiblePIndex);
  }, [book.id, currentChapter, currentChapterIndex]);

  useEffect(() => {
    const save = () => {
      if (!leaving.current) saveCurrentProgress().catch(() => showToast(t('saveError', settings.language)));
    };
    const visibility = () => { if (document.hidden) save(); };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', save);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', save);
    };
  }, [saveCurrentProgress, settings.language, showToast]);

  useEffect(() => () => {
    if (scrollSaveTimerRef.current !== null) window.clearTimeout(scrollSaveTimerRef.current);
    window.clearTimeout(toastTimer.current);
    window.clearTimeout(tapTimer.current);
  }, []);

  const handleBackToLibrary = async () => {
    if (leaving.current) return;
    leaving.current = true;
    try {
      await saveCurrentProgress();
      await onBack();
    } catch {
      leaving.current = false;
      showToast(t('saveError', settings.language));
    }
  };

  React.useImperativeHandle(ref, () => ({
    saveProgress: saveCurrentProgress,
    async back() {
      if (zoomedImageSrc) setZoomedImageSrc(null);
      else if (isSearchOpen) setIsSearchOpen(false);
      else if (isTocOpen) setIsTocOpen(false);
      else if (isBookmarksOpen) setIsBookmarksOpen(false);
      else if (isSettingsOpen) setIsSettingsOpen(false);
      else await handleBackToLibrary();
    },
  }));

  useEffect(() => {
    if (!settings.keepScreenOn) return;
    void nativeReader.setKeepScreenOn(true).catch(console.error);
    return () => { void nativeReader.setKeepScreenOn(false).catch(console.error); };
  }, [settings.keepScreenOn]);

  // Handle settings update
  const handleUpdateSettings = useCallback((newSettings: ReaderSettings) => {
    setSettings(newSettings);
    onSettingsChange?.(newSettings);
    void saveSettings(newSettings);
  }, [onSettingsChange]);

  // Switch chapter
  const goToChapter = useCallback(
    (index: number, targetParagraphIndex = 0, highlight = false) => {
      if (!chapters[index] || leaving.current) return;
      window.clearTimeout(tapTimer.current);
      tapTimer.current = undefined;
      highlightTarget.current = highlight;
      if (scrollSaveTimerRef.current !== null) {
        window.clearTimeout(scrollSaveTimerRef.current);
        scrollSaveTimerRef.current = null;
      }

      targetParagraph.current = targetParagraphIndex;
      if (index === currentChapterIndex) {
        restorePosition();
      } else {
        setCurrentChapter(undefined);
        setCurrentChapterIndex(index);
      }
      setScrollPercentage(0);
      updateReadingProgress(book.id, chapters[index].id, index, 0, Math.max(0, targetParagraphIndex))
        .catch(() => showToast(t('saveError', settings.language)));
    },
    [chapters, book.id, currentChapterIndex, restorePosition, showToast, settings.language]
  );

  const volumeEnabled = settings.volumeKeyNavigation &&
    !isSearchOpen && !isSettingsOpen && !isBookmarksOpen && !isTocOpen && !zoomedImageSrc;
  useEffect(() => {
    if (!volumeEnabled) return;
    void nativeReader.setVolumeKeyNavigation(true).catch(console.error);
    return () => { void nativeReader.setVolumeKeyNavigation(false).catch(console.error); };
  }, [volumeEnabled]);

  useEffect(() => {
    if (!volumeEnabled) return;
    return nativeReader.onVolumeKey(key => {
      const el = containerRef.current;
      if (!el || !currentChapter || document.hidden || leaving.current) return;
      const forward = (key === 'down') !== settings.volumeKeyInvert;
      if (forward && el.scrollTop + el.clientHeight >= el.scrollHeight - 1) {
        goToChapter(currentChapterIndex + 1);
      } else if (!forward && el.scrollTop <= 1) {
        goToChapter(currentChapterIndex - 1, -1);
      } else {
        el.scrollBy({ top: el.clientHeight * (forward ? 0.85 : -0.85), behavior: 'smooth' });
      }
    });
  }, [volumeEnabled, currentChapter, currentChapterIndex, settings.volumeKeyInvert, goToChapter]);

  // Debounced scroll handler with hysteresis to avoid oscillation loops
  const handleScroll = () => {
    const container = containerRef.current;
    if (!container || !currentChapter || leaving.current) return;
    const { scrollTop } = container;

    if (settings.menuTrigger === 'scroll') {
      const delta = scrollTop - lastScrollY.current;
      if (scrollTop < 15 || delta < -35) setShowBars(true);
      else if (delta > 35 && scrollTop > 80) setShowBars(false);
      if (Math.abs(delta) > 35 || scrollTop < 15) lastScrollY.current = scrollTop;
    } else {
      lastScrollY.current = scrollTop;
    }

    if (scrollSaveTimerRef.current !== null) {
      window.clearTimeout(scrollSaveTimerRef.current);
    }

    scrollSaveTimerRef.current = window.setTimeout(() => {
      saveCurrentProgress().catch(() => showToast(t('saveError', settings.language)));
    }, 300);
  };

  // Bookmark current position
  const handleAddBookmarkAtCurrent = useCallback(
    async (paragraphIdx?: number, snippetText?: string) => {
      if (!currentChapter || isAddingBookmarkRef.current) return;
      isAddingBookmarkRef.current = true;

      try {
        let pIndex = paragraphIdx ?? 0;
        let snippet = snippetText;

        if (snippet === undefined && containerRef.current) {
          const found = findVisibleParagraphIndex(containerRef.current);
          pIndex = found.index;
          snippet = found.text;
        }

        if (!snippet || snippet.startsWith('[IMG:')) {
          snippet = `[${t('illustration', settings.language)}]`;
        }

        const bookmark: Bookmark = {
          id: `bm_${book.id}_${currentChapter.id}_${pIndex}`,
          bookId: book.id,
          chapterId: currentChapter.id,
          chapterTitle: currentChapter.title,
          paragraphIndex: pIndex,
          snippet: snippet.substring(0, 100),
          timestamp: Date.now(),
        };

        const added = await addBookmark(bookmark);
        await loadBookmarks();
        showToast(added ? t('bookmarkAdded', settings.language) : t('bookmarkAlreadyExists', settings.language));
      } finally {
        isAddingBookmarkRef.current = false;
      }
    },
    [book.id, currentChapter, loadBookmarks, showToast, settings.language]
  );

  const handleTap = (event: React.MouseEvent) => {
    const paragraph = (event.target as HTMLElement).closest<HTMLElement>('[data-paragraph-index]');
    const index = paragraph?.dataset.paragraphIndex;
    const doubleTap = tapTimer.current !== undefined && index === tappedParagraph.current;
    window.clearTimeout(tapTimer.current);
    tapTimer.current = undefined;
    if (window.getSelection()?.toString().trim()) return;
    if (doubleTap) {
      if (index !== undefined) void handleAddBookmarkAtCurrent(Number(index), paragraph?.textContent ?? '');
      return;
    }
    tappedParagraph.current = index;
    tapTimer.current = window.setTimeout(() => {
      tapTimer.current = undefined;
      if (settings.menuTrigger === 'tap' && !window.getSelection()?.toString().trim()) setShowBars(value => !value);
    }, 300);
  };

  const handleDeleteBookmark = useCallback(
    async (id: string) => {
      await removeBookmark(id);
      await loadBookmarks();
      showToast(t('bookmarkRemoved', settings.language));
    },
    [loadBookmarks, showToast, settings.language]
  );

  const handleSelectBookmark = useCallback(
    (bm: Bookmark) => {
      const chIdx = chapters.findIndex((c) => c.id === bm.chapterId);
      if (chIdx !== -1) {
        goToChapter(chIdx, bm.paragraphIndex);
      }
      setIsBookmarksOpen(false);
    },
    [chapters, goToChapter]
  );

  // Font family style mapping
  const getFontFamilyStyle = () => {
    switch (settings.fontFamily) {
      case 'serif':
        return 'Georgia, Cambria, "Times New Roman", Times, serif';
      case 'pt-serif':
        return '"PT Serif", "Merriweather", Georgia, serif';
      case 'georgia':
        return 'Georgia, serif';
      case 'sans-serif':
        return 'sans-serif';
      case 'monospace':
        return 'monospace';
      default:
        return 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    }
  };

  const isCurrentChapterBookmarked = bookmarks.some((b) => b.chapterId === currentChapter?.id);

  const resolvedBg = settings.customBgColor.startsWith('#')
    ? settings.customBgColor
    : `#${settings.customBgColor}`;
  const resolvedText = settings.customTextColor.startsWith('#')
    ? settings.customTextColor
    : `#${settings.customTextColor}`;

  if (!chapters.length || currentChapter === null) {
    return (
      <div
        className="w-full h-[100vh] supports-[height:100dvh]:h-[100dvh] flex flex-col items-center justify-center p-6 text-center select-none"
        style={{ backgroundColor: resolvedBg, color: resolvedText }}
      >
        <p className="text-base font-semibold mb-2">{t(chapters.length ? 'openError' : 'statusEmptyContent', settings.language)}</p>
        <button
          type="button"
          onClick={handleBackToLibrary}
          className="mt-4 px-4 py-2 bg-[#2196f3] text-white rounded-lg text-sm font-medium shadow"
        >
          {t('backToLibrary', settings.language)}
        </button>
      </div>
    );
  }

  const chapterPercentage = Math.round(calculateBookProgress(currentChapterIndex, scrollPercentage, chapters.length));

  return (
    <div
      className="relative w-full h-[100vh] supports-[height:100dvh]:h-[100dvh] overflow-hidden flex flex-col select-text"
      style={{
        backgroundColor: resolvedBg,
        color: resolvedText,
      }}
    >
      <TopStatusBarSpacer bgColor={resolvedBg} />

      {/* Toast Notification */}
      {toastMessage && (
        <div
          className="fixed left-1/2 transform -translate-x-1/2 z-[70] bg-[#252527] text-white border border-[#333336] px-4 py-2 rounded-full shadow-2xl flex items-center gap-2 text-xs font-medium animate-in fade-in duration-200"
          style={{ top: `calc(${statusBarHeight} + 64px)` }}
        >
          <CheckCircle2 className="w-4 h-4 text-[#2196f3]" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Top App Bar */}
      <div
        style={{ top: statusBarHeight }}
        aria-hidden={!showBars}
        className={`absolute left-0 w-full z-40 bg-[#252527] border-b border-[#303033] text-neutral-200 px-3 flex items-center justify-between transition-all duration-200 overflow-hidden ${
          showBars ? 'h-[52px] opacity-100 py-1.5' : 'h-0 opacity-0 py-0 border-b-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-3 truncate pr-2">
          <button
            type="button"
            onClick={handleBackToLibrary}
            className="p-1.5 rounded-lg text-neutral-300 hover:text-white hover:bg-[#252730] transition-colors"
            title={t('backToLibrary', settings.language)}
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="truncate">
            <div className="text-xs text-neutral-400 truncate">{book.title}</div>
            <div className="text-sm font-semibold text-white truncate">
              {chapters[currentChapterIndex]?.title || t('chapter', settings.language)}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => handleAddBookmarkAtCurrent()}
            className={`p-2 rounded-lg transition-colors ${
              isCurrentChapterBookmarked
                ? 'text-[#2196f3] bg-[#2196f3]/15 hover:bg-[#2196f3]/25'
                : 'text-neutral-300 hover:text-white hover:bg-[#252730]'
            }`}
            title={t('addBookmark', settings.language)}
          >
            {isCurrentChapterBookmarked ? (
              <BookmarkCheck className="w-5 h-5" />
            ) : (
              <BookmarkIcon className="w-5 h-5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setIsBookmarksOpen(true)}
            className="p-2 rounded-lg text-neutral-300 hover:text-white hover:bg-[#252730] transition-colors"
            title={t('bookmarksList', settings.language)}
          >
            <BookmarkIcon className="w-5 h-5 fill-current opacity-70" />
          </button>

          <button
            type="button"
            onClick={() => setIsSearchOpen(true)}
            className="p-2 rounded-lg text-neutral-300 hover:text-white hover:bg-[#252730]"
            title={t('searchBook', settings.language)}
          >
            <Search className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => setIsTocOpen(true)}
            className="p-2 rounded-lg text-neutral-300 hover:text-white hover:bg-[#252730] transition-colors"
            title={t('tableOfContents', settings.language)}
          >
            <ListOrdered className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => setIsSettingsOpen(true)}
            className="p-2 rounded-lg text-neutral-300 hover:text-white hover:bg-[#252730] transition-colors"
            title={t('settings', settings.language)}
          >
            <Sliders className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main Reading Canvas */}
      <div
        ref={containerRef}
        onScroll={handleScroll}
        onMouseDown={e => {
          if (tapTimer.current !== undefined && e.detail > 1) e.preventDefault();
        }}
        onClick={handleTap}
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain"
        style={{
          // Bars overlay the canvas, so toggling them never changes its scroll geometry.
          paddingTop: '68px',
          paddingBottom: 'calc(78px + env(safe-area-inset-bottom, 0px))',
        }}
      >
        <div
          className={`mx-auto ${
            settings.sidePadding ? 'px-4 sm:px-6 md:px-8' : 'px-1'
          } ${settings.textAlign === 'justify' ? 'text-justify' : 'text-left'}`}
          style={{
            maxWidth: `${settings.containerWidth}%`,
            fontFamily: getFontFamilyStyle(),
            fontSize: `${settings.fontSize}px`,
            lineHeight: settings.lineHeight,
          }}
        >
          <ChapterBody
            chapter={currentChapter}
            bookId={book.id}
            hideChapterHeader={settings.hideChapterHeader}
            disableImages={settings.disableImages}
            paragraphSpacing={settings.paragraphSpacing}
            language={settings.language}
            onOpenImage={setZoomedImageSrc}
          />

          {/* Chapter End & Enlarged Navigation Footer */}
          <div className="pt-10 pb-10 mt-10 border-t border-neutral-700/30 flex flex-col items-center gap-5">
            <div className="text-xs uppercase tracking-wider font-medium opacity-50">
              {currentChapterIndex >= chapters.length - 1
                ? t('endOfBook', settings.language)
                : t('endOfChapter', settings.language)}
            </div>
            <div className="grid grid-cols-2 gap-3.5 w-full max-w-md">
              <button
                type="button"
                disabled={currentChapterIndex <= 0}
                onClick={(e) => {
                  e.stopPropagation();
                  goToChapter(currentChapterIndex - 1);
                }}
                className="w-full py-4 px-5 rounded-xl bg-[#24262f] text-neutral-100 border border-[#343744] hover:bg-[#2d303b] active:scale-[0.98] disabled:opacity-35 disabled:pointer-events-none text-base font-bold flex items-center justify-center gap-2 transition-all shadow-md"
              >
                <ChevronLeft className="w-5 h-5 shrink-0" />
                <span>{t('prevChapter', settings.language)}</span>
              </button>

              <button
                type="button"
                disabled={currentChapterIndex >= chapters.length - 1}
                onClick={(e) => {
                  e.stopPropagation();
                  goToChapter(currentChapterIndex + 1);
                }}
                className="w-full py-4 px-5 rounded-xl bg-[#2196f3] text-white hover:bg-[#1e88e5] active:scale-[0.98] disabled:opacity-35 disabled:pointer-events-none text-base font-bold flex items-center justify-center gap-2 transition-all shadow-lg shadow-[#2196f3]/20"
              >
                <span>{t('nextChapter', settings.language)}</span>
                <ChevronRight className="w-5 h-5 shrink-0" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Bar */}
      <div
        aria-hidden={!showBars}
        className={`absolute bottom-0 left-0 w-full z-40 bg-[#1c1c1c] border-t border-[#2a2a2c] text-neutral-200 px-4 flex items-center justify-between transition-all duration-200 overflow-hidden ${
          showBars ? 'h-[54px] opacity-100 py-2' : 'h-0 opacity-0 py-0 border-t-0 pointer-events-none'
        }`}
        style={{
          paddingBottom: showBars ? 'max(env(safe-area-inset-bottom, 0px), 12px)' : '0px',
        }}
      >
        <button
          type="button"
          disabled={currentChapterIndex <= 0}
          onClick={() => goToChapter(currentChapterIndex - 1)}
          className="p-2 rounded-lg text-neutral-300 hover:text-white hover:bg-[#2a2a2e] disabled:opacity-30 disabled:pointer-events-none transition-colors"
          title={t('prevChapter', settings.language)}
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={() => setIsTocOpen(true)}
          className="px-3 py-1.5 rounded-lg bg-[#252527] border border-[#333336] text-xs font-medium text-neutral-200 hover:bg-[#2e2e32] transition-colors"
        >
          {t('chapterProgress', settings.language, {
            chapter: t('chapter', settings.language),
            current: currentChapterIndex + 1,
            total: chapters.length,
            pct: chapterPercentage,
          })}
        </button>

        <button
          type="button"
          disabled={currentChapterIndex >= chapters.length - 1}
          onClick={() => goToChapter(currentChapterIndex + 1)}
          className="p-2 rounded-lg text-neutral-300 hover:text-white hover:bg-[#2a2a2e] disabled:opacity-30 disabled:pointer-events-none transition-colors"
          title={t('nextChapter', settings.language)}
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>

      {/* Modals & Drawers */}
      <RanobeSettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
      />

      <BookmarksDrawer
        isOpen={isBookmarksOpen}
        onClose={() => setIsBookmarksOpen(false)}
        bookmarks={bookmarks}
        language={settings.language}
        onSelectBookmark={handleSelectBookmark}
        onDeleteBookmark={handleDeleteBookmark}
      />

      {isSearchOpen && (
        <BookSearchDrawer
          bookId={book.id}
          language={settings.language}
          onClose={() => setIsSearchOpen(false)}
          onSelect={(index, paragraph) => {
            setIsSearchOpen(false);
            goToChapter(index, paragraph, true);
          }}
        />
      )}

      <TableOfContentsDrawer
        isOpen={isTocOpen}
        onClose={() => setIsTocOpen(false)}
        chapters={chapters}
        language={settings.language}
        currentChapterId={chapters[currentChapterIndex]?.id || ''}
        onSelectChapter={(_chId, idx) => goToChapter(idx)}
      />

      <ImageViewerModal
        src={zoomedImageSrc}
        language={settings.language}
        onClose={() => setZoomedImageSrc(null)}
      />
    </div>
  );
};
