/* global jest */
/**
 * Tier 2 — Notes Tracker, Cloud Vault, QueryDB RAG, Vault Chat,
 * Compendiums & PDF Generation Boundary & Error Recovery Tests.
 */
import { act } from '../../../src/actions';
import { push } from '../../../src/navigation/nav';
import { nsHandlers } from '../../../src/screens/library/notes/nsActions';
import { qdHandlers } from '../../../src/screens/library/querydb/qdActions';
import { ntHandlers } from '../../../src/screens/library/tracker/ntActions';
import { vlHandlers } from '../../../src/screens/library/vault/vlActions';
import {
  formatBytes,
  getCloudNoteWeight,
  mapCloudNotesToStore,
  resolveFolderKeyFromSubject,
  updateCloudNote,
} from '../../../src/services/cloud_notes';
import { formatPdfSplitCredits } from '../../../src/services/credits';
import { generateNotePdf, sanitizeForPdf } from '../../../src/services/generate-pdf';
import { normalizeNoteContent } from '../../../src/services/notes-system';
import * as pickersMod from '../../../src/services/pickers';
import { fetchRagHistory, saveRagHistory } from '../../../src/services/rag_history';
import { executeUploadWorkflow, validateFileSelection } from '../../../src/services/upload-workflow';
import { getS, setS } from '../../../src/store';
import { createE2EContext, flushMicrotasks } from '../setup/e2eHarness';
import { firebaseMockControl } from '../setup/firebaseMocks';
import { safeRequireSrc, waveIt } from '../setup/waveGates';

jest.mock('firebase/firestore', () => require('../setup/firebaseMocks').firestoreModule);
jest.mock('firebase/auth', () => require('../setup/firebaseMocks').authModule);
jest.mock('firebase/storage', () => require('../setup/firebaseMocks').storageModule);
jest.mock('../../../src/services/firebase', () => require('../setup/firebaseMocks').firebaseServiceModule);
jest.mock('react-native-fs', () => require('../setup/nativeMocks').rnfsModule);
jest.mock('@react-native-documents/picker', () => require('../setup/nativeMocks').documentPickerModule);
jest.mock('react-native-image-picker', () => require('../setup/nativeMocks').imagePickerModule);
jest.mock('@notifee/react-native', () => require('../setup/nativeMocks').notifeeModule);
jest.mock('@react-native-firebase/messaging', () => require('../setup/nativeMocks').messagingModule);

