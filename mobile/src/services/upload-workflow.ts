import type { JobStatusResponse, DocumentStatusResponse, UploadDocumentResponse } from './api';
import { getJobStatusAPI, getDocumentStatusAPI, uploadDocumentAPI } from './api';

export interface SelectedFileInfo {
  name: string;
  size: number;
  type: string;
  uri: string;
}

export type WorkflowStage = 'idle' | 'selecting' | 'uploading' | 'queued' | 'running' | 'completed' | 'failed';
export type DocumentStageStatus = 'uploading' | 'processing' | 'indexing' | 'ready' | 'failed' | null;

export interface UploadWorkflowState {
  stage: WorkflowStage;
  documentStatus: DocumentStageStatus;
  selectedFile: SelectedFileInfo | null;
  documentId: string | null;
  jobId: string | null;
  retryCount: number;
  chunks: number;
  pages: number;
  progressPct: number;
  error: string | null;
  diagnostic: unknown;
  isPolling: boolean;
  isProcessing: boolean;
  progressMessage: string;
}

export const INITIAL_WORKFLOW_STATE: UploadWorkflowState = {
  stage: 'idle',
  documentStatus: null,
  selectedFile: null,
  documentId: null,
  jobId: null,
  retryCount: 0,
  chunks: 0,
  pages: 0,
  progressPct: -1,
  error: null,
  diagnostic: null,
  isPolling: false,
  isProcessing: false,
  progressMessage: 'Select a document to begin upload.',
};

export const ALLOWED_FILE_EXTENSIONS = ['.pdf', '.docx', '.doc', '.txt', '.md', '.png', '.jpeg', '.jpg', '.webp'];
export const MAX_FILE_SIZE_BYTES = 100 * 1024 * 1024;

export function validateFileSelection(file: { name: string; size: number }): { valid: boolean; error?: string } {
  if (!file.name) return { valid: false, error: 'File name is required.' };
  const ext = '.' + (file.name.split('.').pop()?.toLowerCase() || '');
  if (!ALLOWED_FILE_EXTENSIONS.includes(ext)) {
    return {
      valid: false,
      error: `Unsupported file type: "${ext}". Supported: PDF, DOCX, TXT, MD, PNG, JPG, WEBP.`,
    };
  }
  if (file.size < 0) return { valid: false, error: 'File size is invalid.' };
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return {
      valid: false,
      error: `File exceeds maximum allowed size of 100MB (${(file.size / (1024 * 1024)).toFixed(1)} MB).`,
    };
  }
  return { valid: true };
}

const activePollingJobs = new Map<string, Promise<UploadWorkflowState>>();
const defaultDelay = (ms: number) => new Promise<void>(resolve => setTimeout(() => resolve(), ms));

export interface PollWorkflowOptions {
  intervalMs?: number;
  maxPolls?: number;
  token?: string;
  signal?: AbortSignal;
  onStateChange?: (state: UploadWorkflowState) => void;
  initialState?: UploadWorkflowState;
  getJobStatusFn?: (jobId: string, token?: string) => Promise<JobStatusResponse>;
  getDocumentStatusFn?: (documentId: string, token?: string) => Promise<DocumentStatusResponse>;
  delayFn?: (ms: number) => Promise<void>;
}

export async function pollJobWorkflow(
  jobId: string,
  documentId: string,
  options: PollWorkflowOptions = {},
): Promise<UploadWorkflowState> {
  if (!jobId) throw new Error('jobId is required to poll job workflow.');
  const existing = activePollingJobs.get(jobId);
  if (existing) return existing;

  const promise = executePollingLoop(jobId, documentId, options);
  activePollingJobs.set(jobId, promise);
  try {
    return await promise;
  } finally {
    activePollingJobs.delete(jobId);
  }
}

