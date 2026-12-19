import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export type VolumeKey = 'up' | 'down';

interface BookFile {
  fileName: string;
  base64: string;
}

interface ReaderEvents {
  volumeKey: { direction: VolumeKey };
  openFile: BookFile;
  openFileError: { message: string };
}

interface NativeReaderPlugin {
  setKeepScreenOn(options: { enabled: boolean }): Promise<void>;
  setVolumeKeyNavigation(options: { enabled: boolean }): Promise<void>;
  setBrightness(options: { value: number | null }): Promise<void>;
  getBrightness(): Promise<{ value: number }>;
  getPendingFile(): Promise<Partial<BookFile>>;
  addListener<K extends keyof ReaderEvents>(
    name: K, handler: (event: ReaderEvents[K]) => void
  ): Promise<PluginListenerHandle>;
}

const plugin = registerPlugin<NativeReaderPlugin>('NativeReader');
const available = Capacitor.isPluginAvailable('NativeReader');

function listen<K extends keyof ReaderEvents>(name: K, handler: (event: ReaderEvents[K]) => void) {
  if (!available) return () => {};
  let active = true;
  const handle = plugin.addListener(name, event => {
    if (active) handler(event);
  });
  return () => {
    active = false;
    void handle.then(listener => listener.remove()).catch(console.error);
  };
}

function decodeFile({ fileName, base64 }: BookFile): File {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], fileName);
}

let webLock: WakeLockSentinel | undefined;
let wanted = false;
let requesting = false;

async function requestScreenLock() {
  if (!wanted || !navigator.wakeLock || document.hidden || requesting || (webLock && !webLock.released)) return;
  requesting = true;
  try {
    webLock = await navigator.wakeLock.request('screen');
    if (!wanted || document.hidden) await webLock.release();
  } catch {
    // The browser may deny screen locks in power saving mode.
  } finally {
    requesting = false;
  }
}

export const nativeReader = {
  async setKeepScreenOn(enabled: boolean) {
    if (available) return plugin.setKeepScreenOn({ enabled });
    wanted = enabled;
    if (enabled) {
      document.addEventListener('visibilitychange', requestScreenLock);
      return requestScreenLock();
    }
    document.removeEventListener('visibilitychange', requestScreenLock);
    const lock = webLock;
    webLock = undefined;
    await lock?.release();
  },

  async setVolumeKeyNavigation(enabled: boolean) {
    if (available) await plugin.setVolumeKeyNavigation({ enabled });
  },

  onVolumeKey(handler: (key: VolumeKey) => void) {
    return listen('volumeKey', ({ direction }) => handler(direction));
  },

  async setBrightness(value: number | null) {
    if (available) await plugin.setBrightness({ value });
  },

  async getBrightness(): Promise<number | null> {
    if (!available) return null;
    const { value } = await plugin.getBrightness();
    // Android reports -1 when the window follows system brightness.
    return value === -1 ? null : value;
  },

  async getPendingFile(): Promise<File | undefined> {
    if (!available) return;
    const { fileName, base64 } = await plugin.getPendingFile();
    if (fileName && base64 !== undefined) return decodeFile({ fileName, base64 });
  },

  onOpenFile(handler: (file: File) => void, onError: (error: Error) => void = console.error) {
    const removeError = listen('openFileError', ({ message }) => onError(new Error(message)));
    const removeFile = listen('openFile', data => {
      try {
        handler(decodeFile(data));
      } catch (error) {
        onError(error as Error);
      }
    });
    return () => {
      removeFile();
      removeError();
    };
  },
};

export type NativeReader = typeof nativeReader;
