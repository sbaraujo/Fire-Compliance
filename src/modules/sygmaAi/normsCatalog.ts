/**
 * Brazilian Fire Safety Knowledge Base (Seed Structure).
 *
 * STRICT HONESTY RULE:
 * - Never invent articles, tables, distance thresholds, or unverified edition years.
 * - Never affirm that a norm is currently in force without official text confirmation:
 *   all seeded items default to `CONFIRMAR_VIGENCIA` until verified by the engineer.
 * - Strictly isolates state CBM regulations by UF (never applies SP IT to MG/RJ/etc.).
 */

import { BRAZIL_STATES } from '../../config/brazilNorms';
import { generateUuid } from '../../core/crypto';
import type { AuditDiscipline, NormRecord } from './types';

interface SeedAbnt {
  code: string;
  title: string;
  applicability: string;
  disciplines: AuditDiscipline[];
}

const ABNT_CORE_SEEDS: readonly SeedAbnt[] = [
  {
    code: 'ABNT NBR 9077',
    title: 'Saídas de emergência em edifícios',
    applicability: 'Critérios gerais de dimensionamento e distribuição de saídas, escadas, rampas, portas e descargas (observar prevalência da IT/NT estadual).',
    disciplines: ['SAIDAS_EMERGENCIA'],
  },
  {
    code: 'ABNT NBR 10897',
    title: 'Sistemas de proteção contra incêndio por chuveiros automáticos — Requisitos',
    applicability: 'Projeto, instalação, classificação de risco, espaçamento e cálculo hidráulico de sistemas de sprinklers.',
    disciplines: ['SPRINKLERS'],
  },
  {
    code: 'ABNT NBR 13714',
    title: 'Sistemas de hidrantes e de mangotinhos para combate a incêndio',
    applicability: 'Sistemas sob comando por hidrantes e mangotinhos, reserva técnica, tubulações e bombas.',
    disciplines: ['HIDRANTES'],
  },
  {
    code: 'ABNT NBR 17240',
    title: 'Sistemas de detecção e alarme de incêndio — Projeto, instalação, comissionamento e manutenção',
    applicability: 'Detectores, acionadores manuais, avisadores audiovisuais, centrais, circuitos e autonomia.',
    disciplines: ['DETECCAO_ALARME'],
  },
  {
    code: 'ABNT NBR 12693',
    title: 'Sistemas de proteção por extintores de incêndio',
    applicability: 'Seleção, capacidade extintora, distribuição, sinalização e proteção por extintores portáteis e sobre rodas.',
    disciplines: ['EXTINTORES'],
  },
  {
    code: 'ABNT NBR 13434',
    title: 'Sinalização de segurança contra incêndio e pânico (Partes 1, 2 e 3)',
    applicability: 'Princípios de projeto, símbolos, formas, dimensões, cores e propriedades fotoluminescentes.',
    disciplines: ['SAIDAS_EMERGENCIA', 'EXTINTORES', 'GERAL_DOCUMENTAL'],
  },
  {
    code: 'ABNT NBR 14432',
    title: 'Exigências de resistência ao fogo de elementos construtivos de edificações',
    applicability: 'Tempos requeridos de resistência ao fogo (TRRF) e critérios de compartimentação/proteção estrutural.',
    disciplines: ['COMPARTIMENTACAO'],
  },
  {
    code: 'ABNT NBR 15575',
    title: 'Edificações habitacionais — Desempenho (Segurança contra incêndio)',
    applicability: 'Requisitos de desempenho para edificações habitacionais, quando aplicável.',
    disciplines: ['COMPARTIMENTACAO', 'SAIDAS_EMERGENCIA', 'GERAL_DOCUMENTAL'],
  },
  {
    code: 'ABNT NBR 10898',
    title: 'Sistema de iluminação de emergência',
    applicability: 'Iluminação de aclaramento e balizamento, níveis mínimos, autonomia e alimentação.',
    disciplines: ['SAIDAS_EMERGENCIA', 'DETECCAO_ALARME'],
  },
  {
    code: 'ABNT NBR 11742',
    title: 'Porta corta-fogo para saída de emergência — Especificação',
    applicability: 'Requisitos construtivos, classes de resistência, ferragens e instalação de portas corta-fogo (PCF).',
    disciplines: ['COMPARTIMENTACAO', 'SAIDAS_EMERGENCIA'],
  },
  {
    code: 'ABNT NBR 15200',
    title: 'Projeto de estruturas de concreto em situação de incêndio',
    applicability: 'Verificação estrutural de elementos de concreto armado e protendido submetidos a incêndio.',
    disciplines: ['COMPARTIMENTACAO'],
  },
  {
    code: 'ABNT NBR 14323',
    title: 'Projeto de estruturas de aço e de estruturas mistas de aço e concreto de edifícios em situação de incêndio',
    applicability: 'Dimensionamento e proteção térmica de estruturas metálicas e mistas em incêndio.',
    disciplines: ['COMPARTIMENTACAO'],
  },
  {
    code: 'ABNT NBR 14880',
    title: 'Saídas de emergência em edifícios — Escada de segurança — Controle de fumaça por pressurização',
    applicability: 'Projeto, diferenciais de pressão, ventiladores, grelhas, dampers e alimentação de sistemas de pressurização.',
    disciplines: ['CONTROLE_FUMACA', 'SAIDAS_EMERGENCIA'],
  },
  {
    code: 'ABNT NBR 13523',
    title: 'Central de gás liquefeito de petróleo (GLP)',
    applicability: 'Centrais de GLP, afastamentos de segurança, ventilação e proteção contra incêndio.',
    disciplines: ['INSTALACOES_ESPECIAIS'],
  },
];

