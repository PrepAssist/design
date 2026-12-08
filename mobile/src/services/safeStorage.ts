import { Platform } from 'react-native';
import { hasNativeModule } from './nativeAvailability';

type AsyncStorageType = typeof import('@react-native-async-storage/async-storage').default;

let cachedAsyncStorage: AsyncStorageType | null | undefined;

function getAsyncStorage(): AsyncStorageType | null {
  if (cachedAsyncStorage !== undefined) return cachedAsyncStorage;
  if (
    Platform.OS === 'web' ||
    !hasNativeModule('PlatformLocalStorage', 'RNC_AsyncSQLiteDBStorage', 'RNCAsyncStorage')
  ) {
    cachedAsyncStorage = null;
    return null;
  }
  try {
    const mod = require('@react-native-async-storage/async-storage') as {
      default?: AsyncStorageType;
    };
    cachedAsyncStorage = mod?.default ?? (mod as unknown as AsyncStorageType) ?? null;
  } catch {
    cachedAsyncStorage = null;
  }
  return cachedAsyncStorage;
}

const memoryStore = new Map<string, string>();
const CHUNK_SIZE = 150 * 1024; // 150KB per chunk prevents Android SQLite/JNI cursor window overflow

export const safeStorage = {
  getItem: async (key: string): Promise<string | null> => {
    try {
      const AsyncStorage = getAsyncStorage();
      if (AsyncStorage && typeof AsyncStorage.getItem === 'function') {
        const chunkMeta = await AsyncStorage.getItem(`${key}__meta_chunks`);
        if (chunkMeta) {
          const numChunks = parseInt(chunkMeta, 10);
          if (!Number.isNaN(numChunks) && numChunks > 0) {
            const chunkKeys = Array.from({ length: numChunks }, (_, i) => `${key}__chunk_${i}`);
            const chunks = await AsyncStorage.multiGet(chunkKeys);
            const fullVal = chunks.map((c: readonly [string, string | null]) => c[1] || '').join('');
            if (fullVal) {
              memoryStore.set(key, fullVal);
              return fullVal;
            }
          }
        }

        const val = await AsyncStorage.getItem(key);
        if (val !== null && val !== undefined) {
          memoryStore.set(key, val);
          return val;
        }
      }
    } catch {
      // Fallback to in-memory map
    }
    return memoryStore.get(key) ?? null;
  },

  setItem: async (key: string, value: string): Promise<void> => {
    memoryStore.set(key, value);
    try {
      const AsyncStorage = getAsyncStorage();
      if (AsyncStorage && typeof AsyncStorage.setItem === 'function') {
        if (typeof value === 'string' && value.length > CHUNK_SIZE) {
          const chunks: [string, string][] = [];
          let chunkIndex = 0;
          for (let i = 0; i < value.length; i += CHUNK_SIZE) {
            chunks.push([`${key}__chunk_${chunkIndex}`, value.substring(i, i + CHUNK_SIZE)]);
            chunkIndex++;
          }
          await AsyncStorage.multiSet(chunks);
          await AsyncStorage.setItem(`${key}__meta_chunks`, String(chunks.length));
          await AsyncStorage.removeItem(key).catch(() => {});
        } else {
          const oldMeta = await AsyncStorage.getItem(`${key}__meta_chunks`).catch(() => null);
          if (oldMeta) {
            const numChunks = parseInt(oldMeta, 10);
            if (!Number.isNaN(numChunks) && numChunks > 0) {
              const chunkKeys = Array.from({ length: numChunks }, (_, i) => `${key}__chunk_${i}`);
              await AsyncStorage.multiRemove(chunkKeys).catch(() => {});
              await AsyncStorage.removeItem(`${key}__meta_chunks`).catch(() => {});
            }
          }
          await AsyncStorage.setItem(key, value);
        }
      }
    } catch {
      // In-memory store retains value
    }
  },

  removeItem: async (key: string): Promise<void> => {
    memoryStore.delete(key);
    try {
      const AsyncStorage = getAsyncStorage();
      if (AsyncStorage) {
        const oldMeta = await AsyncStorage.getItem(`${key}__meta_chunks`).catch(() => null);
        if (oldMeta) {
          const numChunks = parseInt(oldMeta, 10);
          if (!Number.isNaN(numChunks) && numChunks > 0) {
            const chunkKeys = Array.from({ length: numChunks }, (_, i) => `${key}__chunk_${i}`);
            await AsyncStorage.multiRemove(chunkKeys).catch(() => {});
            await AsyncStorage.removeItem(`${key}__meta_chunks`).catch(() => {});
          }
        }
        if (typeof AsyncStorage.removeItem === 'function') {
          await AsyncStorage.removeItem(key);
        }
      }
    } catch {
      // Ignore cleanup failures
    }
  },

  clear: async (): Promise<void> => {
    memoryStore.clear();
    try {
      const AsyncStorage = getAsyncStorage();
      if (AsyncStorage && typeof AsyncStorage.clear === 'function') {
        await AsyncStorage.clear();
      }
    } catch {
      // Ignore
    }
  },

  getJson: async <T>(key: string): Promise<T | null> => {
    const raw = await safeStorage.getItem(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  },

  setJson: async <T>(key: string, value: T): Promise<void> => {
    await safeStorage.setItem(key, JSON.stringify(value));
  },
};

export default safeStorage;
