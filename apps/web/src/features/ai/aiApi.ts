import { API_BASE_URL } from '../../config';
import { parseApiResponse } from '../../lib/api';

export interface AiProviderStatus {
  id: string;
  hasApiKey: boolean;
  apiKey?: string | null;
  apiKeyLast4: string | null;
  chatModel: string | null;
  embeddingModel: string | null;
  baseUrl: string | null;
  lastTestedAt: string | null;
  lastTestOk: boolean | null;
  lastTestMessage: string | null;
  isActive: boolean;
}

export interface AiSettingsStatus {
  hasApiKey: boolean;
  apiKey?: string | null;
  apiKeyLast4: string | null;
  provider: string;
  embeddingProvider: string;
  chatModel: string;
  embeddingModel: string;
  baseUrl?: string | null;
  isEnabled: boolean;
  readerAiEnabled: boolean;
  librarianAiEnabled: boolean;
  useMajor?: boolean;
  useCategory?: boolean;
  useHistory?: boolean;
  useReviews?: boolean;
  useGoals?: boolean;
  recommendEnabled?: boolean;
  trendsEnabled?: boolean;
  overduePredictEnabled?: boolean;
  lastTestedAt: string | null;
  lastTestOk: boolean | null;
  lastTestMessage: string | null;
  documentsSyncedAt: string | null;
  documentCount: number;
  canEditApiKey: boolean;
  accountEnabled?: boolean;
  useForLibrary?: boolean;
  needsReindex?: boolean;
  activeLibrarianUserId?: string | null;
  libraryLibrarianName?: string | null;
  providers?: AiProviderStatus[];
  librarianAccounts?: LibrarianAiAccount[];
}

export interface LibrarianAiAccount {
  userId: string;
  fullName: string;
  email: string;
  hasApiKey: boolean;
  isEnabled: boolean;
  isLibraryActive: boolean;
  provider: string;
  chatModel: string;
  embeddingModel: string;
  lastTestedAt: string | null;
  lastTestOk: boolean | null;
  lastTestMessage: string | null;
  lastUsedAt?: string | null;
}

export interface AiConnectionTest {
  ok: boolean;
  message: string;
  testedAt: string;
  provider?: string;
}

export type AiServiceFlag =
  | 'isEnabled'
  | 'readerAiEnabled'
  | 'librarianAiEnabled'
  | 'recommendEnabled'
  | 'trendsEnabled'
  | 'overduePredictEnabled';

export interface RagSource {
  sourceType: string;
  sourceId: string;
  title: string;
  score: number;
  author?: string | null;
  coverImageUrl?: string | null;
  isbn?: string | null;
  code?: string | null;
  publishedYear?: number | null;
  availableCopies?: number;
  totalCopies?: number;
  location?: string | null;
  categories?: string[];
  matchLabel?: string | null;
}

export interface RagAskResult {
  answer: string;
  sources: RagSource[];
}

export interface LibrarianBookSearchHistoryItem {
  id: string;
  createdAt: string;
  readerName: string;
  readerCode?: string | null;
  question: string;
  answer: string;
  sources: RagSource[];
}

