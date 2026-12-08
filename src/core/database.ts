/**
 * Persistent Local IndexedDB Engine — SYGMA FIRE COMPLIANCE AI
 *
 * Schema Version: 1
 * Database Name: sygma_fire_compliance_v1 (overrideable for isolated automated tests)
 * Supports offline-first storage, indexed lookups by organizationId / foreign keys,
 * versioned migrations, and atomic store replacements for validated backup restore.
 */

export const DEFAULT_DB_NAME = 'sygma_fire_compliance_v1';
export const DB_SCHEMA_VERSION = 4;

export type StoreName =
  | 'organizations'
  | 'users'
  | 'clients'
  | 'buildings'
  | 'attachments'
  | 'sync_events'
  | 'audit_logs'
  | 'meta'
  | 'ai_projects'
  | 'ai_documents'
  | 'ai_document_blobs'
  | 'ai_calibrations'
  | 'ai_measurements'
  | 'ai_elements'
  | 'ai_annotations'
  | 'ai_memorials'
  | 'ai_calculations'
  | 'ai_findings'
  | 'ai_norms'
  | 'ai_revisions'
  | 'ai_chat_messages'
  | 'ai_preaudit_items'
  | 'di_drawings'
  | 'di_drawing_blobs'
  | 'di_sfddm_entities'
  | 'di_custom_symbols'
  | 'risk_assessments';

export const ALL_DATA_STORES: readonly StoreName[] = [
  'organizations',
  'users',
  'clients',
  'buildings',
  'attachments',
  'sync_events',
  'audit_logs',
] as const;

export interface MetaRecord {
  key: string;
  value: string | number | boolean;
  updatedAt: string;
}

const openConnections = new Map<string, Promise<IDBDatabase>>();

