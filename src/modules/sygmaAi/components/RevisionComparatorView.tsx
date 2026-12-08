import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileDiff, Sparkles } from 'lucide-react';
import { generateUuid } from '../../../core/crypto';
import type { SessionState } from '../../../domain/types';
import { requestCompareRevisions } from '../aiClient';
import { ELEMENT_CATEGORY_MAP } from '../constants';
import { computeCanvasPixelDiff, renderPdfPageToCanvas } from '../documentProcessor';
import { getProjectDocumentBlob } from '../store';
import type {
  AnalyzerProject,
  PlanElement,
  PlanMeasurement,
  ProjectDocument,
  ProjectFinding,
  RevisionComparisonRecord,
} from '../types';

interface RevisionComparatorViewProps {
  session: SessionState;
  project: AnalyzerProject;
  documents: ProjectDocument[];
  elements: PlanElement[];
  measurements: PlanMeasurement[];
  findings: ProjectFinding[];
  revisions: RevisionComparisonRecord[];
  onSaveComparison: (r: RevisionComparisonRecord) => Promise<void>;
  onNotify: (kind: 'success' | 'error' | 'info', msg: string) => void;
  isOnline: boolean;
  canEdit: boolean;
}

export const RevisionComparatorView: React.FC<RevisionComparatorViewProps> = ({
  session,
  project,
  documents,
  elements,
  measurements,
  findings,
  revisions,
  onSaveComparison,
  onNotify,
  isOnline,
  canEdit,
}) => {
  const visualDocs = useMemo(
    () => documents.filter((d) => d.format === 'PDF' || d.format === 'IMAGE'),
    [documents]
  );

  const [docAId, setDocAId] = useState<string>(() => visualDocs[visualDocs.length - 1]?.id ?? visualDocs[0]?.id ?? '');
  const [docBId, setDocBId] = useState<string>(() => visualDocs[0]?.id ?? '');
  const [pageNum, setPageNum] = useState(1);
  const [viewMode, setViewMode] = useState<'DIFF' | 'SIDE_BY_SIDE'>('DIFF');
  const [diffStats, setDiffStats] = useState<{ diffPercent: number; changedPixels: number; totalPixels: number } | null>(null);
  const [busyRender, setBusyRender] = useState(false);
  const [busyAi, setBusyAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [latestResult, setLatestResult] = useState<RevisionComparisonRecord | null>(revisions[0] ?? null);

  const canvasARef = useRef<HTMLCanvasElement>(null);
  const canvasBRef = useRef<HTMLCanvasElement>(null);
  const canvasDiffRef = useRef<HTMLCanvasElement>(null);

  const docA = visualDocs.find((d) => d.id === docAId) ?? null;
  const docB = visualDocs.find((d) => d.id === docBId) ?? null;

  useEffect(() => {
    if (!docAId && visualDocs.length >= 2) {
      setDocAId(visualDocs[1].id);
      setDocBId(visualDocs[0].id);
    } else if (!docAId && visualDocs.length === 1) {
      setDocAId(visualDocs[0].id);
      setDocBId(visualDocs[0].id);
    }
  }, [visualDocs, docAId]);

  const renderCanvasDoc = async (doc: ProjectDocument, dataUrl: string, canvas: HTMLCanvasElement, page: number) => {
    if (doc.format === 'PDF') {
      await renderPdfPageToCanvas(dataUrl, Math.min(page, doc.pageCount), canvas, 1.15);
    } else {
      await new Promise<void>((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          canvas.width = Math.min(1200, img.naturalWidth || 900);
          canvas.height = Math.round(canvas.width * ((img.naturalHeight || 600) / Math.max(1, img.naturalWidth || 900)));
          const ctx = canvas.getContext('2d');
          ctx?.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve();
        };
        img.onerror = () => reject(new Error('Erro ao carregar imagem'));
        img.src = dataUrl;
      });
    }
  };

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!docA || !docB || !canvasARef.current || !canvasBRef.current || !canvasDiffRef.current) return;
      setBusyRender(true);
      try {
        const [blobA, blobB] = await Promise.all([
          getProjectDocumentBlob(session, docA.id),
          getProjectDocumentBlob(session, docB.id),
        ]);
        if (cancelled || !blobA || !blobB) return;
        await Promise.all([
          renderCanvasDoc(docA, blobA.dataUrl, canvasARef.current, pageNum),
          renderCanvasDoc(docB, blobB.dataUrl, canvasBRef.current, pageNum),
        ]);
        if (cancelled) return;
        const stats = computeCanvasPixelDiff(canvasARef.current, canvasBRef.current, canvasDiffRef.current);
        setDiffStats(stats);
      } catch {
        // ignore transient render error
      } finally {
        if (!cancelled) setBusyRender(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [docA, docB, pageNum, session]);

  const elementDeltas = useMemo(() => {
    if (!docA || !docB) return [];
    const cats = new Set<string>();
    const mapA = new Map<string, number>();
    const mapB = new Map<string, number>();
    for (const el of elements) {
      if (el.validationStatus === 'REJEITADO') continue;
      if (el.documentId === docA.id) {
        cats.add(el.category);
        mapA.set(el.category, (mapA.get(el.category) ?? 0) + 1);
      }
      if (el.documentId === docB.id) {
        cats.add(el.category);
        mapB.set(el.category, (mapB.get(el.category) ?? 0) + 1);
      }
    }
    return Array.from(cats)
      .map((c) => {
        const a = mapA.get(c) ?? 0;
        const b = mapB.get(c) ?? 0;
        return {
          category: c,
          label: ELEMENT_CATEGORY_MAP[c as keyof typeof ELEMENT_CATEGORY_MAP]?.label ?? c,
          countA: a,
          countB: b,
          delta: b - a,
        };
      })
      .sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta));
  }, [docA, docB, elements]);

  const measurementDeltas = useMemo(() => {
    if (!docA || !docB) return [];
    const mA = measurements.filter((m) => m.documentId === docA.id && m.isCalibrated);
    const mB = measurements.filter((m) => m.documentId === docB.id && m.isCalibrated);
    return [
      ...mA.map((m) => ({ rev: docA.revision, label: m.label, tool: m.toolType, meters: m.valueMeters, areaM2: m.areaM2 })),
      ...mB.map((m) => ({ rev: docB.revision, label: m.label, tool: m.toolType, meters: m.valueMeters, areaM2: m.areaM2 })),
    ];
  }, [docA, docB, measurements]);

  const findingStats = useMemo(() => {
    if (!docA || !docB) return null;
    const resolved = findings.filter((f) => f.status === 'RESOLVIDA' || f.status === 'JUSTIFICADA').length;
    const openA = findings.filter((f) => f.revision === docA.revision && f.status === 'ABERTA').length;
    const openB = findings.filter((f) => f.revision === docB.revision && f.status === 'ABERTA').length;
    return { resolved, openA, openB, total: findings.length };
  }, [docA, docB, findings]);

  const handleRunAiCompare = async () => {
    if (!docA || !docB || !canvasARef.current || !canvasBRef.current) return;
    setBusyAi(true);
    setAiError(null);
    try {
      const imgA = canvasARef.current.toDataURL('image/jpeg', 0.8);
      const imgB = canvasBRef.current.toDataURL('image/jpeg', 0.8);
      const res = await requestCompareRevisions({
        projectName: project.name,
        stateUf: project.stateUf,
        revALabel: `${docA.fileName} (${docA.revision})`,
        revBLabel: `${docB.fileName} (${docB.revision})`,
        pixelDiffPercent: diffStats?.diffPercent ?? 0,
        elementDeltas,
        measurementDeltas,
        findingDeltas: findingStats ?? undefined,
        revAImageBase64: imgA,
        revBImageBase64: imgB,
        imageMimeType: 'image/jpeg',
      });
      const rec: RevisionComparisonRecord = {
        id: generateUuid(),
        organizationId: session.activeOrganizationId,
        projectId: project.id,
        revALabel: `${docA.fileName} (${docA.revision})`,
        revBLabel: `${docB.fileName} (${docB.revision})`,
        docAId: docA.id,
        docBId: docB.id,
        pageNumber: pageNum,
        pixelDiffPercent: diffStats?.diffPercent ?? 0,
        summary: res.summary,
        changes: res.changes,
        recalculationTriggers: res.recalculationTriggers,
        limitations: res.limitations,
        createdAt: new Date().toISOString(),
      };
      await onSaveComparison(rec);
      setLatestResult(rec);
      onNotify('success', 'Comparação inteligente de revisões concluída e salva.');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Erro ao comparar revisões com IA.');
    } finally {
      setBusyAi(false);
    }
  };

  if (visualDocs.length < 1) {
    return (
      <div className="rounded-lg border border-[#DCE3EB] bg-white p-8 text-center text-xs text-[#687786]">
        <FileDiff className="w-8 h-8 mx-auto mb-2 text-[#94A3B8]" />
        Importe ao menos duas revisões de plantas (PDF/imagem) ou carregue o pacote <strong>[DEMO]</strong> (que já inclui <strong>Rev. 00</strong> e <strong>Rev. 01</strong>) para comparar alterações.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Controls */}
      <div className="rounded-lg border border-[#DCE3EB] bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-display font-bold text-[#102B46] flex items-center gap-2">
              <FileDiff className="w-4 h-4 text-[#00B4D8]" /> Comparador Inteligente de Revisões
            </h2>
            <p className="text-xs text-[#687786] mt-0.5">
              Sobreponha duas versões de planta com detecção geométrica pixel-a-pixel (<span className="text-[#DC2626] font-semibold">vermelho = removido</span> · <span className="text-[#0284C7] font-semibold">ciano = adicionado</span>) + delta de elementos + análise semântica de impacto.
            </p>
          </div>
          {canEdit && (
            <button
              type="button"
              disabled={!isOnline || busyAi || !docA || !docB}
              onClick={() => void handleRunAiCompare()}
              className="rounded-md bg-[#102B46] text-white px-3.5 py-2 text-xs font-semibold hover:bg-[#1677A8] disabled:opacity-45 flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#00B4D8]" />
              {busyAi ? 'Analisando impacto...' : 'Análise de Impacto com IA'}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end text-xs">
          <div className="md:col-span-4">
            <label className="block text-[11px] font-medium text-[#334155] mb-1">Revisão Anterior (A — vermelho)</label>
            <select
              value={docAId}
              onChange={(e) => setDocAId(e.target.value)}
              className="w-full rounded-md border border-[#CBD5E1] px-2.5 py-1.5"
            >
              {visualDocs.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.revision} · {d.fileName}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-4">
            <label className="block text-[11px] font-medium text-[#334155] mb-1">Revisão Atual (B — ciano)</label>
            <select
              value={docBId}
              onChange={(e) => setDocBId(e.target.value)}
              className="w-full rounded-md border border-[#CBD5E1] px-2.5 py-1.5"
            >
              {visualDocs.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.revision} · {d.fileName}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11px] font-medium text-[#334155] mb-1">Página</label>
            <input
              type="number"
              min={1}
              max={Math.max(docA?.pageCount ?? 1, docB?.pageCount ?? 1)}
              value={pageNum}
              onChange={(e) => setPageNum(Math.max(1, Number(e.target.value)))}
              className="w-full rounded-md border border-[#CBD5E1] px-2.5 py-1.5 font-mono"
            />
          </div>
          <div className="md:col-span-2 flex gap-1">
            <button
              type="button"
              onClick={() => setViewMode('DIFF')}
              className={`flex-1 py-1.5 rounded text-[11px] font-semibold ${
                viewMode === 'DIFF' ? 'bg-[#1677A8] text-white' : 'border border-[#CBD5E1]'
              }`}
            >
              Diff
            </button>
            <button
              type="button"
              onClick={() => setViewMode('SIDE_BY_SIDE')}
              className={`flex-1 py-1.5 rounded text-[11px] font-semibold ${
                viewMode === 'SIDE_BY_SIDE' ? 'bg-[#1677A8] text-white' : 'border border-[#CBD5E1]'
              }`}
            >
              Lado a lado
            </button>
          </div>
        </div>

        {diffStats && (
          <div className="flex flex-wrap items-center gap-4 text-xs font-mono text-[#0A2540] bg-[#F8FAFC] border border-[#E2E8F0] rounded px-3 py-2">
            <span>
              Diferença geométrica: <strong className={diffStats.diffPercent > 0 ? 'text-[#1677A8]' : 'text-[#047857]'}>{diffStats.diffPercent.toFixed(2)}%</strong>
            </span>
            <span className="text-[#687786]">
              ({diffStats.changedPixels.toLocaleString('pt-BR')} / {diffStats.totalPixels.toLocaleString('pt-BR')} pixels alterados)
            </span>
            {docA && docB && docA.sha256 === docB.sha256 && (
              <span className="text-[#047857] font-semibold">Arquivos idênticos (mesmo SHA-256)</span>
            )}
          </div>
        )}

        {aiError && (
          <div className="rounded border border-[#B91C1C]/35 bg-[#FEF2F2] p-3 text-xs text-[#991B1B]">{aiError}</div>
        )}
      </div>

      {/* Canvases */}
      <div className="rounded-lg border border-[#DCE3EB] bg-[#E4EBF1] p-4 relative">
        {busyRender && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#E4EBF1]/80 text-xs font-medium text-[#102B46]">
            Calculando diferença pixel-a-pixel...
          </div>
        )}
        <div className={viewMode === 'DIFF' ? 'block' : 'hidden'}>
          <canvas ref={canvasDiffRef} className="w-full h-auto bg-white rounded border border-[#CBD5E1] shadow-sm" />
        </div>
        <div className={viewMode === 'SIDE_BY_SIDE' ? 'grid grid-cols-1 lg:grid-cols-2 gap-4' : 'hidden'}>
          <div>
            <p className="text-[11px] font-mono font-bold text-[#991B1B] mb-1">A · {docA?.revision} — {docA?.fileName}</p>
            <canvas ref={canvasARef} className="w-full h-auto bg-white rounded border border-[#CBD5E1]" />
          </div>
          <div>
            <p className="text-[11px] font-mono font-bold text-[#0369A1] mb-1">B · {docB?.revision} — {docB?.fileName}</p>
            <canvas ref={canvasBRef} className="w-full h-auto bg-white rounded border border-[#CBD5E1]" />
          </div>
        </div>
      </div>

      {/* Deterministic Element Delta */}
      {elementDeltas.length > 0 && (
        <div className="rounded-lg border border-[#DCE3EB] bg-white overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#DCE3EB] bg-[#F8FAFC] text-xs font-bold text-[#102B46]">
            Delta determinístico de símbolos identificados
          </div>
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="bg-[#F1F5F9] text-[11px] text-[#334155]">
                <th className="px-3 py-2">Categoria</th>
                <th className="px-3 py-2 font-mono">{docA?.revision}</th>
                <th className="px-3 py-2 font-mono">{docB?.revision}</th>
                <th className="px-3 py-2 font-mono">Variação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {elementDeltas.map((d) => (
                <tr key={d.category}>
                  <td className="px-3 py-2">{d.label}</td>
                  <td className="px-3 py-2 font-mono">{d.countA}</td>
                  <td className="px-3 py-2 font-mono">{d.countB}</td>
                  <td className={`px-3 py-2 font-mono font-bold ${d.delta > 0 ? 'text-[#047857]' : d.delta < 0 ? 'text-[#B91C1C]' : 'text-[#687786]'}`}>
                    {d.delta > 0 ? `+${d.delta}` : d.delta}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Semantic AI Impact Analysis Result */}
      {latestResult && (
        <div className="rounded-lg border border-[#DCE3EB] bg-white p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2">
            <h3 className="text-sm font-bold text-[#102B46]">
              Relatório Semântico de Impacto — {latestResult.revALabel} → {latestResult.revBLabel}
            </h3>
            <span className="font-mono text-[10.5px] text-[#687786]">
              Diff: {latestResult.pixelDiffPercent.toFixed(2)}% · {new Date(latestResult.createdAt).toLocaleString('pt-BR')}
            </span>
          </div>
          <p className="text-[#334155] leading-relaxed">{latestResult.summary}</p>
          {latestResult.changes.length > 0 && (
            <div className="space-y-2">
              {latestResult.changes.map((ch, idx) => (
                <div key={idx} className="rounded border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                  <p className="font-semibold text-[#102B46]">
                    [{ch.changeType}] {ch.category} · <span className="font-mono text-[#1677A8]">{ch.severity}</span>
                  </p>
                  <p className="text-[#334155] mt-0.5">{ch.description}</p>
                  <p className="text-[11px] text-[#475569] mt-0.5"><strong>Impacto:</strong> {ch.safetyImpact}</p>
                  {ch.actionRequired && (
                    <p className="text-[11px] text-[#0369A1] mt-0.5"><strong>Ação:</strong> {ch.actionRequired}</p>
                  )}
                </div>
              ))}
            </div>
          )}
          {latestResult.recalculationTriggers.length > 0 && (
            <div className="rounded border border-[#F59E0B]/40 bg-[#FFFBEB] p-3 text-[11px] text-[#92400E]">
              <strong>Recálculos / revisões disparadas:</strong> {latestResult.recalculationTriggers.join(' · ')}
            </div>
          )}
          <p className="text-[10.5px] text-[#687786] italic">{latestResult.limitations}</p>
        </div>
      )}
    </div>
  );
};
