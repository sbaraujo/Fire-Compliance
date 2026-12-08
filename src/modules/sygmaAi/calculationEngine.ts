/**
 * Deterministic Fire Safety Engineering Calculation Engine.
 *
 * Completely independent from generative AI text generation!
 * Every calculation exposes explicit formulas, variables, units, hypotheses, consistency checks,
 * and verifiable memory of calculation text.
 *
 * IMPORTANT NORMATIVE PRINCIPLE:
 * Thresholds/coefficients (such as m²/person density, capacity C per UP, nozzle pressure, duration)
 * vary by state CBM regulation and ABNT NBR edition. Therefore, the engineer supplies or confirms
 * each parameter explicitly — the engine NEVER silently fabricates state code limits.
 */

import type { AuditDiscipline, CalculationKind } from './types';

export interface CalculationOutput {
  kind: CalculationKind;
  title: string;
  discipline: AuditDiscipline;
  formulaLatexText: string;
  variablesDesc: Array<{ symbol: string; meaning: string; unit: string; value: string }>;
  inputs: Record<string, number | string>;
  hypotheses: string[];
  results: Array<{ label: string; value: string; unit: string; highlight?: boolean }>;
  consistencyChecks: Array<{ status: 'OK' | 'ALERTA'; message: string }>;
  normReference: string;
  memoryText: string;
}

function pos(v: number, fallback = 0): number {
  return Number.isFinite(v) && v >= 0 ? v : fallback;
}

function fmt(v: number, decimals = 2): string {
  return Number.isFinite(v) ? v.toFixed(decimals) : '0.00';
}

function buildMemory(out: Omit<CalculationOutput, 'memoryText'>): string {
  const lines = [
    `MEMÓRIA DE CÁLCULO — ${out.title.toUpperCase()}`,
    `Disciplina: ${out.discipline}`,
    `Referência normativa (confirmar edição/UF): ${out.normReference}`,
    '',
    '1. FÓRMULA(S) UTILIZADA(S):',
    out.formulaLatexText,
    '',
    '2. VARIÁVEIS E DADOS DE ENTRADA:',
    ...out.variablesDesc.map((v) => `  • ${v.symbol} (${v.meaning}): ${v.value} ${v.unit}`),
    '',
    '3. HIPÓTESES E PREMISSAS:',
    ...out.hypotheses.map((h) => `  • ${h}`),
    '',
    '4. RESULTADOS DETERMINÍSTICOS:',
    ...out.results.map((r) => `  • ${r.label}: ${r.value} ${r.unit}`),
    '',
    '5. VERIFICAÇÕES DE CONSISTÊNCIA:',
    ...out.consistencyChecks.map((c) => `  • [${c.status}] ${c.message}`),
    '',
    'Nota: Cálculo executado por motor matemático determinístico (sem estimativa probabilística de IA). O engenheiro responsável deve validar os parâmetros adotados conforme legislação estadual vigente.',
  ];
  return lines.join('\n');
}

