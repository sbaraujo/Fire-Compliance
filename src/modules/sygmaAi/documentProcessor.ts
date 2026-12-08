/**
 * Multi-format Document Ingestion & PDF Rendering Engine (Offline-First).
 *
 * Supports: PDF (vector + raster via pdfjs-dist), DOCX (mammoth), XLSX (JSZip + DOMParser),
 * CSV, TXT, JPG, JPEG, PNG, WEBP, TIFF.
 * Performs SHA-256 duplicate detection, vector/scanned heuristic detection, nominal scale detection,
 * and automatic discipline / floor / revision classification.
 */

import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import { computeSha256Hex, generateUuid } from '../../core/crypto';
import { assessResolutionQuality, detectNominalScalesInText } from './geometry';
import type {
  DocumentFormat,
  DocumentKind,
  PageTextMeta,
  ProjectDiscipline,
  ProjectDocument,
} from './types';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export const MAX_DOCUMENT_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB per file in local IndexedDB

export const ACCEPTED_EXTENSIONS = [
  '.pdf',
  '.docx',
  '.xlsx',
  '.csv',
  '.txt',
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.tif',
  '.tiff',
];

export function arrayBufferToDataUrl(buffer: ArrayBuffer, mimeType: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const blob = new Blob([buffer], { type: mimeType });
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Falha ao codificar arquivo para armazenamento local.'));
    reader.readAsDataURL(blob);
  });
}

const decodedDataUrlCache = new Map<string, Uint8Array>();
const MAX_DECODED_CACHE = 4;

function dataUrlFingerprint(dataUrl: string): string {
  const len = dataUrl.length;
  return `${len}:${dataUrl.slice(0, 48)}:${dataUrl.slice(Math.max(0, len - 48))}`;
}

export function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const key = dataUrlFingerprint(dataUrl);
  const cached = decodedDataUrlCache.get(key);
  if (cached) {
    // Move to most-recently-used position and return a fresh copy (PDF.js may detach transferred buffers)
    decodedDataUrlCache.delete(key);
    decodedDataUrlCache.set(key, cached);
    return cached.slice();
  }
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const binStr = atob(base64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  if (bytes.byteLength <= 40 * 1024 * 1024) {
    if (decodedDataUrlCache.size >= MAX_DECODED_CACHE) {
      const oldest = decodedDataUrlCache.keys().next().value;
      if (oldest) decodedDataUrlCache.delete(oldest);
    }
    decodedDataUrlCache.set(key, bytes);
  }
  return bytes.slice();
}

async function computeBufferSha256(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback using text length signature
  const view = new Uint8Array(buffer);
  let sample = `${view.byteLength}:`;
  for (let i = 0; i < Math.min(view.length, 4096); i += 16) sample += view[i].toString(16);
  return computeSha256Hex(sample);
}

function detectFormat(fileName: string, mimeType: string): DocumentFormat {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf') || mimeType === 'application/pdf') return 'PDF';
  if (lower.endsWith('.docx') || mimeType.includes('wordprocessingml')) return 'DOCX';
  if (lower.endsWith('.xlsx') || mimeType.includes('spreadsheetml')) return 'XLSX';
  if (lower.endsWith('.csv') || mimeType === 'text/csv') return 'CSV';
  if (lower.endsWith('.tif') || lower.endsWith('.tiff') || mimeType.includes('tiff')) return 'TIFF';
  if (/\.(png|jpe?g|webp)$/i.test(lower) || mimeType.startsWith('image/')) return 'IMAGE';
  return 'TXT';
}