export interface LibrarianBookSearchHistoryPage {
  items: LibrarianBookSearchHistoryItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface MarketBookSourceReference {
  sourceName: string;
  sourceUrl: string;
  capturedAt: string | null;
  importedAt: string;
  readCount?: number | null;
  viewCount?: number | null;
  salesCount?: number | null;
  averageRating?: number | null;
  ratingCount?: number | null;
  rank?: number | null;
  price?: number | null;
  evidenceSnippet?: string | null;
}

export interface MarketBookSuggestion {
  title: string;
  author?: string | null;
  publisher?: string | null;
  isbn?: string | null;
  publishedYear?: number | null;
  category: string;
  coverImageUrl?: string | null;
  referencePrice?: number | null;
  readCount?: number | null;
  viewCount?: number | null;
  salesCount?: number | null;
  averageRating?: number | null;
  ratingCount?: number | null;
  bestRank?: number | null;
  sourceCount: number;
  score: number;
  confidence: number;
  priority: string;
  reason: string;
  sources: MarketBookSourceReference[];
}

export interface MarketBookSourceStatus {
  sourceName: string;
  status: string;
  resultCount: number;
  bookCount: number;
  lastCapturedAt: string | null;
  lastImportedAt: string | null;
  error?: string | null;
  isAutomaticConnection: boolean;
}

export interface MarketBookAnalysisResult {
  analysisId: string;
  category: string;
  analyzedAt: string;
  importedRecordCount: number;
  suggestedBookCount: number;
  highlyRecommendedCount: number;
  sourceCount: number;
  scoringCriteria: Array<{ name: string; weight: number }>;
  summary: string;
  sources: MarketBookSourceStatus[];
  webResults?: Array<{
    title: string;
    sourceName: string;
    sourceUrl: string;
    snippet?: string | null;
    capturedAt?: string | null;
  }>;
  suggestions: MarketBookSuggestion[];
}

export interface MarketBookMarketRecord {
  sourceName: string;
  title: string;
  author?: string | null;
  publisher?: string | null;
  isbn?: string | null;
  publishedYear?: number | null;
  category: string;
  coverImageUrl?: string | null;
  price?: number | null;
  readCount?: number | null;
  viewCount?: number | null;
  salesCount?: number | null;
  averageRating?: number | null;
  ratingCount?: number | null;
  rank?: number | null;
  sourceUrl: string;
  capturedAt?: string | null;
}

export interface MarketBookAnalysisHistoryItem {
  analysisId: string;
  category: string;
  analyzedAt: string;
  importedRecordCount: number;
  suggestedBookCount: number;
}

export interface ReaderPolicyAnswerSource {
  code: string;
  name: string;
  description?: string | null;
  policyType: string;
  parameters: Array<{ key: string; value: string; label?: string | null }>;
}

export interface RagReindexResult {
  booksIndexed: number;
  policiesIndexed: number;
  skippedUnchanged: number;
  failed: number;
  documentCount: number;
  syncedAt: string;
}

export interface RagReindexJob {
  jobId: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  completedItems: number;
  totalItems: number;
  message: string;
  result: RagReindexResult | null;
}

export interface RagReindexResult {
  booksIndexed: number;
  policiesIndexed: number;
  skippedUnchanged: number;
  failed: number;
  documentCount: number;
  syncedAt: string;
}

export interface AiBookSuggestion {
  id: string;
  title: string;
  borrowCount?: number;
  author?: string | null;
  coverImageUrl?: string | null;
  reason?: string | null;
  availableCopies?: number;
  totalCopies?: number;
  averageRating?: number;
  reviewCount?: number;
  categories?: string[];
}

export interface AiReadingTrends {
  days: number;
  borrowed: number;
  returned: number;
  overdue: number;
  dueSoon: number;
}

export interface AiCriterion {
  id: string;
  label: string;
  count: number;
  detail: string;
  hasData: boolean;
}

export interface AiOverdueRiskItem {
  loanId: string;
  readerName: string;
  bookTitle: string;
  overdueDays: number;
  risk: string;
}

export interface AiLibrarianWorkspace {
  criteria: AiCriterion[];
  trends: AiReadingTrends;
  topBorrowed: AiBookSuggestion[];
  overdueRisks: AiOverdueRiskItem[];
}

interface ApiEnvelope<T> {
  success?: boolean;
  data?: T;
  error?: string;
}

async function callApi<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init.headers as Record<string, string> | undefined),
    },
  });
  const result = await parseApiResponse<ApiEnvelope<T>>(response);
  if (!response.ok || !result?.success || result.data === undefined) {
    throw new Error(result?.error || `Không gọi được dịch vụ AI (HTTP ${response.status}).`);
  }
  return result.data;
}

const json = (body: object) => ({ method: 'POST', body: JSON.stringify(body) });

export const getAiSettings = (token: string) =>
  callApi<AiSettingsStatus>(token, '/api/v1/ai/settings', { method: 'GET' });

export const saveAdminAiSettings = (token: string, payload: Record<string, unknown>) =>
  callApi<AiSettingsStatus>(token, '/api/v1/ai/settings', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });

export const saveLibrarianAiSettings = (
  token: string,
  payload: {
    librarianAiEnabled: boolean;
    useMajor?: boolean;
    useCategory?: boolean;
    useHistory?: boolean;
    useReviews?: boolean;
    useGoals?: boolean;
  },
) => callApi<AiSettingsStatus>(token, '/api/v1/ai/librarian-settings', {
  method: 'PATCH',
  body: JSON.stringify(payload),
});