/** 1. População, Unidades de Passagem (UP) e Capacidade de Escoamento */
export function calcSaidasPopulacao(params: {
  areaM2: number;
  densidadeM2PorPessoa: number;
  populacaoInformada?: number;
  capacidadeC: number; // pessoas por UP (acessos/escadas/portas — informado pelo eng.)
  larguraUnitariaUPm: number; // normalmente 0,55 m (confirmar norma estadual)
  larguraDisponivelM: number;
  numSaidasDisponiveis: number;
}): CalculationOutput {
  const area = pos(params.areaM2);
  const dens = Math.max(0.1, pos(params.densidadeM2PorPessoa, 7));
  const popCalculada = Math.ceil(area / dens);
  const pop = params.populacaoInformada && params.populacaoInformada > 0 ? Math.ceil(params.populacaoInformada) : popCalculada;
  const C = Math.max(1, pos(params.capacidadeC, 60));
  const uWidth = Math.max(0.1, pos(params.larguraUnitariaUPm, 0.55));
  const largDisp = pos(params.larguraDisponivelM);
  const nSaidas = Math.max(0, Math.floor(pos(params.numSaidasDisponiveis)));

  const N_exato = pop / C;
  const N_inteiro = Math.ceil(N_exato);
  const larguraNecessariaM = N_inteiro * uWidth;
  const upDisponivel = Math.floor(largDisp / uWidth);
  const capacidadeDisponivel = upDisponivel * C;
  const margemPessoas = capacidadeDisponivel - pop;

  const checks: Array<{ status: 'OK' | 'ALERTA'; message: string }> = [];
  if (largDisp >= larguraNecessariaM && larguraNecessariaM > 0) {
    checks.push({
      status: 'OK',
      message: `Largura disponível (${fmt(largDisp)} m) atende ou supera a largura calculada (${fmt(larguraNecessariaM)} m) para os parâmetros informados.`,
    });
  } else {
    checks.push({
      status: 'ALERTA',
      message: `Déficit de largura de escoamento: disponível ${fmt(largDisp)} m < necessário ${fmt(larguraNecessariaM)} m (diferença de ${fmt(larguraNecessariaM - largDisp)} m).`,
    });
  }
  if (nSaidas < 2 && pop > 50) {
    checks.push({
      status: 'ALERTA',
      message: `Apenas ${nSaidas} saída(s) informada(s) para população de ${pop} pessoas. Verificar exigência de quantidade mínima de saídas na norma estadual/NBR 9077.`,
    });
  } else {
    checks.push({
      status: 'OK',
      message: `${nSaidas} saída(s) informada(s) — conferir distribuição geométrica, distância máxima de percurso e regra de bloqueio de uma saída na IT da UF.`,
    });
  }

  const base: Omit<CalculationOutput, 'memoryText'> = {
    kind: 'SAIDAS_POPULACAO',
    title: 'Dimensionamento de Saídas de Emergência (População e UP)',
    discipline: 'SAIDAS_EMERGENCIA',
    formulaLatexText: 'P = ⌈A / d⌉  |  N = ⌈P / C⌉  |  L_req = N × u  |  Cap_disp = ⌊L_disp / u⌋ × C',
    variablesDesc: [
      { symbol: 'A', meaning: 'Área útil / construída do pavimento', unit: 'm²', value: fmt(area) },
      { symbol: 'd', meaning: 'Índice de densidade populacional adotado', unit: 'm²/pessoa', value: fmt(dens) },
      { symbol: 'P', meaning: 'População considerada no cálculo', unit: 'pessoas', value: String(pop) },
      { symbol: 'C', meaning: 'Capacidade da unidade de passagem (parâmetro adotado)', unit: 'pessoas/UP', value: fmt(C, 0) },
      { symbol: 'u', meaning: 'Largura de 1 unidade de passagem', unit: 'm', value: fmt(uWidth) },
      { symbol: 'L_disp', meaning: 'Soma das larguras livres disponíveis', unit: 'm', value: fmt(largDisp) },
    ],
    inputs: { ...params },
    hypotheses: [
      'Arredondamento sempre para o inteiro imediatamente superior em P e N (conservador).',
      'Parâmetros d, C e u fornecidos pelo engenheiro conforme ocupação e legislação estadual aplicável.',
      'Não substitui a verificação de largura mínima absoluta de portas/escadas nem percurso máximo de fuga.',
    ],
    results: [
      { label: 'População calculada (A/d)', value: String(popCalculada), unit: 'pessoas' },
      { label: 'População adotada (P)', value: String(pop), unit: 'pessoas' },
      { label: 'Unidades de passagem (N exato)', value: fmt(N_exato, 3), unit: 'UP' },
      { label: 'Unidades de passagem (N adotado)', value: String(N_inteiro), unit: 'UP', highlight: true },
      { label: 'Largura mínima calculada (L_req)', value: fmt(larguraNecessariaM), unit: 'm', highlight: true },
      { label: 'UP livres disponíveis (⌊L_disp/u⌋)', value: String(upDisponivel), unit: 'UP' },
      { label: 'Capacidade de escoamento disponível', value: String(capacidadeDisponivel), unit: 'pessoas' },
      { label: 'Saldo de capacidade', value: `${margemPessoas >= 0 ? '+' : ''}${margemPessoas}`, unit: 'pessoas' },
    ],
    consistencyChecks: checks,
    normReference: 'ABNT NBR 9077 e IT/NT estadual de Saídas de Emergência (confirmar edição vigente).',
  };
  return { ...base, memoryText: buildMemory(base) };
}

