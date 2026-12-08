import { Platform } from 'react-native';
import { PDFDocument } from 'pdf-lib';
import { safeReadFileBase64, prepareFileForUpload } from './api';
import { hasNativeModule } from './nativeAvailability';
import { safeFs as RNFS } from './safeFs';

type DocumentPickerSdk = typeof import('@react-native-documents/picker');
type ImagePickerSdk = typeof import('react-native-image-picker');

function getDocumentPickerSdk(): DocumentPickerSdk {
  if (!hasNativeModule('RNDocumentPicker')) {
    throw new Error('Document picker is unavailable until the native app binary is rebuilt.');
  }
  try {
    return require('@react-native-documents/picker') as DocumentPickerSdk;
  } catch {
    throw new Error('Document picker is unavailable until the native app binary is rebuilt.');
  }
}

function getImagePickerSdk(): ImagePickerSdk {
  if (!hasNativeModule('ImagePicker')) {
    throw new Error('Image picker is unavailable until the native app binary is rebuilt.');
  }
  try {
    return require('react-native-image-picker') as ImagePickerSdk;
  } catch {
    throw new Error('Image picker is unavailable until the native app binary is rebuilt.');
  }
}

export interface PickedFileResult {
  uri: string;
  name: string;
  mimeType: string;
  size: number;
  base64?: string;
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let output = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = bytes[i] * 65536 + bytes[i + 1] * 256 + bytes[i + 2];
    output +=
      chars[Math.floor(n / 262144) % 64] +
      chars[Math.floor(n / 4096) % 64] +
      chars[Math.floor(n / 64) % 64] +
      chars[n % 64];
  }
  if (i < bytes.length) {
    const rem = bytes.length - i;
    const b1 = bytes[i];
    const b2 = rem > 1 ? bytes[i + 1] : 0;
    const n = b1 * 65536 + b2 * 256;
    output += chars[Math.floor(n / 262144) % 64] + chars[Math.floor(n / 4096) % 64];
    output += rem > 1 ? chars[Math.floor(n / 64) % 64] + '=' : '==';
  }
  return output;
}

function base64ToUint8(base64: string): Uint8Array {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = base64.replace(/[^A-Za-z0-9+/=]/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const c1 = chars.indexOf(clean[i]);
    const c2 = chars.indexOf(clean[i + 1]);
    const c3 = clean[i + 2] === '=' ? -1 : chars.indexOf(clean[i + 2]);
    const c4 = clean[i + 3] === '=' ? -1 : chars.indexOf(clean[i + 3]);
    if (c1 < 0 || c2 < 0) continue;
    bytes.push(c1 * 4 + Math.floor(c2 / 16));
    if (c3 >= 0) bytes.push((c2 % 16) * 16 + Math.floor(c3 / 4));
    if (c4 >= 0 && c3 >= 0) bytes.push((c3 % 4) * 64 + c4);
  }
  return new Uint8Array(bytes);
}