export function buildInitialNormRecords(organizationId: string, stateUf: string): NormRecord[] {
  const now = new Date().toISOString();
  const records: NormRecord[] = ABNT_CORE_SEEDS.map((s) => ({
    id: generateUuid(),
    organizationId,
    code: s.code,
    title: s.title,
    category: 'ABNT_NBR',
    jurisdiction: 'BR',
    edition: 'Confirmar edição vigente no catálogo ABNT',
    publishedDate: '',
    validityStatus: 'CONFIRMAR_VIGENCIA',
    sourceOrigin: 'ABNT — Associação Brasileira de Normas Técnicas (texto integral não embutido)',
    applicability: s.applicability,
    disciplines: s.disciplines,
    userExcerpt: '',
    updateHistory: [
      {
        date: now.slice(0, 10),
        note: 'Registro estrutural inicial criado sem texto integral. Confirmar edição vigente antes de emitir parecer.',
        by: 'Sistema SYGMA AI',
      },
    ],
    updatedAt: now,
  }));

  const stateInfo = BRAZIL_STATES.find((st) => st.uf === stateUf);
  if (stateInfo) {
    records.unshift({
      id: generateUuid(),
      organizationId,
      code: `${stateInfo.agency} — Regulamento Estadual (${stateInfo.uf})`,
      title: `Legislação Estadual e ${stateInfo.normPrefix} de Segurança Contra Incêndio — ${stateInfo.name}`,
      category: 'LEGISLACAO_ESTADUAL',
      jurisdiction: stateInfo.uf,
      edition: 'Confirmar Decreto/Lei e ITs vigentes no portal oficial do CBM',
      publishedDate: '',
      validityStatus: 'CONFIRMAR_VIGENCIA',
      sourceOrigin: `${stateInfo.agency} (${stateInfo.name}) — Licença típica: ${stateInfo.typicalLicenseTerms}`,
      applicability: `Regulamentação prioritária para empreendimentos localizados em ${stateInfo.name} (${stateInfo.uf}).`,
      disciplines: [
        'SAIDAS_EMERGENCIA',
        'EXTINTORES',
        'HIDRANTES',
        'SPRINKLERS',
        'DETECCAO_ALARME',
        'COMPARTIMENTACAO',
        'CONTROLE_FUMACA',
        'INSTALACOES_ESPECIAIS',
        'GERAL_DOCUMENTAL',
      ],
      userExcerpt: '',
      updateHistory: [
        {
          date: now.slice(0, 10),
          note: `Jurisdição ${stateInfo.uf} (${stateInfo.agency}) estruturada. Anexe ou cadastre as ${stateInfo.normPrefix} oficiais aplicáveis.`,
          by: 'Sistema SYGMA AI',
        },
      ],
      updatedAt: now,
    });
  }
  return records;
}

