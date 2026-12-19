import { expect, test, vi } from 'vitest';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import { parsePdfFile } from '../pdfParser';

vi.mock('pdfjs-dist', () => ({ getDocument: vi.fn(), GlobalWorkerOptions: {} }));

test.each(['success', 'cancel', 'error'])('PDF uses a local worker and destroys its task on %s', async outcome => {
  const destroy = vi.fn(async () => {});
  const pdf = { numPages: 1, getPage: async () => ({ getTextContent: async () => ({ items: [] }) }) };
  const promise = outcome === 'error' ? Promise.reject(new Error('bad PDF')) : Promise.resolve(pdf);
  vi.mocked(getDocument).mockReturnValue({ promise, destroy } as unknown as ReturnType<typeof getDocument>);
  const book = parsePdfFile('a.pdf', new ArrayBuffer(0), () => outcome === 'cancel');
  if (outcome === 'success') await expect(book).resolves.toMatchObject({ format: 'pdf' });
  else await expect(book).rejects.toThrow(outcome === 'error' ? 'bad PDF' : 'cancelled');
  expect(GlobalWorkerOptions.workerSrc).toContain('pdf.worker.min.mjs');
  expect(GlobalWorkerOptions.workerSrc).not.toMatch(/^https?:/);
  expect(destroy).toHaveBeenCalledOnce();
});
