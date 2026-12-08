/**
 * Real Multi-Page A4 / Landscape PDF Engine — SYGMA FIRE COMPLIANCE AI
 * Powered by jsPDF + jspdf-autotable for 100% reliable client-side binary PDF downloads
 * (works offline, on desktop/mobile, and inside sandboxed iframe previews where window.print() may be blocked).
 */

import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { BRAZIL_STATES, NORMATIVE_HIERARCHY_NOTE, OCCUPANCY_GROUPS } from '../config/brazilNorms';
import { BRAND_ASSETS, TECHNICAL_MEDIA } from '../config/media';
import {
  LICENSE_TIER_INFO,
  PERMISSION_MATRIX_ROWS,
  ROLE_METADATA,
  ROLE_PERMISSIONS,
} from '../domain/permissions';
import type {
  AuditLog,
  Building,
  BuildingAttachment,
  Client,
  LicenseTier,
  Organization,
  PublicUser,
  UserRole,
} from '../domain/types';
import {
  CONFIDENCE_DISCLAIMER,
  CONFIDENCE_TIERS,
  PAGE_CLASSIFICATION_META,
  STANDARD_FIRE_SYMBOLS,
  SYMBOL_GROUPS,
} from '../modules/drawingIntelligence/symbolLibrary';
import type { DrawingPageWorkState, DrawingRecord, PageClassification, SfddmEntity } from '../modules/drawingIntelligence/types';
import {
  CHECKLIST_STATUS_META,
  computeRiskMetrics,
  getMatrixCellLevel,
  PRIORITY_META,
  RISK_DISCLAIMER,
  RISK_LEVEL_META,
} from '../modules/riskAssessment/engine';
import type { BuildingRiskAssessment, RiskPdfOptions } from '../modules/riskAssessment/types';

type RGB = [number, number, number];

const NAVY: RGB = [16, 43, 70];
const DEEP: RGB = [10, 37, 64];
const BLUE: RGB = [22, 119, 168];
const CYAN: RGB = [0, 180, 216];
const SLATE: RGB = [71, 85, 105];
const MUTED: RGB = [104, 119, 134];
const BORDER: RGB = [203, 213, 225];
const SOFT: RGB = [243, 246, 249];
const WHITE: RGB = [255, 255, 255];

/**
 * Normalizes Unicode symbols unsupported by jsPDF's built-in Helvetica (WinAnsiEncoding)
 * while preserving all Portuguese accented letters (á, à, â, ã, é, ê, í, ó, ô, õ, ú, ç, º, ª, °, ², ±, ×, §).
 */
export function pdfSafeText(input: string | number | null | undefined): string {
  if (input === null || input === undefined) return '';
  return String(input)
    .replace(/\u2192/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/\u2264/g, '<=')
    .replace(/\u2265/g, '>=')
    .replace(/\u2260/g, '!=')
    .replace(/\u2713|\u2714/g, 'SIM')
    .replace(/\u2715|\u2717/g, 'NAO')
    .replace(/\u2014/g, '-')
    .replace(/\u2013/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '-')
    .replace(/\u201C|\u201D/g, '"')
    .replace(/\u2018|\u2019/g, "'")
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '');
}

interface LoadedImage {
  dataUrl: string;
  format: 'JPEG' | 'PNG';
  width: number;
  height: number;
}

const imageCache = new Map<string, Promise<LoadedImage | null>>();

function loadImageForPdf(src: string, format: 'JPEG' | 'PNG' = 'JPEG', maxDim = 900): Promise<LoadedImage | null> {
  const key = `${src}|${format}|${maxDim}`;
  const cached = imageCache.get(key);
  if (cached) return cached;

  const p = new Promise<LoadedImage | null>((resolve) => {
    if (typeof document === 'undefined' || !src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 6000);
    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const natW = img.naturalWidth || img.width;
        const natH = img.naturalHeight || img.height;
        if (natW <= 0 || natH <= 0) {
          resolve(null);
          return;
        }
        const scale = Math.min(1, maxDim / Math.max(natW, natH));
        const w = Math.max(1, Math.round(natW * scale));
        const h = Math.max(1, Math.round(natH * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        if (format === 'JPEG') {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, w, h);
        }
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl =
          format === 'PNG' ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.82);
        resolve({ dataUrl, format, width: w, height: h });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });

  imageCache.set(key, p);
  return p;
}

function getLastTableY(doc: jsPDF, fallback: number): number {
  const d = doc as jsPDF & { lastAutoTable?: { finalY?: number } };
  return typeof d.lastAutoTable?.finalY === 'number' ? d.lastAutoTable.finalY : fallback;
}

