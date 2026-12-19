export type Language = 'uk' | 'en' | 'ru';

export interface ChapterMeta {
  id: string;
  title: string;
  order: number;
}

export interface Chapter extends ChapterMeta {
  content: string[]; // List of paragraphs (plain text or [IMG:key])
  images?: Record<string, string>; // Legacy v1/v2 data
}

export interface Bookmark {
  id: string;
  bookId: string;
  chapterId: string;
  chapterTitle: string;
  paragraphIndex: number;
  snippet: string;
  timestamp: number;
}

export interface Book {
  id: string;
  title: string;
  author: string;
  coverUrl?: string; // Import or legacy data URL
  coverImageKey?: string;
  format: 'fb2' | 'epub' | 'txt' | 'pdf';
  totalChapters: number;
  currentChapterId: string;
  currentChapterIndex: number;
  scrollPercentage: number; // 0 to 100
  currentParagraphIndex?: number;
  lastReadTimestamp: number;
  addedTimestamp: number;
  chapters: Chapter[];
  chapterMetas?: ChapterMeta[];
  images?: Record<string, Blob | string>;
}

export function calculateBookProgress(currentChapterIndex: number, scrollPercentage: number, totalChapters: number): number {
  if (totalChapters <= 0) return 0;
  return Math.min(100, Math.max(0, (currentChapterIndex * 100 + scrollPercentage) / totalChapters));
}

export type ThemePreset = 'white' | 'light' | 'sepia' | 'parchment' | 'slate' | 'black';

export interface ReaderSettings {
  language: Language;
  theme: ThemePreset;
  customBgColor: string; // e.g. '#141414'
  customTextColor: string; // e.g. '#dddddd'
  sidePadding: boolean; // "Отступ: Включен | Выключен"
  textAlign: 'left' | 'justify'; // "Выравнивание текста: По левому краю | По ширине"
  menuTrigger: 'tap' | 'scroll'; // "Показать или скрыть меню: Нажатием | Скроллом"
  fontFamily: 'default' | 'serif' | 'sans-serif' | 'georgia' | 'pt-serif' | 'monospace';
  disableImages: boolean; // "Отключить изображения для экономии трафика"
  keepScreenOn: boolean;
  volumeKeyNavigation: boolean;
  volumeKeyInvert: boolean;
  hideChapterHeader: boolean; // "Отключить номер и название главы"
  fontSize: number; // in px, e.g. 16
  lineHeight: number; // multiplier, e.g. 1.6
  paragraphSpacing: number; // in px, e.g. 10
  containerWidth: number; // percentage, e.g. 100
}

export const getInitialLanguage = (): Language => {
  if (typeof navigator !== 'undefined' && navigator.language) {
    const sysLang = navigator.language.slice(0, 2).toLowerCase();
    if (sysLang === 'ru') return 'ru';
    if (sysLang === 'en') return 'en';
  }
  return 'uk';
};

export const DEFAULT_SETTINGS: ReaderSettings = {
  language: getInitialLanguage(),
  theme: 'black',
  customBgColor: '#0a0a0a',
  customTextColor: '#bdbdbd',
  sidePadding: true,
  textAlign: 'left',
  menuTrigger: 'tap',
  fontFamily: 'default',
  disableImages: false,
  keepScreenOn: false,
  volumeKeyNavigation: false,
  volumeKeyInvert: false,
  hideChapterHeader: false,
  fontSize: 16,
  lineHeight: 1.6,
  paragraphSpacing: 12,
  containerWidth: 100,
};

export const THEME_PALETTES: Record<ThemePreset, { bg: string; text: string; name: string }> = {
  white: { bg: '#ffffff', text: '#111111', name: 'White' },
  light: { bg: '#f5f5f7', text: '#212121', name: 'Light Gray' },
  sepia: { bg: '#fbf0d9', text: '#3c2c1e', name: 'Sepia' },
  parchment: { bg: '#e8d8b8', text: '#382b1d', name: 'Parchment' },
  slate: { bg: '#18181b', text: '#c8c2b8', name: 'Slate' },
  black: { bg: '#0a0a0a', text: '#bdbdbd', name: 'Black' },
};
