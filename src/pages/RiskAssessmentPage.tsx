import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Download,
  FileDown,
  FileSpreadsheet,
  Plus,
  Printer,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { BRAZIL_STATES, OCCUPANCY_GROUPS } from '../config/brazilNorms';
import { generateUuid } from '../core/crypto';
import { generateFireRiskAssessmentPdf, triggerSafeNativePrint } from '../core/pdfGenerator';
import { buildCsv, triggerFileDownload } from '../core/sanitize';
import { hasPermission } from '../domain/permissions';
import type { Building, Client, Organization, SessionState } from '../domain/types';
import type { TranslationDictionary } from '../i18n/translations';
import {
  buildDefaultAssessment,
  CHECKLIST_STATUS_META,
  computeRiskMetrics,
  getMatrixCellLevel,
  listRiskAssessments,
  PRIORITY_META,
  RISK_DISCLAIMER,
  RISK_LEVEL_META,
  saveRiskAssessment,
  syncActionPlanFromChecklist,
} from '../modules/riskAssessment/engine';
import type {
  ActionPriority,
  ActionStatus,
  BuildingRiskAssessment,
  ChecklistItemStatus,
  RiskActionItem,
  RiskPdfOptions,
} from '../modules/riskAssessment/types';

interface RiskAssessmentPageProps {
  session: SessionState;
  activeOrg: Organization | null;
  clients: Client[];
  buildings: Building[];
  initialSelectedBuildingId?: string | null;
  onClearInitialBuilding?: () => void;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
  t: TranslationDictionary;
}

