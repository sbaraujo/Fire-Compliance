/**
 * Canonical Domain Types — SYGMA FIRE COMPLIANCE AI (Phase 0 & Phase 1)
 * All entities use UUIDv4 identifiers, optimistic version counters, ISO-8601 timestamps,
 * explicit multi-tenant organizationId isolation, and soft-delete fields where applicable.
 */

export type LicenseTier =
  | 'FREE_TRIAL'
  | 'PROFESSIONAL'
  | 'ENGINEERING_OFFICE'
  | 'CORPORATE'
  | 'ENTERPRISE';

export type UserRole =
  | 'ADMIN'
  | 'ENGENHEIRO_RESPONSAVEL'
  | 'AUDITOR'
  | 'INSPETOR'
  | 'VISUALIZADOR';

export type SyncState = 'LOCAL_ONLY' | 'PENDING_SYNC' | 'SYNCING' | 'SYNCED' | 'CONFLICT';

export type DocumentComplianceStatus =
  | 'NAO_INFORMADO'
  | 'REGULARIZADO'
  | 'EM_ADEQUACAO'
  | 'VENCENDO'
  | 'VENCIDO'
  | 'ISENTO_CONFIRMAR';

export type ClientType = 'PJ' | 'PF';

export type EntityName =
  | 'organizations'
  | 'users'
  | 'clients'
  | 'buildings'
  | 'attachments'
  | 'system';

export type AuditAction =
  | 'BOOTSTRAP'
  | 'CREATE'
  | 'UPDATE'
  | 'SOFT_DELETE'
  | 'HARD_DELETE'
  | 'RESTORE'
  | 'LOGIN'
  | 'LOGOUT'
  | 'ORG_SWITCH'
  | 'PASSWORD_CHANGE'
  | 'BACKUP_EXPORT'
  | 'BACKUP_RESTORE'
  | 'LGPD_EXPORT'
  | 'DEMO_SEED'
  | 'DEMO_CLEAR'
  | 'CONFLICT_RESOLVED';

export interface BaseEntity {
  id: string; // UUIDv4
  createdAt: string; // ISO-8601
  updatedAt: string; // ISO-8601
  version: number; // Optimistic concurrency version
  syncState: SyncState;
  deletedAt: string | null;
  deletedBy: string | null;
  isDemo?: boolean; // Clearly flags fictitious demonstration records
}

export interface Organization extends BaseEntity {
  code: string;
  legalName: string; // Razão Social
  tradeName: string; // Nome Fantasia
  taxId: string; // CNPJ (formatted or digits)
  email: string;
  phone: string;
  city: string;
  state: string; // UF (26 states + DF)
  country: string;
  licenseTier: LicenseTier;
  licenseValidUntil: string | null; // ISO date YYYY-MM-DD
  maxUsers: number;
  active: boolean;
  technicalDirector: string;
  creaCompanyReg: string;
  notes: string;
}

export interface User extends BaseEntity {
  organizationId: string; // Tenant owner (ADMIN can switch across orgs they manage)
  fullName: string;
  email: string; // Unique lowercase
  role: UserRole;
  jobTitle: string;
  professionalReg: string; // CREA / CAU / CRT
  phone: string;
  active: boolean;
  passwordHash: string; // PBKDF2-SHA256 hex digest (NEVER plaintext)
  passwordSalt: string; // Random 16-byte hex salt
  passwordIterations: number;
  lastLoginAt: string | null;
}

export type PublicUser = Omit<User, 'passwordHash' | 'passwordSalt' | 'passwordIterations'>;

export interface Client extends BaseEntity {
  organizationId: string;
  code: string;
  type: ClientType;
  name: string; // Razão Social ou Nome completo
  tradeName: string; // Nome Fantasia
  taxId: string; // CNPJ ou CPF
  segment: string; // Indústria, Hospital, Hotel, Condomínio, etc.
  primaryContact: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  country: string;
  notes: string;
}

export interface ReformHistoryEntry {
  id: string;
  date: string; // YYYY-MM-DD
  description: string;
  responsible: string;
  referenceDoc: string;
}

export interface Building extends BaseEntity {
  organizationId: string;
  clientId: string;
  code: string;
  name: string;
  address: string;
  neighborhood: string;
  postalCode: string;
  city: string;
  state: string; // UF
  country: string;
  latitude: number | null;
  longitude: number | null;
  builtAreaM2: number;
  landAreaM2: number;
  heightM: number;
  floorsCount: number;
  basementsCount: number;
  occupancyGroup: string; // A..M
  occupancyDivision: string; // e.g., C-2, I-2, H-3 (state verified)
  estimatedPopulation: number;
  constructiveFeatures: string;
  predominantMaterials: string;
  compartmentation: string;
  specialRisks: string;
  activities: string;
  installedSystemsSummary: string[]; // Descriptive inventory tags for Phase 1
  licenseNomenclature: string; // e.g., AVCB, CLCB, APPCI, CERCON, CA
  licenseNumber: string;
  licenseExpiryDate: string | null;
  documentStatus: DocumentComplianceStatus;
  reformHistory: ReformHistoryEntry[];
  notes: string;
}

export interface BuildingAttachment extends BaseEntity {
  organizationId: string;
  buildingId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  category: 'PLANTA' | 'FOTO' | 'MEMORIAL' | 'RELATORIO' | 'LICENCA' | 'OUTRO';
  description: string;
  dataUrl: string; // Stored locally in IndexedDB for offline access
  uploadedBy: string;
}

export interface SyncEvent {
  id: string; // UUIDv4
  organizationId: string;
  entity: EntityName;
  entityId: string;
  operation: 'UPSERT' | 'SOFT_DELETE' | 'RESTORE';
  entityVersion: number;
  actorUserId: string;
  timestamp: string;
  state: SyncState;
  selectedForSync: boolean;
  conflictDetail?: string | null;
}

export interface AuditLog {
  id: string; // UUIDv4
  organizationId: string;
  actorUserId: string;
  actorName: string;
  actorRole: UserRole | 'SYSTEM';
  action: AuditAction;
  entity: EntityName;
  entityId: string;
  summary: string;
  timestamp: string;
  metadata?: Record<string, string | number | boolean | null>;
}

export interface SessionState {
  token: string; // Ephemeral in-memory session token (never persisted in localStorage)
  user: PublicUser;
  activeOrganizationId: string;
  issuedAt: string;
}

export interface BackupPackage {
  format: 'SYGMA_FIRE_COMPLIANCE_BACKUP';
  schemaVersion: number;
  appPhase: string;
  exportedAt: string;
  exportedBy: {
    userId: string;
    fullName: string;
    email: string;
  };
  scope: 'FULL' | 'ORGANIZATION';
  organizationId: string | null;
  checksumSha256: string;
  counts: {
    organizations: number;
    users: number;
    clients: number;
    buildings: number;
    attachments: number;
    syncEvents: number;
    auditLogs: number;
  };
  data: {
    organizations: Organization[];
    users: User[];
    clients: Client[];
    buildings: Building[];
    attachments: BuildingAttachment[];
    syncEvents: SyncEvent[];
    auditLogs: AuditLog[];
  };
}

export interface DatabaseOverviewCounts {
  organizations: number;
  users: number;
  clients: number;
  buildings: number;
  isEmpty: boolean;
}

export type ActiveRoute =
  | 'dashboard'
  | 'drawing-intelligence'
  | 'sygma-ai'
  | 'risk-assessment'
  | 'organizations'
  | 'users'
  | 'clients'
  | 'buildings'
  | 'backup'
  | 'manual';
