/**
 * Multi-Tenant Offline Persistence for SYGMA FIRE DRAWING INTELLIGENCE
 * Preserves immutable original PDF/DXF/image binaries in `di_drawing_blobs` separately from
 * editable working-copy metadata (`di_drawings`) and SFDDM entities (`di_sfddm_entities`).
 */

import {
  DEFAULT_DB_NAME,
  deleteRecord,
  getById,
  getByIndex,
  putRecord,
  runAtomicBatch,
} from '../../core/database';
import { assertPermission } from '../../domain/permissions';
import type { SessionState } from '../../domain/types';
import type {
  CustomSymbolRecord,
  DrawingBlobRecord,
  DrawingRecord,
  SfddmEntity,
} from './types';

function nowIso(): string {
  return new Date().toISOString();
}

export async function listDrawings(
  session: SessionState,
  dbName: string = DEFAULT_DB_NAME
): Promise<DrawingRecord[]> {
  assertPermission(session.user.role, 'building:read', 'listar plantas importadas');
  const all = await getByIndex<DrawingRecord>(
    'di_drawings',
    'by_org',
    session.activeOrganizationId,
    dbName
  );
  return all.sort((a, b) => b.importedAt.localeCompare(a.importedAt));
}

export async function saveImportedDrawing(
  session: SessionState,
  drawing: DrawingRecord,
  originalDataUrl: string,
  initialEntities: SfddmEntity[],
  dbName: string = DEFAULT_DB_NAME
): Promise<void> {
  assertPermission(session.user.role, 'attachment:upload', 'importar planta técnica');
  if (drawing.organizationId !== session.activeOrganizationId) {
    throw new Error('Organização inválida para importação.');
  }
  const blob: DrawingBlobRecord = {
    id: drawing.id,
    organizationId: drawing.organizationId,
    mimeType: drawing.mimeType,
    dataUrl: originalDataUrl,
    savedAt: nowIso(),
  };

  await runAtomicBatch(
    ['di_drawings', 'di_drawing_blobs', 'di_sfddm_entities'],
    (stores) => {
      stores.di_drawings.put(drawing);
      stores.di_drawing_blobs.put(blob);
      for (const e of initialEntities) {
        stores.di_sfddm_entities.put(e);
      }
    },
    dbName
  );
}

/**
 * Updates working-copy metadata ONLY (page order, excluded pages, rotation, crop, calibrations, layers).
 * Never mutates `di_drawing_blobs` (the original file remains bit-for-bit untouched).
 */
export async function updateDrawingWorkCopy(
  session: SessionState,
  drawing: DrawingRecord,
  dbName: string = DEFAULT_DB_NAME
): Promise<DrawingRecord> {
  assertPermission(session.user.role, 'building:update', 'atualizar cópia de trabalho da planta');
  if (drawing.organizationId !== session.activeOrganizationId) {
    throw new Error('Acesso negado: planta pertence a outra organização.');
  }
  const next: DrawingRecord = { ...drawing, updatedAt: nowIso() };
  await putRecord('di_drawings', next, dbName);
  return next;
}

export async function getOriginalDrawingBlob(
  session: SessionState,
  drawingId: string,
  dbName: string = DEFAULT_DB_NAME
): Promise<DrawingBlobRecord | undefined> {
  assertPermission(session.user.role, 'building:read', 'abrir arquivo original da planta');
  const blob = await getById<DrawingBlobRecord>('di_drawing_blobs', drawingId, dbName);
  if (blob && blob.organizationId !== session.activeOrganizationId) {
    return undefined;
  }
  return blob;
}

export async function deleteDrawing(
  session: SessionState,
  drawingId: string,
  dbName: string = DEFAULT_DB_NAME
): Promise<void> {
  assertPermission(session.user.role, 'attachment:delete', 'excluir planta importada');
  const existing = await getById<DrawingRecord>('di_drawings', drawingId, dbName);
  if (!existing || existing.organizationId !== session.activeOrganizationId) return;
  const entities = await getByIndex<SfddmEntity>('di_sfddm_entities', 'by_drawing', drawingId, dbName);
  await runAtomicBatch(
    ['di_drawings', 'di_drawing_blobs', 'di_sfddm_entities'],
    (stores) => {
      stores.di_drawings.delete(drawingId);
      stores.di_drawing_blobs.delete(drawingId);
      for (const e of entities) {
        stores.di_sfddm_entities.delete(e.id);
      }
    },
    dbName
  );
}

