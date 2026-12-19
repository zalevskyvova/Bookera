import { expect, test } from 'vitest';
import { validHex } from '../RanobeSettingsModal';
import { clampPan } from '../ImageViewerModal';
import { matchParts } from '../BookSearchDrawer';
import { calculateBookProgress } from '../../types/book';

test('only complete HEX colours can be applied', () => {
  expect(validHex('aBc123')).toBe('#aBc123');
  expect(validHex('#112233')).toBe('#112233');
  for (const value of ['#abc', '1234567', '12-3456', 'Z12345', '']) expect(validHex(value)).toBeUndefined();
});

test('pan limits depend on the scaled image and the viewport', () => {
  expect(clampPan(999, 300, 400, 2)).toBe(100);
  expect(clampPan(-999, 300, 400, 2)).toBe(-100);
  expect(clampPan(999, 100, 400, 2)).toBe(0);
});

test('highlight uses a case-insensitive literal match and preserves casing', () => {
  expect(matchParts('Тут [А+] ще', '[а+]')).toEqual(['Тут ', '[А+]', ' ще']);
});

test('advancing a chapter starts at zero local progress', () => {
  expect(calculateBookProgress(1, 0, 4)).toBe(calculateBookProgress(0, 100, 4));
});
