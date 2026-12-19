import React, { useEffect, useState } from 'react';
import { Search, X } from 'lucide-react';
import { searchBookText } from '../services/storage';
import { t } from '../services/i18n';
import type { Language } from '../types/book';

type Results = Awaited<ReturnType<typeof searchBookText>>;

export function matchParts(text: string, query: string) {
  const start = text.toLowerCase().indexOf(query.toLowerCase());
  if (start < 0) return [text, '', ''];
  return [text.slice(0, start), text.slice(start, start + query.length), text.slice(start + query.length)];
}

interface Props {
  bookId: string;
  language: Language;
  onClose: () => void;
  onSelect: (index: number, paragraph: number) => void;
}

export function BookSearchDrawer({ bookId, language, onClose, onSelect }: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Results | null>(null);
  const [failed, setFailed] = useState(false);
  const [limit, setLimit] = useState(100);
  const term = query.trim();

  useEffect(() => {
    if (!term) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(async () => {
      try {
        const matches = await searchBookText(bookId, term, limit + 1, signal);
        if (!signal.aborted) setResults(matches);
      } catch {
        if (!signal.aborted) setFailed(true);
      }
    }, 250);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [bookId, term, limit]);

  return (
    <div role="dialog" aria-modal="true" aria-label={t('searchBook', language)}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm" onClick={onClose}
      onKeyDown={e => { if (e.key === 'Escape') onClose(); }}>
      <div className="flex h-full max-w-md flex-col bg-[#191a1e] text-neutral-200"
        style={{ paddingTop: 'var(--status-bar-height)', paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        onClick={e => e.stopPropagation()}>
        <header className="flex items-center gap-3 px-4 py-2">
          <Search className="w-5 text-[#2196f3]" />
          <h2 className="flex-1 text-lg font-bold">{t('searchBook', language)}</h2>
          <button className="p-3" title={t('close', language)} onClick={onClose}><X size={20} /></button>
        </header>
        <input autoFocus type="search" value={query} placeholder={t('searchBook', language)}
          className="mx-4 mb-3 bg-[#22242c] border border-[#30333e] rounded-lg px-3 py-2 outline-none focus:border-[#2196f3]"
          onChange={e => {
            if (e.target.value.trim() !== term) {
              setResults(null);
              setFailed(false);
              setLimit(100);
            }
            setQuery(e.target.value);
          }} />
        <div key={term} className="flex-1 overflow-y-auto px-4 pb-6 text-sm divide-y divide-neutral-700">
          {term && (failed || !results?.length) && (
            <p role="status" className="py-6 text-center text-neutral-400">
              {t(failed ? 'searchError' : results ? 'noMatches' : 'searching', language)}
            </p>
          )}
          {results?.slice(0, limit).map(hit => {
            const [before, match, after] = matchParts(hit.snippet, term);
            return (
              <button key={hit.chapterId + ':' + hit.paragraphIndex} className="w-full text-left py-3 break-words"
                onClick={() => onSelect(hit.chapterIndex, hit.paragraphIndex)}>
                <span className="block font-semibold text-blue-400 mb-1">{hit.chapterTitle}</span>
                {before}<mark className="bg-amber-200 text-black rounded-sm">{match}</mark>{after}
              </button>
            );
          })}
          {results && results.length > limit && (
            <button className="w-full p-3 text-blue-400" onClick={() => setLimit(limit + 100)}>
              {t('moreResults', language)}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
