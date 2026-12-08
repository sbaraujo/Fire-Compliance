import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  FileDown,
  FileText,
  Paperclip,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  BRAZIL_STATES,
  DOCUMENT_STATUS_OPTIONS,
  NORMATIVE_HIERARCHY_NOTE,
  OCCUPANCY_GROUPS,
} from '../config/brazilNorms';
import { BRAND_ASSETS } from '../config/media';
import { generateUuid } from '../core/crypto';
import { generateBuildingPassportPdf, triggerSafeNativePrint } from '../core/pdfGenerator';
import {
  buildCsv,
  isSafeDownloadDataUrl,
  isSafeMediaSrc,
  MAX_ATTACHMENT_BYTES,
  triggerFileDownload,
} from '../core/sanitize';
import {
  addBuildingAttachment,
  createBuilding,
  listBuildingAttachments,
  removeBuildingAttachment,
  restoreBuilding,
  softDeleteBuilding,
  updateBuilding,
} from '../core/services';
import { hasPermission } from '../domain/permissions';
import type {
  AuditLog,
  Building,
  BuildingAttachment,
  Client,
  DocumentComplianceStatus,
  Organization,
  ReformHistoryEntry,
  SessionState,
} from '../domain/types';
import { extractZodError } from '../domain/validators';
import type { TranslationDictionary } from '../i18n/translations';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { SafeImage } from '../components/ui/SafeImage';

interface BuildingsPageProps {
  session: SessionState;
  activeOrg: Organization | null;
  clients: Client[];
  buildings: Building[];
  archivedBuildings: Building[];
  auditLogs: AuditLog[];
  onRefresh: () => Promise<void>;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
  onOpenRiskAssessment?: (buildingId: string) => void;
  t: TranslationDictionary;
}

const SYSTEM_CATALOG = [
  'Sprinklers',
  'Hidrantes',
  'Extintores',
  'Detecção e Alarme',
  'Controle de Fumaça',
  'Pressurização de Escadas',
  'Proteção Passiva',
  'Compartimentação',
  'Iluminação de Emergência',
  'Sinalização',
  'Sistemas de Gases',
  'Sistemas de Espuma',
  'Watermist',
  'Bombeamento',
] as const;

const STATUS_STYLE: Record<DocumentComplianceStatus, { label: string; cls: string }> = {
  REGULARIZADO: { label: 'Regularizado', cls: 'text-[#15803D]' },
  EM_ADEQUACAO: { label: 'Em adequação', cls: 'text-[#1677A8]' },
  VENCENDO: { label: 'Vencendo', cls: 'text-[#B45309]' },
  VENCIDO: { label: 'Vencido', cls: 'text-[#B91C1C]' },
  ISENTO_CONFIRMAR: { label: 'Dispensa (confirmar)', cls: 'text-[#687786]' },
  NAO_INFORMADO: { label: 'Em levantamento', cls: 'text-[#687786]' },
};

interface BuildingFormState {
  clientId: string;
  code: string;
  name: string;
  address: string;
  neighborhood: string;
  postalCode: string;
  city: string;
  state: string;
  country: string;
  latitude: string;
  longitude: string;
  builtAreaM2: number;
  landAreaM2: number;
  heightM: number;
  floorsCount: number;
  basementsCount: number;
  occupancyGroup: string;
  occupancyDivision: string;
  estimatedPopulation: number;
  constructiveFeatures: string;
  predominantMaterials: string;
  compartmentation: string;
  specialRisks: string;
  activities: string;
  installedSystemsSummary: string[];
  licenseNomenclature: string;
  licenseNumber: string;
  licenseExpiryDate: string;
  documentStatus: DocumentComplianceStatus;
  reformHistory: ReformHistoryEntry[];
  notes: string;
}

function defaultForm(firstClientId: string, nextSeq: number): BuildingFormState {
  return {
    clientId: firstClientId,
    code: `EDF-${String(nextSeq).padStart(3, '0')}`,
    name: '',
    address: '',
    neighborhood: '',
    postalCode: '',
    city: '',
    state: 'SP',
    country: 'Brasil',
    latitude: '',
    longitude: '',
    builtAreaM2: 500,
    landAreaM2: 1000,
    heightM: 6,
    floorsCount: 1,
    basementsCount: 0,
    occupancyGroup: 'C',
    occupancyDivision: '',
    estimatedPopulation: 50,
    constructiveFeatures: '',
    predominantMaterials: '',
    compartmentation: '',
    specialRisks: '',
    activities: '',
    installedSystemsSummary: ['Extintores', 'Sinalização', 'Iluminação de Emergência'],
    licenseNomenclature: 'AVCB (CBPMESP)',
    licenseNumber: '',
    licenseExpiryDate: '',
    documentStatus: 'NAO_INFORMADO',
    reformHistory: [],
    notes: '',
  };
}

