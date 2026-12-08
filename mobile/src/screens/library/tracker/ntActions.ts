// Notes Tracker handlers: Object.assign(A, {...}) of <script id="notes2js"> (PrepAssist.html L10591-L10633),
// the earlier tracker handlers it keeps (ntAdd, ntCol, nsSplit, nsSplitGo L8192-L8196) and A.ntAddGo's
// wrapper (L10631-L10632). DOM writes are state changes; the screens and sheets re-render from the store.
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import type { HandlerMap } from '../../../actions/types';
import { back, closeSheet, openSheet, push, toast } from '../../../navigation/nav';
import {
  aiMergeNotesAPI,
  notesExtractDocumentAPI,
  notesExtractOcrAPI,
  notesExtractUrlAPI,
  notesGenerateAPI,
  pdfSplitNotesAPI,
  safeReadFileBase64,
} from '../../../services/api';
import { getLiveCloudNotesMap, getRawCloudNoteContent } from '../../../services/bootstrap';
import { cacheManager } from '../../../services/cacheManager';
import {
  bulkDeleteCloudNotes,
  bulkUpdateCloudNotes,
  deleteCloudNote,
  getCloudNoteWeight,
  ignoreAllCloudNoteUpdates,
  ignoreCloudNoteUpdate,
  saveCloudNote,
  toggleCloudNoteStar,
  updateCloudNote,
  uploadNoteStorage,
} from '../../../services/cloud_notes';
import {
  calculateStorageLimit,
  CREDIT_COSTS,
  deductCredit,
  formatPdfSplitCredits,
  refundCredit,
} from '../../../services/credits';
import { db } from '../../../services/firebase';
import {
  cleanRawFilenameToTitle,
  deriveAiNoteTitleFromContent,
  formatNoteTitle,
  getMarkdownContent,
} from '../../../services/normalize-content';
import { pickDocumentFile, pickImageFile, slicePdfPages, type PickedFileResult } from '../../../services/pickers';
import { startContinuousProgress, subscribeExtractionJob } from '../../../services/progress';
import { safeFs } from '../../../services/safeFs';
import { getCurrentUid, isDemoHarnessMode, isLiveSession, toFriendlyError } from '../../../services/session';
import { clearPendingSharePayload, getPendingSharePayload } from '../../../services/shareIntent';
import { getS, setS } from '../../../store';
import type { NnDraft } from '../../../store/slices/library';
import {
  ensureKey,
  fold,
  foldKey,
  inferSubjectFromContent,
  isCoreFolder,
  nnSubjects,
  noteBy,
  notesOf,
  updateNote,
} from './nt';
import type { Folder, NtNote } from './nt';

const MAX_FILE_BYTES = 32 * 1024 * 1024;
const SPLIT_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SPLIT_DROP_RECOVERY_MS = 300_000;
const MAX_NOTE_CONTENT_CHARS = 900_000;

let seq = 47; // `seq` after the 47 seeded notes (L10432-L10436)
let stagedTrackerFile: PickedFileResult | null = null;
let stagedSplitFile: PickedFileResult | null = null;
let stagedSourceUrl: string | undefined;
let savingNewNote = false;
const editedContentOverrides = new Map<string, string>();

export function getEditedNoteContent(noteId: string): string | undefined {
  return editedContentOverrides.get(noteId);
}

export function setEditedNoteContent(noteId: string, content: string): void {
  editedContentOverrides.set(noteId, content.slice(0, MAX_NOTE_CONTENT_CHARS));
}

export function getStagedSplitFile(): PickedFileResult | null {
  return stagedSplitFile;
}

export const getStagedSplitShareFile = getStagedSplitFile;

export function clearStagedSplitShareFile(): void {
  stagedSplitFile = null;
}

export async function pickSplitPdfFile(): Promise<PickedFileResult | null> {
  const picked = await pickDocumentFile('pdf');
  if (!picked || !picked.uri?.trim()) return null;
  if ((picked.size || 0) > MAX_FILE_BYTES) {
    toast('Please select a document smaller than 32 MB.', 'x');
    return null;
  }
  stagedSplitFile = picked;
  return picked;
}

export function consumeNoteNewShareIntent(): boolean {
  return consumeNotesShareIntent('single');
}

export function consumeSplitShareIntent(): PickedFileResult | null {
  consumeNotesShareIntent('split');
  return stagedSplitFile;
}

export async function editTrackerNote(
  note: NtNote,
  patch: { title: string; content: string; tags: string[] },
): Promise<void> {
  await saveEditedTrackerNote(note.id, patch);
}

export const bulkDeleteTrackerNotes = (noteIds: string[]): Promise<void> => bulkDeleteNotes(noteIds);
export const bulkMoveTrackerNotes = (noteIds: string[], targetFolder: Folder): Promise<void> =>
  bulkMoveNotes(noteIds, targetFolder);
export const bulkStarTrackerNotes = (noteIds: string[]): Promise<void> => bulkStarNotes(noteIds);

/** The el of ntMore / ntAddGo / ntOptCus: what the sheet hands over instead of the DOM node. */
export interface NtEl {
  toggle?: () => void;
  value?: string;
  selIndex?: number;
  ranges?: string;
}

const mergeTimers: ReturnType<typeof setTimeout>[] = [];

function bytesToBase64(bytes: Uint8Array): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (a << 16) | (b << 8) | c;
    out += chars[(n >> 18) & 63];
    out += chars[(n >> 12) & 63];
    out += i + 1 < bytes.length ? chars[(n >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? chars[n & 63] : '=';
  }
  return out;
}

function isValidHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!/^https?:\/\/\S+$/i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return Boolean(parsed.hostname);
  } catch {
    return /^https?:\/\/[^/\s]+\S*$/i.test(trimmed);
  }
}

function isConnectionDropError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof Error && err.name === 'AbortError') return false;
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  if (msg.includes('abort') || msg.includes('timed out')) return false;
  return (
    msg.includes('network request failed') ||
    msg.includes('failed to fetch') ||
    msg.includes('connection') ||
    msg.includes('econnreset') ||
    msg.includes('socket') ||
    msg.includes('json parse') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504')
  );
}

async function resolveStorageQuotaCheck(
  uid: string,
  incomingSize: number,
): Promise<{ allowed: boolean; message?: string }> {
  const rawMap = getLiveCloudNotesMap() || {};
  const usedBytes = Object.values(rawMap).reduce((sum, n) => sum + getCloudNoteWeight(n), 0);
  const userSnap = await getDoc(doc(db, 'users', uid)).catch(() => null);
  const userData = userSnap?.exists() ? (userSnap.data() as Record<string, unknown>) : null;
  const me = getS().me;

  const isUnlimited = Boolean(userData?.isUnlimitedStorage ?? me.isUnlimitedStorage);
  if (isUnlimited) return { allowed: true };

  const profile = userData
    ? {
      tier: String(userData.tier || 'free'),
      hasCloudNotes: Boolean(userData.hasCloudNotes ?? userData.cloudVault),
      storageLimitBytes: typeof userData.storageLimitBytes === 'number' ? userData.storageLimitBytes : undefined,
    }
    : {
      tier: me.rawTier || me.plan,
      hasCloudNotes: me.vault,
      storageLimitBytes: me.storageLimitBytes,
    };

  const limitBytes = calculateStorageLimit(profile);
  if (limitBytes <= 0 || usedBytes + Math.max(0, incomingSize) > limitBytes) {
    return {
      allowed: false,
      message: 'Storage limit reached — extend your Cloud Vault to upload more.',
    };
  }
  return { allowed: true };
}

