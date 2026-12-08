import { NativeModules, TurboModuleRegistry } from 'react-native';

/**
 * Checks whether a native module or TurboModule is compiled into the current runtime binary
 * without calling `TurboModuleRegistry.getEnforcing`, preventing startup crashes on older binaries.
 */
export function hasNativeModule(...names: string[]): boolean {
  if (typeof process !== 'undefined' && Boolean(process.env?.JEST_WORKER_ID)) {
    return true;
  }
  const reg = TurboModuleRegistry as { get?: (name: string) => unknown } | undefined;
  const legacy = NativeModules as Record<string, unknown> | undefined;
  return names.some(name => Boolean(reg?.get?.(name) || legacy?.[name]));
}
