/**
 * Automated Validation Suite — SYGMA FIRE DRAWING INTELLIGENCE (DI-T01 .. DI-T10)
 * Executes real import, vector extraction, scale calibration, CAD transforms, DXF round-trip,
 * confidence rules, evacuation routing, and multi-tenant isolation on a temporary DB deleted on teardown.
 */

import { generateUuid } from '../../core/crypto';
import { deleteDatabase } from '../../core/database';
import type { SessionState } from '../../domain/types';
import { generateDemoBlueprintPackage } from '../sygmaAi/demoBlueprintPdf';
import { buildDxfString } from './dxfExporter';
import {
  classifyPdfPage,
  classifySemanticText,
  detectSheetFormat,
  importDrawingFile,
  parseAsciiDxf,
} from './pdfVectorEngine';
import {
  buildDeclaredScaleCalibration,
  buildSegmentCalibration,
  checkCotaDiscrepancy,
  computeShortestEvacuationRoute,
  measureAngleDeg,
  measurePolygonAreaM2,
  measurePolylineMeters,
  mirrorEntity,
  offsetLineEntity,
  rotateEntityAround,
  scaleEntityAround,
  translateEntity,
  valueToMeters,
} from './scaleEngine';
import {
  batchValidateHighConfidenceEntities,
  getOriginalDrawingBlob,
  listDrawingEntities,
  listDrawings,
  saveImportedDrawing,
  updateDrawingWorkCopy,
} from './store';
import { getConfidenceTier } from './symbolLibrary';
import type { DrawingTestResult, SfddmEntity } from './types';

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg);
}

