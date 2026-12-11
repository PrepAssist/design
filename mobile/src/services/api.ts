import { auth } from './firebase';
import { safeFs as FileSystem } from './safeFs';
import { getMarkdownContent } from './normalize-content';

export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_EXTRACTOR_API_URL ||
  'https://prepassist-extractor-848376794933.asia-south1.run.app'
).replace(/\/+$/, '');

const DERIVED_WEBSITE_URL = process.env.EXPO_PUBLIC_API_URL
  ? process.env.EXPO_PUBLIC_API_URL.replace(/\/api\/?$/, '')
  : '';

export const WEBSITE_BASE_URL = (
  process.env.EXPO_PUBLIC_WEBSITE_URL ||
  DERIVED_WEBSITE_URL ||
  'https://dashboard.prepassist.in'
).replace(/\/+$/, '');

export interface RNUploadFile {
  uri: string;
  name: string;
  type: string;
}

export interface JobStatusResponse {
  jobId: string;
  type: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  retryCount: number;
  createdAt?: string | null;
  updatedAt?: string | null;
  error?: string | null;
  diagnostic?: unknown;
}

export interface DocumentStatusResponse {
  documentId: string;
  status: 'uploading' | 'processing' | 'indexing' | 'ready' | 'failed';
  stage: string;
  chunks: number;
  pages: number;
  error?: string | null;
}

export interface UploadDocumentResponse {
  success: boolean;
  documentId: string;
  jobId: string;
}

export interface XraySentenceBackendPayload {
  match?: boolean;
  similarity?: number;
  deep_dive?: string;
  context_depth?: string;
  history?: string;
  static?: string;
  micro_insight?: string;
  syllabus_tags?: string[];
  pyq_links?: string[];
  current_affairs?: string | Array<{ title: string; date?: string; summary?: string; source?: string }>;
  references?: string | Array<{ title: string; source?: string; type?: string }>;
  prelims_practice?:
  | string
  | Array<{
    question?: string;
    statements?: string[];
    options?: string[] | Record<string, string>;
    answer?: string | number;
    correct_index?: number;
    explanation?: string;
  }>
  | Record<string, unknown>;
  prelims_mcq?: Record<string, unknown>;
  mcq?: {
    question?: string;
    statements?: string[];
    options?: string[] | Record<string, string>;
    answer?: string | number;
    correct_index?: number;
    explanation?: string;
  };
}

export interface XraySentenceResult {
  sentence?: string;
  text?: string;
  index?: number;
  is_key_insight?: boolean;
  type?: string;
  section_heading?: string | null;
  syllabus_tags?: string[];
  pyq_links?: string[];
  micro_insight?: string;
  payload?: XraySentenceBackendPayload;
  mcq?: {
    question: string;
    statements?: string[];
    options: string[];
    correct_index: number;
    explanation: string;
  };
  current_affairs?: Array<{ title: string; date?: string; summary?: string; source?: string }>;
  references?: Array<{ title: string; source?: string; type?: string }>;
}

export interface XrayProcessResponse {
  title?: string;
  document_title?: string;
  subject?: string;
  source?: string;
  extracted_text?: string;
  sentences?: XraySentenceResult[];
  terms?: Record<string, string[]>;
  dictionary?: Array<{ word?: string; meaning?: string }>;
  blue_highlights?: string[];
  yellow_highlights?: string[];
}

export interface MainsEvaluateResponse {
  score?: number | string;
  totalScore?: number;
  examinerRemark?: string;
  rubricScores?: {
    structure?: number;
    content?: number;
    relevance?: number;
    presentation?: number;
    valueAddition?: number;
  };
  detailedFeedback?: Record<string, string>;
  strengths?: string[];
  improvementPlan?: string[];
  weaknesses?: string[];
  rewrittenIntro?: string;
  rewrittenConclusion?: string;
  modelAnswer?: string;
}

export interface BackendQuizQuestion {
  id?: string;
  questionText?: string;
  question?: string;
  prompt?: string;
  statements?: string[];
  options?: Array<{ id?: string; text?: string } | string>;
  correctOptionId?: string;
  correctAnswer?: string;
  correctIndex?: number;
  explanation?: string;
  subject?: string;
  topic?: string;
  keywords?: string[];
}

export interface BackendQuizResponse {
  results: BackendQuizQuestion[];
  cached?: boolean;
  totalSections?: number;
  jobId?: string;
}

function appendFormFile(formData: FormData, field: string, file: RNUploadFile): void {
  formData.append(field, file as unknown as Blob);
}

async function getRequiredToken(tokenOverride?: string): Promise<string> {
  const token = tokenOverride || (await auth.currentUser?.getIdToken());
  if (!token) throw new Error('Authentication required. Please sign in again.');
  return token;
}

async function getOptionalToken(tokenOverride?: string): Promise<string | null> {
  if (tokenOverride) return tokenOverride;
  return (await auth.currentUser?.getIdToken().catch(() => null)) ?? null;
}

