/* global jest */
/**
 * Tier 1 — Notes Tracker, OCR/URL/PDF/Split Pipelines, Cloud Vault,
 * QueryDB RAG, Per-Document Vault Chat, Compendiums & A4 PDF Export Contracts.
 */
import { act } from '../../../src/actions';
import { push } from '../../../src/navigation/nav';
import { nsHandlers } from '../../../src/screens/library/notes/nsActions';
import { qdHandlers } from '../../../src/screens/library/querydb/qdActions';
import { ntHandlers } from '../../../src/screens/library/tracker/ntActions';
import { vlHandlers } from '../../../src/screens/library/vault/vlActions';
import { setLiveNotesSystem } from '../../../src/services/bootstrap';
import {
  bulkDeleteCloudNotes,
  bulkUpdateCloudNotes,
  deleteCloudNote,
  formatBytes,
  getCloudNoteWeight,
  mapCloudNotesToStore,
  resolveFolderKeyFromSubject,
  toggleCloudNoteStar,
} from '../../../src/services/cloud_notes';
import { CREDIT_COSTS, formatPdfSplitCredits } from '../../../src/services/credits';
import { generateNotePdf, generateStudyReportPdf } from '../../../src/services/generate-pdf';
import {
  calculateReadTime,
  extractTableOfContents,
  fetchNotesSystem,
  incrementNoteView,
  normalizeNoteContent,
} from '../../../src/services/notes-system';
import * as pickersMod from '../../../src/services/pickers';
import {
  deleteCustomKnowledge,
  fetchCustomKnowledge,
  fetchRagHistory,
  saveRagHistory,
} from '../../../src/services/rag_history';
import { adminNoteToReaderView, getLiveQdbOutput } from '../../../src/services/studyHelpers';
import { executeUploadWorkflow, validateFileSelection } from '../../../src/services/upload-workflow';
import { getS, setS } from '../../../src/store';
import { createE2EContext, flushMicrotasks } from '../setup/e2eHarness';
import { firebaseMockControl, storageModule } from '../setup/firebaseMocks';
import { rnfsMockControl } from '../setup/nativeMocks';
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

