/**
 * Client-side proxy adapter to server-side `/api/ai/*` routes.
 * Never imports `@google/genai` or handles API keys in the browser.
 * Propagates real HTTP / upstream errors transparently without simulating fake AI output.
 */

export interface AiHealthStatus {
  configured: boolean;
  provider: string;
  model: string;
  timestamp: string;
}

export interface AiOcrResponse {
  model: string;
  extractedText: string;
  detectedScales: string[];
  legendItems: string[];
  titleBlockNotes?: string;
  legibilityAssessment: string;
  hasLowResolutionWarning: boolean;
}

export interface AiPlanElementDto {
  category: string;
  label: string;
  xMin: number;
  yMin: number;
  xMax: number;
  yMax: number;
  confidence: number;
  notes?: string;
}

export interface AiPlanFindingDto {
  discipline: string;
  element: string;
  description: string;
  evidence: string;
  normReference?: string;
  criterion?: string;
  severity: string;
  verificationStatus: string;
  consequence?: string;
  recommendation: string;
  x: number;
  y: number;
}

export interface AiAnalyzePlanResponse {
  model: string;
  pageSummary: string;
  detectedNominalScales?: string[];
  detectedLegendEntries?: string[];
  elements: AiPlanElementDto[];
  visualFindings: AiPlanFindingDto[];
  unidentifiedElementsNotes?: string;
  limitations: string;
}

export interface AiAnalyzeMemorialResponse {
  model: string;
  summary: string;
  buildingCharacteristics?: string;
  occupancyAndUse?: string;
  builtAreaM2?: number | null;
  heightM?: number | null;
  floorsCount?: number | null;
  estimatedPopulation?: number | null;
  constructiveFeatures?: string;
  riskClassification?: string;
  fireReserveLiters?: number | null;
  plannedSystems: string[];
  sizingCriteria?: string[];
  specifiedMaterials?: string[];
  declaredEquipment: Array<{
    category: string;
    label: string;
    quantity: number;
    specification?: string;
    floorOrArea?: string;
  }>;
  citedNorms: Array<{
    code: string;
    title?: string;
    jurisdictionHint?: string;
  }>;
  calculationParams?: string[];
  premises?: string[];
  missingInfo: string[];
  limitations: string;
}

export interface AiDeepAuditResponse {
  model: string;
  executiveDiagnosis: string;
  presentDisciplines: string[];
  missingDisciplines: string[];
  plansAnalysisSummary?: string;
  memorialsAnalysisSummary?: string;
  calculationsCheckSummary?: string;
  normativeCheckSummary?: string;
  preliminaryOpinion: string;
  limitations: string[];
  referencesConsulted?: string[];
  findings: Array<{
    discipline: string;
    floorLabel?: string;
    documentId?: string;
    pageNumber?: number;
    x?: number;
    y?: number;
    element: string;
    description: string;
    evidence: string;
    normReference?: string;
    criterion?: string;
    severity: string;
    verificationStatus: string;
    epistemicType: string;
    consequence?: string;
    recommendation: string;
    priority?: string;
  }>;
}

export interface AiCompareRevisionsResponse {
  model: string;
  summary: string;
  changes: Array<{
    category: string;
    changeType: string;
    description: string;
    safetyImpact: string;
    severity: string;
    actionRequired?: string;
  }>;
  recalculationTriggers: string[];
  limitations: string;
}

export interface AiChatResponse {
  model: string;
  answer: string;
  citations: string[];
  epistemicNotes: string;
  jumpTargets?: Array<{
    label: string;
    findingCode?: string;
    documentId?: string;
    pageNumber?: number;
    x?: number;
    y?: number;
  }>;
}