export async function safeReadFileBase64(uri: string): Promise<string> {
  if (!uri) throw new Error('Invalid file URI');
  if (uri.startsWith('data:')) {
    const parts = uri.split(',');
    return parts.length > 1 ? parts[1] : parts[0];
  }
  const cleanUri = uri.replace(/^file:\/\//, '');
  let decodedPath = cleanUri;
  try {
    decodedPath = decodeURIComponent(cleanUri);
  } catch {
    decodedPath = cleanUri;
  }

  for (const candidate of [decodedPath, cleanUri, uri]) {
    try {
      return await FileSystem.readFile(candidate, 'base64');
    } catch {
      // Try next URI variant
    }
  }

  try {
    const safeUri = await prepareFileForUpload(uri, 'image.jpg');
    const cleanSafe = safeUri.replace(/^file:\/\//, '');
    return await FileSystem.readFile(cleanSafe, 'base64');
  } catch {
    return '';
  }
}

export async function prepareFileForUpload(fileUri: string, fileName?: string): Promise<string> {
  if (!fileUri) return fileUri;
  try {
    let extension = 'pdf';
    if (fileName && fileName.includes('.')) {
      extension = fileName.split('.').pop()?.toLowerCase() || 'pdf';
    }
    const cleanFileName = `safe_upload_${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${extension}`;
    const safePath = `${FileSystem.CachesDirectoryPath}/${cleanFileName}`;
    const rawPath = fileUri.startsWith('file://') ? fileUri.substring(7) : fileUri;
    let decodedPath = rawPath;
    try {
      decodedPath = decodeURIComponent(rawPath);
    } catch {
      decodedPath = rawPath;
    }

    if (
      FileSystem.CachesDirectoryPath &&
      rawPath.startsWith(`${FileSystem.CachesDirectoryPath}/safe_upload_`) &&
      (await FileSystem.exists(rawPath).catch(() => false))
    ) {
      return `file://${rawPath}`;
    }

    for (const candidate of [decodedPath, rawPath]) {
      try {
        if (await FileSystem.exists(candidate)) {
          await FileSystem.unlink(safePath).catch(() => { });
          await FileSystem.copyFile(candidate, safePath);
          return `file://${safePath}`;
        }
      } catch {
        // Continue trying fallbacks
      }
    }

    if (fileUri.startsWith('content://')) {
      try {
        await FileSystem.unlink(safePath).catch(() => { });
        await FileSystem.copyFile(fileUri, safePath);
        return `file://${safePath}`;
      } catch {
        const b64 = await safeReadFileBase64(fileUri);
        if (b64) {
          await FileSystem.unlink(safePath).catch(() => { });
          await FileSystem.writeFile(safePath, b64, 'base64');
          return `file://${safePath}`;
        }
      }
    }

    return fileUri.startsWith('file://') || fileUri.startsWith('content://') ? fileUri : `file://${fileUri}`;
  } catch {
    return fileUri.startsWith('file://') || fileUri.startsWith('content://') ? fileUri : `file://${fileUri}`;
  }
}

const DEFAULT_API_TIMEOUT_MS = 15000;

function isAbortLikeError(err: unknown): boolean {
  if (err instanceof Error) {
    if (err.name === 'AbortError') return true;
    if (err.message.toLowerCase().includes('aborted')) return true;
  }
  return false;
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs: number = DEFAULT_API_TIMEOUT_MS,
  timeoutMessage: string = 'Request timed out. Please check your connection and try again.',
): Promise<Response> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const callerSignal = init.signal as
    | (AbortSignal & {
      aborted?: boolean;
      addEventListener?: (type: string, listener: () => void, options?: unknown) => void;
      removeEventListener?: (type: string, listener: () => void) => void;
    })
    | undefined;

  let timedOut = false;
  let onCallerAbort: (() => void) | null = null;

  if (controller && callerSignal) {
    if (callerSignal.aborted) {
      controller.abort();
    } else if (typeof callerSignal.addEventListener === 'function') {
      onCallerAbort = () => controller.abort();
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }

  const timer = controller
    ? setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs)
    : null;

  try {
    return await fetch(url, {
      ...init,
      ...(controller
        ? { signal: controller.signal as unknown as RequestInit['signal'] }
        : {}),
    });
  } catch (err: unknown) {
    if (timedOut || (!callerSignal?.aborted && isAbortLikeError(err))) {
      const timeoutErr = new Error(timeoutMessage);
      timeoutErr.name = 'TimeoutError';
      throw timeoutErr;
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
    if (callerSignal && onCallerAbort && typeof callerSignal.removeEventListener === 'function') {
      callerSignal.removeEventListener('abort', onCallerAbort);
    }
  }
}

export async function uploadDocumentAPI(
  fileUri: string,
  fileName: string,
  mimeType: string,
  tokenOverride?: string,
): Promise<UploadDocumentResponse> {
  const token = await getRequiredToken(tokenOverride);
  const safeUri = await prepareFileForUpload(fileUri, fileName);
  const formData = new FormData();
  appendFormFile(formData, 'file', { uri: safeUri, name: fileName, type: mimeType });

  const response = await fetchWithTimeout(
    `${API_BASE_URL}/api/upload/`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: formData as unknown as RequestInit['body'],
    },
    60000,
    'Document upload timed out. Please try again.',
  );

  if (!response.ok) {
    if (response.status === 413) {
      throw new Error('File exceeds the 32 MB server upload limit. Please compress or pick a smaller file.');
    }
    const error = (await response.json().catch(() => ({}))) as { detail?: string };
    throw new Error(error.detail || `Upload failed (HTTP ${response.status})`);
  }
  return response.json() as Promise<UploadDocumentResponse>;
}

export async function getJobStatusAPI(jobId: string, tokenOverride?: string): Promise<JobStatusResponse> {
  const token = await getRequiredToken(tokenOverride);
  const response = await fetchWithTimeout(
    `${API_BASE_URL}/api/jobs/${jobId}`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    },
    15000,
  );
  if (!response.ok) {
    const error = (await response.json().catch(() => ({}))) as { detail?: string };
    throw new Error(error.detail || `Failed to fetch job status (HTTP ${response.status})`);
  }
  return response.json() as Promise<JobStatusResponse>;
}

export async function getDocumentStatusAPI(documentId: string, tokenOverride?: string): Promise<DocumentStatusResponse> {
  const token = await getRequiredToken(tokenOverride);
  const response = await fetchWithTimeout(
    `${API_BASE_URL}/api/documents/${documentId}/status`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    },
    15000,
  );
  if (!response.ok) {
    const error = (await response.json().catch(() => ({}))) as { detail?: string };
    throw new Error(error.detail || `Failed to fetch document status (HTTP ${response.status})`);
  }
  return response.json() as Promise<DocumentStatusResponse>;
}