async function executePollingLoop(
  jobId: string,
  documentId: string,
  options: PollWorkflowOptions,
): Promise<UploadWorkflowState> {
  const {
    intervalMs = 1500,
    maxPolls = 120,
    token,
    signal,
    onStateChange,
    initialState,
    getJobStatusFn = getJobStatusAPI,
    getDocumentStatusFn = getDocumentStatusAPI,
    delayFn = defaultDelay,
  } = options;

  let state: UploadWorkflowState = {
    ...(initialState || INITIAL_WORKFLOW_STATE),
    jobId,
    documentId,
    isPolling: true,
    isProcessing: true,
    progressPct: Math.max(initialState?.progressPct ?? 25, 25),
    progressMessage: 'Job queued...',
  };

  const updateState = (partial: Partial<UploadWorkflowState>) => {
    state = { ...state, ...partial };
    onStateChange?.(state);
  };

  let consecutiveErrors = 0;
  const MAX_ERRORS = 5;

  for (let pollCount = 0; pollCount < maxPolls; pollCount++) {
    if (signal?.aborted) {
      updateState({ isPolling: false, isProcessing: false, progressMessage: 'Polling cancelled.' });
      return state;
    }

    let job: JobStatusResponse;
    try {
      job = await getJobStatusFn(jobId, token);
      consecutiveErrors = 0;
    } catch {
      consecutiveErrors++;
      if (consecutiveErrors >= MAX_ERRORS) {
        updateState({
          stage: 'failed',
          error: `Network error: failed to reach backend after ${MAX_ERRORS} attempts.`,
          isPolling: false,
          isProcessing: false,
          progressMessage: 'Network error communicating with backend.',
        });
        return state;
      }
      await delayFn(intervalMs);
      continue;
    }

    const retryCount = job.retryCount || 0;
    if (job.status === 'queued') {
      updateState({
        stage: 'queued',
        documentStatus: 'uploading',
        retryCount,
        progressPct: Math.min(45, 30 + pollCount * 2),
        progressMessage: retryCount > 0 ? `Queued (retry #${retryCount})...` : 'Queued in processing pipeline...',
      });
    } else if (job.status === 'running') {
      updateState({
        stage: 'running',
        documentStatus: 'processing',
        retryCount,
        progressPct: Math.min(88, 45 + pollCount * 4),
        progressMessage: 'Extracting & indexing document content...',
      });
    } else if (job.status === 'completed') {
      updateState({
        stage: 'completed',
        documentStatus: 'indexing',
        retryCount,
        progressPct: 95,
        progressMessage: 'Verifying document index...',
      });
      try {
        const docStatus = await getDocumentStatusFn(documentId, token);
        updateState({
          stage: 'completed',
          documentStatus: (docStatus.status as DocumentStageStatus) || 'ready',
          chunks: docStatus.chunks || 0,
          pages: docStatus.pages || 0,
          progressPct: 100,
          isPolling: false,
          isProcessing: false,
          progressMessage: docStatus.status === 'ready' ? 'Ready — Document indexed.' : `Status: ${docStatus.status}`,
        });
      } catch {
        updateState({
          stage: 'completed',
          documentStatus: 'ready',
          progressPct: 100,
          isPolling: false,
          isProcessing: false,
          progressMessage: 'Job completed successfully.',
        });
      }
      return state;
    } else if (job.status === 'failed') {
      updateState({
        stage: 'failed',
        documentStatus: 'failed',
        retryCount,
        error: job.error || 'Job processing failed on backend.',
        diagnostic: job.diagnostic || null,
        isPolling: false,
        isProcessing: false,
        progressMessage: 'Document processing failed.',
      });
      return state;
    }

    await delayFn(intervalMs);
  }

  updateState({
    stage: 'failed',
    error: 'Processing timed out while waiting for background worker.',
    isPolling: false,
    isProcessing: false,
    progressMessage: 'Processing timed out.',
  });
  return state;
}

export interface ExecuteUploadOptions {
  file: SelectedFileInfo;
  token?: string;
  signal?: AbortSignal;
  onStateChange?: (state: UploadWorkflowState) => void;
  uploadFn?: (uri: string, name: string, type: string, token?: string) => Promise<UploadDocumentResponse>;
  getJobStatusFn?: (jobId: string, token?: string) => Promise<JobStatusResponse>;
  getDocumentStatusFn?: (documentId: string, token?: string) => Promise<DocumentStatusResponse>;
  delayFn?: (ms: number) => Promise<void>;
}

export async function executeUploadWorkflow(options: ExecuteUploadOptions): Promise<UploadWorkflowState> {
  const {
    file,
    token,
    signal,
    onStateChange,
    uploadFn = uploadDocumentAPI,
    getJobStatusFn = getJobStatusAPI,
    getDocumentStatusFn = getDocumentStatusAPI,
    delayFn = defaultDelay,
  } = options;

  let state: UploadWorkflowState = {
    ...INITIAL_WORKFLOW_STATE,
    selectedFile: file,
    isProcessing: true,
    progressPct: 8,
  };

  const updateState = (partial: Partial<UploadWorkflowState>) => {
    state = { ...state, ...partial };
    onStateChange?.(state);
  };

  const validation = validateFileSelection(file);
  if (!validation.valid) {
    updateState({
      stage: 'failed',
      error: validation.error || 'Invalid file.',
      isProcessing: false,
      progressMessage: validation.error || 'Invalid file.',
    });
    return state;
  }

  updateState({
    stage: 'uploading',
    documentStatus: 'uploading',
    progressPct: 16,
    progressMessage: `Uploading ${file.name}...`,
  });

  if (signal?.aborted) {
    updateState({ stage: 'idle', isProcessing: false, progressMessage: 'Upload cancelled.' });
    return state;
  }

  let uploadRes: UploadDocumentResponse;
  try {
    uploadRes = await uploadFn(file.uri, file.name, file.type, token);
  } catch (err: unknown) {
    updateState({
      stage: 'failed',
      error: err instanceof Error ? err.message : 'Failed to upload document.',
      isProcessing: false,
      progressMessage: 'Upload failed.',
    });
    return state;
  }

  updateState({
    stage: 'queued',
    documentId: uploadRes.documentId,
    jobId: uploadRes.jobId,
    progressPct: 26,
    progressMessage: 'Upload successful. Queued for indexing...',
  });

  return pollJobWorkflow(uploadRes.jobId, uploadRes.documentId, {
    token,
    signal,
    initialState: state,
    onStateChange: updateState,
    getJobStatusFn,
    getDocumentStatusFn,
    delayFn,
  });
}