export class AiApiError extends Error {
  status: number;
  code: string;
  constructor(message: string, status: number, code = 'API_ERROR') {
    super(message);
    this.name = 'AiApiError';
    this.status = status;
    this.code = code;
  }
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new AiApiError(
      'Modo offline detectado. As análises de IA exigem conexão com o servidor; ferramentas de visualização, calibração, medição e cálculos determinísticos seguem operando localmente.',
      0,
      'OFFLINE'
    );
  }
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Sygma-Client': 'sygma-ai-analyzer',
    },
    body: JSON.stringify(body),
  });
  let payload: Record<string, unknown> = {};
  try {
    payload = (await response.json()) as Record<string, unknown>;
  } catch {
    payload = {};
  }
  if (!response.ok) {
    const msg =
      typeof payload.error === 'string'
        ? payload.error
        : `Erro HTTP ${response.status} ao consultar o servidor de IA.`;
    const code = typeof payload.code === 'string' ? payload.code : `HTTP_${response.status}`;
    throw new AiApiError(msg, response.status, code);
  }
  return payload as T;
}

export async function checkAiHealth(): Promise<AiHealthStatus> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      configured: false,
      provider: 'offline',
      model: 'offline',
      timestamp: new Date().toISOString(),
    };
  }
  try {
    const res = await fetch('/api/ai/health', { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as AiHealthStatus;
  } catch {
    return {
      configured: false,
      provider: 'unreachable',
      model: 'unavailable',
      timestamp: new Date().toISOString(),
    };
  }
}

export function requestPageOcr(payload: {
  imageBase64: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  fileName: string;
  pageNumber: number;
}): Promise<AiOcrResponse> {
  return postJson<AiOcrResponse>('/api/ai/ocr-page', payload);
}

export function requestAnalyzePlan(payload: {
  imageBase64: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  projectName: string;
  stateUf: string;
  city: string;
  occupancy: string;
  fileName: string;
  discipline: string;
  floorLabel: string;
  pageNumber: number;
  isCalibrated: boolean;
  scaleInfo: string;
  extractedTextSnippet: string;
  resolutionQuality: 'ADEQUADA' | 'MEDIA' | 'BAIXA';
}): Promise<AiAnalyzePlanResponse> {
  return postJson<AiAnalyzePlanResponse>('/api/ai/analyze-plan', payload);
}

export function requestAnalyzeMemorial(payload: {
  projectName: string;
  stateUf: string;
  documentName: string;
  text: string;
}): Promise<AiAnalyzeMemorialResponse> {
  return postJson<AiAnalyzeMemorialResponse>('/api/ai/analyze-memorial', payload);
}

export function requestDeepAudit(payload: {
  projectSummary: Record<string, unknown>;
  stateUf: string;
  stateAgency: string;
  normPrefix: string;
  documents: Array<Record<string, unknown>>;
  memorials: Array<Record<string, unknown>>;
  measurements: Array<Record<string, unknown>>;
  elementsSummary: Array<Record<string, unknown>>;
  calculations: Array<Record<string, unknown>>;
  normsCatalog: Array<Record<string, unknown>>;
  deterministicFindings: Array<Record<string, unknown>>;
}): Promise<AiDeepAuditResponse> {
  return postJson<AiDeepAuditResponse>('/api/ai/deep-audit', payload);
}

export function requestCompareRevisions(payload: {
  projectName: string;
  stateUf: string;
  revALabel: string;
  revBLabel: string;
  pixelDiffPercent?: number;
  elementDeltas: Array<Record<string, unknown>>;
  measurementDeltas: Array<Record<string, unknown>>;
  findingDeltas?: Record<string, unknown>;
  revAImageBase64?: string;
  revBImageBase64?: string;
  imageMimeType?: 'image/png' | 'image/jpeg' | 'image/webp';
}): Promise<AiCompareRevisionsResponse> {
  return postJson<AiCompareRevisionsResponse>('/api/ai/compare-revisions', payload);
}

export function requestAssistantChat(payload: {
  projectName: string;
  stateUf: string;
  stateAgency: string;
  message: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  contextJson: string;
  activePageImageBase64?: string;
  activePageMimeType?: 'image/png' | 'image/jpeg' | 'image/webp';
  activePageLabel?: string;
}): Promise<AiChatResponse> {
  return postJson<AiChatResponse>('/api/ai/chat', payload);
}