/** 2. Perda de Carga Hidráulica — Fórmula de Hazen-Williams */
export function calcHazenWilliams(params: {
  vazaoLmin: number;
  diametroInternoMm: number;
  comprimentoRealM: number;
  comprimentoEquivalenteM: number;
  coeficienteC: number;
}): CalculationOutput {
  const Q_lmin = Math.max(0.01, pos(params.vazaoLmin, 150));
  const D_mm = Math.max(5, pos(params.diametroInternoMm, 63));
  const L_real = pos(params.comprimentoRealM);
  const L_eq = pos(params.comprimentoEquivalenteM);
  const L_tot = L_real + L_eq;
  const C = Math.max(40, pos(params.coeficienteC, 120));

  const Q_m3s = Q_lmin / 60000;
  const D_m = D_mm / 1000;
  // SI Hazen-Williams: J (m/m) = 10.643 * Q^1.852 / (C^1.852 * D^4.87)
  const J_mm = (10.643 * Math.pow(Q_m3s, 1.852)) / (Math.pow(C, 1.852) * Math.pow(D_m, 4.87));
  const hf_mca = J_mm * L_tot;
  const hf_kpa = hf_mca * 9.80665;
  const hf_bar = hf_kpa / 100;
  const areaSecM2 = (Math.PI * D_m * D_m) / 4;
  const vel_ms = Q_m3s / areaSecM2;

  const checks: Array<{ status: 'OK' | 'ALERTA'; message: string }> = [];
  if (vel_ms > 5.0) {
    checks.push({
      status: 'ALERTA',
      message: `Velocidade elevada (${fmt(vel_ms)} m/s). Conferir limite normativo de velocidade em tubulações (frequentemente 5 m/s em hidrantes — confirmar norma da UF/NBR).`,
    });
  } else {
    checks.push({
      status: 'OK',
      message: `Velocidade de escoamento de ${fmt(vel_ms)} m/s dentro da faixa usual de verificação (confirmar limite na norma aplicável).`,
    });
  }
  if (D_mm < 50) {
    checks.push({
      status: 'ALERTA',
      message: `Diâmetro interno ${fmt(D_mm, 1)} mm inferior a 50 mm — confirmar se é admissível para o sistema (ex.: mangotinho/ramal de sprinkler).`,
    });
  }

  const base: Omit<CalculationOutput, 'memoryText'> = {
    kind: 'PERDA_CARGA_HAZEN',
    title: 'Perda de Carga Hidráulica — Hazen-Williams',
    discipline: 'HIDRANTES',
    formulaLatexText: 'J = 10,643 × Q^1,852 / (C^1,852 × D^4,87)  |  ΔH = J × (L_real + L_eq)  |  v = 4Q / (πD²)',
    variablesDesc: [
      { symbol: 'Q', meaning: 'Vazão no trecho', unit: 'L/min', value: fmt(Q_lmin) },
      { symbol: 'D', meaning: 'Diâmetro interno real da tubulação', unit: 'mm', value: fmt(D_mm, 1) },
      { symbol: 'C', meaning: 'Coeficiente de rugosidade de Hazen-Williams', unit: 'adim.', value: fmt(C, 0) },
      { symbol: 'L_real', meaning: 'Comprimento físico do trecho', unit: 'm', value: fmt(L_real) },
      { symbol: 'L_eq', meaning: 'Comprimento equivalente de conexões/válvulas', unit: 'm', value: fmt(L_eq) },
      { symbol: 'L_tot', meaning: 'Comprimento total (L_real + L_eq)', unit: 'm', value: fmt(L_tot) },
    ],
    inputs: { ...params },
    hypotheses: [
      'Fluido: água limpa a ~20 °C em regime turbulento.',
      'Coeficiente C adotado conforme material da tubulação e norma aplicável (ex.: aço carbono novo/usado, cobre, CPVC).',
      'Conversão adotada: 1 mca = 9,80665 kPa = 0,09807 bar.',
    ],
    results: [
      { label: 'Vazão em SI (Q)', value: fmt(Q_m3s, 6), unit: 'm³/s' },
      { label: 'Perda unitária (J)', value: fmt(J_mm, 5), unit: 'mca/m' },
      { label: 'Perda de carga total (ΔH)', value: fmt(hf_mca, 3), unit: 'mca', highlight: true },
      { label: 'Perda de carga total (kPa)', value: fmt(hf_kpa, 2), unit: 'kPa' },
      { label: 'Perda de carga total (bar)', value: fmt(hf_bar, 3), unit: 'bar' },
      { label: 'Velocidade média (v)', value: fmt(vel_ms, 2), unit: 'm/s', highlight: true },
    ],
    consistencyChecks: checks,
    normReference: 'ABNT NBR 13714 / ABNT NBR 10897 e IT/NT estadual (confirmar edição vigente).',
  };
  return { ...base, memoryText: buildMemory(base) };
}

/** 3. Perda de Carga Hidráulica — Darcy-Weisbach (Swamee-Jain) */
export function calcDarcyWeisbach(params: {
  vazaoLmin: number;
  diametroInternoMm: number;
  comprimentoTotalM: number;
  rugosidadeAbsolutaMm: number;
  viscosidadeCinematicaM2s: number;
}): CalculationOutput {
  const Q_lmin = Math.max(0.01, pos(params.vazaoLmin, 150));
  const D_mm = Math.max(5, pos(params.diametroInternoMm, 63));
  const L = pos(params.comprimentoTotalM);
  const eps_mm = Math.max(0.0005, pos(params.rugosidadeAbsolutaMm, 0.045));
  const nu = Math.max(1e-7, pos(params.viscosidadeCinematicaM2s, 1.004e-6));
  const g = 9.80665;

  const Q = Q_lmin / 60000;
  const D = D_mm / 1000;
  const eps = eps_mm / 1000;
  const v = (4 * Q) / (Math.PI * D * D);
  const Re = (v * D) / nu;
  let f = 0.02;
  let regime = 'Turbulento (Swamee-Jain)';
  if (Re < 2300) {
    f = Re > 0 ? 64 / Re : 0;
    regime = 'Laminar (f = 64/Re)';
  } else {
    const term = eps / (3.7 * D) + 5.74 / Math.pow(Re, 0.9);
    f = 0.25 / Math.pow(Math.log10(term), 2);
  }
  const hf_mca = f * (L / D) * ((v * v) / (2 * g));

  const base: Omit<CalculationOutput, 'memoryText'> = {
    kind: 'PERDA_CARGA_DARCY',
    title: 'Perda de Carga — Darcy-Weisbach (Swamee-Jain)',
    discipline: 'HIDRANTES',
    formulaLatexText: 'ΔH = f × (L/D) × (v² / 2g)  |  Re = vD/ν  |  f = 0,25 / [log10(ε/(3,7D) + 5,74/Re^0,9)]²',
    variablesDesc: [
      { symbol: 'Q', meaning: 'Vazão', unit: 'L/min', value: fmt(Q_lmin) },
      { symbol: 'D', meaning: 'Diâmetro interno', unit: 'mm', value: fmt(D_mm, 1) },
      { symbol: 'L', meaning: 'Comprimento total', unit: 'm', value: fmt(L) },
      { symbol: 'ε', meaning: 'Rugosidade absoluta', unit: 'mm', value: fmt(eps_mm, 4) },
      { symbol: 'ν', meaning: 'Viscosidade cinemática da água', unit: 'm²/s', value: nu.toExponential(3) },
    ],
    inputs: { ...params },
    hypotheses: [
      'Aproximação explícita de Swamee-Jain para Colebrook-White quando Re ≥ 2300.',
      'Aceleração da gravidade g = 9,80665 m/s².',
    ],
    results: [
      { label: 'Velocidade média (v)', value: fmt(v, 2), unit: 'm/s' },
      { label: 'Número de Reynolds (Re)', value: Math.round(Re).toLocaleString('pt-BR'), unit: 'adim.' },
      { label: 'Regime de escoamento', value: regime, unit: '' },
      { label: 'Fator de atrito (f)', value: fmt(f, 5), unit: 'adim.' },
      { label: 'Perda de carga total (ΔH)', value: fmt(hf_mca, 3), unit: 'mca', highlight: true },
      { label: 'Perda de carga (kPa)', value: fmt(hf_mca * g, 2), unit: 'kPa' },
    ],
    consistencyChecks: [
      {
        status: v <= 5 ? 'OK' : 'ALERTA',
        message: v <= 5 ? 'Velocidade dentro da faixa usual (≤ 5 m/s).' : `Velocidade acima de 5 m/s (${fmt(v)} m/s).`,
      },
    ],
    normReference: 'Equação universal da perda de carga (mecânica dos fluidos aplicada a redes de incêndio).',
  };
  return { ...base, memoryText: buildMemory(base) };
}

