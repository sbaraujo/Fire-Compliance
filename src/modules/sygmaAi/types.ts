/**
 * Canonical Domain Types — SYGMA AI (Fire Protection Project Analyzer)
 * Integrated with existing SYGMA FIRE COMPLIANCE AI multi-tenant & offline-first IndexedDB architecture.
 */

export type ProjectDiscipline =
  | 'ARQUITETURA'
  | 'IMPLANTACAO_SITUACAO'
  | 'CORTES_FACHADAS'
  | 'PREVENCAO_GERAL'
  | 'SAIDAS_EMERGENCIA'
  | 'EXTINTORES'
  | 'HIDRANTES'
  | 'SPRINKLERS'
  | 'DETECCAO_ALARME'
  | 'ILUMINACAO_EMERGENCIA'
  | 'SINALIZACAO_EMERGENCIA'
  | 'COMPARTIMENTACAO'
  | 'CONTROLE_FUMACA'
  | 'PRESSURIZACAO'
  | 'GAS_GLP'
  | 'ELETRICO_SEGURANCA'
  | 'INSTALACOES_ESPECIAIS'
  | 'MEMORIAL_DESCRITIVO'
  | 'MEMORIAL_CALCULO'
  | 'ESPECIFICACAO_TECNICA'
  | 'PLANILHA_QUANTITATIVA'
  | 'RELATORIO_PARECER'
  | 'NORMATIVO_USUARIO';

export type AuditDiscipline =
  | 'SAIDAS_EMERGENCIA'
  | 'EXTINTORES'
  | 'HIDRANTES'
  | 'SPRINKLERS'
  | 'DETECCAO_ALARME'
  | 'COMPARTIMENTACAO'
  | 'CONTROLE_FUMACA'
  | 'INSTALACOES_ESPECIAIS'
  | 'GERAL_DOCUMENTAL';

export type DocumentKind = 'PLANTA' | 'MEMORIAL' | 'CALCULO' | 'PLANILHA' | 'ESPECIFICACAO' | 'PARECER' | 'NORMA';

export type DocumentFormat = 'PDF' | 'DOCX' | 'XLSX' | 'CSV' | 'IMAGE' | 'TIFF' | 'TXT';

export type CalibrationUnit = 'mm' | 'cm' | 'm';

export type ResolutionQuality = 'ADEQUADA' | 'MEDIA' | 'BAIXA';

export type MeasurementToolType =
  | 'LINEAR'
  | 'PERIMETRO'
  | 'AREA'
  | 'LARGURA_PORTA'
  | 'CORREDOR'
  | 'ESCADA'
  | 'RAMPA'
  | 'DIST_EQUIPAMENTOS'
  | 'DIST_SAIDA'
  | 'PERCURSO_FUGA'
  | 'AREA_COMPARTIMENTO'
  | 'DIST_HIDRANTES'
  | 'AFASTAMENTO'
  | 'DIMENSAO_AMBIENTE';

export type ElementCategory =
  | 'PAREDE'
  | 'PORTA'
  | 'JANELA'
  | 'ESCADA'
  | 'RAMPA'
  | 'ELEVADOR'
  | 'CORREDOR'
  | 'CIRCULACAO'
  | 'COMPARTIMENTO'
  | 'AREA_TECNICA'
  | 'ROTA_FUGA'
  | 'SAIDA_EMERGENCIA'
  | 'HIDRANTE'
  | 'MANGOTINHO'
  | 'EXTINTOR'
  | 'SPRINKLER'
  | 'DETECTOR_FUMACA'
  | 'DETECTOR_TERMICO'
  | 'ACIONADOR_MANUAL'
  | 'SIRENE'
  | 'SINALIZADOR'
  | 'LUMINARIA_EMERGENCIA'
  | 'REGISTRO'
  | 'BOMBA_INCENDIO'
  | 'RESERVATORIO'
  | 'TUBULACAO'
  | 'VALVULA'
  | 'PRESSURIZACAO'
  | 'DAMPER_CONTROLE_FUMACA';

export type ValidationStatus = 'PENDENTE' | 'CONFIRMADO' | 'CORRIGIDO' | 'REJEITADO';

