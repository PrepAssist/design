import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  query,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { auth, db, storage } from './firebase';
import { safeFs as FileSystem } from './safeFs';
import { API_BASE_URL, deleteBackendNoteAPI } from './api';
import { getMarkdownContent, formatNoteTitle, markdownToRichHtml } from './normalize-content';
import { formatDateShort, formatTimeAgo } from './session';
import type { NtNote } from '../store/slices/library';
import type { DocsItem, NotesItem } from '../data/notes';
import type { NtValueItemUpsItem } from '../data/tracker';

export type NoteType = 'text' | 'file' | 'camera' | 'url' | 'langchain';

export interface CloudNoteUpdate {
  id?: string;
  title?: string;
  source?: string;
  date?: string;
  excerpt?: string;
  content?: string;
  imageUrl?: string;
  type?: string;
}

export interface CloudNote {
  id?: string;
  userId: string;
  title: string;
  subject: string;
  categoryType: 'core' | 'optional' | 'other';
  type: NoteType;
  content: string;
  fileUrl?: string;
  sourceUrl?: string;
  size?: number;
  fileSizeBytes?: number;
  tags?: string[];
  createdAt?: number;
  lastSyncedAt?: number;
  disableUpdates?: boolean;
  isStaged?: boolean;
  isStarred?: boolean;
  is_starred?: boolean;
  isMerged?: boolean;
  lastMergedTimestamp?: number;
  lastIgnoredTimestamp?: number;
  hasUpdates?: boolean;
  updatesList?: CloudNoteUpdate[];
  ignoredUpdateIds?: string[];
  mergedSources?: {
    title: string;
    source: string;
    date: string;
    excerpt?: string;
    content?: string;
    imageUrl?: string;
  }[];
  isExtracting?: boolean;
  jobId?: string;
}

export const uploadNoteStorage = async (uri: string, userId: string, fileName: string): Promise<string> => {
  const ext = fileName.split('.').pop() || 'pdf';
  const cleanName = `${userId}/${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${ext}`;
  const storageRef = ref(storage, `cloud_vault/${cleanName}`);

  const rawPath = uri.startsWith('file://') ? uri.replace('file://', '') : uri;
  const decodedPath = decodeURIComponent(rawPath);
  let filePath = '';
  if (await FileSystem.exists(decodedPath)) filePath = decodedPath;
  else if (await FileSystem.exists(rawPath)) filePath = rawPath;
  else if (uri.startsWith('content://')) filePath = uri;
  else throw new Error('File no longer exists on device. Please select the document again.');

  const fetchTarget = filePath.startsWith('content://') || filePath.startsWith('file://') ? filePath : `file://${filePath}`;
  const response = await fetch(fetchTarget);
  const blob = await response.blob();
  await uploadBytes(storageRef, blob);
  return getDownloadURL(storageRef);
};

