/**
 * Deterministic Scale Calibration & CAD Measurement Geometry Engine.
 *
 * Coordinates are stored in normalized unrotated page space: x ∈ [0, 1], y ∈ [0, 1].
 * To preserve isotropic metric distances on rectangular pages (aspectRatio = width / height):
 *   dx_iso = (b.x - a.x)
 *   dy_iso = (b.y - a.y) / aspectRatio
 *   dist_iso = sqrt(dx_iso^2 + dy_iso^2)   (measured in units of "page widths")
 *   metersPerNormWidth = realDistanceMeters / dist_iso
 */

import type { CalibrationUnit, NormPoint, NormRect, PageCalibration, ResolutionQuality } from './types';

export function toMeters(value: number, unit: CalibrationUnit): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  switch (unit) {
    case 'mm':
      return value / 1000;
    case 'cm':
      return value / 100;
    case 'm':
      return value;
  }
}

export function fromMeters(meters: number, unit: CalibrationUnit): number {
  switch (unit) {
    case 'mm':
      return meters * 1000;
    case 'cm':
      return meters * 100;
    case 'm':
      return meters;
  }
}

export function formatLength(meters: number | null, unit: CalibrationUnit): string {
  if (meters === null || !Number.isFinite(meters)) {
    return 'Não calibrada';
  }
  const val = fromMeters(meters, unit);
  if (unit === 'mm') return `${val.toFixed(0)} mm`;
  if (unit === 'cm') return `${val.toFixed(1)} cm`;
  return `${val.toFixed(2)} m`;
}

export function formatArea(areaM2: number | null, unit: CalibrationUnit): string {
  if (areaM2 === null || !Number.isFinite(areaM2)) {
    return 'Não calibrada';
  }
  if (unit === 'cm') return `${(areaM2 * 10000).toFixed(0)} cm²`;
  if (unit === 'mm') return `${(areaM2 * 1_000_000).toFixed(0)} mm²`;
  return `${areaM2.toFixed(2)} m²`;
}

export function isotropicDistance(a: NormPoint, b: NormPoint, aspectRatio: number): number {
  const safeRatio = aspectRatio > 0 ? aspectRatio : 1;
  const dx = b.x - a.x;
  const dy = (b.y - a.y) / safeRatio;
  return Math.hypot(dx, dy);
}

export function computeCalibrationFactor(
  pointA: NormPoint,
  pointB: NormPoint,
  realDistanceInput: number,
  unit: CalibrationUnit,
  pageAspectRatio: number
): { realDistanceMeters: number; metersPerNormWidth: number } {
  const realDistanceMeters = toMeters(realDistanceInput, unit);
  if (realDistanceMeters <= 0) {
    throw new Error('Informe uma distância real maior que zero para calibrar a escala.');
  }
  const isoDist = isotropicDistance(pointA, pointB, pageAspectRatio);
  if (isoDist < 0.002) {
    throw new Error('Os dois pontos de calibração estão muito próximos. Selecione uma cota maior para precisão adequada.');
  }
  return {
    realDistanceMeters,
    metersPerNormWidth: realDistanceMeters / isoDist,
  };
}

export function pointInRect(pt: NormPoint, rect: NormRect): boolean {
  return pt.x >= rect.x && pt.x <= rect.x + rect.w && pt.y >= rect.y && pt.y <= rect.y + rect.h;
}

/**
 * Resolves the most specific calibration applicable to a set of measurement points:
 * region-specific calibration takes precedence over full-page calibration.
 */
export function resolveCalibrationForPoints(
  points: NormPoint[],
  pageCalibrations: PageCalibration[]
): PageCalibration | null {
  if (pageCalibrations.length === 0) return null;
  if (points.length > 0) {
    const centroid: NormPoint = {
      x: points.reduce((s, p) => s + p.x, 0) / points.length,
      y: points.reduce((s, p) => s + p.y, 0) / points.length,
    };
    const regionMatch = pageCalibrations.find((c) => c.regionRect && pointInRect(centroid, c.regionRect));
    if (regionMatch) return regionMatch;
  }
  return pageCalibrations.find((c) => !c.regionRect) ?? pageCalibrations[0] ?? null;
}

