/**
 * High-Precision Scale, Unit Conversion, Measurement, Snap & Evacuation Route Graph Engine
 * Internal geometry maintains full IEEE-754 double precision; rounding happens only at display.
 */

import type {
  CalibrationSegment,
  DiscrepancyAlert,
  NormPt,
  PageScaleCalibration,
  ScaleUnit,
  SfddmEntity,
  SnapHit,
} from './types';

export const SCALE_UNITS: ReadonlyArray<{
  unit: ScaleUnit;
  label: string;
  metersPerUnit: number;
  decimals: number;
  areaSuffix: string;
}> = [
  { unit: 'mm', label: 'Milímetros (mm)', metersPerUnit: 0.001, decimals: 1, areaSuffix: 'mm²' },
  { unit: 'cm', label: 'Centímetros (cm)', metersPerUnit: 0.01, decimals: 1, areaSuffix: 'cm²' },
  { unit: 'm', label: 'Metros (m)', metersPerUnit: 1, decimals: 3, areaSuffix: 'm²' },
  { unit: 'in', label: 'Polegadas (in)', metersPerUnit: 0.0254, decimals: 2, areaSuffix: 'in²' },
  { unit: 'ft', label: 'Pés (ft)', metersPerUnit: 0.3048, decimals: 2, areaSuffix: 'ft²' },
];

const UNIT_MAP: Record<ScaleUnit, (typeof SCALE_UNITS)[number]> = {
  mm: SCALE_UNITS[0],
  cm: SCALE_UNITS[1],
  m: SCALE_UNITS[2],
  in: SCALE_UNITS[3],
  ft: SCALE_UNITS[4],
};

export function valueToMeters(val: number, unit: ScaleUnit): number {
  return val * UNIT_MAP[unit].metersPerUnit;
}

export function metersToValue(meters: number, unit: ScaleUnit): number {
  return meters / UNIT_MAP[unit].metersPerUnit;
}

export function formatDistance(meters: number | null | undefined, unit: ScaleUnit, customDecimals?: number): string {
  if (meters === null || meters === undefined || !Number.isFinite(meters)) return '— (sem escala)';
  const meta = UNIT_MAP[unit];
  const converted = metersToValue(meters, unit);
  const dec = customDecimals ?? meta.decimals;
  return `${converted.toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec })} ${unit}`;
}

export function formatAreaUnit(areaM2: number | null | undefined, unit: ScaleUnit): string {
  if (areaM2 === null || areaM2 === undefined || !Number.isFinite(areaM2)) return '— (sem escala)';
  const meta = UNIT_MAP[unit];
  const factor = meta.metersPerUnit * meta.metersPerUnit;
  const converted = areaM2 / factor;
  const dec = unit === 'm' || unit === 'ft' ? 2 : 0;
  return `${converted.toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec })} ${meta.areaSuffix}`;
}

/**
 * Isotropic distance in units of "normalized page width" (so X and Y share equal metric scaling).
 */
export function isoDistNorm(a: NormPt, b: NormPt, aspectRatio: number): number {
  const dx = b.x - a.x;
  const dy = (b.y - a.y) / Math.max(0.0001, aspectRatio);
  return Math.hypot(dx, dy);
}

/**
 * Calibrates from a declared scale ratio (e.g., 100 for 1:100) using exact PDF MediaBox width in mm.
 * 1 PDF point = 25.4 / 72 mm.
 */
export function buildDeclaredScaleCalibration(params: {
  id: string;
  pageNumber: number;
  widthPts: number;
  heightPts: number;
  scaleRatio: number; // e.g. 100 for 1:100
  unit: ScaleUnit;
  verifiedBy: string;
}): PageScaleCalibration {
  const safeRatio = Math.max(1, params.scaleRatio);
  const sheetWidthMeters = (params.widthPts * 25.4) / 72 / 1000;
  const metersPerNormWidth = sheetWidthMeters * safeRatio;
  const aspectRatio = params.widthPts / Math.max(1, params.heightPts);
  return {
    id: params.id,
    pageNumber: params.pageNumber,
    method: 'ESCALA_DECLARADA',
    unit: params.unit,
    pageAspectRatio: aspectRatio,
    metersPerNormWidth,
    declaredScaleRatio: safeRatio,
    segments: [],
    // Declared scale alone carries printing/scaling risk until checked against a known dimension
    uncertaintyPercent: 2.0,
    maxResidualPercent: 0,
    verifiedBy: params.verifiedBy,
    verifiedAt: new Date().toISOString(),
    notes: `Calibrado pela escala nominal 1:${safeRatio} (folha ${(sheetWidthMeters * 1000).toFixed(0)} mm). Recomenda-se conferir com ao menos uma cota real.`,
    discrepancies: [],
  };
}