const DEFAULT_PDF_OPTIONS: RiskPdfOptions = {
  reportTitle: 'Avaliação de Risco de Incêndio e Conformidade',
  reportCode: `AV-RISCO-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
  includeCover: true,
  includePortfolioSummary: true,
  includeRiskMatrix: true,
  includeChecklist: true,
  includeReformsAndRisks: true,
  includeActionPlan: true,
  includeSignatures: true,
  clientRepresentative: '',
  generalConclusion: '',
};

const MATRIX_CELL_COLORS: Record<'BAIXO' | 'MODERADO' | 'ALTO' | 'CRITICO', string> = {
  BAIXO: 'bg-[#D1FAE5] text-[#065F46]',
  MODERADO: 'bg-[#E0F2FE] text-[#0369A1]',
  ALTO: 'bg-[#FEF3C7] text-[#92400E]',
  CRITICO: 'bg-[#FEE2E2] text-[#991B1B]',
};

const PROB_LABELS = ['', 'Rara', 'Baixa', 'Moderada', 'Provável', 'Muito provável'];
const SEV_LABELS = ['', 'Leve', 'Menor', 'Moderada', 'Grave', 'Catastrófica'];

export const RiskAssessmentPage: React.FC<RiskAssessmentPageProps> = ({
  session,
  activeOrg,
  clients,
  buildings,
  initialSelectedBuildingId,
  onClearInitialBuilding,
  onNotify,
  t,
}) => {
  const canEdit = hasPermission(session.user.role, 'building:update');
  const clientMap = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);

  const [assessments, setAssessments] = useState<Record<string, BuildingRiskAssessment>>({});
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeBuildingId, setActiveBuildingId] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [ufFilter, setUfFilter] = useState('ALL');
  const [innerTab, setInnerTab] = useState<'matrix' | 'checklist' | 'actions' | 'pdf'>('matrix');

  const [pdfOptions, setPdfOptions] = useState<RiskPdfOptions>(DEFAULT_PDF_OPTIONS);
  const [saving, setSaving] = useState(false);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [dirtyIds, setDirtyIds] = useState<Set<string>>(new Set());

  // Custom action form state
  const [newActTitle, setNewActTitle] = useState('');
  const [newActRec, setNewActRec] = useState('');
  const [newActRef, setNewActRef] = useState('');
  const [newActPriority, setNewActPriority] = useState<ActionPriority>('ALTA');
  const [newActDays, setNewActDays] = useState('30');
  const [newActOwner, setNewActOwner] = useState('Engenharia / Manutenção');

  // Hydrate saved risk assessments from local DB
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const stored = await listRiskAssessments(session);
        if (!active) return;
        const map: Record<string, BuildingRiskAssessment> = {};
        for (const rec of stored) {
          map[rec.buildingId] = rec;
        }
        for (const b of buildings) {
          if (!map[b.id]) {
            map[b.id] = buildDefaultAssessment(b, session);
          }
        }
        setAssessments(map);
      } catch {
        const fallback: Record<string, BuildingRiskAssessment> = {};
        for (const b of buildings) {
          fallback[b.id] = buildDefaultAssessment(b, session);
        }
        if (active) setAssessments(fallback);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [session, buildings]);

  // Synchronize selected & active building
  useEffect(() => {
    if (buildings.length === 0) {
      setSelectedIds([]);
      setActiveBuildingId('');
      return;
    }
    if (initialSelectedBuildingId && buildings.some((b) => b.id === initialSelectedBuildingId)) {
      setSelectedIds([initialSelectedBuildingId]);
      setActiveBuildingId(initialSelectedBuildingId);
      onClearInitialBuilding?.();
      return;
    }
    setSelectedIds((prev) => {
      const valid = prev.filter((id) => buildings.some((b) => b.id === id));
      return valid.length > 0 ? valid : [buildings[0].id];
    });
    setActiveBuildingId((prev) =>
      prev && buildings.some((b) => b.id === prev) ? prev : buildings[0].id
    );
  }, [buildings, initialSelectedBuildingId, onClearInitialBuilding]);

  const availableUfs = useMemo(
    () => Array.from(new Set(buildings.map((b) => b.state))).sort(),
    [buildings]
  );

  const filteredBuildings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return buildings.filter((b) => {
      if (ufFilter !== 'ALL' && b.state !== ufFilter) return false;
      if (!q) return true;
      const cName = clientMap.get(b.clientId)?.name ?? '';
      return (
        b.name.toLowerCase().includes(q) ||
        b.code.toLowerCase().includes(q) ||
        b.city.toLowerCase().includes(q) ||
        cName.toLowerCase().includes(q)
      );
    });
  }, [buildings, ufFilter, searchQuery, clientMap]);

  const activeBuilding = useMemo(
    () => buildings.find((b) => b.id === activeBuildingId) ?? null,
    [buildings, activeBuildingId]
  );

  const activeAssessment = useMemo(
    () => (activeBuilding ? assessments[activeBuilding.id] ?? null : null),
    [activeBuilding, assessments]
  );

  const activeMetrics = useMemo(
    () =>
      activeBuilding && activeAssessment
        ? computeRiskMetrics(activeBuilding, activeAssessment)
        : null,
    [activeBuilding, activeAssessment]
  );

  const selectedBundle = useMemo(() => {
    return selectedIds
      .map((id) => {
        const b = buildings.find((x) => x.id === id);
        const a = b ? assessments[b.id] : undefined;
        return b && a ? { building: b, assessment: a, metrics: computeRiskMetrics(b, a) } : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [selectedIds, buildings, assessments]);

  const portfolioStats = useMemo(() => {
    if (selectedBundle.length === 0) {
      return { avgCompliance: 0, avgRisk: 0, criticalOrHigh: 0, openActions: 0 };
    }
    const avgCompliance = Math.round(
      selectedBundle.reduce((acc, s) => acc + s.metrics.compliancePct, 0) / selectedBundle.length
    );
    const avgRisk = Math.round(
      selectedBundle.reduce((acc, s) => acc + s.metrics.riskScore, 0) / selectedBundle.length
    );
    const criticalOrHigh = selectedBundle.filter(
      (s) => s.metrics.riskLevel === 'ALTO' || s.metrics.riskLevel === 'CRITICO'
    ).length;
    const openActions = selectedBundle.reduce(
      (acc, s) => acc + s.assessment.actionPlan.filter((a) => a.status !== 'CONCLUIDA').length,
      0
    );
    return { avgCompliance, avgRisk, criticalOrHigh, openActions };
  }, [selectedBundle]);

  const updateActiveAssessment = (
    updater: (prev: BuildingRiskAssessment) => BuildingRiskAssessment
  ) => {
    if (!activeBuilding || !activeAssessment) return;
    setAssessments((prev) => ({
      ...prev,
      [activeBuilding.id]: updater(prev[activeBuilding.id] ?? activeAssessment),
    }));
    setDirtyIds((prev) => new Set(prev).add(activeBuilding.id));
  };

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSelectAllFiltered = () => {
    const ids = filteredBuildings.map((b) => b.id);
    const allSelected = ids.length > 0 && ids.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...ids])));
    }
  };

  const handleSaveCurrent = async () => {
    if (!activeBuilding || !activeAssessment || !canEdit) return;
    setSaving(true);
    try {
      const saved = await saveRiskAssessment(session, activeAssessment);
      setAssessments((prev) => ({ ...prev, [activeBuilding.id]: saved }));
      setDirtyIds((prev) => {
        const next = new Set(prev);
        next.delete(activeBuilding.id);
        return next;
      });
      onNotify('success', `Avaliação de risco de "${activeBuilding.name}" salva localmente.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao salvar avaliação.');
    } finally {
      setSaving(false);
    }
  };

  const handleChecklistChange = (
    key: string,
    field: 'status' | 'notes',
    value: string
  ) => {
    if (!activeBuilding) return;
    updateActiveAssessment((prev) => {
      const nextList = prev.checklist.map((item) =>
        item.key === key
          ? {
              ...item,
              [field]: field === 'status' ? (value as ChecklistItemStatus) : value,
            }
          : item
      );
      return { ...prev, checklist: nextList };
    });
  };

  const handleSyncActions = () => {
    if (!activeBuilding) return;
    updateActiveAssessment((prev) => ({
      ...prev,
      actionPlan: syncActionPlanFromChecklist(activeBuilding, prev),
    }));
    onNotify('info', 'Plano de ação atualizado a partir das pendências do checklist.');
  };

  const handleAddCustomAction = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newActTitle.trim()) return;
    const item: RiskActionItem = {
      id: generateUuid(),
      title: newActTitle.trim(),
      recommendation:
        newActRec.trim() || 'Executar adequação técnica e anexar evidência de conformidade.',
      normRef: newActRef.trim() || 'IT/NT Estadual · ABNT',
      priority: newActPriority,
      deadlineDays: Math.max(1, Math.min(720, Number(newActDays) || 30)),
      owner: newActOwner.trim() || 'Responsável Técnico',
      status: 'ABERTA',
    };
    updateActiveAssessment((prev) => ({
      ...prev,
      actionPlan: [item, ...prev.actionPlan],
    }));
    setNewActTitle('');
    setNewActRec('');
    setNewActRef('');
    onNotify('success', 'Ação corretiva adicionada ao plano.');
  };

  const handleGeneratePdf = async () => {
    if (selectedBundle.length === 0) {
      onNotify('error', 'Selecione ao menos uma edificação para gerar o relatório PDF.');
      return;
    }
    setGeneratingPdf(true);
    try {
      // Auto-persist any dirty selected assessments when user has edit rights
      if (canEdit && dirtyIds.size > 0) {
        for (const entry of selectedBundle) {
          if (dirtyIds.has(entry.building.id)) {
            await saveRiskAssessment(session, entry.assessment).catch(() => undefined);
          }
        }
        setDirtyIds((prev) => {
          const next = new Set(prev);
          selectedBundle.forEach((s) => next.delete(s.building.id));
          return next;
        });
      }

      const fileName = await generateFireRiskAssessmentPdf({
        organization: activeOrg,
        user: session.user,
        clients,
        items: selectedBundle.map(({ building, assessment }) => ({ building, assessment })),
        options: pdfOptions,
      });
      onNotify(
        'success',
        `PDF "${fileName}" gerado e baixado (${selectedBundle.length} edificação(ões)).`
      );
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Não foi possível gerar o arquivo PDF.'
      );
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handleExportCsv = () => {
    if (selectedBundle.length === 0) return;
    const csv = buildCsv(
      [
        'Código',
        'Edificação',
        'Cliente',
        'Município/UF',
        'Grupo',
        'Área (m²)',
        'Altura (m)',
        'Carga Incêndio (MJ/m²)',
        'Classe Carga',
        'Conformidade (%)',
        'Probabilidade (1-5)',
        'Severidade (1-5)',
        'Matriz (PxS)',
        'Índice Risco (0-100)',
        'Classificação',
        'Ações Abertas',
        'Situação Licença',
      ],
      selectedBundle.map(({ building, assessment, metrics }) => [
        building.code,
        building.name,
        clientMap.get(building.clientId)?.name ?? '',
        `${building.city}/${building.state}`,
        `${building.occupancyGroup}${building.occupancyDivision ? `/${building.occupancyDivision}` : ''}`,
        building.builtAreaM2,
        building.heightM,
        assessment.fireLoadMjM2,
        metrics.fireLoadClass,
        metrics.compliancePct,
        metrics.probability,
        metrics.severity,
        metrics.matrixProduct,
        metrics.riskScore,
        metrics.riskLabel,
        assessment.actionPlan.filter((a) => a.status !== 'CONCLUIDA').length,
        building.documentStatus,
      ])
    );
    triggerFileDownload(
      csv,
      `sygma_avaliacao_risco_${new Date().toISOString().slice(0, 10)}.csv`,
      'text/csv;charset=utf-8'
    );
    onNotify('success', `Planilha CSV exportada (${selectedBundle.length} edificação(ões)).`);
  };

  if (buildings.length === 0) {
    return (
      <div className="space-y-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0A2540] tracking-tight">
            {t.pages.riskAssessmentTitle}
          </h1>
          <p className="mt-1 text-sm text-[#687786]">{t.pages.riskAssessmentSubtitle}</p>
        </div>
        <div className="rounded-lg border border-[#DCE3EB] bg-white p-10 text-center space-y-2">
          <ShieldAlert className="w-8 h-8 text-[#687786] mx-auto" />
          <p className="text-sm font-semibold text-[#0A2540]">
            Nenhuma edificação cadastrada nesta organização
          </p>
          <p className="text-xs text-[#687786] max-w-md mx-auto">
            Cadastre ao menos uma edificação no menu <strong>Edificações</strong> (ou carregue os
            exemplos [DEMO] em <strong>Backup &amp; Auditoria</strong>) para realizar a avaliação
            de risco de incêndio e gerar o relatório PDF.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Page Header & Global PDF Actions */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 no-print">
        <div>
          <h1 className="text-2xl font-bold text-[#0A2540] tracking-tight">
            {t.pages.riskAssessmentTitle}
          </h1>
          <p className="mt-1 text-sm text-[#687786]">{t.pages.riskAssessmentSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={selectedBundle.length === 0}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#DCE3EB] bg-white px-3 py-2 text-xs font-medium text-[#0A2540] hover:bg-[#F3F6F9] disabled:opacity-45"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#047857]" />
            <span>Exportar CSV</span>
          </button>
          <button
            type="button"
            onClick={() => triggerSafeNativePrint(onNotify)}
            disabled={selectedBundle.length === 0}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#DCE3EB] bg-white px-3 py-2 text-xs font-medium text-[#0A2540] hover:bg-[#F3F6F9] disabled:opacity-45"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Imprimir</span>
          </button>
          <button
            type="button"
            disabled={generatingPdf || selectedBundle.length === 0}
            onClick={() => void handleGeneratePdf()}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#1677A8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#102B46] disabled:opacity-45"
          >
            <FileDown className="w-4 h-4" />
            <span>
              {generatingPdf
                ? 'Gerando PDF...'
                : `Baixar Relatório PDF (${selectedBundle.length})`}
            </span>
          </button>
        </div>
      </div>

      {/* Selected Portfolio KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 rounded-lg border border-[#DCE3EB] bg-white divide-y lg:divide-y-0 lg:divide-x divide-[#DCE3EB] no-print">
        <div className="p-4">
          <p className="text-xs text-[#687786]">Selecionadas para PDF</p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums text-[#0A2540]">
            {selectedBundle.length}
            <span className="text-xs font-normal text-[#687786]"> / {buildings.length}</span>
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[#687786]">Conformidade média</p>
          <p
            className={`mt-1 text-xl font-bold font-mono tabular-nums ${
              portfolioStats.avgCompliance >= 80
                ? 'text-[#047857]'
                : portfolioStats.avgCompliance >= 55
                ? 'text-[#B45309]'
                : 'text-[#B91C1C]'
            }`}
          >
            {portfolioStats.avgCompliance}%
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[#687786]">Risco alto ou crítico</p>
          <p
            className={`mt-1 text-xl font-bold font-mono tabular-nums ${
              portfolioStats.criticalOrHigh > 0 ? 'text-[#B91C1C]' : 'text-[#047857]'
            }`}
          >
            {portfolioStats.criticalOrHigh}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[#687786]">Ações corretivas abertas</p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums text-[#0A2540]">
            {portfolioStats.openActions}
          </p>
        </div>
      </div>

      {/* Main Two-Column Workbench */}
      <div className="grid xl:grid-cols-[310px_minmax(0,1fr)] gap-5 items-start">
        {/* Left: Multi-Building Selector */}
        <aside className="rounded-lg border border-[#DCE3EB] bg-white overflow-hidden no-print">
          <div className="p-3.5 border-b border-[#DCE3EB] space-y-2.5 bg-[#F8FAFC]">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold text-[#0A2540] uppercase tracking-wider">
                Edificações ({filteredBuildings.length})
              </h2>
              <button
                type="button"
                onClick={handleSelectAllFiltered}
                className="text-[11px] font-medium text-[#1677A8] hover:underline"
              >
                {filteredBuildings.length > 0 &&
                filteredBuildings.every((b) => selectedIds.includes(b.id))
                  ? 'Desmarcar'
                  : 'Selecionar todas'}
              </button>
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar nome, código, cidade..."
                className="flex-1 min-w-0 rounded-md border border-[#DCE3EB] bg-white px-2.5 py-1.5 text-xs text-[#0A2540]"
              />
              <select
                value={ufFilter}
                onChange={(e) => setUfFilter(e.target.value)}
                aria-label="Filtrar por UF"
                className="rounded-md border border-[#DCE3EB] bg-white px-2 py-1.5 text-xs font-mono text-[#0A2540]"
              >
                <option value="ALL">UF</option>
                {availableUfs.map((uf) => (
                  <option key={uf} value={uf}>
                    {uf}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="max-h-[580px] overflow-y-auto divide-y divide-[#F1F5F9]">
            {filteredBuildings.map((b) => {
              const a = assessments[b.id];
              const m = a ? computeRiskMetrics(b, a) : null;
              const isChecked = selectedIds.includes(b.id);
              const isActive = b.id === activeBuildingId;
              const isDirty = dirtyIds.has(b.id);
              const riskMeta = m ? RISK_LEVEL_META[m.riskLevel] : null;
              return (
                <div
                  key={b.id}
                  className={`flex items-start gap-2.5 p-3 transition-colors cursor-pointer ${
                    isActive ? 'bg-[#E0F2FE]/45 border-l-2 border-l-[#1677A8]' : 'hover:bg-[#F3F6F9]'
                  }`}
                  onClick={() => setActiveBuildingId(b.id)}
                >
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onClick={(e) => e.stopPropagation()}
                    onChange={() => handleToggleSelect(b.id)}
                    aria-label={`Incluir ${b.name} no PDF`}
                    className="mt-1 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-mono text-[10.5px] font-semibold text-[#687786]">
                        {b.code} · {b.state}
                      </span>
                      {m && riskMeta && (
                        <span
                          className="text-[10.5px] font-bold font-mono tabular-nums"
                          style={{ color: riskMeta.colorHex }}
                        >
                          {m.riskScore}/100
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-semibold text-[#0A2540] truncate">
                      {b.name}
                      {isDirty && <span className="ml-1 text-[#B45309]">*</span>}
                    </p>
                    <p className="text-[11px] text-[#687786] truncate">
                      {clientMap.get(b.clientId)?.name ?? b.city}
                    </p>
                    {m && riskMeta && (
                      <div className="mt-1 flex items-center justify-between text-[10px]">
                        <span style={{ color: riskMeta.colorHex }} className="font-semibold">
                          {riskMeta.label} (P{m.probability}×S{m.severity})
                        </span>
                        <span className="font-mono text-[#475569] tabular-nums">
                          {m.compliancePct}% OK
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="px-3.5 py-2 border-t border-[#DCE3EB] text-[10.5px] text-[#687786] bg-[#F8FAFC]">
            Marque as caixas para gerar relatório individual ou consolidado de múltiplas edificações.
          </p>
        </aside>

        {/* Right: Active Building Risk Studio + Printable Summary */}
        {activeBuilding && activeAssessment && activeMetrics ? (
          <div className="space-y-5 min-w-0">
            {/* Building Banner + Inner Tabs */}
            <div className="rounded-lg border border-[#DCE3EB] bg-white p-4 sm:p-5 space-y-4 no-print">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-xs font-semibold text-[#1677A8]">
                    {activeBuilding.code} ·{' '}
                    {BRAZIL_STATES.find((s) => s.uf === activeBuilding.state)?.agency ??
                      activeBuilding.state}{' '}
                    ({activeBuilding.city}/{activeBuilding.state})
                  </p>
                  <h2 className="text-lg font-bold text-[#0A2540] truncate">
                    {activeBuilding.name}
                  </h2>
                  <p className="text-xs text-[#687786] mt-0.5">
                    {OCCUPANCY_GROUPS.find((g) => g.code === activeBuilding.occupancyGroup)?.label ??
                      `Grupo ${activeBuilding.occupancyGroup}`}{' '}
                    · {activeBuilding.builtAreaM2.toLocaleString('pt-BR')} m² · H ={' '}
                    {activeBuilding.heightM} m · {activeBuilding.floorsCount} pav. ·{' '}
                    {activeBuilding.estimatedPopulation.toLocaleString('pt-BR')} pessoas
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {canEdit && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSaveCurrent()}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                        dirtyIds.has(activeBuilding.id)
                          ? 'bg-[#047857] text-white hover:bg-[#065F46]'
                          : 'border border-[#DCE3EB] bg-white text-[#0A2540] hover:bg-[#F3F6F9]'
                      }`}
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>
                        {saving
                          ? 'Salvando...'
                          : dirtyIds.has(activeBuilding.id)
                          ? 'Salvar alterações'
                          : 'Salvo'}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {/* Navigation Tabs */}
              <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#F3F6F9] border border-[#DCE3EB]">
                {(
                  [
                    { id: 'matrix', label: 'Matriz 5×5 & Parâmetros' },
                    {
                      id: 'checklist',
                      label: `Checklist (${activeMetrics.conformeCount}/${activeMetrics.applicableCount})`,
                    },
                    {
                      id: 'actions',
                      label: `Plano de Ação (${activeAssessment.actionPlan.length})`,
                    },
                    { id: 'pdf', label: 'Configurar & Prévia PDF' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setInnerTab(tab.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      innerTab === tab.id
                        ? 'bg-white text-[#0A2540] shadow-xs font-semibold'
                        : 'text-[#475569] hover:text-[#0A2540]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* TAB 1: MATRIX 5x5 & PARAMETERS */}
            {innerTab === 'matrix' && (
              <div className="grid lg:grid-cols-12 gap-5 no-print">
                {/* 5x5 Interactive Matrix */}
                <section className="lg:col-span-6 rounded-lg border border-[#DCE3EB] bg-white p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-[#0A2540]">
                        Matriz de Risco 5 × 5 (Probabilidade × Severidade)
                      </h3>
                      <p className="text-xs text-[#687786]">
                        Clique em uma célula para ajustar manualmente, ou use o cálculo automático.
                      </p>
                    </div>
                    {(activeAssessment.probabilityOverride !== null ||
                      activeAssessment.severityOverride !== null) &&
                      canEdit && (
                        <button
                          type="button"
                          onClick={() =>
                            updateActiveAssessment((p) => ({
                              ...p,
                              probabilityOverride: null,
                              severityOverride: null,
                            }))
                          }
                          className="text-[11px] font-medium text-[#1677A8] hover:underline shrink-0"
                        >
                          Voltar ao automático
                        </button>
                      )}
                  </div>

                  <div className="overflow-x-auto">
                    <div className="grid grid-cols-[54px_repeat(5,minmax(44px,1fr))] gap-1 text-center text-xs">
                      <div />
                      {[1, 2, 3, 4, 5].map((s) => (
                        <div key={s} className="pb-1">
                          <span className="font-mono font-bold text-[#0A2540]">S{s}</span>
                          <span className="block text-[9.5px] text-[#687786] truncate">
                            {SEV_LABELS[s]}
                          </span>
                        </div>
                      ))}

                      {[5, 4, 3, 2, 1].map((p) => (
                        <React.Fragment key={p}>
                          <div className="flex flex-col justify-center pr-1.5 text-right">
                            <span className="font-mono font-bold text-[#0A2540]">P{p}</span>
                            <span className="text-[9.5px] text-[#687786] truncate">
                              {PROB_LABELS[p]}
                            </span>
                          </div>
                          {[1, 2, 3, 4, 5].map((s) => {
                            const lvl = getMatrixCellLevel(p, s);
                            const isCurrent =
                              activeMetrics.probability === p && activeMetrics.severity === s;
                            return (
                              <button
                                key={`${p}-${s}`}
                                type="button"
                                disabled={!canEdit}
                                onClick={() =>
                                  updateActiveAssessment((prev) => ({
                                    ...prev,
                                    probabilityOverride: p,
                                    severityOverride: s,
                                  }))
                                }
                                title={`Probabilidade P${p} (${PROB_LABELS[p]}) × Severidade S${s} (${SEV_LABELS[s]}) = ${p * s}`}
                                className={`h-11 rounded font-mono text-xs transition-all flex items-center justify-center ${
                                  MATRIX_CELL_COLORS[lvl]
                                } ${
                                  isCurrent
                                    ? 'ring-2 ring-[#0A2540] font-extrabold scale-[1.03] shadow-sm'
                                    : 'opacity-85 hover:opacity-100'
                                }`}
                              >
                                {p * s}
                              </button>
                            );
                          })}
                        </React.Fragment>
                      ))}
                    </div>
                  </div>

                  {/* Active risk summary strip */}
                  <div
                    className="rounded-md border p-3.5 text-xs space-y-1"
                    style={{
                      backgroundColor: RISK_LEVEL_META[activeMetrics.riskLevel].bgHex,
                      borderColor: RISK_LEVEL_META[activeMetrics.riskLevel].borderHex,
                      color: RISK_LEVEL_META[activeMetrics.riskLevel].colorHex,
                    }}
                  >
                    <div className="flex items-center justify-between font-bold">
                      <span>
                        {activeMetrics.riskLabel} · Índice {activeMetrics.riskScore}/100
                      </span>
                      <span className="font-mono">
                        P{activeMetrics.probability}×S{activeMetrics.severity} ={' '}
                        {activeMetrics.matrixProduct}/25
                      </span>
                    </div>
                    <p className="text-[11.5px] opacity-90">
                      {RISK_LEVEL_META[activeMetrics.riskLevel].summary}
                    </p>
                  </div>
                </section>

                {/* Weighted Breakdown + Parameters */}
                <section className="lg:col-span-6 rounded-lg border border-[#DCE3EB] bg-white p-5 space-y-4">
                  <h3 className="text-sm font-bold text-[#0A2540]">
                    Decomposição Ponderada do Risco (0–100 pts)
                  </h3>
                  <div className="space-y-3">
                    {activeMetrics.factors.map((f) => {
                      const pct = f.max > 0 ? Math.round((f.score / f.max) * 100) : 0;
                      const barColor =
                        pct >= 70 ? 'bg-[#B91C1C]' : pct >= 45 ? 'bg-[#D97706]' : 'bg-[#1677A8]';
                      return (
                        <div key={f.label} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-[#0A2540]">{f.label}</span>
                            <span className="font-mono font-semibold text-[#475569] tabular-nums">
                              {f.score}/{f.max}
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-[#E2E8F0] overflow-hidden">
                            <div
                              className={`h-full ${barColor} transition-all`}
                              style={{ width: `${Math.max(3, pct)}%` }}
                            />
                          </div>
                          <p className="text-[11px] text-[#687786]">{f.detail}</p>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* Technical Parameters & RT Form */}
                <section className="lg:col-span-12 rounded-lg border border-[#DCE3EB] bg-white p-5 space-y-4">
                  <h3 className="text-sm font-bold text-[#0A2540]">
                    Parâmetros Técnicos e Responsável pela Avaliação
                  </h3>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                    <label className="space-y-1">
                      <span className="font-medium text-[#475569]">Carga de incêndio (MJ/m²)</span>
                      <input
                        type="number"
                        min={50}
                        max={20000}
                        step={10}
                        disabled={!canEdit}
                        value={activeAssessment.fireLoadMjM2}
                        onChange={(e) =>
                          updateActiveAssessment((p) => ({
                            ...p,
                            fireLoadMjM2: Math.max(0, Number(e.target.value) || 0),
                          }))
                        }
                        className="w-full rounded-md border border-[#DCE3EB] px-2.5 py-1.5 font-mono text-[#0A2540]"
                      />
                      <span className="block text-[10.5px] text-[#1677A8] font-medium">
                        Classe: {activeMetrics.fireLoadLabel}
                      </span>
                    </label>
                    <label className="space-y-1 sm:col-span-2 lg:col-span-3">
                      <span className="font-medium text-[#475569]">
                        Fonte da carga de incêndio (norma / levantamento)
                      </span>
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={activeAssessment.fireLoadSource}
                        onChange={(e) =>
                          updateActiveAssessment((p) => ({ ...p, fireLoadSource: e.target.value }))
                        }
                        className="w-full rounded-md border border-[#DCE3EB] px-2.5 py-1.5 text-[#0A2540]"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-medium text-[#475569]">Responsável Técnico</span>
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={activeAssessment.evaluatorName}
                        onChange={(e) =>
                          updateActiveAssessment((p) => ({ ...p, evaluatorName: e.target.value }))
                        }
                        className="w-full rounded-md border border-[#DCE3EB] px-2.5 py-1.5 text-[#0A2540]"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-medium text-[#475569]">Registro CREA / CAU</span>
                      <input
                        type="text"
                        disabled={!canEdit}
                        placeholder="Ex.: CREA-SP 5060123456"
                        value={activeAssessment.evaluatorReg}
                        onChange={(e) =>
                          updateActiveAssessment((p) => ({ ...p, evaluatorReg: e.target.value }))
                        }
                        className="w-full rounded-md border border-[#DCE3EB] px-2.5 py-1.5 font-mono text-[#0A2540]"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-medium text-[#475569]">ART / RRT nº</span>
                      <input
                        type="text"
                        disabled={!canEdit}
                        placeholder="Opcional"
                        value={activeAssessment.artRrtNumber}
                        onChange={(e) =>
                          updateActiveAssessment((p) => ({ ...p, artRrtNumber: e.target.value }))
                        }
                        className="w-full rounded-md border border-[#DCE3EB] px-2.5 py-1.5 font-mono text-[#0A2540]"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-medium text-[#475569]">Data da avaliação</span>
                      <input
                        type="date"
                        disabled={!canEdit}
                        value={activeAssessment.assessmentDate}
                        onChange={(e) =>
                          updateActiveAssessment((p) => ({ ...p, assessmentDate: e.target.value }))
                        }
                        className="w-full rounded-md border border-[#DCE3EB] px-2.5 py-1.5 font-mono text-[#0A2540]"
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap gap-5 pt-2 text-xs text-[#0A2540]">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!canEdit}
                        checked={activeAssessment.brigadeTrained}
                        onChange={(e) =>
                          updateActiveAssessment((p) => ({
                            ...p,
                            brigadeTrained: e.target.checked,
                          }))
                        }
                      />
                      <span>Brigada de incêndio treinada e vigente</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!canEdit}
                        checked={activeAssessment.hasEmergencyPlan}
                        onChange={(e) =>
                          updateActiveAssessment((p) => ({
                            ...p,
                            hasEmergencyPlan: e.target.checked,
                          }))
                        }
                      />
                      <span>Plano de emergência / abandono atualizado</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!canEdit}
                        checked={activeAssessment.hasMaintenanceLog}
                        onChange={(e) =>
                          updateActiveAssessment((p) => ({
                            ...p,
                            hasMaintenanceLog: e.target.checked,
                          }))
                        }
                      />
                      <span>Livro / registro de manutenção preventiva em dia</span>
                    </label>
                  </div>

                  <label className="block space-y-1 text-xs">
                    <span className="font-medium text-[#475569]">
                      Observações conclusivas específicas desta edificação
                    </span>
                    <textarea
                      rows={2}
                      disabled={!canEdit}
                      value={activeAssessment.executiveNotes}
                      onChange={(e) =>
                        updateActiveAssessment((p) => ({ ...p, executiveNotes: e.target.value }))
                      }
                      placeholder="Ex.: Recomendada vistoria prévia na casa de bombas e revisão do protocolo de brigada antes da renovação..."
                      className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-[#0A2540]"
                    />
                  </label>
                </section>
              </div>
            )}

            {/* TAB 2: 14-ITEM COMPLIANCE CHECKLIST */}
            {innerTab === 'checklist' && (
              <section className="rounded-lg border border-[#DCE3EB] bg-white overflow-hidden no-print">
                <div className="px-5 py-3.5 border-b border-[#DCE3EB] flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-[#0A2540]">
                      Checklist de Sistemas e Medidas de Proteção (14 itens)
                    </h3>
                    <p className="text-xs text-[#687786]">
                      Conformidade ponderada: <strong>{activeMetrics.compliancePct}%</strong> ·{' '}
                      {activeMetrics.conformeCount} conforme · {activeMetrics.parcialCount} parcial
                      · {activeMetrics.naoConformeCount} não conforme
                    </p>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={handleSyncActions}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#1677A8] px-3 py-1.5 text-xs font-semibold text-[#1677A8] hover:bg-[#F0F9FF]"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Atualizar plano de ação</span>
                    </button>
                  )}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#DCE3EB] bg-[#F3F6F9]/80 text-[#475569]">
                        <th className="px-4 py-2.5 font-semibold">Sistema / Medida</th>
                        <th className="px-2 py-2.5 text-center font-semibold">Peso</th>
                        <th className="px-3 py-2.5 font-semibold w-44">Situação</th>
                        <th className="px-4 py-2.5 font-semibold">Observações / Evidências</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F5F9]">
                      {activeAssessment.checklist.map((item) => (
                        <tr key={item.key}>
                          <td className="px-4 py-2.5">
                            <p className="font-medium text-[#0A2540]">{item.label}</p>
                            <p className="text-[10.5px] font-mono text-[#687786]">
                              {item.normHint}
                            </p>
                          </td>
                          <td className="px-2 py-2.5 text-center font-mono font-bold text-[#475569]">
                            {item.weight}
                          </td>
                          <td className="px-3 py-2.5">
                            <select
                              disabled={!canEdit}
                              value={item.status}
                              onChange={(e) =>
                                handleChecklistChange(item.key, 'status', e.target.value)
                              }
                              className={`w-full rounded border border-[#DCE3EB] bg-white px-2 py-1 text-xs font-semibold ${CHECKLIST_STATUS_META[item.status].cls}`}
                            >
                              <option value="CONFORME">Conforme</option>
                              <option value="PARCIAL">Parcial / Pendente</option>
                              <option value="NAO_CONFORME">Não conforme</option>
                              <option value="NAO_APLICAVEL">Não aplicável</option>
                            </select>
                          </td>
                          <td className="px-4 py-2.5">
                            <input
                              type="text"
                              disabled={!canEdit}
                              value={item.notes}
                              onChange={(e) =>
                                handleChecklistChange(item.key, 'notes', e.target.value)
                              }
                              placeholder="Registrar constatação, validade ou referência..."
                              className="w-full rounded border border-[#DCE3EB] px-2.5 py-1 text-xs text-[#0A2540]"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* TAB 3: PRIORITIZED ACTION PLAN */}
            {innerTab === 'actions' && (
              <div className="space-y-4 no-print">
                <section className="rounded-lg border border-[#DCE3EB] bg-white overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-[#DCE3EB] flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-[#0A2540]">
                        Plano de Ação Corretivo Priorizado ({activeAssessment.actionPlan.length})
                      </h3>
                      <p className="text-xs text-[#687786]">
                        Gerado automaticamente pelas não conformidades e personalizável para o PDF.
                      </p>
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={handleSyncActions}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#1677A8] px-3 py-1.5 text-xs font-semibold text-[#1677A8] hover:bg-[#F0F9FF]"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Sincronizar com checklist</span>
                      </button>
                    )}
                  </div>

                  {activeAssessment.actionPlan.length === 0 ? (
                    <div className="p-8 text-center text-xs text-[#687786]">
                      <CheckCircle2 className="w-6 h-6 text-[#047857] mx-auto mb-2" />
                      Nenhuma ação corretiva pendente para esta edificação.
                    </div>
                  ) : (
                    <div className="divide-y divide-[#F1F5F9]">
                      {activeAssessment.actionPlan.map((act) => (
                        <div
                          key={act.id}
                          className="p-4 text-xs grid lg:grid-cols-12 gap-3 items-start"
                        >
                          <div className="lg:col-span-6 space-y-1">
                            <div className="flex items-center gap-2">
                              <span
                                className="font-mono text-[10.5px] font-bold uppercase"
                                style={{
                                  color: `rgb(${PRIORITY_META[act.priority].rgb.join(',')})`,
                                }}
                              >
                                {PRIORITY_META[act.priority].label} · {act.deadlineDays}d
                              </span>
                              <span className="text-[10.5px] font-mono text-[#687786]">
                                {act.normRef}
                              </span>
                            </div>
                            <p className="font-semibold text-[#0A2540]">{act.title}</p>
                            <p className="text-[#475569] leading-relaxed">{act.recommendation}</p>
                          </div>
                          <div className="lg:col-span-3">
                            <label className="text-[10px] text-[#687786] block">Responsável</label>
                            <input
                              type="text"
                              disabled={!canEdit}
                              value={act.owner}
                              onChange={(e) =>
                                updateActiveAssessment((p) => ({
                                  ...p,
                                  actionPlan: p.actionPlan.map((x) =>
                                    x.id === act.id ? { ...x, owner: e.target.value } : x
                                  ),
                                }))
                              }
                              className="mt-0.5 w-full rounded border border-[#DCE3EB] px-2 py-1 text-xs text-[#0A2540]"
                            />
                          </div>
                          <div className="lg:col-span-2">
                            <label className="text-[10px] text-[#687786] block">Status</label>
                            <select
                              disabled={!canEdit}
                              value={act.status}
                              onChange={(e) =>
                                updateActiveAssessment((p) => ({
                                  ...p,
                                  actionPlan: p.actionPlan.map((x) =>
                                    x.id === act.id
                                      ? { ...x, status: e.target.value as ActionStatus }
                                      : x
                                  ),
                                }))
                              }
                              className="mt-0.5 w-full rounded border border-[#DCE3EB] bg-white px-2 py-1 text-xs text-[#0A2540]"
                            >
                              <option value="ABERTA">Aberta</option>
                              <option value="EM_ANDAMENTO">Em andamento</option>
                              <option value="CONCLUIDA">Concluída</option>
                            </select>
                          </div>
                          <div className="lg:col-span-1 flex lg:justify-end pt-4">
                            {canEdit && (
                              <button
                                type="button"
                                aria-label="Remover ação"
                                onClick={() =>
                                  updateActiveAssessment((p) => ({
                                    ...p,
                                    actionPlan: p.actionPlan.filter((x) => x.id !== act.id),
                                  }))
                                }
                                className="p-1.5 text-[#687786] hover:text-[#B91C1C] rounded"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {canEdit && (
                  <form
                    onSubmit={handleAddCustomAction}
                    className="rounded-lg border border-[#DCE3EB] bg-white p-4 space-y-3 text-xs"
                  >
                    <h4 className="font-bold text-[#0A2540] flex items-center gap-1.5">
                      <Plus className="w-3.5 h-3.5 text-[#1677A8]" /> Adicionar ação personalizada
                    </h4>
                    <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      <input
                        type="text"
                        required
                        value={newActTitle}
                        onChange={(e) => setNewActTitle(e.target.value)}
                        placeholder="Título da pendência / ação"
                        className="sm:col-span-2 rounded border border-[#DCE3EB] px-2.5 py-1.5 text-[#0A2540]"
                      />
                      <select
                        value={newActPriority}
                        onChange={(e) => setNewActPriority(e.target.value as ActionPriority)}
                        className="rounded border border-[#DCE3EB] bg-white px-2.5 py-1.5 text-[#0A2540]"
                      >
                        <option value="CRITICA">Prioridade: Crítica</option>
                        <option value="ALTA">Prioridade: Alta</option>
                        <option value="MEDIA">Prioridade: Média</option>
                        <option value="BAIXA">Prioridade: Baixa</option>
                      </select>
                      <input
                        type="number"
                        min={1}
                        max={720}
                        value={newActDays}
                        onChange={(e) => setNewActDays(e.target.value)}
                        placeholder="Prazo (dias)"
                        className="rounded border border-[#DCE3EB] px-2.5 py-1.5 font-mono text-[#0A2540]"
                      />
                      <input
                        type="text"
                        value={newActRec}
                        onChange={(e) => setNewActRec(e.target.value)}
                        placeholder="Recomendação técnica detalhada"
                        className="sm:col-span-2 rounded border border-[#DCE3EB] px-2.5 py-1.5 text-[#0A2540]"
                      />
                      <input
                        type="text"
                        value={newActRef}
                        onChange={(e) => setNewActRef(e.target.value)}
                        placeholder="Referência normativa (ex.: IT-22 / NBR 13714)"
                        className="rounded border border-[#DCE3EB] px-2.5 py-1.5 text-[#0A2540]"
                      />
                      <input
                        type="text"
                        value={newActOwner}
                        onChange={(e) => setNewActOwner(e.target.value)}
                        placeholder="Responsável"
                        className="rounded border border-[#DCE3EB] px-2.5 py-1.5 text-[#0A2540]"
                      />
                    </div>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#102B46] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1677A8]"
                    >
                      <Plus className="w-3.5 h-3.5" /> Incluir ação
                    </button>
                  </form>
                )}
              </div>
            )}

            {/* TAB 4: PDF GENERATOR OPTIONS */}
            {innerTab === 'pdf' && (
              <section className="rounded-lg border border-[#DCE3EB] bg-white p-5 space-y-4 no-print">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE3EB] pb-3">
                  <div>
                    <h3 className="text-sm font-bold text-[#0A2540] flex items-center gap-2">
                      <ClipboardList className="w-4 h-4 text-[#1677A8]" />
                      Configuração do Relatório PDF A4 ({selectedBundle.length} edificação(ões))
                    </h3>
                    <p className="text-xs text-[#687786]">
                      Gera arquivo .pdf real com capa, logotipo oficial SYGMA, matriz vetorial 5×5,
                      tabelas de conformidade, gráfico comparativo e numeração de páginas.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={generatingPdf || selectedBundle.length === 0}
                    onClick={() => void handleGeneratePdf()}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#1677A8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#102B46] disabled:opacity-45"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{generatingPdf ? 'Gerando...' : 'Gerar e Baixar PDF Agora'}</span>
                  </button>
                </div>

                <div className="grid sm:grid-cols-3 gap-3 text-xs">
                  <label className="space-y-1 sm:col-span-2">
                    <span className="font-medium text-[#475569]">Título do relatório</span>
                    <input
                      type="text"
                      value={pdfOptions.reportTitle}
                      onChange={(e) =>
                        setPdfOptions((p) => ({ ...p, reportTitle: e.target.value }))
                      }
                      className="w-full rounded-md border border-[#DCE3EB] px-2.5 py-1.5 text-[#0A2540]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-[#475569]">Código do documento</span>
                    <input
                      type="text"
                      value={pdfOptions.reportCode}
                      onChange={(e) =>
                        setPdfOptions((p) => ({ ...p, reportCode: e.target.value }))
                      }
                      className="w-full rounded-md border border-[#DCE3EB] px-2.5 py-1.5 font-mono text-[#0A2540]"
                    />
                  </label>
                  <label className="space-y-1 sm:col-span-3">
                    <span className="font-medium text-[#475569]">
                      Representante do cliente / proprietário (quadro de assinaturas)
                    </span>
                    <input
                      type="text"
                      value={pdfOptions.clientRepresentative}
                      onChange={(e) =>
                        setPdfOptions((p) => ({ ...p, clientRepresentative: e.target.value }))
                      }
                      placeholder="Ex.: Diretoria de Operações / Síndico / Gestor Predial"
                      className="w-full rounded-md border border-[#DCE3EB] px-2.5 py-1.5 text-[#0A2540]"
                    />
                  </label>
                  <label className="space-y-1 sm:col-span-3">
                    <span className="font-medium text-[#475569]">
                      Parecer executivo geral (opcional — aparece no resumo consolidado)
                    </span>
                    <textarea
                      rows={3}
                      value={pdfOptions.generalConclusion}
                      onChange={(e) =>
                        setPdfOptions((p) => ({ ...p, generalConclusion: e.target.value }))
                      }
                      placeholder="Escreva a síntese executiva para diretoria ou cliente contratante..."
                      className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-[#0A2540]"
                    />
                  </label>
                </div>

                <div>
                  <p className="text-xs font-semibold text-[#0A2540] mb-2">
                    Seções incluídas no PDF:
                  </p>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs text-[#334155]">
                    {(
                      [
                        ['includeCover', 'Capa executiva ilustrada'],
                        ['includePortfolioSummary', 'Resumo e gráfico comparativo'],
                        ['includeRiskMatrix', 'Matriz vetorial 5×5 + fatores'],
                        ['includeChecklist', 'Checklist de 14 sistemas'],
                        ['includeReformsAndRisks', 'Riscos especiais e reformas'],
                        ['includeActionPlan', 'Plano de ação corretivo'],
                        ['includeSignatures', 'Nota técnica e assinaturas'],
                      ] as const
                    ).map(([key, label]) => (
                      <label
                        key={key}
                        className="inline-flex items-center gap-2 rounded border border-[#DCE3EB] bg-[#F8FAFC] px-3 py-2 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={pdfOptions[key]}
                          onChange={(e) =>
                            setPdfOptions((p) => ({ ...p, [key]: e.target.checked }))
                          }
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </section>
            )}

            {/* Printable A4 Live Preview (always visible when printing or on pdf tab) */}
            <article
              className={`print-container print-force-light rounded-lg border border-[#DCE3EB] bg-white p-6 space-y-5 ${
                innerTab === 'pdf' ? 'block' : 'hidden print:block'
              }`}
            >
              <header className="border-b-2 border-[#102B46] pb-3 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[10.5px] font-mono font-bold text-[#1677A8] uppercase">
                    SYGMA FIRE COMPLIANCE AI · {activeOrg?.tradeName ?? 'SYGMA AIS'}
                  </p>
                  <h3 className="text-lg font-bold text-[#0A2540]">{pdfOptions.reportTitle}</h3>
                  <p className="text-xs text-[#475569]">
                    {selectedBundle.length} edificação(ões) selecionada(s) · Emitido em{' '}
                    {new Date().toLocaleDateString('pt-BR')}
                  </p>
                </div>
                <div className="text-right font-mono text-[11px] text-[#475569]">
                  <p>{pdfOptions.reportCode}</p>
                  <p>RT: {activeAssessment.evaluatorName}</p>
                </div>
              </header>

              <table className="w-full text-left border-collapse text-xs border border-[#DCE3EB]">
                <thead>
                  <tr className="bg-[#102B46] text-white">
                    <th className="px-2.5 py-2">Código</th>
                    <th className="px-2.5 py-2">Edificação / UF</th>
                    <th className="px-2.5 py-2 text-right">Área (m²)</th>
                    <th className="px-2.5 py-2 text-center">Carga</th>
                    <th className="px-2.5 py-2 text-center">Conf.</th>
                    <th className="px-2.5 py-2 text-center">Matriz</th>
                    <th className="px-2.5 py-2 text-center">Risco</th>
                    <th className="px-2.5 py-2 text-center">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {selectedBundle.map(({ building, assessment, metrics }) => (
                    <tr key={building.id}>
                      <td className="px-2.5 py-1.5 font-mono font-semibold text-[#0A2540]">
                        {building.code}
                      </td>
                      <td className="px-2.5 py-1.5 text-[#0A2540]">
                        {building.name} ({building.state})
                      </td>
                      <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                        {building.builtAreaM2.toLocaleString('pt-BR')}
                      </td>
                      <td className="px-2.5 py-1.5 text-center font-mono">
                        {assessment.fireLoadMjM2} MJ/m²
                      </td>
                      <td className="px-2.5 py-1.5 text-center font-mono font-bold">
                        {metrics.compliancePct}%
                      </td>
                      <td className="px-2.5 py-1.5 text-center font-mono">
                        P{metrics.probability}×S{metrics.severity}
                      </td>
                      <td
                        className="px-2.5 py-1.5 text-center font-bold"
                        style={{ color: RISK_LEVEL_META[metrics.riskLevel].colorHex }}
                      >
                        {metrics.riskScore}/100 ({metrics.riskLevel})
                      </td>
                      <td className="px-2.5 py-1.5 text-center font-mono">
                        {assessment.actionPlan.filter((a) => a.status !== 'CONCLUIDA').length}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <p className="text-[10.5px] text-[#687786] italic border-t border-[#DCE3EB] pt-3 flex items-start gap-2">
                <AlertTriangle className="w-3.5 h-3.5 text-[#B45309] shrink-0 mt-0.5" />
                <span>{RISK_DISCLAIMER}</span>
              </p>
            </article>

            {/* Normative disclaimer bar */}
            <div className="rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-4 py-2.5 text-[11px] text-[#92400E] flex items-start gap-2 no-print">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{RISK_DISCLAIMER}</span>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};
