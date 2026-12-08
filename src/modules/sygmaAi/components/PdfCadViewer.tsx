import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BoxSelect,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  Crosshair,
  Download,
  FileText,
  Hand,
  Maximize2,
  MessageSquarePlus,
  RotateCw,
  Ruler,
  ScanText,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { generateUuid } from '../../../core/crypto';
import type { SessionState } from '../../../domain/types';
import {
  ELEMENT_CATEGORIES,
  ELEMENT_CATEGORY_MAP,
  MEASUREMENT_TOOLS,
  NOMINAL_SCALES,
  SEVERITY_META,
} from '../constants';
import { renderPdfPageToCanvas } from '../documentProcessor';
import {
  buildMeasurementValidityNote,
  computeCalibrationFactor,
  computePolygonAreaM2,
  computePolylineMeters,
  estimateEquivalentScaleLabel,
  formatArea,
  formatLength,
  resolveCalibrationForPoints,
} from '../geometry';
import { downloadBlobFile } from '../officeExporter';
import type {
  ActiveJumpFocus,
  CalibrationUnit,
  ElementCategory,
  MeasurementToolType,
  NormPoint,
  NormRect,
  PageCalibration,
  PlanAnnotation,
  PlanElement,
  PlanMeasurement,
  ProjectDocument,
  ProjectFinding,
} from '../types';

export interface LayerVisibility {
  measurements: boolean;
  elements: boolean;
  findings: boolean;
  annotations: boolean;
  calibrations: boolean;
}

type CanvasMode =
  | 'PAN'
  | 'CALIBRATE'
  | 'CALIBRATE_REGION'
  | 'MEASURE'
  | 'MARK_ELEMENT'
  | 'ANNOTATE';

interface PdfCadViewerProps {
  session: SessionState;
  projectId: string;
  document: ProjectDocument | null;
  documentDataUrl: string | null;
  pageNumber: number;
  onChangePage: (page: number) => void;
  calibrations: PageCalibration[];
  measurements: PlanMeasurement[];
  elements: PlanElement[];
  annotations: PlanAnnotation[];
  findings: ProjectFinding[];
  layers: LayerVisibility;
  jumpFocus: ActiveJumpFocus | null;
  onClearJumpFocus: () => void;
  highlightedElementId: string | null;
  onSaveCalibration: (c: PageCalibration) => Promise<void>;
  onRemoveCalibration: (id: string) => Promise<void>;
  onSaveMeasurement: (m: PlanMeasurement) => Promise<void>;
  onRemoveMeasurement: (id: string) => Promise<void>;
  onSaveManualElement: (e: PlanElement) => Promise<void>;
  onSaveAnnotation: (a: PlanAnnotation) => Promise<void>;
  onRemoveAnnotation: (id: string) => Promise<void>;
  onSelectFinding: (f: ProjectFinding) => void;
  onRunVisionAi: (imageBase64: string, mimeType: 'image/jpeg' | 'image/png') => Promise<void>;
  onRunOcrAi: (imageBase64: string, mimeType: 'image/jpeg' | 'image/png') => Promise<void>;
  aiBusyLabel: string | null;
  isOnline: boolean;
  aiConfigured: boolean;
  canEdit: boolean;
  onCanvasReadyCapture?: (fn: () => { dataUrl: string; mimeType: 'image/jpeg' } | null) => void;
}

