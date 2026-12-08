/**
 * Professional Fire Safety Symbol Library (8 categories A–H, 42 standard symbols)
 * + 4-Tier Operational Confidence System (98–100%, 90–97%, 70–89%, <70%)
 * + Safe SVG/Canvas rendering helpers.
 */

import type {
  CadLayerDef,
  ConfidenceTierKey,
  FireSymbolDef,
  FireSymbolGroup,
  PageClassification,
  SemanticTextTag,
} from './types';

export const CONFIDENCE_TIERS: ReadonlyArray<{
  key: ConfidenceTierKey;
  min: number;
  max: number;
  rangeLabel: string;
  title: string;
  treatment: string;
  textColor: string;
  borderColor: string;
  bgColor: string;
  allowBatchValidate: boolean;
  allowAutoCompliance: boolean;
}> = [
  {
    key: 'ALTA_LOTE',
    min: 98,
    max: 100,
    rangeLabel: '98–100%',
    title: 'Alta confiança',
    treatment: 'Permite validação em lote pelo responsável técnico.',
    textColor: '#047857',
    borderColor: '#A7F3D0',
    bgColor: '#ECFDF5',
    allowBatchValidate: true,
    allowAutoCompliance: true,
  },
  {
    key: 'CONFERENCIA',
    min: 90,
    max: 97.999,
    rangeLabel: '90–97%',
    title: 'Conferência recomendada',
    treatment: 'Revisar visualmente antes de confirmar no relatório.',
    textColor: '#0369A1',
    borderColor: '#BAE6FD',
    bgColor: '#F0F9FF',
    allowBatchValidate: false,
    allowAutoCompliance: false,
  },
  {
    key: 'REVISAO',
    min: 70,
    max: 89.999,
    rangeLabel: '70–89%',
    title: 'Revisão do engenheiro',
    treatment: 'Exige confirmação manual individual do projetista.',
    textColor: '#B45309',
    borderColor: '#FDE68A',
    bgColor: '#FFFBEB',
    allowBatchValidate: false,
    allowAutoCompliance: false,
  },
  {
    key: 'BLOQUEADA',
    min: 0,
    max: 69.999,
    rangeLabel: 'Abaixo de 70%',
    title: 'Incerto — bloqueado',
    treatment: 'Não utilizar automaticamente em verificações conclusivas.',
    textColor: '#B91C1C',
    borderColor: '#FECACA',
    bgColor: '#FEF2F2',
    allowBatchValidate: false,
    allowAutoCompliance: false,
  },
];

export const CONFIDENCE_DISCLAIMER =
  'Esses percentuais são limites operacionais iniciais para triagem de revisão, não garantias estatísticas. Valide com o projeto real e calibre conforme o padrão gráfico do escritório.';

export function getConfidenceTier(confidencePct: number) {
  const v = Math.max(0, Math.min(100, Number.isFinite(confidencePct) ? confidencePct : 0));
  if (v >= 98) return CONFIDENCE_TIERS[0];
  if (v >= 90) return CONFIDENCE_TIERS[1];
  if (v >= 70) return CONFIDENCE_TIERS[2];
  return CONFIDENCE_TIERS[3];
}

export const PAGE_CLASSIFICATION_META: Record<
  PageClassification,
  { code: string; label: string; short: string; color: string }
> = {
  A_VETORIAL: {
    code: 'Tipo A',
    label: 'PDF vetorial',
    short: 'Vetorial',
    color: '#047857',
  },
  B_RASTERIZADO: {
    code: 'Tipo B',
    label: 'PDF rasterizado (imagem)',
    short: 'Rasterizado',
    color: '#B45309',
  },
  C_HIBRIDO: {
    code: 'Tipo C',
    label: 'PDF híbrido (vetor + imagem)',
    short: 'Híbrido',
    color: '#0369A1',
  },
  D_TEXTUAL: {
    code: 'Tipo D',
    label: 'PDF textual',
    short: 'Textual',
    color: '#475569',
  },
  E_TECNICO_DESENHOS: {
    code: 'Tipo E',
    label: 'PDF técnico com desenhos',
    short: 'Técnico c/ desenhos',
    color: '#102B46',
  },
};