/** Downloads a jsPDF document cleanly using Blob + <a download> (works inside sandboxed iframes). */
export function downloadPdfDoc(doc: jsPDF, fileName: string): void {
  const safeName = fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`;
  const blob = doc.output('blob');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Triggers native browser printing (with dark-mode temporarily bypassed via CSS),
 * returning whether the print call executed without throwing.
 * Never calls window.open().
 */
export function triggerSafeNativePrint(onNotify?: (kind: 'info' | 'error' | 'success', msg: string) => void): void {
  const html = document.documentElement;
  const wasDark = html.classList.contains('dark');
  if (wasDark) html.classList.add('printing-light');

  const cleanup = () => {
    if (wasDark) html.classList.remove('printing-light');
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);

  try {
    const inIframe = window.self !== window.top;
    if (inIframe) {
      onNotify?.(
        'info',
        'Solicitando impressão ao navegador. Se o visualizador bloquear o diálogo, utilize o botão "Baixar PDF" ao lado.'
      );
    }
    window.setTimeout(() => {
      try {
        window.print();
      } catch {
        onNotify?.('error', 'Impressão direta bloqueada pelo navegador. Utilize "Baixar PDF" para gerar o arquivo A4.');
      } finally {
        window.setTimeout(cleanup, 1500);
      }
    }, 80);
  } catch {
    cleanup();
    onNotify?.('error', 'Não foi possível abrir a impressão. Utilize "Baixar PDF".');
  }
}

/** Stamps crisp running headers & footers with "Página X de Y" on every non-cover page. */
function stampRunningChrome(
  doc: jsPDF,
  opts: {
    title: string;
    code: string;
    orgName: string;
    dateStr: string;
    skipFirstPage: boolean;
  }
): void {
  const pageCount = doc.getNumberOfPages();
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 14;

  for (let p = 1; p <= pageCount; p++) {
    if (opts.skipFirstPage && p === 1) continue;
    doc.setPage(p);

    // Header rule
    doc.setDrawColor(...NAVY);
    doc.setLineWidth(0.5);
    doc.line(marginX, 12.5, pageW - marginX, 12.5);
    doc.setDrawColor(...CYAN);
    doc.setLineWidth(0.9);
    doc.line(marginX, 12.5, marginX + 26, 12.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...NAVY);
    doc.text(pdfSafeText('SYGMA FIRE COMPLIANCE AI'), marginX, 9.8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...MUTED);
    doc.text(
      pdfSafeText(`${opts.title}  |  ${opts.code}`),
      pageW - marginX,
      9.8,
      { align: 'right', maxWidth: pageW - marginX * 2 - 52 }
    );

    // Footer rule
    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.35);
    doc.line(marginX, pageH - 11.5, pageW - marginX, pageH - 11.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...MUTED);
    doc.text(
      pdfSafeText(`${opts.orgName}  ·  SYGMA AIS  ·  Emissão: ${opts.dateStr}`),
      marginX,
      pageH - 7.5
    );
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...NAVY);
    doc.text(
      pdfSafeText(`Página ${p} de ${pageCount}`),
      pageW - marginX,
      pageH - 7.5,
      { align: 'right' }
    );
  }
}

function drawSectionHeading(doc: jsPDF, y: number, kicker: string, title: string, marginX = 14): number {
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  if (y > pageH - 36) {
    doc.addPage();
    y = 20;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...BLUE);
  doc.text(pdfSafeText(kicker.toUpperCase()), marginX, y);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(...DEEP);
  doc.text(pdfSafeText(title), marginX, y + 5.6);

  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.55);
  doc.line(marginX, y + 8.2, pageW - marginX, y + 8.2);
  doc.setDrawColor(...CYAN);
  doc.setLineWidth(1.1);
  doc.line(marginX, y + 8.2, marginX + 24, y + 8.2);
  return y + 13;
}

function ensureSpace(doc: jsPDF, y: number, needed: number): number {
  const pageH = doc.internal.pageSize.getHeight();
  if (y + needed > pageH - 18) {
    doc.addPage();
    return 20;
  }
  return y;
}

async function drawCoverPage(
  doc: jsPDF,
  opts: {
    kicker: string;
    title: string;
    subtitle: string;
    code: string;
    revision: string;
    dateStr: string;
    orgName: string;
    authorName: string;
    authorReg?: string;
    kpis?: Array<{ label: string; value: string }>;
    coverPhotoSrc?: string;
    disclaimer: string;
  }
): Promise<void> {
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 18;

  const [logoImg, iconImg, photoImg] = await Promise.all([
    loadImageForPdf(BRAND_ASSETS.logo, 'JPEG', 480),
    loadImageForPdf(BRAND_ASSETS.icon, 'PNG', 256),
    opts.coverPhotoSrc ? loadImageForPdf(opts.coverPhotoSrc, 'JPEG', 1000) : Promise.resolve(null),
  ]);

  // Top navy hero block
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, pageW, 134, 'F');
  doc.setFillColor(...DEEP);
  doc.rect(0, 0, pageW, 34, 'F');
  doc.setFillColor(...CYAN);
  doc.rect(0, 134, pageW, 2.2, 'F');

  // Brand mark row
  let brandX = marginX;
  if (iconImg) {
    doc.addImage(iconImg.dataUrl, iconImg.format, brandX, 9, 15, 15);
    brandX += 19;
  }
  if (logoImg) {
    const lh = 13.5;
    const lw = Math.min(54, (logoImg.width / logoImg.height) * lh);
    doc.setFillColor(...WHITE);
    doc.roundedRect(brandX - 1.5, 9.2, lw + 3, lh + 2, 1.5, 1.5, 'F');
    doc.addImage(logoImg.dataUrl, logoImg.format, brandX, 10.2, lw, lh);
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(...WHITE);
    doc.text('SYGMA AIS', brandX, 19);
  }

  // Document meta right
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(125, 211, 252);
  doc.text(pdfSafeText(`DOC: ${opts.code}`), pageW - marginX, 13.5, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(203, 213, 225);
  doc.text(pdfSafeText(`${opts.revision}  |  ${opts.dateStr}`), pageW - marginX, 19.5, { align: 'right' });
  doc.text(pdfSafeText('Brasil · ABNT / CBM Estadual'), pageW - marginX, 24.5, { align: 'right' });

  // Title block inside hero
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(125, 211, 252);
  doc.text(pdfSafeText(opts.kicker.toUpperCase()), marginX, 54);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(24);
  doc.setTextColor(...WHITE);
  const titleLines = doc.splitTextToSize(pdfSafeText(opts.title), pageW - marginX * 2);
  doc.text(titleLines, marginX, 68);

  const subY = 68 + titleLines.length * 10 + 4;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(226, 232, 240);
  const subLines = doc.splitTextToSize(pdfSafeText(opts.subtitle), pageW - marginX * 2);
  doc.text(subLines, marginX, subY);

  let curY = 148;

  // Optional cover photo frame
  if (photoImg) {
    const frameW = pageW - marginX * 2;
    const frameH = 62;
    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.4);
    doc.roundedRect(marginX, curY, frameW, frameH, 2, 2, 'S');
    const ratio = photoImg.width / photoImg.height;
    let drawW = frameW;
    let drawH = frameW / ratio;
    if (drawH > frameH) {
      drawH = frameH;
      drawW = frameH * ratio;
    }
    const ox = marginX + (frameW - drawW) / 2;
    const oy = curY + (frameH - drawH) / 2;
    doc.setFillColor(...SOFT);
    doc.rect(marginX + 0.3, curY + 0.3, frameW - 0.6, frameH - 0.6, 'F');
    doc.addImage(photoImg.dataUrl, photoImg.format, ox, oy, drawW, drawH);
    curY += frameH + 10;
  }

  // Optional KPI strip
  if (opts.kpis && opts.kpis.length > 0) {
    const cols = opts.kpis.length;
    const boxW = (pageW - marginX * 2 - (cols - 1) * 4) / cols;
    opts.kpis.forEach((k, i) => {
      const bx = marginX + i * (boxW + 4);
      doc.setFillColor(...SOFT);
      doc.setDrawColor(...BORDER);
      doc.roundedRect(bx, curY, boxW, 21, 1.5, 1.5, 'FD');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(...MUTED);
      doc.text(pdfSafeText(k.label), bx + 3.5, curY + 7);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.setTextColor(...DEEP);
      doc.text(pdfSafeText(k.value), bx + 3.5, curY + 15.8);
    });
    curY += 29;
  }

  // Metadata card
  const metaY = Math.max(curY, pageH - 68);
  doc.setFillColor(...SOFT);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(marginX, metaY, pageW - marginX * 2, 31, 2, 2, 'FD');

  const metaCols = [
    { k: 'ORGANIZAÇÃO EMITENTE', v: opts.orgName },
    { k: 'RESPONSÁVEL / EMISSÃO', v: opts.authorReg ? `${opts.authorName} (${opts.authorReg})` : opts.authorName },
    { k: 'DIREÇÃO TÉCNICA PLATAFORMA', v: 'Prof. Sérgio Araújo · SYGMA AIS' },
    { k: 'DATA DE EMISSÃO', v: opts.dateStr },
  ];
  const halfW = (pageW - marginX * 2 - 14) / 2;
  metaCols.forEach((m, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const mx = marginX + 5 + col * (halfW + 4);
    const my = metaY + 8.5 + row * 13;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.setTextColor(...BLUE);
    doc.text(pdfSafeText(m.k), mx, my);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...DEEP);
    doc.text(pdfSafeText(m.v), mx, my + 4.8, { maxWidth: halfW });
  });

  // Disclaimer strip at bottom
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(6.8);
  doc.setTextColor(...MUTED);
  const discLines = doc.splitTextToSize(pdfSafeText(opts.disclaimer), pageW - marginX * 2);
  doc.text(discLines, marginX, pageH - 22);

  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.5);
  doc.line(marginX, pageH - 11, pageW - marginX, pageH - 11);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(...NAVY);
  doc.text('SYGMA AIS — Artificial Intelligence Systems · SYGMA FIRE COMPLIANCE AI', marginX, pageH - 6.8);
}

/** Draws a crisp vector 5x5 Fire Risk Matrix (Probability x Severity) directly on the PDF. */
function drawRiskMatrixVector(
  doc: jsPDF,
  x: number,
  y: number,
  sizeMm: number,
  prob: number,
  sev: number
): void {
  const labelLeft = 18;
  const labelBottom = 11;
  const grid = sizeMm - labelLeft;
  const cell = grid / 5;

  const palette: Record<'BAIXO' | 'MODERADO' | 'ALTO' | 'CRITICO', RGB> = {
    BAIXO: [209, 250, 229],
    MODERADO: [224, 242, 254],
    ALTO: [254, 243, 199],
    CRITICO: [254, 226, 226],
  };
  const inkPalette: Record<'BAIXO' | 'MODERADO' | 'ALTO' | 'CRITICO', RGB> = {
    BAIXO: [6, 95, 70],
    MODERADO: [3, 105, 161],
    ALTO: [146, 64, 14],
    CRITICO: [153, 27, 27],
  };

  // Title above matrix
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...DEEP);
  doc.text('MATRIZ DE RISCO 5 x 5 (P x S)', x + labelLeft, y - 2.2);

  for (let p = 5; p >= 1; p--) {
    const rowIdx = 5 - p;
    const cy = y + rowIdx * cell;

    // Probability row label
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.setTextColor(...SLATE);
    doc.text(`P${p}`, x + labelLeft - 2.5, cy + cell / 2 + 1.2, { align: 'right' });

    for (let s = 1; s <= 5; s++) {
      const cx = x + labelLeft + (s - 1) * cell;
      const lvl = getMatrixCellLevel(p, s);
      const isSelected = p === prob && s === sev;

      doc.setFillColor(...palette[lvl]);
      doc.setDrawColor(...WHITE);
      doc.setLineWidth(0.5);
      doc.rect(cx, cy, cell, cell, 'FD');

      if (isSelected) {
        doc.setDrawColor(...DEEP);
        doc.setLineWidth(1.1);
        doc.rect(cx + 0.6, cy + 0.6, cell - 1.2, cell - 1.2, 'S');
        doc.setFillColor(...RISK_LEVEL_META[lvl].rgb);
        doc.circle(cx + cell / 2, cy + cell / 2, cell * 0.34, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.4);
        doc.setTextColor(...WHITE);
        doc.text(String(p * s), cx + cell / 2, cy + cell / 2 + 1.4, { align: 'center' });
      } else {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.6);
        doc.setTextColor(...inkPalette[lvl]);
        doc.text(String(p * s), cx + cell / 2, cy + cell / 2 + 1.2, { align: 'center' });
      }
    }
  }

  // Severity column labels
  for (let s = 1; s <= 5; s++) {
    const cx = x + labelLeft + (s - 1) * cell + cell / 2;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.setTextColor(...SLATE);
    doc.text(`S${s}`, cx, y + grid + 4, { align: 'center' });
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.2);
  doc.setTextColor(...MUTED);
  doc.text('Severidade (Consequencia) ->', x + labelLeft + grid / 2, y + grid + labelBottom - 2.2, {
    align: 'center',
  });
  doc.text('Prob.', x + 1, y + grid / 2, { angle: 90 });
}

/* ============================================================================
 * 1. COMPREHENSIVE FIRE RISK ASSESSMENT & COMPLIANCE PDF (SINGLE OR MULTI)
 * ============================================================================ */
export async function generateFireRiskAssessmentPdf(params: {
  organization: Organization | null;
  user: PublicUser;
  clients: Client[];
  items: Array<{ building: Building; assessment: BuildingRiskAssessment }>;
  options: RiskPdfOptions;
}): Promise<string> {
  const { organization, user, clients, items, options } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const dateStr = new Date().toLocaleDateString('pt-BR');
  const orgName = organization?.tradeName ?? 'SYGMA AIS';
  const clientMap = new Map(clients.map((c) => [c.id, c]));
  const marginX = 14;
  const pageW = doc.internal.pageSize.getWidth();

  const evaluated = items.map((it) => ({
    ...it,
    client: clientMap.get(it.building.clientId) ?? null,
    state: BRAZIL_STATES.find((s) => s.uf === it.building.state) ?? null,
    metrics: computeRiskMetrics(it.building, it.assessment),
  }));

  const avgCompliance =
    evaluated.length > 0
      ? Math.round(evaluated.reduce((acc, e) => acc + e.metrics.compliancePct, 0) / evaluated.length)
      : 0;
  const highOrCritical = evaluated.filter(
    (e) => e.metrics.riskLevel === 'ALTO' || e.metrics.riskLevel === 'CRITICO'
  ).length;
  const totalOpenActions = evaluated.reduce(
    (acc, e) => acc + e.assessment.actionPlan.filter((a) => a.status !== 'CONCLUIDA').length,
    0
  );

  const primaryEval = evaluated[0]?.assessment;

  if (options.includeCover) {
    await drawCoverPage(doc, {
      kicker: 'Relatório Técnico de Engenharia · Segurança Contra Incêndios',
      title: options.reportTitle || 'Avaliação de Risco de Incêndio e Conformidade',
      subtitle:
        evaluated.length === 1
          ? `${evaluated[0].building.code} — ${evaluated[0].building.name} (${evaluated[0].building.city}/${evaluated[0].building.state})`
          : `Relatório consolidado de portfólio abrangendo ${evaluated.length} edificações selecionadas.`,
      code: options.reportCode || `AV-RISCO-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
      revision: 'Emissão Técnica',
      dateStr,
      orgName,
      authorName: primaryEval?.evaluatorName || user.fullName,
      authorReg: primaryEval?.evaluatorReg || user.professionalReg || '',
      coverPhotoSrc: TECHNICAL_MEDIA.projectAvcbPt.src,
      kpis: [
        { label: 'EDIFICAÇÕES AVALIADAS', value: String(evaluated.length) },
        { label: 'CONFORMIDADE MÉDIA', value: `${avgCompliance}%` },
        { label: 'RISCO ALTO / CRÍTICO', value: String(highOrCritical) },
        { label: 'AÇÕES EM ABERTO', value: String(totalOpenActions) },
      ],
      disclaimer: RISK_DISCLAIMER,
    });
    doc.addPage();
  }

  let y = 20;

  // Portfolio Summary when enabled (especially valuable for multi-building selection)
  if (options.includePortfolioSummary) {
    y = drawSectionHeading(
      doc,
      y,
      'Visão Executiva Consolidada',
      evaluated.length > 1
        ? `Resumo Comparativo das ${evaluated.length} Edificações Selecionadas`
        : 'Resumo Executivo da Avaliação'
    );

    const kpiBoxes = [
      { label: 'Edificações', val: String(evaluated.length), color: DEEP },
      { label: 'Área total (m²)', val: evaluated.reduce((a, e) => a + e.building.builtAreaM2, 0).toLocaleString('pt-BR'), color: BLUE },
      { label: 'Conformidade média', val: `${avgCompliance}%`, color: avgCompliance >= 80 ? ([4, 120, 87] as RGB) : ([180, 83, 9] as RGB) },
      { label: 'Ações abertas', val: String(totalOpenActions), color: totalOpenActions > 0 ? ([185, 28, 28] as RGB) : ([4, 120, 87] as RGB) },
    ];
    const bw = (pageW - marginX * 2 - 9) / 4;
    kpiBoxes.forEach((b, i) => {
      const bx = marginX + i * (bw + 3);
      doc.setFillColor(...SOFT);
      doc.setDrawColor(...BORDER);
      doc.roundedRect(bx, y, bw, 16, 1.5, 1.5, 'FD');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(...MUTED);
      doc.text(pdfSafeText(b.label), bx + 3, y + 5.6);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11.5);
      doc.setTextColor(...b.color);
      doc.text(pdfSafeText(b.val), bx + 3, y + 12.6);
    });
    y += 21;

    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      styles: { fontSize: 7.4, cellPadding: 2.2, textColor: DEEP, lineColor: BORDER, lineWidth: 0.15 },
      headStyles: { fillColor: NAVY, textColor: WHITE, fontStyle: 'bold', fontSize: 7.2 },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      head: [['Código', 'Edificação / UF', 'Grupo', 'Área (m²)', 'Carga Inc.', 'Conf. %', 'P×S', 'Score', 'Classificação', 'Ações']],
      body: evaluated.map((e) => [
        pdfSafeText(e.building.code),
        pdfSafeText(`${e.building.name} (${e.building.state})`),
        pdfSafeText(`${e.building.occupancyGroup}${e.building.occupancyDivision ? `/${e.building.occupancyDivision}` : ''}`),
        pdfSafeText(e.building.builtAreaM2.toLocaleString('pt-BR')),
        pdfSafeText(`${e.assessment.fireLoadMjM2} MJ/m²`),
        `${e.metrics.compliancePct}%`,
        `${e.metrics.probability}x${e.metrics.severity} (${e.metrics.matrixProduct})`,
        `${e.metrics.riskScore}/100`,
        pdfSafeText(RISK_LEVEL_META[e.metrics.riskLevel].label.replace('Risco ', '')),
        String(e.assessment.actionPlan.filter((a) => a.status !== 'CONCLUIDA').length),
      ]),
      didParseCell: (data) => {
        if (data.section === 'body' && data.column.index === 8) {
          const item = evaluated[data.row.index];
          if (item) {
            data.cell.styles.textColor = RISK_LEVEL_META[item.metrics.riskLevel].rgb;
            data.cell.styles.fontStyle = 'bold';
          }
        }
      },
    });
    y = getLastTableY(doc, y + 20) + 8;

    // Vector bar chart comparing risk scores when >= 2 buildings
    if (evaluated.length >= 2) {
      const chartH = Math.min(82, evaluated.length * 8.5 + 14);
      y = ensureSpace(doc, y, chartH + 4);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(...DEEP);
      doc.text('Comparativo Visual do Índice de Risco (0 = mínimo · 100 = crítico)', marginX, y);
      y += 4;
      const barStart = marginX + 54;
      const barMaxW = pageW - marginX - barStart - 18;
      evaluated.slice(0, 10).forEach((e, idx) => {
        const ry = y + idx * 7.8;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.setTextColor(...DEEP);
        doc.text(pdfSafeText(`${e.building.code} - ${e.building.name}`), marginX, ry + 4.3, { maxWidth: 51 });
        doc.setFillColor(...SOFT);
        doc.rect(barStart, ry + 0.8, barMaxW, 4.8, 'F');
        const fillW = Math.max(1.5, (e.metrics.riskScore / 100) * barMaxW);
        doc.setFillColor(...RISK_LEVEL_META[e.metrics.riskLevel].rgb);
        doc.rect(barStart, ry + 0.8, fillW, 4.8, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        doc.text(`${e.metrics.riskScore}/100`, barStart + barMaxW + 2.5, ry + 4.3);
      });
      y += Math.min(10, evaluated.length) * 7.8 + 8;
    }

    if (options.generalConclusion.trim()) {
      y = ensureSpace(doc, y, 22);
      doc.setFillColor(...SOFT);
      doc.setDrawColor(...BLUE);
      doc.setLineWidth(0.4);
      const lines = doc.splitTextToSize(pdfSafeText(options.generalConclusion.trim()), pageW - marginX * 2 - 8);
      const bh = lines.length * 4 + 9;
      doc.rect(marginX, y, pageW - marginX * 2, bh, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(...BLUE);
      doc.text('PARECER EXECUTIVO GERAL', marginX + 4, y + 5);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...DEEP);
      doc.text(lines, marginX + 4, y + 9.5);
      y += bh + 6;
    }
  }

  // Individual Building Sections
  for (let idx = 0; idx < evaluated.length; idx++) {
    const entry = evaluated[idx];
    const { building, assessment, client, state, metrics } = entry;
    const riskMeta = RISK_LEVEL_META[metrics.riskLevel];
    const occLabel =
      OCCUPANCY_GROUPS.find((g) => g.code === building.occupancyGroup)?.label ??
      `Grupo ${building.occupancyGroup}`;

    if (idx > 0 || options.includePortfolioSummary) {
      doc.addPage();
      y = 20;
    }

    y = drawSectionHeading(
      doc,
      y,
      `Edificação ${idx + 1} de ${evaluated.length}  ·  ${building.code}  ·  ${state?.agency ?? building.state}`,
      building.name
    );

    if (building.isDemo) {
      doc.setFillColor(254, 243, 199);
      doc.setDrawColor(245, 158, 11);
      doc.roundedRect(marginX, y - 2, pageW - marginX * 2, 7.2, 1, 1, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(146, 64, 14);
      doc.text(
        pdfSafeText('REGISTRO FICTÍCIO DE DEMONSTRAÇÃO [DEMO] - NÃO UTILIZAR COMO DOCUMENTO OFICIAL.'),
        marginX + 3,
        y + 2.8
      );
      y += 8.5;
    }

    // Identification & Jurisdiction Table
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      theme: 'grid',
      styles: { fontSize: 7.5, cellPadding: 2.2, lineColor: BORDER, lineWidth: 0.15, textColor: DEEP },
      columnStyles: {
        0: { fontStyle: 'bold', fillColor: SOFT, cellWidth: 34 },
        1: { cellWidth: 57 },
        2: { fontStyle: 'bold', fillColor: SOFT, cellWidth: 34 },
        3: { cellWidth: 57 },
      },
      body: [
        ['Cliente', pdfSafeText(client?.name ?? 'Não informado'), 'CNPJ / CPF', pdfSafeText(client?.taxId || '-')],
        [
          'Endereço',
          pdfSafeText(`${building.address}${building.neighborhood ? `, ${building.neighborhood}` : ''}`),
          'Município / UF',
          pdfSafeText(`${building.city}/${building.state} · ${building.country}`),
        ],
        [
          'Jurisdição',
          pdfSafeText(state ? `${state.agency} (${state.name})` : building.state),
          'Prefixo Normativo',
          pdfSafeText(state?.normPrefix ?? '-'),
        ],
        [
          'Licença / Doc.',
          pdfSafeText(`${building.licenseNomenclature || 'Não informado'} Nº ${building.licenseNumber || '-'}`),
          'Validade / Status',
          pdfSafeText(`${building.licenseExpiryDate || '-'} (${building.documentStatus.replace(/_/g, ' ')})`),
        ],
        [
          'Ocupação',
          pdfSafeText(`${occLabel}${building.occupancyDivision ? ` · Div. ${building.occupancyDivision}` : ''}`),
          'Carga de Incêndio',
          pdfSafeText(`${assessment.fireLoadMjM2} MJ/m² - ${metrics.fireLoadLabel}`),
        ],
        [
          'Parâmetros Físicos',
          pdfSafeText(
            `Área: ${building.builtAreaM2.toLocaleString('pt-BR')} m² | Terreno: ${building.landAreaM2.toLocaleString('pt-BR')} m² | H: ${building.heightM} m`
          ),
          'Pavimentos / Pop.',
          pdfSafeText(
            `${building.floorsCount} pav. · ${building.basementsCount} subsolo(s) · ${building.estimatedPopulation.toLocaleString('pt-BR')} pessoas`
          ),
        ],
        [
          'Avaliador / RT',
          pdfSafeText(`${assessment.evaluatorName}${assessment.evaluatorReg ? ` (${assessment.evaluatorReg})` : ''}`),
          'ART / RRT · Data',
          pdfSafeText(`${assessment.artRrtNumber || 'Não informada'} · ${assessment.assessmentDate}`),
        ],
      ],
    });
    y = getLastTableY(doc, y + 38) + 7;

    // 5x5 Risk Matrix + Factor Breakdown Side-by-Side
    if (options.includeRiskMatrix) {
      y = ensureSpace(doc, y, 74);

      const matrixSize = 62;
      drawRiskMatrixVector(doc, marginX, y + 4, matrixSize, metrics.probability, metrics.severity);

      // Right side: Risk badge + 6 weighted factor bars
      const rx = marginX + matrixSize + 8;
      const rw = pageW - marginX - rx;

      doc.setFillColor(...riskMeta.rgb);
      doc.roundedRect(rx, y + 2, rw, 15, 1.5, 1.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(...WHITE);
      doc.text(
        pdfSafeText(`${riskMeta.label.toUpperCase()}  ·  ${metrics.riskScore}/100`),
        rx + 4,
        y + 8.5
      );
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.text(
        pdfSafeText(
          `Matriz: P${metrics.probability} x S${metrics.severity} = ${metrics.matrixProduct}/25   |   Conformidade: ${metrics.compliancePct}%`
        ),
        rx + 4,
        y + 13.8
      );

      let fy = y + 22;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(...DEEP);
      doc.text('DECOMPOSIÇÃO PONDERADA DO RISCO (0–100 PONTOS)', rx, fy);
      fy += 4.5;

      for (const f of metrics.factors) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.8);
        doc.setTextColor(...DEEP);
        doc.text(pdfSafeText(f.label), rx, fy);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(...SLATE);
        doc.text(`${f.score}/${f.max} pts`, rx + rw, fy, { align: 'right' });

        const pct = f.max > 0 ? f.score / f.max : 0;
        doc.setFillColor(...SOFT);
        doc.rect(rx, fy + 1.2, rw, 2.8, 'F');
        const barCol: RGB = pct >= 0.7 ? [185, 28, 28] : pct >= 0.45 ? [180, 83, 9] : [22, 119, 168];
        doc.setFillColor(...barCol);
        doc.rect(rx, fy + 1.2, Math.max(1, rw * pct), 2.8, 'F');

        doc.setFontSize(6.1);
        doc.setTextColor(...MUTED);
        doc.text(pdfSafeText(f.detail), rx, fy + 6.4, { maxWidth: rw });
        fy += 8.6;
      }

      y = Math.max(y + matrixSize + 10, fy + 2);

      // Summary line
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.3);
      doc.setTextColor(...SLATE);
      doc.text(
        pdfSafeText(`Interpretação: ${riskMeta.summary} Fonte carga de incêndio: ${assessment.fireLoadSource}.`),
        marginX,
        y,
        { maxWidth: pageW - marginX * 2 }
      );
      y += 8;
    }

    // Checklist Table
    if (options.includeChecklist) {
      y = ensureSpace(doc, y, 30);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(...DEEP);
      doc.text(
        pdfSafeText(
          `Checklist de Sistemas e Medidas de Proteção (${metrics.conformeCount} OK · ${metrics.parcialCount} parciais · ${metrics.naoConformeCount} não conformes)`
        ),
        marginX,
        y
      );
      y += 2.5;

      autoTable(doc, {
        startY: y,
        margin: { left: marginX, right: marginX },
        styles: { fontSize: 7.2, cellPadding: 2, textColor: DEEP, lineColor: BORDER, lineWidth: 0.15 },
        headStyles: { fillColor: NAVY, textColor: WHITE, fontStyle: 'bold', fontSize: 7 },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        columnStyles: {
          0: { cellWidth: 58 },
          1: { cellWidth: 10, halign: 'center' },
          2: { cellWidth: 25, halign: 'center', fontStyle: 'bold' },
          3: { cellWidth: 38 },
          4: { cellWidth: 51 },
        },
        head: [['Sistema / Medida', 'Peso', 'Situação', 'Referência', 'Observações']],
        body: assessment.checklist.map((item) => [
          pdfSafeText(item.label),
          String(item.weight),
          pdfSafeText(CHECKLIST_STATUS_META[item.status].label),
          pdfSafeText(item.normHint),
          pdfSafeText(item.notes || '-'),
        ]),
        didParseCell: (data) => {
          if (data.section === 'body' && data.column.index === 2) {
            const it = assessment.checklist[data.row.index];
            if (it) data.cell.styles.textColor = CHECKLIST_STATUS_META[it.status].rgb;
          }
        },
      });
      y = getLastTableY(doc, y + 40) + 7;
    }

    // Special Risks, Constructive Features & Reforms
    if (options.includeReformsAndRisks) {
      y = ensureSpace(doc, y, 36);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(...DEEP);
      doc.text('Características Construtivas, Riscos Especiais e Gestão Preventiva', marginX, y);
      y += 2.5;

      autoTable(doc, {
        startY: y,
        margin: { left: marginX, right: marginX },
        theme: 'grid',
        styles: { fontSize: 7.4, cellPadding: 2.2, textColor: DEEP, lineColor: BORDER, lineWidth: 0.15 },
        columnStyles: { 0: { fontStyle: 'bold', fillColor: SOFT, cellWidth: 44 } },
        body: [
          ['Atividades exercidas', pdfSafeText(building.activities || 'Não detalhado.')],
          ['Características construtivas', pdfSafeText(building.constructiveFeatures || 'Não informado.')],
          ['Materiais predominantes', pdfSafeText(building.predominantMaterials || 'Não informado.')],
          ['Compartimentação', pdfSafeText(building.compartmentation || 'Não informada - verificar em vistoria.')],
          ['Riscos especiais', pdfSafeText(building.specialRisks || 'Nenhum risco especial declarado.')],
          [
            'Gestão preventiva',
            pdfSafeText(
              `Brigada treinada: ${assessment.brigadeTrained ? 'SIM' : 'NÃO'}   |   Plano de emergência: ${
                assessment.hasEmergencyPlan ? 'SIM' : 'NÃO'
              }   |   Registro de manutenção: ${assessment.hasMaintenanceLog ? 'SIM' : 'NÃO'}`
            ),
          ],
          [
            'Sistemas declarados',
            pdfSafeText(
              building.installedSystemsSummary.length > 0
                ? building.installedSystemsSummary.join(' · ')
                : 'Nenhum sistema informado.'
            ),
          ],
        ],
      });
      y = getLastTableY(doc, y + 32) + 5;

      if (building.reformHistory.length > 0) {
        y = ensureSpace(doc, y, 22);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.2);
        doc.setTextColor(...DEEP);
        doc.text(`Histórico de Reformas Registrado (${building.reformHistory.length})`, marginX, y);
        y += 2;
        autoTable(doc, {
          startY: y,
          margin: { left: marginX, right: marginX },
          styles: { fontSize: 7.2, cellPadding: 1.8, textColor: DEEP, lineColor: BORDER, lineWidth: 0.15 },
          headStyles: { fillColor: SLATE, textColor: WHITE, fontSize: 7 },
          head: [['Data', 'Descrição', 'Responsável', 'Doc. Referência']],
          body: building.reformHistory.map((r) => [
            pdfSafeText(r.date),
            pdfSafeText(r.description),
            pdfSafeText(r.responsible || '-'),
            pdfSafeText(r.referenceDoc || '-'),
          ]),
        });
        y = getLastTableY(doc, y + 18) + 6;
      }
    }

    // Prioritized Action Plan
    if (options.includeActionPlan) {
      y = ensureSpace(doc, y, 28);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(...DEEP);
      doc.text(`Plano de Ação Corretivo Priorizado (${assessment.actionPlan.length} item(ns))`, marginX, y);
      y += 2.5;

      if (assessment.actionPlan.length === 0) {
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(7.6);
        doc.setTextColor(...MUTED);
        doc.text('Nenhuma ação corretiva pendente registrada para esta edificação.', marginX, y + 4);
        y += 9;
      } else {
        autoTable(doc, {
          startY: y,
          margin: { left: marginX, right: marginX },
          styles: { fontSize: 7, cellPadding: 2, textColor: DEEP, lineColor: BORDER, lineWidth: 0.15 },
          headStyles: { fillColor: NAVY, textColor: WHITE, fontStyle: 'bold', fontSize: 6.9 },
          alternateRowStyles: { fillColor: [248, 250, 252] },
          columnStyles: {
            0: { cellWidth: 16, halign: 'center', fontStyle: 'bold' },
            1: { cellWidth: 42 },
            2: { cellWidth: 54 },
            3: { cellWidth: 28 },
            4: { cellWidth: 13, halign: 'center' },
            5: { cellWidth: 16 },
            6: { cellWidth: 13, halign: 'center' },
          },
          head: [['Prior.', 'Item / Pendência', 'Recomendação Técnica', 'Referência', 'Prazo', 'Resp.', 'Status']],
          body: assessment.actionPlan.map((a) => [
            pdfSafeText(PRIORITY_META[a.priority].label),
            pdfSafeText(a.title),
            pdfSafeText(a.recommendation),
            pdfSafeText(a.normRef),
            `${a.deadlineDays} d`,
            pdfSafeText(a.owner || '-'),
            pdfSafeText(a.status === 'CONCLUIDA' ? 'OK' : a.status === 'EM_ANDAMENTO' ? 'AND.' : 'ABERTA'),
          ]),
          didParseCell: (data) => {
            if (data.section === 'body' && data.column.index === 0) {
              const act = assessment.actionPlan[data.row.index];
              if (act) data.cell.styles.textColor = PRIORITY_META[act.priority].rgb;
            }
          },
        });
        y = getLastTableY(doc, y + 25) + 6;
      }
    }

    if (assessment.executiveNotes.trim()) {
      y = ensureSpace(doc, y, 20);
      const lines = doc.splitTextToSize(pdfSafeText(assessment.executiveNotes.trim()), pageW - marginX * 2 - 8);
      const h = lines.length * 3.9 + 8;
      doc.setFillColor(...SOFT);
      doc.setDrawColor(...BORDER);
      doc.roundedRect(marginX, y, pageW - marginX * 2, h, 1, 1, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(...NAVY);
      doc.text('NOTAS CONCLUSIVAS DA EDIFICAÇÃO', marginX + 4, y + 4.5);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(...DEEP);
      doc.text(lines, marginX + 4, y + 8.8);
      y += h + 6;
    }
  }

  // Final Signatures & Technical Responsibility Block
  if (options.includeSignatures) {
    y = ensureSpace(doc, y, 54);
    y += 4;
    doc.setFillColor(255, 251, 235);
    doc.setDrawColor(253, 230, 138);
    const discLines = doc.splitTextToSize(pdfSafeText(RISK_DISCLAIMER), pageW - marginX * 2 - 8);
    const dh = discLines.length * 3.6 + 6;
    doc.roundedRect(marginX, y, pageW - marginX * 2, dh, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.9);
    doc.setTextColor(120, 53, 15);
    doc.text(discLines, marginX + 4, y + 4.5);
    y += dh + 18;

    const sigW = (pageW - marginX * 2 - 18) / 2;
    doc.setDrawColor(...DEEP);
    doc.setLineWidth(0.4);
    doc.line(marginX, y, marginX + sigW, y);
    doc.line(marginX + sigW + 18, y, pageW - marginX, y);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...DEEP);
    doc.text(pdfSafeText(primaryEval?.evaluatorName || user.fullName), marginX + sigW / 2, y + 4.5, { align: 'center' });
    doc.text(pdfSafeText(options.clientRepresentative || 'Representante / Proprietário'), marginX + sigW + 18 + sigW / 2, y + 4.5, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...MUTED);
    doc.text(
      pdfSafeText(`Responsável Técnico · ${primaryEval?.evaluatorReg || user.professionalReg || 'CREA/CAU a informar'}`),
      marginX + sigW / 2,
      y + 8.5,
      { align: 'center' }
    );
    doc.text(
      pdfSafeText(`Ciência do Contratante · Data: ${dateStr}`),
      marginX + sigW + 18 + sigW / 2,
      y + 8.5,
      { align: 'center' }
    );
  }

  stampRunningChrome(doc, {
    title: options.reportTitle || 'Avaliação de Risco de Incêndio',
    code: options.reportCode || 'AV-RISCO',
    orgName,
    dateStr,
    skipFirstPage: options.includeCover,
  });

  const slug =
    evaluated.length === 1
      ? evaluated[0].building.code.replace(/[^A-Za-z0-9_-]/g, '_').toLowerCase()
      : `portfolio_${evaluated.length}_edificacoes`;
  const fileName = `sygma_avaliacao_risco_${slug}_${new Date().toISOString().slice(0, 10)}.pdf`;
  downloadPdfDoc(doc, fileName);
  return fileName;
}

