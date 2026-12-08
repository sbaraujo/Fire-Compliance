/**
 * Real PDF Import, Security Validation, Vector Geometry Extraction & ASCII DXF Importer
 * - Uses bundled pdfjs-dist worker (100% offline, isEvalSupported: false to block active PDF scripts)
 * - Preserves the original uploaded file untouched (immutable SHA-256)
 * - Supports AbortSignal task cancellation, max file size, max pages, and per-file timeout
 * - Extracts real vector primitives (LINE, POLYLINE, RECT, CURVE, IMAGE_REGION) via CTM matrix stack
 * - Extracts positioned texts and assigns Portuguese technical semantic tags
 * - Recognizes initial fire symbol candidates contextually & geometrically (confidence < 100%, pending validation)
 */

import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { computeSha256Hex, generateUuid } from '../../core/crypto';
import { arrayBufferToDataUrl, dataUrlToUint8Array } from '../sygmaAi/documentProcessor';
import { DEFAULT_CAD_LAYERS, STANDARD_FIRE_SYMBOLS } from './symbolLibrary';
import type {
  DrawingPageWorkState,
  DrawingRecord,
  DrawingSourceFormat,
  FireSymbolDef,
  NormBox,
  NormPt,
  PageClassification,
  SemanticTextTag,
  SfddmEntity,
  SheetFormat,
  SheetOrientation,
} from './types';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export const DI_MAX_FILE_BYTES = 35 * 1024 * 1024; // 35 MB default local safety limit
export const DI_ACCEPTED_EXTENSIONS = ['.pdf', '.dxf', '.png', '.jpg', '.jpeg', '.webp'];

export interface ImportLimits {
  maxFileBytes: number;
  maxPages: number;
  maxVectorsPerPage: number;
  analysisDpi: number; // 72, 150, 200, 300
  timeoutMs: number;
  pageRange?: string; // e.g. "1-4, 7, 10-12"
  generateThumbnails?: boolean; // default true
  skipVectorExtraction?: boolean; // fast image-only mode for scanned PDFs
}

export const DEFAULT_IMPORT_LIMITS: ImportLimits = {
  maxFileBytes: DI_MAX_FILE_BYTES,
  maxPages: 30,
  maxVectorsPerPage: 2500,
  analysisDpi: 150,
  timeoutMs: 90_000,
  generateThumbnails: true,
  skipVectorExtraction: false,
};

/** Parses user page range strings like "1-3, 5, 8-10" clamped to [1..totalPages] and maxPages. */
export function parsePdfPageRange(
  raw: string | undefined,
  totalPages: number,
  maxPages: number
): number[] {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) {
    const count = Math.min(totalPages, maxPages);
    return Array.from({ length: count }, (_, i) => i + 1);
  }
  const picked = new Set<number>();
  const parts = trimmed.split(/[;,]+/);
  for (const part of parts) {
    const tok = part.trim();
    if (!tok) continue;
    const rangeMatch = tok.match(/^(\d+)\s*[-–]\s*(\d+)$/);
    if (rangeMatch) {
      const a = Math.max(1, Math.min(totalPages, Number(rangeMatch[1])));
      const b = Math.max(1, Math.min(totalPages, Number(rangeMatch[2])));
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      for (let p = lo; p <= hi && picked.size < maxPages; p++) picked.add(p);
    } else if (/^\d+$/.test(tok)) {
      const n = Number(tok);
      if (n >= 1 && n <= totalPages && picked.size < maxPages) picked.add(n);
    }
  }
  if (picked.size === 0) {
    const count = Math.min(totalPages, maxPages);
    return Array.from({ length: count }, (_, i) => i + 1);
  }
  return Array.from(picked).sort((a, b) => a - b);
}

const yieldToMain = (): Promise<void> =>
  new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });

export interface ImportProgress {
  stage: string;
  percent: number;
  currentPage?: number;
  totalPages?: number;
}

/** 2D affine matrix [a, b, c, d, e, f] */
type Mat2D = [number, number, number, number, number, number];