export async function xrayProcessFileAPI(
  fileUri: string,
  fileName: string,
  mimeType: string,
  subject?: string,
  pages?: string,
): Promise<XrayProcessResponse> {
  const token = await getOptionalToken();
  const safeSubject = subject || 'general';
  const safeUri = await prepareFileForUpload(fileUri, fileName);

  const formData = new FormData();
  appendFormFile(formData, 'file', {
    uri: safeUri,
    name: fileName,
    type: mimeType || (fileName.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg'),
  });
  if (subject) formData.append('subject', safeSubject.toLowerCase());
  if (pages && pages.trim()) formData.append('pages', pages.trim());

  const directRes = await fetchWithTimeout(
    `${API_BASE_URL}/xray/process-file`,
    {
      method: 'POST',
      headers: { Authorization: token ? `Bearer ${token}` : 'Bearer dev-bypass-token' },
      body: formData as unknown as RequestInit['body'],
    },
    180_000,
    'X-Ray extraction timed out. Please try a smaller file or page range.',
  );

  const resText = await directRes.text();
  if (!directRes.ok) {
    let errorMsg = 'X-Ray Engine processing failed.';
    try {
      const parsed = JSON.parse(resText) as { detail?: string; error?: string };
      errorMsg = parsed.detail || parsed.error || errorMsg;
    } catch {
      errorMsg = `${errorMsg} ${resText.slice(0, 150)}`;
    }
    if (directRes.status === 402) {
      throw new Error(`INSUFFICIENT_CREDITS: ${errorMsg}`);
    }
    throw new Error(errorMsg);
  }

  let data: XrayProcessResponse;
  try {
    data = JSON.parse(resText) as XrayProcessResponse;
  } catch {
    throw new Error(`Invalid response from X-Ray server: ${resText.slice(0, 150)}`);
  }
  if (!data || (!data.sentences && !data.extracted_text)) {
    throw new Error('No data returned from X-Ray analysis.');
  }
  return data;
}

export async function xrayQueryAPI(payload: {
  sentence: string;
  subject?: string;
  local_context?: string;
  section_heading?: string | null;
}): Promise<Record<string, unknown>> {
  const token = await getOptionalToken();
  const response = await fetchWithTimeout(
    `${API_BASE_URL}/xray/query`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: token ? `Bearer ${token}` : 'Bearer dev-bypass-token',
      },
      body: JSON.stringify(payload),
    },
    45 * 1000,
    'X-Ray sentence analysis query timed out.',
  );
  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    let errMsg = 'X-Ray on-demand query failed.';
    try {
      const parsed = JSON.parse(errText) as { detail?: string; error?: string };
      errMsg = parsed.detail || parsed.error || errMsg;
    } catch {
      if (errText) errMsg = `${errMsg} ${errText.slice(0, 100)}`;
    }
    throw new Error(errMsg);
  }
  return (await response.json()) as Record<string, unknown>;
}

export async function evaluateMainsAPI(payload: {
  imageBase64?: string;
  images?: string[];
  answerText?: string;
  questionContext: string;
  wordLimit: number;
  includeNotes: boolean;
  includeCurrentAffairs: boolean;
}): Promise<MainsEvaluateResponse> {
  const send = async (forceRefresh: boolean): Promise<Response> => {
    const token = forceRefresh
      ? await auth.currentUser?.getIdToken(true)
      : await getRequiredToken();
    if (!token) throw new Error('Authentication required. Please sign in again.');
    return fetchWithTimeout(
      `${API_BASE_URL}/api/evaluate`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      },
      90000,
      'Mains evaluation timed out. Please try again.',
    );
  };
  let response = await send(false);
  if (response.status === 401 && auth.currentUser) {
    response = await send(true);
  }
  if (!response.ok) {
    const error = (await response.json().catch(() => ({}))) as { detail?: string; error?: string };
    throw new Error(error.detail || error.error || 'Evaluation failed');
  }
  return response.json() as Promise<MainsEvaluateResponse>;
}

export async function generateQuizAIAPI(payload: {
  topic: string;
  difficulty?: string;
  numQuestions?: number;
  language?: string;
  jobId?: string;
}): Promise<BackendQuizResponse> {
  const token = await getOptionalToken();
  const response = await fetchWithTimeout(
    `${API_BASE_URL}/quiz/generate-ai`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        topic: payload.topic,
        difficulty: payload.difficulty || 'Medium',
        numQuestions: payload.numQuestions || 10,
        language: payload.language || 'English',
        job_id: payload.jobId || `job_${Date.now()}`,
      }),
    },
    45000,
    'AI quiz generation timed out. Please try again.',
  );
  if (!response.ok) {
    const error = (await response.json().catch(() => ({}))) as { detail?: string; error?: string };
    throw new Error(error.detail || error.error || 'AI quiz generation failed.');
  }
  return response.json() as Promise<BackendQuizResponse>;
}

export async function extractQuizJSONAPI(
  pdfBase64: string,
  language: string = 'English',
): Promise<BackendQuizResponse> {
  const token = await getRequiredToken();
  const response = await fetchWithTimeout(
    `${API_BASE_URL}/quiz/process-pdf-json`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ pdfBase64, language }),
    },
    90000,
    'Quiz extraction timed out. Please try again.',
  );
  if (!response.ok) {
    const error = (await response.json().catch(() => ({}))) as { detail?: string };
    throw new Error(error.detail || 'Quiz extraction failed');
  }
  return response.json() as Promise<BackendQuizResponse>;
}

export async function extractQuizAPI(
  fileUri: string,
  fileName: string,
  language: string = 'English',
  jobId?: string,
): Promise<BackendQuizResponse> {
  const token = await getRequiredToken();
  const safeUri = await prepareFileForUpload(fileUri, fileName);

  try {
    const formData = new FormData();
    appendFormFile(formData, 'file', { uri: safeUri, name: fileName, type: 'application/pdf' });
    formData.append('language', language);
    if (jobId) formData.append('job_id', jobId);

    const response = await fetchWithTimeout(
      `${API_BASE_URL}/quiz/process-pdf`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData as unknown as RequestInit['body'],
      },
      90000,
      'Quiz extraction timed out.',
    );
    if (response.ok) {
      const parsed = (await response.json()) as BackendQuizResponse;
      if (Array.isArray(parsed.results) && parsed.results.length > 0) return parsed;
    }
  } catch {
    // Fall back to JSON base64 endpoint
  }

  const pdfBase64 = await safeReadFileBase64(safeUri);
  if (!pdfBase64) throw new Error('Failed to read PDF for quiz extraction.');
  return extractQuizJSONAPI(pdfBase64, language);
}