/** Consumes any staged `shareIntent` payload routed to Notes Single / Split / OCR / Text. */
export function consumeNotesShareIntent(target: 'single' | 'split'): boolean {
  if (!isLiveSession() || isDemoHarnessMode()) return false;
  const pending = getPendingSharePayload();
  if (!pending) return false;

  if (target === 'split') {
    if (pending.type === 'document' && pending.files?.[0]?.uri) {
      const f = pending.files[0];
      stagedSplitFile = {
        uri: f.uri,
        name: f.name || 'shared_document.pdf',
        mimeType: f.mimeType || 'application/pdf',
        size: f.size || 0,
      };
      clearPendingSharePayload();
      return true;
    }
    return false;
  }

  const N = getS().nn;
  if (!N) return false;

  if (pending.type === 'document' && pending.files?.[0]?.uri) {
    const f = pending.files[0];
    stagedTrackerFile = {
      uri: f.uri,
      name: f.name || 'shared_document.pdf',
      mimeType: f.mimeType || 'application/pdf',
      size: f.size || 0,
    };
    setNn({
      mode: 'pdf',
      file: f.name || 'shared_document.pdf',
      t: N.t || cleanRawFilenameToTitle(f.name || 'Shared Document'),
    });
    clearPendingSharePayload();
    return true;
  }

  if (pending.type === 'image' && pending.files?.[0]?.uri) {
    const f = pending.files[0];
    stagedTrackerFile = {
      uri: f.uri,
      name: f.name || 'shared_image.jpg',
      mimeType: f.mimeType || 'image/jpeg',
      size: f.size || 0,
    };
    setNn({
      mode: 'img',
      img: Math.max(1, N.img),
      file: f.name || 'shared_image.jpg',
      t: N.t || cleanRawFilenameToTitle(f.name || 'Handwritten Note'),
    });
    clearPendingSharePayload();
    return true;
  }

  if (pending.type === 'text' && pending.text) {
    const inferred = inferSubjectFromContent(pending.text, foldKey(N.k)[0]);
    setNn({
      mode: 'type',
      k: fold(inferred)[2],
      b: N.b || pending.text,
      t: N.t || deriveAiNoteTitleFromContent(pending.text, inferred),
    });
    clearPendingSharePayload();
    return true;
  }

  if (pending.type === 'link' && pending.url) {
    stagedSourceUrl = pending.url;
    setNn({
      mode: 'url',
      b: pending.url,
    });
    clearPendingSharePayload();
    return true;
  }

  return false;
}

/** Generates structured UPSC study notes for a topic using AI (`CREDIT_COSTS.aiNoteGen = 2`). */
export async function ntGenerateTopicNote(topicInput?: string): Promise<void> {
  const N = getS().nn;
  if (!N || N.busy) return;
  const topic = (topicInput ?? N.t ?? '').trim();
  if (!topic) {
    toast('Enter a topic to generate notes for.', 'x');
    return;
  }

  const uid = getCurrentUid();
  if (isDemoHarnessMode() || !isLiveSession() || !uid) {
    setNn({ busy: true, prog: 35, status: 'Generating study notes…' });
    setTimeout(() => {
      const M = getS().nn;
      if (!M) return;
      setNn({
        busy: false,
        prog: undefined,
        status: undefined,
        t: M.t.trim() || topic,
        b: `# ${topic}\n\n- Constitutional & institutional context for UPSC Prelims and Mains.\n- Key committees, Supreme Court rulings and recent developments.\n- Structured Mains way forward.`,
      });
      toast('AI notes generated', 'spark');
    }, 800);
    return;
  }

  let charged = false;
  let progress: ReturnType<typeof startContinuousProgress> | undefined;
  try {
    setNn({ busy: true, prog: 6, status: 'Generating notes with AI…' });
    await deductCredit(uid, CREDIT_COSTS.aiNoteGen, `AI Topic Notes · ${topic}`);
    charged = true;
    progress = startContinuousProgress(prog => setNn({ prog, status: 'Synthesizing UPSC study notes…' }));
    progress.pushExternal(14);
    const aiMidTimer = setTimeout(() => progress?.pushExternal(34), 1500);
    const inferredSubj = inferSubjectFromContent(topic, foldKey(N.k)[0]);
    let res: Awaited<ReturnType<typeof notesGenerateAPI>>;
    try {
      res = await notesGenerateAPI(topic, inferredSubj);
    } finally {
      clearTimeout(aiMidTimer);
    }
    progress.stop();
    const generatedText = (res?.text || '').trim();
    if (!generatedText) {
      throw new Error('AI returned empty study notes.');
    }
    const cur = getS().nn;
    const finalSubj = inferSubjectFromContent(generatedText, inferredSubj);
    setNn({
      busy: false,
      prog: undefined,
      status: undefined,
      k: fold(finalSubj)[2],
      t: cur?.t?.trim() || res.title || deriveAiNoteTitleFromContent(generatedText, topic),
      b: generatedText,
    });
    toast('AI notes generated', 'spark');
  } catch (err) {
    progress?.stop();
    if (charged) {
      await refundCredit(uid, CREDIT_COSTS.aiNoteGen, 'AI topic notes failed').catch(() => {});
    }
    setNn({ busy: false, prog: undefined, status: undefined });
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('INSUFFICIENT_CREDITS')) openSheet('lowCredits');
    else toast(toFriendlyError(err, 'Could not generate notes.'), 'x');
  } finally {
    progress?.stop();
  }
}

