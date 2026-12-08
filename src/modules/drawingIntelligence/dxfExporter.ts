/**
 * Real ASCII DXF (R12 / AutoCAD & SygmaCADFire2D compatible), JSON SFDDM, and CSV Exporters.
 * Neutralizes spreadsheet formula injection (=, +, -, @) on all CSV cells.
 */

import { triggerFileDownload } from '../../core/sanitize';
import { getConfidenceTier, SEMANTIC_TEXT_META } from './symbolLibrary';
import type { DrawingPageWorkState, DrawingRecord, SfddmEntity } from './types';

function neutralizeCsvCell(val: string | number | null | undefined): string {
  const s = String(val ?? '');
  const trimmed = s.trimStart();
  const safe = /^[=+\-@\t\r]/.test(trimmed) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

function sanitizeDxfText(val: string): string {
  return val
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\r\n]+/g, ' ')
    .slice(0, 240);
}

function hexToAciColor(hex: string): number {
  const h = hex.toLowerCase();
  if (h.includes('dc2626') || h.includes('b91c1c') || h.includes('991b1b') || h.includes('ef4444')) return 1; // Red
  if (h.includes('d97706') || h.includes('f59e0b') || h.includes('b45309')) return 2; // Yellow/Amber
  if (h.includes('15803d') || h.includes('16a34a') || h.includes('047857')) return 3; // Green
  if (h.includes('00b4d8') || h.includes('0284c7') || h.includes('1677a8') || h.includes('0369a1')) return 4; // Cyan/Blue
  if (h.includes('1d4ed8') || h.includes('2563eb')) return 5; // Blue
  if (h.includes('6d28d9') || h.includes('7c3aed')) return 6; // Magenta/Violet
  return 7; // White/Black default
}

/**
 * Generates a real ASCII DXF R12 file readable by AutoCAD, LibreCAD, QCAD, BricsCAD, and SygmaCADFire2D.
 * Uses real calibrated meters when calibration is present, or sheet millimeters otherwise.
 */
