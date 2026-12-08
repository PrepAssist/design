// Upload to Cloud and Cloud Data Vault handlers (PrepAssist.html L8180-L8190, A.upload / A.uploaded L7039,
// window.upTagAdd L8110). DOM refreshes (refreshTop) are re-renders from the store.
import type { HandlerMap } from '../../../actions/types';
import { closeSheet, openSheet, push, toast } from '../../../navigation/nav';
import { getLiveCloudNotesMap } from '../../../services/bootstrap';
import {
  deleteCloudNote,
  formatBytes,
  getCloudNoteWeight,
  saveCloudNote,
  uploadNoteStorage,
  type CloudNote,
} from '../../../services/cloud_notes';
import { calculateStorageLimit } from '../../../services/credits';
import { formatNoteTitle } from '../../../services/normalize-content';
import { formatFileSizeLabel, pickDocumentFile, pickImageFile, type PickedFileResult } from '../../../services/pickers';
import { startContinuousProgress, subscribeExtractionJob, type ContinuousProgressHandle } from '../../../services/progress';
import { getCurrentUid, isDemoHarnessMode, isLiveSession, toFriendlyError } from '../../../services/session';
import { clearPendingSharePayload, getPendingSharePayload } from '../../../services/shareIntent';
import { executeUploadWorkflow, validateFileSelection, type UploadWorkflowState } from '../../../services/upload-workflow';
import { getS, setS } from '../../../store';
import type { LibrarySlice } from '../../../store/slices/library';

export type VaultUploadStage =
  | 'idle'
  | 'uploading'
  | 'extracting'
  | 'chunking'
  | 'indexing'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface VaultUploadStatus {
  stage: VaultUploadStage;
  stageLabel: string;
  progressMessage: string;
  pages: number;
  chunks: number;
  retryCount: number;
  error: string | null;
  diagnostic: string | null;
  documentId: string | null;
  jobId: string | null;
  canRetry: boolean;
  canCancel: boolean;
}

const INITIAL_VAULT_UPLOAD_STATUS: VaultUploadStatus = {
  stage: 'idle',
  stageLabel: 'Idle',
  progressMessage: '',
  pages: 0,
  chunks: 0,
  retryCount: 0,
  error: null,
  diagnostic: null,
  documentId: null,
  jobId: null,
  canRetry: false,
  canCancel: false,
};

const wait = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));
let stagedVaultFile: PickedFileResult | null = null;
let lastAttemptedFile: PickedFileResult | null = null;
let activeAbortController: AbortController | null = null;
let activeProgressHandle: ContinuousProgressHandle | null = null;
let activeJobUnsub: (() => void) | null = null;
let uploadStatus: VaultUploadStatus = { ...INITIAL_VAULT_UPLOAD_STATUS };
const uploadStatusListeners = new Set<() => void>();

type Up = LibrarySlice['up'];
const setUp = (p: Partial<Up> | ((u: Up) => Partial<Up>)): void =>
  setS(s => ({ up: { ...s.up, ...(typeof p === 'function' ? p(s.up) : p) } }));
const setVlt = (p: Partial<LibrarySlice['vlt']>): void => setS(s => ({ vlt: { ...s.vlt, ...p } }));

function notifyUploadStatus(): void {
  uploadStatusListeners.forEach(fn => {
    try {
      fn();
    } catch {
      // Ignore listener errors
    }
  });
}

function setUploadStatus(patch: Partial<VaultUploadStatus>): void {
  uploadStatus = { ...uploadStatus, ...patch };
  notifyUploadStatus();
}

export function getVaultUploadStatus(): VaultUploadStatus {
  return uploadStatus;
}

export function subscribeVaultUploadStatus(listener: () => void): () => void {
  uploadStatusListeners.add(listener);
  return () => {
    uploadStatusListeners.delete(listener);
  };
}

function formatDiagnostic(diag: unknown): string | null {
  if (diag == null) return null;
  if (typeof diag === 'string') return diag.trim() || null;
  try {
    return JSON.stringify(diag);
  } catch {
    return String(diag);
  }
}

