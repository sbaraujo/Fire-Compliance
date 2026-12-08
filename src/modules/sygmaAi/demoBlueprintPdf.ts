/**
 * Real Vector PDF 1.4 Generator for [DEMO] Fire Safety Engineering Blueprints.
 *
 * Produces genuine vector PDF files (A3 landscape 1190 x 842 pt) readable by `pdfjs-dist`,
 * Adobe Acrobat, Chrome, and CAD tools — strictly marked `[DEMO]` so engineers can
 * immediately test 2-point scale calibration, CAD measurements, multimodal AI vision,
 * memorial cross-check discrepancies, and revision pixel+element comparison!
 */

function escapePdfText(str: string): string {
  // Replace Portuguese accents with ASCII equivalents for built-in Helvetica WinAnsi safety
  const ascii = str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
  return ascii;
}

function buildMinimalPdf(pageStreams: string[], widthPts = 842, heightPts = 595): Uint8Array {
  const objects: string[] = [];
  // 1: Catalog, 2: Pages, 3: Font Helvetica, 4: Font Helvetica-Bold
  const pageObjNums: number[] = [];
  const startObj = 5;

  for (let i = 0; i < pageStreams.length; i++) {
    pageObjNums.push(startObj + i * 2);
  }

  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageStreams.length} >>\nendobj\n`
  );
  objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');
  objects.push('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n');

  pageStreams.forEach((stream, idx) => {
    const pageNum = startObj + idx * 2;
    const contentNum = pageNum + 1;
    objects.push(
      `${pageNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${widthPts} ${heightPts}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentNum} 0 R >>\nendobj\n`
    );
    const streamBytesLen = new TextEncoder().encode(stream).length;
    objects.push(
      `${contentNum} 0 obj\n<< /Length ${streamBytesLen} >>\nstream\n${stream}\nendstream\nendobj\n`
    );
  });

  const chunks: string[] = ['%PDF-1.4\n'];
  const offsets: number[] = [0];
  let bytePos = new TextEncoder().encode(chunks[0]).length;

  for (const obj of objects) {
    offsets.push(bytePos);
    chunks.push(obj);
    bytePos += new TextEncoder().encode(obj).length;
  }

  const xrefPos = bytePos;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  chunks.push(xref, trailer);

  return new TextEncoder().encode(chunks.join(''));
}

function drawText(x: number, y: number, text: string, size = 9, bold = false, rgb = '0.06 0.15 0.25'): string {
  return `q ${rgb} rg BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td (${escapePdfText(text)}) Tj ET Q\n`;
}

function drawRect(x: number, y: number, w: number, h: number, strokeRgb = '0.1 0.16 0.24', lw = 1.5, fillRgb?: string): string {
  if (fillRgb) {
    return `q ${fillRgb} rg ${strokeRgb} RG ${lw} w ${x} ${y} ${w} ${h} re B Q\n`;
  }
  return `q ${strokeRgb} RG ${lw} w ${x} ${y} ${w} ${h} re S Q\n`;
}

function drawLine(x1: number, y1: number, x2: number, y2: number, rgb = '0.1 0.16 0.24', lw = 1, dash?: string): string {
  return `q ${rgb} RG ${lw} w ${dash ? `[${dash}] 0 d ` : ''}${x1} ${y1} m ${x2} ${y2} l S Q\n`;
}

function drawHydrant(x: number, y: number, code: string): string {
  return (
    drawRect(x - 9, y - 9, 18, 18, '0.78 0.08 0.08', 1.6, '0.99 0.88 0.88') +
    drawLine(x - 9, y - 9, x + 9, y + 9, '0.78 0.08 0.08', 1.2) +
    drawText(x - 9, y + 12, code, 7.5, true, '0.72 0.05 0.05')
  );
}

function drawExtinguisher(x: number, y: number, code: string): string {
  // Triangle symbol
  const tri = `q 0.99 0.93 0.85 rg 0.72 0.11 0.11 RG 1.4 w ${x} ${y + 9} m ${x - 8} ${y - 6} l ${x + 8} ${y - 6} l h B Q\n`;
  return tri + drawText(x - 10, y - 15, code, 6.5, true, '0.72 0.11 0.11');
}

function drawDetector(x: number, y: number, code: string): string {
  // Octagon-ish circle approximation
  const r = 6;
  const path = `q 0.88 0.94 0.99 rg 0.12 0.38 0.78 RG 1.1 w ${x - r} ${y} m ${x - 4} ${y + 4} l ${x} ${y + r} l ${x + 4} ${y + 4} l ${x + r} ${y} l ${x + 4} ${y - 4} l ${x} ${y - r} l ${x - 4} ${y - 4} l h B Q\n`;
  return path + drawText(x - 6, y + 8, code, 5.8, false, '0.12 0.38 0.78');
}

function drawExitMarker(x: number, y: number, label: string): string {
  return (
    drawRect(x - 24, y - 9, 48, 18, '0.06 0.48 0.25', 1.4, '0.86 0.97 0.90') +
    drawText(x - 20, y - 3, label, 6.8, true, '0.04 0.40 0.20')
  );
}

function buildFloorPlanPage(isRev01: boolean, stateUf: string): string {
  // Scale factor on sheet: 1 meter = 18 PDF points (so 30 m x 18 m building = 540 x 324 pt!)
  // Graphic scale bar: 10.00 m = 180 PDF points (x: 70 -> 250)
  const ox = 70;
  const oy = 185;
  const bw = 540; // 30.00 m
  const bh = 324; // 18.00 m

  let s = '';
  // Outer sheet frame
  s += drawRect(20, 20, 802, 555, '0.06 0.17 0.27', 1.6);
  s += drawRect(26, 26, 790, 543, '0.4 0.47 0.53', 0.6);

  // Subtle architectural grid
  for (let gx = ox; gx <= ox + bw; gx += 36) {
    s += drawLine(gx, oy, gx, oy + bh, '0.88 0.91 0.94', 0.4);
  }
  for (let gy = oy; gy <= oy + bh; gy += 36) {
    s += drawLine(ox, gy, ox + bw, gy, '0.88 0.91 0.94', 0.4);
  }

  // Header band
  s += drawText(
    42,
    548,
    `[DEMO] PLANTA DE PREVENCAO E COMBATE A INCENDIO - PAVIMENTO TERREO (${isRev01 ? 'REV. 01' : 'REV. 00'})`,
    11,
    true,
    '0.06 0.17 0.27'
  );
  s += drawText(
    42,
    535,
    `ARQUIVO VETORIAL DE DEMONSTRACAO - UF: ${stateUf} | ESCALA NOMINAL 1:100 | COTAS EM METROS | CALIBRAR PELA BARRA DE 10,00 m`,
    7.5,
    false,
    '0.35 0.42 0.49'
  );

  // Building outer perimeter walls (30.00 m x 18.00 m = 540 m2)
  s += drawRect(ox, oy, bw, bh, '0.08 0.14 0.20', 3.2, '0.98 0.99 1.0');

  // Interior room partitions
  // Left wing: Area Administrativa (10m x 10m) & Sala Eletrica (10m x 8m)
  s += drawLine(ox + 180, oy, ox + 180, oy + bh, '0.12 0.18 0.25', 2.0);
  s += drawLine(ox, oy + 144, ox + 180, oy + 144, '0.12 0.18 0.25', 1.8);
  // Central corridor width = 2.0 m (36 pt) running horizontally
  s += drawLine(ox + 180, oy + 144, ox + 432, oy + 144, '0.12 0.18 0.25', 1.6);
  s += drawLine(ox + 180, oy + 180, ox + 432, oy + 180, '0.12 0.18 0.25', 1.6);
  // Right wing: Deposito / Estoque (6m x 18m)
  s += drawLine(ox + 432, oy, ox + 432, oy + bh, '0.12 0.18 0.25', 2.2);
  // Staircase enclosure (Escada Protegida) top center-left
  s += drawRect(ox + 180, oy + 234, 90, 90, '0.06 0.35 0.25', 2.2, '0.92 0.97 0.95');
  for (let st = ox + 190; st < ox + 265; st += 9) {
    s += drawLine(st, oy + 240, st, oy + 278, '0.25 0.45 0.35', 0.7);
  }
  s += drawText(ox + 187, oy + 302, 'ESCADA EP-01', 7.2, true, '0.05 0.36 0.22');
  s += drawText(ox + 190, oy + 291, 'L = 1,20 m', 6.5, false, '0.05 0.36 0.22');

  // Room labels
  s += drawText(ox + 35, oy + 235, 'AREA ADMINISTRATIVA', 8.5, true);
  s += drawText(ox + 52, oy + 222, '10,00 x 10,00 m (100 m2)', 7);
  s += drawText(ox + 42, oy + 76, 'SALA ELETRICA / TI', 8.5, true);
  s += drawText(ox + 52, oy + 63, '10,00 x 8,00 m (80 m2)', 7);
  s += drawText(ox + 265, oy + 245, 'SALAO COMERCIAL / ATENDIMENTO', 8.5, true);
  s += drawText(ox + 290, oy + 232, '14,00 x 8,00 m', 7);
  s += drawText(ox + 255, oy + 72, 'SHOWROOM / EXPEDICAO', 8.5, true);
  s += drawText(ox + 275, oy + 59, '14,00 x 8,00 m', 7);
  s += drawText(ox + 248, oy + 159, 'CORREDOR / ROTA DE FUGA (L = 2,00 m)', 7, true, '0.06 0.46 0.25');
  s += drawText(ox + 448, oy + 170, 'DEPOSITO', 8.5, true);
  s += drawText(ox + 446, oy + 157, '6,00 x 18,00 m', 7);
  s += drawText(ox + 448, oy + 145, '(108 m2)', 7);

  // Fire pump house & RTI tank outside right wall
  s += drawRect(ox + bw + 20, oy + 20, 95, 76, '0.02 0.42 0.65', 1.6, '0.90 0.96 1.0');
  s += drawText(ox + bw + 28, oy + 72, 'CASA DE BOMBAS', 7.2, true, '0.02 0.36 0.56');
  s += drawText(ox + bw + 28, oy + 58, isRev01 ? 'RTI: 18.000 L' : 'RTI: 12.000 L', 7.2, true, isRev01 ? '0.04 0.45 0.22' : '0.78 0.08 0.08');
  s += drawText(ox + bw + 28, oy + 45, 'Q = 300 L/min', 6.5, false, '0.2 0.3 0.4');
  s += drawText(ox + bw + 28, oy + 34, 'H = 42 mca', 6.5, false, '0.2 0.3 0.4');

  // Escape route dashed green line
  s += drawLine(ox + 475, oy + 162, ox + 190, oy + 162, '0.06 0.55 0.28', 2.0, '6 3');
  s += drawLine(ox + 190, oy + 162, ox + 190, oy, '0.06 0.55 0.28', 2.0, '6 3');

  // Exits (Rev. 00 has 2 exits; Rev. 01 adds a 3rd rear exit in Deposito!)
  s += drawExitMarker(ox + 190, oy - 1, 'SAIDA 01');
  s += drawExitMarker(ox + 225, oy + bh + 1, 'SAIDA 02');
  if (isRev01) {
    s += drawExitMarker(ox + 485, oy + bh + 1, 'SAIDA 03');
    s += drawLine(ox + 485, oy + 162, ox + 485, oy + bh, '0.06 0.55 0.28', 2.0, '6 3');
  }

  // Hydrants (Rev. 00 has 3 hydrants vs 4 in memorial!; Rev. 01 adds H-04!)
  s += drawHydrant(ox + 164, oy + 162, 'H-01');
  s += drawHydrant(ox + 305, oy + 162, 'H-02');
  s += drawHydrant(ox + 416, oy + 162, 'H-03');
  if (isRev01) {
    s += drawHydrant(ox + 520, oy + 290, 'H-04');
  }

  // Extinguishers (Rev. 00 has 4 vs 6 in memorial; Rev. 01 adds E-05 and E-06!)
  s += drawExtinguisher(ox + 25, oy + 295, 'E-01 ABC');
  s += drawExtinguisher(ox + 25, oy + 30, 'E-02 CO2');
  s += drawExtinguisher(ox + 390, oy + 295, 'E-03 ABC');
  s += drawExtinguisher(ox + 390, oy + 30, 'E-04 AP');
  if (isRev01) {
    s += drawExtinguisher(ox + 515, oy + 40, 'E-05 ABC');
    s += drawExtinguisher(ox + 205, oy + 205, 'E-06 ABC');
  }

  // Smoke Detectors
  s += drawDetector(ox + 90, oy + 260, 'D1');
  s += drawDetector(ox + 90, oy + 95, 'D2');
  s += drawDetector(ox + 320, oy + 265, 'D3');
  s += drawDetector(ox + 320, oy + 95, 'D4');
  if (isRev01) {
    s += drawDetector(ox + 485, oy + 265, 'D5');
    s += drawDetector(ox + 485, oy + 95, 'D6');
  }

  // Dimension lines (30.00 m width & 18.00 m height)
  s += drawLine(ox, oy + bh + 20, ox + bw, oy + bh + 20, '0.1 0.3 0.5', 0.9);
  s += drawLine(ox, oy + bh + 15, ox, oy + bh + 25, '0.1 0.3 0.5', 1.1);
  s += drawLine(ox + bw, oy + bh + 15, ox + bw, oy + bh + 25, '0.1 0.3 0.5', 1.1);
  s += drawText(ox + bw / 2 - 22, oy + bh + 24, '30,00 m', 8, true, '0.08 0.28 0.48');

  s += drawLine(ox - 18, oy, ox - 18, oy + bh, '0.1 0.3 0.5', 0.9);
  s += drawLine(ox - 23, oy, ox - 13, oy, '0.1 0.3 0.5', 1.1);
  s += drawLine(ox - 23, oy + bh, ox - 13, oy + bh, '0.1 0.3 0.5', 1.1);
  s += drawText(ox - 46, oy + bh / 2, '18,00 m', 7.2, true, '0.08 0.28 0.48');

  // Graphic Calibration Scale Bar (EXACTLY 10.00 m = 180 pt from x=70 to x=250)
  s += drawText(70, 128, 'BARRA GRAFICA PARA CALIBRACAO (10,00 m exatos)', 8, true, '0.06 0.17 0.27');
  s += drawRect(70, 110, 90, 10, '0.06 0.17 0.27', 1.0, '0.06 0.17 0.27');
  s += drawRect(160, 110, 90, 10, '0.06 0.17 0.27', 1.0, '1 1 1');
  s += drawText(67, 98, '0 m', 7, true);
  s += drawText(152, 98, '5,00 m', 7, true);
  s += drawText(236, 98, '10,00 m', 7, true);

  // Legend box
  s += drawRect(290, 42, 230, 105, '0.35 0.42 0.50', 0.9, '0.98 0.99 1.0');
  s += drawText(302, 132, 'LEGENDA DE SIMBOLOS [DEMO]', 8, true);
  s += drawHydrant(312, 112, '');
  s += drawText(328, 109, `Hidrante de parede (${isRev01 ? '4' : '3'} un. nesta planta)`, 7);
  s += drawExtinguisher(312, 88, '');
  s += drawText(328, 86, `Extintor portatil (${isRev01 ? '6' : '4'} un. nesta planta)`, 7);
  s += drawDetector(312, 65, '');
  s += drawText(328, 63, `Detector de fumaca (${isRev01 ? '6' : '4'} un. nesta planta)`, 7);
  s += drawLine(302, 50, 324, 50, '0.06 0.55 0.28', 2.0, '5 2');
  s += drawText(328, 47, `Rota de fuga / Saidas (${isRev01 ? '3' : '2'} un.)`, 7);

  // Title block (Carimbo)
  s += drawRect(540, 42, 260, 105, '0.06 0.17 0.27', 1.3, '0.96 0.97 0.99');
  s += drawRect(540, 121, 260, 26, '0.06 0.17 0.27', 1.0, '0.06 0.17 0.27');
  s += drawText(552, 130, 'SYGMA AIS - PROJETO [DEMO] PSCIP', 8.5, true, '1 1 1');
  s += drawText(552, 106, `Empreendimento: Centro Comercial Exemplo [DEMO]`, 7.2, true);
  s += drawText(552, 93, `Local: ${stateUf} | Ocupacao: Grupo C (Comercial)`, 7);
  s += drawText(552, 80, `Disciplina: Prevencao Geral / Hidrantes / SDAI`, 7);
  s += drawText(552, 67, `Pavimento: Terreo | Area: 540,00 m2`, 7);
  s += drawText(552, 53, `Escala: 1:100  |  Prancha: 01/02  |  ${isRev01 ? 'REV. 01' : 'REV. 00'}`, 7.2, true, '0.08 0.45 0.65');

  return s;
}

function buildDetailPage(isRev01: boolean, stateUf: string): string {
  let s = '';
  s += drawRect(20, 20, 802, 555, '0.06 0.17 0.27', 1.6);
  s += drawText(
    42,
    542,
    `[DEMO] ESQUEMA ISOMETRICO E DETALHES HIDRAULICOS - ${isRev01 ? 'REV. 01' : 'REV. 00'} (${stateUf})`,
    11,
    true,
    '0.06 0.17 0.27'
  );
  s += drawText(42, 528, 'ESCALA 1:50 (REFERENCIA) - TUBULACAO ACO CARBONO DN 65 mm (C = 120)', 7.5, false, '0.35 0.42 0.49');

  // RTI tank schematic
  s += drawRect(90, 250, 150, 180, '0.02 0.42 0.65', 2.2, '0.89 0.96 1.0');
  s += drawText(115, 345, 'RESERVATORIO (RTI)', 8.5, true, '0.02 0.36 0.56');
  s += drawText(120, 326, isRev01 ? '18.000 LITROS (18 m3)' : '12.000 LITROS (12 m3)', 8.5, true, isRev01 ? '0.05 0.45 0.22' : '0.78 0.08 0.08');

  // Main pipe header
  s += drawLine(240, 280, 690, 280, '0.78 0.08 0.08', 3.0);
  s += drawRect(290, 260, 60, 40, '0.55 0.08 0.08', 1.6, '0.99 0.90 0.90');
  s += drawText(298, 277, 'BOMBA B1', 7.5, true, '0.55 0.08 0.08');

  // Risers to hydrants
  s += drawLine(420, 280, 420, 410, '0.78 0.08 0.08', 2.2);
  s += drawHydrant(420, 418, 'H-01');
  s += drawLine(520, 280, 520, 410, '0.78 0.08 0.08', 2.2);
  s += drawHydrant(520, 418, 'H-02');
  s += drawLine(620, 280, 620, 410, '0.78 0.08 0.08', 2.2);
  s += drawHydrant(620, 418, 'H-03');
  if (isRev01) {
    s += drawLine(690, 280, 690, 410, '0.78 0.08 0.08', 2.2);
    s += drawHydrant(690, 418, 'H-04');
  }

  // Notes box
  s += drawRect(90, 80, 660, 120, '0.3 0.38 0.45', 1.0, '0.97 0.98 0.99');
  s += drawText(105, 180, 'NOTAS TECNICAS DE DEMONSTRACAO [DEMO]:', 8.5, true);
  s += drawText(105, 162, '1. Tubulacao principal em aco carbono galvanizado DIN 2440, DN 65 mm (diametro interno 68,8 mm).', 7.5);
  s += drawText(105, 146, '2. Vazao de calculo considerada: 2 hidrantes simultaneos de 150 L/min (total 300 L/min) por 60 min.', 7.5);
  s += drawText(105, 130, `3. Reserva tecnica desenhada nesta revisao: ${isRev01 ? '18.000 L (compativel com 300 L/min x 60 min).' : '12.000 L (INFERIOR a 18.000 L para teste de divergencia!).'}`, 7.5, true);
  s += drawText(105, 114, `4. Prancha 02/02 | ${isRev01 ? 'REV. 01 - Atualizada com H-04, Saida 03, E-05/E-06, D5/D6 e RTI 18 m3.' : 'REV. 00 - Emissao inicial com divergencias intencionais para validacao.'}`, 7.5);

  return s;
}

export function generateDemoBlueprintPackage(stateUf: string): {
  pdfRev00File: File;
  pdfRev01File: File;
  memorialFile: File;
} {
  const wrongUfHint =
    stateUf.toUpperCase() === 'SP'
      ? 'IT-22 CBMMG (MG) [citacao proposital incorreta para teste de isolamento estadual]'
      : 'IT-22 CBPMESP (SP) [citacao proposital incorreta para teste de isolamento estadual]';

  const rev00Bytes = buildMinimalPdf([buildFloorPlanPage(false, stateUf), buildDetailPage(false, stateUf)]);
  const rev01Bytes = buildMinimalPdf([buildFloorPlanPage(true, stateUf), buildDetailPage(true, stateUf)]);

  const memorialText = [
    '[DEMO] MEMORIAL DESCRITIVO DE SEGURANCA CONTRA INCENDIO E PANICO — REV. 00',
    'AVISO: Documento ficticio gerado para validacao tecnica do modulo SYGMA AI.',
    '',
    '1. IDENTIFICACAO DO EMPREENDIMENTO',
    'Empreendimento: Centro Comercial Exemplo [DEMO]',
    `Estado (UF): ${stateUf}`,
    'Ocupacao e uso: Grupo C - Comercial (Varejo e Atendimento)',
    'Classificacao de risco: Risco Medio (confirmar tabela estadual vigente)',
    'Area construida: 540,00 m2',
    'Altura da edificacao: 6,50 m',
    'Numero de pavimentos: 2 pavimentos (Terreo + Mezanino tecnico)',
    'Populacao prevista: 120 pessoas',
    '',
    '2. CARACTERISTICAS CONSTRUTIVAS',
    'Estrutura em concreto armado, fechamento em alvenaria ceramica de 14 cm, cobertura metalica.',
    '',
    '3. SISTEMAS DE PROTECAO PREVISTOS',
    '- Saidas de emergencia: 3 saidas de emergencia com largura minima de 1,20 m cada.',
    '- Extintores de incendio: 6 extintores portateis (ABC, CO2 e AP) com sinalizacao fotoluminescente.',
    '- Hidrantes e mangotinhos: 4 hidrantes de parede DN 65 mm com mangueiras de 30 m.',
    '- Deteccao e alarme de incendio (SDAI): 6 detectores de fumaca, 3 acionadores manuais e 2 sirenes.',
    '- Iluminacao de emergencia: 14 luminarias de emergencia autonomas (autonomia 1 h).',
    '- Compartimentacao: 2 portas corta-fogo (PCF) na escada protegida e sala eletrica.',
    '- Sprinklers: Nao aplicavel a esta edificacao de exemplo.',
    '',
    '4. PARAMETROS DE CALCULO HIDRAULICO (PROJETO DEMO)',
    'Vazao por hidrante: 150 L/min (2 hidrantes simultaneos = 300 L/min).',
    'Tempo de autonomia adotado: 60 minutos (demanda teorica: 18.000 litros).',
    'Reserva Tecnica de Incendio (RTI): 12.000 litros [divergencia intencional para auditoria!].',
    'Bomba de incendio: 1 bomba principal eletrica (Q = 300 L/min, H = 42 mca).',
    '',
    '5. NORMAS CITADAS',
    '- ABNT NBR 9077 (Saidas de emergencia)',
    '- ABNT NBR 13714 (Hidrantes e mangotinhos)',
    '- ABNT NBR 12693 (Extintores)',
    '- ABNT NBR 17240 (Deteccao e alarme)',
    '- ABNT NBR 13434 (Sinalizacao de emergencia)',
    '- ABNT NBR 10898 (Iluminacao de emergencia)',
    `- ${wrongUfHint}`,
  ].join('\n');

  const pdfRev00File = new File([rev00Bytes as unknown as BlobPart], `DEMO_PSCIP_Terreo_Rev00_${stateUf}.pdf`, {
    type: 'application/pdf',
  });
  const pdfRev01File = new File([rev01Bytes as unknown as BlobPart], `DEMO_PSCIP_Terreo_Rev01_${stateUf}.pdf`, {
    type: 'application/pdf',
  });
  const memorialFile = new File([memorialText], `DEMO_Memorial_Descritivo_Rev00_${stateUf}.txt`, {
    type: 'text/plain;charset=utf-8',
  });

  return { pdfRev00File, pdfRev01File, memorialFile };
}
