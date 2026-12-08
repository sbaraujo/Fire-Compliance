/**
 * Deterministic Fire Risk Assessment Engine & Local Persistence Store
 * Calculates transparent, reproducible compliance indices, 5x5 risk matrix coordinates,
 * weighted risk factors, and prioritized corrective action plans.
 *
 * NOTE: All risk scores and normative references are engineering support indicators
 * and MUST be verified by the licensed professional (CREA/CAU) against the official
 * state Fire Department instructions (IT/NT/NPT/IN/COSCIP) currently in force.
 */

import { BRAZIL_STATES } from '../../config/brazilNorms';
import { generateUuid } from '../../core/crypto';
import { DEFAULT_DB_NAME, getByIndex, putRecord } from '../../core/database';
import { assertPermission } from '../../domain/permissions';
import type { Building, SessionState } from '../../domain/types';
import type {
  ActionPriority,
  BuildingRiskAssessment,
  ChecklistItemStatus,
  ComputedRiskMetrics,
  FireLoadClass,
  RiskActionItem,
  RiskChecklistItem,
  RiskLevel,
} from './types';

export const RISK_DISCLAIMER =
  'AVISO DE RESPONSABILIDADE TÉCNICA: Os índices de risco, faixas de carga de incêndio e referências normativas deste relatório constituem apoio técnico à engenharia. Toda verificação conclusiva, dimensionamento e protocolo deve ser validado pelo responsável técnico legalmente habilitado (CREA/CAU) frente às instruções vigentes do Corpo de Bombeiros da UF e normas ABNT aplicáveis.';

export const CHECKLIST_TEMPLATE: ReadonlyArray<Omit<RiskChecklistItem, 'status' | 'notes'> & { keywords: string[] }> = [
  {
    key: 'extintores',
    label: 'Extintores de incêndio portáteis e sobre rodas',
    category: 'COMBATE',
    weight: 3,
    normHint: 'IT/NT Estadual · ABNT NBR 12693',
    keywords: ['extintor'],
  },
  {
    key: 'hidrantes',
    label: 'Sistema de hidrantes e/ou mangotinhos (RTI e bombas)',
    category: 'COMBATE',
    weight: 3,
    normHint: 'IT/NT Estadual · ABNT NBR 13714',
    keywords: ['hidrante', 'mangotinho'],
  },
  {
    key: 'sprinklers',
    label: 'Chuveiros automáticos (Sprinklers / VGA)',
    category: 'COMBATE',
    weight: 3,
    normHint: 'IT/NT Estadual · ABNT NBR 10897',
    keywords: ['sprinkler', 'chuveiro'],
  },
  {
    key: 'sdai',
    label: 'Detecção e alarme de incêndio (SDAI)',
    category: 'DETECCAO',
    weight: 3,
    normHint: 'IT/NT Estadual · ABNT NBR 17240',
    keywords: ['alarme', 'detec', 'sdai'],
  },
  {
    key: 'iluminacao',
    label: 'Iluminação de emergência (aclaramento e balizamento)',
    category: 'EVACUACAO',
    weight: 2,
    normHint: 'IT/NT Estadual · ABNT NBR 10898',
    keywords: ['ilumina'],
  },
  {
    key: 'sinalizacao',
    label: 'Sinalização de emergência fotoluminescente',
    category: 'EVACUACAO',
    weight: 2,
    normHint: 'IT/NT Estadual · ABNT NBR 16820 / 13434',
    keywords: ['sinaliza'],
  },
  {
    key: 'saidas',
    label: 'Saídas de emergência, rotas de fuga, escadas e portas PCF',
    category: 'EVACUACAO',
    weight: 3,
    normHint: 'IT/NT Estadual · ABNT NBR 9077',
    keywords: ['saída', 'saida', 'rota', 'escada', 'pcf', 'emerg'],
  },
  {
    key: 'compartimentacao',
    label: 'Compartimentação horizontal e vertical (selagens corta-fogo)',
    category: 'PASSIVA',
    weight: 3,
    normHint: 'IT/NT Estadual · Proteção Passiva',
    keywords: ['compartiment'],
  },
  {
    key: 'fumaca',
    label: 'Controle de fumaça e/ou pressurização de escadas',
    category: 'EVACUACAO',
    weight: 2,
    normHint: 'IT/NT Estadual · ABNT NBR 14880',
    keywords: ['fuma', 'pressuriz'],
  },
  {
    key: 'cmar',
    label: 'Controle de materiais de acabamento e revestimento (CMAR)',
    category: 'PASSIVA',
    weight: 2,
    normHint: 'IT/NT Estadual · ABNT NBR 16626',
    keywords: ['cmar', 'acabamento'],
  },
  {
    key: 'trrf',
    label: 'Segurança estrutural contra incêndio (TRRF)',
    category: 'PASSIVA',
    weight: 2,
    normHint: 'IT/NT Estadual · ABNT NBR 14432',
    keywords: ['trrf', 'estrutur'],
  },
  {
    key: 'brigada',
    label: 'Brigada de incêndio e plano de abandono',
    category: 'GESTAO',
    weight: 2,
    normHint: 'IT/NT Estadual · ABNT NBR 14276 / 15219',
    keywords: ['brigada'],
  },
  {
    key: 'spda_eletrica',
    label: 'SPDA e conformidade das instalações elétricas (baixa tensão)',
    category: 'INSTALACOES',
    weight: 2,
    normHint: 'ABNT NBR 5419 · NBR 5410 · NR-10',
    keywords: ['spda', 'para-raio', 'elétric', 'eletric'],
  },
  {
    key: 'gas_glp',
    label: 'Central de GLP / gás natural e detecção de vazamento',
    category: 'INSTALACOES',
    weight: 2,
    normHint: 'IT/NT Estadual · ABNT NBR 13523 / 15526',
    keywords: ['glp', 'gás', 'gas'],
  },
];

