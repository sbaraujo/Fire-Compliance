import React, { useMemo, useState } from 'react';
import { AlertTriangle, Cpu, FileText, Sparkles, Trash2 } from 'lucide-react';
import { generateUuid } from '../../../core/crypto';
import type { SessionState } from '../../../domain/types';
import { requestAnalyzeMemorial } from '../aiClient';
import { SEVERITY_META, VERIFICATION_META } from '../constants';
import { computeDivergenceMatrix, nextFindingCode, parseMemorialDeterministically } from '../store';
import type {
  AnalyzerProject,
  AuditDiscipline,
  MemorialRecord,
  PlanElement,
  ProjectDocument,
  ProjectFinding,
  SavedCalculation,
} from '../types';

interface MemorialCrossCheckViewProps {
  session: SessionState;
  project: AnalyzerProject;
  documents: ProjectDocument[];
  memorials: MemorialRecord[];
  elements: PlanElement[];
  calculations: SavedCalculation[];
  findings: ProjectFinding[];
  onSaveMemorial: (m: MemorialRecord) => Promise<void>;
  onDeleteMemorial: (id: string) => Promise<void>;
  onCreateFinding: (f: ProjectFinding) => Promise<void>;
  onNotify: (kind: 'success' | 'error' | 'info', msg: string) => void;
  isOnline: boolean;
  canEdit: boolean;
}