/** 4. Hidrantes & Reserva Técnica de Incêndio (RTI) */
export function calcHidrantesRti(params: {
  numEsguichosSimultaneos: number;
  vazaoPorEsguichoLmin: number;
  tempoAutonomiaMin: number;
  pressaoEsguichoMca: number;
  perdaMangueiraMca: number;
  perdaTubulacaoMca: number;
  desnivelGeometricoM: number;
  rtiProjetadaLitros: number;
}): CalculationOutput {
  const n = Math.max(1, Math.floor(pos(params.numEsguichosSimultaneos, 2)));
  const qUnit = Math.max(1, pos(params.vazaoPorEsguichoLmin, 150));
  const tMin = Math.max(1, pos(params.tempoAutonomiaMin, 60));
  const pEsg = pos(params.pressaoEsguichoMca);
  const pMang = pos(params.perdaMangueiraMca);
  const pTub = pos(params.perdaTubulacaoMca);
  const dz = params.desnivelGeometricoM;
  const rtiProj = pos(params.rtiProjetadaLitros);

  const qTotalLmin = n * qUnit;
  const qTotalM3h = (qTotalLmin * 60) / 1000;
  const rtiMinLitros = qTotalLmin * tMin;
  const rtiMinM3 = rtiMinLitros / 1000;
  const amtMca = pEsg + pMang + pTub + dz;
  const saldoRti = rtiProj - rtiMinLitros;

  const checks: Array<{ status: 'OK' | 'ALERTA'; message: string }> = [];
  if (rtiProj > 0) {
    if (rtiProj >= rtiMinLitros) {
      checks.push({
        status: 'OK',
        message: `RTI projetada (${rtiProj.toLocaleString('pt-BR')} L) atende ao volume mínimo calculado (${rtiMinLitros.toLocaleString('pt-BR')} L). Saldo: +${saldoRti.toLocaleString('pt-BR')} L.`,
      });
    } else {
      checks.push({
        status: 'ALERTA',
        message: `RTI projetada (${rtiProj.toLocaleString('pt-BR')} L) é INFERIOR ao volume mínimo calculado (${rtiMinLitros.toLocaleString('pt-BR')} L). Déficit: ${Math.abs(saldoRti).toLocaleString('pt-BR')} L.`,
      });
    }
  } else {
    checks.push({
      status: 'ALERTA',
      message: 'Informe a RTI projetada para confronto automático de conformidade.',
    });
  }

  const base: Omit<CalculationOutput, 'memoryText'> = {
    kind: 'HIDRANTES_RTI',
    title: 'Hidrantes / Mangotinhos — Vazão, AMT e Reserva Técnica (RTI)',
    discipline: 'HIDRANTES',
    formulaLatexText: 'Q_tot = n × q_unit  |  RTI = Q_tot × t  |  AMT = P_esg + ΔH_mang + ΔH_tub + Δz',
    variablesDesc: [
      { symbol: 'n', meaning: 'Número de hidrantes/esguichos simultâneos', unit: 'un', value: String(n) },
      { symbol: 'q_unit', meaning: 'Vazão mínima por esguicho (parâmetro adotado)', unit: 'L/min', value: fmt(qUnit) },
      { symbol: 't', meaning: 'Tempo mínimo de autonomia adotado', unit: 'min', value: fmt(tMin, 0) },
      { symbol: 'P_esg', meaning: 'Pressão requerida no esguicho mais desfavorável', unit: 'mca', value: fmt(pEsg) },
      { symbol: 'ΔH_mang', meaning: 'Perda de carga nas mangueiras/esguicho', unit: 'mca', value: fmt(pMang) },
      { symbol: 'ΔH_tub', meaning: 'Perda de carga na tubulação principal/sucção', unit: 'mca', value: fmt(pTub) },
      { symbol: 'Δz', meaning: 'Desnível geométrico (+ subida / - descida)', unit: 'm', value: fmt(dz) },
    ],
    inputs: { ...params },
    hypotheses: [
      'Cálculo preliminar do ramal mais desfavorável; o balanceamento exato de pressão entre o 1º e o 2º hidrante (equação de orifício Q = K√P) deve ser confirmado na planilha nó-a-nó.',
      'Parâmetros de vazão, pressão e tempo de autonomia variam conforme tipo de sistema e IT estadual.',
    ],
    results: [
      { label: 'Vazão total mínima (Q_tot)', value: fmt(qTotalLmin, 1), unit: 'L/min', highlight: true },
      { label: 'Vazão total (m³/h)', value: fmt(qTotalM3h, 2), unit: 'm³/h' },
      { label: 'RTI mínima calculada', value: Math.ceil(rtiMinLitros).toLocaleString('pt-BR'), unit: 'L', highlight: true },
      { label: 'RTI mínima (m³)', value: fmt(rtiMinM3, 2), unit: 'm³' },
      { label: 'Altura manométrica estimada (AMT)', value: fmt(amtMca, 2), unit: 'mca', highlight: true },
      { label: 'Saldo RTI (Projetada − Mínima)', value: rtiProj > 0 ? `${saldoRti >= 0 ? '+' : ''}${Math.round(saldoRti).toLocaleString('pt-BR')}` : 'N/I', unit: rtiProj > 0 ? 'L' : '' },
    ],
    consistencyChecks: checks,
    normReference: 'ABNT NBR 13714 e IT/NT estadual de Hidrantes e Mangotinhos (confirmar edição vigente).',
  };
  return { ...base, memoryText: buildMemory(base) };
}