export const RISK_LEVEL_META: Record<
  RiskLevel,
  { label: string; colorHex: string; bgHex: string; borderHex: string; rgb: [number, number, number]; summary: string }
> = {
  BAIXO: {
    label: 'Risco Baixo',
    colorHex: '#047857',
    bgHex: '#ECFDF5',
    borderHex: '#A7F3D0',
    rgb: [4, 120, 87],
    summary: 'Condição satisfatória com manutenção preventiva periódica e acompanhamento de validades.',
  },
  MODERADO: {
    label: 'Risco Moderado',
    colorHex: '#0369A1',
    bgHex: '#F0F9FF',
    borderHex: '#BAE6FD',
    rgb: [3, 105, 161],
    summary: 'Adequações pontuais recomendadas em curto/médio prazo para elevar a confiabilidade.',
  },
  ALTO: {
    label: 'Risco Alto',
    colorHex: '#B45309',
    bgHex: '#FFFBEB',
    borderHex: '#FDE68A',
    rgb: [180, 83, 9],
    summary: 'Vulnerabilidades relevantes exigem plano de ação priorizado e acompanhamento técnico.',
  },
  CRITICO: {
    label: 'Risco Crítico',
    colorHex: '#B91C1C',
    bgHex: '#FEF2F2',
    borderHex: '#FECACA',
    rgb: [185, 28, 28],
    summary: 'Atenção imediata: medidas compensatórias e correções prioritárias devem ser iniciadas.',
  },
};

export const CHECKLIST_STATUS_META: Record<
  ChecklistItemStatus,
  { label: string; short: string; rgb: [number, number, number]; cls: string }
> = {
  CONFORME: { label: 'Conforme', short: 'OK', rgb: [4, 120, 87], cls: 'text-[#047857]' },
  PARCIAL: { label: 'Parcial / Pendente', short: 'PARC', rgb: [180, 83, 9], cls: 'text-[#B45309]' },
  NAO_CONFORME: { label: 'Não conforme', short: 'NC', rgb: [185, 28, 28], cls: 'text-[#B91C1C]' },
  NAO_APLICAVEL: { label: 'Não aplicável', short: 'N/A', rgb: [100, 116, 139], cls: 'text-[#64748B]' },
};

export const PRIORITY_META: Record<
  ActionPriority,
  { label: string; rgb: [number, number, number]; rank: number }
> = {
  CRITICA: { label: 'Crítica', rgb: [185, 28, 28], rank: 4 },
  ALTA: { label: 'Alta', rgb: [194, 65, 12], rank: 3 },
  MEDIA: { label: 'Média', rgb: [180, 83, 9], rank: 2 },
  BAIXA: { label: 'Baixa', rgb: [3, 105, 161], rank: 1 },
};