/* ============================================================================
 * 2. BUILDING DIGITAL PASSPORT PDF (BuildingsPage)
 * ============================================================================ */
export async function generateBuildingPassportPdf(params: {
  organization: Organization | null;
  building: Building;
  client: Client | null;
  attachments: BuildingAttachment[];
  history: AuditLog[];
  statusLabel: string;
}): Promise<string> {
  const { organization, building, client, attachments, history, statusLabel } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const dateStr = new Date().toLocaleDateString('pt-BR');
  const orgName = organization?.tradeName ?? 'SYGMA AIS';
  const state = BRAZIL_STATES.find((s) => s.uf === building.state);
  const occLabel =
    OCCUPANCY_GROUPS.find((g) => g.code === building.occupancyGroup)?.label ??
    `Grupo ${building.occupancyGroup}`;
  const marginX = 14;
  const pageW = doc.internal.pageSize.getWidth();

  const [logoImg, iconImg] = await Promise.all([
    loadImageForPdf(BRAND_ASSETS.logo, 'JPEG', 400),
    loadImageForPdf(BRAND_ASSETS.icon, 'PNG', 180),
  ]);

  // Crisp header band
  doc.setFillColor(...NAVY);
  doc.rect(marginX, 16, pageW - marginX * 2, 24, 'F');
  doc.setFillColor(...CYAN);
  doc.rect(marginX, 40, pageW - marginX * 2, 1.2, 'F');

  let bx = marginX + 4;
  if (iconImg) {
    doc.addImage(iconImg.dataUrl, iconImg.format, bx, 21.5, 11, 11);
    bx += 14;
  }
  if (logoImg) {
    const lh = 9.5;
    const lw = Math.min(34, (logoImg.width / logoImg.height) * lh);
    doc.setFillColor(...WHITE);
    doc.roundedRect(bx - 1, 22, lw + 2, lh + 1.5, 1, 1, 'F');
    doc.addImage(logoImg.dataUrl, logoImg.format, bx, 22.7, lw, lh);
    bx += lw + 6;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(125, 211, 252);
  doc.text('PASSAPORTE DIGITAL DA EDIFICAÇÃO', bx, 24.5);
  doc.setFontSize(12.5);
  doc.setTextColor(...WHITE);
  doc.text(pdfSafeText(`${building.code} — ${building.name}`), bx, 31.2, { maxWidth: 88 });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(203, 213, 225);
  doc.text(pdfSafeText(`${orgName}  ·  ${building.city}/${building.state}`), bx, 36.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.setTextColor(...WHITE);
  doc.text(pdfSafeText(`PAS-${building.code}`), pageW - marginX - 4, 24.5, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.text(pdfSafeText(`Rev. v${building.version}  ·  ${dateStr}`), pageW - marginX - 4, 29.8, { align: 'right' });
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(125, 211, 252);
  doc.text(pdfSafeText(statusLabel.toUpperCase()), pageW - marginX - 4, 35.4, { align: 'right' });

  let y = 48;

  if (building.isDemo) {
    doc.setFillColor(254, 243, 199);
    doc.setDrawColor(245, 158, 11);
    doc.roundedRect(marginX, y, pageW - marginX * 2, 7, 1, 1, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(146, 64, 14);
    doc.text('Registro fictício de demonstração [DEMO] - não utilizar como documento real.', marginX + 3, y + 4.6);
    y += 11;
  }

  // Geometric strip
  const metrics = [
    { k: 'Área construída', v: `${building.builtAreaM2.toLocaleString('pt-BR')} m²` },
    { k: 'Área do terreno', v: `${building.landAreaM2.toLocaleString('pt-BR')} m²` },
    { k: 'Altura', v: `${building.heightM.toLocaleString('pt-BR')} m` },
    { k: 'Pavimentos', v: String(building.floorsCount) },
    { k: 'Subsolos', v: String(building.basementsCount) },
    { k: 'População est.', v: building.estimatedPopulation.toLocaleString('pt-BR') },
  ];
  const mw = (pageW - marginX * 2 - 10) / 6;
  metrics.forEach((m, i) => {
    const mx = marginX + i * (mw + 2);
    doc.setFillColor(...SOFT);
    doc.setDrawColor(...BORDER);
    doc.roundedRect(mx, y, mw, 14, 1, 1, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(...MUTED);
    doc.text(pdfSafeText(m.k), mx + 2.2, y + 5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    doc.setTextColor(...DEEP);
    doc.text(pdfSafeText(m.v), mx + 2.2, y + 11);
  });
  y += 19;

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: { fontSize: 7.8, cellPadding: 2.4, lineColor: BORDER, lineWidth: 0.15, textColor: DEEP },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: SOFT, cellWidth: 38 },
      1: { cellWidth: 53 },
      2: { fontStyle: 'bold', fillColor: SOFT, cellWidth: 38 },
      3: { cellWidth: 53 },
    },
    body: [
      ['Cliente', pdfSafeText(client?.name ?? '-'), 'CNPJ / CPF', pdfSafeText(client?.taxId || '-')],
      ['Endereço', pdfSafeText(`${building.address}${building.neighborhood ? `, ${building.neighborhood}` : ''}`), 'Município / UF', pdfSafeText(`${building.city}/${building.state}`)],
      ['Jurisdição', pdfSafeText(state ? `${state.agency} (${state.uf})` : building.state), 'Prefixo Normativo', pdfSafeText(state?.normPrefix ?? '-')],
      ['Documento / Licença', pdfSafeText(building.licenseNomenclature || 'Não informado'), 'Número / Validade', pdfSafeText(`Nº ${building.licenseNumber || '-'} · Val.: ${building.licenseExpiryDate || '-'}`)],
      ['Grupo / Divisão', pdfSafeText(`${occLabel}${building.occupancyDivision ? ` · Div. ${building.occupancyDivision}` : ''}`), 'Coordenadas', pdfSafeText(building.latitude !== null && building.longitude !== null ? `${building.latitude}, ${building.longitude}` : '-')],
    ],
  });
  y = getLastTableY(doc, y + 36) + 6;

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: { fontSize: 7.8, cellPadding: 2.5, lineColor: BORDER, lineWidth: 0.15, textColor: DEEP },
    columnStyles: { 0: { fontStyle: 'bold', fillColor: SOFT, cellWidth: 46 } },
    body: [
      ['Atividades', pdfSafeText(building.activities || 'Não detalhadas.')],
      ['Características construtivas', pdfSafeText(building.constructiveFeatures || 'Não informado.')],
      ['Materiais predominantes', pdfSafeText(building.predominantMaterials || 'Não informado.')],
      ['Compartimentação', pdfSafeText(building.compartmentation || 'Não informada - verificar em vistoria.')],
      ['Riscos especiais', pdfSafeText(building.specialRisks || 'Nenhum risco especial declarado.')],
      ['Sistemas de proteção', pdfSafeText(building.installedSystemsSummary.length > 0 ? building.installedSystemsSummary.join(' · ') : 'Nenhum sistema informado.')],
      ['Observações gerais', pdfSafeText(building.notes || '-')],
    ],
  });
  y = getLastTableY(doc, y + 40) + 7;

  // Reforms
  y = drawSectionHeading(doc, y, 'Rastreabilidade', `Histórico de Reformas (${building.reformHistory.length})`);
  if (building.reformHistory.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text('Nenhuma reforma registrada.', marginX, y);
    y += 8;
  } else {
    autoTable(doc, {
      startY: y - 2,
      margin: { left: marginX, right: marginX },
      styles: { fontSize: 7.5, cellPadding: 2.1, textColor: DEEP, lineColor: BORDER, lineWidth: 0.15 },
      headStyles: { fillColor: NAVY, textColor: WHITE, fontSize: 7.2 },
      head: [['Data', 'Descrição', 'Responsável', 'Doc. Referência']],
      body: building.reformHistory.map((r) => [
        pdfSafeText(r.date),
        pdfSafeText(r.description),
        pdfSafeText(r.responsible || '-'),
        pdfSafeText(r.referenceDoc || '-'),
      ]),
    });
    y = getLastTableY(doc, y + 20) + 7;
  }

  // Attachments
  y = drawSectionHeading(doc, y, 'Acervo Digital', `Anexos Vinculados (${attachments.length})`);
  if (attachments.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text('Nenhum anexo vinculado a esta edificação.', marginX, y);
    y += 8;
  } else {
    autoTable(doc, {
      startY: y - 2,
      margin: { left: marginX, right: marginX },
      styles: { fontSize: 7.4, cellPadding: 2, textColor: DEEP, lineColor: BORDER, lineWidth: 0.15 },
      headStyles: { fillColor: NAVY, textColor: WHITE, fontSize: 7.1 },
      head: [['Arquivo', 'Categoria', 'Descrição', 'Tamanho', 'Inclusão']],
      body: attachments.map((a) => [
        pdfSafeText(a.fileName),
        pdfSafeText(a.category),
        pdfSafeText(a.description || '-'),
        `${(a.sizeBytes / 1024).toFixed(1)} KB`,
        new Date(a.createdAt).toLocaleDateString('pt-BR'),
      ]),
    });
    y = getLastTableY(doc, y + 20) + 7;
  }

  // Audit history
  if (history.length > 0) {
    y = drawSectionHeading(doc, y, 'Auditoria', `Histórico de Alterações (${Math.min(20, history.length)})`);
    autoTable(doc, {
      startY: y - 2,
      margin: { left: marginX, right: marginX },
      styles: { fontSize: 7.2, cellPadding: 1.9, textColor: DEEP, lineColor: BORDER, lineWidth: 0.15 },
      headStyles: { fillColor: SLATE, textColor: WHITE, fontSize: 7 },
      head: [['Data / Hora', 'Ação', 'Usuário', 'Resumo']],
      body: history.slice(0, 20).map((h) => [
        new Date(h.timestamp).toLocaleString('pt-BR'),
        pdfSafeText(h.action),
        pdfSafeText(h.actorName),
        pdfSafeText(h.summary),
      ]),
    });
  }

  stampRunningChrome(doc, {
    title: `Passaporte Digital · ${building.name}`,
    code: `PAS-${building.code}`,
    orgName,
    dateStr,
    skipFirstPage: false,
  });

  const fileName = `passaporte_${building.code.replace(/[^A-Za-z0-9_-]/g, '_').toLowerCase()}_${new Date().toISOString().slice(0, 10)}.pdf`;
  downloadPdfDoc(doc, fileName);
  return fileName;
}

