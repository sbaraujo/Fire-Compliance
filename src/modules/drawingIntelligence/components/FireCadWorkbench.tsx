/**
 * Interactive 2D Fire CAD Editor & Scale Calibration Workbench
 * 4-zone layout: Left (Pages/Layers/Symbols), Center (High-DPI Canvas with real PDF vector snap),
 * Right (Properties / 4-Method Calibration / Coverage / Dijkstra Evacuation Routes), Bottom (Coordinates & Status).
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Circle,
  Compass,
  Copy,
  CornerUpRight,
  Crop,
  Download,
  Eye,
  EyeOff,
  FileDown,
  FlipHorizontal2,
  FlipVertical2,
  Grid3X3,
  Hand,
  Hexagon,
  Layers,
  Lock,
  Magnet,
  Maximize2,
  Minimize2,
  Minus,
  MousePointer2,
  Move,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Printer,
  Radar,
  Redo2,
  RotateCw,
  Route,
  Ruler,
  Scaling,
  Search,
  Spline,
  Square,
  Trash2,
  Triangle,
  Type,
  Undo2,
  Unlock,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { generateUuid } from '../../../core/crypto';
import { generateCadSheetPdf, triggerSafeNativePrint } from '../../../core/pdfGenerator';
import type { SessionState } from '../../../domain/types';
import { downloadDxfFile } from '../dxfExporter';
import { rasterizePdfPage } from '../pdfVectorEngine';
import {
  applyOrthoConstraint,
  buildDeclaredScaleCalibration,
  buildSegmentCalibration,
  checkCotaDiscrepancy,
  computeShortestEvacuationRoute,
  findNearestSnap,
  formatAreaUnit,
  formatDistance,
  getEntityCentroid,
  isoDistNorm,
  measureAngleDeg,
  measurePolygonAreaM2,
  measurePolylineMeters,
  metersToValue,
  mirrorEntity,
  offsetLineEntity,
  parseDimensionToMeters,
  rotateEntityAround,
  SCALE_UNITS,
  scaleEntityAround,
  translateEntity,
  valueToMeters,
} from '../scaleEngine';
import {
  drawSymbolOnCanvas,
  getConfidenceTier,
  STANDARD_FIRE_SYMBOLS,
  SYMBOL_GROUPS,
} from '../symbolLibrary';
import type {
  CadLayerDef,
  CadLineType,
  CadTool,
  CadViewMode,
  CalibrationSegment,
  CoverageConfig,
  CustomSymbolRecord,
  DiscrepancyAlert,
  DrawingPageWorkState,
  DrawingRecord,
  FireSymbolDef,
  FireSymbolGroup,
  NormPt,
  ScaleUnit,
  SfddmEntity,
  SnapHit,
} from '../types';

interface Props {
  session: SessionState;
  drawing: DrawingRecord | null;
  originalDataUrl: string | null;
  entities: SfddmEntity[];
  customSymbols: CustomSymbolRecord[];
  initialPageNumber: number;
  onUpdateDrawing: (drawing: DrawingRecord) => Promise<void>;
  onSaveEntities: (items: SfddmEntity[]) => Promise<void>;
  onDeleteEntities: (ids: string[]) => Promise<void>;
  onGoToImport: () => void;
}

const VIEW_MODES: ReadonlyArray<{ key: CadViewMode; label: string }> = [
  { key: 'ORIGINAL', label: 'Original' },
  { key: 'VETORIZADO', label: 'Vetorizado' },
  { key: 'RECONHECIDO', label: 'Reconhecido' },
  { key: 'ANALISADO', label: 'Analisado' },
  { key: 'CORRIGIDO', label: 'Corrigido' },
];

const COMMON_SCALES = [25, 50, 75, 100, 125, 150, 200, 250, 500];

const TOOL_HINTS: Record<CadTool, string> = {
  SELECT: 'Clique para selecionar (Shift+clique para seleção múltipla). Delete remove selecionados.',
  PAN: 'Arraste para deslocar a planta. Roda do mouse aplica zoom no cursor.',
  ZOOM_WINDOW: 'Clique e arraste um retângulo para enquadrar a região.',
  CROP_AREA: 'Arraste para definir a área de recorte de análise da página.',
  CALIBRATE_2PT: 'Clique no 1º ponto e depois no 2º ponto de uma dimensão conhecida.',
  CALIBRATE_MULTI: 'Clique em pares de pontos para adicionar cotas ao ajuste por mínimos quadrados.',
  CALIBRATE_VERIFY: 'Clique nos dois extremos de uma cota escrita na planta para conferir discrepância.',
  MEASURE_LINEAR: 'Clique em 2 pontos para medir distância linear.',
  MEASURE_ANGLE: 'Clique em 3 pontos: ponto A, vértice (B) e ponto C para medir o ângulo (°).',
  MEASURE_AREA: 'Clique nos vértices do polígono. Duplo-clique ou Enter para finalizar.',
  MEASURE_PERIMETER: 'Clique nos pontos do perímetro. Duplo-clique ou Enter para finalizar.',
  MEASURE_DOOR: 'Clique nas duas faces do vão da porta para medir largura útil.',
  MEASURE_CORRIDOR: 'Clique nas duas paredes do corredor para medir largura livre.',
  MEASURE_DEVICE_DIST: 'Clique em dois dispositivos/equipamentos para medir o espaçamento.',
  DRAW_LINE: 'Clique no ponto inicial e no ponto final da linha.',
  DRAW_POLYLINE: 'Clique nos vértices da polilinha. Duplo-clique ou Enter para concluir.',
  DRAW_RECT: 'Clique no canto inicial e no canto oposto do retângulo.',
  DRAW_CIRCLE: 'Clique no centro e depois em um ponto da circunferência.',
  DRAW_ARC: 'Clique em 3 pontos: início, ponto de controle e fim do arco.',
  DRAW_POLYGON: 'Clique nos vértices do polígono fechado. Duplo-clique ou Enter para concluir.',
  DRAW_TEXT: 'Clique na planta para posicionar o texto técnico.',
  DRAW_DIMENSION: 'Clique em 2 pontos para inserir uma cota permanente na planta.',
  DRAW_HATCH: 'Clique nos vértices da área hachurada. Duplo-clique ou Enter para concluir.',
  PLACE_SYMBOL: 'Clique na planta para inserir o símbolo selecionado à esquerda.',
  EDIT_MOVE: 'Clique no ponto base e depois no ponto destino para mover a seleção.',
  EDIT_COPY: 'Clique no ponto base e depois no ponto destino para copiar a seleção.',
  EDIT_OFFSET: 'Use o painel de Propriedades para definir a distância do deslocamento (Offset).',
  EVAC_NODE: 'Clique na planta para adicionar um nó da rota de fuga (origem, corredor, porta, saída).',
  EVAC_EDGE: 'Clique no nó inicial e no nó final para conectar um trecho da rota de fuga.',
};

interface UndoAction {
  createdIds: string[];
  previousEntities: SfddmEntity[];
}

function setCanvasDash(ctx: CanvasRenderingContext2D, lineType: CadLineType) {
  if (lineType === 'DASHED') ctx.setLineDash([8, 5]);
  else if (lineType === 'DOTTED') ctx.setLineDash([2, 4]);
  else if (lineType === 'DASHDOT') ctx.setLineDash([10, 4, 2, 4]);
  else ctx.setLineDash([]);
}

function pointToSegmentDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Transforms unrotated normalized point (0..1) into display sheet space considering 0/90/180/270° rotation */
function normToDisplay(p: NormPt, rot: 0 | 90 | 180 | 270): NormPt {
  if (rot === 90) return { x: 1 - p.y, y: p.x };
  if (rot === 180) return { x: 1 - p.x, y: 1 - p.y };
  if (rot === 270) return { x: p.y, y: 1 - p.x };
  return p;
}

function displayToNorm(d: NormPt, rot: 0 | 90 | 180 | 270): NormPt {
  if (rot === 90) return { x: d.y, y: 1 - d.x };
  if (rot === 180) return { x: 1 - d.x, y: 1 - d.y };
  if (rot === 270) return { x: 1 - d.y, y: d.x };
  return d;
}

