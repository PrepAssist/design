/* global jest */
/**
 * Isolated Cloud Run & website API `fetch` router for E2E tests (`__tests__/e2e/**`).
 * Simulates all backend endpoints (`api.ts`, `credits.ts`, `iap.ts`, Razorpay, RAG, X-Ray, Mains, Quiz)
 * with programmable overrides and HTTP error/402/500 failure injection.
 */

export interface FetchCallRecord {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

export type FetchRouteHandler = (
  req: FetchCallRecord,
) => Promise<{ status?: number; ok?: boolean; body: unknown }> | { status?: number; ok?: boolean; body: unknown };

interface RouteEntry {
  pattern: string | RegExp;
  handler: FetchRouteHandler;
  once?: boolean;
}

function parseBody(raw: unknown): unknown {
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }
  return raw;
}

export function createFetchRouter() {
  const routes: RouteEntry[] = [];
  const calls: FetchCallRecord[] = [];
  const originalFetch = global.fetch;

  const defaultHandler = (req: FetchCallRecord): { status: number; ok: boolean; body: unknown } => {
    const u = req.url;
    if (u.startsWith('file://') || u.startsWith('content://')) {
      return { status: 200, ok: true, body: { size: 1024, type: 'application/pdf' } };
    }
    if (u.includes('/health')) {
      return { status: 200, ok: true, body: { ok: true, status: 'healthy' } };
    }
    if (u.includes('/api/upload/')) {
      return { status: 200, ok: true, body: { success: true, documentId: 'doc_e2e_1', jobId: 'job_e2e_1' } };
    }
    if (u.includes('/api/jobs/')) {
      return { status: 200, ok: true, body: { jobId: 'job_e2e_1', type: 'upload', status: 'completed', retryCount: 0 } };
    }
    if (u.includes('/api/documents/') && u.includes('/status')) {
      return { status: 200, ok: true, body: { documentId: 'doc_e2e_1', status: 'ready', stage: 'indexed', chunks: 12, pages: 8 } };
    }
    if (u.includes('/xray/process-file') || u.includes('/xray/process-newspaper')) {
      return {
        status: 200,
        ok: true,
        body: {
          title: 'Constitutional Remedies & Judicial Review',
          subject: 'Polity',
          extracted_text: 'Article 32 guarantees the right to constitutional remedies and Federalism.',
          dictionary: [{ word: 'Federalism', meaning: 'Constitutional division of powers.' }],
          sentences: [
            {
              sentence: 'Article 32 guarantees the right to constitutional remedies.',
              is_key_insight: true,
              type: 'yellow',
              section_heading: 'Fundamental Rights',
              syllabus_tags: ['Indian Polity', 'Fundamental Rights'],
              pyq_links: ['2020 Prelims'],
              micro_insight: 'Dr Ambedkar called Article 32 the heart and soul.',
              mcq: {
                question: 'Which Article empowers the Supreme Court to issue writs?',
                options: ['Article 14', 'Article 21', 'Article 32', 'Article 226'],
                correct_index: 2,
                explanation: 'Article 32 empowers SC; Article 226 empowers High Courts.',
              },
              current_affairs: [{ title: 'SC Writ Jurisdiction', date: '12 Oct', summary: 'Reaffirmed Art 32 scope', source: 'The Hindu' }],
              references: [{ title: 'Laxmikanth', source: 'Ch. 7', type: 'Book' }],
            },
          ],
        },
      };
    }
    if (u.includes('/xray/query')) {
      return {
        status: 200,
        ok: true,
        body: {
          points: ['Article 32 cannot be suspended except under Art 359.', 'Habeas Corpus applies against private individuals too.'],
          micro_insight: 'Article 32 is part of the Basic Structure.',
          history: 'Kesavananda Bharati (1973)',
        },
      };
    }
    if (u.includes('/api/evaluate')) {
      return {
        status: 200,
        ok: true,
        body: {
          totalScore: 10.5,
          examinerRemark: 'Well-structured answer with landmark Supreme Court cases.',
          rubricScores: { structure: 8, content: 7.5, relevance: 8.5, presentation: 7.5, valueAddition: 7 },
          strengths: ['Cited S.R. Bommai and Kesavananda Bharati'],
          improvementPlan: ['Include Sarkaria and Punchhi Commission observations'],
          modelAnswer: 'Cooperative federalism balances Union coordination with State autonomy.',
        },
      };
    }
    if (u.includes('/quiz/generate-ai') || u.includes('/quiz/finalize-job') || u.includes('/quiz/process-pdf')) {
      return {
        status: 200,
        ok: true,
        body: {
          results: [
            {
              id: 'q_ai_1',
              questionText: 'Consider the following statements regarding Article 32:',
              statements: ['1. It is a Fundamental Right.', '2. It empowers High Courts to issue writs.'],
              options: [
                { id: 'A', text: '1 only' },
                { id: 'B', text: '2 only' },
                { id: 'C', text: 'Both 1 and 2' },
                { id: 'D', text: 'Neither 1 nor 2' },
              ],
              correctOptionId: 'A',
              explanation: 'High Courts derive writ power from Article 226, not Article 32.',
              topic: 'Fundamental Rights',
            },
          ],
        },
      };
    }
    if (u.includes('/quiz/init-extract')) {
      return { status: 200, ok: true, body: { jobId: 'tq_job_1', totalSections: 2, results: [] } };
    }
    if (u.includes('/quiz/process-section')) {
      return {
        status: 200,
        ok: true,
        body: {
          questions: Array.from({ length: 15 }, (_, idx) => ({
            questionText: `Section Question ${idx + 1}`,
            options: [
              { id: 'A', text: 'Opt A' },
              { id: 'B', text: 'Opt B' },
              { id: 'C', text: 'Opt C' },
              { id: 'D', text: 'Opt D' },
            ],
            correctOptionId: 'B',
            explanation: 'Verified UPSC answer key.',
            topic: 'Polity',
          })),
        },
      };
    }
    if (u.includes('/api/extract/url')) {
      return { status: 200, ok: true, body: { text: '# Extracted Editorial\n\nDetailed UPSC analysis.', pageTitle: 'Extracted Editorial' } };
    }
    if (u.includes('/api/extract/advanced/ocr')) {
      return { status: 200, ok: true, body: { text: 'Handwritten Polity Notes: Article 21 due process.' } };
    }
    if (u.includes('/api/extract/advanced/pdf-split')) {
      return {
        status: 200,
        ok: true,
        body: {
          chunks: { Polity: 'Parliamentary committees notes.', Economy: 'Monetary policy framework.' },
          splits: [
            { subject: 'Polity', content: 'Parliamentary committees notes.' },
            { subject: 'Economy', content: 'Monetary policy framework.' },
          ],
        },
      };
    }
    if (u.includes('/api/extract/advanced/pdf') || u.includes('/api/extract/advanced/docx')) {
      return { status: 200, ok: true, body: { text: 'Extracted PDF document body for UPSC revision.', pages: 12 } };
    }
    if (u.includes('/api/notes/merge-updates')) {
      return {
        status: 200,
        ok: true,
        body: { mergedText: '- Updated Cooperative Policy 2025\n- Added 97th Amendment judicial ruling' },
      };
    }
    if (u.includes('/api/notes/generate')) {
      return {
        status: 200,
        ok: true,
        body: { markdownContext: '# Cooperative Federalism\n\n- **Article 263**: Inter-State Council', title: 'Cooperative Federalism' },
      };
    }
    if (u.includes('/api/notes/seed')) {
      return { status: 200, ok: true, body: { success: true } };
    }
    if (u.includes('/api/notes/')) {
      return { status: 200, ok: true, body: { id: 'note_cloud_1' } };
    }
    if (u.includes('/api/rag/query')) {
      return { status: 200, ok: true, body: { answer: 'Synthesized vault answer on Federalism.', sources: [] } };
    }
    if (u.includes('/api/agent')) {
      return { status: 200, ok: true, body: { text: '## UPSC Mentor\n\n- **Article 32** protects Fundamental Rights.' } };
    }
    if (u.includes('/api/mindmaps/generate')) {
      return {
        status: 200,
        ok: true,
        body: {
          mapData: {
            title: 'Fiscal Federalism',
            children: [
              { title: 'Finance Commission', children: ['Article 280'] },
              { title: 'GST Council', children: ['Article 279A'] },
            ],
          },
        },
      };
    }
    if (u.includes('/api/razorpay/order')) {
      return { status: 200, ok: true, body: { id: 'order_e2e_1', amount: 39900, currency: 'INR' } };
    }
    if (u.includes('/api/razorpay/verify') || u.includes('/api/iap/verify')) {
      return { status: 200, ok: true, body: { verified: true, data: { tier: 'pro' } } };
    }
    if (u.includes('/api/email/')) {
      return { status: 200, ok: true, body: { sent: true } };
    }
    return { status: 200, ok: true, body: { ok: true } };
  };

  const mockFn = jest.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method || 'GET').toUpperCase();
    const headers = (init?.headers as Record<string, string>) || {};
    const record: FetchCallRecord = { url, method, headers, body: parseBody(init?.body) };
    calls.push(record);

    const matchIdx = routes.findIndex(r => (typeof r.pattern === 'string' ? url.includes(r.pattern) : r.pattern.test(url)));
    let resPayload: { status?: number; ok?: boolean; body: unknown };
    if (matchIdx >= 0) {
      const entry = routes[matchIdx];
      if (entry.once) routes.splice(matchIdx, 1);
      resPayload = await entry.handler(record);
    } else {
      resPayload = defaultHandler(record);
    }

    const status = resPayload.status ?? 200;
    const ok = resPayload.ok ?? (status >= 200 && status < 300);
    const bodyObj = resPayload.body;
    const textVal = typeof bodyObj === 'string' ? bodyObj : JSON.stringify(bodyObj);

    return {
      ok,
      status,
      json: async () => bodyObj,
      text: async () => textVal,
      blob: async () => ({ size: textVal.length, type: 'application/pdf' }),
      arrayBuffer: async () => new Uint8Array([37, 80, 68, 70]).buffer,
    } as unknown as Response;
  });

  return {
    install(): void {
      global.fetch = mockFn as unknown as typeof fetch;
    },
    restore(): void {
      global.fetch = originalFetch;
    },
    reset(): void {
      routes.length = 0;
      calls.length = 0;
      mockFn.mockClear();
    },
    on(pattern: string | RegExp, handler: FetchRouteHandler, opts?: { once?: boolean }): void {
      routes.unshift({ pattern, handler, once: opts?.once });
    },
    fail(pattern: string | RegExp, status: number, body: unknown, once = true): void {
      routes.unshift({
        pattern,
        once,
        handler: () => ({ status, ok: false, body }),
      });
    },
    reject(pattern: string | RegExp, err: Error, once = true): void {
      routes.unshift({
        pattern,
        once,
        handler: () => {
          throw err;
        },
      });
    },
    calls(): readonly FetchCallRecord[] {
      return calls;
    },
    callsFor(pattern: string | RegExp): FetchCallRecord[] {
      return calls.filter(c => (typeof pattern === 'string' ? c.url.includes(pattern) : pattern.test(c.url)));
    },
  };
}

describe('E2E setup contract: fetchMocks', () => {
  it('routes Cloud Run APIs and supports 402/500 failure injection cleanly', async () => {
    const router = createFetchRouter();
    router.install();
    try {
      const okRes = await fetch('https://prepassist-extractor-848376794933.asia-south1.run.app/api/agent', {
        method: 'POST',
        body: JSON.stringify({ messages: [] }),
      });
      expect(okRes.ok).toBe(true);
      const okJson = (await okRes.json()) as { text: string };
      expect(okJson.text).toContain('Article 32');

      router.fail('/api/agent', 402, { detail: 'Insufficient credits' }, true);
      const failRes = await fetch('https://prepassist-extractor-848376794933.asia-south1.run.app/api/agent', {
        method: 'POST',
      });
      expect(failRes.status).toBe(402);
      expect(failRes.ok).toBe(false);
    } finally {
      router.restore();
    }
  });
});
