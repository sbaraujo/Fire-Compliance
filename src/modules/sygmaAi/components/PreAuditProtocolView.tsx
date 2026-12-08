import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardCheck, FileDown, Printer } from 'lucide-react';
import { generateStructuredReportPdf, triggerSafeNativePrint } from '../../../core/pdfGenerator';
import { ENGINEERING_DISCLAIMER } from '../constants';
import { getStateJurisdiction } from '../normsCatalog';
import { computeDivergenceMatrix, type LoadedProjectBundle } from '../store';
import type { AnalyzerProject, PreAuditCheckItem } from '../types';

interface PreAuditProtocolViewProps {
  project: AnalyzerProject;
  bundle: LoadedProjectBundle;
  onUpdateItem: (item: PreAuditCheckItem) => Promise<void>;
  canEdit: boolean;
}

export const PreAuditProtocolView: React.FC<PreAuditProtocolViewProps> = ({
  project,
  bundle,
  onUpdateItem,
  canEdit,
}) => {
  const [pdfBusy, setPdfBusy] = useState(false);
  const state = getStateJurisdiction(project.stateUf);
  const planDocs = bundle.documents.filter((d) => d.docKind === 'PLANTA');
  const uncalibratedPlans = planDocs.filter((d) => !bundle.calibrations.some((c) => c.documentId === d.id));
  const pendingAiSymbols = bundle.elements.filter((e) => e.source === 'AI_VISION' && e.validationStatus === 'PENDENTE');
  const openCritical = bundle.findings.filter((f) => f.severity === 'CRITICA' && (f.status === 'ABERTA' || f.status === 'EM_REVISAO'));
  const openHigh = bundle.findings.filter((f) => f.severity === 'ALTA' && (f.status === 'ABERTA' || f.status === 'EM_REVISAO'));
  const wrongStateDivs = useMemo(
    () =>
      computeDivergenceMatrix(project, bundle.documents, bundle.memorials, bundle.elements, bundle.calculations).filter(
        (d) => d.category === 'Jurisdição Normativa'
      ),
    [project, bundle]
  );

  const autoGates = [
    {
      label: 'Registro do Responsável Técnico (CREA/CAU)',
      ok: Boolean(project.technicalResponsible && project.creaReg),
      detail: project.creaReg ? `${project.technicalResponsible} · ${project.creaReg}` : 'Preencha o CREA/CAU nos dados do projeto.',
    },
    {
      label: 'Plantas importadas e calibradas por cota real',
      ok: planDocs.length > 0 && uncalibratedPlans.length === 0,
      detail:
        planDocs.length === 0
          ? 'Nenhuma planta importada.'
          : uncalibratedPlans.length === 0
          ? `Todas as ${planDocs.length} planta(s) calibradas.`
          : `${uncalibratedPlans.length} planta(s) sem calibração de escala.`,
    },
    {
      label: 'Memorial descritivo / cálculo extraído',
      ok: bundle.memorials.length > 0,
      detail: bundle.memorials.length > 0 ? `${bundle.memorials.length} ficha(s) extraída(s).` : 'Extraia o memorial na aba Memoriais.',
    },
    {
      label: `Exclusividade normativa ${state.agency} (${state.uf})`,
      ok: wrongStateDivs.length === 0,
      detail:
        wrongStateDivs.length === 0
          ? 'Nenhuma referência indevida a outro estado detectada.'
          : `${wrongStateDivs.length} citação(ões) de outra UF encontrada(s)!`,
    },
    {
      label: 'Validação humana de símbolos IA',
      ok: pendingAiSymbols.length === 0,
      detail:
        pendingAiSymbols.length === 0
          ? 'Nenhum símbolo IA pendente.'
          : `${pendingAiSymbols.length} símbolo(s) aguardando confirmação/correção.`,
    },
    {
      label: 'Ocorrências CRÍTICAS e ALTAS resolvidas/justificadas',
      ok: openCritical.length === 0 && openHigh.length === 0,
      detail:
        openCritical.length === 0 && openHigh.length === 0
          ? 'Sem pendências críticas ou altas abertas.'
          : `${openCritical.length} crítica(s) e ${openHigh.length} alta(s) em aberto.`,
    },
  ];

  const grouped = useMemo(() => {
    const map = new Map<string, PreAuditCheckItem[]>();
    for (const item of bundle.preAuditItems) {
      const list = map.get(item.group) ?? [];
      list.push(item);
      map.set(item.group, list);
    }
    return Array.from(map.entries());
  }, [bundle.preAuditItems]);

  const doneCount = bundle.preAuditItems.filter((i) => i.status === 'CONFORME' || i.status === 'NAO_APLICAVEL').length;
  const pct = bundle.preAuditItems.length > 0 ? Math.round((doneCount / bundle.preAuditItems.length) * 100) : 0;

  return (
    <div className="space-y-5">
      <div className="rounded-lg border border-[#DCE3EB] bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-mono font-semibold text-[#1677A8]">
              PRÉ-PROTOCOLO ESTADUAL · {state.agency} ({state.name} / {state.uf})
            </p>
            <h2 className="text-base font-display font-bold text-[#102B46] mt-0.5 flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-[#047857]" /> Pré-Auditoria para Protocolo no Corpo de Bombeiros
            </h2>
            <p className="text-xs text-[#687786] mt-0.5">
              Licenciamento típico da UF: {state.typicalLicenseTerms} · Normas: {state.normPrefix}
            </p>
          </div>
          <div className="flex items-center gap-2 no-print">
            <button
              type="button"
              onClick={() => triggerSafeNativePrint()}
              className="rounded-md border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#0A2540] hover:bg-[#F3F6F9] flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" /> Imprimir
            </button>
            <button
              type="button"
              disabled={pdfBusy}
              onClick={async () => {
                setPdfBusy(true);
                try {
                  const statusLabel: Record<PreAuditCheckItem['status'], string> = {
                    CONFIRMAR_CBM: 'Confirmar CBM',
                    CONFORME: 'Verificado / OK',
                    PENDENTE: 'Pendente',
                    NAO_APLICAVEL: 'Não aplicável',
                  };
                  const slug = project.code.replace(/[^A-Za-z0-9_-]/g, '_');
                  await generateStructuredReportPdf({
                    title: 'Pré-Auditoria para Protocolo no Corpo de Bombeiros',
                    subtitle: `${project.name} · ${state.agency} (${state.name}/${state.uf})`,
                    code: 'PRE-PROTOCOLO',
                    revision: project.activeRevision,
                    orgName: `${state.agency} · ${state.uf}`,
                    authorName: project.technicalResponsible || 'Responsável Técnico',
                    authorReg: project.creaReg || undefined,
                    includeCover: false,
                    kpis: [
                      { label: 'Prontidão', value: `${pct}%` },
                      { label: 'Itens verificados', value: `${doneCount}/${bundle.preAuditItems.length}` },
                      { label: 'Portões OK', value: `${autoGates.filter((g) => g.ok).length}/${autoGates.length}` },
                      { label: 'Licenciamento típico', value: state.typicalLicenseTerms },
                    ],
                    sections: [
                      {
                        heading: '1. Verificações Automáticas de Prontidão',
                        table: {
                          headers: ['Critério', 'Situação', 'Detalhe'],
                          rows: autoGates.map((g) => [g.label, g.ok ? 'OK' : 'Atenção', g.detail]),
                        },
                      },
                      ...grouped.map(([groupName, items], idx) => ({
                        heading: `${idx + 2}. ${groupName}`,
                        table: {
                          headers: ['Requisito', 'Ref. Normativa', 'Status', 'Observações'],
                          rows: items.map((it) => [
                            it.requirement,
                            it.normRef,
                            statusLabel[it.status] ?? it.status,
                            it.notes || it.autoHint || '-',
                          ]),
                        },
                      })),
                    ],
                    disclaimer: ENGINEERING_DISCLAIMER,
                    fileName: `SYGMA_PreAuditoria_${slug}_${state.uf}.pdf`,
                  });
                } finally {
                  setPdfBusy(false);
                }
              }}
              className="rounded-md bg-[#1677A8] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#102B46] flex items-center gap-1.5 disabled:opacity-50"
            >
              <FileDown className="w-3.5 h-3.5" /> {pdfBusy ? 'Gerando PDF...' : 'Baixar PDF (A4)'}
            </button>
          </div>
        </div>

        {/* Auto Readiness Gates */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {autoGates.map((g, idx) => (
            <div
              key={idx}
              className={`rounded-md border p-3 text-xs flex items-start gap-2.5 ${
                g.ok ? 'border-[#059669]/35 bg-[#ECFDF5]/70' : 'border-[#D97706]/40 bg-[#FFFBEB]/80'
              }`}
            >
              {g.ok ? (
                <CheckCircle2 className="w-4 h-4 text-[#047857] shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
              )}
              <div>
                <p className="font-semibold text-[#0A2540]">{g.label}</p>
                <p className="text-[11px] text-[#475569] mt-0.5">{g.detail}</p>
              </div>
            </div>
          ))}
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1">
            <span className="font-medium text-[#334155]">Itens do checklist verificados</span>
            <span className="font-mono font-bold text-[#102B46]">{doneCount}/{bundle.preAuditItems.length} ({pct}%)</span>
          </div>
          <div className="h-2 rounded-full bg-[#E2E8F0] overflow-hidden">
            <div className="h-full bg-[#059669] transition-all" style={{ width: `${pct}%` }} />
          </div>
        </div>
      </div>

      {grouped.map(([groupName, items]) => (
        <div key={groupName} className="rounded-lg border border-[#DCE3EB] bg-white overflow-hidden print-avoid-break">
          <div className="px-4 py-2.5 border-b border-[#DCE3EB] bg-[#102B46] text-white text-xs font-bold">
            {groupName}
          </div>
          <div className="divide-y divide-[#E2E8F0]">
            {items.map((item) => (
              <div key={item.id} className="p-4 text-xs grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
                <div className="lg:col-span-6 space-y-1">
                  <p className="font-semibold text-[#0A2540]">{item.requirement}</p>
                  <p className="text-[11px] font-mono text-[#687786]">{item.normRef}</p>
                  <p className="text-[11px] text-[#1677A8]">{item.autoHint}</p>
                </div>
                <div className="lg:col-span-2">
                  <select
                    disabled={!canEdit}
                    value={item.status}
                    onChange={(e) =>
                      void onUpdateItem({
                        ...item,
                        status: e.target.value as PreAuditCheckItem['status'],
                      })
                    }
                    className={`w-full rounded border border-[#CBD5E1] bg-white px-2 py-1.5 text-[11px] font-semibold ${
                      item.status === 'CONFORME'
                        ? 'text-[#047857]'
                        : item.status === 'PENDENTE'
                        ? 'text-[#B91C1C]'
                        : 'text-[#B45309]'
                    }`}
                  >
                    <option value="CONFIRMAR_CBM">Confirmar CBM</option>
                    <option value="CONFORME">Verificado / OK</option>
                    <option value="PENDENTE">Pendente</option>
                    <option value="NAO_APLICAVEL">Não aplicável</option>
                  </select>
                </div>
                <div className="lg:col-span-4">
                  <input
                    type="text"
                    disabled={!canEdit}
                    defaultValue={item.notes}
                    onBlur={(e) => {
                      if (e.target.value !== item.notes) {
                        void onUpdateItem({ ...item, notes: e.target.value });
                      }
                    }}
                    placeholder="Observações / protocolo / anexo..."
                    className="w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 text-[11px]"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}

      <p className="text-[11px] text-[#687786]">{ENGINEERING_DISCLAIMER}</p>
    </div>
  );
};