export const saveMyAiSettings = (token: string, payload: Record<string, unknown>) =>
  callApi<AiSettingsStatus>(token, '/api/v1/ai/my-settings', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });

export const markMyAiForLibrary = (token: string) =>
  callApi<AiSettingsStatus>(token, '/api/v1/ai/my-settings/use-for-library', { method: 'POST' });

export const setLibrarianAiAccountEnabled = (token: string, userId: string, isEnabled: boolean) =>
  callApi<AiSettingsStatus>(token, `/api/v1/ai/librarians/${userId}`, {
    method: 'PATCH',
    body: JSON.stringify({ isEnabled }),
  });

export const testAiConnection = (token: string, provider?: string) =>
  callApi<AiConnectionTest>(token, '/api/v1/ai/test', json({ provider }));

export const reindexRag = (token: string) =>
  callApi<RagReindexJob>(token, '/api/v1/ai/reindex', { method: 'POST' });

export const getRagReindexJob = (token: string, jobId: string) =>
  callApi<RagReindexJob>(token, `/api/v1/ai/reindex/${jobId}`, { method: 'GET' });

export const runRagReindex = async (
  token: string,
  onProgress?: (job: RagReindexJob) => void,
): Promise<RagReindexResult> => {
  let job = await reindexRag(token);
  onProgress?.(job);
  while (job.status === 'queued' || job.status === 'running') {
    await new Promise((resolve) => window.setTimeout(resolve, 1000));
    job = await getRagReindexJob(token, job.jobId);
    onProgress?.(job);
  }
  if (job.status === 'failed') throw new Error(job.message);
  if (!job.result) throw new Error('Tác vụ đồng bộ kết thúc nhưng không có kết quả trả về.');
  return job.result;
};

export const getAcquisitionSuggestions = (
  token: string,
  category: string | null,
  records: MarketBookMarketRecord[],
) => callApi<MarketBookAnalysisResult>(token, '/api/v1/ai/acquisition-suggestions', json({ category, records }));

export const collectAcquisitionSuggestions = (token: string, category: string, searchText?: string) =>
  callApi<MarketBookAnalysisResult>(token, '/api/v1/ai/acquisition-suggestions/collect', json({ category, searchText }));

export const getAcquisitionSuggestionHistory = (token: string, limit = 20) =>
  callApi<MarketBookAnalysisHistoryItem[]>(token, `/api/v1/ai/acquisition-suggestions/history?limit=${limit}`, { method: 'GET' });

export const getLibrarianWorkspace = (token: string, days = 30) =>
  callApi<AiLibrarianWorkspace>(token, `/api/v1/ai/librarian-workspace?days=${days}`, { method: 'GET' });

export const getPersonalizedRecommendations = (token: string) =>
  callApi<AiBookSuggestion[]>(token, '/api/v1/rag/recommendations', { method: 'GET' });

export const askRag = (token: string, question: string, conversationContext?: string, topic?: string) =>
  callApi<RagAskResult>(token, '/api/v1/rag/ask', json({ question, conversationContext, topic }));

export const getLibrarianBookSearchHistory = (
  token: string,
  filters: { from?: string; to?: string; search?: string; page?: number; pageSize?: number },
) => {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => { if (value !== undefined && value !== '') params.set(key, String(value)); });
  return callApi<LibrarianBookSearchHistoryPage>(token, `/api/v1/librarian/ai/book-search-history?${params}`, { method: 'GET' });
};

export const getReaderAiSuggestedQuestions = (token: string) =>
  callApi<string[]>(token, '/api/v1/rag/suggested-questions', { method: 'GET' });

export const getReaderPolicyAnswerSources = (token: string) =>
  callApi<ReaderPolicyAnswerSource[]>(token, '/api/v1/rag/reader-policies', { method: 'GET' });

export const saveReaderAiSuggestedQuestions = (token: string, questions: string[]) =>
  callApi<string[]>(token, '/api/v1/rag/suggested-questions', {
    method: 'PUT',
    body: JSON.stringify(questions),
  });
