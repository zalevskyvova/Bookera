import React, { useState, useRef, useMemo } from 'react';
import {
  Plus,
  Search,
  Trash2,
  FileText,
  Globe,
  X,
} from 'lucide-react';
import { Book, ReaderSettings, DEFAULT_SETTINGS, calculateBookProgress } from '../types/book';
import { BookImage } from './BookImage';
import { DeleteConfirmModal } from './DeleteConfirmModal';
import { TopStatusBarSpacer, statusBarHeight } from './TopStatusBarSpacer';
import { RanobeSettingsModal } from './RanobeSettingsModal';
import { t } from '../services/i18n';

export interface LibraryActions {
  closeOverlay(): boolean;
}

interface LibraryViewProps {
  ref?: React.Ref<LibraryActions>;
  onImport: (file: File) => void;
  books: Book[];
  settings?: ReaderSettings;
  onUpdateSettings?: (settings: ReaderSettings) => void;
  onOpenBook: (id: string) => void;
  onDeleteBook: (bookId: string) => Promise<void>;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  ref,
  onImport,
  books,
  settings,
  onUpdateSettings,
  onOpenBook,
  onDeleteBook,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [bookToDelete, setBookToDelete] = useState<Book | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [failedCovers, setFailedCovers] = useState<Record<string, boolean>>({});

  const lang = settings?.language || 'uk';

  const fileInputRef = useRef<HTMLInputElement>(null);
  React.useImperativeHandle(ref, () => ({
    closeOverlay() {
      if (isSettingsOpen) setIsSettingsOpen(false);
      else if (bookToDelete) setBookToDelete(null);
      else return false;
      return true;
    },
  }));

