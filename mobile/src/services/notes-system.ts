import { collection, doc, getDoc, getDocs, limit, query, updateDoc, where } from 'firebase/firestore';
import { cacheManager } from './cacheManager';
import { db } from './firebase';

export const NOTE_SUBJECTS = [
  'All Subjects',
  'Polity & Governance',
  'History & Culture',
  'Geography & Environment',
  'Economy & Development',
  'Science & Technology',
  'Current Affairs & Compendiums',
  'Ethics & Integrity',
  'General Studies',
] as const;

export type NoteSubject = typeof NOTE_SUBJECTS[number];

export const NOTE_BADGES = [
  'UPSC Prelims 2025',
  'Mains High-Yield',
  'Must Read Core',
  'Quick Revision Synopsis',
  'Monthly Compendium',
  'Standard Reference',
] as const;

const NOTES_SYSTEM_CACHE_KEY = 'notes_system';
const NOTES_SYSTEM_TTL_MS = 12 * 60 * 60 * 1000;

export interface TocItem {
  id: string;
  title: string;
  level: number;
}

export interface AdminNoteItem {
  id: string;
  title: string;
  subject: string;
  category?: string;
  badge?: string;
  description?: string;
  content?: string;
  readTimeMinutes?: number;
  keyTakeaways?: string[];
  tableOfContents?: TocItem[];
  pdfUrl: string;
  contentType?: 'html' | 'pdf';
  keywords?: string[];
  fileName: string;
  fileSizeBytes: number;
  storagePath?: string;
  status: 'published' | 'draft';
  viewCount?: number;
  createdAt: string;
  updatedAt: string;
  uploadedBy?: string;
}

