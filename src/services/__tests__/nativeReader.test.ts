import { beforeEach, expect, test, vi } from 'vitest';
import { nativeReader } from '../nativeReader';

const plugin = vi.hoisted(() => ({
  setKeepScreenOn: vi.fn(), setVolumeKeyNavigation: vi.fn(), setBrightness: vi.fn(),
  getBrightness: vi.fn(), getPendingFile: vi.fn(), addListener: vi.fn(),
}));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isPluginAvailable: (name: string) => name === 'NativeReader' },
  registerPlugin: (name: string) => name === 'NativeReader' ? plugin : undefined,
}));

const callbacks = new Map<string, (data: unknown) => void>();
const remove = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  callbacks.clear();
  plugin.addListener.mockImplementation(async (name, cb) => {
    callbacks.set(name, cb);
    return { remove };
  });
});

test('Android uses the exact Kotlin option keys and system brightness sentinel', async () => {
  await nativeReader.setKeepScreenOn(true);
  await nativeReader.setVolumeKeyNavigation(false);
  expect(plugin.setKeepScreenOn).toHaveBeenCalledWith({ enabled: true });
  expect(plugin.setVolumeKeyNavigation).toHaveBeenCalledWith({ enabled: false });
  await nativeReader.setBrightness(0.4);
  await nativeReader.setBrightness(null);
  expect(plugin.setBrightness.mock.calls).toEqual([[{ value: 0.4 }], [{ value: null }]]);
  plugin.getBrightness.mockResolvedValueOnce({ value: 0.4 }).mockResolvedValueOnce({ value: -1 });
  expect(await nativeReader.getBrightness()).toBe(0.4);
  expect(await nativeReader.getBrightness()).toBeNull();
});

test('volumeKey reads direction and ignores events after unsubscribe', async () => {
  const received = vi.fn();
  const unsubscribe = nativeReader.onVolumeKey(received);
  callbacks.get('volumeKey')!({ direction: 'down' });
  unsubscribe();
  callbacks.get('volumeKey')!({ direction: 'up' });
  await Promise.resolve();
  expect(received).toHaveBeenCalledExactlyOnceWith('down');
  expect(remove).toHaveBeenCalledOnce();
});

test('a cold start consumes a binary file or an empty pending result', async () => {
  plugin.getPendingFile.mockResolvedValueOnce({ fileName: 'Моя книга.zip', base64: 'AP+A' }).mockResolvedValueOnce({});
  const file = await nativeReader.getPendingFile();
  expect(file?.name).toBe('Моя книга.zip');
  expect(Array.from(new Uint8Array(await file!.arrayBuffer()))).toEqual([0, 255, 128]);
  expect(await nativeReader.getPendingFile()).toBeUndefined();
});

test('warm intents deliver Files and forward plugin and decoding errors', async () => {
  const received = vi.fn();
  const failed = vi.fn();
  const unsubscribe = nativeReader.onOpenFile(received, failed);
  callbacks.get('openFile')!({ fileName: 'a.txt', base64: 'YWJj' });
  expect(await received.mock.calls[0][0].text()).toBe('abc');
  callbacks.get('openFileError')!({ message: 'Cannot open book' });
  callbacks.get('openFile')!({ fileName: 'bad.txt', base64: '?' });
  expect(failed).toHaveBeenCalledTimes(2);
  unsubscribe();
  await Promise.resolve();
  expect(remove).toHaveBeenCalledTimes(2);
});