function resolveKind(fileName: string, mimeType?: string, hint?: string): 'JPG' | 'PDF' {
  const ext = (fileName.split('.').pop() || '').toUpperCase();
  if (hint === 'img' || hint === 'cam' || mimeType?.startsWith('image/') || ['JPG', 'JPEG', 'PNG', 'WEBP', 'HEIC'].includes(ext)) {
    return 'JPG';
  }
  return 'PDF';
}

/** Exact live Vault storage used in bytes from `getCloudNoteWeight` over `getLiveCloudNotesMap()`. */
export function getLiveVaultUsedBytes(): number {
  const rawMap = getLiveCloudNotesMap();
  return Object.values(rawMap || {}).reduce((sum, n) => sum + getCloudNoteWeight(n), 0);
}

/** Live Vault storage quota in bytes respecting `me.storageLimitBytes` and `me.rawTier`. */
export function getLiveVaultStorageLimitBytes(me = getS().me): number {
  return calculateStorageLimit({
    tier: me.rawTier || me.plan,
    hasCloudNotes: me.vault,
    storageLimitBytes: me.storageLimitBytes,
  });
}

/** Validates file URI, size (<= 100MB), extension, and live storage quota strictly before upload/deduction. */
export function validateVaultUploadCandidate(file: { uri?: string; name: string; size: number }): {
  valid: boolean;
  quotaExceeded?: boolean;
  error?: string;
} {
  if (!file.uri || !file.uri.trim()) {
    return { valid: false, error: 'Invalid file location. Please select the file again.' };
  }
  const valid = validateFileSelection({ name: file.name, size: file.size });
  if (!valid.valid) {
    return { valid: false, error: valid.error || 'Unsupported file selected.' };
  }
  const me = getS().me;
  if (!me.isUnlimitedStorage) {
    const limitBytes = getLiveVaultStorageLimitBytes(me);
    const usedBytes = getLiveVaultUsedBytes();
    if (limitBytes <= 0 || usedBytes + Math.max(0, file.size) > limitBytes) {
      return {
        valid: false,
        quotaExceeded: true,
        error: 'Vault storage limit reached — unlock Cloud Vault to upload more',
      };
    }
  }
  return { valid: true };
}

function applyWorkflowStateToStatus(st: UploadWorkflowState): void {
  let stage: VaultUploadStage = 'uploading';
  let stageLabel = 'Uploading';

  if (st.stage === 'uploading') {
    stage = 'uploading';
    stageLabel = 'Uploading';
  } else if (st.stage === 'queued') {
    stage = 'extracting';
    stageLabel = 'Extracting';
  } else if (st.stage === 'running') {
    if ((st.progressPct ?? 0) >= 65) {
      stage = 'chunking';
      stageLabel = 'Chunking';
    } else {
      stage = 'extracting';
      stageLabel = 'Extracting';
    }
  } else if (st.stage === 'completed') {
    if (st.documentStatus === 'ready') {
      stage = 'completed';
      stageLabel = 'Ready';
    } else {
      stage = 'indexing';
      stageLabel = 'Indexing';
    }
  } else if (st.stage === 'failed') {
    stage = 'failed';
    stageLabel = 'Failed';
  }

  if (st.jobId && !activeJobUnsub) {
    activeJobUnsub = subscribeExtractionJob(st.jobId, jobSnap => {
      if (typeof jobSnap.progress === 'number' && jobSnap.progress > 0 && jobSnap.progress < 100) {
        activeProgressHandle?.pushExternal(jobSnap.progress);
      }
      if (jobSnap.status) {
        setUploadStatus({ progressMessage: jobSnap.status });
      }
    });
  }

  setUploadStatus({
    stage,
    stageLabel,
    progressMessage: st.progressMessage || uploadStatus.progressMessage,
    pages: st.pages || uploadStatus.pages,
    chunks: st.chunks || uploadStatus.chunks,
    retryCount: st.retryCount || uploadStatus.retryCount,
    error: st.error || null,
    diagnostic: formatDiagnostic(st.diagnostic) ?? uploadStatus.diagnostic,
    documentId: st.documentId || uploadStatus.documentId,
    jobId: st.jobId || uploadStatus.jobId,
    canRetry: st.stage === 'failed',
    canCancel: st.isProcessing || st.isPolling,
  });
}

