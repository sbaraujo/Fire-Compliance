import type {
  AuditDiscipline,
  ElementCategory,
  EpistemicType,
  FindingSeverity,
  MeasurementToolType,
  ProjectDiscipline,
  VerificationStatus,
} from './types';

export const PROJECT_DISCIPLINES: ReadonlyArray<{
  value: ProjectDiscipline;
  label: string;
  short: string;
  defaultKind: 'PLANTA' | 'MEMORIAL' | 'CALCULO' | 'PLANILHA' | 'ESPECIFICACAO' | 'PARECER' | 'NORMA';
}> = [
  { value: 'ARQUITETURA', label: 'Plantas Arquitetônicas', short: 'Arquitetura', defaultKind: 'PLANTA' },
  { value: 'IMPLANTACAO_SITUACAO', label: 'Implantação e Situação', short: 'Implantação', defaultKind: 'PLANTA' },
  { value: 'CORTES_FACHADAS', label: 'Cortes e Fachadas', short: 'Cortes/Fachadas', defaultKind: 'PLANTA' },
  { value: 'PREVENCAO_GERAL', label: 'Prevenção e Combate a Incêndio (PSCIP/PPCI)', short: 'Prevenção Geral', defaultKind: 'PLANTA' },
  { value: 'SAIDAS_EMERGENCIA', label: 'Saídas de Emergência e Rotas de Fuga', short: 'Saídas', defaultKind: 'PLANTA' },
  { value: 'EXTINTORES', label: 'Extintores de Incêndio', short: 'Extintores', defaultKind: 'PLANTA' },
  { value: 'HIDRANTES', label: 'Hidrantes e Mangotinhos', short: 'Hidrantes', defaultKind: 'PLANTA' },
  { value: 'SPRINKLERS', label: 'Sprinklers (Chuveiros Automáticos)', short: 'Sprinklers', defaultKind: 'PLANTA' },
  { value: 'DETECCAO_ALARME', label: 'Detecção e Alarme de Incêndio (SDAI)', short: 'Detecção/Alarme', defaultKind: 'PLANTA' },
  { value: 'ILUMINACAO_EMERGENCIA', label: 'Iluminação de Emergência', short: 'Iluminação', defaultKind: 'PLANTA' },
  { value: 'SINALIZACAO_EMERGENCIA', label: 'Sinalização de Emergência', short: 'Sinalização', defaultKind: 'PLANTA' },
  { value: 'COMPARTIMENTACAO', label: 'Compartimentação e Proteção Passiva', short: 'Compartimentação', defaultKind: 'PLANTA' },
  { value: 'CONTROLE_FUMACA', label: 'Controle de Fumaça', short: 'Ctrl. Fumaça', defaultKind: 'PLANTA' },
  { value: 'PRESSURIZACAO', label: 'Pressurização de Escadas', short: 'Pressurização', defaultKind: 'PLANTA' },
  { value: 'GAS_GLP', label: 'Instalações de Gás (GLP/GN)', short: 'Gás/GLP', defaultKind: 'PLANTA' },
  { value: 'ELETRICO_SEGURANCA', label: 'Elétrico de Segurança / Emergência', short: 'Elétrico Seg.', defaultKind: 'PLANTA' },
  { value: 'INSTALACOES_ESPECIAIS', label: 'Instalações Especiais (EV, FV, BESS, Cozinha)', short: 'Especiais', defaultKind: 'PLANTA' },
  { value: 'MEMORIAL_DESCRITIVO', label: 'Memorial Descritivo', short: 'Memorial Desc.', defaultKind: 'MEMORIAL' },
  { value: 'MEMORIAL_CALCULO', label: 'Memorial de Cálculo', short: 'Memorial Cálc.', defaultKind: 'CALCULO' },
  { value: 'ESPECIFICACAO_TECNICA', label: 'Especificações Técnicas', short: 'Especificação', defaultKind: 'ESPECIFICACAO' },
  { value: 'PLANILHA_QUANTITATIVA', label: 'Planilha Quantitativa / Lista de Materiais', short: 'Quantitativo', defaultKind: 'PLANILHA' },
  { value: 'RELATORIO_PARECER', label: 'Relatórios e Pareceres Técnicos', short: 'Parecer', defaultKind: 'PARECER' },
  { value: 'NORMATIVO_USUARIO', label: 'Documento Normativo Fornecido', short: 'Norma', defaultKind: 'NORMA' },
];