/**
 * Checks whether a cited norm string references another Brazilian state's Fire Department!
 * Enforces strict rule: never apply SP's IT to MG/RJ/etc.
 */
export function detectWrongStateNormReference(
  citedCodeOrText: string,
  projectStateUf: string
): { mismatchedUf: string; agency: string } | null {
  const upper = citedCodeOrText.toUpperCase();
  const projectUpper = projectStateUf.toUpperCase();

  const patterns: Array<{ uf: string; agency: string; regex: RegExp }> = [
    { uf: 'SP', agency: 'CBPMESP', regex: /\b(CBPMESP|CBMESP|DECRET[OA]\s*(?:ESTADUAL\s*)?63\.?911|69\.?118|IT[-\s]?\d{1,2}\s*[/\-]\s*SP|\(SP\)|S[ÃA]O PAULO)\b/ },
    { uf: 'MG', agency: 'CBMMG', regex: /\b(CBMMG|IT[-\s]?\d{1,2}\s*[/\-]\s*MG|\(MG\)|MINAS GERAIS)\b/ },
    { uf: 'RJ', agency: 'CBMERJ', regex: /\b(CBMERJ|COSCIP[-\s]?RJ|DECRET[OA]\s*42\b|NT[-\s]?\d+-\d+\s*[/\-]?\s*CBMERJ|\(RJ\)|RIO DE JANEIRO)\b/ },
    { uf: 'RS', agency: 'CBMRS', regex: /\b(CBMRS|LEI\s*KISS|RTCBMRS|\(RS\)|RIO GRANDE DO SUL)\b/ },
    { uf: 'PR', agency: 'CBMPR', regex: /\b(CBMPR|NPT[-\s]?\d{1,3}|\(PR\)|PARAN[ÁA])\b/ },
    { uf: 'SC', agency: 'CBMSC', regex: /\b(CBMSC|IN[-\s]?\d{1,3}\s*[/\-]?\s*CBMSC|\(SC\)|SANTA CATARINA)\b/ },
    { uf: 'BA', agency: 'CBMBA', regex: /\b(CBMBA|\(BA\)|BAHIA)\b/ },
    { uf: 'GO', agency: 'CBMGO', regex: /\b(CBMGO|CERCON|\(GO\)|GOI[ÁA]S)\b/ },
    { uf: 'DF', agency: 'CBMDF', regex: /\b(CBMDF|\(DF\)|DISTRITO FEDERAL)\b/ },
    { uf: 'MT', agency: 'CBMMT', regex: /\b(CBMMT|NTCB[-\s]?\d{1,3}|\(MT\)|MATO GROSSO(?!\s+DO\s+SUL))\b/ },
    { uf: 'ES', agency: 'CBMES', regex: /\b(CBMES|ALCB|\(ES\)|ESP[ÍI]RITO SANTO)\b/ },
    { uf: 'PE', agency: 'CBMPE', regex: /\b(CBMPE|\(PE\)|PERNAMBUCO)\b/ },
    { uf: 'CE', agency: 'CBMCE', regex: /\b(CBMCE|\(CE\)|CEAR[ÁA])\b/ },
  ];

  for (const p of patterns) {
    if (p.uf !== projectUpper && p.regex.test(upper)) {
      return { mismatchedUf: p.uf, agency: p.agency };
    }
  }
  return null;
}

export function getStateJurisdiction(uf: string) {
  return (
    BRAZIL_STATES.find((s) => s.uf === uf.toUpperCase()) ?? {
      uf: uf.toUpperCase(),
      name: uf.toUpperCase(),
      region: 'Sudeste' as const,
      agency: `CBM${uf.toUpperCase()}`,
      normPrefix: 'IT / NT',
      typicalLicenseTerms: 'Confirmar nomenclatura oficial no CBM estadual',
    }
  );
}