export const PdfCadViewer: React.FC<PdfCadViewerProps> = ({
  session,
  projectId,
  document: activeDoc,
  documentDataUrl,
  pageNumber,
  onChangePage,
  calibrations,
  measurements,
  elements,
  annotations,
  findings,
  layers,
  jumpFocus,
  onClearJumpFocus,
  highlightedElementId,
  onSaveCalibration,
  onRemoveCalibration,
  onSaveMeasurement,
  onRemoveMeasurement,
  onSaveManualElement,
  onSaveAnnotation,
  onRemoveAnnotation,
  onSelectFinding,
  onRunVisionAi,
  onRunOcrAi,
  aiBusyLabel,
  isOnline,
  aiConfigured,
  canEdit,
  onCanvasReadyCapture,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement>(null);
  const [canvasDims, setCanvasDims] = useState<{ width: number; height: number; widthPts: number; heightPts: number }>({
    width: 1120,
    height: 790,
    widthPts: 842,
    heightPts: 595,
  });
  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);

  // Camera state
  const [zoom, setZoom] = useState(0.85);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 24, y: 24 });
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(0);
  const draggingPanRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  // Active CAD tool state
  const [mode, setMode] = useState<CanvasMode>('PAN');
  const [measureTool, setMeasureTool] = useState<MeasurementToolType>('LINEAR');
  const [displayUnit, setDisplayUnit] = useState<CalibrationUnit>('m');
  const [manualCategory, setManualCategory] = useState<ElementCategory>('HIDRANTE');
  const [annotationKind, setAnnotationKind] = useState<PlanAnnotation['kind']>('AMBIENTE');

  // Interactive drawing points (normalized 0..1 unrotated)
  const [draftPoints, setDraftPoints] = useState<NormPoint[]>([]);
  const [cursorPt, setCursorPt] = useState<NormPoint | null>(null);
  const [pendingRegionRect, setPendingRegionRect] = useState<NormRect | null>(null);

  // Calibration modal state
  const [calibDialog, setCalibDialog] = useState<{
    pointA: NormPoint;
    pointB: NormPoint;
    regionRect: NormRect | null;
  } | null>(null);
  const [calibDistance, setCalibDistance] = useState('10');
  const [calibUnit, setCalibUnit] = useState<CalibrationUnit>('m');
  const [calibRegionLabel, setCalibRegionLabel] = useState('Página inteira');
  const [calibNominalScale, setCalibNominalScale] = useState('1:100');
  const [calibError, setCalibError] = useState<string | null>(null);

  // Manual element / annotation label popover
  const [labelPrompt, setLabelPrompt] = useState<{
    kind: 'ELEMENT' | 'ANNOTATION' | 'MEASURE_LABEL';
    rect?: NormRect;
    points?: NormPoint[];
    defaultValue: string;
  } | null>(null);
  const [labelInput, setLabelInput] = useState('');

  const pageMeta = useMemo(
    () => activeDoc?.pagesMeta.find((p) => p.pageNumber === pageNumber) ?? activeDoc?.pagesMeta[0] ?? null,
    [activeDoc, pageNumber]
  );

  const pageCalibrations = useMemo(
    () =>
      activeDoc
        ? calibrations.filter((c) => c.documentId === activeDoc.id && c.pageNumber === pageNumber)
        : [],
    [calibrations, activeDoc, pageNumber]
  );

  const primaryCalibration = useMemo(
    () => pageCalibrations.find((c) => !c.regionRect) ?? pageCalibrations[0] ?? null,
    [pageCalibrations]
  );

  const pageMeasurements = useMemo(
    () =>
      activeDoc
        ? measurements.filter((m) => m.documentId === activeDoc.id && m.pageNumber === pageNumber)
        : [],
    [measurements, activeDoc, pageNumber]
  );

  const pageElements = useMemo(
    () =>
      activeDoc
        ? elements.filter(
            (e) => e.documentId === activeDoc.id && e.pageNumber === pageNumber && e.validationStatus !== 'REJEITADO'
          )
        : [],
    [elements, activeDoc, pageNumber]
  );

  const pageAnnotations = useMemo(
    () =>
      activeDoc
        ? annotations.filter((a) => a.documentId === activeDoc.id && a.pageNumber === pageNumber)
        : [],
    [annotations, activeDoc, pageNumber]
  );

  const pageFindings = useMemo(
    () =>
      activeDoc
        ? findings.filter(
            (f) =>
              f.documentId === activeDoc.id &&
              (f.pageNumber === pageNumber || f.pageNumber === null) &&
              f.coord !== null
          )
        : [],
    [findings, activeDoc, pageNumber]
  );

  const resolutionQuality = pageMeta?.resolutionQuality ?? 'ADEQUADA';
  const isVisualDoc = activeDoc?.format === 'PDF' || activeDoc?.format === 'IMAGE';

  // Fit page nicely into viewport
  const fitToViewport = useCallback(
    (w = canvasDims.width, h = canvasDims.height) => {
      const vp = viewportRef.current;
      if (!vp || w <= 0 || h <= 0) return;
      const effW = rotation === 90 || rotation === 270 ? h : w;
      const effH = rotation === 90 || rotation === 270 ? w : h;
      const pad = 36;
      const scaleX = (vp.clientWidth - pad) / effW;
      const scaleY = (vp.clientHeight - pad) / effH;
      const nextZoom = Math.max(0.25, Math.min(2.2, Math.min(scaleX, scaleY)));
      setZoom(nextZoom);
      setPan({
        x: Math.max(12, (vp.clientWidth - effW * nextZoom) / 2),
        y: Math.max(12, (vp.clientHeight - effH * nextZoom) / 2),
      });
    },
    [canvasDims.width, canvasDims.height, rotation]
  );

  // Render PDF or Image onto canvas
  useEffect(() => {
    let cancelled = false;
    setDraftPoints([]);
    setPendingRegionRect(null);
    setRenderError(null);

    if (!activeDoc || !documentDataUrl || !isVisualDoc) return;

    const canvas = pdfCanvasRef.current;
    if (!canvas) return;

    const run = async () => {
      setRendering(true);
      try {
        if (activeDoc.format === 'PDF') {
          const info = await renderPdfPageToCanvas(documentDataUrl, pageNumber, canvas, 1.65);
          if (cancelled) return;
          setCanvasDims(info);
          window.requestAnimationFrame(() => fitToViewport(info.width, info.height));
        } else {
          await new Promise<void>((resolve, reject) => {
            const img = new Image();
            img.onload = () => {
              if (cancelled) return;
              const maxDim = 2200;
              const ratio = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
              const w = Math.max(1, Math.round(img.naturalWidth * ratio));
              const h = Math.max(1, Math.round(img.naturalHeight * ratio));
              canvas.width = w;
              canvas.height = h;
              const ctx = canvas.getContext('2d');
              if (ctx) {
                ctx.fillStyle = '#FFFFFF';
                ctx.fillRect(0, 0, w, h);
                ctx.drawImage(img, 0, 0, w, h);
              }
              setCanvasDims({ width: w, height: h, widthPts: img.naturalWidth, heightPts: img.naturalHeight });
              window.requestAnimationFrame(() => fitToViewport(w, h));
              resolve();
            };
            img.onerror = () => reject(new Error('Não foi possível renderizar esta imagem.'));
            img.src = documentDataUrl;
          });
        }
      } catch (err) {
        if (!cancelled) {
          setRenderError(err instanceof Error ? err.message : 'Erro ao renderizar página.');
        }
      } finally {
        if (!cancelled) setRendering(false);
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDoc?.id, documentDataUrl, pageNumber]);

  // Expose live capture function to parent (for chat assistant image attachment!)
  useEffect(() => {
    if (!onCanvasReadyCapture) return;
    onCanvasReadyCapture(() => {
      const c = pdfCanvasRef.current;
      if (!c || !isVisualDoc || c.width === 0 || c.height === 0) return null;
      // Downscale slightly if very wide for fast Gemini transmission
      const maxW = 1400;
      if (c.width <= maxW) {
        return { dataUrl: c.toDataURL('image/jpeg', 0.86), mimeType: 'image/jpeg' };
      }
      const scale = maxW / c.width;
      const tmp = window.document.createElement('canvas');
      tmp.width = Math.round(c.width * scale);
      tmp.height = Math.round(c.height * scale);
      const ctx = tmp.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(c, 0, 0, tmp.width, tmp.height);
      return { dataUrl: tmp.toDataURL('image/jpeg', 0.85), mimeType: 'image/jpeg' };
    });
  }, [onCanvasReadyCapture, isVisualDoc, activeDoc?.id, pageNumber]);

  // Auto-center & zoom on AI Direct Pointing Focus!
  useEffect(() => {
    if (
      !jumpFocus ||
      !activeDoc ||
      jumpFocus.documentId !== activeDoc.id ||
      jumpFocus.pageNumber !== pageNumber ||
      !viewportRef.current
    ) {
      return;
    }
    const vp = viewportRef.current;
    const targetZoom = Math.max(zoom, 1.35);
    const px = jumpFocus.x * canvasDims.width;
    const py = jumpFocus.y * canvasDims.height;
    setRotation(0);
    setZoom(targetZoom);
    setPan({
      x: vp.clientWidth / 2 - px * targetZoom,
      y: vp.clientHeight / 2 - py * targetZoom,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpFocus?.timestamp, activeDoc?.id, pageNumber, canvasDims.width, canvasDims.height]);

  // Keyboard shortcuts (Esc cancels draft, Enter finishes polyline/polygon)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDraftPoints([]);
        setPendingRegionRect(null);
        setCalibDialog(null);
        setLabelPrompt(null);
      } else if (e.key === 'Enter' && mode === 'MEASURE' && draftPoints.length >= 2) {
        void finalizeMeasurement(draftPoints);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, draftPoints, measureTool, pageCalibrations]);

  const activeMeasureMeta = useMemo(
    () => MEASUREMENT_TOOLS.find((t) => t.type === measureTool) ?? MEASUREMENT_TOOLS[0],
    [measureTool]
  );

  // Convert screen pointer coordinates into normalized (0..1) coordinates inside the unrotated SVG overlay
  const getNormalizedPoint = (e: React.MouseEvent<SVGSVGElement>): NormPoint => {
    const svg = e.currentTarget;
    const rect = svg.getBoundingClientRect();
    const rx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ry = (e.clientY - rect.top) / Math.max(1, rect.height);
    // Account for CSS rotation around center
    let nx = rx;
    let ny = ry;
    if (rotation === 90) {
      nx = ry;
      ny = 1 - rx;
    } else if (rotation === 180) {
      nx = 1 - rx;
      ny = 1 - ry;
    } else if (rotation === 270) {
      nx = 1 - ry;
      ny = rx;
    }
    return {
      x: Math.max(0, Math.min(1, nx)),
      y: Math.max(0, Math.min(1, ny)),
    };
  };

  const finalizeMeasurement = async (pts: NormPoint[]) => {
    if (!activeDoc || !canEdit) return;
    const isClosed = activeMeasureMeta.mode === 'POLYGON';
    if (isClosed && pts.length < 3) return;
    if (!isClosed && pts.length < 2) return;

    const calib = resolveCalibrationForPoints(pts, pageCalibrations);
    const valueMeters = computePolylineMeters(pts, calib, isClosed);
    const areaM2 =
      measureTool === 'AREA' || measureTool === 'AREA_COMPARTIMENTO'
        ? computePolygonAreaM2(pts, calib)
        : null;
    const validity = buildMeasurementValidityNote(calib, resolutionQuality);

    const record: PlanMeasurement = {
      id: generateUuid(),
      organizationId: session.activeOrganizationId,
      projectId,
      documentId: activeDoc.id,
      pageNumber,
      toolType: measureTool,
      label: `${activeMeasureMeta.short} #${pageMeasurements.length + 1}`,
      floorLabel: activeDoc.floorLabel,
      points: pts,
      closed: isClosed,
      valueMeters,
      areaM2,
      displayUnit,
      calibrationId: calib?.id ?? null,
      isCalibrated: validity.isValid,
      resolutionQuality,
      validityNote: validity.note,
      createdBy: session.user.fullName,
      createdAt: new Date().toISOString(),
    };
    setDraftPoints([]);
    await onSaveMeasurement(record);
  };

  const handleSvgClick = async (e: React.MouseEvent<SVGSVGElement>) => {
    if (mode === 'PAN' || !activeDoc || !canEdit) return;
    e.stopPropagation();
    const pt = getNormalizedPoint(e);

    if (mode === 'CALIBRATE') {
      const next = [...draftPoints, pt];
      if (next.length === 2) {
        setDraftPoints([]);
        setCalibError(null);
        setCalibNominalScale(activeDoc.detectedScales[0] ?? '1:100');
        setCalibRegionLabel(pendingRegionRect ? 'Região específica' : 'Página inteira');
        setCalibDialog({ pointA: next[0], pointB: next[1], regionRect: pendingRegionRect });
        setPendingRegionRect(null);
      } else {
        setDraftPoints(next);
      }
      return;
    }

    if (mode === 'CALIBRATE_REGION') {
      const next = [...draftPoints, pt];
      if (next.length === 2) {
        const rect: NormRect = {
          x: Math.min(next[0].x, next[1].x),
          y: Math.min(next[0].y, next[1].y),
          w: Math.max(0.03, Math.abs(next[1].x - next[0].x)),
          h: Math.max(0.03, Math.abs(next[1].y - next[0].y)),
        };
        setPendingRegionRect(rect);
        setDraftPoints([]);
        setMode('CALIBRATE');
      } else {
        setDraftPoints(next);
      }
      return;
    }

    if (mode === 'MEASURE') {
      const next = [...draftPoints, pt];
      if (activeMeasureMeta.mode === 'TWO_POINT' && next.length === 2) {
        await finalizeMeasurement(next);
      } else {
        setDraftPoints(next);
      }
      return;
    }

    if (mode === 'MARK_ELEMENT') {
      const next = [...draftPoints, pt];
      if (next.length === 2) {
        const rect: NormRect = {
          x: Math.min(next[0].x, next[1].x),
          y: Math.min(next[0].y, next[1].y),
          w: Math.max(0.015, Math.abs(next[1].x - next[0].x)),
          h: Math.max(0.015, Math.abs(next[1].y - next[0].y)),
        };
        const catMeta = ELEMENT_CATEGORY_MAP[manualCategory];
        const count = pageElements.filter((el) => el.category === manualCategory).length + 1;
        const defLabel = `${catMeta.shortCode}-${String(count).padStart(2, '0')}`;
        setDraftPoints([]);
        setLabelInput(defLabel);
        setLabelPrompt({ kind: 'ELEMENT', rect, defaultValue: defLabel });
      } else {
        setDraftPoints(next);
      }
      return;
    }

    if (mode === 'ANNOTATE') {
      if (annotationKind === 'NOTA' || annotationKind === 'AMBIENTE') {
        const defLabel = annotationKind === 'AMBIENTE' ? 'Ambiente / Sala' : 'Observação técnica';
        setLabelInput(defLabel);
        setLabelPrompt({ kind: 'ANNOTATION', points: [pt], defaultValue: defLabel });
      } else {
        setDraftPoints((prev) => [...prev, pt]);
      }
    }
  };

  const handleSvgDoubleClick = async (e: React.MouseEvent<SVGSVGElement>) => {
    if (!canEdit) return;
    e.stopPropagation();
    if (mode === 'MEASURE' && draftPoints.length >= 2) {
      await finalizeMeasurement(draftPoints);
    } else if (mode === 'ANNOTATE' && (annotationKind === 'TRAJETO' || annotationKind === 'REGIAO') && draftPoints.length >= 2) {
      const pts = [...draftPoints];
      setDraftPoints([]);
      const defLabel = annotationKind === 'TRAJETO' ? 'Trajeto destacado' : 'Área delimitada';
      setLabelInput(defLabel);
      setLabelPrompt({ kind: 'ANNOTATION', points: pts, defaultValue: defLabel });
    }
  };

  const handleConfirmCalibration = async () => {
    if (!calibDialog || !activeDoc) return;
    try {
      const val = Number(calibDistance.replace(',', '.'));
      const aspect = canvasDims.width / Math.max(1, canvasDims.height);
      const { realDistanceMeters, metersPerNormWidth } = computeCalibrationFactor(
        calibDialog.pointA,
        calibDialog.pointB,
        val,
        calibUnit,
        aspect
      );
      const record: PageCalibration = {
        id: generateUuid(),
        organizationId: session.activeOrganizationId,
        projectId,
        documentId: activeDoc.id,
        pageNumber,
        regionLabel: calibRegionLabel.trim() || 'Página inteira',
        regionRect: calibDialog.regionRect,
        pointA: calibDialog.pointA,
        pointB: calibDialog.pointB,
        realDistanceInput: val,
        unit: calibUnit,
        realDistanceMeters,
        pageAspectRatio: aspect,
        metersPerNormWidth,
        nominalScaleRef: calibNominalScale,
        resolutionQuality,
        calibratedBy: session.user.fullName,
        calibratedAt: new Date().toISOString(),
      };
      await onSaveCalibration(record);
      setDisplayUnit(calibUnit);
      setCalibDialog(null);
      setMode('MEASURE');
    } catch (err) {
      setCalibError(err instanceof Error ? err.message : 'Erro na calibração.');
    }
  };

  const handleConfirmLabelPrompt = async () => {
    if (!labelPrompt || !activeDoc) return;
    const text = labelInput.trim() || labelPrompt.defaultValue;
    if (labelPrompt.kind === 'ELEMENT' && labelPrompt.rect) {
      await onSaveManualElement({
        id: generateUuid(),
        organizationId: session.activeOrganizationId,
        projectId,
        documentId: activeDoc.id,
        pageNumber,
        floorLabel: activeDoc.floorLabel,
        category: manualCategory,
        label: text,
        bbox: labelPrompt.rect,
        source: 'MANUAL',
        confidence: 1,
        validationStatus: 'CONFIRMADO',
        notes: 'Identificado manualmente pelo projetista.',
        validatedBy: session.user.fullName,
        validatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      });
    } else if (labelPrompt.kind === 'ANNOTATION' && labelPrompt.points) {
      const colorMap: Record<PlanAnnotation['kind'], string> = {
        NOTA: '#0284C7',
        AMBIENTE: '#102B46',
        TRAJETO: '#059669',
        REGIAO: '#D97706',
      };
      await onSaveAnnotation({
        id: generateUuid(),
        organizationId: session.activeOrganizationId,
        projectId,
        documentId: activeDoc.id,
        pageNumber,
        kind: annotationKind,
        label: text,
        color: colorMap[annotationKind],
        points: labelPrompt.points,
        createdBy: session.user.fullName,
        createdAt: new Date().toISOString(),
      });
    }
    setLabelPrompt(null);
  };

  // Export annotated PNG compositing canvas + active vector overlays
  const handleExportAnnotatedPng = () => {
    const src = pdfCanvasRef.current;
    if (!src || !activeDoc) return;
    const out = window.document.createElement('canvas');
    out.width = src.width;
    out.height = src.height;
    const ctx = out.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(src, 0, 0);
    const W = out.width;
    const H = out.height;

    if (layers.calibrations) {
      for (const c of pageCalibrations) {
        if (c.regionRect) {
          ctx.strokeStyle = '#0284C7';
          ctx.setLineDash([6, 4]);
          ctx.lineWidth = 2;
          ctx.strokeRect(c.regionRect.x * W, c.regionRect.y * H, c.regionRect.w * W, c.regionRect.h * H);
          ctx.setLineDash([]);
        }
        ctx.strokeStyle = '#00B4D8';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(c.pointA.x * W, c.pointA.y * H);
        ctx.lineTo(c.pointB.x * W, c.pointB.y * H);
        ctx.stroke();
      }
    }

    if (layers.elements) {
      for (const el of pageElements) {
        const meta = ELEMENT_CATEGORY_MAP[el.category];
        ctx.strokeStyle = meta?.color ?? '#1677A8';
        ctx.lineWidth = 2.2;
        ctx.strokeRect(el.bbox.x * W, el.bbox.y * H, el.bbox.w * W, el.bbox.h * H);
        ctx.fillStyle = meta?.color ?? '#1677A8';
        ctx.font = 'bold 12px sans-serif';
        ctx.fillText(el.label, el.bbox.x * W, Math.max(14, el.bbox.y * H - 4));
      }
    }

    if (layers.measurements) {
      for (const m of pageMeasurements) {
        const toolMeta = MEASUREMENT_TOOLS.find((t) => t.type === m.toolType);
        ctx.strokeStyle = m.isCalibrated ? toolMeta?.color ?? '#00B4D8' : '#DC2626';
        ctx.lineWidth = 2.5;
        if (m.points.length >= 2) {
          ctx.beginPath();
          ctx.moveTo(m.points[0].x * W, m.points[0].y * H);
          for (let i = 1; i < m.points.length; i++) {
            ctx.lineTo(m.points[i].x * W, m.points[i].y * H);
          }
          if (m.closed) ctx.closePath();
          ctx.stroke();
          const labelTxt =
            m.areaM2 !== null ? formatArea(m.areaM2, m.displayUnit) : formatLength(m.valueMeters, m.displayUnit);
          const mid = m.points[Math.floor(m.points.length / 2)];
          ctx.fillStyle = '#0A2540';
          ctx.fillRect(mid.x * W - 2, mid.y * H - 16, ctx.measureText(labelTxt).width + 14, 18);
          ctx.fillStyle = '#FFFFFF';
          ctx.font = 'bold 11px monospace';
          ctx.fillText(labelTxt, mid.x * W + 4, mid.y * H - 3);
        }
      }
    }

    if (layers.findings) {
      for (const f of pageFindings) {
        if (!f.coord) continue;
        const sev = SEVERITY_META[f.severity];
        ctx.fillStyle = sev.color;
        ctx.beginPath();
        ctx.arc(f.coord.x * W, f.coord.y * H, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 9px monospace';
        ctx.fillText(f.code.replace('OC-', ''), f.coord.x * W - 8, f.coord.y * H + 3);
      }
    }

    // Stamp watermark bar
    ctx.fillStyle = 'rgba(16, 43, 70, 0.88)';
    ctx.fillRect(0, H - 28, W, 28);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '11px sans-serif';
    ctx.fillText(
      `SYGMA FIRE COMPLIANCE AI · ${activeDoc.fileName} · Pág. ${pageNumber}/${activeDoc.pageCount} · ${
        primaryCalibration ? `Calibrada (${primaryCalibration.realDistanceInput} ${primaryCalibration.unit})` : 'NÃO CALIBRADA'
      } · Exportado em ${new Date().toLocaleDateString('pt-BR')}`,
      12,
      H - 10
    );

    out.toBlob((blob) => {
      if (blob) {
        downloadBlobFile(blob, `SYGMA_Anotada_${activeDoc.fileName.replace(/\.[^.]+$/, '')}_p${pageNumber}.png`);
      }
    }, 'image/png');
  };

  // Capture JPEG snapshot to send to Gemini Vision / OCR
  const triggerAiOnCurrentPage = async (kind: 'VISION' | 'OCR') => {
    const c = pdfCanvasRef.current;
    if (!c || c.width === 0) return;
    const maxW = 1600;
    let dataUrl: string;
    if (c.width > maxW) {
      const s = maxW / c.width;
      const tmp = window.document.createElement('canvas');
      tmp.width = Math.round(c.width * s);
      tmp.height = Math.round(c.height * s);
      const ctx = tmp.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(c, 0, 0, tmp.width, tmp.height);
      dataUrl = tmp.toDataURL('image/jpeg', 0.88);
    } else {
      dataUrl = c.toDataURL('image/jpeg', 0.9);
    }
    if (kind === 'VISION') {
      await onRunVisionAi(dataUrl, 'image/jpeg');
    } else {
      await onRunOcrAi(dataUrl, 'image/jpeg');
    }
  };

  // Live preview measurement text while drawing
  const liveDraftReadout = useMemo(() => {
    if (mode !== 'MEASURE' || draftPoints.length === 0 || !cursorPt) return null;
    const pts = [...draftPoints, cursorPt];
    const calib = resolveCalibrationForPoints(pts, pageCalibrations);
    if (!calib) return 'Planta NÃO calibrada';
    if ((measureTool === 'AREA' || measureTool === 'AREA_COMPARTIMENTO') && pts.length >= 3) {
      return `${formatArea(computePolygonAreaM2(pts, calib), displayUnit)} · P=${formatLength(computePolylineMeters(pts, calib, true), displayUnit)}`;
    }
    return formatLength(computePolylineMeters(pts, calib, activeMeasureMeta.mode === 'POLYGON'), displayUnit);
  }, [mode, draftPoints, cursorPt, pageCalibrations, measureTool, displayUnit, activeMeasureMeta.mode]);

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!isVisualDoc) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setZoom((z) => Math.max(0.25, Math.min(4.5, Number((z * factor).toFixed(3)))));
  };

  const handlePointerDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (mode !== 'PAN' && e.button !== 1) return;
    draggingPanRef.current = { startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y };
  };

  const handlePointerMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!draggingPanRef.current) return;
    const dx = e.clientX - draggingPanRef.current.startX;
    const dy = e.clientY - draggingPanRef.current.startY;
    setPan({ x: draggingPanRef.current.origX + dx, y: draggingPanRef.current.origY + dy });
  };

  const handlePointerUp = () => {
    draggingPanRef.current = null;
  };

  if (!activeDoc) {
    return (
      <div className="h-full flex flex-col items-center justify-center bg-[#E8EEF4] border-x border-[#DCE3EB] p-8 text-center">
        <Compass className="w-10 h-10 text-[#687786] mb-3" />
        <p className="text-sm font-semibold text-[#102B46]">Nenhum documento selecionado</p>
        <p className="text-xs text-[#687786] max-w-sm mt-1">
          Importe plantas em PDF/imagem, memoriais (DOCX/PDF/TXT) ou planilhas (XLSX/CSV) no painel esquerdo, ou gere o pacote vetorial de demonstração <strong>[DEMO]</strong>.
        </p>
      </div>
    );
  }

  // Non-visual document preview (DOCX, XLSX, CSV, TXT, TIFF)
  if (!isVisualDoc) {
    return (
      <div className="h-full flex flex-col bg-white border-x border-[#DCE3EB] min-w-0">
        <div className="px-4 py-2.5 border-b border-[#DCE3EB] bg-[#F8FAFC] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="w-4 h-4 text-[#1677A8] shrink-0" />
            <span className="text-xs font-semibold text-[#0A2540] truncate">{activeDoc.fileName}</span>
            <span className="text-[11px] font-mono text-[#687786] shrink-0">
              {activeDoc.format} · {(activeDoc.sizeBytes / 1024).toFixed(1)} KB · {activeDoc.revision}
            </span>
          </div>
          {documentDataUrl && (
            <a
              href={documentDataUrl}
              download={activeDoc.fileName}
              className="text-xs text-[#1677A8] hover:underline flex items-center gap-1 shrink-0"
            >
              <Download className="w-3.5 h-3.5" /> Baixar
            </a>
          )}
        </div>
        <div className="flex-1 overflow-auto p-5 space-y-5">
          {activeDoc.format === 'TIFF' && (
            <div className="rounded-md border border-[#F59E0B]/40 bg-[#FFFBEB] p-3 text-xs text-[#92400E]">
              Arquivos TIFF são armazenados localmente com integridade SHA-256. Para renderização CAD nativa no navegador, converta para PDF ou PNG.
            </div>
          )}
          {activeDoc.extractedTablesPreview.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-[#102B46] mb-2">
                Prévia de tabela extraída ({activeDoc.extractedTablesPreview.length} linhas)
              </p>
              <div className="overflow-x-auto border border-[#DCE3EB] rounded-md">
                <table className="w-full text-xs text-left border-collapse">
                  <tbody>
                    {activeDoc.extractedTablesPreview.map((row, rIdx) => (
                      <tr key={rIdx} className={rIdx === 0 ? 'bg-[#102B46] text-white font-semibold' : rIdx % 2 === 0 ? 'bg-[#F8FAFC]' : 'bg-white'}>
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="px-2.5 py-1.5 border-b border-[#E2E8F0] whitespace-nowrap">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          <div>
            <p className="text-xs font-semibold text-[#102B46] mb-2">
              Texto integral extraído ({activeDoc.extractedText.length.toLocaleString('pt-BR')} caracteres)
            </p>
            <pre className="whitespace-pre-wrap font-mono text-[11.5px] leading-relaxed text-[#1E293B] bg-[#F8FAFC] border border-[#DCE3EB] rounded-md p-4">
              {activeDoc.extractedText || 'Nenhum texto extraído deste arquivo.'}
            </pre>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-[#E4EBF1] border-x border-[#DCE3EB] min-w-0 relative select-none">
      {/* Row 1: Primary CAD Toolbar */}
      <div className="bg-white border-b border-[#DCE3EB] px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-1.5 z-10">
        <div className="flex items-center gap-1 flex-wrap">
          <button
            type="button"
            onClick={() => { setMode('PAN'); setDraftPoints([]); }}
            title="Arrastar / Navegar (Pan)"
            className={`px-2 py-1.5 rounded text-xs font-medium flex items-center gap-1 transition-colors ${
              mode === 'PAN' ? 'bg-[#102B46] text-white' : 'text-[#334155] hover:bg-[#F3F6F9]'
            }`}
          >
            <Hand className="w-3.5 h-3.5" /> Pan
          </button>

          {canEdit && (
            <>
              <button
                type="button"
                onClick={() => { setMode('CALIBRATE'); setDraftPoints([]); setPendingRegionRect(null); }}
                title="Calibrar escala com 2 pontos de cota conhecida"
                className={`px-2 py-1.5 rounded text-xs font-medium flex items-center gap-1 transition-colors ${
                  mode === 'CALIBRATE' ? 'bg-[#00B4D8] text-[#0A2540] font-semibold' : 'text-[#334155] hover:bg-[#F3F6F9]'
                }`}
              >
                <Crosshair className="w-3.5 h-3.5" /> Calibrar
              </button>

              <button
                type="button"
                onClick={() => { setMode('CALIBRATE_REGION'); setDraftPoints([]); }}
                title="Calibrar escala diferente para uma região específica (detalhe)"
                className={`px-2 py-1.5 rounded text-xs font-medium flex items-center gap-1 transition-colors ${
                  mode === 'CALIBRATE_REGION' ? 'bg-[#00B4D8] text-[#0A2540] font-semibold' : 'text-[#334155] hover:bg-[#F3F6F9]'
                }`}
              >
                <BoxSelect className="w-3.5 h-3.5" /> Região
              </button>

              <button
                type="button"
                onClick={() => { setMode('MEASURE'); setDraftPoints([]); }}
                title="Ferramentas de medição CAD (14 tipos)"
                className={`px-2 py-1.5 rounded text-xs font-medium flex items-center gap-1 transition-colors ${
                  mode === 'MEASURE' ? 'bg-[#1677A8] text-white' : 'text-[#334155] hover:bg-[#F3F6F9]'
                }`}
              >
                <Ruler className="w-3.5 h-3.5" /> Medir
              </button>

              <button
                type="button"
                onClick={() => { setMode('MARK_ELEMENT'); setDraftPoints([]); }}
                title="Marcar símbolo/equipamento manualmente (caixa delimitadora)"
                className={`px-2 py-1.5 rounded text-xs font-medium flex items-center gap-1 transition-colors ${
                  mode === 'MARK_ELEMENT' ? 'bg-[#1677A8] text-white' : 'text-[#334155] hover:bg-[#F3F6F9]'
                }`}
              >
                <BoxSelect className="w-3.5 h-3.5" /> Símbolo
              </button>

              <button
                type="button"
                onClick={() => { setMode('ANNOTATE'); setDraftPoints([]); }}
                title="Anotações, identificação de ambientes, trajetos e áreas"
                className={`px-2 py-1.5 rounded text-xs font-medium flex items-center gap-1 transition-colors ${
                  mode === 'ANNOTATE' ? 'bg-[#1677A8] text-white' : 'text-[#334155] hover:bg-[#F3F6F9]'
                }`}
              >
                <MessageSquarePlus className="w-3.5 h-3.5" /> Anotar
              </button>
            </>
          )}
        </div>

        {/* Zoom / Rotate / Page / Export */}
        <div className="flex items-center gap-1 flex-wrap">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.25, z / 1.2))}
            className="p-1.5 text-[#334155] hover:bg-[#F3F6F9] rounded"
            title="Diminuir zoom"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono text-[11px] text-[#0A2540] w-11 text-center tabular-nums">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(4.5, z * 1.2))}
            className="p-1.5 text-[#334155] hover:bg-[#F3F6F9] rounded"
            title="Aumentar zoom"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => fitToViewport()}
            className="p-1.5 text-[#334155] hover:bg-[#F3F6F9] rounded"
            title="Ajustar à tela"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setRotation((r) => (((r + 90) % 360) as 0 | 90 | 180 | 270))}
            className="p-1.5 text-[#334155] hover:bg-[#F3F6F9] rounded"
            title="Rotacionar 90°"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>

          {activeDoc.pageCount > 1 && (
            <div className="flex items-center gap-0.5 ml-1 pl-1.5 border-l border-[#DCE3EB]">
              <button
                type="button"
                disabled={pageNumber <= 1}
                onClick={() => onChangePage(pageNumber - 1)}
                className="p-1 text-[#334155] hover:bg-[#F3F6F9] rounded disabled:opacity-30"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono text-[11px] text-[#0A2540] tabular-nums px-1">
                {pageNumber}/{activeDoc.pageCount}
              </span>
              <button
                type="button"
                disabled={pageNumber >= activeDoc.pageCount}
                onClick={() => onChangePage(pageNumber + 1)}
                className="p-1 text-[#334155] hover:bg-[#F3F6F9] rounded disabled:opacity-30"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="flex items-center gap-1 ml-1 pl-1.5 border-l border-[#DCE3EB]">
            {canEdit && (
              <>
                <button
                  type="button"
                  disabled={Boolean(aiBusyLabel) || !isOnline}
                  onClick={() => void triggerAiOnCurrentPage('VISION')}
                  title={
                    !isOnline
                      ? 'Análise visual por IA requer conexão online'
                      : !aiConfigured
                      ? 'Detectará elementos via API Gemini (verifique Settings > Secrets se ausente)'
                      : 'Identificar símbolos e gerar apontamentos visuais na planta com Gemini'
                  }
                  className="px-2 py-1 rounded bg-[#102B46] text-white text-[11px] font-medium hover:bg-[#1677A8] disabled:opacity-45 flex items-center gap-1 transition-colors"
                >
                  <Sparkles className="w-3 h-3 text-[#00B4D8]" /> Detectar IA
                </button>
                <button
                  type="button"
                  disabled={Boolean(aiBusyLabel) || !isOnline}
                  onClick={() => void triggerAiOnCurrentPage('OCR')}
                  title="Executar OCR multimodal nesta página (carimbo, legendas, tabelas, cotas)"
                  className="px-2 py-1 rounded border border-[#CBD5E1] text-[#0A2540] text-[11px] font-medium hover:bg-[#F3F6F9] disabled:opacity-45 flex items-center gap-1 transition-colors"
                >
                  <ScanText className="w-3 h-3 text-[#1677A8]" /> OCR
                </button>
              </>
            )}
            <button
              type="button"
              onClick={handleExportAnnotatedPng}
              title="Exportar imagem PNG anotada com camadas visíveis"
              className="p-1.5 text-[#334155] hover:bg-[#F3F6F9] rounded"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Row 2: Contextual Tool Options & Scale Calibration Status */}
      <div className="bg-[#F8FAFC] border-b border-[#DCE3EB] px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2 flex-wrap">
          {mode === 'MEASURE' && (
            <>
              <select
                value={measureTool}
                onChange={(e) => {
                  setMeasureTool(e.target.value as MeasurementToolType);
                  setDraftPoints([]);
                }}
                className="rounded border border-[#CBD5E1] bg-white px-2 py-0.5 text-[11px] text-[#0A2540]"
              >
                {MEASUREMENT_TOOLS.map((t) => (
                  <option key={t.type} value={t.type}>
                    {t.label}
                  </option>
                ))}
              </select>
              <select
                value={displayUnit}
                onChange={(e) => setDisplayUnit(e.target.value as CalibrationUnit)}
                className="rounded border border-[#CBD5E1] bg-white px-1.5 py-0.5 text-[11px] font-mono text-[#0A2540]"
              >
                <option value="m">m</option>
                <option value="cm">cm</option>
                <option value="mm">mm</option>
              </select>
              {activeMeasureMeta.mode !== 'TWO_POINT' && draftPoints.length >= 2 && (
                <button
                  type="button"
                  onClick={() => void finalizeMeasurement(draftPoints)}
                  className="px-2 py-0.5 rounded bg-[#059669] text-white font-semibold flex items-center gap-1"
                >
                  <Check className="w-3 h-3" /> Finalizar ({draftPoints.length} pts)
                </button>
              )}
              <span className="text-[#687786]">
                {activeMeasureMeta.mode === 'TWO_POINT'
                  ? 'Clique em 2 pontos'
                  : 'Clique os vértices · duplo clique ou Enter para finalizar'}
              </span>
            </>
          )}

          {mode === 'CALIBRATE' && (
            <span className="text-[#0A2540] font-medium">
              {pendingRegionRect ? 'Calibração regional: ' : ''}
              Clique no <strong>{draftPoints.length === 0 ? '1º ponto' : '2º ponto'}</strong> de uma cota/barra de escala real conhecida.
            </span>
          )}

          {mode === 'CALIBRATE_REGION' && (
            <span className="text-[#0A2540] font-medium">
              Clique em 2 cantos opostos para delimitar a região com escala diferente (ex.: detalhe 1:25/1:50).
            </span>
          )}

          {mode === 'MARK_ELEMENT' && (
            <>
              <select
                value={manualCategory}
                onChange={(e) => setManualCategory(e.target.value as ElementCategory)}
                className="rounded border border-[#CBD5E1] bg-white px-2 py-0.5 text-[11px] text-[#0A2540]"
              >
                {ELEMENT_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.group} · {c.label}
                  </option>
                ))}
              </select>
              <span className="text-[#687786]">Clique em 2 cantos opostos sobre o símbolo</span>
            </>
          )}

          {mode === 'ANNOTATE' && (
            <>
              <select
                value={annotationKind}
                onChange={(e) => {
                  setAnnotationKind(e.target.value as PlanAnnotation['kind']);
                  setDraftPoints([]);
                }}
                className="rounded border border-[#CBD5E1] bg-white px-2 py-0.5 text-[11px] text-[#0A2540]"
              >
                <option value="AMBIENTE">Identificar ambiente</option>
                <option value="NOTA">Nota / marcação pontual</option>
                <option value="TRAJETO">Desenhar trajeto (polilinha)</option>
                <option value="REGIAO">Delimitar área (polígono)</option>
              </select>
              {(annotationKind === 'TRAJETO' || annotationKind === 'REGIAO') && draftPoints.length >= 2 && (
                <button
                  type="button"
                  onClick={() => {
                    const pts = [...draftPoints];
                    setDraftPoints([]);
                    const def = annotationKind === 'TRAJETO' ? 'Trajeto' : 'Região';
                    setLabelInput(def);
                    setLabelPrompt({ kind: 'ANNOTATION', points: pts, defaultValue: def });
                  }}
                  className="px-2 py-0.5 rounded bg-[#059669] text-white font-semibold"
                >
                  Concluir ({draftPoints.length} pts)
                </button>
              )}
            </>
          )}

          {mode === 'PAN' && (
            <span className="text-[#475569] truncate">
              <strong>{activeDoc.fileName}</strong> · {activeDoc.floorLabel} · {activeDoc.revision}
              {activeDoc.isVectorPdf ? ' · PDF vetorial' : activeDoc.isScannedLikely ? ' · Digitalizado/imagem' : ''}
              {activeDoc.detectedScales.length > 0 && ` · Escala ref.: ${activeDoc.detectedScales.join(', ')}`}
            </span>
          )}
        </div>

        {/* Calibration status readout (Zero-pill discipline: clean inline indicator) */}
        <div className="flex items-center gap-2 shrink-0">
          {primaryCalibration ? (
            <span className="font-mono text-[#047857] font-semibold">
              Calibrada ({primaryCalibration.realDistanceInput} {primaryCalibration.unit} ·{' '}
              {estimateEquivalentScaleLabel(canvasDims.widthPts, primaryCalibration.metersPerNormWidth)})
              {pageCalibrations.length > 1 && ` +${pageCalibrations.length - 1} reg.`}
            </span>
          ) : (
            <span className="text-[#B45309] font-semibold flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5" /> Não calibrada — medições não válidas
            </span>
          )}
          {resolutionQuality === 'BAIXA' && (
            <span className="text-[#B91C1C] font-semibold">· Baixa resolução</span>
          )}
          {liveDraftReadout && (
            <span className="font-mono bg-[#102B46] text-[#00B4D8] px-2 py-0.5 rounded font-semibold">
              {liveDraftReadout}
            </span>
          )}
        </div>
      </div>

      {/* Main Interactive Viewport */}
      <div
        ref={viewportRef}
        onWheel={handleWheel}
        onMouseDown={handlePointerDown}
        onMouseMove={handlePointerMove}
        onMouseUp={handlePointerUp}
        onMouseLeave={handlePointerUp}
        className={`flex-1 overflow-hidden relative ${
          mode === 'PAN' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'
        }`}
      >
        {rendering && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#E4EBF1]/75 text-xs font-medium text-[#102B46]">
            Renderizando página {pageNumber}...
          </div>
        )}
        {renderError && (
          <div className="absolute inset-4 z-20 flex items-center justify-center">
            <div className="rounded-lg border border-[#B91C1C]/30 bg-white p-4 text-xs text-[#991B1B] max-w-md shadow">
              {renderError}
            </div>
          </div>
        )}
        {aiBusyLabel && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 rounded-md bg-[#102B46] text-white px-3.5 py-2 text-xs shadow-lg flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5 text-[#00B4D8] animate-spin" />
            <span>{aiBusyLabel}</span>
          </div>
        )}

        {/* Transformed drawing sheet container */}
        <div
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rotation}deg)`,
            transformOrigin: '0 0',
            width: canvasDims.width,
            height: canvasDims.height,
          }}
          className="relative bg-white shadow-md border border-[#CBD5E1]"
        >
          <canvas ref={pdfCanvasRef} className="block w-full h-full" />

          {/* Interactive SVG CAD Overlay */}
          <svg
            viewBox={`0 0 ${canvasDims.width} ${canvasDims.height}`}
            className="absolute inset-0 w-full h-full"
            onClick={(e) => void handleSvgClick(e)}
            onDoubleClick={(e) => void handleSvgDoubleClick(e)}
            onMouseMove={(e) => {
              if (mode !== 'PAN') setCursorPt(getNormalizedPoint(e));
            }}
            onMouseLeave={() => setCursorPt(null)}
          >
            {/* Calibrations Layer */}
            {layers.calibrations &&
              pageCalibrations.map((c) => {
                const ax = c.pointA.x * canvasDims.width;
                const ay = c.pointA.y * canvasDims.height;
                const bx = c.pointB.x * canvasDims.width;
                const by = c.pointB.y * canvasDims.height;
                return (
                  <g key={c.id}>
                    {c.regionRect && (
                      <rect
                        x={c.regionRect.x * canvasDims.width}
                        y={c.regionRect.y * canvasDims.height}
                        width={c.regionRect.w * canvasDims.width}
                        height={c.regionRect.h * canvasDims.height}
                        fill="rgba(0, 180, 216, 0.06)"
                        stroke="#0284C7"
                        strokeWidth={1.8 / zoom}
                        strokeDasharray={`${6 / zoom} ${4 / zoom}`}
                      />
                    )}
                    <line
                      x1={ax}
                      y1={ay}
                      x2={bx}
                      y2={by}
                      stroke="#00B4D8"
                      strokeWidth={2.6 / zoom}
                    />
                    <circle cx={ax} cy={ay} r={4 / zoom} fill="#0A2540" stroke="#00B4D8" strokeWidth={1.5 / zoom} />
                    <circle cx={bx} cy={by} r={4 / zoom} fill="#0A2540" stroke="#00B4D8" strokeWidth={1.5 / zoom} />
                    <text
                      x={(ax + bx) / 2}
                      y={(ay + by) / 2 - 7 / zoom}
                      textAnchor="middle"
                      fontSize={11 / zoom}
                      fontWeight="bold"
                      fill="#0A2540"
                      fontFamily="monospace"
                    >
                      REF: {c.realDistanceInput} {c.unit} ({c.regionLabel})
                    </text>
                  </g>
                );
              })}

            {/* Pending Region Rect */}
            {pendingRegionRect && (
              <rect
                x={pendingRegionRect.x * canvasDims.width}
                y={pendingRegionRect.y * canvasDims.height}
                width={pendingRegionRect.w * canvasDims.width}
                height={pendingRegionRect.h * canvasDims.height}
                fill="rgba(0,180,216,0.10)"
                stroke="#00B4D8"
                strokeWidth={2 / zoom}
                strokeDasharray={`${5 / zoom} ${3 / zoom}`}
              />
            )}

            {/* Annotations Layer */}
            {layers.annotations &&
              pageAnnotations.map((a) => {
                if (a.points.length === 1) {
                  const px = a.points[0].x * canvasDims.width;
                  const py = a.points[0].y * canvasDims.height;
                  return (
                    <g key={a.id}>
                      <circle cx={px} cy={py} r={4.5 / zoom} fill={a.color} />
                      <rect
                        x={px + 6 / zoom}
                        y={py - 11 / zoom}
                        width={(a.label.length * 6.5 + 10) / zoom}
                        height={18 / zoom}
                        rx={3 / zoom}
                        fill="rgba(255,255,255,0.92)"
                        stroke={a.color}
                        strokeWidth={1 / zoom}
                      />
                      <text x={px + 11 / zoom} y={py + 2 / zoom} fontSize={10.5 / zoom} fontWeight="600" fill={a.color}>
                        {a.label}
                      </text>
                    </g>
                  );
                }
                const ptsStr = a.points.map((p) => `${p.x * canvasDims.width},${p.y * canvasDims.height}`).join(' ');
                return (
                  <g key={a.id}>
                    {a.kind === 'REGIAO' ? (
                      <polygon
                        points={ptsStr}
                        fill={`${a.color}1F`}
                        stroke={a.color}
                        strokeWidth={2 / zoom}
                        strokeDasharray={`${5 / zoom} ${3 / zoom}`}
                      />
                    ) : (
                      <polyline
                        points={ptsStr}
                        fill="none"
                        stroke={a.color}
                        strokeWidth={2.5 / zoom}
                        strokeDasharray={`${7 / zoom} ${3 / zoom}`}
                      />
                    )}
                    <text
                      x={a.points[0].x * canvasDims.width}
                      y={a.points[0].y * canvasDims.height - 6 / zoom}
                      fontSize={10.5 / zoom}
                      fontWeight="600"
                      fill={a.color}
                    >
                      {a.label}
                    </text>
                  </g>
                );
              })}

            {/* Detected & Manual Elements Layer */}
            {layers.elements &&
              pageElements.map((el) => {
                const meta = ELEMENT_CATEGORY_MAP[el.category];
                const color = meta?.color ?? '#1677A8';
                const x = el.bbox.x * canvasDims.width;
                const y = el.bbox.y * canvasDims.height;
                const w = el.bbox.w * canvasDims.width;
                const h = el.bbox.h * canvasDims.height;
                const isSelected = el.id === highlightedElementId;
                const isPending = el.validationStatus === 'PENDENTE';
                return (
                  <g key={el.id}>
                    <rect
                      x={x}
                      y={y}
                      width={w}
                      height={h}
                      fill={isSelected ? `${color}38` : `${color}16`}
                      stroke={color}
                      strokeWidth={(isSelected ? 3.4 : 1.8) / zoom}
                      strokeDasharray={isPending ? `${4 / zoom} ${3 / zoom}` : undefined}
                    />
                    <rect
                      x={x}
                      y={Math.max(0, y - 14 / zoom)}
                      width={Math.max(36, (el.label.length + (isPending ? 2 : 0)) * 6.3) / zoom}
                      height={14 / zoom}
                      fill={color}
                    />
                    <text
                      x={x + 3 / zoom}
                      y={Math.max(10 / zoom, y - 3.5 / zoom)}
                      fontSize={9.5 / zoom}
                      fontWeight="bold"
                      fill="#FFFFFF"
                      fontFamily="monospace"
                    >
                      {el.label}
                      {isPending ? '?' : ''}
                    </text>
                  </g>
                );
              })}

            {/* Measurements Layer */}
            {layers.measurements &&
              pageMeasurements.map((m) => {
                const toolMeta = MEASUREMENT_TOOLS.find((t) => t.type === m.toolType);
                const color = m.isCalibrated ? toolMeta?.color ?? '#00B4D8' : '#DC2626';
                const ptsStr = m.points.map((p) => `${p.x * canvasDims.width},${p.y * canvasDims.height}`).join(' ');
                const mid = m.points[Math.floor(m.points.length / 2)] ?? m.points[0];
                const txt =
                  m.areaM2 !== null
                    ? formatArea(m.areaM2, m.displayUnit)
                    : formatLength(m.valueMeters, m.displayUnit);
                return (
                  <g key={m.id}>
                    {m.closed ? (
                      <polygon points={ptsStr} fill={`${color}1C`} stroke={color} strokeWidth={2.2 / zoom} />
                    ) : (
                      <polyline points={ptsStr} fill="none" stroke={color} strokeWidth={2.4 / zoom} />
                    )}
                    {m.points.map((p, i) => (
                      <circle
                        key={i}
                        cx={p.x * canvasDims.width}
                        cy={p.y * canvasDims.height}
                        r={3.2 / zoom}
                        fill="#FFFFFF"
                        stroke={color}
                        strokeWidth={1.6 / zoom}
                      />
                    ))}
                    {mid && (
                      <g>
                        <rect
                          x={mid.x * canvasDims.width - 2 / zoom}
                          y={mid.y * canvasDims.height - 17 / zoom}
                          width={(txt.length * 6.8 + 12) / zoom}
                          height={16 / zoom}
                          rx={2 / zoom}
                          fill={m.isCalibrated ? '#0A2540' : '#991B1B'}
                        />
                        <text
                          x={mid.x * canvasDims.width + 4 / zoom}
                          y={mid.y * canvasDims.height - 5.5 / zoom}
                          fontSize={10 / zoom}
                          fontWeight="bold"
                          fill="#FFFFFF"
                          fontFamily="monospace"
                        >
                          {txt}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}

            {/* Findings Pins Layer (Diferencial #1: AI points directly on the plan!) */}
            {layers.findings &&
              pageFindings.map((f) => {
                if (!f.coord) return null;
                const sev = SEVERITY_META[f.severity];
                const cx = f.coord.x * canvasDims.width;
                const cy = f.coord.y * canvasDims.height;
                const isFocused = jumpFocus?.findingId === f.id;
                return (
                  <g
                    key={f.id}
                    className="cursor-pointer"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      onSelectFinding(f);
                    }}
                  >
                    {isFocused && (
                      <>
                        <circle
                          cx={cx}
                          cy={cy}
                          r={26 / zoom}
                          fill={`${sev.color}22`}
                          stroke={sev.color}
                          strokeWidth={2.2 / zoom}
                          strokeDasharray={`${5 / zoom} ${3 / zoom}`}
                        />
                        <line x1={cx - 34 / zoom} y1={cy} x2={cx + 34 / zoom} y2={cy} stroke={sev.color} strokeWidth={1.2 / zoom} />
                        <line x1={cx} y1={cy - 34 / zoom} x2={cx} y2={cy + 34 / zoom} stroke={sev.color} strokeWidth={1.2 / zoom} />
                      </>
                    )}
                    <circle cx={cx} cy={cy} r={11 / zoom} fill={sev.color} stroke="#FFFFFF" strokeWidth={2 / zoom} />
                    <text
                      x={cx}
                      y={cy + 3.2 / zoom}
                      textAnchor="middle"
                      fontSize={8.5 / zoom}
                      fontWeight="bold"
                      fill="#FFFFFF"
                      fontFamily="monospace"
                    >
                      {f.code.replace('OC-', '')}
                    </text>
                  </g>
                );
              })}

            {/* Generic AI Jump Focus Reticle (when jumping to coordinate without finding pin) */}
            {jumpFocus &&
              jumpFocus.documentId === activeDoc.id &&
              jumpFocus.pageNumber === pageNumber &&
              !jumpFocus.findingId && (
                <g>
                  <circle
                    cx={jumpFocus.x * canvasDims.width}
                    cy={jumpFocus.y * canvasDims.height}
                    r={24 / zoom}
                    fill="rgba(0, 180, 216, 0.18)"
                    stroke="#00B4D8"
                    strokeWidth={2.4 / zoom}
                  />
                  <circle
                    cx={jumpFocus.x * canvasDims.width}
                    cy={jumpFocus.y * canvasDims.height}
                    r={5 / zoom}
                    fill="#102B46"
                  />
                </g>
              )}

            {/* Active Draft Drawing Preview */}
            {draftPoints.length > 0 && (
              <g>
                {(mode === 'MARK_ELEMENT' || mode === 'CALIBRATE_REGION') && cursorPt ? (
                  <rect
                    x={Math.min(draftPoints[0].x, cursorPt.x) * canvasDims.width}
                    y={Math.min(draftPoints[0].y, cursorPt.y) * canvasDims.height}
                    width={Math.abs(cursorPt.x - draftPoints[0].x) * canvasDims.width}
                    height={Math.abs(cursorPt.y - draftPoints[0].y) * canvasDims.height}
                    fill="rgba(0, 180, 216, 0.14)"
                    stroke="#00B4D8"
                    strokeWidth={2 / zoom}
                    strokeDasharray={`${4 / zoom} ${3 / zoom}`}
                  />
                ) : (
                  <polyline
                    points={[...draftPoints, ...(cursorPt ? [cursorPt] : [])]
                      .map((p) => `${p.x * canvasDims.width},${p.y * canvasDims.height}`)
                      .join(' ')}
                    fill="none"
                    stroke="#00B4D8"
                    strokeWidth={2.4 / zoom}
                    strokeDasharray={`${5 / zoom} ${3 / zoom}`}
                  />
                )}
                {draftPoints.map((p, i) => (
                  <circle
                    key={i}
                    cx={p.x * canvasDims.width}
                    cy={p.y * canvasDims.height}
                    r={4 / zoom}
                    fill="#00B4D8"
                    stroke="#0A2540"
                    strokeWidth={1.5 / zoom}
                  />
                ))}
              </g>
            )}
          </svg>
        </div>

        {/* Floating AI Focus Callout Card (Diferencial #1) */}
        {jumpFocus &&
          jumpFocus.documentId === activeDoc.id &&
          jumpFocus.pageNumber === pageNumber && (
            <div className="absolute bottom-3 left-3 z-20 max-w-sm rounded-lg border border-[#102B46]/25 bg-white/96 shadow-lg p-3 backdrop-blur-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-mono font-semibold text-[#1677A8]">
                    PONTO DESTACADO · Pág. {jumpFocus.pageNumber} ({Math.round(jumpFocus.x * 100)}%, {Math.round(jumpFocus.y * 100)}%)
                  </p>
                  <p className="text-xs font-bold text-[#0A2540] mt-0.5">{jumpFocus.label}</p>
                </div>
                <button
                  type="button"
                  onClick={onClearJumpFocus}
                  className="p-0.5 text-[#687786] hover:text-[#0A2540]"
                  aria-label="Fechar destaque"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              {jumpFocus.detail && (
                <p className="text-[11px] text-[#334155] mt-1.5 leading-snug">{jumpFocus.detail}</p>
              )}
            </div>
          )}
      </div>

      {/* Bottom Compact Tray: Active Calibrations & Measurements on this page */}
      {(pageCalibrations.length > 0 || pageMeasurements.length > 0 || pageAnnotations.length > 0) && (
        <div className="bg-white border-t border-[#DCE3EB] px-3 py-1.5 max-h-24 overflow-y-auto flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]">
          {pageCalibrations.map((c) => (
            <span key={c.id} className="inline-flex items-center gap-1.5 text-[#047857] font-mono">
              <span>
                Escala [{c.regionLabel}]: {c.realDistanceInput} {c.unit}
              </span>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => void onRemoveCalibration(c.id)}
                  className="text-[#94A3B8] hover:text-[#B91C1C]"
                  title="Remover calibração"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </span>
          ))}
          {pageMeasurements.map((m) => (
            <span
              key={m.id}
              title={m.validityNote}
              className={`inline-flex items-center gap-1.5 font-mono ${
                m.isCalibrated ? 'text-[#0A2540]' : 'text-[#B91C1C]'
              }`}
            >
              <span>
                {m.label}:{' '}
                <strong>
                  {m.areaM2 !== null
                    ? formatArea(m.areaM2, m.displayUnit)
                    : formatLength(m.valueMeters, m.displayUnit)}
                </strong>
                {!m.isCalibrated && ' (!)'}
              </span>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => void onRemoveMeasurement(m.id)}
                  className="text-[#94A3B8] hover:text-[#B91C1C]"
                  title="Remover medição"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </span>
          ))}
          {pageAnnotations.map((a) => (
            <span key={a.id} className="inline-flex items-center gap-1 text-[#475569]">
              <span>
                [{a.kind}] {a.label}
              </span>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => void onRemoveAnnotation(a.id)}
                  className="text-[#94A3B8] hover:text-[#B91C1C]"
                  title="Remover anotação"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      {/* Calibration Modal */}
      {calibDialog && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#0A2540]/45 p-4">
          <div className="w-full max-w-sm rounded-lg border border-[#DCE3EB] bg-white p-5 shadow-xl space-y-3">
            <h3 className="text-sm font-bold text-[#102B46]">Calibrar Escala por Dimensão Conhecida</h3>
            <p className="text-xs text-[#687786]">
              Informe a distância real exata entre os dois pontos selecionados. A calibração por dimensão conhecida prevalece sempre sobre a escala nominal do carimbo.
            </p>
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="block text-[11px] font-medium text-[#334155] mb-1">Distância real</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={calibDistance}
                  onChange={(e) => setCalibDistance(e.target.value)}
                  className="w-full rounded-md border border-[#CBD5E1] px-2.5 py-1.5 text-sm font-mono text-[#0A2540]"
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#334155] mb-1">Unidade</label>
                <select
                  value={calibUnit}
                  onChange={(e) => setCalibUnit(e.target.value as CalibrationUnit)}
                  className="w-full rounded-md border border-[#CBD5E1] px-2 py-1.5 text-sm font-mono text-[#0A2540]"
                >
                  <option value="m">m</option>
                  <option value="cm">cm</option>
                  <option value="mm">mm</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-[#334155] mb-1">Rótulo / Região</label>
                <input
                  type="text"
                  value={calibRegionLabel}
                  onChange={(e) => setCalibRegionLabel(e.target.value)}
                  className="w-full rounded-md border border-[#CBD5E1] px-2.5 py-1.5 text-xs text-[#0A2540]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#334155] mb-1">Escala ref. (carimbo)</label>
                <select
                  value={calibNominalScale}
                  onChange={(e) => setCalibNominalScale(e.target.value)}
                  className="w-full rounded-md border border-[#CBD5E1] px-2 py-1.5 text-xs font-mono text-[#0A2540]"
                >
                  <option value="">Não indicada</option>
                  {NOMINAL_SCALES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {calibError && <p className="text-xs text-[#B91C1C]">{calibError}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCalibDialog(null)}
                className="px-3 py-1.5 rounded-md border border-[#CBD5E1] text-xs font-medium text-[#334155] hover:bg-[#F3F6F9]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmCalibration()}
                className="px-3 py-1.5 rounded-md bg-[#1677A8] text-xs font-semibold text-white hover:bg-[#102B46]"
              >
                Aplicar calibração
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Label Prompt Modal for Manual Element / Annotation */}
      {labelPrompt && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#0A2540]/45 p-4">
          <div className="w-full max-w-xs rounded-lg border border-[#DCE3EB] bg-white p-4 shadow-xl space-y-3">
            <h3 className="text-sm font-bold text-[#102B46]">
              {labelPrompt.kind === 'ELEMENT'
                ? `Identificar ${ELEMENT_CATEGORY_MAP[manualCategory].label}`
                : `Rótulo da anotação (${annotationKind})`}
            </h3>
            <input
              type="text"
              value={labelInput}
              onChange={(e) => setLabelInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleConfirmLabelPrompt();
              }}
              className="w-full rounded-md border border-[#CBD5E1] px-2.5 py-1.5 text-xs text-[#0A2540]"
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setLabelPrompt(null)}
                className="px-2.5 py-1 rounded border border-[#CBD5E1] text-xs text-[#475569]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmLabelPrompt()}
                className="px-3 py-1 rounded bg-[#102B46] text-xs font-semibold text-white"
              >
                Salvar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