/** Reference indicative fire load by occupancy group (MJ/m²) — user MUST confirm with state IT/NBR 14432 */
function estimateInitialFireLoad(group: string): number {
  switch (group.toUpperCase()) {
    case 'A': return 300;
    case 'B': return 300;
    case 'C': return 700;
    case 'D': return 500;
    case 'E': return 300;
    case 'F': return 400;
    case 'G': return 250;
    case 'H': return 300;
    case 'I': return 900;
    case 'J': return 1400;
    case 'L': return 1800;
    case 'M': return 800;
    default: return 450;
  }
}

export function classifyFireLoad(mjM2: number): { cls: FireLoadClass; label: string } {
  if (mjM2 <= 300) return { cls: 'BAIXA', label: 'Baixa (≤ 300 MJ/m²)' };
  if (mjM2 <= 1200) return { cls: 'MEDIA', label: 'Média (301–1.200 MJ/m²)' };
  return { cls: 'ALTA', label: 'Alta (> 1.200 MJ/m²)' };
}

export function getMatrixCellLevel(probability: number, severity: number): RiskLevel {
  const prod = probability * severity;
  if (prod >= 15) return 'CRITICO';
  if (prod >= 9) return 'ALTO';
  if (prod >= 5) return 'MODERADO';
  return 'BAIXO';
}

export function buildDefaultAssessment(
  building: Building,
  session: SessionState
): BuildingRiskAssessment {
  const sysLower = building.installedSystemsSummary.join(' ').toLowerCase();
  const risksLower = (building.specialRisks || '').toLowerCase();
  const compLower = (building.compartmentation || '').toLowerCase();
  const isSmall = building.builtAreaM2 <= 750 && building.heightM <= 12;
  const isTall = building.heightM > 23;
  const hasHighArea = building.builtAreaM2 > 1500;
  const state = BRAZIL_STATES.find((s) => s.uf === building.state);
  const normPrefix = state?.normPrefix ?? 'IT/NT Estadual';

  const checklist: RiskChecklistItem[] = CHECKLIST_TEMPLATE.map((tpl) => {
    const mentioned = tpl.keywords.some((kw) => sysLower.includes(kw));
    let status: ChecklistItemStatus = 'PARCIAL';
    let notes = '';

    if (tpl.key === 'sprinklers' && !isTall && building.builtAreaM2 < 2500 && !mentioned) {
      status = 'NAO_APLICAVEL';
      notes = 'Confirmar exigência na tabela de medidas do estado.';
    } else if (tpl.key === 'fumaca' && !isTall && building.basementsCount === 0 && !mentioned) {
      status = 'NAO_APLICAVEL';
      notes = 'Confirmar exigência para altura/subsolos na UF.';
    } else if (tpl.key === 'hidrantes' && isSmall && !mentioned) {
      status = 'NAO_APLICAVEL';
      notes = 'Edificação ≤ 750 m² e ≤ 12 m — confirmar dispensa na UF.';
    } else if (tpl.key === 'compartimentacao' && compLower.length > 8) {
      status = building.documentStatus === 'REGULARIZADO' ? 'CONFORME' : 'PARCIAL';
      notes = building.compartmentation.slice(0, 120);
    } else if (tpl.key === 'gas_glp') {
      if (risksLower.includes('glp') || risksLower.includes('gás') || risksLower.includes('gas') || mentioned) {
        status = building.documentStatus === 'REGULARIZADO' ? 'CONFORME' : 'PARCIAL';
        notes = 'Verificar estanqueidade, afastamentos e ART da instalação.';
      } else {
        status = 'NAO_APLICAVEL';
        notes = 'Central de gás não declarada — confirmar em vistoria.';
      }
    } else if (mentioned) {
      status =
        building.documentStatus === 'REGULARIZADO'
          ? 'CONFORME'
          : building.documentStatus === 'VENCIDO'
          ? 'PARCIAL'
          : 'PARCIAL';
      notes = 'Declarado no cadastro da edificação; confirmar manutenção e testes.';
    } else if (
      (tpl.key === 'extintores' || tpl.key === 'sinalizacao' || tpl.key === 'iluminacao' || tpl.key === 'saidas') &&
      building.documentStatus === 'REGULARIZADO'
    ) {
      status = 'CONFORME';
      notes = 'Conferir validade de recargas, autonomia e desobstrução em campo.';
    } else if (tpl.key === 'hidrantes' && hasHighArea && !mentioned) {
      status = 'NAO_CONFORME';
      notes = 'Área construída > 1.500 m² sem hidrantes declarados — verificar exigência estadual.';
    } else if (building.documentStatus === 'VENCIDO' || building.documentStatus === 'NAO_INFORMADO') {
      status = 'PARCIAL';
      notes = 'Pendente verificação presencial e evidência documental.';
    }

    return {
      key: tpl.key,
      label: tpl.label,
      category: tpl.category,
      weight: tpl.weight,
      normHint: tpl.normHint.replace('IT/NT Estadual', `${state?.agency ?? 'CBM'} (${normPrefix})`),
      status,
      notes,
    };
  });

  const base: BuildingRiskAssessment = {
    id: generateUuid(),
    organizationId: session.activeOrganizationId,
    buildingId: building.id,
    assessmentDate: new Date().toISOString().slice(0, 10),
    evaluatorName: session.user.fullName,
    evaluatorReg: session.user.professionalReg || '',
    artRrtNumber: '',
    fireLoadMjM2: estimateInitialFireLoad(building.occupancyGroup),
    fireLoadSource: `Estimativa inicial Grupo ${building.occupancyGroup} (confirmar com ${state?.agency ?? 'CBM'}/NBR 14432)`,
    brigadeTrained: sysLower.includes('brigada') && building.documentStatus === 'REGULARIZADO',
    hasEmergencyPlan: building.documentStatus === 'REGULARIZADO',
    hasMaintenanceLog: building.documentStatus === 'REGULARIZADO',
    probabilityOverride: null,
    severityOverride: null,
    checklist,
    actionPlan: [],
    executiveNotes: '',
    updatedAt: new Date().toISOString(),
    updatedBy: session.user.fullName,
  };

  base.actionPlan = syncActionPlanFromChecklist(building, base);
  return base;
}