/**
 * Calibrates from 1 segment (2-point or known cota) or N segments (weighted least-squares multi-dimension).
 * Computes real residual and uncertainty percentage!
 */
export function buildSegmentCalibration(params: {
  id: string;
  pageNumber: number;
  method: 'DOIS_PONTOS' | 'COTA_CONHECIDA' | 'MULTIPLAS_DIMENSOES';
  widthPts: number;
  heightPts: number;
  unit: ScaleUnit;
  segments: CalibrationSegment[];
  dpi?: number;
  verifiedBy: string;
  notes?: string;
}): PageScaleCalibration {
  const aspectRatio = params.widthPts / Math.max(1, params.heightPts);
  const valid = params.segments.filter((s) => s.realMeters > 0 && isoDistNorm(s.pointA, s.pointB, aspectRatio) > 0.0005);
  if (valid.length === 0) {
    throw new Error('Selecione ao menos dois pontos distintos com distância real positiva.');
  }

  // Least-squares fit minimizing sum((d_iso * k - realMeters)^2) => k = sum(d_iso * real) / sum(d_iso^2)
  let num = 0;
  let den = 0;
  for (const s of valid) {
    const d = isoDistNorm(s.pointA, s.pointB, aspectRatio);
    num += d * s.realMeters;
    den += d * d;
  }
  const metersPerNormWidth = num / den;

  // Pixel click picking error (±1.5 px at raster width)
  const approxPxWidth = ((params.widthPts / 72) * (params.dpi ?? 150));
  const avgIso = valid.reduce((a, s) => a + isoDistNorm(s.pointA, s.pointB, aspectRatio), 0) / valid.length;
  const pickUncertaintyPct = Math.min(10, (1.5 / Math.max(10, avgIso * approxPxWidth)) * 100);

  let maxResidualPct = 0;
  let sqResidualSum = 0;
  if (valid.length > 1) {
    for (const s of valid) {
      const pred = isoDistNorm(s.pointA, s.pointB, aspectRatio) * metersPerNormWidth;
      const errPct = (Math.abs(pred - s.realMeters) / s.realMeters) * 100;
      if (errPct > maxResidualPct) maxResidualPct = errPct;
      sqResidualSum += errPct * errPct;
    }
  }
  const rmsResidualPct = valid.length > 1 ? Math.sqrt(sqResidualSum / valid.length) : 0;
  const totalUncertaintyPct = Number(Math.max(0.15, Math.hypot(pickUncertaintyPct, rmsResidualPct)).toFixed(2));

  const sheetWidthMeters = (params.widthPts * 25.4) / 72 / 1000;
  const estScaleRatio = sheetWidthMeters > 0 ? Math.round(metersPerNormWidth / sheetWidthMeters) : null;

  return {
    id: params.id,
    pageNumber: params.pageNumber,
    method: params.method,
    unit: params.unit,
    pageAspectRatio: aspectRatio,
    metersPerNormWidth,
    declaredScaleRatio: estScaleRatio,
    segments: valid,
    uncertaintyPercent: totalUncertaintyPct,
    maxResidualPercent: Number(maxResidualPct.toFixed(2)),
    verifiedBy: params.verifiedBy,
    verifiedAt: new Date().toISOString(),
    notes:
      params.notes ??
      (valid.length > 1
        ? `Ajuste por mínimos quadrados com ${valid.length} cotas (resíduo máx. ${maxResidualPct.toFixed(2)}%).`
        : `Calibrado por cota de ${valid[0].realValue} ${valid[0].unit} (escala equiv. ~1:${estScaleRatio ?? 'n/d'}).`),
    discrepancies: [],
  };
}