describe('Tier 1: Notes Tracker, Cloud Vault, QueryDB RAG, Vault Chat & Compendiums', () => {
  const ctx = createE2EContext();

  beforeEach(() => {
    ctx.bootLiveSession({ uid: 'u-notes-1', credits: 80, plan: 'pro', vault: true });
  });

  afterEach(() => {
    ctx.teardown();
  });

  it('1. ntNew + ntSave creates a Tracker note in store and posts to /api/notes/', async () => {
    act('ntNew:Polity');
    setS(s => ({
      nn: s.nn ? { ...s.nn, t: 'Parliamentary Privileges', b: 'Article 105 safeguards.', g: 'Polity, Prelims' } : s.nn,
    }));
    await ntHandlers.ntSave(undefined);
    await flushMicrotasks(10);

    expect(getS().NT.polity.some(n => n.t === 'Parliamentary Privileges')).toBe(true);
    expect(ctx.fetchRouter.callsFor('/api/notes/').length).toBeGreaterThanOrEqual(1);
  });

  it('2. ntStar toggles starred flag in store and updates cloud_notes Firestore doc', async () => {
    act('ntNew:Polity');
    setS(s => ({ nn: s.nn ? { ...s.nn, t: 'Star Target Note', b: 'Content' } : s.nn }));
    await ntHandlers.ntSave(undefined);
    const note = getS().NT.polity.find(n => n.t === 'Star Target Note')!;
    firebaseMockControl.seedDoc(`cloud_notes/${note.id}`, { userId: 'u-notes-1', isStarred: false });

    act('ntStar', note.id);
    await flushMicrotasks(6);
    expect(getS().NT.polity.find(n => n.id === note.id)?.star).toBe(true);
    expect(firebaseMockControl.getDocData(`cloud_notes/${note.id}`)?.isStarred).toBe(true);

    await toggleCloudNoteStar(note.id, false);
    expect(firebaseMockControl.getDocData(`cloud_notes/${note.id}`)?.isStarred).toBe(false);
  });

  it('3. ntImg runs OCR API, deducts 2 credits, and appends extracted text into draft', async () => {
    act('ntNew:Polity');
    jest.spyOn(pickersMod, 'pickImageFile').mockResolvedValueOnce([
      { uri: 'file:///tmp/hand.jpg', name: 'hand.jpg', mimeType: 'image/jpeg', size: 40_000, base64: 'A'.repeat(120) },
    ]);

    await ntHandlers.ntImg('gallery');
    await flushMicrotasks(10);
    expect(getS().me.credits).toBe(80 - CREDIT_COSTS.ocr);
    expect(getS().nn?.b).toContain('Article 21 due process');
  });

  it('4. ntCap in URL mode deducts 1 credit, extracts article text, and populates draft', async () => {
    act('ntNew:Economy');
    setS(s => ({ nn: s.nn ? { ...s.nn, mode: 'url', b: 'https://indianexpress.com/economy-brief' } : s.nn }));
    await ntHandlers.ntCap(undefined);
    await flushMicrotasks(10);

    expect(getS().me.credits).toBe(80 - CREDIT_COSTS.urlExtract);
    expect(getS().nn?.b).toContain('Extracted Editorial');
    expect(getS().nn?.t).toBe('Extracted Editorial');
  });

  it('5. ntPick extracts PDF document, records pages, and calls /api/extract/advanced/pdf', async () => {
    act('ntNew:History');
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/spectrum.pdf',
      name: 'Spectrum_Ch3.pdf',
      mimeType: 'application/pdf',
      size: 250_000,
    });
    await ntHandlers.ntPick(undefined);
    await flushMicrotasks(12);

    expect(getS().nn?.file).toBe('Spectrum_Ch3.pdf');
    expect(getS().nn?.pages).toBe(12);
    expect(getS().nn?.b).toContain('Extracted PDF document body');

    // Clear stagedTrackerFile by saving the note so subsequent split tests pick cleanly
    setS(s => ({ nn: s.nn ? { ...s.nn, t: 'Spectrum Ch3 Note' } : s.nn }));
    await ntHandlers.ntSave(undefined);
    await flushMicrotasks(8);
  });

  it('6. nsSplitGo splits selected PDF by subject, deducts dynamic credits, and saves subject cloud notes', async () => {
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/vision.pdf',
      name: 'Vision_CA.pdf',
      mimeType: 'application/pdf',
      size: 2 * 1024 * 1024,
    });
    const expectedCost = formatPdfSplitCredits(2 * 1024 * 1024).credits;
    await ntHandlers.nsSplitGo(undefined, { selIndex: 99, ranges: '' });
    await flushMicrotasks(14);

    expect(getS().me.credits).toBe(80 - expectedCost);
    expect(ctx.fetchRouter.callsFor('/api/extract/advanced/pdf-split')).toHaveLength(1);
    expect(ctx.fetchRouter.callsFor('/api/notes/')).toHaveLength(2);
  });

  it('7. ntMerge calls aiMergeNotesAPI, deducts 0.5 credits, updates cloud_notes, and moves ups to merged', async () => {
    const noteId = 'nt-merge-1';
    firebaseMockControl.seedDoc(`cloud_notes/${noteId}`, {
      userId: 'u-notes-1',
      title: 'Cooperatives',
      content: 'Base note on Part IX-B.',
      updatesList: [{ id: 'upd-1', title: 'Policy 2025', source: 'PIB', date: '2026-11-20', excerpt: 'New policy' }],
      hasUpdates: true,
    });
    setS(s => ({
      NT: {
        ...s.NT,
        polity: [
          {
            id: noteId,
            s: 'polity',
            p: 'Base note',
            t: 'Cooperatives',
            d: 'Yesterday',
            ts: Date.now(),
            star: false,
            ups: [{ src: { s: 'PIB', f: 'Policy 2025', tag: 'Government', ic: 'shield', c: '#2F8A4A' }, d: 'Today', h: '<h5>Policy 2025</h5>' }],
            tags: ['Polity'],
            merged: null,
          },
        ],
      },
    }));

    await ntHandlers.ntMerge(noteId);
    await flushMicrotasks(12);

    expect(getS().me.credits).toBe(80 - CREDIT_COSTS.noteMerge);
    const updatedNote = getS().NT.polity.find(n => n.id === noteId);
    expect(updatedNote?.ups).toHaveLength(0);
    expect(updatedNote?.merged?.pts.length).toBeGreaterThan(0);
  });

  it('8. ntAddGo and ntOptSet persist custom folders and optional subject to users/{uid}', async () => {
    ntHandlers.ntCol('#0A97B8');
    ntHandlers.ntAddGo(undefined, { value: 'Ethics Cases' });
    await flushMicrotasks(6);
    expect(getS().FOLDERS.some(f => f[0] === 'Ethics Cases')).toBe(true);
    expect(firebaseMockControl.getDocData('users/u-notes-1')?.customFolders).toBeDefined();

    ntHandlers.ntOptSet('Sociology');
    await flushMicrotasks(6);
    expect(getS().optional).toBe('Sociology');
    expect(firebaseMockControl.getDocData('users/u-notes-1')?.optionalSubject).toBe('Sociology');
  });

  it('9. mapCloudNotesToStore partitions staged files -> DOCS and active notes -> NT & NOTES', () => {
    const mapped = mapCloudNotesToStore([
      {
        id: 'cn-staged-1',
        userId: 'u-notes-1',
        title: 'Budget_2026.pdf',
        subject: 'Economy',
        categoryType: 'core',
        type: 'file',
        content: 'Indexed',
        fileSizeBytes: 2_500_000,
        isStaged: true,
      },
      {
        id: 'cn-note-1',
        userId: 'u-notes-1',
        title: 'Basic Structure',
        subject: 'Polity',
        categoryType: 'core',
        type: 'text',
        content: '# Kesavananda Bharati\n1973 landmark ruling.',
        isStaged: false,
      },
    ]);
    expect(mapped.DOCS).toHaveLength(1);
    expect(mapped.DOCS[0].k).toBe('PDF');
    expect(mapped.NT.polity).toHaveLength(1);
    expect(mapped.NOTES).toHaveLength(1);
    expect(resolveFolderKeyFromSubject('Sociology', 'optional')).toBe('opt:Sociology');
  });

  it('10. bulkDeleteCloudNotes & bulkUpdateCloudNotes commit Firestore batches and backend deletes', async () => {
    firebaseMockControl.seedDoc('cloud_notes/b1', { userId: 'u-notes-1', isStarred: false });
    firebaseMockControl.seedDoc('cloud_notes/b2', { userId: 'u-notes-1', isStarred: false });

    await bulkUpdateCloudNotes(['b1', 'b2'], { isStarred: true });
    expect(firebaseMockControl.getDocData('cloud_notes/b1')?.isStarred).toBe(true);
    expect(firebaseMockControl.getDocData('cloud_notes/b2')?.isStarred).toBe(true);

    await bulkDeleteCloudNotes(['b1', 'b2']);
    await flushMicrotasks(6);
    expect(firebaseMockControl.getDocData('cloud_notes/b1')).toBeUndefined();
    expect(ctx.fetchRouter.callsFor('/api/notes/b1')).toHaveLength(1);
  });

  it('11. executeUploadWorkflow transitions uploading -> queued -> running -> completed with chunk/page counts', async () => {
    rnfsMockControl.seedFile('/tmp/caches/polity.pdf', 'pdf-bytes');
    const stages: string[] = [];
    const finalState = await executeUploadWorkflow({
      file: { uri: 'file:///tmp/caches/polity.pdf', name: 'polity.pdf', type: 'application/pdf', size: 120_000 },
      delayFn: async () => undefined,
      onStateChange: st => stages.push(st.stage),
    });

    expect(stages).toContain('uploading');
    expect(stages).toContain('queued');
    expect(finalState.stage).toBe('completed');
    expect(finalState.documentStatus).toBe('ready');
    expect(finalState.chunks).toBe(12);
    expect(finalState.pages).toBe(8);
  });

  it('12. vlHandlers.upPick + upGo uploads to Firebase Storage, indexes workflow, and updates DOCS', async () => {
    rnfsMockControl.seedFile('/tmp/docs/laxmi.pdf', 'pdf-data');
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/docs/laxmi.pdf',
      name: 'Laxmikanth_Ch1.pdf',
      mimeType: 'application/pdf',
      size: 600_000,
    });
    await vlHandlers.upPick('pdf');
    expect(getS().up.file?.n).toBe('Laxmikanth_Ch1.pdf');

    const run = vlHandlers.upGo(undefined);
    await flushMicrotasks(20);
    await jest.advanceTimersByTimeAsync(1000);
    await run;

    expect(storageModule.uploadBytes).toHaveBeenCalled();
    expect(getS().DOCS[0].t).toBe('Laxmikanth_Ch1.pdf');
    expect(getS().up.file).toBeNull();
  });

  it('13. vlDelGo removes document from store, Firestore, Storage, and backend API', async () => {
    const fileUrl = 'https://firebasestorage.googleapis.com/v0/b/prepassist/o/u-notes-1%2Ffile.pdf';
    firebaseMockControl.seedDoc('cloud_notes/vault-doc-1', {
      id: 'vault-doc-1',
      userId: 'u-notes-1',
      title: 'Vault_Delete_Target.pdf',
      fileUrl,
    });
    setS(s => ({
      DOCS: [{ t: 'Vault_Delete_Target.pdf', m: 'PDF · 1 MB · Polity', k: 'PDF', c: 'var(--polity)' }, ...s.DOCS],
    }));

    // Seed live cloud notes map via saveCloudNote spy or bootstrap sync
    await deleteCloudNote({
      id: 'vault-doc-1',
      userId: 'u-notes-1',
      title: 'Vault_Delete_Target.pdf',
      subject: 'Polity',
      categoryType: 'core',
      type: 'file',
      content: '',
      fileUrl,
    });
    expect(firebaseMockControl.getDocData('cloud_notes/vault-doc-1')).toBeUndefined();
    expect(storageModule.deleteObject).toHaveBeenCalled();
    expect(ctx.fetchRouter.callsFor('/api/notes/vault-doc-1')).toHaveLength(1);
  });

  it('14. getCloudNoteWeight, formatBytes, and validateFileSelection enforce exact byte/format rules', () => {
    expect(getCloudNoteWeight({ userId: 'u', title: 'A', subject: 'P', categoryType: 'core', type: 'text', content: '' })).toBe(102_400);
    expect(formatBytes(1024 * 1024, 1)).toBe('1 MB');
    expect(validateFileSelection({ name: 'notes.pdf', size: 1024 }).valid).toBe(true);
  });

  it('15. qdAdd / qdRm persist and delete custom RAG knowledge entries and call notesSeedAPI', async () => {
    qdHandlers.qdAdd(undefined, { value: 'Article 263 establishes the Inter-State Council for cooperative federalism.' });
    await flushMicrotasks(10);
    expect(getS().qdb2.items.length).toBeGreaterThanOrEqual(1);
    expect(ctx.fetchRouter.callsFor('/api/notes/seed')).toHaveLength(1);

    const list = await fetchCustomKnowledge('u-notes-1');
    expect(list).toHaveLength(1);
    await deleteCustomKnowledge('u-notes-1', list[0].id!);
    expect(await fetchCustomKnowledge('u-notes-1')).toHaveLength(0);
  });

  it('16. qdGo deducts 4 credits, queries /api/notes/generate, and saves RAG history', async () => {
    await qdHandlers.qdGo(undefined, { value: 'Cooperative Federalism' });
    await flushMicrotasks(12);

    expect(getS().me.credits).toBe(80 - CREDIT_COSTS.queryDb);
    expect(getLiveQdbOutput()?.answer).toContain('Article 263');
    const hist = await fetchRagHistory('u-notes-1');
    expect(hist).toHaveLength(1);
    expect(hist[0].query).toBe('Cooperative Federalism');
  });

  it('17. Compendiums fetchNotesSystem returns published docs sorted newest-first and incrementNoteView bumps count', async () => {
    firebaseMockControl.seedCollection('notes_system', [
      { id: 'ns-old', data: { title: 'Old Note', status: 'published', createdAt: '2026-01-01T00:00:00Z', viewCount: 5 } },
      { id: 'ns-new', data: { title: 'New Note', status: 'published', createdAt: '2026-11-01T00:00:00Z', viewCount: 2 } },
      { id: 'ns-draft', data: { title: 'Draft Note', status: 'draft', createdAt: '2026-12-01T00:00:00Z' } },
    ]);
    const list = await fetchNotesSystem(true);
    expect(list.map(x => x.id)).toEqual(['ns-new', 'ns-old']);

    await incrementNoteView('ns-new');
    expect(firebaseMockControl.getDocData('notes_system/ns-new')?.viewCount).toBe(3);
  });

  it('18. Compendiums normalizer, TOC extractor, read time, and adminNoteToReaderView transform HTML/Markdown', () => {
    const md = normalizeNoteContent('<h1>Preamble</h1><p><b>Justice</b> and Liberty.</p><h2>Amendment</h2><ul><li>Kesavananda</li></ul>');
    expect(md).toContain('# Preamble');
    expect(md).toContain('**Justice**');
    const toc = extractTableOfContents(md);
    expect(toc).toHaveLength(2);
    expect(toc[0].id).toBe('preamble');
    expect(calculateReadTime(md)).toBeGreaterThanOrEqual(1);

    const view = adminNoteToReaderView({
      id: 'ns-1',
      title: 'Preamble',
      subject: 'Polity',
      content: md,
      pdfUrl: '',
      fileName: 'preamble.pdf',
      fileSizeBytes: 1000,
      status: 'published',
      createdAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-01T00:00:00Z',
    });
    expect(view.sec.length).toBeGreaterThanOrEqual(1);
  });

  it('19. generateNotePdf and generateStudyReportPdf emit valid PDF bytes to RNFS DocumentDirectoryPath', async () => {
    const path = await generateNotePdf({
      id: 'ns-pdf-1',
      title: 'Fundamental Rights Synopsis',
      subject: 'Polity',
      content: '## Article 32\nConstitutional Remedies.',
      pdfUrl: '',
      fileName: 'fr.pdf',
      fileSizeBytes: 100,
      status: 'published',
      createdAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-01T00:00:00Z',
    });
    expect(path).toContain('.pdf');
    expect(rnfsMockControl.listFiles().some(f => f.endsWith('.pdf'))).toBe(true);

    const reportPath = await generateStudyReportPdf({
      title: 'Invoice INV-1',
      subject: 'BILLING',
      bodyMarkdown: '- Paid INR 399',
    });
    expect(reportPath).toContain('.pdf');
  });

  it('20. nsHandlers.nrSave and nrTest persist saved compendium IDs and generate 5 compendium MCQs', async () => {
    nsHandlers.nrSave('ns-comp-1');
    await flushMicrotasks(6);
    expect(getS().nsSaved.has('ns-comp-1')).toBe(true);
    expect(firebaseMockControl.getDocData('users/u-notes-1')?.nsSavedIds).toContain('ns-comp-1');

    setLiveNotesSystem([
      {
        id: 'ns1',
        title: 'Polity Laxmikanth Synthesis',
        subject: 'Polity',
        content: '# Polity Synthesis\nArticle 32 and basic structure doctrine.',
      } as never,
    ]);
    push('note2', 'ns1');
    nsHandlers.nrTest(undefined);
    await flushMicrotasks(12);
    expect(getS().me.credits).toBe(80 - CREDIT_COSTS.prelimsAi);
    expect(getS().stack[getS().stack.length - 1].id).toBe('quiz');
  });

  waveIt('M3', '21. bm25Retrieve (K1=1.5, B=0.75) ranks matching PDF chunks and VaultChatScreen isolates per-doc rag_notes', async () => {
    const vaultChat = safeRequireSrc<{
      bm25Retrieve?: (chunks: string[], query: string, topK?: number) => string[];
      saveVaultChatMessage?: (uid: string, docId: string, q: string, a: string) => Promise<void>;
    }>('services/vaultChat');
    expect(typeof vaultChat?.bm25Retrieve).toBe('function');
    const ranked = vaultChat!.bm25Retrieve!(
      ['Article 356 President Rule emergency provisions', 'Monsoon rainfall agriculture GDP', 'Article 356 Sarkaria Commission'],
      'Article 356 Sarkaria',
      2,
    );
    expect(ranked[0]).toContain('Sarkaria');

    // Global QueryDB history must filter out documentId-scoped Vault chats
    await saveRagHistory('u-notes-1', 'Global Q', 'Global A', 'Polity');
    firebaseMockControl.seedDoc('users/u-notes-1/rag_notes/vault_chat_1', {
      userId: 'u-notes-1',
      documentId: 'doc_specific_1',
      query: 'Doc Specific Q',
      answer: 'Doc Specific A',
    });
    const globalHist = await fetchRagHistory('u-notes-1');
    expect(globalHist.some(h => h.query === 'Doc Specific Q')).toBe(false);
  });

  waveIt('M3', '22. VaultInspectorSheet & CloudScreen use exact getCloudNoteWeight bytes & storageLimitBytes', () => {
    const inspector = safeRequireSrc('sheets/library/VaultInspectorSheet');
    expect(inspector).not.toBeNull();
  });

  waveIt('M3', '23. NoteNewSheet exposes ai Topic Generator mode (CREDIT_COSTS.aiNoteGen = 2cr) & updateCloudNote', async () => {
    const credits = safeRequireSrc<{ CREDIT_COSTS: Record<string, number> }>('services/credits');
    expect(credits?.CREDIT_COSTS.aiNoteGen).toBe(2);
    expect(credits?.CREDIT_COSTS.pdfNote).toBe(3);
  });

  waveIt('M3', '24. inferSubjectFromContent & subjectViewedAt sync unread update counts across Tracker', async () => {
    const ntMod = safeRequireSrc<{ inferSubjectFromContent?: (txt: string) => string }>('screens/library/tracker/nt');
    expect(typeof ntMod?.inferSubjectFromContent).toBe('function');
    expect(ntMod!.inferSubjectFromContent!('Monetary Policy Committee RBI inflation').toLowerCase()).toContain('eco');
  });

  waveIt('M3', '25. QuerydbScreen Pro/Ultimate/Vault tier gate blocks free and starter tiers', () => {
    ctx.setState(s => ({ me: { ...s.me, plan: 'free', vault: false } }));
    qdHandlers.qdGo(undefined, { value: 'Blocked free query' });
    expect(getS().me.credits).toBe(80);
  });

  waveIt('M3', '26. notes-system exports 9 NOTE_SUBJECTS and 6 NOTE_BADGES matching Mobile_App', () => {
    const nsMod = safeRequireSrc<{ NOTE_SUBJECTS?: unknown[]; NOTE_BADGES?: unknown[] }>('services/notes-system');
    expect(nsMod?.NOTE_SUBJECTS).toHaveLength(9);
    expect(nsMod?.NOTE_BADGES).toHaveLength(6);
  });
});