export const saveCloudNote = async (note: CloudNote): Promise<string> => {
  const noteId = note.id || 'local_' + Date.now().toString(36);
  const token = await auth.currentUser?.getIdToken();
  let sanitizedContent = getMarkdownContent(note.content || '');
  if (sanitizedContent.length > 900_000) sanitizedContent = sanitizedContent.substring(0, 900_000);

  const payload = {
    ...note,
    content: sanitizedContent,
    id: noteId,
    createdAt: note.createdAt || Date.now(),
  };

  const res = await fetch(`${API_BASE_URL}/api/notes/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { detail?: unknown; error?: string; message?: string };
    const errMsg =
      typeof err.detail === 'string'
        ? err.detail
        : err.error || err.message || "Couldn't save your note to the cloud. Please try again.";
    throw new Error(errMsg);
  }

  const data = (await res.json()) as { id?: string };
  return data.id || noteId;
};

function cleanUpdateSource(source?: string): string {
  return (source || '').replace(/\s*\(Chunks\s*\d+\s*-\s*\d+\)\s*/gi, ' ').replace(/\s{2,}/g, ' ').trim();
}

export function sanitizeNoteUpdates(note: CloudNote): { sanitized: CloudNote; dirty: boolean } {
  if (note.disableUpdates) {
    const hadUpdates = Boolean(note.hasUpdates || (note.updatesList && note.updatesList.length > 0));
    return {
      sanitized: hadUpdates ? { ...note, updatesList: [], hasUpdates: false } : note,
      dirty: hadUpdates,
    };
  }
  const isMerged = Boolean(note.isMerged);
  const ignoredSet = new Set(note.ignoredUpdateIds || []);

  let dirty = false;
  const originalList = note.updatesList || [];
  const seenIds = new Set<string>();
  const seenContentKeys = new Set<string>();
  const filteredList = originalList
    .filter(u => {
      if (isMerged) {
        const src = (u.source || '').toLowerCase();
        const title = (u.title || '').toLowerCase();
        if (
          u.type === 'vault' ||
          src.includes('raw notes') ||
          src.includes('user upload') ||
          src.includes('vault') ||
          title.includes('[personal vault]') ||
          title.includes('[vault data]')
        ) {
          dirty = true;
          return false;
        }
      }
      if (u.id && ignoredSet.has(u.id)) {
        dirty = true;
        return false;
      }
      const cleanExcerpt = (u.excerpt || u.content || '').trim().toLowerCase().slice(0, 160);
      if (cleanExcerpt.includes('document processed and indexed into vector rag repository')) {
        dirty = true;
        return false;
      }
      if (u.id) {
        if (seenIds.has(u.id)) {
          dirty = true;
          return false;
        }
        seenIds.add(u.id);
      }
      const cleanSrc = cleanUpdateSource(u.source).toLowerCase();
      const cleanTitle = (u.title || '').trim().toLowerCase();
      const contentKey = `${cleanTitle}|${cleanSrc}|${cleanExcerpt}`;
      if (seenContentKeys.has(contentKey)) {
        dirty = true;
        return false;
      }
      seenContentKeys.add(contentKey);
      return true;
    })
    .map(u => {
      const cleaned = cleanUpdateSource(u.source);
      if (u.source && cleaned !== u.source) {
        dirty = true;
        return { ...u, source: cleaned };
      }
      return u;
    });

  const cappedList = filteredList.slice(0, 50);
  const shouldHaveUpdates = cappedList.length > 0;
  if (dirty || note.hasUpdates !== shouldHaveUpdates || cappedList.length !== originalList.length) {
    return {
      sanitized: { ...note, updatesList: cappedList, hasUpdates: shouldHaveUpdates },
      dirty: true,
    };
  }
  return { sanitized: note, dirty: false };
}

function normalizeNoteDocs(snapDocs: Array<{ id: string; data: () => Record<string, unknown> }>): CloudNote[] {
  const existing: CloudNote[] = [];
  for (const docSnap of snapDocs) {
    const data = docSnap.data();
    let content = typeof data.content === 'string' ? data.content : '';
    if (content.length > 900_000) content = content.substring(0, 900_000);
    const rawNote = { id: docSnap.id, ...data, content } as CloudNote;
    const { sanitized, dirty } = sanitizeNoteUpdates(rawNote);
    existing.push(sanitized);
    if (dirty && sanitized.id) {
      updateDoc(doc(db, 'cloud_notes', sanitized.id), {
        updatesList: sanitized.updatesList || [],
        hasUpdates: Boolean(sanitized.hasUpdates),
      }).catch(() => {});
    }
  }
  return existing.sort((a, b) => (typeof b.createdAt === 'number' ? b.createdAt : 0) - (typeof a.createdAt === 'number' ? a.createdAt : 0));
}

export const fetchCloudNotes = async (userId: string): Promise<CloudNote[]> => {
  const q = query(collection(db, 'cloud_notes'), where('userId', '==', userId));
  const snap = await getDocs(q);
  return normalizeNoteDocs(snap.docs);
};

export const subscribeCloudNotes = (userId: string, callback: (notes: CloudNote[]) => void): (() => void) => {
  const q = query(collection(db, 'cloud_notes'), where('userId', '==', userId));
  return onSnapshot(
    q,
    snap => {
      callback(normalizeNoteDocs(snap.docs));
    },
    () => {},
  );
};

export const deleteCloudNote = async (note: CloudNote): Promise<void> => {
  if (note.fileUrl && (note.fileUrl.includes('firebasestorage') || note.fileUrl.includes('google'))) {
    try {
      const qSame = query(collection(db, 'cloud_notes'), where('fileUrl', '==', note.fileUrl));
      const snap = await getDocs(qSame);
      if (snap.docs.length <= 1) {
        const fileRef = ref(storage, note.fileUrl);
        await deleteObject(fileRef);
      }
    } catch {
      // Storage cleanup is non-fatal
    }
  }
  if (note.id) {
    await deleteDoc(doc(db, 'cloud_notes', note.id));
    await deleteBackendNoteAPI(note.id);
  }
};

export const bulkDeleteCloudNotes = async (noteIds: string[]): Promise<void> => {
  if (noteIds.length === 0) return;
  const batch = writeBatch(db);
  noteIds.forEach(id => batch.delete(doc(db, 'cloud_notes', id)));
  await batch.commit();
  noteIds.forEach(id => {
    deleteBackendNoteAPI(id).catch(() => {});
  });
};

export const bulkUpdateCloudNotes = async (noteIds: string[], payload: Partial<CloudNote>): Promise<void> => {
  if (noteIds.length === 0) return;
  const batch = writeBatch(db);
  noteIds.forEach(id => batch.update(doc(db, 'cloud_notes', id), payload as Record<string, unknown>));
  await batch.commit();
};

export const updateCloudNote = async (noteId: string, payload: Partial<CloudNote>): Promise<void> => {
  if (!noteId) return;
  const next: Record<string, unknown> = { ...payload };
  if (typeof payload.content === 'string') {
    next.content = payload.content.slice(0, 900_000);
  }
  await updateDoc(doc(db, 'cloud_notes', noteId), next);
};

export const toggleCloudNoteStar = async (noteId: string, star: boolean): Promise<void> => {
  await updateDoc(doc(db, 'cloud_notes', noteId), { isStarred: star, is_starred: star });
};

export const ignoreCloudNoteUpdate = async (
  noteId: string,
  updateId: string,
  remainingUpdates: CloudNoteUpdate[],
  existingIgnoredIds: string[] = [],
): Promise<void> => {
  const cleanRemaining = JSON.parse(JSON.stringify(remainingUpdates)) as CloudNoteUpdate[];
  const nextIgnored = updateId
    ? Array.from(new Set([...existingIgnoredIds, updateId]))
    : existingIgnoredIds;
  await updateDoc(doc(db, 'cloud_notes', noteId), {
    updatesList: cleanRemaining,
    hasUpdates: cleanRemaining.length > 0,
    ...(updateId ? { ignoredUpdateIds: nextIgnored } : {}),
    ...(cleanRemaining.length === 0 ? { lastIgnoredTimestamp: Date.now() } : {}),
  });
};

export const ignoreAllCloudNoteUpdates = async (
  noteId: string,
  updateIds: string[],
  existingIgnoredIds: string[] = [],
): Promise<void> => {
  const nextIgnored = Array.from(new Set([...existingIgnoredIds, ...updateIds]));
  await updateDoc(doc(db, 'cloud_notes', noteId), {
    updatesList: [],
    hasUpdates: false,
    ...(updateIds.length > 0 ? { ignoredUpdateIds: nextIgnored } : {}),
    lastIgnoredTimestamp: Date.now(),
  });
};

export const getCloudNoteWeight = (n: CloudNote): number => n.fileSizeBytes || n.size || 102_400;

export const formatBytes = (bytes: number, decimals = 2): string => {
  if (!bytes || bytes <= 0) return '0 Bytes';
  const k = 1024;
  const dm = Math.max(0, decimals);
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
};

const FOLDER_BY_SUBJECT: Record<string, string> = {
  polity: 'polity',
  governance: 'polity',
  history: 'history',
  geography: 'geo',
  economy: 'eco',
  economics: 'eco',
  environment: 'env',
  'art & culture': 'art',
  art: 'art',
  'science & tech': 'snt',
  science: 'snt',
};

const COLOR_BY_FOLDER: Record<string, string> = {
  polity: 'var(--polity)',
  history: 'var(--history)',
  geo: 'var(--geo)',
  eco: 'var(--eco)',
  env: 'var(--env)',
  snt: 'var(--snt)',
  art: 'var(--ethics)',
};

export function resolveFolderKeyFromSubject(subject: string, categoryType?: string): string {
  const lower = (subject || '').trim().toLowerCase();
  if (categoryType === 'optional') return 'opt:' + subject;
  if (FOLDER_BY_SUBJECT[lower]) return FOLDER_BY_SUBJECT[lower];
  for (const [k, v] of Object.entries(FOLDER_BY_SUBJECT)) {
    if (lower.includes(k)) return v;
  }
  return lower.startsWith('opt:') ? lower : lower || 'polity';
}

function extractPreviewLine(content: string): string {
  const clean = getMarkdownContent(content)
    .replace(/^#+\s+/gm, '')
    .replace(/[*_`>-]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.slice(0, 140) || 'Synced study note';
}

