import { Linking, NativeEventEmitter, NativeModules, Platform, Share } from 'react-native';
import { closeSheet, openSheet, pushRaw } from '../navigation/nav';
import type { SheetKey } from '../navigation/routes';
import { getS } from '../store';
import { isDemoHarnessMode, isLiveSession } from './session';

export interface SharedFile {
  uri: string;
  name: string;
  mimeType: string;
  size: number;
}

export interface SharePayload {
  type: 'link' | 'image' | 'document' | 'text';
  url?: string;
  text?: string;
  subject?: string;
  files?: SharedFile[];
}

export interface PendingShareDestination {
  routeName: string;
  arg?: string;
  params: Record<string, unknown>;
  onNavigate?: () => void;
}

const SHARE_COOLDOWN_MS = 1500;
const DUPLICATE_FINGERPRINT_WINDOW_MS = 2000;

const nativeShareModule = NativeModules.ShareIntentModule as
  | {
      getInitialShareIntent?: () => Promise<SharePayload | null>;
      clearShareIntent?: () => void;
      savePdfToDownloads?: (base64: string, fileName: string) => Promise<{ path?: string; uri?: string } | null>;
      openPdf?: (filePath: string, title?: string) => Promise<void>;
    }
  | undefined;

const eventEmitter = nativeShareModule ? new NativeEventEmitter(nativeShareModule as never) : null;
const handledInitialUrls = new Set<string>();
const handledFingerprintTimestamps = new Map<string, number>();

let pendingSharePayload: SharePayload | null = null;
let pendingShareDestination: PendingShareDestination | null = null;
let lastDispatchTimestamp = 0;
let profileCheckResolved = true;

export function getSharePayloadFingerprint(p: SharePayload): string {
  const fileName = p.files?.[0]?.name || '';
  const fileSize = p.files?.[0]?.size || 0;
  // Do NOT use URI — iOS copies shared files to a new timestamped temp path each call.
  return `${p.type}|${p.url || ''}|${fileName}|${fileSize}|${p.text?.slice(0, 80) || ''}`;
}

export function isWithinShareCooldown(): boolean {
  return lastDispatchTimestamp > 0 && Date.now() - lastDispatchTimestamp < SHARE_COOLDOWN_MS;
}

export function markShareDispatched(keepPendingPayload = false): void {
  lastDispatchTimestamp = Date.now();
  handledFingerprintTimestamps.clear();
  if (!keepPendingPayload) {
    pendingSharePayload = null;
  }
  clearShareIntent();
}

export function dismissShareIntent(): void {
  lastDispatchTimestamp = Date.now();
  handledFingerprintTimestamps.clear();
  pendingSharePayload = null;
  clearShareIntent();
}

export function isProfileCheckResolved(): boolean {
  return profileCheckResolved;
}

export function setProfileCheckResolved(resolved: boolean): void {
  profileCheckResolved = resolved;
  if (resolved) {
    resumeDeferredShare();
  }
}

export function resetShareIntentState(): void {
  pendingSharePayload = null;
  pendingShareDestination = null;
  lastDispatchTimestamp = 0;
  profileCheckResolved = true;
  handledInitialUrls.clear();
  handledFingerprintTimestamps.clear();
}