/** Merges a single update from `NoteUpdatesSheet` (`CREDIT_COSTS.noteMerge = 0.5`). */
export async function mergeSingleUpdate(noteId: string, index: number): Promise<void> {
  if (getS().ntMerge?.phase === 'proc') return;
  const n = noteBy(noteId);
  if (!n) return;
  const ups = Array.isArray(n.ups) ? n.ups : [];
  const targetUp = ups[index];
  if (!targetUp) return;

  const steps = [
    'Reading 1 update',
    'Removing what’s already in your note',
    'Summarising in UPSC style',
    `Merging into “${n.t}”`,
  ];
  const targetItem = { title: targetUp.src?.f || 'Update', source: targetUp.src?.s || 'Current Affairs' };
  setS({ ntMerge: { id: n.id, phase: 'proc', steps, c: 1, pts: [], targets: [targetItem] } });

  const uid = getCurrentUid();
  if (isDemoHarnessMode() || !isLiveSession() || !uid) {
    const pt =
      targetUp.h.replace(/<h5>(.*?)<\/h5>[\s\S]*/, '$1').replace(/<[^>]+>/g, '').trim() +
      ' — added from ' +
      (targetUp.src?.s || 'Update') +
      '.';
    const remaining = ups.filter((_, i) => i !== index);
    const prevPts = n.merged?.pts || [];
    const nextPts = [...prevPts, pt];
    updateNote(n.id, () => ({
      ups: remaining,
      merged: { n: (n.merged?.n || 0) + 1, at: 'just now', pts: nextPts },
      d: 'Today',
      ts: Date.now(),
    }));
    if (remaining.length === 0) {
      setS({ ntMerge: { id: n.id, phase: 'done', steps, c: 1, pts: [pt] } });
    } else {
      setS(s => ({ ntMerge: null, ntUpsGen: s.ntUpsGen + 1 }));
      toast('Update merged into note', 'check');
    }
    return;
  }

  let charged = false;
  try {
    await deductCredit(uid, CREDIT_COSTS.noteMerge, `Notes Single Merge · ${n.t}`);
    charged = true;
    const rawNote = getLiveCloudNotesMap()[n.id];
    const existingContent = getEditedNoteContent(n.id) || getRawCloudNoteContent(n.id) || n.p;
    const rawUpdate = rawNote?.updatesList?.[index];
    const singlePayload = [
      {
        id: (rawUpdate?.id || '').replace('fb_', ''),
        title: rawUpdate?.title || targetUp.src?.f || 'Update',
        content: rawUpdate?.content || rawUpdate?.excerpt || targetUp.h.replace(/<[^>]+>/g, ' '),
        excerpt: rawUpdate?.excerpt || rawUpdate?.content || targetUp.h.replace(/<[^>]+>/g, ' '),
        source: rawUpdate?.source || targetUp.src?.s || 'Current Affairs',
        date: rawUpdate?.date || targetUp.d || new Date().toISOString(),
      },
    ];

    const mergedRes = await aiMergeNotesAPI(existingContent, singlePayload);
    if (!mergedRes?.mergedText?.trim()) {
      throw new Error('AI merge returned empty content.');
    }
    const mergedMd = getMarkdownContent(mergedRes.mergedText).slice(0, MAX_NOTE_CONTENT_CHARS);
    setEditedNoteContent(n.id, mergedMd);

    const pts = mergedMd
      .split('\n')
      .filter(line => /^[-*\u2022]/.test(line.trim()))
      .map(line => line.replace(/^[-*\u2022]\s*/, '').replace(/[*_`]/g, '').trim())
      .filter(Boolean)
      .slice(0, 5);
    const finalPts = pts.length > 0 ? pts : singlePayload.map(u => `${u.title} (${u.source})`);

    const remainingUps = ups.filter((_, i) => i !== index);
    const hasRawList = Array.isArray(rawNote?.updatesList);
    const remainingRawUps = hasRawList ? rawNote!.updatesList!.filter((_, i) => i !== index) : [];
    const removedId = rawUpdate?.id;
    const nextMergedSources = [...(rawNote?.mergedSources || []), ...singlePayload];
    const nextIgnoredIds = removedId
      ? Array.from(new Set([...(rawNote?.ignoredUpdateIds || []), removedId]))
      : rawNote?.ignoredUpdateIds;
    if (rawNote && hasRawList) {
      rawNote.updatesList = remainingRawUps;
      rawNote.hasUpdates = remainingRawUps.length > 0;
      rawNote.mergedSources = nextMergedSources;
      if (nextIgnoredIds) rawNote.ignoredUpdateIds = nextIgnoredIds;
    }

    await updateCloudNote(n.id, {
      content: mergedMd,
      ...(hasRawList
        ? {
            updatesList: remainingRawUps,
            hasUpdates: remainingRawUps.length > 0,
            ...(remainingRawUps.length === 0 ? { isMerged: true, lastMergedTimestamp: Date.now() } : {}),
          }
        : {}),
      ...(singlePayload.length > 0 ? { mergedSources: nextMergedSources } : {}),
      ...(removedId && nextIgnoredIds ? { ignoredUpdateIds: nextIgnoredIds } : {}),
    }).catch(() => { });

    updateNote(n.id, () => ({
      merged: { n: (n.merged?.n || 0) + 1, at: 'just now', pts: finalPts },
      ups: remainingUps,
      d: 'Today',
      ts: Date.now(),
    }));

    if (remainingUps.length === 0) {
      const sh = getS().sheet;
      if (sh.key === 'noteUpdates' && getS().ntMerge?.id === n.id) {
        setS({ ntMerge: { id: n.id, phase: 'done', steps, c: 1, pts: finalPts } });
      } else {
        setS({ ntMerge: null });
      }
    } else {
      setS(s => ({ ntMerge: null, ntUpsGen: s.ntUpsGen + 1 }));
      toast('Update merged into note', 'check');
    }
  } catch (err) {
    if (charged) {
      await refundCredit(uid, CREDIT_COSTS.noteMerge, 'Single update merge failed').catch(() => {});
    }
    setS({ ntMerge: null });
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('INSUFFICIENT_CREDITS')) openSheet('lowCredits');
    else toast(toFriendlyError(err, 'Merge failed. Please try again.'), 'x');
  }
}

/** Saves an in-place edit from `NtNoteScreen` (clamped at 900KB). */
export async function saveEditedTrackerNote(
  noteId: string,
  patch: { title: string; content: string; tags: string[] },
): Promise<void> {
  const n = noteBy(noteId);
  if (!n) return;
  const cleanTitle = patch.title.trim() || n.t;
  const clampedContent = patch.content.slice(0, MAX_NOTE_CONTENT_CHARS);
  const cleanTags = patch.tags.map(t => t.trim().replace(/^#/, '')).filter(Boolean);
  const preview =
    clampedContent
      .replace(/^#+\s+/gm, '')
      .replace(/[*_`>-]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 140) || n.p;

  setEditedNoteContent(noteId, clampedContent);
  updateNote(noteId, () => ({
    t: cleanTitle,
    p: preview,
    tags: cleanTags,
    d: 'Today',
    ts: Date.now(),
  }));

  if (isLiveSession() && !isDemoHarnessMode()) {
    await updateCloudNote(noteId, {
      title: cleanTitle,
      content: clampedContent,
      tags: cleanTags,
    }).catch(() => { });
  }
  toast('Note updated', 'check');
}

/** Deletes a single note from `NtNoteScreen` and navigates back. */
export async function deleteTrackerNote(n: NtNote): Promise<void> {
  editedContentOverrides.delete(n.id);
  setS(s => {
    const list = notesOf(n.s, s).filter(item => item.id !== n.id);
    return { NT: { ...s.NT, [n.s]: list } };
  });
  back();
  if (isLiveSession() && !isDemoHarnessMode()) {
    const rawNote = getLiveCloudNotesMap()[n.id];
    await deleteCloudNote(
      rawNote || {
        id: n.id,
        userId: getCurrentUid() || '',
        title: n.t,
        subject: foldKey(n.s)[0],
        categoryType: 'core',
        type: 'text',
        content: n.p,
      },
    ).catch(() => { });
  }
  toast('Note deleted', 'check');
}

/** Batch deletes selected notes from `FolderScreen` bulk mode. */
export async function bulkDeleteNotes(noteIds: string[]): Promise<void> {
  if (noteIds.length === 0) return;
  const idSet = new Set(noteIds);
  noteIds.forEach(id => editedContentOverrides.delete(id));
  setS(s => {
    const nextNt: Record<string, readonly NtNote[]> = {};
    for (const [k, list] of Object.entries(s.NT || {})) {
      nextNt[k] = (Array.isArray(list) ? list : []).filter(n => !idSet.has(n.id));
    }
    return { NT: nextNt, bulkMode: false, bulkSelectedIds: [] };
  });
  if (isLiveSession() && !isDemoHarnessMode()) {
    await bulkDeleteCloudNotes(noteIds).catch(() => { });
  }
  toast(`Deleted ${noteIds.length} note${noteIds.length === 1 ? '' : 's'}`, 'check');
}

/** Batch moves selected notes to `targetFolder` from `FolderScreen` bulk mode. */
export async function bulkMoveNotes(noteIds: string[], targetFolder: Folder): Promise<void> {
  if (noteIds.length === 0) return;
  const idSet = new Set(noteIds);
  const targetKey = targetFolder[2];
  const targetSubject = targetFolder[0];

  setS(s => {
    const moved: NtNote[] = [];
    const nextNt: Record<string, readonly NtNote[]> = {};
    for (const [k, list] of Object.entries(s.NT || {})) {
      const kept: NtNote[] = [];
      for (const item of Array.isArray(list) ? list : []) {
        if (idSet.has(item.id) && k !== targetKey) {
          moved.push({ ...item, s: targetKey });
        } else {
          kept.push(item);
        }
      }
      nextNt[k] = kept;
    }
    nextNt[targetKey] = [...moved, ...(nextNt[targetKey] || [])];
    return { NT: nextNt, bulkMode: false, bulkSelectedIds: [] };
  });

  if (isLiveSession() && !isDemoHarnessMode()) {
    await bulkUpdateCloudNotes(noteIds, {
      subject: targetSubject,
      categoryType: targetKey.startsWith('opt:') ? 'optional' : targetKey.startsWith('x-') ? 'other' : 'core',
    }).catch(() => { });
  }
  toast(`Moved ${noteIds.length} note${noteIds.length === 1 ? '' : 's'} to ${targetSubject}`, 'check');
}

/** Batch stars selected notes from `FolderScreen` bulk mode. */
export async function bulkStarNotes(noteIds: string[]): Promise<void> {
  if (noteIds.length === 0) return;
  const idSet = new Set(noteIds);
  setS(s => {
    const nextNt: Record<string, readonly NtNote[]> = {};
    for (const [k, list] of Object.entries(s.NT || {})) {
      nextNt[k] = (Array.isArray(list) ? list : []).map(n => (idSet.has(n.id) ? { ...n, star: true } : n));
    }
    return { NT: nextNt, bulkMode: false, bulkSelectedIds: [] };
  });
  if (isLiveSession() && !isDemoHarnessMode()) {
    await bulkUpdateCloudNotes(noteIds, { isStarred: true, is_starred: true }).catch(() => { });
  }
  toast(`Starred ${noteIds.length} note${noteIds.length === 1 ? '' : 's'}`, 'star');
}

export const ntHandlers: HandlerMap = {
  ntSort: s => setS({ ntSort: s ?? 'new' }),
  ntStar: id => {
    const n = noteBy(id ?? '');
    if (!n) return;
    const nextStar = !n.star;
    updateNote(n.id, () => ({ star: nextStar }));
    if (isLiveSession() && !isDemoHarnessMode()) {
      toggleCloudNoteStar(n.id, nextStar).catch(() => { });
    }
    toast(nextStar ? 'Starred' : 'Removed from starred', 'star');
  },
  ntUps: id => {
    const n = noteBy(id ?? '');
    if (!n) return;
    if (!n.ups?.length) {
      toast('This note is up to date', 'check');
      return;
    }
    setS({ ntMerge: null });
    openSheet('noteUpdates', { arg: n.id, tall: true });
  },
  ntMore: (_a, el) => (el as NtEl | undefined)?.toggle?.(),
  ntIgn: async x => {
    const [id, k] = (x ?? '').split(':');
    const n = noteBy(id);
    if (!n) return;
    const idx = Number(k);
    const prevUps = n.ups || [];
    const ups = prevUps.filter((_, i) => i !== idx);
    updateNote(id, () => ({ ups }));
    if (!ups.length) {
      closeSheet();
      toast('All updates cleared', 'check');
    } else {
      setS(s => ({ ntUpsGen: s.ntUpsGen + 1 }));
    }
    if (isLiveSession() && !isDemoHarnessMode()) {
      try {
        let rawNote = getLiveCloudNotesMap()[id];
        let rawList = rawNote?.updatesList;
        if (!Array.isArray(rawList)) {
          const snap = await getDoc(doc(db, 'cloud_notes', id));
          const data = snap.exists() ? (snap.data() as { updatesList?: typeof rawList }) : undefined;
          rawList = Array.isArray(data?.updatesList) ? data.updatesList : [];
        }
        const removed = rawList[idx];
        const remaining = rawList.filter((_, i) => i !== idx);
        const existingIgnored = Array.isArray(rawNote?.ignoredUpdateIds) ? rawNote.ignoredUpdateIds : [];
        if (rawNote) {
          rawNote.updatesList = remaining;
          rawNote.hasUpdates = remaining.length > 0;
          if (removed?.id) rawNote.ignoredUpdateIds = Array.from(new Set([...existingIgnored, removed.id]));
        }
        await ignoreCloudNoteUpdate(id, removed?.id || '', remaining, existingIgnored);
      } catch (err) {
        updateNote(id, () => ({ ups: prevUps }));
        toast(toFriendlyError(err, 'Could not ignore update. Please try again.'), 'x');
      }
    }
  },
  ntIgnAll: async id => {
    const n = noteBy(id ?? '');
    if (!n) return;
    const prevUps = n.ups || [];
    const c = prevUps.length;
    updateNote(n.id, () => ({ ups: [] }));
    closeSheet();
    toast(`${c} update${c === 1 ? '' : 's'} ignored`, 'check');
    if (isLiveSession() && !isDemoHarnessMode()) {
      try {
        const rawNote = getLiveCloudNotesMap()[n.id];
        let rawList = rawNote?.updatesList;
        if (!Array.isArray(rawList)) {
          const snap = await getDoc(doc(db, 'cloud_notes', n.id));
          const data = snap.exists() ? (snap.data() as { updatesList?: typeof rawList }) : undefined;
          rawList = Array.isArray(data?.updatesList) ? data.updatesList : [];
        }
        const ids = rawList.map(u => u.id || '').filter(Boolean);
        const existingIgnored = Array.isArray(rawNote?.ignoredUpdateIds) ? rawNote.ignoredUpdateIds : [];
        if (rawNote) {
          rawNote.updatesList = [];
          rawNote.hasUpdates = false;
          if (ids.length > 0) rawNote.ignoredUpdateIds = Array.from(new Set([...existingIgnored, ...ids]));
        }
        await ignoreAllCloudNoteUpdates(n.id, ids, existingIgnored);
      } catch (err) {
        updateNote(n.id, () => ({ ups: prevUps }));
        toast(toFriendlyError(err, 'Could not ignore updates. Please try again.'), 'x');
      }
    }
  },
  ntMerge: async id => {
    if (getS().ntMerge?.phase === 'proc') return;
    const n = noteBy(id ?? '');
    if (!n) return;
    const c = n.ups?.length ?? 0;
    if (c === 0) return;
    const steps = ['Reading ' + c + ' update' + (c === 1 ? '' : 's'), 'Removing what’s already in your note', 'Summarising in UPSC style', 'Merging into “' + n.t + '”'];
    const targets = n.ups.map(u => ({ title: u.src?.f || 'Update', source: u.src?.s || 'Current Affairs' }));
    setS({ ntMerge: { id: n.id, phase: 'proc', steps, c, pts: [], targets } });

    const uid = getCurrentUid();
    if (isDemoHarnessMode() || !isLiveSession() || !uid) {
      mergeTimers.push(
        setTimeout(() => {
          const cur = noteBy(n.id);
          if (!cur) return;
          const pts =
            cur.t === 'Cooperatives'
              ? [
                'UN International Year of Cooperatives 2025 — theme “Cooperatives Build a Better World”, proclaimed by UNGA (June 2024).',
                'National Cooperative Policy 2025: a cooperative in every village; replaces the 2002 policy.',
                'Rajendra Shah (2021): Part IX-B struck down for State societies — Entry 32, List II.',
                'Mains hook: cooperatives as cooperative federalism — Ministry of Cooperation, PACS computerisation.',
              ]
              : cur.ups.map(u => u.h.replace(/<h5>(.*?)<\/h5>[\s\S]*/, '$1').replace(/<[^>]+>/g, '') + ' — added from ' + u.src.s + '.');
          updateNote(cur.id, () => ({ merged: { n: c, at: 'just now', pts }, ups: [], d: 'today', ts: Date.now() }));
          const sh = getS().sheet;
          if (sh.key === 'noteUpdates' && getS().ntMerge?.id === cur.id) setS({ ntMerge: { id: cur.id, phase: 'done', steps, c, pts } });
        }, 2100),
      );
      return;
    }

    let charged = false;
    try {
      await deductCredit(uid, CREDIT_COSTS.noteMerge, `Notes Merge · ${n.t}`);
      charged = true;
      const rawNote = getLiveCloudNotesMap()[n.id];
      const existingContent = getEditedNoteContent(n.id) || getRawCloudNoteContent(n.id) || n.p;
      const updatesPayload = (rawNote?.updatesList || []).map(u => ({
        id: (u.id || '').replace('fb_', ''),
        title: u.title || 'Update',
        content: u.content || u.excerpt || '',
        excerpt: u.excerpt || u.content || '',
        source: u.source || 'Current Affairs',
        date: u.date || new Date().toISOString(),
      }));
      const effectiveUpdates =
        updatesPayload.length > 0
          ? updatesPayload
          : n.ups.map(u => ({ title: u.src.f, source: u.src.s, date: u.d, excerpt: u.h.replace(/<[^>]+>/g, ' ') }));

      const mergedRes = await aiMergeNotesAPI(existingContent, effectiveUpdates);
      if (!mergedRes?.mergedText?.trim()) {
        throw new Error('AI merge returned empty content.');
      }
      const mergedMd = getMarkdownContent(mergedRes.mergedText).slice(0, MAX_NOTE_CONTENT_CHARS);
      setEditedNoteContent(n.id, mergedMd);

      const pts = mergedMd
        .split('\n')
        .filter(line => /^[-*\u2022]/.test(line.trim()))
        .map(line => line.replace(/^[-*\u2022]\s*/, '').replace(/[*_`]/g, '').trim())
        .filter(Boolean)
        .slice(0, 5);
      const finalPts =
        pts.length > 0
          ? pts
          : effectiveUpdates.map(u => `${u.title} (${u.source})`).slice(0, 4);

      const mergedUpdateIds = (rawNote?.updatesList || [])
        .map(u => (u as { id?: string }).id)
        .filter((uidItem): uidItem is string => Boolean(uidItem));

      const nextMergedSources = [...(rawNote?.mergedSources || []), ...effectiveUpdates];
      const nextIgnoredIds = Array.from(new Set([...(rawNote?.ignoredUpdateIds || []), ...mergedUpdateIds]));

      if (rawNote) {
        rawNote.updatesList = [];
        rawNote.hasUpdates = false;
        rawNote.mergedSources = nextMergedSources;
        rawNote.ignoredUpdateIds = nextIgnoredIds;
      }

      await updateDoc(doc(db, 'cloud_notes', n.id), {
        content: mergedMd,
        isMerged: true,
        lastMergedTimestamp: Date.now(),
        updatesList: [],
        hasUpdates: false,
        ...(effectiveUpdates.length > 0 ? { mergedSources: nextMergedSources } : {}),
        ...(mergedUpdateIds.length > 0 ? { ignoredUpdateIds: nextIgnoredIds } : {}),
      }).catch(() => { });

      updateNote(n.id, () => ({
        merged: { n: c, at: 'just now', pts: finalPts },
        ups: [],
        d: 'Today',
        ts: Date.now(),
      }));
      const sh = getS().sheet;
      if (sh.key === 'noteUpdates' && getS().ntMerge?.id === n.id) {
        setS({ ntMerge: { id: n.id, phase: 'done', steps, c, pts: finalPts } });
      }
    } catch (err) {
      if (charged) {
        await refundCredit(uid, CREDIT_COSTS.noteMerge, 'Notes Merge failed').catch(() => {});
      }
      setS({ ntMerge: null });
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('INSUFFICIENT_CREDITS')) openSheet('lowCredits');
      else toast(toFriendlyError(err, 'Merge failed. Please try again.'), 'x');
    }
  },
  ntView: id => {
    closeSheet();
    const p = getS().stack[getS().stack.length - 1];
    if (p && p.id === 'ntNote' && p.arg === id) return; // refreshTop(): the page re-renders from the store
    push('ntNote', id ?? '');
  },
  ntInbox: () => openSheet('trackerInbox', { tall: true }),
  ntNew: name => {
    const p = getS().stack[getS().stack.length - 1];
    let k = 'polity';
    if (name) k = fold(name)[2];
    else if (p && p.id === 'folder') k = fold(p.arg ?? '')[2];
    stagedTrackerFile = null;
    stagedSourceUrl = undefined;
    setS({ nn: { mode: 'type', k, t: '', b: '', g: '', img: 0, file: '', busy: false } });
    openSheet('noteNew', { tall: true });
  },
  ntMode: m => setNn({ mode: m ?? 'type' }),
  ntSubj: k => setNn({ k: k ?? '' }),
  ntImg: async source => {
    if (getS().nn?.busy) return;
    const uid = getCurrentUid();
    if (isDemoHarnessMode() || !isLiveSession() || !uid) {
      setNn({ img: Math.min(4, (getS().nn?.img ?? 0) + 1) });
      toast('Image attached', 'image');
      return;
    }
    let chargedCost = 0;
    let progress: ReturnType<typeof startContinuousProgress> | undefined;
    const prevImg = getS().nn?.img ?? 0;
    try {
      const picked = await pickImageFile(source === 'camera' ? 'camera' : 'gallery', { maxCount: 2, includeBase64: true });
      if (picked.length === 0) return;

      const first = picked[0];
      if ((first.size || 0) > MAX_FILE_BYTES) {
        toast('Please select an image smaller than 100 MB.', 'x');
        return;
      }
      if (!first.uri?.trim() && !first.base64?.trim()) {
        toast('Could not read selected image.', 'x');
        return;
      }

      const b64 = first.base64 || (await safeReadFileBase64(first.uri));
      if (!b64 || !b64.trim()) {
        toast('Could not read selected image.', 'x');
        return;
      }

      setNn({ img: Math.min(4, prevImg + picked.length), busy: true, prog: 4, status: 'Reading image…' });
      await deductCredit(uid, CREDIT_COSTS.ocr, 'Handwriting OCR Attachment');
      chargedCost = CREDIT_COSTS.ocr;

      progress = startContinuousProgress(prog => {
        setNn({ prog, status: 'Extracting text from image…' });
      });
      progress.pushExternal(14);
      const imgMidTimer = setTimeout(() => progress?.pushExternal(34), 1500);
      let extracted: string;
      try {
        extracted = await notesExtractOcrAPI(b64);
      } finally {
        clearTimeout(imgMidTimer);
      }
      progress.stop();

      if (!extracted || !extracted.trim()) {
        throw new Error('No text found in image.');
      }

      const cur = getS().nn;
      if (cur) {
        const inferredSubj = inferSubjectFromContent(extracted, foldKey(cur.k)[0]);
        setNn({
          busy: false,
          prog: undefined,
          status: undefined,
          k: fold(inferredSubj)[2],
          b: cur.b ? `${cur.b}\n\n${extracted}` : extracted,
          t: cur.t || deriveAiNoteTitleFromContent(extracted, first.name),
        });
        toast('Image text extracted', 'camera');
        return;
      }
      setNn({ busy: false, prog: undefined, status: undefined });
    } catch (err) {
      progress?.stop();
      if (chargedCost > 0) await refundCredit(uid, chargedCost, 'OCR extraction failed').catch(() => {});
      setNn({ img: prevImg, busy: false, prog: undefined, status: undefined });
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('INSUFFICIENT_CREDITS')) openSheet('lowCredits');
      else toast(toFriendlyError(err, 'Failed to read image.'), 'x');
    } finally {
      progress?.stop();
    }
  },
  ntCap: async (src?: string) => {
    const N = getS().nn;
    if (!N || N.busy) return;
    const uid = getCurrentUid();
    if (isDemoHarnessMode() || !isLiveSession() || !uid) {
      if (N.mode === 'url') {
        if (!isValidHttpUrl(N.b)) {
          toast('Enter a valid URL starting with http:// or https://', 'x');
          return;
        }
        setNn({
          busy: false,
          t: N.t || 'Extracted Editorial',
          b: 'Structured article notes extracted from URL for UPSC revision.',
        });
        toast('Article extracted into note', 'check');
        return;
      }
      if (N.mode === 'ai') {
        await ntGenerateTopicNote(N.t);
        return;
      }
      setNn({ busy: true });
      setTimeout(() => {
        const M = getS().nn;
        if (!M) return;
        setNn({
          busy: false,
          t: M.t || 'Scanned notes — ' + foldKey(M.k)[0],
          b: 'Art 19(1)(c) — right to form associations, unions and cooperative societies.\nArt 43B — State shall promote voluntary formation and democratic control of cooperatives.\nPart IX-B (Art 243ZH–243ZT) — added by the 97th Amendment, 2011.',
        });
        toast('Text extracted from your photo', 'camera');
      }, 1300);
      return;
    }

    let chargedCost = 0;
    let progress: ReturnType<typeof startContinuousProgress> | undefined;
    try {
      if (N.mode === 'url') {
        const rawUrl = N.b.trim();
        if (!isValidHttpUrl(rawUrl)) {
          toast('Enter a valid URL starting with http:// or https://', 'x');
          return;
        }
        setNn({ busy: true, prog: 4, status: 'Extracting article from URL…' });
        await deductCredit(uid, CREDIT_COSTS.urlExtract, 'URL Note Extraction');
        chargedCost = CREDIT_COSTS.urlExtract;
        progress = startContinuousProgress(prog => setNn({ prog, status: 'Extracting article from URL…' }));
        progress.pushExternal(14);
        const urlMidTimer = setTimeout(() => progress?.pushExternal(34), 1500);
        let extracted: Awaited<ReturnType<typeof notesExtractUrlAPI>>;
        try {
          extracted = await notesExtractUrlAPI(rawUrl);
        } finally {
          clearTimeout(urlMidTimer);
        }
        progress.stop();
        if (!extracted?.text?.trim()) {
          throw new Error('Could not extract readable text from URL.');
        }
        stagedSourceUrl = rawUrl;
        const curUrlDraft = getS().nn;
        const inferredSubj = inferSubjectFromContent(extracted.text, foldKey(curUrlDraft?.k || N.k)[0]);
        setNn({
          busy: false,
          prog: undefined,
          status: undefined,
          k: fold(inferredSubj)[2],
          t: curUrlDraft?.t || extracted.pageTitle || deriveAiNoteTitleFromContent(extracted.text),
          b: extracted.text,
        });
        toast('Article extracted into note', 'check');
        return;
      }

      if (N.mode === 'ai') {
        await ntGenerateTopicNote(N.t);
        return;
      }

      const pending = getPendingSharePayload();
      let b64 = '';
      let fname = '';
      let imgSize = 0;
      let imgUri = '';

      if (pending?.type === 'image' && pending.files?.[0]?.uri) {
        imgUri = pending.files[0].uri;
        fname = pending.files[0].name;
        imgSize = pending.files[0].size || 0;
      } else if (stagedTrackerFile?.uri && stagedTrackerFile.mimeType.startsWith('image/')) {
        imgUri = stagedTrackerFile.uri;
        fname = stagedTrackerFile.name;
        imgSize = stagedTrackerFile.size || 0;
        b64 = stagedTrackerFile.base64 || '';
      } else {
        const source: 'camera' | 'gallery' = src === 'gallery' ? 'gallery' : 'camera';
        const picked = await pickImageFile(source, { includeBase64: true });
        if (picked.length === 0) return;
        imgUri = picked[0].uri;
        fname = picked[0].name;
        imgSize = picked[0].size || 0;
        b64 = picked[0].base64 || '';
      }

      if (imgSize > MAX_FILE_BYTES) {
        toast('Please select an image smaller than 32 MB.', 'x');
        return;
      }
      if (!imgUri.trim() && !b64.trim()) {
        toast('Could not read captured image.', 'x');
        return;
      }
      if (!b64) {
        b64 = await safeReadFileBase64(imgUri);
      }
      if (!b64 || !b64.trim()) {
        toast('Could not read captured image.', 'x');
        return;
      }

      setNn({ busy: true, prog: 4, status: 'Extracting handwriting and print…' });
      await deductCredit(uid, CREDIT_COSTS.ocr, 'Camera OCR Extraction');
      chargedCost = CREDIT_COSTS.ocr;
      progress = startContinuousProgress(prog => setNn({ prog, status: 'Extracting handwriting and print…' }));
      progress.pushExternal(14);
      const ocrMidTimer = setTimeout(() => progress?.pushExternal(34), 1500);
      let md: string;
      try {
        md = await notesExtractOcrAPI(b64);
      } finally {
        clearTimeout(ocrMidTimer);
      }
      progress.stop();
      if (!md || !md.trim()) {
        throw new Error('No readable text found in image.');
      }

      const cur = getS().nn;
      const inferredSubj = inferSubjectFromContent(md, foldKey(cur?.k || N.k)[0]);
      if (pending?.type === 'image') {
        clearPendingSharePayload();
      }
      setNn({
        busy: false,
        prog: undefined,
        status: undefined,
        k: fold(inferredSubj)[2],
        t: cur?.t || deriveAiNoteTitleFromContent(md, fname || inferredSubj),
        b: md,
      });
      toast('Text extracted from your photo', 'camera');
    } catch (err) {
      progress?.stop();
      if (chargedCost > 0) await refundCredit(uid, chargedCost, 'Extraction failed').catch(() => {});
      setNn({ busy: false, prog: undefined, status: undefined });
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('INSUFFICIENT_CREDITS')) openSheet('lowCredits');
      else toast(toFriendlyError(err, 'Failed to read image.'), 'x');
    } finally {
      progress?.stop();
    }
  },
  ntPick: async () => {
    const N = getS().nn;
    if (!N || N.busy) return;
    const uid = getCurrentUid();
    if (isDemoHarnessMode() || !isLiveSession() || !uid) {
      setNn({ busy: true });
      setTimeout(() => {
        const M = getS().nn;
        if (!M) return;
        setNn({
          busy: false,
          file: 'Chapter_notes_' + foldKey(M.k)[0].replace(/\W+/g, '_') + '.pdf',
          t: M.t || 'Chapter notes — ' + foldKey(M.k)[0],
          b: 'Text extracted from 12 pages. Headings, lists and tables are kept so you can edit before saving.',
        });
      }, 1200);
      return;
    }

    let unsubJob: (() => void) | undefined;
    let progress: ReturnType<typeof startContinuousProgress> | undefined;
    let charged = false;
    const prevFile = N.file;
    const prevPages = N.pages;
    const prevStagedFile = stagedTrackerFile;
    try {
      const picked =
        stagedTrackerFile?.uri && N.file === stagedTrackerFile.name && !N.b
          ? stagedTrackerFile
          : await pickDocumentFile('docsAndPdfs');
      if (!picked) return;

      if (!picked.uri?.trim()) {
        toast('Invalid document selected.', 'x');
        return;
      }
      if ((picked.size || 0) > MAX_FILE_BYTES) {
        toast('Please select a document smaller than 32 MB.', 'x');
        return;
      }

      const quota = await resolveStorageQuotaCheck(uid, picked.size || 0);
      if (!quota.allowed) {
        toast(quota.message || 'Storage limit exceeded.', 'lock');
        return;
      }

      stagedTrackerFile = picked;
      const jobId = `ntjob_${Date.now().toString(36)}`;
      setNn({ busy: true, file: picked.name, prog: 4, status: 'Preparing document…' });
      await deductCredit(uid, CREDIT_COSTS.pdfNote, `PDF Note Extract · ${picked.name}`);
      charged = true;
      progress = startContinuousProgress(prog => {
        setNn({ prog: Math.max(getS().nn?.prog ?? 0, prog) });
      });
      progress.pushExternal(14);
      let resolveJob!: (r: { text: string; pages?: number }) => void;
      let rejectJob!: (err: Error) => void;
      const jobFallback = new Promise<{ text: string; pages?: number }>((r, rej) => {
        resolveJob = r;
        rejectJob = rej;
      });
      unsubJob = subscribeExtractionJob(jobId, snap => {
        if (typeof snap.progress === 'number') {
          progress?.pushExternal(snap.progress);
        }
        setNn({
          ...(snap.status ? { status: snap.status } : {}),
          ...(snap.extracted_title ? { t: getS().nn?.t || snap.extracted_title } : {}),
        });
        if (snap.state === 'Completed' && snap.extracted_text) {
          resolveJob({ text: snap.extracted_text });
        } else if (snap.state === 'Failed') {
          rejectJob(new Error(snap.error || snap.status || 'Document extraction failed on server.'));
        }
      });
      const res = await Promise.race([
        notesExtractDocumentAPI({
          uri: picked.uri,
          name: picked.name,
          mimeType: picked.mimeType,
          jobId,
        }),
        jobFallback,
      ]);
      progress.stop();
      if (!res?.text?.trim()) {
        throw new Error('Could not extract readable text from document.');
      }

      const cur = getS().nn;
      const inferredSubj = inferSubjectFromContent(res.text, foldKey(cur?.k || N.k)[0]);
      setNn({
        busy: false,
        file: picked.name,
        pages: res.pages || 1,
        prog: undefined,
        status: undefined,
        k: fold(inferredSubj)[2],
        t: cur?.t || deriveAiNoteTitleFromContent(res.text, picked.name),
        b: res.text,
      });
      toast('Document extracted & ready to save', 'check');
    } catch (err) {
      progress?.stop();
      stagedTrackerFile = prevStagedFile;
      if (charged) await refundCredit(uid, CREDIT_COSTS.pdfNote, 'Document extraction failed').catch(() => {});
      setNn({ busy: false, file: prevFile, pages: prevPages, prog: undefined, status: undefined });
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('INSUFFICIENT_CREDITS')) openSheet('lowCredits');
      else toast(toFriendlyError(err, 'Failed to extract document.'), 'x');
    } finally {
      progress?.stop();
      unsubJob?.();
    }
  },
  ntFileX: () => {
    stagedTrackerFile = null;
    stagedSourceUrl = undefined;
    setNn({ file: '', b: '', pages: undefined, prog: undefined, status: undefined });
  },
  ntSave: async () => {
    if (savingNewNote) return;
    const N = getS().nn;
    if (!N || !N.t.trim()) return;
    savingNewNote = true;
    try {
      const F = foldKey(N.k);
      const noteId =
        isLiveSession() && !isDemoHarnessMode()
          ? 'note_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 7)
          : 'nt' + ++seq;
      const tags = N.g
        .split(',')
        .map(x => x.trim().replace(/^#/, ''))
        .filter(Boolean);
      const bodyText = (N.b || (N.file ? 'Imported from ' + N.file : 'No content yet')).slice(0, MAX_NOTE_CONTENT_CHARS);
      const note: NtNote = {
        id: noteId,
        s: N.k,
        t: N.t.trim(),
        p: bodyText.split('\n')[0].slice(0, 160),
        d: 'Today',
        ts: Date.now(),
        star: false,
        ups: [],
        tags,
        merged: null,
      };
      setS(s => ({ NT: { ...s.NT, [N.k]: [note, ...notesOf(N.k, s)] } }));
      closeSheet();
      toast(`Saved to ${F[0]} · we’ll watch for updates`, 'check');

      const uid = getCurrentUid();
      if (isLiveSession() && !isDemoHarnessMode() && uid) {
        const pending = getPendingSharePayload();
        const sourceUrl = stagedSourceUrl || pending?.url;
        let fileUrl: string | undefined;
        try {
          if (stagedTrackerFile?.uri) {
            fileUrl = await uploadNoteStorage(stagedTrackerFile.uri, uid, stagedTrackerFile.name).catch(() => undefined);
          }
          await saveCloudNote({
            id: noteId,
            userId: uid,
            title: note.t,
            subject: F[0],
            categoryType: N.k.startsWith('opt:') ? 'optional' : N.k.startsWith('x-') ? 'other' : 'core',
            type: stagedTrackerFile ? 'file' : N.mode === 'cam' || N.mode === 'img' ? 'camera' : N.mode === 'url' ? 'url' : N.mode === 'ai' ? 'langchain' : 'text',
            content: bodyText || note.p,
            fileUrl,
            sourceUrl,
            fileSizeBytes: stagedTrackerFile?.size || 102_400,
            tags,
            isStaged: false,
          });
          stagedTrackerFile = null;
          stagedSourceUrl = undefined;
          clearPendingSharePayload();
        } catch (err) {
          toast(toFriendlyError(err, 'Note saved locally — cloud sync queued.'), 'x');
        }
      }
    } finally {
      savingNewNote = false;
    }
  },
  ntOpt: () => openSheet('trackerOptional', { tall: true }),
  ntOptSet: o => {
    setS({ optional: o ?? null });
    ensureKey('opt:' + o);
    const uid = getCurrentUid();
    if (uid && !isDemoHarnessMode()) {
      setDoc(doc(db, 'users', uid), { optionalSubject: o ?? null }, { merge: true }).catch(() => { });
    }
    closeSheet();
    toast(`Tracking ${o} as your optional`, 'check');
  },
  ntOptCus: (_a, el) => {
    const v = ((el as NtEl | undefined)?.value ?? '').trim();
    if (!v) {
      toast('Type a subject name', 'x');
      return;
    }
    if (!getS().OPTIONALS.includes(v)) setS(s => ({ OPTIONALS: [...s.OPTIONALS, v] }));
    ntHandlers.ntOptSet(v);
  },
  // ---- kept from the first tracker (L8192-L8196) ----
  nsSplit: () => {
    setS({ splitResult: null });
    openSheet('trackerSplitPdf');
  },
  nsSplitGo: async (_a, el) => {
    if (getS().ntSplitBusy) return;
    const uid = getCurrentUid();
    const { selIndex, ranges } = (el ?? {}) as NtEl;
    if (isDemoHarnessMode() || !isLiveSession() || !uid) {
      closeSheet();
      toast('Split into 2 PDFs · saved to your vault', 'scissors');
      return;
    }
    let chargedCost = 0;
    let unsub: (() => void) | undefined;
    let progress: ReturnType<typeof startContinuousProgress> | undefined;
    let recoveryTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      const pdfDocs = getS().DOCS.filter(d => d.k === 'PDF').slice(0, 3);
      const selectedDoc = typeof selIndex === 'number' ? pdfDocs[selIndex] : undefined;
      let picked: PickedFileResult | null = null;

      if (stagedSplitFile?.uri) {
        picked = stagedSplitFile;
      } else if (stagedTrackerFile?.name.toLowerCase().endsWith('.pdf') && (!selectedDoc || stagedTrackerFile.name === selectedDoc.t)) {
        picked = stagedTrackerFile;
      } else if (selectedDoc) {
        const matched = Object.values(getLiveCloudNotesMap()).find(
          rn =>
            rn.fileUrl &&
            Boolean(rn.title) &&
            (rn.title === selectedDoc.t || formatNoteTitle(rn.title) === selectedDoc.t || selectedDoc.t.startsWith(rn.title)),
        );
        if (matched?.fileUrl) {
          if ((matched.fileSizeBytes || 0) > MAX_FILE_BYTES) {
            toast('Please select a document smaller than 32 MB.', 'x');
            return;
          }
          if (matched.fileUrl.startsWith('file://') || matched.fileUrl.startsWith('/')) {
            picked = {
              uri: matched.fileUrl,
              name: selectedDoc.t,
              mimeType: 'application/pdf',
              size: matched.fileSizeBytes || 1024 * 1024,
            };
          } else if (safeFs.isAvailable() && safeFs.CachesDirectoryPath) {
            try {
              setS({ ntSplitBusy: { prog: 2, label: `Preparing ${selectedDoc.t}…` } });
              const resp = await fetch(matched.fileUrl);
              if (resp.ok && typeof resp.arrayBuffer === 'function') {
                const buf = await resp.arrayBuffer();
                const dest = `${safeFs.CachesDirectoryPath}/split_${Date.now()}.pdf`;
                await safeFs.writeFile(dest, bytesToBase64(new Uint8Array(buf)), 'base64');
                picked = {
                  uri: dest.startsWith('file://') ? dest : `file://${dest}`,
                  name: selectedDoc.t,
                  mimeType: 'application/pdf',
                  size: buf.byteLength || matched.fileSizeBytes || 1024 * 1024,
                };
              }
            } catch {
              picked = null;
            }
          }
        }
      }

      if (!picked) {
        setS({ ntSplitBusy: null });
        picked = await pickDocumentFile('pdf');
      }
      if (!picked || !picked.uri?.trim()) {
        setS({ ntSplitBusy: null });
        toast('Select a PDF to split by subject', 'x');
        return;
      }

      // Enforce 32MB cap STRICTLY BEFORE cache / slicePdfPages / deductCredit (no storage quota block on Free/Starter).
      if ((picked.size || 0) > MAX_FILE_BYTES) {
        setS({ ntSplitBusy: null });
        toast('Please select a document smaller than 32 MB.', 'x');
        return;
      }

      const rangeKey = ranges?.trim() ? `_${ranges.trim()}` : '';
      const splitCacheKey = `pdf_split_cache_${uid}_${picked.name}_${picked.size || 0}${rangeKey}`;
      const cached = await cacheManager
        .get<{ chunks?: Record<string, string>; splits?: Array<{ subject: string; content: string }> }>(splitCacheKey)
        .catch(() => null);

      let res: { chunks: Record<string, string>; splits: Array<{ subject: string; content: string }> } | null = null;
      const hasCachedEntries = Boolean(
        cached &&
        ((Array.isArray(cached.splits) && cached.splits.length > 0) ||
          (cached.chunks && Object.keys(cached.chunks).length > 0)),
      );

      if (hasCachedEntries && cached) {
        res = {
          chunks: cached.chunks || {},
          splits: Array.isArray(cached.splits) ? cached.splits : [],
        };
        setS({ ntSplitBusy: { prog: 95, label: 'Loaded chunks from instant cache…' } });
      } else {
        setS({ ntSplitBusy: { prog: 4, label: `Preparing ${picked.name}…` } });
        const sliced = ranges?.trim() ? await slicePdfPages(picked.uri, ranges.trim()) : { uri: picked.uri, sizeBytes: picked.size };
        const effectiveSize = sliced.sizeBytes || picked.size || 1024 * 1024;
        if (effectiveSize > MAX_FILE_BYTES) {
          setS({ ntSplitBusy: null });
          toast('Selected PDF pages exceed the 32 MB limit.', 'x');
          return;
        }
        const { credits } = formatPdfSplitCredits(effectiveSize);
        await deductCredit(uid, credits, `PDF Split · ${picked.name}`);
        chargedCost = credits;
        toast(`Splitting ${picked.name} (${credits} credit${credits === 1 ? '' : 's'})…`, 'scissors');

        const jobId = `split_${Date.now().toString(36)}`;
        progress = startContinuousProgress(prog => {
          const cur = getS().ntSplitBusy;
          setS({ ntSplitBusy: { prog: Math.max(cur?.prog ?? 0, prog), label: cur?.label || `Splitting ${picked!.name}…` } });
        });
        progress.pushExternal(14);
        let resolveSplitJob!: (r: { chunks: Record<string, string>; splits: Array<{ subject: string; content: string }> }) => void;
        let rejectSplitJob!: (err: Error) => void;
        const splitFallback = new Promise<{ chunks: Record<string, string>; splits: Array<{ subject: string; content: string }> }>((r, rej) => {
          resolveSplitJob = r;
          rejectSplitJob = rej;
        });
        unsub = subscribeExtractionJob(jobId, snap => {
          if (typeof snap.progress === 'number') {
            progress?.pushExternal(snap.progress);
          }
          if (snap.status) {
            const cur = getS().ntSplitBusy;
            setS({ ntSplitBusy: { prog: cur?.prog ?? 10, label: snap.status } });
          }
          if (snap.state === 'Completed' && (snap.chunks || snap.splits)) {
            resolveSplitJob({
              chunks: snap.chunks || {},
              splits: Array.isArray(snap.splits) ? snap.splits : [],
            });
          } else if (snap.state === 'Failed') {
            rejectSplitJob(new Error(snap.error || snap.status || 'Split PDF extraction failed on server.'));
          }
        });

        const allFolders = nnSubjects({ FOLDERS: getS().FOLDERS, optional: getS().optional });
        const httpPromise = pdfSplitNotesAPI({
          uri: sliced.uri,
          name: picked.name,
          jobId,
          allowedSubjects: allFolders.map(f => f[0]),
        });

        try {
          res = await Promise.race([httpPromise, splitFallback]);
        } catch (raceErr) {
          if (!isConnectionDropError(raceErr)) {
            throw raceErr;
          }
          setS({ ntSplitBusy: { prog: Math.max(getS().ntSplitBusy?.prog ?? 25, 25), label: 'Reconnecting via cloud channel…' } });
          res = await Promise.race([
            splitFallback,
            new Promise<never>((_, rej) => {
              recoveryTimer = setTimeout(() => rej(new Error('Extraction timed out after connection drop.')), SPLIT_DROP_RECOVERY_MS);
            }),
          ]);
        }
      }

      const entries =
        Array.isArray(res.splits) && res.splits.length > 0
          ? res.splits.filter(item => typeof item?.content === 'string' && item.content.trim().length > 0)
          : Object.entries(res.chunks || {})
            .filter(([, content]) => typeof content === 'string' && content.trim().length > 0)
            .map(([subject, content]) => ({ subject, content }));

      if (entries.length === 0) {
        throw new Error('Could not extract subject notes from PDF.');
      }

      if (!hasCachedEntries) {
        await cacheManager
          .set(splitCacheKey, { chunks: res.chunks || {}, splits: entries }, SPLIT_CACHE_TTL_MS)
          .catch(() => { });
      }

      setS({ ntSplitBusy: { prog: 88, label: 'Saving notes to Tracker…' } });
      const { FOLDERS, optional } = getS();
      const basePdfName = picked.name.replace(/\.pdf$/i, '').trim();
      const createdNotes = await Promise.all(
        entries.map(async item => {
          const rawSubj = (item.subject || '').trim() || 'General Studies';
          const matchedFolder = fold(rawSubj, { FOLDERS, optional });
          const folderName = matchedFolder[0];
          const folderKey = matchedFolder[2];
          const categoryType: 'core' | 'optional' | 'other' = folderKey.startsWith('opt:')
            ? 'optional'
            : folderKey.startsWith('x-')
              ? 'other'
              : 'core';
          const md = getMarkdownContent(item.content).slice(0, MAX_NOTE_CONTENT_CHARS);
          const autoTitle = deriveAiNoteTitleFromContent(md, `${basePdfName} (${folderName})`);
          const title = autoTitle.includes(folderName) ? autoTitle : `${autoTitle} (${folderName})`;
          const noteId = await saveCloudNote({
            userId: uid,
            title,
            subject: folderName,
            categoryType,
            type: 'text',
            content: md,
            isStaged: false,
          });
          const ntItem: NtNote = {
            id: noteId,
            s: folderKey,
            t: title,
            p: md.split('\n')[0].slice(0, 160),
            d: 'Today',
            ts: Date.now(),
            star: false,
            ups: [],
            tags: ['pdf-split'],
            merged: null,
          };
          setS(s => {
            const existing = notesOf(folderKey, s);
            if (existing.some(x => x.id === noteId)) return {};
            return { NT: { ...s.NT, [folderKey]: [ntItem, ...existing] } };
          });
          return {
            id: noteId,
            subject: folderName,
            title,
            snippet: md.replace(/[#*`_]/g, '').slice(0, 90).trim(),
          };
        }),
      );

      progress?.stop();
      stagedSplitFile = null;
      setS({
        splitResult: {
          documentName: picked.name,
          notes: createdNotes,
        },
      });
      if (getS().sheet.key !== 'trackerSplitPdf') {
        closeSheet();
      }
      toast(`Split into ${entries.length} subject note${entries.length === 1 ? '' : 's'} · saved to Tracker`, 'check');
    } catch (err) {
      progress?.stop();
      if (chargedCost > 0) await refundCredit(uid, chargedCost, 'Split PDF failed').catch(() => {});
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('INSUFFICIENT_CREDITS')) openSheet('lowCredits');
      else toast(toFriendlyError(err, 'Could not split PDF.'), 'x');
    } finally {
      if (recoveryTimer) clearTimeout(recoveryTimer);
      progress?.stop();
      unsub?.();
      setS({ ntSplitBusy: null });
    }
  },
  ntAdd: () => openSheet('trackerNewFolder'),
  ntCol: c => setS({ _ntc: c }),
  ntAddGo: (_a, el) => {
    const n = ((el as NtEl | undefined)?.value ?? '').trim();
    if (!n) {
      toast('Give the folder a name', 'x');
      return;
    }
    const c = getS()._ntc || '#6C5DD3';
    const nextFolders = [...getS().FOLDERS, [n, c, 'x-' + n]];
    const customOnlyFolders = nextFolders.filter(item => !isCoreFolder(item));
    const customSubjectNames = customOnlyFolders.map(item => item[0]);
    setS({ FOLDERS: nextFolders, folders: customOnlyFolders });
    const uid = getCurrentUid();
    if (uid && !isDemoHarnessMode()) {
      setDoc(
        doc(db, 'users', uid),
        { customFolders: customOnlyFolders, customSubjects: customSubjectNames },
        { merge: true },
      ).catch(() => { });
    }
    closeSheet();
    toast(`Folder “${n}” created`, 'folder');
    ensureKey('x-' + n);
  },
};

function setNn(p: Partial<NnDraft>): void {
  setS(s => (s.nn ? { nn: { ...s.nn, ...p } } : {}));
}