export async function listDrawingEntities(
  session: SessionState,
  drawingId: string,
  dbName: string = DEFAULT_DB_NAME
): Promise<SfddmEntity[]> {
  assertPermission(session.user.role, 'building:read', 'carregar entidades geométricas SFDDM');
  const all = await getByIndex<SfddmEntity>('di_sfddm_entities', 'by_drawing', drawingId, dbName);
  return all.filter((e) => e.organizationId === session.activeOrganizationId);
}

export async function saveSfddmEntities(
  session: SessionState,
  items: SfddmEntity[],
  dbName: string = DEFAULT_DB_NAME
): Promise<void> {
  if (items.length === 0) return;
  assertPermission(session.user.role, 'building:update', 'salvar entidades CAD/SFDDM');
  for (const it of items) {
    if (it.organizationId !== session.activeOrganizationId) {
      throw new Error('Entidade pertence a outra organização.');
    }
  }
  await runAtomicBatch(
    ['di_sfddm_entities'],
    (stores) => {
      for (const it of items) {
        stores.di_sfddm_entities.put(it);
      }
    },
    dbName
  );
}

export async function deleteSfddmEntities(
  session: SessionState,
  ids: string[],
  dbName: string = DEFAULT_DB_NAME
): Promise<void> {
  if (ids.length === 0) return;
  assertPermission(session.user.role, 'building:update', 'remover entidades CAD/SFDDM');
  await runAtomicBatch(
    ['di_sfddm_entities'],
    (stores) => {
      for (const id of ids) {
        stores.di_sfddm_entities.delete(id);
      }
    },
    dbName
  );
}

/**
 * Batch-validates ONLY entities with confidence >= 98% (Alta confiança rule).
 */
export async function batchValidateHighConfidenceEntities(
  session: SessionState,
  entities: SfddmEntity[],
  dbName: string = DEFAULT_DB_NAME
): Promise<SfddmEntity[]> {
  assertPermission(session.user.role, 'building:update', 'validar em lote entidades de alta confiança');
  const now = nowIso();
  const eligible = entities.filter(
    (e) =>
      e.organizationId === session.activeOrganizationId &&
      e.validationStatus === 'PENDENTE' &&
      e.confidence >= 98
  );
  const updated: SfddmEntity[] = eligible.map((e) => ({
    ...e,
    originLayer: e.originLayer === 'B_RECONHECIDA' ? 'C_CORRIGIDA' : e.originLayer,
    validationStatus: 'CONFIRMADO',
    validatedBy: session.user.fullName,
    validatedAt: now,
    updatedAt: now,
    history: [
      ...e.history,
      { at: now, by: session.user.fullName, action: 'Confirmado em lote (faixa 98–100%)' },
    ],
  }));
  if (updated.length > 0) {
    await saveSfddmEntities(session, updated, dbName);
  }
  return updated;
}

// ---------- CUSTOM SYMBOL LIBRARY ----------

export async function listCustomSymbols(
  session: SessionState,
  dbName: string = DEFAULT_DB_NAME
): Promise<CustomSymbolRecord[]> {
  assertPermission(session.user.role, 'building:read', 'listar símbolos personalizados');
  return getByIndex<CustomSymbolRecord>(
    'di_custom_symbols',
    'by_org',
    session.activeOrganizationId,
    dbName
  );
}

export async function saveCustomSymbol(
  session: SessionState,
  symbol: CustomSymbolRecord,
  dbName: string = DEFAULT_DB_NAME
): Promise<void> {
  assertPermission(session.user.role, 'building:update', 'cadastrar símbolo personalizado');
  if (symbol.organizationId !== session.activeOrganizationId) {
    throw new Error('Organização inválida.');
  }
  await putRecord('di_custom_symbols', symbol, dbName);
}

export async function removeCustomSymbol(
  session: SessionState,
  id: string,
  dbName: string = DEFAULT_DB_NAME
): Promise<void> {
  assertPermission(session.user.role, 'building:delete', 'remover símbolo personalizado');
  const existing = await getById<CustomSymbolRecord>('di_custom_symbols', id, dbName);
  if (!existing || existing.organizationId !== session.activeOrganizationId) return;
  await deleteRecord('di_custom_symbols', id, dbName);
}