export const SEMANTIC_TEXT_META: Record<SemanticTextTag, { label: string; color: string }> = {
  AMBIENTE: { label: 'Ambiente', color: '#0F766E' },
  PAVIMENTO: { label: 'Pavimento', color: '#102B46' },
  COTA: { label: 'Cota / Dimensão', color: '#0369A1' },
  ESCALA: { label: 'Escala', color: '#6D28D9' },
  DIAMETRO: { label: 'Diâmetro (DN)', color: '#B91C1C' },
  VAZAO: { label: 'Vazão', color: '#0284C7' },
  PRESSAO: { label: 'Pressão', color: '#C2410C' },
  EQUIPAMENTO: { label: 'Equipamento', color: '#DC2626' },
  NORMA: { label: 'Norma', color: '#1D4ED8' },
  LEGENDA: { label: 'Legenda', color: '#4338CA' },
  MATERIAL: { label: 'Material', color: '#57534E' },
  TITULO: { label: 'Título / Carimbo', color: '#0A2540' },
  NOTA: { label: 'Nota técnica', color: '#64748B' },
  OUTRO: { label: 'Texto geral', color: '#94A3B8' },
};

export const SYMBOL_GROUPS: ReadonlyArray<{
  key: FireSymbolGroup;
  code: string;
  label: string;
  color: string;
}> = [
  { key: 'A_SPRINKLERS', code: 'A', label: 'Sprinklers', color: '#0284C7' },
  { key: 'B_HIDRANTES', code: 'B', label: 'Hidrantes e Mangotinhos', color: '#DC2626' },
  { key: 'C_EXTINTORES', code: 'C', label: 'Extintores', color: '#B91C1C' },
  { key: 'D_DETECCAO_ALARME', code: 'D', label: 'Detecção e Alarme', color: '#D97706' },
  { key: 'E_EMERGENCIA', code: 'E', label: 'Emergência e Rotas', color: '#15803D' },
  { key: 'F_CONTROLE_FUMACA', code: 'F', label: 'Controle de Fumaça', color: '#475569' },
  { key: 'G_PROTECAO_PASSIVA', code: 'G', label: 'Proteção Passiva', color: '#7C2D12' },
  { key: 'H_SISTEMAS_ESPECIAIS', code: 'H', label: 'Sistemas Especiais', color: '#6D28D9' },
];

export const DEFAULT_CAD_LAYERS: CadLayerDef[] = [
  { id: 'pdf-vetores', name: 'PDF — Vetores Extraídos', color: '#1E293B', visible: true, locked: true, lineWidth: 1, lineType: 'CONTINUOUS' },
  { id: 'pdf-textos', name: 'PDF — Textos Semânticos', color: '#0369A1', visible: true, locked: false, lineWidth: 1, lineType: 'CONTINUOUS' },
  { id: 'arq-paredes', name: 'Arquitetura / Paredes', color: '#0F172A', visible: true, locked: false, lineWidth: 2, lineType: 'CONTINUOUS' },
  { id: 'inc-hidrantes', name: 'Hidrantes e Mangotinhos', color: '#DC2626', visible: true, locked: false, lineWidth: 2, lineType: 'CONTINUOUS' },
  { id: 'inc-sprinklers', name: 'Sprinklers e Ramais', color: '#0284C7', visible: true, locked: false, lineWidth: 1.5, lineType: 'CONTINUOUS' },
  { id: 'inc-extintores', name: 'Extintores', color: '#B91C1C', visible: true, locked: false, lineWidth: 1.8, lineType: 'CONTINUOUS' },
  { id: 'inc-deteccao', name: 'Detecção e Alarme (SDAI)', color: '#D97706', visible: true, locked: false, lineWidth: 1.5, lineType: 'DASHED' },
  { id: 'inc-emergencia', name: 'Saídas, Ilum. e Sinalização', color: '#15803D', visible: true, locked: false, lineWidth: 2, lineType: 'CONTINUOUS' },
  { id: 'inc-fumaca', name: 'Controle de Fumaça / Pressur.', color: '#475569', visible: true, locked: false, lineWidth: 1.5, lineType: 'DASHDOT' },
  { id: 'inc-passiva', name: 'Proteção Passiva / TRRF', color: '#7C2D12', visible: true, locked: false, lineWidth: 2.5, lineType: 'DASHED' },
  { id: 'cad-cotas', name: 'Cotas e Medições', color: '#1677A8', visible: true, locked: false, lineWidth: 1.2, lineType: 'CONTINUOUS' },
  { id: 'cad-anotacoes', name: 'Textos e Hachuras CAD', color: '#334155', visible: true, locked: false, lineWidth: 1, lineType: 'CONTINUOUS' },
];