export function syncActionPlanFromChecklist(
  building: Building,
  assessment: BuildingRiskAssessment
): RiskActionItem[] {
  const state = BRAZIL_STATES.find((s) => s.uf === building.state);
  const agency = state ? `${state.agency} (${state.uf})` : building.state;

  // Keep custom user-created items and preserve status/owner edits on auto items
  const existingBySource = new Map<string, RiskActionItem>();
  const customItems: RiskActionItem[] = [];
  for (const act of assessment.actionPlan) {
    if (act.sourceKey) {
      existingBySource.set(act.sourceKey, act);
    } else {
      customItems.push(act);
    }
  }

  const nextAuto: RiskActionItem[] = [];

  if (building.documentStatus === 'VENCIDO' || building.documentStatus === 'NAO_INFORMADO' || building.documentStatus === 'VENCENDO') {
    const key = 'doc_license';
    const prev = existingBySource.get(key);
    const isExpired = building.documentStatus === 'VENCIDO';
    nextAuto.push(
      prev ?? {
        id: generateUuid(),
        sourceKey: key,
        title: isExpired
          ? `Regularizar licença vencida (${building.licenseNomenclature || 'AVCB/CLCB'})`
          : building.documentStatus === 'VENCENDO'
          ? `Protocolar renovação de ${building.licenseNomenclature || 'licença'}`
          : 'Levantar situação documental junto ao Corpo de Bombeiros',
        recommendation: isExpired
          ? `Realizar pré-vistoria completa, atualizar laudos/ARTs e protocolar renovação junto ao ${agency}.`
          : `Conferir processo vigente, prazos e eventual necessidade de atualização por reformas junto ao ${agency}.`,
        normRef: `${agency} · ${state?.normPrefix ?? 'IT/NT'}`,
        priority: isExpired ? 'CRITICA' : building.documentStatus === 'VENCENDO' ? 'ALTA' : 'ALTA',
        deadlineDays: isExpired ? 15 : 30,
        owner: assessment.evaluatorName || 'Responsável Técnico',
        status: 'ABERTA',
      }
    );
  }

  for (const item of assessment.checklist) {
    if (item.status === 'NAO_CONFORME' || item.status === 'PARCIAL') {
      const prev = existingBySource.get(item.key);
      const priority: ActionPriority =
        item.status === 'NAO_CONFORME'
          ? item.weight >= 3
            ? 'CRITICA'
            : 'ALTA'
          : item.weight >= 3
          ? 'MEDIA'
          : 'BAIXA';
      nextAuto.push(
        prev
          ? { ...prev, priority }
          : {
              id: generateUuid(),
              sourceKey: item.key,
              title:
                item.status === 'NAO_CONFORME'
                  ? `Adequar: ${item.label}`
                  : `Verificar / evidenciar: ${item.label}`,
              recommendation:
                item.notes.trim() ||
                (item.status === 'NAO_CONFORME'
                  ? 'Elaborar correção técnica, executar adequação e anexar evidência fotográfica/laudo.'
                  : 'Realizar inspeção em campo, ensaio funcional e arquivar comprovante de manutenção.'),
              normRef: item.normHint,
              priority,
              deadlineDays: priority === 'CRITICA' ? 15 : priority === 'ALTA' ? 30 : priority === 'MEDIA' ? 60 : 90,
              owner: 'Engenharia / Manutenção',
              status: 'ABERTA',
            }
      );
    }
  }

  return [...nextAuto, ...customItems].sort(
    (a, b) => PRIORITY_META[b.priority].rank - PRIORITY_META[a.priority].rank || a.deadlineDays - b.deadlineDays
  );
}