export function autoClassifyDocument(
  fileName: string,
  textSample: string,
  format: DocumentFormat
): {
  discipline: ProjectDiscipline;
  docKind: DocumentKind;
  floorLabel: string;
  revision: string;
  note: string;
} {
  const combined = `${fileName} ${textSample.slice(0, 1500)}`.toLowerCase();

  // Revision detection
  let revision = 'Rev. 00';
  const revMatch = fileName.match(/\b(?:rev|r)[._\-\s]?(\d{1,2})\b/i) ?? textSample.match(/\brevis[ãa]o\s*[:=\-]?\s*(\d{1,2})\b/i);
  if (revMatch?.[1]) {
    revision = `Rev. ${revMatch[1].padStart(2, '0')}`;
  }

  // Floor detection
  let floorLabel = 'Geral';
  if (/subsolo\s*(\d)?|ss\s*(\d)?/i.test(combined)) {
    const m = combined.match(/subsolo\s*(\d)|ss\s*(\d)/i);
    floorLabel = m ? `Subsolo ${m[1] || m[2]}` : 'Subsolo';
  } else if (/t[ée]rreo|pav\.?\s*0\b/i.test(combined)) {
    floorLabel = 'Térreo';
  } else if (/mezanino/i.test(combined)) {
    floorLabel = 'Mezanino';
  } else if (/cobertura|[áa]tico|barrilete/i.test(combined)) {
    floorLabel = 'Cobertura';
  } else if (/(\d{1,2})[º°o]?\s*(?:pav(?:imento)?|andar)/i.test(combined)) {
    const m = combined.match(/(\d{1,2})[º°o]?\s*(?:pav(?:imento)?|andar)/i);
    if (m?.[1]) floorLabel = `${m[1]}º Pavimento`;
  } else if (/pav(?:imento)?\s*tipo/i.test(combined)) {
    floorLabel = 'Pavimento Tipo';
  }

  // Discipline & Kind detection
  let discipline: ProjectDiscipline = 'PREVENCAO_GERAL';
  let docKind: DocumentKind = 'PLANTA';

  if (format === 'XLSX' || format === 'CSV' || /quantitativ|planilha|lista\s*de\s*materiais|bom\b/i.test(combined)) {
    discipline = 'PLANILHA_QUANTITATIVA';
    docKind = 'PLANILHA';
  } else if (/mem[óo]ria(?:l)?\s*de\s*c[áa]lculo|c[áa]lculo\s*hidr[áa]ulico/i.test(combined)) {
    discipline = 'MEMORIAL_CALCULO';
    docKind = 'CALCULO';
  } else if (format === 'DOCX' || format === 'TXT' || /memorial\s*descritiv/i.test(combined)) {
    discipline = 'MEMORIAL_DESCRITIVO';
    docKind = 'MEMORIAL';
  } else if (/especifica[çc][ãa]o\s*t[ée]cnica|datasheet/i.test(combined)) {
    discipline = 'ESPECIFICACAO_TECNICA';
    docKind = 'ESPECIFICACAO';
  } else if (/parecer|relat[óo]rio|laudo/i.test(combined)) {
    discipline = 'RELATORIO_PARECER';
    docKind = 'PARECER';
  } else if (/\bnbr\b|instru[çc][ãa]o\s*t[ée]cnica|decreto|norma\s*t[ée]cnica/i.test(fileName.toLowerCase())) {
    discipline = 'NORMATIVO_USUARIO';
    docKind = 'NORMA';
  } else if (/implanta[çc][ãa]o|situa[çc][ãa]o/i.test(combined)) {
    discipline = 'IMPLANTACAO_SITUACAO';
  } else if (/corte|fachada/i.test(combined)) {
    discipline = 'CORTES_FACHADAS';
  } else if (/sprinkler|chuveiro\s*autom/i.test(combined)) {
    discipline = 'SPRINKLERS';
  } else if (/hidrante|mangotinho/i.test(combined)) {
    discipline = 'HIDRANTES';
  } else if (/detec[çc][ãa]o|sdai|alarme/i.test(combined)) {
    discipline = 'DETECCAO_ALARME';
  } else if (/ilumina[çc][ãa]o\s*de\s*emerg/i.test(combined)) {
    discipline = 'ILUMINACAO_EMERGENCIA';
  } else if (/sinaliza[çc][ãa]o/i.test(combined)) {
    discipline = 'SINALIZACAO_EMERGENCIA';
  } else if (/pressuriza[çc][ãa]o/i.test(combined)) {
    discipline = 'PRESSURIZACAO';
  } else if (/controle\s*de\s*fuma[çc]a|extra[çc][ãa]o/i.test(combined)) {
    discipline = 'CONTROLE_FUMACA';
  } else if (/compartimenta[çc][ãa]o|trrf|corta[-\s]?fogo/i.test(combined)) {
    discipline = 'COMPARTIMENTACAO';
  } else if (/\bglp\b|central\s*de\s*g[áa]s/i.test(combined)) {
    discipline = 'GAS_GLP';
  } else if (/el[ée]tric|subesta[çc][ãa]o|gerador/i.test(combined)) {
    discipline = 'ELETRICO_SEGURANCA';
  } else if (/extintor/i.test(combined)) {
    discipline = 'EXTINTORES';
  } else if (/arquitet[ôo]nic|\barq\b/i.test(fileName.toLowerCase())) {
    discipline = 'ARQUITETURA';
  } else if (/sa[íi]da|rota\s*de\s*fuga/i.test(combined)) {
    discipline = 'SAIDAS_EMERGENCIA';
  }

  return {
    discipline,
    docKind,
    floorLabel,
    revision,
    note: `Classificado automaticamente: ${discipline} · ${floorLabel} · ${revision} (editável pelo projetista).`,
  };
}

