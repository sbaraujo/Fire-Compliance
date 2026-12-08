import type { LicenseTier, UserRole } from './types';

export type PermissionKey =
  | 'org:read'
  | 'org:create'
  | 'org:update'
  | 'org:delete'
  | 'org:switch'
  | 'user:read'
  | 'user:create'
  | 'user:update'
  | 'user:delete'
  | 'client:read'
  | 'client:create'
  | 'client:update'
  | 'client:delete'
  | 'client:restore'
  | 'building:read'
  | 'building:create'
  | 'building:update'
  | 'building:delete'
  | 'building:restore'
  | 'attachment:upload'
  | 'attachment:delete'
  | 'backup:export'
  | 'backup:restore'
  | 'audit:read'
  | 'sync:manage'
  | 'demo:manage';

export const ROLE_METADATA: Record<
  UserRole,
  { label: string; shortLabel: string; description: string }
> = {
  ADMIN: {
    label: 'Administrador da Plataforma',
    shortLabel: 'Admin',
    description: 'Controle total sobre organizações, usuários, permissões, cadastros, backups, restauração e auditoria.',
  },
  ENGENHEIRO_RESPONSAVEL: {
    label: 'Engenheiro Responsável',
    shortLabel: 'Eng. Responsável',
    description: 'Cria, edita e arquiva clientes, edificações e anexos técnicos; exporta backups e consulta auditoria.',
  },
  AUDITOR: {
    label: 'Auditor Técnico',
    shortLabel: 'Auditor',
    description: 'Consulta clientes e usuários, cria/atualiza dados técnicos de edificações, anexa evidências e exporta backups.',
  },
  INSPETOR: {
    label: 'Inspetor de Campo',
    shortLabel: 'Inspetor',
    description: 'Consulta clientes e edificações, atualiza informações de campo/reformas e envia anexos fotográficos.',
  },
  VISUALIZADOR: {
    label: 'Visualizador (Somente Leitura)',
    shortLabel: 'Visualizador',
    description: 'Acesso exclusivamente de leitura ao dashboard, clientes, edificações, arquitetura e manual de uso.',
  },
};

export const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<PermissionKey>> = {
  ADMIN: new Set<PermissionKey>([
    'org:read',
    'org:create',
    'org:update',
    'org:delete',
    'org:switch',
    'user:read',
    'user:create',
    'user:update',
    'user:delete',
    'client:read',
    'client:create',
    'client:update',
    'client:delete',
    'client:restore',
    'building:read',
    'building:create',
    'building:update',
    'building:delete',
    'building:restore',
    'attachment:upload',
    'attachment:delete',
    'backup:export',
    'backup:restore',
    'audit:read',
    'sync:manage',
    'demo:manage',
  ]),
  ENGENHEIRO_RESPONSAVEL: new Set<PermissionKey>([
    'org:read',
    'user:read',
    'client:read',
    'client:create',
    'client:update',
    'client:delete',
    'building:read',
    'building:create',
    'building:update',
    'building:delete',
    'attachment:upload',
    'attachment:delete',
    'backup:export',
    'audit:read',
    'sync:manage',
  ]),
  AUDITOR: new Set<PermissionKey>([
    'org:read',
    'user:read',
    'client:read',
    'building:read',
    'building:create',
    'building:update',
    'attachment:upload',
    'backup:export',
    'audit:read',
  ]),
  INSPETOR: new Set<PermissionKey>([
    'org:read',
    'client:read',
    'building:read',
    'building:update',
    'attachment:upload',
  ]),
  VISUALIZADOR: new Set<PermissionKey>([
    'org:read',
    'client:read',
    'building:read',
  ]),
};

export const PERMISSION_MATRIX_ROWS: ReadonlyArray<{
  key: PermissionKey;
  domain: string;
  label: string;
}> = [
  { key: 'org:create', domain: 'Organizações', label: 'Criar / alternar / gerenciar organizações' },
  { key: 'org:update', domain: 'Organizações', label: 'Editar dados e licença da organização' },
  { key: 'org:delete', domain: 'Organizações', label: 'Excluir organização' },
  { key: 'user:read', domain: 'Usuários', label: 'Visualizar lista de usuários' },
  { key: 'user:create', domain: 'Usuários', label: 'Criar novos usuários' },
  { key: 'user:update', domain: 'Usuários', label: 'Editar perfis e redefinir senhas' },
  { key: 'user:delete', domain: 'Usuários', label: 'Excluir / desativar usuários' },
  { key: 'client:create', domain: 'Clientes', label: 'Cadastrar clientes' },
  { key: 'client:update', domain: 'Clientes', label: 'Editar clientes' },
  { key: 'client:delete', domain: 'Clientes', label: 'Exclusão lógica de clientes' },
  { key: 'client:restore', domain: 'Clientes', label: 'Restaurar clientes arquivados' },
  { key: 'building:create', domain: 'Edificações', label: 'Cadastrar edificações' },
  { key: 'building:update', domain: 'Edificações', label: 'Editar dados técnicos e reformas' },
  { key: 'building:delete', domain: 'Edificações', label: 'Exclusão lógica de edificações' },
  { key: 'building:restore', domain: 'Edificações', label: 'Restaurar edificações arquivadas' },
  { key: 'attachment:upload', domain: 'Anexos', label: 'Anexar plantas, fotos e documentos locais' },
  { key: 'attachment:delete', domain: 'Anexos', label: 'Remover anexos' },
  { key: 'backup:export', domain: 'Governança', label: 'Exportar backup JSON / CSV' },
  { key: 'backup:restore', domain: 'Governança', label: 'Restaurar backup na base local' },
  { key: 'audit:read', domain: 'Governança', label: 'Consultar logs de auditoria' },
  { key: 'sync:manage', domain: 'Sincronização', label: 'Gerenciar fila de sincronização e conflitos' },
];

export const LICENSE_TIER_INFO: Record<
  LicenseTier,
  { label: string; defaultMaxUsers: number; audience: string }
> = {
  FREE_TRIAL: {
    label: 'Free Trial',
    defaultMaxUsers: 2,
    audience: 'Avaliação técnica inicial (14–30 dias)',
  },
  PROFESSIONAL: {
    label: 'Professional',
    defaultMaxUsers: 3,
    audience: 'Engenheiro autônomo e projetista individual',
  },
  ENGINEERING_OFFICE: {
    label: 'Engineering Office',
    defaultMaxUsers: 15,
    audience: 'Escritórios de projetos e consultorias',
  },
  CORPORATE: {
    label: 'Corporate',
    defaultMaxUsers: 60,
    audience: 'Indústrias, hospitais, hotéis e redes',
  },
  ENTERPRISE: {
    label: 'Enterprise',
    defaultMaxUsers: 250,
    audience: 'Grupos empresariais multi-unidade',
  },
};

export function hasPermission(role: UserRole | undefined, permission: PermissionKey): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role].has(permission);
}

export function assertPermission(role: UserRole, permission: PermissionKey, contextLabel?: string): void {
  if (!hasPermission(role, permission)) {
    throw new Error(
      `Permissão insuficiente (${ROLE_METADATA[role].shortLabel}) para executar: ${contextLabel ?? permission}.`
    );
  }
}