export function computeRiskMetrics(
  building: Building,
  assessment: BuildingRiskAssessment
): ComputedRiskMetrics {
  const fl = classifyFireLoad(assessment.fireLoadMjM2);

  let applicableCount = 0;
  let conformeCount = 0;
  let parcialCount = 0;
  let naoConformeCount = 0;
  let totalWeight = 0;
  let earnedWeight = 0;

  for (const item of assessment.checklist) {
    if (item.status === 'NAO_APLICAVEL') continue;
    applicableCount += 1;
    totalWeight += item.weight;
    if (item.status === 'CONFORME') {
      conformeCount += 1;
      earnedWeight += item.weight;
    } else if (item.status === 'PARCIAL') {
      parcialCount += 1;
      earnedWeight += item.weight * 0.5;
    } else {
      naoConformeCount += 1;
    }
  }

  const compliancePct = totalWeight > 0 ? Math.round((earnedWeight / totalWeight) * 100) : 0;

  // Transparent 6-factor score (total 0..100)
  // 1. Déficit de sistemas de proteção (0..32)
  const fSystems = Math.round(((100 - compliancePct) / 100) * 32);

  // 2. Situação documental (0..18)
  const docMap: Record<Building['documentStatus'], number> = {
    REGULARIZADO: 2,
    ISENTO_CONFIRMAR: 5,
    VENCENDO: 10,
    EM_ADEQUACAO: 12,
    NAO_INFORMADO: 14,
    VENCIDO: 18,
  };
  const fDoc = docMap[building.documentStatus] ?? 10;

  // 3. Carga de incêndio específica (0..16)
  const fLoad = assessment.fireLoadMjM2 <= 300 ? 4 : assessment.fireLoadMjM2 <= 600 ? 8 : assessment.fireLoadMjM2 <= 1200 ? 12 : 16;

  // 4. Geometria, altura e subsolos (0..14)
  let fGeom = 2;
  if (building.heightM > 30) fGeom += 6;
  else if (building.heightM > 12) fGeom += 4;
  else if (building.heightM > 6) fGeom += 2;
  if (building.builtAreaM2 > 5000) fGeom += 4;
  else if (building.builtAreaM2 > 1500) fGeom += 2;
  if (building.basementsCount > 0) fGeom += Math.min(2, building.basementsCount);
  fGeom = Math.min(14, fGeom);

  // 5. Vulnerabilidade da ocupação e população (0..12)
  const highVulnGroups = new Set(['H', 'B', 'F', 'E', 'L']);
  let fOcc = highVulnGroups.has(building.occupancyGroup) ? 6 : 3;
  if (building.estimatedPopulation >= 500) fOcc += 6;
  else if (building.estimatedPopulation >= 150) fOcc += 4;
  else if (building.estimatedPopulation >= 50) fOcc += 2;
  fOcc = Math.min(12, fOcc);

  // 6. Gestão preventiva & riscos especiais (0..8)
  let fMgmt = 0;
  if (!assessment.brigadeTrained) fMgmt += 2;
  if (!assessment.hasEmergencyPlan) fMgmt += 2;
  if (!assessment.hasMaintenanceLog) fMgmt += 2;
  if ((building.specialRisks || '').trim().length > 6) fMgmt += 2;

  const riskScore = Math.max(0, Math.min(100, fSystems + fDoc + fLoad + fGeom + fOcc + fMgmt));

  // Auto Probability (1..5): driven by systems deficit, doc status, management, fire load
  const probRaw = (fSystems / 32) * 2.2 + (fDoc / 18) * 1.1 + (fMgmt / 8) * 0.9 + (fLoad / 16) * 0.8;
  const autoProb = Math.max(1, Math.min(5, Math.round(0.6 + probRaw * 0.88)));

  // Auto Severity (1..5): driven by occupancy vulnerability, geometry/height, fire load, special risks
  const sevRaw = (fOcc / 12) * 1.8 + (fGeom / 14) * 1.5 + (fLoad / 16) * 1.2 + ((building.specialRisks || '').trim().length > 6 ? 0.5 : 0);
  const autoSev = Math.max(1, Math.min(5, Math.round(0.6 + sevRaw * 0.88)));

  const probability = assessment.probabilityOverride ?? autoProb;
  const severity = assessment.severityOverride ?? autoSev;
  const matrixProduct = probability * severity;
  const riskLevel = getMatrixCellLevel(probability, severity);

  return {
    fireLoadClass: fl.cls,
    fireLoadLabel: fl.label,
    applicableCount,
    conformeCount,
    parcialCount,
    naoConformeCount,
    compliancePct,
    probability,
    severity,
    matrixProduct,
    riskScore,
    riskLevel,
    riskLabel: RISK_LEVEL_META[riskLevel].label,
    factors: [
      {
        label: 'Sistemas de proteção e combate',
        score: fSystems,
        max: 32,
        detail: `${compliancePct}% conformidade (${naoConformeCount} NC · ${parcialCount} parciais)`,
      },
      {
        label: 'Regularização documental',
        score: fDoc,
        max: 18,
        detail: `Situação: ${building.documentStatus.replace(/_/g, ' ')}`,
      },
      {
        label: 'Carga de incêndio específica',
        score: fLoad,
        max: 16,
        detail: `${assessment.fireLoadMjM2} MJ/m² (${fl.cls})`,
      },
      {
        label: 'Geometria, altura e subsolos',
        score: fGeom,
        max: 14,
        detail: `${building.builtAreaM2.toLocaleString('pt-BR')} m² · H=${building.heightM} m · ${building.basementsCount} sub.`,
      },
      {
        label: 'Ocupação e população estimada',
        score: fOcc,
        max: 12,
        detail: `Grupo ${building.occupancyGroup} · ${building.estimatedPopulation.toLocaleString('pt-BR')} pessoas`,
      },
      {
        label: 'Gestão preventiva e riscos especiais',
        score: fMgmt,
        max: 8,
        detail: `${assessment.brigadeTrained ? 'Brigada OK' : 'Sem brigada'} · ${assessment.hasMaintenanceLog ? 'Manut. OK' : 'Sem log manut.'}`,
      },
    ],
  };
}

export async function listRiskAssessments(
  session: SessionState,
  dbName: string = DEFAULT_DB_NAME
): Promise<BuildingRiskAssessment[]> {
  assertPermission(session.user.role, 'building:read', 'listar avaliações de risco');
  return getByIndex<BuildingRiskAssessment>(
    'risk_assessments',
    'by_org',
    session.activeOrganizationId,
    dbName
  );
}

export async function saveRiskAssessment(
  session: SessionState,
  assessment: BuildingRiskAssessment,
  dbName: string = DEFAULT_DB_NAME
): Promise<BuildingRiskAssessment> {
  assertPermission(session.user.role, 'building:update', 'salvar avaliação de risco');
  if (assessment.organizationId !== session.activeOrganizationId) {
    throw new Error('Organização inválida para salvar avaliação de risco.');
  }
  const updated: BuildingRiskAssessment = {
    ...assessment,
    updatedAt: new Date().toISOString(),
    updatedBy: session.user.fullName,
  };
  await putRecord('risk_assessments', updated, dbName);
  return updated;
}