export const FireCadWorkbench: React.FC<Props> = ({
  session,
  drawing,
  originalDataUrl,
  entities,
  customSymbols,
  initialPageNumber,
  onUpdateDrawing,
  onSaveEntities,
  onDeleteEntities,
  onGoToImport,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const baseBitmapRef = useRef<HTMLCanvasElement | HTMLImageElement | null>(null);
  const baseKeyRef = useRef<string>('');

  const [activePageNum, setActivePageNum] = useState<number>(initialPageNumber || 1);
  const [viewMode, setViewMode] = useState<CadViewMode>('ANALISADO');
  const [tool, setTool] = useState<CadTool>('SELECT');
  const [rightTab, setRightTab] = useState<'PROPS' | 'SCALE' | 'COVERAGE' | 'ROUTES'>('SCALE');
  const [leftOpen, setLeftOpen] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);

  // Camera state: sheet coordinates (0..sheetW, 0..sheetH) -> screen = sheet * zoom + pan
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 24, y: 24 });
  const [canvasSize, setCanvasSize] = useState({ w: 960, h: 640 });
  const [baseReadyTick, setBaseReadyTick] = useState(0);
  const [isRasterizing, setIsRasterizing] = useState(false);
  const [rasterError, setRasterError] = useState<string | null>(null);

  // Helpers & draw state
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [gridEnabled, setGridEnabled] = useState(false);
  const [orthoEnabled, setOrthoEnabled] = useState(false);
  const [shiftHeld, setShiftHeld] = useState(false);

  const [activeLayerId, setActiveLayerId] = useState<string>('inc-hidrantes');
  const [drawColor, setDrawColor] = useState<string>('#DC2626');
  const [drawLineWidth, setDrawLineWidth] = useState<number>(2);
  const [drawLineType, setDrawLineType] = useState<CadLineType>('CONTINUOUS');
  const [activeSymbolCode, setActiveSymbolCode] = useState<string>('HID-ABR');
  const [symbolSearch, setSymbolSearch] = useState('');
  const [symbolGroupFilter, setSymbolGroupFilter] = useState<FireSymbolGroup | 'ALL'>('ALL');
  const [newLayerName, setNewLayerName] = useState('');

  // Interactive draft & selection
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [draftPoints, setDraftPoints] = useState<NormPt[]>([]);
  const [cursorNorm, setCursorNorm] = useState<NormPt | null>(null);
  const [activeSnap, setActiveSnap] = useState<SnapHit | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ sx: number; sy: number; px: number; py: number } | null>(null);
  const [dragBoxStart, setDragBoxStart] = useState<NormPt | null>(null);
  const [evacPendingFromId, setEvacPendingFromId] = useState<string | null>(null);

  // Undo / Redo stacks
  const [undoStack, setUndoStack] = useState<UndoAction[]>([]);
  const [redoStack, setRedoStack] = useState<UndoAction[]>([]);

  // In-page dialogs (zero window.prompt / window.alert)
  const [pendingTextPt, setPendingTextPt] = useState<NormPt | null>(null);
  const [pendingTextValue, setPendingTextValue] = useState('');

  const [pendingCalSegment, setPendingCalSegment] = useState<{
    mode: 'SINGLE' | 'MULTI' | 'VERIFY';
    a: NormPt;
    b: NormPt;
  } | null>(null);
  const [pendingCalValue, setPendingCalValue] = useState('10');
  const [pendingCalCotaLabel, setPendingCalCotaLabel] = useState('');

  // Calibration controls
  const [unit, setUnit] = useState<ScaleUnit>('m');
  const [declaredRatioInput, setDeclaredRatioInput] = useState<string>('100');
  const [selectedCotaPreset, setSelectedCotaPreset] = useState<string>('');
  const [multiSegments, setMultiSegments] = useState<CalibrationSegment[]>([]);
  const [calMessage, setCalMessage] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  // Properties transform inputs
  const [rotateDegInput, setRotateDegInput] = useState('90');
  const [scaleFactorInput, setScaleFactorInput] = useState('1.1');
  const [offsetDistInput, setOffsetDistInput] = useState('0.5');

  // Coverage config (radius must be user-confirmed, never invented as compliant!)
  const [coverage, setCoverage] = useState<CoverageConfig>({
    enabled: false,
    symbolGroup: 'B_HIDRANTES',
    radiusMeters: 30,
    sourceReference: '',
    showSpacingLines: true,
    showOverlap: false,
    showUncoveredGrid: false,
  });

  // Evacuation route controls
  const [evacNodeKind, setEvacNodeKind] = useState<'ORIGEM' | 'CORREDOR' | 'PORTA' | 'ESCADA' | 'SAIDA'>('ORIGEM');
  const [evacNodeLabel, setEvacNodeLabel] = useState('');
  const [evacWidthInput, setEvacWidthInput] = useState('1.20');
  const [routeOriginId, setRouteOriginId] = useState('');
  const [routeExitId, setRouteExitId] = useState('');
  const [showAltRoute, setShowAltRoute] = useState(false);

  // Print preview modal (no window.open)
  const [printPreviewUrl, setPrintPreviewUrl] = useState<string | null>(null);
  const [printScaleText, setPrintScaleText] = useState('1:100');

  useEffect(() => {
    if (initialPageNumber > 0) {
      setActivePageNum(initialPageNumber);
    }
  }, [initialPageNumber, drawing?.id]);

  const orderedPages = useMemo<DrawingPageWorkState[]>(() => {
    if (!drawing) return [];
    return [...drawing.pages].sort((a, b) => a.displayOrder - b.displayOrder);
  }, [drawing]);

  const activePage = useMemo<DrawingPageWorkState | null>(() => {
    if (!drawing || drawing.pages.length === 0) return null;
    return (
      drawing.pages.find((p) => p.originalPageNumber === activePageNum) ??
      orderedPages[0] ??
      null
    );
  }, [drawing, activePageNum, orderedPages]);

  useEffect(() => {
    if (activePage?.calibration?.unit) {
      setUnit(activePage.calibration.unit);
    }
    setSelectedIds([]);
    setDraftPoints([]);
    setEvacPendingFromId(null);
    setCalMessage(null);
  }, [activePage?.id]);

  const allSymbols = useMemo<FireSymbolDef[]>(
    () => [...STANDARD_FIRE_SYMBOLS, ...customSymbols],
    [customSymbols]
  );

  const symbolMap = useMemo(() => new Map(allSymbols.map((s) => [s.code, s])), [allSymbols]);

  const layerMap = useMemo(
    () => new Map((drawing?.layers ?? []).map((l) => [l.id, l])),
    [drawing?.layers]
  );

  const pageEntities = useMemo(
    () =>
      activePage
        ? entities.filter((e) => e.pageNumber === activePage.originalPageNumber)
        : [],
    [entities, activePage]
  );

  const aspectRatio = useMemo(() => {
    if (!activePage) return 1.414;
    return activePage.widthPts / Math.max(1, activePage.heightPts);
  }, [activePage]);

  // Display sheet size in base pixels (rotated if 90/270)
  const sheetBase = useMemo(() => {
    if (!activePage) return { w: 1190, h: 842 };
    const isSwapped = activePage.rotationDeg === 90 || activePage.rotationDeg === 270;
    const baseW = 1100;
    const baseH = Math.round(baseW / Math.max(0.25, Math.min(4, aspectRatio)));
    return isSwapped ? { w: baseH, h: baseW } : { w: baseW, h: baseH };
  }, [activePage, aspectRatio]);

  const fitExtents = useCallback(() => {
    const pad = 28;
    const availW = Math.max(120, canvasSize.w - pad * 2);
    const availH = Math.max(120, canvasSize.h - pad * 2);
    const z = Math.min(availW / sheetBase.w, availH / sheetBase.h, 3);
    const nextZoom = Math.max(0.15, z);
    setZoom(nextZoom);
    setPan({
      x: (canvasSize.w - sheetBase.w * nextZoom) / 2,
      y: (canvasSize.h - sheetBase.h * nextZoom) / 2,
    });
  }, [canvasSize.w, canvasSize.h, sheetBase.w, sheetBase.h]);

  // Resize observer on center viewport
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 50 && rect.height > 50) {
        setCanvasSize({ w: Math.floor(rect.width), h: Math.floor(rect.height) });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [leftOpen, fullscreen]);

  // Rasterize PDF / load image when page changes
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!drawing || !activePage) {
        baseBitmapRef.current = null;
        baseKeyRef.current = '';
        setBaseReadyTick((t) => t + 1);
        return;
      }
      if (drawing.format === 'DXF') {
        baseBitmapRef.current = null;
        baseKeyRef.current = `dxf:${drawing.id}`;
        setRasterError(null);
        setBaseReadyTick((t) => t + 1);
        return;
      }
      if (!originalDataUrl) {
        baseBitmapRef.current = null;
        return;
      }
      const key = `${drawing.id}:${activePage.originalPageNumber}:${activePage.resolutionDpi}`;
      if (baseKeyRef.current === key && baseBitmapRef.current) return;

      setIsRasterizing(true);
      setRasterError(null);
      try {
        if (drawing.format === 'PDF') {
          const off = document.createElement('canvas');
          await rasterizePdfPage({
            pdfDataUrl: originalDataUrl,
            pageNumber: activePage.originalPageNumber,
            dpi: activePage.resolutionDpi || drawing.analysisDpi || 150,
            canvas: off,
          });
          if (!cancelled) {
            baseBitmapRef.current = off;
            baseKeyRef.current = key;
            setBaseReadyTick((t) => t + 1);
          }
        } else {
          const img = new Image();
          await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = () => reject(new Error('Falha ao carregar imagem da planta.'));
            img.src = originalDataUrl;
          });
          if (!cancelled) {
            baseBitmapRef.current = img;
            baseKeyRef.current = key;
            setBaseReadyTick((t) => t + 1);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setRasterError(err instanceof Error ? err.message : 'Erro ao renderizar planta.');
          baseBitmapRef.current = null;
        }
      } finally {
        if (!cancelled) setIsRasterizing(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [drawing?.id, drawing?.format, drawing?.analysisDpi, activePage?.originalPageNumber, activePage?.resolutionDpi, originalDataUrl]);

  // Fit extents when switching page or drawing
  useEffect(() => {
    if (activePage) {
      fitExtents();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawing?.id, activePage?.originalPageNumber, activePage?.rotationDeg]);

  // Evacuation routes calculation (Dijkstra + optional alternative blocking first bottleneck edge)
  const evacNodes = useMemo(
    () => pageEntities.filter((e) => e.geomType === 'EVAC_NODE' && e.validationStatus !== 'REJEITADO'),
    [pageEntities]
  );
  const evacEdges = useMemo(
    () => pageEntities.filter((e) => e.geomType === 'EVAC_EDGE' && e.validationStatus !== 'REJEITADO'),
    [pageEntities]
  );

  const primaryRoute = useMemo(() => {
    if (!routeOriginId || evacNodes.length < 2 || evacEdges.length < 1) return null;
    return computeShortestEvacuationRoute({
      nodes: evacNodes,
      edges: evacEdges,
      originId: routeOriginId,
      targetExitId: routeExitId || undefined,
      cal: activePage?.calibration ?? null,
      aspectRatio,
    });
  }, [routeOriginId, routeExitId, evacNodes, evacEdges, activePage?.calibration, aspectRatio]);

  const altRoute = useMemo(() => {
    if (!showAltRoute || !primaryRoute || primaryRoute.edgeIds.length === 0) return null;
    return computeShortestEvacuationRoute({
      nodes: evacNodes,
      edges: evacEdges,
      originId: routeOriginId,
      targetExitId: routeExitId || undefined,
      cal: activePage?.calibration ?? null,
      aspectRatio,
      blockedEdgeId: primaryRoute.edgeIds[0],
    });
  }, [showAltRoute, primaryRoute, evacNodes, evacEdges, routeOriginId, routeExitId, activePage?.calibration, aspectRatio]);

  // Coverage eligible devices (NEVER auto-include < 70% unvalidated devices!)
  const coverageDevices = useMemo(() => {
    if (!coverage.enabled) return [];
    return pageEntities.filter((e) => {
      if (e.geomType !== 'SYMBOL' || e.validationStatus === 'REJEITADO') return false;
      if (e.validationStatus === 'PENDENTE' && e.confidence < 70) return false;
      if (coverage.symbolGroup !== 'ALL' && e.symbolGroup !== coverage.symbolGroup) return false;
      return e.points.length > 0;
    });
  }, [coverage.enabled, coverage.symbolGroup, pageEntities]);

  const coveragePairDistances = useMemo(() => {
    const cal = activePage?.calibration;
    if (!cal || coverageDevices.length < 2) return [];
    const pairs: Array<{ aLabel: string; bLabel: string; meters: number; exceedsDouble: boolean }> = [];
    for (let i = 0; i < coverageDevices.length; i++) {
      for (let j = i + 1; j < coverageDevices.length; j++) {
        const a = coverageDevices[i];
        const b = coverageDevices[j];
        const m = isoDistNorm(a.points[0], b.points[0], cal.pageAspectRatio) * cal.metersPerNormWidth;
        pairs.push({
          aLabel: a.text || a.symbolCode || `D${i + 1}`,
          bLabel: b.text || b.symbolCode || `D${j + 1}`,
          meters: m,
          exceedsDouble: m > coverage.radiusMeters * 2,
        });
      }
    }
    return pairs.sort((x, y) => x.meters - y.meters).slice(0, 20);
  }, [activePage?.calibration, coverageDevices, coverage.radiusMeters]);

  // Coordinate transforms: screen px <-> unrotated normalized (0..1)
  const normToScreen = useCallback(
    (p: NormPt): { x: number; y: number } => {
      const rot = activePage?.rotationDeg ?? 0;
      const d = normToDisplay(p, rot);
      return {
        x: d.x * sheetBase.w * zoom + pan.x,
        y: d.y * sheetBase.h * zoom + pan.y,
      };
    },
    [activePage?.rotationDeg, sheetBase.w, sheetBase.h, zoom, pan.x, pan.y]
  );

  const screenToNorm = useCallback(
    (sx: number, sy: number): NormPt => {
      const rot = activePage?.rotationDeg ?? 0;
      const dx = (sx - pan.x) / (sheetBase.w * zoom);
      const dy = (sy - pan.y) / (sheetBase.h * zoom);
      return displayToNorm({ x: dx, y: dy }, rot);
    },
    [activePage?.rotationDeg, sheetBase.w, sheetBase.h, zoom, pan.x, pan.y]
  );

  // Determine whether an entity is visible in current CadViewMode + layer state
  const isEntityVisible = useCallback(
    (e: SfddmEntity): boolean => {
      if (e.validationStatus === 'REJEITADO') return false;
      const layer = layerMap.get(e.layerId);
      if (layer && !layer.visible) return false;
      if (viewMode === 'ORIGINAL') {
        return drawing?.format === 'DXF' ? e.originLayer === 'A_ORIGINAL' : false;
      }
      if (viewMode === 'VETORIZADO') {
        return e.originLayer === 'A_ORIGINAL';
      }
      if (viewMode === 'RECONHECIDO') {
        return e.originLayer === 'B_RECONHECIDA' || e.geomType === 'TEXT' || e.geomType === 'SYMBOL';
      }
      if (viewMode === 'CORRIGIDO') {
        return e.originLayer === 'C_CORRIGIDA' || e.originLayer === 'D_USUARIO_CAD';
      }
      // ANALISADO: show everything except hide raw PDF vectors slightly dimmed when PDF raster is shown
      return true;
    },
    [layerMap, viewMode, drawing?.format]
  );

  const isEntityEditable = useCallback(
    (e: SfddmEntity): boolean => {
      if (!drawing) return false;
      if (drawing.lockOriginalBase && e.originLayer === 'A_ORIGINAL' && e.geomType !== 'TEXT') {
        return false;
      }
      const layer = layerMap.get(e.layerId);
      if (layer?.locked) return false;
      return true;
    },
    [drawing, layerMap]
  );

  // Undoable mutation helper
  const commitChanges = useCallback(
    async (params: { create?: SfddmEntity[]; update?: SfddmEntity[]; removeIds?: string[] }) => {
      const create = params.create ?? [];
      const update = params.update ?? [];
      const removeIds = params.removeIds ?? [];
      const prevMap = new Map(entities.map((e) => [e.id, e]));
      const previousEntities: SfddmEntity[] = [];
      for (const u of update) {
        const old = prevMap.get(u.id);
        if (old) previousEntities.push(old);
      }
      for (const rid of removeIds) {
        const old = prevMap.get(rid);
        if (old) previousEntities.push(old);
      }

      if (create.length > 0 || update.length > 0) {
        await onSaveEntities([...create, ...update]);
      }
      if (removeIds.length > 0) {
        await onDeleteEntities(removeIds);
      }
      setUndoStack((prev) => [
        ...prev.slice(-29),
        { createdIds: create.map((c) => c.id), previousEntities },
      ]);
      setRedoStack([]);
    },
    [entities, onSaveEntities, onDeleteEntities]
  );

  const handleUndo = useCallback(async () => {
    const last = undoStack[undoStack.length - 1];
    if (!last) return;
    const currentMap = new Map(entities.map((e) => [e.id, e]));
    const redoPrev: SfddmEntity[] = [];
    for (const cid of last.createdIds) {
      const cur = currentMap.get(cid);
      if (cur) redoPrev.push(cur);
    }
    for (const pe of last.previousEntities) {
      const cur = currentMap.get(pe.id);
      if (cur) redoPrev.push(cur);
    }
    const redoCreatedIds = last.previousEntities
      .filter((pe) => !currentMap.has(pe.id))
      .map((pe) => pe.id);

    if (last.createdIds.length > 0) {
      await onDeleteEntities(last.createdIds);
    }
    if (last.previousEntities.length > 0) {
      await onSaveEntities(last.previousEntities);
    }
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s.slice(-29), { createdIds: redoCreatedIds, previousEntities: redoPrev }]);
    setSelectedIds([]);
  }, [undoStack, entities, onDeleteEntities, onSaveEntities]);

  const handleRedo = useCallback(async () => {
    const last = redoStack[redoStack.length - 1];
    if (!last) return;
    const currentMap = new Map(entities.map((e) => [e.id, e]));
    const undoPrev: SfddmEntity[] = [];
    for (const pe of last.previousEntities) {
      const cur = currentMap.get(pe.id);
      if (cur) undoPrev.push(cur);
    }
    const undoCreatedIds = last.previousEntities
      .filter((pe) => !currentMap.has(pe.id))
      .map((pe) => pe.id);

    if (last.createdIds.length > 0) {
      await onDeleteEntities(last.createdIds);
    }
    if (last.previousEntities.length > 0) {
      await onSaveEntities(last.previousEntities);
    }
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s.slice(-29), { createdIds: undoCreatedIds, previousEntities: undoPrev }]);
    setSelectedIds([]);
  }, [redoStack, entities, onDeleteEntities, onSaveEntities]);

  const makeBaseEntity = useCallback(
    (overrides: Partial<SfddmEntity> & { geomType: SfddmEntity['geomType']; points: NormPt[] }): SfddmEntity => {
      const now = new Date().toISOString();
      const layer = layerMap.get(activeLayerId);
      return {
        id: generateUuid(),
        organizationId: session.activeOrganizationId,
        drawingId: drawing!.id,
        projectId: drawing!.projectId,
        buildingId: drawing!.buildingId,
        pageNumber: activePage!.originalPageNumber,
        floorLabel: activePage!.floorLabel,
        originLayer: 'D_USUARIO_CAD',
        layerId: activeLayerId,
        color: drawColor || layer?.color || '#1677A8',
        lineWidth: drawLineWidth,
        lineType: drawLineType,
        recognitionSource: 'USER_CAD',
        confidence: 100,
        validationStatus: 'CONFIRMADO',
        validatedBy: session.user.fullName,
        validatedAt: now,
        history: [{ at: now, by: session.user.fullName, action: `Criado no Editor CAD (${overrides.geomType})` }],
        createdAt: now,
        updatedAt: now,
        ...overrides,
      };
    },
    [activeLayerId, activePage, drawColor, drawLineType, drawLineWidth, drawing, layerMap, session]
  );

  // Finish multi-point draft (polyline / polygon / hatch / area / perimeter)
  const finishMultiPointDraft = useCallback(
    async (pts: NormPt[]) => {
      if (!drawing || !activePage) return;
      const cal = activePage.calibration;
      if (tool === 'DRAW_POLYLINE' && pts.length >= 2) {
        const lenM = measurePolylineMeters(pts, cal, false);
        const ent = makeBaseEntity({
          geomType: 'POLYLINE',
          points: pts,
          measuredValueMeters: lenM ?? undefined,
          uncertaintyMeters: lenM && cal ? (lenM * cal.uncertaintyPercent) / 100 : undefined,
        });
        await commitChanges({ create: [ent] });
      } else if ((tool === 'DRAW_POLYGON' || tool === 'DRAW_HATCH') && pts.length >= 3) {
        const area = measurePolygonAreaM2(pts, cal);
        const perim = measurePolylineMeters(pts, cal, true);
        const ent = makeBaseEntity({
          geomType: tool === 'DRAW_HATCH' ? 'HATCH' : 'POLYGON',
          layerId: tool === 'DRAW_HATCH' ? 'cad-anotacoes' : activeLayerId,
          points: pts,
          fillColor: drawColor,
          measuredAreaM2: area ?? undefined,
          measuredValueMeters: perim ?? undefined,
        });
        await commitChanges({ create: [ent] });
      } else if (tool === 'MEASURE_AREA' && pts.length >= 3) {
        const area = measurePolygonAreaM2(pts, cal);
        const perim = measurePolylineMeters(pts, cal, true);
        const ent = makeBaseEntity({
          geomType: 'POLYGON',
          layerId: 'cad-cotas',
          color: '#1677A8',
          fillColor: '#00B4D8',
          lineWidth: 1.5,
          lineType: 'DASHED',
          points: pts,
          text: area !== null ? `Área: ${formatAreaUnit(area, unit)}` : 'Área (calibre a escala)',
          measuredAreaM2: area ?? undefined,
          measuredValueMeters: perim ?? undefined,
          measurementKind: 'AREA',
        });
        await commitChanges({ create: [ent] });
      } else if (tool === 'MEASURE_PERIMETER' && pts.length >= 2) {
        const perim = measurePolylineMeters(pts, cal, pts.length >= 3);
        const ent = makeBaseEntity({
          geomType: 'POLYLINE',
          layerId: 'cad-cotas',
          color: '#0369A1',
          lineWidth: 1.8,
          points: pts.length >= 3 ? [...pts, pts[0]] : pts,
          text: perim !== null ? `Perím.: ${formatDistance(perim, unit)}` : 'Perímetro (sem escala)',
          measuredValueMeters: perim ?? undefined,
          uncertaintyMeters: perim && cal ? (perim * cal.uncertaintyPercent) / 100 : undefined,
          measurementKind: 'PERIMETER',
        });
        await commitChanges({ create: [ent] });
      }
      setDraftPoints([]);
    },
    [activeLayerId, activePage, commitChanges, drawColor, drawing, makeBaseEntity, tool, unit]
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      if (e.key === 'Shift') setShiftHeld(true);
      if (inInput) return;

      if (e.key === 'Escape') {
        setDraftPoints([]);
        setDragBoxStart(null);
        setEvacPendingFromId(null);
        setPendingTextPt(null);
        setPendingCalSegment(null);
        if (tool !== 'SELECT') setTool('SELECT');
        else setSelectedIds([]);
      } else if (e.key === 'Enter' && draftPoints.length >= 2) {
        e.preventDefault();
        void finishMultiPointDraft(draftPoints);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIds.length > 0) {
        e.preventDefault();
        const removable = pageEntities
          .filter((ent) => selectedIds.includes(ent.id) && isEntityEditable(ent))
          .map((ent) => ent.id);
        if (removable.length > 0) {
          void commitChanges({ removeIds: removable });
          setSelectedIds((prev) => prev.filter((id) => !removable.includes(id)));
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) void handleRedo();
        else void handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        void handleRedo();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') setShiftHeld(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [commitChanges, draftPoints, finishMultiPointDraft, handleRedo, handleUndo, isEntityEditable, pageEntities, selectedIds, tool]);

  // Resolve cursor with snap + ortho
  const resolvePoint = useCallback(
    (rawNorm: NormPt, anchor?: NormPt): { pt: NormPt; snap: SnapHit | null } => {
      let pt = rawNorm;
      const useOrtho = (orthoEnabled || shiftHeld) && Boolean(anchor);
      if (useOrtho && anchor) {
        pt = applyOrthoConstraint(anchor, pt, aspectRatio);
      }
      const tolNorm = 11 / Math.max(1, sheetBase.w * zoom);
      const snap =
        snapEnabled || gridEnabled
          ? findNearestSnap({
              cursor: pt,
              entities: pageEntities.filter((e) => e.validationStatus !== 'REJEITADO'),
              toleranceNorm: tolNorm,
              aspectRatio,
              enableObjectSnap: snapEnabled,
              enableGridSnap: gridEnabled,
              gridStepNormX: 0.02,
              gridStepNormY: 0.02 * aspectRatio,
            })
          : null;
      if (snap) {
        pt = snap.point;
      }
      return { pt, snap };
    },
    [aspectRatio, gridEnabled, orthoEnabled, pageEntities, sheetBase.w, shiftHeld, snapEnabled, zoom]
  );

  // Hit test for SELECT / EVAC_EDGE
  const hitTestEntity = useCallback(
    (clickPt: NormPt, filterGeom?: SfddmEntity['geomType']): SfddmEntity | null => {
      const tolPx = 10;
      const cScreen = normToScreen(clickPt);
      // Reverse order so user CAD elements drawn on top hit first
      const candidates = [...pageEntities].reverse();
      for (const e of candidates) {
        if (!isEntityVisible(e)) continue;
        if (filterGeom && e.geomType !== filterGeom) continue;
        if (e.points.length === 0) continue;

        if (e.geomType === 'SYMBOL' || e.geomType === 'EVAC_NODE' || e.geomType === 'TEXT') {
          const ps = normToScreen(e.points[0]);
          const rad = e.geomType === 'TEXT' ? 28 : 15;
          if (Math.hypot(cScreen.x - ps.x, cScreen.y - ps.y) <= rad) return e;
          continue;
        }
        if (e.geomType === 'CIRCLE' && e.radiusNorm) {
          const ps = normToScreen(e.points[0]);
          const rPx = e.radiusNorm * sheetBase.w * zoom;
          const d = Math.hypot(cScreen.x - ps.x, cScreen.y - ps.y);
          if (Math.abs(d - rPx) <= tolPx || d <= Math.min(12, rPx)) return e;
          continue;
        }
        if (e.geomType === 'RECT' && e.points.length >= 2) {
          const p0 = normToScreen(e.points[0]);
          const p1 = normToScreen(e.points[1]);
          const minX = Math.min(p0.x, p1.x);
          const maxX = Math.max(p0.x, p1.x);
          const minY = Math.min(p0.y, p1.y);
          const maxY = Math.max(p0.y, p1.y);
          const nearEdge =
            pointToSegmentDist(cScreen.x, cScreen.y, minX, minY, maxX, minY) <= tolPx ||
            pointToSegmentDist(cScreen.x, cScreen.y, maxX, minY, maxX, maxY) <= tolPx ||
            pointToSegmentDist(cScreen.x, cScreen.y, maxX, maxY, minX, maxY) <= tolPx ||
            pointToSegmentDist(cScreen.x, cScreen.y, minX, maxY, minX, minY) <= tolPx;
          if (nearEdge) return e;
          continue;
        }
        for (let i = 0; i < e.points.length - 1; i++) {
          const a = normToScreen(e.points[i]);
          const b = normToScreen(e.points[i + 1]);
          if (pointToSegmentDist(cScreen.x, cScreen.y, a.x, a.y, b.x, b.y) <= tolPx) {
            return e;
          }
        }
        if ((e.geomType === 'POLYGON' || e.geomType === 'HATCH') && e.points.length >= 3) {
          const a = normToScreen(e.points[e.points.length - 1]);
          const b = normToScreen(e.points[0]);
          if (pointToSegmentDist(cScreen.x, cScreen.y, a.x, a.y, b.x, b.y) <= tolPx) {
            return e;
          }
        }
      }
      return null;
    },
    [isEntityVisible, normToScreen, pageEntities, sheetBase.w, zoom]
  );

  // Canvas pointer handlers
  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const nextZoom = Math.max(0.15, Math.min(14, zoom * factor));
    const ratio = nextZoom / zoom;
    setPan({
      x: mx - (mx - pan.x) * ratio,
      y: my - (my - pan.y) * ratio,
    });
    setZoom(nextZoom);
  };

  const handleMouseDown = async (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!drawing || !activePage) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (e.button === 1 || tool === 'PAN') {
      setIsPanning(true);
      panStartRef.current = { sx, sy, px: pan.x, py: pan.y };
      return;
    }
    if (e.button !== 0) return;

    const rawNorm = screenToNorm(sx, sy);

    if (tool === 'ZOOM_WINDOW' || tool === 'CROP_AREA') {
      setDragBoxStart(rawNorm);
      return;
    }

    if (tool === 'SELECT') {
      const hit = hitTestEntity(rawNorm);
      if (!hit) {
        if (!e.shiftKey) setSelectedIds([]);
        return;
      }
      if (e.shiftKey) {
        setSelectedIds((prev) =>
          prev.includes(hit.id) ? prev.filter((id) => id !== hit.id) : [...prev, hit.id]
        );
      } else {
        setSelectedIds([hit.id]);
        setRightTab('PROPS');
      }
      return;
    }

    const anchor = draftPoints.length > 0 ? draftPoints[draftPoints.length - 1] : undefined;
    const { pt } = resolvePoint(rawNorm, anchor);
    const cal = activePage.calibration;

    if (tool === 'DRAW_TEXT') {
      setPendingTextPt(pt);
      setPendingTextValue('');
      return;
    }

    if (tool === 'PLACE_SYMBOL') {
      const sym = symbolMap.get(activeSymbolCode) ?? STANDARD_FIRE_SYMBOLS[0];
      const count = pageEntities.filter((en) => en.geomType === 'SYMBOL' && en.symbolCode === sym.code).length + 1;
      const ent = makeBaseEntity({
        geomType: 'SYMBOL',
        points: [pt],
        color: sym.color,
        symbolCode: sym.code,
        symbolGroup: sym.group,
        symbolName: sym.name,
        text: `${sym.shortTag}-${String(count).padStart(2, '0')}`,
      });
      await commitChanges({ create: [ent] });
      return;
    }

    if (tool === 'EVAC_NODE') {
      const count = evacNodes.length + 1;
      const wM = Number(evacWidthInput.replace(',', '.')) || 1.2;
      const label = evacNodeLabel.trim() || `${evacNodeKind === 'SAIDA' ? 'SAÍDA' : evacNodeKind.slice(0, 4)}-${count}`;
      const ent = makeBaseEntity({
        geomType: 'EVAC_NODE',
        layerId: 'inc-emergencia',
        color: evacNodeKind === 'SAIDA' ? '#15803D' : evacNodeKind === 'ORIGEM' ? '#DC2626' : '#0369A1',
        points: [pt],
        text: label,
        evacNodeKind,
        evacWidthMeters: wM,
      });
      await commitChanges({ create: [ent] });
      if (evacNodeKind === 'ORIGEM' && !routeOriginId) setRouteOriginId(ent.id);
      if (evacNodeKind === 'SAIDA' && !routeExitId) setRouteExitId(ent.id);
      setEvacNodeLabel('');
      return;
    }

    if (tool === 'EVAC_EDGE') {
      const hitNode = hitTestEntity(rawNorm, 'EVAC_NODE');
      if (!hitNode) return;
      if (!evacPendingFromId) {
        setEvacPendingFromId(hitNode.id);
        return;
      }
      if (evacPendingFromId === hitNode.id) {
        setEvacPendingFromId(null);
        return;
      }
      const fromNode = evacNodes.find((n) => n.id === evacPendingFromId);
      if (fromNode && fromNode.points[0] && hitNode.points[0]) {
        const lenM = measurePolylineMeters([fromNode.points[0], hitNode.points[0]], cal, false);
        const wM = Number(evacWidthInput.replace(',', '.')) || 1.2;
        const edge = makeBaseEntity({
          geomType: 'EVAC_EDGE',
          layerId: 'inc-emergencia',
          color: '#047857',
          lineWidth: 2,
          points: [fromNode.points[0], hitNode.points[0]],
          evacFromId: fromNode.id,
          evacToId: hitNode.id,
          evacWidthMeters: wM,
          measuredValueMeters: lenM ?? undefined,
          text: lenM ? `${formatDistance(lenM, unit)}` : undefined,
        });
        await commitChanges({ create: [edge] });
      }
      setEvacPendingFromId(null);
      return;
    }

    // Move / Copy 2-click tools
    if (tool === 'EDIT_MOVE' || tool === 'EDIT_COPY') {
      if (selectedIds.length === 0) return;
      if (draftPoints.length === 0) {
        setDraftPoints([pt]);
        return;
      }
      const base = draftPoints[0];
      const dx = pt.x - base.x;
      const dy = pt.y - base.y;
      const targets = pageEntities.filter((en) => selectedIds.includes(en.id));
      if (tool === 'EDIT_MOVE') {
        const editable = targets.filter(isEntityEditable);
        const moved = editable.map((en) => {
          const t = translateEntity(en, dx, dy);
          return {
            ...t,
            originLayer: en.originLayer === 'B_RECONHECIDA' ? ('C_CORRIGIDA' as const) : en.originLayer,
            history: [
              ...en.history,
              { at: t.updatedAt, by: session.user.fullName, action: 'Movido no Editor CAD' },
            ],
          };
        });
        if (moved.length > 0) await commitChanges({ update: moved });
      } else {
        const now = new Date().toISOString();
        const copies = targets.map((en) => ({
          ...translateEntity(en, dx, dy),
          id: generateUuid(),
          originLayer: 'D_USUARIO_CAD' as const,
          createdAt: now,
          updatedAt: now,
          history: [{ at: now, by: session.user.fullName, action: 'Copiado no Editor CAD' }],
        }));
        if (copies.length > 0) {
          await commitChanges({ create: copies });
          setSelectedIds(copies.map((c) => c.id));
        }
      }
      setDraftPoints([]);
      setTool('SELECT');
      return;
    }

    // Calibration 2-point / multi / verify
    if (tool === 'CALIBRATE_2PT' || tool === 'CALIBRATE_MULTI' || tool === 'CALIBRATE_VERIFY') {
      if (draftPoints.length === 0) {
        setDraftPoints([pt]);
        return;
      }
      const a = draftPoints[0];
      setDraftPoints([]);
      const presetMeters = selectedCotaPreset ? parseDimensionToMeters(selectedCotaPreset, unit) : null;
      setPendingCalValue(
        presetMeters ? metersToValue(presetMeters, unit).toFixed(2) : unit === 'm' ? '10.00' : '1000'
      );
      setPendingCalCotaLabel(selectedCotaPreset || '');
      setPendingCalSegment({
        mode: tool === 'CALIBRATE_MULTI' ? 'MULTI' : tool === 'CALIBRATE_VERIFY' ? 'VERIFY' : 'SINGLE',
        a,
        b: pt,
      });
      return;
    }

    // 2-point drawing / measurement tools
    if (
      tool === 'DRAW_LINE' ||
      tool === 'DRAW_RECT' ||
      tool === 'DRAW_CIRCLE' ||
      tool === 'DRAW_DIMENSION' ||
      tool === 'MEASURE_LINEAR' ||
      tool === 'MEASURE_DOOR' ||
      tool === 'MEASURE_CORRIDOR' ||
      tool === 'MEASURE_DEVICE_DIST'
    ) {
      if (draftPoints.length === 0) {
        setDraftPoints([pt]);
        return;
      }
      const a = draftPoints[0];
      setDraftPoints([]);

      if (tool === 'DRAW_LINE') {
        const lenM = measurePolylineMeters([a, pt], cal, false);
        await commitChanges({
          create: [
            makeBaseEntity({
              geomType: 'LINE',
              points: [a, pt],
              measuredValueMeters: lenM ?? undefined,
            }),
          ],
        });
      } else if (tool === 'DRAW_RECT') {
        const minX = Math.min(a.x, pt.x);
        const maxX = Math.max(a.x, pt.x);
        const minY = Math.min(a.y, pt.y);
        const maxY = Math.max(a.y, pt.y);
        const area = measurePolygonAreaM2(
          [
            { x: minX, y: minY },
            { x: maxX, y: minY },
            { x: maxX, y: maxY },
            { x: minX, y: maxY },
          ],
          cal
        );
        await commitChanges({
          create: [
            makeBaseEntity({
              geomType: 'RECT',
              points: [
                { x: minX, y: minY },
                { x: maxX, y: maxY },
              ],
              measuredAreaM2: area ?? undefined,
            }),
          ],
        });
      } else if (tool === 'DRAW_CIRCLE') {
        const rIso = isoDistNorm(a, pt, aspectRatio);
        if (rIso < 0.001) return;
        const rM = cal ? rIso * cal.metersPerNormWidth : null;
        await commitChanges({
          create: [
            makeBaseEntity({
              geomType: 'CIRCLE',
              points: [a],
              radiusNorm: rIso,
              measuredValueMeters: rM ?? undefined,
              measuredAreaM2: rM ? Math.PI * rM * rM : undefined,
            }),
          ],
        });
      } else {
        const lenM = measurePolylineMeters([a, pt], cal, false);
        const prefix =
          tool === 'MEASURE_DOOR'
            ? 'Porta: '
            : tool === 'MEASURE_CORRIDOR'
            ? 'Corredor: '
            : tool === 'MEASURE_DEVICE_DIST'
            ? 'Dist.: '
            : '';
        await commitChanges({
          create: [
            makeBaseEntity({
              geomType: 'DIMENSION',
              layerId: 'cad-cotas',
              color: tool === 'MEASURE_DOOR' ? '#7C2D12' : tool === 'MEASURE_CORRIDOR' ? '#0F766E' : '#1677A8',
              lineWidth: 1.5,
              points: [a, pt],
              text: lenM !== null ? `${prefix}${formatDistance(lenM, unit)}` : `${prefix}sem escala`,
              measuredValueMeters: lenM ?? undefined,
              uncertaintyMeters: lenM && cal ? (lenM * cal.uncertaintyPercent) / 100 : undefined,
              measurementKind: tool,
            }),
          ],
        });
      }
      return;
    }

    // 3-point tools (Arc & Angle)
    if (tool === 'DRAW_ARC' || tool === 'MEASURE_ANGLE') {
      const next = [...draftPoints, pt];
      if (next.length < 3) {
        setDraftPoints(next);
        return;
      }
      setDraftPoints([]);
      if (tool === 'DRAW_ARC') {
        await commitChanges({
          create: [makeBaseEntity({ geomType: 'ARC', points: next })],
        });
      } else {
        const deg = measureAngleDeg(next[0], next[1], next[2], aspectRatio);
        await commitChanges({
          create: [
            makeBaseEntity({
              geomType: 'ANGLE_DIM',
              layerId: 'cad-cotas',
              color: '#6D28D9',
              lineWidth: 1.5,
              points: next,
              measuredAngleDeg: deg,
              text: `${deg.toFixed(1)}°`,
              measurementKind: 'ANGLE',
            }),
          ],
        });
      }
      return;
    }

    // Multi-point tools
    if (
      tool === 'DRAW_POLYLINE' ||
      tool === 'DRAW_POLYGON' ||
      tool === 'DRAW_HATCH' ||
      tool === 'MEASURE_AREA' ||
      tool === 'MEASURE_PERIMETER'
    ) {
      setDraftPoints((prev) => [...prev, pt]);
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (isPanning && panStartRef.current) {
      setPan({
        x: panStartRef.current.px + (sx - panStartRef.current.sx),
        y: panStartRef.current.py + (sy - panStartRef.current.sy),
      });
      return;
    }

    const rawNorm = screenToNorm(sx, sy);
    const anchor = draftPoints.length > 0 ? draftPoints[draftPoints.length - 1] : undefined;
    const { pt, snap } = resolvePoint(rawNorm, anchor);
    setCursorNorm(pt);
    setActiveSnap(snap);
  };

  const handleMouseUp = async (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (isPanning) {
      setIsPanning(false);
      panStartRef.current = null;
      return;
    }
    if (dragBoxStart && activePage && drawing) {
      const rect = e.currentTarget.getBoundingClientRect();
      const endNorm = screenToNorm(e.clientX - rect.left, e.clientY - rect.top);
      const minX = Math.max(0, Math.min(dragBoxStart.x, endNorm.x));
      const maxX = Math.min(1, Math.max(dragBoxStart.x, endNorm.x));
      const minY = Math.max(0, Math.min(dragBoxStart.y, endNorm.y));
      const maxY = Math.min(1, Math.max(dragBoxStart.y, endNorm.y));
      setDragBoxStart(null);

      if (maxX - minX > 0.01 && maxY - minY > 0.01) {
        if (tool === 'ZOOM_WINDOW') {
          const rot = activePage.rotationDeg;
          const c0 = normToDisplay({ x: minX, y: minY }, rot);
          const c1 = normToDisplay({ x: maxX, y: maxY }, rot);
          const dxMin = Math.min(c0.x, c1.x);
          const dxMax = Math.max(c0.x, c1.x);
          const dyMin = Math.min(c0.y, c1.y);
          const dyMax = Math.max(c0.y, c1.y);
          const boxW = Math.max(0.01, dxMax - dxMin) * sheetBase.w;
          const boxH = Math.max(0.01, dyMax - dyMin) * sheetBase.h;
          const nextZoom = Math.min(14, Math.min((canvasSize.w - 40) / boxW, (canvasSize.h - 40) / boxH));
          setZoom(nextZoom);
          setPan({
            x: canvasSize.w / 2 - ((dxMin + dxMax) / 2) * sheetBase.w * nextZoom,
            y: canvasSize.h / 2 - ((dyMin + dyMax) / 2) * sheetBase.h * nextZoom,
          });
          setTool('SELECT');
        } else if (tool === 'CROP_AREA') {
          const nextPages = drawing.pages.map((p) =>
            p.id === activePage.id
              ? { ...p, cropBox: { x: minX, y: minY, w: maxX - minX, h: maxY - minY } }
              : p
          );
          await onUpdateDrawing({ ...drawing, pages: nextPages });
          setTool('SELECT');
        }
      }
    }
  };

  const handleDoubleClick = () => {
    if (
      draftPoints.length >= 2 &&
      (tool === 'DRAW_POLYLINE' ||
        tool === 'DRAW_POLYGON' ||
        tool === 'DRAW_HATCH' ||
        tool === 'MEASURE_AREA' ||
        tool === 'MEASURE_PERIMETER')
    ) {
      // Remove duplicate point added by the second click of double-click if identical
      const clean =
        draftPoints.length >= 3 &&
        Math.hypot(
          draftPoints[draftPoints.length - 1].x - draftPoints[draftPoints.length - 2].x,
          draftPoints[draftPoints.length - 1].y - draftPoints[draftPoints.length - 2].y
        ) < 0.0005
          ? draftPoints.slice(0, -1)
          : draftPoints;
      void finishMultiPointDraft(clean);
    }
  };

  // Master Canvas Render Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.floor(canvasSize.w * dpr));
    canvas.height = Math.max(1, Math.floor(canvasSize.h * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Clean neutral drafting background
    ctx.fillStyle = '#E6ECF2';
    ctx.fillRect(0, 0, canvasSize.w, canvasSize.h);

    if (!drawing || !activePage) return;

    const rot = activePage.rotationDeg;
    const sheetX = pan.x;
    const sheetY = pan.y;
    const sheetW = sheetBase.w * zoom;
    const sheetH = sheetBase.h * zoom;

    // Sheet border & crisp white background
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(sheetX, sheetY, sheetW, sheetH);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1;
    ctx.strokeRect(sheetX, sheetY, sheetW, sheetH);

    // Draw raster base (except pure VETORIZADO mode where vectors shine cleanly)
    const baseImg = baseBitmapRef.current;
    if (baseImg && viewMode !== 'VETORIZADO') {
      ctx.save();
      if (viewMode === 'RECONHECIDO' || viewMode === 'CORRIGIDO') {
        ctx.globalAlpha = 0.42;
      } else if (viewMode === 'ANALISADO') {
        ctx.globalAlpha = 0.88;
      }
      ctx.translate(sheetX + sheetW / 2, sheetY + sheetH / 2);
      ctx.rotate((rot * Math.PI) / 180);
      const drawW = rot === 90 || rot === 270 ? sheetH : sheetW;
      const drawH = rot === 90 || rot === 270 ? sheetW : sheetH;
      ctx.drawImage(baseImg, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();
    }

    // Optional CAD Grid
    if (gridEnabled) {
      ctx.save();
      ctx.strokeStyle = 'rgba(22, 119, 168, 0.14)';
      ctx.lineWidth = 1;
      const stepX = 0.02;
      const stepY = 0.02 * aspectRatio;
      for (let gx = 0; gx <= 1.0001; gx += stepX) {
        const a = normToScreen({ x: gx, y: 0 });
        const b = normToScreen({ x: gx, y: 1 });
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      for (let gy = 0; gy <= 1.0001; gy += stepY) {
        const a = normToScreen({ x: 0, y: gy });
        const b = normToScreen({ x: 1, y: gy });
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Crop Box shading if active
    if (activePage.cropBox) {
      const cb = activePage.cropBox;
      const p0 = normToScreen({ x: cb.x, y: cb.y });
      const p1 = normToScreen({ x: cb.x + cb.w, y: cb.y + cb.h });
      const rx = Math.min(p0.x, p1.x);
      const ry = Math.min(p0.y, p1.y);
      const rw = Math.abs(p1.x - p0.x);
      const rh = Math.abs(p1.y - p0.y);
      ctx.save();
      ctx.strokeStyle = '#1677A8';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Coverage Analysis Overlay
    const cal = activePage.calibration;
    if (coverage.enabled && cal && coverageDevices.length > 0 && coverage.radiusMeters > 0) {
      const rNorm = coverage.radiusMeters / Math.max(0.001, cal.metersPerNormWidth);
      const rPx = rNorm * sheetBase.w * zoom;
      ctx.save();

      // Optional uncovered sample grid inside margins
      if (coverage.showUncoveredGrid) {
        const mb = activePage.cropBox ?? activePage.marginsBox;
        const cols = 22;
        const rows = 15;
        ctx.fillStyle = 'rgba(220, 38, 38, 0.18)';
        for (let i = 0; i < cols; i++) {
          for (let j = 0; j < rows; j++) {
            const sample: NormPt = {
              x: mb.x + ((i + 0.5) / cols) * mb.w,
              y: mb.y + ((j + 0.5) / rows) * mb.h,
            };
            const covered = coverageDevices.some(
              (dev) => isoDistNorm(sample, dev.points[0], cal.pageAspectRatio) * cal.metersPerNormWidth <= coverage.radiusMeters
            );
            if (!covered) {
              const sp = normToScreen(sample);
              ctx.fillRect(sp.x - 2.5, sp.y - 2.5, 5, 5);
            }
          }
        }
      }

      for (const dev of coverageDevices) {
        const c = normToScreen(dev.points[0]);
        ctx.beginPath();
        ctx.arc(c.x, c.y, rPx, 0, Math.PI * 2);
        ctx.fillStyle = coverage.showOverlap ? 'rgba(0, 180, 216, 0.16)' : 'rgba(22, 119, 168, 0.09)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(22, 119, 168, 0.65)';
        ctx.lineWidth = 1.25;
        ctx.setLineDash([5, 4]);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      if (coverage.showSpacingLines && coverageDevices.length >= 2) {
        for (let i = 0; i < coverageDevices.length; i++) {
          for (let j = i + 1; j < coverageDevices.length; j++) {
            const a = coverageDevices[i].points[0];
            const b = coverageDevices[j].points[0];
            const distM = isoDistNorm(a, b, cal.pageAspectRatio) * cal.metersPerNormWidth;
            if (distM > coverage.radiusMeters * 3) continue;
            const sa = normToScreen(a);
            const sb = normToScreen(b);
            const ok = distM <= coverage.radiusMeters * 2;
            ctx.beginPath();
            ctx.moveTo(sa.x, sa.y);
            ctx.lineTo(sb.x, sb.y);
            ctx.strokeStyle = ok ? 'rgba(4, 120, 87, 0.55)' : 'rgba(185, 28, 28, 0.65)';
            ctx.lineWidth = 1;
            ctx.stroke();
            const mx = (sa.x + sb.x) / 2;
            const my = (sa.y + sb.y) / 2;
            ctx.font = '600 10px monospace';
            ctx.fillStyle = ok ? '#065F46' : '#991B1B';
            ctx.textAlign = 'center';
            ctx.fillText(formatDistance(distM, unit, 1), mx, my - 3);
          }
        }
      }
      ctx.restore();
    }

    // Draw SFDDM & CAD Entities
    const selSet = new Set(selectedIds);
    const primEdgeSet = new Set(primaryRoute?.edgeIds ?? []);
    const altEdgeSet = new Set(altRoute?.edgeIds ?? []);

    for (const e of pageEntities) {
      if (!isEntityVisible(e)) continue;
      if (e.points.length === 0) continue;

      const isSel = selSet.has(e.id);
      const isOrigVectorOverRaster =
        e.originLayer === 'A_ORIGINAL' && e.geomType !== 'TEXT' && viewMode === 'ANALISADO' && Boolean(baseImg);

      ctx.save();
      if (isOrigVectorOverRaster) {
        ctx.globalAlpha = isSel ? 0.95 : 0.16;
      }

      const strokeCol = isSel ? '#00B4D8' : e.color || '#0F172A';
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = isSel ? Math.max(2.6, e.lineWidth + 1.2) : Math.max(0.8, e.lineWidth);
      setCanvasDash(ctx, e.lineType);

      if (e.geomType === 'LINE') {
        const a = normToScreen(e.points[0]);
        const b = normToScreen(e.points[1]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      } else if (e.geomType === 'POLYLINE' || e.geomType === 'POLYGON' || e.geomType === 'HATCH') {
        ctx.beginPath();
        const first = normToScreen(e.points[0]);
        ctx.moveTo(first.x, first.y);
        for (let i = 1; i < e.points.length; i++) {
          const p = normToScreen(e.points[i]);
          ctx.lineTo(p.x, p.y);
        }
        if (e.geomType === 'POLYGON' || e.geomType === 'HATCH') {
          ctx.closePath();
          if (e.geomType === 'HATCH') {
            ctx.save();
            ctx.globalAlpha = 0.22;
            ctx.fillStyle = e.fillColor || e.color || '#1677A8';
            ctx.fill();
            ctx.restore();
          } else if (e.fillColor) {
            ctx.save();
            ctx.globalAlpha = 0.12;
            ctx.fillStyle = e.fillColor;
            ctx.fill();
            ctx.restore();
          }
        }
        ctx.stroke();

        if (e.text && e.points.length >= 2) {
          const cent = normToScreen(getEntityCentroid(e));
          ctx.setLineDash([]);
          ctx.font = '600 11px monospace';
          const tw = ctx.measureText(e.text).width;
          ctx.fillStyle = 'rgba(255,255,255,0.92)';
          ctx.fillRect(cent.x - tw / 2 - 4, cent.y - 8, tw + 8, 16);
          ctx.strokeStyle = strokeCol;
          ctx.lineWidth = 0.8;
          ctx.strokeRect(cent.x - tw / 2 - 4, cent.y - 8, tw + 8, 16);
          ctx.fillStyle = '#0A2540';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(e.text, cent.x, cent.y);
        }
      } else if (e.geomType === 'RECT' && e.points.length >= 2) {
        const a = normToScreen(e.points[0]);
        const b = normToScreen(e.points[1]);
        const rx = Math.min(a.x, b.x);
        const ry = Math.min(a.y, b.y);
        const rw = Math.abs(b.x - a.x);
        const rh = Math.abs(b.y - a.y);
        if (e.fillColor && viewMode === 'VETORIZADO') {
          ctx.save();
          ctx.globalAlpha = 0.08;
          ctx.fillStyle = e.fillColor;
          ctx.fillRect(rx, ry, rw, rh);
          ctx.restore();
        }
        ctx.strokeRect(rx, ry, rw, rh);
      } else if (e.geomType === 'CIRCLE' && e.radiusNorm) {
        const c = normToScreen(e.points[0]);
        const rPx = Math.max(2, e.radiusNorm * sheetBase.w * zoom);
        ctx.beginPath();
        ctx.arc(c.x, c.y, rPx, 0, Math.PI * 2);
        ctx.stroke();
      } else if (e.geomType === 'ARC' && e.points.length >= 3) {
        const p0 = normToScreen(e.points[0]);
        const p1 = normToScreen(e.points[1]);
        const p2 = normToScreen(e.points[2]);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.quadraticCurveTo(p1.x, p1.y, p2.x, p2.y);
        ctx.stroke();
      } else if (e.geomType === 'DIMENSION' && e.points.length >= 2) {
        const a = normToScreen(e.points[0]);
        const b = normToScreen(e.points[1]);
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        // End ticks
        for (const p of [a, b]) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2);
          ctx.fillStyle = strokeCol;
          ctx.fill();
        }
        if (e.text) {
          const mx = (a.x + b.x) / 2;
          const my = (a.y + b.y) / 2;
          ctx.font = '600 11px monospace';
          const tw = ctx.measureText(e.text).width;
          ctx.fillStyle = 'rgba(255,255,255,0.95)';
          ctx.fillRect(mx - tw / 2 - 4, my - 15, tw + 8, 15);
          ctx.fillStyle = '#0A2540';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(e.text, mx, my - 7.5);
        }
      } else if (e.geomType === 'ANGLE_DIM' && e.points.length >= 3) {
        const a = normToScreen(e.points[0]);
        const b = normToScreen(e.points[1]);
        const c = normToScreen(e.points[2]);
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(c.x, c.y);
        ctx.stroke();
        if (e.text) {
          ctx.font = '700 11px monospace';
          ctx.fillStyle = '#6D28D9';
          ctx.fillText(e.text, b.x + 8, b.y - 8);
        }
      } else if (e.geomType === 'EVAC_EDGE' && e.points.length >= 2) {
        const a = normToScreen(e.points[0]);
        const b = normToScreen(e.points[1]);
        const isPrim = primEdgeSet.has(e.id);
        const isAlt = altEdgeSet.has(e.id);
        ctx.strokeStyle = isPrim ? '#15803D' : isAlt ? '#0284C7' : '#64748B';
        ctx.lineWidth = isPrim ? 4.2 : isAlt ? 3 : 1.8;
        ctx.setLineDash(isAlt ? [7, 4] : []);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      } else if (e.geomType === 'EVAC_NODE') {
        const p = normToScreen(e.points[0]);
        const isPending = evacPendingFromId === e.id;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(p.x, p.y, isPending ? 10 : 7.5, 0, Math.PI * 2);
        ctx.fillStyle =
          e.evacNodeKind === 'SAIDA'
            ? '#15803D'
            : e.evacNodeKind === 'ORIGEM'
            ? '#DC2626'
            : '#0369A1';
        ctx.fill();
        ctx.strokeStyle = isSel || isPending ? '#00B4D8' : '#FFFFFF';
        ctx.lineWidth = 2;
        ctx.stroke();
        if (e.text) {
          ctx.font = '600 10px sans-serif';
          ctx.fillStyle = '#0A2540';
          ctx.textAlign = 'center';
          ctx.fillText(
            `${e.text}${e.evacWidthMeters ? ` (${e.evacWidthMeters.toFixed(2)}m)` : ''}`,
            p.x,
            p.y - 11
          );
        }
      } else if (e.geomType === 'SYMBOL') {
        const p = normToScreen(e.points[0]);
        const sym = e.symbolCode ? symbolMap.get(e.symbolCode) : undefined;
        const rPx = Math.max(8, Math.min(18, 10 * Math.sqrt(zoom)));
        const tier = getConfidenceTier(e.confidence);
        if (e.originLayer === 'B_RECONHECIDA' && e.validationStatus === 'PENDENTE') {
          ctx.beginPath();
          ctx.arc(p.x, p.y, rPx + 4, 0, Math.PI * 2);
          ctx.strokeStyle = tier.textColor;
          ctx.lineWidth = 1.5;
          ctx.setLineDash([3, 3]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        drawSymbolOnCanvas(ctx, sym, p.x, p.y, rPx, isSel ? '#00B4D8' : e.color, e.rotationDeg ?? 0);
        if (e.text) {
          ctx.font = '600 10px monospace';
          ctx.fillStyle = '#0A2540';
          ctx.textAlign = 'center';
          ctx.fillText(e.text, p.x, p.y + rPx + 10);
        }
      } else if (e.geomType === 'TEXT' && e.text) {
        if (e.originLayer === 'A_ORIGINAL' && viewMode === 'ANALISADO' && baseImg && !isSel) {
          // Subtle indicator on extracted PDF text only in RECONHECIDO/VETORIZADO or when selected
          ctx.restore();
          continue;
        }
        const p = normToScreen(e.points[0]);
        const fs = Math.max(9, Math.min(22, (e.fontSizeNorm ?? 0.011) * sheetBase.w * zoom));
        ctx.font = `${isSel ? '700' : '500'} ${fs}px sans-serif`;
        ctx.fillStyle = strokeCol;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(e.text, p.x, p.y);
      } else if (e.geomType === 'IMAGE_REGION' && e.points.length >= 2 && viewMode === 'VETORIZADO') {
        const a = normToScreen(e.points[0]);
        const b = normToScreen(e.points[1]);
        ctx.strokeStyle = '#94A3B8';
        ctx.setLineDash([4, 4]);
        ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      }

      ctx.restore();
    }

    // Draw existing calibration segments reference lines (subtle purple)
    if (rightTab === 'SCALE') {
      const segs = [
        ...(activePage.calibration?.segments ?? []),
        ...multiSegments,
      ];
      ctx.save();
      for (const s of segs) {
        const a = normToScreen(s.pointA);
        const b = normToScreen(s.pointB);
        ctx.strokeStyle = '#6D28D9';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 3]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.setLineDash([]);
        for (const p of [a, b]) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
          ctx.fillStyle = '#6D28D9';
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // Rubber-band draft preview
    if (draftPoints.length > 0 && cursorNorm) {
      ctx.save();
      ctx.strokeStyle = '#00B4D8';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([6, 4]);
      const curS = normToScreen(cursorNorm);

      if (tool === 'DRAW_RECT') {
        const a = normToScreen(draftPoints[0]);
        ctx.strokeRect(Math.min(a.x, curS.x), Math.min(a.y, curS.y), Math.abs(curS.x - a.x), Math.abs(curS.y - a.y));
      } else if (tool === 'DRAW_CIRCLE') {
        const a = normToScreen(draftPoints[0]);
        const r = Math.hypot(curS.x - a.x, curS.y - a.y);
        ctx.beginPath();
        ctx.arc(a.x, a.y, r, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.beginPath();
        const first = normToScreen(draftPoints[0]);
        ctx.moveTo(first.x, first.y);
        for (let i = 1; i < draftPoints.length; i++) {
          const p = normToScreen(draftPoints[i]);
          ctx.lineTo(p.x, p.y);
        }
        ctx.lineTo(curS.x, curS.y);
        ctx.stroke();

        // Live distance label
        const last = draftPoints[draftPoints.length - 1];
        const liveM = measurePolylineMeters([last, cursorNorm], cal, false);
        if (liveM !== null) {
          ctx.setLineDash([]);
          ctx.font = '700 11px monospace';
          const txt = formatDistance(liveM, unit);
          const tw = ctx.measureText(txt).width;
          ctx.fillStyle = '#0A2540';
          ctx.fillRect(curS.x + 10, curS.y - 22, tw + 10, 18);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(txt, curS.x + 15, curS.y - 9);
        }
      }
      ctx.restore();
    }

    // Drag box for Zoom Window / Crop Area
    if (dragBoxStart && cursorNorm) {
      const a = normToScreen(dragBoxStart);
      const b = normToScreen(cursorNorm);
      ctx.save();
      ctx.fillStyle = 'rgba(0, 180, 216, 0.14)';
      ctx.strokeStyle = '#1677A8';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 3]);
      ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      ctx.restore();
    }

    // Active Snap Reticle
    if (activeSnap && tool !== 'PAN' && tool !== 'SELECT') {
      const sp = normToScreen(activeSnap.point);
      ctx.save();
      ctx.strokeStyle = activeSnap.kind === 'GRID' ? '#D97706' : '#047857';
      ctx.lineWidth = 2;
      if (activeSnap.kind === 'ENDPOINT') {
        ctx.strokeRect(sp.x - 5, sp.y - 5, 10, 10);
      } else if (activeSnap.kind === 'MIDPOINT') {
        ctx.beginPath();
        ctx.moveTo(sp.x, sp.y - 6);
        ctx.lineTo(sp.x + 6, sp.y + 5);
        ctx.lineTo(sp.x - 6, sp.y + 5);
        ctx.closePath();
        ctx.stroke();
      } else if (activeSnap.kind === 'CENTER') {
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 5.5, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(sp.x - 5, sp.y);
        ctx.lineTo(sp.x + 5, sp.y);
        ctx.moveTo(sp.x, sp.y - 5);
        ctx.lineTo(sp.x, sp.y + 5);
        ctx.stroke();
      }
      ctx.restore();
    }
  }, [
    activePage,
    activeSnap,
    altRoute,
    aspectRatio,
    baseReadyTick,
    canvasSize.h,
    canvasSize.w,
    coverage,
    coverageDevices,
    cursorNorm,
    draftPoints,
    dragBoxStart,
    drawing,
    evacPendingFromId,
    gridEnabled,
    isEntityVisible,
    multiSegments,
    normToScreen,
    pageEntities,
    pan.x,
    pan.y,
    primaryRoute,
    rightTab,
    selectedIds,
    sheetBase.h,
    sheetBase.w,
    symbolMap,
    tool,
    unit,
    viewMode,
    zoom,
  ]);

  // Calibration actions
  const applyDeclaredScale = async (ratio: number) => {
    if (!drawing || !activePage || !Number.isFinite(ratio) || ratio <= 0) return;
    const cal = buildDeclaredScaleCalibration({
      id: generateUuid(),
      pageNumber: activePage.originalPageNumber,
      widthPts: activePage.widthPts,
      heightPts: activePage.heightPts,
      scaleRatio: ratio,
      unit,
      verifiedBy: session.user.fullName,
    });
    const nextPages = drawing.pages.map((p) => (p.id === activePage.id ? { ...p, calibration: cal } : p));
    await onUpdateDrawing({ ...drawing, pages: nextPages });
    setPrintScaleText(`1:${ratio}`);
    setCalMessage({
      kind: 'ok',
      text: `Escala 1:${ratio} aplicada. Recomenda-se conferir com uma cota conhecida usando "Verificar Escala".`,
    });
  };

  const confirmPendingCalibrationSegment = async () => {
    if (!pendingCalSegment || !drawing || !activePage) return;
    const numVal = Number(pendingCalValue.replace(',', '.'));
    if (!Number.isFinite(numVal) || numVal <= 0) {
      setCalMessage({ kind: 'err', text: 'Informe um valor numérico positivo.' });
      return;
    }
    const realMeters = valueToMeters(numVal, unit);
    const { mode, a, b } = pendingCalSegment;
    setPendingCalSegment(null);

    if (mode === 'VERIFY') {
      const cal = activePage.calibration;
      if (!cal) {
        setCalMessage({ kind: 'err', text: 'Calibre a página antes de verificar uma cota.' });
        return;
      }
      const measuredM = measurePolylineMeters([a, b], cal, false) ?? 0;
      const alert = checkCotaDiscrepancy({
        id: generateUuid(),
        pageNumber: activePage.originalPageNumber,
        writtenText: pendingCalCotaLabel.trim() || `${numVal} ${unit}`,
        writtenMeters: realMeters,
        measuredMeters: measuredM,
        point: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        thresholdPercent: 2.0,
      });
      if (!alert) {
        const diffPct = ((Math.abs(measuredM - realMeters) / realMeters) * 100).toFixed(2);
        setCalMessage({
          kind: 'ok',
          text: `Escala conferida! Medido ${formatDistance(measuredM, unit)} × cota ${numVal} ${unit} (diferença ${diffPct}%, dentro da tolerância de 2%).`,
        });
      } else {
        const nextCal = {
          ...cal,
          discrepancies: [...(cal.discrepancies ?? []), alert],
        };
        const nextPages = drawing.pages.map((p) =>
          p.id === activePage.id ? { ...p, calibration: nextCal } : p
        );
        await onUpdateDrawing({ ...drawing, pages: nextPages });
        setCalMessage({
          kind: 'warn',
          text: `Discrepância de ${alert.diffPercent.toFixed(1)}% detectada! Resolva manualmente na lista de alertas abaixo.`,
        });
      }
      setTool('SELECT');
      return;
    }

    const seg: CalibrationSegment = {
      id: generateUuid(),
      label: pendingCalCotaLabel.trim() || `Cota ${multiSegments.length + 1}`,
      pointA: a,
      pointB: b,
      realValue: numVal,
      unit,
      realMeters,
      sourceCotaText: pendingCalCotaLabel.trim() || undefined,
    };

    if (mode === 'MULTI') {
      setMultiSegments((prev) => [...prev, seg]);
      setCalMessage({
        kind: 'ok',
        text: `Segmento "${seg.label}" (${numVal} ${unit}) adicionado. Marque outro par de pontos ou clique em "Aplicar Ajuste".`,
      });
      return;
    }

    const cal = buildSegmentCalibration({
      id: generateUuid(),
      pageNumber: activePage.originalPageNumber,
      method: pendingCalCotaLabel.trim() ? 'COTA_CONHECIDA' : 'DOIS_PONTOS',
      widthPts: activePage.widthPts,
      heightPts: activePage.heightPts,
      unit,
      segments: [seg],
      dpi: activePage.resolutionDpi,
      verifiedBy: session.user.fullName,
    });
    const nextPages = drawing.pages.map((p) => (p.id === activePage.id ? { ...p, calibration: cal } : p));
    await onUpdateDrawing({ ...drawing, pages: nextPages });
    if (cal.declaredScaleRatio) setPrintScaleText(`1:${cal.declaredScaleRatio}`);
    setCalMessage({
      kind: 'ok',
      text: `Calibração salva! Incerteza estimada ±${cal.uncertaintyPercent.toFixed(2)}% (escala aprox. 1:${cal.declaredScaleRatio ?? 'n/d'}).`,
    });
    setTool('SELECT');
  };

  const applyMultiSegmentCalibration = async () => {
    if (!drawing || !activePage || multiSegments.length < 2) return;
    const cal = buildSegmentCalibration({
      id: generateUuid(),
      pageNumber: activePage.originalPageNumber,
      method: 'MULTIPLAS_DIMENSOES',
      widthPts: activePage.widthPts,
      heightPts: activePage.heightPts,
      unit,
      segments: multiSegments,
      dpi: activePage.resolutionDpi,
      verifiedBy: session.user.fullName,
    });
    const nextPages = drawing.pages.map((p) => (p.id === activePage.id ? { ...p, calibration: cal } : p));
    await onUpdateDrawing({ ...drawing, pages: nextPages });
    setMultiSegments([]);
    setTool('SELECT');
    setCalMessage({
      kind: 'ok',
      text: `Ajuste múltiplo aplicado (${cal.segments.length} cotas · resíduo máx. ${cal.maxResidualPercent.toFixed(2)}% · incerteza ±${cal.uncertaintyPercent.toFixed(2)}%).`,
    });
  };

  const resolveDiscrepancy = async (alertId: string, status: DiscrepancyAlert['status']) => {
    if (!drawing || !activePage?.calibration) return;
    const nextCal = {
      ...activePage.calibration,
      discrepancies: activePage.calibration.discrepancies.map((d) =>
        d.id === alertId ? { ...d, status } : d
      ),
    };
    const nextPages = drawing.pages.map((p) => (p.id === activePage.id ? { ...p, calibration: nextCal } : p));
    await onUpdateDrawing({ ...drawing, pages: nextPages });
  };

  const handleChangeUnit = async (nextUnit: ScaleUnit) => {
    setUnit(nextUnit);
    if (drawing && activePage?.calibration) {
      const nextPages = drawing.pages.map((p) =>
        p.id === activePage.id && p.calibration
          ? { ...p, calibration: { ...p.calibration, unit: nextUnit } }
          : p
      );
      await onUpdateDrawing({ ...drawing, pages: nextPages });
    }
  };

  // Transform actions on selection
  const selectedEntities = useMemo(
    () => pageEntities.filter((e) => selectedIds.includes(e.id)),
    [pageEntities, selectedIds]
  );
  const editableSelected = useMemo(
    () => selectedEntities.filter(isEntityEditable),
    [selectedEntities, isEntityEditable]
  );

  const applyRotateSelection = async (angleDeg: number) => {
    if (editableSelected.length === 0) return;
    const cx =
      editableSelected.reduce((a, e) => a + getEntityCentroid(e).x, 0) / editableSelected.length;
    const cy =
      editableSelected.reduce((a, e) => a + getEntityCentroid(e).y, 0) / editableSelected.length;
    const updated = editableSelected.map((e) => {
      const r = rotateEntityAround(e, { x: cx, y: cy }, angleDeg, aspectRatio);
      return {
        ...r,
        originLayer: e.originLayer === 'B_RECONHECIDA' ? ('C_CORRIGIDA' as const) : e.originLayer,
        history: [...e.history, { at: r.updatedAt, by: session.user.fullName, action: `Rotacionado ${angleDeg}°` }],
      };
    });
    await commitChanges({ update: updated });
  };

  const applyScaleSelection = async (factor: number) => {
    if (editableSelected.length === 0 || !Number.isFinite(factor) || factor <= 0) return;
    const cx =
      editableSelected.reduce((a, e) => a + getEntityCentroid(e).x, 0) / editableSelected.length;
    const cy =
      editableSelected.reduce((a, e) => a + getEntityCentroid(e).y, 0) / editableSelected.length;
    const updated = editableSelected.map((e) => {
      const sc = scaleEntityAround(e, { x: cx, y: cy }, factor);
      return {
        ...sc,
        originLayer: e.originLayer === 'B_RECONHECIDA' ? ('C_CORRIGIDA' as const) : e.originLayer,
        history: [...e.history, { at: sc.updatedAt, by: session.user.fullName, action: `Escalado ×${factor}` }],
      };
    });
    await commitChanges({ update: updated });
  };

  const applyMirrorSelection = async (axis: 'H' | 'V') => {
    if (editableSelected.length === 0) return;
    const cx =
      editableSelected.reduce((a, e) => a + getEntityCentroid(e).x, 0) / editableSelected.length;
    const cy =
      editableSelected.reduce((a, e) => a + getEntityCentroid(e).y, 0) / editableSelected.length;
    const updated = editableSelected.map((e) => {
      const m = mirrorEntity(e, axis, { x: cx, y: cy });
      return {
        ...m,
        originLayer: e.originLayer === 'B_RECONHECIDA' ? ('C_CORRIGIDA' as const) : e.originLayer,
        history: [...e.history, { at: m.updatedAt, by: session.user.fullName, action: `Espelhado (${axis})` }],
      };
    });
    await commitChanges({ update: updated });
  };

  const applyOffsetSelection = async () => {
    if (selectedEntities.length === 0 || !activePage) return;
    const val = Number(offsetDistInput.replace(',', '.'));
    if (!Number.isFinite(val) || val === 0) return;
    const cal = activePage.calibration;
    const offsetNormIso = cal ? valueToMeters(val, unit) / cal.metersPerNormWidth : val * 0.01;
    const now = new Date().toISOString();
    const created: SfddmEntity[] = [];
    for (const e of selectedEntities) {
      const off = offsetLineEntity(e, offsetNormIso, aspectRatio);
      if (off) {
        created.push({
          ...off,
          id: generateUuid(),
          originLayer: 'D_USUARIO_CAD',
          createdAt: now,
          updatedAt: now,
          history: [
            { at: now, by: session.user.fullName, action: `Deslocado (Offset ${val} ${cal ? unit : '%'})` },
          ],
        });
      }
    }
    if (created.length > 0) {
      await commitChanges({ create: created });
      setSelectedIds(created.map((c) => c.id));
    }
  };

  // Layer management
  const updateLayer = async (layerId: string, patch: Partial<CadLayerDef>) => {
    if (!drawing) return;
    const nextLayers = drawing.layers.map((l) => (l.id === layerId ? { ...l, ...patch } : l));
    await onUpdateDrawing({ ...drawing, layers: nextLayers });
  };

  const handleAddLayer = async () => {
    if (!drawing || !newLayerName.trim()) return;
    const id = `cad-${newLayerName
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString().slice(-3)}`;
    const next: CadLayerDef = {
      id,
      name: newLayerName.trim(),
      color: drawColor,
      visible: true,
      locked: false,
      lineWidth: 1.5,
      lineType: 'CONTINUOUS',
    };
    await onUpdateDrawing({ ...drawing, layers: [...drawing.layers, next] });
    setActiveLayerId(id);
    setNewLayerName('');
  };

  // Export PNG annotated
  const handleExportPng = () => {
    const canvas = canvasRef.current;
    if (!canvas || !drawing || !activePage) return;
    const dataUrl = canvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `${drawing.name.replace(/[^A-Za-z0-9_-]/g, '_')}_Pag${activePage.originalPageNumber}_anotado.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleOpenPrintModal = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setPrintPreviewUrl(canvas.toDataURL('image/png'));
  };

  // Filtered symbol picker
  const filteredSymbols = useMemo(() => {
    const q = symbolSearch.trim().toLowerCase();
    return allSymbols.filter((s) => {
      if (symbolGroupFilter !== 'ALL' && s.group !== symbolGroupFilter) return false;
      if (q && !s.name.toLowerCase().includes(q) && !s.code.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [allSymbols, symbolGroupFilter, symbolSearch]);

  // Real cursor readout in active unit
  const cursorReadout = useMemo(() => {
    if (!cursorNorm || !activePage) return 'X: — · Y: —';
    const cal = activePage.calibration;
    if (!cal) {
      return `X: ${(cursorNorm.x * 100).toFixed(1)}% · Y: ${(cursorNorm.y * 100).toFixed(1)}% (sem escala)`;
    }
    const xm = cursorNorm.x * cal.metersPerNormWidth;
    const ym = (1 - cursorNorm.y) * (cal.metersPerNormWidth / Math.max(0.01, cal.pageAspectRatio));
    return `X: ${formatDistance(xm, unit, 2)} · Y: ${formatDistance(ym, unit, 2)}`;
  }, [activePage, cursorNorm, unit]);

  if (!drawing || !activePage) {
    return (
      <div className="bg-white border border-[#DCE3EB] rounded-sm p-12 text-center space-y-3">
        <Compass className="w-9 h-9 text-[#94A3B8] mx-auto" />
        <h3 className="text-sm font-semibold text-[#0A2540]">Nenhuma planta aberta no Editor CAD</h3>
        <p className="text-xs text-[#64748B] max-w-md mx-auto">
          Importe um arquivo PDF, DXF ou imagem (ou carregue as pranchas de demonstração) para calibrar escalas, extrair vetores, desenhar e exportar em DXF.
        </p>
        <button
          type="button"
          onClick={onGoToImport}
          className="px-4 py-2 bg-[#0A2540] hover:bg-[#102B46] text-white text-xs font-medium rounded-sm"
        >
          Ir para Importar PDF / DXF
        </button>
      </div>
    );
  }

  const primarySelected = selectedEntities.length === 1 ? selectedEntities[0] : null;
  const originCounts = {
    orig: pageEntities.filter((e) => e.originLayer === 'A_ORIGINAL').length,
    rec: pageEntities.filter((e) => e.originLayer === 'B_RECONHECIDA').length,
    cor: pageEntities.filter((e) => e.originLayer === 'C_CORRIGIDA').length,
    cad: pageEntities.filter((e) => e.originLayer === 'D_USUARIO_CAD').length,
  };

  const toolBtn = (t: CadTool, label: string, icon: React.ReactNode, disabled = false) => (
    <button
      key={t}
      type="button"
      title={label}
      disabled={disabled}
      onClick={() => {
        setTool(t);
        setDraftPoints([]);
        setEvacPendingFromId(null);
      }}
      className={`px-2 py-1.5 text-[11px] rounded-xs border flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors disabled:opacity-35 ${
        tool === t
          ? 'bg-[#0A2540] text-white border-[#0A2540]'
          : 'bg-white text-[#334155] border-[#DCE3EB] hover:bg-[#F3F6F9]'
      }`}
    >
      {icon}
      <span className="hidden 2xl:inline">{label}</span>
    </button>
  );

  return (
    <div
      className={`bg-white border border-[#DCE3EB] rounded-sm flex flex-col overflow-hidden ${
        fullscreen ? 'fixed inset-2 z-50 shadow-2xl' : 'h-[780px]'
      }`}
    >
      {/* ZONE 1 — Top CAD Ribbon (2 crisp compact rows) */}
      <div className="border-b border-[#DCE3EB] bg-[#F8FAFC] px-2.5 py-1.5 space-y-1.5 shrink-0">
        {/* Row 1: View Mode + Navigation + Helpers + Export */}
        <div className="flex items-center justify-between gap-2 overflow-x-auto">
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              title={leftOpen ? 'Recolher painel esquerdo' : 'Abrir painel esquerdo'}
              onClick={() => setLeftOpen((o) => !o)}
              className="p-1.5 border border-[#CBD5E1] rounded-xs bg-white text-[#334155] hover:bg-[#F3F6F9]"
            >
              {leftOpen ? <PanelLeftClose className="w-3.5 h-3.5" /> : <PanelLeftOpen className="w-3.5 h-3.5" />}
            </button>

            <div className="inline-flex border border-[#CBD5E1] rounded-xs overflow-hidden bg-white">
              {VIEW_MODES.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setViewMode(m.key)}
                  className={`px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                    viewMode === m.key
                      ? 'bg-[#1677A8] text-white'
                      : 'text-[#475569] hover:bg-[#F3F6F9]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="h-5 w-px bg-[#CBD5E1] mx-0.5" />

            <button
              type="button"
              title="Zoom +"
              onClick={() => setZoom((z) => Math.min(14, z * 1.25))}
              className="p-1.5 border border-[#DCE3EB] rounded-xs bg-white text-[#334155] hover:bg-[#F3F6F9]"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Zoom -"
              onClick={() => setZoom((z) => Math.max(0.15, z / 1.25))}
              className="p-1.5 border border-[#DCE3EB] rounded-xs bg-white text-[#334155] hover:bg-[#F3F6F9]"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Enquadrar toda a prancha (Zoom Extents)"
              onClick={fitExtents}
              className="px-2 py-1 text-[11px] border border-[#DCE3EB] rounded-xs bg-white text-[#334155] hover:bg-[#F3F6F9] whitespace-nowrap"
            >
              Ajustar
            </button>
            {toolBtn('ZOOM_WINDOW', 'Zoom Janela', <Search className="w-3.5 h-3.5" />)}
            {toolBtn('CROP_AREA', 'Recortar Área', <Crop className="w-3.5 h-3.5" />)}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              title="Snap aos vetores do PDF e entidades CAD"
              onClick={() => setSnapEnabled((v) => !v)}
              className={`px-2 py-1 text-[11px] rounded-xs border flex items-center gap-1 whitespace-nowrap ${
                snapEnabled
                  ? 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]'
                  : 'bg-white text-[#64748B] border-[#DCE3EB]'
              }`}
            >
              <Magnet className="w-3.5 h-3.5" />
              Snap
            </button>
            <button
              type="button"
              title="Grade auxiliar"
              onClick={() => setGridEnabled((v) => !v)}
              className={`px-2 py-1 text-[11px] rounded-xs border flex items-center gap-1 whitespace-nowrap ${
                gridEnabled
                  ? 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                  : 'bg-white text-[#64748B] border-[#DCE3EB]'
              }`}
            >
              <Grid3X3 className="w-3.5 h-3.5" />
              Grade
            </button>
            <button
              type="button"
              title="Modo ortogonal (ou segure Shift)"
              onClick={() => setOrthoEnabled((v) => !v)}
              className={`px-2 py-1 text-[11px] rounded-xs border whitespace-nowrap ${
                orthoEnabled
                  ? 'bg-[#F0F9FF] text-[#0369A1] border-[#BAE6FD]'
                  : 'bg-white text-[#64748B] border-[#DCE3EB]'
              }`}
            >
              Orto
            </button>
            <button
              type="button"
              title="Travar vetores originais do PDF contra edição acidental"
              onClick={() =>
                void onUpdateDrawing({ ...drawing, lockOriginalBase: !drawing.lockOriginalBase })
              }
              className={`px-2 py-1 text-[11px] rounded-xs border flex items-center gap-1 whitespace-nowrap ${
                drawing.lockOriginalBase
                  ? 'bg-[#F8FAFC] text-[#0A2540] border-[#CBD5E1]'
                  : 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
              }`}
            >
              {drawing.lockOriginalBase ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
              Base
            </button>

            <div className="h-5 w-px bg-[#CBD5E1] mx-0.5" />

            <button
              type="button"
              title="Exportar página em DXF R12 (AutoCAD / SygmaCADFire2D)"
              onClick={() =>
                downloadDxfFile({
                  drawing,
                  page: activePage,
                  entities,
                  includeOriginalVectors: true,
                })
              }
              className="px-2 py-1 text-[11px] bg-[#0A2540] hover:bg-[#102B46] text-white rounded-xs flex items-center gap-1 whitespace-nowrap"
            >
              <Download className="w-3 h-3" />
              DXF
            </button>
            <button
              type="button"
              title="Baixar PNG anotado"
              onClick={handleExportPng}
              className="px-2 py-1 text-[11px] bg-white hover:bg-[#F3F6F9] text-[#0A2540] border border-[#CBD5E1] rounded-xs whitespace-nowrap"
            >
              PNG
            </button>
            <button
              type="button"
              title="Imprimir / Salvar PDF em escala"
              onClick={handleOpenPrintModal}
              className="p-1.5 bg-white hover:bg-[#F3F6F9] text-[#0A2540] border border-[#CBD5E1] rounded-xs"
            >
              <Printer className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title={fullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
              onClick={() => setFullscreen((f) => !f)}
              className="p-1.5 bg-white hover:bg-[#F3F6F9] text-[#0A2540] border border-[#CBD5E1] rounded-xs"
            >
              {fullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {/* Row 2: Select, Draw, Measure, Edit, Undo/Redo */}
        <div className="flex items-center gap-1 overflow-x-auto pt-0.5">
          {toolBtn('SELECT', 'Selecionar', <MousePointer2 className="w-3.5 h-3.5" />)}
          {toolBtn('PAN', 'Mover Tela', <Hand className="w-3.5 h-3.5" />)}

          <div className="h-5 w-px bg-[#CBD5E1] mx-1 shrink-0" />
          <span className="text-[10px] font-semibold uppercase text-[#64748B] mr-0.5 shrink-0">Desenho</span>
          {toolBtn('DRAW_LINE', 'Linha', <Minus className="w-3.5 h-3.5" />)}
          {toolBtn('DRAW_POLYLINE', 'Polilinha', <Spline className="w-3.5 h-3.5" />)}
          {toolBtn('DRAW_RECT', 'Retângulo', <Square className="w-3.5 h-3.5" />)}
          {toolBtn('DRAW_CIRCLE', 'Círculo', <Circle className="w-3.5 h-3.5" />)}
          {toolBtn('DRAW_ARC', 'Arco', <CornerUpRight className="w-3.5 h-3.5" />)}
          {toolBtn('DRAW_POLYGON', 'Polígono', <Hexagon className="w-3.5 h-3.5" />)}
          {toolBtn('DRAW_HATCH', 'Hachura', <Grid3X3 className="w-3.5 h-3.5" />)}
          {toolBtn('DRAW_TEXT', 'Texto', <Type className="w-3.5 h-3.5" />)}
          {toolBtn('DRAW_DIMENSION', 'Cota', <Ruler className="w-3.5 h-3.5" />)}
          {toolBtn('PLACE_SYMBOL', 'Símbolo', <Triangle className="w-3.5 h-3.5" />)}

          <div className="h-5 w-px bg-[#CBD5E1] mx-1 shrink-0" />
          <span className="text-[10px] font-semibold uppercase text-[#64748B] mr-0.5 shrink-0">Medir</span>
          {toolBtn('MEASURE_LINEAR', 'Linear', <Ruler className="w-3.5 h-3.5 text-[#1677A8]" />)}
          {toolBtn('MEASURE_ANGLE', 'Ângulo', <Compass className="w-3.5 h-3.5 text-[#6D28D9]" />)}
          {toolBtn('MEASURE_AREA', 'Área', <Square className="w-3.5 h-3.5 text-[#1677A8]" />)}
          {toolBtn('MEASURE_PERIMETER', 'Perímetro', <Hexagon className="w-3.5 h-3.5 text-[#0369A1]" />)}
          {toolBtn('MEASURE_DOOR', 'Porta', <span className="text-[10px] font-mono font-bold">P</span>)}
          {toolBtn('MEASURE_CORRIDOR', 'Corredor', <span className="text-[10px] font-mono font-bold">C</span>)}

          <div className="h-5 w-px bg-[#CBD5E1] mx-1 shrink-0" />
          <span className="text-[10px] font-semibold uppercase text-[#64748B] mr-0.5 shrink-0">Editar</span>
          {toolBtn('EDIT_MOVE', 'Mover', <Move className="w-3.5 h-3.5" />, selectedIds.length === 0)}
          {toolBtn('EDIT_COPY', 'Copiar', <Copy className="w-3.5 h-3.5" />, selectedIds.length === 0)}
          <button
            type="button"
            title="Rotacionar seleção +90°"
            disabled={editableSelected.length === 0}
            onClick={() => void applyRotateSelection(90)}
            className="p-1.5 border border-[#DCE3EB] rounded-xs bg-white text-[#334155] hover:bg-[#F3F6F9] disabled:opacity-35 shrink-0"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Espelhar horizontal"
            disabled={editableSelected.length === 0}
            onClick={() => void applyMirrorSelection('H')}
            className="p-1.5 border border-[#DCE3EB] rounded-xs bg-white text-[#334155] hover:bg-[#F3F6F9] disabled:opacity-35 shrink-0"
          >
            <FlipHorizontal2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Espelhar vertical"
            disabled={editableSelected.length === 0}
            onClick={() => void applyMirrorSelection('V')}
            className="p-1.5 border border-[#DCE3EB] rounded-xs bg-white text-[#334155] hover:bg-[#F3F6F9] disabled:opacity-35 shrink-0"
          >
            <FlipVertical2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Apagar selecionados (Delete)"
            disabled={editableSelected.length === 0}
            onClick={() => {
              const ids = editableSelected.map((e) => e.id);
              void commitChanges({ removeIds: ids });
              setSelectedIds([]);
            }}
            className="p-1.5 border border-[#DCE3EB] rounded-xs bg-white text-[#B91C1C] hover:bg-[#FEF2F2] disabled:opacity-35 shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          <div className="h-5 w-px bg-[#CBD5E1] mx-1 shrink-0" />
          <button
            type="button"
            title="Desfazer (Ctrl+Z)"
            disabled={undoStack.length === 0}
            onClick={() => void handleUndo()}
            className="p-1.5 border border-[#DCE3EB] rounded-xs bg-white text-[#334155] hover:bg-[#F3F6F9] disabled:opacity-35 shrink-0"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Refazer (Ctrl+Y)"
            disabled={redoStack.length === 0}
            onClick={() => void handleRedo()}
            className="p-1.5 border border-[#DCE3EB] rounded-xs bg-white text-[#334155] hover:bg-[#F3F6F9] disabled:opacity-35 shrink-0"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <input
            type="color"
            title="Cor ativa de desenho"
            value={drawColor}
            onChange={(e) => setDrawColor(e.target.value)}
            className="w-6 h-6 p-0 border border-[#CBD5E1] rounded-xs ml-1 shrink-0 cursor-pointer"
          />
          <select
            title="Espessura do traço"
            value={drawLineWidth}
            onChange={(e) => setDrawLineWidth(Number(e.target.value))}
            className="px-1.5 py-1 text-[11px] border border-[#CBD5E1] rounded-xs bg-white font-mono shrink-0"
          >
            <option value={1}>1.0 px</option>
            <option value={1.5}>1.5 px</option>
            <option value={2}>2.0 px</option>
            <option value={3}>3.0 px</option>
            <option value={4}>4.0 px</option>
          </select>
        </div>
      </div>

      {/* Middle 3-column Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* ZONE 2 — Left Sidebar: Pages, Layers, Symbol Palette */}
        {leftOpen && (
          <aside className="w-60 border-r border-[#DCE3EB] bg-white flex flex-col overflow-y-auto shrink-0">
            {/* Pages */}
            <div className="p-2.5 border-b border-[#E2E8F0]">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B] mb-1.5">
                Páginas ({orderedPages.length})
              </p>
              <div className="space-y-1 max-h-28 overflow-y-auto">
                {orderedPages.map((pg, idx) => (
                  <button
                    key={pg.id}
                    type="button"
                    onClick={() => setActivePageNum(pg.originalPageNumber)}
                    className={`w-full text-left px-2 py-1 text-[11px] rounded-xs flex items-center justify-between gap-1 ${
                      pg.originalPageNumber === activePage.originalPageNumber
                        ? 'bg-[#0A2540] text-white'
                        : 'text-[#334155] hover:bg-[#F3F6F9]'
                    }`}
                  >
                    <span className="truncate">
                      {idx + 1}. {pg.floorLabel}
                    </span>
                    <span className="font-mono text-[10px] opacity-80 shrink-0">
                      {pg.calibration ? 'OK' : 's/esc'}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Symbol Palette (highlighted when PLACE_SYMBOL is active) */}
            <div className="p-2.5 border-b border-[#E2E8F0] space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">
                  Símbolos de Incêndio ({allSymbols.length})
                </p>
                {tool === 'PLACE_SYMBOL' && (
                  <span className="text-[10px] font-medium text-[#1677A8]">Ativo</span>
                )}
              </div>
              <input
                type="text"
                value={symbolSearch}
                onChange={(e) => setSymbolSearch(e.target.value)}
                placeholder="Filtrar símbolo..."
                className="w-full px-2 py-1 text-[11px] border border-[#CBD5E1] rounded-xs"
              />
              <select
                value={symbolGroupFilter}
                onChange={(e) => setSymbolGroupFilter(e.target.value as FireSymbolGroup | 'ALL')}
                className="w-full px-1.5 py-1 text-[11px] border border-[#CBD5E1] rounded-xs bg-white"
              >
                <option value="ALL">Todas as categorias (A–H)</option>
                {SYMBOL_GROUPS.map((g) => (
                  <option key={g.key} value={g.key}>
                    {g.code}. {g.label}
                  </option>
                ))}
              </select>
              <div className="max-h-40 overflow-y-auto divide-y divide-[#F1F5F9] border border-[#E2E8F0] rounded-xs">
                {filteredSymbols.map((sym) => {
                  const isCur = activeSymbolCode === sym.code && tool === 'PLACE_SYMBOL';
                  return (
                    <button
                      key={sym.code}
                      type="button"
                      onClick={() => {
                        setActiveSymbolCode(sym.code);
                        setDrawColor(sym.color);
                        setTool('PLACE_SYMBOL');
                      }}
                      className={`w-full text-left px-2 py-1 text-[11px] flex items-center gap-2 ${
                        isCur ? 'bg-[#F0F9FF] text-[#0A2540] font-semibold' : 'hover:bg-[#F8FAFC] text-[#334155]'
                      }`}
                    >
                      <span
                        className="w-4 h-4 rounded-xs text-[8px] font-mono font-bold text-white flex items-center justify-center shrink-0"
                        style={{ backgroundColor: sym.color }}
                      >
                        {sym.shortTag.slice(0, 2)}
                      </span>
                      <span className="truncate">{sym.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* CAD Layers */}
            <div className="p-2.5 border-b border-[#E2E8F0] flex-1 space-y-1.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B] flex items-center gap-1">
                <Layers className="w-3 h-3" />
                Camadas CAD ({drawing.layers.length})
              </p>
              <div className="space-y-0.5 max-h-52 overflow-y-auto">
                {drawing.layers.map((layer) => (
                  <div
                    key={layer.id}
                    onClick={() => {
                      setActiveLayerId(layer.id);
                      setDrawColor(layer.color);
                    }}
                    className={`px-1.5 py-1 rounded-xs flex items-center justify-between gap-1 text-[11px] cursor-pointer ${
                      activeLayerId === layer.id ? 'bg-[#F0F9FF] font-semibold text-[#0A2540]' : 'hover:bg-[#F8FAFC] text-[#334155]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: layer.color }}
                      />
                      <span className="truncate">{layer.name}</span>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void updateLayer(layer.id, { visible: !layer.visible });
                        }}
                        className="p-0.5 text-[#64748B] hover:text-[#0A2540]"
                        title={layer.visible ? 'Ocultar camada' : 'Exibir camada'}
                      >
                        {layer.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3 text-[#CBD5E1]" />}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void updateLayer(layer.id, { locked: !layer.locked });
                        }}
                        className="p-0.5 text-[#64748B] hover:text-[#0A2540]"
                        title={layer.locked ? 'Destravar camada' : 'Travar camada'}
                      >
                        {layer.locked ? <Lock className="w-3 h-3 text-[#B45309]" /> : <Unlock className="w-3 h-3 text-[#94A3B8]" />}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex gap-1 pt-1">
                <input
                  type="text"
                  value={newLayerName}
                  onChange={(e) => setNewLayerName(e.target.value)}
                  placeholder="Nova camada..."
                  className="flex-1 min-w-0 px-1.5 py-1 text-[11px] border border-[#CBD5E1] rounded-xs"
                />
                <button
                  type="button"
                  onClick={() => void handleAddLayer()}
                  className="px-2 py-1 bg-[#F3F6F9] hover:bg-[#E2E8F0] border border-[#CBD5E1] rounded-xs text-[#0A2540]"
                  title="Adicionar camada"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            </div>

            {/* Origin Layers Summary */}
            <div className="p-2.5 bg-[#F8FAFC] text-[10px] font-mono tabular-nums text-[#475569] space-y-0.5">
              <p className="font-sans font-semibold uppercase text-[#64748B] mb-1">Separação de Origem</p>
              <div className="flex justify-between"><span>A · Original PDF/DXF</span><span>{originCounts.orig}</span></div>
              <div className="flex justify-between"><span>B · Reconhecida</span><span>{originCounts.rec}</span></div>
              <div className="flex justify-between"><span>C · Corrigida/Validada</span><span>{originCounts.cor}</span></div>
              <div className="flex justify-between"><span>D · Desenho CAD</span><span>{originCounts.cad}</span></div>
            </div>
          </aside>
        )}

        {/* ZONE 3 — Center High-DPI Canvas */}
        <div ref={containerRef} className="flex-1 relative bg-[#E6ECF2] overflow-hidden select-none">
          <canvas
            ref={canvasRef}
            onWheel={handleWheel}
            onMouseDown={(e) => void handleMouseDown(e)}
            onMouseMove={handleMouseMove}
            onMouseUp={(e) => void handleMouseUp(e)}
            onDoubleClick={handleDoubleClick}
            onMouseLeave={() => {
              setCursorNorm(null);
              setActiveSnap(null);
              if (isPanning) {
                setIsPanning(false);
                panStartRef.current = null;
              }
            }}
            className={`w-full h-full block ${
              tool === 'PAN' || isPanning
                ? 'cursor-grab'
                : tool === 'SELECT'
                ? 'cursor-default'
                : 'cursor-crosshair'
            }`}
          />

          {isRasterizing && (
            <div className="absolute inset-0 bg-white/75 flex items-center justify-center text-xs font-medium text-[#0A2540]">
              Renderizando página {activePage.originalPageNumber} em {activePage.resolutionDpi} DPI...
            </div>
          )}

          {rasterError && (
            <div className="absolute top-3 left-3 right-3 bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] px-3 py-2 text-xs rounded-xs">
              {rasterError}
            </div>
          )}

          {draftPoints.length >= 2 &&
            (tool === 'DRAW_POLYLINE' ||
              tool === 'DRAW_POLYGON' ||
              tool === 'DRAW_HATCH' ||
              tool === 'MEASURE_AREA' ||
              tool === 'MEASURE_PERIMETER') && (
              <div className="absolute top-3 left-1/2 -translate-x-1/2 bg-[#0A2540] text-white px-3 py-1.5 rounded-xs text-[11px] flex items-center gap-2 shadow">
                <span>{draftPoints.length} vértice(s)</span>
                <button
                  type="button"
                  onClick={() => void finishMultiPointDraft(draftPoints)}
                  className="px-2 py-0.5 bg-[#00B4D8] text-[#0A2540] font-semibold rounded-xs"
                >
                  Concluir (Enter)
                </button>
                <button
                  type="button"
                  onClick={() => setDraftPoints([])}
                  className="opacity-75 hover:opacity-100"
                >
                  Esc
                </button>
              </div>
            )}
        </div>

        {/* ZONE 4 — Right Inspector */}
        <aside className="w-76 border-l border-[#DCE3EB] bg-white flex flex-col shrink-0 overflow-hidden">
          <div className="grid grid-cols-4 border-b border-[#E2E8F0] bg-[#F8FAFC] text-[10px] font-semibold">
            {(
              [
                { key: 'SCALE', label: 'Escala', icon: <Ruler className="w-3 h-3" /> },
                { key: 'PROPS', label: 'Props', icon: <Scaling className="w-3 h-3" /> },
                { key: 'COVERAGE', label: 'Cobert.', icon: <Radar className="w-3 h-3" /> },
                { key: 'ROUTES', label: 'Rotas', icon: <Route className="w-3 h-3" /> },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setRightTab(t.key)}
                className={`py-2 flex flex-col items-center gap-0.5 border-b-2 transition-colors ${
                  rightTab === t.key
                    ? 'border-[#1677A8] text-[#0A2540] bg-white'
                    : 'border-transparent text-[#64748B] hover:text-[#0A2540]'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
            {/* TAB: CALIBRAÇÃO */}
            {rightTab === 'SCALE' && (
              <>
                <div className="border border-[#DCE3EB] rounded-xs p-2.5 bg-[#F8FAFC] space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-[#0A2540]">Status da Escala</span>
                    <span
                      className={`text-[10px] font-mono font-semibold ${
                        activePage.calibration ? 'text-[#047857]' : 'text-[#B45309]'
                      }`}
                    >
                      {activePage.calibration ? 'CALIBRADA' : 'SEM ESCALA'}
                    </span>
                  </div>
                  {activePage.calibration ? (
                    <div className="text-[11px] text-[#334155] space-y-0.5 font-mono tabular-nums">
                      <p>
                        Escala aprox.: 1:{activePage.calibration.declaredScaleRatio ?? 'n/d'}
                      </p>
                      <p>
                        Incerteza: ±{activePage.calibration.uncertaintyPercent.toFixed(2)}%
                        {activePage.calibration.maxResidualPercent > 0
                          ? ` · Resíd. ${activePage.calibration.maxResidualPercent.toFixed(2)}%`
                          : ''}
                      </p>
                      <p className="font-sans text-[10px] text-[#64748B] pt-0.5">
                        {activePage.calibration.notes}
                      </p>
                    </div>
                  ) : (
                    <p className="text-[11px] text-[#64748B]">
                      Escolha um dos 4 métodos abaixo para habilitar medições lineares, áreas, cobertura e rotas de fuga em dimensão real.
                    </p>
                  )}
                </div>

                {/* Unit Switcher (5 units) */}
                <label className="block">
                  <span className="text-[11px] font-medium text-[#475569]">Unidade de exibição e medição</span>
                  <select
                    value={unit}
                    onChange={(e) => void handleChangeUnit(e.target.value as ScaleUnit)}
                    className="mt-1 w-full px-2 py-1.5 text-xs border border-[#CBD5E1] rounded-xs bg-white"
                  >
                    {SCALE_UNITS.map((u) => (
                      <option key={u.unit} value={u.unit}>
                        {u.label}
                      </option>
                    ))}
                  </select>
                </label>

                {calMessage && (
                  <div
                    className={`p-2 rounded-xs border text-[11px] ${
                      calMessage.kind === 'ok'
                        ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                        : calMessage.kind === 'warn'
                        ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                        : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                    }`}
                  >
                    {calMessage.text}
                  </div>
                )}

                {/* Method 1: Escala Declarada */}
                <div className="border-t border-[#E2E8F0] pt-2.5 space-y-1.5">
                  <p className="text-[11px] font-semibold text-[#0A2540]">1. Escala Declarada</p>
                  {activePage.declaredScales.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {activePage.declaredScales.map((sc) => {
                        const m = sc.match(/1:(\d+)/);
                        if (!m) return null;
                        return (
                          <button
                            key={sc}
                            type="button"
                            onClick={() => {
                              setDeclaredRatioInput(m[1]);
                              void applyDeclaredScale(Number(m[1]));
                            }}
                            className="px-2 py-0.5 text-[10px] font-mono bg-[#F0F9FF] text-[#0369A1] border border-[#BAE6FD] rounded-xs hover:bg-[#E0F2FE]"
                          >
                            Carimbo {sc}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <div className="flex gap-1.5">
                    <div className="flex items-center border border-[#CBD5E1] rounded-xs px-2 bg-white flex-1">
                      <span className="text-[11px] font-mono text-[#64748B] mr-1">1:</span>
                      <input
                        type="number"
                        min={1}
                        max={5000}
                        value={declaredRatioInput}
                        onChange={(e) => setDeclaredRatioInput(e.target.value)}
                        className="w-full py-1 text-xs font-mono outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => void applyDeclaredScale(Number(declaredRatioInput))}
                      className="px-2.5 py-1 bg-[#0A2540] hover:bg-[#102B46] text-white text-[11px] rounded-xs whitespace-nowrap"
                    >
                      Aplicar
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {COMMON_SCALES.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => {
                          setDeclaredRatioInput(String(r));
                          void applyDeclaredScale(r);
                        }}
                        className="px-1.5 py-0.5 text-[10px] font-mono border border-[#E2E8F0] rounded-xs text-[#475569] hover:bg-[#F3F6F9]"
                      >
                        1:{r}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Method 2: Cota Conhecida */}
                <div className="border-t border-[#E2E8F0] pt-2.5 space-y-1.5">
                  <p className="text-[11px] font-semibold text-[#0A2540]">2. Cota Conhecida do PDF</p>
                  {activePage.detectedCotas.length > 0 ? (
                    <select
                      value={selectedCotaPreset}
                      onChange={(e) => setSelectedCotaPreset(e.target.value)}
                      className="w-full px-2 py-1 text-[11px] border border-[#CBD5E1] rounded-xs bg-white font-mono"
                    >
                      <option value="">Selecionar cota lida ({activePage.detectedCotas.length})...</option>
                      {activePage.detectedCotas.map((c, i) => (
                        <option key={`${c}-${i}`} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p className="text-[10px] text-[#64748B]">Nenhuma cota textual detectada automaticamente nesta página.</p>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setTool('CALIBRATE_2PT');
                      setDraftPoints([]);
                    }}
                    className={`w-full py-1.5 text-[11px] font-medium rounded-xs border ${
                      tool === 'CALIBRATE_2PT'
                        ? 'bg-[#1677A8] text-white border-[#1677A8]'
                        : 'bg-white text-[#0A2540] border-[#CBD5E1] hover:bg-[#F3F6F9]'
                    }`}
                  >
                    3. Calibrar por 2 Pontos na Planta
                  </button>
                </div>

                {/* Method 4: Múltiplas Dimensões (Mínimos Quadrados) */}
                <div className="border-t border-[#E2E8F0] pt-2.5 space-y-1.5">
                  <p className="text-[11px] font-semibold text-[#0A2540]">4. Múltiplas Dimensões (Mínimos Quadrados)</p>
                  <p className="text-[10px] text-[#64748B]">
                    Marque 2 ou mais cotas (ex.: horizontal + vertical) para calcular a escala ótima e o resíduo de distorção.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setTool('CALIBRATE_MULTI');
                      setDraftPoints([]);
                    }}
                    className={`w-full py-1.5 text-[11px] font-medium rounded-xs border ${
                      tool === 'CALIBRATE_MULTI'
                        ? 'bg-[#6D28D9] text-white border-[#6D28D9]'
                        : 'bg-white text-[#0A2540] border-[#CBD5E1] hover:bg-[#F3F6F9]'
                    }`}
                  >
                    + Marcar Segmento ({multiSegments.length})
                  </button>
                  {multiSegments.length > 0 && (
                    <div className="space-y-1 border border-[#E2E8F0] rounded-xs p-1.5 bg-[#F8FAFC]">
                      {multiSegments.map((s) => (
                        <div key={s.id} className="flex items-center justify-between text-[10px] font-mono">
                          <span>
                            {s.label}: {s.realValue} {s.unit}
                          </span>
                          <button
                            type="button"
                            onClick={() => setMultiSegments((p) => p.filter((x) => x.id !== s.id))}
                            className="text-[#94A3B8] hover:text-[#B91C1C]"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        disabled={multiSegments.length < 2}
                        onClick={() => void applyMultiSegmentCalibration()}
                        className="w-full mt-1 py-1 bg-[#047857] text-white text-[11px] rounded-xs disabled:opacity-40"
                      >
                        Aplicar Ajuste ({multiSegments.length} cotas)
                      </button>
                    </div>
                  )}
                </div>

                {/* Scale Verification & Discrepancy Check */}
                <div className="border-t border-[#E2E8F0] pt-2.5 space-y-1.5">
                  <p className="text-[11px] font-semibold text-[#0A2540]">Conferência & Discrepâncias</p>
                  <button
                    type="button"
                    disabled={!activePage.calibration}
                    onClick={() => {
                      setTool('CALIBRATE_VERIFY');
                      setDraftPoints([]);
                    }}
                    className={`w-full py-1.5 text-[11px] font-medium rounded-xs border disabled:opacity-40 ${
                      tool === 'CALIBRATE_VERIFY'
                        ? 'bg-[#B45309] text-white border-[#B45309]'
                        : 'bg-white text-[#0A2540] border-[#CBD5E1] hover:bg-[#F3F6F9]'
                    }`}
                  >
                    Verificar Escala contra Cota Escrita
                  </button>

                  {(activePage.calibration?.discrepancies ?? []).length > 0 && (
                    <div className="space-y-2 pt-1">
                      {activePage.calibration!.discrepancies.map((d) => (
                        <div
                          key={d.id}
                          className="p-2 border border-[#FDE68A] bg-[#FFFBEB] rounded-xs space-y-1.5 text-[10px]"
                        >
                          <div className="flex items-center justify-between font-semibold text-[#92400E]">
                            <span className="flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3" />
                              Diferença {d.diffPercent.toFixed(1)}%
                            </span>
                            <span className="font-mono">{d.status}</span>
                          </div>
                          <p className="text-[#78350F] font-mono tabular-nums">
                            Cota: {d.writtenText} ({formatDistance(d.writtenMeters, unit, 2)}) · Geom.:{' '}
                            {formatDistance(d.measuredMeters, unit, 2)}
                          </p>
                          <div className="grid grid-cols-3 gap-1">
                            <button
                              type="button"
                              onClick={() => void resolveDiscrepancy(d.id, 'USAR_COTA')}
                              className="py-0.5 bg-white border border-[#CBD5E1] rounded-xs text-[#0A2540] hover:bg-[#F3F6F9]"
                            >
                              Usar Cota
                            </button>
                            <button
                              type="button"
                              onClick={() => void resolveDiscrepancy(d.id, 'USAR_GEOMETRIA')}
                              className="py-0.5 bg-white border border-[#CBD5E1] rounded-xs text-[#0A2540] hover:bg-[#F3F6F9]"
                            >
                              Usar Geom.
                            </button>
                            <button
                              type="button"
                              onClick={() => void resolveDiscrepancy(d.id, 'REVISAR_PROJETO')}
                              className="py-0.5 bg-white border border-[#FECACA] rounded-xs text-[#B91C1C]"
                            >
                              Revisar
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

            {/* TAB: PROPRIEDADES */}
            {rightTab === 'PROPS' && (
              <>
                {selectedEntities.length === 0 ? (
                  <p className="text-[11px] text-[#64748B] py-6 text-center">
                    Selecione um ou mais elementos no canvas para editar camada, cor, texto, validação ou aplicar transformações geométricas.
                  </p>
                ) : (
                  <div className="space-y-3">
                    <div className="p-2 bg-[#F8FAFC] border border-[#DCE3EB] rounded-xs">
                      <p className="text-[11px] font-semibold text-[#0A2540]">
                        {selectedEntities.length === 1
                          ? `${primarySelected!.geomType} · ${primarySelected!.originLayer.replace('_', ' ')}`
                          : `${selectedEntities.length} elementos selecionados`}
                      </p>
                      {primarySelected && (
                        <p className="text-[10px] font-mono text-[#64748B] mt-0.5">
                          Confiança: {primarySelected.confidence.toFixed(0)}% · {primarySelected.validationStatus}
                        </p>
                      )}
                      {editableSelected.length < selectedEntities.length && (
                        <p className="text-[10px] text-[#B45309] mt-1">
                          Alguns itens pertencem à base original travada ou camada bloqueada.
                        </p>
                      )}
                    </div>

                    {primarySelected && (
                      <div className="space-y-2">
                        {(primarySelected.measuredValueMeters !== undefined ||
                          primarySelected.measuredAreaM2 !== undefined ||
                          primarySelected.measuredAngleDeg !== undefined) && (
                          <div className="p-2 bg-[#F0F9FF] border border-[#BAE6FD] rounded-xs font-mono tabular-nums text-[11px] space-y-0.5 text-[#0A2540]">
                            {primarySelected.measuredValueMeters !== undefined && (
                              <p>
                                Comp./Dist.: {formatDistance(primarySelected.measuredValueMeters, unit)}
                                {primarySelected.uncertaintyMeters
                                  ? ` (±${formatDistance(primarySelected.uncertaintyMeters, unit, 2)})`
                                  : ''}
                              </p>
                            )}
                            {primarySelected.measuredAreaM2 !== undefined && (
                              <p>Área: {formatAreaUnit(primarySelected.measuredAreaM2, unit)}</p>
                            )}
                            {primarySelected.measuredAngleDeg !== undefined && (
                              <p>Ângulo: {primarySelected.measuredAngleDeg.toFixed(2)}°</p>
                            )}
                          </div>
                        )}

                        <label className="block">
                          <span className="text-[10px] text-[#475569]">Camada</span>
                          <select
                            disabled={!isEntityEditable(primarySelected)}
                            value={primarySelected.layerId}
                            onChange={(e) =>
                              void commitChanges({
                                update: [{ ...primarySelected, layerId: e.target.value, updatedAt: new Date().toISOString() }],
                              })
                            }
                            className="mt-0.5 w-full px-2 py-1 text-[11px] border border-[#CBD5E1] rounded-xs bg-white"
                          >
                            {drawing.layers.map((l) => (
                              <option key={l.id} value={l.id}>
                                {l.name}
                              </option>
                            ))}
                          </select>
                        </label>

                        <div className="grid grid-cols-2 gap-2">
                          <label className="block">
                            <span className="text-[10px] text-[#475569]">Cor</span>
                            <input
                              type="color"
                              disabled={!isEntityEditable(primarySelected)}
                              value={primarySelected.color}
                              onChange={(e) =>
                                void commitChanges({
                                  update: [{ ...primarySelected, color: e.target.value, updatedAt: new Date().toISOString() }],
                                })
                              }
                              className="mt-0.5 w-full h-7 border border-[#CBD5E1] rounded-xs"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[10px] text-[#475569]">Tipo de linha</span>
                            <select
                              disabled={!isEntityEditable(primarySelected)}
                              value={primarySelected.lineType}
                              onChange={(e) =>
                                void commitChanges({
                                  update: [
                                    {
                                      ...primarySelected,
                                      lineType: e.target.value as CadLineType,
                                      updatedAt: new Date().toISOString(),
                                    },
                                  ],
                                })
                              }
                              className="mt-0.5 w-full px-1.5 py-1 text-[11px] border border-[#CBD5E1] rounded-xs bg-white"
                            >
                              <option value="CONTINUOUS">Contínua</option>
                              <option value="DASHED">Tracejada</option>
                              <option value="DOTTED">Pontilhada</option>
                              <option value="DASHDOT">Traço-ponto</option>
                            </select>
                          </label>
                        </div>

                        <label className="block">
                          <span className="text-[10px] text-[#475569]">Texto / Identificação (Tag)</span>
                          <input
                            type="text"
                            disabled={!isEntityEditable(primarySelected)}
                            value={primarySelected.text ?? ''}
                            onChange={(e) =>
                              void commitChanges({
                                update: [{ ...primarySelected, text: e.target.value, updatedAt: new Date().toISOString() }],
                              })
                            }
                            className="mt-0.5 w-full px-2 py-1 text-[11px] border border-[#CBD5E1] rounded-xs"
                          />
                        </label>

                        {primarySelected.geomType === 'SYMBOL' && (
                          <label className="block">
                            <span className="text-[10px] text-[#475569]">Símbolo associado</span>
                            <select
                              value={primarySelected.symbolCode ?? ''}
                              onChange={(e) => {
                                const sym = symbolMap.get(e.target.value);
                                if (!sym) return;
                                void commitChanges({
                                  update: [
                                    {
                                      ...primarySelected,
                                      symbolCode: sym.code,
                                      symbolGroup: sym.group,
                                      symbolName: sym.name,
                                      color: sym.color,
                                      originLayer: 'C_CORRIGIDA',
                                      validationStatus: 'CORRIGIDO',
                                      updatedAt: new Date().toISOString(),
                                    },
                                  ],
                                });
                              }}
                              className="mt-0.5 w-full px-1.5 py-1 text-[11px] border border-[#CBD5E1] rounded-xs bg-white"
                            >
                              {allSymbols.map((s) => (
                                <option key={s.code} value={s.code}>
                                  {s.code} — {s.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}

                        {/* Validation buttons */}
                        <div className="grid grid-cols-3 gap-1 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              const now = new Date().toISOString();
                              void commitChanges({
                                update: [
                                  {
                                    ...primarySelected,
                                    originLayer:
                                      primarySelected.originLayer === 'B_RECONHECIDA'
                                        ? 'C_CORRIGIDA'
                                        : primarySelected.originLayer,
                                    validationStatus: 'CONFIRMADO',
                                    validatedBy: session.user.fullName,
                                    validatedAt: now,
                                    updatedAt: now,
                                  },
                                ],
                              });
                            }}
                            className="py-1 text-[10px] bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0] rounded-xs font-medium"
                          >
                            Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const now = new Date().toISOString();
                              void commitChanges({
                                update: [
                                  {
                                    ...primarySelected,
                                    originLayer: 'C_CORRIGIDA',
                                    validationStatus: 'CORRIGIDO',
                                    validatedBy: session.user.fullName,
                                    validatedAt: now,
                                    updatedAt: now,
                                  },
                                ],
                              });
                            }}
                            className="py-1 text-[10px] bg-[#F0F9FF] text-[#0369A1] border border-[#BAE6FD] rounded-xs font-medium"
                          >
                            Corrigido
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const now = new Date().toISOString();
                              void commitChanges({
                                update: [
                                  {
                                    ...primarySelected,
                                    validationStatus: 'REJEITADO',
                                    validatedBy: session.user.fullName,
                                    validatedAt: now,
                                    updatedAt: now,
                                  },
                                ],
                              });
                              setSelectedIds([]);
                            }}
                            className="py-1 text-[10px] bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] rounded-xs font-medium"
                          >
                            Rejeitar
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Numeric CAD Transforms */}
                    <div className="border-t border-[#E2E8F0] pt-2.5 space-y-2">
                      <p className="text-[11px] font-semibold text-[#0A2540]">Transformações CAD</p>

                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          value={rotateDegInput}
                          onChange={(e) => setRotateDegInput(e.target.value)}
                          className="w-16 px-1.5 py-1 text-[11px] font-mono border border-[#CBD5E1] rounded-xs"
                        />
                        <span className="text-[10px] text-[#64748B]">graus</span>
                        <button
                          type="button"
                          disabled={editableSelected.length === 0}
                          onClick={() => void applyRotateSelection(Number(rotateDegInput) || 0)}
                          className="ml-auto px-2 py-1 text-[10px] border border-[#CBD5E1] rounded-xs hover:bg-[#F3F6F9] disabled:opacity-40"
                        >
                          Rotacionar
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          step="0.1"
                          value={scaleFactorInput}
                          onChange={(e) => setScaleFactorInput(e.target.value)}
                          className="w-16 px-1.5 py-1 text-[11px] font-mono border border-[#CBD5E1] rounded-xs"
                        />
                        <span className="text-[10px] text-[#64748B]">fator</span>
                        <button
                          type="button"
                          disabled={editableSelected.length === 0}
                          onClick={() => void applyScaleSelection(Number(scaleFactorInput) || 1)}
                          className="ml-auto px-2 py-1 text-[10px] border border-[#CBD5E1] rounded-xs hover:bg-[#F3F6F9] disabled:opacity-40"
                        >
                          Escalar
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          step="0.1"
                          value={offsetDistInput}
                          onChange={(e) => setOffsetDistInput(e.target.value)}
                          className="w-16 px-1.5 py-1 text-[11px] font-mono border border-[#CBD5E1] rounded-xs"
                        />
                        <span className="text-[10px] text-[#64748B]">{activePage.calibration ? unit : '%'}</span>
                        <button
                          type="button"
                          onClick={() => void applyOffsetSelection()}
                          className="ml-auto px-2 py-1 text-[10px] border border-[#CBD5E1] rounded-xs hover:bg-[#F3F6F9]"
                        >
                          Offset (Cópia)
                        </button>
                      </div>
                    </div>

                    {primarySelected && primarySelected.history.length > 0 && (
                      <div className="border-t border-[#E2E8F0] pt-2 space-y-1">
                        <p className="text-[10px] font-semibold uppercase text-[#64748B]">Histórico</p>
                        {primarySelected.history.slice(-5).reverse().map((h, i) => (
                          <p key={i} className="text-[10px] text-[#64748B] leading-tight">
                            <span className="font-medium text-[#334155]">{h.action}</span> — {h.by}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            {/* TAB: COBERTURA GEOMÉTRICA */}
            {rightTab === 'COVERAGE' && (
              <div className="space-y-3">
                <div className="p-2 bg-[#FFFBEB] border border-[#FDE68A] rounded-xs text-[10px] text-[#92400E] leading-relaxed">
                  <strong>Aviso técnico:</strong> a análise geométrica de raios é uma ferramenta auxiliar. Informe sempre o raio máximo previsto na norma estadual/ABNT vigente para a ocupação e risco — cobertura em linha reta não substitui verificação de caminhamento real nem aprovação normativa.
                </div>

                {!activePage.calibration && (
                  <p className="text-[11px] text-[#B91C1C]">
                    Calibre a escala da página na aba <strong>Escala</strong> para visualizar raios reais.
                  </p>
                )}

                <label className="flex items-center gap-2 text-xs font-medium text-[#0A2540]">
                  <input
                    type="checkbox"
                    disabled={!activePage.calibration}
                    checked={coverage.enabled}
                    onChange={(e) => setCoverage((c) => ({ ...c, enabled: e.target.checked }))}
                  />
                  Exibir raios de cobertura na planta
                </label>

                <label className="block">
                  <span className="text-[11px] text-[#475569]">Grupo de dispositivos</span>
                  <select
                    value={coverage.symbolGroup}
                    onChange={(e) =>
                      setCoverage((c) => ({ ...c, symbolGroup: e.target.value as FireSymbolGroup | 'ALL' }))
                    }
                    className="mt-1 w-full px-2 py-1.5 text-[11px] border border-[#CBD5E1] rounded-xs bg-white"
                  >
                    <option value="ALL">Todos os símbolos validados/≥70%</option>
                    {SYMBOL_GROUPS.map((g) => (
                      <option key={g.key} value={g.key}>
                        {g.code}. {g.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="text-[11px] text-[#475569]">Raio adotado pelo engenheiro (m)</span>
                  <input
                    type="number"
                    min={0.5}
                    max={200}
                    step={0.5}
                    value={coverage.radiusMeters}
                    onChange={(e) =>
                      setCoverage((c) => ({ ...c, radiusMeters: Math.max(0.5, Number(e.target.value) || 1) }))
                    }
                    className="mt-1 w-full px-2 py-1.5 text-xs font-mono border border-[#CBD5E1] rounded-xs"
                  />
                </label>

                <label className="block">
                  <span className="text-[11px] text-[#475569]">Referência normativa consultada</span>
                  <input
                    type="text"
                    placeholder="Ex.: IT-22 / NBR 13714 (mangueira 30 m)"
                    value={coverage.sourceReference}
                    onChange={(e) => setCoverage((c) => ({ ...c, sourceReference: e.target.value }))}
                    className="mt-1 w-full px-2 py-1.5 text-[11px] border border-[#CBD5E1] rounded-xs"
                  />
                </label>

                <div className="space-y-1.5 pt-1 text-[11px] text-[#334155]">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={coverage.showSpacingLines}
                      onChange={(e) => setCoverage((c) => ({ ...c, showSpacingLines: e.target.checked }))}
                    />
                    Linhas de espaçamento entre dispositivos
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={coverage.showOverlap}
                      onChange={(e) => setCoverage((c) => ({ ...c, showOverlap: e.target.checked }))}
                    />
                    Destacar sobreposição
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={coverage.showUncoveredGrid}
                      onChange={(e) => setCoverage((c) => ({ ...c, showUncoveredGrid: e.target.checked }))}
                    />
                    Malha indicativa de pontos descobertos
                  </label>
                </div>

                {coverage.enabled && (
                  <div className="border-t border-[#E2E8F0] pt-2.5 space-y-1.5">
                    <p className="text-[11px] font-semibold text-[#0A2540]">
                      Dispositivos ativos: {coverageDevices.length}
                    </p>
                    {coveragePairDistances.length > 0 && (
                      <div className="max-h-44 overflow-y-auto border border-[#E2E8F0] rounded-xs divide-y divide-[#F1F5F9] font-mono tabular-nums text-[10px]">
                        {coveragePairDistances.map((p, idx) => (
                          <div key={idx} className="px-2 py-1 flex justify-between">
                            <span className="truncate text-[#334155]">
                              {p.aLabel} ↔ {p.bLabel}
                            </span>
                            <span className={p.exceedsDouble ? 'text-[#B91C1C] font-semibold' : 'text-[#047857]'}>
                              {formatDistance(p.meters, unit, 2)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* TAB: ROTAS DE FUGA (DIJKSTRA) */}
            {rightTab === 'ROUTES' && (
              <div className="space-y-3">
                <p className="text-[11px] text-[#64748B] leading-snug">
                  Lance os nós de circulação e conecte os trechos para calcular o menor percurso real de abandono, rota alternativa e gargalo de largura.
                </p>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTool('EVAC_NODE')}
                    className={`py-1.5 text-[11px] font-medium rounded-xs border ${
                      tool === 'EVAC_NODE'
                        ? 'bg-[#0A2540] text-white border-[#0A2540]'
                        : 'bg-white text-[#0A2540] border-[#CBD5E1] hover:bg-[#F3F6F9]'
                    }`}
                  >
                    + Inserir Nó
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTool('EVAC_EDGE');
                      setEvacPendingFromId(null);
                    }}
                    className={`py-1.5 text-[11px] font-medium rounded-xs border ${
                      tool === 'EVAC_EDGE'
                        ? 'bg-[#047857] text-white border-[#047857]'
                        : 'bg-white text-[#0A2540] border-[#CBD5E1] hover:bg-[#F3F6F9]'
                    }`}
                  >
                    Conectar Nós
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="text-[10px] text-[#475569]">Tipo do nó</span>
                    <select
                      value={evacNodeKind}
                      onChange={(e) =>
                        setEvacNodeKind(
                          e.target.value as 'ORIGEM' | 'CORREDOR' | 'PORTA' | 'ESCADA' | 'SAIDA'
                        )
                      }
                      className="mt-0.5 w-full px-1.5 py-1 text-[11px] border border-[#CBD5E1] rounded-xs bg-white"
                    >
                      <option value="ORIGEM">Origem</option>
                      <option value="CORREDOR">Corredor</option>
                      <option value="PORTA">Porta</option>
                      <option value="ESCADA">Escada</option>
                      <option value="SAIDA">Saída</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-[10px] text-[#475569]">Largura útil (m)</span>
                    <input
                      type="number"
                      step="0.05"
                      min="0.4"
                      value={evacWidthInput}
                      onChange={(e) => setEvacWidthInput(e.target.value)}
                      className="mt-0.5 w-full px-1.5 py-1 text-[11px] font-mono border border-[#CBD5E1] rounded-xs"
                    />
                  </label>
                </div>

                <label className="block">
                  <span className="text-[10px] text-[#475569]">Rótulo do próximo nó (opcional)</span>
                  <input
                    type="text"
                    placeholder="Ex.: Sala 04, PCF-01, Saída 02"
                    value={evacNodeLabel}
                    onChange={(e) => setEvacNodeLabel(e.target.value)}
                    className="mt-0.5 w-full px-2 py-1 text-[11px] border border-[#CBD5E1] rounded-xs"
                  />
                </label>

                <div className="border-t border-[#E2E8F0] pt-2.5 space-y-2">
                  <p className="text-[11px] font-semibold text-[#0A2540]">
                    Cálculo de Menor Percurso ({evacNodes.length} nós · {evacEdges.length} trechos)
                  </p>
                  <label className="block">
                    <span className="text-[10px] text-[#475569]">Ponto de origem</span>
                    <select
                      value={routeOriginId}
                      onChange={(e) => setRouteOriginId(e.target.value)}
                      className="mt-0.5 w-full px-2 py-1 text-[11px] border border-[#CBD5E1] rounded-xs bg-white"
                    >
                      <option value="">Selecionar origem...</option>
                      {evacNodes.map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.text || n.evacNodeKind} ({n.evacNodeKind})
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block">
                    <span className="text-[10px] text-[#475569]">Saída de destino</span>
                    <select
                      value={routeExitId}
                      onChange={(e) => setRouteExitId(e.target.value)}
                      className="mt-0.5 w-full px-2 py-1 text-[11px] border border-[#CBD5E1] rounded-xs bg-white"
                    >
                      <option value="">Saída mais próxima (automático)</option>
                      {evacNodes
                        .filter((n) => n.evacNodeKind === 'SAIDA')
                        .map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.text || 'Saída'}
                          </option>
                        ))}
                    </select>
                  </label>

                  <label className="flex items-center gap-2 text-[11px] text-[#334155]">
                    <input
                      type="checkbox"
                      checked={showAltRoute}
                      onChange={(e) => setShowAltRoute(e.target.checked)}
                    />
                    Simular rota alternativa (bloqueio do 1º trecho)
                  </label>

                  {primaryRoute ? (
                    <div className="p-2.5 bg-[#ECFDF5] border border-[#A7F3D0] rounded-xs space-y-1 font-mono tabular-nums text-[11px] text-[#065F46]">
                      <p className="font-sans font-semibold text-xs">Rota Principal (verde)</p>
                      <p>Percurso real: {formatDistance(primaryRoute.totalMeters, unit, 2)}</p>
                      <p>Distância reta: {formatDistance(primaryRoute.straightLineMeters, unit, 2)}</p>
                      <p>
                        Gargalo mín.:{' '}
                        {primaryRoute.minWidthMeters !== null
                          ? `${primaryRoute.minWidthMeters.toFixed(2)} m`
                          : 'n/d'}
                      </p>
                      <p className="text-[10px] font-sans">
                        {primaryRoute.nodeIds.length} nó(s) no trajeto
                      </p>
                    </div>
                  ) : (
                    routeOriginId && (
                      <p className="text-[11px] text-[#B45309]">
                        Nenhum caminho conectado entre a origem selecionada e uma saída.
                      </p>
                    )
                  )}

                  {showAltRoute && primaryRoute && (
                    <div className="p-2.5 bg-[#F0F9FF] border border-[#BAE6FD] rounded-xs space-y-0.5 font-mono tabular-nums text-[11px] text-[#0369A1]">
                      <p className="font-sans font-semibold text-xs">Rota Alternativa (azul)</p>
                      {altRoute ? (
                        <>
                          <p>Percurso real: {formatDistance(altRoute.totalMeters, unit, 2)}</p>
                          <p>
                            Gargalo mín.:{' '}
                            {altRoute.minWidthMeters !== null ? `${altRoute.minWidthMeters.toFixed(2)} m` : 'n/d'}
                          </p>
                        </>
                      ) : (
                        <p className="font-sans text-[10px] text-[#B91C1C]">
                          Sem saída alternativa independente ao bloquear o trecho inicial.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* ZONE 5 — Bottom CAD Coordinates & Status Bar */}
      <div className="px-3 py-1.5 border-t border-[#DCE3EB] bg-[#0A2540] text-white text-[11px] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-3 font-mono tabular-nums">
          <span>{cursorReadout}</span>
          <span className="opacity-40">|</span>
          <span>
            {activePage.calibration
              ? `1:${activePage.calibration.declaredScaleRatio ?? 'n/d'} (±${activePage.calibration.uncertaintyPercent.toFixed(1)}%) · ${unit}`
              : 'Sem escala'}
          </span>
          <span className="opacity-40">|</span>
          <span>Zoom {(zoom * 100).toFixed(0)}%</span>
          {activeSnap && (
            <>
              <span className="opacity-40">|</span>
              <span className="text-[#5EEAD4]">
                SNAP: {activeSnap.kind === 'ENDPOINT' ? 'FINAL' : activeSnap.kind === 'MIDPOINT' ? 'MEIO' : activeSnap.kind === 'CENTER' ? 'CENTRO' : 'GRADE'}
              </span>
            </>
          )}
          {selectedIds.length > 0 && (
            <>
              <span className="opacity-40">|</span>
              <span className="text-[#7DD3FC]">{selectedIds.length} sel.</span>
            </>
          )}
        </div>
        <span className="text-[11px] text-[#CBD5E1] truncate">{TOOL_HINTS[tool]}</span>
      </div>

      {/* Modal: Insert CAD Text */}
      {pendingTextPt && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white border border-[#CBD5E1] rounded-sm max-w-sm w-full p-4 space-y-3">
            <h4 className="text-xs font-semibold text-[#0A2540]">Inserir Texto Técnico na Planta</h4>
            <input
              type="text"
              autoFocus
              value={pendingTextValue}
              onChange={(e) => setPendingTextValue(e.target.value)}
              onKeyDown={async (e) => {
                if (e.key === 'Enter' && pendingTextValue.trim()) {
                  const ent = makeBaseEntity({
                    geomType: 'TEXT',
                    layerId: 'cad-anotacoes',
                    points: [pendingTextPt],
                    text: pendingTextValue.trim(),
                    fontSizeNorm: 0.014,
                  });
                  setPendingTextPt(null);
                  await commitChanges({ create: [ent] });
                }
              }}
              placeholder="Ex.: CASA DE BOMBAS — DN 65 mm"
              className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingTextPt(null)}
                className="px-3 py-1 text-xs border border-[#CBD5E1] rounded-xs"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!pendingTextValue.trim()}
                onClick={async () => {
                  const ent = makeBaseEntity({
                    geomType: 'TEXT',
                    layerId: 'cad-anotacoes',
                    points: [pendingTextPt],
                    text: pendingTextValue.trim(),
                    fontSizeNorm: 0.014,
                  });
                  setPendingTextPt(null);
                  await commitChanges({ create: [ent] });
                }}
                className="px-3 py-1 text-xs bg-[#0A2540] text-white rounded-xs disabled:opacity-40"
              >
                Inserir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Calibration / Verification Segment Value */}
      {pendingCalSegment && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white border border-[#CBD5E1] rounded-sm max-w-sm w-full p-4 space-y-3">
            <h4 className="text-xs font-semibold text-[#0A2540]">
              {pendingCalSegment.mode === 'VERIFY'
                ? 'Conferir Cota Escrita na Planta'
                : pendingCalSegment.mode === 'MULTI'
                ? 'Adicionar Segmento ao Ajuste Múltiplo'
                : 'Informar Distância Real entre os 2 Pontos'}
            </h4>
            <label className="block">
              <span className="text-[11px] text-[#475569]">Distância real ({unit})</span>
              <input
                type="number"
                step="any"
                min="0.001"
                autoFocus
                value={pendingCalValue}
                onChange={(e) => setPendingCalValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void confirmPendingCalibrationSegment();
                }}
                className="mt-1 w-full px-2.5 py-1.5 text-sm font-mono border border-[#CBD5E1] rounded-xs"
              />
            </label>
            <label className="block">
              <span className="text-[11px] text-[#475569]">Identificação da cota (opcional)</span>
              <input
                type="text"
                placeholder="Ex.: Parede fachada norte 24,00 m"
                value={pendingCalCotaLabel}
                onChange={(e) => setPendingCalCotaLabel(e.target.value)}
                className="mt-1 w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-xs"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingCalSegment(null)}
                className="px-3 py-1 text-xs border border-[#CBD5E1] rounded-xs"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void confirmPendingCalibrationSegment()}
                className="px-3 py-1 text-xs bg-[#047857] text-white rounded-xs flex items-center gap-1"
              >
                <Check className="w-3.5 h-3.5" />
                Confirmar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Print / PDF in Scale */}
      {printPreviewUrl && (
        <div className="print-modal-root fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#CBD5E1] rounded-sm max-w-4xl w-full p-5 space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2 no-print print:hidden">
              <h4 className="text-sm font-semibold text-[#0A2540]">Impressão / Exportação PDF da Prancha</h4>
              <button type="button" onClick={() => setPrintPreviewUrl(null)}>
                <X className="w-4 h-4 text-[#64748B]" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 no-print print:hidden">
              <label className="flex items-center gap-2 text-xs">
                <span className="text-[#475569]">Escala no carimbo:</span>
                <input
                  type="text"
                  value={printScaleText}
                  onChange={(e) => setPrintScaleText(e.target.value)}
                  className="px-2 py-1 border border-[#CBD5E1] rounded-xs font-mono text-xs w-28"
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  if (!printPreviewUrl) return;
                  void generateCadSheetPdf({
                    imageDataUrl: printPreviewUrl,
                    drawing,
                    page: activePage,
                    scaleText: printScaleText,
                    entities: pageEntities,
                    includeSummaryPage: true,
                  });
                }}
                className="px-3.5 py-1.5 bg-[#1677A8] hover:bg-[#102B46] text-white text-xs font-semibold rounded-xs flex items-center gap-1.5"
              >
                <FileDown className="w-3.5 h-3.5" />
                Baixar PDF (A4 Paisagem)
              </button>
              <button
                type="button"
                onClick={() => triggerSafeNativePrint()}
                className="px-3 py-1.5 border border-[#CBD5E1] bg-white text-[#0A2540] hover:bg-[#F3F6F9] text-xs font-medium rounded-xs flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                Imprimir
              </button>
              <button
                type="button"
                onClick={handleExportPng}
                className="px-3 py-1.5 border border-[#CBD5E1] bg-white text-[#0A2540] hover:bg-[#F3F6F9] text-xs rounded-xs"
              >
                Baixar PNG
              </button>
            </div>
            <div className="print-container print-force-light border border-[#0A2540] p-2 bg-white">
              <img src={printPreviewUrl} alt="Prévia da prancha" className="w-full h-auto block" />
              <div className="mt-2 pt-2 border-t border-[#0A2540] flex justify-between text-[10px] font-mono text-[#0A2540]">
                <span>SYGMA FIRE COMPLIANCE AI · {drawing.fileName} · {activePage.floorLabel}</span>
                <span>
                  Formato {activePage.sheetFormat} · Escala {printScaleText} · Rev. {drawing.revision} ·{' '}
                  {new Date().toLocaleDateString('pt-BR')}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