export type FindingSeverity = 'CRITICA' | 'ALTA' | 'MEDIA' | 'BAIXA' | 'INFORMATIVA';

export type VerificationStatus =
  | 'COMPROVADO'
  | 'NAO_VERIFICAVEL'
  | 'DOCUMENTACAO_INSUFICIENTE'
  | 'REQUER_VALIDACAO_PROFISSIONAL';

export type EpistemicType =
  | 'FATO_DOCUMENTAL'
  | 'RESULTADO_CALCULO'
  | 'INFERENCIA_IA'
  | 'RECOMENDACAO_TECNICA'
  | 'NAO_VERIFICAVEL';

export type FindingResolutionStatus = 'ABERTA' | 'EM_REVISAO' | 'RESOLVIDA' | 'JUSTIFICADA';

export type FindingPriority = 'IMEDIATA' | 'ALTA' | 'MEDIA' | 'BAIXA';

export type NormValidityStatus =
  | 'CONFIRMAR_VIGENCIA'
  | 'VIGENTE_CONFIRMADA'
  | 'EM_REVISAO'
  | 'REVOGADA';

export interface NormPoint {
  x: number; // 0..1 normalized to unrotated page width
  y: number; // 0..1 normalized to unrotated page height
}

export interface NormRect {
  x: number; // 0..1
  y: number; // 0..1
  w: number; // 0..1
  h: number; // 0..1
}

export interface AnalyzerProject {
  id: string;
  organizationId: string;
  buildingId: string | null; // Optional link to Phase 1 Building
  code: string;
  name: string;
  clientName: string;
  technicalResponsible: string;
  creaReg: string;
  stateUf: string; // Brazilian UF
  city: string;
  occupancyGroup: string;
  occupancyDivision: string;
  builtAreaM2: number;
  heightM: number;
  floorsCount: number;
  estimatedPopulation: number;
  activeRevision: string; // e.g. 'Rev. 00'
  revisions: string[];
  specialInstallations: string[];
  notes: string;
  isDemo?: boolean;
  lastDeepAuditAt: string | null;
  lastDeepAuditSummary: DeepAuditSnapshot | null;
  createdAt: string;
  updatedAt: string;
}

export interface DeepAuditSnapshot {
  executedAt: string;
  modelName: string;
  mode: 'HYBRID_AI_DETERMINISTIC' | 'DETERMINISTIC_OFFLINE';
  filesProcessed: number;
  pagesAnalyzed: number;
  elementsRecognized: number;
  unidentifiedNotes: string;
  validatedMeasurements: number;
  executiveDiagnosis: string;
  presentDisciplines: string[];
  missingDisciplines: string[];
  plansAnalysisSummary: string;
  memorialsAnalysisSummary: string;
  calculationsCheckSummary: string;
  normativeCheckSummary: string;
  preliminaryOpinion: string;
  limitations: string[];
  referencesConsulted: string[];
}

export interface PageTextMeta {
  pageNumber: number;
  widthPts: number;
  heightPts: number;
  charCount: number;
  isLikelyScanned: boolean;
  vectorOpsCount: number;
  detectedNominalScales: string[];
  text: string;
  ocrApplied: boolean;
  ocrText?: string;
  resolutionQuality: ResolutionQuality;
  pageHash?: string;
}

export interface ProjectDocument {
  id: string;
  organizationId: string;
  projectId: string;
  fileName: string;
  mimeType: string;
  format: DocumentFormat;
  sizeBytes: number;
  sha256: string;
  duplicateOfDocId: string | null;
  discipline: ProjectDiscipline;
  docKind: DocumentKind;
  floorLabel: string; // e.g., 'Térreo', '1º Pavimento', 'Geral'
  revision: string; // e.g., 'Rev. 00'
  pageCount: number;
  isVectorPdf: boolean;
  isScannedLikely: boolean;
  extractedText: string;
  extractedTablesPreview: string[][];
  pagesMeta: PageTextMeta[];
  detectedScales: string[];
  autoClassificationNote: string;
  uploadedBy: string;
  uploadedAt: string;
  isDemo?: boolean;
}