export async function extractQuizChunkedAPI(
  fileUri: string,
  fileName: string,
  language: string = 'English',
  jobId?: string,
  onProgress?: (percent: number, message: string) => void,
): Promise<BackendQuizResponse> {
  const token = await getRequiredToken();
  const actualJobId = jobId || `job_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  onProgress?.(10, 'Analyzing document...');
  const safeUri = await prepareFileForUpload(fileUri, fileName);

  let initData: BackendQuizResponse | null = null;
  try {
    const formData = new FormData();
    appendFormFile(formData, 'file', { uri: safeUri, name: fileName, type: 'application/pdf' });
    formData.append('language', language);
    formData.append('job_id', actualJobId);

    const initRes = await fetchWithTimeout(
      `${API_BASE_URL}/quiz/init-extract`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData as unknown as RequestInit['body'],
      },
      45000,
    );
    if (initRes.ok) {
      initData = (await initRes.json()) as BackendQuizResponse;
    }
  } catch {
    // Fallback to base64 form
  }

  if (!initData) {
    const pdfBase64 = await safeReadFileBase64(safeUri);
    if (pdfBase64) {
      const b64Form = new FormData();
      b64Form.append('pdfBase64', pdfBase64);
      b64Form.append('language', language);
      b64Form.append('job_id', actualJobId);
      const b64Res = await fetchWithTimeout(
        `${API_BASE_URL}/quiz/init-extract`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: b64Form as unknown as RequestInit['body'],
        },
        45000,
      ).catch(() => null);
      if (b64Res?.ok) {
        initData = (await b64Res.json()) as BackendQuizResponse;
      }
    }
  }

  if (!initData) {
    return extractQuizAPI(fileUri, fileName, language, actualJobId);
  }

  if (initData.cached && Array.isArray(initData.results) && initData.results.length >= 100) {
    onProgress?.(100, 'Exam ready!');
    return { results: initData.results.slice(0, 100), cached: true };
  }

  const totalSections = Math.max(1, initData.totalSections || 5);
  const resolvedJobId = initData.jobId || actualJobId;
  let completedSections = 0;
  const sectionSlots: BackendQuizQuestion[][] = Array.from({ length: totalSections }, () => []);

  await Promise.all(
    Array.from({ length: totalSections }, async (_, sectionIndex) => {
      try {
        const secRes = await fetchWithTimeout(
          `${API_BASE_URL}/quiz/process-section`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              job_id: resolvedJobId,
              section_index: sectionIndex,
              language,
            }),
          },
          45000,
        );
        if (secRes.ok) {
          const secData = (await secRes.json()) as { questions?: BackendQuizQuestion[] };
          if (Array.isArray(secData.questions)) sectionSlots[sectionIndex] = secData.questions;
        }
      } catch {
        // Section retry omitted; collected slots merged below
      } finally {
        completedSections++;
        const progressStep = Math.min(88, 18 + Math.round((completedSections / totalSections) * 70));
        onProgress?.(progressStep, 'Synthesizing UPSC questions & analytical solutions...');
      }
    }),
  );

  const collectedQuestions: BackendQuizQuestion[] = [];
  for (let i = 0; i < totalSections; i++) {
    collectedQuestions.push(...sectionSlots[i]);
  }

  onProgress?.(90, 'Verifying syllabus coverage & calibrating answer keys...');
  try {
    const finRes = await fetchWithTimeout(
      `${API_BASE_URL}/quiz/finalize-job`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          job_id: resolvedJobId,
          language,
          client_questions: collectedQuestions,
        }),
      },
      30000,
    );
    if (finRes.ok) {
      const finData = (await finRes.json()) as BackendQuizResponse;
      onProgress?.(100, 'Exam ready!');
      return finData;
    }
  } catch {
    // Fallback below
  }

  if (collectedQuestions.length >= 25) {
    onProgress?.(100, 'Exam ready!');
    return { results: collectedQuestions.slice(0, 100) };
  }

  return extractQuizAPI(fileUri, fileName, language, actualJobId);
}

export async function notesExtractUrlAPI(url: string, jobId?: string, noteId?: string): Promise<{ text: string; pageTitle?: string }> {
  const token = await getRequiredToken();
  let formattedUrl = url.trim();
  if (!formattedUrl.startsWith('http://') && !formattedUrl.startsWith('https://')) {
    formattedUrl = `https://${formattedUrl}`;
  }

  const response = await fetchWithTimeout(
    `${API_BASE_URL}/api/extract/url`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ url: formattedUrl, jobId, noteId }),
    },
    30000,
    'URL extraction timed out. Please try again.',
  );

  if (!response.ok) {
    const error = (await response.json().catch(() => ({}))) as { detail?: unknown };
    let detail = typeof error.detail === 'string' ? error.detail : JSON.stringify(error.detail || {});
    if (detail.length > 250) detail = detail.substring(0, 250) + '...';
    throw new Error(detail || 'URL extraction failed');
  }
  const result = (await response.json()) as { text?: string; pageTitle?: string };
  return { text: getMarkdownContent(result.text || ''), pageTitle: result.pageTitle };
}

export async function notesExtractOcrAPI(base64Image: string): Promise<string> {
  const token = await getOptionalToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  let formattedB64 = base64Image.trim();
  if (!formattedB64.startsWith('data:')) {
    formattedB64 = `data:image/jpeg;base64,${formattedB64}`;
  }

  const rawDataOnly = formattedB64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim();
  if (!rawDataOnly || rawDataOnly.length < 50) {
    throw new Error('Image data could not be read. Please capture a clearer photo.');
  }

  let lastError: unknown = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetchWithTimeout(
        `${API_BASE_URL}/api/extract/advanced/ocr`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ base64Image: formattedB64 }),
        },
        90_000,
        'Handwriting OCR request timed out.',
      );
      if (!res.ok) throw new Error(`Server returned status ${res.status}`);
      const result = (await res.json()) as {
        text?: string;
        extractedText?: string;
        markdownContext?: string;
        ocrText?: string;
      };
      const rawText = result.text || result.extractedText || result.markdownContext || result.ocrText || '';
      return getMarkdownContent(rawText);
    } catch (err: unknown) {
      lastError = err;
      const msg = err instanceof Error ? err.message : '';
      const isTimeout =
        (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) ||
        msg.includes('timed out');
      if (attempt < 2 && isTimeout) {
        await new Promise<void>(r => setTimeout(() => r(), 1200));
        continue;
      }
      break;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Failed to extract handwriting from image.');
}

