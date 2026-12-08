import { z } from 'zod';
import { UF_CODES } from '../config/brazilNorms';

const isoDateOptional = z
  .string()
  .trim()
  .refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Use o formato AAAA-MM-DD')
  .nullable()
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v.trim() : null));

export const LicenseTierSchema = z.enum([
  'FREE_TRIAL',
  'PROFESSIONAL',
  'ENGINEERING_OFFICE',
  'CORPORATE',
  'ENTERPRISE',
]);

export const UserRoleSchema = z.enum([
  'ADMIN',
  'ENGENHEIRO_RESPONSAVEL',
  'AUDITOR',
  'INSPETOR',
  'VISUALIZADOR',
]);

export const DocumentStatusSchema = z.enum([
  'NAO_INFORMADO',
  'REGULARIZADO',
  'EM_ADEQUACAO',
  'VENCENDO',
  'VENCIDO',
  'ISENTO_CONFIRMAR',
]);

export const OrganizationInputSchema = z.object({
  code: z.string().trim().min(2, 'Código mínimo 2 caracteres').max(24, 'Código máximo 24 caracteres'),
  legalName: z.string().trim().min(3, 'Informe a razão social').max(160),
  tradeName: z.string().trim().min(2, 'Informe o nome fantasia').max(120),
  taxId: z.string().trim().max(24).default(''),
  email: z
    .string()
    .trim()
    .refine((v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'E-mail inválido')
    .default(''),
  phone: z.string().trim().max(32).default(''),
  city: z.string().trim().min(2, 'Informe o município').max(80),
  state: z.enum(UF_CODES, { message: 'Selecione uma UF válida' }),
  country: z.string().trim().min(2).max(60).default('Brasil'),
  licenseTier: LicenseTierSchema.default('FREE_TRIAL'),
  licenseValidUntil: isoDateOptional,
  maxUsers: z.coerce.number().int().min(1, 'Mínimo 1 usuário').max(5000),
  active: z.boolean().default(true),
  technicalDirector: z.string().trim().max(120).default(''),
  creaCompanyReg: z.string().trim().max(48).default(''),
  notes: z.string().trim().max(1000).default(''),
});

export const PasswordSchema = z
  .string()
  .min(8, 'A senha deve conter no mínimo 8 caracteres')
  .max(128, 'Senha muito longa');

export const UserCreateSchema = z.object({
  organizationId: z.string().uuid('Organização inválida'),
  fullName: z.string().trim().min(3, 'Informe o nome completo').max(120),
  email: z.string().trim().toLowerCase().email('Informe um e-mail válido').max(140),
  role: UserRoleSchema,
  jobTitle: z.string().trim().max(80).default(''),
  professionalReg: z.string().trim().max(48).default(''),
  phone: z.string().trim().max(32).default(''),
  active: z.boolean().default(true),
  password: PasswordSchema,
});

export const UserUpdateSchema = z.object({
  fullName: z.string().trim().min(3, 'Informe o nome completo').max(120),
  email: z.string().trim().toLowerCase().email('Informe um e-mail válido').max(140),
  role: UserRoleSchema,
  jobTitle: z.string().trim().max(80).default(''),
  professionalReg: z.string().trim().max(48).default(''),
  phone: z.string().trim().max(32).default(''),
  active: z.boolean().default(true),
  newPassword: z
    .string()
    .optional()
    .refine((v) => !v || v.length >= 8, 'A nova senha deve ter no mínimo 8 caracteres'),
});

export const ClientInputSchema = z.object({
  code: z.string().trim().min(2, 'Código obrigatório').max(24),
  type: z.enum(['PJ', 'PF']).default('PJ'),
  name: z.string().trim().min(2, 'Nome / Razão social obrigatório').max(160),
  tradeName: z.string().trim().max(120).default(''),
  taxId: z.string().trim().max(24).default(''),
  segment: z.string().trim().min(2, 'Informe o segmento').max(80),
  primaryContact: z.string().trim().max(100).default(''),
  email: z
    .string()
    .trim()
    .refine((v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'E-mail inválido')
    .default(''),
  phone: z.string().trim().max(32).default(''),
  address: z.string().trim().max(200).default(''),
  city: z.string().trim().min(2, 'Informe o município').max(80),
  state: z.enum(UF_CODES, { message: 'Selecione uma UF válida' }),
  country: z.string().trim().min(2).max(60).default('Brasil'),
  notes: z.string().trim().max(1500).default(''),
});

export const ReformEntrySchema = z.object({
  id: z.string().min(1).max(64),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida'),
  description: z.string().trim().min(3).max(400),
  responsible: z.string().trim().max(120).default(''),
  referenceDoc: z.string().trim().max(120).default(''),
});

export const BuildingInputSchema = z.object({
  clientId: z.string().uuid('Selecione um cliente'),
  code: z.string().trim().min(2, 'Código obrigatório').max(24),
  name: z.string().trim().min(2, 'Nome da edificação obrigatório').max(160),
  address: z.string().trim().min(3, 'Informe o endereço').max(220),
  neighborhood: z.string().trim().max(80).default(''),
  postalCode: z.string().trim().max(16).default(''),
  city: z.string().trim().min(2, 'Informe o município').max(80),
  state: z.enum(UF_CODES, { message: 'Selecione uma UF válida' }),
  country: z.string().trim().min(2).max(60).default('Brasil'),
  latitude: z
    .union([z.number(), z.string(), z.null()])
    .optional()
    .transform((v) => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : NaN;
    })
    .refine((v) => v === null || (v >= -90 && v <= 90), 'Latitude deve estar entre -90 e 90'),
  longitude: z
    .union([z.number(), z.string(), z.null()])
    .optional()
    .transform((v) => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : NaN;
    })
    .refine((v) => v === null || (v >= -180 && v <= 180), 'Longitude deve estar entre -180 e 180'),
  builtAreaM2: z.coerce.number().min(1, 'Área construída deve ser maior que 0').max(10_000_000),
  landAreaM2: z.coerce.number().min(0, 'Área do terreno não pode ser negativa').max(100_000_000),
  heightM: z.coerce.number().min(0, 'Altura não pode ser negativa').max(1000),
  floorsCount: z.coerce.number().int().min(1, 'Mínimo 1 pavimento').max(250),
  basementsCount: z.coerce.number().int().min(0).max(20),
  occupancyGroup: z.string().trim().min(1, 'Selecione o grupo').max(4),
  occupancyDivision: z.string().trim().max(24).default(''),
  estimatedPopulation: z.coerce.number().int().min(0).max(500_000),
  constructiveFeatures: z.string().trim().max(600).default(''),
  predominantMaterials: z.string().trim().max(400).default(''),
  compartmentation: z.string().trim().max(400).default(''),
  specialRisks: z.string().trim().max(600).default(''),
  activities: z.string().trim().max(600).default(''),
  installedSystemsSummary: z.array(z.string().trim().max(60)).max(24).default([]),
  licenseNomenclature: z.string().trim().max(48).default('AVCB'),
  licenseNumber: z.string().trim().max(64).default(''),
  licenseExpiryDate: isoDateOptional,
  documentStatus: DocumentStatusSchema.default('NAO_INFORMADO'),
  reformHistory: z.array(ReformEntrySchema).max(200).default([]),
  notes: z.string().trim().max(2000).default(''),
});