export const AUDIT_DISCIPLINES: ReadonlyArray<{
  value: AuditDiscipline;
  label: string;
  short: string;
  checklistFocus: string[];
}> = [
  {
    value: 'SAIDAS_EMERGENCIA',
    label: 'Saídas de Emergência',
    short: 'Saídas',
    checklistFocus: [
      'Quantidade e distribuição das saídas',
      'Larguras de portas, corredores, escadas e descargas',
      'Distâncias máximas de percurso e gargalos',
      'Coerência entre população e capacidade de escoamento (UP)',
      'Sentido de abertura, barras antipânico e acessibilidade',
    ],
  },
  {
    value: 'EXTINTORES',
    label: 'Extintores de Incêndio',
    short: 'Extintores',
    checklistFocus: [
      'Tipos, classes de fogo (A/B/C/D/K) e capacidade extintora',
      'Distribuição e cobertura dos ambientes',
      'Distâncias de caminhamento e acessibilidade',
      'Sinalização de parede/piso e compatibilidade com risco',
    ],
  },
  {
    value: 'HIDRANTES',
    label: 'Hidrantes e Mangotinhos',
    short: 'Hidrantes',
    checklistFocus: [
      'Localização, quantidade e cobertura geométrica',
      'Diâmetros de tubulações, vazões, pressões e perdas de carga',
      'Bombas, alimentação, válvulas, registros e RTI',
      'Compatibilidade entre memorial, cálculos e desenhos',
    ],
  },
  {
    value: 'SPRINKLERS',
    label: 'Sprinklers (Chuveiros Automáticos)',
    short: 'Sprinklers',
    checklistFocus: [
      'Classificação de risco e tipo de chuveiro',
      'Espaçamentos, áreas de cobertura e obstáculos',
      'Ramais, subgerais, VGA, bombas e reserva de água',
      'Parâmetros hidráulicos × memória de cálculo',
    ],
  },
  {
    value: 'DETECCAO_ALARME',
    label: 'Detecção e Alarme (SDAI)',
    short: 'Detecção/Alarme',
    checklistFocus: [
      'Tipos de detectores, distribuição e cobertura',
      'Acionadores manuais, sirenes e avisadores audiovisuais',
      'Central, setorização, circuitos, alimentação e autonomia',
      'Interfaces com outros sistemas (bombas, elevadores, fumaça)',
    ],
  },
  {
    value: 'COMPARTIMENTACAO',
    label: 'Compartimentação e Resistência ao Fogo',
    short: 'Compartimentação',
    checklistFocus: [
      'Compartimentos horizontais e verticais',
      'Paredes e elementos TRRF, selagens corta-fogo',
      'Portas corta-fogo (PCF) e proteção estrutural',
      'Continuidade de barreiras entre arquitetura e proteção passiva',
    ],
  },
  {
    value: 'CONTROLE_FUMACA',
    label: 'Controle de Fumaça e Pressurização',
    short: 'Fumaça/Press.',
    checklistFocus: [
      'Sistemas de extração, entradas de ar e setorização',
      'Pressurização de escadas e diferenciais de pressão',
      'Vazões, grelhas, dampers corta-fogo/fumaça e ventiladores',
      'Alimentação elétrica de emergência e estratégia de operação',
    ],
  },
  {
    value: 'INSTALACOES_ESPECIAIS',
    label: 'Instalações Especiais',
    short: 'Especiais',
    checklistFocus: [
      'Cozinhas industriais e exaustão',
      'Centrais de GLP, salas elétricas e data centers',
      'Garagens, produtos perigosos e áreas industriais',
      'Sistemas fotovoltaicos, carregadores de veículos elétricos (VE) e baterias (BESS)',
    ],
  },
  {
    value: 'GERAL_DOCUMENTAL',
    label: 'Geral / Documentação / Coerência',
    short: 'Documental',
    checklistFocus: [
      'Identificação do empreendimento, UF e responsável técnico',
      'Compatibilidade entre plantas, revisões e memoriais',
      'Calibração de escalas e legibilidade documental',
      'Adequação das referências normativas à UF',
    ],
  },
];