export function parseShareUrlToPayload(rawUrl: string): SharePayload | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const trimmed = rawUrl.trim();
    if (trimmed.startsWith('prepassist://share')) {
      const queryString = trimmed.includes('?') ? trimmed.split('?')[1] : '';
      const params = new URLSearchParams(queryString);
      let url = params.get('url') || undefined;
      const text = params.get('text') || undefined;
      let fileUri = params.get('fileUri');
      let fileName = params.get('fileName') || 'Shared File';
      const mimeType = params.get('mimeType') || 'application/octet-stream';
      const size = Number(params.get('size')) || 0;

      if (url) {
        url = url.trim().replace(/[.,;:!)]+$/, '');
        if (url.startsWith('www.')) url = `https://${url}`;
      }

      if (url && (url.startsWith('file://') || url.startsWith('content://'))) {
        fileUri = url;
        url = undefined;
        if (fileName === 'Shared File') {
          let decoded = fileUri;
          try {
            decoded = decodeURIComponent(fileUri);
          } catch {
            decoded = fileUri;
          }
          fileName = decoded.split('?')[0].split('/').pop() || 'Shared File';
        }
      }

      if (fileUri && (fileUri.startsWith('http://') || fileUri.startsWith('https://') || fileUri.startsWith('www.'))) {
        url = fileUri.startsWith('www.') ? `https://${fileUri}` : fileUri;
        fileUri = null;
      }

      if (fileUri) {
        const ext = (fileName.split('.').pop() || '').toLowerCase();
        const isImg = mimeType.startsWith('image/') || ['jpg', 'jpeg', 'png', 'heic', 'heif', 'webp', 'bmp'].includes(ext);
        const resolvedMime = isImg
          ? mimeType.startsWith('image/')
            ? mimeType
            : `image/${ext === 'jpg' ? 'jpeg' : ext}`
          : ext === 'pdf'
            ? 'application/pdf'
            : mimeType;
        return {
          type: isImg ? 'image' : 'document',
          files: [{ uri: fileUri, name: fileName, mimeType: resolvedMime, size }],
        };
      }

      if (url && (url.startsWith('http://') || url.startsWith('https://'))) {
        return { type: 'link', url, text: text || url };
      }

      if (text) {
        const urlMatch = text.match(/https?:\/\/[^\s]+|www\.[^\s]+/i);
        if (urlMatch) {
          let matchedUrl = urlMatch[0].replace(/[.,;:!)]+$/, '');
          if (matchedUrl.startsWith('www.')) matchedUrl = `https://${matchedUrl}`;
          return { type: 'link', url: matchedUrl, text };
        }
        return { type: 'text', text };
      }
    }

    if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('www.')) {
      const cleanUrl = (trimmed.startsWith('www.') ? `https://${trimmed}` : trimmed).replace(/[.,;:!)]+$/, '');
      return { type: 'link', url: cleanUrl, text: cleanUrl };
    }

    if (trimmed.startsWith('file://') || trimmed.startsWith('content://')) {
      let decoded = trimmed;
      try {
        decoded = decodeURIComponent(trimmed);
      } catch {
        decoded = trimmed;
      }
      const cleanPath = decoded.split('?')[0];
      const name = cleanPath.split('/').pop() || 'Shared File';
      const ext = (name.split('.').pop() || '').toLowerCase();
      const isImg = ['jpg', 'jpeg', 'png', 'heic', 'heif', 'webp', 'bmp'].includes(ext);
      const mimeType = isImg
        ? `image/${ext === 'jpg' ? 'jpeg' : ext}`
        : ext === 'pdf'
          ? 'application/pdf'
          : ext === 'docx'
            ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
            : 'application/octet-stream';
      return {
        type: isImg ? 'image' : 'document',
        files: [{ uri: trimmed, name, mimeType, size: 0 }],
      };
    }
  } catch {
    return null;
  }
  return null;
}

export async function getInitialShareIntent(): Promise<SharePayload | null> {
  if (isWithinShareCooldown()) return null;
  if (nativeShareModule?.getInitialShareIntent) {
    try {
      const payload = await nativeShareModule.getInitialShareIntent();
      if (payload) return payload;
    } catch {
      // Ignore native share read failure
    }
  }
  if (Platform.OS === 'ios') {
    try {
      const initialUrl = await Linking.getInitialURL();
      if (initialUrl && initialUrl.includes('share') && !handledInitialUrls.has(initialUrl)) {
        handledInitialUrls.add(initialUrl);
        return parseShareUrlToPayload(initialUrl);
      }
    } catch {
      // Ignore
    }
  }
  return null;
}

export function clearShareIntent(): void {
  nativeShareModule?.clearShareIntent?.();
}

export function subscribeToShareIntent(callback: (payload: SharePayload) => void): () => void {
  const subs: Array<{ remove: () => void }> = [];
  let lastHash = '';
  let lastTs = 0;

  const emitOnce = (p: SharePayload) => {
    const fileUri = p.files?.[0]?.uri || '';
    const hash = `${p.type}_${p.url || ''}_${fileUri}_${p.text || ''}`;
    const now = Date.now();
    if (hash === lastHash && now - lastTs < 500) return;
    lastHash = hash;
    lastTs = now;
    callback(p);
  };

  if (eventEmitter) {
    subs.push(
      eventEmitter.addListener('onShareIntentReceived', (payload: unknown) => {
        if (payload && typeof payload === 'object') emitOnce(payload as SharePayload);
      }),
    );
  }

  if (Platform.OS === 'ios') {
    subs.push(
      Linking.addEventListener('url', event => {
        if (event.url && event.url.includes('share')) {
          handledInitialUrls.add(event.url);
          const parsed = parseShareUrlToPayload(event.url);
          if (parsed) emitOnce(parsed);
        }
      }),
    );
  }

  return () => {
    subs.forEach(s => s.remove());
  };
}

