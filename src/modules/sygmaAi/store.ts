/**
 * IndexedDB Persistence & Deterministic Cross-Checking Engine for SYGMA AI.
 * Strictly tenant-scoped by `session.activeOrganizationId`.
 */

import { generateUuid } from '../../core/crypto';
import {
  DEFAULT_DB_NAME,
  deleteRecord,
  getById,
  getByIndex,
  putRecord,
  runAtomicBatch,
} from '../../core/database';
import { assertPermission } from '../../domain/permissions';
import type { Building, SessionState } from '../../domain/types';
import { buildInitialNormRecords, detectWrongStateNormReference, getStateJurisdiction } from './normsCatalog';
import type {
  AnalyzerProject,
  AuditDiscipline,
  ChatMessage,
  DeclaredEquipmentItem,
  DivergenceRow,
  ElementCategory,
  MemorialRecord,
  NormRecord,
  PageCalibration,
  PlanAnnotation,
  PlanElement,
  PlanMeasurement,
  PreAuditCheckItem,
  ProjectDocument,
  ProjectDocumentBlob,
  ProjectFinding,
  RevisionComparisonRecord,
} from './types';

function nowIso(): string {
  return new Date().toISOString();
}

function nextFindingCode(existing: ProjectFinding[]): string {
  let maxNum = 0;
  for (const f of existing) {
    const m = f.code.match(/(\d+)$/);
    if (m) {
      const n = Number(m[1]);
      if (n > maxNum) maxNum = n;
    }
  }
  return `OC-${String(maxNum + 1).padStart(3, '0')}`;
}

// ---------- PROJECTS ----------

