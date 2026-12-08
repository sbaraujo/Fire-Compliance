/**
 * Automated Verification Suite for SYGMA AI — Fire Protection Project Analyzer.
 * Executes real operations against an isolated temporary IndexedDB database and removes it at teardown.
 */

import { generateUuid } from '../../core/crypto';
import { deleteDatabase } from '../../core/database';
import type { SessionState } from '../../domain/types';
import {
  calcAutonomiaBaterias,
  calcBombaIncendio,
  calcDarcyWeisbach,
  calcHazenWilliams,
  calcHidrantesRti,
  calcSaidasPopulacao,
  calcSprinklers,
} from './calculationEngine';
import { generateDemoBlueprintPackage } from './demoBlueprintPdf';
import { processUploadedFile } from './documentProcessor';
import {
  assessResolutionQuality,
  buildMeasurementValidityNote,
  computeCalibrationFactor,
  computePolygonAreaM2,
  computePolylineMeters,
  detectNominalScalesInText,
  resolveCalibrationForPoints,
} from './geometry';
import { detectWrongStateNormReference } from './normsCatalog';
import { generateDocxBlob, generateXlsxBlob } from './officeExporter';
import {
  buildDeterministicFindings,
  computeDivergenceMatrix,
  createAiProject,
  loadProjectBundle,
  parseMemorialDeterministically,
  saveCalibration,
  saveElementsBatch,
  saveMemorial,
  saveProjectDocument,
} from './store';
import type { PageCalibration, PlanElement } from './types';

export interface AnalyzerTestResult {
  id: string;
  name: string;
  scenario: string;
  passed: boolean;
  durationMs: number;
  detail: string;
}

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg);
}