export function setPendingSharePayload(p: SharePayload | null): void {
  pendingSharePayload = p;
}

export function getPendingSharePayload(): SharePayload | null {
  return pendingSharePayload;
}

export function clearPendingSharePayload(): void {
  pendingSharePayload = null;
  clearShareIntent();
}

export function setPendingShareDestination(dest: PendingShareDestination | null): void {
  pendingShareDestination = dest;
}

export function getPendingShareDestination(): PendingShareDestination | null {
  return pendingShareDestination;
}

export function clearPendingShareDestination(): void {
  pendingShareDestination = null;
}

export function handleIncomingSharePayload(payload: SharePayload | null): void {
  if (!payload) return;
  const hasContent = Boolean(payload.url || payload.text || (payload.files && payload.files.length > 0));
  if (!hasContent) return;

  const fingerprint = getSharePayloadFingerprint(payload);
  const now = Date.now();
  const prevHandledAt = handledFingerprintTimestamps.get(fingerprint);
  if (prevHandledAt !== undefined && now - prevHandledAt < DUPLICATE_FINGERPRINT_WINDOW_MS) {
    clearShareIntent();
    return;
  }

  const s = getS();
  const live = isLiveSession() && !isDemoHarnessMode();
  const profileIncomplete = Boolean((s.me as { profileIncomplete?: boolean }).profileIncomplete);

  // Defer across pre-login or unresolved/incomplete profile check without losing the payload.
  if (live && (!profileCheckResolved || profileIncomplete)) {
    pendingSharePayload = payload;
    clearShareIntent();
    return;
  }

  if (s.stage !== 'app') {
    pendingSharePayload = payload;
    clearShareIntent();
    return;
  }

  handledFingerprintTimestamps.set(fingerprint, now);
  clearShareIntent();
  pendingSharePayload = payload;
  openSheet('shareIntent' as SheetKey, { tall: true });
}

export function resumeDeferredShare(): boolean {
  const s = getS();
  const live = isLiveSession() && !isDemoHarnessMode();
  const profileIncomplete = Boolean((s.me as { profileIncomplete?: boolean }).profileIncomplete);
  if (live && (!profileCheckResolved || profileIncomplete)) {
    return false;
  }
  if (s.stage !== 'app') {
    return false;
  }

  if (pendingShareDestination) {
    const dest = pendingShareDestination;
    pendingShareDestination = null;
    pendingSharePayload = null;
    lastDispatchTimestamp = Date.now();
    clearShareIntent();
    closeSheet();
    if (typeof dest.onNavigate === 'function') {
      dest.onNavigate();
    } else if (dest.routeName) {
      pushRaw(dest.routeName, dest.arg);
    }
    return true;
  }

  if (pendingSharePayload) {
    const payload = pendingSharePayload;
    handleIncomingSharePayload(payload);
    return true;
  }

  return false;
}

export async function checkForegroundShareIntent(): Promise<void> {
  if (isWithinShareCooldown()) return;
  const pending = getPendingSharePayload();
  if (pending) {
    handleIncomingSharePayload(pending);
    return;
  }
  const init = await getInitialShareIntent();
  if (init) {
    handleIncomingSharePayload(init);
  }
}

export async function savePdfToDownloadsNative(base64: string, fileName: string): Promise<string | null> {
  if (Platform.OS === 'android' && nativeShareModule?.savePdfToDownloads) {
    const res = await nativeShareModule.savePdfToDownloads(base64, fileName).catch(() => null);
    return res?.path || res?.uri || null;
  }
  return null;
}

export async function openPdfNative(filePath: string, title?: string): Promise<void> {
  if (nativeShareModule?.openPdf) {
    await nativeShareModule.openPdf(filePath, title);
    return;
  }
  const uri = filePath.startsWith('file://') || filePath.startsWith('content://') ? filePath : `file://${filePath}`;
  if (Platform.OS === 'ios') {
    await Share.share({ url: uri, title: title || 'Share PDF' });
    return;
  }
  await Linking.openURL(uri);
}