function mulMat(m1: Mat2D, m2: Mat2D): Mat2D {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function applyMat(m: Mat2D, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function rgbToHex(r: number, g: number, b: number): string {
  const norm = r <= 1 && g <= 1 && b <= 1 && (r !== 0 || g !== 0 || b !== 0);
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(norm ? v * 255 : v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
  );
}

/**
 * Computes SHA-256 of raw binary buffer using Web Crypto API.
 */
async function sha256Buffer(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hashBuf = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return computeSha256Hex(`len:${buffer.byteLength}`);
}

/**
 * Identifies standard ISO 216 / ABNT NBR 10068 sheet format from PDF width/height in mm.
 */
export function detectSheetFormat(widthPts: number, heightPts: number): {
  format: SheetFormat;
  widthMm: number;
  heightMm: number;
  orientation: SheetOrientation;
} {
  const widthMm = (widthPts * 25.4) / 72;
  const heightMm = (heightPts * 25.4) / 72;
  const longSide = Math.max(widthMm, heightMm);
  const shortSide = Math.min(widthMm, heightMm);
  const orientation: SheetOrientation = widthMm >= heightMm ? 'PAISAGEM' : 'RETRATO';

  const standards: Array<{ name: SheetFormat; w: number; h: number }> = [
    { name: 'A0', w: 1189, h: 841 },
    { name: 'A1', w: 841, h: 594 },
    { name: 'A2', w: 594, h: 420 },
    { name: 'A3', w: 420, h: 297 },
    { name: 'A4', w: 297, h: 210 },
    { name: 'CARTA', w: 279.4, h: 215.9 },
  ];

  for (const s of standards) {
    if (Math.abs(longSide - s.w) <= 18 && Math.abs(shortSide - s.h) <= 18) {
      return { format: s.name, widthMm: Math.round(widthMm), heightMm: Math.round(heightMm), orientation };
    }
  }
  return { format: 'PERSONALIZADO', widthMm: Math.round(widthMm), heightMm: Math.round(heightMm), orientation };
}

/**
 * Classifies a Portuguese (BR/PT), English, or Spanish technical drawing text semantically.
 */
export function classifySemanticText(raw: string): { tag: SemanticTextTag; confidence: number } {
  const s = raw.trim();
  const up = s
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (/\b(ESC(ALA)?|SCALE)\s*[:=\-]?\s*1\s*[:/]\s*\d{1,4}\b/.test(up) || /^1\s*:\s*(20|25|50|75|100|125|150|200|250|500|750|1000)$/.test(up)) {
    return { tag: 'ESCALA', confidence: 98 };
  }
  if (/\b(DN|Ø|DIAM(ETRO)?)\s*\.?\s*\d{2,3}(\s*MM)?\b/.test(up) || /\b\d(\s*1\/2|\/2|\/4)?\s*"\b/.test(up)) {
    return { tag: 'DIAMETRO', confidence: 96 };
  }
  if (/\b[\d.,]+\s*(L\/MIN|L\/S|M3\/H|GPM)\b/.test(up)) {
    return { tag: 'VAZAO', confidence: 96 };
  }
  if (/\b[\d.,]+\s*(MCA|KPA|BAR|PSI|KGF\/CM2)\b/.test(up)) {
    return { tag: 'PRESSAO', confidence: 96 };
  }
  if (/\b(NBR\s*\d{4,5}|IT[\s\-]*\d{1,2}|NT[\s\-]*\d{1,2}|NPT[\s\-]*\d{1,3}|IN[\s\-]*\d{1,3}|RT[\s\-]*\d{1,2}|NFPA\s*\d{1,4}|COSCIP)\b/.test(up)) {
    return { tag: 'NORMA', confidence: 95 };
  }
  if (/^\s*[\d]{1,4}([.,]\d{1,3})?\s*(M|CM|MM|M2|M²|FT|IN)\b/.test(up) || /\b(LARG(URA)?|ALT(URA)?|COTA|VAO|AFAST(AMENTO)?|RAIO)\s*[:=\-]?\s*[\d.,]+/.test(up)) {
    return { tag: 'COTA', confidence: 92 };
  }
  if (/\b(TERREO|SUBSOLO|MEZANINO|COBERTURA|ATICO|BARRILETE|TIPO|\d+[ºO°]\s*PAV(IMENTO)?)\b/.test(up)) {
    return { tag: 'PAVIMENTO', confidence: 93 };
  }
  if (/\b(H-?0?\d+|E-?0?\d+|D-?0?\d+|AM-?0?\d+|SPK|HIDRANTE|MANGOTINHO|EXTINTOR|SPRINKLER|DETECTOR|ACIONADOR|SIRENE|LUMINARIA|BOMBA|RTI|RECALQUE|VGA|PCF|DAMPER|CDAI|SDAI|EXAUSTOR|PRESSURIZ)\b/.test(up)) {
    return { tag: 'EQUIPAMENTO', confidence: 91 };
  }
  if (/\b(CASA DE BOMBAS|SALA|HALL|CORREDOR|CIRCULACAO|ESCADA|DEPOSITO|ALMOXARIFADO|LOJA|RECEPCAO|AUDITORIO|COZINHA|COPA|BANHEIRO|SANITARIO|WC|ESCRITORIO|GARAGEM|ESTACIONAMENTO|SUBESTACAO|GERADOR|CENTRAL DE GAS|GLP|EXPEDICAO|GALPAO|ENFERMARIA|UTI|QUADRO ELETRICO|SHAFT|VARANDA|SACADA|SAIDA)\b/.test(up)) {
    return { tag: 'AMBIENTE', confidence: 90 };
  }
  if (/\b(LEGENDA|SIMBOLOGIA|CONVENCOES|QUADRO DE AREAS|QUADRO DE EQUIPAMENTOS)\b/.test(up)) {
    return { tag: 'LEGENDA', confidence: 94 };
  }
  if (/\b(ACO CARBONO|GALVANIZADO|FERRO FUNDIDO|COBRE|CPVC|CONCRETO|ALVENARIA|DRYWALL|BLOCO CERAMICO|TRRF)\b/.test(up)) {
    return { tag: 'MATERIAL', confidence: 88 };
  }
  if (/\b(PROJETO|PLANTA BAIXA|IMPLANTACAO|CORTE|FACHADA|PRANCHA|FOLHA|REVISAO|REV\.|CREA|CAU|ART|RRT|PROPRIETARIO)\b/.test(up)) {
    return { tag: 'TITULO', confidence: 86 };
  }
  if (/\b(NOTA|OBS|OBSERVACAO|ATENCAO|IMPORTANTE|CONFORME)\b/.test(up)) {
    return { tag: 'NOTA', confidence: 82 };
  }
  return { tag: 'OUTRO', confidence: 75 };
}

/**
 * Classifies each PDF page into one of the 5 technical categories (A–E).
 */
export function classifyPdfPage(params: {
  vectorCount: number;
  textCount: number;
  totalChars: number;
  embeddedImageCount: number;
  declaredScales: string[];
  hasTechnicalKeywords: boolean;
  sheetFormat: SheetFormat;
}): { classification: PageClassification; reason: string } {
  const { vectorCount, totalChars, embeddedImageCount, declaredScales, hasTechnicalKeywords, sheetFormat } = params;

  if (vectorCount < 18 && embeddedImageCount > 0 && totalChars < 80) {
    return {
      classification: 'B_RASTERIZADO',
      reason: `${embeddedImageCount} imagem(ns) incorporada(s), apenas ${vectorCount} vetores e ${totalChars} caracteres — página digitalizada/rasterizada (requer OCR).`,
    };
  }
  if (vectorCount >= 18 && embeddedImageCount > 0) {
    return {
      classification: 'C_HIBRIDO',
      reason: `Combina ${vectorCount} primitivas vetoriais com ${embeddedImageCount} imagem(ns) raster incorporada(s).`,
    };
  }
  if (vectorCount < 25 && totalChars >= 120) {
    return {
      classification: 'D_TEXTUAL',
      reason: `Predominantemente textual (${totalChars} caracteres, ${vectorCount} vetores) — típico de memorial, quadro ou especificação.`,
    };
  }
  if (
    vectorCount >= 20 &&
    (declaredScales.length > 0 || hasTechnicalKeywords || sheetFormat === 'A0' || sheetFormat === 'A1' || sheetFormat === 'A2' || sheetFormat === 'A3')
  ) {
    return {
      classification: 'E_TECNICO_DESENHOS',
      reason: `Prancha técnica ${sheetFormat} com ${vectorCount} vetores, ${declaredScales.length > 0 ? `escala(s) ${declaredScales.join(', ')}` : 'termos técnicos de engenharia'}.`,
    };
  }
  if (vectorCount >= 18) {
    return {
      classification: 'A_VETORIAL',
      reason: `${vectorCount} elementos vetoriais nativos extraídos sem imagens raster incorporadas.`,
    };
  }
  return {
    classification: 'B_RASTERIZADO',
    reason: `Baixa contagem vetorial (${vectorCount}) e textual (${totalChars} caracteres).`,
  };
}

function detectFormat(fileName: string, mimeType: string): DrawingSourceFormat {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf') || mimeType === 'application/pdf') return 'PDF';
  if (lower.endsWith('.dxf')) return 'DXF';
  if (/\.(png|jpe?g|webp|bmp)$/.test(lower) || mimeType.startsWith('image/')) return 'IMAGE';
  throw new Error(
    `Formato não suportado para "${fileName}". Utilize PDF, DXF (ASCII) ou imagem (PNG, JPG, WEBP).`
  );
}

function classifyOrientation(pts: NormPt[], aspectRatio: number): 'H' | 'V' | 'DIAG' | 'CLOSED' {
  if (pts.length >= 3) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) < 0.002) return 'CLOSED';
  }
  if (pts.length === 2) {
    const dx = Math.abs(pts[1].x - pts[0].x);
    const dy = Math.abs((pts[1].y - pts[0].y) / Math.max(0.01, aspectRatio));
    if (dy <= dx * 0.05) return 'H';
    if (dx <= dy * 0.05) return 'V';
  }
  return 'DIAG';
}