  const filteredBooks = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return books;
    return books.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        b.author.toLowerCase().includes(q)
    );
  }, [books, searchTerm]);

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) onImport(file);
  };

  const formatLastRead = (ts: number) => {
    const diff = Date.now() - ts;
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return t('timeJustNow', lang);
    const localeCode = lang === 'uk' ? 'uk-UA' : lang === 'ru' ? 'ru-RU' : 'en-US';
    try {
      const rtf = new Intl.RelativeTimeFormat(localeCode, { numeric: 'auto', style: 'short' });
      if (mins < 60) return rtf.format(-mins, 'minute');
      const hours = Math.floor(mins / 60);
      if (hours < 24) return rtf.format(-hours, 'hour');
      const days = Math.floor(hours / 24);
      return rtf.format(-days, 'day');
    } catch {
      if (mins < 60) return `${mins} ${t('timeMinsAgo', lang)}`;
      const hours = Math.floor(mins / 60);
      if (hours < 24) return `${hours} ${t('timeHoursAgo', lang)}`;
      const days = Math.floor(hours / 24);
      return `${days} ${t('timeDaysAgo', lang)}`;
    }
  };

  const formatBookCount = (n: number) => {
    const locale = lang === 'uk' ? 'uk' : lang === 'ru' ? 'ru' : 'en';
    const form = new Intl.PluralRules(locale).select(n);
    const key = form === 'one' ? 'bookCountOne' : form === 'few' ? 'bookCountFew' : 'bookCountMany';
    return t(key, lang, { n });
  };

  return (
    <div className="min-h-[100vh] supports-[height:100dvh]:min-h-[100dvh] bg-shelf-page text-shelf-text flex flex-col">
      {/* Safe Area Notch Shield */}
      <TopStatusBarSpacer bgColor="#141415" className="fixed inset-x-0 top-0" />

      {/* Top Navbar */}
      <header
        className="sticky z-30 h-14 bg-shelf-page/95 border-b border-white/[0.08] backdrop-blur-md px-4 sm:px-8 flex items-center justify-between gap-3"
        style={{
          top: statusBarHeight,
          marginTop: statusBarHeight,
        }}
      >
        <div className="flex items-center gap-3 min-w-0">
          <img src="/logo.png" alt="" className="w-8 h-8 rounded-lg object-contain shrink-0" />
          <div className="min-w-0">
            <h1 className="text-base font-semibold leading-5 text-shelf-text truncate">Bookera</h1>
            <p className="hidden sm:block text-xs leading-4 text-shelf-muted truncate">{t('librarySubtitle', lang)}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onUpdateSettings && (
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              className="h-9 px-3 bg-shelf-raised hover:bg-shelf-hover text-shelf-secondary hover:text-shelf-text border border-white/[0.08] rounded-lg flex items-center justify-center gap-2 transition-[background-color,color,transform] duration-150 ease-book active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-shelf-accent/70"
              title={t('settings', lang)}
              aria-label={t('settings', lang)}
            >
              <Globe className="w-4 h-4 text-shelf-muted" strokeWidth={1.5} />
              <span className="text-xs font-medium font-mono">{lang.toUpperCase()}</span>
            </button>
          )}

          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileUpload}
            accept="*/*"
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="h-9 px-4 bg-shelf-text hover:bg-white text-shelf-page rounded-lg text-sm font-medium flex items-center justify-center gap-2 shrink-0 transition-[background-color,transform,opacity] duration-150 ease-book active:scale-[0.97] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-shelf-accent/70 focus-visible:ring-offset-2 focus-visible:ring-offset-shelf-page"
          >
            <Plus className="w-4 h-4 stroke-[2.5] shrink-0" />
            <span className="truncate">{t('addBook', lang)}</span>
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 py-6 sm:px-8 flex flex-col gap-6">
        {/* Search bar and counter */}
        <div className="flex items-center gap-4">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-shelf-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" strokeWidth={1.5} />
            <input
              type="text"
              placeholder={t('searchPlaceholder', lang)}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full h-10 bg-shelf-card border border-white/[0.08] rounded-lg pl-9 pr-10 text-sm text-shelf-text placeholder:text-shelf-muted focus:outline-none focus:border-shelf-accent/60 transition-colors duration-150 ease-book"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-1 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-md text-shelf-muted hover:text-shelf-text hover:bg-shelf-raised transition-colors duration-150 ease-book focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-shelf-accent/70"
                title={t('clearSearch', lang)}
                aria-label={t('clearSearch', lang)}
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            )}
          </div>

          <span className="ml-auto shrink-0 text-sm text-shelf-secondary tabular-nums">
            {formatBookCount(books.length)}
          </span>
        </div>

        {/* Book Grid */}
        {filteredBooks.length === 0 ? (
          <div className="py-16 px-6 flex flex-col items-center justify-center text-center bg-shelf-card rounded-2xl border border-white/[0.08]">
            <div className="w-12 h-12 rounded-full bg-shelf-raised flex items-center justify-center mb-4">
              <FileText className="w-5 h-5 text-shelf-muted" strokeWidth={1.5} />
            </div>
            <h3 className="text-base font-medium text-shelf-text mb-1">
              {searchTerm ? t('notFoundTitle', lang) : t('emptyTitle', lang)}
            </h3>
            <p className="text-sm leading-5 text-shelf-secondary max-w-sm">
              {searchTerm ? t('notFoundDesc', lang) : t('emptyDesc', lang)}
            </p>

            {!searchTerm && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-6 h-10 px-4 bg-shelf-text hover:bg-white text-shelf-page text-sm font-medium rounded-lg flex items-center gap-2 transition-[background-color,transform] duration-150 ease-book active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-shelf-accent/70 focus-visible:ring-offset-2 focus-visible:ring-offset-shelf-card"
              >
                <Plus className="w-4 h-4" strokeWidth={2} />
                <span>{t('selectFileFromDevice', lang)}</span>
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {filteredBooks.map((book) => {
              const progressPct = Math.round(calculateBookProgress(
                book.currentChapterIndex, book.scrollPercentage || 0, book.totalChapters
              ));

              return (
                <div
                  key={book.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onOpenBook(book.id)}
                  onKeyDown={(e) => {
                    if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      onOpenBook(book.id);
                    }
                  }}
                  className="group relative bg-shelf-card border border-white/[0.08] sm:hover:border-white/[0.16] rounded-xl overflow-hidden cursor-pointer flex flex-col select-none transition-[border-color,transform] duration-150 ease-book active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-shelf-accent/70"
                  style={{
                    WebkitTouchCallout: 'none',
                    WebkitUserSelect: 'none',
                    WebkitTapHighlightColor: 'transparent',
                  }}
                >
                  {/* Book Cover */}
                  <div className="relative w-full aspect-[2/3] bg-shelf-raised overflow-hidden flex items-center justify-center select-none">
                    {(book.coverImageKey || book.coverUrl) && !failedCovers[book.id] ? (
                      <BookImage
                        bookId={book.id}
                        imageKey={book.coverImageKey}
                        src={book.coverUrl}
                        alt={book.title}
                        loading="lazy"
                        decoding="async"
                        draggable={false}
                        onError={() => setFailedCovers((prev) => ({ ...prev, [book.id]: true }))}
                        className="w-full h-full object-cover pointer-events-none select-none"
                      />
                    ) : (
                      <ClothCover title={book.title} author={book.author} />
                    )}

                    {/* Reading progress, drawn along the bottom edge of the cover */}
                    <div
                      className="absolute inset-x-0 bottom-0 h-0.5 bg-black/50"
                      role="progressbar"
                      aria-valuenow={progressPct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    >
                      <div className="h-full bg-shelf-accent" style={{ width: `${progressPct}%` }} />
                    </div>
                  </div>

                  {/* Info block */}
                  <div className="p-3 flex flex-col flex-1 select-none">
                    <h4 className="text-sm font-medium leading-5 text-shelf-text line-clamp-2">
                      {book.title}
                    </h4>
                    <p className="text-[13px] leading-5 text-shelf-secondary truncate">{book.author}</p>

                    <div className="mt-auto pt-3 flex items-end justify-between gap-2">
                      <div className="min-w-0 text-xs leading-4 text-shelf-muted space-y-1">
                        <p className="font-mono tabular-nums truncate">
                          {progressPct}% · {t('chapterShort', lang)} {book.currentChapterIndex + 1}/{book.totalChapters}
                        </p>
                        <p className="truncate">
                          <span className="font-mono uppercase">{book.format}</span> · {formatLastRead(book.lastReadTimestamp)}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setBookToDelete(book);
                        }}
                        className="w-11 h-11 -mr-3 -mb-3 shrink-0 flex items-center justify-center rounded-lg text-shelf-muted hover:text-shelf-negative hover:bg-shelf-raised transition-colors duration-150 ease-book focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-shelf-accent/70"
                        title={t('deleteBook', lang)}
                        aria-label={t('deleteBook', lang)}
                      >
                        <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Delete Confirmation Modal */}
      <DeleteConfirmModal
        isOpen={!!bookToDelete}
        book={bookToDelete}
        language={lang}
        onConfirm={async () => {
          if (bookToDelete) {
            await onDeleteBook(bookToDelete.id);
            setBookToDelete(null);
          }
        }}
        onCancel={() => setBookToDelete(null)}
      />

      {/* Settings Modal */}
      {onUpdateSettings && (
        <RanobeSettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          settings={settings || DEFAULT_SETTINGS}
          onUpdateSettings={onUpdateSettings}
        />
      )}
    </div>
  );
};

/** Muted bookcloth colors for books without a cover image. */
const CLOTH_COLORS = ['#4a2328', '#1f3a2f', '#1e2a45', '#584222', '#3a2540', '#1f3a3e', '#3e2c22', '#2e3324'];

function pickClothColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return CLOTH_COLORS[Math.abs(h) % CLOTH_COLORS.length];
}

/** A cloth-bound cover drawn in code: spine hinge, blind-stamped frame, serif title. */
const ClothCover: React.FC<{ title: string; author: string }> = ({ title, author }) => {
  const color = pickClothColor(title);
  return (
    <div
      className="w-full h-full relative flex flex-col items-center justify-center px-5 text-center"
      style={{
        backgroundColor: color,
        backgroundImage: [
          // spine hinge on the left edge
          'linear-gradient(90deg, rgba(0,0,0,0.38) 0, rgba(0,0,0,0) 7%, rgba(255,255,255,0.05) 8%, rgba(255,255,255,0) 11%)',
          // soft light from the top
          'linear-gradient(180deg, rgba(255,255,255,0.06), rgba(0,0,0,0.22))',
        ].join(','),
      }}
    >
      <div className="absolute inset-3 left-5 rounded-sm border border-[#efe9de]/[0.14] pointer-events-none" />
      <p className="font-serif text-[15px] font-medium leading-snug text-[#efe9de] line-clamp-4">{title}</p>
      <span className="my-3 block w-6 h-px bg-[#efe9de]/40" />
      <p className="text-[11px] leading-4 text-[#efe9de]/70 line-clamp-2">{author}</p>
    </div>
  );
};