const BaseEntitySchema = z.object({
  id: z.string().uuid(),
  createdAt: z.string().min(10),
  updatedAt: z.string().min(10),
  version: z.number().int().min(1),
  syncState: z.enum(['LOCAL_ONLY', 'PENDING_SYNC', 'SYNCING', 'SYNCED', 'CONFLICT']),
  deletedAt: z.string().nullable(),
  deletedBy: z.string().nullable(),
  isDemo: z.boolean().optional(),
});

export const BackupPackageSchema = z.object({
  format: z.literal('SYGMA_FIRE_COMPLIANCE_BACKUP'),
  schemaVersion: z.number().int().min(1).max(10),
  appPhase: z.string().min(1).max(40),
  exportedAt: z.string().min(10),
  exportedBy: z.object({
    userId: z.string(),
    fullName: z.string(),
    email: z.string(),
  }),
  scope: z.enum(['FULL', 'ORGANIZATION']),
  organizationId: z.string().uuid().nullable(),
  checksumSha256: z.string().regex(/^[a-f0-9]{64}$/i, 'Checksum SHA-256 inválido'),
  counts: z.object({
    organizations: z.number().int().min(0),
    users: z.number().int().min(0),
    clients: z.number().int().min(0),
    buildings: z.number().int().min(0),
    attachments: z.number().int().min(0),
    syncEvents: z.number().int().min(0),
    auditLogs: z.number().int().min(0),
  }),
  data: z.object({
    organizations: z.array(BaseEntitySchema.passthrough()),
    users: z.array(BaseEntitySchema.passthrough()),
    clients: z.array(BaseEntitySchema.passthrough()),
    buildings: z.array(BaseEntitySchema.passthrough()),
    attachments: z.array(BaseEntitySchema.passthrough()),
    syncEvents: z.array(z.object({ id: z.string().uuid(), organizationId: z.string() }).passthrough()),
    auditLogs: z.array(z.object({ id: z.string().uuid(), organizationId: z.string() }).passthrough()),
  }),
});

/** Validates CNPJ/CPF check digits when fully entered (11 or 14 digits). Empty allowed for drafts. */
export function formatBrazilianTaxId(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 14);
  if (digits.length <= 11) {
    return digits
      .replace(/^(\d{3})(\d)/, '$1.$2')
      .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/\.(\d{3})(\d)/, '.$1-$2');
  }
  return digits
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2');
}

export function extractZodError(err: unknown): string {
  if (err instanceof z.ZodError) {
    return err.issues.map((i) => i.message).join(' · ');
  }
  if (err instanceof Error) return err.message;
  return 'Erro de validação inesperado.';
}