function runMigrations(db: IDBDatabase, oldVersion: number): void {
  if (oldVersion < 1) {
    const orgs = db.createObjectStore('organizations', { keyPath: 'id' });
    orgs.createIndex('by_code', 'code', { unique: false });
    orgs.createIndex('by_state', 'state', { unique: false });

    const users = db.createObjectStore('users', { keyPath: 'id' });
    users.createIndex('by_org', 'organizationId', { unique: false });
    users.createIndex('by_email', 'email', { unique: true });

    const clients = db.createObjectStore('clients', { keyPath: 'id' });
    clients.createIndex('by_org', 'organizationId', { unique: false });
    clients.createIndex('by_state', 'state', { unique: false });

    const buildings = db.createObjectStore('buildings', { keyPath: 'id' });
    buildings.createIndex('by_org', 'organizationId', { unique: false });
    buildings.createIndex('by_client', 'clientId', { unique: false });
    buildings.createIndex('by_state', 'state', { unique: false });

    const attachments = db.createObjectStore('attachments', { keyPath: 'id' });
    attachments.createIndex('by_org', 'organizationId', { unique: false });
    attachments.createIndex('by_building', 'buildingId', { unique: false });

    const syncEvents = db.createObjectStore('sync_events', { keyPath: 'id' });
    syncEvents.createIndex('by_org', 'organizationId', { unique: false });
    syncEvents.createIndex('by_state', 'state', { unique: false });

    const auditLogs = db.createObjectStore('audit_logs', { keyPath: 'id' });
    auditLogs.createIndex('by_org', 'organizationId', { unique: false });
    auditLogs.createIndex('by_timestamp', 'timestamp', { unique: false });

    db.createObjectStore('meta', { keyPath: 'key' });
  }

  if (oldVersion < 2) {
    const aiProjects = db.createObjectStore('ai_projects', { keyPath: 'id' });
    aiProjects.createIndex('by_org', 'organizationId', { unique: false });
    aiProjects.createIndex('by_building', 'buildingId', { unique: false });

    const aiDocs = db.createObjectStore('ai_documents', { keyPath: 'id' });
    aiDocs.createIndex('by_org', 'organizationId', { unique: false });
    aiDocs.createIndex('by_project', 'projectId', { unique: false });

    const aiBlobs = db.createObjectStore('ai_document_blobs', { keyPath: 'id' });
    aiBlobs.createIndex('by_project', 'projectId', { unique: false });

    const aiCalib = db.createObjectStore('ai_calibrations', { keyPath: 'id' });
    aiCalib.createIndex('by_project', 'projectId', { unique: false });
    aiCalib.createIndex('by_doc', 'documentId', { unique: false });

    const aiMeas = db.createObjectStore('ai_measurements', { keyPath: 'id' });
    aiMeas.createIndex('by_project', 'projectId', { unique: false });
    aiMeas.createIndex('by_doc', 'documentId', { unique: false });

    const aiElems = db.createObjectStore('ai_elements', { keyPath: 'id' });
    aiElems.createIndex('by_project', 'projectId', { unique: false });
    aiElems.createIndex('by_doc', 'documentId', { unique: false });

    const aiAnn = db.createObjectStore('ai_annotations', { keyPath: 'id' });
    aiAnn.createIndex('by_project', 'projectId', { unique: false });
    aiAnn.createIndex('by_doc', 'documentId', { unique: false });

    const aiMem = db.createObjectStore('ai_memorials', { keyPath: 'id' });
    aiMem.createIndex('by_project', 'projectId', { unique: false });

    const aiCalc = db.createObjectStore('ai_calculations', { keyPath: 'id' });
    aiCalc.createIndex('by_project', 'projectId', { unique: false });

    const aiFind = db.createObjectStore('ai_findings', { keyPath: 'id' });
    aiFind.createIndex('by_project', 'projectId', { unique: false });
    aiFind.createIndex('by_doc', 'documentId', { unique: false });

    const aiNorms = db.createObjectStore('ai_norms', { keyPath: 'id' });
    aiNorms.createIndex('by_org', 'organizationId', { unique: false });

    const aiRev = db.createObjectStore('ai_revisions', { keyPath: 'id' });
    aiRev.createIndex('by_project', 'projectId', { unique: false });

    const aiChat = db.createObjectStore('ai_chat_messages', { keyPath: 'id' });
    aiChat.createIndex('by_project', 'projectId', { unique: false });

    const aiPre = db.createObjectStore('ai_preaudit_items', { keyPath: 'id' });
    aiPre.createIndex('by_project', 'projectId', { unique: false });
  }

  if (oldVersion < 3) {
    const diDrawings = db.createObjectStore('di_drawings', { keyPath: 'id' });
    diDrawings.createIndex('by_org', 'organizationId', { unique: false });
    diDrawings.createIndex('by_project', 'projectId', { unique: false });

    const diBlobs = db.createObjectStore('di_drawing_blobs', { keyPath: 'id' });
    diBlobs.createIndex('by_org', 'organizationId', { unique: false });

    const diEntities = db.createObjectStore('di_sfddm_entities', { keyPath: 'id' });
    diEntities.createIndex('by_org', 'organizationId', { unique: false });
    diEntities.createIndex('by_drawing', 'drawingId', { unique: false });

    const diSymbols = db.createObjectStore('di_custom_symbols', { keyPath: 'id' });
    diSymbols.createIndex('by_org', 'organizationId', { unique: false });
  }

  if (oldVersion < 4) {
    const riskAssessments = db.createObjectStore('risk_assessments', { keyPath: 'id' });
    riskAssessments.createIndex('by_org', 'organizationId', { unique: false });
    riskAssessments.createIndex('by_building', 'buildingId', { unique: false });
  }
}