export const STANDARD_FIRE_SYMBOLS: readonly FireSymbolDef[] = [
  // A. SPRINKLERS
  { code: 'SPK-PEN', name: 'Sprinkler pendente', group: 'A_SPRINKLERS', shortTag: 'SP', color: '#0284C7', shape: 'CIRCLE_CROSS', keywords: ['SPK', 'SPRINKLER', 'CHUVEIRO', 'PENDENTE'], description: 'Bico de chuveiro automático tipo pendente.' },
  { code: 'SPK-UPR', name: 'Sprinkler upright (em pé)', group: 'A_SPRINKLERS', shortTag: 'SU', color: '#0284C7', shape: 'CIRCLE_DOT', keywords: ['UPRIGHT', 'SPK-U'], description: 'Bico de chuveiro automático tipo em pé.' },
  { code: 'SPK-LAT', name: 'Sprinkler lateral (sidewall)', group: 'A_SPRINKLERS', shortTag: 'SL', color: '#0284C7', shape: 'TRIANGLE_UP', keywords: ['SIDEWALL', 'LATERAL'], description: 'Bico de chuveiro automático de parede lateral.' },
  { code: 'SPK-EMB', name: 'Sprinkler embutido', group: 'A_SPRINKLERS', shortTag: 'SE', color: '#0369A1', shape: 'CIRCLE_RING', keywords: ['EMBUTIDO', 'OCULTO'], description: 'Bico embutido em forro.' },
  { code: 'SPK-VGA', name: 'Válvula de governo e alarme (VGA)', group: 'A_SPRINKLERS', shortTag: 'VGA', color: '#0369A1', shape: 'VALVE_BOWTIE', keywords: ['VGA', 'VALVULA DE GOVERNO'], description: 'Conjunto VGA de setor de sprinklers.' },
  { code: 'SPK-CFX', name: 'Chave de fluxo', group: 'A_SPRINKLERS', shortTag: 'CF', color: '#0284C7', shape: 'DIAMOND', keywords: ['CHAVE DE FLUXO', 'FLUXOSTATO'], description: 'Indicador elétrico de fluxo na tubulação.' },
  { code: 'SPK-SUP', name: 'Válvula supervisionada', group: 'A_SPRINKLERS', shortTag: 'VS', color: '#0369A1', shape: 'VALVE_BOWTIE', keywords: ['SUPERVISIONADA', 'OS&Y'], description: 'Válvula com monitoramento de abertura.' },

  // B. HIDRANTES
  { code: 'HID-ABR', name: 'Abrigo de hidrante / mangueira', group: 'B_HIDRANTES', shortTag: 'H', color: '#DC2626', shape: 'SQUARE_H', keywords: ['HIDRANTE', 'H-0', 'H-1', 'H-2', 'H1', 'H2', 'H3', 'H4', 'ABRIGO'], description: 'Caixa/abrigo de hidrante de parede completo.' },
  { code: 'HID-MGT', name: 'Mangotinho', group: 'B_HIDRANTES', shortTag: 'M', color: '#DC2626', shape: 'SQUARE_M', keywords: ['MANGOTINHO', 'MGT', 'MT-'], description: 'Carretel de mangotinho semirrígido.' },
  { code: 'HID-REG', name: 'Registro de recalque', group: 'B_HIDRANTES', shortTag: 'RR', color: '#B91C1C', shape: 'DIAMOND', keywords: ['RECALQUE', 'REGISTRO DE RECALQUE', 'RR'], description: 'Dispositivo de recalque para viatura CBM.' },
  { code: 'HID-TOM', name: 'Tomada de incêndio', group: 'B_HIDRANTES', shortTag: 'TI', color: '#DC2626', shape: 'CIRCLE_S', keywords: ['TOMADA', 'STORZ'], description: 'Registro globo com engate rápido Storz.' },
  { code: 'HID-COL', name: 'Hidrante de coluna / urbano', group: 'B_HIDRANTES', shortTag: 'HC', color: '#991B1B', shape: 'HEXAGON', keywords: ['HIDRANTE DE COLUNA', 'HIDRANTE URBANO'], description: 'Hidrante externo de coluna.' },
  { code: 'HID-VAL', name: 'Válvula de bloqueio / retenção', group: 'B_HIDRANTES', shortTag: 'VR', color: '#DC2626', shape: 'VALVE_BOWTIE', keywords: ['RETENCAO', 'BLOQUEIO', 'GAVETA'], description: 'Válvula de manobra da rede hidráulica.' },
  { code: 'HID-BMB', name: 'Bomba de incêndio', group: 'B_HIDRANTES', shortTag: 'BI', color: '#991B1B', shape: 'PUMP_CIRCLE', keywords: ['BOMBA', 'CASA DE BOMBAS', 'JOCKEY', 'CMI'], description: 'Conjunto motobomba principal ou reserva.' },
  { code: 'HID-RTI', name: 'Reserva Técnica de Incêndio (RTI)', group: 'B_HIDRANTES', shortTag: 'RTI', color: '#1D4ED8', shape: 'RECT_PANEL', keywords: ['RTI', 'RESERVA TECNICA', 'RESERVATORIO'], description: 'Reservatório exclusivo ou conjugado para incêndio.' },

  // C. EXTINTORES
  { code: 'EXT-AP', name: 'Extintor Água Pressurizada (AP)', group: 'C_EXTINTORES', shortTag: 'AP', color: '#B91C1C', shape: 'TRIANGLE_UP', keywords: ['EXTINTOR', 'E-0', 'E-1', 'E1', 'E2', 'E3', 'E4', 'AP 10L', 'AGUA'], description: 'Unidade portátil classe A (água).' },
  { code: 'EXT-ABC', name: 'Extintor Pó Químico ABC', group: 'C_EXTINTORES', shortTag: 'ABC', color: '#DC2626', shape: 'TRIANGLE_UP', keywords: ['ABC', 'PQS', 'PO QUIMICO', 'E-0', 'EXT'], description: 'Unidade portátil polivalente classes A, B e C.' },
  { code: 'EXT-BC', name: 'Extintor Pó Químico BC', group: 'C_EXTINTORES', shortTag: 'BC', color: '#DC2626', shape: 'TRIANGLE_DOWN', keywords: ['PQS BC', 'BC'], description: 'Unidade portátil classes B e C.' },
  { code: 'EXT-CO2', name: 'Extintor Gás Carbônico (CO₂)', group: 'C_EXTINTORES', shortTag: 'CO2', color: '#991B1B', shape: 'TRIANGLE_UP', keywords: ['CO2', 'CARBONICO', '6KG'], description: 'Unidade portátil para equipamentos elétricos.' },
  { code: 'EXT-ESP', name: 'Extintor Espuma Mecânica', group: 'C_EXTINTORES', shortTag: 'EM', color: '#B91C1C', shape: 'TRIANGLE_DOWN', keywords: ['ESPUMA MECANICA', 'AFFF'], description: 'Unidade portátil ou sobre rodas com espuma.' },
  { code: 'EXT-K', name: 'Extintor Classe K / Agente Especial', group: 'C_EXTINTORES', shortTag: 'EK', color: '#7F1D1D', shape: 'HEXAGON', keywords: ['CLASSE K', 'ACETATO', 'AGENTE LIMPO'], description: 'Proteção de cozinhas industriais / riscos especiais.' },

  // D. DETECÇÃO E ALARME
  { code: 'DET-FUM', name: 'Detector óptico de fumaça', group: 'D_DETECCAO_ALARME', shortTag: 'DF', color: '#D97706', shape: 'CIRCLE_S', keywords: ['DETECTOR', 'FUMACA', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'DF-'], description: 'Detector pontual de fumaça (SDAI).' },
  { code: 'DET-TER', name: 'Detector térmico / termovelocimétrico', group: 'D_DETECCAO_ALARME', shortTag: 'DT', color: '#C2410C', shape: 'CIRCLE_DOT', keywords: ['TERMICO', 'TERMOVELOCIMETRICO', 'DT-'], description: 'Detector pontual de temperatura.' },
  { code: 'DET-MUL', name: 'Detector multicritério', group: 'D_DETECCAO_ALARME', shortTag: 'DM', color: '#B45309', shape: 'CIRCLE_CROSS', keywords: ['MULTICRITERIO', 'DM-'], description: 'Detector combinado óptico + térmico.' },
  { code: 'DET-ACI', name: 'Acionador manual de alarme (botoeira)', group: 'D_DETECCAO_ALARME', shortTag: 'AM', color: '#DC2626', shape: 'SQUARE_FILL', keywords: ['ACIONADOR', 'BOTOEIRA', 'AM-'], description: 'Ponto manual de acionamento de alarme.' },
  { code: 'DET-SIR', name: 'Sirene / avisador sonoro', group: 'D_DETECCAO_ALARME', shortTag: 'SR', color: '#D97706', shape: 'WAVE_SIREN', keywords: ['SIRENE', 'AVISADOR SONORO', 'ALARME'], description: 'Sinalizador acústico de emergência.' },
  { code: 'DET-VIS', name: 'Sinalizador audiovisual (strobo)', group: 'D_DETECCAO_ALARME', shortTag: 'AV', color: '#EA580C', shape: 'WAVE_SIREN', keywords: ['STROBO', 'AUDIOVISUAL', 'SINALIZADOR'], description: 'Avisador sonoro e visual combinado.' },
  { code: 'DET-CEN', name: 'Central de detecção e alarme (CDAI)', group: 'D_DETECCAO_ALARME', shortTag: 'CDAI', color: '#B45309', shape: 'RECT_PANEL', keywords: ['CENTRAL DE ALARME', 'CDAI', 'SDAI', 'CIE'], description: 'Painel central supervisionado do SDAI.' },
  { code: 'DET-MOD', name: 'Módulo / isolador de laço', group: 'D_DETECCAO_ALARME', shortTag: 'MD', color: '#92400E', shape: 'DIAMOND', keywords: ['MODULO', 'ISOLADOR'], description: 'Módulo de entrada/saída ou isolador de curto.' },

  // E. EMERGÊNCIA
  { code: 'EMG-LUM', name: 'Luminária de emergência', group: 'E_EMERGENCIA', shortTag: 'LE', color: '#15803D', shape: 'LIGHT_EMERG', keywords: ['LUMINARIA', 'ILUMINACAO DE EMERGENCIA', 'BLOCO AUTONOMO'], description: 'Ponto de aclaramento / balizamento.' },
  { code: 'EMG-PLC', name: 'Placa de sinalização fotoluminescente', group: 'E_EMERGENCIA', shortTag: 'S', color: '#16A34A', shape: 'RECT_PANEL', keywords: ['PLACA', 'SINALIZACAO', 'S1', 'S2', 'S12', 'E5'], description: 'Sinalização de orientação, salvamento ou equipamento.' },
  { code: 'EMG-SAI', name: 'Saída de emergência', group: 'E_EMERGENCIA', shortTag: 'SAÍDA', color: '#15803D', shape: 'ARROW_EXIT', keywords: ['SAIDA', 'SAIDA 01', 'SAIDA 02', 'DESCARGA'], description: 'Acesso ou porta final de descarga.' },
  { code: 'EMG-ESC', name: 'Escada de emergência / protegida', group: 'E_EMERGENCIA', shortTag: 'ESC', color: '#047857', shape: 'RECT_PANEL', keywords: ['ESCADA', 'EP', 'PF', 'ENCLAUSURADA'], description: 'Caixa de escada de rota de fuga.' },
  { code: 'EMG-PE', name: 'Ponto de encontro', group: 'E_EMERGENCIA', shortTag: 'PE', color: '#15803D', shape: 'CIRCLE_RING', keywords: ['PONTO DE ENCONTRO'], description: 'Área externa segura de reunião.' },

  // F. CONTROLE DE FUMAÇA
  { code: 'FUM-EXA', name: 'Exaustor de fumaça', group: 'F_CONTROLE_FUMACA', shortTag: 'EX', color: '#475569', shape: 'FAN_BLADE', keywords: ['EXAUSTOR', 'EXTRACAO'], description: 'Equipamento mecânico de extração de fumaça.' },
  { code: 'FUM-INS', name: 'Ventilador de insuflação / pressurização', group: 'F_CONTROLE_FUMACA', shortTag: 'PR', color: '#334155', shape: 'FAN_BLADE', keywords: ['PRESSURIZACAO', 'INSUFLACAO', 'VENTILADOR'], description: 'Grupo motoventilador de pressurização.' },
  { code: 'FUM-DMP', name: 'Damper corta-fogo / fumaça', group: 'F_CONTROLE_FUMACA', shortTag: 'DF', color: '#475569', shape: 'DAMPER_BOX', keywords: ['DAMPER', 'REGISTRO CORTA-FOGO'], description: 'Registro motorizado ou termofusível em duto.' },
  { code: 'FUM-GRL', name: 'Grelha de insuflação / alívio', group: 'F_CONTROLE_FUMACA', shortTag: 'GR', color: '#64748B', shape: 'DAMPER_BOX', keywords: ['GRELHA', 'ALIVIO'], description: 'Abertura de alívio ou tomada de ar.' },

  // G. PROTEÇÃO PASSIVA
  { code: 'PAS-PCF', name: 'Porta corta-fogo (PCF)', group: 'G_PROTECAO_PASSIVA', shortTag: 'PCF', color: '#7C2D12', shape: 'DOOR_PCF', keywords: ['PCF', 'CORTA-FOGO', 'P-60', 'P-90', 'P-120'], description: 'Porta corta-fogo com barra antipânico / mola.' },
  { code: 'PAS-PRF', name: 'Parede resistente ao fogo (TRRF)', group: 'G_PROTECAO_PASSIVA', shortTag: 'PRF', color: '#9A3412', shape: 'WALL_FIRE', keywords: ['TRRF', 'COMPARTIMENTACAO', 'CORTA-FOGO'], description: 'Barreira vertical de compartimentação.' },
  { code: 'PAS-SEL', name: 'Selagem corta-fogo (firestop)', group: 'G_PROTECAO_PASSIVA', shortTag: 'FS', color: '#7C2D12', shape: 'DIAMOND', keywords: ['FIRESTOP', 'SELAGEM', 'SHAFT'], description: 'Vedação de passagens elétricas/hidráulicas.' },

  // H. SISTEMAS ESPECIAIS
  { code: 'ESP-GAS', name: 'Sistema fixo de gases (agente limpo / CO₂)', group: 'H_SISTEMAS_ESPECIAIS', shortTag: 'AG', color: '#6D28D9', shape: 'HEXAGON', keywords: ['FM-200', 'NOVEC', 'CO2 FIXO', 'AGENTE LIMPO'], description: 'Cilindro/difusor de supressão por gás.' },
  { code: 'ESP-WMT', name: 'Watermist (névoa de água)', group: 'H_SISTEMAS_ESPECIAIS', shortTag: 'WM', color: '#7C3AED', shape: 'CIRCLE_CROSS', keywords: ['WATERMIST', 'NEVOA'], description: 'Bico de névoa de água de alta pressão.' },
  { code: 'ESP-ESP', name: 'Câmara / sistema fixo de espuma', group: 'H_SISTEMAS_ESPECIAIS', shortTag: 'EF', color: '#5B21B6', shape: 'SQUARE_FILL', keywords: ['LGE', 'ESPUMA FIXA', 'PROPORCIONADOR'], description: 'Proteção de líquidos inflamáveis.' },
];

