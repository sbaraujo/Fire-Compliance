import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookMarked,
  Calculator,
  CheckCircle2,
  ClipboardCheck,
  Crosshair,
  Edit3,
  FileDiff,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  GitBranch,
  LayoutDashboard,
  Layers,
  Play,
  Plus,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { BRAZIL_STATES, OCCUPANCY_GROUPS } from '../config/brazilNorms';
import { generateUuid } from '../core/crypto';
import { hasPermission } from '../domain/permissions';
import type { Building, Client, Organization, SessionState } from '../domain/types';
import {
  AiApiError,
  checkAiHealth,
  requestAnalyzePlan,
  requestAssistantChat,
  requestDeepAudit,
  requestPageOcr,
  type AiHealthStatus,
} from '../modules/sygmaAi/aiClient';
import { runSygmaAiTestSuite, type AnalyzerTestResult } from '../modules/sygmaAi/analyzerTests';
import { CalculationsView } from '../modules/sygmaAi/components/CalculationsView';
import { MemorialCrossCheckView } from '../modules/sygmaAi/components/MemorialCrossCheckView';
import { NormsKnowledgeView } from '../modules/sygmaAi/components/NormsKnowledgeView';
import { OverviewDashboardView } from '../modules/sygmaAi/components/OverviewDashboardView';
import { PreAuditProtocolView } from '../modules/sygmaAi/components/PreAuditProtocolView';
import { ReportsGeneratorView } from '../modules/sygmaAi/components/ReportsGeneratorView';
import { RevisionComparatorView } from '../modules/sygmaAi/components/RevisionComparatorView';
import type { InspectorTab } from '../modules/sygmaAi/components/RightInspectorPane';
import { WorkbenchView } from '../modules/sygmaAi/components/WorkbenchView';
import {
  AUDIT_DISCIPLINES,
  ELEMENT_CATEGORY_MAP,
  ENGINEERING_DISCLAIMER,
  SPECIAL_INSTALLATION_OPTIONS,
} from '../modules/sygmaAi/constants';
import { generateDemoBlueprintPackage } from '../modules/sygmaAi/demoBlueprintPdf';
import { processUploadedFile } from '../modules/sygmaAi/documentProcessor';
import { getStateJurisdiction } from '../modules/sygmaAi/normsCatalog';
import {
  buildDeterministicFindings,
  clearProjectChat,
  createAiProject,
  deleteAiProject,
  ensureOrgNormCatalog,
  getProjectDocumentBlob,
  listAiProjects,
  listOrgNorms,
  loadProjectBundle,
  nextFindingCode,
  parseMemorialDeterministically,
  removeAnnotation,
  removeCalculationRecord,
  removeCalibration,
  removeElement,
  removeFinding,
  removeMeasurement,
  removeMemorial,
  removeNormRecord,
  removeProjectDocument,
  saveAnnotation,
  saveCalculationRecord,
  saveCalibration,
  saveChatMessage,
  saveElementsBatch,
  saveFinding,
  saveFindingsBatch,
  saveMeasurement,
  saveMemorial,
  saveNormRecord,
  savePreAuditItem,
  saveProjectDocument,
  saveRevisionComparison,
  updateAiProject,
  updateProjectDocumentMeta,
  type LoadedProjectBundle,
} from '../modules/sygmaAi/store';
import type {
  ActiveJumpFocus,
  AnalyzerProject,
  AuditDiscipline,
  ChatMessage,
  DeepAuditSnapshot,
  ElementCategory,
  EpistemicType,
  FindingPriority,
  FindingSeverity,
  JumpTarget,
  MemorialRecord,
  NormRecord,
  PageCalibration,
  PlanAnnotation,
  PlanElement,
  PlanMeasurement,
  PreAuditCheckItem,
  ProjectDocument,
  ProjectFinding,
  RevisionComparisonRecord,
  SavedCalculation,
  VerificationStatus,
  WorkbenchTab,
} from '../modules/sygmaAi/types';

interface SygmaAiPageProps {
  session: SessionState;
  activeOrg: Organization | null;
  clients: Client[];
  buildings: Building[];
  isOnline: boolean;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}

interface UploadTaskItem {
  id: string;
  fileName: string;
  stage: string;
  percent: number;
  error?: string;
}

interface ProjectFormState {
  linkedBuildingId: string;
  code: string;
  name: string;
  clientName: string;
  technicalResponsible: string;
  creaReg: string;
  stateUf: string;
  city: string;
  occupancyGroup: string;
  occupancyDivision: string;
  builtAreaM2: string;
  heightM: string;
  floorsCount: string;
  estimatedPopulation: string;
  specialInstallations: string[];
  notes: string;
}

const VALID_AUDIT_DISCIPLINES = new Set<string>(AUDIT_DISCIPLINES.map((d) => d.value));
const VALID_SEVERITIES = new Set<FindingSeverity>(['CRITICA', 'ALTA', 'MEDIA', 'BAIXA', 'INFORMATIVA']);
const VALID_VERIFICATIONS = new Set<VerificationStatus>([
  'COMPROVADO',
  'NAO_VERIFICAVEL',
  'DOCUMENTACAO_INSUFICIENTE',
  'REQUER_VALIDACAO_PROFISSIONAL',
]);
const VALID_EPISTEMICS = new Set<EpistemicType>([
  'FATO_DOCUMENTAL',
  'RESULTADO_CALCULO',
  'INFERENCIA_IA',
  'RECOMENDACAO_TECNICA',
  'NAO_VERIFICAVEL',
]);
const VALID_PRIORITIES = new Set<FindingPriority>(['IMEDIATA', 'ALTA', 'MEDIA', 'BAIXA']);

function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(1, val));
}

function normalizeCoordFrom1000(val: number | undefined): number | null {
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) return null;
  return clamp01(val > 1 ? val / 1000 : val);
}

function normalizeDiscipline(raw?: string): AuditDiscipline {
  const key = (raw ?? '').trim().toUpperCase();
  if (VALID_AUDIT_DISCIPLINES.has(key)) return key as AuditDiscipline;
  if (key.includes('SAIDA') || key.includes('ESCADA') || key.includes('FUGA')) return 'SAIDAS_EMERGENCIA';
  if (key.includes('EXTINT')) return 'EXTINTORES';
  if (key.includes('HIDR') || key.includes('MANGOT')) return 'HIDRANTES';
  if (key.includes('SPRINK') || key.includes('CHUVEIRO')) return 'SPRINKLERS';
  if (key.includes('DETEC') || key.includes('ALARM') || key.includes('SDAI')) return 'DETECCAO_ALARME';
  if (key.includes('COMPART')) return 'COMPARTIMENTACAO';
  if (key.includes('FUMAC') || key.includes('PRESSUR')) return 'CONTROLE_FUMACA';
  if (key.includes('ESPEC') || key.includes('GAS') || key.includes('GLP')) return 'INSTALACOES_ESPECIAIS';
  return 'GERAL_DOCUMENTAL';
}

function normalizeSeverity(raw?: string): FindingSeverity {
  const key = (raw ?? '').trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (VALID_SEVERITIES.has(key as FindingSeverity)) return key as FindingSeverity;
  return 'MEDIA';
}

function normalizeVerification(raw?: string): VerificationStatus {
  const key = (raw ?? '').trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (VALID_VERIFICATIONS.has(key as VerificationStatus)) return key as VerificationStatus;
  return 'REQUER_VALIDACAO_PROFISSIONAL';
}

function normalizeEpistemic(raw?: string, fallback: EpistemicType = 'INFERENCIA_IA'): EpistemicType {
  const key = (raw ?? '').trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (VALID_EPISTEMICS.has(key as EpistemicType)) return key as EpistemicType;
  return fallback;
}

function normalizePriority(raw?: string, severity?: FindingSeverity): FindingPriority {
  const key = (raw ?? '').trim().toUpperCase();
  if (VALID_PRIORITIES.has(key as FindingPriority)) return key as FindingPriority;
  if (severity === 'CRITICA') return 'IMEDIATA';
  if (severity === 'ALTA') return 'ALTA';
  if (severity === 'MEDIA') return 'MEDIA';
  return 'BAIXA';
}

function normalizeElementCategory(raw?: string): ElementCategory {
  const key = (raw ?? '').trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (key in ELEMENT_CATEGORY_MAP) return key as ElementCategory;
  if (key.includes('HIDR')) return 'HIDRANTE';
  if (key.includes('MANGOT')) return 'MANGOTINHO';
  if (key.includes('EXTINT')) return 'EXTINTOR';
  if (key.includes('SPRINK')) return 'SPRINKLER';
  if (key.includes('FUMAC')) return 'DETECTOR_FUMACA';
  if (key.includes('TERM')) return 'DETECTOR_TERMICO';
  if (key.includes('ACION')) return 'ACIONADOR_MANUAL';
  if (key.includes('SIREN')) return 'SIRENE';
  if (key.includes('LUMIN') || key.includes('ILUM')) return 'LUMINARIA_EMERGENCIA';
  if (key.includes('SINAL') || key.includes('PLACA')) return 'SINALIZADOR';
  if (key.includes('SAIDA')) return 'SAIDA_EMERGENCIA';
  if (key.includes('ESCADA')) return 'ESCADA';
  if (key.includes('PORTA') || key.includes('PCF')) return 'PORTA';
  if (key.includes('BOMBA')) return 'BOMBA_INCENDIO';
  if (key.includes('RESERV') || key.includes('RTI')) return 'RESERVATORIO';
  if (key.includes('VALV')) return 'VALVULA';
  if (key.includes('REGIST')) return 'REGISTRO';
  if (key.includes('TUB')) return 'TUBULACAO';
  if (key.includes('ROTA')) return 'ROTA_FUGA';
  if (key.includes('CORRED')) return 'CORREDOR';
  if (key.includes('DAMPER')) return 'DAMPER_CONTROLE_FUMACA';
  if (key.includes('PRESSUR')) return 'PRESSURIZACAO';
  return 'COMPARTIMENTO';
}

function extractErrorMessage(err: unknown): string {
  if (err instanceof AiApiError) {
    return err.status > 0 ? `[HTTP ${err.status}] ${err.message}` : err.message;
  }
  if (err instanceof Error) return err.message;
  return String(err);
}

const TEST_COVERAGE_SCENARIOS = [
  'Planta PDF vetorial (gerador real PDF 1.4 e extração pdfjs-dist)',
  'Detecção de PDF digitalizado / baixa contagem vetorial (heurística OCR)',
  'Bloqueio rigoroso de validade técnica em baixa resolução ou sem escala calibrada',
  'Calibração isotrópica 2 pontos em mm, cm e m + precedência de calibração por região',
  'Medições geométricas (polilinha, perímetro, área Shoelace) e detecção de escalas nominais',
  'Suporte a rotação e múltiplos pavimentos no visualizador CAD 3 painéis',
  'Processamento e extração estruturada de memoriais descritivos extensos',
  'Matriz de divergências (Memorial × Plantas × Cálculos × Jurisdição UF)',
  'Isolamento normativo estrito por UF (impede aplicar IT de SP em MG/RJ e vice-versa)',
  'Comparação entre revisões (Rev. 00 × Rev. 01) + exportação OOXML (.docx e .xlsx) válida',
];

const EMPTY_BUNDLE: LoadedProjectBundle = {
  documents: [],
  calibrations: [],
  measurements: [],
  elements: [],
  annotations: [],
  memorials: [],
  calculations: [],
  findings: [],
  revisions: [],
  chatMessages: [],
  preAuditItems: [],
};

