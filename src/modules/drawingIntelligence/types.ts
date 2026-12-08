/**
 * Canonical Types — SYGMA FIRE DRAWING INTELLIGENCE
 * SFDDM (SYGMA Fire Digital Drawing Model) & PDF/CAD/Scale/Coverage/Evacuation structures.
 */

export type DrawingSourceFormat = 'PDF' | 'DXF' | 'IMAGE';

/** 5-type automatic PDF page classification */
export type PageClassification =
  | 'A_VETORIAL'
  | 'B_RASTERIZADO'
  | 'C_HIBRIDO'
  | 'D_TEXTUAL'
  | 'E_TECNICO_DESENHOS';

export type SheetFormat = 'A0' | 'A1' | 'A2' | 'A3' | 'A4' | 'CARTA' | 'PERSONALIZADO';

export type SheetOrientation = 'PAISAGEM' | 'RETRATO';

/** 4-origin SFDDM layer separation */
export type SfddmOriginLayer =
  | 'A_ORIGINAL'
  | 'B_RECONHECIDA'
  | 'C_CORRIGIDA'
  | 'D_USUARIO_CAD';

export type SfddmGeomType =
  | 'LINE'
  | 'POLYLINE'
  | 'RECT'
  | 'CIRCLE'
  | 'ARC'
  | 'POLYGON'
  | 'CURVE'
  | 'TEXT'
  | 'DIMENSION'
  | 'HATCH'
  | 'SYMBOL'
  | 'IMAGE_REGION'
  | 'ANGLE_DIM'
  | 'EVAC_NODE'
  | 'EVAC_EDGE';

export type SfddmValidationStatus =
  | 'PENDENTE'
  | 'CONFIRMADO'
  | 'CORRIGIDO'
  | 'REJEITADO';

/** 4-tier operational confidence thresholds (initial operational limits) */
export type ConfidenceTierKey =
  | 'ALTA_LOTE'      // 98–100%
  | 'CONFERENCIA'    // 90–97%
  | 'REVISAO'        // 70–89%
  | 'BLOQUEADA';     // < 70%

export type SemanticTextTag =
  | 'AMBIENTE'
  | 'PAVIMENTO'
  | 'COTA'
  | 'ESCALA'
  | 'DIAMETRO'
  | 'VAZAO'
  | 'PRESSAO'
  | 'EQUIPAMENTO'
  | 'NORMA'
  | 'LEGENDA'
  | 'MATERIAL'
  | 'NOTA'
  | 'TITULO'
  | 'OUTRO';

export type FireSymbolGroup =
  | 'A_SPRINKLERS'
  | 'B_HIDRANTES'
  | 'C_EXTINTORES'
  | 'D_DETECCAO_ALARME'
  | 'E_EMERGENCIA'
  | 'F_CONTROLE_FUMACA'
  | 'G_PROTECAO_PASSIVA'
  | 'H_SISTEMAS_ESPECIAIS';

export type ScaleUnit = 'mm' | 'cm' | 'm' | 'in' | 'ft';

export type CalibrationMethod =
  | 'ESCALA_DECLARADA'
  | 'COTA_CONHECIDA'
  | 'DOIS_PONTOS'
  | 'MULTIPLAS_DIMENSOES';

export type CadViewMode =
  | 'ORIGINAL'
  | 'VETORIZADO'
  | 'RECONHECIDO'
  | 'ANALISADO'
  | 'CORRIGIDO';

export type CadLineType = 'CONTINUOUS' | 'DASHED' | 'DOTTED' | 'DASHDOT';

export type CadTool =
  | 'SELECT'
  | 'PAN'
  | 'ZOOM_WINDOW'
  | 'CROP_AREA'
  | 'CALIBRATE_2PT'
  | 'CALIBRATE_MULTI'
  | 'CALIBRATE_VERIFY'
  | 'MEASURE_LINEAR'
  | 'MEASURE_ANGLE'
  | 'MEASURE_AREA'
  | 'MEASURE_PERIMETER'
  | 'MEASURE_DOOR'
  | 'MEASURE_CORRIDOR'
  | 'MEASURE_DEVICE_DIST'
  | 'DRAW_LINE'
  | 'DRAW_POLYLINE'
  | 'DRAW_RECT'
  | 'DRAW_CIRCLE'
  | 'DRAW_ARC'
  | 'DRAW_POLYGON'
  | 'DRAW_TEXT'
  | 'DRAW_DIMENSION'
  | 'DRAW_HATCH'
  | 'PLACE_SYMBOL'
  | 'EDIT_MOVE'
  | 'EDIT_COPY'
  | 'EDIT_OFFSET'
  | 'EVAC_NODE'
  | 'EVAC_EDGE';