export function buildDxfString(params: {
  drawing: DrawingRecord;
  page: DrawingPageWorkState;
  entities: SfddmEntity[];
  includeOriginalVectors?: boolean;
}): string {
  const { drawing, page, entities, includeOriginalVectors = true } = params;
  const cal = page.calibration;
  // Real-world width in meters if calibrated, otherwise physical sheet width in mm
  const worldW = cal ? cal.metersPerNormWidth : page.widthMm;
  const aspectRatio = page.widthPts / Math.max(1, page.heightPts);
  const worldH = worldW / Math.max(0.01, aspectRatio);
  const unitLabel = cal ? 'METROS' : 'MILIMETROS_FOLHA';

  const toX = (nx: number) => (nx * worldW).toFixed(4);
  const toY = (ny: number) => ((1 - ny) * worldH).toFixed(4); // Flip Y back to CAD Y-up

  const out: string[] = [];
  const push = (code: number, val: string | number) => {
    out.push(String(code), String(val));
  };

  // HEADER
  push(0, 'SECTION');
  push(2, 'HEADER');
  push(9, '$ACADVER');
  push(1, 'AC1009'); // DXF R12 universal interoperability
  push(9, '$INSUNITS');
  push(70, cal ? 6 : 4); // 6 = meters, 4 = millimeters
  push(9, '$EXTMIN');
  push(10, 0);
  push(20, 0);
  push(9, '$EXTMAX');
  push(10, worldW.toFixed(4));
  push(20, worldH.toFixed(4));
  push(0, 'ENDSEC');

  // TABLES (LAYERS)
  push(0, 'SECTION');
  push(2, 'TABLES');
  push(0, 'TABLE');
  push(2, 'LAYER');
  push(70, drawing.layers.length + 1);
  for (const layer of drawing.layers) {
    const safeName = sanitizeDxfText(layer.id).replace(/[^A-Za-z0-9_-]/g, '_');
    push(0, 'LAYER');
    push(2, safeName);
    push(70, 0);
    push(62, hexToAciColor(layer.color));
    push(6, layer.lineType === 'CONTINUOUS' ? 'CONTINUOUS' : 'DASHED');
  }
  push(0, 'ENDTAB');
  push(0, 'ENDSEC');

  // ENTITIES
  push(0, 'SECTION');
  push(2, 'ENTITIES');

  // Metadata comment text at bottom-left margin
  push(0, 'TEXT');
  push(8, 'cad-anotacoes');
  push(10, '0');
  push(20, (-worldH * 0.03).toFixed(4));
  push(40, Math.max(0.08, worldH * 0.012).toFixed(4));
  push(1, sanitizeDxfText(`SYGMA FIRE DRAWING INTELLIGENCE | ${drawing.fileName} | Pag ${page.originalPageNumber} | Unid: ${unitLabel}`));

  const filtered = entities.filter((e) => {
    if (e.pageNumber !== page.originalPageNumber) return false;
    if (e.validationStatus === 'REJEITADO') return false;
    if (!includeOriginalVectors && e.originLayer === 'A_ORIGINAL' && e.geomType !== 'TEXT') return false;
    return true;
  });

  for (const e of filtered) {
    const layerName = sanitizeDxfText(e.layerId || '0').replace(/[^A-Za-z0-9_-]/g, '_');
    const aci = hexToAciColor(e.color);

    if (e.geomType === 'LINE' || e.geomType === 'DIMENSION' || e.geomType === 'EVAC_EDGE') {
      if (e.points.length < 2) continue;
      for (let i = 0; i < e.points.length - 1; i++) {
        push(0, 'LINE');
        push(8, layerName);
        push(62, aci);
        push(10, toX(e.points[i].x));
        push(20, toY(e.points[i].y));
        push(11, toX(e.points[i + 1].x));
        push(21, toY(e.points[i + 1].y));
      }
      if (e.text) {
        const mx = (e.points[0].x + e.points[e.points.length - 1].x) / 2;
        const my = (e.points[0].y + e.points[e.points.length - 1].y) / 2;
        push(0, 'TEXT');
        push(8, layerName);
        push(62, aci);
        push(10, toX(mx));
        push(20, toY(my));
        push(40, Math.max(0.12, worldH * 0.014).toFixed(4));
        push(1, sanitizeDxfText(e.text));
      }
    } else if (e.geomType === 'RECT' && e.points.length >= 2) {
      const [a, b] = e.points;
      const corners = [
        [a.x, a.y],
        [b.x, a.y],
        [b.x, b.y],
        [a.x, b.y],
        [a.x, a.y],
      ];
      for (let i = 0; i < 4; i++) {
        push(0, 'LINE');
        push(8, layerName);
        push(62, aci);
        push(10, toX(corners[i][0]));
        push(20, toY(corners[i][1]));
        push(11, toX(corners[i + 1][0]));
        push(21, toY(corners[i + 1][1]));
      }
    } else if (
      (e.geomType === 'POLYLINE' || e.geomType === 'POLYGON' || e.geomType === 'HATCH' || e.geomType === 'ANGLE_DIM') &&
      e.points.length >= 2
    ) {
      const closed = e.geomType === 'POLYGON' || e.geomType === 'HATCH';
      for (let i = 0; i < e.points.length - 1; i++) {
        push(0, 'LINE');
        push(8, layerName);
        push(62, aci);
        push(10, toX(e.points[i].x));
        push(20, toY(e.points[i].y));
        push(11, toX(e.points[i + 1].x));
        push(21, toY(e.points[i + 1].y));
      }
      if (closed && e.points.length >= 3) {
        const last = e.points[e.points.length - 1];
        const first = e.points[0];
        push(0, 'LINE');
        push(8, layerName);
        push(62, aci);
        push(10, toX(last.x));
        push(20, toY(last.y));
        push(11, toX(first.x));
        push(21, toY(first.y));
      }
    } else if (e.geomType === 'CIRCLE' && e.points.length >= 1) {
      push(0, 'CIRCLE');
      push(8, layerName);
      push(62, aci);
      push(10, toX(e.points[0].x));
      push(20, toY(e.points[0].y));
      push(40, Math.max(0.01, (e.radiusNorm ?? 0.02) * worldW).toFixed(4));
    } else if (e.geomType === 'ARC' && e.points.length >= 3) {
      // Export 3-point arc as smooth 16-segment polyline for universal R12 rendering
      const [p0, p1, p2] = e.points;
      const steps = 16;
      for (let s = 0; s < steps; s++) {
        const t0 = s / steps;
        const t1 = (s + 1) / steps;
        const bx = (t: number) => (1 - t) * (1 - t) * p0.x + 2 * (1 - t) * t * p1.x + t * t * p2.x;
        const by = (t: number) => (1 - t) * (1 - t) * p0.y + 2 * (1 - t) * t * p1.y + t * t * p2.y;
        push(0, 'LINE');
        push(8, layerName);
        push(62, aci);
        push(10, toX(bx(t0)));
        push(20, toY(by(t0)));
        push(11, toX(bx(t1)));
        push(21, toY(by(t1)));
      }
    } else if (e.geomType === 'SYMBOL' || e.geomType === 'EVAC_NODE') {
      if (e.points.length < 1) continue;
      const rWorld = Math.max(0.15, worldW * 0.009);
      push(0, 'CIRCLE');
      push(8, layerName);
      push(62, aci);
      push(10, toX(e.points[0].x));
      push(20, toY(e.points[0].y));
      push(40, rWorld.toFixed(4));
      push(0, 'TEXT');
      push(8, layerName);
      push(62, aci);
      push(10, (e.points[0].x * worldW + rWorld * 1.2).toFixed(4));
      push(20, ((1 - e.points[0].y) * worldH).toFixed(4));
      push(40, Math.max(0.1, worldH * 0.012).toFixed(4));
      push(1, sanitizeDxfText(e.symbolCode ? `${e.symbolCode} ${e.text ?? ''}`.trim() : e.text ?? 'NO'));
    } else if (e.geomType === 'TEXT' && e.points.length >= 1 && e.text) {
      push(0, 'TEXT');
      push(8, layerName);
      push(62, aci);
      push(10, toX(e.points[0].x));
      push(20, toY(e.points[0].y));
      push(40, Math.max(0.08, (e.fontSizeNorm ?? 0.01) * worldW).toFixed(4));
      push(1, sanitizeDxfText(e.text));
    }
  }

  push(0, 'ENDSEC');
  push(0, 'EOF');
  return out.join('\n') + '\n';
}