/* ============================================================================
 * 3. OFFICIAL ILLUSTRATED USER MANUAL PDF (MAN-SYGMA-FC-002 · ManualPage)
 * ============================================================================ */
export async function generateUserManualPdf(params: {
  activeOrg: Organization | null;
  user: PublicUser;
  includeStateTable: boolean;
  chapters: ReadonlyArray<{ num: string; title: string }>;
  shortcuts: ReadonlyArray<{ key: string; action: string }>;
  faq: ReadonlyArray<{ q: string; a: string }>;
  glossary: ReadonlyArray<{ term: string; desc: string }>;
}): Promise<string> {
  const { activeOrg, user, includeStateTable, chapters, shortcuts, faq, glossary } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const dateStr = new Date().toLocaleDateString('pt-BR');
  const orgName = activeOrg?.tradeName ?? 'SYGMA AIS';
  const marginX = 14;
  const pageW = doc.internal.pageSize.getWidth();
  const contentW = pageW - marginX * 2;

  await drawCoverPage(doc, {
    kicker: 'Manual Oficial de Uso · Guia Prático Ilustrado',
    title: 'SYGMA FIRE COMPLIANCE AI',
    subtitle:
      'Plataforma Profissional de Engenharia de Segurança Contra Incêndios, Importação e Calibração de Plantas PDF/CAD 2D, Avaliação de Risco e Auditoria Inteligente de Projetos.',
    code: 'MAN-SYGMA-FC-002',
    revision: 'Revisão 02',
    dateStr,
    orgName,
    authorName: user.fullName,
    authorReg: user.professionalReg || '',
    coverPhotoSrc: TECHNICAL_MEDIA.industrialInspectionPt.src,
    kpis: [
      { label: 'CAPÍTULOS', value: String(chapters.length) },
      { label: 'SÍMBOLOS CAD 2D', value: String(STANDARD_FIRE_SYMBOLS.length) },
      { label: 'FAIXAS DE CONFIANÇA', value: String(CONFIDENCE_TIERS.length) },
      { label: 'JURISDIÇÕES BRASIL', value: '27 UFs' },
    ],
    disclaimer:
      'Este software é uma ferramenta de apoio à engenharia. Todos os projetos, calibrações, medições, avaliações de risco e relatórios devem ser conferidos e validados pelo profissional legalmente habilitado (CREA / CAU) conforme a legislação vigente do Corpo de Bombeiros do estado da edificação.',
  });

  // Helper to embed a clean captioned figure
  const addFigure = async (y: number, num: number, src: string, caption: string): Promise<number> => {
    const img = await loadImageForPdf(src, 'JPEG', 960);
    if (!img) return y;
    const boxH = 54;
    y = ensureSpace(doc, y, boxH + 14);
    doc.setFillColor(...SOFT);
    doc.setDrawColor(...BORDER);
    doc.roundedRect(marginX, y, contentW, boxH + 9, 1.5, 1.5, 'FD');
    const ratio = img.width / img.height;
    let dw = contentW - 2;
    let dh = dw / ratio;
    if (dh > boxH - 2) {
      dh = boxH - 2;
      dw = dh * ratio;
    }
    doc.addImage(img.dataUrl, img.format, marginX + (contentW - dw) / 2, y + 1 + (boxH - 2 - dh) / 2, dw, dh);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.1);
    doc.setTextColor(...NAVY);
    doc.text(pdfSafeText(`Figura ${num} - ${caption}`), marginX + 3, y + boxH + 5.2, { maxWidth: contentW - 6 });
    return y + boxH + 13;
  };

  const addPara = (y: number, text: string, boldPrefix?: string): number => {
    const full = boldPrefix ? `${boldPrefix} ${text}` : text;
    const lines = doc.splitTextToSize(pdfSafeText(full), contentW);
    y = ensureSpace(doc, y, lines.length * 4.2 + 3);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.6);
    doc.setTextColor(...SLATE);
    doc.text(lines, marginX, y);
    return y + lines.length * 4.2 + 2.5;
  };

  // Page 2: Table of Contents
  doc.addPage();
  let y = drawSectionHeading(doc, 20, 'Índice Geral', 'Sumário — 12 Capítulos');
  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    styles: { fontSize: 8.4, cellPadding: 3, textColor: DEEP, lineColor: BORDER, lineWidth: 0.15 },
    headStyles: { fillColor: NAVY, textColor: WHITE, fontSize: 8 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: { 0: { cellWidth: 16, halign: 'center', fontStyle: 'bold', textColor: BLUE } },
    head: [['Cap.', 'Título do Capítulo']],
    body: chapters.map((c) => [c.num, pdfSafeText(c.title)]),
  });
  y = getLastTableY(doc, y + 60) + 10;

  // Cap 01
  y = drawSectionHeading(doc, y, 'Capítulo 01', 'Apresentação e Primeiros Passos');
  y = addPara(
    y,
    'O SYGMA FIRE COMPLIANCE AI foi desenvolvido pela SYGMA AIS — Artificial Intelligence Systems, sob direção técnica do Prof. Sérgio Araújo, para apoiar engenheiros autônomos, projetistas, consultorias, indústrias, hospitais, hotéis, condomínios e administradoras de edificações no Brasil.'
  );
  y = addPara(
    y,
    '1. Cadastrar organização, clientes e edificações -> 2. Importar plantas PDF, DXF ou imagens -> 3. Calibrar escala e editar no CAD 2D -> 4. Avaliar riscos, auditar no SYGMA AI e exportar relatórios PDF, DXF, DOCX, XLSX e CSV.',
    'Fluxo recomendado:'
  );
  y = addPara(
    y,
    'A barra superior disponibiliza pesquisa global (Ctrl+K), seletor de idiomas (PT-BR, PT-PT, ES, EN), alternância de Modo Dia / Noite e troca rápida de organização ativa.'
  );
  y = await addFigure(y, 1, TECHNICAL_MEDIA.projectAvcbPt.src, TECHNICAL_MEDIA.projectAvcbPt.caption);

  // Cap 02
  y = drawSectionHeading(doc, y, 'Capítulo 02', 'Instalação no Dispositivo e Uso Offline');
  y = addPara(
    y,
    'A plataforma pode ser utilizada diretamente no navegador ou instalada como aplicativo em Windows, macOS, Android e iOS. Todos os cadastros, anexos, plantas importadas, calibrações, edições CAD 2D, avaliações de risco e exportações em PDF funcionam normalmente sem conexão com a internet.'
  );
  y = addPara(
    y,
    'Chrome/Edge: clique em "Instalar app" na barra superior. Android: menu (3 pontos) -> Instalar aplicativo. iPad/iPhone (Safari): Compartilhar -> Adicionar à Tela de Início.'
  );
  y = await addFigure(y, 2, TECHNICAL_MEDIA.operationsCenter.src, TECHNICAL_MEDIA.operationsCenter.caption);

  // Cap 03
  y = drawSectionHeading(doc, y, 'Capítulo 03', 'Acesso, Contas e Segurança');
  y = addPara(
    y,
    'No primeiro uso em um dispositivo novo, o assistente inicial permite criar a primeira organização e a conta do administrador. As senhas exigem mínimo de 8 caracteres e são protegidas com criptografia no dispositivo, nunca sendo armazenadas em texto aberto.'
  );

  // Cap 04
  y = drawSectionHeading(doc, y, 'Capítulo 04', 'Organizações e Perfis de Permissão');
  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    styles: { fontSize: 7.6, cellPadding: 2.2, textColor: DEEP, lineColor: BORDER, lineWidth: 0.15 },
    headStyles: { fillColor: NAVY, textColor: WHITE, fontSize: 7.3 },
    head: [['Categoria de Licença', 'Público-alvo', 'Limite padrão']],
    body: (Object.keys(LICENSE_TIER_INFO) as LicenseTier[]).map((tier) => [
      pdfSafeText(LICENSE_TIER_INFO[tier].label),
      pdfSafeText(LICENSE_TIER_INFO[tier].audience),
      `${LICENSE_TIER_INFO[tier].defaultMaxUsers} usuário(s)`,
    ]),
  });
  y = getLastTableY(doc, y + 25) + 6;

  const rolesOrder: UserRole[] = ['ADMIN', 'ENGENHEIRO_RESPONSAVEL', 'AUDITOR', 'INSPETOR', 'VISUALIZADOR'];
  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    styles: { fontSize: 6.7, cellPadding: 1.6, textColor: DEEP, lineColor: BORDER, lineWidth: 0.15 },
    headStyles: { fillColor: SLATE, textColor: WHITE, fontSize: 6.6 },
    head: [['Área', 'Ação permitida', ...rolesOrder.map((r) => pdfSafeText(ROLE_METADATA[r].shortLabel))]],
    body: PERMISSION_MATRIX_ROWS.map((row) => [
      pdfSafeText(row.domain),
      pdfSafeText(row.label),
      ...rolesOrder.map((r) => (ROLE_PERMISSIONS[r].has(row.key) ? 'SIM' : '-')),
    ]),
  });
  y = getLastTableY(doc, y + 40) + 8;

  // Cap 05
  y = drawSectionHeading(doc, y, 'Capítulo 05', 'Painel Gerencial, Clientes, Edificações e Avaliação de Risco');
  y = addPara(
    y,
    'Cadastre clientes (PJ/PF) e edificações com área, altura, pavimentos, subsolos, ocupação, sistemas declarados, histórico de reformas e anexos. Emita o Passaporte Digital individual em PDF ou abra o módulo Avaliação de Risco & PDF para gerar relatórios técnicos com Matriz 5x5, checklist de 14 sistemas e plano de ação priorizado para uma ou múltiplas edificações.'
  );
  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    styles: { fontSize: 7.2, cellPadding: 1.8, textColor: DEEP, lineColor: BORDER, lineWidth: 0.15 },
    headStyles: { fillColor: NAVY, textColor: WHITE, fontSize: 7 },
    columnStyles: { 0: { cellWidth: 16, halign: 'center', fontStyle: 'bold', textColor: BLUE } },
    head: [['Grupo', 'Descrição da Ocupação']],
    body: OCCUPANCY_GROUPS.map((g) => [g.code, pdfSafeText(g.label.replace(/^Grupo [A-Z]\s*-\s*/i, ''))]),
  });
  y = getLastTableY(doc, y + 36) + 8;

  // Cap 06
  y = drawSectionHeading(doc, y, 'Capítulo 06', 'Importação de Plantas PDF, DXF e Imagens');
  y = addPara(
    y,
    'Aceita PDF vetorial, rasterizado ou híbrido, DXF ASCII e imagens (PNG, JPG, WebP) em fila multi-arquivo com suporte a faixa de páginas, modos de desempenho (Leve/Padrão/Detalhado), deduplicação automática de linhas sobrepostas, cancelamento imediato e cache de renderização de páginas. O arquivo original fica preservado de forma imutável.'
  );
  const pageKeys: PageClassification[] = ['A_VETORIAL', 'B_RASTERIZADO', 'C_HIBRIDO', 'D_TEXTUAL', 'E_TECNICO_DESENHOS'];
  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    styles: { fontSize: 7.5, cellPadding: 2, textColor: DEEP, lineColor: BORDER, lineWidth: 0.15 },
    headStyles: { fillColor: NAVY, textColor: WHITE, fontSize: 7.2 },
    head: [['Código', 'Classificação', 'Recomendação prática']],
    body: pageKeys.map((k) => [
      pdfSafeText(PAGE_CLASSIFICATION_META[k].code),
      pdfSafeText(PAGE_CLASSIFICATION_META[k].label),
      pdfSafeText(
        k === 'A_VETORIAL'
          ? 'Permite Snap direto nos vetores extraídos.'
          : k === 'B_RASTERIZADO'
          ? 'Use 200-300 DPI e calibre por Múltiplas Dimensões.'
          : k === 'C_HIBRIDO'
          ? 'Confira calibração nos eixos X e Y.'
          : k === 'D_TEXTUAL'
          ? 'Ideal para memoriais e quadros de áreas.'
          : 'Prancha completa com carimbo e notas técnicas.'
      ),
    ]),
  });
  y = getLastTableY(doc, y + 26) + 8;
  y = await addFigure(y, 3, TECHNICAL_MEDIA.bimPipingCutaway.src, TECHNICAL_MEDIA.bimPipingCutaway.caption);

  // Cap 07
  y = drawSectionHeading(doc, y, 'Capítulo 07', 'Calibração de Escala e Medições de Precisão');
  y = addPara(
    y,
    'Disponibiliza 4 métodos de calibração (Escala declarada, Cota conhecida, 2 Pontos e Múltiplas dimensões por mínimos quadrados com cálculo de incerteza ±%) em 5 unidades (mm, cm, m, in, ft). Permite medições lineares, ângulo (°), área, perímetro, largura de porta, corredor e distância entre equipamentos. Discrepâncias entre cota escrita e geometria são sempre alertadas para decisão manual do engenheiro.'
  );

  // Cap 08
  y = drawSectionHeading(doc, y, 'Capítulo 08', 'Editor CAD 2D, Cobertura, Rotas e Exportação');
  y = addPara(
    y,
    `5 modos de visualização (Original, Vetorizado, Reconhecido, Analisado, Corrigido), ferramentas completas de desenho e edição (Linha, Polilinha, Retângulo, Círculo, Arco, Polígono, Hachura, Texto, Cota, Símbolo; Mover, Copiar, Rotacionar, Escalar, Espelhar, Offset, Desfazer/Refazer), ${STANDARD_FIRE_SYMBOLS.length} símbolos padronizados em ${SYMBOL_GROUPS.length} grupos (A–H), sobreposição geométrica de cobertura (apoio visual), rotas de fuga com rota alternativa/gargalo e exportações DXF R12, CSV, JSON, PNG e PDF em escala.`
  );
  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    styles: { fontSize: 7.4, cellPadding: 1.9, textColor: DEEP, lineColor: BORDER, lineWidth: 0.15 },
    headStyles: { fillColor: NAVY, textColor: WHITE, fontSize: 7.1 },
    head: [['Grupo', 'Categoria de Símbolos', 'Qtd.']],
    body: SYMBOL_GROUPS.map((g) => [
      `Grupo ${g.code}`,
      pdfSafeText(g.label),
      String(STANDARD_FIRE_SYMBOLS.filter((s) => s.group === g.key).length),
    ]),
  });
  y = getLastTableY(doc, y + 26) + 6;

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    styles: { fontSize: 7.2, cellPadding: 1.7, textColor: DEEP, lineColor: BORDER, lineWidth: 0.15 },
    headStyles: { fillColor: SLATE, textColor: WHITE, fontSize: 7 },
    columnStyles: { 0: { cellWidth: 42, fontStyle: 'bold' } },
    head: [['Atalho', 'Função no Editor CAD 2D']],
    body: shortcuts.map((s) => [pdfSafeText(s.key), pdfSafeText(s.action)]),
  });
  y = getLastTableY(doc, y + 36) + 8;
  y = await addFigure(y, 4, TECHNICAL_MEDIA.cadDesignDesk.src, TECHNICAL_MEDIA.cadDesignDesk.caption);

  // Cap 09
  y = drawSectionHeading(doc, y, 'Capítulo 09', 'Faixas de Confiança e Comparador Multi-Planta');
  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    styles: { fontSize: 7.4, cellPadding: 2, textColor: DEEP, lineColor: BORDER, lineWidth: 0.15 },
    headStyles: { fillColor: NAVY, textColor: WHITE, fontSize: 7.1 },
    head: [['Faixa', 'Classificação', 'Tratamento recomendado', 'Validação em lote']],
    body: CONFIDENCE_TIERS.map((tier) => [
      pdfSafeText(tier.rangeLabel),
      pdfSafeText(tier.title),
      pdfSafeText(tier.treatment),
      tier.allowBatchValidate ? 'Permitida' : 'Somente individual',
    ]),
  });
  y = getLastTableY(doc, y + 22) + 4;
  y = addPara(y, CONFIDENCE_DISCLAIMER);
  y = addPara(
    y,
    'O Comparador Multi-Planta permite sobrepor duas revisões (ex.: Rev.00 x Rev.01) ajustando deslocamento X/Y, rotação, escala e transparência para identificar alterações.'
  );

  // Cap 10
  y = drawSectionHeading(doc, y, 'Capítulo 10', 'SYGMA AI · Análise Inteligente de Projetos');
  y = addPara(
    y,
    'Reúne Central de Documentos multidisciplinar, auditoria técnica com gravidades, cruzamento automático Memorial x Planta, memórias de cálculo reproduzíveis, pré-auditoria para protocolo no Corpo de Bombeiros, assistente normativo conversacional (requer internet) e 8 modelos oficiais de relatório em PDF, DOCX e XLSX.'
  );
  y = await addFigure(y, 5, TECHNICAL_MEDIA.detectionAlarmZones.src, TECHNICAL_MEDIA.detectionAlarmZones.caption);

  // Cap 11
  y = drawSectionHeading(doc, y, 'Capítulo 11', 'Referencial Normativo Brasileiro — 27 UFs');
  y = addPara(y, NORMATIVE_HIERARCHY_NOTE);
  if (includeStateTable) {
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      styles: { fontSize: 6.7, cellPadding: 1.5, textColor: DEEP, lineColor: BORDER, lineWidth: 0.15 },
      headStyles: { fillColor: NAVY, textColor: WHITE, fontSize: 6.7 },
      columnStyles: { 0: { cellWidth: 11, fontStyle: 'bold', halign: 'center' } },
      head: [['UF', 'Estado', 'Órgão', 'Prefixo', 'Licenciamento Usual']],
      body: BRAZIL_STATES.map((st) => [
        st.uf,
        pdfSafeText(st.name),
        pdfSafeText(st.agency),
        pdfSafeText(st.normPrefix),
        pdfSafeText(st.typicalLicenseTerms),
      ]),
    });
    y = getLastTableY(doc, y + 40) + 8;
  }

  // Cap 12
  y = drawSectionHeading(doc, y, 'Capítulo 12', 'Backup, LGPD, Dúvidas Frequentes e Glossário');
  y = addPara(
    y,
    'Realize backups periódicos (.json) verificados em Backup & Auditoria. Arquivos corrompidos ou adulterados são bloqueados antes da restauração. Utilize a exportação LGPD para portabilidade sem credenciais de senha.'
  );
  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    styles: { fontSize: 7.2, cellPadding: 2, textColor: DEEP, lineColor: BORDER, lineWidth: 0.15 },
    headStyles: { fillColor: NAVY, textColor: WHITE, fontSize: 7 },
    columnStyles: { 0: { cellWidth: 66, fontStyle: 'bold' } },
    head: [['Pergunta Frequente', 'Resposta']],
    body: faq.map((f) => [pdfSafeText(f.q), pdfSafeText(f.a)]),
  });
  y = getLastTableY(doc, y + 30) + 6;

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    styles: { fontSize: 7.2, cellPadding: 1.8, textColor: DEEP, lineColor: BORDER, lineWidth: 0.15 },
    headStyles: { fillColor: SLATE, textColor: WHITE, fontSize: 7 },
    columnStyles: { 0: { cellWidth: 44, fontStyle: 'bold' } },
    head: [['Termo', 'Significado Prático']],
    body: glossary.map((g) => [pdfSafeText(g.term), pdfSafeText(g.desc)]),
  });

  stampRunningChrome(doc, {
    title: 'Manual Oficial de Uso · Rev. 02',
    code: 'MAN-SYGMA-FC-002',
    orgName,
    dateStr,
    skipFirstPage: true,
  });

  const fileName = `manual_sygma_fire_compliance_rev02_${new Date().toISOString().slice(0, 10)}.pdf`;
  downloadPdfDoc(doc, fileName);
  return fileName;
}