export async function pickDocumentFile(
  mode: 'pdf' | 'docsAndPdfs' | 'all' = 'docsAndPdfs',
): Promise<PickedFileResult | null> {
  const { pick, types, errorCodes, isErrorWithCode, keepLocalCopy } = getDocumentPickerSdk();
  try {
    const docTypes =
      mode === 'pdf'
        ? [types.pdf]
        : mode === 'all'
          ? [types.pdf, types.docx, types.doc, types.plainText, types.images]
          : [types.pdf, types.docx, types.doc, types.plainText];

    const [res] = await pick({
      type: docTypes,
      allowMultiSelection: false,
    });
    if (!res?.uri) return null;

    let resolvedUri = res.uri;
    const fileName = res.name || 'document.pdf';
    if (Platform.OS === 'android' || resolvedUri.startsWith('content://')) {
      try {
        const [copyRes] = await keepLocalCopy({
          files: [{ uri: resolvedUri, fileName }],
          destination: 'cachesDirectory',
        });
        if (copyRes.status === 'success' && copyRes.localUri) {
          resolvedUri = copyRes.localUri;
        }
      } catch {
        resolvedUri = await prepareFileForUpload(resolvedUri, fileName);
      }
    }

    return {
      uri: resolvedUri,
      name: fileName,
      mimeType: res.type || (fileName.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream'),
      size: typeof res.size === 'number' ? res.size : 0,
    };
  } catch (err: unknown) {
    if (isErrorWithCode(err) && err.code === errorCodes.OPERATION_CANCELED) {
      return null;
    }
    throw err;
  }
}

export async function pickImageFile(
  source: 'camera' | 'gallery' = 'gallery',
  options?: { maxCount?: number; includeBase64?: boolean },
): Promise<PickedFileResult[]> {
  const { launchCamera, launchImageLibrary } = getImagePickerSdk();
  const maxCount = options?.maxCount ?? 1;
  const includeBase64 = options?.includeBase64 ?? true;
  const pickerFn = source === 'camera' ? launchCamera : launchImageLibrary;

  const result = await pickerFn({
    mediaType: 'photo',
    selectionLimit: source === 'camera' ? 1 : maxCount,
    includeBase64,
    quality: 0.8,
    presentationStyle: 'fullScreen',
  });

  if (result.didCancel) {
    return [];
  }

  if (result.errorCode) {
    if (result.errorCode === 'permission') {
      throw new Error(
        Platform.OS === 'ios'
          ? 'Please allow Camera and Photo Library access in iOS Settings to continue.'
          : 'Please allow Camera and Photos permission in Settings to continue.',
      );
    }
    if (result.errorCode === 'camera_unavailable') {
      throw new Error('Camera is unavailable on this device. Please choose a photo from your library.');
    }
    throw new Error(result.errorMessage || 'Could not access the camera or photo library.');
  }

  if (!result.assets || result.assets.length === 0) {
    return [];
  }

  return result.assets
    .filter(a => Boolean(a.uri || a.base64))
    .map((asset, idx) => ({
      uri: asset.uri || '',
      name: asset.fileName || `scan_${Date.now()}_${idx + 1}.jpg`,
      mimeType: asset.type || 'image/jpeg',
      size: asset.fileSize || 0,
      base64: asset.base64,
    }));
}

export function formatFileSizeLabel(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function parsePageRangeSpec(rangeSpec: string, totalPages: number): number[] {
  const trimmed = rangeSpec.trim();
  if (!trimmed) return Array.from({ length: totalPages }, (_, i) => i);
  const selected = new Set<number>();
  for (const part of trimmed.split(',')) {
    const piece = part.trim();
    if (!piece) continue;
    const rangeMatch = piece.match(/^(\d+)\s*-\s*(\d+)$/);
    if (rangeMatch) {
      const start = Math.max(1, parseInt(rangeMatch[1], 10));
      const end = Math.min(totalPages, parseInt(rangeMatch[2], 10));
      for (let p = start; p <= end; p++) selected.add(p - 1);
    } else {
      const single = parseInt(piece, 10);
      if (!Number.isNaN(single) && single >= 1 && single <= totalPages) {
        selected.add(single - 1);
      }
    }
  }
  return Array.from(selected).sort((a, b) => a - b);
}

/**
 * Inspects a PDF page count and optionally extracts a clean sub-PDF if `rangeSpec` is given
 * or enforces page caps. Keeps all operations in pure JS via `pdf-lib`.
 */
export async function slicePdfPages(
  fileUri: string,
  rangeSpec?: string,
): Promise<{ uri: string; pageCount: number; sliced: boolean; sizeBytes: number }> {
  const b64 = await safeReadFileBase64(fileUri);
  if (!b64) {
    return { uri: fileUri, pageCount: 1, sliced: false, sizeBytes: 0 };
  }
  const srcBytes = base64ToUint8(b64);
  const srcDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
  const totalPages = srcDoc.getPageCount();
  const indices = rangeSpec ? parsePageRangeSpec(rangeSpec, totalPages) : [];

  if (indices.length === 0 || indices.length === totalPages) {
    return { uri: fileUri, pageCount: totalPages, sliced: false, sizeBytes: srcBytes.byteLength };
  }

  const outDoc = await PDFDocument.create();
  const copied = await outDoc.copyPages(srcDoc, indices);
  for (const page of copied) outDoc.addPage(page);
  const outBytes = await outDoc.save();
  const outB64 = uint8ToBase64(outBytes);
  const outPath = `${RNFS.CachesDirectoryPath}/sliced_${Date.now()}.pdf`;
  await RNFS.writeFile(outPath, outB64, 'base64');

  return {
    uri: `file://${outPath}`,
    pageCount: indices.length,
    sliced: true,
    sizeBytes: outBytes.byteLength,
  };
}