export interface ProjectDocumentBlob {
  id: string; // Matches ProjectDocument.id
  organizationId: string;
  projectId: string;
  mimeType: string;
  dataUrl: string; // Persisted offline in IndexedDB
}

export interface PageCalibration {
  id: string;
  organizationId: string;
  projectId: string;
  documentId: string;
  pageNumber: number;
  regionLabel: string; // 'Página inteira' or custom region name
  regionRect: NormRect | null; // null => applies to full page
  pointA: NormPoint;
  pointB: NormPoint;
  realDistanceInput: number;
  unit: CalibrationUnit;
  realDistanceMeters: number;
  /** Meters per 1.0 normalized horizontal/vertical span accounting for page aspect ratio */
  pageAspectRatio: number; // width / height
  metersPerNormWidth: number;
  nominalScaleRef: string; // e.g. '1:100' (reference only!)
  resolutionQuality: ResolutionQuality;
  calibratedBy: string;
  calibratedAt: string;
}

export interface PlanMeasurement {
  id: string;
  organizationId: string;
  projectId: string;
  documentId: string;
  pageNumber: number;
  toolType: MeasurementToolType;
  label: string;
  floorLabel: string;
  points: NormPoint[];
  closed: boolean;
  /** Computed length/perimeter in meters (null if uncalibrated) */
  valueMeters: number | null;
  /** Computed area in m² (only for AREA / AREA_COMPARTIMENTO) */
  areaM2: number | null;
  displayUnit: CalibrationUnit;
  calibrationId: string | null;
  isCalibrated: boolean;
  resolutionQuality: ResolutionQuality;
  validityNote: string;
  createdBy: string;
  createdAt: string;
}

export interface PlanElement {
  id: string;
  organizationId: string;
  projectId: string;
  documentId: string;
  pageNumber: number;
  floorLabel: string;
  category: ElementCategory;
  label: string;
  bbox: NormRect;
  source: 'AI_VISION' | 'MANUAL';
  confidence: number; // 0..1
  validationStatus: ValidationStatus;
  notes: string;
  validatedBy: string | null;
  validatedAt: string | null;
  createdAt: string;
}

export interface PlanAnnotation {
  id: string;
  organizationId: string;
  projectId: string;
  documentId: string;
  pageNumber: number;
  kind: 'NOTA' | 'AMBIENTE' | 'TRAJETO' | 'REGIAO';
  label: string;
  color: string;
  points: NormPoint[];
  createdBy: string;
  createdAt: string;
}

export interface DeclaredEquipmentItem {
  category: string;
  label: string;
  quantity: number;
  specification: string;
  floorOrArea: string;
}

export interface CitedNormItem {
  code: string;
  title: string;
  jurisdictionHint: string;
}

export interface MemorialRecord {
  id: string;
  organizationId: string;
  projectId: string;
  documentId: string;
  documentName: string;
  revision: string;
  extractionMode: 'GEMINI_AI' | 'DETERMINISTIC_REGEX';
  modelName: string;
  summary: string;
  buildingCharacteristics: string;
  occupancyAndUse: string;
  builtAreaM2: number | null;
  heightM: number | null;
  floorsCount: number | null;
  estimatedPopulation: number | null;
  constructiveFeatures: string;
  riskClassification: string;
  fireReserveLiters: number | null;
  plannedSystems: string[];
  sizingCriteria: string[];
  specifiedMaterials: string[];
  declaredEquipment: DeclaredEquipmentItem[];
  citedNorms: CitedNormItem[];
  calculationParams: string[];
  premises: string[];
  missingInfo: string[];
  limitations: string;
  extractedAt: string;
}

export interface DivergenceRow {
  id: string;
  category: string;
  topic: string;
  memorialValue: string;
  plansOrSystemValue: string;
  location: string;
  sourceDoc: string;
  evidence: string;
  severity: FindingSeverity;
  verificationStatus: VerificationStatus;
  recommendation: string;
}

export type CalculationKind =
  | 'SAIDAS_POPULACAO'
  | 'PERDA_CARGA_HAZEN'
  | 'PERDA_CARGA_DARCY'
  | 'HIDRANTES_RTI'
  | 'SPRINKLERS'
  | 'BOMBA_INCENDIO'
  | 'AUTONOMIA_BATERIAS'
  | 'COBERTURA_EQUIPAMENTOS'
  | 'CARGA_INCENDIO_AUX';