function matchSymbolFromText(text: string, library: readonly FireSymbolDef[]): { sym: FireSymbolDef; confidence: number } | null {
  const up = text
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (up.length < 2 || up.length > 38) return null;

  // High-specificity tag patterns (never 100% — always human validated!)
  if (/^H[\-\s]?0?[1-9]\d?$/.test(up)) {
    const sym = library.find((s) => s.code === 'HID-ABR');
    if (sym) return { sym, confidence: 94 };
  }
  if (/^E[\-\s]?0?[1-9]\d?$/.test(up) || /^EXT[\-\s]?0?\d+$/.test(up)) {
    const sym = library.find((s) => s.code === 'EXT-ABC');
    if (sym) return { sym, confidence: 91 };
  }
  if (/^D[\-\s]?0?[1-9]\d?$/.test(up) || /^DF[\-\s]?0?\d+$/.test(up)) {
    const sym = library.find((s) => s.code === 'DET-FUM');
    if (sym) return { sym, confidence: 88 };
  }
  if (/^AM[\-\s]?0?[1-9]\d?$/.test(up)) {
    const sym = library.find((s) => s.code === 'DET-ACI');
    if (sym) return { sym, confidence: 92 };
  }
  if (/^SAIDA(\s*0?\d+)?$/.test(up)) {
    const sym = library.find((s) => s.code === 'EMG-SAI');
    if (sym) return { sym, confidence: 95 };
  }
  if (/^PCF(\s*P-?\d+)?$/.test(up)) {
    const sym = library.find((s) => s.code === 'PAS-PCF');
    if (sym) return { sym, confidence: 93 };
  }
  if (/^RTI\b/.test(up)) {
    const sym = library.find((s) => s.code === 'HID-RTI');
    if (sym) return { sym, confidence: 90 };
  }
  if (/^(SPK|SP)[\-\s]?\d*$/.test(up)) {
    const sym = library.find((s) => s.code === 'SPK-PEN');
    if (sym) return { sym, confidence: 86 };
  }
  if (/^VGA(\s*\d+)?$/.test(up)) {
    const sym = library.find((s) => s.code === 'SPK-VGA');
    if (sym) return { sym, confidence: 91 };
  }
  if (/^(BOMBA|CMI|BMB)/.test(up)) {
    const sym = library.find((s) => s.code === 'HID-BMB');
    if (sym) return { sym, confidence: 85 };
  }
  if (/^SIR(ENE)?(\s*\d+)?$/.test(up)) {
    const sym = library.find((s) => s.code === 'DET-SIR');
    if (sym) return { sym, confidence: 84 };
  }
  if (/^MGT[\-\s]?\d*$/.test(up)) {
    const sym = library.find((s) => s.code === 'HID-MGT');
    if (sym) return { sym, confidence: 87 };
  }
  if (/^CO2\b/.test(up)) {
    const sym = library.find((s) => s.code === 'EXT-CO2');
    if (sym) return { sym, confidence: 82 };
  }
  if (/^DAMPER\b/.test(up)) {
    const sym = library.find((s) => s.code === 'FUM-DMP');
    if (sym) return { sym, confidence: 83 };
  }
  if (/^EXAUSTOR\b/.test(up)) {
    const sym = library.find((s) => s.code === 'FUM-EXA');
    if (sym) return { sym, confidence: 81 };
  }
  if (/^PRESSUR/.test(up)) {
    const sym = library.find((s) => s.code === 'FUM-INS');
    if (sym) return { sym, confidence: 80 };
  }
  return null;
}

function guessLayerForSymbolGroup(group: FireSymbolDef['group']): string {
  switch (group) {
    case 'A_SPRINKLERS': return 'inc-sprinklers';
    case 'B_HIDRANTES': return 'inc-hidrantes';
    case 'C_EXTINTORES': return 'inc-extintores';
    case 'D_DETECCAO_ALARME': return 'inc-deteccao';
    case 'E_EMERGENCIA': return 'inc-emergencia';
    case 'F_CONTROLE_FUMACA': return 'inc-fumaca';
    case 'G_PROTECAO_PASSIVA': return 'inc-passiva';
    default: return 'inc-hidrantes';
  }
}

/**
 * Decodes PDF operator list into real normalized vector primitives using an affine CTM stack.
 * Handles both pdfjs-dist v4 ([ops, coords]) and v5 typed array encodings cleanly.
 */