/** 5. Sprinklers (Chuveiros Automáticos) */
export function calcSprinklers(params: {
  areaOperacaoM2: number;
  densidadeMmMin: number;
  areaCoberturaBicoM2: number;
  fatorK: number; // L/min / bar^0.5
  vazaoHidrantesAdicionalLmin: number;
  tempoAutonomiaMin: number;
}): CalculationOutput {
  const A_op = Math.max(1, pos(params.areaOperacaoM2, 139));
  const dens = Math.max(0.5, pos(params.densidadeMmMin, 4.1));
  const A_bico = Math.max(1, pos(params.areaCoberturaBicoM2, 12.1));
  const K = Math.max(1, pos(params.fatorK, 80));
  const qHidr = pos(params.vazaoHidrantesAdicionalLmin);
  const tMin = Math.max(1, pos(params.tempoAutonomiaMin, 60));

  const nBicos = Math.ceil(A_op / A_bico);
  const qBicoMin = dens * A_bico; // 1 mm/min = 1 L/(min·m²)
  const pBicoBar = Math.pow(qBicoMin / K, 2);
  const pBicoMca = pBicoBar * 10.1972;
  const qSpkTotalLmin = nBicos * qBicoMin;
  const qDemandaTotalLmin = qSpkTotalLmin + qHidr;
  const reservaLitros = qDemandaTotalLmin * tMin;

  const base: Omit<CalculationOutput, 'memoryText'> = {
    kind: 'SPRINKLERS',
    title: 'Pré-Dimensionamento de Chuveiros Automáticos (Sprinklers)',
    discipline: 'SPRINKLERS',
    formulaLatexText: 'N_bicos = ⌈A_op / A_bico⌉  |  q_bico = d × A_bico  |  P_min = (q_bico / K)²  |  V = (N_bicos·q_bico + Q_hidr) × t',
    variablesDesc: [
      { symbol: 'A_op', meaning: 'Área de operação adotada', unit: 'm²', value: fmt(A_op) },
      { symbol: 'd', meaning: 'Densidade de aplicação adotada', unit: 'mm/min', value: fmt(dens) },
      { symbol: 'A_bico', meaning: 'Área de cobertura por bico (S × L)', unit: 'm²', value: fmt(A_bico) },
      { symbol: 'K', meaning: 'Fator K métrico do chuveiro', unit: 'L/min·bar⁻⁰·⁵', value: fmt(K, 1) },
      { symbol: 'Q_hidr', meaning: 'Demanda adicional de mangueiras (quando aplicável)', unit: 'L/min', value: fmt(qHidr) },
      { symbol: 't', meaning: 'Duração mínima adotada', unit: 'min', value: fmt(tMin, 0) },
    ],
    inputs: { ...params },
    hypotheses: [
      'Equivalência exata: 1 mm/min = 1 L/(min·m²).',
      'Não considera o acréscimo de vazão nos bicos mais próximos da alimentação (desbalanceamento hidráulico da malha); exige cálculo hidráulico completo na memória de cálculo.',
    ],
    results: [
      { label: 'Bicos simultâneos estimados (N_bicos)', value: String(nBicos), unit: 'un', highlight: true },
      { label: 'Vazão mínima no bico remoto (q_bico)', value: fmt(qBicoMin, 2), unit: 'L/min' },
      { label: 'Pressão mínima no bico remoto (bar)', value: fmt(pBicoBar, 3), unit: 'bar', highlight: true },
      { label: 'Pressão mínima no bico remoto (mca)', value: fmt(pBicoMca, 2), unit: 'mca' },
      { label: 'Vazão base de sprinklers', value: fmt(qSpkTotalLmin, 1), unit: 'L/min' },
      { label: 'Demanda total (Spk + mangueiras)', value: fmt(qDemandaTotalLmin, 1), unit: 'L/min', highlight: true },
      { label: 'Reserva técnica estimada', value: Math.ceil(reservaLitros).toLocaleString('pt-BR'), unit: 'L', highlight: true },
    ],
    consistencyChecks: [
      {
        status: pBicoBar >= 0.5 ? 'OK' : 'ALERTA',
        message:
          pBicoBar >= 0.5
            ? `Pressão no bico (${fmt(pBicoBar, 2)} bar) ≥ 0,5 bar (verificar pressão mínima específica do modelo/norma).`
            : `Pressão calculada (${fmt(pBicoBar, 2)} bar) abaixo de 0,5 bar — verificar pressão mínima operacional do bico conforme ABNT NBR 10897.`,
      },
    ],
    normReference: 'ABNT NBR 10897 e IT/NT estadual de Chuveiros Automáticos (confirmar edição vigente).',
  };
  return { ...base, memoryText: buildMemory(base) };
}