export async function listAiProjects(
  session: SessionState,
  dbName: string = DEFAULT_DB_NAME
): Promise<AnalyzerProject[]> {
  assertPermission(session.user.role, 'building:read', 'listar projetos SYGMA AI');
  const rows = await getByIndex<AnalyzerProject>(
    'ai_projects',
    'by_org',
    session.activeOrganizationId,
    dbName
  );
  return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function createAiProject(
  session: SessionState,
  input: {
    building?: Building | null;
    clientName?: string;
    code?: string;
    name: string;
    technicalResponsible: string;
    creaReg: string;
    stateUf: string;
    city: string;
    occupancyGroup: string;
    occupancyDivision: string;
    builtAreaM2: number;
    heightM: number;
    floorsCount: number;
    estimatedPopulation: number;
    specialInstallations?: string[];
    notes?: string;
    isDemo?: boolean;
  },
  dbName: string = DEFAULT_DB_NAME
): Promise<AnalyzerProject> {
  assertPermission(session.user.role, 'building:create', 'criar projeto de análise SYGMA AI');
  const ts = nowIso();
  const project: AnalyzerProject = {
    id: generateUuid(),
    organizationId: session.activeOrganizationId,
    buildingId: input.building?.id ?? null,
    code:
      input.code?.trim() ||
      `PRJ-${input.stateUf.toUpperCase()}-${String(Math.floor(1000 + Math.random() * 9000))}`,
    name: input.name.trim(),
    clientName: input.clientName?.trim() || 'Não vinculado',
    technicalResponsible: input.technicalResponsible.trim() || session.user.fullName,
    creaReg: input.creaReg.trim() || session.user.professionalReg || '',
    stateUf: input.stateUf.toUpperCase(),
    city: input.city.trim(),
    occupancyGroup: input.occupancyGroup || 'C',
    occupancyDivision: input.occupancyDivision.trim() || '',
    builtAreaM2: Math.max(0, Number(input.builtAreaM2) || 0),
    heightM: Math.max(0, Number(input.heightM) || 0),
    floorsCount: Math.max(1, Math.floor(Number(input.floorsCount) || 1)),
    estimatedPopulation: Math.max(0, Math.floor(Number(input.estimatedPopulation) || 0)),
    activeRevision: 'Rev. 00',
    revisions: ['Rev. 00'],
    specialInstallations: input.specialInstallations ?? [],
    notes: input.notes?.trim() || '',
    isDemo: Boolean(input.isDemo),
    lastDeepAuditAt: null,
    lastDeepAuditSummary: null,
    createdAt: ts,
    updatedAt: ts,
  };
  await putRecord('ai_projects', project, dbName);

  // Ensure initial Brazilian normative catalog exists for this organization & UF
  await ensureOrgNormCatalog(session, project.stateUf, dbName);
  // Seed initial CBM state pre-audit checklist
  await seedPreAuditChecklist(session, project, dbName);

  return project;
}

export async function updateAiProject(
  session: SessionState,
  project: AnalyzerProject,
  dbName: string = DEFAULT_DB_NAME
): Promise<AnalyzerProject> {
  assertPermission(session.user.role, 'building:update', 'atualizar projeto SYGMA AI');
  if (project.organizationId !== session.activeOrganizationId) {
    throw new Error('Acesso negado: projeto pertence a outra organização.');
  }
  const updated: AnalyzerProject = { ...project, updatedAt: nowIso() };
  await putRecord('ai_projects', updated, dbName);
  return updated;
}

export async function deleteAiProject(
  session: SessionState,
  projectId: string,
  dbName: string = DEFAULT_DB_NAME
): Promise<void> {
  assertPermission(session.user.role, 'building:delete', 'excluir projeto SYGMA AI');
  const existing = await getById<AnalyzerProject>('ai_projects', projectId, dbName);
  if (!existing || existing.organizationId !== session.activeOrganizationId) {
    throw new Error('Projeto não encontrado nesta organização.');
  }
  const [docs, blobs, calibs, meas, elems, anns, mems, calcs, finds, revs, chats, pres] =
    await Promise.all([
      getByIndex<ProjectDocument>('ai_documents', 'by_project', projectId, dbName),
      getByIndex<ProjectDocumentBlob>('ai_document_blobs', 'by_project', projectId, dbName),
      getByIndex<PageCalibration>('ai_calibrations', 'by_project', projectId, dbName),
      getByIndex<PlanMeasurement>('ai_measurements', 'by_project', projectId, dbName),
      getByIndex<PlanElement>('ai_elements', 'by_project', projectId, dbName),
      getByIndex<PlanAnnotation>('ai_annotations', 'by_project', projectId, dbName),
      getByIndex<MemorialRecord>('ai_memorials', 'by_project', projectId, dbName),
      getByIndex<{ id: string }>('ai_calculations', 'by_project', projectId, dbName),
      getByIndex<ProjectFinding>('ai_findings', 'by_project', projectId, dbName),
      getByIndex<RevisionComparisonRecord>('ai_revisions', 'by_project', projectId, dbName),
      getByIndex<ChatMessage>('ai_chat_messages', 'by_project', projectId, dbName),
      getByIndex<PreAuditCheckItem>('ai_preaudit_items', 'by_project', projectId, dbName),
    ]);

  await runAtomicBatch(
    [
      'ai_projects',
      'ai_documents',
      'ai_document_blobs',
      'ai_calibrations',
      'ai_measurements',
      'ai_elements',
      'ai_annotations',
      'ai_memorials',
      'ai_calculations',
      'ai_findings',
      'ai_revisions',
      'ai_chat_messages',
      'ai_preaudit_items',
    ],
    (stores) => {
      stores.ai_projects.delete(projectId);
      docs.forEach((r) => stores.ai_documents.delete(r.id));
      blobs.forEach((r) => stores.ai_document_blobs.delete(r.id));
      calibs.forEach((r) => stores.ai_calibrations.delete(r.id));
      meas.forEach((r) => stores.ai_measurements.delete(r.id));
      elems.forEach((r) => stores.ai_elements.delete(r.id));
      anns.forEach((r) => stores.ai_annotations.delete(r.id));
      mems.forEach((r) => stores.ai_memorials.delete(r.id));
      calcs.forEach((r) => stores.ai_calculations.delete(r.id));
      finds.forEach((r) => stores.ai_findings.delete(r.id));
      revs.forEach((r) => stores.ai_revisions.delete(r.id));
      chats.forEach((r) => stores.ai_chat_messages.delete(r.id));
      pres.forEach((r) => stores.ai_preaudit_items.delete(r.id));
    },
    dbName
  );
}

// ---------- FULL PROJECT SNAPSHOT LOADER ----------

export interface LoadedProjectBundle {
  documents: ProjectDocument[];
  calibrations: PageCalibration[];
  measurements: PlanMeasurement[];
  elements: PlanElement[];
  annotations: PlanAnnotation[];
  memorials: MemorialRecord[];
  calculations: import('./types').SavedCalculation[];
  findings: ProjectFinding[];
  revisions: RevisionComparisonRecord[];
  chatMessages: ChatMessage[];
  preAuditItems: PreAuditCheckItem[];
}

export async function loadProjectBundle(
  session: SessionState,
  projectId: string,
  dbName: string = DEFAULT_DB_NAME
): Promise<LoadedProjectBundle> {
  assertPermission(session.user.role, 'building:read', 'carregar dados do projeto SYGMA AI');
  const orgId = session.activeOrganizationId;
  const [
    documents,
    calibrations,
    measurements,
    elements,
    annotations,
    memorials,
    calculations,
    findings,
    revisions,
    chatMessages,
    preAuditItems,
  ] = await Promise.all([
    getByIndex<ProjectDocument>('ai_documents', 'by_project', projectId, dbName),
    getByIndex<PageCalibration>('ai_calibrations', 'by_project', projectId, dbName),
    getByIndex<PlanMeasurement>('ai_measurements', 'by_project', projectId, dbName),
    getByIndex<PlanElement>('ai_elements', 'by_project', projectId, dbName),
    getByIndex<PlanAnnotation>('ai_annotations', 'by_project', projectId, dbName),
    getByIndex<MemorialRecord>('ai_memorials', 'by_project', projectId, dbName),
    getByIndex<import('./types').SavedCalculation>('ai_calculations', 'by_project', projectId, dbName),
    getByIndex<ProjectFinding>('ai_findings', 'by_project', projectId, dbName),
    getByIndex<RevisionComparisonRecord>('ai_revisions', 'by_project', projectId, dbName),
    getByIndex<ChatMessage>('ai_chat_messages', 'by_project', projectId, dbName),
    getByIndex<PreAuditCheckItem>('ai_preaudit_items', 'by_project', projectId, dbName),
  ]);

  return {
    documents: documents.filter((d) => d.organizationId === orgId).sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt)),
    calibrations: calibrations.filter((d) => d.organizationId === orgId),
    measurements: measurements.filter((d) => d.organizationId === orgId),
    elements: elements.filter((d) => d.organizationId === orgId),
    annotations: annotations.filter((d) => d.organizationId === orgId),
    memorials: memorials.filter((d) => d.organizationId === orgId).sort((a, b) => b.extractedAt.localeCompare(a.extractedAt)),
    calculations: calculations.filter((d) => d.organizationId === orgId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    findings: findings.filter((d) => d.organizationId === orgId),
    revisions: revisions.filter((d) => d.organizationId === orgId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    chatMessages: chatMessages.filter((d) => d.organizationId === orgId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    preAuditItems: preAuditItems.filter((d) => d.organizationId === orgId),
  };
}

// ---------- DOCUMENTS & BLOBS ----------

export async function saveProjectDocument(
  session: SessionState,
  doc: ProjectDocument,
  dataUrl: string,
  dbName: string = DEFAULT_DB_NAME
): Promise<void> {
  assertPermission(session.user.role, 'attachment:upload', 'importar documento no projeto');
  if (doc.organizationId !== session.activeOrganizationId) {
    throw new Error('Organização inválida.');
  }
  const blob: ProjectDocumentBlob = {
    id: doc.id,
    organizationId: doc.organizationId,
    projectId: doc.projectId,
    mimeType: doc.mimeType,
    dataUrl,
  };
  await runAtomicBatch(
    ['ai_documents', 'ai_document_blobs'],
    (stores) => {
      stores.ai_documents.put(doc);
      stores.ai_document_blobs.put(blob);
    },
    dbName
  );
}

export async function updateProjectDocumentMeta(
  session: SessionState,
  doc: ProjectDocument,
  dbName: string = DEFAULT_DB_NAME
): Promise<void> {
  assertPermission(session.user.role, 'building:update', 'atualizar metadados do documento');
  if (doc.organizationId !== session.activeOrganizationId) {
    throw new Error('Organização inválida.');
  }
  await putRecord('ai_documents', doc, dbName);
}

export async function getProjectDocumentBlob(
  session: SessionState,
  documentId: string,
  dbName: string = DEFAULT_DB_NAME
): Promise<ProjectDocumentBlob | undefined> {
  assertPermission(session.user.role, 'building:read', 'visualizar arquivo do projeto');
  const blob = await getById<ProjectDocumentBlob>('ai_document_blobs', documentId, dbName);
  if (blob && blob.organizationId !== session.activeOrganizationId) {
    return undefined;
  }
  return blob;
}

export async function removeProjectDocument(
  session: SessionState,
  documentId: string,
  dbName: string = DEFAULT_DB_NAME
): Promise<void> {
  assertPermission(session.user.role, 'attachment:delete', 'remover documento do projeto');
  const doc = await getById<ProjectDocument>('ai_documents', documentId, dbName);
  if (!doc || doc.organizationId !== session.activeOrganizationId) return;
  const [calibs, meas, elems, anns] = await Promise.all([
    getByIndex<PageCalibration>('ai_calibrations', 'by_doc', documentId, dbName),
    getByIndex<PlanMeasurement>('ai_measurements', 'by_doc', documentId, dbName),
    getByIndex<PlanElement>('ai_elements', 'by_doc', documentId, dbName),
    getByIndex<PlanAnnotation>('ai_annotations', 'by_doc', documentId, dbName),
  ]);
  await runAtomicBatch(
    ['ai_documents', 'ai_document_blobs', 'ai_calibrations', 'ai_measurements', 'ai_elements', 'ai_annotations'],
    (stores) => {
      stores.ai_documents.delete(documentId);
      stores.ai_document_blobs.delete(documentId);
      calibs.forEach((r) => stores.ai_calibrations.delete(r.id));
      meas.forEach((r) => stores.ai_measurements.delete(r.id));
      elems.forEach((r) => stores.ai_elements.delete(r.id));
      anns.forEach((r) => stores.ai_annotations.delete(r.id));
    },
    dbName
  );
}

// ---------- SIMPLE ENTITY CRUD HELPERS ----------

export async function saveCalibration(session: SessionState, item: PageCalibration, dbName: string = DEFAULT_DB_NAME) {
  assertPermission(session.user.role, 'building:update', 'calibrar escala da planta');
  await putRecord('ai_calibrations', item, dbName);
}

export async function removeCalibration(session: SessionState, id: string, dbName: string = DEFAULT_DB_NAME) {
  assertPermission(session.user.role, 'building:update', 'remover calibração');
  await deleteRecord('ai_calibrations', id, dbName);
}

export async function saveMeasurement(session: SessionState, item: PlanMeasurement, dbName: string = DEFAULT_DB_NAME) {
  assertPermission(session.user.role, 'building:update', 'salvar medição');
  await putRecord('ai_measurements', item, dbName);
}

export async function removeMeasurement(session: SessionState, id: string, dbName: string = DEFAULT_DB_NAME) {
  assertPermission(session.user.role, 'building:update', 'remover medição');
  await deleteRecord('ai_measurements', id, dbName);
}

export async function saveElementsBatch(session: SessionState, items: PlanElement[], dbName: string = DEFAULT_DB_NAME) {
  assertPermission(session.user.role, 'building:update', 'salvar elementos gráficos');
  await runAtomicBatch(
    ['ai_elements'],
    (stores) => {
      for (const it of items) stores.ai_elements.put(it);
    },
    dbName
  );
}

export async function removeElement(session: SessionState, id: string, dbName: string = DEFAULT_DB_NAME) {
  assertPermission(session.user.role, 'building:update', 'remover elemento gráfico');
  await deleteRecord('ai_elements', id, dbName);
}

export async function saveAnnotation(session: SessionState, item: PlanAnnotation, dbName: string = DEFAULT_DB_NAME) {
  assertPermission(session.user.role, 'building:update', 'salvar anotação na planta');
  await putRecord('ai_annotations', item, dbName);
}

export async function removeAnnotation(session: SessionState, id: string, dbName: string = DEFAULT_DB_NAME) {
  assertPermission(session.user.role, 'building:update', 'remover anotação');
  await deleteRecord('ai_annotations', id, dbName);
}

export async function saveMemorial(session: SessionState, item: MemorialRecord, dbName: string = DEFAULT_DB_NAME) {
  assertPermission(session.user.role, 'building:update', 'salvar ficha técnica do memorial');
  await putRecord('ai_memorials', item, dbName);
}

export async function removeMemorial(session: SessionState, id: string, dbName: string = DEFAULT_DB_NAME) {
  assertPermission(session.user.role, 'building:update', 'remover memorial analisado');
  await deleteRecord('ai_memorials', id, dbName);
}

export async function saveCalculationRecord(
  session: SessionState,
  item: import('./types').SavedCalculation,
  dbName: string = DEFAULT_DB_NAME
) {
  assertPermission(session.user.role, 'building:update', 'salvar memória de cálculo');
  await putRecord('ai_calculations', item, dbName);
}

export async function removeCalculationRecord(session: SessionState, id: string, dbName: string = DEFAULT_DB_NAME) {
  assertPermission(session.user.role, 'building:update', 'remover memória de cálculo');
  await deleteRecord('ai_calculations', id, dbName);
}

export async function saveFindingsBatch(session: SessionState, items: ProjectFinding[], dbName: string = DEFAULT_DB_NAME) {
  assertPermission(session.user.role, 'building:update', 'registrar ocorrências de auditoria');
  await runAtomicBatch(
    ['ai_findings'],
    (stores) => {
      for (const it of items) stores.ai_findings.put(it);
    },
    dbName
  );
}

export async function saveFinding(session: SessionState, item: ProjectFinding, dbName: string = DEFAULT_DB_NAME) {
  assertPermission(session.user.role, 'building:update', 'atualizar ocorrência');
  await putRecord('ai_findings', { ...item, updatedAt: nowIso() }, dbName);
}

export async function removeFinding(session: SessionState, id: string, dbName: string = DEFAULT_DB_NAME) {
  assertPermission(session.user.role, 'building:delete', 'remover ocorrência');
  await deleteRecord('ai_findings', id, dbName);
}

export async function saveRevisionComparison(
  session: SessionState,
  item: RevisionComparisonRecord,
  dbName: string = DEFAULT_DB_NAME
) {
  assertPermission(session.user.role, 'building:update', 'salvar comparação de revisões');
  await putRecord('ai_revisions', item, dbName);
}

export async function saveChatMessage(session: SessionState, item: ChatMessage, dbName: string = DEFAULT_DB_NAME) {
  assertPermission(session.user.role, 'building:read', 'registrar mensagem no assistente');
  await putRecord('ai_chat_messages', item, dbName);
}

export async function clearProjectChat(session: SessionState, projectId: string, dbName: string = DEFAULT_DB_NAME) {
  const msgs = await getByIndex<ChatMessage>('ai_chat_messages', 'by_project', projectId, dbName);
  const owned = msgs.filter((m) => m.organizationId === session.activeOrganizationId);
  await runAtomicBatch(
    ['ai_chat_messages'],
    (stores) => {
      owned.forEach((m) => stores.ai_chat_messages.delete(m.id));
    },
    dbName
  );
}

// ---------- NORMS CATALOG ----------

export async function ensureOrgNormCatalog(
  session: SessionState,
  stateUf: string,
  dbName: string = DEFAULT_DB_NAME
): Promise<NormRecord[]> {
  const existing = await getByIndex<NormRecord>('ai_norms', 'by_org', session.activeOrganizationId, dbName);
  const needsBase = existing.length === 0;
  const hasState = existing.some((n) => n.jurisdiction.toUpperCase() === stateUf.toUpperCase());

  if (!needsBase && hasState) {
    return existing;
  }

  const seeded = buildInitialNormRecords(session.activeOrganizationId, stateUf);
  const toInsert = needsBase ? seeded : seeded.filter((n) => n.jurisdiction.toUpperCase() === stateUf.toUpperCase());

  if (toInsert.length > 0) {
    await runAtomicBatch(
      ['ai_norms'],
      (stores) => {
        for (const n of toInsert) stores.ai_norms.put(n);
      },
      dbName
    );
  }
  return [...toInsert, ...existing];
}

export async function listOrgNorms(session: SessionState, dbName: string = DEFAULT_DB_NAME): Promise<NormRecord[]> {
  return getByIndex<NormRecord>('ai_norms', 'by_org', session.activeOrganizationId, dbName);
}

export async function saveNormRecord(session: SessionState, item: NormRecord, dbName: string = DEFAULT_DB_NAME) {
  assertPermission(session.user.role, 'building:update', 'salvar norma no catálogo');
  await putRecord('ai_norms', { ...item, updatedAt: nowIso() }, dbName);
}

export async function removeNormRecord(session: SessionState, id: string, dbName: string = DEFAULT_DB_NAME) {
  assertPermission(session.user.role, 'building:delete', 'remover norma do catálogo');
  await deleteRecord('ai_norms', id, dbName);
}

// ---------- PRE-AUDIT CHECKLIST (CBM PROTOCOL) ----------

export async function seedPreAuditChecklist(
  session: SessionState,
  project: AnalyzerProject,
  dbName: string = DEFAULT_DB_NAME
): Promise<PreAuditCheckItem[]> {
  const state = getStateJurisdiction(project.stateUf);
  const ts = nowIso();
  const templates: Array<{ group: string; requirement: string; normRef: string; autoHint: string }> = [
    {
      group: '1. Documentação Administrativa & ART/RRT',
      requirement: `Formulário / requerimento oficial e enquadramento de processo conforme ${state.agency} (${state.typicalLicenseTerms}).`,
      normRef: `${state.agency} — ${state.normPrefix} Procedimentos Administrativos (confirmar edição)`,
      autoHint: 'Verificar portais oficiais do CBM estadual.',
    },
    {
      group: '1. Documentação Administrativa & ART/RRT',
      requirement: 'ART (CREA) ou RRT (CAU) de projeto de segurança contra incêndio emitida e vinculada ao responsável técnico.',
      normRef: `Legislação profissional CREA/CAU + ${state.agency}`,
      autoHint: project.creaReg ? `RT informado: ${project.technicalResponsible} (${project.creaReg}).` : 'Registro profissional (CREA/CAU) não preenchido no projeto.',
    },
    {
      group: '2. Plantas, Carimbo & Escalas',
      requirement: 'Planta de situação/implantação e plantas baixas de todos os pavimentos com carimbo, legenda padronizada e revisão coerente.',
      normRef: `${state.agency} — ${state.normPrefix} de apresentação gráfica (confirmar)`,
      autoHint: 'Conferir na Central de Documentos se todos os pavimentos estão importados.',
    },
    {
      group: '2. Plantas, Carimbo & Escalas',
      requirement: 'Escalas das plantas conferidas e calibradas por cota real conhecida (sem distorção de impressão/digitalização).',
      normRef: 'Boas práticas CAD / verificação métrica SYGMA AI',
      autoHint: 'Calibrar 2 pontos em todas as páginas antes de validar medições.',
    },
    {
      group: '3. Memoriais & Cálculos',
      requirement: 'Memorial descritivo completo coerente com as plantas (ocupação, área, altura, pavimentos, população e quantitativos).',
      normRef: `${state.agency} — ${state.normPrefix} aplicáveis`,
      autoHint: 'Conferir Matriz de Divergências na aba Memoriais.',
    },
    {
      group: '3. Memoriais & Cálculos',
      requirement: 'Memória de cálculo de saídas de emergência (população, UP, larguras e percursos) compatível com o desenho.',
      normRef: `ABNT NBR 9077 + ${state.normPrefix} (${state.uf})`,
      autoHint: 'Validar na aba Cálculos Determinísticos.',
    },
    {
      group: '3. Memoriais & Cálculos',
      requirement: 'Memória de cálculo hidráulico de hidrantes/mangotinhos e/ou sprinklers, curva da bomba e Reserva Técnica (RTI).',
      normRef: `ABNT NBR 13714 / 10897 + ${state.normPrefix} (${state.uf})`,
      autoHint: 'Verificar coerência entre RTI do memorial e volume calculado.',
    },
    {
      group: '4. Sistemas de Proteção & Símbolos',
      requirement: 'Identificação e validação humana dos equipamentos em planta (extintores, hidrantes, SDAI, iluminação, sinalização, PCF).',
      normRef: 'ABNT NBR 12693 / 13434 / 17240 / 10898 / 11742 (confirmar edições)',
      autoHint: 'Revisar elementos detectados pela IA com status PENDENTE.',
    },
    {
      group: '4. Sistemas de Proteção & Símbolos',
      requirement: 'Verificação de jurisdição normativa: nenhuma referência indevida a norma de outro estado brasileiro.',
      normRef: `Exclusividade normativa estadual (${state.uf} — ${state.agency})`,
      autoHint: 'Validado automaticamente pela análise cruzada de normas.',
    },
    {
      group: '5. Fechamento de Auditoria',
      requirement: 'Todas as ocorrências CRÍTICAS e ALTAS tratadas, corrigidas ou justificadas tecnicamente pelo projetista.',
      normRef: 'Controle de qualidade interno pré-protocolo',
      autoHint: 'Revisar Matriz de Não Conformidades e manifestações.',
    },
    {
      group: '5. Fechamento de Auditoria',
      requirement: 'Instalações especiais avaliadas (GLP, cozinha industrial, FV, carregador VE, BESS, data center, garagem), quando existentes.',
      normRef: `${state.agency} — ${state.normPrefix} específicas (confirmar edição)`,
      autoHint:
        project.specialInstallations.length > 0
          ? `Marcadas: ${project.specialInstallations.join(', ')}.`
          : 'Nenhuma instalação especial marcada no cadastro do empreendimento.',
    },
  ];

  const items: PreAuditCheckItem[] = templates.map((t) => ({
    id: generateUuid(),
    organizationId: session.activeOrganizationId,
    projectId: project.id,
    stateUf: project.stateUf,
    group: t.group,
    requirement: t.requirement,
    normRef: t.normRef,
    autoHint: t.autoHint,
    status: 'CONFIRMAR_CBM',
    notes: '',
    updatedAt: ts,
  }));

  await runAtomicBatch(
    ['ai_preaudit_items'],
    (stores) => {
      items.forEach((it) => stores.ai_preaudit_items.put(it));
    },
    dbName
  );
  return items;
}

export async function savePreAuditItem(session: SessionState, item: PreAuditCheckItem, dbName: string = DEFAULT_DB_NAME) {
  assertPermission(session.user.role, 'building:update', 'atualizar checklist pré-auditoria');
  await putRecord('ai_preaudit_items', { ...item, updatedAt: nowIso() }, dbName);
}

// ---------- DETERMINISTIC MEMORIAL PARSER (OFFLINE) ----------

function extractFirstNumber(text: string, regexes: RegExp[]): number | null {
  for (const rx of regexes) {
    const m = text.match(rx);
    if (m?.[1]) {
      const cleaned = m[1].replace(/\.(?=\d{3}\b)/g, '').replace(',', '.');
      const num = Number(cleaned);
      if (Number.isFinite(num) && num > 0) return num;
    }
  }
  return null;
}

export function parseMemorialDeterministically(params: {
  organizationId: string;
  projectId: string;
  documentId: string;
  documentName: string;
  revision: string;
  text: string;
}): MemorialRecord {
  const txt = params.text;
  const builtAreaM2 = extractFirstNumber(txt, [
    /[áa]rea\s*(?:total\s*)?constru[íi]da\s*[:=\-]?\s*([\d.,]+)\s*m/i,
    /[áa]rea\s*total\s*[:=\-]?\s*([\d.,]+)\s*m[²2]/i,
  ]);
  const heightM = extractFirstNumber(txt, [
    /altura\s*(?:da\s*edifica[çc][ãa]o|descendente|total)?\s*[:=\-]?\s*([\d.,]+)\s*m\b/i,
  ]);
  const floorsCount = extractFirstNumber(txt, [
    /(?:n[úu]mero\s*de\s*)?pavimentos?\s*[:=\-]?\s*(\d{1,3})\b/i,
    /\b(\d{1,2})\s*pavimentos?\b/i,
  ]);
  const estimatedPopulation = extractFirstNumber(txt, [
    /popula[çc][ãa]o\s*(?:prevista|total|m[áa]xima|estimada)?\s*[:=\-]?\s*([\d.]+)\s*(?:pessoas|ocupantes)?/i,
  ]);

  let fireReserveLiters = extractFirstNumber(txt, [
    /(?:reserva\s*t[ée]cnica(?:\s*de\s*inc[êe]ndio)?|RTI)\s*[:=\-]?\s*([\d.,]+)\s*(?:litros|L\b)/i,
  ]);
  if (!fireReserveLiters) {
    const rtiM3 = extractFirstNumber(txt, [
      /(?:reserva\s*t[ée]cnica(?:\s*de\s*inc[êe]ndio)?|RTI)\s*[:=\-]?\s*([\d.,]+)\s*m[³3]/i,
    ]);
    if (rtiM3) fireReserveLiters = Math.round(rtiM3 * 1000);
  }

  const equipPatterns: Array<{ category: ElementCategory; label: string; regex: RegExp }> = [
    { category: 'HIDRANTE', label: 'Hidrantes', regex: /\b(\d{1,4})\s*(?:un(?:idades?)?\s*(?:de\s*)?)?hidrantes?\b/i },
    { category: 'MANGOTINHO', label: 'Mangotinhos', regex: /\b(\d{1,4})\s*(?:un(?:idades?)?\s*(?:de\s*)?)?mangotinhos?\b/i },
    { category: 'EXTINTOR', label: 'Extintores', regex: /\b(\d{1,4})\s*(?:un(?:idades?)?\s*(?:de\s*)?)?extintores?\b/i },
    { category: 'SPRINKLER', label: 'Sprinklers / Chuveiros', regex: /\b(\d{1,5})\s*(?:bicos?\s*(?:de\s*)?)?(?:sprinklers?|chuveiros?\s*autom[áa]ticos?)\b/i },
    { category: 'SAIDA_EMERGENCIA', label: 'Saídas de Emergência', regex: /\b(\d{1,3})\s*sa[íi]das?\s*(?:de\s*emerg[êe]ncia)?\b/i },
    { category: 'DETECTOR_FUMACA', label: 'Detectores de Fumaça', regex: /\b(\d{1,4})\s*detectores?\s*(?:[óo]pticos?\s*)?(?:de\s*fuma[çc]a)?\b/i },
    { category: 'ACIONADOR_MANUAL', label: 'Acionadores Manuais', regex: /\b(\d{1,4})\s*acionadores?\s*manuais?\b/i },
    { category: 'LUMINARIA_EMERGENCIA', label: 'Luminárias de Emergência', regex: /\b(\d{1,4})\s*lumin[áa]rias?\s*(?:de\s*emerg[êe]ncia)?\b/i },
    { category: 'PORTA', label: 'Portas Corta-Fogo (PCF)', regex: /\b(\d{1,3})\s*(?:portas?\s*corta[-\s]?fogo|PCF)\b/i },
    { category: 'BOMBA_INCENDIO', label: 'Bombas de Incêndio', regex: /\b(\d{1,2})\s*bombas?\s*(?:de\s*inc[êe]ndio|principa(?:l|is))\b/i },
  ];

  const declaredEquipment: DeclaredEquipmentItem[] = [];
  for (const ep of equipPatterns) {
    const m = txt.match(ep.regex);
    if (m?.[1]) {
      const q = Number(m[1]);
      if (Number.isInteger(q) && q > 0) {
        declaredEquipment.push({
          category: ep.category,
          label: ep.label,
          quantity: q,
          specification: m[0],
          floorOrArea: 'Geral (conferir no texto)',
        });
      }
    }
  }

  const systemChecks: Array<[string, RegExp]> = [
    ['Saídas de emergência', /sa[íi]das?\s*de\s*emerg[êe]ncia/i],
    ['Extintores de incêndio', /extintor(?:es)?/i],
    ['Hidrantes e mangotinhos', /hidrantes?|mangotinhos?/i],
    ['Sprinklers (chuveiros automáticos)', /sprinklers?|chuveiros?\s*autom[áa]ticos?/i],
    ['Detecção e alarme (SDAI)', /detec[çc][ãa]o|alarme\s*de\s*inc[êe]ndio|SDAI/i],
    ['Iluminação de emergência', /ilumina[çc][ãa]o\s*de\s*emerg[êe]ncia/i],
    ['Sinalização de emergência', /sinaliza[çc][ãa]o/i],
    ['Compartimentação / PCF', /compartimenta[çc][ãa]o|porta\s*corta[-\s]?fogo|TRRF/i],
    ['Controle de fumaça / Pressurização', /controle\s*de\s*fuma[çc]a|pressuriza[çc][ãa]o/i],
    ['Central de GLP', /\bGLP\b|g[áa]s\s*liquefeito/i],
  ];
  const plannedSystems = systemChecks.filter(([, rx]) => rx.test(txt)).map(([name]) => name);

  // Extract cited norms (NBR, IT, NT, NPT, IN, RT, Decretos)
  const normMatches = new Set<string>();
  const normRx = /\b(?:ABNT\s+)?(?:NBR\s*\d{4,5}(?:-\d)?|IT[-\s]?\d{1,3}(?:[/\-]\d{2,4})?(?:\s*(?:CBPMESP|CBMMG|CBMBA|SP|MG))?|NT[-\s]?\d{1,3}(?:-\d{1,2})?(?:\s*(?:CBMERJ|CBMGO|CBMDF|RJ))?|NPT[-\s]?\d{1,3}|NTCB[-\s]?\d{1,3}|Decreto\s*(?:Estadual\s*)?n?[º°]?\s*[\d.]+(?:\/\d{2,4})?)\b/gi;
  for (const m of txt.matchAll(normRx)) {
    normMatches.add(m[0].replace(/\s+/g, ' ').trim());
  }

  const missingInfo: string[] = [];
  if (!builtAreaM2) missingInfo.push('Área construída total não identificada automaticamente.');
  if (!heightM) missingInfo.push('Altura da edificação não identificada automaticamente.');
  if (!floorsCount) missingInfo.push('Número de pavimentos não identificado automaticamente.');
  if (!estimatedPopulation) missingInfo.push('População prevista não identificada automaticamente.');
  if (!fireReserveLiters && /hidrantes?|sprinklers?/i.test(txt)) {
    missingInfo.push('Reserva Técnica de Incêndio (RTI) não identificada numericamente.');
  }

  const occMatch = txt.match(/ocupa[çc][ãa]o\s*(?:e\s*uso)?\s*[:=\-]?\s*([^\n.;]{3,90})/i);
  const riskMatch = txt.match(/(?:classifica[çc][ãa]o\s*de\s*)?risco\s*[:=\-]?\s*([^\n.;]{3,70})/i);

  return {
    id: generateUuid(),
    organizationId: params.organizationId,
    projectId: params.projectId,
    documentId: params.documentId,
    documentName: params.documentName,
    revision: params.revision,
    extractionMode: 'DETERMINISTIC_REGEX',
    modelName: 'parser-local-offline',
    summary: `Extração estrutural local concluída a partir de ${txt.length.toLocaleString('pt-BR')} caracteres. Para interpretação semântica avançada de premissas e tabelas complexas, utilize "Interpretar com IA (Gemini)".`,
    buildingCharacteristics: occMatch ? occMatch[1].trim() : 'Verificar no documento original.',
    occupancyAndUse: occMatch ? occMatch[1].trim() : '',
    builtAreaM2,
    heightM,
    floorsCount: floorsCount ? Math.round(floorsCount) : null,
    estimatedPopulation: estimatedPopulation ? Math.round(estimatedPopulation) : null,
    constructiveFeatures: '',
    riskClassification: riskMatch ? riskMatch[1].trim() : '',
    fireReserveLiters,
    plannedSystems,
    sizingCriteria: [],
    specifiedMaterials: [],
    declaredEquipment,
    citedNorms: Array.from(normMatches).map((code) => ({
      code,
      title: 'Confirmar título e vigência',
      jurisdictionHint: code.toUpperCase().includes('NBR') ? 'BR' : 'Confirmar UF',
    })),
    calculationParams: [],
    premises: [],
    missingInfo,
    limitations:
      'Extração por padrões textuais (offline). Quantitativos, especificações e tabelas em formato tabular devem ser confirmados pelo engenheiro ou enriquecidos pela IA online.',
    extractedAt: nowIso(),
  };
}

// ---------- DETERMINISTIC MEMORIAL × PLANS DIVERGENCE MATRIX ----------

export function computeDivergenceMatrix(
  project: AnalyzerProject,
  documents: ProjectDocument[],
  memorials: MemorialRecord[],
  elements: PlanElement[],
  calculations: import('./types').SavedCalculation[]
): DivergenceRow[] {
  const rows: DivergenceRow[] = [];
  const activeElements = elements.filter((e) => e.validationStatus !== 'REJEITADO');
  const countByCat = new Map<string, number>();
  for (const el of activeElements) {
    countByCat.set(el.category, (countByCat.get(el.category) ?? 0) + 1);
  }
  const planDocs = documents.filter((d) => d.docKind === 'PLANTA');
  const uniqueFloors = new Set(
    planDocs
      .map((d) => d.floorLabel.trim().toLowerCase())
      .filter((f) => f && f !== 'geral' && f !== 'situação' && f !== 'implantação')
  );

  for (const mem of memorials) {
    // 1. Area comparison vs project card
    if (mem.builtAreaM2 && project.builtAreaM2 > 0) {
      const diffPct = Math.abs(mem.builtAreaM2 - project.builtAreaM2) / project.builtAreaM2;
      if (diffPct > 0.03) {
        rows.push({
          id: `area-${mem.id}`,
          category: 'Parâmetros Gerais',
          topic: 'Área construída',
          memorialValue: `${mem.builtAreaM2.toLocaleString('pt-BR')} m²`,
          plansOrSystemValue: `${project.builtAreaM2.toLocaleString('pt-BR')} m² (cadastro)`,
          location: 'Geral',
          sourceDoc: mem.documentName,
          evidence: `Diferença de ${(diffPct * 100).toFixed(1)}% entre o memorial e o cadastro do empreendimento.`,
          severity: diffPct > 0.1 ? 'ALTA' : 'MEDIA',
          verificationStatus: 'COMPROVADO',
          recommendation: 'Compatibilizar quadro de áreas entre planta de implantação, arquitetura, memorial descritivo e formulário do CBM.',
        });
      }
    }

    // 2. Floors count vs imported floor plans
    if (mem.floorsCount && planDocs.length > 0 && uniqueFloors.size > 0 && mem.floorsCount !== uniqueFloors.size) {
      rows.push({
        id: `floors-${mem.id}`,
        category: 'Documentação',
        topic: 'Quantidade de pavimentos × plantas importadas',
        memorialValue: `${mem.floorsCount} pavimento(s)`,
        plansOrSystemValue: `${uniqueFloors.size} pavimento(s) com planta (${Array.from(uniqueFloors).join(', ')})`,
        location: 'Central de Documentos',
        sourceDoc: mem.documentName,
        evidence: 'Quantidade de pavimentos declarada no memorial difere dos pavimentos identificados nas plantas importadas.',
        severity: mem.floorsCount > uniqueFloors.size ? 'ALTA' : 'MEDIA',
        verificationStatus: 'DOCUMENTACAO_INSUFICIENTE',
        recommendation: 'Importar as plantas de todos os pavimentos (incluindo subsolos, mezaninos e cobertura) ou corrigir a classificação de pavimento.',
      });
    }

    // 3. Equipment counts vs detected/marked symbols on plans
    for (const eq of mem.declaredEquipment) {
      const normCat = eq.category.toUpperCase();
      const foundOnPlans = countByCat.get(normCat) ?? 0;
      if (eq.quantity !== foundOnPlans) {
        const hasAnyElements = activeElements.length > 0;
        const severity =
          foundOnPlans === 0 && !hasAnyElements
            ? 'MEDIA'
            : normCat === 'HIDRANTE' || normCat === 'SAIDA_EMERGENCIA' || normCat === 'SPRINKLER'
            ? 'ALTA'
            : 'MEDIA';
        rows.push({
          id: `eq-${mem.id}-${normCat}-${eq.label}`,
          category: 'Quantitativo',
          topic: `${eq.label} (${normCat})`,
          memorialValue: `${eq.quantity} un.`,
          plansOrSystemValue: `${foundOnPlans} símbolo(s) em planta`,
          location: eq.floorOrArea || 'Geral',
          sourceDoc: mem.documentName,
          evidence: hasAnyElements
            ? `Memorial declara ${eq.quantity} ${eq.label.toLowerCase()}, porém há ${foundOnPlans} símbolo(s) identificado(s)/validado(s) nas plantas.`
            : `Memorial declara ${eq.quantity} ${eq.label.toLowerCase()}, porém nenhum símbolo foi identificado/marcado nas plantas ainda.`,
          severity,
          verificationStatus: hasAnyElements ? 'REQUER_VALIDACAO_PROFISSIONAL' : 'DOCUMENTACAO_INSUFICIENTE',
          recommendation: hasAnyElements
            ? 'Conferir em todas as pranchas se há símbolos faltantes, não detectados pela visão IA ou divergência real de quantitativo.'
            : 'Executar "Detectar Elementos (IA)" ou marcar manualmente os símbolos nas plantas e validar os resultados.',
        });
      }
    }

    // 4. Sprinklers/Detectors declared in plannedSystems with zero symbols
    if (
      mem.plannedSystems.some((s) => /sprinkler/i.test(s)) &&
      (countByCat.get('SPRINKLER') ?? 0) === 0 &&
      activeElements.length > 0
    ) {
      rows.push({
        id: `sys-spk-${mem.id}`,
        category: 'Sistemas Previstos',
        topic: 'Sprinklers previstos sem símbolos em planta',
        memorialValue: 'Sistema previsto no memorial',
        plansOrSystemValue: '0 símbolos de sprinkler identificados',
        location: 'Plantas do projeto',
        sourceDoc: mem.documentName,
        evidence: 'O memorial menciona chuveiros automáticos (sprinklers), mas não há símbolos identificados nas plantas analisadas.',
        severity: 'ALTA',
        verificationStatus: 'REQUER_VALIDACAO_PROFISSIONAL',
        recommendation: 'Importar a prancha específica de sprinklers ou confirmar a cobertura na planta de prevenção.',
      });
    }

    // 5. RTI vs hydraulic calculation records
    if (mem.fireReserveLiters && mem.fireReserveLiters > 0) {
      const rtiCalcs = calculations.filter((c) => c.kind === 'HIDRANTES_RTI' || c.kind === 'SPRINKLERS');
      for (const rc of rtiCalcs) {
        const resRow = rc.results.find((r) => /RTI mínima calculada|Reserva técnica estimada/i.test(r.label));
        if (resRow) {
          const calcLiters = Number(resRow.value.replace(/\./g, '').replace(',', '.'));
          if (Number.isFinite(calcLiters) && calcLiters > mem.fireReserveLiters) {
            rows.push({
              id: `rti-${mem.id}-${rc.id}`,
              category: 'Hidráulica / RTI',
              topic: 'Reserva Técnica de Incêndio (RTI) inferior ao cálculo',
              memorialValue: `${mem.fireReserveLiters.toLocaleString('pt-BR')} L`,
              plansOrSystemValue: `${Math.ceil(calcLiters).toLocaleString('pt-BR')} L (${rc.title})`,
              location: 'Reservatório / Cálculo',
              sourceDoc: mem.documentName,
              evidence: `Déficit de ${Math.ceil(calcLiters - mem.fireReserveLiters).toLocaleString('pt-BR')} L frente à memória de cálculo salva.`,
              severity: 'CRITICA',
              verificationStatus: 'COMPROVADO',
              recommendation: 'Redimensionar o reservatório de incêndio ou revisar vazão/autonomia no memorial e nas plantas.',
            });
          }
        }
      }
    }

    // 6. State jurisdiction mismatch in cited norms!
    for (const norm of mem.citedNorms) {
      const mismatch = detectWrongStateNormReference(norm.code, project.stateUf);
      if (mismatch) {
        const projState = getStateJurisdiction(project.stateUf);
        rows.push({
          id: `uf-${mem.id}-${norm.code}`,
          category: 'Jurisdição Normativa',
          topic: `Norma de outra UF citada (${mismatch.mismatchedUf} ≠ ${project.stateUf})`,
          memorialValue: norm.code,
          plansOrSystemValue: `Empreendimento em ${project.stateUf} (${projState.agency})`,
          location: 'Referências normativas',
          sourceDoc: mem.documentName,
          evidence: `Referência "${norm.code}" aparenta pertencer ao estado de ${mismatch.mismatchedUf} (${mismatch.agency}), diferente da UF do projeto (${project.stateUf}).`,
          severity: 'CRITICA',
          verificationStatus: 'COMPROVADO',
          recommendation: `Substituir pela regulamentação oficial vigente do ${projState.agency} (${projState.normPrefix}) aplicável a ${project.stateUf}.`,
        });
      }
    }
  }

  return rows;
}

// ---------- DETERMINISTIC OFFLINE AUDIT FINDINGS GENERATOR ----------

export function buildDeterministicFindings(
  project: AnalyzerProject,
  bundle: LoadedProjectBundle,
  existingFindings: ProjectFinding[]
): ProjectFinding[] {
  const ts = nowIso();
  const state = getStateJurisdiction(project.stateUf);
  const added: ProjectFinding[] = [];
  const allCurrent = [...existingFindings];

  const pushUnique = (
    dedupeKey: string,
    payload: Omit<
      ProjectFinding,
      | 'id'
      | 'organizationId'
      | 'projectId'
      | 'code'
      | 'revision'
      | 'status'
      | 'designerResponse'
      | 'responsible'
      | 'createdAt'
      | 'updatedAt'
    >
  ) => {
    const exists = allCurrent.some(
      (f) => f.source === 'DETERMINISTIC_ENGINE' && f.criterion === dedupeKey && f.status !== 'RESOLVIDA'
    );
    if (exists) return;
    const item: ProjectFinding = {
      ...payload,
      id: generateUuid(),
      organizationId: project.organizationId,
      projectId: project.id,
      code: nextFindingCode(allCurrent),
      revision: project.activeRevision,
      status: 'ABERTA',
      designerResponse: '',
      responsible: project.technicalResponsible || '',
      createdAt: ts,
      updatedAt: ts,
    };
    added.push(item);
    allCurrent.push(item);
  };

  const planDocs = bundle.documents.filter((d) => d.docKind === 'PLANTA');
  const memorialDocs = bundle.documents.filter((d) => d.docKind === 'MEMORIAL' || d.docKind === 'CALCULO');

  // 1. Missing memorial
  if (memorialDocs.length === 0) {
    pushUnique('DET-MISSING-MEMORIAL', {
      discipline: 'GERAL_DOCUMENTAL',
      floorLabel: 'Geral',
      documentId: null,
      documentName: 'Central de Documentos',
      pageNumber: null,
      coord: null,
      element: 'Memorial Descritivo / Cálculo',
      description: 'Nenhum memorial descritivo ou de cálculo foi importado no projeto.',
      evidence: `Foram encontrados ${bundle.documents.length} documento(s), sendo 0 do tipo Memorial/Cálculo.`,
      normReference: `${state.agency} (${state.uf}) — ${state.normPrefix} de apresentação de projeto`,
      criterion: 'DET-MISSING-MEMORIAL',
      severity: 'ALTA',
      verificationStatus: 'DOCUMENTACAO_INSUFICIENTE',
      epistemicType: 'FATO_DOCUMENTAL',
      consequence: 'Impossibilidade de confrontar quantitativos, ocupação, carga de incêndio e critérios de dimensionamento com as plantas.',
      recommendation: 'Importar o Memorial Descritivo (PDF/DOCX/TXT) e o Memorial de Cálculo na Central de Documentos.',
      priority: 'ALTA',
      source: 'DETERMINISTIC_ENGINE',
    });
  }

  // 2. Uncalibrated plan pages
  for (const doc of planDocs) {
    const hasCalib = bundle.calibrations.some((c) => c.documentId === doc.id);
    if (!hasCalib) {
      pushUnique(`DET-UNCALIB-${doc.id}`, {
        discipline: 'GERAL_DOCUMENTAL',
        floorLabel: doc.floorLabel,
        documentId: doc.id,
        documentName: doc.fileName,
        pageNumber: 1,
        coord: { x: 0.5, y: 0.5 },
        element: 'Calibração de escala',
        description: `A planta "${doc.fileName}" ainda não possui calibração por dimensão conhecida.`,
        evidence:
          doc.detectedScales.length > 0
            ? `Escala nominal citada no texto (${doc.detectedScales.join(', ')}) serve apenas como referência, não garantindo precisão métrica.`
            : 'Nenhuma calibração de 2 pontos registrada para este documento.',
        normReference: 'Critério técnico de metrologia gráfica SYGMA AI',
        criterion: `DET-UNCALIB-${doc.id}`,
        severity: 'MEDIA',
        verificationStatus: 'NAO_VERIFICAVEL',
        epistemicType: 'FATO_DOCUMENTAL',
        consequence: 'Medições de portas, corredores, percursos de fuga e áreas permanecem bloqueadas como não válidas.',
        recommendation: 'Abrir a planta no visualizador CAD, ativar "Calibrar Escala" e selecionar 2 pontos de uma cota conhecida.',
        priority: 'ALTA',
        source: 'DETERMINISTIC_ENGINE',
      });
    }

    // 3. Duplicate files detected via SHA-256
    if (doc.duplicateOfDocId) {
      const orig = bundle.documents.find((d) => d.id === doc.duplicateOfDocId);
      pushUnique(`DET-DUP-${doc.id}`, {
        discipline: 'GERAL_DOCUMENTAL',
        floorLabel: doc.floorLabel,
        documentId: doc.id,
        documentName: doc.fileName,
        pageNumber: 1,
        coord: null,
        element: 'Arquivo duplicado (SHA-256)',
        description: `Arquivo "${doc.fileName}" possui conteúdo idêntico a "${orig?.fileName ?? 'outro arquivo'}".`,
        evidence: `Hash SHA-256 coincidente: ${doc.sha256.slice(0, 16)}...`,
        normReference: 'Controle documental e gestão de revisões',
        criterion: `DET-DUP-${doc.id}`,
        severity: 'BAIXA',
        verificationStatus: 'COMPROVADO',
        epistemicType: 'FATO_DOCUMENTAL',
        consequence: 'Risco de contagem dupla de equipamentos ou confusão entre revisões.',
        recommendation: 'Remover o arquivo duplicado ou confirmar se a nova revisão foi exportada corretamente.',
        priority: 'BAIXA',
        source: 'DETERMINISTIC_ENGINE',
      });
    }

    // 4. Scanned / low-resolution pages without OCR
    const scannedPending = doc.pagesMeta.filter((p) => p.isLikelyScanned && !p.ocrApplied);
    if (scannedPending.length > 0) {
      pushUnique(`DET-OCR-${doc.id}`, {
        discipline: 'GERAL_DOCUMENTAL',
        floorLabel: doc.floorLabel,
        documentId: doc.id,
        documentName: doc.fileName,
        pageNumber: scannedPending[0].pageNumber,
        coord: { x: 0.15, y: 0.15 },
        element: 'Documento digitalizado / OCR pendente',
        description: `${scannedPending.length} página(s) de "${doc.fileName}" aparentam ser digitalizadas (baixo texto vetorial) e ainda não passaram por OCR.`,
        evidence: `Página(s): ${scannedPending.map((p) => p.pageNumber).join(', ')}.`,
        normReference: 'Confiabilidade de extração documental',
        criterion: `DET-OCR-${doc.id}`,
        severity: 'INFORMATIVA',
        verificationStatus: 'DOCUMENTACAO_INSUFICIENTE',
        epistemicType: 'FATO_DOCUMENTAL',
        consequence: 'Textos, carimbos, cotas e legendas podem não estar disponíveis na análise textual.',
        recommendation: 'Executar "OCR IA" na página ou importar versão PDF vetorial original gerada pelo CAD/BIM.',
        priority: 'MEDIA',
        source: 'DETERMINISTIC_ENGINE',
      });
    }
  }

  // 5. Unvalidated AI-detected elements
  const pendingAiElems = bundle.elements.filter(
    (e) => e.source === 'AI_VISION' && e.validationStatus === 'PENDENTE'
  );
  if (pendingAiElems.length > 0) {
    const first = pendingAiElems[0];
    const doc = bundle.documents.find((d) => d.id === first.documentId);
    pushUnique(`DET-PENDING-VAL-${project.id}`, {
      discipline: 'GERAL_DOCUMENTAL',
      floorLabel: first.floorLabel,
      documentId: first.documentId,
      documentName: doc?.fileName ?? 'Planta',
      pageNumber: first.pageNumber,
      coord: { x: first.bbox.x + first.bbox.w / 2, y: first.bbox.y + first.bbox.h / 2 },
      element: `${pendingAiElems.length} símbolo(s) IA pendente(s)`,
      description: `Existem ${pendingAiElems.length} elemento(s) identificado(s) automaticamente pela IA aguardando confirmação ou correção humana.`,
      evidence: 'Símbolos automáticos nunca devem ser tratados como definitivamente corretos sem validação do projetista.',
      normReference: 'Regra de validação humana obrigatória — SYGMA AI',
      criterion: `DET-PENDING-VAL-${project.id}`,
      severity: 'BAIXA',
      verificationStatus: 'REQUER_VALIDACAO_PROFISSIONAL',
      epistemicType: 'INFERENCIA_IA',
      consequence: 'Possível imprecisão nos quantitativos confrontados com o memorial.',
      recommendation: 'Acessar a aba "Elementos" no painel direito e confirmar, corrigir ou rejeitar cada detecção.',
      priority: 'MEDIA',
      source: 'DETERMINISTIC_ENGINE',
    });
  }

  // 6. Convert critical/high divergences into traceable findings
  const divergences = computeDivergenceMatrix(
    project,
    bundle.documents,
    bundle.memorials,
    bundle.elements,
    bundle.calculations
  );
  for (const div of divergences) {
    const discipline: AuditDiscipline =
      div.topic.includes('Hidrante') || div.category.includes('Hidráulica')
        ? 'HIDRANTES'
        : div.topic.includes('Extintor')
        ? 'EXTINTORES'
        : div.topic.includes('Sprinkler')
        ? 'SPRINKLERS'
        : div.topic.includes('Saída')
        ? 'SAIDAS_EMERGENCIA'
        : div.topic.includes('Detector') || div.topic.includes('Acionador')
        ? 'DETECCAO_ALARME'
        : div.topic.includes('Porta')
        ? 'COMPARTIMENTACAO'
        : 'GERAL_DOCUMENTAL';

    pushUnique(`DET-DIV-${div.id}`, {
      discipline,
      floorLabel: div.location,
      documentId: planDocs[0]?.id ?? null,
      documentName: div.sourceDoc,
      pageNumber: planDocs[0] ? 1 : null,
      coord: planDocs[0] ? { x: 0.5, y: 0.45 } : null,
      element: div.topic,
      description: `Divergência ${div.category}: Memorial indica "${div.memorialValue}", enquanto plantas/sistema apontam "${div.plansOrSystemValue}".`,
      evidence: div.evidence,
      normReference: `${state.agency} (${state.uf}) — coerência documental obrigatória`,
      criterion: `DET-DIV-${div.id}`,
      severity: div.severity,
      verificationStatus: div.verificationStatus,
      epistemicType: 'FATO_DOCUMENTAL',
      consequence: 'Motivo frequente de notificação/indeferimento na análise técnica do Corpo de Bombeiros.',
      recommendation: div.recommendation,
      priority: div.severity === 'CRITICA' ? 'IMEDIATA' : div.severity === 'ALTA' ? 'ALTA' : 'MEDIA',
      source: 'DETERMINISTIC_ENGINE',
    });
  }

  // 7. Wrong-state norm check inside raw document texts (even before memorial extraction)
  for (const doc of memorialDocs) {
    if (!doc.extractedText) continue;
    const mismatch = detectWrongStateNormReference(doc.extractedText, project.stateUf);
    if (mismatch) {
      pushUnique(`DET-UF-DOC-${doc.id}-${mismatch.mismatchedUf}`, {
        discipline: 'GERAL_DOCUMENTAL',
        floorLabel: doc.floorLabel,
        documentId: doc.id,
        documentName: doc.fileName,
        pageNumber: 1,
        coord: null,
        element: `Referência normativa ${mismatch.agency} (${mismatch.mismatchedUf})`,
        description: `O documento "${doc.fileName}" menciona norma/órgão de ${mismatch.mismatchedUf} (${mismatch.agency}), mas o empreendimento está cadastrado em ${project.stateUf} (${state.agency}).`,
        evidence: `Termo associado ao estado ${mismatch.mismatchedUf} localizado no texto extraído.`,
        normReference: `Jurisdição exclusiva estadual: ${state.agency} (${state.uf})`,
        criterion: `DET-UF-DOC-${doc.id}-${mismatch.mismatchedUf}`,
        severity: 'CRITICA',
        verificationStatus: 'COMPROVADO',
        epistemicType: 'FATO_DOCUMENTAL',
        consequence: 'Aplicação incorreta de parâmetros estaduais divergentes da legislação local vigente.',
        recommendation: `Revisar o memorial e adequar todas as citações às ${state.normPrefix} oficiais do ${state.agency} (${state.uf}).`,
        priority: 'IMEDIATA',
        source: 'DETERMINISTIC_ENGINE',
      });
    }
  }

  return added;
}

export { nextFindingCode };