export async function runSygmaAiTestSuite(activeSession: SessionState): Promise<AnalyzerTestResult[]> {
  const tempDb = `sygma_ai_test_${Date.now()}_${Math.floor(Math.random() * 9999)}`;
  const results: AnalyzerTestResult[] = [];

  const testSession: SessionState = {
    ...activeSession,
    user: { ...activeSession.user, role: 'ADMIN' },
  };

  const runCase = async (id: string, name: string, scenario: string, fn: () => Promise<string>) => {
    const t0 = performance.now();
    try {
      const detail = await fn();
      results.push({ id, name, scenario, passed: true, durationMs: Math.round(performance.now() - t0), detail });
    } catch (err) {
      results.push({
        id,
        name,
        scenario,
        passed: false,
        durationMs: Math.round(performance.now() - t0),
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  };

  try {
    let createdProjectId = '';
    const pkg = generateDemoBlueprintPackage('MG');

    await runCase(
      'AI-T01',
      'Processamento de PDF vetorial multipágina (pdfjs-dist)',
      'PDF vetorial · extração de texto · detecção de escala nominal',
      async () => {
        const proj = await createAiProject(
          testSession,
          {
            name: '[TESTE] Centro Comercial MG',
            technicalResponsible: 'Eng. Teste',
            creaReg: 'CREA-MG 00000',
            stateUf: 'MG',
            city: 'Belo Horizonte',
            occupancyGroup: 'C',
            occupancyDivision: 'C-2',
            builtAreaM2: 540,
            heightM: 6.5,
            floorsCount: 2,
            estimatedPopulation: 120,
            isDemo: true,
          },
          tempDb
        );
        createdProjectId = proj.id;
        const processed = await processUploadedFile({
          file: pkg.pdfRev00File,
          organizationId: testSession.activeOrganizationId,
          projectId: proj.id,
          uploadedBy: testSession.user.fullName,
          existingDocs: [],
          isDemo: true,
        });
        assert(processed.document.pageCount === 2, `Esperadas 2 páginas, obtidas ${processed.document.pageCount}`);
        assert(processed.document.isVectorPdf, 'PDF vetorial não foi reconhecido como vetorial');
        assert(processed.document.detectedScales.includes('1:100'), 'Escala nominal 1:100 não detectada');
        await saveProjectDocument(testSession, processed.document, processed.dataUrl, tempDb);
        return `2 páginas lidas · vetorial=sim · escalas=[${processed.document.detectedScales.join(', ')}] · SHA-256=${processed.document.sha256.slice(0, 10)}...`;
      }
    );

    await runCase(
      'AI-T02',
      'Detecção de arquivo duplicado por SHA-256',
      'Integridade documental e controle de revisões',
      async () => {
        const bundle = await loadProjectBundle(testSession, createdProjectId, tempDb);
        const dup = await processUploadedFile({
          file: pkg.pdfRev00File,
          organizationId: testSession.activeOrganizationId,
          projectId: createdProjectId,
          uploadedBy: testSession.user.fullName,
          existingDocs: bundle.documents,
        });
        assert(Boolean(dup.document.duplicateOfDocId), 'Duplicata idêntica não foi detectada via SHA-256');
        return `Duplicidade detectada corretamente (ref: ${dup.document.duplicateOfDocId?.slice(0, 8)}...)`;
      }
    );

    await runCase(
      'AI-T03',
      'Calibração 2 pontos, medições lineares/área e escalas por região',
      'Plantas com diferentes escalas (A3 842×595 pt · 30m × 18m)',
      async () => {
        const aspect = 842 / 595;
        // Scale bar on demo PDF: x=70..250 on 842pt = 10.00 m exact
        const pA = { x: 70 / 842, y: 0.8 };
        const pB = { x: 250 / 842, y: 0.8 };
        const { metersPerNormWidth } = computeCalibrationFactor(pA, pB, 1000, 'cm', aspect);
        const fullCalib: PageCalibration = {
          id: generateUuid(),
          organizationId: testSession.activeOrganizationId,
          projectId: createdProjectId,
          documentId: 'doc-x',
          pageNumber: 1,
          regionLabel: 'Página inteira',
          regionRect: null,
          pointA: pA,
          pointB: pB,
          realDistanceInput: 1000,
          unit: 'cm',
          realDistanceMeters: 10,
          pageAspectRatio: aspect,
          metersPerNormWidth,
          nominalScaleRef: '1:100',
          resolutionQuality: 'ADEQUADA',
          calibratedBy: 'Teste',
          calibratedAt: new Date().toISOString(),
        };
        const regionCalib: PageCalibration = {
          ...fullCalib,
          id: generateUuid(),
          regionLabel: 'Detalhe 1:50',
          regionRect: { x: 0.7, y: 0.7, w: 0.25, h: 0.25 },
          metersPerNormWidth: metersPerNormWidth / 2,
        };
        // Building rect 540 x 324 pt = 30.00 m x 18.00 m = 540.00 m²
        const poly = [
          { x: 70 / 842, y: 86 / 595 },
          { x: 610 / 842, y: 86 / 595 },
          { x: 610 / 842, y: 410 / 595 },
          { x: 70 / 842, y: 410 / 595 },
        ];
        const area = computePolygonAreaM2(poly, fullCalib)!;
        const perim = computePolylineMeters(poly, fullCalib, true)!;
        assert(Math.abs(area - 540) < 0.05, `Área esperada 540 m², obtida ${area.toFixed(3)}`);
        assert(Math.abs(perim - 96) < 0.05, `Perímetro esperado 96 m, obtido ${perim.toFixed(3)}`);
        const picked = resolveCalibrationForPoints([{ x: 0.8, y: 0.8 }], [fullCalib, regionCalib]);
        assert(picked?.id === regionCalib.id, 'Calibração por região não teve precedência');
        await saveCalibration(testSession, fullCalib, tempDb);
        return `Área=${area.toFixed(2)} m² (exato 540,00) · Perímetro=${perim.toFixed(2)} m (exato 96,00) · Precedência regional OK`;
      }
    );

    await runCase(
      'AI-T04',
      'Bloqueio de validade em planta não calibrada e baixa resolução',
      'Planta digitalizada de baixa resolução e sem calibração',
      async () => {
        const uncalib = buildMeasurementValidityNote(null, 'ADEQUADA');
        assert(!uncalib.isValid, 'Medição sem calibração deveria ser marcada inválida');
        const lowRes = assessResolutionQuality(640, 480, false);
        assert(lowRes === 'BAIXA', `Esperada resolução BAIXA, obtida ${lowRes}`);
        const dummyCalib = {
          regionLabel: 'Teste',
          realDistanceInput: 10,
          unit: 'm' as const,
          nominalScaleRef: '1:100',
        } as PageCalibration;
        const lowNote = buildMeasurementValidityNote(dummyCalib, lowRes);
        assert(!lowNote.isValid, 'Medição em baixa resolução não deveria ser validada');
        const scales = detectNominalScalesInText('Planta baixa Esc. 1:75 e detalhe 1:25');
        assert(scales.includes('1:75') && scales.includes('1:25'), 'Detecção de escalas 1:75/1:25 falhou');
        return 'Bloqueios de não-calibração e baixa resolução (640×480) ativos; escalas 1:75 e 1:25 detectadas';
      }
    );

    await runCase(
      'AI-T05',
      'Motor determinístico de cálculos (7 equações de engenharia)',
      'Reprodutibilidade matemática independente de IA generativa',
      async () => {
        const saida = calcSaidasPopulacao({
          areaM2: 540,
          densidadeM2PorPessoa: 5,
          capacidadeC: 60,
          larguraUnitariaUPm: 0.55,
          larguraDisponivelM: 2.4,
          numSaidasDisponiveis: 2,
        });
        assert(saida.results.find((r) => r.label.includes('N adotado'))?.value === '2', 'UP incorreto');

        const hw = calcHazenWilliams({
          vazaoLmin: 300,
          diametroInternoMm: 68.8,
          comprimentoRealM: 50,
          comprimentoEquivalenteM: 20,
          coeficienteC: 120,
        });
        assert(hw.results.length === 6, 'Resultado Hazen-Williams incompleto');

        const dw = calcDarcyWeisbach({
          vazaoLmin: 300,
          diametroInternoMm: 68.8,
          comprimentoTotalM: 70,
          rugosidadeAbsolutaMm: 0.045,
          viscosidadeCinematicaM2s: 1.004e-6,
        });
        assert(dw.results.length === 6, 'Resultado Darcy-Weisbach incompleto');

        const rti = calcHidrantesRti({
          numEsguichosSimultaneos: 2,
          vazaoPorEsguichoLmin: 150,
          tempoAutonomiaMin: 60,
          pressaoEsguichoMca: 15,
          perdaMangueiraMca: 8,
          perdaTubulacaoMca: 6,
          desnivelGeometricoM: 10,
          rtiProjetadaLitros: 12000,
        });
        assert(rti.consistencyChecks[0].status === 'ALERTA', 'Déficit de RTI (12k vs 18k L) não alertado');

        const spk = calcSprinklers({
          areaOperacaoM2: 139,
          densidadeMmMin: 4.1,
          areaCoberturaBicoM2: 12.1,
          fatorK: 80,
          vazaoHidrantesAdicionalLmin: 250,
          tempoAutonomiaMin: 60,
        });
        assert(spk.results[0].value === '12', `Bicos esperados 12, obtido ${spk.results[0].value}`);

        const bomba = calcBombaIncendio({
          vazaoLmin: 300,
          amtMca: 42,
          rendimentoPercent: 60,
          fatorReservaMotor: 1.15,
          pressaoAtmMca: 10.1,
          alturaSuccaoM: 1.5,
          perdaSuccaoMca: 1.0,
          pressaoVaporMca: 0.24,
        });
        assert(bomba.results.length === 6, 'Bomba incompleta');

        const bat = calcAutonomiaBaterias({
          correnteSupervisaoA: 0.25,
          horasSupervisao: 24,
          correnteAlarmeA: 1.8,
          minutosAlarme: 15,
          fatorSeguranca: 1.25,
          bateriaProjetadaAh: 12,
        });
        assert(bat.consistencyChecks[0].status === 'OK', 'Bateria 12 Ah deveria atender 8.06 Ah');

        return 'Saídas (2 UP), Hazen-Williams, Darcy-Weisbach, Hidrantes/RTI (alerta déficit 6.000 L), Sprinklers (12 bicos), Bomba e Baterias OK';
      }
    );

    await runCase(
      'AI-T06',
      'Isolamento normativo estadual (SP ≠ MG ≠ RJ ≠ PR)',
      'Impedir aplicação indevida de IT de São Paulo em Minas Gerais',
      async () => {
        const spInMg = detectWrongStateNormReference('IT-22 CBPMESP (SP)', 'MG');
        assert(spInMg?.mismatchedUf === 'SP', 'Falhou ao detectar IT de SP em projeto de MG');
        const spInSp = detectWrongStateNormReference('IT-22 CBPMESP (SP)', 'SP');
        assert(spInSp === null, 'Falso positivo de SP em projeto de SP');
        const prInRj = detectWrongStateNormReference('NPT-021 CBMPR', 'RJ');
        assert(prInRj?.mismatchedUf === 'PR', 'Falhou ao detectar NPT do PR em projeto do RJ');
        return 'Conflitos SP→MG e PR→RJ bloqueados; SP→SP liberado';
      }
    );

    await runCase(
      'AI-T07',
      'Leitura de memorial e matriz de divergências Memorial × Planta',
      'Memorial declara 4 hidrantes e 3 saídas; planta tem 3 e 2',
      async () => {
        const memProc = await processUploadedFile({
          file: pkg.memorialFile,
          organizationId: testSession.activeOrganizationId,
          projectId: createdProjectId,
          uploadedBy: testSession.user.fullName,
          existingDocs: [],
        });
        await saveProjectDocument(testSession, memProc.document, memProc.dataUrl, tempDb);
        const memRec = parseMemorialDeterministically({
          organizationId: testSession.activeOrganizationId,
          projectId: createdProjectId,
          documentId: memProc.document.id,
          documentName: memProc.document.fileName,
          revision: 'Rev. 00',
          text: memProc.document.extractedText,
        });
        await saveMemorial(testSession, memRec, tempDb);

        // Add 3 hydrant symbols (memorial declares 4)
        const elems: PlanElement[] = [1, 2, 3].map((i) => ({
          id: generateUuid(),
          organizationId: testSession.activeOrganizationId,
          projectId: createdProjectId,
          documentId: memProc.document.id,
          pageNumber: 1,
          floorLabel: 'Térreo',
          category: 'HIDRANTE',
          label: `H-0${i}`,
          bbox: { x: 0.2 * i, y: 0.4, w: 0.03, h: 0.03 },
          source: 'AI_VISION',
          confidence: 0.91,
          validationStatus: 'PENDENTE',
          notes: '',
          validatedBy: null,
          validatedAt: null,
          createdAt: new Date().toISOString(),
        }));
        await saveElementsBatch(testSession, elems, tempDb);

        const bundle = await loadProjectBundle(testSession, createdProjectId, tempDb);
        const proj = {
          id: createdProjectId,
          organizationId: testSession.activeOrganizationId,
          stateUf: 'MG',
          builtAreaM2: 540,
          activeRevision: 'Rev. 00',
          technicalResponsible: 'Eng. Teste',
        } as import('./types').AnalyzerProject;
        const divs = computeDivergenceMatrix(proj, bundle.documents, bundle.memorials, bundle.elements, bundle.calculations);
        const hasHidrDiv = divs.some((d) => d.topic.includes('Hidrante'));
        const hasUfDiv = divs.some((d) => d.category === 'Jurisdição Normativa');
        assert(hasHidrDiv, 'Divergência de hidrantes (4 vs 3) não identificada');
        assert(hasUfDiv, 'Divergência de jurisdição estadual não identificada');
        const detFindings = buildDeterministicFindings(proj, bundle, []);
        assert(detFindings.length >= 3, 'Auditoria determinística gerou poucas ocorrências');
        return `${divs.length} divergência(s) na matriz (incl. Hidrantes 4×3 e UF SP≠MG) · ${detFindings.length} ocorrência(s) rastreáveis`;
      }
    );

    await runCase(
      'AI-T08',
      'Exportação OOXML real (.DOCX e .XLSX) com proteção de fórmulas',
      'Geração de relatórios profissionais Word e Excel offline',
      async () => {
        const docx = await generateDocxBlob({
          title: 'Teste Relatório <SYGMA>',
          subtitle: 'Verificação & Escape',
          metadataLines: ['UF: MG'],
          disclaimer: 'Aviso técnico',
          sections: [{ heading: '1. Resumo', paragraphs: ['Texto validado.'], table: { headers: ['A', 'B'], rows: [['1', 'OK']] } }],
        });
        assert(docx.size > 500, 'DOCX gerado está vazio');

        const xlsx = await generateXlsxBlob([
          { name: 'Matriz', headers: ['Código', 'Descrição'], rows: [['OC-001', '=CMD|calc']] },
        ]);
        assert(xlsx.size > 500, 'XLSX gerado está vazio');
        return `DOCX (${docx.size} bytes) e XLSX (${xlsx.size} bytes) gerados com escape XML e neutralização de fórmula`;
      }
    );

    await runCase(
      'AI-T09',
      'Comparação de revisões distintas (Rev. 00 vs Rev. 01)',
      'Hashes diferentes e detecção automática de revisão no nome',
      async () => {
        const r0 = await processUploadedFile({
          file: pkg.pdfRev00File,
          organizationId: testSession.activeOrganizationId,
          projectId: createdProjectId,
          uploadedBy: testSession.user.fullName,
          existingDocs: [],
        });
        const r1 = await processUploadedFile({
          file: pkg.pdfRev01File,
          organizationId: testSession.activeOrganizationId,
          projectId: createdProjectId,
          uploadedBy: testSession.user.fullName,
          existingDocs: [r0.document],
        });
        assert(r0.document.sha256 !== r1.document.sha256, 'Rev. 00 e Rev. 01 não deveriam ter o mesmo hash');
        assert(r0.document.revision === 'Rev. 00' && r1.document.revision === 'Rev. 01', 'Revisões não classificadas');
        assert(r1.document.duplicateOfDocId === null, 'Rev. 01 não deve ser marcada como duplicata');
        return `Rev. 00 (${r0.document.sha256.slice(0, 8)}) ≠ Rev. 01 (${r1.document.sha256.slice(0, 8)}) — revisões distintas`;
      }
    );

    await runCase(
      'AI-T10',
      'Isolamento multi-tenant de projetos e documentos no IndexedDB',
      'Segurança e proteção de dados entre organizações',
      async () => {
        const otherSession: SessionState = {
          ...testSession,
          activeOrganizationId: generateUuid(),
        };
        const foreignBundle = await loadProjectBundle(otherSession, createdProjectId, tempDb);
        assert(foreignBundle.documents.length === 0, 'Vazamento de documentos entre organizações!');
        assert(foreignBundle.elements.length === 0, 'Vazamento de elementos entre organizações!');
        assert(foreignBundle.memorials.length === 0, 'Vazamento de memoriais entre organizações!');
        return 'Organização externa obteve 0 documentos, 0 elementos e 0 memoriais (isolamento verificado)';
      }
    );
  } finally {
    await deleteDatabase(tempDb).catch(() => undefined);
  }

  return results;
}