export function mapCloudNotesToStore(cloudNotes: CloudNote[]): {
  NT: Record<string, readonly NtNote[]>;
  DOCS: DocsItem[];
  NOTES: NotesItem[];
  rawMap: Record<string, CloudNote>;
} {
  const nt: Record<string, NtNote[]> = {};
  const docs: DocsItem[] = [];
  const homeNotes: NotesItem[] = [];
  const rawMap: Record<string, CloudNote> = {};

  for (const note of cloudNotes) {
    const id = note.id || '';
    if (id) rawMap[id] = note;
    const fKey = resolveFolderKeyFromSubject(note.subject, note.categoryType);
    const createdAt = typeof note.createdAt === 'number' ? note.createdAt : Date.now();
    const preview = extractPreviewLine(note.content);

    if (note.isStaged || note.type === 'file') {
      const lowerTitle = (note.title || '').toLowerCase();
      const lowerUrl = (note.fileUrl || '').toLowerCase();
      const isImg = /\.(jpg|jpeg|png|webp|heic)$/.test(lowerTitle) || /\.(jpg|jpeg|png|webp|heic)$/.test(lowerUrl);
      const kind = isImg ? 'JPG' : lowerTitle.endsWith('.docx') ? 'DOC' : 'PDF';
      const sizeStr = formatBytes(getCloudNoteWeight(note), 1);
      docs.push({
        t: formatNoteTitle(note.title || 'Uploaded Document'),
        m: `${kind} · ${sizeStr} · ${note.subject || 'Vault'}`,
        k: kind,
        c: COLOR_BY_FOLDER[fKey] || 'var(--polity)',
      });
    }

    if (!note.isStaged) {
      const rawUpdates = !note.disableUpdates && Array.isArray(note.updatesList) ? note.updatesList : [];
      const ups: NtValueItemUpsItem[] = rawUpdates.map(u => {
        const cleanedSource = cleanUpdateSource(u.source) || 'Current Affairs';
        const srcLower = cleanedSource.toLowerCase();
        const isVault = srcLower.includes('vault') || srcLower.includes('raw');
        const isPib = srcLower.includes('pib');
        const isXray = srcLower.includes('xray') || srcLower.includes('x-ray');
        const rawBody = (u.content || u.excerpt || '').trim();
        const normalizedBody = rawBody.includes('\n')
          ? rawBody
          : rawBody.replace(/\s+(#{1,6}\s+)/g, '\n\n$1').replace(/\s+(-\s+\*\*)/g, '\n$1');
        return {
          src: {
            s: cleanedSource,
            f: u.title || 'Related Update',
            tag: isVault ? 'Raw Notes' : isPib ? 'Government Source' : isXray ? 'X-Ray Reading' : 'Update',
            ic: isVault ? 'db' : isPib ? 'shield' : isXray ? 'xray' : 'globe',
            c: isVault ? '#8A4FD3' : isPib ? '#2F8A4A' : isXray ? '#C99B1A' : '#1B8AD3',
          },
          d: u.date || formatDateShort(createdAt),
          h: markdownToRichHtml(normalizedBody),
        };
      });

      if (!nt[fKey]) nt[fKey] = [];
      nt[fKey].push({
        id: id || `nt_${createdAt}`,
        s: fKey,
        t: formatNoteTitle(note.title || 'Untitled Note'),
        p: preview,
        d: formatDateShort(createdAt),
        ts: createdAt,
        star: Boolean(note.isStarred ?? note.is_starred),
        ups,
        tags: Array.isArray(note.tags) ? note.tags : [],
        merged: note.isMerged
          ? {
              n: Math.max(1, Array.isArray(note.mergedSources) ? note.mergedSources.length : 1),
              at: formatDateShort(note.lastMergedTimestamp || createdAt),
              pts: (Array.isArray(note.mergedSources) ? note.mergedSources : []).map(m => m.title || m.source).filter(Boolean).slice(0, 4),
            }
          : null,
      });

      if (homeNotes.length < 12) {
        homeNotes.push({
          id: id || `n_${createdAt}`,
          s: fKey,
          t: formatNoteTitle(note.title || 'Untitled Note'),
          b: preview,
          when: formatTimeAgo(createdAt),
        });
      }
    }
  }

  return { NT: nt, DOCS: docs, NOTES: homeNotes, rawMap };
}