export interface NormPt {
  x: number; // 0..1 relative to unrotated page width
  y: number; // 0..1 relative to unrotated page height
}

export interface NormBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CalibrationSegment {
  id: string;
  label: string;
  pointA: NormPt;
  pointB: NormPt;
  realValue: number;
  unit: ScaleUnit;
  realMeters: number;
  sourceCotaText?: string;
}

export interface DiscrepancyAlert {
  id: string;
  pageNumber: number;
  writtenText: string;
  writtenMeters: number;
  measuredMeters: number;
  diffPercent: number;
  status: 'PENDENTE' | 'USAR_COTA' | 'USAR_GEOMETRIA' | 'REVISAR_PROJETO';
  point: NormPt;
  note: string;
}

export interface PageScaleCalibration {
  id: string;
  pageNumber: number;
  method: CalibrationMethod;
  unit: ScaleUnit;
  pageAspectRatio: number; // width / height
  metersPerNormWidth: number;
  declaredScaleRatio: number | null; // e.g., 100 for 1:100
  segments: CalibrationSegment[];
  /** Estimated relative calibration uncertainty (%) */
  uncertaintyPercent: number;
  /** Max residual across multi-dimension segments (%) */
  maxResidualPercent: number;
  verifiedBy: string;
  verifiedAt: string;
  notes: string;
  discrepancies: DiscrepancyAlert[];
}

export interface DrawingPageWorkState {
  id: string; // Unique page UUID
  originalPageNumber: number; // 1-based immutable reference in original PDF
  displayOrder: number; // 0-based working order
  included: boolean; // False excludes from analysis without touching original
  rotationDeg: 0 | 90 | 180 | 270;
  widthPts: number;
  heightPts: number;
  widthMm: number;
  heightMm: number;
  sheetFormat: SheetFormat;
  orientation: SheetOrientation;
  marginsBox: NormBox; // Detected active drawing area
  titleBlockBox: NormBox | null; // Detected carimbo region (bottom-right)
  cropBox: NormBox | null; // Optional user-selected analysis area
  classification: PageClassification;
  classificationReason: string;
  vectorCount: number;
  textCount: number;
  embeddedImageCount: number;
  declaredScales: string[];
  detectedCotas: string[];
  floorLabel: string;
  disciplineLabel: string;
  resolutionDpi: number;
  thumbnailDataUrl: string;
  extractionMs: number;
  pageHash: string;
  calibration: PageScaleCalibration | null;
}

export interface CadLayerDef {
  id: string;
  name: string;
  color: string;
  visible: boolean;
  locked: boolean;
  lineWidth: number;
  lineType: CadLineType;
}

export interface DrawingRecord {
  id: string;
  organizationId: string;
  projectId: string | null; // Optional link to SYGMA AI project
  buildingId: string | null; // Optional link to Building
  code: string;
  name: string;
  fileName: string;
  mimeType: string;
  format: DrawingSourceFormat;
  sizeBytes: number;
  /** Immutable SHA-256 of the untouched original file */
  originalSha256: string;
  duplicateOfDrawingId: string | null;
  revision: string;
  discipline: string;
  totalPages: number;
  analysisDpi: number;
  lockOriginalBase: boolean;
  pages: DrawingPageWorkState[];
  layers: CadLayerDef[];
  warnings: string[];
  importedBy: string;
  importedAt: string;
  updatedAt: string;
  isDemo?: boolean;
}

export interface DrawingBlobRecord {
  id: string; // Matches DrawingRecord.id — IMMUTABLE original binary
  organizationId: string;
  mimeType: string;
  dataUrl: string;
  savedAt: string;
}