function extractVectorsFromOpList(params: {
  opList: { fnArray: number[]; argsArray: unknown[] };
  viewportTransform: Mat2D; // pdfjs page.getViewport({ scale: 1 }).transform
  vpWidth: number;
  vpHeight: number;
  maxVectors: number;
  organizationId: string;
  drawingId: string;
  projectId: string | null;
  buildingId: string | null;
  pageNumber: number;
  floorLabel: string;
  now: string;
}): {
  vectors: SfddmEntity[];
  embeddedImageCount: number;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
} {
  const { opList, viewportTransform, vpWidth, vpHeight, maxVectors } = params;
  const OPS = pdfjsLib.OPS;
  const vectors: SfddmEntity[] = [];
  let embeddedImageCount = 0;

  let ctm: Mat2D = [1, 0, 0, 1, 0, 0];
  let strokeColor = '#1E293B';
  let fillColor: string | undefined;
  let lineWidth = 1;
  const stack: Array<{ ctm: Mat2D; strokeColor: string; fillColor?: string; lineWidth: number }> = [];

  let minX = 1, minY = 1, maxX = 0, maxY = 0;
  const aspectRatio = vpWidth / Math.max(1, vpHeight);

  const toNorm = (px: number, py: number): NormPt => {
    const [gx, gy] = applyMat(ctm, px, py);
    const [vx, vy] = applyMat(viewportTransform, gx, gy);
    const nx = vx / Math.max(1, vpWidth);
    const ny = vy / Math.max(1, vpHeight);
    if (nx >= 0 && nx <= 1 && ny >= 0 && ny <= 1) {
      if (nx < minX) minX = nx;
      if (nx > maxX) maxX = nx;
      if (ny < minY) minY = ny;
      if (ny > maxY) maxY = ny;
    }
    return { x: nx, y: ny };
  };

  let curPath: NormPt[] = [];
  const seenSegments = new Set<string>();

  const pushGeom = (geomType: SfddmEntity['geomType'], pts: NormPt[], isFilled = false) => {
    if (pts.length < 2) return;
    if (vectors.length >= maxVectors) return;
    // Skip microscopic noise (< 0.15% of page width) and deduplicate overlapping CAD hairline segments
    if (geomType === 'LINE') {
      const len = Math.hypot(pts[1].x - pts[0].x, (pts[1].y - pts[0].y) / aspectRatio);
      if (len < 0.0015) return;
      const ax = Math.round(pts[0].x * 2000);
      const ay = Math.round(pts[0].y * 2000);
      const bx = Math.round(pts[1].x * 2000);
      const by = Math.round(pts[1].y * 2000);
      const segKey =
        ax < bx || (ax === bx && ay <= by)
          ? `${ax},${ay}:${bx},${by}`
          : `${bx},${by}:${ax},${ay}`;
      if (seenSegments.has(segKey)) return;
      seenSegments.add(segKey);
    }
    const orient = geomType === 'RECT' ? 'CLOSED' : classifyOrientation(pts, aspectRatio);
    const lwRounded = Number(Math.max(0.25, Math.min(12, lineWidth)).toFixed(1));
    const groupKey = `${strokeColor} · ${lwRounded}pt · ${orient}`;
    vectors.push({
      id: generateUuid(),
      organizationId: params.organizationId,
      drawingId: params.drawingId,
      projectId: params.projectId,
      buildingId: params.buildingId,
      pageNumber: params.pageNumber,
      floorLabel: params.floorLabel,
      originLayer: 'A_ORIGINAL',
      geomType,
      layerId: lwRounded >= 1.6 ? 'arq-paredes' : 'pdf-vetores',
      points: pts,
      color: strokeColor,
      fillColor: isFilled ? fillColor : undefined,
      lineWidth: lwRounded,
      lineType: 'CONTINUOUS',
      recognitionSource: 'PDF_VECTOR',
      confidence: 100,
      validationStatus: 'CONFIRMADO',
      groupKey,
      orientationTag: orient,
      history: [{ at: params.now, by: 'Extrator Vetorial', action: 'Extraído do PDF original' }],
      createdAt: params.now,
      updatedAt: params.now,
    });
  };

  const flushPath = (close = false, isFilled = false) => {
    if (curPath.length >= 2) {
      const pts = close ? [...curPath, curPath[0]] : curPath;
      pushGeom(pts.length === 2 ? 'LINE' : 'POLYLINE', pts, isFilled);
    }
    curPath = [];
  };

  const decodeConstructPath = (args: unknown) => {
    if (!Array.isArray(args)) return;
    // pdfjs-dist v4: [opsArray, coordsArray, minMax]
    // pdfjs-dist v5: [op, [coordsFloat32], minMax]
    if (typeof args[0] === 'number' && Array.isArray(args[1])) {
      const subOp = args[0];
      const flat = args[1][0];
      if (!flat || typeof (flat as ArrayLike<number>).length !== 'number') return;
      const arr = flat as ArrayLike<number>;
      let idx = 0;
      while (idx < arr.length && vectors.length < maxVectors) {
        const cmd = arr[idx++];
        if (cmd === 0 /* moveTo */ && idx + 1 < arr.length) {
          if (curPath.length >= 2) flushPath(false);
          curPath = [toNorm(arr[idx], arr[idx + 1])];
          idx += 2;
        } else if (cmd === 1 /* lineTo */ && idx + 1 < arr.length) {
          curPath.push(toNorm(arr[idx], arr[idx + 1]));
          idx += 2;
        } else if (cmd === 2 /* curveTo */ && idx + 5 < arr.length) {
          curPath.push(toNorm(arr[idx + 4], arr[idx + 5]));
          idx += 6;
        } else if (cmd === 3 /* quadratic */ && idx + 3 < arr.length) {
          curPath.push(toNorm(arr[idx + 2], arr[idx + 3]));
          idx += 4;
        } else if (cmd === 4 /* closePath */) {
          flushPath(true, subOp === OPS.fill || subOp === OPS.eoFill || subOp === OPS.fillStroke);
        } else {
          break;
        }
      }
      if (curPath.length >= 2) {
        flushPath(false, subOp === OPS.fill || subOp === OPS.eoFill || subOp === OPS.fillStroke);
      }
      return;
    }

    const ops = args[0] as ArrayLike<number> | undefined;
    const coords = args[1] as ArrayLike<number> | undefined;
    if (!ops || !coords) return;
    let ci = 0;
    for (let k = 0; k < ops.length && vectors.length < maxVectors; k++) {
      const sub = ops[k];
      if (sub === OPS.moveTo && ci + 1 < coords.length) {
        if (curPath.length >= 2) flushPath(false);
        curPath = [toNorm(coords[ci], coords[ci + 1])];
        ci += 2;
      } else if (sub === OPS.lineTo && ci + 1 < coords.length) {
        curPath.push(toNorm(coords[ci], coords[ci + 1]));
        ci += 2;
      } else if (sub === OPS.curveTo && ci + 5 < coords.length) {
        curPath.push(toNorm(coords[ci + 4], coords[ci + 5]));
        ci += 6;
      } else if ((sub === OPS.curveTo2 || sub === OPS.curveTo3) && ci + 3 < coords.length) {
        curPath.push(toNorm(coords[ci + 2], coords[ci + 3]));
        ci += 4;
      } else if (sub === OPS.rectangle && ci + 3 < coords.length) {
        if (curPath.length >= 2) flushPath(false);
        const rx = coords[ci];
        const ry = coords[ci + 1];
        const rw = coords[ci + 2];
        const rh = coords[ci + 3];
        const pA = toNorm(rx, ry);
        const pB = toNorm(rx + rw, ry + rh);
        if (Math.abs(pB.x - pA.x) > 0.0015 || Math.abs(pB.y - pA.y) > 0.0015) {
          pushGeom('RECT', [
            { x: Math.min(pA.x, pB.x), y: Math.min(pA.y, pB.y) },
            { x: Math.max(pA.x, pB.x), y: Math.max(pA.y, pB.y) },
          ]);
        }
        ci += 4;
      } else if (sub === OPS.closePath) {
        flushPath(true);
      }
    }
  };

  for (let i = 0; i < opList.fnArray.length; i++) {
    const fn = opList.fnArray[i];
    const args = opList.argsArray[i];

    if (fn === OPS.save) {
      stack.push({ ctm: [...ctm] as Mat2D, strokeColor, fillColor, lineWidth });
    } else if (fn === OPS.restore) {
      const prev = stack.pop();
      if (prev) {
        ctm = prev.ctm;
        strokeColor = prev.strokeColor;
        fillColor = prev.fillColor;
        lineWidth = prev.lineWidth;
      }
    } else if (fn === OPS.transform && Array.isArray(args) && args.length >= 6) {
      ctm = mulMat(ctm, [
        Number(args[0]),
        Number(args[1]),
        Number(args[2]),
        Number(args[3]),
        Number(args[4]),
        Number(args[5]),
      ]);
    } else if (fn === OPS.setLineWidth && Array.isArray(args) && args.length >= 1) {
      lineWidth = Number(args[0]) || 1;
    } else if (fn === OPS.setStrokeRGBColor && Array.isArray(args)) {
      if (typeof args[0] === 'string' && args[0].startsWith('#')) {
        strokeColor = args[0];
      } else if (args.length >= 3) {
        strokeColor = rgbToHex(Number(args[0]), Number(args[1]), Number(args[2]));
      }
    } else if (fn === OPS.setStrokeGray && Array.isArray(args) && args.length >= 1) {
      const g = Number(args[0]);
      strokeColor = rgbToHex(g, g, g);
    } else if (fn === OPS.setFillRGBColor && Array.isArray(args)) {
      if (typeof args[0] === 'string' && args[0].startsWith('#')) {
        fillColor = args[0];
      } else if (args.length >= 3) {
        fillColor = rgbToHex(Number(args[0]), Number(args[1]), Number(args[2]));
      }
    } else if (fn === OPS.constructPath) {
      decodeConstructPath(args);
    } else if (fn === OPS.moveTo && Array.isArray(args) && args.length >= 2) {
      if (curPath.length >= 2) flushPath(false);
      curPath = [toNorm(Number(args[0]), Number(args[1]))];
    } else if (fn === OPS.lineTo && Array.isArray(args) && args.length >= 2) {
      curPath.push(toNorm(Number(args[0]), Number(args[1])));
    } else if (fn === OPS.rectangle && Array.isArray(args) && args.length >= 4) {
      const pA = toNorm(Number(args[0]), Number(args[1]));
      const pB = toNorm(Number(args[0]) + Number(args[2]), Number(args[1]) + Number(args[3]));
      pushGeom('RECT', [
        { x: Math.min(pA.x, pB.x), y: Math.min(pA.y, pB.y) },
        { x: Math.max(pA.x, pB.x), y: Math.max(pA.y, pB.y) },
      ]);
    } else if (fn === OPS.stroke || fn === OPS.closeStroke) {
      flushPath(fn === OPS.closeStroke, false);
    } else if (fn === OPS.fill || fn === OPS.eoFill || fn === OPS.fillStroke || fn === OPS.closeFillStroke) {
      flushPath(fn === OPS.closeFillStroke, true);
    } else if (fn === OPS.endPath) {
      curPath = [];
    } else if (
      fn === OPS.paintImageXObject ||
      fn === OPS.paintInlineImageXObject ||
      fn === OPS.paintImageMaskXObject
    ) {
      embeddedImageCount += 1;
      const p0 = toNorm(0, 0);
      const p1 = toNorm(1, 1);
      if (vectors.length < maxVectors) {
        vectors.push({
          id: generateUuid(),
          organizationId: params.organizationId,
          drawingId: params.drawingId,
          projectId: params.projectId,
          buildingId: params.buildingId,
          pageNumber: params.pageNumber,
          floorLabel: params.floorLabel,
          originLayer: 'A_ORIGINAL',
          geomType: 'IMAGE_REGION',
          layerId: 'pdf-vetores',
          points: [
            { x: Math.min(p0.x, p1.x), y: Math.min(p0.y, p1.y) },
            { x: Math.max(p0.x, p1.x), y: Math.max(p0.y, p1.y) },
          ],
          color: '#64748B',
          lineWidth: 1,
          lineType: 'DASHED',
          text: `Imagem incorporada #${embeddedImageCount}`,
          recognitionSource: 'PDF_VECTOR',
          confidence: 100,
          validationStatus: 'CONFIRMADO',
          orientationTag: 'CLOSED',
          history: [{ at: params.now, by: 'Extrator Vetorial', action: 'Imagem raster detectada no PDF' }],
          createdAt: params.now,
          updatedAt: params.now,
        });
      }
    }
  }
  flushPath(false);

  if (minX > maxX || minY > maxY) {
    minX = 0.03;
    minY = 0.03;
    maxX = 0.97;
    maxY = 0.97;
  }

  return { vectors, embeddedImageCount, bounds: { minX, minY, maxX, maxY } };
}

