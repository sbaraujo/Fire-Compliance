import {
  computeSha256Hex,
  DEFAULT_PBKDF2_ITERATIONS,
  generateSessionToken,
  generateUuid,
  hashPassword,
  verifyPassword,
} from './crypto';
import {
  ALL_DATA_STORES,
  DB_SCHEMA_VERSION,
  DEFAULT_DB_NAME,
  deleteRecord,
  getAll,
  getById,
  getByIndex,
  getOneByIndex,
  putRecord,
  runAtomicBatch,
} from './database';
import {
  ALLOWED_ATTACHMENT_MIMES,
  isSafeDownloadDataUrl,
  MAX_ATTACHMENT_BYTES,
  stripDangerousKeys,
} from './sanitize';
import { assertPermission, LICENSE_TIER_INFO } from '../domain/permissions';
import type {
  AuditAction,
  AuditLog,
  BackupPackage,
  Building,
  BuildingAttachment,
  Client,
  DatabaseOverviewCounts,
  EntityName,
  LicenseTier,
  Organization,
  PublicUser,
  SessionState,
  SyncEvent,
  SyncState,
  User,
} from '../domain/types';
import {
  BackupPackageSchema,
  BuildingInputSchema,
  ClientInputSchema,
  OrganizationInputSchema,
  PasswordSchema,
  UserCreateSchema,
  UserUpdateSchema,
} from '../domain/validators';
import { buildFictitiousDemoRecords } from '../data/demoSeed';

export function toPublicUser(user: User): PublicUser {
  const { passwordHash: _h, passwordSalt: _s, passwordIterations: _i, ...pub } = user;
  return pub;
}

async function recordAudit(
  dbName: string,
  params: {
    organizationId: string;
    actorUserId: string;
    actorName: string;
    actorRole: AuditLog['actorRole'];
    action: AuditAction;
    entity: EntityName;
    entityId: string;
    summary: string;
    metadata?: AuditLog['metadata'];
  }
): Promise<AuditLog> {
  const log: AuditLog = {
    id: generateUuid(),
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorName: params.actorName,
    actorRole: params.actorRole,
    action: params.action,
    entity: params.entity,
    entityId: params.entityId,
    summary: params.summary,
    timestamp: new Date().toISOString(),
    metadata: params.metadata,
  };
  await putRecord('audit_logs', log, dbName);
  return log;
}

async function enqueueSyncEvent(
  dbName: string,
  params: {
    organizationId: string;
    entity: EntityName;
    entityId: string;
    operation: SyncEvent['operation'];
    entityVersion: number;
    actorUserId: string;
    state?: SyncState;
  }
): Promise<SyncEvent> {
  const event: SyncEvent = {
    id: generateUuid(),
    organizationId: params.organizationId,
    entity: params.entity,
    entityId: params.entityId,
    operation: params.operation,
    entityVersion: params.entityVersion,
    actorUserId: params.actorUserId,
    timestamp: new Date().toISOString(),
    state: params.state ?? 'PENDING_SYNC',
    selectedForSync: true,
    conflictDetail: null,
  };
  await putRecord('sync_events', event, dbName);
  return event;
}

/** Public aggregate counts for the pre-login persistence indicator (exposes ZERO PII). */
export async function getDatabaseOverviewCounts(
  dbName: string = DEFAULT_DB_NAME
): Promise<DatabaseOverviewCounts> {
  const [orgs, users, clients, buildings] = await Promise.all([
    getAll<Organization>('organizations', dbName),
    getAll<User>('users', dbName),
    getAll<Client>('clients', dbName),
    getAll<Building>('buildings', dbName),
  ]);
  const activeOrgs = orgs.filter((o) => !o.deletedAt).length;
  const activeUsers = users.filter((u) => !u.deletedAt).length;
  const activeClients = clients.filter((c) => !c.deletedAt).length;
  const activeBuildings = buildings.filter((b) => !b.deletedAt).length;
  return {
    organizations: activeOrgs,
    users: activeUsers,
    clients: activeClients,
    buildings: activeBuildings,
    isEmpty: activeOrgs === 0 && activeUsers === 0,
  };
}

/**
 * First-run bootstrap: creates the initial Organization and ADMIN account using a user-chosen password
 * hashed via PBKDF2-SHA256. Locks itself once any user exists in the database.
 */
export async function bootstrapFirstRun(
  input: {
    orgTradeName: string;
    orgLegalName: string;
    orgCode: string;
    orgCity: string;
    orgState: string;
    orgTaxId?: string;
    licenseTier?: LicenseTier;
    adminFullName: string;
    adminEmail: string;
    adminProfessionalReg?: string;
    adminPassword: string;
    seedDemoData: boolean;
  },
  dbName: string = DEFAULT_DB_NAME
): Promise<SessionState> {
  const existingUsers = await getAll<User>('users', dbName);
  if (existingUsers.length > 0) {
    throw new Error('O banco local já foi inicializado. Faça login com uma conta existente.');
  }

  const tier: LicenseTier = input.licenseTier ?? 'ENGINEERING_OFFICE';
  const orgParsed = OrganizationInputSchema.parse({
    code: input.orgCode || 'ORG-001',
    legalName: input.orgLegalName || input.orgTradeName,
    tradeName: input.orgTradeName,
    taxId: input.orgTaxId ?? '',
    email: input.adminEmail,
    phone: '',
    city: input.orgCity,
    state: input.orgState,
    country: 'Brasil',
    licenseTier: tier,
    licenseValidUntil: '2027-12-31',
    maxUsers: LICENSE_TIER_INFO[tier].defaultMaxUsers,
    active: true,
    technicalDirector: input.adminFullName,
    creaCompanyReg: '',
    notes: '',
  });

  const passwordValid = PasswordSchema.parse(input.adminPassword);
  const emailNorm = input.adminEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNorm)) {
    throw new Error('Informe um e-mail válido para o administrador.');
  }
  if (input.adminFullName.trim().length < 3) {
    throw new Error('Informe o nome completo do administrador (mínimo 3 caracteres).');
  }

  const now = new Date().toISOString();
  const orgId = generateUuid();
  const userId = generateUuid();
  const { hash, salt, iterations } = await hashPassword(passwordValid, DEFAULT_PBKDF2_ITERATIONS);

  const organization: Organization = {
    id: orgId,
    ...orgParsed,
    createdAt: now,
    updatedAt: now,
    version: 1,
    syncState: 'PENDING_SYNC',
    deletedAt: null,
    deletedBy: null,
  };

  const adminUser: User = {
    id: userId,
    organizationId: orgId,
    fullName: input.adminFullName.trim(),
    email: emailNorm,
    role: 'ADMIN',
    jobTitle: 'Administrador / Diretor Técnico',
    professionalReg: (input.adminProfessionalReg ?? '').trim(),
    phone: '',
    active: true,
    passwordHash: hash,
    passwordSalt: salt,
    passwordIterations: iterations,
    lastLoginAt: now,
    createdAt: now,
    updatedAt: now,
    version: 1,
    syncState: 'PENDING_SYNC',
    deletedAt: null,
    deletedBy: null,
  };

  const demo = input.seedDemoData ? buildFictitiousDemoRecords(orgId) : null;

  await runAtomicBatch(
    ['organizations', 'users', 'clients', 'buildings', 'meta'],
    (stores) => {
      stores.organizations.put(organization);
      stores.users.put(adminUser);
      if (demo) {
        stores.organizations.put(demo.secondaryOrg);
        for (const c of demo.clients) stores.clients.put(c);
        for (const b of demo.buildings) stores.buildings.put(b);
      }
      stores.meta.put({ key: 'schemaVersion', value: DB_SCHEMA_VERSION, updatedAt: now });
      stores.meta.put({ key: 'initializedAt', value: now, updatedAt: now });
    },
    dbName
  );

  await enqueueSyncEvent(dbName, {
    organizationId: orgId,
    entity: 'organizations',
    entityId: orgId,
    operation: 'UPSERT',
    entityVersion: 1,
    actorUserId: userId,
  });

  await recordAudit(dbName, {
    organizationId: orgId,
    actorUserId: userId,
    actorName: adminUser.fullName,
    actorRole: 'ADMIN',
    action: 'BOOTSTRAP',
    entity: 'system',
    entityId: orgId,
    summary: input.seedDemoData
      ? `Instalação inicializada com organização "${organization.tradeName}" e dados fictícios de demonstração.`
      : `Instalação inicializada com organização "${organization.tradeName}" (base limpa).`,
  });

  return {
    token: generateSessionToken(),
    user: toPublicUser(adminUser),
    activeOrganizationId: orgId,
    issuedAt: now,
  };
}