export interface SavedCalculation {
  id: string;
  organizationId: string;
  projectId: string;
  kind: CalculationKind;
  title: string;
  discipline: AuditDiscipline;
  formulaLatexText: string;
  variablesDesc: Array<{ symbol: string; meaning: string; unit: string; value: string }>;
  inputs: Record<string, number | string>;
  hypotheses: string[];
  results: Array<{ label: string; value: string; unit: string; highlight?: boolean }>;
  consistencyChecks: Array<{ status: 'OK' | 'ALERTA'; message: string }>;
  normReference: string;
  memoryText: string;
  createdBy: string;
  createdAt: string;
}

export interface ProjectFinding {
  id: string;
  organizationId: string;
  projectId: string;
  code: string; // e.g. OC-001
  revision: string;
  discipline: AuditDiscipline;
  floorLabel: string;
  documentId: string | null;
  documentName: string;
  pageNumber: number | null;
  /** Normalized point 0..1 on the page for direct AI pointing on the plan! */
  coord: NormPoint | null;
  element: string;
  description: string;
  evidence: string;
  normReference: string;
  criterion: string;
  severity: FindingSeverity;
  verificationStatus: VerificationStatus;
  epistemicType: EpistemicType;
  consequence: string;
  recommendation: string;
  priority: FindingPriority;
  status: FindingResolutionStatus;
  designerResponse: string;
  responsible: string;
  source: 'DEEP_AUDIT_AI' | 'PLAN_VISION_AI' | 'DETERMINISTIC_ENGINE' | 'MANUAL';
  createdAt: string;
  updatedAt: string;
}

export interface NormUpdateEntry {
  date: string;
  note: string;
  by: string;
}

export interface NormRecord {
  id: string;
  organizationId: string;
  code: string;
  title: string;
  category: 'ABNT_NBR' | 'LEGISLACAO_ESTADUAL' | 'IT_CBM' | 'DECRETO' | 'MUNICIPAL' | 'OCUPACAO' | 'USUARIO';
  jurisdiction: string; // 'BR' or UF ('SP', 'MG', etc.)
  edition: string;
  publishedDate: string;
  validityStatus: NormValidityStatus;
  sourceOrigin: string;
  applicability: string;
  disciplines: AuditDiscipline[];
  userExcerpt: string;
  attachedDocName?: string;
  updateHistory: NormUpdateEntry[];
  updatedAt: string;
}

export interface RevisionComparisonRecord {
  id: string;
  organizationId: string;
  projectId: string;
  revALabel: string;
  revBLabel: string;
  docAId: string;
  docBId: string;
  pageNumber: number;
  pixelDiffPercent: number;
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
  createdAt: string;
}

export interface JumpTarget {
  label: string;
  findingCode?: string;
  documentId?: string;
  pageNumber?: number;
  x?: number; // 0..1
  y?: number; // 0..1
}

export interface ChatMessage {
  id: string;
  organizationId: string;
  projectId: string;
  role: 'user' | 'assistant';
  content: string;
  citations: string[];
  epistemicNotes?: string;
  jumpTargets: JumpTarget[];
  attachedPageLabel?: string;
  modelName?: string;
  createdAt: string;
}

export interface PreAuditCheckItem {
  id: string;
  organizationId: string;
  projectId: string;
  stateUf: string;
  group: string;
  requirement: string;
  normRef: string;
  autoHint: string;
  status: 'CONFORME' | 'PENDENTE' | 'NAO_APLICAVEL' | 'CONFIRMAR_CBM';
  notes: string;
  updatedAt: string;
}

export type WorkbenchTab =
  | 'overview'
  | 'workbench'
  | 'memorial'
  | 'calculations'
  | 'norms'
  | 'revisions'
  | 'preaudit'
  | 'reports'
  | 'tests';

export interface ActiveJumpFocus {
  documentId: string;
  pageNumber: number;
  x: number; // 0..1
  y: number; // 0..1
  label: string;
  findingId?: string;
  detail?: string;
  severity?: FindingSeverity;
  timestamp: number;
}