export const SPECIAL_INSTALLATION_OPTIONS = [
  'Cozinha industrial',
  'Central de GLP / GN',
  'Sala elétrica / Subestação',
  'Data center / CPD',
  'Garagem / Estacionamento coberto',
  'Armazenamento de produtos perigosos',
  'Área industrial / processo',
  'Sistema fotovoltaico (FV)',
  'Carregamento de veículos elétricos (VE)',
  'Armazenamento de baterias (BESS)',
] as const;

export const NOMINAL_SCALES = ['1:25', '1:50', '1:75', '1:100', '1:125', '1:150', '1:200', '1:250', '1:500'] as const;

export const MEASUREMENT_TOOLS: ReadonlyArray<{
  type: MeasurementToolType;
  label: string;
  short: string;
  mode: 'TWO_POINT' | 'POLYLINE' | 'POLYGON';
  color: string;
}> = [
  { type: 'LINEAR', label: 'Medição linear', short: 'Linear', mode: 'TWO_POINT', color: '#00B4D8' },
  { type: 'PERIMETRO', label: 'Perímetro', short: 'Perímetro', mode: 'POLYGON', color: '#0284C7' },
  { type: 'AREA', label: 'Área poligonal', short: 'Área', mode: 'POLYGON', color: '#1677A8' },
  { type: 'LARGURA_PORTA', label: 'Largura de porta', short: 'Porta', mode: 'TWO_POINT', color: '#7C3AED' },
  { type: 'CORREDOR', label: 'Largura de corredor', short: 'Corredor', mode: 'TWO_POINT', color: '#6D28D9' },
  { type: 'ESCADA', label: 'Largura/lance de escada', short: 'Escada', mode: 'TWO_POINT', color: '#9333EA' },
  { type: 'RAMPA', label: 'Largura/comp. de rampa', short: 'Rampa', mode: 'TWO_POINT', color: '#A855F7' },
  { type: 'DIST_EQUIPAMENTOS', label: 'Distância entre equipamentos', short: 'Dist. Equip.', mode: 'TWO_POINT', color: '#D97706' },
  { type: 'DIST_SAIDA', label: 'Distância até saída', short: 'Dist. Saída', mode: 'POLYLINE', color: '#059669' },
  { type: 'PERCURSO_FUGA', label: 'Percurso de fuga (rota)', short: 'Percurso Fuga', mode: 'POLYLINE', color: '#10B981' },
  { type: 'AREA_COMPARTIMENTO', label: 'Área de compartimento', short: 'Compartim.', mode: 'POLYGON', color: '#0D9488' },
  { type: 'DIST_HIDRANTES', label: 'Distância entre hidrantes', short: 'Dist. Hidr.', mode: 'POLYLINE', color: '#DC2626' },
  { type: 'AFASTAMENTO', label: 'Afastamento / isolamento', short: 'Afastamento', mode: 'TWO_POINT', color: '#EA580C' },
  { type: 'DIMENSAO_AMBIENTE', label: 'Dimensão de ambiente', short: 'Ambiente', mode: 'TWO_POINT', color: '#2563EB' },
];