export const SygmaAiPage: React.FC<SygmaAiPageProps> = ({
  session,
  activeOrg,
  clients,
  buildings,
  isOnline,
  onNotify,
}) => {
  const canCreate = hasPermission(session.user.role, 'building:create');
  const canEdit = hasPermission(session.user.role, 'building:update');
  const canDelete = hasPermission(session.user.role, 'building:delete');

  const [projects, setProjects] = useState<AnalyzerProject[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [bundle, setBundle] = useState<LoadedProjectBundle>(EMPTY_BUNDLE);
  const [norms, setNorms] = useState<NormRecord[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [loadingBundle, setLoadingBundle] = useState(false);

  const [activeTab, setActiveTab] = useState<WorkbenchTab>('overview');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('findings');
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [activeDocDataUrl, setActiveDocDataUrl] = useState<string | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [jumpFocus, setJumpFocus] = useState<ActiveJumpFocus | null>(null);

  const [uploadQueue, setUploadQueue] = useState<UploadTaskItem[]>([]);
  const [aiHealth, setAiHealth] = useState<AiHealthStatus | null>(null);
  const [aiBusyLabel, setAiBusyLabel] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const [projectModalMode, setProjectModalMode] = useState<'create' | 'edit' | null>(null);
  const [projectForm, setProjectForm] = useState<ProjectFormState>({
    linkedBuildingId: '',
    code: '',
    name: '',
    clientName: '',
    technicalResponsible: session.user.fullName,
    creaReg: session.user.professionalReg || '',
    stateUf: activeOrg?.state || 'SP',
    city: activeOrg?.city || '',
    occupancyGroup: 'C',
    occupancyDivision: 'C-2',
    builtAreaM2: '540',
    heightM: '6.5',
    floorsCount: '2',
    estimatedPopulation: '120',
    specialInstallations: [],
    notes: '',
  });
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [newRevisionOpen, setNewRevisionOpen] = useState(false);
  const [newRevisionLabel, setNewRevisionLabel] = useState('');

  const [testRunning, setTestRunning] = useState(false);
  const [testResults, setTestResults] = useState<AnalyzerTestResult[] | null>(null);

  const captureCanvasRef = useRef<(() => { dataUrl: string; mimeType: 'image/jpeg' } | null) | null>(
    null
  );

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? null,
    [projects, activeProjectId]
  );

  const activeDoc = useMemo(
    () => bundle.documents.find((d) => d.id === activeDocId) ?? null,
    [bundle.documents, activeDocId]
  );

  // Check server AI proxy health
  useEffect(() => {
    let mounted = true;
    void checkAiHealth().then((status) => {
      if (mounted) setAiHealth(status);
    });
    return () => {
      mounted = false;
    };
  }, [isOnline]);

  // Load projects & org norms when organization changes
  const refreshProjectsAndNorms = useCallback(
    async (preferredProjectId?: string | null) => {
      setLoadingProjects(true);
      try {
        await ensureOrgNormCatalog(session, activeOrg?.state || 'SP');
        const [projList, normList] = await Promise.all([
          listAiProjects(session),
          listOrgNorms(session),
        ]);
        setProjects(projList);
        setNorms(normList);
        setActiveProjectId((prev) => {
          const candidate = preferredProjectId !== undefined ? preferredProjectId : prev;
          if (candidate && projList.some((p) => p.id === candidate)) return candidate;
          return projList[0]?.id ?? null;
        });
      } catch (err) {
        onNotify('error', extractErrorMessage(err));
      } finally {
        setLoadingProjects(false);
      }
    },
    [session, activeOrg?.state, onNotify]
  );

  useEffect(() => {
    void refreshProjectsAndNorms(null);
  }, [refreshProjectsAndNorms]);

  // Load bundle for selected project
  const refreshBundle = useCallback(
    async (projectId: string, preferredDocId?: string | null) => {
      setLoadingBundle(true);
      try {
        const loaded = await loadProjectBundle(session, projectId);
        setBundle(loaded);
        setActiveDocId((prev) => {
          const target = preferredDocId !== undefined ? preferredDocId : prev;
          if (target && loaded.documents.some((d) => d.id === target)) return target;
          const firstVisual = loaded.documents.find(
            (d) => d.format === 'PDF' || d.format === 'IMAGE'
          );
          return firstVisual?.id ?? loaded.documents[0]?.id ?? null;
        });
      } catch (err) {
        onNotify('error', extractErrorMessage(err));
      } finally {
        setLoadingBundle(false);
      }
    },
    [session, onNotify]
  );

  useEffect(() => {
    if (!activeProjectId) {
      setBundle(EMPTY_BUNDLE);
      setActiveDocId(null);
      setActiveDocDataUrl(null);
      return;
    }
    setJumpFocus(null);
    setPageNumber(1);
    setAiError(null);
    void refreshBundle(activeProjectId, null);
  }, [activeProjectId, refreshBundle]);

  // Load binary blob for active document
  useEffect(() => {
    let active = true;
    if (!activeDocId) {
      setActiveDocDataUrl(null);
      return;
    }
    void getProjectDocumentBlob(session, activeDocId)
      .then((blob) => {
        if (active) setActiveDocDataUrl(blob?.dataUrl ?? null);
      })
      .catch(() => {
        if (active) setActiveDocDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [session, activeDocId]);

  const handleSelectDocument = useCallback((docId: string, targetPage?: number) => {
    setActiveDocId(docId);
    setPageNumber(targetPage && targetPage >= 1 ? targetPage : 1);
  }, []);

  const handleJumpToPoint = useCallback((focus: ActiveJumpFocus) => {
    setActiveTab('workbench');
    setActiveDocId(focus.documentId);
    setPageNumber(Math.max(1, focus.pageNumber || 1));
    setJumpFocus({ ...focus, timestamp: Date.now() });
  }, []);

  const openCreateModal = () => {
    setProjectForm({
      linkedBuildingId: '',
      code: '',
      name: '',
      clientName: '',
      technicalResponsible: session.user.fullName,
      creaReg: session.user.professionalReg || '',
      stateUf: activeOrg?.state || 'SP',
      city: activeOrg?.city || '',
      occupancyGroup: 'C',
      occupancyDivision: 'C-2',
      builtAreaM2: '',
      heightM: '',
      floorsCount: '1',
      estimatedPopulation: '',
      specialInstallations: [],
      notes: '',
    });
    setProjectModalMode('create');
  };

  const openEditModal = () => {
    if (!activeProject) return;
    setProjectForm({
      linkedBuildingId: activeProject.buildingId ?? '',
      code: activeProject.code,
      name: activeProject.name,
      clientName: activeProject.clientName,
      technicalResponsible: activeProject.technicalResponsible,
      creaReg: activeProject.creaReg,
      stateUf: activeProject.stateUf,
      city: activeProject.city,
      occupancyGroup: activeProject.occupancyGroup,
      occupancyDivision: activeProject.occupancyDivision,
      builtAreaM2: String(activeProject.builtAreaM2),
      heightM: String(activeProject.heightM),
      floorsCount: String(activeProject.floorsCount),
      estimatedPopulation: String(activeProject.estimatedPopulation),
      specialInstallations: [...activeProject.specialInstallations],
      notes: activeProject.notes,
    });
    setProjectModalMode('edit');
  };

  const handlePickLinkedBuilding = (buildingId: string) => {
    const b = buildings.find((item) => item.id === buildingId);
    if (!b) {
      setProjectForm((f) => ({ ...f, linkedBuildingId: '' }));
      return;
    }
    const client = clients.find((c) => c.id === b.clientId);
    setProjectForm((f) => ({
      ...f,
      linkedBuildingId: b.id,
      name: f.name || `${b.name} — Análise PSCIP`,
      clientName: client?.tradeName || client?.name || f.clientName,
      stateUf: b.state || f.stateUf,
      city: b.city || f.city,
      occupancyGroup: b.occupancyGroup || f.occupancyGroup,
      occupancyDivision: b.occupancyDivision || f.occupancyDivision,
      builtAreaM2: String(b.builtAreaM2 || ''),
      heightM: String(b.heightM || ''),
      floorsCount: String(b.floorsCount || 1),
      estimatedPopulation: String(b.estimatedPopulation || ''),
    }));
  };

  const handleSaveProjectForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectForm.name.trim()) {
      onNotify('error', 'Informe o nome do projeto de análise.');
      return;
    }
    try {
      if (projectModalMode === 'create') {
        const linked = buildings.find((b) => b.id === projectForm.linkedBuildingId) ?? null;
        const created = await createAiProject(session, {
          building: linked,
          code: projectForm.code,
          name: projectForm.name,
          clientName: projectForm.clientName,
          technicalResponsible: projectForm.technicalResponsible,
          creaReg: projectForm.creaReg,
          stateUf: projectForm.stateUf,
          city: projectForm.city,
          occupancyGroup: projectForm.occupancyGroup,
          occupancyDivision: projectForm.occupancyDivision,
          builtAreaM2: Number(projectForm.builtAreaM2) || 0,
          heightM: Number(projectForm.heightM) || 0,
          floorsCount: Number(projectForm.floorsCount) || 1,
          estimatedPopulation: Number(projectForm.estimatedPopulation) || 0,
          specialInstallations: projectForm.specialInstallations,
          notes: projectForm.notes,
        });
        setProjectModalMode(null);
        await refreshProjectsAndNorms(created.id);
        onNotify('success', `Projeto "${created.name}" (${created.stateUf}) criado com sucesso.`);
      } else if (projectModalMode === 'edit' && activeProject) {
        const updated = await updateAiProject(session, {
          ...activeProject,
          buildingId: projectForm.linkedBuildingId || null,
          code: projectForm.code.trim() || activeProject.code,
          name: projectForm.name.trim(),
          clientName: projectForm.clientName.trim() || 'Não vinculado',
          technicalResponsible: projectForm.technicalResponsible.trim(),
          creaReg: projectForm.creaReg.trim(),
          stateUf: projectForm.stateUf.toUpperCase(),
          city: projectForm.city.trim(),
          occupancyGroup: projectForm.occupancyGroup,
          occupancyDivision: projectForm.occupancyDivision.trim(),
          builtAreaM2: Math.max(0, Number(projectForm.builtAreaM2) || 0),
          heightM: Math.max(0, Number(projectForm.heightM) || 0),
          floorsCount: Math.max(1, Math.floor(Number(projectForm.floorsCount) || 1)),
          estimatedPopulation: Math.max(0, Math.floor(Number(projectForm.estimatedPopulation) || 0)),
          specialInstallations: projectForm.specialInstallations,
          notes: projectForm.notes.trim(),
        });
        await ensureOrgNormCatalog(session, updated.stateUf);
        setProjectModalMode(null);
        await refreshProjectsAndNorms(updated.id);
        onNotify('success', `Dados do projeto "${updated.name}" atualizados.`);
      }
    } catch (err) {
      onNotify('error', extractErrorMessage(err));
    }
  };

  const handleDeleteActiveProject = async () => {
    if (!activeProject) return;
    try {
      const deletedName = activeProject.name;
      await deleteAiProject(session, activeProject.id);
      setConfirmDeleteOpen(false);
      await refreshProjectsAndNorms(null);
      onNotify('info', `Projeto "${deletedName}" e todos os arquivos locais vinculados foram removidos.`);
    } catch (err) {
      onNotify('error', extractErrorMessage(err));
    }
  };

  const handleChangeActiveRevision = async (rev: string) => {
    if (!activeProject || !canEdit) return;
    try {
      const updated = await updateAiProject(session, { ...activeProject, activeRevision: rev });
      setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    } catch (err) {
      onNotify('error', extractErrorMessage(err));
    }
  };

  const handleAddRevision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !newRevisionLabel.trim()) return;
    const rev = newRevisionLabel.trim();
    const revisions = activeProject.revisions.includes(rev)
      ? activeProject.revisions
      : [...activeProject.revisions, rev];
    try {
      const updated = await updateAiProject(session, {
        ...activeProject,
        revisions,
        activeRevision: rev,
      });
      setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      setNewRevisionLabel('');
      setNewRevisionOpen(false);
      onNotify('success', `Revisão "${rev}" registrada e definida como ativa.`);
    } catch (err) {
      onNotify('error', extractErrorMessage(err));
    }
  };

  // Multi-file async upload pipeline
  const handleUploadFiles = useCallback(
    async (files: File[], overrideRev?: string) => {
      if (!activeProject || files.length === 0) return;
      const tasks: UploadTaskItem[] = files.map((file) => ({
        id: generateUuid(),
        fileName: file.name,
        stage: 'Na fila...',
        percent: 5,
      }));
      setUploadQueue((prev) => [...tasks, ...prev]);

      const workingDocs = [...bundle.documents];
      const discoveredRevs = new Set(activeProject.revisions);
      let lastImportedDocId: string | null = null;
      let importedCount = 0;

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const taskId = tasks[i].id;
        try {
          const { document, dataUrl } = await processUploadedFile({
            file,
            organizationId: session.activeOrganizationId,
            projectId: activeProject.id,
            uploadedBy: session.user.fullName,
            existingDocs: workingDocs,
            overrideRevision: overrideRev,
            onProgress: (p) => {
              setUploadQueue((prev) =>
                prev.map((item) =>
                  item.id === taskId ? { ...item, stage: p.stage, percent: p.percent } : item
                )
              );
            },
          });
          await saveProjectDocument(session, document, dataUrl);
          workingDocs.push(document);
          discoveredRevs.add(document.revision);
          lastImportedDocId = document.id;
          importedCount += 1;
          setUploadQueue((prev) =>
            prev.map((item) =>
              item.id === taskId
                ? {
                    ...item,
                    stage: document.duplicateOfDocId
                      ? 'Concluído (arquivo duplicado)'
                      : 'Concluído',
                    percent: 100,
                  }
                : item
            )
          );
        } catch (err) {
          const message = extractErrorMessage(err);
          setUploadQueue((prev) =>
            prev.map((item) =>
              item.id === taskId ? { ...item, stage: 'Falha', percent: 100, error: message } : item
            )
          );
          onNotify('error', `Falha em "${file.name}": ${message}`);
        }
      }

      if (discoveredRevs.size > activeProject.revisions.length) {
        const updatedProj = await updateAiProject(session, {
          ...activeProject,
          revisions: Array.from(discoveredRevs),
        });
        setProjects((prev) => prev.map((p) => (p.id === updatedProj.id ? updatedProj : p)));
      }

      await refreshBundle(activeProject.id, lastImportedDocId ?? activeDocId);
      if (importedCount > 0) {
        onNotify('success', `${importedCount} documento(s) importado(s) e salvo(s) localmente.`);
      }

      window.setTimeout(() => {
        setUploadQueue((prev) => prev.filter((item) => !tasks.some((t) => t.id === item.id && !item.error)));
      }, 4500);
    },
    [activeProject, bundle.documents, session, refreshBundle, activeDocId, onNotify]
  );

  // Import demo vector PDFs (Rev. 00 & Rev. 01) + memorial with intentional discrepancies
  const importDemoIntoProject = useCallback(
    async (targetProject: AnalyzerProject, existingDocs: ProjectDocument[]) => {
      setAiBusyLabel('Gerando PDFs vetoriais [DEMO] (Rev. 00, Rev. 01 e Memorial)...');
      try {
        const { pdfRev00File, pdfRev01File, memorialFile } = generateDemoBlueprintPackage(
          targetProject.stateUf
        );
        const workingDocs = [...existingDocs];

        const p0 = await processUploadedFile({
          file: pdfRev00File,
          organizationId: session.activeOrganizationId,
          projectId: targetProject.id,
          uploadedBy: session.user.fullName,
          existingDocs: workingDocs,
          overrideDiscipline: 'PREVENCAO_GERAL',
          overrideFloor: 'Térreo + Mezanino',
          overrideRevision: 'Rev. 00',
          isDemo: true,
        });
        await saveProjectDocument(session, p0.document, p0.dataUrl);
        workingDocs.push(p0.document);

        const p1 = await processUploadedFile({
          file: pdfRev01File,
          organizationId: session.activeOrganizationId,
          projectId: targetProject.id,
          uploadedBy: session.user.fullName,
          existingDocs: workingDocs,
          overrideDiscipline: 'PREVENCAO_GERAL',
          overrideFloor: 'Térreo + Mezanino',
          overrideRevision: 'Rev. 01',
          isDemo: true,
        });
        await saveProjectDocument(session, p1.document, p1.dataUrl);
        workingDocs.push(p1.document);

        const pm = await processUploadedFile({
          file: memorialFile,
          organizationId: session.activeOrganizationId,
          projectId: targetProject.id,
          uploadedBy: session.user.fullName,
          existingDocs: workingDocs,
          overrideDiscipline: 'MEMORIAL_DESCRITIVO',
          overrideFloor: 'Geral',
          overrideRevision: 'Rev. 00',
          isDemo: true,
        });
        await saveProjectDocument(session, pm.document, pm.dataUrl);

        // Extract memorial deterministically right away
        const parsedMem = parseMemorialDeterministically({
          organizationId: session.activeOrganizationId,
          projectId: targetProject.id,
          documentId: pm.document.id,
          documentName: pm.document.fileName,
          revision: pm.document.revision,
          text: pm.document.extractedText,
        });
        await saveMemorial(session, parsedMem);

        // Ensure Rev. 00 & Rev. 01 exist
        const nextRevs = Array.from(new Set([...targetProject.revisions, 'Rev. 00', 'Rev. 01']));
        const updatedProj = await updateAiProject(session, {
          ...targetProject,
          revisions: nextRevs,
          activeRevision: 'Rev. 00',
        });

        // Generate immediate deterministic findings (wrong-UF norm, uncalibrated PDFs, etc.)
        const freshBundle = await loadProjectBundle(session, updatedProj.id);
        const autoFindings = buildDeterministicFindings(
          updatedProj,
          freshBundle,
          freshBundle.findings
        );
        if (autoFindings.length > 0) {
          await saveFindingsBatch(session, autoFindings);
        }

        await refreshProjectsAndNorms(updatedProj.id);
        await refreshBundle(updatedProj.id, p0.document.id);
        setPageNumber(1);
        onNotify(
          'success',
          'Pacote [DEMO] importado: 2 PDFs vetoriais (Rev. 00 e Rev. 01), Memorial extraído e ocorrências determinísticas iniciais geradas.'
        );
      } catch (err) {
        onNotify('error', extractErrorMessage(err));
      } finally {
        setAiBusyLabel(null);
      }
    },
    [session, refreshProjectsAndNorms, refreshBundle, onNotify]
  );

  const handleCreateDemoProject = async () => {
    try {
      const uf = activeOrg?.state || 'MG';
      const created = await createAiProject(session, {
        code: `DEMO-${uf}-001`,
        name: `[DEMO] Centro Comercial Aurora (${uf})`,
        clientName: '[DEMO] Empreendimento Exemplo Ltda.',
        technicalResponsible: session.user.fullName,
        creaReg: session.user.professionalReg || 'CREA-CONFIRMAR',
        stateUf: uf,
        city: activeOrg?.city || 'Belo Horizonte',
        occupancyGroup: 'C',
        occupancyDivision: 'C-2',
        builtAreaM2: 540,
        heightM: 6.5,
        floorsCount: 2,
        estimatedPopulation: 120,
        specialInstallations: ['Central de GLP'],
        notes:
          'Projeto fictício [DEMO] com PDFs vetoriais (Rev. 00 e Rev. 01) e divergências intencionais no memorial (RTI 12.000 L vs 18.000 L e norma de outra UF) para testar calibração, medições, auditoria e comparador.',
        isDemo: true,
      });
      await importDemoIntoProject(created, []);
    } catch (err) {
      onNotify('error', extractErrorMessage(err));
    }
  };

  const handleGenerateDemoPackage = useCallback(async () => {
    if (!activeProject) return;
    await importDemoIntoProject(activeProject, bundle.documents);
  }, [activeProject, bundle.documents, importDemoIntoProject]);

  // Document CRUD
  const handleUpdateDocumentMeta = async (doc: ProjectDocument) => {
    try {
      await updateProjectDocumentMeta(session, doc);
      setBundle((prev) => ({
        ...prev,
        documents: prev.documents.map((d) => (d.id === doc.id ? doc : d)),
      }));
      if (activeProject && !activeProject.revisions.includes(doc.revision)) {
        const updatedProj = await updateAiProject(session, {
          ...activeProject,
          revisions: [...activeProject.revisions, doc.revision],
        });
        setProjects((prev) => prev.map((p) => (p.id === updatedProj.id ? updatedProj : p)));
      }
      onNotify('success', `Metadados de "${doc.fileName}" salvos.`);
    } catch (err) {
      onNotify('error', extractErrorMessage(err));
    }
  };

  const handleDeleteDocument = async (docId: string) => {
    if (!activeProject) return;
    try {
      await removeProjectDocument(session, docId);
      await refreshBundle(activeProject.id, activeDocId === docId ? null : activeDocId);
      onNotify('info', 'Documento e marcações vinculadas removidos.');
    } catch (err) {
      onNotify('error', extractErrorMessage(err));
    }
  };

  // CAD items CRUD
  const handleSaveCalibration = async (c: PageCalibration) => {
    await saveCalibration(session, c);
    setBundle((prev) => ({
      ...prev,
      calibrations: [...prev.calibrations.filter((x) => x.id !== c.id), c],
    }));
    onNotify('success', `Escala calibrada (${c.regionLabel}: ${c.realDistanceInput} ${c.unit}).`);
  };

  const handleRemoveCalibration = async (id: string) => {
    await removeCalibration(session, id);
    setBundle((prev) => ({
      ...prev,
      calibrations: prev.calibrations.filter((x) => x.id !== id),
    }));
  };

  const handleSaveMeasurement = async (m: PlanMeasurement) => {
    await saveMeasurement(session, m);
    setBundle((prev) => ({
      ...prev,
      measurements: [...prev.measurements.filter((x) => x.id !== m.id), m],
    }));
  };

  const handleRemoveMeasurement = async (id: string) => {
    await removeMeasurement(session, id);
    setBundle((prev) => ({
      ...prev,
      measurements: prev.measurements.filter((x) => x.id !== id),
    }));
  };

  const handleSaveManualElement = async (e: PlanElement) => {
    await saveElementsBatch(session, [e]);
    setBundle((prev) => ({
      ...prev,
      elements: [...prev.elements.filter((x) => x.id !== e.id), e],
    }));
  };

  const handleUpdateElement = async (e: PlanElement) => {
    await saveElementsBatch(session, [e]);
    setBundle((prev) => ({
      ...prev,
      elements: prev.elements.map((x) => (x.id === e.id ? e : x)),
    }));
  };

  const handleDeleteElement = async (id: string) => {
    await removeElement(session, id);
    setBundle((prev) => ({
      ...prev,
      elements: prev.elements.filter((x) => x.id !== id),
    }));
  };

  const handleSaveAnnotation = async (a: PlanAnnotation) => {
    await saveAnnotation(session, a);
    setBundle((prev) => ({
      ...prev,
      annotations: [...prev.annotations.filter((x) => x.id !== a.id), a],
    }));
  };

  const handleRemoveAnnotation = async (id: string) => {
    await removeAnnotation(session, id);
    setBundle((prev) => ({
      ...prev,
      annotations: prev.annotations.filter((x) => x.id !== id),
    }));
  };

  const handleUpdateFinding = async (f: ProjectFinding) => {
    await saveFinding(session, f);
    setBundle((prev) => ({
      ...prev,
      findings: prev.findings.map((x) => (x.id === f.id ? f : x)),
    }));
  };

  const handleCreateManualFinding = async (f: ProjectFinding) => {
    await saveFinding(session, f);
    setBundle((prev) => ({
      ...prev,
      findings: [...prev.findings, f],
    }));
    onNotify('success', `Ocorrência ${f.code} registrada.`);
  };

  const handleDeleteFinding = async (id: string) => {
    await removeFinding(session, id);
    setBundle((prev) => ({
      ...prev,
      findings: prev.findings.filter((x) => x.id !== id),
    }));
  };

  const handleSaveMemorial = async (m: MemorialRecord) => {
    await saveMemorial(session, m);
    setBundle((prev) => ({
      ...prev,
      memorials: [m, ...prev.memorials.filter((x) => x.id !== m.id)],
    }));
  };

  const handleDeleteMemorial = async (id: string) => {
    await removeMemorial(session, id);
    setBundle((prev) => ({
      ...prev,
      memorials: prev.memorials.filter((x) => x.id !== id),
    }));
  };

  const handleSaveCalculation = async (c: SavedCalculation) => {
    await saveCalculationRecord(session, c);
    setBundle((prev) => ({
      ...prev,
      calculations: [c, ...prev.calculations.filter((x) => x.id !== c.id)],
    }));
  };

  const handleDeleteCalculation = async (id: string) => {
    await removeCalculationRecord(session, id);
    setBundle((prev) => ({
      ...prev,
      calculations: prev.calculations.filter((x) => x.id !== id),
    }));
  };

  const handleSaveNorm = async (n: NormRecord) => {
    await saveNormRecord(session, n);
    setNorms((prev) => [n, ...prev.filter((x) => x.id !== n.id)]);
  };

  const handleDeleteNorm = async (id: string) => {
    await removeNormRecord(session, id);
    setNorms((prev) => prev.filter((x) => x.id !== id));
  };

  const handleSaveComparison = async (r: RevisionComparisonRecord) => {
    await saveRevisionComparison(session, r);
    setBundle((prev) => ({
      ...prev,
      revisions: [r, ...prev.revisions.filter((x) => x.id !== r.id)],
    }));
  };

  const handleUpdatePreAuditItem = async (item: PreAuditCheckItem) => {
    await savePreAuditItem(session, item);
    setBundle((prev) => ({
      ...prev,
      preAuditItems: prev.preAuditItems.map((x) => (x.id === item.id ? item : x)),
    }));
  };

  // AI Handler 1: Multimodal Plan Vision
  const handleRunVisionAi = async (imageBase64: string, mimeType: 'image/jpeg' | 'image/png') => {
    if (!activeProject || !activeDoc) return;
    setAiError(null);
    setAiBusyLabel(`Analisando planta com IA (${activeDoc.fileName} · pág. ${pageNumber})...`);
    try {
      const pageMeta = activeDoc.pagesMeta.find((p) => p.pageNumber === pageNumber);
      const pageCalibs = bundle.calibrations.filter(
        (c) => c.documentId === activeDoc.id && c.pageNumber === pageNumber
      );
      const res = await requestAnalyzePlan({
        imageBase64,
        mimeType,
        projectName: activeProject.name,
        stateUf: activeProject.stateUf,
        city: activeProject.city,
        occupancy: `${activeProject.occupancyGroup} ${activeProject.occupancyDivision}`.trim(),
        fileName: activeDoc.fileName,
        discipline: activeDoc.discipline,
        floorLabel: activeDoc.floorLabel,
        pageNumber,
        isCalibrated: pageCalibs.length > 0,
        scaleInfo:
          pageCalibs.length > 0
            ? pageCalibs
                .map((c) => `${c.regionLabel}: ${c.realDistanceInput} ${c.unit} (ref. ${c.nominalScaleRef || 'n/d'})`)
                .join('; ')
            : activeDoc.detectedScales.length > 0
            ? `NÃO CALIBRADA (escala nominal textual: ${activeDoc.detectedScales.join(', ')})`
            : 'NÃO CALIBRADA',
        extractedTextSnippet: (pageMeta?.ocrText || pageMeta?.text || activeDoc.extractedText).slice(
          0,
          4000
        ),
        resolutionQuality: pageMeta?.resolutionQuality ?? 'MEDIA',
      });

      const ts = new Date().toISOString();
      const newElements: PlanElement[] = (res.elements ?? []).map((el) => {
        const x1 = normalizeCoordFrom1000(el.xMin) ?? 0.05;
        const y1 = normalizeCoordFrom1000(el.yMin) ?? 0.05;
        const x2 = normalizeCoordFrom1000(el.xMax) ?? Math.min(1, x1 + 0.04);
        const y2 = normalizeCoordFrom1000(el.yMax) ?? Math.min(1, y1 + 0.04);
        const x = Math.min(x1, x2);
        const y = Math.min(y1, y2);
        const w = Math.max(0.015, Math.min(1 - x, Math.abs(x2 - x1)));
        const h = Math.max(0.015, Math.min(1 - y, Math.abs(y2 - y1)));
        return {
          id: generateUuid(),
          organizationId: session.activeOrganizationId,
          projectId: activeProject.id,
          documentId: activeDoc.id,
          pageNumber,
          floorLabel: activeDoc.floorLabel,
          category: normalizeElementCategory(el.category),
          label: el.label?.trim() || 'Elemento detectado',
          bbox: { x, y, w, h },
          source: 'AI_VISION',
          confidence: clamp01(Number(el.confidence) > 1 ? Number(el.confidence) / 100 : Number(el.confidence) || 0.5),
          validationStatus: 'PENDENTE',
          notes: el.notes?.trim() || '',
          validatedBy: null,
          validatedAt: null,
          createdAt: ts,
        };
      });

      const existingFindingsCopy = [...bundle.findings];
      const newFindings: ProjectFinding[] = (res.visualFindings ?? []).map((vf) => {
        const sev = normalizeSeverity(vf.severity);
        const cx = normalizeCoordFrom1000(vf.x);
        const cy = normalizeCoordFrom1000(vf.y);
        const code = nextFindingCode(existingFindingsCopy);
        const item: ProjectFinding = {
          id: generateUuid(),
          organizationId: session.activeOrganizationId,
          projectId: activeProject.id,
          code,
          revision: activeDoc.revision || activeProject.activeRevision,
          discipline: normalizeDiscipline(vf.discipline),
          floorLabel: activeDoc.floorLabel,
          documentId: activeDoc.id,
          documentName: activeDoc.fileName,
          pageNumber,
          coord: cx !== null && cy !== null ? { x: cx, y: cy } : null,
          element: vf.element?.trim() || 'Elemento gráfico',
          description: vf.description?.trim() || '',
          evidence: vf.evidence?.trim() || res.pageSummary || 'Inspeção visual por IA',
          normReference: vf.normReference?.trim() || `Confirmar norma vigente (${activeProject.stateUf})`,
          criterion: vf.criterion?.trim() || 'Validar com cota real e norma estadual aplicável',
          severity: sev,
          verificationStatus: normalizeVerification(vf.verificationStatus),
          epistemicType: 'INFERENCIA_IA',
          consequence: vf.consequence?.trim() || '',
          recommendation: vf.recommendation?.trim() || 'Verificar em planta e validar profissionalmente.',
          priority: normalizePriority(undefined, sev),
          status: 'ABERTA',
          designerResponse: '',
          responsible: activeProject.technicalResponsible,
          source: 'PLAN_VISION_AI',
          createdAt: ts,
          updatedAt: ts,
        };
        existingFindingsCopy.push(item);
        return item;
      });

      if (newElements.length > 0) await saveElementsBatch(session, newElements);
      if (newFindings.length > 0) await saveFindingsBatch(session, newFindings);

      setBundle((prev) => ({
        ...prev,
        elements: [...prev.elements, ...newElements],
        findings: [...prev.findings, ...newFindings],
      }));
      setInspectorTab(newElements.length > 0 ? 'elements' : 'findings');
      onNotify(
        'success',
        `Visão IA concluída (${res.model}): ${newElements.length} símbolo(s) pendentes de validação humana e ${newFindings.length} apontamento(s) na planta.`
      );
    } catch (err) {
      const msg = extractErrorMessage(err);
      setAiError(msg);
      onNotify('error', msg);
    } finally {
      setAiBusyLabel(null);
    }
  };

  // AI Handler 2: Multimodal OCR
  const handleRunOcrAi = async (imageBase64: string, mimeType: 'image/jpeg' | 'image/png') => {
    if (!activeProject || !activeDoc) return;
    setAiError(null);
    setAiBusyLabel(`Executando OCR com IA (${activeDoc.fileName} · pág. ${pageNumber})...`);
    try {
      const res = await requestPageOcr({
        imageBase64,
        mimeType,
        fileName: activeDoc.fileName,
        pageNumber,
      });

      const mergedScales = Array.from(
        new Set([...activeDoc.detectedScales, ...(res.detectedScales ?? [])])
      );
      const updatedPages = activeDoc.pagesMeta.map((pm) =>
        pm.pageNumber === pageNumber
          ? {
              ...pm,
              ocrApplied: true,
              ocrText: res.extractedText,
              detectedNominalScales: Array.from(
                new Set([...pm.detectedNominalScales, ...(res.detectedScales ?? [])])
              ),
              resolutionQuality: res.hasLowResolutionWarning ? ('BAIXA' as const) : pm.resolutionQuality,
            }
          : pm
      );
      const ocrBlock = [
        `\n--- [OCR IA · Pág. ${pageNumber} · ${res.model}] ---`,
        res.titleBlockNotes ? `Carimbo: ${res.titleBlockNotes}` : '',
        res.legendItems?.length ? `Legenda: ${res.legendItems.join(' | ')}` : '',
        res.extractedText,
        `Legibilidade: ${res.legibilityAssessment}`,
      ]
        .filter(Boolean)
        .join('\n');

      const updatedDoc: ProjectDocument = {
        ...activeDoc,
        detectedScales: mergedScales,
        pagesMeta: updatedPages,
        extractedText: `${activeDoc.extractedText}\n${ocrBlock}`.trim(),
      };
      await updateProjectDocumentMeta(session, updatedDoc);
      setBundle((prev) => ({
        ...prev,
        documents: prev.documents.map((d) => (d.id === updatedDoc.id ? updatedDoc : d)),
      }));
      onNotify(
        res.hasLowResolutionWarning ? 'info' : 'success',
        `OCR concluído na pág. ${pageNumber}${res.hasLowResolutionWarning ? ' (alerta de baixa resolução registrado)' : ''}.`
      );
    } catch (err) {
      const msg = extractErrorMessage(err);
      setAiError(msg);
      onNotify('error', msg);
    } finally {
      setAiBusyLabel(null);
    }
  };

  // AI Handler 3: Deep Audit (Hybrid AI + Deterministic Offline)
  const handleRunDeepAudit = async (mode: 'HYBRID' | 'OFFLINE') => {
    if (!activeProject) return;
    setAiError(null);
    const state = getStateJurisdiction(activeProject.stateUf);
    setAiBusyLabel(
      mode === 'HYBRID'
        ? 'Executando Deep Audit híbrido (Motor determinístico + Gemini IA)...'
        : 'Executando auditoria determinística offline...'
    );

    try {
      // Step 1: Always run deterministic offline engine
      const deterministicAdded = buildDeterministicFindings(activeProject, bundle, bundle.findings);
      if (deterministicAdded.length > 0) {
        await saveFindingsBatch(session, deterministicAdded);
      }
      const combinedFindings = [...bundle.findings, ...deterministicAdded];

      const totalPages = bundle.documents.reduce((acc, d) => acc + Math.max(1, d.pageCount), 0);
      const validatedMeasurements = bundle.measurements.filter(
        (m) => m.isCalibrated && m.resolutionQuality !== 'BAIXA'
      ).length;
      const presentDiscSet = new Set(bundle.documents.map((d) => d.discipline));
      const allExpectedDiscs = [
        'ARQUITETURA',
        'PREVENCAO_GERAL',
        'HIDRANTES',
        'EXTINTORES',
        'SAIDAS_EMERGENCIA',
        'DETECCAO_ALARME',
        'ILUMINACAO_EMERGENCIA',
        'SINALIZACAO_EMERGENCIA',
        'MEMORIAL_DESCRITIVO',
      ];
      const missingDiscs = allExpectedDiscs.filter((d) => !presentDiscSet.has(d as ProjectDocument['discipline']));
      const pendingAiCount = bundle.elements.filter(
        (e) => e.source === 'AI_VISION' && e.validationStatus === 'PENDENTE'
      ).length;
      const uncalibratedPlans = bundle.documents.filter(
        (d) => d.docKind === 'PLANTA' && !bundle.calibrations.some((c) => c.documentId === d.id)
      ).length;

      const baseLimitations: string[] = [];
      if (uncalibratedPlans > 0) {
        baseLimitations.push(`${uncalibratedPlans} planta(s) ainda sem calibração por cota real.`);
      }
      if (pendingAiCount > 0) {
        baseLimitations.push(`${pendingAiCount} símbolo(s) detectado(s) por IA aguardando validação humana.`);
      }
      if (bundle.memorials.length === 0) {
        baseLimitations.push('Nenhum memorial descritivo estruturado extraído até o momento.');
      }
      baseLimitations.push(
        `Vigência e tabelas numéricas do ${state.agency} (${activeProject.stateUf}) e ABNT NBR devem ser confirmadas pelo RT.`
      );

      if (mode === 'OFFLINE') {
        const snapshot: DeepAuditSnapshot = {
          executedAt: new Date().toISOString(),
          modelName: 'Motor Determinístico Offline SYGMA',
          mode: 'DETERMINISTIC_OFFLINE',
          filesProcessed: bundle.documents.length,
          pagesAnalyzed: totalPages,
          elementsRecognized: bundle.elements.length,
          unidentifiedNotes:
            pendingAiCount > 0
              ? `${pendingAiCount} elemento(s) aguardando confirmação humana.`
              : 'Análise executada sobre documentos, calibrações, medições, memoriais e cálculos locais.',
          validatedMeasurements,
          executiveDiagnosis: `Auditoria determinística offline concluída para "${activeProject.name}" (${activeProject.stateUf} · ${state.agency}). Foram adicionadas ${deterministicAdded.length} nova(s) ocorrência(s), totalizando ${combinedFindings.length} ocorrência(s) rastreáveis.`,
          presentDisciplines: Array.from(presentDiscSet),
          missingDisciplines: missingDiscs,
          plansAnalysisSummary: `${bundle.documents.filter((d) => d.docKind === 'PLANTA').length} planta(s), ${bundle.calibrations.length} calibração(ões), ${validatedMeasurements} medição(ões) válida(s).`,
          memorialsAnalysisSummary: `${bundle.memorials.length} ficha(s) de memorial extraída(s).`,
          calculationsCheckSummary: `${bundle.calculations.length} memória(s) de cálculo determinística(s) salva(s).`,
          normativeCheckSummary: `Jurisdição estrita: ${activeProject.stateUf} (${state.agency} · ${state.normPrefix}) + ABNT NBR.`,
          preliminaryOpinion:
            combinedFindings.some((f) => f.severity === 'CRITICA' && f.status === 'ABERTA')
              ? 'PENDÊNCIAS CRÍTICAS ABERTAS — revisar antes de protocolar no Corpo de Bombeiros.'
              : 'Revisar ocorrências abertas, validar calibrações/símbolos e confirmar vigência normativa estadual.',
          limitations: baseLimitations,
          referencesConsulted: norms
            .filter((n) => n.jurisdiction === 'BR' || n.jurisdiction === activeProject.stateUf)
            .slice(0, 12)
            .map((n) => `${n.code} (${n.validityStatus})`),
        };
        const updatedProj = await updateAiProject(session, {
          ...activeProject,
          lastDeepAuditAt: snapshot.executedAt,
          lastDeepAuditSummary: snapshot,
        });
        setProjects((prev) => prev.map((p) => (p.id === updatedProj.id ? updatedProj : p)));
        setBundle((prev) => ({ ...prev, findings: combinedFindings }));
        onNotify(
          'success',
          `Auditoria offline concluída: ${deterministicAdded.length} nova(s) ocorrência(s) determinística(s).`
        );
        return;
      }

      // Step 2: Online Hybrid Gemini Deep Audit
      const applicableNorms = norms.filter(
        (n) => n.jurisdiction === 'BR' || n.jurisdiction.toUpperCase() === activeProject.stateUf.toUpperCase()
      );
      const elemCounts = new Map<string, { confirmed: number; pending: number; total: number }>();
      for (const el of bundle.elements) {
        if (el.validationStatus === 'REJEITADO') continue;
        const cur = elemCounts.get(el.category) ?? { confirmed: 0, pending: 0, total: 0 };
        cur.total += 1;
        if (el.validationStatus === 'PENDENTE') cur.pending += 1;
        else cur.confirmed += 1;
        elemCounts.set(el.category, cur);
      }

      const aiRes = await requestDeepAudit({
        projectSummary: {
          code: activeProject.code,
          name: activeProject.name,
          stateUf: activeProject.stateUf,
          city: activeProject.city,
          occupancyGroup: activeProject.occupancyGroup,
          occupancyDivision: activeProject.occupancyDivision,
          builtAreaM2: activeProject.builtAreaM2,
          heightM: activeProject.heightM,
          floorsCount: activeProject.floorsCount,
          estimatedPopulation: activeProject.estimatedPopulation,
          activeRevision: activeProject.activeRevision,
          specialInstallations: activeProject.specialInstallations,
        },
        stateUf: activeProject.stateUf,
        stateAgency: state.agency,
        normPrefix: state.normPrefix,
        documents: bundle.documents.map((d) => ({
          id: d.id,
          fileName: d.fileName,
          discipline: d.discipline,
          docKind: d.docKind,
          floorLabel: d.floorLabel,
          revision: d.revision,
          pageCount: d.pageCount,
          isVectorPdf: d.isVectorPdf,
          isScannedLikely: d.isScannedLikely,
          detectedScales: d.detectedScales,
          isCalibrated: bundle.calibrations.some((c) => c.documentId === d.id),
          textPreview: d.extractedText.slice(0, 1200),
        })),
        memorials: bundle.memorials.map((m) => ({
          documentName: m.documentName,
          revision: m.revision,
          builtAreaM2: m.builtAreaM2,
          heightM: m.heightM,
          floorsCount: m.floorsCount,
          estimatedPopulation: m.estimatedPopulation,
          fireReserveLiters: m.fireReserveLiters,
          riskClassification: m.riskClassification,
          plannedSystems: m.plannedSystems,
          declaredEquipment: m.declaredEquipment,
          citedNorms: m.citedNorms,
          missingInfo: m.missingInfo,
        })),
        measurements: bundle.measurements.slice(0, 60).map((m) => ({
          documentId: m.documentId,
          pageNumber: m.pageNumber,
          toolType: m.toolType,
          label: m.label,
          valueMeters: m.valueMeters,
          areaM2: m.areaM2,
          isCalibrated: m.isCalibrated,
          resolutionQuality: m.resolutionQuality,
        })),
        elementsSummary: Array.from(elemCounts.entries()).map(([category, counts]) => ({
          category,
          ...counts,
        })),
        calculations: bundle.calculations.map((c) => ({
          kind: c.kind,
          title: c.title,
          results: c.results,
          consistencyChecks: c.consistencyChecks,
        })),
        normsCatalog: applicableNorms.slice(0, 25).map((n) => ({
          code: n.code,
          title: n.title,
          jurisdiction: n.jurisdiction,
          validityStatus: n.validityStatus,
        })),
        deterministicFindings: combinedFindings.slice(0, 40).map((f) => ({
          code: f.code,
          discipline: f.discipline,
          severity: f.severity,
          element: f.element,
          description: f.description,
        })),
      });

      const ts = new Date().toISOString();
      const runningList = [...combinedFindings];
      const aiNewFindings: ProjectFinding[] = (aiRes.findings ?? []).map((item) => {
        const sev = normalizeSeverity(item.severity);
        const matchedDoc = bundle.documents.find((d) => d.id === item.documentId) ?? null;
        const cx = normalizeCoordFrom1000(item.x);
        const cy = normalizeCoordFrom1000(item.y);
        const code = nextFindingCode(runningList);
        const finding: ProjectFinding = {
          id: generateUuid(),
          organizationId: session.activeOrganizationId,
          projectId: activeProject.id,
          code,
          revision: matchedDoc?.revision || activeProject.activeRevision,
          discipline: normalizeDiscipline(item.discipline),
          floorLabel: item.floorLabel?.trim() || matchedDoc?.floorLabel || 'Geral',
          documentId: matchedDoc?.id ?? null,
          documentName: matchedDoc?.fileName ?? 'Projeto geral',
          pageNumber: matchedDoc ? Math.max(1, Number(item.pageNumber) || 1) : null,
          coord: matchedDoc && cx !== null && cy !== null ? { x: cx, y: cy } : null,
          element: item.element?.trim() || 'Item de auditoria',
          description: item.description?.trim() || '',
          evidence: item.evidence?.trim() || 'Análise integrada AI Deep Audit',
          normReference: item.normReference?.trim() || `Confirmar norma (${activeProject.stateUf})`,
          criterion: item.criterion?.trim() || 'Verificar norma estadual vigente',
          severity: sev,
          verificationStatus: normalizeVerification(item.verificationStatus),
          epistemicType: normalizeEpistemic(item.epistemicType, 'INFERENCIA_IA'),
          consequence: item.consequence?.trim() || '',
          recommendation: item.recommendation?.trim() || '',
          priority: normalizePriority(item.priority, sev),
          status: 'ABERTA',
          designerResponse: '',
          responsible: activeProject.technicalResponsible,
          source: 'DEEP_AUDIT_AI',
          createdAt: ts,
          updatedAt: ts,
        };
        runningList.push(finding);
        return finding;
      });

      if (aiNewFindings.length > 0) {
        await saveFindingsBatch(session, aiNewFindings);
      }

      const snapshot: DeepAuditSnapshot = {
        executedAt: ts,
        modelName: aiRes.model,
        mode: 'HYBRID_AI_DETERMINISTIC',
        filesProcessed: bundle.documents.length,
        pagesAnalyzed: totalPages,
        elementsRecognized: bundle.elements.length,
        unidentifiedNotes:
          pendingAiCount > 0
            ? `${pendingAiCount} símbolo(s) IA aguardando validação humana.`
            : 'Elementos validados/cadastrados considerados na auditoria.',
        validatedMeasurements,
        executiveDiagnosis: aiRes.executiveDiagnosis,
        presentDisciplines: aiRes.presentDisciplines ?? Array.from(presentDiscSet),
        missingDisciplines: aiRes.missingDisciplines ?? missingDiscs,
        plansAnalysisSummary: aiRes.plansAnalysisSummary ?? '',
        memorialsAnalysisSummary: aiRes.memorialsAnalysisSummary ?? '',
        calculationsCheckSummary: aiRes.calculationsCheckSummary ?? '',
        normativeCheckSummary: aiRes.normativeCheckSummary ?? '',
        preliminaryOpinion: aiRes.preliminaryOpinion,
        limitations: Array.from(new Set([...(aiRes.limitations ?? []), ...baseLimitations])),
        referencesConsulted: aiRes.referencesConsulted ?? applicableNorms.map((n) => n.code),
      };

      const updatedProj = await updateAiProject(session, {
        ...activeProject,
        lastDeepAuditAt: ts,
        lastDeepAuditSummary: snapshot,
      });
      setProjects((prev) => prev.map((p) => (p.id === updatedProj.id ? updatedProj : p)));
      setBundle((prev) => ({ ...prev, findings: runningList }));
      setInspectorTab('deepaudit');
      onNotify(
        'success',
        `Deep Audit híbrido concluído (${aiRes.model}): ${deterministicAdded.length} determinística(s) + ${aiNewFindings.length} ocorrência(s) IA.`
      );
    } catch (err) {
      const msg = extractErrorMessage(err);
      setAiError(msg);
      // Reload findings in case deterministic step already saved new ones
      const fresh = await loadProjectBundle(session, activeProject.id).catch(() => null);
      if (fresh) setBundle(fresh);
      onNotify('error', msg);
    } finally {
      setAiBusyLabel(null);
    }
  };

  // AI Handler 4: Contextual Engineering Chat Assistant
  const handleSendChat = async (text: string, includeActivePage: boolean) => {
    if (!activeProject || !text.trim()) return;
    setAiError(null);
    const state = getStateJurisdiction(activeProject.stateUf);
    const snapshot = includeActivePage ? captureCanvasRef.current?.() ?? null : null;
    const attachedLabel =
      snapshot && activeDoc ? `${activeDoc.fileName} · pág. ${pageNumber}` : undefined;

    const userMsg: ChatMessage = {
      id: generateUuid(),
      organizationId: session.activeOrganizationId,
      projectId: activeProject.id,
      role: 'user',
      content: text.trim(),
      citations: [],
      jumpTargets: [],
      attachedPageLabel: attachedLabel,
      createdAt: new Date().toISOString(),
    };
    await saveChatMessage(session, userMsg);
    setBundle((prev) => ({ ...prev, chatMessages: [...prev.chatMessages, userMsg] }));

    setAiBusyLabel('Consultando assistente de engenharia SYGMA AI...');
    try {
      const contextPayload = {
        project: {
          code: activeProject.code,
          name: activeProject.name,
          stateUf: activeProject.stateUf,
          agency: state.agency,
          city: activeProject.city,
          occupancy: `${activeProject.occupancyGroup} ${activeProject.occupancyDivision}`.trim(),
          builtAreaM2: activeProject.builtAreaM2,
          heightM: activeProject.heightM,
          floorsCount: activeProject.floorsCount,
          estimatedPopulation: activeProject.estimatedPopulation,
          activeRevision: activeProject.activeRevision,
        },
        activeDocument: activeDoc
          ? {
              id: activeDoc.id,
              fileName: activeDoc.fileName,
              pageNumber,
              floorLabel: activeDoc.floorLabel,
              revision: activeDoc.revision,
              isCalibrated: bundle.calibrations.some(
                (c) => c.documentId === activeDoc.id && c.pageNumber === pageNumber
              ),
            }
          : null,
        documents: bundle.documents.map((d) => ({
          id: d.id,
          fileName: d.fileName,
          discipline: d.discipline,
          docKind: d.docKind,
          revision: d.revision,
          pageCount: d.pageCount,
          floorLabel: d.floorLabel,
        })),
        memorials: bundle.memorials.map((m) => ({
          documentName: m.documentName,
          builtAreaM2: m.builtAreaM2,
          heightM: m.heightM,
          fireReserveLiters: m.fireReserveLiters,
          declaredEquipment: m.declaredEquipment,
          citedNorms: m.citedNorms,
          missingInfo: m.missingInfo,
        })),
        measurements: bundle.measurements.slice(0, 30).map((m) => ({
          label: m.label,
          toolType: m.toolType,
          valueMeters: m.valueMeters,
          areaM2: m.areaM2,
          isCalibrated: m.isCalibrated,
          documentId: m.documentId,
          pageNumber: m.pageNumber,
        })),
        calculations: bundle.calculations.slice(0, 15).map((c) => ({
          title: c.title,
          kind: c.kind,
          results: c.results,
        })),
        findings: bundle.findings.slice(0, 40).map((f) => ({
          code: f.code,
          discipline: f.discipline,
          severity: f.severity,
          status: f.status,
          element: f.element,
          description: f.description,
          documentId: f.documentId,
          pageNumber: f.pageNumber,
          x: f.coord ? Math.round(f.coord.x * 1000) : undefined,
          y: f.coord ? Math.round(f.coord.y * 1000) : undefined,
        })),
      };

      const history = bundle.chatMessages.slice(-10).map((m) => ({
        role: m.role,
        content: m.content.slice(0, 1600),
      }));

      const rawBase64 = snapshot?.dataUrl.includes(',')
        ? snapshot.dataUrl.split(',')[1]
        : snapshot?.dataUrl;

      const aiRes = await requestAssistantChat({
        projectName: activeProject.name,
        stateUf: activeProject.stateUf,
        stateAgency: state.agency,
        message: text.trim(),
        history,
        contextJson: JSON.stringify(contextPayload),
        activePageImageBase64: rawBase64,
        activePageMimeType: snapshot?.mimeType,
        activePageLabel: attachedLabel,
      });

      const resolvedTargets: JumpTarget[] = (aiRes.jumpTargets ?? []).map((jt) => {
        const matchedFinding = jt.findingCode
          ? bundle.findings.find((f) => f.code.toUpperCase() === jt.findingCode?.toUpperCase())
          : undefined;
        const docId =
          (jt.documentId && bundle.documents.some((d) => d.id === jt.documentId)
            ? jt.documentId
            : matchedFinding?.documentId) ??
          activeDoc?.id ??
          undefined;
        const pNum = jt.pageNumber ?? matchedFinding?.pageNumber ?? (docId === activeDoc?.id ? pageNumber : 1);
        const nx = normalizeCoordFrom1000(jt.x) ?? matchedFinding?.coord?.x ?? 0.5;
        const ny = normalizeCoordFrom1000(jt.y) ?? matchedFinding?.coord?.y ?? 0.5;
        return {
          label: jt.label,
          findingCode: jt.findingCode,
          documentId: docId,
          pageNumber: pNum,
          x: nx,
          y: ny,
        };
      });

      const assistantMsg: ChatMessage = {
        id: generateUuid(),
        organizationId: session.activeOrganizationId,
        projectId: activeProject.id,
        role: 'assistant',
        content: aiRes.answer,
        citations: aiRes.citations ?? [],
        epistemicNotes: aiRes.epistemicNotes,
        jumpTargets: resolvedTargets,
        modelName: aiRes.model,
        createdAt: new Date().toISOString(),
      };
      await saveChatMessage(session, assistantMsg);
      setBundle((prev) => ({ ...prev, chatMessages: [...prev.chatMessages, assistantMsg] }));
    } catch (err) {
      const msg = extractErrorMessage(err);
      setAiError(msg);
      onNotify('error', msg);
    } finally {
      setAiBusyLabel(null);
    }
  };

  const handleClearChat = async () => {
    if (!activeProject) return;
    await clearProjectChat(session, activeProject.id);
    setBundle((prev) => ({ ...prev, chatMessages: [] }));
  };

  // Automated 10-case isolated IndexedDB test runner
  const handleRunTestSuite = async () => {
    setTestRunning(true);
    try {
      const results = await runSygmaAiTestSuite(session);
      setTestResults(results);
      const passed = results.filter((r) => r.passed).length;
      onNotify(
        passed === results.length ? 'success' : 'error',
        `Suíte SYGMA AI finalizada: ${passed}/${results.length} teste(s) aprovados.`
      );
    } catch (err) {
      onNotify('error', extractErrorMessage(err));
    } finally {
      setTestRunning(false);
    }
  };

  const tabs: ReadonlyArray<{
    id: WorkbenchTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'overview', label: 'Visão Geral', icon: LayoutDashboard },
    { id: 'workbench', label: 'Bancada 3 Painéis', icon: Layers, badge: bundle.documents.length },
    { id: 'memorial', label: 'Memoriais', icon: FileText, badge: bundle.memorials.length },
    { id: 'calculations', label: 'Cálculos (9)', icon: Calculator, badge: bundle.calculations.length },
    { id: 'norms', label: 'Normas (BR)', icon: BookMarked },
    { id: 'revisions', label: 'Revisões', icon: FileDiff, badge: bundle.revisions.length },
    { id: 'preaudit', label: 'Pré-Auditoria', icon: ClipboardCheck },
    { id: 'reports', label: 'Relatórios (8)', icon: FileSpreadsheet },
    { id: 'tests', label: 'Testes (10)', icon: FlaskConical },
  ];

  const activeStateInfo = activeProject ? getStateJurisdiction(activeProject.stateUf) : null;
  const aiConfigured = Boolean(aiHealth?.configured && isOnline);

  return (
    <div className="space-y-4">
      {/* Module Header & Project Selector */}
      <section className="bg-white border border-[#DCE3EB] rounded-lg px-4 py-3.5 no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-md bg-[#102B46] text-[#00B4D8] flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-lg font-bold text-[#0A2540] tracking-tight truncate">
                  SYGMA AI — Fire Protection Project Analyzer
                </h1>
                {activeProject?.isDemo && (
                  <span className="text-[10px] font-mono font-semibold text-[#B45309] border border-[#F59E0B]/50 bg-[#FEF3C7] px-1.5 py-0.5 rounded">
                    DEMO
                  </span>
                )}
              </div>
              <p className="text-xs text-[#687786] truncate">
                Auditoria multidisciplinar de plantas PDF, calibração CAD, memoriais, cálculos determinísticos e relatórios técnicos
                {activeStateInfo ? ` · Jurisdição ativa: ${activeStateInfo.uf} (${activeStateInfo.agency})` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`text-[11px] font-mono px-2 py-1 rounded border ${
                aiConfigured
                  ? 'border-[#047857]/30 bg-[#ECFDF5] text-[#047857]'
                  : 'border-[#DCE3EB] bg-[#F3F6F9] text-[#475569]'
              }`}
              title={
                aiConfigured
                  ? `Servidor IA ativo (${aiHealth?.model})`
                  : 'Ferramentas determinísticas e offline 100% operacionais; análises generativas requerem conexão e chave no servidor.'
              }
            >
              {aiConfigured ? 'IA Online' : isOnline ? 'Modo Offline / Determinístico' : 'Offline'}
            </span>

            {projects.length > 0 && (
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Selecionar projeto de análise"
                  value={activeProjectId ?? ''}
                  onChange={(e) => setActiveProjectId(e.target.value)}
                  className="text-xs font-medium text-[#0A2540] border border-[#DCE3EB] rounded-md px-2.5 py-1.5 bg-[#F8FAFC] max-w-[230px] sm:max-w-[280px] focus:outline-none focus:border-[#1677A8]"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} · {p.name} ({p.stateUf})
                    </option>
                  ))}
                </select>

                {activeProject && (
                  <select
                    aria-label="Revisão ativa"
                    value={activeProject.activeRevision}
                    onChange={(e) => void handleChangeActiveRevision(e.target.value)}
                    disabled={!canEdit}
                    className="text-xs font-mono text-[#0A2540] border border-[#DCE3EB] rounded-md px-2 py-1.5 bg-white focus:outline-none focus:border-[#1677A8]"
                    title="Revisão ativa do projeto"
                  >
                    {activeProject.revisions.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                )}

                {activeProject && canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextIdx = activeProject.revisions.length;
                      setNewRevisionLabel(`Rev. ${String(nextIdx).padStart(2, '0')}`);
                      setNewRevisionOpen(true);
                    }}
                    title="Registrar nova revisão"
                    className="p-1.5 rounded-md border border-[#DCE3EB] text-[#475569] hover:text-[#0A2540] hover:bg-[#F3F6F9]"
                  >
                    <GitBranch className="w-3.5 h-3.5" />
                  </button>
                )}

                {activeProject && canEdit && (
                  <button
                    type="button"
                    onClick={openEditModal}
                    title="Editar dados do projeto"
                    className="p-1.5 rounded-md border border-[#DCE3EB] text-[#475569] hover:text-[#0A2540] hover:bg-[#F3F6F9]"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                )}

                {activeProject && canDelete && (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteOpen(true)}
                    title="Excluir projeto"
                    className="p-1.5 rounded-md border border-[#DCE3EB] text-[#B91C1C] hover:bg-[#FEF2F2]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            {canCreate && (
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#1677A8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#102B46] transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Novo Projeto
              </button>
            )}
          </div>
        </div>

        {/* Inline global AI busy / error feedback when outside workbench */}
        {aiBusyLabel && activeTab !== 'workbench' && (
          <div className="mt-3 rounded-md border border-[#1677A8]/30 bg-[#F0F9FF] px-3 py-2 text-xs text-[#0C4A6E] flex items-center gap-2">
            <span className="inline-block w-3 h-3 rounded-full border-2 border-[#1677A8] border-t-transparent animate-spin shrink-0" />
            <span>{aiBusyLabel}</span>
          </div>
        )}
        {aiError && activeTab !== 'workbench' && (
          <div className="mt-3 rounded-md border border-[#B91C1C]/30 bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B] flex items-start justify-between gap-2">
            <span className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{aiError}</span>
            </span>
            <button
              type="button"
              onClick={() => setAiError(null)}
              className="text-[#991B1B] hover:text-[#7F1D1D] p-0.5"
              aria-label="Fechar alerta"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Horizontal Workbench Tab Bar */}
        {activeProject && (
          <nav
            aria-label="Abas do analisador SYGMA AI"
            className="mt-3 pt-2.5 border-t border-[#DCE3EB] flex items-center gap-1 overflow-x-auto"
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    selected
                      ? 'bg-[#102B46] text-white'
                      : 'text-[#475569] hover:bg-[#F3F6F9] hover:text-[#0A2540]'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${selected ? 'text-[#00B4D8]' : 'text-[#687786]'}`} />
                  <span>{tab.label}</span>
                  {typeof tab.badge === 'number' && tab.badge > 0 && (
                    <span
                      className={`font-mono text-[10px] tabular-nums ${
                        selected ? 'text-[#CBD5E1]' : 'text-[#687786]'
                      }`}
                    >
                      ({tab.badge})
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        )}
      </section>

      {/* Main Content */}
      {loadingProjects ? (
        <div className="bg-white border border-[#DCE3EB] rounded-lg p-12 text-center text-xs text-[#687786]">
          Carregando projetos SYGMA AI do armazenamento local...
        </div>
      ) : !activeProject ? (
        <section className="bg-white border border-[#DCE3EB] rounded-lg p-6 sm:p-10 space-y-6">
          <div className="max-w-2xl space-y-2">
            <p className="text-xs font-mono font-semibold text-[#1677A8] uppercase tracking-wider">
              Engenharia de Segurança Contra Incêndio · Brasil
            </p>
            <h2 className="text-xl sm:text-2xl font-bold text-[#0A2540] tracking-tight">
              Auditoria inteligente e determinística de projetos PSCIP
            </h2>
            <p className="text-sm text-[#475569] leading-relaxed">
              Importe plantas em PDF, imagens, memoriais (DOCX/PDF/TXT) e planilhas (XLSX/CSV).
              Calibre a escala real em 2 pontos, execute 14 ferramentas de medição CAD, confronte
              memoriais × plantas × cálculos, compare revisões e gere 8 relatórios técnicos em PDF,
              DOCX e XLSX com isolamento normativo por UF.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 border-t border-b border-[#DCE3EB] py-5">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#0A2540]">
                <Crosshair className="w-4 h-4 text-[#1677A8]" />
                <span>IA que aponta direto na planta</span>
              </div>
              <p className="text-xs text-[#687786] leading-relaxed">
                Cada ocorrência e resposta do assistente abre a página exata, centraliza e dá zoom
                no ponto exato do problema com mira e justificativa técnica.
              </p>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#0A2540]">
                <FileDiff className="w-4 h-4 text-[#1677A8]" />
                <span>Comparador de revisões</span>
              </div>
              <p className="text-xs text-[#687786] leading-relaxed">
                Sobreposição visual pixel a pixel (ciano/vermelho), delta automático de equipamentos
                e medições, mais parecer semântico de impacto em segurança.
              </p>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#0A2540]">
                <ClipboardCheck className="w-4 h-4 text-[#1677A8]" />
                <span>Pré-auditoria para protocolo CBM</span>
              </div>
              <p className="text-xs text-[#687786] leading-relaxed">
                Travas automáticas de prontidão e checklist específico por estado (IT/NT/NPT/IN/RT),
                sem aplicar norma de outra UF indevidamente.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {canCreate && (
              <>
                <button
                  type="button"
                  onClick={openCreateModal}
                  disabled={Boolean(aiBusyLabel)}
                  className="inline-flex items-center gap-2 rounded-md bg-[#102B46] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1677A8] transition-colors disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" />
                  Criar Projeto de Análise
                </button>
                <button
                  type="button"
                  onClick={() => void handleCreateDemoProject()}
                  disabled={Boolean(aiBusyLabel)}
                  className="inline-flex items-center gap-2 rounded-md border border-[#1677A8] bg-[#F0F9FF] px-4 py-2.5 text-xs font-semibold text-[#102B46] hover:bg-[#E0F2FE] transition-colors disabled:opacity-50"
                >
                  <FlaskConical className="w-4 h-4 text-[#1677A8]" />
                  {aiBusyLabel ? aiBusyLabel : 'Criar Projeto Exemplo [DEMO] c/ PDFs Vetoriais'}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => void handleRunTestSuite()}
              disabled={testRunning}
              className="inline-flex items-center gap-2 rounded-md border border-[#DCE3EB] bg-white px-4 py-2.5 text-xs font-medium text-[#475569] hover:text-[#0A2540] hover:bg-[#F3F6F9] transition-colors disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              {testRunning ? 'Executando testes...' : 'Executar Suíte de Testes (10)'}
            </button>
          </div>

          {testResults && (
            <div className="border-t border-[#DCE3EB] pt-5 space-y-2">
              <p className="text-xs font-semibold text-[#0A2540]">
                Resultado da suíte isolada:{' '}
                {testResults.filter((r) => r.passed).length}/{testResults.length} aprovados
              </p>
              <div className="divide-y divide-[#DCE3EB] border border-[#DCE3EB] rounded-md overflow-hidden">
                {testResults.map((r) => (
                  <div
                    key={r.id}
                    className="px-3 py-2 text-xs flex items-start justify-between gap-3 bg-white"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      {r.passed ? (
                        <CheckCircle2 className="w-4 h-4 text-[#047857] shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-4 h-4 text-[#B91C1C] shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <p className="font-medium text-[#0A2540]">
                          <span className="font-mono text-[#687786] mr-1.5">{r.id}</span>
                          {r.name}
                        </p>
                        <p className="text-[11px] text-[#687786] break-words">{r.detail}</p>
                      </div>
                    </div>
                    <span className="font-mono text-[10px] text-[#687786] shrink-0 tabular-nums">
                      {r.durationMs} ms
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="text-[11px] text-[#687786] border-t border-[#DCE3EB] pt-3">
            {ENGINEERING_DISCLAIMER}
          </p>
        </section>
      ) : loadingBundle ? (
        <div className="bg-white border border-[#DCE3EB] rounded-lg p-12 text-center text-xs text-[#687786]">
          Carregando documentos, calibrações e auditorias do projeto...
        </div>
      ) : (
        <>
          {activeTab === 'overview' && (
            <OverviewDashboardView
              project={activeProject}
              bundle={bundle}
              onNavigateTab={setActiveTab}
              onJumpToPoint={handleJumpToPoint}
              onGenerateDemoPackage={handleGenerateDemoPackage}
              onRunDeepAudit={handleRunDeepAudit}
              isOnline={isOnline}
              canEdit={canEdit}
              aiBusyLabel={aiBusyLabel}
            />
          )}

          {activeTab === 'workbench' && (
            <WorkbenchView
              session={session}
              project={activeProject}
              documents={bundle.documents}
              activeDocId={activeDocId}
              activeDocDataUrl={activeDocDataUrl}
              pageNumber={pageNumber}
              onSelectDocument={handleSelectDocument}
              onChangePage={setPageNumber}
              onUploadFiles={handleUploadFiles}
              onGenerateDemoPackage={handleGenerateDemoPackage}
              onUpdateDocumentMeta={handleUpdateDocumentMeta}
              onDeleteDocument={handleDeleteDocument}
              uploadQueue={uploadQueue}
              calibrations={bundle.calibrations}
              measurements={bundle.measurements}
              elements={bundle.elements}
              annotations={bundle.annotations}
              findings={bundle.findings}
              chatMessages={bundle.chatMessages}
              jumpFocus={jumpFocus}
              onJumpToPoint={handleJumpToPoint}
              onClearJumpFocus={() => setJumpFocus(null)}
              inspectorTab={inspectorTab}
              onChangeInspectorTab={setInspectorTab}
              onSaveCalibration={handleSaveCalibration}
              onRemoveCalibration={handleRemoveCalibration}
              onSaveMeasurement={handleSaveMeasurement}
              onRemoveMeasurement={handleRemoveMeasurement}
              onSaveManualElement={handleSaveManualElement}
              onUpdateElement={handleUpdateElement}
              onDeleteElement={handleDeleteElement}
              onSaveAnnotation={handleSaveAnnotation}
              onRemoveAnnotation={handleRemoveAnnotation}
              onUpdateFinding={handleUpdateFinding}
              onCreateManualFinding={handleCreateManualFinding}
              onDeleteFinding={handleDeleteFinding}
              onRunVisionAi={handleRunVisionAi}
              onRunOcrAi={handleRunOcrAi}
              onSendChat={handleSendChat}
              onClearChat={handleClearChat}
              onRunDeepAudit={handleRunDeepAudit}
              onCanvasReadyCapture={(fn) => {
                captureCanvasRef.current = fn;
              }}
              aiBusyLabel={aiBusyLabel}
              aiError={aiError}
              onDismissAiError={() => setAiError(null)}
              isOnline={isOnline}
              aiConfigured={aiConfigured}
              canEdit={canEdit}
            />
          )}

          {activeTab === 'memorial' && (
            <MemorialCrossCheckView
              session={session}
              project={activeProject}
              documents={bundle.documents}
              memorials={bundle.memorials}
              elements={bundle.elements}
              calculations={bundle.calculations}
              findings={bundle.findings}
              onSaveMemorial={handleSaveMemorial}
              onDeleteMemorial={handleDeleteMemorial}
              onCreateFinding={handleCreateManualFinding}
              onNotify={onNotify}
              isOnline={isOnline}
              canEdit={canEdit}
            />
          )}

          {activeTab === 'calculations' && (
            <CalculationsView
              session={session}
              project={activeProject}
              calculations={bundle.calculations}
              onSaveCalculation={handleSaveCalculation}
              onDeleteCalculation={handleDeleteCalculation}
              onNotify={onNotify}
              canEdit={canEdit}
            />
          )}

          {activeTab === 'norms' && (
            <NormsKnowledgeView
              session={session}
              project={activeProject}
              norms={norms}
              onSaveNorm={handleSaveNorm}
              onDeleteNorm={handleDeleteNorm}
              onNotify={onNotify}
              canEdit={canEdit}
            />
          )}

          {activeTab === 'revisions' && (
            <RevisionComparatorView
              session={session}
              project={activeProject}
              documents={bundle.documents}
              elements={bundle.elements}
              measurements={bundle.measurements}
              findings={bundle.findings}
              revisions={bundle.revisions}
              onSaveComparison={handleSaveComparison}
              onNotify={onNotify}
              isOnline={isOnline}
              canEdit={canEdit}
            />
          )}

          {activeTab === 'preaudit' && (
            <PreAuditProtocolView
              project={activeProject}
              bundle={bundle}
              onUpdateItem={handleUpdatePreAuditItem}
              canEdit={canEdit}
            />
          )}

          {activeTab === 'reports' && (
            <ReportsGeneratorView
              activeOrg={activeOrg}
              user={session.user}
              project={activeProject}
              bundle={bundle}
              norms={norms}
              onNotify={onNotify}
            />
          )}

          {activeTab === 'tests' && (
            <section className="bg-white border border-[#DCE3EB] rounded-lg p-5 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DCE3EB] pb-4">
                <div>
                  <h2 className="text-base font-bold text-[#0A2540]">
                    Validação &amp; Testes Automatizados — SYGMA AI
                  </h2>
                  <p className="text-xs text-[#687786] mt-0.5">
                    Executa 10 casos reais (AI-T01 a AI-T10) em ambiente temporário isolado,
                    excluído automaticamente ao término sem alterar os dados da organização.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRunTestSuite()}
                  disabled={testRunning}
                  className="inline-flex items-center gap-2 rounded-md bg-[#1677A8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#102B46] disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5" />
                  {testRunning ? 'Executando suíte...' : 'Executar 10 Testes Agora'}
                </button>
              </div>

              {testResults && (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-3">
                    <div className="border border-[#DCE3EB] rounded-md p-3 bg-[#F8FAFC]">
                      <p className="text-[11px] text-[#687786]">Total de casos</p>
                      <p className="text-xl font-mono font-bold text-[#0A2540] tabular-nums">
                        {testResults.length}
                      </p>
                    </div>
                    <div className="border border-[#047857]/30 rounded-md p-3 bg-[#ECFDF5]">
                      <p className="text-[11px] text-[#047857]">Aprovados</p>
                      <p className="text-xl font-mono font-bold text-[#047857] tabular-nums">
                        {testResults.filter((r) => r.passed).length}
                      </p>
                    </div>
                    <div className="border border-[#DCE3EB] rounded-md p-3 bg-[#F8FAFC]">
                      <p className="text-[11px] text-[#687786]">Tempo total</p>
                      <p className="text-xl font-mono font-bold text-[#0A2540] tabular-nums">
                        {testResults.reduce((acc, r) => acc + r.durationMs, 0)} ms
                      </p>
                    </div>
                  </div>

                  <div className="overflow-x-auto border border-[#DCE3EB] rounded-md">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F3F6F9] text-[#475569] border-b border-[#DCE3EB]">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Código</th>
                          <th className="px-3 py-2 font-semibold">Caso de teste</th>
                          <th className="px-3 py-2 font-semibold">Cenário</th>
                          <th className="px-3 py-2 font-semibold">Status</th>
                          <th className="px-3 py-2 font-semibold text-right">Duração</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#DCE3EB]">
                        {testResults.map((r) => (
                          <tr key={r.id} className="align-top">
                            <td className="px-3 py-2.5 font-mono font-semibold text-[#102B46] whitespace-nowrap">
                              {r.id}
                            </td>
                            <td className="px-3 py-2.5">
                              <p className="font-semibold text-[#0A2540]">{r.name}</p>
                              <p className="text-[11px] text-[#687786] mt-0.5 break-words">{r.detail}</p>
                            </td>
                            <td className="px-3 py-2.5 text-[#475569]">{r.scenario}</td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              {r.passed ? (
                                <span className="inline-flex items-center gap-1 font-semibold text-[#047857]">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  PASSOU
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 font-semibold text-[#B91C1C]">
                                  <XCircle className="w-3.5 h-3.5" />
                                  FALHOU
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-right text-[#687786] tabular-nums whitespace-nowrap">
                              {r.durationMs} ms
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="border-t border-[#DCE3EB] pt-4">
                <h3 className="text-xs font-semibold text-[#0A2540] mb-2">
                  Matriz de cobertura técnica prevista
                </h3>
                <ul className="grid grid-cols-1 md:grid-cols-2 gap-1.5 text-xs text-[#475569]">
                  {TEST_COVERAGE_SCENARIOS.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#1677A8] shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          )}
        </>
      )}

      {/* Modal: Create / Edit Project */}
      {projectModalMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A2540]/60 p-4 no-print">
          <div className="bg-white rounded-lg border border-[#DCE3EB] shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#DCE3EB]">
              <h2 className="text-sm font-bold text-[#0A2540]">
                {projectModalMode === 'create'
                  ? 'Novo Projeto de Análise — SYGMA AI'
                  : 'Editar Dados do Projeto'}
              </h2>
              <button
                type="button"
                onClick={() => setProjectModalMode(null)}
                className="p-1 text-[#687786] hover:text-[#0A2540] rounded"
                aria-label="Fechar modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveProjectForm(e)} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {buildings.length > 0 && (
                <div className="bg-[#F8FAFC] border border-[#DCE3EB] rounded-md p-3">
                  <label className="block font-semibold text-[#0A2540] mb-1">
                    Vincular a uma Edificação já cadastrada (opcional)
                  </label>
                  <select
                    value={projectForm.linkedBuildingId}
                    onChange={(e) => handlePickLinkedBuilding(e.target.value)}
                    className="w-full border border-[#DCE3EB] rounded px-2.5 py-1.5 bg-white text-[#0A2540]"
                  >
                    <option value="">— Projeto avulso (sem vínculo) —</option>
                    {buildings.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.code} · {b.name} ({b.city}/{b.state} · {b.builtAreaM2} m²)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Código</label>
                  <input
                    type="text"
                    value={projectForm.code}
                    onChange={(e) => setProjectForm((f) => ({ ...f, code: e.target.value }))}
                    placeholder="Auto (ex: PRJ-SP-1024)"
                    className="w-full border border-[#DCE3EB] rounded px-2.5 py-1.5 font-mono text-[#0A2540]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium text-[#475569] mb-1">
                    Nome do Projeto / Empreendimento *
                  </label>
                  <input
                    type="text"
                    required
                    value={projectForm.name}
                    onChange={(e) => setProjectForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="Ex.: Galpão Logístico Delta — PSCIP"
                    className="w-full border border-[#DCE3EB] rounded px-2.5 py-1.5 text-[#0A2540]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Cliente</label>
                  <input
                    type="text"
                    value={projectForm.clientName}
                    onChange={(e) => setProjectForm((f) => ({ ...f, clientName: e.target.value }))}
                    placeholder="Razão Social / Nome"
                    className="w-full border border-[#DCE3EB] rounded px-2.5 py-1.5 text-[#0A2540]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">
                    UF (Jurisdição CBM) *
                  </label>
                  <select
                    value={projectForm.stateUf}
                    onChange={(e) => setProjectForm((f) => ({ ...f, stateUf: e.target.value }))}
                    className="w-full border border-[#DCE3EB] rounded px-2.5 py-1.5 bg-white text-[#0A2540]"
                  >
                    {BRAZIL_STATES.map((s) => (
                      <option key={s.uf} value={s.uf}>
                        {s.uf} — {s.name} ({s.agency} · {s.normPrefix})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Município</label>
                  <input
                    type="text"
                    value={projectForm.city}
                    onChange={(e) => setProjectForm((f) => ({ ...f, city: e.target.value }))}
                    placeholder="Cidade"
                    className="w-full border border-[#DCE3EB] rounded px-2.5 py-1.5 text-[#0A2540]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[#475569] mb-1">
                    Responsável Técnico (RT)
                  </label>
                  <input
                    type="text"
                    value={projectForm.technicalResponsible}
                    onChange={(e) =>
                      setProjectForm((f) => ({ ...f, technicalResponsible: e.target.value }))
                    }
                    className="w-full border border-[#DCE3EB] rounded px-2.5 py-1.5 text-[#0A2540]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">
                    Registro Profissional (CREA / CAU / CRT)
                  </label>
                  <input
                    type="text"
                    value={projectForm.creaReg}
                    onChange={(e) => setProjectForm((f) => ({ ...f, creaReg: e.target.value }))}
                    placeholder="Ex.: CREA-SP 5061234567"
                    className="w-full border border-[#DCE3EB] rounded px-2.5 py-1.5 font-mono text-[#0A2540]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Grupo de Ocupação</label>
                  <select
                    value={projectForm.occupancyGroup}
                    onChange={(e) =>
                      setProjectForm((f) => ({ ...f, occupancyGroup: e.target.value }))
                    }
                    className="w-full border border-[#DCE3EB] rounded px-2.5 py-1.5 bg-white text-[#0A2540]"
                  >
                    {OCCUPANCY_GROUPS.map((g) => (
                      <option key={g.code} value={g.code}>
                        {g.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">
                    Divisão (confirmar decreto estadual)
                  </label>
                  <input
                    type="text"
                    value={projectForm.occupancyDivision}
                    onChange={(e) =>
                      setProjectForm((f) => ({ ...f, occupancyDivision: e.target.value }))
                    }
                    placeholder="Ex.: C-2, I-2, H-3"
                    className="w-full border border-[#DCE3EB] rounded px-2.5 py-1.5 text-[#0A2540]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Área constr. (m²)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={projectForm.builtAreaM2}
                    onChange={(e) => setProjectForm((f) => ({ ...f, builtAreaM2: e.target.value }))}
                    className="w-full border border-[#DCE3EB] rounded px-2.5 py-1.5 font-mono text-[#0A2540]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Altura (m)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={projectForm.heightM}
                    onChange={(e) => setProjectForm((f) => ({ ...f, heightM: e.target.value }))}
                    className="w-full border border-[#DCE3EB] rounded px-2.5 py-1.5 font-mono text-[#0A2540]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">Pavimentos</label>
                  <input
                    type="number"
                    min="1"
                    value={projectForm.floorsCount}
                    onChange={(e) => setProjectForm((f) => ({ ...f, floorsCount: e.target.value }))}
                    className="w-full border border-[#DCE3EB] rounded px-2.5 py-1.5 font-mono text-[#0A2540]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#475569] mb-1">População est.</label>
                  <input
                    type="number"
                    min="0"
                    value={projectForm.estimatedPopulation}
                    onChange={(e) =>
                      setProjectForm((f) => ({ ...f, estimatedPopulation: e.target.value }))
                    }
                    className="w-full border border-[#DCE3EB] rounded px-2.5 py-1.5 font-mono text-[#0A2540]"
                  />
                </div>
              </div>

              <div>
                <p className="font-medium text-[#475569] mb-1.5">Instalações / Riscos Especiais</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {SPECIAL_INSTALLATION_OPTIONS.map((opt) => {
                    const checked = projectForm.specialInstallations.includes(opt);
                    return (
                      <label
                        key={opt}
                        className="flex items-center gap-2 border border-[#DCE3EB] rounded px-2.5 py-1.5 cursor-pointer hover:bg-[#F8FAFC]"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setProjectForm((f) => ({
                              ...f,
                              specialInstallations: checked
                                ? f.specialInstallations.filter((x) => x !== opt)
                                : [...f.specialInstallations, opt],
                            }))
                          }
                        />
                        <span className="text-[#0A2540]">{opt}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block font-medium text-[#475569] mb-1">Observações</label>
                <textarea
                  rows={2}
                  value={projectForm.notes}
                  onChange={(e) => setProjectForm((f) => ({ ...f, notes: e.target.value }))}
                  className="w-full border border-[#DCE3EB] rounded px-2.5 py-1.5 text-[#0A2540]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#DCE3EB]">
                <button
                  type="button"
                  onClick={() => setProjectModalMode(null)}
                  className="rounded-md border border-[#DCE3EB] px-3.5 py-1.5 text-xs font-medium text-[#475569] hover:bg-[#F3F6F9]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-[#1677A8] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#102B46]"
                >
                  {projectModalMode === 'create' ? 'Criar Projeto' : 'Salvar Alterações'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: New Revision */}
      {newRevisionOpen && activeProject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A2540]/60 p-4 no-print">
          <form
            onSubmit={(e) => void handleAddRevision(e)}
            className="bg-white rounded-lg border border-[#DCE3EB] shadow-xl w-full max-w-sm p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0A2540]">Nova Revisão do Projeto</h3>
              <button
                type="button"
                onClick={() => setNewRevisionOpen(false)}
                className="p-1 text-[#687786] hover:text-[#0A2540]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block font-medium text-[#475569] mb-1">Identificação da revisão</label>
              <input
                type="text"
                required
                value={newRevisionLabel}
                onChange={(e) => setNewRevisionLabel(e.target.value)}
                placeholder="Ex.: Rev. 02"
                className="w-full border border-[#DCE3EB] rounded px-2.5 py-1.5 font-mono text-[#0A2540]"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewRevisionOpen(false)}
                className="rounded-md border border-[#DCE3EB] px-3 py-1.5 font-medium text-[#475569] hover:bg-[#F3F6F9]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-md bg-[#1677A8] px-3.5 py-1.5 font-semibold text-white hover:bg-[#102B46]"
              >
                Registrar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Confirm Delete Project */}
      {confirmDeleteOpen && activeProject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A2540]/60 p-4 no-print">
          <div className="bg-white rounded-lg border border-[#B91C1C]/30 shadow-xl w-full max-w-md p-5 space-y-4 text-xs">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#B91C1C] shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-bold text-[#0A2540]">Excluir projeto de análise?</h3>
                <p className="text-[#475569] mt-1 leading-relaxed">
                  O projeto <strong>{activeProject.name}</strong> ({activeProject.code}) e todos os
                  seus documentos, calibrações, medições, símbolos, memoriais, cálculos, ocorrências
                  e histórico de chat locais serão removidos permanentemente. As edificações cadastradas
                  não serão afetadas.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(false)}
                className="rounded-md border border-[#DCE3EB] px-3 py-1.5 font-medium text-[#475569] hover:bg-[#F3F6F9]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteActiveProject()}
                className="rounded-md bg-[#B91C1C] px-3.5 py-1.5 font-semibold text-white hover:bg-[#991B1B]"
              >
                Confirmar exclusão
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