function parseCsvRows(text: string, maxRows = 120): string[][] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0).slice(0, maxRows);
  if (lines.length === 0) return [];
  const sep = (lines[0].match(/;/g)?.length ?? 0) >= (lines[0].match(/,/g)?.length ?? 0) ? ';' : ',';
  return lines.map((line) => {
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === sep && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  });
}

/**
 * Safe client-side `.xlsx` text & table parser using JSZip + browser DOMParser (no prototype pollution).
 */
async function extractXlsxContent(buffer: ArrayBuffer): Promise<{ text: string; preview: string[][] }> {
  const zip = await JSZip.loadAsync(buffer);
  const parser = new DOMParser();

  // Load shared strings if present
  const sharedStrings: string[] = [];
  const sharedEntry = zip.file('xl/sharedStrings.xml');
  if (sharedEntry) {
    const xml = await sharedEntry.async('string');
    const doc = parser.parseFromString(xml, 'application/xml');
    const siNodes = Array.from(doc.getElementsByTagName('si'));
    for (const si of siNodes) {
      const tNodes = Array.from(si.getElementsByTagName('t'));
      sharedStrings.push(tNodes.map((n) => n.textContent ?? '').join(''));
    }
  }

  const sheetFiles = Object.keys(zip.files)
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
    .sort();

  const textParts: string[] = [];
  const preview: string[][] = [];

  for (const sheetPath of sheetFiles.slice(0, 6)) {
    const xml = await zip.file(sheetPath)?.async('string');
    if (!xml) continue;
    const doc = parser.parseFromString(xml, 'application/xml');
    const rows = Array.from(doc.getElementsByTagName('row')).slice(0, 200);
    textParts.push(`=== Planilha: ${sheetPath.split('/').pop()} ===`);
    for (const row of rows) {
      const vals: string[] = [];
      const cells = Array.from(row.getElementsByTagName('c'));
      for (const c of cells) {
        const typeAttr = c.getAttribute('t');
        const vNode = c.getElementsByTagName('v')[0];
        const isNode = c.getElementsByTagName('is')[0];
        let val = '';
        if (typeAttr === 's' && vNode?.textContent) {
          const idx = Number(vNode.textContent);
          val = sharedStrings[idx] ?? '';
        } else if (typeAttr === 'inlineStr' && isNode) {
          val = isNode.textContent ?? '';
        } else if (vNode?.textContent) {
          val = vNode.textContent;
        }
        vals.push(val.trim());
      }
      if (vals.some(Boolean)) {
        textParts.push(vals.join(' | '));
        if (preview.length < 40) {
          preview.push(vals.slice(0, 12));
        }
      }
    }
  }

  return { text: textParts.join('\n'), preview };
}

function measureImageDimensions(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 1000, height: img.naturalHeight || 700 });
    img.onerror = () => resolve({ width: 1000, height: 700 });
    img.src = dataUrl;
  });
}

export interface ProcessProgress {
  stage: string;
  percent: number;
}

