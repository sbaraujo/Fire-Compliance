/**
 * SYGMA FIRE DRAWING INTELLIGENCE — Main Page
 * 4 practical engineering tabs:
 * 1. Importar PDF / DXF (PdfImportCenterPanel)
 * 2. Editor CAD & Calibração (FireCadWorkbench)
 * 3. Símbolos & Confiança (42 symbols A–H + custom library + 4-tier operational confidence & batch validation >=98%)
 * 4. Comparar & Qualidade (Multi-plan overlay aligner + live quality metrics + DI-T01..DI-T10 validation suite)
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Compass,
  FileUp,
  GitCompareArrows,
  Play,
  Plus,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { generateUuid } from '../core/crypto';
import { listBuildings } from '../core/services';
import type { Building, SessionState } from '../domain/types';
import { FireCadWorkbench } from '../modules/drawingIntelligence/components/FireCadWorkbench';
import { PdfImportCenterPanel } from '../modules/drawingIntelligence/components/PdfImportCenterPanel';
import { runDrawingIntelligenceTestSuite } from '../modules/drawingIntelligence/drawingTests';
import { rasterizePdfPage } from '../modules/drawingIntelligence/pdfVectorEngine';
import {
  batchValidateHighConfidenceEntities,
  deleteDrawing,
  deleteSfddmEntities,
  getOriginalDrawingBlob,
  listCustomSymbols,
  listDrawingEntities,
  listDrawings,
  removeCustomSymbol,
  saveCustomSymbol,
  saveImportedDrawing,
  saveSfddmEntities,
  updateDrawingWorkCopy,
} from '../modules/drawingIntelligence/store';
import {
  CONFIDENCE_DISCLAIMER,
  CONFIDENCE_TIERS,
  drawSymbolOnCanvas,
  getConfidenceTier,
  STANDARD_FIRE_SYMBOLS,
  SYMBOL_GROUPS,
} from '../modules/drawingIntelligence/symbolLibrary';
import type {
  ConfidenceTierKey,
  CustomSymbolRecord,
  DrawingRecord,
  DrawingTestResult,
  FireSymbolDef,
  FireSymbolGroup,
  SfddmEntity,
} from '../modules/drawingIntelligence/types';

interface Props {
  session: SessionState;
}

type MainTab = 'IMPORT' | 'CAD' | 'SYMBOLS' | 'COMPARE';

const SHAPE_OPTIONS: ReadonlyArray<{ value: FireSymbolDef['shape']; label: string }> = [
  { value: 'SQUARE_H', label: 'Quadrado com sigla' },
  { value: 'SQUARE_FILL', label: 'Quadrado preenchido' },
  { value: 'CIRCLE_CROSS', label: 'Círculo com cruz' },
  { value: 'CIRCLE_DOT', label: 'Círculo com ponto' },
  { value: 'CIRCLE_RING', label: 'Anel duplo' },
  { value: 'CIRCLE_S', label: 'Círculo com sigla' },
  { value: 'TRIANGLE_UP', label: 'Triângulo' },
  { value: 'DIAMOND', label: 'Losango' },
  { value: 'HEXAGON', label: 'Hexágono' },
  { value: 'VALVE_BOWTIE', label: 'Válvula (gravata)' },
  { value: 'PUMP_CIRCLE', label: 'Bomba hidráulica' },
  { value: 'RECT_PANEL', label: 'Painel / placa' },
  { value: 'WAVE_SIREN', label: 'Sirene / ondas' },
  { value: 'FAN_BLADE', label: 'Ventilador / exaustor' },
  { value: 'DAMPER_BOX', label: 'Damper / registro' },
  { value: 'DOOR_PCF', label: 'Porta corta-fogo' },
  { value: 'LIGHT_EMERG', label: 'Luminária emergência' },
  { value: 'ARROW_EXIT', label: 'Saída de emergência' },
];

/** Small crisp canvas badge preview of any standard/custom fire symbol */
const SymbolPreviewCanvas: React.FC<{ symbol: FireSymbolDef; size?: number }> = ({
  symbol,
  size = 34,
}) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = size * dpr;
    c.height = size * dpr;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    drawSymbolOnCanvas(ctx, symbol, size / 2, size / 2, size * 0.34);
  }, [symbol, size]);
  return <canvas ref={ref} style={{ width: size, height: size }} className="shrink-0" />;
};