export function openDatabase(dbName: string = DEFAULT_DB_NAME): Promise<IDBDatabase> {
  const existing = openConnections.get(dbName);
  if (existing) return existing;

  const promise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponível neste navegador.'));
      return;
    }
    const request = indexedDB.open(dbName, DB_SCHEMA_VERSION);

    request.onupgradeneeded = (event) => {
      const db = request.result;
      runMigrations(db, event.oldVersion);
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        openConnections.delete(dbName);
      };
      resolve(db);
    };

    request.onerror = () => {
      openConnections.delete(dbName);
      reject(request.error ?? new Error('Falha ao abrir banco de dados local IndexedDB.'));
    };
  });

  openConnections.set(dbName, promise);
  return promise;
}

export async function closeDatabase(dbName: string = DEFAULT_DB_NAME): Promise<void> {
  const existing = openConnections.get(dbName);
  if (!existing) return;
  try {
    const db = await existing;
    db.close();
  } finally {
    openConnections.delete(dbName);
  }
}

export async function deleteDatabase(dbName: string): Promise<void> {
  await closeDatabase(dbName);
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(dbName);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('Falha ao remover banco local.'));
    req.onblocked = () => resolve();
  });
}

function wrapRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Erro de leitura/escrita no IndexedDB.'));
  });
}

function waitTransaction(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Transação abortada no IndexedDB.'));
    tx.onabort = () => reject(tx.error ?? new Error('Transação cancelada no IndexedDB.'));
  });
}

export async function getAll<T>(storeName: StoreName, dbName: string = DEFAULT_DB_NAME): Promise<T[]> {
  const db = await openDatabase(dbName);
  const tx = db.transaction(storeName, 'readonly');
  return wrapRequest<T[]>(tx.objectStore(storeName).getAll());
}

export async function getById<T>(
  storeName: StoreName,
  id: string,
  dbName: string = DEFAULT_DB_NAME
): Promise<T | undefined> {
  const db = await openDatabase(dbName);
  const tx = db.transaction(storeName, 'readonly');
  return wrapRequest<T | undefined>(tx.objectStore(storeName).get(id));
}

export async function getByIndex<T>(
  storeName: StoreName,
  indexName: string,
  value: IDBValidKey,
  dbName: string = DEFAULT_DB_NAME
): Promise<T[]> {
  const db = await openDatabase(dbName);
  const tx = db.transaction(storeName, 'readonly');
  const index = tx.objectStore(storeName).index(indexName);
  return wrapRequest<T[]>(index.getAll(value));
}

export async function getOneByIndex<T>(
  storeName: StoreName,
  indexName: string,
  value: IDBValidKey,
  dbName: string = DEFAULT_DB_NAME
): Promise<T | undefined> {
  const db = await openDatabase(dbName);
  const tx = db.transaction(storeName, 'readonly');
  const index = tx.objectStore(storeName).index(indexName);
  return wrapRequest<T | undefined>(index.get(value));
}

export async function putRecord<T>(
  storeName: StoreName,
  record: T,
  dbName: string = DEFAULT_DB_NAME
): Promise<void> {
  const db = await openDatabase(dbName);
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).put(record);
  await waitTransaction(tx);
}

export async function deleteRecord(
  storeName: StoreName,
  id: string,
  dbName: string = DEFAULT_DB_NAME
): Promise<void> {
  const db = await openDatabase(dbName);
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).delete(id);
  await waitTransaction(tx);
}

export async function runAtomicBatch(
  storeNames: StoreName[],
  work: (stores: Record<string, IDBObjectStore>) => void,
  dbName: string = DEFAULT_DB_NAME
): Promise<void> {
  const db = await openDatabase(dbName);
  const tx = db.transaction(storeNames, 'readwrite');
  const map: Record<string, IDBObjectStore> = {};
  for (const name of storeNames) {
    map[name] = tx.objectStore(name);
  }
  work(map);
  await waitTransaction(tx);
}

export async function getStorageEstimate(): Promise<{ usageBytes: number; quotaBytes: number } | null> {
  if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.estimate) {
    try {
      const est = await navigator.storage.estimate();
      return {
        usageBytes: est.usage ?? 0,
        quotaBytes: est.quota ?? 0,
      };
    } catch {
      return null;
    }
  }
  return null;
}