export async function processUploadedFile(params: {
  file: File;
  organizationId: string;
  projectId: string;
  uploadedBy: string;
  existingDocs: ProjectDocument[];
  overrideDiscipline?: ProjectDiscipline;
  overrideFloor?: string;
  overrideRevision?: string;
  isDemo?: boolean;
  onProgress?: (p: ProcessProgress) => void;
}): Promise<{ document: ProjectDocument; dataUrl: string }> {
  const { file, existingDocs, onProgress } = params;
  if (file.size > MAX_DOCUMENT_SIZE_BYTES) {
    throw new Error(
      `Arquivo "${file.name}" excede o limite de ${(MAX_DOCUMENT_SIZE_BYTES / (1024 * 1024)).toFixed(0)} MB para armazenamento offline local.`
    );
  }

  onProgress?.({ stage: 'Lendo arquivo e calculando hash SHA-256...', percent: 15 });
  const buffer = await file.arrayBuffer();
  const sha256 = await computeBufferSha256(buffer);
  const duplicate = existingDocs.find((d) => d.sha256 === sha256) ?? null;

  const format = detectFormat(file.name, file.type);
  const mimeType =
    file.type ||
    (format === 'PDF'
      ? 'application/pdf'
      : format === 'DOCX'
      ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      : format === 'XLSX'
      ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      : format === 'CSV'
      ? 'text/csv'
      : format === 'IMAGE'
      ? 'image/png'
      : format === 'TIFF'
      ? 'image/tiff'
      : 'text/plain');

  const dataUrl = await arrayBufferToDataUrl(buffer, mimeType);

  let extractedText = '';
  let extractedTablesPreview: string[][] = [];
  let pageCount = 1;
  let isVectorPdf = false;
  let isScannedLikely = false;
  const pagesMeta: PageTextMeta[] = [];
  const allScales = new Set<string>();

  if (format === 'PDF') {
    onProgress?.({ stage: 'Analisando estrutura vetorial e texto do PDF...', percent: 35 });
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer.slice(0)) });
    const pdfDoc = await loadingTask.promise;
    pageCount = pdfDoc.numPages;

    const maxPagesToParse = Math.min(pageCount, 40);
    const pageTexts: string[] = [];
    let vectorPageHits = 0;
    let scannedPageHits = 0;

    for (let p = 1; p <= maxPagesToParse; p++) {
      onProgress?.({
        stage: `Extraindo página ${p} de ${pageCount}...`,
        percent: 35 + Math.round((p / maxPagesToParse) * 55),
      });
      const page = await pdfDoc.getPage(p);
      const viewport = page.getViewport({ scale: 1 });
      const textContent = await page.getTextContent();
      const pageText = textContent.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();

      let vectorOpsCount = 0;
      try {
        const opList = await page.getOperatorList();
        const strokeOrPath = new Set<number>([
          pdfjsLib.OPS.constructPath,
          pdfjsLib.OPS.stroke,
          pdfjsLib.OPS.fill,
          pdfjsLib.OPS.eoFill,
          pdfjsLib.OPS.moveTo,
          pdfjsLib.OPS.lineTo,
          pdfjsLib.OPS.rectangle,
        ]);
        for (const fnId of opList.fnArray) {
          if (strokeOrPath.has(fnId)) vectorOpsCount++;
        }
      } catch {
        vectorOpsCount = 0;
      }

      const likelyScanned = pageText.length < 40 && vectorOpsCount < 25;
      const isVec = vectorOpsCount >= 20 || pageText.length >= 60;
      if (isVec) vectorPageHits++;
      if (likelyScanned) scannedPageHits++;

      const scales = detectNominalScalesInText(pageText);
      scales.forEach((s) => allScales.add(s));

      const pageHash = await computeSha256Hex(`${viewport.width.toFixed(0)}x${viewport.height.toFixed(0)}:${pageText.slice(0, 600)}:${vectorOpsCount}`);

      pagesMeta.push({
        pageNumber: p,
        widthPts: viewport.width,
        heightPts: viewport.height,
        charCount: pageText.length,
        isLikelyScanned: likelyScanned,
        vectorOpsCount,
        detectedNominalScales: scales,
        text: pageText.slice(0, 20000),
        ocrApplied: false,
        resolutionQuality: assessResolutionQuality(viewport.width * 2, viewport.height * 2, isVec),
        pageHash,
      });
      if (pageText) {
        pageTexts.push(`[Página ${p}]\n${pageText}`);
      }
      page.cleanup();
    }

    isVectorPdf = vectorPageHits > 0;
    isScannedLikely = scannedPageHits > 0 && scannedPageHits >= maxPagesToParse / 2;
    extractedText = pageTexts.join('\n\n').slice(0, 180000);
    await loadingTask.destroy();
  } else if (format === 'DOCX') {
    onProgress?.({ stage: 'Extraindo texto de documento DOCX...', percent: 55 });
    const result = await mammoth.extractRawText({ arrayBuffer: buffer.slice(0) });
    extractedText = (result.value ?? '').slice(0, 180000);
    detectNominalScalesInText(extractedText).forEach((s) => allScales.add(s));
    pagesMeta.push({
      pageNumber: 1,
      widthPts: 595,
      heightPts: 842,
      charCount: extractedText.length,
      isLikelyScanned: false,
      vectorOpsCount: 0,
      detectedNominalScales: Array.from(allScales),
      text: extractedText.slice(0, 20000),
      ocrApplied: false,
      resolutionQuality: 'ADEQUADA',
    });
  } else if (format === 'XLSX') {
    onProgress?.({ stage: 'Lendo planilhas e tabelas XLSX...', percent: 55 });
    const parsed = await extractXlsxContent(buffer.slice(0));
    extractedText = parsed.text.slice(0, 180000);
    extractedTablesPreview = parsed.preview;
    pagesMeta.push({
      pageNumber: 1,
      widthPts: 842,
      heightPts: 595,
      charCount: extractedText.length,
      isLikelyScanned: false,
      vectorOpsCount: 0,
      detectedNominalScales: [],
      text: extractedText.slice(0, 20000),
      ocrApplied: false,
      resolutionQuality: 'ADEQUADA',
    });
  } else if (format === 'CSV' || format === 'TXT') {
    onProgress?.({ stage: 'Lendo conteúdo textual / CSV...', percent: 60 });
    const decoder = new TextDecoder('utf-8', { fatal: false });
    extractedText = decoder.decode(buffer).slice(0, 180000);
    if (format === 'CSV') {
      extractedTablesPreview = parseCsvRows(extractedText, 40);
    }
    detectNominalScalesInText(extractedText).forEach((s) => allScales.add(s));
    pagesMeta.push({
      pageNumber: 1,
      widthPts: 595,
      heightPts: 842,
      charCount: extractedText.length,
      isLikelyScanned: false,
      vectorOpsCount: 0,
      detectedNominalScales: Array.from(allScales),
      text: extractedText.slice(0, 20000),
      ocrApplied: false,
      resolutionQuality: 'ADEQUADA',
    });
  } else if (format === 'IMAGE' || format === 'TIFF') {
    onProgress?.({ stage: 'Avaliando resolução da imagem...', percent: 65 });
    const dims = format === 'IMAGE' ? await measureImageDimensions(dataUrl) : { width: 1200, height: 900 };
    const quality = assessResolutionQuality(dims.width, dims.height, false);
    isScannedLikely = true;
    pagesMeta.push({
      pageNumber: 1,
      widthPts: dims.width,
      heightPts: dims.height,
      charCount: 0,
      isLikelyScanned: true,
      vectorOpsCount: 0,
      detectedNominalScales: [],
      text: '',
      ocrApplied: false,
      resolutionQuality: quality,
    });
  }

  onProgress?.({ stage: 'Classificando disciplina e finalizando...', percent: 95 });
  const auto = autoClassifyDocument(file.name, extractedText, format);

  const document: ProjectDocument = {
    id: generateUuid(),
    organizationId: params.organizationId,
    projectId: params.projectId,
    fileName: file.name,
    mimeType,
    format,
    sizeBytes: file.size,
    sha256,
    duplicateOfDocId: duplicate?.id ?? null,
    discipline: params.overrideDiscipline ?? auto.discipline,
    docKind: auto.docKind,
    floorLabel: params.overrideFloor?.trim() || auto.floorLabel,
    revision: params.overrideRevision?.trim() || auto.revision,
    pageCount,
    isVectorPdf,
    isScannedLikely,
    extractedText,
    extractedTablesPreview,
    pagesMeta,
    detectedScales: Array.from(allScales),
    autoClassificationNote: auto.note,
    uploadedBy: params.uploadedBy,
    uploadedAt: new Date().toISOString(),
    isDemo: Boolean(params.isDemo),
  };

  onProgress?.({ stage: 'Concluído', percent: 100 });
  return { document, dataUrl };
}