export function measurePolylineMeters(
  points: NormPt[],
  cal: PageScaleCalibration | null,
  closed = false
): number | null {
  if (!cal || points.length < 2) return null;
  let sumIso = 0;
  for (let i = 0; i < points.length - 1; i++) {
    sumIso += isoDistNorm(points[i], points[i + 1], cal.pageAspectRatio);
  }
  if (closed && points.length >= 3) {
    sumIso += isoDistNorm(points[points.length - 1], points[0], cal.pageAspectRatio);
  }
  return sumIso * cal.metersPerNormWidth;
}

export function measurePolygonAreaM2(
  points: NormPt[],
  cal: PageScaleCalibration | null
): number | null {
  if (!cal || points.length < 3) return null;
  const sx = cal.metersPerNormWidth;
  const sy = cal.metersPerNormWidth / Math.max(0.0001, cal.pageAspectRatio);
  let acc = 0;
  for (let i = 0; i < points.length; i++) {
    const p1 = points[i];
    const p2 = points[(i + 1) % points.length];
    acc += p1.x * sx * (p2.y * sy) - p2.x * sx * (p1.y * sy);
  }
  return Math.abs(acc) / 2;
}

/**
 * Computes interior angle (0..180°) at vertex `b` formed by segments `b->a` and `b->c`
 * in isotropic space so aspect ratio never distorts angles!
 */
export function measureAngleDeg(a: NormPt, b: NormPt, c: NormPt, aspectRatio: number): number {
  const safeAr = Math.max(0.0001, aspectRatio);
  const v1x = a.x - b.x;
  const v1y = (a.y - b.y) / safeAr;
  const v2x = c.x - b.x;
  const v2y = (c.y - b.y) / safeAr;
  const m1 = Math.hypot(v1x, v1y);
  const m2 = Math.hypot(v2x, v2y);
  if (m1 < 1e-9 || m2 < 1e-9) return 0;
  const cos = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (m1 * m2)));
  return (Math.acos(cos) * 180) / Math.PI;
}

/**
 * Checks whether a measured distance conflicts with a written cota value (> thresholdPct).
 */
export function checkCotaDiscrepancy(params: {
  id: string;
  pageNumber: number;
  writtenText: string;
  writtenMeters: number;
  measuredMeters: number;
  point: NormPt;
  thresholdPercent?: number;
}): DiscrepancyAlert | null {
  const threshold = params.thresholdPercent ?? 2.0;
  if (params.writtenMeters <= 0 || params.measuredMeters <= 0) return null;
  const diffPct = (Math.abs(params.measuredMeters - params.writtenMeters) / params.writtenMeters) * 100;
  if (diffPct <= threshold) return null;
  return {
    id: params.id,
    pageNumber: params.pageNumber,
    writtenText: params.writtenText,
    writtenMeters: params.writtenMeters,
    measuredMeters: params.measuredMeters,
    diffPercent: Number(diffPct.toFixed(2)),
    status: 'PENDENTE',
    point: params.point,
    note: `Diferença de ${diffPct.toFixed(1)}% entre a cota escrita (${params.writtenMeters.toFixed(3)} m) e a geometria (${params.measuredMeters.toFixed(3)} m). Confirmação manual obrigatória.`,
  };
}

/**
 * Parses a numeric dimension string like "12,50 m", "120 cm", "850 mm", "10'-6\"" or "10.00".
 */
export function parseDimensionToMeters(raw: string, fallbackUnit: ScaleUnit = 'm'): number | null {
  const s = raw.trim().toLowerCase().replace(',', '.');
  const mUnit = s.match(/([\d.]+)\s*(mm|cm|m|in|ft|pol|pé|pés)\b/);
  if (mUnit) {
    const val = Number(mUnit[1]);
    if (!Number.isFinite(val) || val <= 0) return null;
    const u = mUnit[2];
    if (u === 'mm') return val * 0.001;
    if (u === 'cm') return val * 0.01;
    if (u === 'm') return val;
    if (u === 'in' || u === 'pol') return val * 0.0254;
    if (u === 'ft' || u === 'pé' || u === 'pés') return val * 0.3048;
  }
  const plain = s.match(/^\s*([\d.]+)\s*$/);
  if (plain) {
    const val = Number(plain[1]);
    if (Number.isFinite(val) && val > 0) return valueToMeters(val, fallbackUnit);
  }
  return null;
}