export async function notesExtractDocumentAPI(fileInfo: {
  uri: string;
  name?: string;
  mimeType?: string;
  jobId?: string;
  noteId?: string;
}): Promise<{ text: string; pages: number }> {
  const token = await getOptionalToken();
  const isDocx =
    Boolean(fileInfo.name?.toLowerCase().endsWith('.docx')) ||
    Boolean(fileInfo.name?.toLowerCase().endsWith('.doc')) ||
    Boolean(fileInfo.mimeType?.includes('wordprocessingml'));
  const fileKey = isDocx ? 'document' : 'pdf';
  const endpoint = isDocx ? '/api/extract/advanced/docx' : '/api/extract/advanced/pdf';
  const safeUri = await prepareFileForUpload(fileInfo.uri, fileInfo.name);

  const formData = new FormData();
  appendFormFile(formData, fileKey, {
    uri: safeUri,
    name: fileInfo.name || (isDocx ? 'document.docx' : 'document.pdf'),
    type:
      fileInfo.mimeType ||
      (isDocx ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/pdf'),
  });
  if (fileInfo.jobId) formData.append('job_id', fileInfo.jobId);
  if (fileInfo.noteId) formData.append('note_id', fileInfo.noteId);

  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetchWithTimeout(
    `${API_BASE_URL}${endpoint}`,
    {
      method: 'POST',
      headers,
      body: formData as unknown as RequestInit['body'],
    },
    90000,
    'Document extraction timed out. Please try a smaller file.',
  );
  if (!res.ok) {
    if (res.status === 413) {
      throw new Error('File exceeds the 32 MB server upload limit. Please compress or pick a smaller file.');
    }
    throw new Error(`Document extraction failed (HTTP ${res.status})`);
  }
  const result = (await res.json()) as { text?: string; pages?: number };
  let extractedText = getMarkdownContent(result.text || '');
  if (extractedText.length > 400_000) extractedText = extractedText.substring(0, 400_000);
  return { text: extractedText, pages: result.pages || 1 };
}

export async function pdfSplitNotesAPI(payload: {
  uri: string;
  name: string;
  jobId: string;
  allowedSubjects?: string[];
}): Promise<{ chunks: Record<string, string>; splits: Array<{ subject: string; content: string }> }> {
  const token = await getRequiredToken();
  const safeUri = await prepareFileForUpload(payload.uri, payload.name);
  const formData = new FormData();
  appendFormFile(formData, 'pdf', { uri: safeUri, name: payload.name, type: 'application/pdf' });
  formData.append('job_id', payload.jobId);
  if (payload.allowedSubjects && payload.allowedSubjects.length > 0) {
    formData.append('allowed_subjects', payload.allowedSubjects.join(', '));
  }

  const res = await fetchWithTimeout(
    `${API_BASE_URL}/api/extract/advanced/pdf-split`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: formData as unknown as RequestInit['body'],
    },
    180_000,
    'Split PDF extraction timed out. Please try a smaller file.',
  );
  if (!res.ok) {
    if (res.status === 413) {
      throw new Error('File exceeds the 32 MB server upload limit. Please compress or pick a smaller file.');
    }
    const error = (await res.json().catch(() => ({}))) as { detail?: string };
    throw new Error(error.detail || 'Split PDF extraction failed');
  }
  return (await res.json()) as {
    chunks: Record<string, string>;
    splits: Array<{ subject: string; content: string }>;
  };
}

export async function aiMergeNotesAPI(
  existingContent: string,
  updates: Array<Record<string, unknown>>,
): Promise<{ mergedText: string }> {
  const token = await getRequiredToken();
  const response = await fetchWithTimeout(
    `${API_BASE_URL}/api/notes/merge-updates`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ existingContent, updates }),
    },
    30000,
    'AI note merge timed out. Please try again.',
  );
  if (!response.ok) {
    const error = (await response.json().catch(() => ({}))) as { detail?: string; error?: string };
    throw new Error(error.detail || error.error || 'Merge failed');
  }
  return response.json() as Promise<{ mergedText: string }>;
}

export async function notesCheckUpdatesAPI(payload: {
  tags: string[];
  currentNoteId: string;
  currentContent: string;
  ignoredUpdateIds?: string[];
}): Promise<{ updates: Array<Record<string, unknown>> }> {
  const token = await getOptionalToken();
  const response = await fetchWithTimeout(
    `${API_BASE_URL}/api/notes/check-updates`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload),
    },
    15000,
    'Checking topic updates timed out.',
  );
  if (!response.ok) throw new Error('Failed to check topic updates');
  return response.json() as Promise<{ updates: Array<Record<string, unknown>> }>;
}

export async function notesGenerateAPI(
  topic: string,
  subject?: string,
  topK: number = 5,
): Promise<{ text: string; title: string }> {
  const token = await getOptionalToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetchWithTimeout(
    `${API_BASE_URL}/api/notes/generate`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ topic, subject, top_k: topK, userId: auth.currentUser?.uid }),
    },
    45000,
    'Note generation timed out. Please try again.',
  );
  if (!response.ok) {
    const error = (await response.json().catch(() => ({}))) as { detail?: string; error?: string };
    throw new Error(error.detail || error.error || 'RAG generation failed');
  }
  const result = (await response.json()) as { markdownContext?: string; resultText?: string; text?: string; title?: string };
  return {
    text: getMarkdownContent(result.markdownContext || result.resultText || result.text || ''),
    title: result.title || topic,
  };
}

export async function notesSeedAPI(content: string, source: string = 'Manual User Input Natively'): Promise<unknown> {
  const token = await getOptionalToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetchWithTimeout(
    `${API_BASE_URL}/api/notes/seed`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ content, source }),
    },
    15000,
    'Vector seeding timed out.',
  );
  if (!response.ok) {
    const error = (await response.json().catch(() => ({}))) as { detail?: string; error?: string };
    throw new Error(error.detail || error.error || 'Vector seeding failed');
  }
  return response.json();
}