export const ELEMENT_CATEGORIES: ReadonlyArray<{
  value: ElementCategory;
  label: string;
  group: string;
  color: string;
  shortCode: string;
}> = [
  { value: 'PAREDE', label: 'Parede / Alvenaria', group: 'Arquitetura', color: '#475569', shortCode: 'PAR' },
  { value: 'PORTA', label: 'Porta / PCF', group: 'Arquitetura', color: '#7C3AED', shortCode: 'PRT' },
  { value: 'JANELA', label: 'Janela / Abertura', group: 'Arquitetura', color: '#64748B', shortCode: 'JAN' },
  { value: 'ESCADA', label: 'Escada', group: 'Circulação', color: '#059669', shortCode: 'ESC' },
  { value: 'RAMPA', label: 'Rampa', group: 'Circulação', color: '#10B981', shortCode: 'RMP' },
  { value: 'ELEVADOR', label: 'Elevador', group: 'Circulação', color: '#475569', shortCode: 'ELV' },
  { value: 'CORREDOR', label: 'Corredor', group: 'Circulação', color: '#0D9488', shortCode: 'COR' },
  { value: 'CIRCULACAO', label: 'Circulação', group: 'Circulação', color: '#14B8A6', shortCode: 'CIR' },
  { value: 'COMPARTIMENTO', label: 'Compartimento', group: 'Passiva', color: '#0369A1', shortCode: 'CMP' },
  { value: 'AREA_TECNICA', label: 'Área Técnica', group: 'Arquitetura', color: '#6B7280', shortCode: 'ATE' },
  { value: 'ROTA_FUGA', label: 'Rota de Fuga', group: 'Saídas', color: '#16A34A', shortCode: 'RGF' },
  { value: 'SAIDA_EMERGENCIA', label: 'Saída de Emergência', group: 'Saídas', color: '#15803D', shortCode: 'SAI' },
  { value: 'HIDRANTE', label: 'Hidrante', group: 'Hidráulico', color: '#DC2626', shortCode: 'HID' },
  { value: 'MANGOTINHO', label: 'Mangotinho', group: 'Hidráulico', color: '#EF4444', shortCode: 'MNG' },
  { value: 'EXTINTOR', label: 'Extintor', group: 'Combate', color: '#B91C1C', shortCode: 'EXT' },
  { value: 'SPRINKLER', label: 'Sprinkler', group: 'Hidráulico', color: '#E11D48', shortCode: 'SPK' },
  { value: 'DETECTOR_FUMACA', label: 'Detector de Fumaça', group: 'Detecção', color: '#2563EB', shortCode: 'DFM' },
  { value: 'DETECTOR_TERMICO', label: 'Detector Térmico', group: 'Detecção', color: '#1D4ED8', shortCode: 'DTR' },
  { value: 'ACIONADOR_MANUAL', label: 'Acionador Manual', group: 'Detecção', color: '#EA580C', shortCode: 'ACM' },
  { value: 'SIRENE', label: 'Sirene / Avisador', group: 'Detecção', color: '#D97706', shortCode: 'SIR' },
  { value: 'SINALIZADOR', label: 'Sinalização de Emergência', group: 'Sinalização', color: '#047857', shortCode: 'SIN' },
  { value: 'LUMINARIA_EMERGENCIA', label: 'Luminária de Emergência', group: 'Iluminação', color: '#CA8A04', shortCode: 'LUM' },
  { value: 'REGISTRO', label: 'Registro / Recalque', group: 'Hidráulico', color: '#991B1B', shortCode: 'REG' },
  { value: 'BOMBA_INCENDIO', label: 'Bomba de Incêndio', group: 'Hidráulico', color: '#7F1D1D', shortCode: 'BMB' },
  { value: 'RESERVATORIO', label: 'Reservatório / RTI', group: 'Hidráulico', color: '#0284C7', shortCode: 'RTI' },
  { value: 'TUBULACAO', label: 'Tubulação de Incêndio', group: 'Hidráulico', color: '#F43F5E', shortCode: 'TUB' },
  { value: 'VALVULA', label: 'Válvula / VGA', group: 'Hidráulico', color: '#BE123C', shortCode: 'VLV' },
  { value: 'PRESSURIZACAO', label: 'Sistema de Pressurização', group: 'Fumaça', color: '#0891B2', shortCode: 'PRS' },
  { value: 'DAMPER_CONTROLE_FUMACA', label: 'Damper / Controle de Fumaça', group: 'Fumaça', color: '#0E7490', shortCode: 'DMP' },
];

export const ELEMENT_CATEGORY_MAP = Object.fromEntries(
  ELEMENT_CATEGORIES.map((c) => [c.value, c])
) as Record<ElementCategory, (typeof ELEMENT_CATEGORIES)[number]>;

export const SEVERITY_META: Record<
  FindingSeverity,
  { label: string; color: string; bg: string; text: string; rank: number; description: string }