/** 6. Potência de Bomba de Incêndio e NPSH Disponível */
export function calcBombaIncendio(params: {
  vazaoLmin: number;
  amtMca: number;
  rendimentoPercent: number;
  fatorReservaMotor: number;
  pressaoAtmMca: number;
  alturaSuccaoM: number; // + positiva (afogada), - negativa (aspiração)
  perdaSuccaoMca: number;
  pressaoVaporMca: number;
}): CalculationOutput {
  const Q_lmin = Math.max(1, pos(params.vazaoLmin, 300));
  const H = Math.max(0.1, pos(params.amtMca, 40));
  const eta = Math.min(0.95, Math.max(0.15, pos(params.rendimentoPercent, 60) / 100));
  const fMotor = Math.max(1.0, pos(params.fatorReservaMotor, 1.15));

  const Q_m3s = Q_lmin / 60000;
  const gamma = 9806.65; // N/m³ água a ~20°C
  const potHidrW = gamma * Q_m3s * H;
  const potEixoKw = potHidrW / 1000 / eta;
  const potEixoCv = potEixoKw / 0.735499;
  const potMotorCv = potEixoCv * fMotor;
  const potMotorKw = potEixoKw * fMotor;
  const npshd = params.pressaoAtmMca + params.alturaSuccaoM - pos(params.perdaSuccaoMca) - pos(params.pressaoVaporMca);

  const checks: Array<{ status: 'OK' | 'ALERTA'; message: string }> = [
    {
      status: npshd >= 3 ? 'OK' : 'ALERTA',
      message:
        npshd >= 3
          ? `NPSH disponível estimado: ${fmt(npshd)} mca — confirmar NPSH requerido na curva do fabricante (folga recomendada).`
          : `NPSH disponível baixo (${fmt(npshd)} mca) — risco potencial de cavitação! Revisar sucção / afogamento.`,
    },
    {
      status: params.alturaSuccaoM >= 0 ? 'OK' : 'ALERTA',
      message:
        params.alturaSuccaoM >= 0
          ? 'Sucção positiva (bomba afogada) informada.'
          : 'Sucção negativa informada — confirmar restrições normativas e válvula de pé/escorva na IT da UF.',
    },
  ];

  const base: Omit<CalculationOutput, 'memoryText'> = {
    kind: 'BOMBA_INCENDIO',
    title: 'Dimensionamento de Bomba de Incêndio (Potência e NPSHd)',
    discipline: 'HIDRANTES',
    formulaLatexText: 'P_eixo(kW) = (γ·Q·H) / (1000·η)  |  P(cv) = P(kW) / 0,7355  |  NPSHd = P_atm + Z_s − ΔH_s − P_v',
    variablesDesc: [
      { symbol: 'Q', meaning: 'Vazão nominal da bomba', unit: 'L/min', value: fmt(Q_lmin) },
      { symbol: 'H', meaning: 'Altura manométrica total (AMT)', unit: 'mca', value: fmt(H) },
      { symbol: 'η', meaning: 'Rendimento global da bomba (curva fabricante)', unit: '%', value: fmt(eta * 100, 1) },
      { symbol: 'F_seg', meaning: 'Fator de margem do acionador', unit: 'adim.', value: fmt(fMotor) },
      { symbol: 'Z_s', meaning: 'Altura de sucção (+ afogada / − negativa)', unit: 'm', value: fmt(params.alturaSuccaoM) },
    ],
    inputs: { ...params },
    hypotheses: [
      'Peso específico da água γ = 9.806,65 N/m³ (~20 °C).',
      '1 cv (métrico) = 0,735499 kW.',
      'Selecionar motor comercial imediatamente superior e verificar ponto de 150% da vazão nominal conforme norma.',
    ],
    results: [
      { label: 'Potência hidráulica', value: fmt(potHidrW / 1000, 2), unit: 'kW' },
      { label: 'Potência no eixo (kW)', value: fmt(potEixoKw, 2), unit: 'kW', highlight: true },
      { label: 'Potência no eixo (cv)', value: fmt(potEixoCv, 2), unit: 'cv', highlight: true },
      { label: 'Potência c/ margem (kW)', value: fmt(potMotorKw, 2), unit: 'kW' },
      { label: 'Potência c/ margem (cv)', value: fmt(potMotorCv, 2), unit: 'cv', highlight: true },
      { label: 'NPSH disponível (NPSHd)', value: fmt(npshd, 2), unit: 'mca' },
    ],
    consistencyChecks: checks,
    normReference: 'ABNT NBR 13714 / ABNT NBR 10897 / ABNT NBR 16704 (confirmar edição vigente).',
  };
  return { ...base, memoryText: buildMemory(base) };
}