export async function authenticateUser(
  email: string,
  password: string,
  dbName: string = DEFAULT_DB_NAME
): Promise<SessionState> {
  const emailNorm = email.trim().toLowerCase();
  if (!emailNorm || !password) {
    throw new Error('Informe e-mail e senha para entrar.');
  }

  const user = await getOneByIndex<User>('users', 'by_email', emailNorm, dbName);
  if (!user || user.deletedAt) {
    throw new Error('Credenciais inválidas.');
  }
  if (!user.active) {
    throw new Error('Conta desativada. Contate o administrador da organização.');
  }

  const ok = await verifyPassword(password, user.passwordHash, user.passwordSalt, user.passwordIterations);
  if (!ok) {
    throw new Error('Credenciais inválidas.');
  }

  const org = await getById<Organization>('organizations', user.organizationId, dbName);
  if (!org || org.deletedAt || !org.active) {
    throw new Error('Organização vinculada está inativa ou indisponível.');
  }

  const now = new Date().toISOString();
  const updated: User = { ...user, lastLoginAt: now };
  await putRecord('users', updated, dbName);

  await recordAudit(dbName, {
    organizationId: user.organizationId,
    actorUserId: user.id,
    actorName: user.fullName,
    actorRole: user.role,
    action: 'LOGIN',
    entity: 'users',
    entityId: user.id,
    summary: `Sessão iniciada localmente por ${user.fullName} (${user.role}).`,
  });

  return {
    token: generateSessionToken(),
    user: toPublicUser(updated),
    activeOrganizationId: user.organizationId,
    issuedAt: now,
  };
}

export async function recordLogout(session: SessionState, dbName: string = DEFAULT_DB_NAME): Promise<void> {
  await recordAudit(dbName, {
    organizationId: session.activeOrganizationId,
    actorUserId: session.user.id,
    actorName: session.user.fullName,
    actorRole: session.user.role,
    action: 'LOGOUT',
    entity: 'users',
    entityId: session.user.id,
    summary: `Sessão encerrada por ${session.user.fullName}.`,
  });
}

// ============================================================================
// ORGANIZATIONS (Multi-Tenant Isolation)
// ============================================================================

export async function listOrganizations(
  session: SessionState,
  includeDeleted = false,
  dbName: string = DEFAULT_DB_NAME
): Promise<Organization[]> {
  assertPermission(session.user.role, 'org:read', 'listar organizações');
  const all = await getAll<Organization>('organizations', dbName);
  const filtered = all.filter((o) => (includeDeleted ? true : !o.deletedAt));

  // Strict multi-tenant isolation: non-ADMIN users only ever see their own organization
  if (session.user.role !== 'ADMIN') {
    return filtered.filter((o) => o.id === session.user.organizationId);
  }
  return filtered.sort((a, b) => a.tradeName.localeCompare(b.tradeName, 'pt-BR'));
}

export async function createOrganization(
  session: SessionState,
  rawInput: unknown,
  dbName: string = DEFAULT_DB_NAME
): Promise<Organization> {
  assertPermission(session.user.role, 'org:create', 'criar organização');
  const parsed = OrganizationInputSchema.parse(rawInput);

  const existing = await getAll<Organization>('organizations', dbName);
  const dupCode = existing.find(
    (o) => !o.deletedAt && o.code.toLowerCase() === parsed.code.toLowerCase()
  );
  if (dupCode) {
    throw new Error(`Já existe uma organização ativa com o código "${parsed.code}".`);
  }

  const now = new Date().toISOString();
  const org: Organization = {
    id: generateUuid(),
    ...parsed,
    createdAt: now,
    updatedAt: now,
    version: 1,
    syncState: 'PENDING_SYNC',
    deletedAt: null,
    deletedBy: null,
  };

  await putRecord('organizations', org, dbName);
  await enqueueSyncEvent(dbName, {
    organizationId: org.id,
    entity: 'organizations',
    entityId: org.id,
    operation: 'UPSERT',
    entityVersion: org.version,
    actorUserId: session.user.id,
  });
  await recordAudit(dbName, {
    organizationId: org.id,
    actorUserId: session.user.id,
    actorName: session.user.fullName,
    actorRole: session.user.role,
    action: 'CREATE',
    entity: 'organizations',
    entityId: org.id,
    summary: `Organização "${org.tradeName}" (${org.code} · ${org.state}) criada.`,
  });

  return org;
}