export const MemorialCrossCheckView: React.FC<MemorialCrossCheckViewProps> = ({
  session,
  project,
  documents,
  memorials,
  elements,
  calculations,
  findings,
  onSaveMemorial,
  onDeleteMemorial,
  onCreateFinding,
  onNotify,
  isOnline,
  canEdit,
}) => {
  const textualDocs = useMemo(
    () => documents.filter((d) => d.extractedText.trim().length > 20),
    [documents]
  );
  const [selectedDocId, setSelectedDocId] = useState<string>(
    () =>
      textualDocs.find((d) => d.docKind === 'MEMORIAL' || d.docKind === 'CALCULO')?.id ??
      textualDocs[0]?.id ??
      ''
  );
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedDoc = useMemo(
    () => textualDocs.find((d) => d.id === selectedDocId) ?? textualDocs[0] ?? null,
    [textualDocs, selectedDocId]
  );

  const divergences = useMemo(
    () => computeDivergenceMatrix(project, documents, memorials, elements, calculations),
    [project, documents, memorials, elements, calculations]
  );

  const handleExtractOffline = async () => {
    if (!selectedDoc) return;
    setErrorMsg(null);
    const rec = parseMemorialDeterministically({
      organizationId: session.activeOrganizationId,
      projectId: project.id,
      documentId: selectedDoc.id,
      documentName: selectedDoc.fileName,
      revision: selectedDoc.revision,
      text: selectedDoc.extractedText,
    });
    await onSaveMemorial(rec);
    onNotify('success', `Ficha técnica extraída localmente de "${selectedDoc.fileName}".`);
  };

  const handleExtractAi = async () => {
    if (!selectedDoc) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await requestAnalyzeMemorial({
        projectName: project.name,
        stateUf: project.stateUf,
        documentName: selectedDoc.fileName,
        text: selectedDoc.extractedText,
      });
      const rec: MemorialRecord = {
        id: generateUuid(),
        organizationId: session.activeOrganizationId,
        projectId: project.id,
        documentId: selectedDoc.id,
        documentName: selectedDoc.fileName,
        revision: selectedDoc.revision,
        extractionMode: 'GEMINI_AI',
        modelName: res.model,
        summary: res.summary,
        buildingCharacteristics: res.buildingCharacteristics ?? '',
        occupancyAndUse: res.occupancyAndUse ?? '',
        builtAreaM2: typeof res.builtAreaM2 === 'number' ? res.builtAreaM2 : null,
        heightM: typeof res.heightM === 'number' ? res.heightM : null,
        floorsCount: typeof res.floorsCount === 'number' ? res.floorsCount : null,
        estimatedPopulation: typeof res.estimatedPopulation === 'number' ? res.estimatedPopulation : null,
        constructiveFeatures: res.constructiveFeatures ?? '',
        riskClassification: res.riskClassification ?? '',
        fireReserveLiters: typeof res.fireReserveLiters === 'number' ? res.fireReserveLiters : null,
        plannedSystems: res.plannedSystems ?? [],
        sizingCriteria: res.sizingCriteria ?? [],
        specifiedMaterials: res.specifiedMaterials ?? [],
        declaredEquipment: (res.declaredEquipment ?? []).map((e) => ({
          category: e.category.toUpperCase(),
          label: e.label,
          quantity: e.quantity,
          specification: e.specification ?? '',
          floorOrArea: e.floorOrArea ?? 'Geral',
        })),
        citedNorms: (res.citedNorms ?? []).map((n) => ({
          code: n.code,
          title: n.title ?? '',
          jurisdictionHint: n.jurisdictionHint ?? '',
        })),
        calculationParams: res.calculationParams ?? [],
        premises: res.premises ?? [],
        missingInfo: res.missingInfo ?? [],
        limitations: res.limitations,
        extractedAt: new Date().toISOString(),
      };
      await onSaveMemorial(rec);
      onNotify('success', `Memorial "${selectedDoc.fileName}" interpretado com IA.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao interpretar memorial com IA.');
    } finally {
      setBusy(false);
    }
  };

  const promoteDivergenceToFinding = async (div: (typeof divergences)[number]) => {
    const disc: AuditDiscipline =
      div.topic.toLowerCase().includes('hidrante') || div.category.includes('Hidráulica')
        ? 'HIDRANTES'
        : div.topic.toLowerCase().includes('extintor')
        ? 'EXTINTORES'
        : div.topic.toLowerCase().includes('sprinkler')
        ? 'SPRINKLERS'
        : div.topic.toLowerCase().includes('saída')
        ? 'SAIDAS_EMERGENCIA'
        : div.topic.toLowerCase().includes('detector')
        ? 'DETECCAO_ALARME'
        : 'GERAL_DOCUMENTAL';
    const now = new Date().toISOString();
    const planDoc = documents.find((d) => d.docKind === 'PLANTA') ?? null;
    await onCreateFinding({
      id: generateUuid(),
      organizationId: session.activeOrganizationId,
      projectId: project.id,
      code: nextFindingCode(findings),
      revision: project.activeRevision,
      discipline: disc,
      floorLabel: div.location,
      documentId: planDoc?.id ?? null,
      documentName: div.sourceDoc,
      pageNumber: planDoc ? 1 : null,
      coord: planDoc ? { x: 0.5, y: 0.5 } : null,
      element: div.topic,
      description: `Confrontação Memorial × Planta: Memorial declara "${div.memorialValue}"; plantas/sistema apresentam "${div.plansOrSystemValue}".`,
      evidence: div.evidence,
      normReference: `Coerência documental (${project.stateUf})`,
      criterion: `DIV-PROMOTED-${div.id}`,
      severity: div.severity,
      verificationStatus: div.verificationStatus,
      epistemicType: 'FATO_DOCUMENTAL',
      consequence: 'Inconsistência sujeita a exigência/notificação na análise do Corpo de Bombeiros.',
      recommendation: div.recommendation,
      priority: div.severity === 'CRITICA' ? 'IMEDIATA' : div.severity === 'ALTA' ? 'ALTA' : 'MEDIA',
      status: 'ABERTA',
      designerResponse: '',
      responsible: project.technicalResponsible,
      source: 'DETERMINISTIC_ENGINE',
      createdAt: now,
      updatedAt: now,
    });
    onNotify('success', `Divergência "${div.topic}" registrada como ocorrência.`);
  };

  return (
    <div className="space-y-6">
      {/* Extraction Bar */}
      <div className="rounded-lg border border-[#DCE3EB] bg-white p-5 space-y-4">
        <div>
          <h2 className="text-base font-display font-bold text-[#102B46]">
            Análise Inteligente de Memoriais &amp; Confrontação com Plantas
          </h2>
          <p className="text-xs text-[#687786] mt-0.5">
            Extraia características construtivas, ocupação, área, altura, população, equipamentos, RTI e normas citadas, e confronte automaticamente com os desenhos e cálculos.
          </p>
        </div>

        {textualDocs.length === 0 ? (
          <div className="rounded-md border border-[#CBD5E1] bg-[#F8FAFC] p-4 text-xs text-[#475569]">
            Nenhum documento com texto extraído disponível. Importe um memorial (PDF, DOCX, TXT, XLSX ou CSV) na <strong>Bancada 3 Painéis</strong>.
          </div>
        ) : (
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[240px]">
              <label className="block text-xs font-medium text-[#334155] mb-1">Documento do projeto</label>
              <select
                value={selectedDoc?.id ?? ''}
                onChange={(e) => setSelectedDocId(e.target.value)}
                className="w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0A2540]"
              >
                {textualDocs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.fileName} ({d.format} · {d.revision} · {d.extractedText.length.toLocaleString('pt-BR')} chars)
                  </option>
                ))}
              </select>
            </div>
            {canEdit && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy || !isOnline}
                  onClick={() => void handleExtractAi()}
                  className="rounded-md bg-[#102B46] text-white px-3.5 py-2 text-xs font-semibold hover:bg-[#1677A8] disabled:opacity-45 flex items-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#00B4D8]" />
                  {busy ? 'Interpretando...' : 'Interpretar com IA'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleExtractOffline()}
                  className="rounded-md border border-[#CBD5E1] bg-white text-[#0A2540] px-3 py-2 text-xs font-medium hover:bg-[#F3F6F9] flex items-center gap-1.5"
                >
                  <Cpu className="w-3.5 h-3.5 text-[#1677A8]" /> Parser Local (Offline)
                </button>
              </div>
            )}
          </div>
        )}

        {errorMsg && (
          <div className="rounded-md border border-[#B91C1C]/35 bg-[#FEF2F2] p-3 text-xs text-[#991B1B]">
            {errorMsg}
          </div>
        )}
      </div>

      {/* Divergence Matrix (Section 5.1) */}
      <div className="rounded-lg border border-[#DCE3EB] bg-white overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#DCE3EB] bg-[#F8FAFC] flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-[#102B46] flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[#D97706]" /> Matriz de Divergências (Memorial × Plantas × Cálculos)
            </h3>
            <p className="text-[11px] text-[#687786]">
              Confronto determinístico em tempo real entre fichas de memorial, símbolos em planta, cálculos de RTI e jurisdição {project.stateUf}.
            </p>
          </div>
          <span className="font-mono text-xs font-bold text-[#102B46] tabular-nums">
            {divergences.length} divergência(s)
          </span>
        </div>

        {divergences.length === 0 ? (
          <div className="p-6 text-center text-xs text-[#687786]">
            {memorials.length === 0
              ? 'Extraia ao menos um memorial acima para gerar a matriz de divergências.'
              : 'Nenhuma divergência automática detectada com os dados atualmente extraídos e validados.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-[#102B46] text-white text-[11px]">
                  <th className="px-3 py-2.5 font-semibold">Item / Tópico</th>
                  <th className="px-3 py-2.5 font-semibold">Memorial</th>
                  <th className="px-3 py-2.5 font-semibold">Plantas / Sistema</th>
                  <th className="px-3 py-2.5 font-semibold">Origem / Local</th>
                  <th className="px-3 py-2.5 font-semibold">Gravidade / Status</th>
                  <th className="px-3 py-2.5 font-semibold">Recomendação</th>
                  {canEdit && <th className="px-3 py-2.5 font-semibold text-right">Ação</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {divergences.map((d) => {
                  const sev = SEVERITY_META[d.severity];
                  return (
                    <tr key={d.id} className="hover:bg-[#F8FAFC] align-top">
                      <td className="px-3 py-2.5">
                        <p className="font-semibold text-[#0A2540]">{d.topic}</p>
                        <p className="text-[10.5px] text-[#687786]">{d.category}</p>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-[#0A2540]">{d.memorialValue}</td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-[#B91C1C]">{d.plansOrSystemValue}</td>
                      <td className="px-3 py-2.5 text-[11px] text-[#475569]">
                        <p>{d.sourceDoc}</p>
                        <p className="text-[10px] text-[#687786]">{d.location}</p>
                      </td>
                      <td className="px-3 py-2.5 text-[11px]">
                        <span className={`font-bold ${sev.text}`}>{sev.label.toUpperCase()}</span>
                        <p className="text-[10px] text-[#687786]">{VERIFICATION_META[d.verificationStatus].short}</p>
                      </td>
                      <td className="px-3 py-2.5 text-[11px] text-[#334155] max-w-xs">{d.recommendation}</td>
                      {canEdit && (
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => void promoteDivergenceToFinding(d)}
                            className="text-[11px] font-semibold text-[#1677A8] hover:underline"
                          >
                            + Ocorrência
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Extracted Structured Technical Sheets */}
      {memorials.map((m) => (
        <div key={m.id} className="rounded-lg border border-[#DCE3EB] bg-white p-5 space-y-4">
          <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] pb-3">
            <div>
              <p className="text-xs font-mono text-[#1677A8]">
                {m.extractionMode === 'GEMINI_AI' ? 'Extração IA (Gemini)' : 'Parser Local Offline'} · {m.revision} ·{' '}
                {new Date(m.extractedAt).toLocaleString('pt-BR')}
              </p>
              <h3 className="text-sm font-bold text-[#102B46] flex items-center gap-1.5 mt-0.5">
                <FileText className="w-4 h-4 text-[#1677A8]" /> Ficha Técnica — {m.documentName}
              </h3>
            </div>
            {canEdit && (
              <button
                type="button"
                onClick={() => void onDeleteMemorial(m.id)}
                className="text-[#94A3B8] hover:text-[#B91C1C] p-1"
                title="Remover ficha"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>

          <p className="text-xs text-[#334155] leading-relaxed">{m.summary}</p>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
            <div className="rounded border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
              <span className="text-[10.5px] text-[#687786]">Área construída</span>
              <p className="font-mono font-bold text-[#0A2540] mt-0.5">
                {m.builtAreaM2 !== null ? `${m.builtAreaM2.toLocaleString('pt-BR')} m²` : 'N/I'}
              </p>
            </div>
            <div className="rounded border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
              <span className="text-[10.5px] text-[#687786]">Altura</span>
              <p className="font-mono font-bold text-[#0A2540] mt-0.5">
                {m.heightM !== null ? `${m.heightM.toFixed(2)} m` : 'N/I'}
              </p>
            </div>
            <div className="rounded border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
              <span className="text-[10.5px] text-[#687786]">Pavimentos</span>
              <p className="font-mono font-bold text-[#0A2540] mt-0.5">
                {m.floorsCount !== null ? m.floorsCount : 'N/I'}
              </p>
            </div>
            <div className="rounded border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
              <span className="text-[10.5px] text-[#687786]">População</span>
              <p className="font-mono font-bold text-[#0A2540] mt-0.5">
                {m.estimatedPopulation !== null ? `${m.estimatedPopulation} pess.` : 'N/I'}
              </p>
            </div>
            <div className="rounded border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
              <span className="text-[10.5px] text-[#687786]">RTI declarada</span>
              <p className="font-mono font-bold text-[#0A2540] mt-0.5">
                {m.fireReserveLiters !== null ? `${m.fireReserveLiters.toLocaleString('pt-BR')} L` : 'N/I'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div>
              <p className="font-semibold text-[#102B46] mb-1">Equipamentos declarados ({m.declaredEquipment.length})</p>
              {m.declaredEquipment.length === 0 ? (
                <p className="text-[#687786]">Nenhum quantitativo extraído.</p>
              ) : (
                <ul className="space-y-1 text-[#334155]">
                  {m.declaredEquipment.map((eq, i) => (
                    <li key={i} className="flex justify-between border-b border-[#F1F5F9] pb-1">
                      <span>{eq.label} <span className="text-[#687786] text-[10.5px]">({eq.category})</span></span>
                      <span className="font-mono font-bold">{eq.quantity} un.</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="space-y-3">
              <div>
                <p className="font-semibold text-[#102B46] mb-1">Sistemas previstos</p>
                <p className="text-[#334155]">{m.plannedSystems.join(' · ') || 'Nenhum identificado'}</p>
              </div>
              <div>
                <p className="font-semibold text-[#102B46] mb-1">Normas citadas ({m.citedNorms.length})</p>
                <p className="font-mono text-[11px] text-[#334155]">
                  {m.citedNorms.map((n) => n.code).join(' · ') || 'Nenhuma identificada'}
                </p>
              </div>
              {m.missingInfo.length > 0 && (
                <div>
                  <p className="font-semibold text-[#B45309] mb-1">Informações ausentes / confirmar</p>
                  <ul className="list-disc pl-4 text-[11px] text-[#92400E] space-y-0.5">
                    {m.missingInfo.map((mi, i) => (
                      <li key={i}>{mi}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>

          <p className="text-[10.5px] text-[#687786] italic border-t border-[#F1F5F9] pt-2">{m.limitations}</p>
        </div>
      ))}
    </div>
  );
};