/** 7. Autonomia de Baterias (Detecção/Alarme SDAI ou Iluminação de Emergência) */
export function calcAutonomiaBaterias(params: {
  correnteSupervisaoA: number;
  horasSupervisao: number;
  correnteAlarmeA: number;
  minutosAlarme: number;
  fatorSeguranca: number;
  bateriaProjetadaAh: number;
}): CalculationOutput {
  const iSup = pos(params.correnteSupervisaoA);
  const hSup = pos(params.horasSupervisao);
  const iAl = pos(params.correnteAlarmeA);
  const hAl = pos(params.minutosAlarme) / 60;
  const fSeg = Math.max(1.0, pos(params.fatorSeguranca, 1.25));
  const batProj = pos(params.bateriaProjetadaAh);

  const ahBase = iSup * hSup + iAl * hAl;
  const ahMin = ahBase * fSeg;

  const base: Omit<CalculationOutput, 'memoryText'> = {
    kind: 'AUTONOMIA_BATERIAS',
    title: 'Autonomia de Baterias (SDAI / Iluminação de Emergência)',
    discipline: 'DETECCAO_ALARME',
    formulaLatexText: 'C_min(Ah) = (I_sup × t_sup + I_alarme × t_alarme) × F_seg',
    variablesDesc: [
      { symbol: 'I_sup', meaning: 'Corrente total em supervisão', unit: 'A', value: fmt(iSup, 3) },
      { symbol: 't_sup', meaning: 'Tempo em supervisão', unit: 'h', value: fmt(hSup, 1) },
      { symbol: 'I_alarme', meaning: 'Corrente total em alarme / carga emergência', unit: 'A', value: fmt(iAl, 3) },
      { symbol: 't_alarme', meaning: 'Tempo em alarme / emergência', unit: 'min', value: fmt(params.minutosAlarme, 0) },
      { symbol: 'F_seg', meaning: 'Fator de envelhecimento / reserva', unit: 'adim.', value: fmt(fSeg, 2) },
    ],
    inputs: { ...params },
    hypotheses: [
      'Considerar consumo de todos os módulos, laços, sirenes, repetidoras ou luminárias alimentadas pelo banco.',
      'Validar tempo mínimo de supervisão e alarme exigido pela ABNT NBR 17240 / ABNT NBR 10898 e IT da UF.',
    ],
    results: [
      { label: 'Consumo em supervisão', value: fmt(iSup * hSup, 2), unit: 'Ah' },
      { label: 'Consumo em alarme / emergência', value: fmt(iAl * hAl, 2), unit: 'Ah' },
      { label: 'Capacidade base (sem margem)', value: fmt(ahBase, 2), unit: 'Ah' },
      { label: 'Capacidade mínima requerida (C_min)', value: fmt(ahMin, 2), unit: 'Ah', highlight: true },
      { label: 'Saldo vs. bateria projetada', value: batProj > 0 ? `${batProj - ahMin >= 0 ? '+' : ''}${fmt(batProj - ahMin, 2)}` : 'N/I', unit: batProj > 0 ? 'Ah' : '' },
    ],
    consistencyChecks: [
      {
        status: batProj <= 0 || batProj >= ahMin ? 'OK' : 'ALERTA',
        message:
          batProj <= 0
            ? 'Informe a capacidade projetada (Ah) para verificação de saldo.'
            : batProj >= ahMin
            ? `Banco projetado (${fmt(batProj)} Ah) atende à capacidade mínima calculada (${fmt(ahMin)} Ah).`
            : `Banco projetado (${fmt(batProj)} Ah) INSUFICIENTE para ${fmt(ahMin)} Ah requeridos.`,
      },
    ],
    normReference: 'ABNT NBR 17240 (SDAI) / ABNT NBR 10898 (Iluminação) — confirmar edição vigente.',
  };
  return { ...base, memoryText: buildMemory(base) };
}

