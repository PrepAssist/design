import { Platform } from 'react-native';
import { safeFs as RNFS } from './safeFs';

type RNFSModule = typeof import('react-native-fs');

export interface CacheEntry<T> {
  data: T;
  timestamp: number;
  expiresAt?: number;
}

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;
const memoryCache = new Map<string, CacheEntry<unknown>>();
let cacheDirEnsured = false;

function getCacheDir(): string | null {
  if (Platform.OS === 'web' || !RNFS.CachesDirectoryPath) return null;
  return `${RNFS.CachesDirectoryPath}/app_cache`;
}

function sanitizeKey(key: string): string {
  return key.replace(/[^a-zA-Z0-9_-]/g, '_');
}

async function ensureCacheDir(dir: string): Promise<void> {
  if (cacheDirEnsured) return;
  try {
    const exists = await RNFS.exists(dir);
    if (!exists) {
      await RNFS.mkdir(dir);
    }
    cacheDirEnsured = true;
  } catch {
    // Fallback to memory cache if filesystem unavailable
  }
}

export const cacheManager = {
  async get<T>(key: string): Promise<T | null> {
    try {
      const mem = memoryCache.get(key);
      if (mem) {
        if (mem.expiresAt && Date.now() > mem.expiresAt) {
          memoryCache.delete(key);
          return null;
        }
        return mem.data as T;
      }

      const cacheDir = getCacheDir();
      if (!cacheDir) return null;

      const filePath = `${cacheDir}/${sanitizeKey(key)}.json`;
      const fileExists = await RNFS.exists(filePath);
      if (!fileExists) return null;

      const raw = await RNFS.readFile(filePath, 'utf8');
      if (!raw) return null;

      const entry = JSON.parse(raw) as CacheEntry<T>;
      if (entry.expiresAt && Date.now() > entry.expiresAt) {
        await RNFS.unlink(filePath).catch(() => {});
        return null;
      }

      memoryCache.set(key, entry);
      return entry.data;
    } catch {
      return null;
    }
  },

  async set<T>(key: string, data: T, ttlMs: number = DEFAULT_TTL_MS): Promise<void> {
    try {
      const entry: CacheEntry<T> = {
        data,
        timestamp: Date.now(),
        expiresAt: ttlMs > 0 ? Date.now() + ttlMs : undefined,
      };
      memoryCache.set(key, entry);

      const cacheDir = getCacheDir();
      if (!cacheDir) return;

      await ensureCacheDir(cacheDir);
      const filePath = `${cacheDir}/${sanitizeKey(key)}.json`;
      await RNFS.writeFile(filePath, JSON.stringify(entry), 'utf8');
    } catch {
      // Non-fatal; memory cache remains warm
    }
  },

  async remove(key: string): Promise<void> {
    memoryCache.delete(key);
    try {
      const cacheDir = getCacheDir();
      if (!cacheDir) return;
      const filePath = `${cacheDir}/${sanitizeKey(key)}.json`;
      if (await RNFS.exists(filePath)) {
        await RNFS.unlink(filePath);
      }
    } catch {
      // Ignore
    }
  },

  async clearAll(): Promise<void> {
    memoryCache.clear();
    try {
      const cacheDir = getCacheDir();
      if (!cacheDir) return;
      if (await RNFS.exists(cacheDir)) {
        await RNFS.unlink(cacheDir);
        cacheDirEnsured = false;
      }
    } catch {
      // Ignore
    }
  },
};

/** Computes total on-disk size (bytes) of the offline app cache directory using guarded RNFS access. */
export async function getCacheSizeBytes(): Promise<number> {
  try {
    if (Platform.OS === 'web' || !RNFS.isAvailable()) return 0;
    const cacheDir = getCacheDir();
    if (!cacheDir) return 0;
    const exists = await RNFS.exists(cacheDir);
    if (!exists) return 0;
    const nativeFs = require('react-native-fs') as Partial<RNFSModule>;
    if (typeof nativeFs.readDir !== 'function') return 0;
    const entries = await nativeFs.readDir(cacheDir);
    let total = 0;
    for (const entry of entries) {
      if (typeof entry.size === 'number' && Number.isFinite(entry.size)) {
        total += entry.size;
      } else if (typeof entry.size === 'string') {
        const parsed = Number(entry.size);
        if (Number.isFinite(parsed)) total += parsed;
      } else if (typeof nativeFs.stat === 'function' && entry.path) {
        const st = await nativeFs.stat(entry.path).catch(() => null);
        const s = st ? Number(st.size) : 0;
        if (Number.isFinite(s)) total += s;
      }
    }
    return total;
  } catch {
    return 0;
  }
}