export function computePolylineMeters(
  points: NormPoint[],
  calibration: PageCalibration | null,
  closed = false
): number | null {
  if (!calibration || points.length < 2) return null;
  let totalIso = 0;
  for (let i = 1; i < points.length; i++) {
    totalIso += isotropicDistance(points[i - 1], points[i], calibration.pageAspectRatio);
  }
  if (closed && points.length >= 3) {
    totalIso += isotropicDistance(points[points.length - 1], points[0], calibration.pageAspectRatio);
  }
  return totalIso * calibration.metersPerNormWidth;
}

export function computePolygonAreaM2(
  points: NormPoint[],
  calibration: PageCalibration | null
): number | null {
  if (!calibration || points.length < 3) return null;
  const safeRatio = calibration.pageAspectRatio > 0 ? calibration.pageAspectRatio : 1;
  const scaleX = calibration.metersPerNormWidth;
  const scaleY = calibration.metersPerNormWidth / safeRatio;

  // Shoelace formula directly in meters
  let twiceArea = 0;
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length;
    const xi = points[i].x * scaleX;
    const yi = points[i].y * scaleY;
    const xj = points[j].x * scaleX;
    const yj = points[j].y * scaleY;
    twiceArea += xi * yj - xj * yi;
  }
  return Math.abs(twiceArea) / 2;
}

/**
 * Evaluates visual resolution quality so low-resolution scans are NEVER presented as precise measurements.
 */
export function assessResolutionQuality(pixelWidth: number, pixelHeight: number, isVectorPdf: boolean): ResolutionQuality {
  if (isVectorPdf) return 'ADEQUADA';
  const longest = Math.max(pixelWidth, pixelHeight);
  if (longest >= 1400) return 'ADEQUADA';
  if (longest >= 850) return 'MEDIA';
  return 'BAIXA';
}

export function buildMeasurementValidityNote(
  calibration: PageCalibration | null,
  resolutionQuality: ResolutionQuality
): { isValid: boolean; note: string } {
  if (!calibration) {
    return {
      isValid: false,
      note: 'NÃO VÁLIDA — Planta sem calibração por dimensão conhecida. Calibre a página antes de utilizar esta medida.',
    };
  }
  if (resolutionQuality === 'BAIXA') {
    return {
      isValid: false,
      note: 'PRECISÃO INADEQUADA — Resolução da imagem/digitalização baixa. Conferir cota diretamente no arquivo CAD/original.',
    };
  }
  if (resolutionQuality === 'MEDIA') {
    return {
      isValid: true,
      note: `Calibrada (${calibration.regionLabel}) com resolução média — confirmar cotas críticas no desenho original.`,
    };
  }
  return {
    isValid: true,
    note: `Válida sobre calibração "${calibration.regionLabel}" (${calibration.realDistanceInput} ${calibration.unit} ref.${calibration.nominalScaleRef ? ` · escala nominal ${calibration.nominalScaleRef}` : ''}).`,
  };
}

/**
 * Estimates an equivalent architectural scale ratio (e.g. 1:100) from page physical width in PDF points (72 pt = 1 in = 25.4 mm).
 * Strictly informative — user 2-point calibration always takes precedence.
 */
export function estimateEquivalentScaleLabel(widthPts: number, metersPerNormWidth: number): string {
  if (widthPts <= 0 || metersPerNormWidth <= 0) return '—';
  const paperWidthMeters = (widthPts / 72) * 0.0254;
  if (paperWidthMeters <= 0) return '—';
  const denom = Math.round(metersPerNormWidth / paperWidthMeters);
  if (denom <= 0 || !Number.isFinite(denom)) return '—';
  return `~1:${denom}`;
}

/**
 * Transforms visual viewport clicks back to unrotated normalized page coordinates (0..1) when rotated 0/90/180/270°.
 */
export function detectNominalScalesInText(text: string): string[] {
  const matches = text.match(/(?:esc(?:ala)?\.?\s*[:=]?\s*)?\b1\s*[:/]\s*(25|50|75|100|125|150|200|250|500|1000)\b/gi);
  if (!matches) return [];
  const normalized = new Set<string>();
  for (const m of matches) {
    const num = m.match(/1\s*[:/]\s*(\d+)/);
    if (num?.[1]) {
      normalized.add(`1:${num[1]}`);
    }
  }
  return Array.from(normalized);
}