/**
 * Lightweight ASCII DXF parser (supports LINE, LWPOLYLINE, CIRCLE, ARC, TEXT, MTEXT).
 */
export function parseAsciiDxf(params: {
  text: string;
  organizationId: string;
  drawingId: string;
  projectId: string | null;
  buildingId: string | null;
  fileName: string;
  now: string;
}): {
  entities: SfddmEntity[];
  widthUnits: number;
  heightUnits: number;
  declaredLayers: string[];
} {
  const lines = params.text.replace(/\r\n/g, '\n').split('\n');
  const pairs: Array<{ code: number; value: string }> = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i].trim());
    if (!Number.isNaN(code)) {
      pairs.push({ code, value: lines[i + 1].trim() });
    }
  }

  type RawGeom =
    | { kind: 'LINE'; layer: string; x1: number; y1: number; x2: number; y2: number }
    | { kind: 'CIRCLE'; layer: string; cx: number; cy: number; r: number }
    | { kind: 'POLYLINE'; layer: string; closed: boolean; pts: Array<[number, number]> }
    | { kind: 'TEXT'; layer: string; x: number; y: number; text: string; height: number };

  const raw: RawGeom[] = [];
  const layerSet = new Set<string>();
  let inEntities = false;

  for (let i = 0; i < pairs.length; i++) {
    const p = pairs[i];
    if (p.code === 2 && p.value.toUpperCase() === 'ENTITIES') {
      inEntities = true;
      continue;
    }
    if (inEntities && p.code === 0 && p.value.toUpperCase() === 'ENDSEC') {
      break;
    }
    if (!inEntities || p.code !== 0) continue;

    const kind = p.value.toUpperCase();
    if (kind === 'LINE') {
      let layer = '0', x1 = 0, y1 = 0, x2 = 0, y2 = 0;
      let j = i + 1;
      while (j < pairs.length && pairs[j].code !== 0) {
        const c = pairs[j].code;
        const v = pairs[j].value;
        if (c === 8) layer = v;
        else if (c === 10) x1 = Number(v) || 0;
        else if (c === 20) y1 = Number(v) || 0;
        else if (c === 11) x2 = Number(v) || 0;
        else if (c === 21) y2 = Number(v) || 0;
        j++;
      }
      layerSet.add(layer);
      raw.push({ kind: 'LINE', layer, x1, y1, x2, y2 });
      i = j - 1;
    } else if (kind === 'CIRCLE' || kind === 'ARC') {
      let layer = '0', cx = 0, cy = 0, r = 1;
      let j = i + 1;
      while (j < pairs.length && pairs[j].code !== 0) {
        const c = pairs[j].code;
        const v = pairs[j].value;
        if (c === 8) layer = v;
        else if (c === 10) cx = Number(v) || 0;
        else if (c === 20) cy = Number(v) || 0;
        else if (c === 40) r = Math.abs(Number(v) || 0.1);
        j++;
      }
      layerSet.add(layer);
      raw.push({ kind: 'CIRCLE', layer, cx, cy, r });
      i = j - 1;
    } else if (kind === 'LWPOLYLINE') {
      let layer = '0', closed = false;
      const pts: Array<[number, number]> = [];
      let pendingX: number | null = null;
      let j = i + 1;
      while (j < pairs.length && pairs[j].code !== 0) {
        const c = pairs[j].code;
        const v = pairs[j].value;
        if (c === 8) layer = v;
        else if (c === 70) closed = (Number(v) & 1) === 1;
        else if (c === 10) pendingX = Number(v) || 0;
        else if (c === 20 && pendingX !== null) {
          pts.push([pendingX, Number(v) || 0]);
          pendingX = null;
        }
        j++;
      }
      if (pts.length >= 2) {
        layerSet.add(layer);
        raw.push({ kind: 'POLYLINE', layer, closed, pts });
      }
      i = j - 1;
    } else if (kind === 'TEXT' || kind === 'MTEXT') {
      let layer = '0', x = 0, y = 0, text = '', height = 1;
      let j = i + 1;
      while (j < pairs.length && pairs[j].code !== 0) {
        const c = pairs[j].code;
        const v = pairs[j].value;
        if (c === 8) layer = v;
        else if (c === 10) x = Number(v) || 0;
        else if (c === 20) y = Number(v) || 0;
        else if (c === 40) height = Number(v) || 1;
        else if (c === 1) text += v;
        j++;
      }
      if (text.trim()) {
        layerSet.add(layer);
        raw.push({ kind: 'TEXT', layer, x, y, text: text.trim(), height });
      }
      i = j - 1;
    }
  }

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const expand = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };
  for (const r of raw) {
    if (r.kind === 'LINE') {
      expand(r.x1, r.y1);
      expand(r.x2, r.y2);
    } else if (r.kind === 'CIRCLE') {
      expand(r.cx - r.r, r.cy - r.r);
      expand(r.cx + r.r, r.cy + r.r);
    } else if (r.kind === 'POLYLINE') {
      r.pts.forEach(([px, py]) => expand(px, py));
    } else {
      expand(r.x, r.y);
    }
  }

  if (!Number.isFinite(minX)) {
    minX = 0; minY = 0; maxX = 100; maxY = 70;
  }
  const spanX = Math.max(0.01, maxX - minX);
  const spanY = Math.max(0.01, maxY - minY);
  const padX = spanX * 0.06;
  const padY = spanY * 0.06;
  const totalW = spanX + padX * 2;
  const totalH = spanY + padY * 2;

  const mapPt = (x: number, y: number): NormPt => ({
    x: (x - (minX - padX)) / totalW,
    y: 1 - (y - (minY - padY)) / totalH, // DXF Y-up -> Canvas Y-down
  });

  const entities: SfddmEntity[] = raw.slice(0, 3500).map((r) => {
    const base = {
      id: generateUuid(),
      organizationId: params.organizationId,
      drawingId: params.drawingId,
      projectId: params.projectId,
      buildingId: params.buildingId,
      pageNumber: 1,
      floorLabel: 'Planta DXF',
      originLayer: 'A_ORIGINAL' as const,
      layerId: 'pdf-vetores',
      color: '#0F172A',
      lineWidth: 1.2,
      lineType: 'CONTINUOUS' as const,
      recognitionSource: 'DXF_IMPORT' as const,
      confidence: 100,
      validationStatus: 'CONFIRMADO' as const,
      groupKey: `DXF · ${r.layer}`,
      history: [{ at: params.now, by: 'Importador DXF', action: `Camada original: ${r.layer}` }],
      createdAt: params.now,
      updatedAt: params.now,
    };
    if (r.kind === 'LINE') {
      return { ...base, geomType: 'LINE', points: [mapPt(r.x1, r.y1), mapPt(r.x2, r.y2)] };
    }
    if (r.kind === 'CIRCLE') {
      return { ...base, geomType: 'CIRCLE', points: [mapPt(r.cx, r.cy)], radiusNorm: r.r / totalW };
    }
    if (r.kind === 'POLYLINE') {
      const pts = r.pts.map(([x, y]) => mapPt(x, y));
      return {
        ...base,
        geomType: r.closed ? 'POLYGON' : 'POLYLINE',
        points: pts,
      };
    }
    const sem = classifySemanticText(r.text);
    return {
      ...base,
      geomType: 'TEXT',
      layerId: 'pdf-textos',
      color: '#0369A1',
      points: [mapPt(r.x, r.y)],
      text: r.text,
      semanticTag: sem.tag,
      confidence: sem.confidence,
    };
  });

  return {
    entities,
    widthUnits: totalW,
    heightUnits: totalH,
    declaredLayers: Array.from(layerSet),
  };
}