function stagePickedFile(picked: PickedFileResult, kindHint?: string): void {
  stagedVaultFile = picked;
  lastAttemptedFile = picked;
  const kind = resolveKind(picked.name, picked.mimeType, kindHint);
  setUp({
    file: {
      n: picked.name,
      sz: formatFileSizeLabel(picked.size),
      k: kind,
    },
    prog: -1,
  });
  setUploadStatus({ ...INITIAL_VAULT_UPLOAD_STATUS });
}

/** Consumes any pending OS share-intent payload destined for Cloud Vault upload. */
export function consumeVaultShareIntent(): boolean {
  if (!isLiveSession() || isDemoHarnessMode()) return false;
  const payload = getPendingSharePayload();
  if (!payload?.files?.length) return false;
  const firstFile = payload.files.find(f => Boolean(f?.uri && f.uri.trim()));
  if (!firstFile) return false;

  const check = validateVaultUploadCandidate({
    uri: firstFile.uri,
    name: firstFile.name || 'shared_document.pdf',
    size: firstFile.size || 0,
  });
  if (!check.valid) {
    if (check.quotaExceeded) {
      toast(check.error || 'Vault storage limit reached — unlock Cloud Vault to upload more', 'lock');
      push('upgrade', 'topup');
    } else {
      toast(check.error || 'Unsupported shared file.', 'x');
    }
    return false;
  }

  clearPendingSharePayload();

  stagePickedFile({
    uri: firstFile.uri,
    name: firstFile.name || 'shared_document.pdf',
    mimeType: firstFile.mimeType || 'application/pdf',
    size: firstFile.size || 0,
  });
  return true;
}

/** Cancels an active Vault upload/indexing workflow cleanly without discarding the staged file. */
export function cancelUploadWorkflow(): void {
  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }
  if (activeProgressHandle) {
    activeProgressHandle.stop();
    activeProgressHandle = null;
  }
  if (activeJobUnsub) {
    activeJobUnsub();
    activeJobUnsub = null;
  }
  setUp({ prog: -1 });
  setUploadStatus({
    stage: 'cancelled',
    stageLabel: 'Cancelled',
    progressMessage: 'Upload cancelled by user.',
    canCancel: false,
    canRetry: Boolean(stagedVaultFile || lastAttemptedFile),
  });
}

export function resetUploadWorkflow(): void {
  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }
  if (activeProgressHandle) {
    activeProgressHandle.stop();
    activeProgressHandle = null;
  }
  if (activeJobUnsub) {
    activeJobUnsub();
    activeJobUnsub = null;
  }
  stagedVaultFile = null;
  lastAttemptedFile = null;
  setUp({ file: null, prog: -1 });
  setUploadStatus({ ...INITIAL_VAULT_UPLOAD_STATUS });
}

export async function retryUploadWorkflow(): Promise<void> {
  if (getS().up.prog >= 0) return;
  if (!stagedVaultFile && lastAttemptedFile) {
    stagePickedFile(lastAttemptedFile);
  }
  if (!stagedVaultFile) {
    toast('Select a document to retry upload.', 'x');
    return;
  }
  await vlHandlers.upGo(undefined);
}

/** Removes a Cloud Vault note from store, Firestore, Storage & backend API, toasting freed KB/MB. */
export async function deleteVaultCloudNote(
  matched: CloudNote | undefined,
  fallbackTarget?: { k: string; idx: number; title?: string },
): Promise<boolean> {
  const freedBytes = matched ? getCloudNoteWeight(matched) : 0;
  const targetTitle = formatNoteTitle(matched?.title || fallbackTarget?.title || '');

  setS(s => {
    const nextDocs = s.DOCS.filter((d, n) => {
      if (fallbackTarget?.k === 'doc' && Number.isFinite(fallbackTarget.idx) && n === fallbackTarget.idx) return false;
      if (targetTitle && d.t === targetTitle) return false;
      return true;
    });
    const nextNotes = s.NOTES.filter((note, n) => {
      if (fallbackTarget?.k !== 'doc' && Number.isFinite(fallbackTarget?.idx) && n === fallbackTarget?.idx) return false;
      if (matched?.id && note.id === matched.id) return false;
      return true;
    });
    const nextNt: Record<string, readonly LibrarySlice['NT'][string][number][]> = {};
    for (const [fk, list] of Object.entries(s.NT || {})) {
      nextNt[fk] = (list || []).filter(item => item.id !== matched?.id);
    }
    return { DOCS: nextDocs, NOTES: nextNotes, NT: nextNt };
  });

  closeSheet();

  if (isLiveSession() && !isDemoHarnessMode() && matched) {
    try {
      await deleteCloudNote(matched);
    } catch (err) {
      toast(toFriendlyError(err, 'Failed to delete document.'), 'x');
      return false;
    }
  }

  toast(freedBytes > 0 ? `Deleted · freed ${formatBytes(freedBytes, 1)}` : 'Deleted from your vault', 'trash');
  return true;
}