/**
 * Orthogonal constraint relative to anchor point.
 */
export function applyOrthoConstraint(anchor: NormPt, cursor: NormPt, aspectRatio: number): NormPt {
  const dx = Math.abs(cursor.x - anchor.x);
  const dy = Math.abs((cursor.y - anchor.y) / Math.max(0.0001, aspectRatio));
  return dx >= dy ? { x: cursor.x, y: anchor.y } : { x: anchor.x, y: cursor.y };
}

/**
 * Real-time CAD Snap against extracted PDF vectors AND user CAD entities + optional grid.
 */
export function findNearestSnap(params: {
  cursor: NormPt;
  entities: SfddmEntity[];
  toleranceNorm: number;
  aspectRatio: number;
  enableObjectSnap: boolean;
  enableGridSnap: boolean;
  gridStepNormX: number;
  gridStepNormY: number;
}): SnapHit | null {
  const { cursor, entities, toleranceNorm, aspectRatio, enableObjectSnap, enableGridSnap } = params;
  let best: SnapHit | null = null;
  let bestDist = toleranceNorm;

  if (enableObjectSnap) {
    // Cap scan gracefully on huge vector sheets while keeping responsiveness crisp
    const maxScan = Math.min(entities.length, 4500);
    for (let i = 0; i < maxScan; i++) {
      const e = entities[i];
      if (e.geomType === 'TEXT' || e.geomType === 'IMAGE_REGION' || e.validationStatus === 'REJEITADO') {
        continue;
      }
      const pts = e.points;
      if (!pts || pts.length === 0) continue;

      if (e.geomType === 'RECT' && pts.length >= 2) {
        const [p0, p1] = pts;
        const corners: NormPt[] = [
          { x: p0.x, y: p0.y },
          { x: p1.x, y: p0.y },
          { x: p1.x, y: p1.y },
          { x: p0.x, y: p1.y },
        ];
        for (const c of corners) {
          const d = isoDistNorm(cursor, c, aspectRatio);
          if (d < bestDist) {
            bestDist = d;
            best = { point: c, kind: 'ENDPOINT', entityId: e.id };
          }
        }
        const mid: NormPt = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
        const dm = isoDistNorm(cursor, mid, aspectRatio);
        if (dm < bestDist * 0.9) {
          bestDist = dm;
          best = { point: mid, kind: 'CENTER', entityId: e.id };
        }
        continue;
      }

      if ((e.geomType === 'CIRCLE' || e.geomType === 'SYMBOL' || e.geomType === 'EVAC_NODE') && pts.length >= 1) {
        const d = isoDistNorm(cursor, pts[0], aspectRatio);
        if (d < bestDist) {
          bestDist = d;
          best = { point: pts[0], kind: 'CENTER', entityId: e.id };
        }
        continue;
      }

      for (let j = 0; j < pts.length; j++) {
        const p = pts[j];
        const d = isoDistNorm(cursor, p, aspectRatio);
        if (d < bestDist) {
          bestDist = d;
          best = { point: p, kind: 'ENDPOINT', entityId: e.id };
        }
        if (j < pts.length - 1) {
          const q = pts[j + 1];
          const mid: NormPt = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
          const dm = isoDistNorm(cursor, mid, aspectRatio);
          if (dm < bestDist * 0.92) {
            bestDist = dm;
            best = { point: mid, kind: 'MIDPOINT', entityId: e.id };
          }
        }
      }
    }
  }

  if (best) return best;

  if (enableGridSnap && params.gridStepNormX > 0 && params.gridStepNormY > 0) {
    const gx = Math.round(cursor.x / params.gridStepNormX) * params.gridStepNormX;
    const gy = Math.round(cursor.y / params.gridStepNormY) * params.gridStepNormY;
    return { point: { x: Math.max(0, Math.min(1, gx)), y: Math.max(0, Math.min(1, gy)) }, kind: 'GRID' };
  }

  return null;
}

