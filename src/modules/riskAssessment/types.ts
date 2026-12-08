/**
 * Deterministic Fire Risk Assessment & Compliance Types — SYGMA FIRE COMPLIANCE AI
 * Covers single-building and multi-building portfolio assessments with 5x5 risk matrix,
 * 14-item fire safety system compliance checklist, and prioritized corrective action plan.
 */

export type ChecklistItemStatus =
  | 'CONFORME'
  | 'PARCIAL'
  | 'NAO_CONFORME'
  | 'NAO_APLICAVEL';

export type FireLoadClass = 'BAIXA' | 'MEDIA' | 'ALTA';

export type RiskLevel = 'BAIXO' | 'MODERADO' | 'ALTO' | 'CRITICO';

export type ActionPriority = 'CRITICA' | 'ALTA' | 'MEDIA' | 'BAIXA';

export type ActionStatus = 'ABERTA' | 'EM_ANDAMENTO' | 'CONCLUIDA';

export interface RiskChecklistItem {
  key: string;
  label: string;
  category: 'DETECCAO' | 'COMBATE' | 'EVACUACAO' | 'PASSIVA' | 'GESTAO' | 'INSTALACOES';
  weight: number; // 1..3
  normHint: string;
  status: ChecklistItemStatus;
  notes: string;
}

export interface RiskActionItem {
  id: string;
  sourceKey?: string;
  title: string;
  recommendation: string;
  normRef: string;
  priority: ActionPriority;
  deadlineDays: number;
  owner: string;
  status: ActionStatus;
}

export interface BuildingRiskAssessment {
  id: string;
  organizationId: string;
  buildingId: string;
  assessmentDate: string; // YYYY-MM-DD
  evaluatorName: string;
  evaluatorReg: string; // CREA / CAU
  artRrtNumber: string;
  fireLoadMjM2: number;
  fireLoadSource: string;
  brigadeTrained: boolean;
  hasEmergencyPlan: boolean;
  hasMaintenanceLog: boolean;
  probabilityOverride: number | null; // 1..5 optional manual adjustment
  severityOverride: number | null; // 1..5 optional manual adjustment
  checklist: RiskChecklistItem[];
  actionPlan: RiskActionItem[];
  executiveNotes: string;
  updatedAt: string;
  updatedBy: string;
}

export interface ComputedRiskMetrics {
  fireLoadClass: FireLoadClass;
  fireLoadLabel: string;
  applicableCount: number;
  conformeCount: number;
  parcialCount: number;
  naoConformeCount: number;
  compliancePct: number; // 0..100
  probability: number; // 1..5
  severity: number; // 1..5
  matrixProduct: number; // 1..25
  riskScore: number; // 0..100
  riskLevel: RiskLevel;
  riskLabel: string;
  factors: ReadonlyArray<{
    label: string;
    score: number;
    max: number;
    detail: string;
  }>;
}

export interface RiskPdfOptions {
  reportTitle: string;
  reportCode: string;
  includeCover: boolean;
  includePortfolioSummary: boolean;
  includeRiskMatrix: boolean;
  includeChecklist: boolean;
  includeReformsAndRisks: boolean;
  includeActionPlan: boolean;
  includeSignatures: boolean;
  clientRepresentative: string;
  generalConclusion: string;
}