/**
 * Renders a PDF page (from dataUrl) onto an HTMLCanvasElement at the desired scale factor.
 */
export async function renderPdfPageToCanvas(
  pdfDataUrl: string,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  scale = 1.6
): Promise<{ width: number; height: number; widthPts: number; heightPts: number }> {
  const bytes = dataUrlToUint8Array(pdfDataUrl);
  const loadingTask = pdfjsLib.getDocument({ data: bytes });
  const doc = await loadingTask.promise;
  try {
    const safePage = Math.max(1, Math.min(pageNumber, doc.numPages));
    const page = await doc.getPage(safePage);
    const baseVp = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale });
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Contexto 2D indisponível.');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    page.cleanup();
    return {
      width: canvas.width,
      height: canvas.height,
      widthPts: baseVp.width,
      heightPts: baseVp.height,
    };
  } finally {
    await loadingTask.destroy();
  }
}

/**
 * Generates compact JPEG thumbnails for a PDF document (up to maxThumbs pages).
 */
export async function renderPdfThumbnails(
  pdfDataUrl: string,
  maxThumbs = 12
): Promise<Array<{ pageNumber: number; dataUrl: string }>> {
  const bytes = dataUrlToUint8Array(pdfDataUrl);
  const loadingTask = pdfjsLib.getDocument({ data: bytes });
  const doc = await loadingTask.promise;
  const results: Array<{ pageNumber: number; dataUrl: string }> = [];
  try {
    const count = Math.min(doc.numPages, maxThumbs);
    for (let p = 1; p <= count; p++) {
      const page = await doc.getPage(p);
      const baseVp = page.getViewport({ scale: 1 });
      const thumbScale = Math.min(180 / baseVp.width, 130 / baseVp.height, 0.45);
      const vp = page.getViewport({ scale: Math.max(0.1, thumbScale) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(vp.width));
      canvas.height = Math.max(1, Math.floor(vp.height));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
        results.push({ pageNumber: p, dataUrl: canvas.toDataURL('image/jpeg', 0.72) });
      }
      page.cleanup();
    }
  } finally {
    await loadingTask.destroy();
  }
  return results;
}