export interface SfddmHistoryEntry {
  at: string;
  by: string;
  action: string;
}

export interface SfddmEntity {
  id: string;
  organizationId: string;
  drawingId: string;
  projectId: string | null;
  buildingId: string | null;
  pageNumber: number; // originalPageNumber
  floorLabel: string;
  originLayer: SfddmOriginLayer;
  geomType: SfddmGeomType;
  layerId: string;
  points: NormPt[]; // Normalized 0..1 coordinates
  radiusNorm?: number; // Normalized to page width (for CIRCLE / ARC / COVERAGE)
  rotationDeg?: number;
  color: string;
  fillColor?: string;
  lineWidth: number;
  lineType: CadLineType;
  text?: string;
  fontSizeNorm?: number;
  fontName?: string;
  semanticTag?: SemanticTextTag;
  symbolCode?: string;
  symbolGroup?: FireSymbolGroup;
  symbolName?: string;
  recognitionSource?: 'PDF_VECTOR' | 'PDF_TEXT' | 'GEOMETRIC_MATCH' | 'CONTEXT_TEXT' | 'AI_VISION' | 'USER_CAD' | 'DXF_IMPORT';
  /** Operational confidence 0..100 */
  confidence: number;
  validationStatus: SfddmValidationStatus;
  validatedBy?: string | null;
  validatedAt?: string | null;
  groupKey?: string; // e.g., color+weight+orientation vector cluster
  orientationTag?: 'H' | 'V' | 'DIAG' | 'CLOSED' | 'POINT';
  /** For evacuation nodes/edges */
  evacNodeKind?: 'ORIGEM' | 'CORREDOR' | 'PORTA' | 'ESCADA' | 'SAIDA';
  evacWidthMeters?: number;
  evacFromId?: string;
  evacToId?: string;
  /** Real measured metadata (stored unrounded internally) */
  measuredValueMeters?: number;
  measuredAreaM2?: number;
  measuredAngleDeg?: number;
  uncertaintyMeters?: number;
  measurementKind?: string;
  notes?: string;
  history: SfddmHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface FireSymbolDef {
  code: string;
  name: string;
  group: FireSymbolGroup;
  shortTag: string;
  color: string;
  /** Keywords used by contextual text matching */
  keywords: string[];
  /** Simple parametric drawing shape rendered on both SVG icons and 2D Canvas */
  shape:
    | 'CIRCLE_CROSS'
    | 'CIRCLE_DOT'
    | 'CIRCLE_RING'
    | 'CIRCLE_S'
    | 'SQUARE_H'
    | 'SQUARE_M'
    | 'SQUARE_FILL'
    | 'TRIANGLE_UP'
    | 'TRIANGLE_DOWN'
    | 'DIAMOND'
    | 'HEXAGON'
    | 'ARROW_EXIT'
    | 'DOOR_PCF'
    | 'VALVE_BOWTIE'
    | 'PUMP_CIRCLE'
    | 'RECT_PANEL'
    | 'WAVE_SIREN'
    | 'FAN_BLADE'
    | 'DAMPER_BOX'
    | 'LIGHT_EMERG'
    | 'WALL_FIRE'
    | 'CUSTOM_SVG';
  customSvgPath?: string;
  isCustom?: boolean;
  authorizedForLibrary?: boolean;
  description: string;
}

export interface CustomSymbolRecord extends FireSymbolDef {
  id: string;
  organizationId: string;
  createdBy: string;
  createdAt: string;
}

export interface CoverageConfig {
  enabled: boolean;
  symbolGroup: FireSymbolGroup | 'ALL';
  radiusMeters: number;
  sourceReference: string;
  showSpacingLines: boolean;
  showOverlap: boolean;
  showUncoveredGrid: boolean;
}

export interface SnapHit {
  point: NormPt;
  kind: 'ENDPOINT' | 'MIDPOINT' | 'CENTER' | 'GRID';
  entityId?: string;
}

export interface DrawingTestResult {
  id: string;
  name: string;
  category: string;
  passed: boolean;
  durationMs: number;
  detail: string;
}