export const DrawingIntelligencePage: React.FC<Props> = ({ session }) => {
  const [activeTab, setActiveTab] = useState<MainTab>('IMPORT');
  const [drawings, setDrawings] = useState<DrawingRecord[]>([]);
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [customSymbols, setCustomSymbols] = useState<CustomSymbolRecord[]>([]);
  const [activeDrawingId, setActiveDrawingId] = useState<string | null>(null);
  const [activeEntities, setActiveEntities] = useState<SfddmEntity[]>([]);
  const [activeOriginalUrl, setActiveOriginalUrl] = useState<string | null>(null);
  const [cadInitialPage, setCadInitialPage] = useState<number>(1);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Symbols & Confidence tab state
  const [symGroupFilter, setSymGroupFilter] = useState<FireSymbolGroup | 'ALL'>('ALL');
  const [symQuery, setSymQuery] = useState('');
  const [tierFilter, setTierFilter] = useState<ConfidenceTierKey | 'ALL'>('ALL');
  const [showNewSymModal, setShowNewSymModal] = useState(false);
  const [newSymCode, setNewSymCode] = useState('');
  const [newSymName, setNewSymName] = useState('');
  const [newSymShort, setNewSymShort] = useState('');
  const [newSymGroup, setNewSymGroup] = useState<FireSymbolGroup>('B_HIDRANTES');
  const [newSymColor, setNewSymColor] = useState('#DC2626');
  const [newSymShape, setNewSymShape] = useState<FireSymbolDef['shape']>('SQUARE_H');
  const [newSymDesc, setNewSymDesc] = useState('');
  const [newSymKeywords, setNewSymKeywords] = useState('');
  const [newSymAuthorized, setNewSymAuthorized] = useState(false);

  // Multi-plan comparator state
  const [cmpBaseId, setCmpBaseId] = useState<string>('');
  const [cmpBasePage, setCmpBasePage] = useState<number>(1);
  const [cmpOverId, setCmpOverId] = useState<string>('');
  const [cmpOverPage, setCmpOverPage] = useState<number>(1);
  const [cmpOffsetX, setCmpOffsetX] = useState<number>(0);
  const [cmpOffsetY, setCmpOffsetY] = useState<number>(0);
  const [cmpRotateDeg, setCmpRotateDeg] = useState<number>(0);
  const [cmpScalePct, setCmpScalePct] = useState<number>(100);
  const [cmpOpacity, setCmpOpacity] = useState<number>(55);
  const [cmpLoading, setCmpLoading] = useState(false);
  const [cmpDelta, setCmpDelta] = useState<{
    baseSymbols: number;
    overSymbols: number;
    baseTexts: number;
    overTexts: number;
    baseVectors: number;
    overVectors: number;
    addedTags: string[];
    removedTags: string[];
  } | null>(null);
  const cmpCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cmpBaseBmpRef = useRef<HTMLCanvasElement | HTMLImageElement | null>(null);
  const cmpOverBmpRef = useRef<HTMLCanvasElement | HTMLImageElement | null>(null);
  const [cmpTick, setCmpTick] = useState(0);

  // Automated test suite state
  const [testRunning, setTestRunning] = useState(false);
  const [testResults, setTestResults] = useState<DrawingTestResult[] | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [drw, bld, csyms] = await Promise.all([
        listDrawings(session),
        listBuildings(session),
        listCustomSymbols(session),
      ]);
      setDrawings(drw);
      setBuildings(bld);
      setCustomSymbols(csyms);
      if (drw.length > 0 && !activeDrawingId) {
        setActiveDrawingId(drw[0].id);
      }
      if (drw.length >= 1 && !cmpBaseId) {
        setCmpBaseId(drw[drw.length > 1 ? 1 : 0].id);
      }
      if (drw.length >= 2 && !cmpOverId) {
        setCmpOverId(drw[0].id);
      }
    } catch (err) {
      setBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Erro ao carregar pranchas locais.',
      });
    }
  }, [session, activeDrawingId, cmpBaseId, cmpOverId]);

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.activeOrganizationId]);

  const activeDrawing = useMemo(
    () => drawings.find((d) => d.id === activeDrawingId) ?? null,
    [drawings, activeDrawingId]
  );

  useEffect(() => {
    let cancelled = false;
    const loadActive = async () => {
      if (!activeDrawingId) {
        setActiveEntities([]);
        setActiveOriginalUrl(null);
        return;
      }
      const [ents, blob] = await Promise.all([
        listDrawingEntities(session, activeDrawingId),
        getOriginalDrawingBlob(session, activeDrawingId),
      ]);
      if (!cancelled) {
        setActiveEntities(ents);
        setActiveOriginalUrl(blob?.dataUrl ?? null);
      }
    };
    void loadActive();
    return () => {
      cancelled = true;
    };
  }, [activeDrawingId, session]);

  const handleDrawingImported = async (
    drawing: DrawingRecord,
    originalDataUrl: string,
    entities: SfddmEntity[]
  ) => {
    await saveImportedDrawing(session, drawing, originalDataUrl, entities);
    setDrawings((prev) => [drawing, ...prev]);
    setActiveDrawingId(drawing.id);
    setActiveEntities(entities);
    setActiveOriginalUrl(originalDataUrl);
    setCadInitialPage(drawing.pages[0]?.originalPageNumber ?? 1);
    if (!cmpBaseId) setCmpBaseId(drawing.id);
    else setCmpOverId(drawing.id);
  };

  const handleUpdateDrawing = async (next: DrawingRecord) => {
    const saved = await updateDrawingWorkCopy(session, next);
    setDrawings((prev) => prev.map((d) => (d.id === saved.id ? saved : d)));
  };

  const handleDeleteDrawing = async (drawingId: string) => {
    await deleteDrawing(session, drawingId);
    const remaining = drawings.filter((d) => d.id !== drawingId);
    setDrawings(remaining);
    if (activeDrawingId === drawingId) {
      setActiveDrawingId(remaining[0]?.id ?? null);
    }
    if (cmpBaseId === drawingId) setCmpBaseId(remaining[0]?.id ?? '');
    if (cmpOverId === drawingId) setCmpOverId(remaining[1]?.id ?? '');
  };

  const handleDownloadOriginal = async (drawing: DrawingRecord) => {
    const blob = await getOriginalDrawingBlob(session, drawing.id);
    if (!blob) {
      setBanner({ kind: 'err', text: 'Arquivo original não encontrado localmente.' });
      return;
    }
    const a = document.createElement('a');
    a.href = blob.dataUrl;
    a.download = drawing.fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleSaveEntities = async (items: SfddmEntity[]) => {
    if (items.length === 0) return;
    await saveSfddmEntities(session, items);
    setActiveEntities((prev) => {
      const map = new Map(prev.map((e) => [e.id, e]));
      for (const it of items) map.set(it.id, it);
      return Array.from(map.values());
    });
  };

  const handleDeleteEntities = async (ids: string[]) => {
    if (ids.length === 0) return;
    await deleteSfddmEntities(session, ids);
    const idSet = new Set(ids);
    setActiveEntities((prev) => prev.filter((e) => !idSet.has(e.id)));
  };

  // Batch validate strictly >= 98%
  const handleBatchValidate = async () => {
    const updated = await batchValidateHighConfidenceEntities(session, activeEntities);
    if (updated.length === 0) {
      setBanner({
        kind: 'ok',
        text: 'Nenhum elemento pendente na faixa 98–100% para validação em lote.',
      });
      return;
    }
    setActiveEntities((prev) => {
      const map = new Map(prev.map((e) => [e.id, e]));
      for (const it of updated) map.set(it.id, it);
      return Array.from(map.values());
    });
    setBanner({
      kind: 'ok',
      text: `${updated.length} elemento(s) da faixa 98–100% confirmado(s) em lote com registro de responsabilidade técnica.`,
    });
  };

  // Save custom authorized symbol
  const handleCreateCustomSymbol = async () => {
    if (!newSymCode.trim() || !newSymName.trim() || !newSymAuthorized) return;
    const rec: CustomSymbolRecord = {
      id: generateUuid(),
      organizationId: session.activeOrganizationId,
      code: newSymCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '-'),
      name: newSymName.trim(),
      shortTag: (newSymShort.trim() || newSymCode.trim().slice(0, 3)).toUpperCase(),
      group: newSymGroup,
      color: newSymColor,
      shape: newSymShape,
      keywords: newSymKeywords
        .split(',')
        .map((k) => k.trim().toUpperCase())
        .filter(Boolean),
      description: newSymDesc.trim() || 'Símbolo personalizado autorizado pela organização.',
      isCustom: true,
      authorizedForLibrary: true,
      createdBy: session.user.fullName,
      createdAt: new Date().toISOString(),
    };
    await saveCustomSymbol(session, rec);
    setCustomSymbols((prev) => [...prev, rec]);
    setShowNewSymModal(false);
    setNewSymCode('');
    setNewSymName('');
    setNewSymShort('');
    setNewSymDesc('');
    setNewSymKeywords('');
    setNewSymAuthorized(false);
    setBanner({ kind: 'ok', text: `Símbolo "${rec.code} — ${rec.name}" adicionado à biblioteca da organização.` });
  };

  // Reviewable entities (recognized symbols + semantic texts)
  const reviewableEntities = useMemo(
    () =>
      activeEntities.filter(
        (e) => e.originLayer === 'B_RECONHECIDA' || e.geomType === 'SYMBOL' || e.geomType === 'TEXT'
      ),
    [activeEntities]
  );

  const tierSummary = useMemo(() => {
    const counts: Record<ConfidenceTierKey, { total: number; pending: number; confirmed: number }> = {
      ALTA_LOTE: { total: 0, pending: 0, confirmed: 0 },
      CONFERENCIA: { total: 0, pending: 0, confirmed: 0 },
      REVISAO: { total: 0, pending: 0, confirmed: 0 },
      BLOQUEADA: { total: 0, pending: 0, confirmed: 0 },
    };
    for (const e of reviewableEntities) {
      const t = getConfidenceTier(e.confidence).key;
      counts[t].total += 1;
      if (e.validationStatus === 'PENDENTE') counts[t].pending += 1;
      if (e.validationStatus === 'CONFIRMADO' || e.validationStatus === 'CORRIGIDO') counts[t].confirmed += 1;
    }
    return counts;
  }, [reviewableEntities]);

  const filteredReviewable = useMemo(() => {
    return reviewableEntities
      .filter((e) => (tierFilter === 'ALL' ? true : getConfidenceTier(e.confidence).key === tierFilter))
      .sort((a, b) => {
        // Symbols first, then lowest confidence first for attention
        if (a.geomType === 'SYMBOL' && b.geomType !== 'SYMBOL') return -1;
        if (a.geomType !== 'SYMBOL' && b.geomType === 'SYMBOL') return 1;
        return a.confidence - b.confidence;
      });
  }, [reviewableEntities, tierFilter]);

  const allSymbols = useMemo<FireSymbolDef[]>(
    () => [...STANDARD_FIRE_SYMBOLS, ...customSymbols],
    [customSymbols]
  );

  const visibleSymbols = useMemo(() => {
    const q = symQuery.trim().toLowerCase();
    return allSymbols.filter((s) => {
      if (symGroupFilter !== 'ALL' && s.group !== symGroupFilter) return false;
      if (q && !s.name.toLowerCase().includes(q) && !s.code.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [allSymbols, symGroupFilter, symQuery]);

  // Multi-plan comparator loader
  const loadComparatorBitmaps = useCallback(async () => {
    if (!cmpBaseId || !cmpOverId) return;
    const baseDrw = drawings.find((d) => d.id === cmpBaseId);
    const overDrw = drawings.find((d) => d.id === cmpOverId);
    if (!baseDrw || !overDrw) return;

    setCmpLoading(true);
    try {
      const renderOne = async (drw: DrawingRecord, pgNum: number): Promise<HTMLCanvasElement | HTMLImageElement | null> => {
        const blob = await getOriginalDrawingBlob(session, drw.id);
        if (!blob) return null;
        if (drw.format === 'PDF') {
          const c = document.createElement('canvas');
          await rasterizePdfPage({ pdfDataUrl: blob.dataUrl, pageNumber: pgNum, dpi: 110, canvas: c });
          return c;
        }
        if (drw.format === 'IMAGE') {
          const img = new Image();
          await new Promise<void>((res, rej) => {
            img.onload = () => res();
            img.onerror = () => rej();
            img.src = blob.dataUrl;
          });
          return img;
        }
        return null;
      };

      const [bBmp, oBmp, bEnts, oEnts] = await Promise.all([
        renderOne(baseDrw, cmpBasePage),
        renderOne(overDrw, cmpOverPage),
        listDrawingEntities(session, baseDrw.id),
        listDrawingEntities(session, overDrw.id),
      ]);
      cmpBaseBmpRef.current = bBmp;
      cmpOverBmpRef.current = oBmp;

      const bPageEnts = bEnts.filter((e) => e.pageNumber === cmpBasePage && e.validationStatus !== 'REJEITADO');
      const oPageEnts = oEnts.filter((e) => e.pageNumber === cmpOverPage && e.validationStatus !== 'REJEITADO');
      const bSymTags = new Set(bPageEnts.filter((e) => e.geomType === 'SYMBOL').map((e) => (e.text || e.symbolCode || '').toUpperCase()));
      const oSymTags = new Set(oPageEnts.filter((e) => e.geomType === 'SYMBOL').map((e) => (e.text || e.symbolCode || '').toUpperCase()));
      const addedTags = Array.from(oSymTags).filter((t) => t && !bSymTags.has(t));
      const removedTags = Array.from(bSymTags).filter((t) => t && !oSymTags.has(t));

      setCmpDelta({
        baseSymbols: bPageEnts.filter((e) => e.geomType === 'SYMBOL').length,
        overSymbols: oPageEnts.filter((e) => e.geomType === 'SYMBOL').length,
        baseTexts: bPageEnts.filter((e) => e.geomType === 'TEXT').length,
        overTexts: oPageEnts.filter((e) => e.geomType === 'TEXT').length,
        baseVectors: bPageEnts.filter((e) => e.originLayer === 'A_ORIGINAL' && e.geomType !== 'TEXT').length,
        overVectors: oPageEnts.filter((e) => e.originLayer === 'A_ORIGINAL' && e.geomType !== 'TEXT').length,
        addedTags,
        removedTags,
      });
      setCmpTick((t) => t + 1);
    } finally {
      setCmpLoading(false);
    }
  }, [cmpBaseId, cmpBasePage, cmpOverId, cmpOverPage, drawings, session]);

  useEffect(() => {
    if (activeTab === 'COMPARE' && cmpBaseId && cmpOverId) {
      void loadComparatorBitmaps();
    }
  }, [activeTab, cmpBaseId, cmpBasePage, cmpOverId, cmpOverPage, loadComparatorBitmaps]);

  // Draw comparator composite with color tinting + translation/rotation/scale
  useEffect(() => {
    const canvas = cmpCanvasRef.current;
    if (!canvas || activeTab !== 'COMPARE') return;
    const W = 960;
    const H = 560;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);

    const bBmp = cmpBaseBmpRef.current;
    const oBmp = cmpOverBmpRef.current;

    if (!bBmp && !oBmp) {
      ctx.fillStyle = '#64748B';
      ctx.font = '13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Selecione duas pranchas (ex.: Rev. 00 e Rev. 01) para sobrepor e alinhar visualmente.', W / 2, H / 2);
      return;
    }

    if (bBmp) {
      const bw = bBmp instanceof HTMLImageElement ? bBmp.naturalWidth : bBmp.width;
      const bh = bBmp instanceof HTMLImageElement ? bBmp.naturalHeight : bBmp.height;
      const sc = Math.min((W - 24) / Math.max(1, bw), (H - 24) / Math.max(1, bh));
      const dw = bw * sc;
      const dh = bh * sc;
      ctx.save();
      ctx.globalAlpha = 0.85;
      ctx.drawImage(bBmp, (W - dw) / 2, (H - dh) / 2, dw, dh);
      // Tint base lightly crimson so removals stand out
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = 'rgba(185, 28, 28, 0.14)';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    if (oBmp) {
      const ow = oBmp instanceof HTMLImageElement ? oBmp.naturalWidth : oBmp.width;
      const oh = oBmp instanceof HTMLImageElement ? oBmp.naturalHeight : oBmp.height;
      const sc = Math.min((W - 24) / Math.max(1, ow), (H - 24) / Math.max(1, oh)) * (cmpScalePct / 100);
      const dw = ow * sc;
      const dh = oh * sc;
      ctx.save();
      ctx.translate(W / 2 + cmpOffsetX, H / 2 + cmpOffsetY);
      ctx.rotate((cmpRotateDeg * Math.PI) / 180);
      ctx.globalAlpha = cmpOpacity / 100;
      ctx.globalCompositeOperation = 'multiply';
      ctx.drawImage(oBmp, -dw / 2, -dh / 2, dw, dh);
      ctx.restore();

      // Subtle cyan frame marking overlay transform bounds
      ctx.save();
      ctx.translate(W / 2 + cmpOffsetX, H / 2 + cmpOffsetY);
      ctx.rotate((cmpRotateDeg * Math.PI) / 180);
      ctx.strokeStyle = '#0284C7';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(-dw / 2, -dh / 2, dw, dh);
      ctx.restore();
    }
  }, [activeTab, cmpOffsetX, cmpOffsetY, cmpOpacity, cmpRotateDeg, cmpScalePct, cmpTick]);

  // Run 10-case isolated validation suite
  const handleRunTests = async () => {
    setTestRunning(true);
    try {
      const res = await runDrawingIntelligenceTestSuite(session);
      setTestResults(res);
    } finally {
      setTestRunning(false);
    }
  };

  // Quality KPIs
  const totalPagesAll = drawings.reduce((a, d) => a + d.totalPages, 0);
  const calibratedPagesAll = drawings.reduce(
    (a, d) => a + d.pages.filter((p) => p.calibration !== null).length,
    0
  );
  const confirmedCount = reviewableEntities.filter(
    (e) => e.validationStatus === 'CONFIRMADO' || e.validationStatus === 'CORRIGIDO'
  ).length;
  const rejectedCount = reviewableEntities.filter((e) => e.validationStatus === 'REJEITADO').length;

  return (
    <div className="space-y-4">
      {/* Compact Page Header */}
      <div className="bg-white border border-[#DCE3EB] rounded-sm px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold text-[#0A2540] tracking-tight">
            SYGMA Drawing · Importação PDF, Calibração & Editor CAD 2D
          </h1>
          <p className="text-xs text-[#475569] mt-0.5">
            Importe plantas em PDF, DXF ou imagem, extraia vetores e textos semânticos, calibre escalas, edite em CAD com snap real, analise cobertura/rotas de fuga e exporte em DXF.
          </p>
        </div>

        <div className="flex items-center gap-5 text-xs font-mono tabular-nums text-[#334155]">
          <div>
            <span className="block text-[10px] font-sans uppercase text-[#64748B]">Pranchas</span>
            <span className="text-sm font-semibold text-[#0A2540]">{drawings.length}</span>
          </div>
          <div className="h-7 w-px bg-[#E2E8F0]" />
          <div>
            <span className="block text-[10px] font-sans uppercase text-[#64748B]">Páginas calibradas</span>
            <span className="text-sm font-semibold text-[#0A2540]">
              {calibratedPagesAll}/{totalPagesAll}
            </span>
          </div>
          <div className="h-7 w-px bg-[#E2E8F0]" />
          <div>
            <span className="block text-[10px] font-sans uppercase text-[#64748B]">Símbolos</span>
            <span className="text-sm font-semibold text-[#0A2540]">{allSymbols.length}</span>
          </div>
        </div>
      </div>

      {/* Main Navigation Tabs */}
      <div className="bg-white border border-[#DCE3EB] rounded-sm px-4 flex items-center gap-6 overflow-x-auto">
        {(
          [
            { key: 'IMPORT', label: 'Importar PDF / DXF', icon: <FileUp className="w-3.5 h-3.5" /> },
            { key: 'CAD', label: 'Editor CAD & Calibração', icon: <Compass className="w-3.5 h-3.5" /> },
            { key: 'SYMBOLS', label: 'Símbolos & Confiança', icon: <ShieldCheck className="w-3.5 h-3.5" /> },
            { key: 'COMPARE', label: 'Comparar & Qualidade', icon: <GitCompareArrows className="w-3.5 h-3.5" /> },
          ] as const
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setActiveTab(t.key)}
            className={`py-3 text-xs font-medium border-b-2 flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
              activeTab === t.key
                ? 'border-[#1677A8] text-[#0A2540]'
                : 'border-transparent text-[#64748B] hover:text-[#0A2540]'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}

        {activeDrawing && (
          <div className="ml-auto hidden lg:flex items-center gap-2 text-[11px] text-[#64748B] shrink-0">
            <span>Prancha ativa:</span>
            <select
              value={activeDrawing.id}
              onChange={(e) => setActiveDrawingId(e.target.value)}
              className="px-2 py-1 text-[11px] font-medium text-[#0A2540] border border-[#CBD5E1] rounded-xs bg-white max-w-[230px]"
            >
              {drawings.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} — {d.fileName}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {banner && (
        <div
          className={`px-4 py-2.5 rounded-sm border text-xs flex items-center justify-between ${
            banner.kind === 'ok'
              ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* TAB 1: IMPORT CENTER */}
      {activeTab === 'IMPORT' && (
        <PdfImportCenterPanel
          session={session}
          drawings={drawings}
          activeDrawing={activeDrawing}
          activeEntities={activeEntities}
          buildings={buildings}
          customSymbols={customSymbols}
          onSelectDrawing={(id) => setActiveDrawingId(id)}
          onDrawingImported={handleDrawingImported}
          onUpdateDrawing={handleUpdateDrawing}
          onDeleteDrawing={handleDeleteDrawing}
          onDownloadOriginal={handleDownloadOriginal}
          onUpdateEntities={handleSaveEntities}
          onOpenInCad={(drawingId, origPageNum) => {
            setActiveDrawingId(drawingId);
            setCadInitialPage(origPageNum);
            setActiveTab('CAD');
          }}
        />
      )}

      {/* TAB 2: 2D CAD EDITOR & CALIBRATION */}
      {activeTab === 'CAD' && (
        <FireCadWorkbench
          session={session}
          drawing={activeDrawing}
          originalDataUrl={activeOriginalUrl}
          entities={activeEntities}
          customSymbols={customSymbols}
          initialPageNumber={cadInitialPage}
          onUpdateDrawing={handleUpdateDrawing}
          onSaveEntities={handleSaveEntities}
          onDeleteEntities={handleDeleteEntities}
          onGoToImport={() => setActiveTab('IMPORT')}
        />
      )}

      {/* TAB 3: SYMBOLS LIBRARY & 4-TIER CONFIDENCE PANEL */}
      {activeTab === 'SYMBOLS' && (
        <div className="space-y-5">
          {/* 4-Tier Operational Confidence Panel */}
          <div className="bg-white border border-[#DCE3EB] rounded-sm p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#0A2540]">
                  Painel de Confiança e Validação Técnica (4 Faixas Operacionais)
                </h2>
                <p className="text-xs text-[#475569] mt-0.5">{CONFIDENCE_DISCLAIMER}</p>
              </div>
              <button
                type="button"
                disabled={tierSummary.ALTA_LOTE.pending === 0}
                onClick={() => void handleBatchValidate()}
                className="px-3.5 py-2 bg-[#047857] hover:bg-[#065F46] text-white text-xs font-medium rounded-sm flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-40"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Validar em Lote (98–100% · {tierSummary.ALTA_LOTE.pending} pend.)
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {CONFIDENCE_TIERS.map((tier) => {
                const st = tierSummary[tier.key];
                const isSelected = tierFilter === tier.key;
                return (
                  <button
                    key={tier.key}
                    type="button"
                    onClick={() => setTierFilter(isSelected ? 'ALL' : tier.key)}
                    className={`text-left p-3.5 rounded-sm border transition-colors ${
                      isSelected ? 'ring-1 ring-[#1677A8]' : ''
                    }`}
                    style={{
                      backgroundColor: tier.bgColor,
                      borderColor: tier.borderColor,
                    }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono font-bold" style={{ color: tier.textColor }}>
                        {tier.rangeLabel}
                      </span>
                      <span className="text-sm font-mono font-bold tabular-nums text-[#0A2540]">
                        {st.total}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-[#0A2540] mt-1">{tier.title}</p>
                    <p className="text-[11px] text-[#475569] mt-0.5 leading-snug">{tier.treatment}</p>
                    <p className="text-[10px] font-mono text-[#475569] mt-2">
                      {st.pending} pendente(s) · {st.confirmed} validado(s)
                    </p>
                  </button>
                );
              })}
            </div>

            {activeDrawing ? (
              <div className="border border-[#E2E8F0] rounded-sm overflow-x-auto max-h-[300px] overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] uppercase tracking-wide text-[#475569] sticky top-0">
                    <tr>
                      <th className="px-3 py-2">Pág.</th>
                      <th className="px-3 py-2">Tipo</th>
                      <th className="px-3 py-2">Identificação / Símbolo</th>
                      <th className="px-3 py-2 text-right">Confiança</th>
                      <th className="px-3 py-2">Faixa</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2 text-right">Decisão do Engenheiro</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {filteredReviewable.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-3 py-6 text-center text-[#64748B]">
                          Nenhum elemento nesta faixa de confiança para a prancha ativa.
                        </td>
                      </tr>
                    ) : (
                      filteredReviewable.slice(0, 150).map((e) => {
                        const tier = getConfidenceTier(e.confidence);
                        return (
                          <tr key={e.id} className="hover:bg-[#F8FAFC]">
                            <td className="px-3 py-2 font-mono text-[#64748B]">P.{e.pageNumber}</td>
                            <td className="px-3 py-2 text-[#334155]">
                              {e.geomType === 'SYMBOL' ? 'Símbolo' : 'Texto'}
                            </td>
                            <td className="px-3 py-2 text-[#0A2540]">
                              {e.symbolCode ? `${e.symbolCode} — ${e.symbolName} (${e.text ?? ''})` : e.text}
                            </td>
                            <td
                              className="px-3 py-2 text-right font-mono font-semibold tabular-nums"
                              style={{ color: tier.textColor }}
                            >
                              {e.confidence.toFixed(0)}%
                            </td>
                            <td className="px-3 py-2 text-[11px]" style={{ color: tier.textColor }}>
                              {tier.rangeLabel}
                              {!tier.allowAutoCompliance && tier.key === 'BLOQUEADA' && (
                                <span className="ml-1 font-semibold">(Bloq.)</span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-[11px] text-[#475569]">{e.validationStatus}</td>
                            <td className="px-3 py-2 text-right whitespace-nowrap">
                              <div className="inline-flex gap-1">
                                <button
                                  type="button"
                                  title="Confirmar"
                                  onClick={() => {
                                    const now = new Date().toISOString();
                                    void handleSaveEntities([
                                      {
                                        ...e,
                                        originLayer: e.originLayer === 'B_RECONHECIDA' ? 'C_CORRIGIDA' : e.originLayer,
                                        validationStatus: 'CONFIRMADO',
                                        validatedBy: session.user.fullName,
                                        validatedAt: now,
                                        updatedAt: now,
                                        history: [
                                          ...e.history,
                                          { at: now, by: session.user.fullName, action: 'Confirmado individualmente' },
                                        ],
                                      },
                                    ]);
                                  }}
                                  className="px-2 py-0.5 text-[10px] border border-[#A7F3D0] text-[#047857] rounded-xs hover:bg-[#ECFDF5]"
                                >
                                  Confirmar
                                </button>
                                <button
                                  type="button"
                                  title="Rejeitar"
                                  onClick={() => {
                                    const now = new Date().toISOString();
                                    void handleSaveEntities([
                                      {
                                        ...e,
                                        validationStatus: 'REJEITADO',
                                        validatedBy: session.user.fullName,
                                        validatedAt: now,
                                        updatedAt: now,
                                        history: [
                                          ...e.history,
                                          { at: now, by: session.user.fullName, action: 'Rejeitado na revisão' },
                                        ],
                                      },
                                    ]);
                                  }}
                                  className="px-2 py-0.5 text-[10px] border border-[#FECACA] text-[#B91C1C] rounded-xs hover:bg-[#FEF2F2]"
                                >
                                  Rejeitar
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-[#64748B]">Importe uma prancha na primeira aba para revisar elementos reconhecidos.</p>
            )}
          </div>

          {/* 42-Symbol Standard + Custom Authorized Library */}
          <div className="bg-white border border-[#DCE3EB] rounded-sm p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#0A2540]">
                  Biblioteca de Simbologia de Segurança Contra Incêndio ({STANDARD_FIRE_SYMBOLS.length} padrão + {customSymbols.length} próprios)
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Organizada em 8 categorias técnicas (A–H). Símbolos personalizados só são salvos mediante autorização expressa da organização.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowNewSymModal(true)}
                className="px-3.5 py-2 bg-[#0A2540] hover:bg-[#102B46] text-white text-xs font-medium rounded-sm flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Cadastrar Símbolo Próprio
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={symQuery}
                onChange={(e) => setSymQuery(e.target.value)}
                placeholder="Buscar por nome ou código (ex.: HID-ABR, sprinkler, PCF)..."
                className="flex-1 min-w-[220px] px-3 py-1.5 text-xs border border-[#CBD5E1] rounded-sm"
              />
              <select
                value={symGroupFilter}
                onChange={(e) => setSymGroupFilter(e.target.value as FireSymbolGroup | 'ALL')}
                className="px-3 py-1.5 text-xs border border-[#CBD5E1] rounded-sm bg-white"
              >
                <option value="ALL">Todas as 8 categorias (A–H)</option>
                {SYMBOL_GROUPS.map((g) => (
                  <option key={g.key} value={g.key}>
                    {g.code}. {g.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
              {visibleSymbols.map((sym) => {
                const grp = SYMBOL_GROUPS.find((g) => g.key === sym.group);
                const customRec = sym.isCustom ? customSymbols.find((c) => c.code === sym.code) : undefined;
                return (
                  <div
                    key={sym.code}
                    className="border border-[#E2E8F0] rounded-sm p-2.5 flex items-start gap-2.5 bg-white hover:border-[#CBD5E1]"
                  >
                    <SymbolPreviewCanvas symbol={sym} size={36} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-mono font-semibold text-[#0A2540]">{sym.code}</span>
                        {customRec && (
                          <button
                            type="button"
                            title="Remover símbolo próprio"
                            onClick={async () => {
                              await removeCustomSymbol(session, customRec.id);
                              setCustomSymbols((p) => p.filter((x) => x.id !== customRec.id));
                            }}
                            className="text-[#94A3B8] hover:text-[#B91C1C]"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      <p className="text-xs font-medium text-[#0A2540] leading-tight">{sym.name}</p>
                      <p className="text-[10px] text-[#64748B] mt-0.5 leading-snug">
                        {grp?.code}. {grp?.label} · {sym.isCustom ? 'Próprio autorizado' : 'Padrão'}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: MULTI-PLAN COMPARATOR & QUALITY SUITE */}
      {activeTab === 'COMPARE' && (
        <div className="space-y-5">
          {/* Multi-plan visual overlay & aligner */}
          <div className="bg-white border border-[#DCE3EB] rounded-sm p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#0A2540]">
                  Comparador Multi-Planta e Revisões (Sobreposição com Alinhamento)
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Compare duas revisões (ex.: Rev. 00 × Rev. 01) ou disciplinas (Arquitetura × Incêndio) ajustando translação, rotação, escala e opacidade.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCmpOffsetX(0);
                  setCmpOffsetY(0);
                  setCmpRotateDeg(0);
                  setCmpScalePct(100);
                  setCmpOpacity(55);
                }}
                className="px-3 py-1.5 text-xs border border-[#CBD5E1] rounded-sm hover:bg-[#F3F6F9]"
              >
                Zerar alinhamento
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <label className="block">
                <span className="text-[11px] font-medium text-[#991B1B]">Planta Base (referência)</span>
                <select
                  value={cmpBaseId}
                  onChange={(e) => {
                    setCmpBaseId(e.target.value);
                    setCmpBasePage(1);
                  }}
                  className="mt-1 w-full px-2 py-1.5 text-xs border border-[#CBD5E1] rounded-xs bg-white"
                >
                  <option value="">Selecionar...</option>
                  {drawings.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.fileName}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-[11px] text-[#475569]">Página Base</span>
                <select
                  value={cmpBasePage}
                  onChange={(e) => setCmpBasePage(Number(e.target.value))}
                  className="mt-1 w-full px-2 py-1.5 text-xs border border-[#CBD5E1] rounded-xs bg-white"
                >
                  {(drawings.find((d) => d.id === cmpBaseId)?.pages ?? []).map((p) => (
                    <option key={p.id} value={p.originalPageNumber}>
                      Pág. {p.originalPageNumber} — {p.floorLabel}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-[11px] font-medium text-[#0369A1]">Planta Sobreposta (revisão)</span>
                <select
                  value={cmpOverId}
                  onChange={(e) => {
                    setCmpOverId(e.target.value);
                    setCmpOverPage(1);
                  }}
                  className="mt-1 w-full px-2 py-1.5 text-xs border border-[#CBD5E1] rounded-xs bg-white"
                >
                  <option value="">Selecionar...</option>
                  {drawings.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.fileName}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-[11px] text-[#475569]">Página Sobreposta</span>
                <select
                  value={cmpOverPage}
                  onChange={(e) => setCmpOverPage(Number(e.target.value))}
                  className="mt-1 w-full px-2 py-1.5 text-xs border border-[#CBD5E1] rounded-xs bg-white"
                >
                  {(drawings.find((d) => d.id === cmpOverId)?.pages ?? []).map((p) => (
                    <option key={p.id} value={p.originalPageNumber}>
                      Pág. {p.originalPageNumber} — {p.floorLabel}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* Alignment sliders */}
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xs p-3 text-[11px]">
              <label className="block">
                <span className="font-mono">Desloc. X: {cmpOffsetX} px</span>
                <input
                  type="range"
                  min={-220}
                  max={220}
                  value={cmpOffsetX}
                  onChange={(e) => setCmpOffsetX(Number(e.target.value))}
                  className="w-full mt-1"
                />
              </label>
              <label className="block">
                <span className="font-mono">Desloc. Y: {cmpOffsetY} px</span>
                <input
                  type="range"
                  min={-220}
                  max={220}
                  value={cmpOffsetY}
                  onChange={(e) => setCmpOffsetY(Number(e.target.value))}
                  className="w-full mt-1"
                />
              </label>
              <label className="block">
                <span className="font-mono">Rotação: {cmpRotateDeg}°</span>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={0.5}
                  value={cmpRotateDeg}
                  onChange={(e) => setCmpRotateDeg(Number(e.target.value))}
                  className="w-full mt-1"
                />
              </label>
              <label className="block">
                <span className="font-mono">Escala: {cmpScalePct}%</span>
                <input
                  type="range"
                  min={50}
                  max={150}
                  step={0.5}
                  value={cmpScalePct}
                  onChange={(e) => setCmpScalePct(Number(e.target.value))}
                  className="w-full mt-1"
                />
              </label>
              <label className="block">
                <span className="font-mono">Opacidade: {cmpOpacity}%</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={cmpOpacity}
                  onChange={(e) => setCmpOpacity(Number(e.target.value))}
                  className="w-full mt-1"
                />
              </label>
            </div>

            <div className="relative border border-[#CBD5E1] rounded-xs overflow-hidden bg-white">
              <canvas ref={cmpCanvasRef} className="w-full h-auto block max-h-[520px] object-contain" />
              {cmpLoading && (
                <div className="absolute inset-0 bg-white/75 flex items-center justify-center text-xs text-[#0A2540]">
                  Renderizando sobreposição das pranchas...
                </div>
              )}
            </div>

            {cmpDelta && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="p-3 border border-[#E2E8F0] rounded-xs font-mono tabular-nums space-y-1">
                  <p className="font-sans font-semibold text-[#0A2540]">Diferença de Quantitativos</p>
                  <p>
                    Símbolos: {cmpDelta.baseSymbols} → {cmpDelta.overSymbols} (
                    {cmpDelta.overSymbols - cmpDelta.baseSymbols >= 0 ? '+' : ''}
                    {cmpDelta.overSymbols - cmpDelta.baseSymbols})
                  </p>
                  <p>
                    Textos: {cmpDelta.baseTexts} → {cmpDelta.overTexts} (
                    {cmpDelta.overTexts - cmpDelta.baseTexts >= 0 ? '+' : ''}
                    {cmpDelta.overTexts - cmpDelta.baseTexts})
                  </p>
                  <p>
                    Vetores: {cmpDelta.baseVectors} → {cmpDelta.overVectors} (
                    {cmpDelta.overVectors - cmpDelta.baseVectors >= 0 ? '+' : ''}
                    {cmpDelta.overVectors - cmpDelta.baseVectors})
                  </p>
                </div>
                <div className="p-3 border border-[#BAE6FD] bg-[#F0F9FF] rounded-xs space-y-1">
                  <p className="font-semibold text-[#0369A1]">Tags adicionadas na sobreposta</p>
                  <p className="text-[11px] font-mono text-[#0A2540]">
                    {cmpDelta.addedTags.length > 0 ? cmpDelta.addedTags.join(', ') : 'Nenhuma nova tag detectada'}
                  </p>
                </div>
                <div className="p-3 border border-[#FECACA] bg-[#FEF2F2] rounded-xs space-y-1">
                  <p className="font-semibold text-[#991B1B]">Tags removidas em relação à base</p>
                  <p className="text-[11px] font-mono text-[#0A2540]">
                    {cmpDelta.removedTags.length > 0 ? cmpDelta.removedTags.join(', ') : 'Nenhuma tag removida'}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Recognition Quality Metrics + 10-Case Automated Suite */}
          <div className="bg-white border border-[#DCE3EB] rounded-sm p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#0A2540]">
                  Verificação de Qualidade e Testes Automatizados (DI-T01 a DI-T10)
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Valida importação PDF/DXF, preservação do original, calibração de escala, ângulos, transformações CAD, exportação DXF, faixas de confiança e rotas de fuga em um ambiente temporário isolado (não altera seus projetos).
                </p>
              </div>
              <button
                type="button"
                disabled={testRunning}
                onClick={() => void handleRunTests()}
                className="px-3.5 py-2 bg-[#0A2540] hover:bg-[#102B46] text-white text-xs font-medium rounded-sm flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                {testRunning ? 'Executando testes...' : 'Executar 10 Testes Automatizados'}
              </button>
            </div>

            {activeDrawing && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
                <div className="p-3 border border-[#E2E8F0] rounded-xs">
                  <span className="block font-sans text-[10px] uppercase text-[#64748B]">Elementos revisáveis</span>
                  <span className="text-base font-semibold text-[#0A2540]">{reviewableEntities.length}</span>
                </div>
                <div className="p-3 border border-[#E2E8F0] rounded-xs">
                  <span className="block font-sans text-[10px] uppercase text-[#64748B]">Confirmados / Corrigidos</span>
                  <span className="text-base font-semibold text-[#047857]">{confirmedCount}</span>
                </div>
                <div className="p-3 border border-[#E2E8F0] rounded-xs">
                  <span className="block font-sans text-[10px] uppercase text-[#64748B]">Rejeitados</span>
                  <span className="text-base font-semibold text-[#B91C1C]">{rejectedCount}</span>
                </div>
                <div className="p-3 border border-[#E2E8F0] rounded-xs">
                  <span className="block font-sans text-[10px] uppercase text-[#64748B]">Taxa de revisão</span>
                  <span className="text-base font-semibold text-[#0A2540]">
                    {reviewableEntities.length > 0
                      ? `${(((confirmedCount + rejectedCount) / reviewableEntities.length) * 100).toFixed(0)}%`
                      : '0%'}
                  </span>
                </div>
              </div>
            )}

            {testResults && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-medium">
                  <span className="text-[#0A2540]">
                    Resultado:{' '}
                    <span className="font-mono text-[#047857]">
                      {testResults.filter((r) => r.passed).length}/{testResults.length} aprovado(s)
                    </span>
                  </span>
                  <span className="font-mono text-[11px] text-[#64748B]">
                    Tempo total: {testResults.reduce((a, r) => a + r.durationMs, 0).toFixed(0)} ms
                  </span>
                </div>
                <div className="border border-[#E2E8F0] rounded-sm overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] uppercase text-[#475569]">
                      <tr>
                        <th className="px-3 py-2">Código</th>
                        <th className="px-3 py-2">Verificação</th>
                        <th className="px-3 py-2">Categoria</th>
                        <th className="px-3 py-2">Detalhe</th>
                        <th className="px-3 py-2 text-right">ms</th>
                        <th className="px-3 py-2 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F5F9]">
                      {testResults.map((r) => (
                        <tr key={r.id}>
                          <td className="px-3 py-2 font-mono font-semibold text-[#0A2540]">{r.id}</td>
                          <td className="px-3 py-2 text-[#0A2540]">{r.name}</td>
                          <td className="px-3 py-2 text-[#64748B]">{r.category}</td>
                          <td className="px-3 py-2 text-[11px] text-[#475569]">{r.detail}</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-[#64748B]">
                            {r.durationMs.toFixed(0)}
                          </td>
                          <td className="px-3 py-2 text-center">
                            {r.passed ? (
                              <CheckCircle2 className="w-4 h-4 text-[#047857] inline" />
                            ) : (
                              <XCircle className="w-4 h-4 text-[#B91C1C] inline" />
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: Register Custom Authorized Fire Symbol */}
      {showNewSymModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white border border-[#CBD5E1] rounded-sm max-w-md w-full p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2">
              <h3 className="text-sm font-semibold text-[#0A2540]">Cadastrar Símbolo Próprio</h3>
              <button type="button" onClick={() => setShowNewSymModal(false)}>
                <X className="w-4 h-4 text-[#64748B]" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <label className="block">
                <span className="text-[11px] text-[#475569]">Código único *</span>
                <input
                  type="text"
                  placeholder="Ex.: ESP-COZ"
                  value={newSymCode}
                  onChange={(e) => setNewSymCode(e.target.value)}
                  className="mt-1 w-full px-2 py-1.5 border border-[#CBD5E1] rounded-xs font-mono"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[#475569]">Sigla no desenho</span>
                <input
                  type="text"
                  maxLength={4}
                  placeholder="Ex.: CK"
                  value={newSymShort}
                  onChange={(e) => setNewSymShort(e.target.value)}
                  className="mt-1 w-full px-2 py-1.5 border border-[#CBD5E1] rounded-xs font-mono"
                />
              </label>
            </div>

            <label className="block text-xs">
              <span className="text-[11px] text-[#475569]">Nome técnico *</span>
              <input
                type="text"
                placeholder="Ex.: Saponificante fixo em coifa"
                value={newSymName}
                onChange={(e) => setNewSymName(e.target.value)}
                className="mt-1 w-full px-2 py-1.5 border border-[#CBD5E1] rounded-xs"
              />
            </label>

            <div className="grid grid-cols-3 gap-2 text-xs">
              <label className="block col-span-2">
                <span className="text-[11px] text-[#475569]">Categoria</span>
                <select
                  value={newSymGroup}
                  onChange={(e) => setNewSymGroup(e.target.value as FireSymbolGroup)}
                  className="mt-1 w-full px-2 py-1.5 border border-[#CBD5E1] rounded-xs bg-white"
                >
                  {SYMBOL_GROUPS.map((g) => (
                    <option key={g.key} value={g.key}>
                      {g.code}. {g.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-[11px] text-[#475569]">Cor</span>
                <input
                  type="color"
                  value={newSymColor}
                  onChange={(e) => setNewSymColor(e.target.value)}
                  className="mt-1 w-full h-8 border border-[#CBD5E1] rounded-xs"
                />
              </label>
            </div>

            <label className="block text-xs">
              <span className="text-[11px] text-[#475569]">Formato geométrico</span>
              <select
                value={newSymShape}
                onChange={(e) => setNewSymShape(e.target.value as FireSymbolDef['shape'])}
                className="mt-1 w-full px-2 py-1.5 border border-[#CBD5E1] rounded-xs bg-white"
              >
                {SHAPE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs">
              <span className="text-[11px] text-[#475569]">Palavras-chave de legenda (separadas por vírgula)</span>
              <input
                type="text"
                placeholder="Ex.: COIFA, SAPONIFICANTE, CLASSE K"
                value={newSymKeywords}
                onChange={(e) => setNewSymKeywords(e.target.value)}
                className="mt-1 w-full px-2 py-1.5 border border-[#CBD5E1] rounded-xs"
              />
            </label>

            <label className="block text-xs">
              <span className="text-[11px] text-[#475569]">Descrição</span>
              <input
                type="text"
                placeholder="Uso e aplicação no projeto"
                value={newSymDesc}
                onChange={(e) => setNewSymDesc(e.target.value)}
                className="mt-1 w-full px-2 py-1.5 border border-[#CBD5E1] rounded-xs"
              />
            </label>

            <label className="flex items-start gap-2 p-2.5 bg-[#FFFBEB] border border-[#FDE68A] rounded-xs text-[11px] text-[#92400E]">
              <input
                type="checkbox"
                checked={newSymAuthorized}
                onChange={(e) => setNewSymAuthorized(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                <AlertTriangle className="w-3 h-3 inline mr-1" />
                Autorizo armazenar este símbolo exclusivamente na biblioteca interna da organização ativa.
              </span>
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowNewSymModal(false)}
                className="px-3 py-1.5 text-xs border border-[#CBD5E1] rounded-xs"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!newSymCode.trim() || !newSymName.trim() || !newSymAuthorized}
                onClick={() => void handleCreateCustomSymbol()}
                className="px-3 py-1.5 text-xs bg-[#0A2540] text-white rounded-xs flex items-center gap-1 disabled:opacity-40"
              >
                <Check className="w-3.5 h-3.5" />
                Salvar Símbolo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