export function drawSymbolOnCanvas(
  ctx: CanvasRenderingContext2D,
  symbol: FireSymbolDef | undefined,
  cx: number,
  cy: number,
  radiusPx: number,
  colorOverride?: string,
  rotationDeg = 0
): void {
  const color = colorOverride || symbol?.color || '#DC2626';
  const r = Math.max(7, radiusPx);
  const shape = symbol?.shape ?? 'CIRCLE_DOT';
  const tag = symbol?.shortTag ?? '?';

  ctx.save();
  ctx.translate(cx, cy);
  if (rotationDeg) ctx.rotate((rotationDeg * Math.PI) / 180);
  ctx.strokeStyle = color;
  ctx.fillStyle = '#FFFFFF';
  ctx.lineWidth = Math.max(1.6, r * 0.14);

  switch (shape) {
    case 'SQUARE_H':
    case 'SQUARE_M':
    case 'SQUARE_FILL': {
      ctx.fillStyle = shape === 'SQUARE_FILL' ? color : '#FFFFFF';
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.strokeRect(-r, -r, r * 2, r * 2);
      ctx.fillStyle = shape === 'SQUARE_FILL' ? '#FFFFFF' : color;
      ctx.font = `700 ${Math.max(8, r * 0.95)}px monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag.slice(0, 3), 0, 0.5);
      break;
    }
    case 'TRIANGLE_UP': {
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.1);
      ctx.lineTo(r * 1.05, r * 0.85);
      ctx.lineTo(-r * 1.05, r * 0.85);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.font = `700 ${Math.max(6.5, r * 0.62)}px monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag.slice(0, 3), 0, r * 0.25);
      break;
    }
    case 'TRIANGLE_DOWN': {
      ctx.beginPath();
      ctx.moveTo(0, r * 1.1);
      ctx.lineTo(r * 1.05, -r * 0.85);
      ctx.lineTo(-r * 1.05, -r * 0.85);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.font = `700 ${Math.max(6.5, r * 0.62)}px monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag.slice(0, 3), 0, -r * 0.2);
      break;
    }
    case 'DIAMOND': {
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.1);
      ctx.lineTo(r * 1.1, 0);
      ctx.lineTo(0, r * 1.1);
      ctx.lineTo(-r * 1.1, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.font = `700 ${Math.max(6.5, r * 0.65)}px monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag.slice(0, 2), 0, 0.5);
      break;
    }
    case 'HEXAGON': {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i - Math.PI / 6;
        const px = Math.cos(a) * r * 1.05;
        const py = Math.sin(a) * r * 1.05;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.font = `700 ${Math.max(6.5, r * 0.68)}px monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag.slice(0, 2), 0, 0.5);
      break;
    }
    case 'VALVE_BOWTIE': {
      ctx.beginPath();
      ctx.moveTo(-r * 1.1, -r * 0.7);
      ctx.lineTo(r * 1.1, r * 0.7);
      ctx.lineTo(r * 1.1, -r * 0.7);
      ctx.lineTo(-r * 1.1, r * 0.7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'PUMP_CIRCLE': {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-r * 0.45, -r * 0.6);
      ctx.lineTo(r * 0.75, 0);
      ctx.lineTo(-r * 0.45, r * 0.6);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      break;
    }
    case 'ARROW_EXIT': {
      ctx.fillStyle = color;
      ctx.fillRect(-r * 1.3, -r * 0.7, r * 2.6, r * 1.4);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 ${Math.max(6.5, r * 0.55)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('SAÍDA', 0, 0.5);
      break;
    }
    case 'DOOR_PCF': {
      ctx.fillRect(-r * 1.1, -r * 0.35, r * 2.2, r * 0.7);
      ctx.strokeRect(-r * 1.1, -r * 0.35, r * 2.2, r * 0.7);
      ctx.beginPath();
      ctx.arc(-r * 1.1, 0, r * 1.2, -Math.PI / 2, 0);
      ctx.stroke();
      break;
    }
    case 'RECT_PANEL': {
      ctx.fillRect(-r * 1.25, -r * 0.75, r * 2.5, r * 1.5);
      ctx.strokeRect(-r * 1.25, -r * 0.75, r * 2.5, r * 1.5);
      ctx.fillStyle = color;
      ctx.font = `700 ${Math.max(6.5, r * 0.6)}px monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag.slice(0, 4), 0, 0.5);
      break;
    }
    case 'LIGHT_EMERG': {
      ctx.fillRect(-r * 1.1, -r * 0.5, r * 2.2, r);
      ctx.strokeRect(-r * 1.1, -r * 0.5, r * 2.2, r);
      ctx.beginPath();
      ctx.moveTo(-r * 0.7, -r * 0.5);
      ctx.lineTo(r * 0.7, r * 0.5);
      ctx.moveTo(r * 0.7, -r * 0.5);
      ctx.lineTo(-r * 0.7, r * 0.5);
      ctx.stroke();
      break;
    }
    case 'WAVE_SIREN': {
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.75, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.15, -Math.PI / 3, Math.PI / 3);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.15, (2 * Math.PI) / 3, (4 * Math.PI) / 3);
      ctx.stroke();
      break;
    }
    case 'FAN_BLADE': {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-r * 0.7, -r * 0.7);
      ctx.lineTo(r * 0.7, r * 0.7);
      ctx.moveTo(r * 0.7, -r * 0.7);
      ctx.lineTo(-r * 0.7, r * 0.7);
      ctx.stroke();
      break;
    }
    case 'DAMPER_BOX': {
      ctx.fillRect(-r, -r * 0.8, r * 2, r * 1.6);
      ctx.strokeRect(-r, -r * 0.8, r * 2, r * 1.6);
      ctx.beginPath();
      ctx.moveTo(-r, r * 0.8);
      ctx.lineTo(r, -r * 0.8);
      ctx.stroke();
      break;
    }
    case 'WALL_FIRE': {
      ctx.fillStyle = color;
      ctx.fillRect(-r * 1.2, -r * 0.3, r * 2.4, r * 0.6);
      break;
    }
    case 'CIRCLE_CROSS': {
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-r * 1.15, 0);
      ctx.lineTo(r * 1.15, 0);
      ctx.moveTo(0, -r * 1.15);
      ctx.lineTo(0, r * 1.15);
      ctx.stroke();
      break;
    }
    case 'CIRCLE_RING': {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.55, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'CIRCLE_S': {
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.font = `700 ${Math.max(6.5, r * 0.7)}px monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag.slice(0, 2), 0, 0.5);
      break;
    }
    case 'CUSTOM_SVG':
    case 'CIRCLE_DOT':
    default: {
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.35, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      break;
    }
  }
  ctx.restore();
}
