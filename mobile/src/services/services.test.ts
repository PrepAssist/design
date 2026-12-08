import AsyncStorage from '@react-native-async-storage/async-storage';
import safeStorage from './safeStorage';
import { calculateStorageLimit, formatPdfSplitCredits } from './credits';
import { calculateContinuousProgress } from './progress';
import { cleanHtmlTagsToMarkdown, getMarkdownContent, markdownToRichHtml } from './normalize-content';
import { sanitizeNoteUpdates } from './cloud_notes';
import { convertSeriesQuestionsToQuizItems, normalizeCorrectOptionId, stripQuestionPrefix } from './quiz';
import { parseShareUrlToPayload } from './shareIntent';

describe('core production services', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await safeStorage.clear();
  });

  test('safeStorage stores small keys normally and chunks payloads >150KB', async () => {
    await safeStorage.setItem('small_key', 'hello');
    expect(await safeStorage.getItem('small_key')).toBe('hello');

    const huge = 'X'.repeat(320 * 1024);
    await safeStorage.setItem('big_key', huge);
    expect(AsyncStorage.multiSet).toHaveBeenCalled();
    expect(await safeStorage.getItem('big_key')).toBe(huge);

    await safeStorage.removeItem('big_key');
    expect(AsyncStorage.multiRemove).toHaveBeenCalled();
  });

  test('credits quota & PDF split pricing calculations match production specs', () => {
    expect(calculateStorageLimit({ tier: 'free' })).toBe(0);
    expect(calculateStorageLimit({ tier: 'free', hasCloudNotes: true })).toBe(1024 * 1024 * 1024);
    expect(calculateStorageLimit({ tier: 'pro' })).toBe(1024 * 1024 * 1024);
    expect(calculateStorageLimit({ tier: 'ultimate' })).toBe(2 * 1024 * 1024 * 1024);

    expect(formatPdfSplitCredits(500 * 1024).credits).toBe(1);
    expect(formatPdfSplitCredits(4.6 * 1024 * 1024).credits).toBe(5);
  });

  test('continuous progress curve increases monotonically without premature stalling', () => {
    const p0 = calculateContinuousProgress(0);
    const p2 = calculateContinuousProgress(2.5);
    const p15 = calculateContinuousProgress(15);
    const p95 = calculateContinuousProgress(95);
    const p240 = calculateContinuousProgress(240);
    expect(p0).toBe(0);
    expect(p2).toBeCloseTo(12, 1);
    expect(p15).toBeCloseTo(28, 1);
    expect(p95).toBeGreaterThan(p15);
    expect(p240).toBeGreaterThan(97);
    expect(p240).toBeLessThanOrEqual(98.8);
  });

  test('normalize-content cleans HTML, Python dicts, and emits valid RichText HTML', () => {
    expect(cleanHtmlTagsToMarkdown('<h3>Polity</h3><p><b>Art 32</b> remedy.</p>')).toContain('### Polity');
    const rich = markdownToRichHtml('## Rights\n- **Writ**: Habeas Corpus');
    expect(rich).toContain('<h4>Rights</h4>');
    expect(rich).toContain('<b>Writ</b>');
    expect(getMarkdownContent("{'Topic': 'Monetary Policy'}")).toContain('Topic');
  });

  test('cloud_notes sanitizeNoteUpdates drops ignored and stale vault updates', () => {
    const { sanitized, dirty } = sanitizeNoteUpdates({
      id: 'n1',
      userId: 'u1',
      title: 'Note',
      subject: 'Polity',
      categoryType: 'core',
      type: 'text',
      content: 'Body',
      isMerged: true,
      ignoredUpdateIds: ['u2'],
      updatesList: [
        { id: 'u1', source: 'Raw Notes - Vault', title: '[Personal Vault] Old' },
        { id: 'u2', source: 'PIB', title: 'Ignored update' },
        { id: 'u3', source: 'The Hindu', title: 'Fresh editorial' },
      ],
    });
    expect(dirty).toBe(true);
    expect(sanitized.updatesList).toHaveLength(1);
    expect(sanitized.updatesList?.[0].id).toBe('u3');
    expect(sanitized.hasUpdates).toBe(true);
  });

  test('sanitizeNoteUpdates strips (Chunks 0-0) and deduplicates repeated updates with different ids', () => {
    const { sanitized, dirty } = sanitizeNoteUpdates({
      id: 'n2',
      userId: 'u1',
      title: 'Note 2',
      subject: 'Polity',
      categoryType: 'core',
      type: 'text',
      content: 'Body',
      updatesList: [
        { id: 'c1', source: 'Raw Notes - User Upload (Chunks 0-0)', title: '[Personal Vault] Screenshot', excerpt: 'Document processed and indexed' },
        { id: 'c2', source: 'Raw Notes - User Upload (Chunks 0-0)', title: '[Personal Vault] Screenshot', excerpt: 'Document processed and indexed' },
        { id: 'c3', source: 'Raw Notes - User Upload (Chunks 0-0)', title: '[Personal Vault] Screenshot', excerpt: 'Document processed and indexed' },
      ],
    });
    expect(dirty).toBe(true);
    expect(sanitized.updatesList).toHaveLength(1);
    expect(sanitized.updatesList?.[0].source).toBe('Raw Notes - User Upload');
  });

  test('sanitizeNoteUpdates drops RAG indexing status stub updates', () => {
    const { sanitized, dirty } = sanitizeNoteUpdates({
      id: 'n3',
      userId: 'u1',
      title: 'Note 3',
      subject: 'Polity',
      categoryType: 'core',
      type: 'text',
      content: 'Body',
      updatesList: [
        {
          id: 'stub1',
          source: 'Raw Notes - User Upload (Chunks 0-0)',
          title: '[Personal Vault] Screenshot',
          excerpt: 'Document processed and indexed into vector RAG repository. - **Document ID**: 6c9848a0',
        },
        { id: 'real1', source: 'The Hindu', title: 'Delimitation', excerpt: 'Constitutional governance update' },
      ],
    });
    expect(dirty).toBe(true);
    expect(sanitized.updatesList).toHaveLength(1);
    expect(sanitized.updatesList?.[0].id).toBe('real1');
  });

  test('sanitizeNoteUpdates preserves remaining updates after a single merge', () => {
    const { sanitized, dirty } = sanitizeNoteUpdates({
      id: 'n4',
      userId: 'u1',
      title: 'Note 4',
      subject: 'Polity',
      categoryType: 'core',
      type: 'text',
      content: 'Body',
      lastMergedTimestamp: Date.now(),
      mergedSources: [{ title: 'Earlier merge', source: 'PIB', date: '2026-12-04' }],
      ignoredUpdateIds: ['m1'],
      updatesList: [
        { id: 'm1', source: 'PIB', title: 'Earlier merge', date: '2026-12-04' },
        { id: 'r1', source: 'Raw Notes - User Upload', title: 'Handwritten Note', date: '2026-08-01' },
        { id: 'h1', source: 'The Hindu', title: 'Delimitation', date: '2026-08-07' },
      ],
    });
    expect(dirty).toBe(true);
    expect(sanitized.updatesList).toHaveLength(2);
    expect(sanitized.updatesList?.map(u => u.id)).toEqual(['r1', 'h1']);
    expect(sanitized.hasUpdates).toBe(true);
  });

  test('quiz normalizers strip question numbers and map web option schemas', () => {
    expect(stripQuestionPrefix('Q. 12: Which Article applies?')).toBe('Which Article applies?');
    expect(normalizeCorrectOptionId('(B)')).toBe('B');
    const converted = convertSeriesQuestionsToQuizItems([
      {
        questionText: '1. Consider Article 21:',
        options: [
          { id: 'a', text: 'First' },
          { id: 'b', text: 'Second' },
          { id: 'c', text: 'Third' },
          { id: 'd', text: 'Fourth' },
        ],
        correctOptionId: 'c',
        explanation: 'Maneka Gandhi case.',
      },
    ]);
    expect(converted[0].a).toBe(2);
    expect(converted[0].o[2]).toBe('Third');
  });

  test('shareIntent parses deep links, web URLs, and file URIs', () => {
    const linkPayload = parseShareUrlToPayload('https://thehindu.com/opinion/editorial.');
    expect(linkPayload?.type).toBe('link');
    expect(linkPayload?.url).toBe('https://thehindu.com/opinion/editorial');

    const pdfPayload = parseShareUrlToPayload('file:///tmp/laxmikanth%20notes.pdf');
    expect(pdfPayload?.type).toBe('document');
    expect(pdfPayload?.files?.[0].name).toBe('laxmikanth notes.pdf');
  });
});
