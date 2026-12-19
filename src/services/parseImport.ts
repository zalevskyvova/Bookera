import JSZip from 'jszip';
import { DOMParser as WorkerParser } from 'linkedom/worker';
import type { Book, Language } from '../types/book';
import { decodeTextBuffer } from './encoding';
import { t } from './i18n';
import { parseEpubFile } from './parsers/epubParser';
import { parseFb2Content } from './parsers/fb2Parser';
import { parseTxtContent } from './parsers/txtParser';

export async function parseImport(name: string, data: ArrayBuffer, lang: Language, report: (status: string) => void): Promise<Book> {
  let ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  const parser = new WorkerParser() as unknown as DOMParser;
  if (ext === 'zip') {
    report(t('statusUnpackingZip', lang));
    const zip = await JSZip.loadAsync(data);
    const fb2 = zip.file(/\.fb2$/i)[0];
    if (fb2) {
      name = fb2.name.split('/').pop()!;
      let lastPercent = -1;
      data = await fb2.async('arraybuffer', ({ percent }) => {
        const value = Math.floor(percent);
        if (value !== lastPercent) report(`ZIP ${value}%`);
        lastPercent = value;
      });
      ext = 'fb2';
    } else if (zip.file('META-INF/container.xml')) {
      ext = 'epub';
    } else {
      throw new Error(t('statusZipNoFb2', lang));
    }
  }
  let lastPercent = -1;
  const progress = (current: number, total: number) => {
    const percent = Math.floor(current * 100 / total);
    if (percent === lastPercent) return;
    lastPercent = percent;
    report(t('statusParsingProgress', lang, { format: ext.toUpperCase(), current, total }));
  };
  switch (ext) {
    case 'fb2':
      report(t('statusReadingFb2', lang));
      return parseFb2Content(name, decodeTextBuffer(data), lang, parser, progress);
    case 'txt':
      report(t('statusSplittingTxt', lang));
      return parseTxtContent(name, decodeTextBuffer(data), lang, progress);
    case 'epub':
      report(t('statusParsingEpub', lang));
      return parseEpubFile(name, data, undefined, progress, lang, parser);
    case 'pdf': {
      report(t('statusExtractingPdf', lang));
      const { parsePdfFile } = await import('./parsers/pdfParser');
      return parsePdfFile(name, data, undefined, progress, lang);
    }
    default:
      throw new Error(t('statusUnsupportedFormat', lang));
  }
}