/**
 * Computes a real pixel-by-pixel diff between two canvases (Rev A vs Rev B) for the Revision Comparator.
 * Highlights removed pixels in red (#DC2626) and added pixels in cyan (#00B4D8).
 */
export function computeCanvasPixelDiff(
  canvasA: HTMLCanvasElement,
  canvasB: HTMLCanvasElement,
  outCanvas: HTMLCanvasElement
): { diffPercent: number; changedPixels: number; totalPixels: number } {
  const w = Math.min(Math.max(canvasA.width, canvasB.width), 1400);
  const h = Math.min(Math.max(canvasA.height, canvasB.height), 1000);
  outCanvas.width = w;
  outCanvas.height = h;

  const tmpA = document.createElement('canvas');
  const tmpB = document.createElement('canvas');
  tmpA.width = w;
  tmpA.height = h;
  tmpB.width = w;
  tmpB.height = h;
  const ctxA = tmpA.getContext('2d');
  const ctxB = tmpB.getContext('2d');
  const ctxOut = outCanvas.getContext('2d');
  if (!ctxA || !ctxB || !ctxOut) {
    return { diffPercent: 0, changedPixels: 0, totalPixels: w * h };
  }

  ctxA.fillStyle = '#FFFFFF';
  ctxA.fillRect(0, 0, w, h);
  ctxA.drawImage(canvasA, 0, 0, w, h);

  ctxB.fillStyle = '#FFFFFF';
  ctxB.fillRect(0, 0, w, h);
  ctxB.drawImage(canvasB, 0, 0, w, h);

  const imgA = ctxA.getImageData(0, 0, w, h).data;
  const imgB = ctxB.getImageData(0, 0, w, h).data;
  const outImg = ctxOut.createImageData(w, h);
  const dst = outImg.data;

  let changed = 0;
  const total = w * h;
  const threshold = 32;

  for (let i = 0; i < imgA.length; i += 4) {
    const lumaA = 0.299 * imgA[i] + 0.587 * imgA[i + 1] + 0.114 * imgA[i + 2];
    const lumaB = 0.299 * imgB[i] + 0.587 * imgB[i + 1] + 0.114 * imgB[i + 2];
    const delta = Math.abs(lumaA - lumaB);
    const colorDelta = Math.abs(imgA[i] - imgB[i]) + Math.abs(imgA[i + 1] - imgB[i + 1]) + Math.abs(imgA[i + 2] - imgB[i + 2]);

    if (delta > threshold || colorDelta > 85) {
      changed++;
      if (lumaB < lumaA) {
        // Added ink in Rev B -> bright cyan-blue
        dst[i] = 0;
        dst[i + 1] = 150;
        dst[i + 2] = 214;
        dst[i + 3] = 255;
      } else {
        // Removed ink from Rev A -> red
        dst[i] = 220;
        dst[i + 1] = 38;
        dst[i + 2] = 38;
        dst[i + 3] = 255;
      }
    } else {
      // Unchanged drawing ghosted in subtle neutral gray
      const gray = Math.min(255, Math.round(lumaB * 0.45 + 140));
      dst[i] = gray;
      dst[i + 1] = gray;
      dst[i + 2] = gray;
      dst[i + 3] = 255;
    }
  }

  ctxOut.putImageData(outImg, 0, 0);
  return {
    diffPercent: total > 0 ? (changed / total) * 100 : 0,
    changedPixels: changed,
    totalPixels: total,
  };
}