export function cleanHeadingTitle(text: string): string {
  if (!text) return '';
  return text
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&lsquo;|&rsquo;/gi, "'")
    .replace(/&ldquo;|&rdquo;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&ndash;/gi, '-')
    .replace(/&mdash;/gi, '—')
    .replace(/&hellip;/gi, '...')
    .replace(/^#+\s*/g, '')
    .replace(/#{1,6}\s*/g, '')
    .replace(/[*_~`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function slugifyHeading(text: string): string {
  if (!text) return '';
  return text
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, ' ')
    .replace(/&[a-z0-9#]+;/gi, ' ')
    .replace(/#{1,6}\s*/g, ' ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

export async function fetchNotesSystem(forceRefresh = false, publishedOnly = true): Promise<AdminNoteItem[]> {
  if (!forceRefresh && publishedOnly) {
    const cached = await cacheManager.get<AdminNoteItem[]>(NOTES_SYSTEM_CACHE_KEY);
    if (cached && Array.isArray(cached) && cached.length > 0) {
      return cached;
    }
  }
  try {
    const notesRef = collection(db, 'notes_system');
    const q = publishedOnly
      ? query(notesRef, where('status', '==', 'published'), limit(100))
      : query(notesRef, limit(100));
    const snap = await getDocs(q);
    const items: AdminNoteItem[] = [];
    snap.forEach(d => {
      items.push({ ...(d.data() as Omit<AdminNoteItem, 'id'>), id: d.id });
    });
    const sorted = items.sort((a, b) => {
      const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return timeB - timeA;
    });
    if (publishedOnly) {
      cacheManager.set(NOTES_SYSTEM_CACHE_KEY, sorted, NOTES_SYSTEM_TTL_MS).catch(() => {});
    }
    return sorted;
  } catch {
    if (publishedOnly) {
      const stale = await cacheManager.get<AdminNoteItem[]>(NOTES_SYSTEM_CACHE_KEY).catch(() => null);
      if (stale && Array.isArray(stale)) return stale;
    }
    return [];
  }
}

export async function incrementNoteView(noteId: string): Promise<void> {
  try {
    const ref = doc(db, 'notes_system', noteId);
    const snap = await getDoc(ref).catch(() => null);
    const current = snap && snap.exists() ? Number(snap.data()?.viewCount || 0) : 0;
    await updateDoc(ref, {
      viewCount: (Number.isFinite(current) ? current : 0) + 1,
    });
  } catch {
    // Non-fatal
  }
}

export function normalizeNoteContent(content?: string): string {
  if (!content || typeof content !== 'string') return '';
  let res = content
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&lsquo;|&rsquo;/gi, "'")
    .replace(/&ldquo;|&rdquo;/gi, '"')
    .replace(/&ndash;/gi, '–')
    .replace(/&mdash;/gi, '—')
    .replace(/&hellip;/gi, '...')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&nbsp;|&#160;/gi, ' ');

  res = res.replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, (_, c: string) => '\n# ' + c.replace(/<[^>]+>/g, '').trim() + '\n\n');
  res = res.replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, (_, c: string) => '\n## ' + c.replace(/<[^>]+>/g, '').trim() + '\n\n');
  res = res.replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, (_, c: string) => '\n### ' + c.replace(/<[^>]+>/g, '').trim() + '\n\n');
  res = res.replace(/<h4[^>]*>([\s\S]*?)<\/h4>/gi, (_, c: string) => '\n#### ' + c.replace(/<[^>]+>/g, '').trim() + '\n\n');
  res = res.replace(/<h5[^>]*>([\s\S]*?)<\/h5>/gi, (_, c: string) => '\n##### ' + c.replace(/<[^>]+>/g, '').trim() + '\n\n');
  res = res.replace(/<h6[^>]*>([\s\S]*?)<\/h6>/gi, (_, c: string) => '\n###### ' + c.replace(/<[^>]+>/g, '').trim() + '\n\n');
  res = res.replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, c: string) => {
    const cleanLines = c.replace(/<p[^>]*>/gi, '').replace(/<\/p>/gi, '\n').trim().split('\n');
    return '\n' + cleanLines.map((l: string) => '> ' + l.trim()).join('\n') + '\n\n';
  });
  res = res.replace(/<hr\s*\/?>/gi, '\n\n---\n\n');
  res = res.replace(/<a\s+[^>]*href=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, text: string) => `[${text.replace(/<[^>]+>/g, '').trim()}](${href.trim()})`);
  res = res.replace(/<img\s+[^>]*src=["']([^"']*)["'][^>]*\/?>/gi, (_, src: string) => `![](${src.trim()})`);
  res = res.replace(/<li[^>]*>\s*<(?:b|strong)>([\s\S]*?)<\/(?:b|strong)>\s*:?\s*([\s\S]*?)<\/li>/gi, (_, title: string, body: string) => '\n* **' + title.trim() + '**: ' + body.trim());
  res = res.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, item: string) => '\n* ' + item.trim());
  res = res.replace(/<\/?(?:ul|ol)[^>]*>/gi, '\n');
  res = res.replace(/<(?:b|strong)>([\s\S]*?)<\/(?:b|strong)>/gi, (_, text: string) => '**' + text + '**');
  res = res.replace(/<(?:i|em)>([\s\S]*?)<\/(?:i|em)>/gi, (_, text: string) => '*' + text + '*');
  res = res.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_, text: string) => '`' + text + '`');
  res = res.replace(/<\/?(?:mark|span)[^>]*>/gi, '');
  res = res.replace(/<\/p>/gi, '\n\n').replace(/<p[^>]*>/gi, '\n\n').replace(/<br\s*\/?>/gi, '\n');
  res = res.replace(/<\/?(?:div|section|article|header|footer|nav|aside|main|figure|figcaption|table|thead|tbody|tr|td|th)[^>]*>/gi, '\n');
  res = res.replace(/<[^>]+>/g, '');
  res = res.replace(/^>[ \t]*([^\s>])/gm, '> $1');
  res = res.replace(/[ \t]+/g, ' ').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n');
  return res.trim();
}

export function calculateReadTime(text?: string): number {
  if (!text) return 1;
  const clean = normalizeNoteContent(text).replace(/<[^>]+>/g, ' ').replace(/[#*_~`]/g, '').trim();
  const wordCount = clean ? clean.split(/\s+/).length : 0;
  return Math.max(1, Math.ceil(wordCount / 200));
}

export function extractTableOfContents(content?: string): TocItem[] {
  if (!content) return [];
  const normalized = normalizeNoteContent(content);
  const toc: TocItem[] = [];
  const seenIds = new Set<string>();
  let fallbackIndex = 1;
  for (const line of normalized.split('\n')) {
    const match = line.match(/^(#{1,3})\s+(.+)$/);
    if (match) {
      const level = match[1].length;
      const cleanedTitle = cleanHeadingTitle(match[2]);
      if (!cleanedTitle) continue;
      let baseId = slugifyHeading(cleanedTitle);
      if (!baseId) baseId = `section-${fallbackIndex++}`;
      let id = baseId;
      let count = 1;
      while (seenIds.has(id)) id = `${baseId}-${count++}`;
      seenIds.add(id);
      toc.push({ id, title: cleanedTitle, level });
    }
  }
  return toc;
}