/** vaultMB (L7687) */
export const vaultMB = (docs: LibrarySlice['DOCS'] = getS().DOCS): number =>
  (docs || []).reduce((s, d) => {
    const raw = d?.m || '';
    const m = raw.match(/([\d.]+)\s*(GB|MB|KB|Bytes|B)\b/i);
    if (!m) return s + 1.5;
    const val = parseFloat(m[1]);
    if (!Number.isFinite(val)) return s + 1.5;
    const unit = m[2].toUpperCase();
    if (unit === 'GB') return s + val * 1024;
    if (unit === 'MB') return s + val;
    if (unit === 'KB') return s + val / 1024;
    return s + val / (1024 * 1024);
  }, 0);

/** window.upTagAdd (L8110) */
export function upTagAdd(v: string): void {
  const t = v.trim();
  if (!t) return;
  setUp(u => ({ tags: [...u.tags, t.startsWith('#') ? t : '#' + t] }));
}

const SORT_NEXT: Record<string, string> = { new: 'big', big: 'az', az: 'new' };
const SORT_TOAST: Record<string, string> = { new: 'newest first', big: 'largest first', az: 'name' };

export const vlHandlers: HandlerMap = {
  upload: () => openSheet('upload'),
  uploaded: () => {
    closeSheet();
    toast('Uploading… we’ll index it for X-Ray & Query', 'upload');
  },
  upPick: async k => {
    if (isDemoHarnessMode() || !isLiveSession()) {
      setUp({
        file:
          k === 'img'
            ? { n: 'Answer_scan_GS2_page1.jpg', sz: '2.4 MB', k: 'JPG' }
            : { n: 'Laxmikanth_Ch9_Parliament.pdf', sz: '3.8 MB', k: 'PDF' },
        prog: -1,
      });
      return;
    }
    const me = getS().me;
    if (!me.isUnlimitedStorage && getLiveVaultStorageLimitBytes(me) <= 0) {
      toast('Cloud Vault is locked on Free/Starter — unlock Cloud Vault or upgrade to Pro', 'lock');
      push('upgrade', 'topup');
      return;
    }
    try {
      let picked: PickedFileResult | null = null;
      if (k === 'cam' || k === 'img') {
        const imgs = await pickImageFile(k === 'cam' ? 'camera' : 'gallery', { includeBase64: false });
        picked = imgs[0] || null;
      } else {
        picked = await pickDocumentFile('all');
      }
      if (!picked) return;

      const check = validateVaultUploadCandidate({
        uri: picked.uri,
        name: picked.name,
        size: picked.size,
      });
      if (!check.valid) {
        if (check.quotaExceeded) {
          toast(check.error || 'Vault storage limit reached — unlock Cloud Vault to upload more', 'lock');
          push('upgrade', 'topup');
        } else {
          toast(check.error || 'Unsupported file selected.', 'x');
        }
        return;
      }

      stagePickedFile(picked, k);
    } catch (err) {
      toast(toFriendlyError(err, 'Could not pick file.'), 'x');
    }
  },
  upClear: () => {
    if (getS().up.prog >= 0) return;
    stagedVaultFile = null;
    lastAttemptedFile = null;
    setUp({ file: null, prog: -1 });
    setUploadStatus({ ...INITIAL_VAULT_UPLOAD_STATUS });
  },
  upFolder: f => setUp({ folder: f ?? '' }),
  upTagRm: i => setUp(u => ({ tags: u.tags.filter((_, k) => k !== Number(i)) })),
  upGo: async () => {
    if (getS().up.prog >= 0) return;
    const uid = getCurrentUid();
    if (isDemoHarnessMode() || !isLiveSession()) {
      for (let p = 0; p <= 100; p += 20) {
        setUp({ prog: p });
        await wait(260);
      }
      const U = getS().up;
      if (U.file) {
        const f = U.file;
        setS(s => ({
          DOCS: [{ t: f.n, m: `${f.k === 'JPG' ? 'Image' : 'PDF'} · ${f.sz} · ${U.folder} · just now`, k: f.k, c: 'var(--polity)' }, ...s.DOCS],
        }));
      }
      toast(`Uploaded to ${U.folder} · indexed for AI`, 'check');
      await wait(500);
      setUp({ file: null, prog: -1 });
      return;
    }

    if (!uid) {
      toast('Please sign in to upload to your Cloud Vault.', 'lock');
      return;
    }

    if (!stagedVaultFile) {
      consumeVaultShareIntent();
    }

    const file = stagedVaultFile;
    if (!file) {
      toast('Please select a file from your device to upload.', 'x');
      return;
    }

    const check = validateVaultUploadCandidate({
      uri: file.uri,
      name: file.name,
      size: file.size,
    });
    if (!check.valid) {
      if (check.quotaExceeded) {
        toast(check.error || 'Vault storage limit reached — unlock Cloud Vault to upload more', 'lock');
        push('upgrade', 'topup');
      } else {
        toast(check.error || 'Invalid file selected.', 'x');
      }
      return;
    }

    lastAttemptedFile = file;
    const U = getS().up;
    const abortController = new AbortController();
    activeAbortController = abortController;

    setUp({ prog: 5 });
    setUploadStatus({
      stage: 'uploading',
      stageLabel: 'Uploading',
      progressMessage: `Uploading ${file.name}…`,
      pages: 0,
      chunks: 0,
      retryCount: 0,
      error: null,
      diagnostic: null,
      documentId: null,
      jobId: null,
      canRetry: false,
      canCancel: true,
    });

    const progress = startContinuousProgress(pct => {
      setUp(u => {
        if (u.prog < 0) return {};
        const nextProg = Math.max(u.prog, pct);
        if (uploadStatus.stage === 'extracting' && nextProg >= 65) {
          setUploadStatus({ stage: 'chunking', stageLabel: 'Chunking' });
        }
        return { prog: nextProg };
      });
    });
    activeProgressHandle = progress;

    try {
      const [fileUrl, workflowState] = await Promise.all([
        uploadNoteStorage(file.uri, uid, file.name).catch(() => ''),
        executeUploadWorkflow({
          file: { uri: file.uri, name: file.name, type: file.mimeType, size: file.size },
          signal: abortController.signal,
          onStateChange: st => {
            if (abortController.signal.aborted) return;
            applyWorkflowStateToStatus(st);
            if (st.progressPct >= 0 && st.progressPct < 100) {
              progress.pushExternal(st.progressPct);
            }
          },
        }),
      ]);

      if (abortController.signal.aborted) {
        return;
      }

      if (workflowState.stage === 'failed') {
        const failErr = new Error(workflowState.error || 'Document processing failed.') as Error & {
          diagnostic?: unknown;
          retryCount?: number;
        };
        failErr.diagnostic = workflowState.diagnostic;
        failErr.retryCount = workflowState.retryCount;
        throw failErr;
      }

      setUploadStatus({
        stage: 'indexing',
        stageLabel: 'Indexing',
        progressMessage: 'Saving to Cloud Vault index…',
        pages: workflowState.pages || uploadStatus.pages,
        chunks: workflowState.chunks || uploadStatus.chunks,
      });

      const pagesCount = workflowState.pages || 1;
      const chunksCount = workflowState.chunks || 0;

      await saveCloudNote({
        id: workflowState.documentId || undefined,
        userId: uid,
        title: file.name,
        subject: U.folder || 'Polity',
        categoryType: 'core',
        type: 'file',
        content: `Indexed in Cloud Vault (${chunksCount} chunks, ${pagesCount} pages).`,
        fileUrl,
        fileSizeBytes: file.size,
        tags: U.tags.map(t => t.replace(/^#/, '')),
        isStaged: true,
        jobId: workflowState.jobId || undefined,
        isExtracting: false,
      });

      if (abortController.signal.aborted) {
        return;
      }

      progress.stop();
      activeProgressHandle = null;
      if (activeJobUnsub) {
        activeJobUnsub();
        activeJobUnsub = null;
      }

      const kind = U.file?.k || resolveKind(file.name, file.mimeType);
      const sz = U.file?.sz || formatFileSizeLabel(file.size);
      setS(s => ({
        DOCS: [
          { t: file.name, m: `${kind === 'JPG' ? 'Image' : 'PDF'} · ${sz} · ${U.folder} · just now`, k: kind, c: 'var(--polity)' },
          ...s.DOCS,
        ],
      }));
      stagedVaultFile = null;
      setUploadStatus({
        stage: 'completed',
        stageLabel: 'Ready',
        progressMessage: `Ready · ${pagesCount} page${pagesCount === 1 ? '' : 's'}, ${chunksCount} chunk${chunksCount === 1 ? '' : 's'} indexed.`,
        pages: pagesCount,
        chunks: chunksCount,
        canCancel: false,
        canRetry: false,
        error: null,
      });
      toast(`Uploaded to ${U.folder} · indexed for AI`, 'check');
      setUp({ prog: 100 });
      await wait(400);
      setUp({ file: null, prog: -1 });
    } catch (err) {
      progress.stop();
      activeProgressHandle = null;
      if (activeJobUnsub) {
        activeJobUnsub();
        activeJobUnsub = null;
      }
      if (abortController.signal.aborted) {
        return;
      }
      const errObj = err as { diagnostic?: unknown; retryCount?: number };
      const friendly = toFriendlyError(err, 'Upload failed. Please try again.');
      setUp({ prog: -1 });
      setUploadStatus({
        stage: 'failed',
        stageLabel: 'Failed',
        progressMessage: friendly,
        error: friendly,
        diagnostic: formatDiagnostic(errObj?.diagnostic) ?? uploadStatus.diagnostic,
        retryCount: typeof errObj?.retryCount === 'number' ? errObj.retryCount : uploadStatus.retryCount,
        canRetry: true,
        canCancel: false,
      });
      toast(friendly, 'x');
    } finally {
      progress.stop();
      if (activeProgressHandle === progress) activeProgressHandle = null;
      if (activeAbortController === abortController) activeAbortController = null;
      if (activeJobUnsub) {
        activeJobUnsub();
        activeJobUnsub = null;
      }
    }
  },
  vlTab: t => setVlt({ tab: t ?? 'all' }),
  vlSort: () => {
    const next = SORT_NEXT[getS().vlt.sort];
    setVlt({ sort: next });
    toast('Sorted by ' + SORT_TOAST[next], 'sort');
  },
  vlWarn: () => setVlt({ warn: false }),
  vlDel: x => openSheet('cloudDelete', { arg: x }),
  vlDelGo: async x => {
    const [k, i] = (x ?? '').split(':');
    const idx = Number(i);
    const isNumericIdx = i !== undefined && i !== '' && !Number.isNaN(idx);
    const targetDoc = k === 'doc' && isNumericIdx ? getS().DOCS[idx] : undefined;
    const targetNote = k !== 'doc' && isNumericIdx ? getS().NOTES[idx] : undefined;

    if (isLiveSession() && !isDemoHarnessMode()) {
      const rawMap = getLiveCloudNotesMap();
      const targetTitle = targetDoc?.t || targetNote?.t || '';
      const matched =
        (!isNumericIdx && i ? rawMap[i] : undefined) ||
        Object.values(rawMap).find(
          rn => rn.id === targetNote?.id || formatNoteTitle(rn.title) === targetTitle || rn.title === targetTitle,
        );
      await deleteVaultCloudNote(matched, { k, idx: isNumericIdx ? idx : -1, title: targetTitle });
      return;
    }

    if (k === 'doc') setS(s => ({ DOCS: s.DOCS.filter((_, n) => n !== idx) }));
    else setS(s => ({ NOTES: s.NOTES.filter((_, n) => n !== idx) }));
    closeSheet();
    toast('Deleted from your vault', 'trash');
  },
};