/**
 * CAD Geometry transformations (real editing operations: Move, Rotate, Scale, Mirror, Offset)
 */
export function translateEntity(e: SfddmEntity, dx: number, dy: number): SfddmEntity {
  return {
    ...e,
    points: e.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
    updatedAt: new Date().toISOString(),
  };
}

export function getEntityCentroid(e: SfddmEntity): NormPt {
  if (e.points.length === 0) return { x: 0.5, y: 0.5 };
  const sx = e.points.reduce((a, p) => a + p.x, 0);
  const sy = e.points.reduce((a, p) => a + p.y, 0);
  return { x: sx / e.points.length, y: sy / e.points.length };
}

export function rotateEntityAround(
  e: SfddmEntity,
  center: NormPt,
  angleDeg: number,
  aspectRatio: number
): SfddmEntity {
  const rad = (angleDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const ar = Math.max(0.0001, aspectRatio);
  const nextPts = e.points.map((p) => {
    const vx = p.x - center.x;
    const vy = (p.y - center.y) / ar;
    return {
      x: center.x + vx * c - vy * s,
      y: center.y + (vx * s + vy * c) * ar,
    };
  });
  return {
    ...e,
    points: nextPts,
    rotationDeg: ((e.rotationDeg ?? 0) + angleDeg) % 360,
    updatedAt: new Date().toISOString(),
  };
}

export function scaleEntityAround(e: SfddmEntity, center: NormPt, factor: number): SfddmEntity {
  const safe = Math.max(0.05, Math.min(20, factor));
  return {
    ...e,
    points: e.points.map((p) => ({
      x: center.x + (p.x - center.x) * safe,
      y: center.y + (p.y - center.y) * safe,
    })),
    radiusNorm: e.radiusNorm ? e.radiusNorm * safe : undefined,
    updatedAt: new Date().toISOString(),
  };
}

export function mirrorEntity(e: SfddmEntity, axis: 'H' | 'V', center: NormPt): SfddmEntity {
  return {
    ...e,
    points: e.points.map((p) =>
      axis === 'H'
        ? { x: center.x - (p.x - center.x), y: p.y }
        : { x: p.x, y: center.y - (p.y - center.y) }
    ),
    updatedAt: new Date().toISOString(),
  };
}

export function offsetLineEntity(
  e: SfddmEntity,
  offsetNormIso: number,
  aspectRatio: number
): SfddmEntity | null {
  const ar = Math.max(0.0001, aspectRatio);
  if (e.geomType === 'CIRCLE' && e.radiusNorm) {
    return {
      ...e,
      radiusNorm: Math.max(0.002, e.radiusNorm + offsetNormIso),
      updatedAt: new Date().toISOString(),
    };
  }
  if (e.geomType === 'RECT' && e.points.length >= 2) {
    const [a, b] = e.points;
    const minX = Math.min(a.x, b.x) - offsetNormIso;
    const maxX = Math.max(a.x, b.x) + offsetNormIso;
    const minY = Math.min(a.y, b.y) - offsetNormIso * ar;
    const maxY = Math.max(a.y, b.y) + offsetNormIso * ar;
    return {
      ...e,
      points: [
        { x: minX, y: minY },
        { x: maxX, y: maxY },
      ],
      updatedAt: new Date().toISOString(),
    };
  }
  if (e.points.length >= 2) {
    const a = e.points[0];
    const b = e.points[1];
    const dx = b.x - a.x;
    const dy = (b.y - a.y) / ar;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return null;
    const nx = (-dy / len) * offsetNormIso;
    const ny = (dx / len) * offsetNormIso * ar;
    return {
      ...e,
      points: e.points.map((p) => ({ x: p.x + nx, y: p.y + ny })),
      updatedAt: new Date().toISOString(),
    };
  }
  return null;
}

/**
 * Shortest-path Dijkstra on the user/reconstructed evacuation circulation graph.
 */
export interface ShortestRouteResult {
  originId: string;
  exitId: string;
  nodeIds: string[];
  edgeIds: string[];
  totalMeters: number | null;
  totalNormIso: number;
  minWidthMeters: number | null;
  straightLineMeters: number | null;
}

export function computeShortestEvacuationRoute(params: {
  nodes: SfddmEntity[];
  edges: SfddmEntity[];
  originId: string;
  targetExitId?: string;
  cal: PageScaleCalibration | null;
  aspectRatio: number;
  blockedEdgeId?: string;
}): ShortestRouteResult | null {
  const { nodes, edges, originId, targetExitId, cal, aspectRatio, blockedEdgeId } = params;
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const origin = nodeMap.get(originId);
  if (!origin || origin.points.length === 0) return null;

  const adj = new Map<string, Array<{ to: string; edge: SfddmEntity; weight: number }>>();
  for (const e of edges) {
    if (e.id === blockedEdgeId) continue;
    if (!e.evacFromId || !e.evacToId) continue;
    const a = nodeMap.get(e.evacFromId);
    const b = nodeMap.get(e.evacToId);
    if (!a || !b || !a.points[0] || !b.points[0]) continue;
    const w = isoDistNorm(a.points[0], b.points[0], aspectRatio);
    const la = adj.get(a.id) ?? [];
    la.push({ to: b.id, edge: e, weight: w });
    adj.set(a.id, la);
    const lb = adj.get(b.id) ?? [];
    lb.push({ to: a.id, edge: e, weight: w });
    adj.set(b.id, lb);
  }

  const dist = new Map<string, number>();
  const prev = new Map<string, { from: string; edge: SfddmEntity }>();
  const unvisited = new Set(nodes.map((n) => n.id));
  dist.set(originId, 0);

  while (unvisited.size > 0) {
    let cur: string | null = null;
    let best = Infinity;
    for (const id of unvisited) {
      const d = dist.get(id) ?? Infinity;
      if (d < best) {
        best = d;
        cur = id;
      }
    }
    if (!cur || !Number.isFinite(best)) break;
    unvisited.delete(cur);
    for (const nb of adj.get(cur) ?? []) {
      if (!unvisited.has(nb.to)) continue;
      const alt = best + nb.weight;
      if (alt < (dist.get(nb.to) ?? Infinity)) {
        dist.set(nb.to, alt);
        prev.set(nb.to, { from: cur, edge: nb.edge });
      }
    }
  }

  const candidateExits = targetExitId
    ? nodes.filter((n) => n.id === targetExitId)
    : nodes.filter((n) => n.evacNodeKind === 'SAIDA' && n.id !== originId);

  let chosenExit: SfddmEntity | null = null;
  let chosenDist = Infinity;
  for (const ex of candidateExits) {
    const d = dist.get(ex.id) ?? Infinity;
    if (d < chosenDist) {
      chosenDist = d;
      chosenExit = ex;
    }
  }
  if (!chosenExit || !Number.isFinite(chosenDist)) return null;

  const nodeIds: string[] = [];
  const edgeIds: string[] = [];
  let minWidth: number | null = null;
  let step: string | undefined = chosenExit.id;
  while (step) {
    nodeIds.unshift(step);
    const n = nodeMap.get(step);
    if (n?.evacWidthMeters && n.evacWidthMeters > 0) {
      minWidth = minWidth === null ? n.evacWidthMeters : Math.min(minWidth, n.evacWidthMeters);
    }
    const p = prev.get(step);
    if (!p) break;
    edgeIds.unshift(p.edge.id);
    if (p.edge.evacWidthMeters && p.edge.evacWidthMeters > 0) {
      minWidth = minWidth === null ? p.edge.evacWidthMeters : Math.min(minWidth, p.edge.evacWidthMeters);
    }
    step = p.from;
  }

  const straightIso = isoDistNorm(origin.points[0], chosenExit.points[0], aspectRatio);
  return {
    originId,
    exitId: chosenExit.id,
    nodeIds,
    edgeIds,
    totalNormIso: chosenDist,
    totalMeters: cal ? chosenDist * cal.metersPerNormWidth : null,
    minWidthMeters: minWidth,
    straightLineMeters: cal ? straightIso * cal.metersPerNormWidth : null,
  };
}
