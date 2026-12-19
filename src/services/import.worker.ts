import type { Language } from '../types/book';
import { t } from './i18n';
import { parseImport } from './parseImport';
import { saveBook } from './storage';

export type ImportMessage = { status: string } | { id: string } | { error: string };

self.onmessage = async ({ data }: MessageEvent<{ file: File; lang: Language }>) => {
  const { file, lang } = data;
  const report = (status: string) => self.postMessage({ status });
  try {
    const book = await parseImport(file.name, await file.arrayBuffer(), lang, report);
    report(t('savingBook', lang));
    await saveBook(book);
    self.postMessage({ id: book.id });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : t('importError', lang) });
  }
};