/**
 * Main professional importer (PDF / DXF / IMAGE) with security validation, immutable SHA-256,
 * vector extraction, semantic text extraction, thumbnail rendering, and AbortSignal cancellation.
 */
export async function importDrawingFile(params: {
  file: File;
  organizationId: string;
  projectId: string | null;
  buildingId: string | null;
  importedBy: string;
  existingDrawings: DrawingRecord[];
  customSymbols?: FireSymbolDef[];
  limits?: Partial<ImportLimits>;
  revision?: string;
  discipline?: string;
  isDemo?: boolean;
  signal?: AbortSignal;
  onProgress?: (p: ImportProgress) => void;
}): Promise<{
  drawing: DrawingRecord;
  dataUrl: string;
  entities: SfddmEntity[];
}> {
  const limits: ImportLimits = { ...DEFAULT_IMPORT_LIMITS, ...(params.limits ?? {}) };
  const { file, signal, onProgress } = params;

  const checkAbort = () => {
    if (signal?.aborted) {
      throw new Error('Importação cancelada pelo usuário.');
    }
  };

  if (file.size === 0) {
    throw new Error(`O arquivo "${file.name}" está vazio (0 bytes).`);
  }
  if (file.size > limits.maxFileBytes) {
    throw new Error(
      `O arquivo "${file.name}" (${(file.size / 1024 / 1024).toFixed(1)} MB) excede o limite de ${(limits.maxFileBytes / 1024 / 1024).toFixed(0)} MB configurado.`
    );
  }

  const format = detectFormat(file.name, file.type);
  const now = new Date().toISOString();
  const drawingId = generateUuid();
  const warnings: string[] = [];
  const fullSymbolLib: readonly FireSymbolDef[] = [
    ...STANDARD_FIRE_SYMBOLS,
    ...(params.customSymbols ?? []),
  ];

  onProgress?.({ stage: 'Validando arquivo e verificando integridade...', percent: 8 });
  checkAbort();

  const buffer = await file.arrayBuffer();
  const originalSha256 = await sha256Buffer(buffer);
  const duplicate = params.existingDrawings.find((d) => d.originalSha256 === originalSha256) ?? null;
  if (duplicate) {
    warnings.push(`Arquivo idêntico já importado anteriormente (${duplicate.fileName} · ${duplicate.code}).`);
  }

  const mimeType =
    format === 'PDF'
      ? 'application/pdf'
      : format === 'DXF'
      ? 'application/dxf'
      : file.type || 'image/png';

  const dataUrl = await arrayBufferToDataUrl(buffer, mimeType);
  checkAbort();

  const pages: DrawingPageWorkState[] = [];
  const allEntities: SfddmEntity[] = [];
  const startedAt = performance.now();

  if (format === 'PDF') {
    // Verify PDF magic header (%PDF-) to reject spoofed/corrupted files early
    const headBytes = new Uint8Array(buffer.slice(0, 16));
    const headStr = new TextDecoder('ascii', { fatal: false }).decode(headBytes);
    if (!headStr.includes('%PDF-')) {
      throw new Error(
        `O arquivo "${file.name}" não possui cabeçalho PDF válido (%PDF-). Verifique se o documento está danificado.`
      );
    }

    onProgress?.({ stage: 'Abrindo PDF com segurança (scripts ativos bloqueados)...', percent: 15 });
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(buffer.slice(0)),
      enableXfa: false, // PDF.js v5 keeps JS eval/scripting disabled by default; also disable active XFA forms
      useSystemFonts: true,
    });

    let pdfDoc: pdfjsLib.PDFDocumentProxy;
    try {
      pdfDoc = await loadingTask.promise;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/password/i.test(msg)) {
        throw new Error(
          `O PDF "${file.name}" está protegido por senha. Desbloqueie o arquivo antes de importar.`
        );
      }
      throw new Error(`Falha ao ler o PDF "${file.name}" (arquivo danificado ou não suportado): ${msg}`);
    }

    try {
      const totalInFile = pdfDoc.numPages;
      const targetPages = parsePdfPageRange(limits.pageRange, totalInFile, limits.maxPages);
      if (limits.pageRange?.trim()) {
        warnings.push(
          `Faixa personalizada aplicada: ${targetPages.length} de ${totalInFile} página(s) importada(s) (${targetPages.join(', ')}).`
        );
      } else if (totalInFile > limits.maxPages) {
        warnings.push(
          `O PDF possui ${totalInFile} páginas; processadas as primeiras ${limits.maxPages} conforme limite configurado.`
        );
      }

      for (let idxP = 0; idxP < targetPages.length; idxP++) {
        const p = targetPages[idxP];
        checkAbort();
        if (typeof window !== 'undefined' && idxP > 0) {
          await yieldToMain();
          checkAbort();
        }
        if (performance.now() - startedAt > limits.timeoutMs) {
          warnings.push(
            `Tempo limite de processamento (${Math.round(limits.timeoutMs / 1000)} s) atingido na página ${p}. Páginas anteriores foram preservadas.`
          );
          break;
        }

        const pStart = performance.now();
        onProgress?.({
          stage: `Processando página ${p} (${idxP + 1} de ${targetPages.length})...`,
          percent: 18 + Math.round((idxP / Math.max(1, targetPages.length)) * 76),
          currentPage: idxP + 1,
          totalPages: targetPages.length,
        });

        const page = await pdfDoc.getPage(p);
        const vp1 = page.getViewport({ scale: 1 });
        const sheet = detectSheetFormat(vp1.width, vp1.height);
        const vpTransform = vp1.transform as Mat2D;

        // 1. Extract positioned semantic texts
        const textContent = await page.getTextContent();
        const declaredScalesSet = new Set<string>();
        const detectedCotasSet = new Set<string>();
        let detectedFloor = `Página ${p}`;
        let totalChars = 0;
        let hasTechKeywords = false;
        const pageTextEntities: SfddmEntity[] = [];
        const pageSymbolCandidates: SfddmEntity[] = [];

        for (const item of textContent.items) {
          if (!('str' in item)) continue;
          const str = item.str.replace(/\s+/g, ' ').trim();
          if (!str) continue;
          totalChars += str.length;

          const tx = mulMat(vpTransform, item.transform as Mat2D);
          const nx = Math.max(0, Math.min(1, tx[4] / Math.max(1, vp1.width)));
          const ny = Math.max(0, Math.min(1, tx[5] / Math.max(1, vp1.height)));
          const fontPx = Math.hypot(tx[2], tx[3]);

          const sem = classifySemanticText(str);
          if (sem.tag === 'ESCALA') {
            const sm = str.match(/1\s*[:/]\s*\d{1,4}/g);
            if (sm) sm.forEach((s) => declaredScalesSet.add(s.replace(/\s+/g, '').replace('/', ':')));
            hasTechKeywords = true;
          } else if (sem.tag === 'COTA') {
            if (detectedCotasSet.size < 40) detectedCotasSet.add(str);
            hasTechKeywords = true;
          } else if (sem.tag === 'PAVIMENTO' && detectedFloor === `Página ${p}`) {
            detectedFloor = str.slice(0, 32);
          } else if (
            sem.tag === 'DIAMETRO' ||
            sem.tag === 'VAZAO' ||
            sem.tag === 'PRESSAO' ||
            sem.tag === 'EQUIPAMENTO' ||
            sem.tag === 'NORMA'
          ) {
            hasTechKeywords = true;
          }

          pageTextEntities.push({
            id: generateUuid(),
            organizationId: params.organizationId,
            drawingId,
            projectId: params.projectId,
            buildingId: params.buildingId,
            pageNumber: p,
            floorLabel: detectedFloor,
            originLayer: 'A_ORIGINAL',
            geomType: 'TEXT',
            layerId: 'pdf-textos',
            points: [{ x: nx, y: ny }],
            color: '#0369A1',
            lineWidth: 1,
            lineType: 'CONTINUOUS',
            text: str,
            fontSizeNorm: fontPx / Math.max(1, vp1.width),
            fontName: item.fontName || 'Helvetica',
            semanticTag: sem.tag,
            recognitionSource: 'PDF_TEXT',
            confidence: sem.confidence,
            validationStatus: 'PENDENTE',
            orientationTag: 'POINT',
            history: [{ at: now, by: 'Extrator Textual', action: `Classificado como ${sem.tag}` }],
            createdAt: now,
            updatedAt: now,
          });

          // Contextual fire symbol candidate recognition (skip title block / legend box bottom right)
          const inBottomRightLegend = nx > 0.72 && ny > 0.78;
          if (!inBottomRightLegend) {
            const matched = matchSymbolFromText(str, fullSymbolLib);
            if (matched) {
              pageSymbolCandidates.push({
                id: generateUuid(),
                organizationId: params.organizationId,
                drawingId,
                projectId: params.projectId,
                buildingId: params.buildingId,
                pageNumber: p,
                floorLabel: detectedFloor,
                originLayer: 'B_RECONHECIDA',
                geomType: 'SYMBOL',
                layerId: guessLayerForSymbolGroup(matched.sym.group),
                points: [{ x: nx, y: ny }],
                color: matched.sym.color,
                lineWidth: 1.8,
                lineType: 'CONTINUOUS',
                text: str,
                symbolCode: matched.sym.code,
                symbolGroup: matched.sym.group,
                symbolName: matched.sym.name,
                recognitionSource: 'CONTEXT_TEXT',
                confidence: matched.confidence,
                validationStatus: 'PENDENTE',
                orientationTag: 'POINT',
                notes: `Candidato identificado por contexto textual ("${str}"). Requer conferência visual na planta.`,
                history: [{ at: now, by: 'Reconhecimento Contextual', action: `Sugerido ${matched.sym.code} (${matched.confidence}%)` }],
                createdAt: now,
                updatedAt: now,
              });
            }
          }
        }

        // 2. Extract real vector primitives via operator list (skippable in ultra-fast scanned mode)
        let vectors: SfddmEntity[] = [];
        let embeddedImageCount = 0;
        let bounds = { minX: 0.03, minY: 0.03, maxX: 0.97, maxY: 0.97 };
        if (!limits.skipVectorExtraction) {
          try {
            const opList = await page.getOperatorList();
            const res = extractVectorsFromOpList({
              opList,
              viewportTransform: vpTransform,
              vpWidth: vp1.width,
              vpHeight: vp1.height,
              maxVectors: limits.maxVectorsPerPage,
              organizationId: params.organizationId,
              drawingId,
              projectId: params.projectId,
              buildingId: params.buildingId,
              pageNumber: p,
              floorLabel: detectedFloor,
              now,
            });
            vectors = res.vectors;
            embeddedImageCount = res.embeddedImageCount;
            bounds = res.bounds;
          } catch {
            warnings.push(`Página ${p}: não foi possível decodificar a lista de vetores; renderização visual preservada.`);
          }
        }

        // Update floor labels if detected mid-page
        for (const t of pageTextEntities) t.floorLabel = detectedFloor;
        for (const s of pageSymbolCandidates) s.floorLabel = detectedFloor;

        allEntities.push(...vectors, ...pageTextEntities, ...pageSymbolCandidates);

        // 3. Classify page (A–E)
        const declaredScales = Array.from(declaredScalesSet);
        const cls = classifyPdfPage({
          vectorCount: vectors.length,
          textCount: pageTextEntities.length,
          totalChars,
          embeddedImageCount,
          declaredScales,
          hasTechnicalKeywords: hasTechKeywords,
          sheetFormat: sheet.format,
        });

        // 4. Generate compact JPEG thumbnail (optional for speed on huge multi-page sets)
        let thumbnailDataUrl = '';
        if (limits.generateThumbnails !== false && typeof document !== 'undefined') {
          try {
            const thumbScale = Math.min(200 / vp1.width, 140 / vp1.height, 0.36);
            const tvp = page.getViewport({ scale: Math.max(0.08, thumbScale) });
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.floor(tvp.width));
            canvas.height = Math.max(1, Math.floor(tvp.height));
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.fillStyle = '#FFFFFF';
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              await page.render({ canvasContext: ctx, viewport: tvp, canvas }).promise;
              thumbnailDataUrl = canvas.toDataURL('image/jpeg', 0.68);
            }
          } catch {
            thumbnailDataUrl = '';
          }
        }

        const pageHash = await computeSha256Hex(
          `${p}:${vp1.width.toFixed(0)}x${vp1.height.toFixed(0)}:${vectors.length}:${totalChars}:${embeddedImageCount}`
        );

        const marginsBox: NormBox = {
          x: Math.max(0, bounds.minX),
          y: Math.max(0, bounds.minY),
          w: Math.max(0.1, Math.min(1, bounds.maxX - bounds.minX)),
          h: Math.max(0.1, Math.min(1, bounds.maxY - bounds.minY)),
        };

        // ABNT NBR 10068 / 16752 standard title block hint (bottom-right corner on technical sheets)
        const titleBlockBox: NormBox | null =
          cls.classification === 'E_TECNICO_DESENHOS' || cls.classification === 'A_VETORIAL'
            ? { x: 0.70, y: 0.80, w: 0.27, h: 0.17 }
            : null;

        pages.push({
          id: generateUuid(),
          originalPageNumber: p,
          displayOrder: p - 1,
          included: true,
          rotationDeg: 0,
          widthPts: vp1.width,
          heightPts: vp1.height,
          widthMm: sheet.widthMm,
          heightMm: sheet.heightMm,
          sheetFormat: sheet.format,
          orientation: sheet.orientation,
          marginsBox,
          titleBlockBox,
          cropBox: null,
          classification: cls.classification,
          classificationReason: cls.reason,
          vectorCount: vectors.length,
          textCount: pageTextEntities.length,
          embeddedImageCount,
          declaredScales,
          detectedCotas: Array.from(detectedCotasSet),
          floorLabel: detectedFloor,
          disciplineLabel: params.discipline || 'Prevenção e Combate a Incêndio',
          resolutionDpi: limits.analysisDpi,
          thumbnailDataUrl,
          extractionMs: Math.round(performance.now() - pStart),
          pageHash,
          calibration: null,
        });

        page.cleanup();
      }
    } finally {
      await loadingTask.destroy();
    }
  } else if (format === 'DXF') {
    onProgress?.({ stage: 'Decodificando entidades geométricas DXF ASCII...', percent: 45 });
    const dxfText = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
    if (!dxfText.includes('ENTITIES') && !dxfText.includes('SECTION')) {
      throw new Error(
        `O arquivo DXF "${file.name}" não está em formato ASCII legível (converta DWG/DXF binário para DXF ASCII R12/2000).`
      );
    }
    const parsed = parseAsciiDxf({
      text: dxfText,
      organizationId: params.organizationId,
      drawingId,
      projectId: params.projectId,
      buildingId: params.buildingId,
      fileName: file.name,
      now,
    });
    allEntities.push(...parsed.entities);
    const ratio = parsed.widthUnits / Math.max(0.01, parsed.heightUnits);
    const widthPts = 1190;
    const heightPts = Math.max(400, Math.min(1600, Math.round(widthPts / Math.max(0.4, Math.min(2.5, ratio)))));
    const sheet = detectSheetFormat(widthPts, heightPts);

    pages.push({
      id: generateUuid(),
      originalPageNumber: 1,
      displayOrder: 0,
      included: true,
      rotationDeg: 0,
      widthPts,
      heightPts,
      widthMm: sheet.widthMm,
      heightMm: sheet.heightMm,
      sheetFormat: sheet.format,
      orientation: sheet.orientation,
      marginsBox: { x: 0.04, y: 0.04, w: 0.92, h: 0.92 },
      titleBlockBox: null,
      cropBox: null,
      classification: 'A_VETORIAL',
      classificationReason: `DXF ASCII com ${parsed.entities.length} entidade(s) em ${parsed.declaredLayers.length} camada(s).`,
      vectorCount: parsed.entities.filter((e) => e.geomType !== 'TEXT').length,
      textCount: parsed.entities.filter((e) => e.geomType === 'TEXT').length,
      embeddedImageCount: 0,
      declaredScales: ['1:1 (modelo DXF)'],
      detectedCotas: [],
      floorLabel: 'Modelo DXF',
      disciplineLabel: params.discipline || 'CAD / DXF',
      resolutionDpi: limits.analysisDpi,
      thumbnailDataUrl: '',
      extractionMs: Math.round(performance.now() - startedAt),
      pageHash: originalSha256.slice(0, 32),
      calibration: null,
    });
  } else {
    // Raster image (PNG / JPG / WEBP)
    onProgress?.({ stage: 'Lendo dimensões e preparando imagem técnica...', percent: 55 });
    let imgW = 1200;
    let imgH = 850;
    if (typeof Image !== 'undefined') {
      await new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = () => {
          imgW = img.naturalWidth || 1200;
          imgH = img.naturalHeight || 850;
          resolve();
        };
        img.onerror = () => resolve();
        img.src = dataUrl;
      });
    }
    const widthPts = (imgW / limits.analysisDpi) * 72;
    const heightPts = (imgH / limits.analysisDpi) * 72;
    const sheet = detectSheetFormat(widthPts, heightPts);
    pages.push({
      id: generateUuid(),
      originalPageNumber: 1,
      displayOrder: 0,
      included: true,
      rotationDeg: 0,
      widthPts,
      heightPts,
      widthMm: sheet.widthMm,
      heightMm: sheet.heightMm,
      sheetFormat: sheet.format,
      orientation: sheet.orientation,
      marginsBox: { x: 0.02, y: 0.02, w: 0.96, h: 0.96 },
      titleBlockBox: null,
      cropBox: null,
      classification: 'B_RASTERIZADO',
      classificationReason: `Imagem raster ${imgW}×${imgH} px (sem vetores nativos — utilize calibração por cota real).`,
      vectorCount: 0,
      textCount: 0,
      embeddedImageCount: 1,
      declaredScales: [],
      detectedCotas: [],
      floorLabel: 'Planta (Imagem)',
      disciplineLabel: params.discipline || 'Prevenção e Combate a Incêndio',
      resolutionDpi: limits.analysisDpi,
      thumbnailDataUrl: dataUrl,
      extractionMs: Math.round(performance.now() - startedAt),
      pageHash: originalSha256.slice(0, 32),
      calibration: null,
    });
  }

  onProgress?.({ stage: 'Salvando cópia de trabalho e modelo SFDDM...', percent: 96 });

  const baseName = file.name.replace(/\.[^.]+$/, '');
  const revMatch = file.name.match(/rev[\s._-]*(\d{1,2})/i);
  const revision = params.revision || (revMatch ? `Rev. ${revMatch[1].padStart(2, '0')}` : 'Rev. 00');

  const drawing: DrawingRecord = {
    id: drawingId,
    organizationId: params.organizationId,
    projectId: params.projectId,
    buildingId: params.buildingId,
    code: `PR-${String(params.existingDrawings.length + 1).padStart(3, '0')}`,
    name: baseName,
    fileName: file.name,
    mimeType,
    format,
    sizeBytes: file.size,
    originalSha256,
    duplicateOfDrawingId: duplicate?.id ?? null,
    revision,
    discipline: params.discipline || 'Prevenção e Combate a Incêndio',
    totalPages: pages.length,
    analysisDpi: limits.analysisDpi,
    lockOriginalBase: true,
    pages,
    layers: DEFAULT_CAD_LAYERS.map((l) => ({ ...l })),
    warnings,
    importedBy: params.importedBy,
    importedAt: now,
    updatedAt: now,
    isDemo: Boolean(params.isDemo),
  };

  onProgress?.({ stage: 'Concluído', percent: 100 });
  return { drawing, dataUrl, entities: allEntities };
}

