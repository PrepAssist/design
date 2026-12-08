import { Platform } from 'react-native';
import { hasNativeModule } from './nativeAvailability';

type RNFSModule = typeof import('react-native-fs');

let cachedFs: RNFSModule | null | undefined;

function getNativeFs(): RNFSModule | null {
  if (cachedFs !== undefined) return cachedFs;
  if (Platform.OS === 'web' || !hasNativeModule('RNFSManager')) {
    cachedFs = null;
    return null;
  }
  try {
    cachedFs = require('react-native-fs') as RNFSModule;
  } catch {
    cachedFs = null;
  }
  return cachedFs;
}

export const safeFs = {
  isAvailable(): boolean {
    return getNativeFs() !== null;
  },
  get CachesDirectoryPath(): string {
    return getNativeFs()?.CachesDirectoryPath || '';
  },
  get DocumentDirectoryPath(): string {
    return getNativeFs()?.DocumentDirectoryPath || '';
  },
  async exists(filepath: string): Promise<boolean> {
    const fs = getNativeFs();
    if (!fs) return false;
    return fs.exists(filepath);
  },
  async mkdir(filepath: string): Promise<void> {
    const fs = getNativeFs();
    if (!fs) return;
    await fs.mkdir(filepath);
  },
  async readFile(filepath: string, encoding: 'utf8' | 'base64' = 'utf8'): Promise<string> {
    const fs = getNativeFs();
    if (!fs) throw new Error('File system native module unavailable.');
    return fs.readFile(filepath, encoding);
  },
  async writeFile(filepath: string, contents: string, encoding: 'utf8' | 'base64' = 'utf8'): Promise<void> {
    const fs = getNativeFs();
    if (!fs) throw new Error('File system native module unavailable.');
    await fs.writeFile(filepath, contents, encoding);
  },
  async copyFile(filepath: string, destPath: string): Promise<void> {
    const fs = getNativeFs();
    if (!fs) throw new Error('File system native module unavailable.');
    await fs.copyFile(filepath, destPath);
  },
  async unlink(filepath: string): Promise<void> {
    const fs = getNativeFs();
    if (!fs) return;
    await fs.unlink(filepath);
  },
};