export async function updateOrganization(
  session: SessionState,
  orgId: string,
  rawInput: unknown,
  dbName: string = DEFAULT_DB_NAME
): Promise<Organization> {
  assertPermission(session.user.role, 'org:update', 'editar organização');
  const current = await getById<Organization>('organizations', orgId, dbName);
  if (!current || current.deletedAt) {
    throw new Error('Organização não encontrada.');
  }

  const parsed = OrganizationInputSchema.parse(rawInput);
  const now = new Date().toISOString();
  const updated: Organization = {
    ...current,
    ...parsed,
    updatedAt: now,
    version: current.version + 1,
    syncState: 'PENDING_SYNC',
  };

  await putRecord('organizations', updated, dbName);
  await enqueueSyncEvent(dbName, {
    organizationId: updated.id,
    entity: 'organizations',
    entityId: updated.id,
    operation: 'UPSERT',
    entityVersion: updated.version,
    actorUserId: session.user.id,
  });
  await recordAudit(dbName, {
    organizationId: updated.id,
    actorUserId: session.user.id,
    actorName: session.user.fullName,
    actorRole: session.user.role,
    action: 'UPDATE',
    entity: 'organizations',
    entityId: updated.id,
    summary: `Organização "${updated.tradeName}" atualizada (v${updated.version}).`,
  });

  return updated;
}

export async function softDeleteOrganization(
  session: SessionState,
  orgId: string,
  dbName: string = DEFAULT_DB_NAME
): Promise<void> {
  assertPermission(session.user.role, 'org:delete', 'excluir organização');
  if (orgId === session.activeOrganizationId) {
    throw new Error('Alterne para outra organização antes de arquivar a organização ativa.');
  }
  const current = await getById<Organization>('organizations', orgId, dbName);
  if (!current || current.deletedAt) throw new Error('Organização não encontrada.');

  const allOrgs = (await getAll<Organization>('organizations', dbName)).filter((o) => !o.deletedAt);
  if (allOrgs.length <= 1) {
    throw new Error('Não é possível excluir a única organização ativa da instalação.');
  }

  const now = new Date().toISOString();
  const updated: Organization = {
    ...current,
    active: false,
    deletedAt: now,
    deletedBy: session.user.id,
    updatedAt: now,
    version: current.version + 1,
    syncState: 'PENDING_SYNC',
  };
  await putRecord('organizations', updated, dbName);
  await enqueueSyncEvent(dbName, {
    organizationId: updated.id,
    entity: 'organizations',
    entityId: updated.id,
    operation: 'SOFT_DELETE',
    entityVersion: updated.version,
    actorUserId: session.user.id,
  });
  await recordAudit(dbName, {
    organizationId: session.activeOrganizationId,
    actorUserId: session.user.id,
    actorName: session.user.fullName,
    actorRole: session.user.role,
    action: 'SOFT_DELETE',
    entity: 'organizations',
    entityId: updated.id,
    summary: `Organização "${updated.tradeName}" arquivada (exclusão lógica).`,
  });
}

export async function switchActiveOrganization(
  session: SessionState,
  targetOrgId: string,
  dbName: string = DEFAULT_DB_NAME
): Promise<SessionState> {
  assertPermission(session.user.role, 'org:switch', 'alternar organização');
  const org = await getById<Organization>('organizations', targetOrgId, dbName);
  if (!org || org.deletedAt || !org.active) {
    throw new Error('Organização de destino indisponível ou inativa.');
  }

  await recordAudit(dbName, {
    organizationId: targetOrgId,
    actorUserId: session.user.id,
    actorName: session.user.fullName,
    actorRole: session.user.role,
    action: 'ORG_SWITCH',
    entity: 'organizations',
    entityId: targetOrgId,
    summary: `Contexto alternado para "${org.tradeName}" (${org.code}).`,
  });

  return { ...session, activeOrganizationId: targetOrgId };
}

// ============================================================================
// USERS & RBAC
// ============================================================================

export async function listUsers(
  session: SessionState,
  dbName: string = DEFAULT_DB_NAME
): Promise<PublicUser[]> {
  assertPermission(session.user.role, 'user:read', 'listar usuários');
  const records = await getByIndex<User>('users', 'by_org', session.activeOrganizationId, dbName);
  return records
    .filter((u) => !u.deletedAt)
    .map(toPublicUser)
    .sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-BR'));
}

export async function createUser(
  session: SessionState,
  rawInput: unknown,
  dbName: string = DEFAULT_DB_NAME
): Promise<PublicUser> {
  assertPermission(session.user.role, 'user:create', 'criar usuário');
  const parsed = UserCreateSchema.parse({
    ...(rawInput as Record<string, unknown>),
    organizationId: session.activeOrganizationId,
  });

  const org = await getById<Organization>('organizations', session.activeOrganizationId, dbName);
  if (!org || org.deletedAt) throw new Error('Organização ativa inválida.');

  const orgUsers = (await getByIndex<User>('users', 'by_org', session.activeOrganizationId, dbName)).filter(
    (u) => !u.deletedAt && u.active
  );
  if (parsed.active && orgUsers.length >= org.maxUsers) {
    throw new Error(
      `Limite de usuários da licença (${org.maxUsers}) atingido para "${org.tradeName}". Ajuste o plano ou desative um usuário.`
    );
  }

  const existingByEmail = await getOneByIndex<User>('users', 'by_email', parsed.email, dbName);
  if (existingByEmail) {
    throw new Error(`Já existe um usuário cadastrado com o e-mail "${parsed.email}".`);
  }

  const { hash, salt, iterations } = await hashPassword(parsed.password, DEFAULT_PBKDF2_ITERATIONS);
  const now = new Date().toISOString();
  const user: User = {
    id: generateUuid(),
    organizationId: session.activeOrganizationId,
    fullName: parsed.fullName,
    email: parsed.email,
    role: parsed.role,
    jobTitle: parsed.jobTitle,
    professionalReg: parsed.professionalReg,
    phone: parsed.phone,
    active: parsed.active,
    passwordHash: hash,
    passwordSalt: salt,
    passwordIterations: iterations,
    lastLoginAt: null,
    createdAt: now,
    updatedAt: now,
    version: 1,
    syncState: 'PENDING_SYNC',
    deletedAt: null,
    deletedBy: null,
  };

  await putRecord('users', user, dbName);
  await enqueueSyncEvent(dbName, {
    organizationId: user.organizationId,
    entity: 'users',
    entityId: user.id,
    operation: 'UPSERT',
    entityVersion: user.version,
    actorUserId: session.user.id,
  });
  await recordAudit(dbName, {
    organizationId: user.organizationId,
    actorUserId: session.user.id,
    actorName: session.user.fullName,
    actorRole: session.user.role,
    action: 'CREATE',
    entity: 'users',
    entityId: user.id,
    summary: `Usuário "${user.fullName}" criado com perfil ${user.role}.`,
  });

  return toPublicUser(user);
}

