import React, { useMemo } from 'react';
import {
  ArrowRight,
  ClipboardCheck,
  Crosshair,
  FileDiff,
  FlaskConical,
  Sparkles,
} from 'lucide-react';
import { AUDIT_DISCIPLINES, ENGINEERING_DISCLAIMER, SEVERITY_META } from '../constants';
import { getStateJurisdiction } from '../normsCatalog';
import type { LoadedProjectBundle } from '../store';
import type { ActiveJumpFocus, AnalyzerProject, FindingSeverity, WorkbenchTab } from '../types';

interface OverviewDashboardViewProps {
  project: AnalyzerProject;
  bundle: LoadedProjectBundle;
  onNavigateTab: (tab: WorkbenchTab) => void;
  onJumpToPoint: (focus: ActiveJumpFocus) => void;
  onGenerateDemoPackage: () => Promise<void>;
  onRunDeepAudit: (mode: 'HYBRID' | 'OFFLINE') => Promise<void>;
  isOnline: boolean;
  canEdit: boolean;
  aiBusyLabel: string | null;
}

export const OverviewDashboardView: React.FC<OverviewDashboardViewProps> = ({
  project,
  bundle,
  onNavigateTab,
  onJumpToPoint,
  onGenerateDemoPackage,
  onRunDeepAudit,
  isOnline,
  canEdit,
  aiBusyLabel,
}) => {
  const state = getStateJurisdiction(project.stateUf);
  const openFindings = useMemo(
    () => bundle.findings.filter((f) => f.status === 'ABERTA' || f.status === 'EM_REVISAO'),
    [bundle.findings]
  );
  const resolvedFindings = useMemo(
    () => bundle.findings.filter((f) => f.status === 'RESOLVIDA' || f.status === 'JUSTIFICADA'),
    [bundle.findings]
  );

  const severityCounts = useMemo(() => {
    const map: Record<FindingSeverity, number> = {
      CRITICA: 0,
      ALTA: 0,
      MEDIA: 0,
      BAIXA: 0,
      INFORMATIVA: 0,
    };
    for (const f of openFindings) map[f.severity]++;
    return map;
  }, [openFindings]);

  const planDocs = bundle.documents.filter((d) => d.docKind === 'PLANTA');
  const calibratedPlans = planDocs.filter((d) => bundle.calibrations.some((c) => c.documentId === d.id)).length;
  const activeElements = bundle.elements.filter((e) => e.validationStatus !== 'REJEITADO');
  const validatedElements = activeElements.filter(
    (e) => e.validationStatus === 'CONFIRMADO' || e.validationStatus === 'CORRIGIDO'
  ).length;

  // Completion score computed strictly from real checklist milestones (no arbitrary fake score!)
  const completionPct = useMemo(() => {
    let points = 0;
    if (bundle.documents.length > 0) points += 20;
    if (planDocs.length > 0 && calibratedPlans === planDocs.length) points += 20;
    else if (calibratedPlans > 0) points += 10;
    if (bundle.memorials.length > 0) points += 20;
    if (activeElements.length > 0 && validatedElements === activeElements.length) points += 15;
    else if (activeElements.length > 0) points += 7;
    if (bundle.calculations.length > 0) points += 10;
    if (project.lastDeepAuditAt) points += 15;
    return Math.min(100, points);
  }, [bundle.documents.length, planDocs.length, calibratedPlans, bundle.memorials.length, activeElements.length, validatedElements, bundle.calculations.length, project.lastDeepAuditAt]);

  const disciplineMetrics = useMemo(() => {
    return AUDIT_DISCIPLINES.map((disc) => {
      const total = bundle.findings.filter((f) => f.discipline === disc.value).length;
      const open = openFindings.filter((f) => f.discipline === disc.value).length;
      const critical = openFindings.filter((f) => f.discipline === disc.value && f.severity === 'CRITICA').length;
      const resolved = total - open;
      const pct = total === 0 ? (project.lastDeepAuditAt ? 100 : 0) : Math.round((resolved / total) * 100);
      return { disc, total, open, critical, resolved, pct };
    });
  }, [bundle.findings, openFindings, project.lastDeepAuditAt]);

  const floorPending = useMemo(() => {
    const map = new Map<string, number>();
    for (const f of openFindings) {
      const key = f.floorLabel || 'Geral';
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [openFindings]);

  const revisionMetrics = useMemo(() => {
    const revs = Array.from(new Set([...project.revisions, ...bundle.documents.map((d) => d.revision)])).sort();
    return revs.map((rev) => ({
      rev,
      docs: bundle.documents.filter((d) => d.revision === rev).length,
      open: bundle.findings.filter((f) => f.revision === rev && (f.status === 'ABERTA' || f.status === 'EM_REVISAO')).length,
      resolved: bundle.findings.filter((f) => f.revision === rev && (f.status === 'RESOLVIDA' || f.status === 'JUSTIFICADA')).length,
    }));
  }, [project.revisions, bundle.documents, bundle.findings]);

  const preAuditDone = bundle.preAuditItems.filter((i) => i.status === 'CONFORME' || i.status === 'NAO_APLICAVEL').length;
  const maxFloorCount = Math.max(1, ...floorPending.map(([, c]) => c));
  const maxSevCount = Math.max(1, ...Object.values(severityCounts));

  const topPointableFinding = openFindings.find((f) => f.documentId && f.coord) ?? null;

  return (
    <div className="space-y-6">
      {/* Project Technical Identity Strip */}
      <div className="rounded-lg border border-[#DCE3EB] bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-mono text-[#1677A8] font-semibold">
              {project.code} · {state.agency} ({state.uf} — {state.normPrefix}) · {project.activeRevision}
              {project.isDemo && ' · [DEMO]'}
            </p>
            <h2 className="text-lg font-display font-bold text-[#102B46]">{project.name}</h2>
            <p className="text-xs text-[#475569]">
              RT: <strong>{project.technicalResponsible || 'Não informado'}</strong>
              {project.creaReg && ` (${project.creaReg})`}
              {' · '}
              {project.city ? `${project.city}/${project.stateUf}` : project.stateUf}
              {' · '}
              Grupo {project.occupancyGroup}
              {project.occupancyDivision && ` (${project.occupancyDivision})`}
            </p>
            <p className="text-xs font-mono text-[#687786] pt-0.5 tabular-nums">
              Área: {project.builtAreaM2.toLocaleString('pt-BR')} m² · Altura: {project.heightM.toFixed(1)} m ·{' '}
              {project.floorsCount} pav. · Pop.: {project.estimatedPopulation.toLocaleString('pt-BR')} pessoas
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {bundle.documents.length === 0 && canEdit && (
              <button
                type="button"
                onClick={() => void onGenerateDemoPackage()}
                className="rounded-md border border-[#102B46]/30 bg-white px-3 py-2 text-xs font-semibold text-[#102B46] hover:bg-[#F3F6F9] flex items-center gap-1.5"
              >
                <FlaskConical className="w-3.5 h-3.5 text-[#1677A8]" /> Carregar Projeto Exemplo [DEMO]
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigateTab('workbench')}
              className="rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-semibold text-[#0A2540] hover:bg-[#F3F6F9] flex items-center gap-1.5"
            >
              Abrir Bancada 3 Painéis <ArrowRight className="w-3.5 h-3.5" />
            </button>
            {canEdit && (
              <button
                type="button"
                disabled={Boolean(aiBusyLabel)}
                onClick={() => void onRunDeepAudit(isOnline ? 'HYBRID' : 'OFFLINE')}
                className="rounded-md bg-[#102B46] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1677A8] disabled:opacity-45 flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#00B4D8]" />
                {aiBusyLabel ? aiBusyLabel : isOnline ? 'AI Project Deep Audit' : 'Auditoria Offline'}
              </button>
            )}
          </div>
        </div>

        {/* Completion Progress Bar */}
        <div className="mt-4 pt-4 border-t border-[#E2E8F0]">
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="font-medium text-[#334155]">Progresso de análise técnica do projeto</span>
            <span className="font-mono font-bold text-[#102B46] tabular-nums">{completionPct}%</span>
          </div>
          <div className="h-2 rounded-full bg-[#E2E8F0] overflow-hidden">
            <div className="h-full bg-[#00B4D8] transition-all" style={{ width: `${completionPct}%` }} />
          </div>
          <p className="text-[11px] text-[#687786] mt-1.5">
            {bundle.documents.length} doc(s) · {calibratedPlans}/{planDocs.length} planta(s) calibrada(s) ·{' '}
            {bundle.memorials.length} memorial(is) extraído(s) · {validatedElements}/{activeElements.length} símbolo(s) validado(s) ·{' '}
            {bundle.calculations.length} cálculo(s) salvo(s)
          </p>
        </div>
      </div>

      {/* 5 Core KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="rounded-lg border border-[#DCE3EB] bg-white p-4">
          <p className="text-xs text-[#687786]">Documentos</p>
          <p className="text-2xl font-display font-bold text-[#102B46] font-mono tabular-nums mt-1">
            {bundle.documents.length}
          </p>
          <p className="text-[11px] text-[#687786] mt-1">{planDocs.length} planta(s) · {bundle.memorials.length} memorial(is)</p>
        </div>
        <div className="rounded-lg border border-[#DCE3EB] bg-white p-4">
          <p className="text-xs text-[#687786]">Críticas abertas</p>
          <p className={`text-2xl font-display font-bold font-mono tabular-nums mt-1 ${severityCounts.CRITICA > 0 ? 'text-[#B91C1C]' : 'text-[#047857]'}`}>
            {severityCounts.CRITICA}
          </p>
          <p className="text-[11px] text-[#687786] mt-1">Prioridade imediata</p>
        </div>
        <div className="rounded-lg border border-[#DCE3EB] bg-white p-4">
          <p className="text-xs text-[#687786]">Altas abertas</p>
          <p className={`text-2xl font-display font-bold font-mono tabular-nums mt-1 ${severityCounts.ALTA > 0 ? 'text-[#C2410C]' : 'text-[#102B46]'}`}>
            {severityCounts.ALTA}
          </p>
          <p className="text-[11px] text-[#687786] mt-1">Não conf. relevantes</p>
        </div>
        <div className="rounded-lg border border-[#DCE3EB] bg-white p-4">
          <p className="text-xs text-[#687786]">Médias / Baixas</p>
          <p className="text-2xl font-display font-bold text-[#B45309] font-mono tabular-nums mt-1">
            {severityCounts.MEDIA + severityCounts.BAIXA}
          </p>
          <p className="text-[11px] text-[#687786] mt-1">{resolvedFindings.length} já resolvida(s)</p>
        </div>
        <div className="rounded-lg border border-[#DCE3EB] bg-white p-4 col-span-2 lg:col-span-1">
          <p className="text-xs text-[#687786]">Pré-Auditoria {state.uf}</p>
          <p className="text-2xl font-display font-bold text-[#1677A8] font-mono tabular-nums mt-1">
            {preAuditDone}/{bundle.preAuditItems.length}
          </p>
          <p className="text-[11px] text-[#687786] mt-1">Itens para protocolo</p>
        </div>
      </div>

      {/* 3 Commercial Differentiators Quick Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => {
            if (topPointableFinding && topPointableFinding.documentId && topPointableFinding.coord) {
              onJumpToPoint({
                documentId: topPointableFinding.documentId,
                pageNumber: topPointableFinding.pageNumber ?? 1,
                x: topPointableFinding.coord.x,
                y: topPointableFinding.coord.y,
                label: `${topPointableFinding.code} — ${topPointableFinding.element}`,
                findingId: topPointableFinding.id,
                detail: topPointableFinding.description,
                severity: topPointableFinding.severity,
                timestamp: Date.now(),
              });
            } else {
              onNavigateTab('workbench');
            }
          }}
          className="text-left rounded-lg border border-[#DCE3EB] bg-white p-4 hover:border-[#1677A8] transition-colors group"
        >
          <div className="flex items-center justify-between">
            <Crosshair className="w-5 h-5 text-[#1677A8]" />
            <ArrowRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#1677A8]" />
          </div>
          <p className="text-sm font-bold text-[#102B46] mt-2">1. IA que aponta na planta</p>
          <p className="text-xs text-[#687786] mt-1 leading-snug">
            {topPointableFinding
              ? `Ir direto para ${topPointableFinding.code} (${topPointableFinding.element}) na pág. ${topPointableFinding.pageNumber ?? 1}.`
              : 'Abra a planta e clique em qualquer ocorrência para centralizar com justificativa.'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('revisions')}
          className="text-left rounded-lg border border-[#DCE3EB] bg-white p-4 hover:border-[#1677A8] transition-colors group"
        >
          <div className="flex items-center justify-between">
            <FileDiff className="w-5 h-5 text-[#00B4D8]" />
            <ArrowRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#1677A8]" />
          </div>
          <p className="text-sm font-bold text-[#102B46] mt-2">2. Comparador de revisões</p>
          <p className="text-xs text-[#687786] mt-1 leading-snug">
            Diff geométrico pixel-a-pixel + delta de símbolos/medições + análise semântica de impacto ({bundle.revisions.length} salva(s)).
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('preaudit')}
          className="text-left rounded-lg border border-[#DCE3EB] bg-white p-4 hover:border-[#1677A8] transition-colors group"
        >
          <div className="flex items-center justify-between">
            <ClipboardCheck className="w-5 h-5 text-[#047857]" />
            <ArrowRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#1677A8]" />
          </div>
          <p className="text-sm font-bold text-[#102B46] mt-2">3. Pré-auditoria para protocolo</p>
          <p className="text-xs text-[#687786] mt-1 leading-snug">
            Checklist estruturado para {state.agency} ({state.uf}) antes do envio oficial do projeto.
          </p>
        </button>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Compliance by Discipline */}
        <div className="rounded-lg border border-[#DCE3EB] bg-white p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#102B46]">Situação por disciplina especializada</h3>
          <div className="space-y-2.5">
            {disciplineMetrics.map(({ disc, total, open, critical, pct }) => (
              <div key={disc.value} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#0A2540] truncate">{disc.label}</span>
                  <span className="font-mono text-[11px] text-[#687786] shrink-0 ml-2 tabular-nums">
                    {total === 0
                      ? project.lastDeepAuditAt
                        ? 'Sem ocorr.'
                        : 'Não analisada'
                      : `${open} aberta(s)${critical > 0 ? ` (${critical} crít.)` : ''} · ${pct}%`}
                  </span>
                </div>
                <div className="h-2 rounded bg-[#E2E8F0] overflow-hidden">
                  <div
                    className="h-full transition-all"
                    style={{
                      width: `${total === 0 ? (project.lastDeepAuditAt ? 100 : 0) : Math.max(4, pct)}%`,
                      backgroundColor: critical > 0 ? '#B91C1C' : open > 0 ? '#D97706' : '#059669',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right Column: Severity + Floor + Revisions */}
        <div className="space-y-6">
          <div className="rounded-lg border border-[#DCE3EB] bg-white p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#102B46]">Ocorrências abertas por gravidade</h3>
            <div className="space-y-2">
              {(['CRITICA', 'ALTA', 'MEDIA', 'BAIXA', 'INFORMATIVA'] as const).map((sev) => {
                const count = severityCounts[sev];
                const meta = SEVERITY_META[sev];
                return (
                  <div key={sev} className="flex items-center gap-3 text-xs">
                    <span className="w-24 text-[#334155] font-medium shrink-0">{meta.label}</span>
                    <div className="flex-1 h-2.5 rounded bg-[#F1F5F9] overflow-hidden">
                      <div
                        className="h-full rounded"
                        style={{
                          width: `${count === 0 ? 0 : Math.max(6, (count / maxSevCount) * 100)}%`,
                          backgroundColor: meta.color,
                        }}
                      />
                    </div>
                    <span className="w-8 text-right font-mono font-bold text-[#0A2540] tabular-nums">{count}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-lg border border-[#DCE3EB] bg-white p-4 space-y-2.5">
              <h4 className="text-xs font-bold text-[#102B46]">Pendências por pavimento</h4>
              {floorPending.length === 0 ? (
                <p className="text-xs text-[#687786]">Nenhuma pendência aberta.</p>
              ) : (
                floorPending.slice(0, 6).map(([floor, cnt]) => (
                  <div key={floor} className="space-y-0.5 text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-[#334155] truncate">{floor}</span>
                      <span className="font-mono font-semibold">{cnt}</span>
                    </div>
                    <div className="h-1.5 rounded bg-[#E2E8F0] overflow-hidden">
                      <div className="h-full bg-[#1677A8]" style={{ width: `${(cnt / maxFloorCount) * 100}%` }} />
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="rounded-lg border border-[#DCE3EB] bg-white p-4 space-y-2.5">
              <h4 className="text-xs font-bold text-[#102B46]">Evolução por revisão</h4>
              {revisionMetrics.map((rm) => (
                <div key={rm.rev} className="flex items-center justify-between text-[11px] border-b border-[#F1F5F9] pb-1 last:border-0">
                  <span className="font-mono font-semibold text-[#102B46]">{rm.rev}</span>
                  <span className="text-[#687786] font-mono tabular-nums">
                    {rm.docs} doc · {rm.open} ab. · {rm.resolved} res.
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <p className="text-[11px] text-[#687786] leading-relaxed">{ENGINEERING_DISCLAIMER}</p>
    </div>
  );
};