export async function deleteBackendNoteAPI(noteId: string): Promise<void> {
  const token = await getOptionalToken();
  await fetchWithTimeout(
    `${API_BASE_URL}/api/notes/${noteId}`,
    {
      method: 'DELETE',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    },
    15000,
  ).catch(() => { });
}

export async function processNewspaperAPI(
  fileUrl: string,
  provider: string,
): Promise<Record<string, unknown>> {
  const token = await getRequiredToken();
  const response = await fetchWithTimeout(
    `${API_BASE_URL}/api/extract/advanced/newspaper`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ fileUrl, provider }),
    },
    60000,
    'Newspaper extraction timed out. Please try again.',
  );

  if (!response.ok) {
    const error = (await response.json().catch(() => ({}))) as { detail?: unknown; error?: string };
    const errorMsg =
      typeof error.detail === 'string'
        ? error.detail
        : error.detail
          ? JSON.stringify(error.detail)
          : error.error || 'Newspaper extraction failed';
    throw new Error(errorMsg);
  }

  return response.json() as Promise<Record<string, unknown>>;
}

export async function langchainRAGAPI(
  queryText: string,
  subject?: string,
  topK: number = 5,
): Promise<{ answer?: string; result?: string; sources?: unknown[] }> {
  const token = await getRequiredToken();
  const response = await fetchWithTimeout(
    `${API_BASE_URL}/api/rag/query`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ query: queryText, subject, top_k: topK }),
    },
    30000,
    'Vault search timed out. Please try again.',
  );
  if (!response.ok) {
    const error = (await response.json().catch(() => ({}))) as { detail?: string; error?: string };
    throw new Error(error.detail || error.error || 'RAG query failed');
  }
  return response.json() as Promise<{ answer?: string; result?: string; sources?: unknown[] }>;
}

export async function mentorAgentAPI(
  messages: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>,
): Promise<{ text: string }> {
  const token = await getOptionalToken();
  const response = await fetchWithTimeout(
    `${API_BASE_URL}/api/agent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ messages }),
    },
    30000,
    'AI Mentor request timed out. Please try again.',
  );
  const data = (await response.json().catch(() => ({}))) as {
    text?: string;
    answer?: string;
    detail?: string;
    error?: string;
  };
  if (response.status === 402) {
    throw new Error(`INSUFFICIENT_CREDITS: ${data.detail || data.error || 'Insufficient AI credits.'}`);
  }
  if (!response.ok) {
    throw new Error(data.detail || data.error || 'AI Mentor request failed.');
  }
  const rawText = data.text || data.answer;
  if (!rawText || !rawText.trim()) {
    throw new Error(data.error || 'AI Mentor returned an empty response.');
  }
  return { text: rawText };
}

type MindmapData = { title: string; children?: Array<{ title: string; children?: unknown[] }> };

function parseMindmapJson(raw: string, fallbackTopic: string): MindmapData | null {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as Partial<MindmapData> & { mapData?: Partial<MindmapData> };
    const candidate = parsed.mapData && typeof parsed.mapData === 'object' ? parsed.mapData : parsed;
    if (!Array.isArray(candidate.children) || candidate.children.length === 0) return null;
    return {
      title: typeof candidate.title === 'string' && candidate.title.trim() ? candidate.title.trim() : fallbackTopic,
      children: candidate.children.filter(
        (c): c is { title: string; children?: unknown[] } => Boolean(c && typeof c === 'object' && typeof c.title === 'string'),
      ),
    };
  } catch {
    return null;
  }
}

export async function generateMindmapAPI(topic: string): Promise<{ mapData: MindmapData }> {
  try {
    const response = await fetchWithTimeout(
      `${WEBSITE_BASE_URL}/api/mindmaps/generate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic }),
      },
      20000,
      'Mindmap generation timed out.',
    );
    if (response.ok) {
      const data = (await response.json().catch(() => null)) as { mapData?: MindmapData } | null;
      if (data?.mapData && Array.isArray(data.mapData.children) && data.mapData.children.length > 0) {
        return { mapData: data.mapData };
      }
    }
  } catch {
    // Fall back to Cloud Run /api/agent if website endpoint is unavailable
  }

  const prompt = [
    `Create a structured UPSC CSE mindmap for the topic: "${topic}".`,
    'Reply with valid JSON ONLY (no markdown, no explanation) matching this exact schema:',
    '{"title":"<Topic Title>","children":[{"title":"<Branch 1>","children":["<Subpoint 1>","<Subpoint 2>","<Subpoint 3>"]}]}',
    'Include 5 to 6 concise, high-yield UPSC branches (e.g., Meaning/Context, Constitutional/Policy Framework, Key Drivers/Features, Challenges, Way Forward), each with 2 to 4 concise subpoints.',
  ].join('\n');

  const agentRes = await mentorAgentAPI([{ role: 'user', parts: [{ text: prompt }] }]);
  const mapData = parseMindmapJson(agentRes.text, topic);
  if (!mapData || !mapData.children?.length) {
    throw new Error('Failed to generate mindmap.');
  }
  return { mapData };
}