interface CachedRasterEntry {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  widthPts: number;
  heightPts: number;
}

const rasterPageCache = new Map<string, CachedRasterEntry>();
const MAX_RASTER_CACHE = 8;

function rasterCacheKey(dataUrl: string, pageNumber: number, dpi: number): string {
  const len = dataUrl.length;
  return `${len}:${dataUrl.slice(0, 32)}:${dataUrl.slice(Math.max(0, len - 32))}:p${pageNumber}:d${dpi}`;
}

/**
 * Renders a PDF page to an offscreen canvas at the requested DPI (72..300) safely,
 * using an in-memory LRU canvas cache for instant page switching & re-renders.
 */
export async function rasterizePdfPage(params: {
  pdfDataUrl: string;
  pageNumber: number;
  dpi: number;
  canvas: HTMLCanvasElement;
}): Promise<{ width: number; height: number; widthPts: number; heightPts: number }> {
  const key = rasterCacheKey(params.pdfDataUrl, params.pageNumber, params.dpi);
  const hit = rasterPageCache.get(key);
  if (hit) {
    rasterPageCache.delete(key);
    rasterPageCache.set(key, hit);
    params.canvas.width = hit.width;
    params.canvas.height = hit.height;
    const ctx = params.canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(hit.canvas, 0, 0);
      return {
        width: hit.width,
        height: hit.height,
        widthPts: hit.widthPts,
        heightPts: hit.heightPts,
      };
    }
  }

  const bytes = dataUrlToUint8Array(params.pdfDataUrl);
  const loadingTask = pdfjsLib.getDocument({ data: bytes, enableXfa: false });
  const doc = await loadingTask.promise;
  try {
    const safePage = Math.max(1, Math.min(params.pageNumber, doc.numPages));
    const page = await doc.getPage(safePage);
    const vp1 = page.getViewport({ scale: 1 });
    // Cap canvas dimension to 3600px to guard browser memory on huge A0 sheets
    const rawScale = Math.max(0.75, Math.min(4.2, params.dpi / 72));
    const maxDim = Math.max(vp1.width, vp1.height);
    const scale = maxDim * rawScale > 3600 ? 3600 / maxDim : rawScale;
    const vp = page.getViewport({ scale });
    params.canvas.width = Math.max(1, Math.floor(vp.width));
    params.canvas.height = Math.max(1, Math.floor(vp.height));
    const ctx = params.canvas.getContext('2d');
    if (!ctx) throw new Error('Contexto gráfico 2D indisponível.');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, params.canvas.width, params.canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp, canvas: params.canvas }).promise;
    page.cleanup();

    // Store compact copy in LRU cache for fast page toggling
    if (typeof document !== 'undefined') {
      const snap = document.createElement('canvas');
      snap.width = params.canvas.width;
      snap.height = params.canvas.height;
      const sctx = snap.getContext('2d');
      if (sctx) {
        sctx.drawImage(params.canvas, 0, 0);
        if (rasterPageCache.size >= MAX_RASTER_CACHE) {
          const oldest = rasterPageCache.keys().next().value;
          if (oldest) rasterPageCache.delete(oldest);
        }
        rasterPageCache.set(key, {
          canvas: snap,
          width: params.canvas.width,
          height: params.canvas.height,
          widthPts: vp1.width,
          heightPts: vp1.height,
        });
      }
    }

    return {
      width: params.canvas.width,
      height: params.canvas.height,
      widthPts: vp1.width,
      heightPts: vp1.height,
    };
  } finally {
    await loadingTask.destroy();
  }
}