/* ============================================================================
 * 4. CAD 2D BLUEPRINT SHEET PDF (FireCadWorkbench)
 * ============================================================================ */
export async function generateCadSheetPdf(params: {
  imageDataUrl: string;
  drawing: DrawingRecord;
  page: DrawingPageWorkState;
  scaleText: string;
  entities: SfddmEntity[];
  includeSummaryPage?: boolean;
}): Promise<string> {
  const { imageDataUrl, drawing, page, scaleText, entities, includeSummaryPage = true } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth(); // 297
  const pageH = doc.internal.pageSize.getHeight(); // 210
  const m = 8;
  const dateStr = new Date().toLocaleDateString('pt-BR');

  // Outer ABNT-style frame
  doc.setDrawColor(...DEEP);
  doc.setLineWidth(0.7);
  doc.rect(m, m, pageW - m * 2, pageH - m * 2);

  const stampH = 22;
  const drawAreaW = pageW - m * 2 - 4;
  const drawAreaH = pageH - m * 2 - stampH - 4;

  const img = await loadImageForPdf(imageDataUrl, 'PNG', 2200);
  if (img) {
    const ratio = img.width / img.height;
    let dw = drawAreaW;
    let dh = dw / ratio;
    if (dh > drawAreaH) {
      dh = drawAreaH;
      dw = dh * ratio;
    }
    doc.addImage(
      img.dataUrl,
      img.format,
      m + 2 + (drawAreaW - dw) / 2,
      m + 2 + (drawAreaH - dh) / 2,
      dw,
      dh
    );
  }

  // Title block / Carimbo at bottom
  const sy = pageH - m - stampH;
  doc.setFillColor(...SOFT);
  doc.setDrawColor(...DEEP);
  doc.setLineWidth(0.45);
  doc.rect(m, sy, pageW - m * 2, stampH, 'FD');

  doc.setFillColor(...NAVY);
  doc.rect(m, sy, 66, stampH, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...WHITE);
  doc.text('SYGMA FIRE COMPLIANCE AI', m + 4, sy + 8.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.6);
  doc.setTextColor(125, 211, 252);
  doc.text('SYGMA AIS · Prof. Sérgio Araújo', m + 4, sy + 13.5);
  doc.text('Prancha CAD 2D / Segurança Incêndio', m + 4, sy + 18);

  const cells = [
    { x: m + 66, w: 82, k: 'ARQUIVO / DISCIPLINA', v: `${drawing.fileName} · ${drawing.discipline}` },
    { x: m + 148, w: 46, k: 'PAVIMENTO / FOLHA', v: `${page.floorLabel} (Pág. ${page.originalPageNumber})` },
    { x: m + 194, w: 30, k: 'FORMATO / ESC.', v: `${page.sheetFormat} · ${scaleText || 'S/E'}` },
    { x: m + 224, w: 24, k: 'REVISÃO', v: drawing.revision },
    { x: m + 248, w: pageW - m - (m + 248), k: 'DATA', v: dateStr },
  ];
  for (const c of cells) {
    doc.setDrawColor(...DEEP);
    doc.setLineWidth(0.3);
    doc.line(c.x, sy, c.x, sy + stampH);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.9);
    doc.setTextColor(...BLUE);
    doc.text(pdfSafeText(c.k), c.x + 2.5, sy + 6);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(...DEEP);
    doc.text(pdfSafeText(c.v), c.x + 2.5, sy + 12.2, { maxWidth: c.w - 5 });
  }
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(5.8);
  doc.setTextColor(...MUTED);
  doc.text(
    pdfSafeText(
      page.calibration
        ? `Calibração: ${page.calibration.method} · Unidade: ${page.calibration.unit} · Incerteza est.: +/- ${page.calibration.uncertaintyPercent.toFixed(2)}%`
        : 'ATENÇÃO: folha sem calibração de escala confirmada.'
    ),
    m + 68.5,
    sy + 19
  );

  // Page 2: Quantitativo de Símbolos e Medições
  const symbols = entities.filter((e) => e.geomType === 'SYMBOL');
  const dims = entities.filter((e) => e.geomType === 'DIMENSION' || e.geomType === 'ANGLE_DIM');
  if (includeSummaryPage && (symbols.length > 0 || dims.length > 0)) {
    doc.addPage('a4', 'portrait');
    let y = drawSectionHeading(
      doc,
      20,
      `Prancha ${page.floorLabel} · ${drawing.revision}`,
      'Resumo de Símbolos e Medições da Prancha'
    );
    if (symbols.length > 0) {
      autoTable(doc, {
        startY: y,
        margin: { left: 14, right: 14 },
        styles: { fontSize: 7.4, cellPadding: 2, textColor: DEEP, lineColor: BORDER, lineWidth: 0.15 },
        headStyles: { fillColor: NAVY, textColor: WHITE, fontSize: 7.1 },
        head: [['Código', 'Símbolo', 'Grupo', 'Origem', 'Confiança', 'Validação']],
        body: symbols.map((s) => [
          pdfSafeText(s.symbolCode || '-'),
          pdfSafeText(s.symbolName || s.text || 'Símbolo'),
          pdfSafeText(s.symbolGroup || '-'),
          pdfSafeText(s.originLayer),
          `${Math.round(s.confidence)}%`,
          pdfSafeText(s.validationStatus),
        ]),
      });
      y = getLastTableY(doc, y + 30) + 8;
    }
    if (dims.length > 0) {
      autoTable(doc, {
        startY: y,
        margin: { left: 14, right: 14 },
        styles: { fontSize: 7.4, cellPadding: 2, textColor: DEEP, lineColor: BORDER, lineWidth: 0.15 },
        headStyles: { fillColor: SLATE, textColor: WHITE, fontSize: 7.1 },
        head: [['Tipo', 'Rótulo / Texto', 'Camada', 'Validação']],
        body: dims.map((d) => [
          pdfSafeText(d.geomType),
          pdfSafeText(d.text || d.notes || '-'),
          pdfSafeText(d.layerId),
          pdfSafeText(d.validationStatus),
        ]),
      });
    }
    stampRunningChrome(doc, {
      title: `Prancha CAD · ${drawing.fileName}`,
      code: `${drawing.revision} · P${page.originalPageNumber}`,
      orgName: 'SYGMA AIS',
      dateStr,
      skipFirstPage: true,
    });
  }

  const base = drawing.fileName.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_-]/g, '_');
  const fileName = `sygma_prancha_${base}_p${page.originalPageNumber}_${new Date().toISOString().slice(0, 10)}.pdf`;
  downloadPdfDoc(doc, fileName);
  return fileName;
}