function postWebsiteJson(
  path: string,
  payload: Record<string, unknown>,
  timeoutMs = 15000,
): Promise<Response> {
  return fetchWithTimeout(
    `${WEBSITE_BASE_URL}${path}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    timeoutMs,
    'Request timed out. Please check your connection and try again.',
  );
}

export async function createRazorpayOrderAPI(payload: {
  amount: number;
  currency?: string;
  receipt: string;
}): Promise<{ id: string; amount: number; currency: string }> {
  const response = await postWebsiteJson('/api/razorpay/order', {
    amount: payload.amount,
    currency: payload.currency || 'INR',
    receipt: payload.receipt,
  });
  const data = (await response.json().catch(() => ({}))) as {
    id?: string;
    amount?: number;
    currency?: string;
    error?: string;
    detail?: string;
    message?: string;
  };
  if (!response.ok || !data.id) {
    throw new Error(data.error || data.detail || data.message || 'Unable to create payment order.');
  }
  return { id: data.id, amount: data.amount || payload.amount, currency: data.currency || 'INR' };
}

export async function verifyRazorpayPaymentAPI(payload: {
  paymentId: string;
  orderId?: string;
  signature?: string;
  userEmail?: string;
  userName?: string;
  planName: string;
  amount: number;
  userId: string;
}): Promise<{ verified: boolean; data?: unknown }> {
  const response = await postWebsiteJson('/api/razorpay/verify', payload);
  const data = (await response.json().catch(() => ({}))) as {
    verified?: boolean;
    data?: unknown;
    error?: string;
    detail?: string;
    message?: string;
  };
  if (!response.ok || !data.verified) {
    throw new Error(data.error || data.detail || data.message || 'Payment verification failed.');
  }
  return { verified: true, data: data.data };
}

export async function sendWelcomeEmailAPI(payload: { to: string; userName?: string }): Promise<void> {
  await postWebsiteJson('/api/email/welcome', payload, 15000).catch(() => { });
}

export async function sendPaymentReceiptEmailAPI(payload: {
  to: string;
  userName?: string;
  planName: string;
  amount: string | number;
  paymentId?: string;
  orderId?: string;
  itemType?: 'plan' | 'credits' | 'storage' | 'general';
}): Promise<void> {
  if (!payload.to) return;
  await postWebsiteJson('/api/email/receipt', payload, 15000).catch(() => { });
}

export async function checkAuthAvailabilityAPI(payload: {
  email?: string;
  phone?: string;
}): Promise<{ available: boolean; field?: 'email' | 'phone'; error?: string; fallbackNeeded?: boolean }> {
  try {
    const res = await fetchWithTimeout(
      `${WEBSITE_BASE_URL}/api/auth/check-availability`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      15000,
      'Availability check timed out. Please try again.',
    );
    const data = (await res.json().catch(() => ({}))) as {
      available?: boolean;
      field?: 'email' | 'phone';
      error?: string;
    };
    if (data.available === false) {
      return {
        available: false,
        field: data.field,
        error: data.error || 'An account is already connected with these details.',
      };
    }
    if (!res.ok) {
      return { available: true, fallbackNeeded: true };
    }
    return { available: true };
  } catch {
    return { available: true, fallbackNeeded: true };
  }
}

export async function loginWithTrustedDeviceAPI(payload: {
  phoneNumber: string;
  deviceToken: string;
}): Promise<{ success: boolean; customToken?: string; clearToken?: boolean; error?: string }> {
  try {
    const res = await fetchWithTimeout(
      `${WEBSITE_BASE_URL}/api/auth/trusted-device/login`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      15000,
      'Trusted device sign-in timed out.',
    );
    const data = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      customToken?: string;
      clearToken?: boolean;
    };
    return {
      success: Boolean(res.ok && data.success && data.customToken),
      customToken: data.customToken,
      clearToken: Boolean(data.clearToken),
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error && err.name === 'TimeoutError' ? err.message : undefined,
    };
  }
}

export async function issueTrustedDeviceAPI(): Promise<string | null> {
  try {
    const token = await auth.currentUser?.getIdToken(false);
    if (!token) return null;
    const res = await fetchWithTimeout(
      `${WEBSITE_BASE_URL}/api/auth/trusted-device/issue`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      },
      15000,
    );
    if (!res.ok) return null;
    const data = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      deviceToken?: string;
    };
    return data.success && data.deviceToken ? data.deviceToken : null;
  } catch {
    return null;
  }
}

export async function recordAuthLogAPI(payload: {
  userId: string;
  email?: string;
  phoneNumber?: string | null;
  fullName?: string | null;
  action: 'login' | 'signup';
  method: 'password' | 'google' | 'apple' | 'phone';
}): Promise<void> {
  await fetchWithTimeout(
    `${WEBSITE_BASE_URL}/api/auth/log`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    15000,
  ).catch(() => { });
}

function extractAuthError(data: Record<string, unknown>): string | undefined {
  for (const key of ['error', 'detail', 'message'] as const) {
    const val = data[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  return undefined;
}

export async function sendEmailOtpAPI(payload: {
  email: string;
  fullName: string;
  purpose?: 'signup';
}): Promise<{ success: boolean; error?: string }> {
  try {
    const res = await fetchWithTimeout(
      `${WEBSITE_BASE_URL}/api/auth/email-otp/send`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, purpose: payload.purpose || 'signup' }),
      },
      15000,
      'Email verification request timed out. Please try again.',
    );
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || !data.success) {
      const apiErr = extractAuthError(data);
      return {
        success: false,
        error:
          res.status === 404
            ? 'Email OTP service is not deployed on prepassist.in yet (404).'
            : res.status === 429
              ? apiErr || 'Too many verification attempts. Please wait a moment and try again.'
              : apiErr || `Failed to send email verification code (${res.status}).`,
      };
    }
    return { success: true };
  } catch (err) {
    if (err instanceof Error && err.name === 'TimeoutError') {
      return { success: false, error: err.message };
    }
    return { success: false, error: 'Unable to reach email verification service.' };
  }
}

export async function verifyEmailOtpAPI(payload: {
  email: string;
  otp: string;
}): Promise<{ success: boolean; verificationToken?: string; error?: string }> {
  try {
    const res = await fetchWithTimeout(
      `${WEBSITE_BASE_URL}/api/auth/email-otp/verify`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      15000,
      'Email verification timed out. Please try again.',
    );
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown> & {
      success?: boolean;
      verificationToken?: string;
    };
    if (!res.ok || !data.success || !data.verificationToken) {
      const apiErr = extractAuthError(data);
      const fallbackErr =
        res.status === 429
          ? 'Too many incorrect attempts. Please wait a moment and try again.'
          : res.status >= 500
            ? 'Email verification service is temporarily unavailable. Please try again.'
            : 'Incorrect email verification code.';
      return { success: false, error: apiErr || fallbackErr };
    }
    return { success: true, verificationToken: data.verificationToken };
  } catch (err) {
    if (err instanceof Error && err.name === 'TimeoutError') {
      return { success: false, error: err.message };
    }
    return { success: false, error: 'Email verification request failed.' };
  }
}

export async function completeSignupAPI(payload: {
  fullName: string;
  email: string;
  phoneNumber: string;
  emailVerificationToken: string;
  city?: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const send = async (forceRefresh: boolean): Promise<Response | null> => {
      const token = await auth.currentUser?.getIdToken(forceRefresh);
      if (!token) return null;
      return fetchWithTimeout(
        `${WEBSITE_BASE_URL}/api/auth/complete-signup`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
        },
        15000,
        'Signup finalization timed out. Please try again.',
      );
    };
    let res = await send(false);
    if (!res) return { success: false, error: 'Missing session token.' };
    if (res.status === 401 && auth.currentUser) {
      res = (await send(true)) ?? res;
    }
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown> & { success?: boolean };
    const apiErr = extractAuthError(data);
    return {
      success: Boolean(res.ok && data.success),
      error: apiErr || (!res.ok ? `Could not finalize signup on server (${res.status}).` : undefined),
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'TimeoutError') {
      return { success: false, error: err.message };
    }
    return { success: false, error: 'Could not finalize signup on server.' };
  }
}

export async function updateVerifiedEmailAPI(payload: {
  email: string;
  verificationToken: string;
}): Promise<{ success: boolean; customToken?: string; error?: string }> {
  try {
    const send = async (forceRefresh: boolean) => {
      const token = await auth.currentUser?.getIdToken(forceRefresh);
      if (!token) return null;
      return fetchWithTimeout(
        `${WEBSITE_BASE_URL}/api/auth/update-email`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
        },
        15000,
        'Email update timed out. Please try again.',
      );
    };
    let res = await send(false);
    if (!res) return { success: false, error: 'Missing session token.' };
    if (res.status === 401 && auth.currentUser) {
      res = (await send(true)) ?? res;
    }
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown> & {
      success?: boolean;
      customToken?: string;
    };
    const apiErr = extractAuthError(data);
    return {
      success: Boolean(res.ok && data.success),
      customToken: data.customToken,
      error: apiErr || (!res.ok ? `Could not update email (${res.status}).` : undefined),
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'TimeoutError') {
      return { success: false, error: err.message };
    }
    return { success: false, error: 'Could not update email on server.' };
  }
}

export async function updateVerifiedPhoneAPI(): Promise<{
  success: boolean;
  phoneNumber?: string;
  phone?: string;
  error?: string;
}> {
  try {
    const send = async (forceRefresh: boolean) => {
      const token = await auth.currentUser?.getIdToken(forceRefresh);
      if (!token) return null;
      return fetchWithTimeout(
        `${WEBSITE_BASE_URL}/api/auth/update-phone`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        },
        15000,
        'Phone update timed out. Please try again.',
      );
    };
    let res = await send(false);
    if (!res) return { success: false, error: 'Missing session token.' };
    if (res.status === 401 && auth.currentUser) {
      res = (await send(true)) ?? res;
    }
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown> & {
      success?: boolean;
      phoneNumber?: string;
      phone?: string;
    };
    const apiErr = extractAuthError(data);
    return {
      success: Boolean(res.ok && data.success),
      phoneNumber: data.phoneNumber,
      phone: data.phone,
      error: apiErr || (!res.ok ? `Could not update phone (${res.status}).` : undefined),
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'TimeoutError') {
      return { success: false, error: err.message };
    }
    return { success: false, error: 'Could not update phone on server.' };
  }
}

export async function precheckEmailAPI(email: string): Promise<{
  success: boolean;
  exists?: boolean;
  disabled?: boolean;
  providers?: string[];
  error?: string;
}> {
  try {
    const res = await fetchWithTimeout(
      `${WEBSITE_BASE_URL}/api/auth/precheck`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      },
      10000,
      'Precheck timed out. Please try again.',
    );
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown> & {
      success?: boolean;
      exists?: boolean;
      disabled?: boolean;
      providers?: string[];
    };
    return {
      success: Boolean(res.ok && data.success),
      exists: data.exists,
      disabled: data.disabled,
      providers: data.providers,
      error: extractAuthError(data) || (!res.ok ? `Precheck failed (${res.status}).` : undefined),
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'TimeoutError') {
      return { success: false, error: err.message };
    }
    return { success: false, error: 'Could not check account.' };
  }
}

export async function revokeTrustedDevicesAPI(deviceToken?: string): Promise<{ success: boolean }> {
  try {
    const token = await auth.currentUser?.getIdToken(false);
    if (!token) return { success: false };
    const res = await fetchWithTimeout(
      `${WEBSITE_BASE_URL}/api/auth/trusted-device/revoke`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(deviceToken ? { deviceToken } : {}),
      },
      8000,
    );
    return { success: res.ok };
  } catch {
    return { success: false };
  }
}

export async function deleteAccountAPI(): Promise<{ success: boolean; error?: string }> {
  try {
    const token = await auth.currentUser?.getIdToken(true);
    if (!token) return { success: false, error: 'Missing session token.' };
    const res = await fetchWithTimeout(
      `${WEBSITE_BASE_URL}/api/auth/delete-account`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      },
      15000,
      'Account deletion timed out. Please try again.',
    );
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown> & { success?: boolean };
    return {
      success: Boolean(res.ok && data.success),
      error: extractAuthError(data) || (!res.ok ? `Could not delete account (${res.status}).` : undefined),
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'TimeoutError') {
      return { success: false, error: err.message };
    }
    return { success: false, error: 'Could not delete account on server.' };
  }
}

export async function getPhoneOwnerProviderAPI(): Promise<{
  success: boolean;
  methodLabel?: string;
}> {
  try {
    const token = await auth.currentUser?.getIdToken(false);
    if (!token) return { success: false };
    const res = await fetchWithTimeout(
      `${WEBSITE_BASE_URL}/api/auth/phone-owner-provider`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ flow: 'signin' }),
      },
      8000,
    );
    const data = (await res.json().catch(() => ({}))) as { success?: boolean; methodLabel?: string };
    return { success: Boolean(res.ok && data.success), methodLabel: data.methodLabel };
  } catch {
    return { success: false };
  }
}

export async function checkExtractorHealthAPI(): Promise<{ ok: boolean; latencyMs: number }> {
  const start = Date.now();
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/health`, { method: 'GET' }, 8000);
    return { ok: res.ok, latencyMs: Math.max(1, Date.now() - start) };
  } catch {
    return { ok: false, latencyMs: Math.max(1, Date.now() - start) };
  }
}