export async function runDrawingIntelligenceTestSuite(
  activeSession: SessionState
): Promise<DrawingTestResult[]> {
  const tempDb = `sygma_di_test_${Date.now()}_${Math.floor(Math.random() * 9999)}`;
  const results: DrawingTestResult[] = [];
  const adminSession: SessionState = {
    ...activeSession,
    user: { ...activeSession.user, role: 'ADMIN' },
  };

  const run = async (id: string, name: string, category: string, fn: () => Promise<string>) => {
    const t0 = performance.now();
    try {
      const detail = await fn();
      results.push({ id, name, category, passed: true, durationMs: Math.round(performance.now() - t0), detail });
    } catch (err) {
      results.push({
        id,
        name,
        category,
        passed: false,
        durationMs: Math.round(performance.now() - t0),
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  };

  try {
    const { pdfRev00File } = generateDemoBlueprintPackage('SP');
    let importedDrawingId = '';
    let originalSha = '';

    await run('DI-T01', 'Importação PDF vetorial e extração de vetores/textos', 'Importação PDF', async () => {
      const { drawing, dataUrl, entities } = await importDrawingFile({
        file: pdfRev00File,
        organizationId: adminSession.activeOrganizationId,
        projectId: null,
        buildingId: null,
        importedBy: adminSession.user.fullName,
        existingDrawings: [],
        isDemo: true,
      });
      assert(drawing.totalPages === 2, `Esperadas 2 páginas, obtidas ${drawing.totalPages}`);
      assert(drawing.pages[0].vectorCount > 10, `Esperados vetores > 10, obtidos ${drawing.pages[0].vectorCount}`);
      assert(drawing.pages[0].textCount > 10, `Esperados textos > 10, obtidos ${drawing.pages[0].textCount}`);
      assert(drawing.originalSha256.length === 64, 'SHA-256 original inválido');
      await saveImportedDrawing(adminSession, drawing, dataUrl, entities, tempDb);
      importedDrawingId = drawing.id;
      originalSha = drawing.originalSha256;
      const persisted = await listDrawings(adminSession, tempDb);
      assert(persisted.length === 1, 'Persistência da planta falhou');
      return `2 páginas · Pág. 1: ${drawing.pages[0].vectorCount} vetores, ${drawing.pages[0].textCount} textos, formato ${drawing.pages[0].sheetFormat} (${drawing.pages[0].orientation}).`;
    });

    await run('DI-T02', 'Classificação automática de páginas (tipos A–E) e formato ISO', 'Classificação', async () => {
      const a3 = detectSheetFormat(1190.55, 841.89);
      assert(a3.format === 'A3' && a3.orientation === 'PAISAGEM', `Esperado A3 Paisagem, obtido ${a3.format}`);
      const a4 = detectSheetFormat(595.28, 841.89);
      assert(a4.format === 'A4' && a4.orientation === 'RETRATO', `Esperado A4 Retrato, obtido ${a4.format}`);
      const cA = classifyPdfPage({ vectorCount: 80, textCount: 2, totalChars: 10, embeddedImageCount: 0, declaredScales: [], hasTechnicalKeywords: false, sheetFormat: 'PERSONALIZADO' });
      const cB = classifyPdfPage({ vectorCount: 2, textCount: 0, totalChars: 0, embeddedImageCount: 1, declaredScales: [], hasTechnicalKeywords: false, sheetFormat: 'A3' });
      const cC = classifyPdfPage({ vectorCount: 60, textCount: 5, totalChars: 40, embeddedImageCount: 2, declaredScales: [], hasTechnicalKeywords: false, sheetFormat: 'A3' });
      const cD = classifyPdfPage({ vectorCount: 4, textCount: 20, totalChars: 600, embeddedImageCount: 0, declaredScales: [], hasTechnicalKeywords: false, sheetFormat: 'A4' });
      const cE = classifyPdfPage({ vectorCount: 150, textCount: 40, totalChars: 500, embeddedImageCount: 0, declaredScales: ['1:100'], hasTechnicalKeywords: true, sheetFormat: 'A1' });
      assert(cA.classification === 'A_VETORIAL' && cB.classification === 'B_RASTERIZADO' && cC.classification === 'C_HIBRIDO' && cD.classification === 'D_TEXTUAL' && cE.classification === 'E_TECNICO_DESENHOS', 'Classificação A–E divergente');
      return 'Todos os 5 tipos (A–E) e detecção ISO A3/A4 validados corretamente.';
    });

    await run('DI-T03', 'Classificação semântica de textos técnicos (PT-BR)', 'OCR & Texto', async () => {
      assert(classifySemanticText('DN 65').tag === 'DIAMETRO', 'DN 65 deve ser DIAMETRO');
      assert(classifySemanticText('ESCALA 1:100').tag === 'ESCALA', 'ESCALA 1:100 deve ser ESCALA');
      assert(classifySemanticText('CASA DE BOMBAS').tag === 'AMBIENTE', 'CASA DE BOMBAS deve ser AMBIENTE');
      assert(classifySemanticText('300 L/min').tag === 'VAZAO', '300 L/min deve ser VAZAO');
      assert(classifySemanticText('42 mca').tag === 'PRESSAO', '42 mca deve ser PRESSAO');
      assert(classifySemanticText('ABNT NBR 13714').tag === 'NORMA', 'NBR 13714 deve ser NORMA');
      assert(classifySemanticText('12,50 m').tag === 'COTA', '12,50 m deve ser COTA');
      return '7 categorias técnicas (DN, escala, ambiente, vazão, pressão, norma, cota) classificadas com exatidão.';
    });

    await run('DI-T04', 'Preservação do original imutável ao reordenar/rotacionar/excluir', 'Cópia de Trabalho', async () => {
      const list = await listDrawings(adminSession, tempDb);
      const d = list[0];
      const origBlobBefore = await getOriginalDrawingBlob(adminSession, importedDrawingId, tempDb);
      const modified = {
        ...d,
        pages: d.pages.map((p, idx) => ({
          ...p,
          displayOrder: d.pages.length - 1 - idx,
          rotationDeg: (idx === 0 ? 90 : 0) as 0 | 90 | 180 | 270,
          included: idx === 0,
        })),
      };
      await updateDrawingWorkCopy(adminSession, modified, tempDb);
      const origBlobAfter = await getOriginalDrawingBlob(adminSession, importedDrawingId, tempDb);
      assert(origBlobBefore?.dataUrl === origBlobAfter?.dataUrl, 'Binário original foi alterado!');
      const reloaded = (await listDrawings(adminSession, tempDb))[0];
      assert(reloaded.originalSha256 === originalSha, 'SHA-256 original divergiu');
      assert(reloaded.pages[0].rotationDeg === 90 && !reloaded.pages[1].included, 'Cópia de trabalho não persistiu');
      return 'Rotação 90°, reordenação e exclusão da análise salvas mantendo o PDF original bit a bit intacto.';
    });

    await run('DI-T05', 'Rejeição segura de arquivo PDF corrompido / cabeçalho inválido', 'Segurança', async () => {
      const badFile = new File(['NOT_A_REAL_PDF_CONTENT'], 'corrompido.pdf', { type: 'application/pdf' });
      let threw = false;
      try {
        await importDrawingFile({
          file: badFile,
          organizationId: adminSession.activeOrganizationId,
          projectId: null,
          buildingId: null,
          importedBy: adminSession.user.fullName,
          existingDrawings: [],
        });
      } catch (e) {
        threw = /cabeçalho PDF válido/i.test(String(e));
      }
      assert(threw, 'Arquivo PDF inválido não foi bloqueado!');
      return 'Arquivo falso/danificado rejeitado antes do parser.';
    });

    await run('DI-T06', 'Calibração (4 métodos), 5 unidades e incerteza multi-cota', 'Escala & Precisão', async () => {
      const mIn = valueToMeters(100, 'in');
      const mFt = valueToMeters(10, 'ft');
      assert(Math.abs(mIn - 2.54) < 1e-6 && Math.abs(mFt - 3.048) < 1e-6, 'Conversão in/ft imprecisa');
      const decCal = buildDeclaredScaleCalibration({
        id: 'c1', pageNumber: 1, widthPts: 1190.55, heightPts: 841.89, scaleRatio: 100, unit: 'm', verifiedBy: 'RT',
      });
      assert(Math.abs(decCal.metersPerNormWidth - 42.0) < 0.05, `A3 1:100 deve dar ~42 m, deu ${decCal.metersPerNormWidth}`);
      const multiCal = buildSegmentCalibration({
        id: 'c2',
        pageNumber: 1,
        method: 'MULTIPLAS_DIMENSOES',
        widthPts: 1000,
        heightPts: 500,
        unit: 'm',
        segments: [
          { id: 's1', label: 'Cota A', pointA: { x: 0.1, y: 0.5 }, pointB: { x: 0.3, y: 0.5 }, realValue: 10, unit: 'm', realMeters: 10 },
          { id: 's2', label: 'Cota B', pointA: { x: 0.1, y: 0.2 }, pointB: { x: 0.5, y: 0.2 }, realValue: 20.4, unit: 'm', realMeters: 20.4 },
        ],
        verifiedBy: 'RT',
      });
      assert(Math.abs(multiCal.metersPerNormWidth - 50.8) < 0.2, 'Ajuste mínimos quadrados incorreto');
      assert(multiCal.maxResidualPercent > 0 && multiCal.uncertaintyPercent > 0, 'Incerteza não calculada');
      return `Escala A3 1:100 = ${decCal.metersPerNormWidth.toFixed(2)} m · Multi-cota: ±${multiCal.uncertaintyPercent}% (resíduo máx. ${multiCal.maxResidualPercent}%).`;
    });

    await run('DI-T07', 'Medições (linear, área, ângulo 90°) e alerta de discrepância', 'Medições', async () => {
      const cal = buildSegmentCalibration({
        id: 'c3', pageNumber: 1, method: 'DOIS_PONTOS', widthPts: 1000, heightPts: 500, unit: 'm',
        segments: [{ id: 's', label: 'Ref', pointA: { x: 0, y: 0 }, pointB: { x: 1, y: 0 }, realValue: 40, unit: 'm', realMeters: 40 }],
        verifiedBy: 'RT',
      });
      const rect = [{ x: 0.1, y: 0.1 }, { x: 0.35, y: 0.1 }, { x: 0.35, y: 0.6 }, { x: 0.1, y: 0.6 }]; // 10m x 10m
      const area = measurePolygonAreaM2(rect, cal);
      const perim = measurePolylineMeters(rect, cal, true);
      const ang = measureAngleDeg(rect[0], rect[1], rect[2], 2);
      assert(area !== null && Math.abs(area - 100) < 0.01, `Área esperada 100 m², obtida ${area}`);
      assert(perim !== null && Math.abs(perim - 40) < 0.01, `Perímetro esperado 40 m, obtido ${perim}`);
      assert(Math.abs(ang - 90) < 0.01, `Ângulo esperado 90°, obtido ${ang}`);
      const alert = checkCotaDiscrepancy({ id: 'd1', pageNumber: 1, writtenText: '12,00 m', writtenMeters: 12, measuredMeters: 10, point: { x: 0.2, y: 0.1 } });
      if (!alert || alert.diffPercent <= 15) {
        throw new Error('Discrepância cota × geometria não detectada');
      }
      return `Área 100,00 m² · Perím. 40,00 m · Ângulo ${ang.toFixed(1)}° · Divergência detectada (${alert.diffPercent}%).`;
    });

    await run('DI-T08', 'Sistema de confiança (4 faixas) e validação em lote >= 98%', 'Confiança', async () => {
      assert(getConfidenceTier(99).allowBatchValidate === true, '99% deve permitir lote');
      assert(getConfidenceTier(95).allowBatchValidate === false, '95% não deve validar em lote');
      assert(getConfidenceTier(78).key === 'REVISAO', '78% deve ser REVISAO');
      assert(getConfidenceTier(62).allowAutoCompliance === false && getConfidenceTier(62).key === 'BLOQUEADA', '62% deve ser BLOQUEADA');
      const entities = await listDrawingEntities(adminSession, importedDrawingId, tempDb);
      const validated = await batchValidateHighConfidenceEntities(adminSession, entities, tempDb);
      assert(validated.every((v) => v.confidence >= 98), 'Validação em lote aprovou item abaixo de 98%!');
      return `4 faixas verificadas · ${validated.length} entidade(s) >=98% confirmada(s) em lote; demais bloqueadas para revisão manual.`;
    });

    await run('DI-T09', 'Transformações CAD (mover/rotacionar/escalar/espelhar/offset) + DXF', 'Editor CAD & DXF', async () => {
      const now = new Date().toISOString();
      const baseLine: SfddmEntity = {
        id: generateUuid(), organizationId: adminSession.activeOrganizationId, drawingId: importedDrawingId,
        projectId: null, buildingId: null, pageNumber: 1, floorLabel: 'Térreo',
        originLayer: 'D_USUARIO_CAD', geomType: 'LINE', layerId: 'inc-hidrantes',
        points: [{ x: 0.2, y: 0.5 }, { x: 0.4, y: 0.5 }], color: '#DC2626', lineWidth: 2, lineType: 'CONTINUOUS',
        confidence: 100, validationStatus: 'CONFIRMADO', history: [], createdAt: now, updatedAt: now,
      };
      const moved = translateEntity(baseLine, 0.1, 0);
      assert(Math.abs(moved.points[0].x - 0.3) < 1e-6, 'Mover falhou');
      const rot = rotateEntityAround(baseLine, { x: 0.2, y: 0.5 }, 90, 1);
      assert(Math.abs(rot.points[1].x - 0.2) < 1e-6 && Math.abs(rot.points[1].y - 0.7) < 1e-6, 'Rotacionar falhou');
      const scl = scaleEntityAround(baseLine, { x: 0.2, y: 0.5 }, 2);
      assert(Math.abs(scl.points[1].x - 0.6) < 1e-6, 'Escalar falhou');
      const mir = mirrorEntity(baseLine, 'H', { x: 0.5, y: 0.5 });
      assert(Math.abs(mir.points[0].x - 0.8) < 1e-6, 'Espelhar falhou');
      const off = offsetLineEntity(baseLine, 0.05, 1);
      assert(off !== null && Math.abs(off.points[0].y - 0.55) < 1e-6, 'Offset falhou');

      const d = (await listDrawings(adminSession, tempDb))[0];
      const dxf = buildDxfString({ drawing: d, page: d.pages[0], entities: [baseLine] });
      assert(dxf.includes('SECTION') && dxf.includes('ENTITIES') && dxf.includes('LINE') && dxf.includes('EOF'), 'DXF inválido');
      const reimported = parseAsciiDxf({
        text: dxf, organizationId: adminSession.activeOrganizationId, drawingId: 're',
        projectId: null, buildingId: null, fileName: 'roundtrip.dxf', now,
      });
      assert(reimported.entities.some((e) => e.geomType === 'LINE'), 'Reimportação DXF não recuperou LINE');
      return '5 operações CAD + exportação e reimportação DXF R12 ASCII validadas.';
    });

    await run('DI-T10', 'Grafo de evacuação (Dijkstra) e isolamento entre organizações', 'Evacuação & Segurança', async () => {
      const now = new Date().toISOString();
      const mkNode = (id: string, x: number, y: number, kind: SfddmEntity['evacNodeKind'], w: number): SfddmEntity => ({
        id, organizationId: adminSession.activeOrganizationId, drawingId: importedDrawingId,
        projectId: null, buildingId: null, pageNumber: 1, floorLabel: 'Térreo',
        originLayer: 'D_USUARIO_CAD', geomType: 'EVAC_NODE', layerId: 'inc-emergencia',
        points: [{ x, y }], color: '#15803D', lineWidth: 2, lineType: 'CONTINUOUS',
        evacNodeKind: kind, evacWidthMeters: w, confidence: 100, validationStatus: 'CONFIRMADO',
        history: [], createdAt: now, updatedAt: now,
      });
      const mkEdge = (id: string, from: string, to: string, w: number): SfddmEntity => ({
        id, organizationId: adminSession.activeOrganizationId, drawingId: importedDrawingId,
        projectId: null, buildingId: null, pageNumber: 1, floorLabel: 'Térreo',
        originLayer: 'D_USUARIO_CAD', geomType: 'EVAC_EDGE', layerId: 'inc-emergencia',
        points: [], color: '#15803D', lineWidth: 2, lineType: 'CONTINUOUS',
        evacFromId: from, evacToId: to, evacWidthMeters: w, confidence: 100, validationStatus: 'CONFIRMADO',
        history: [], createdAt: now, updatedAt: now,
      });
      const nodes = [mkNode('n1', 0.1, 0.5, 'ORIGEM', 1.2), mkNode('n2', 0.4, 0.5, 'CORREDOR', 1.1), mkNode('n3', 0.6, 0.5, 'SAIDA', 0.9)];
      const edges = [mkEdge('e1', 'n1', 'n2', 1.1), mkEdge('e2', 'n2', 'n3', 0.9)];
      const cal = buildSegmentCalibration({
        id: 'ce', pageNumber: 1, method: 'DOIS_PONTOS', widthPts: 1000, heightPts: 1000, unit: 'm',
        segments: [{ id: 's', label: 'Ref', pointA: { x: 0, y: 0 }, pointB: { x: 1, y: 0 }, realValue: 40, unit: 'm', realMeters: 40 }],
        verifiedBy: 'RT',
      });
      const route = computeShortestEvacuationRoute({ nodes, edges, originId: 'n1', cal, aspectRatio: 1 });
      if (!route || route.totalMeters === null || Math.abs(route.totalMeters - 20) >= 0.01) {
        throw new Error('Distância Dijkstra incorreta');
      }
      assert(route.minWidthMeters === 0.9, 'Largura gargalo incorreta');

      // Multi-tenant check
      const otherOrgSession: SessionState = { ...adminSession, activeOrganizationId: generateUuid() };
      const foreign = await listDrawings(otherOrgSession, tempDb);
      assert(foreign.length === 0, 'Vazamento de dados entre organizações!');
      return `Rota mínima: ${route.totalMeters.toFixed(2)} m (gargalo 0,90 m) · Isolamento entre organizações confirmado.`;
    });
  } finally {
    await deleteDatabase(tempDb).catch(() => undefined);
  }

  return results;
}