/* ============================================================================
 * 5. SYGMA AI TECHNICAL REPORTS & PRE-AUDIT PROTOCOL PDFs
 * ============================================================================ */
export interface GenericPdfSection {
  heading: string;
  paragraphs?: string[];
  table?: {
    headers: string[];
    rows: string[][];
  };
}

export async function generateStructuredReportPdf(params: {
  title: string;
  subtitle: string;
  code: string;
  revision: string;
  orgName: string;
  authorName: string;
  authorReg?: string;
  includeCover: boolean;
  kpis?: Array<{ label: string; value: string }>;
  sections: GenericPdfSection[];
  disclaimer: string;
  fileName: string;
}): Promise<string> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const dateStr = new Date().toLocaleDateString('pt-BR');
  const marginX = 14;
  const contentW = doc.internal.pageSize.getWidth() - marginX * 2;

  if (params.includeCover) {
    await drawCoverPage(doc, {
      kicker: 'SYGMA AI · Auditoria Técnica de Projetos Contra Incêndio',
      title: params.title,
      subtitle: params.subtitle,
      code: params.code,
      revision: params.revision,
      dateStr,
      orgName: params.orgName,
      authorName: params.authorName,
      authorReg: params.authorReg,
      kpis: params.kpis,
      disclaimer: params.disclaimer,
    });
    doc.addPage();
  }

  let y = 20;
  if (!params.includeCover) {
    y = drawSectionHeading(doc, y, `${params.code} · ${params.revision}`, params.title);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.4);
    doc.setTextColor(...SLATE);
    doc.text(pdfSafeText(params.subtitle), marginX, y, { maxWidth: contentW });
    y += 7;
  }

  for (let i = 0; i < params.sections.length; i++) {
    const sec = params.sections[i];
    y = drawSectionHeading(doc, y, `Seção ${String(i + 1).padStart(2, '0')}`, sec.heading);

    if (sec.paragraphs) {
      for (const p of sec.paragraphs) {
        if (!p.trim()) continue;
        const lines = doc.splitTextToSize(pdfSafeText(p), contentW);
        y = ensureSpace(doc, y, lines.length * 4 + 3);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.2);
        doc.setTextColor(...SLATE);
        doc.text(lines, marginX, y);
        y += lines.length * 4 + 2.2;
      }
    }

    if (sec.table && sec.table.rows.length > 0) {
      autoTable(doc, {
        startY: y,
        margin: { left: marginX, right: marginX },
        styles: { fontSize: 6.9, cellPadding: 1.8, textColor: DEEP, lineColor: BORDER, lineWidth: 0.15 },
        headStyles: { fillColor: NAVY, textColor: WHITE, fontStyle: 'bold', fontSize: 6.8 },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        head: [sec.table.headers.map((h) => pdfSafeText(h))],
        body: sec.table.rows.map((r) => r.map((cell) => pdfSafeText(cell))),
      });
      y = getLastTableY(doc, y + 24) + 7;
    } else if (sec.table) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.5);
      doc.setTextColor(...MUTED);
      doc.text('Nenhum item registrado nesta seção.', marginX, y + 2);
      y += 8;
    }
  }

  // Disclaimer footer box
  y = ensureSpace(doc, y, 22);
  const discLines = doc.splitTextToSize(pdfSafeText(params.disclaimer), contentW - 8);
  const dh = discLines.length * 3.5 + 6;
  doc.setFillColor(255, 251, 235);
  doc.setDrawColor(253, 230, 138);
  doc.roundedRect(marginX, y, contentW, dh, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(120, 53, 15);
  doc.text(discLines, marginX + 4, y + 4.5);

  stampRunningChrome(doc, {
    title: params.title,
    code: params.code,
    orgName: params.orgName,
    dateStr,
    skipFirstPage: params.includeCover,
  });

  downloadPdfDoc(doc, params.fileName);
  return params.fileName;
}