export function downloadDxfFile(params: {
  drawing: DrawingRecord;
  page: DrawingPageWorkState;
  entities: SfddmEntity[];
  includeOriginalVectors?: boolean;
}): void {
  const dxf = buildDxfString(params);
  const safeBase = params.drawing.name.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 48);
  triggerFileDownload(
    dxf,
    `${safeBase}_Pag${params.page.originalPageNumber}_SYGMA_CAD.dxf`,
    'application/dxf;charset=utf-8'
  );
}

export function downloadSfddmJson(drawing: DrawingRecord, entities: SfddmEntity[]): void {
  const payload = {
    schema: 'SFDDM-1.0',
    generator: 'SYGMA FIRE DRAWING INTELLIGENCE',
    exportedAt: new Date().toISOString(),
    drawing: {
      ...drawing,
      pages: drawing.pages.map((p) => ({
        ...p,
        thumbnailDataUrl: p.thumbnailDataUrl ? '[OMITIDA_NO_JSON]' : '',
      })),
    },
    counts: {
      totalEntities: entities.length,
      original: entities.filter((e) => e.originLayer === 'A_ORIGINAL').length,
      reconhecida: entities.filter((e) => e.originLayer === 'B_RECONHECIDA').length,
      corrigida: entities.filter((e) => e.originLayer === 'C_CORRIGIDA').length,
      usuarioCad: entities.filter((e) => e.originLayer === 'D_USUARIO_CAD').length,
    },
    entities,
  };
  const safeBase = drawing.name.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 48);
  triggerFileDownload(
    JSON.stringify(payload, null, 2),
    `${safeBase}_SFDDM.json`,
    'application/json;charset=utf-8'
  );
}

export function downloadEntitiesCsv(drawing: DrawingRecord, entities: SfddmEntity[]): void {
  const header = [
    'ID',
    'Pagina',
    'Pavimento',
    'Origem_SFDDM',
    'Tipo_Geometria',
    'Camada',
    'Classificacao_Semantica',
    'Codigo_Simbolo',
    'Nome_Simbolo',
    'Texto',
    'Confianca_%',
    'Faixa_Confianca',
    'Validacao',
    'Comprimento_m',
    'Area_m2',
    'Angulo_graus',
    'Coord_X_norm',
    'Coord_Y_norm',
  ];
  const rows = entities.map((e) => {
    const tier = getConfidenceTier(e.confidence);
    const pt = e.points[0];
    return [
      e.id,
      e.pageNumber,
      e.floorLabel,
      e.originLayer,
      e.geomType,
      e.layerId,
      e.semanticTag ? SEMANTIC_TEXT_META[e.semanticTag].label : '',
      e.symbolCode ?? '',
      e.symbolName ?? '',
      e.text ?? '',
      e.confidence.toFixed(0),
      tier.rangeLabel,
      e.validationStatus,
      e.measuredValueMeters !== undefined ? e.measuredValueMeters.toFixed(4) : '',
      e.measuredAreaM2 !== undefined ? e.measuredAreaM2.toFixed(4) : '',
      e.measuredAngleDeg !== undefined ? e.measuredAngleDeg.toFixed(2) : '',
      pt ? pt.x.toFixed(5) : '',
      pt ? pt.y.toFixed(5) : '',
    ]
      .map(neutralizeCsvCell)
      .join(';');
  });
  const csv = '\uFEFF' + [header.map(neutralizeCsvCell).join(';'), ...rows].join('\r\n');
  const safeBase = drawing.name.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 48);
  triggerFileDownload(csv, `${safeBase}_entidades_textos.csv`, 'text/csv;charset=utf-8');
}