export async function updateUser(
  session: SessionState,
  userId: string,
  rawInput: unknown,
  dbName: string = DEFAULT_DB_NAME
): Promise<PublicUser> {
  assertPermission(session.user.role, 'user:update', 'editar usuário');
  const current = await getById<User>('users', userId, dbName);
  if (!current || current.deletedAt || current.organizationId !== session.activeOrganizationId) {
    throw new Error('Usuário não encontrado na organização ativa.');
  }

  const parsed = UserUpdateSchema.parse(rawInput);

  if (current.id === session.user.id && (!parsed.active || parsed.role !== 'ADMIN')) {
    throw new Error('Você não pode remover seu próprio perfil ADMIN nem desativar a própria conta ativa.');
  }

  if (parsed.email !== current.email) {
    const clash = await getOneByIndex<User>('users', 'by_email', parsed.email, dbName);
    if (clash && clash.id !== current.id) {
      throw new Error(`O e-mail "${parsed.email}" já está em uso por outro usuário.`);
    }
  }

  let passwordHash = current.passwordHash;
  let passwordSalt = current.passwordSalt;
  let passwordIterations = current.passwordIterations;
  let passwordChanged = false;

  if (parsed.newPassword && parsed.newPassword.length > 0) {
    const derived = await hashPassword(parsed.newPassword, DEFAULT_PBKDF2_ITERATIONS);
    passwordHash = derived.hash;
    passwordSalt = derived.salt;
    passwordIterations = derived.iterations;
    passwordChanged = true;
  }

  const now = new Date().toISOString();
  const updated: User = {
    ...current,
    fullName: parsed.fullName,
    email: parsed.email,
    role: parsed.role,
    jobTitle: parsed.jobTitle,
    professionalReg: parsed.professionalReg,
    phone: parsed.phone,
    active: parsed.active,
    passwordHash,
    passwordSalt,
    passwordIterations,
    updatedAt: now,
    version: current.version + 1,
    syncState: 'PENDING_SYNC',
  };

  await putRecord('users', updated, dbName);
  await enqueueSyncEvent(dbName, {
    organizationId: updated.organizationId,
    entity: 'users',
    entityId: updated.id,
    operation: 'UPSERT',
    entityVersion: updated.version,
    actorUserId: session.user.id,
  });
  await recordAudit(dbName, {
    organizationId: updated.organizationId,
    actorUserId: session.user.id,
    actorName: session.user.fullName,
    actorRole: session.user.role,
    action: passwordChanged ? 'PASSWORD_CHANGE' : 'UPDATE',
    entity: 'users',
    entityId: updated.id,
    summary: passwordChanged
      ? `Usuário "${updated.fullName}" atualizado com redefinição de senha (${updated.role}).`
      : `Usuário "${updated.fullName}" atualizado (${updated.role}).`,
  });

  return toPublicUser(updated);
}

export async function softDeleteUser(
  session: SessionState,
  userId: string,
  dbName: string = DEFAULT_DB_NAME
): Promise<void> {
  assertPermission(session.user.role, 'user:delete', 'excluir usuário');
  if (userId === session.user.id) {
    throw new Error('Não é possível excluir o próprio usuário autenticado.');
  }
  const current = await getById<User>('users', userId, dbName);
  if (!current || current.deletedAt || current.organizationId !== session.activeOrganizationId) {
    throw new Error('Usuário não encontrado na organização ativa.');
  }

  const now = new Date().toISOString();
  const updated: User = {
    ...current,
    active: false,
    deletedAt: now,
    deletedBy: session.user.id,
    updatedAt: now,
    version: current.version + 1,
    syncState: 'PENDING_SYNC',
  };
  await putRecord('users', updated, dbName);
  await enqueueSyncEvent(dbName, {
    organizationId: updated.organizationId,
    entity: 'users',
    entityId: updated.id,
    operation: 'SOFT_DELETE',
    entityVersion: updated.version,
    actorUserId: session.user.id,
  });
  await recordAudit(dbName, {
    organizationId: updated.organizationId,
    actorUserId: session.user.id,
    actorName: session.user.fullName,
    actorRole: session.user.role,
    action: 'SOFT_DELETE',
    entity: 'users',
    entityId: updated.id,
    summary: `Usuário "${updated.fullName}" excluído logicamente.`,
  });
}

// ============================================================================
// CLIENTS (Tenant-Isolated)
// ============================================================================