/** 8. Cobertura Geométrica de Equipamentos (Extintores / Detectores) */
export function calcCoberturaEquipamentos(params: {
  tipoEquipamento: string;
  areaAmbienteM2: number;
  areaMaximaPorUnidadeM2: number;
  unidadesEmPlanta: number;
  raioCoberturaM: number;
}): CalculationOutput {
  const A = pos(params.areaAmbienteM2);
  const aMax = Math.max(1, pos(params.areaMaximaPorUnidadeM2, 81));
  const qtdPlanta = Math.max(0, Math.floor(pos(params.unidadesEmPlanta)));
  const raio = pos(params.raioCoberturaM);

  const qtdMinArea = Math.ceil(A / aMax);
  const areaCirculo = Math.PI * raio * raio;
  const espacamentoQuadradoM = raio > 0 ? raio * Math.SQRT2 : Math.sqrt(aMax);

  const base: Omit<CalculationOutput, 'memoryText'> = {
    kind: 'COBERTURA_EQUIPAMENTOS',
    title: `Cobertura Geométrica — ${params.tipoEquipamento}`,
    discipline: params.tipoEquipamento.toLowerCase().includes('extint') ? 'EXTINTORES' : 'DETECCAO_ALARME',
    formulaLatexText: 'N_min = ⌈A_ambiente / A_max_un⌉  |  L_malha = R × √2  |  A_círculo = π × R²',
    variablesDesc: [
      { symbol: 'A_amb', meaning: 'Área do ambiente/pavimento', unit: 'm²', value: fmt(A) },
      { symbol: 'A_max', meaning: 'Área máxima por unidade (adotada)', unit: 'm²/un', value: fmt(aMax) },
      { symbol: 'R', meaning: 'Raio de cobertura / caminhamento adotado', unit: 'm', value: fmt(raio) },
      { symbol: 'N_planta', meaning: 'Unidades identificadas na planta', unit: 'un', value: String(qtdPlanta) },
    ],
    inputs: { ...params },
    hypotheses: [
      'Cálculo puramente por área bruta; divisórias, vigas altas, inclinação de telhado e obstáculos exigem verificação geométrica real na planta.',
      'Parâmetros de área máxima e caminhamento devem ser confirmados na ABNT NBR 12693 / 17240 e IT da UF.',
    ],
    results: [
      { label: 'Quantidade mínima por área (N_min)', value: String(qtdMinArea), unit: 'un', highlight: true },
      { label: 'Quantidade em planta', value: String(qtdPlanta), unit: 'un' },
      { label: 'Diferença (Planta − Mínimo)', value: `${qtdPlanta - qtdMinArea >= 0 ? '+' : ''}${qtdPlanta - qtdMinArea}`, unit: 'un', highlight: true },
      { label: 'Espaçamento teórico malha quadrada', value: fmt(espacamentoQuadradoM, 2), unit: 'm' },
      { label: 'Área teórica do círculo (πR²)', value: fmt(areaCirculo, 1), unit: 'm²' },
    ],
    consistencyChecks: [
      {
        status: qtdPlanta >= qtdMinArea ? 'OK' : 'ALERTA',
        message:
          qtdPlanta >= qtdMinArea
            ? `Quantidade em planta (${qtdPlanta}) ≥ mínimo teórico por área (${qtdMinArea}). Conferir caminhamento real e obstáculos.`
            : `Déficit teórico: ${qtdPlanta} unidade(s) em planta contra ${qtdMinArea} mínima(s) apenas pelo critério de área.`,
      },
    ],
    normReference: 'ABNT NBR 12693 (Extintores) / ABNT NBR 17240 (Detectores) e IT estadual (confirmar edição vigente).',
  };
  return { ...base, memoryText: buildMemory(base) };
}

/** 9. Carga de Incêndio Específica (Método Determinístico por Inventário) */
export function calcCargaIncendioAux(params: {
  areaPisoM2: number;
  massaCombustivelKg: number;
  poderCalorificoMjKg: number;
  alturaPeDireitoM: number;
}): CalculationOutput {
  const A = Math.max(0.1, pos(params.areaPisoM2, 100));
  const M = pos(params.massaCombustivelKg);
  const H = pos(params.poderCalorificoMjKg);
  const pd = pos(params.alturaPeDireitoM, 3);

  const energiaTotalMj = M * H;
  const qfi = energiaTotalMj / A;
  const volumeM3 = A * pd;

  const base: Omit<CalculationOutput, 'memoryText'> = {
    kind: 'CARGA_INCENDIO_AUX',
    title: 'Carga de Incêndio Específica (qfi) e Volume do Compartimento',
    discipline: 'COMPARTIMENTACAO',
    formulaLatexText: 'q_fi = (Σ M_i × H_i) / A_f  |  Vol = A_f × h_pé-direito',
    variablesDesc: [
      { symbol: 'M', meaning: 'Massa total do material combustível informado', unit: 'kg', value: fmt(M, 1) },
      { symbol: 'H', meaning: 'Potencial calorífico específico adotado', unit: 'MJ/kg', value: fmt(H, 2) },
      { symbol: 'A_f', meaning: 'Área do piso do compartimento', unit: 'm²', value: fmt(A, 2) },
      { symbol: 'h', meaning: 'Pé-direito médio do compartimento', unit: 'm', value: fmt(pd, 2) },
    ],
    inputs: { ...params },
    hypotheses: [
      'Aplica-se ao método determinístico simplificado (para múltiplos materiais, somar Σ Mi·Hi).',
      'Enquadramento de risco (baixo/médio/alto) deve ser conferido na tabela da IT estadual vigente.',
    ],
    results: [
      { label: 'Energia calorífica total (Σ Mi·Hi)', value: energiaTotalMj.toLocaleString('pt-BR', { maximumFractionDigits: 1 }), unit: 'MJ' },
      { label: 'Carga de incêndio específica (q_fi)', value: fmt(qfi, 1), unit: 'MJ/m²', highlight: true },
      { label: 'Volume do compartimento', value: fmt(volumeM3, 1), unit: 'm³' },
    ],
    consistencyChecks: [
      {
        status: 'OK',
        message: 'Confirmar se a legislação estadual permite método determinístico ou exige carga probabilística por CNAE/ocupação.',
      },
    ],
    normReference: 'IT/NT estadual de Carga de Incêndio / ABNT NBR 14432 (confirmar edição vigente).',
  };
  return { ...base, memoryText: buildMemory(base) };
}