> = {
  CRITICA: {
    label: 'Crítica',
    color: '#B91C1C',
    bg: 'bg-[#FEF2F2]',
    text: 'text-[#991B1B]',
    rank: 5,
    description: 'Possível comprometimento grave da segurança ou requisito essencial.',
  },
  ALTA: {
    label: 'Alta',
    color: '#C2410C',
    bg: 'bg-[#FFF7ED]',
    text: 'text-[#9A3412]',
    rank: 4,
    description: 'Não conformidade técnica relevante.',
  },
  MEDIA: {
    label: 'Média',
    color: '#B45309',
    bg: 'bg-[#FFFBEB]',
    text: 'text-[#92400E]',
    rank: 3,
    description: 'Inconsistência que exige correção ou esclarecimento.',
  },
  BAIXA: {
    label: 'Baixa',
    color: '#1677A8',
    bg: 'bg-[#F0F9FF]',
    text: 'text-[#0C4A6E]',
    rank: 2,
    description: 'Melhoria técnica ou documental.',
  },
  INFORMATIVA: {
    label: 'Informativa',
    color: '#475569',
    bg: 'bg-[#F8FAFC]',
    text: 'text-[#334155]',
    rank: 1,
    description: 'Observação ou recomendação.',
  },
};

export const VERIFICATION_META: Record<VerificationStatus, { label: string; short: string }> = {
  COMPROVADO: { label: 'Comprovado nos documentos', short: 'Comprovado' },
  NAO_VERIFICAVEL: { label: 'Não verificável', short: 'Não verificável' },
  DOCUMENTACAO_INSUFICIENTE: { label: 'Documentação insuficiente', short: 'Doc. insuficiente' },
  REQUER_VALIDACAO_PROFISSIONAL: { label: 'Requer validação profissional', short: 'Validar eng.' },
};

export const EPISTEMIC_META: Record<EpistemicType, { label: string }> = {
  FATO_DOCUMENTAL: { label: 'Fato identificado no documento' },
  RESULTADO_CALCULO: { label: 'Resultado de cálculo' },
  INFERENCIA_IA: { label: 'Inferência da IA' },
  RECOMENDACAO_TECNICA: { label: 'Recomendação técnica' },
  NAO_VERIFICAVEL: { label: 'Informação não verificável' },
};

export const REPORT_CATALOG: ReadonlyArray<{
  id: number;
  code: string;
  title: string;
  subtitle: string;
}> = [
  { id: 1, code: 'REL-01', title: 'Análise Geral do Projeto', subtitle: 'Diagnóstico integral e resumo executivo' },
  { id: 2, code: 'REL-02', title: 'Análise Normativa', subtitle: 'Requisitos aplicáveis por UF, ABNT NBR e referências' },
  { id: 3, code: 'REL-03', title: 'Análise das Plantas', subtitle: 'Elementos, calibrações, medições e ocorrências localizadas' },
  { id: 4, code: 'REL-04', title: 'Análise dos Memoriais', subtitle: 'Fichas técnicas extraídas e matriz de divergências' },
  { id: 5, code: 'REL-05', title: 'Matriz de Não Conformidades', subtitle: 'Lista detalhada e rastreável de todas as ocorrências' },
  { id: 6, code: 'REL-06', title: 'Memória de Cálculo', subtitle: 'Dados, fórmulas, hipóteses, unidades e resultados' },
  { id: 7, code: 'REL-07', title: 'Plano de Correções', subtitle: 'Ações necessárias, prioridades, responsáveis e manifestações' },
  { id: 8, code: 'REL-08', title: 'Parecer Técnico Preliminar', subtitle: 'Conclusões, limitações, ressalvas e recomendações' },
];

export const ENGINEERING_DISCLAIMER =
  'AVISO DE RESPONSABILIDADE TÉCNICA: O SYGMA AI é uma ferramenta de apoio à Engenharia de Segurança Contra Incêndio e não substitui o engenheiro ou arquiteto legalmente habilitado (CREA/CAU). Este sistema não emite aprovação oficial de projetos, certificações ou garantias de conformidade. Todas as identificações automáticas, interpretações e apontamentos requerem validação profissional e conferência direta nas normas oficiais vigentes do Corpo de Bombeiros da respectiva UF.';
