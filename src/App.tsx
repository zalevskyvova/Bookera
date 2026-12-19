import { useState, useEffect, useCallback, useRef, useEffectEvent } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Loader2 } from 'lucide-react';
import { nativeReader } from './services/nativeReader';
import type { ImportMessage } from './services/import.worker';
import { Book, ReaderSettings, DEFAULT_SETTINGS } from './types/book';
import {
  getAllBooks,
  getBookMeta,
  deleteBook,
  loadSettings,
  saveSettings,
} from './services/storage';
import { t } from './services/i18n';
import { LibraryView, type LibraryActions } from './components/LibraryView';
import { ReaderView, type ReaderActions } from './components/ReaderView';

export function App() {
  const [books, setBooks] = useState<Book[]>([]);
  const [activeBook, setActiveBook] = useState<Book | null>(null);
  const [settings, setSettings] = useState<ReaderSettings>(DEFAULT_SETTINGS);
  const [isInitializing, setIsInitializing] = useState(true);

  const opening = useRef(false);
  const [isOpening, setIsOpening] = useState(false);
  const reader = useRef<ReaderActions>(null);
  const library = useRef<LibraryActions>(null);
  const [error, setError] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [status, setStatus] = useState('');
  const file = files[0];
  const lang = settings.language;

  const enqueue = useCallback((next: File) => {
    setError('');
    setFiles(queue => [...queue, next]);
  }, []);

  const finishImport = useCallback(() => {
    setStatus('');
    setFiles(queue => queue.slice(1));
  }, []);

  // Sync HTML lang and title with selected language
  useEffect(() => {
    document.documentElement.lang = settings.language;
    document.title = `${t('appName', settings.language)} - ${t('librarySubtitle', settings.language)}`;
  }, [settings.language]);

  // Initialize books and settings
  const refreshBooks = useCallback(async () => {
    const list = await getAllBooks();
    setBooks(list);
  }, []);

  useEffect(() => {
    async function init() {
      try {
        const [loadedSettings] = await Promise.all([loadSettings(), refreshBooks()]);
        setSettings(loadedSettings);
      } catch (e) {
        console.error('Initialization error:', e);
      } finally {
        setIsInitializing(false);
      }
    }
    init();
  }, [refreshBooks]);

  const handleOpenBook = useCallback(async (id: string) => {
    if (opening.current) return;
    opening.current = true;
    setIsOpening(true);
    setError('');
    try {
      const book = await getBookMeta(id);
      if (!book) throw new Error();
      await reader.current?.saveProgress();
      setActiveBook(book);
    } catch {
      setError(t('openError', lang));
    } finally {
      opening.current = false;
      setIsOpening(false);
    }
  }, [lang]);

  // The file picker and Android intents use the same worker, one file at a time.
  useEffect(() => {
    if (!file || isOpening) return;
    let worker: Worker | undefined;
    let done = false;
    const fail = (message: string) => {
      if (done) return;
      done = true;
      setError(message);
      finishImport();
    };
    try {
      worker = new Worker(new URL('./services/import.worker.ts', import.meta.url), { type: 'module' });
      worker.onerror = worker.onmessageerror = () => fail(t('importError', lang));
      worker.onmessage = ({ data }: MessageEvent<ImportMessage>) => {
        if (done) return;
        if ('status' in data) setStatus(data.status);
        else if ('error' in data) fail(data.error);
        else if ('id' in data) {
          done = true;
          finishImport();
          void handleOpenBook(data.id);
        }
      };
      worker.postMessage({ file, lang });
    } catch {
      fail(t('importError', lang));
    }
    return () => {
      done = true;
      worker?.terminate();
    };
  }, [file, isOpening, lang, finishImport, handleOpenBook]);

  const handleBack = useEffectEvent(async () => {
    if (opening.current) return;
    if (error) setError('');
    else if (file) finishImport();
    else if (reader.current) await reader.current.back();
    else if (!library.current?.closeOverlay()) await CapacitorApp.exitApp();
  });

  const handleFileError = useEffectEvent((cause: Error) => {
    setError(t(cause.message?.includes('exceeds') ? 'intentTooLarge' : 'importError', lang));
  });

  const saveOnBackground = useEffectEvent(async () => {
    try {
      await reader.current?.saveProgress();
    } catch {
      setError(t('saveError', lang));
    }
  });

  useEffect(() => {
    if (isInitializing || Capacitor.getPlatform() !== 'android') return;
    let disposed = false;
    const back = CapacitorApp.addListener('backButton', handleBack);
    const state = CapacitorApp.addListener('appStateChange', async ({ isActive }) => {
      if (!isActive) await saveOnBackground();
    });
    // Subscribe first so an intent arriving during the pending-file read is not lost.
    const unsubscribe = nativeReader.onOpenFile(enqueue, handleFileError);
    void nativeReader.getPendingFile().then(pending => {
      if (!disposed && pending) enqueue(pending);
    }).catch(cause => { if (!disposed) handleFileError(cause); });
    return () => {
      disposed = true;
      unsubscribe();
      void back.then(listener => listener.remove()).catch(console.error);
      void state.then(listener => listener.remove()).catch(console.error);
    };
  }, [isInitializing, enqueue]);

  const handleBackToLibrary = async () => {
    const [latestSettings, list] = await Promise.all([loadSettings(), getAllBooks()]);
    setSettings(latestSettings);
    setBooks(list);
    setActiveBook(null);
  };

  const handleUpdateSettings = async (newSettings: ReaderSettings) => {
    setSettings(newSettings);
    await saveSettings(newSettings);
  };

  const handleDeleteBook = async (bookId: string) => {
    await deleteBook(bookId);
    await refreshBooks();
    if (activeBook?.id === bookId) {
      setActiveBook(null);
    }
  };

  if (isInitializing) {
    return (
      <div className="w-full h-[100vh] supports-[height:100dvh]:h-[100dvh] bg-[#0a0a0a] text-neutral-300 flex items-center justify-center font-sans">
        <div className="flex flex-col items-center gap-3">
          <img
            src="/logo.png"
            alt="Bookera"
            className="w-16 h-16 rounded-2xl shadow-xl shadow-[#0d3d8a]/40 border border-[#1e58b8]/30 animate-pulse object-contain"
          />
          <p className="text-xs font-mono text-neutral-400">{t('initializing', settings.language)}</p>
        </div>
      </div>
    );
  }

  return (
    <>
      {activeBook ? (
        <ReaderView
          ref={reader}
          key={activeBook.id}
          book={activeBook}
          onBack={handleBackToLibrary}
          initialSettings={settings}
          onSettingsChange={setSettings}
        />
      ) : (
        <LibraryView
          ref={library}
          books={books}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          onOpenBook={handleOpenBook}
          onImport={enqueue}
          onDeleteBook={handleDeleteBook}
        />
      )}
      {(isOpening || file) && (
        <div role="status" className="fixed inset-0 z-[80] grid place-items-center bg-black/70 p-4 text-white">
          <div className="flex max-w-md items-center gap-3 rounded-xl bg-[#1c1f2b] p-4 text-sm shadow-xl">
            <Loader2 className="w-5 h-5 shrink-0 animate-spin text-blue-400" />
            <span className="min-w-0 break-words">
              {isOpening ? t('openingBook', lang) : status || t('statusReadingProgress', lang, { filename: file.name })}
            </span>
            {!isOpening && (
              <button type="button" className="h-11 px-3 rounded-lg bg-[#303442]" onClick={finishImport}>
                {t('cancel', lang)}
              </button>
            )}
          </div>
        </div>
      )}
      {error && (
        <div role="alert" className="fixed top-16 inset-x-4 z-[90] flex items-center justify-between gap-3 bg-red-950 px-4 py-2 text-white rounded-lg">
          <span className="break-words min-w-0">{error}</span>
          <button className="h-11 shrink-0" onClick={() => setError('')}>{t('close', lang)}</button>
        </div>
      )}
    </>
  );
}

export default App;