export const BuildingsPage: React.FC<BuildingsPageProps> = ({
  session,
  activeOrg,
  clients,
  buildings,
  archivedBuildings,
  auditLogs,
  onRefresh,
  onNotify,
  onOpenRiskAssessment,
  t,
}) => {
  const canCreate = hasPermission(session.user.role, 'building:create');
  const canUpdate = hasPermission(session.user.role, 'building:update');
  const canDelete = hasPermission(session.user.role, 'building:delete');
  const canRestore = hasPermission(session.user.role, 'building:restore');
  const canUpload = hasPermission(session.user.role, 'attachment:upload');
  const canRemoveAttach = hasPermission(session.user.role, 'attachment:delete');

  const [search, setSearch] = useState('');
  const [ufFilter, setUfFilter] = useState('ALL');
  const [clientFilter, setClientFilter] = useState('ALL');
  const [viewMode, setViewMode] = useState<'active' | 'archived'>('active');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Building | null>(null);
  const [form, setForm] = useState<BuildingFormState>(() => defaultForm(clients[0]?.id ?? '', 1));
  const [newReform, setNewReform] = useState({ date: '', description: '', responsible: '', referenceDoc: '' });
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Building | null>(null);
  const [passportBuilding, setPassportBuilding] = useState<Building | null>(null);
  const [attachments, setAttachments] = useState<BuildingAttachment[]>([]);
  const [attachCategory, setAttachCategory] = useState<BuildingAttachment['category']>('PLANTA');
  const [attachDesc, setAttachDesc] = useState('');

  const clientMap = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);

  useEffect(() => {
    if (!passportBuilding) {
      setAttachments([]);
      return;
    }
    void listBuildingAttachments(session, passportBuilding.id)
      .then(setAttachments)
      .catch(() => setAttachments([]));
  }, [passportBuilding, session]);

  const sourceList = viewMode === 'active' ? buildings : archivedBuildings;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sourceList.filter((b) => {
      if (ufFilter !== 'ALL' && b.state !== ufFilter) return false;
      if (clientFilter !== 'ALL' && b.clientId !== clientFilter) return false;
      if (!q) return true;
      const clientName = clientMap.get(b.clientId)?.name.toLowerCase() ?? '';
      return (
        b.name.toLowerCase().includes(q) ||
        b.code.toLowerCase().includes(q) ||
        b.city.toLowerCase().includes(q) ||
        b.state.toLowerCase().includes(q) ||
        b.licenseNumber.toLowerCase().includes(q) ||
        clientName.includes(q)
      );
    });
  }, [sourceList, search, ufFilter, clientFilter, clientMap]);

  const openCreate = () => {
    if (clients.length === 0) {
      onNotify('info', 'Cadastre ao menos um cliente antes de incluir uma edificação.');
      return;
    }
    setEditing(null);
    setForm(defaultForm(clients[0].id, buildings.length + archivedBuildings.length + 1));
    setNewReform({ date: '', description: '', responsible: '', referenceDoc: '' });
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (b: Building) => {
    setEditing(b);
    setForm({
      clientId: b.clientId,
      code: b.code,
      name: b.name,
      address: b.address,
      neighborhood: b.neighborhood,
      postalCode: b.postalCode,
      city: b.city,
      state: b.state,
      country: b.country,
      latitude: b.latitude === null ? '' : String(b.latitude),
      longitude: b.longitude === null ? '' : String(b.longitude),
      builtAreaM2: b.builtAreaM2,
      landAreaM2: b.landAreaM2,
      heightM: b.heightM,
      floorsCount: b.floorsCount,
      basementsCount: b.basementsCount,
      occupancyGroup: b.occupancyGroup,
      occupancyDivision: b.occupancyDivision,
      estimatedPopulation: b.estimatedPopulation,
      constructiveFeatures: b.constructiveFeatures,
      predominantMaterials: b.predominantMaterials,
      compartmentation: b.compartmentation,
      specialRisks: b.specialRisks,
      activities: b.activities,
      installedSystemsSummary: [...b.installedSystemsSummary],
      licenseNomenclature: b.licenseNomenclature,
      licenseNumber: b.licenseNumber,
      licenseExpiryDate: b.licenseExpiryDate ?? '',
      documentStatus: b.documentStatus,
      reformHistory: [...b.reformHistory],
      notes: b.notes,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleStateChange = (newUf: string) => {
    const info = BRAZIL_STATES.find((s) => s.uf === newUf);
    const shortTerm = info ? `${info.typicalLicenseTerms.split('(')[0].trim()} (${info.agency})` : 'Licença Estadual';
    setForm((prev) => ({
      ...prev,
      state: newUf,
      licenseNomenclature: prev.licenseNumber ? prev.licenseNomenclature : shortTerm.slice(0, 48),
    }));
  };

  const toggleSystem = (sys: string) => {
    setForm((prev) => {
      const exists = prev.installedSystemsSummary.includes(sys);
      return {
        ...prev,
        installedSystemsSummary: exists
          ? prev.installedSystemsSummary.filter((s) => s !== sys)
          : [...prev.installedSystemsSummary, sys],
      };
    });
  };

  const addReformRow = () => {
    if (!newReform.date || newReform.description.trim().length < 3) {
      setFormError('Para registrar uma reforma, informe a data e uma descrição (mín. 3 caracteres).');
      return;
    }
    setForm((prev) => ({
      ...prev,
      reformHistory: [
        {
          id: generateUuid(),
          date: newReform.date,
          description: newReform.description.trim(),
          responsible: newReform.responsible.trim(),
          referenceDoc: newReform.referenceDoc.trim(),
        },
        ...prev.reformHistory,
      ],
    }));
    setNewReform({ date: '', description: '', responsible: '', referenceDoc: '' });
    setFormError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setBusy(true);
    try {
      const payload = {
        ...form,
        latitude: form.latitude.trim() === '' ? null : Number(form.latitude),
        longitude: form.longitude.trim() === '' ? null : Number(form.longitude),
        licenseExpiryDate: form.licenseExpiryDate.trim() === '' ? null : form.licenseExpiryDate,
      };
      if (editing) {
        const updated = await updateBuilding(session, editing.id, payload);
        if (passportBuilding?.id === updated.id) setPassportBuilding(updated);
        onNotify('success', `Edificação "${updated.name}" atualizada.`);
      } else {
        const created = await createBuilding(session, payload);
        onNotify('success', `Edificação "${created.name}" cadastrada.`);
      }
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      setFormError(extractZodError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await softDeleteBuilding(session, deleteTarget.id);
      if (passportBuilding?.id === deleteTarget.id) setPassportBuilding(null);
      onNotify('info', `Edificação "${deleteTarget.name}" arquivada.`);
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      onNotify('error', extractZodError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async (b: Building) => {
    setBusy(true);
    try {
      await restoreBuilding(session, b.id);
      onNotify('success', `Edificação "${b.name}" restaurada.`);
      await onRefresh();
    } catch (err) {
      onNotify('error', extractZodError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !passportBuilding) return;
    if (file.size > MAX_ATTACHMENT_BYTES) {
      onNotify('error', 'Arquivo excede o limite de 4 MB para armazenamento offline no navegador.');
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const dataUrl = typeof reader.result === 'string' ? reader.result : '';
        await addBuildingAttachment(session, {
          buildingId: passportBuilding.id,
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          sizeBytes: file.size,
          category: attachCategory,
          description: attachDesc,
          dataUrl,
        });
        setAttachDesc('');
        const updatedList = await listBuildingAttachments(session, passportBuilding.id);
        setAttachments(updatedList);
        await onRefresh();
        onNotify('success', `Anexo "${file.name}" salvo localmente no dispositivo.`);
      } catch (err) {
        onNotify('error', extractZodError(err));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveAttachment = async (att: BuildingAttachment) => {
    if (!passportBuilding) return;
    try {
      await removeBuildingAttachment(session, att.id);
      setAttachments((prev) => prev.filter((a) => a.id !== att.id));
      await onRefresh();
      onNotify('info', `Anexo "${att.fileName}" removido.`);
    } catch (err) {
      onNotify('error', extractZodError(err));
    }
  };

  const handleExportCsv = () => {
    const csv = buildCsv(
      ['Código', 'Edificação', 'Cliente', 'Município', 'UF', 'Área Construída (m²)', 'Altura (m)', 'Pavimentos', 'Subsolos', 'Grupo', 'Divisão', 'População Est.', 'Documento', 'Número', 'Validade', 'Situação'],
      filtered.map((b) => [
        b.code,
        b.name,
        clientMap.get(b.clientId)?.name ?? '',
        b.city,
        b.state,
        b.builtAreaM2,
        b.heightM,
        b.floorsCount,
        b.basementsCount,
        b.occupancyGroup,
        b.occupancyDivision,
        b.estimatedPopulation,
        b.licenseNomenclature,
        b.licenseNumber,
        b.licenseExpiryDate ?? '',
        STATUS_STYLE[b.documentStatus].label,
      ])
    );
    triggerFileDownload(csv, `sygma_edificacoes_${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv;charset=utf-8');
    onNotify('success', `${filtered.length} edificação(ões) exportada(s) em CSV.`);
  };

  const handleExportPassportJson = (b: Building) => {
    const payload = {
      document: 'SYGMA_BUILDING_DIGITAL_PASSPORT',
      exportedAt: new Date().toISOString(),
      organization: activeOrg ? { code: activeOrg.code, tradeName: activeOrg.tradeName, state: activeOrg.state } : null,
      client: clientMap.get(b.clientId) ?? null,
      building: b,
      attachmentsMeta: attachments.map(({ dataUrl: _omit, ...meta }) => meta),
      history: auditLogs.filter((l) => l.entityId === b.id),
    };
    triggerFileDownload(
      JSON.stringify(payload, null, 2),
      `passaporte_${b.code.toLowerCase()}_${new Date().toISOString().slice(0, 10)}.json`,
      'application/json'
    );
    onNotify('success', `Passaporte JSON da edificação ${b.code} exportado.`);
  };

  const selectedStateInfo = BRAZIL_STATES.find((s) => s.uf === form.state);

  // If Digital Passport is open, render a crisp full-width printable view (works directly with Ctrl+P / window.print())
  if (passportBuilding) {
    const pClient = clientMap.get(passportBuilding.clientId);
    const pState = BRAZIL_STATES.find((s) => s.uf === passportBuilding.state);
    const pLogs = auditLogs.filter((l) => l.entityId === passportBuilding.id);
    const pStatus = STATUS_STYLE[passportBuilding.documentStatus];

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 no-print">
          <button
            type="button"
            onClick={() => setPassportBuilding(null)}
            className="text-xs font-medium text-[#1677A8] hover:underline"
          >
            ← Voltar para lista de edificações
          </button>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenRiskAssessment && (
              <button
                type="button"
                onClick={() => onOpenRiskAssessment(passportBuilding.id)}
                className="flex items-center gap-1.5 rounded-md border border-[#1677A8]/40 bg-[#F0F9FF] px-3 py-1.5 text-xs font-semibold text-[#102B46] hover:bg-[#E0F2FE]"
              >
                <ShieldAlert className="w-3.5 h-3.5 text-[#1677A8]" />
                <span>Avaliar Risco &amp; PDF</span>
              </button>
            )}
            {canUpdate && (
              <button
                type="button"
                onClick={() => openEdit(passportBuilding)}
                className="flex items-center gap-1.5 rounded-md border border-[#DCE3EB] bg-white px-3 py-1.5 text-xs font-medium text-[#0A2540] hover:bg-[#F3F6F9]"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Editar</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => handleExportPassportJson(passportBuilding)}
              className="flex items-center gap-1.5 rounded-md border border-[#DCE3EB] bg-white px-3 py-1.5 text-xs font-medium text-[#0A2540] hover:bg-[#F3F6F9]"
            >
              <Download className="w-3.5 h-3.5" />
              <span>JSON</span>
            </button>
            <button
              type="button"
              onClick={() => triggerSafeNativePrint(onNotify)}
              className="flex items-center gap-1.5 rounded-md border border-[#DCE3EB] bg-white px-3 py-1.5 text-xs font-medium text-[#0A2540] hover:bg-[#F3F6F9]"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimir</span>
            </button>
            <button
              type="button"
              disabled={pdfBusy}
              onClick={async () => {
                setPdfBusy(true);
                try {
                  const fileName = await generateBuildingPassportPdf({
                    organization: activeOrg,
                    building: passportBuilding,
                    client: pClient ?? null,
                    attachments,
                    history: pLogs,
                    statusLabel: pStatus.label,
                  });
                  onNotify('success', `Passaporte PDF baixado: ${fileName}`);
                } catch (err) {
                  onNotify('error', err instanceof Error ? err.message : 'Erro ao gerar PDF do passaporte.');
                } finally {
                  setPdfBusy(false);
                }
              }}
              className="flex items-center gap-1.5 rounded-md bg-[#1677A8] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#102B46] disabled:opacity-50"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>{pdfBusy ? 'Gerando PDF...' : 'Baixar PDF'}</span>
            </button>
          </div>
        </div>

        <article className="print-container print-force-light rounded-lg border border-[#DCE3EB] bg-white p-6 sm:p-8 space-y-6">
          {/* Official Report Header (Prompt §23) */}
          <header className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-[#102B46]">
            <div className="flex items-center gap-3">
              <div className="bg-[#102B46] p-2 rounded">
                <SafeImage
                  src={BRAND_ASSETS.logo}
                  alt="SYGMA SMS"
                  className="h-7 w-auto object-contain"
                />
              </div>
              <div>
                <p className="text-[11px] font-medium text-[#687786]">
                  Passaporte Digital da Edificação · {activeOrg?.tradeName}
                </p>
                <h2 className="text-xl font-bold text-[#0A2540]">
                  {passportBuilding.code} — {passportBuilding.name}
                </h2>
                {passportBuilding.isDemo && (
                  <p className="text-xs font-medium text-[#B45309] mt-0.5">
                    Registro fictício de demonstração [DEMO] — não utilizar como documento real.
                  </p>
                )}
              </div>
            </div>
            <div className="text-left sm:text-right text-xs font-mono text-[#475569] space-y-0.5 tabular-nums">
              <p>Doc.: PAS-{passportBuilding.code}</p>
              <p>Revisão: v{passportBuilding.version}</p>
              <p>Emissão: {new Date().toLocaleDateString('pt-BR')}</p>
              <p className={`font-sans font-semibold ${pStatus.cls}`}>{pStatus.label}</p>
            </div>
          </header>

          {/* Identification & Jurisdiction */}
          <section className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs print-avoid-break">
            <div>
              <p className="text-[#687786]">Cliente</p>
              <p className="font-semibold text-[#0A2540] mt-0.5">{pClient?.name ?? '—'}</p>
              <p className="font-mono text-[#687786]">{pClient?.taxId || ''}</p>
            </div>
            <div>
              <p className="text-[#687786]">Localização</p>
              <p className="font-medium text-[#0A2540] mt-0.5">
                {passportBuilding.address}
                {passportBuilding.neighborhood ? `, ${passportBuilding.neighborhood}` : ''}
              </p>
              <p className="text-[#475569]">
                {passportBuilding.city}/{passportBuilding.state} · {passportBuilding.country}
              </p>
            </div>
            <div>
              <p className="text-[#687786]">Jurisdição Estadual</p>
              <p className="font-semibold text-[#0A2540] mt-0.5">
                {pState ? `${pState.agency} (${pState.uf})` : passportBuilding.state}
              </p>
              <p className="text-[#475569]">Prefixo: {pState?.normPrefix ?? '—'}</p>
            </div>
            <div>
              <p className="text-[#687786]">Documento / Licença</p>
              <p className="font-semibold text-[#0A2540] mt-0.5">
                {passportBuilding.licenseNomenclature || 'Não informado'}
              </p>
              <p className="font-mono text-[#475569]">
                Nº {passportBuilding.licenseNumber || '—'} · Val.:{' '}
                {passportBuilding.licenseExpiryDate || '—'}
              </p>
            </div>
          </section>

          {/* Geometric & Occupancy Metrics */}
          <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 border border-[#DCE3EB] rounded-md divide-y sm:divide-y-0 sm:divide-x divide-[#DCE3EB] print-avoid-break">
            {[
              { k: 'Área construída', v: `${passportBuilding.builtAreaM2.toLocaleString('pt-BR')} m²` },
              { k: 'Área do terreno', v: `${passportBuilding.landAreaM2.toLocaleString('pt-BR')} m²` },
              { k: 'Altura', v: `${passportBuilding.heightM.toLocaleString('pt-BR')} m` },
              { k: 'Pavimentos', v: `${passportBuilding.floorsCount}` },
              { k: 'Subsolos', v: `${passportBuilding.basementsCount}` },
              { k: 'População est.', v: `${passportBuilding.estimatedPopulation.toLocaleString('pt-BR')}` },
            ].map((m) => (
              <div key={m.k} className="p-3">
                <p className="text-[11px] text-[#687786]">{m.k}</p>
                <p className="text-sm font-bold font-mono tabular-nums text-[#0A2540] mt-0.5">
                  {m.v}
                </p>
              </div>
            ))}
          </section>

          {/* Technical features */}
          <section className="grid sm:grid-cols-2 gap-5 text-xs pt-2 print-avoid-break">
            <div>
              <h3 className="font-semibold text-[#0A2540] pb-1 border-b border-[#DCE3EB]">
                Ocupação &amp; Atividades
              </h3>
              <p className="mt-2 text-[#0A2540] font-medium">
                {OCCUPANCY_GROUPS.find((g) => g.code === passportBuilding.occupancyGroup)?.label ??
                  `Grupo ${passportBuilding.occupancyGroup}`}
                {passportBuilding.occupancyDivision ? ` · Divisão ${passportBuilding.occupancyDivision}` : ''}
              </p>
              <p className="mt-1.5 text-[#475569] leading-relaxed">
                {passportBuilding.activities || 'Atividades não detalhadas.'}
              </p>
              {passportBuilding.latitude !== null && passportBuilding.longitude !== null && (
                <p className="mt-2 font-mono text-[11px] text-[#687786]">
                  Coordenadas: {passportBuilding.latitude}, {passportBuilding.longitude}
                </p>
              )}
            </div>

            <div>
              <h3 className="font-semibold text-[#0A2540] pb-1 border-b border-[#DCE3EB]">
                Características Construtivas &amp; Materiais
              </h3>
              <p className="mt-2 text-[#475569] leading-relaxed">
                {passportBuilding.constructiveFeatures || 'Não informado.'}
              </p>
              {passportBuilding.predominantMaterials && (
                <p className="mt-1.5 text-[#475569]">
                  <strong className="text-[#0A2540]">Materiais predominantes:</strong>{' '}
                  {passportBuilding.predominantMaterials}
                </p>
              )}
            </div>

            <div>
              <h3 className="font-semibold text-[#0A2540] pb-1 border-b border-[#DCE3EB]">
                Compartimentação
              </h3>
              <p className="mt-2 text-[#475569] leading-relaxed">
                {passportBuilding.compartmentation || 'Não informada — verificar em vistoria.'}
              </p>
            </div>

            <div>
              <h3 className="font-semibold text-[#0A2540] pb-1 border-b border-[#DCE3EB]">
                Riscos Especiais
              </h3>
              <p className="mt-2 text-[#475569] leading-relaxed">
                {passportBuilding.specialRisks || 'Nenhum risco especial declarado.'}
              </p>
            </div>
          </section>

          {/* Installed systems summary (plain text list, no pills) */}
          <section className="pt-2 print-avoid-break">
            <h3 className="text-xs font-semibold text-[#0A2540] pb-1 border-b border-[#DCE3EB]">
              Sistemas de Proteção Declarados
            </h3>
            <p className="mt-2 text-xs text-[#0A2540] leading-relaxed">
              {passportBuilding.installedSystemsSummary.length > 0
                ? passportBuilding.installedSystemsSummary.join(' · ')
                : 'Nenhum sistema informado.'}
            </p>
          </section>

          {/* Reform History */}
          <section className="pt-2 print-avoid-break">
            <h3 className="text-xs font-semibold text-[#0A2540] pb-1 border-b border-[#DCE3EB]">
              Histórico de Reformas ({passportBuilding.reformHistory.length})
            </h3>
            {passportBuilding.reformHistory.length === 0 ? (
              <p className="mt-2 text-xs text-[#687786]">Nenhuma reforma registrada.</p>
            ) : (
              <table className="mt-2 w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#DCE3EB] text-[#687786]">
                    <th className="py-1.5 pr-3">Data</th>
                    <th className="py-1.5 pr-3">Descrição</th>
                    <th className="py-1.5 pr-3">Responsável</th>
                    <th className="py-1.5">Doc. ref.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {passportBuilding.reformHistory.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 pr-3 font-mono whitespace-nowrap">{r.date}</td>
                      <td className="py-2 pr-3 text-[#0A2540]">{r.description}</td>
                      <td className="py-2 pr-3 text-[#475569]">{r.responsible || '—'}</td>
                      <td className="py-2 font-mono text-[#687786]">{r.referenceDoc || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {/* Offline Attachments stored in IndexedDB */}
          <section className="pt-2">
            <h3 className="text-xs font-semibold text-[#0A2540] pb-1 border-b border-[#DCE3EB]">
              Plantas, Fotos &amp; Documentos Anexados Localmente ({attachments.length})
            </h3>

            {canUpload && (
              <div className="mt-3 flex flex-wrap items-center gap-2.5 p-3 rounded-md bg-[#F3F6F9] border border-[#DCE3EB] no-print">
                <select
                  aria-label="Categoria do anexo"
                  value={attachCategory}
                  onChange={(e) =>
                    setAttachCategory(e.target.value as BuildingAttachment['category'])
                  }
                  className="rounded-md border border-[#DCE3EB] bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="PLANTA">Planta</option>
                  <option value="FOTO">Fotografia</option>
                  <option value="MEMORIAL">Memorial</option>
                  <option value="RELATORIO">Relatório</option>
                  <option value="LICENCA">Licença / AVCB</option>
                  <option value="OUTRO">Outro</option>
                </select>
                <input
                  type="text"
                  value={attachDesc}
                  onChange={(e) => setAttachDesc(e.target.value)}
                  placeholder="Descrição breve (opcional)"
                  className="flex-1 min-w-[160px] rounded-md border border-[#DCE3EB] bg-white px-2.5 py-1.5 text-xs"
                />
                <label className="inline-flex items-center gap-1.5 rounded-md bg-[#102B46] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0A2540] cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Anexar arquivo (até 4 MB)</span>
                  <input
                    type="file"
                    accept=".png,.jpg,.jpeg,.webp,.pdf,.docx,.xlsx,.txt,.dxf"
                    onChange={(e) => void handleFileUpload(e)}
                    className="sr-only"
                  />
                </label>
              </div>
            )}

            {attachments.length === 0 ? (
              <p className="mt-2 text-xs text-[#687786]">
                Nenhum arquivo anexado. Formatos aceitos: PNG, JPG, WEBP, PDF, DOCX, XLSX, TXT e DXF.
              </p>
            ) : (
              <div className="mt-3 divide-y divide-[#F1F5F9]">
                {attachments.map((att) => {
                  const isImg = att.mimeType.startsWith('image/') && isSafeMediaSrc(att.dataUrl);
                  return (
                    <div key={att.id} className="py-2.5 flex items-center justify-between gap-4 text-xs">
                      <div className="flex items-center gap-3 min-w-0">
                        {isImg ? (
                          <img
                            src={att.dataUrl}
                            alt={att.fileName}
                            className="w-12 h-12 rounded object-cover border border-[#DCE3EB] shrink-0"
                          />
                        ) : (
                          <FileText className="w-5 h-5 text-[#1677A8] shrink-0" />
                        )}
                        <div className="min-w-0">
                          <p className="font-medium text-[#0A2540] truncate">{att.fileName}</p>
                          <p className="text-[#687786]">
                            {att.category} · {(att.sizeBytes / 1024).toFixed(1)} KB ·{' '}
                            {att.uploadedBy}
                            {att.description ? ` · ${att.description}` : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0 no-print">
                        {isSafeDownloadDataUrl(att.dataUrl) && (
                          <a
                            href={att.dataUrl}
                            download={att.fileName}
                            className="px-2 py-1 text-[#1677A8] hover:underline font-medium"
                          >
                            Baixar
                          </a>
                        )}
                        {canRemoveAttach && (
                          <button
                            type="button"
                            onClick={() => void handleRemoveAttachment(att)}
                            aria-label={`Remover ${att.fileName}`}
                            className="p-1 text-[#687786] hover:text-[#B91C1C]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Modification Timeline */}
          <section className="pt-2 print-avoid-break">
            <h3 className="text-xs font-semibold text-[#0A2540] pb-1 border-b border-[#DCE3EB]">
              Linha Temporal de Alterações ({pLogs.length})
            </h3>
            {pLogs.length === 0 ? (
              <p className="mt-2 text-xs text-[#687786]">
                Criado em {new Date(passportBuilding.createdAt).toLocaleString('pt-BR')}.
              </p>
            ) : (
              <ul className="mt-2 space-y-1.5 text-xs">
                {pLogs.slice(0, 12).map((l) => (
                  <li key={l.id} className="flex items-start justify-between gap-4 text-[#475569]">
                    <span>
                      <strong className="text-[#0A2540]">{l.action}</strong> — {l.summary} (
                      {l.actorName})
                    </span>
                    <span className="font-mono text-[11px] text-[#687786] shrink-0">
                      {new Date(l.timestamp).toLocaleString('pt-BR')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <footer className="pt-4 border-t border-[#DCE3EB] text-[10.5px] text-[#687786] space-y-1">
            <p>{NORMATIVE_HIERARCHY_NOTE}</p>
            <p className="font-mono">
              SYGMA FIRE COMPLIANCE AI · Direção técnica: Prof. Sérgio Araújo · UUID:{' '}
              {passportBuilding.id} · Responsável pela emissão: {session.user.fullName}
              {session.user.professionalReg ? ` (${session.user.professionalReg})` : ''}
            </p>
          </footer>
        </article>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0A2540] tracking-tight">
            {t.pages.buildingsTitle}
          </h1>
          <p className="mt-1 text-sm text-[#687786]">{t.pages.buildingsSubtitle}</p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="flex items-center gap-1.5 rounded-md border border-[#DCE3EB] bg-white px-3 py-2 text-xs font-medium text-[#0A2540] hover:bg-[#F3F6F9] disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
          {canCreate && (
            <button
              type="button"
              onClick={openCreate}
              className="flex items-center gap-1.5 rounded-md bg-[#1677A8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#102B46] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nova edificação</span>
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[#DCE3EB] bg-white px-4 py-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-[#687786] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome, código, cliente, município ou licença..."
            className="w-full rounded-md border border-[#DCE3EB] pl-8 pr-3 py-1.5 text-xs text-[#0A2540]"
          />
        </div>

        <select
          aria-label="Filtrar por cliente"
          value={clientFilter}
          onChange={(e) => setClientFilter(e.target.value)}
          className="rounded-md border border-[#DCE3EB] bg-white px-2.5 py-1.5 text-xs"
        >
          <option value="ALL">Todos os clientes</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.code} · {c.tradeName}
            </option>
          ))}
        </select>

        <select
          aria-label="Filtrar por UF"
          value={ufFilter}
          onChange={(e) => setUfFilter(e.target.value)}
          className="rounded-md border border-[#DCE3EB] bg-white px-2.5 py-1.5 text-xs"
        >
          <option value="ALL">Todas as UFs</option>
          {BRAZIL_STATES.map((s) => (
            <option key={s.uf} value={s.uf}>
              {s.uf} — {s.name}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-1 p-0.5 bg-[#F3F6F9] rounded-md border border-[#DCE3EB]">
          <button
            type="button"
            onClick={() => setViewMode('active')}
            className={`px-2.5 py-1 text-xs font-medium rounded ${
              viewMode === 'active' ? 'bg-white text-[#0A2540] shadow-xs' : 'text-[#687786]'
            }`}
          >
            Ativas ({buildings.length})
          </button>
          <button
            type="button"
            onClick={() => setViewMode('archived')}
            className={`px-2.5 py-1 text-xs font-medium rounded ${
              viewMode === 'archived' ? 'bg-white text-[#0A2540] shadow-xs' : 'text-[#687786]'
            }`}
          >
            Arquivadas ({archivedBuildings.length})
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="rounded-lg border border-[#DCE3EB] bg-white overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm text-[#687786]">
              {viewMode === 'archived'
                ? 'Nenhuma edificação arquivada.'
                : 'Nenhuma edificação encontrada para os filtros aplicados.'}
            </p>
            {viewMode === 'active' && canCreate && buildings.length === 0 && (
              <button
                type="button"
                onClick={openCreate}
                className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-[#1677A8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#102B46]"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Cadastrar primeira edificação</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#DCE3EB] bg-[#F3F6F9]/70 text-xs font-semibold text-[#475569]">
                  <th className="px-4 py-3">Código</th>
                  <th className="px-4 py-3">Edificação / Cliente</th>
                  <th className="px-4 py-3">Local</th>
                  <th className="px-4 py-3">Ocupação</th>
                  <th className="px-4 py-3 text-right">Área (m²)</th>
                  <th className="px-4 py-3 text-right">Alt. / Pav.</th>
                  <th className="px-4 py-3">Situação</th>
                  <th className="px-4 py-3 text-right">{t.common.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9] text-sm">
                {filtered.map((b) => {
                  const st = STATUS_STYLE[b.documentStatus];
                  const cli = clientMap.get(b.clientId);
                  return (
                    <tr key={b.id} className="hover:bg-[#F3F6F9]/60 transition-colors">
                      <td className="px-4 py-3 font-mono text-xs text-[#475569] whitespace-nowrap">
                        {b.code}
                      </td>
                      <td className="px-4 py-3 min-w-[230px]">
                        <button
                          type="button"
                          onClick={() => setPassportBuilding(b)}
                          className="text-left font-semibold text-[#0A2540] hover:text-[#1677A8] transition-colors"
                        >
                          {b.name}
                        </button>
                        <p className="text-xs text-[#687786] truncate">
                          {cli?.tradeName ?? 'Cliente'}
                          {b.isDemo && ' · Fictício [DEMO]'}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-xs text-[#475569] whitespace-nowrap">
                        {b.city}/{b.state}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#0A2540] whitespace-nowrap">
                        Grupo {b.occupancyGroup}
                        {b.occupancyDivision && (
                          <span className="block text-[11px] text-[#687786] truncate max-w-[140px]">
                            {b.occupancyDivision}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-[#0A2540] whitespace-nowrap">
                        {b.builtAreaM2.toLocaleString('pt-BR')}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-[#475569] whitespace-nowrap">
                        {b.heightM.toLocaleString('pt-BR')} m · {b.floorsCount}p
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap">
                        <span className={`font-semibold ${st.cls}`}>{st.label}</span>
                        {b.licenseExpiryDate && (
                          <span className="block font-mono text-[11px] text-[#687786]">
                            {b.licenseExpiryDate}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setPassportBuilding(b)}
                            title="Abrir Passaporte Digital & Anexos"
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#1677A8] hover:bg-[#E0F2FE]/60 rounded"
                          >
                            <Paperclip className="w-3.5 h-3.5" />
                            <span>Passaporte</span>
                          </button>
                          {viewMode === 'active' ? (
                            <>
                              {canUpdate && (
                                <button
                                  type="button"
                                  onClick={() => openEdit(b)}
                                  aria-label={`Editar ${b.name}`}
                                  className="p-1.5 text-[#475569] hover:text-[#0A2540] hover:bg-[#F3F6F9] rounded"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(b)}
                                  aria-label={`Arquivar ${b.name}`}
                                  className="p-1.5 text-[#687786] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </>
                          ) : (
                            canRestore && (
                              <button
                                type="button"
                                onClick={() => void handleRestore(b)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#15803D] hover:bg-[#F0FDF4] rounded"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>Restaurar</span>
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A2540]/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editing ? 'Editar edificação' : 'Nova edificação'}
        >
          <div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-lg border border-[#DCE3EB] bg-white shadow-2xl">
            <div className="sticky top-0 z-10 bg-white px-6 py-4 border-b border-[#DCE3EB] flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#0A2540]">
                {editing ? `Editar edificação · ${editing.code}` : 'Cadastrar nova edificação'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Fechar"
                className="p-1 text-[#687786] hover:text-[#0A2540]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-6">
              {formError && (
                <div className="rounded-md border border-[#B91C1C]/30 bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
                  {formError}
                </div>
              )}

              {/* 1. Identification */}
              <fieldset className="space-y-3">
                <legend className="text-xs font-semibold text-[#102B46] pb-1 border-b border-[#DCE3EB] w-full">
                  1. Identificação &amp; Localização
                </legend>
                <div className="grid sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">
                      Código *
                    </label>
                    <input
                      type="text"
                      required
                      value={form.code}
                      onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                      className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm font-mono"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">
                      Nome da edificação *
                    </label>
                    <input
                      type="text"
                      required
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">
                      Cliente vinculado *
                    </label>
                    <select
                      required
                      value={form.clientId}
                      onChange={(e) => setForm({ ...form, clientId: e.target.value })}
                      className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm bg-white"
                    >
                      {clients.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.code} · {c.tradeName || c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">
                      Endereço *
                    </label>
                    <input
                      type="text"
                      required
                      value={form.address}
                      onChange={(e) => setForm({ ...form, address: e.target.value })}
                      className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div className="grid sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">Bairro</label>
                    <input
                      type="text"
                      value={form.neighborhood}
                      onChange={(e) => setForm({ ...form, neighborhood: e.target.value })}
                      className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">
                      Município *
                    </label>
                    <input
                      type="text"
                      required
                      value={form.city}
                      onChange={(e) => setForm({ ...form, city: e.target.value })}
                      className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">UF *</label>
                    <select
                      value={form.state}
                      onChange={(e) => handleStateChange(e.target.value)}
                      className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm bg-white"
                    >
                      {BRAZIL_STATES.map((s) => (
                        <option key={s.uf} value={s.uf}>
                          {s.uf} — {s.name} ({s.agency})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">CEP</label>
                    <input
                      type="text"
                      value={form.postalCode}
                      onChange={(e) => setForm({ ...form, postalCode: e.target.value })}
                      placeholder="00000-000"
                      className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm font-mono"
                    />
                  </div>
                </div>

                <div className="grid sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">País</label>
                    <input
                      type="text"
                      value={form.country}
                      onChange={(e) => setForm({ ...form, country: e.target.value })}
                      className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">
                      Latitude (opcional)
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={form.latitude}
                      onChange={(e) => setForm({ ...form, latitude: e.target.value })}
                      placeholder="-23.5505"
                      className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">
                      Longitude (opcional)
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={form.longitude}
                      onChange={(e) => setForm({ ...form, longitude: e.target.value })}
                      placeholder="-46.6333"
                      className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm font-mono"
                    />
                  </div>
                </div>
              </fieldset>

              {/* 2. Dimensions & Occupancy */}
              <fieldset className="space-y-3">
                <legend className="text-xs font-semibold text-[#102B46] pb-1 border-b border-[#DCE3EB] w-full">
                  2. Parâmetros Geométricos &amp; Ocupação
                </legend>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">
                      Área const. (m²) *
                    </label>
                    <input
                      type="number"
                      min={1}
                      step="0.01"
                      required
                      value={form.builtAreaM2}
                      onChange={(e) => setForm({ ...form, builtAreaM2: Number(e.target.value) })}
                      className="w-full rounded-md border border-[#DCE3EB] px-2.5 py-2 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">
                      Terreno (m²)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={form.landAreaM2}
                      onChange={(e) => setForm({ ...form, landAreaM2: Number(e.target.value) })}
                      className="w-full rounded-md border border-[#DCE3EB] px-2.5 py-2 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">
                      Altura (m)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.1"
                      value={form.heightM}
                      onChange={(e) => setForm({ ...form, heightM: Number(e.target.value) })}
                      className="w-full rounded-md border border-[#DCE3EB] px-2.5 py-2 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">
                      Pavimentos *
                    </label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={form.floorsCount}
                      onChange={(e) => setForm({ ...form, floorsCount: Number(e.target.value) })}
                      className="w-full rounded-md border border-[#DCE3EB] px-2.5 py-2 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">
                      Subsolos
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={form.basementsCount}
                      onChange={(e) => setForm({ ...form, basementsCount: Number(e.target.value) })}
                      className="w-full rounded-md border border-[#DCE3EB] px-2.5 py-2 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">
                      População est.
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={form.estimatedPopulation}
                      onChange={(e) =>
                        setForm({ ...form, estimatedPopulation: Number(e.target.value) })
                      }
                      className="w-full rounded-md border border-[#DCE3EB] px-2.5 py-2 text-sm font-mono"
                    />
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">
                      Grupo de ocupação *
                    </label>
                    <select
                      value={form.occupancyGroup}
                      onChange={(e) => setForm({ ...form, occupancyGroup: e.target.value })}
                      className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm bg-white"
                    >
                      {OCCUPANCY_GROUPS.map((g) => (
                        <option key={g.code} value={g.code}>
                          {g.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">
                      Divisão de ocupação (confirmar na UF)
                    </label>
                    <input
                      type="text"
                      value={form.occupancyDivision}
                      onChange={(e) => setForm({ ...form, occupancyDivision: e.target.value })}
                      placeholder="Ex.: C-2, I-2, H-3"
                      className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm"
                    />
                  </div>
                </div>
              </fieldset>

              {/* 3. State Licensing */}
              <fieldset className="space-y-3">
                <legend className="text-xs font-semibold text-[#102B46] pb-1 border-b border-[#DCE3EB] w-full">
                  3. Regularização Estadual ({selectedStateInfo?.agency ?? form.state})
                </legend>
                {selectedStateInfo && (
                  <p className="text-[11px] text-[#687786]">
                    Referência para {selectedStateInfo.name}:{' '}
                    <strong>{selectedStateInfo.typicalLicenseTerms}</strong> · Normas:{' '}
                    {selectedStateInfo.normPrefix}. Sempre confirmar nomenclatura vigente no órgão
                    estadual.
                  </p>
                )}
                <div className="grid sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">
                      Tipo / Nomenclatura
                    </label>
                    <input
                      type="text"
                      value={form.licenseNomenclature}
                      onChange={(e) => setForm({ ...form, licenseNomenclature: e.target.value })}
                      className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">
                      Nº do documento
                    </label>
                    <input
                      type="text"
                      value={form.licenseNumber}
                      onChange={(e) => setForm({ ...form, licenseNumber: e.target.value })}
                      className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">
                      Validade
                    </label>
                    <input
                      type="date"
                      value={form.licenseExpiryDate}
                      onChange={(e) => setForm({ ...form, licenseExpiryDate: e.target.value })}
                      className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">
                      Situação documental
                    </label>
                    <select
                      value={form.documentStatus}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          documentStatus: e.target.value as DocumentComplianceStatus,
                        })
                      }
                      className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm bg-white"
                    >
                      {DOCUMENT_STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </fieldset>

              {/* 4. Constructive Features & Systems */}
              <fieldset className="space-y-3">
                <legend className="text-xs font-semibold text-[#102B46] pb-1 border-b border-[#DCE3EB] w-full">
                  4. Características Construtivas, Riscos &amp; Sistemas Instalados
                </legend>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">
                      Características construtivas
                    </label>
                    <textarea
                      rows={2}
                      value={form.constructiveFeatures}
                      onChange={(e) => setForm({ ...form, constructiveFeatures: e.target.value })}
                      className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">
                      Materiais predominantes
                    </label>
                    <textarea
                      rows={2}
                      value={form.predominantMaterials}
                      onChange={(e) => setForm({ ...form, predominantMaterials: e.target.value })}
                      className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">
                      Compartimentação
                    </label>
                    <textarea
                      rows={2}
                      value={form.compartmentation}
                      onChange={(e) => setForm({ ...form, compartmentation: e.target.value })}
                      className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">
                      Riscos especiais
                    </label>
                    <textarea
                      rows={2}
                      value={form.specialRisks}
                      onChange={(e) => setForm({ ...form, specialRisks: e.target.value })}
                      className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">
                    Atividades desenvolvidas
                  </label>
                  <input
                    type="text"
                    value={form.activities}
                    onChange={(e) => setForm({ ...form, activities: e.target.value })}
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <p className="text-xs font-medium text-[#0A2540] mb-2">
                    Sistemas existentes (inventário preliminar):
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                    {SYSTEM_CATALOG.map((sys) => (
                      <label
                        key={sys}
                        className="flex items-center gap-2 text-xs text-[#475569] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={form.installedSystemsSummary.includes(sys)}
                          onChange={() => toggleSystem(sys)}
                        />
                        <span>{sys}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </fieldset>

              {/* 5. Reform History */}
              <fieldset className="space-y-3">
                <legend className="text-xs font-semibold text-[#102B46] pb-1 border-b border-[#DCE3EB] w-full">
                  5. Histórico de Reformas ({form.reformHistory.length})
                </legend>
                <div className="grid sm:grid-cols-12 gap-2 items-end">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-[#687786] mb-1">Data</label>
                    <input
                      type="date"
                      value={newReform.date}
                      onChange={(e) => setNewReform({ ...newReform, date: e.target.value })}
                      className="w-full rounded-md border border-[#DCE3EB] px-2 py-1.5 text-xs font-mono"
                    />
                  </div>
                  <div className="sm:col-span-5">
                    <label className="block text-[11px] text-[#687786] mb-1">Descrição</label>
                    <input
                      type="text"
                      value={newReform.description}
                      onChange={(e) => setNewReform({ ...newReform, description: e.target.value })}
                      placeholder="Ex.: Ampliação de mezanino..."
                      className="w-full rounded-md border border-[#DCE3EB] px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-[#687786] mb-1">Responsável</label>
                    <input
                      type="text"
                      value={newReform.responsible}
                      onChange={(e) => setNewReform({ ...newReform, responsible: e.target.value })}
                      className="w-full rounded-md border border-[#DCE3EB] px-2 py-1.5 text-xs"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-[#687786] mb-1">Doc. ref.</label>
                    <input
                      type="text"
                      value={newReform.referenceDoc}
                      onChange={(e) => setNewReform({ ...newReform, referenceDoc: e.target.value })}
                      className="w-full rounded-md border border-[#DCE3EB] px-2 py-1.5 text-xs font-mono"
                    />
                  </div>
                  <div className="sm:col-span-1">
                    <button
                      type="button"
                      onClick={addReformRow}
                      className="w-full rounded-md border border-[#1677A8] text-[#1677A8] hover:bg-[#1677A8] hover:text-white py-1.5 text-xs font-medium"
                    >
                      + Add
                    </button>
                  </div>
                </div>
                {form.reformHistory.length > 0 && (
                  <ul className="divide-y divide-[#F1F5F9] text-xs">
                    {form.reformHistory.map((r) => (
                      <li key={r.id} className="py-1.5 flex items-center justify-between gap-2">
                        <span>
                          <strong className="font-mono">{r.date}</strong> · {r.description}
                          {r.responsible ? ` (${r.responsible})` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              reformHistory: prev.reformHistory.filter((x) => x.id !== r.id),
                            }))
                          }
                          className="text-[#B91C1C] hover:underline shrink-0"
                        >
                          Remover
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </fieldset>

              <div>
                <label className="block text-xs font-medium text-[#0A2540] mb-1">
                  Observações técnicas
                </label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm"
                />
              </div>

              <div className="pt-4 border-t border-[#DCE3EB] flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-[#0A2540] border border-[#DCE3EB] rounded-md hover:bg-[#F3F6F9]"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-sm font-semibold text-white bg-[#1677A8] rounded-md hover:bg-[#102B46] disabled:opacity-50"
                >
                  {busy ? 'Salvando...' : t.common.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        danger
        busy={busy}
        title="Arquivar edificação?"
        message={`A edificação "${deleteTarget?.name ?? ''}" será arquivada logicamente (restaurável pelo administrador).`}
        confirmLabel="Arquivar"
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