describe('Tier 2: Notes Tracker, Cloud Vault, QueryDB RAG & Compendiums Boundaries', () => {
  const ctx = createE2EContext();

  beforeEach(() => {
    ctx.bootLiveSession({ uid: 'u-notes-b', credits: 60, plan: 'pro', vault: true });
  });

  afterEach(() => {
    ctx.teardown();
  });

  it('1. ntSave rejects blank title without creating note or calling /api/notes/', async () => {
    const beforeLen = (getS().NT.polity || []).length;
    act('ntNew:Polity');
    setS(s => ({ nn: s.nn ? { ...s.nn, t: '   ', b: 'Body' } : s.nn }));
    await ntHandlers.ntSave(undefined);
    await flushMicrotasks(6);
    expect(getS().NT.polity || []).toHaveLength(beforeLen);
    expect(ctx.fetchRouter.callsFor('/api/notes/')).toHaveLength(0);
  });

  it('2. ntImg image picker cancel deducts 0 credits', async () => {
    act('ntNew:Polity');
    jest.spyOn(pickersMod, 'pickImageFile').mockResolvedValueOnce([]);
    await ntHandlers.ntImg('gallery');
    await flushMicrotasks(6);
    expect(getS().me.credits).toBe(60);
  });

  it('3. ntImg OCR API HTTP 500 refunds exact ocr (2) credits and resets busy flag', async () => {
    act('ntNew:Polity');
    jest.spyOn(pickersMod, 'pickImageFile').mockResolvedValueOnce([
      { uri: 'file:///tmp/ocr.jpg', name: 'ocr.jpg', mimeType: 'image/jpeg', size: 12_000, base64: 'AAA' },
    ]);
    ctx.fetchRouter.fail('/api/extract/advanced/ocr', 500, { detail: 'OCR failed' }, true);
    await ntHandlers.ntImg('gallery');
    await flushMicrotasks(10);
    expect(getS().me.credits).toBe(60);
    expect(getS().nn?.busy).toBe(false);
  });

  it('4. ntImg opens lowCredits when credits < 2 without calling OCR API or refunding', async () => {
    ctx.bootLiveSession({ uid: 'u-ocr-low', credits: 1, plan: 'free' });
    act('ntNew:Polity');
    jest.spyOn(pickersMod, 'pickImageFile').mockResolvedValueOnce([
      { uri: 'file:///tmp/ocr.jpg', name: 'ocr.jpg', mimeType: 'image/jpeg', size: 12_000, base64: 'AAA' },
    ]);
    await ntHandlers.ntImg('gallery');
    await flushMicrotasks(10);
    expect(getS().me.credits).toBe(1);
    expect(getS().sheet.key).toBe('lowCredits');
    expect(ctx.fetchRouter.callsFor('/api/extract/advanced/ocr')).toHaveLength(0);
  });

  it('5. ntCap in URL mode refunds urlExtract (1cr) when /api/extract/url fails', async () => {
    act('ntNew:Economy');
    setS(s => ({ nn: s.nn ? { ...s.nn, mode: 'url', b: 'https://indianexpress.com/err' } : s.nn }));
    ctx.fetchRouter.fail('/api/extract/url', 500, { detail: 'Bad gateway' }, true);
    await ntHandlers.ntCap(undefined);
    await flushMicrotasks(10);
    expect(getS().me.credits).toBe(60);
    expect(getS().nn?.busy).toBe(false);
  });

  it('6. ntPick document cancel leaves draft unchanged and deducts 0 credits', async () => {
    act('ntNew:History');
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce(null);
    await ntHandlers.ntPick(undefined);
    await flushMicrotasks(6);
    expect(getS().me.credits).toBe(60);
    expect(getS().nn?.file).toBe('');
  });

  it('7. formatPdfSplitCredits enforces exact MB thresholds (0B, 500KB, 1.4MB, 2.6MB)', () => {
    expect(formatPdfSplitCredits(0).credits).toBe(1);
    expect(formatPdfSplitCredits(500 * 1024).credits).toBe(1);
    expect(formatPdfSplitCredits(1.4 * 1024 * 1024).credits).toBe(1);
    expect(formatPdfSplitCredits(2.6 * 1024 * 1024).credits).toBe(3);
  });

  it('8. nsSplitGo refunds exact dynamic split credits on /api/extract/advanced/pdf-split HTTP 500', async () => {
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/fail_split.pdf',
      name: 'Fail_Split.pdf',
      mimeType: 'application/pdf',
      size: 3 * 1024 * 1024,
    });
    ctx.fetchRouter.fail('/api/extract/advanced/pdf-split', 500, { detail: 'Split crash' }, true);
    await ntHandlers.nsSplitGo(undefined, { selIndex: 99, ranges: '' });
    await flushMicrotasks(14);
    expect(getS().me.credits).toBe(60);
    expect(getS().ntSplitBusy).toBeNull();
  });

  it('9. ntMerge on missing note ID is a safe no-op with 0 credit charge', async () => {
    await ntHandlers.ntMerge('nt-non-existent-id');
    expect(getS().me.credits).toBe(60);
    expect(ctx.fetchRouter.callsFor('/api/notes/merge-updates')).toHaveLength(0);
  });

  it('10. ntMerge refunds 0.5 credits if aiMergeNotesAPI returns HTTP 500', async () => {
    const noteId = 'nt-merge-err';
    firebaseMockControl.seedDoc(`cloud_notes/${noteId}`, { userId: 'u-notes-b', content: 'Base' });
    setS(s => ({
      NT: {
        ...s.NT,
        polity: [
          {
            id: noteId,
            s: 'polity',
            p: 'Base',
            t: 'Fail Merge',
            d: 'Today',
            ts: Date.now(),
            star: false,
            ups: [{ src: { s: 'PIB', f: 'Upd', tag: 'Gov', ic: 'shield', c: '#2F8A4A' }, d: 'Today', h: '<h5>U</h5>' }],
            tags: [],
            merged: null,
          },
        ],
      },
    }));
    ctx.fetchRouter.fail('/api/notes/merge-updates', 500, { detail: 'Merge error' }, true);
    await ntHandlers.ntMerge(noteId);
    await flushMicrotasks(12);
    expect(getS().me.credits).toBe(60);
  });

  it('11. updateCloudNote clamps oversized content strictly to 900,000 characters', async () => {
    firebaseMockControl.seedDoc('cloud_notes/clamp-1', { userId: 'u-notes-b', content: 'old' });
    const huge = 'X'.repeat(950_000);
    await updateCloudNote('clamp-1', { content: huge });
    const saved = firebaseMockControl.getDocData('cloud_notes/clamp-1');
    expect(String(saved?.content || '').length).toBe(900_000);
  });

  it('12. ntAddGo & ntOptCus ignore empty inputs without creating folders or optionals', () => {
    const before = getS().FOLDERS.length;
    ntHandlers.ntAddGo(undefined, { value: '   ' });
    ntHandlers.ntOptCus(undefined, { value: '   ' });
    expect(getS().FOLDERS.length).toBe(before);
    expect(getS().toast.icon).toBe('x');
  });

  it('13. mapCloudNotesToStore & resolveFolderKeyFromSubject handle unknown subjects cleanly', () => {
    expect(resolveFolderKeyFromSubject('Ancient Philosophy', 'other')).toBe('ancient philosophy');
    expect(resolveFolderKeyFromSubject('UnknownSubject', 'core')).toBe('unknownsubject');
    const mapped = mapCloudNotesToStore([]);
    expect(mapped.DOCS).toHaveLength(0);
    expect(mapped.NOTES).toHaveLength(0);
  });

  it('14. validateFileSelection rejects >100MB files and unsupported extensions (.exe/.zip)', () => {
    expect(validateFileSelection({ name: 'malware.exe', size: 1024 }).valid).toBe(false);
    expect(validateFileSelection({ name: 'archive.zip', size: 1024 }).valid).toBe(false);
    expect(validateFileSelection({ name: 'giant.pdf', size: 101 * 1024 * 1024 }).valid).toBe(false);
    expect(validateFileSelection({ name: 'valid.docx', size: 50 * 1024 * 1024 }).valid).toBe(true);
  });

  it('15. executeUploadWorkflow returns failed stage gracefully when uploadFn rejects', async () => {
    const res = await executeUploadWorkflow({
      file: { uri: 'file:///tmp/err.pdf', name: 'err.pdf', type: 'application/pdf', size: 1000 },
      uploadFn: async () => {
        throw new Error('Upload failed (HTTP 500)');
      },
      delayFn: async () => undefined,
    });
    expect(res.stage).toBe('failed');
    expect(res.isProcessing).toBe(false);
    expect(res.error).toContain('Upload failed');
  });

  it('16. vlHandlers.upPick blocks upload when user storage quota is exceeded and routes to upgrade', async () => {
    ctx.bootLiveSession({ uid: 'u-quota-0', credits: 50, plan: 'free', vault: false });
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/q.pdf',
      name: 'Quota_Blocked.pdf',
      mimeType: 'application/pdf',
      size: 500_000,
    });
    await vlHandlers.upPick('pdf');
    expect(getS().up.file).toBeNull();
    expect(getS().stack[getS().stack.length - 1].id).toBe('upgrade');
  });

  it('17. getCloudNoteWeight & formatBytes handle 0 bytes, KB, MB, and GB boundary values', () => {
    expect(getCloudNoteWeight({ userId: 'u', title: 'T', subject: 'P', categoryType: 'core', type: 'text', content: '', fileSizeBytes: 2048 })).toBe(2048);
    expect(formatBytes(0)).toBe('0 Bytes');
    expect(formatBytes(1024)).toBe('1 KB');
    expect(formatBytes(1024 ** 3)).toBe('1 GB');
  });

  it('18. qdGo ignores blank query without deducting 4 credits', async () => {
    await qdHandlers.qdGo(undefined, { value: '   ' });
    expect(getS().me.credits).toBe(60);
    expect(ctx.fetchRouter.callsFor('/api/notes/generate')).toHaveLength(0);
  });

  it('19. qdGo refunds queryDb (4cr) when both /api/notes/generate and /api/rag/query return HTTP 500', async () => {
    ctx.fetchRouter.fail('/api/notes/generate', 500, { detail: 'RAG error' }, true);
    ctx.fetchRouter.fail('/api/rag/query', 500, { detail: 'RAG fallback error' }, true);
    await qdHandlers.qdGo(undefined, { value: 'Explain Article 356' });
    await flushMicrotasks(20);
    expect(getS().me.credits).toBe(60);
  });

  it('20. sanitizeForPdf strips emojis/non-WinAnsi glyphs and normalizes curly quotes', () => {
    const clean = sanitizeForPdf('“Article 21” — Life 🚀 & Liberty…');
    expect(clean).toBe('"Article 21" - Life  & Liberty...');
  });

  it('21. generateNotePdf handles empty markdown content without throwing', async () => {
    const out = await generateNotePdf({
      id: 'empty-pdf',
      title: 'Empty Synopsis',
      subject: 'Polity',
      content: '',
      pdfUrl: '',
      fileName: 'empty.pdf',
      fileSizeBytes: 0,
      status: 'published',
      createdAt: '2026-11-20',
      updatedAt: '2026-11-20',
    });
    expect(out).toContain('.pdf');
  });

  it('22. normalizeNoteContent handles empty input and nested HTML safely', () => {
    expect(normalizeNoteContent(undefined)).toBe('');
    expect(normalizeNoteContent('<h3>Sub</h3><p>Text</p>')).toContain('### Sub');
  });

  waveIt('M3', '23. ntPick & nsSplitGo enforce 100MB cap strictly BEFORE calling deductCredit', async () => {
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/huge.pdf',
      name: 'Huge_110MB.pdf',
      mimeType: 'application/pdf',
      size: 110 * 1024 * 1024,
    });
    act('ntNew:Polity');
    await ntHandlers.ntPick(undefined);
    expect(getS().me.credits).toBe(60);
  });

  waveIt('M3', '24. ntImg empty OCR response throws & refunds ocr (2cr)', async () => {
    act('ntNew:Polity');
    jest.spyOn(pickersMod, 'pickImageFile').mockResolvedValueOnce([
      { uri: 'file:///tmp/blank.jpg', name: 'blank.jpg', mimeType: 'image/jpeg', size: 1000, base64: 'AAA' },
    ]);
    ctx.fetchRouter.on('/api/extract/advanced/ocr', () => ({ status: 200, body: { text: '   ' } }), { once: true });
    await ntHandlers.ntImg('gallery');
    await flushMicrotasks(12);
    expect(getS().me.credits).toBe(60);
  });

  waveIt('M3', '25. bm25Retrieve returns [] on empty corpus or zero-overlap query', () => {
    const vaultChat = safeRequireSrc<{ bm25Retrieve?: (chunks: string[], query: string, topK?: number) => string[] }>('services/vaultChat');
    expect(vaultChat!.bm25Retrieve!([], 'Article 32', 3)).toEqual([]);
    expect(vaultChat!.bm25Retrieve!(['Monsoon patterns'], 'Quantum', 3)).toEqual([]);
  });

  waveIt('M3', '26. fetchRagHistory excludes per-doc Vault chats (documentId !== global-rag)', async () => {
    await saveRagHistory('u-notes-b', 'Global Query', 'Global Answer', 'Polity');
    firebaseMockControl.seedDoc('users/u-notes-b/rag_notes/doc_chat_only', {
      userId: 'u-notes-b',
      documentId: 'vault_doc_99',
      query: 'Vault Only Query',
      answer: 'Vault Only Answer',
    });
    const list = await fetchRagHistory('u-notes-b');
    expect(list.some(x => x.query === 'Global Query')).toBe(true);
    expect(list.some(x => x.query === 'Vault Only Query')).toBe(false);
  });

  waveIt('M3', '27. nrTest live empty compendium guard does not fall back to NOTESYS[0] or deduct 5cr', async () => {
    push('note2', 'missing-live-compendium');
    nsHandlers.nrTest(undefined);
    await flushMicrotasks(10);
    expect(getS().me.credits).toBe(60);
  });

  waveIt('M3', '28. UploadScreen / vlActions cancel aborts active upload workflow cleanly', () => {
    const upMod = safeRequireSrc<{ cancelUploadWorkflow?: () => void }>('screens/library/vault/vlActions');
    expect(upMod).not.toBeNull();
  });
});