export async function listClients(
  session: SessionState,
  includeDeleted = false,
  dbName: string = DEFAULT_DB_NAME
): Promise<Client[]> {
  assertPermission(session.user.role, 'client:read', 'listar clientes');
  const records = await getByIndex<Client>('clients', 'by_org', session.activeOrganizationId, dbName);
  return records
    .filter((c) => (includeDeleted ? true : !c.deletedAt))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export async function createClient(
  session: SessionState,
  rawInput: unknown,
  dbName: string = DEFAULT_DB_NAME
): Promise<Client> {
  assertPermission(session.user.role, 'client:create', 'cadastrar cliente');
  const parsed = ClientInputSchema.parse(rawInput);

  const existing = await getByIndex<Client>('clients', 'by_org', session.activeOrganizationId, dbName);
  if (existing.some((c) => !c.deletedAt && c.code.toLowerCase() === parsed.code.toLowerCase())) {
    throw new Error(`Já existe um cliente ativo com o código "${parsed.code}" nesta organização.`);
  }

  const now = new Date().toISOString();
  const client: Client = {
    id: generateUuid(),
    organizationId: session.activeOrganizationId,
    ...parsed,
    tradeName: parsed.tradeName || parsed.name,
    createdAt: now,
    updatedAt: now,
    version: 1,
    syncState: 'PENDING_SYNC',
    deletedAt: null,
    deletedBy: null,
  };

  await putRecord('clients', client, dbName);
  await enqueueSyncEvent(dbName, {
    organizationId: client.organizationId,
    entity: 'clients',
    entityId: client.id,
    operation: 'UPSERT',
    entityVersion: client.version,
    actorUserId: session.user.id,
  });
  await recordAudit(dbName, {
    organizationId: client.organizationId,
    actorUserId: session.user.id,
    actorName: session.user.fullName,
    actorRole: session.user.role,
    action: 'CREATE',
    entity: 'clients',
    entityId: client.id,
    summary: `Cliente "${client.name}" (${client.code} · ${client.city}/${client.state}) cadastrado.`,
  });

  return client;
}

export async function updateClient(
  session: SessionState,
  clientId: string,
  rawInput: unknown,
  dbName: string = DEFAULT_DB_NAME
): Promise<Client> {
  assertPermission(session.user.role, 'client:update', 'editar cliente');
  const current = await getById<Client>('clients', clientId, dbName);
  if (!current || current.deletedAt || current.organizationId !== session.activeOrganizationId) {
    throw new Error('Cliente não encontrado na organização ativa.');
  }

  const parsed = ClientInputSchema.parse(rawInput);
  const now = new Date().toISOString();
  const updated: Client = {
    ...current,
    ...parsed,
    tradeName: parsed.tradeName || parsed.name,
    updatedAt: now,
    version: current.version + 1,
    syncState: 'PENDING_SYNC',
  };

  await putRecord('clients', updated, dbName);
  await enqueueSyncEvent(dbName, {
    organizationId: updated.organizationId,
    entity: 'clients',
    entityId: updated.id,
    operation: 'UPSERT',
    entityVersion: updated.version,
    actorUserId: session.user.id,
  });
  await recordAudit(dbName, {
    organizationId: updated.organizationId,
    actorUserId: session.user.id,
    actorName: session.user.fullName,
    actorRole: session.user.role,
    action: 'UPDATE',
    entity: 'clients',
    entityId: updated.id,
    summary: `Cliente "${updated.name}" atualizado (v${updated.version}).`,
  });

  return updated;
}

export async function softDeleteClient(
  session: SessionState,
  clientId: string,
  dbName: string = DEFAULT_DB_NAME
): Promise<void> {
  assertPermission(session.user.role, 'client:delete', 'excluir cliente');
  const current = await getById<Client>('clients', clientId, dbName);
  if (!current || current.deletedAt || current.organizationId !== session.activeOrganizationId) {
    throw new Error('Cliente não encontrado na organização ativa.');
  }

  const linkedBuildings = (
    await getByIndex<Building>('buildings', 'by_client', clientId, dbName)
  ).filter((b) => !b.deletedAt && b.organizationId === session.activeOrganizationId);

  if (linkedBuildings.length > 0) {
    throw new Error(
      `Existem ${linkedBuildings.length} edificação(ões) ativa(s) vinculada(s) a este cliente. Arquive ou transfira as edificações primeiro.`
    );
  }

  const now = new Date().toISOString();
  const updated: Client = {
    ...current,
    deletedAt: now,
    deletedBy: session.user.id,
    updatedAt: now,
    version: current.version + 1,
    syncState: 'PENDING_SYNC',
  };
  await putRecord('clients', updated, dbName);
  await enqueueSyncEvent(dbName, {
    organizationId: updated.organizationId,
    entity: 'clients',
    entityId: updated.id,
    operation: 'SOFT_DELETE',
    entityVersion: updated.version,
    actorUserId: session.user.id,
  });
  await recordAudit(dbName, {
    organizationId: updated.organizationId,
    actorUserId: session.user.id,
    actorName: session.user.fullName,
    actorRole: session.user.role,
    action: 'SOFT_DELETE',
    entity: 'clients',
    entityId: updated.id,
    summary: `Cliente "${updated.name}" arquivado (exclusão lógica).`,
  });
}

export async function restoreClient(
  session: SessionState,
  clientId: string,
  dbName: string = DEFAULT_DB_NAME
): Promise<Client> {
  assertPermission(session.user.role, 'client:restore', 'restaurar cliente');
  const current = await getById<Client>('clients', clientId, dbName);
  if (!current || !current.deletedAt || current.organizationId !== session.activeOrganizationId) {
    throw new Error('Cliente arquivado não encontrado na organização ativa.');
  }
  const now = new Date().toISOString();
  const restored: Client = {
    ...current,
    deletedAt: null,
    deletedBy: null,
    updatedAt: now,
    version: current.version + 1,
    syncState: 'PENDING_SYNC',
  };
  await putRecord('clients', restored, dbName);
  await enqueueSyncEvent(dbName, {
    organizationId: restored.organizationId,
    entity: 'clients',
    entityId: restored.id,
    operation: 'RESTORE',
    entityVersion: restored.version,
    actorUserId: session.user.id,
  });
  await recordAudit(dbName, {
    organizationId: restored.organizationId,
    actorUserId: session.user.id,
    actorName: session.user.fullName,
    actorRole: session.user.role,
    action: 'RESTORE',
    entity: 'clients',
    entityId: restored.id,
    summary: `Cliente "${restored.name}" restaurado.`,
  });
  return restored;
}

// ============================================================================
// BUILDINGS (Tenant-Isolated + Attachments)
// ============================================================================

export async function listBuildings(
  session: SessionState,
  includeDeleted = false,
  dbName: string = DEFAULT_DB_NAME
): Promise<Building[]> {
  assertPermission(session.user.role, 'building:read', 'listar edificações');
  const records = await getByIndex<Building>('buildings', 'by_org', session.activeOrganizationId, dbName);
  return records
    .filter((b) => (includeDeleted ? true : !b.deletedAt))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export async function createBuilding(
  session: SessionState,
  rawInput: unknown,
  dbName: string = DEFAULT_DB_NAME
): Promise<Building> {
  assertPermission(session.user.role, 'building:create', 'cadastrar edificação');
  const parsed = BuildingInputSchema.parse(rawInput);

  // Enforce foreign key & tenant ownership on client
  const client = await getById<Client>('clients', parsed.clientId, dbName);
  if (!client || client.deletedAt || client.organizationId !== session.activeOrganizationId) {
    throw new Error('Cliente selecionado não pertence à organização ativa ou está arquivado.');
  }

  const existing = await getByIndex<Building>('buildings', 'by_org', session.activeOrganizationId, dbName);
  if (existing.some((b) => !b.deletedAt && b.code.toLowerCase() === parsed.code.toLowerCase())) {
    throw new Error(`Já existe uma edificação ativa com o código "${parsed.code}".`);
  }

  const now = new Date().toISOString();
  const building: Building = {
    id: generateUuid(),
    organizationId: session.activeOrganizationId,
    ...parsed,
    createdAt: now,
    updatedAt: now,
    version: 1,
    syncState: 'PENDING_SYNC',
    deletedAt: null,
    deletedBy: null,
  };

  await putRecord('buildings', building, dbName);
  await enqueueSyncEvent(dbName, {
    organizationId: building.organizationId,
    entity: 'buildings',
    entityId: building.id,
    operation: 'UPSERT',
    entityVersion: building.version,
    actorUserId: session.user.id,
  });
  await recordAudit(dbName, {
    organizationId: building.organizationId,
    actorUserId: session.user.id,
    actorName: session.user.fullName,
    actorRole: session.user.role,
    action: 'CREATE',
    entity: 'buildings',
    entityId: building.id,
    summary: `Edificação "${building.name}" (${building.code} · ${building.city}/${building.state} · ${building.builtAreaM2} m²) cadastrada.`,
  });

  return building;
}

export async function updateBuilding(
  session: SessionState,
  buildingId: string,
  rawInput: unknown,
  dbName: string = DEFAULT_DB_NAME
): Promise<Building> {
  assertPermission(session.user.role, 'building:update', 'editar edificação');
  const current = await getById<Building>('buildings', buildingId, dbName);
  if (!current || current.deletedAt || current.organizationId !== session.activeOrganizationId) {
    throw new Error('Edificação não encontrada na organização ativa.');
  }

  const parsed = BuildingInputSchema.parse(rawInput);
  const client = await getById<Client>('clients', parsed.clientId, dbName);
  if (!client || client.deletedAt || client.organizationId !== session.activeOrganizationId) {
    throw new Error('Cliente vinculado inválido para a organização ativa.');
  }

  const now = new Date().toISOString();
  const updated: Building = {
    ...current,
    ...parsed,
    updatedAt: now,
    version: current.version + 1,
    syncState: 'PENDING_SYNC',
  };

  await putRecord('buildings', updated, dbName);
  await enqueueSyncEvent(dbName, {
    organizationId: updated.organizationId,
    entity: 'buildings',
    entityId: updated.id,
    operation: 'UPSERT',
    entityVersion: updated.version,
    actorUserId: session.user.id,
  });
  await recordAudit(dbName, {
    organizationId: updated.organizationId,
    actorUserId: session.user.id,
    actorName: session.user.fullName,
    actorRole: session.user.role,
    action: 'UPDATE',
    entity: 'buildings',
    entityId: updated.id,
    summary: `Edificação "${updated.name}" (${updated.code}) atualizada (v${updated.version}).`,
  });

  return updated;
}

export async function softDeleteBuilding(
  session: SessionState,
  buildingId: string,
  dbName: string = DEFAULT_DB_NAME
): Promise<void> {
  assertPermission(session.user.role, 'building:delete', 'excluir edificação');
  const current = await getById<Building>('buildings', buildingId, dbName);
  if (!current || current.deletedAt || current.organizationId !== session.activeOrganizationId) {
    throw new Error('Edificação não encontrada na organização ativa.');
  }
  const now = new Date().toISOString();
  const updated: Building = {
    ...current,
    deletedAt: now,
    deletedBy: session.user.id,
    updatedAt: now,
    version: current.version + 1,
    syncState: 'PENDING_SYNC',
  };
  await putRecord('buildings', updated, dbName);
  await enqueueSyncEvent(dbName, {
    organizationId: updated.organizationId,
    entity: 'buildings',
    entityId: updated.id,
    operation: 'SOFT_DELETE',
    entityVersion: updated.version,
    actorUserId: session.user.id,
  });
  await recordAudit(dbName, {
    organizationId: updated.organizationId,
    actorUserId: session.user.id,
    actorName: session.user.fullName,
    actorRole: session.user.role,
    action: 'SOFT_DELETE',
    entity: 'buildings',
    entityId: updated.id,
    summary: `Edificação "${updated.name}" arquivada (exclusão lógica).`,
  });
}

export async function restoreBuilding(
  session: SessionState,
  buildingId: string,
  dbName: string = DEFAULT_DB_NAME
): Promise<Building> {
  assertPermission(session.user.role, 'building:restore', 'restaurar edificação');
  const current = await getById<Building>('buildings', buildingId, dbName);
  if (!current || !current.deletedAt || current.organizationId !== session.activeOrganizationId) {
    throw new Error('Edificação arquivada não encontrada.');
  }
  const now = new Date().toISOString();
  const restored: Building = {
    ...current,
    deletedAt: null,
    deletedBy: null,
    updatedAt: now,
    version: current.version + 1,
    syncState: 'PENDING_SYNC',
  };
  await putRecord('buildings', restored, dbName);
  await enqueueSyncEvent(dbName, {
    organizationId: restored.organizationId,
    entity: 'buildings',
    entityId: restored.id,
    operation: 'RESTORE',
    entityVersion: restored.version,
    actorUserId: session.user.id,
  });
  await recordAudit(dbName, {
    organizationId: restored.organizationId,
    actorUserId: session.user.id,
    actorName: session.user.fullName,
    actorRole: session.user.role,
    action: 'RESTORE',
    entity: 'buildings',
    entityId: restored.id,
    summary: `Edificação "${restored.name}" restaurada.`,
  });
  return restored;
}

export async function listBuildingAttachments(
  session: SessionState,
  buildingId: string,
  dbName: string = DEFAULT_DB_NAME
): Promise<BuildingAttachment[]> {
  assertPermission(session.user.role, 'building:read', 'listar anexos');
  const all = await getByIndex<BuildingAttachment>('attachments', 'by_building', buildingId, dbName);
  return all
    .filter((a) => !a.deletedAt && a.organizationId === session.activeOrganizationId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function addBuildingAttachment(
  session: SessionState,
  input: {
    buildingId: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    category: BuildingAttachment['category'];
    description: string;
    dataUrl: string;
  },
  dbName: string = DEFAULT_DB_NAME
): Promise<BuildingAttachment> {
  assertPermission(session.user.role, 'attachment:upload', 'anexar documento');
  const building = await getById<Building>('buildings', input.buildingId, dbName);
  if (!building || building.deletedAt || building.organizationId !== session.activeOrganizationId) {
    throw new Error('Edificação não encontrada na organização ativa.');
  }
  if (input.sizeBytes > MAX_ATTACHMENT_BYTES) {
    throw new Error('O arquivo excede o limite local de 4 MB por anexo na versão web offline.');
  }
  if (input.mimeType && !ALLOWED_ATTACHMENT_MIMES.has(input.mimeType)) {
    const ext = input.fileName.toLowerCase();
    if (!ext.endsWith('.dxf')) {
      throw new Error('Tipo de arquivo não suportado. Permitidos: PNG, JPG, WEBP, PDF, DOCX, XLSX, TXT e DXF.');
    }
  }
  if (!isSafeDownloadDataUrl(input.dataUrl)) {
    throw new Error('Conteúdo de arquivo inválido.');
  }

  const now = new Date().toISOString();
  const attachment: BuildingAttachment = {
    id: generateUuid(),
    organizationId: session.activeOrganizationId,
    buildingId: input.buildingId,
    fileName: input.fileName.slice(0, 160),
    mimeType: input.mimeType || 'application/octet-stream',
    sizeBytes: input.sizeBytes,
    category: input.category,
    description: input.description.trim().slice(0, 300),
    dataUrl: input.dataUrl,
    uploadedBy: session.user.fullName,
    createdAt: now,
    updatedAt: now,
    version: 1,
    syncState: 'PENDING_SYNC',
    deletedAt: null,
    deletedBy: null,
  };

  await putRecord('attachments', attachment, dbName);
  await recordAudit(dbName, {
    organizationId: session.activeOrganizationId,
    actorUserId: session.user.id,
    actorName: session.user.fullName,
    actorRole: session.user.role,
    action: 'CREATE',
    entity: 'attachments',
    entityId: attachment.id,
    summary: `Anexo "${attachment.fileName}" (${attachment.category}) vinculado à edificação ${building.code}.`,
  });
  return attachment;
}

export async function removeBuildingAttachment(
  session: SessionState,
  attachmentId: string,
  dbName: string = DEFAULT_DB_NAME
): Promise<void> {
  assertPermission(session.user.role, 'attachment:delete', 'remover anexo');
  const current = await getById<BuildingAttachment>('attachments', attachmentId, dbName);
  if (!current || current.organizationId !== session.activeOrganizationId) {
    throw new Error('Anexo não encontrado.');
  }
  await deleteRecord('attachments', attachmentId, dbName);
  await recordAudit(dbName, {
    organizationId: session.activeOrganizationId,
    actorUserId: session.user.id,
    actorName: session.user.fullName,
    actorRole: session.user.role,
    action: 'HARD_DELETE',
    entity: 'attachments',
    entityId: attachmentId,
    summary: `Anexo "${current.fileName}" removido da base local.`,
  });
}

// ============================================================================
// SYNC QUEUE & AUDIT LOGS
// ============================================================================

export async function listSyncEvents(
  session: SessionState,
  dbName: string = DEFAULT_DB_NAME
): Promise<SyncEvent[]> {
  const all = await getByIndex<SyncEvent>('sync_events', 'by_org', session.activeOrganizationId, dbName);
  return all.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

export async function toggleSyncEventSelection(
  session: SessionState,
  eventId: string,
  selected: boolean,
  dbName: string = DEFAULT_DB_NAME
): Promise<void> {
  assertPermission(session.user.role, 'sync:manage', 'selecionar evento de sincronização');
  const ev = await getById<SyncEvent>('sync_events', eventId, dbName);
  if (!ev || ev.organizationId !== session.activeOrganizationId) {
    throw new Error('Evento de sincronização não encontrado.');
  }
  await putRecord('sync_events', { ...ev, selectedForSync: selected }, dbName);
}

export async function resolveSyncConflict(
  session: SessionState,
  eventId: string,
  resolution: 'KEEP_LOCAL' | 'MARK_DEFERRED',
  dbName: string = DEFAULT_DB_NAME
): Promise<void> {
  assertPermission(session.user.role, 'sync:manage', 'resolver conflito de sincronização');
  const ev = await getById<SyncEvent>('sync_events', eventId, dbName);
  if (!ev || ev.organizationId !== session.activeOrganizationId) {
    throw new Error('Evento não encontrado.');
  }
  const updated: SyncEvent = {
    ...ev,
    state: resolution === 'KEEP_LOCAL' ? 'PENDING_SYNC' : 'LOCAL_ONLY',
    conflictDetail: null,
  };
  await putRecord('sync_events', updated, dbName);
  await recordAudit(dbName, {
    organizationId: session.activeOrganizationId,
    actorUserId: session.user.id,
    actorName: session.user.fullName,
    actorRole: session.user.role,
    action: 'CONFLICT_RESOLVED',
    entity: ev.entity,
    entityId: ev.entityId,
    summary: `Conflito resolvido explicitamente (${resolution === 'KEEP_LOCAL' ? 'manter versão local na fila' : 'manter somente local'}).`,
  });
}

export async function listAuditLogs(
  session: SessionState,
  limit = 200,
  dbName: string = DEFAULT_DB_NAME
): Promise<AuditLog[]> {
  const all = await getByIndex<AuditLog>('audit_logs', 'by_org', session.activeOrganizationId, dbName);
  return all.sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, limit);
}

// ============================================================================
// BACKUP EXPORT, VALIDATION, RESTORE & LGPD PORTABILITY
// ============================================================================

export async function exportBackupPackage(
  session: SessionState,
  scope: 'FULL' | 'ORGANIZATION',
  dbName: string = DEFAULT_DB_NAME
): Promise<BackupPackage> {
  assertPermission(session.user.role, 'backup:export', 'exportar backup');
  const effectiveScope: 'FULL' | 'ORGANIZATION' =
    scope === 'FULL' && session.user.role === 'ADMIN' ? 'FULL' : 'ORGANIZATION';

  const [orgs, users, clients, buildings, attachments, syncEvents, auditLogs] = await Promise.all([
    getAll<Organization>('organizations', dbName),
    getAll<User>('users', dbName),
    getAll<Client>('clients', dbName),
    getAll<Building>('buildings', dbName),
    getAll<BuildingAttachment>('attachments', dbName),
    getAll<SyncEvent>('sync_events', dbName),
    getAll<AuditLog>('audit_logs', dbName),
  ]);

  const orgId = session.activeOrganizationId;
  const data =
    effectiveScope === 'FULL'
      ? { organizations: orgs, users, clients, buildings, attachments, syncEvents, auditLogs }
      : {
          organizations: orgs.filter((o) => o.id === orgId),
          users: users.filter((u) => u.organizationId === orgId),
          clients: clients.filter((c) => c.organizationId === orgId),
          buildings: buildings.filter((b) => b.organizationId === orgId),
          attachments: attachments.filter((a) => a.organizationId === orgId),
          syncEvents: syncEvents.filter((s) => s.organizationId === orgId),
          auditLogs: auditLogs.filter((l) => l.organizationId === orgId),
        };

  const checksumSha256 = await computeSha256Hex(JSON.stringify(data));
  const pkg: BackupPackage = {
    format: 'SYGMA_FIRE_COMPLIANCE_BACKUP',
    schemaVersion: DB_SCHEMA_VERSION,
    appPhase: 'FASE_1_FUNDACAO',
    exportedAt: new Date().toISOString(),
    exportedBy: {
      userId: session.user.id,
      fullName: session.user.fullName,
      email: session.user.email,
    },
    scope: effectiveScope,
    organizationId: effectiveScope === 'ORGANIZATION' ? orgId : null,
    checksumSha256,
    counts: {
      organizations: data.organizations.length,
      users: data.users.length,
      clients: data.clients.length,
      buildings: data.buildings.length,
      attachments: data.attachments.length,
      syncEvents: data.syncEvents.length,
      auditLogs: data.auditLogs.length,
    },
    data,
  };

  await recordAudit(dbName, {
    organizationId: orgId,
    actorUserId: session.user.id,
    actorName: session.user.fullName,
    actorRole: session.user.role,
    action: 'BACKUP_EXPORT',
    entity: 'system',
    entityId: orgId,
    summary: `Backup ${effectiveScope === 'FULL' ? 'completo' : 'da organização'} exportado (SHA-256: ${checksumSha256.slice(0, 12)}...).`,
  });

  return pkg;
}

export async function validateBackupJson(rawText: string): Promise<{
  pkg: BackupPackage;
  checksumValid: boolean;
}> {
  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(rawText);
  } catch {
    throw new Error('O arquivo selecionado não é um JSON válido.');
  }

  const sanitized = stripDangerousKeys(parsedRaw);
  const validated = BackupPackageSchema.parse(sanitized) as unknown as BackupPackage;
  const computed = await computeSha256Hex(JSON.stringify(validated.data));
  const checksumValid = computed.toLowerCase() === validated.checksumSha256.toLowerCase();

  return { pkg: validated, checksumValid };
}

export async function restoreBackupPackage(
  session: SessionState,
  pkg: BackupPackage,
  mode: 'REPLACE' | 'MERGE',
  dbName: string = DEFAULT_DB_NAME
): Promise<{ restoredCounts: BackupPackage['counts'] }> {
  assertPermission(session.user.role, 'backup:restore', 'restaurar backup');

  const computed = await computeSha256Hex(JSON.stringify(pkg.data));
  if (computed.toLowerCase() !== pkg.checksumSha256.toLowerCase()) {
    throw new Error(
      'Falha na verificação de integridade SHA-256. O arquivo de backup foi alterado ou está corrompido.'
    );
  }

  if (mode === 'REPLACE' && pkg.data.users.length === 0) {
    throw new Error('Backup sem usuários não pode substituir a base completa (impediria novo login).');
  }

  await runAtomicBatch(
    [...ALL_DATA_STORES],
    (stores) => {
      if (mode === 'REPLACE') {
        for (const name of ALL_DATA_STORES) {
          stores[name].clear();
        }
      }
      for (const o of pkg.data.organizations) stores.organizations.put(o);
      for (const u of pkg.data.users) stores.users.put(u);
      for (const c of pkg.data.clients) stores.clients.put(c);
      for (const b of pkg.data.buildings) stores.buildings.put(b);
      for (const a of pkg.data.attachments) stores.attachments.put(a);
      for (const s of pkg.data.syncEvents) stores.sync_events.put(s);
      for (const l of pkg.data.auditLogs) stores.audit_logs.put(l);
    },
    dbName
  );

  const targetOrg =
    pkg.data.organizations.find((o) => o.id === session.activeOrganizationId)?.id ??
    pkg.data.organizations[0]?.id ??
    session.activeOrganizationId;

  await recordAudit(dbName, {
    organizationId: targetOrg,
    actorUserId: session.user.id,
    actorName: session.user.fullName,
    actorRole: session.user.role,
    action: 'BACKUP_RESTORE',
    entity: 'system',
    entityId: targetOrg,
    summary: `Backup restaurado (modo ${mode === 'REPLACE' ? 'substituição integral' : 'mesclagem por UUID'} · ${pkg.counts.clients} clientes, ${pkg.counts.buildings} edificações).`,
  });

  return { restoredCounts: pkg.counts };
}

/** LGPD Art. 18 — Data portability export without password hashes or salt secrets. */
export async function exportLgpdPortability(
  session: SessionState,
  dbName: string = DEFAULT_DB_NAME
): Promise<Record<string, unknown>> {
  const org = await getById<Organization>('organizations', session.activeOrganizationId, dbName);
  const clients = await getByIndex<Client>('clients', 'by_org', session.activeOrganizationId, dbName);
  const buildings = await getByIndex<Building>('buildings', 'by_org', session.activeOrganizationId, dbName);
  const users = (await getByIndex<User>('users', 'by_org', session.activeOrganizationId, dbName)).map(
    toPublicUser
  );

  await recordAudit(dbName, {
    organizationId: session.activeOrganizationId,
    actorUserId: session.user.id,
    actorName: session.user.fullName,
    actorRole: session.user.role,
    action: 'LGPD_EXPORT',
    entity: 'system',
    entityId: session.activeOrganizationId,
    summary: `Relatório de portabilidade LGPD gerado (credenciais criptográficas omitidas).`,
  });

  return {
    standard: 'LGPD_PORTABILITY_EXPORT_BR_13709',
    exportedAt: new Date().toISOString(),
    requestedBy: session.user.fullName,
    note: 'Hashes e salts de senha são omitidos intencionalmente nesta exportação.',
    organization: org ?? null,
    users,
    clients,
    buildings,
  };
}

// ============================================================================
// DEMO DATA MANAGEMENT (Explicitly marked fictitious)
// ============================================================================

export async function injectDemoRecords(
  session: SessionState,
  dbName: string = DEFAULT_DB_NAME
): Promise<{ clientsAdded: number; buildingsAdded: number }> {
  assertPermission(session.user.role, 'demo:manage', 'inserir dados fictícios');
  const demo = buildFictitiousDemoRecords(session.activeOrganizationId);

  await runAtomicBatch(
    ['organizations', 'clients', 'buildings'],
    (stores) => {
      stores.organizations.put(demo.secondaryOrg);
      for (const c of demo.clients) stores.clients.put(c);
      for (const b of demo.buildings) stores.buildings.put(b);
    },
    dbName
  );

  await recordAudit(dbName, {
    organizationId: session.activeOrganizationId,
    actorUserId: session.user.id,
    actorName: session.user.fullName,
    actorRole: session.user.role,
    action: 'DEMO_SEED',
    entity: 'system',
    entityId: session.activeOrganizationId,
    summary: `Dados fictícios de demonstração inseridos (1 org secundária, ${demo.clients.length} clientes, ${demo.buildings.length} edificações).`,
  });

  return { clientsAdded: demo.clients.length, buildingsAdded: demo.buildings.length };
}

export async function clearDemoRecords(
  session: SessionState,
  dbName: string = DEFAULT_DB_NAME
): Promise<{ removedCount: number }> {
  assertPermission(session.user.role, 'demo:manage', 'remover dados fictícios');
  const [orgs, clients, buildings] = await Promise.all([
    getAll<Organization>('organizations', dbName),
    getAll<Client>('clients', dbName),
    getAll<Building>('buildings', dbName),
  ]);

  let removedCount = 0;
  await runAtomicBatch(
    ['organizations', 'clients', 'buildings'],
    (stores) => {
      for (const b of buildings) {
        if (b.isDemo) {
          stores.buildings.delete(b.id);
          removedCount += 1;
        }
      }
      for (const c of clients) {
        if (c.isDemo) {
          stores.clients.delete(c.id);
          removedCount += 1;
        }
      }
      for (const o of orgs) {
        if (o.isDemo && o.id !== session.activeOrganizationId) {
          stores.organizations.delete(o.id);
          removedCount += 1;
        }
      }
    },
    dbName
  );

  await recordAudit(dbName, {
    organizationId: session.activeOrganizationId,
    actorUserId: session.user.id,
    actorName: session.user.fullName,
    actorRole: session.user.role,
    action: 'DEMO_CLEAR',
    entity: 'system',
    entityId: session.activeOrganizationId,
    summary: `${removedCount} registro(s) fictício(s) de demonstração removido(s).`,
  });

  return { removedCount };
}
