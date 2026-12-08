import React, { useMemo, useState } from 'react';
import { Download, Eye, Pencil, Plus, RotateCcw, Search, Trash2, X } from 'lucide-react';
import { BRAZIL_STATES } from '../config/brazilNorms';
import { buildCsv, triggerFileDownload } from '../core/sanitize';
import {
  createClient,
  restoreClient,
  softDeleteClient,
  updateClient,
} from '../core/services';
import { hasPermission } from '../domain/permissions';
import type { Building, Client, ClientType, SessionState } from '../domain/types';
import { extractZodError, formatBrazilianTaxId } from '../domain/validators';
import type { TranslationDictionary } from '../i18n/translations';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';

interface ClientsPageProps {
  session: SessionState;
  clients: Client[];
  archivedClients: Client[];
  buildings: Building[];
  onRefresh: () => Promise<void>;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
  t: TranslationDictionary;
}

const SEGMENTS = [
  'Indústria',
  'Hospitalar / Saúde',
  'Hotelaria',
  'Logística e Armazenagem',
  'Comercial / Varejo',
  'Condomínio Residencial',
  'Condomínio Empresarial',
  'Educacional',
  'Shopping Center',
  'Institucional / Público',
  'Reunião de Público',
  'Outro',
];

const EMPTY_FORM = {
  code: '',
  type: 'PJ' as ClientType,
  name: '',
  tradeName: '',
  taxId: '',
  segment: 'Indústria',
  primaryContact: '',
  email: '',
  phone: '',
  address: '',
  city: '',
  state: 'SP',
  country: 'Brasil',
  notes: '',
};

export const ClientsPage: React.FC<ClientsPageProps> = ({
  session,
  clients,
  archivedClients,
  buildings,
  onRefresh,
  onNotify,
  t,
}) => {
  const canCreate = hasPermission(session.user.role, 'client:create');
  const canUpdate = hasPermission(session.user.role, 'client:update');
  const canDelete = hasPermission(session.user.role, 'client:delete');
  const canRestore = hasPermission(session.user.role, 'client:restore');

  const [search, setSearch] = useState('');
  const [ufFilter, setUfFilter] = useState('ALL');
  const [viewMode, setViewMode] = useState<'active' | 'archived'>('active');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Client | null>(null);
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Client | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const buildingCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of buildings) {
      map.set(b.clientId, (map.get(b.clientId) ?? 0) + 1);
    }
    return map;
  }, [buildings]);

  const sourceList = viewMode === 'active' ? clients : archivedClients;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sourceList.filter((c) => {
      if (ufFilter !== 'ALL' && c.state !== ufFilter) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.tradeName.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.taxId.toLowerCase().includes(q) ||
        c.segment.toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q)
      );
    });
  }, [sourceList, search, ufFilter]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      ...EMPTY_FORM,
      code: `CLI-${String(clients.length + archivedClients.length + 1).padStart(3, '0')}`,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (c: Client) => {
    setEditing(c);
    setForm({
      code: c.code,
      type: c.type,
      name: c.name,
      tradeName: c.tradeName,
      taxId: c.taxId,
      segment: c.segment,
      primaryContact: c.primaryContact,
      email: c.email,
      phone: c.phone,
      address: c.address,
      city: c.city,
      state: c.state,
      country: c.country,
      notes: c.notes,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setBusy(true);
    try {
      if (editing) {
        await updateClient(session, editing.id, form);
        onNotify('success', `Cliente "${form.name}" atualizado.`);
      } else {
        await createClient(session, form);
        onNotify('success', `Cliente "${form.name}" cadastrado.`);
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
      await softDeleteClient(session, deleteTarget.id);
      onNotify('info', `Cliente "${deleteTarget.name}" arquivado.`);
      setDeleteTarget(null);
      if (selectedClient?.id === deleteTarget.id) setSelectedClient(null);
      await onRefresh();
    } catch (err) {
      onNotify('error', extractZodError(err));
      setDeleteTarget(null);
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async (c: Client) => {
    setBusy(true);
    try {
      await restoreClient(session, c.id);
      onNotify('success', `Cliente "${c.name}" restaurado.`);
      await onRefresh();
    } catch (err) {
      onNotify('error', extractZodError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleExportCsv = () => {
    const csv = buildCsv(
      ['Código', 'Tipo', 'Razão Social / Nome', 'Nome Fantasia', 'CNPJ/CPF', 'Segmento', 'Contato', 'E-mail', 'Telefone', 'Município', 'UF', 'Edificações'],
      filtered.map((c) => [
        c.code,
        c.type,
        c.name,
        c.tradeName,
        c.taxId,
        c.segment,
        c.primaryContact,
        c.email,
        c.phone,
        c.city,
        c.state,
        buildingCounts.get(c.id) ?? 0,
      ])
    );
    triggerFileDownload(csv, `sygma_clientes_${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv;charset=utf-8');
    onNotify('success', `${filtered.length} cliente(s) exportado(s) em CSV.`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0A2540] tracking-tight">
            {t.pages.clientsTitle}
          </h1>
          <p className="mt-1 text-sm text-[#687786]">{t.pages.clientsSubtitle}</p>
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
              <span>Novo cliente</span>
            </button>
          )}
        </div>
      </div>

      {/* Filters bar */}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[#DCE3EB] bg-white px-4 py-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-3.5 h-3.5 text-[#687786] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome, código, CNPJ/CPF, segmento ou cidade..."
            className="w-full rounded-md border border-[#DCE3EB] pl-8 pr-3 py-1.5 text-xs text-[#0A2540] focus:border-[#1677A8]"
          />
        </div>

        <select
          aria-label="Filtrar por UF"
          value={ufFilter}
          onChange={(e) => setUfFilter(e.target.value)}
          className="rounded-md border border-[#DCE3EB] bg-white px-2.5 py-1.5 text-xs text-[#0A2540]"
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
            className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
              viewMode === 'active' ? 'bg-white text-[#0A2540] shadow-xs' : 'text-[#687786]'
            }`}
          >
            Ativos ({clients.length})
          </button>
          <button
            type="button"
            onClick={() => setViewMode('archived')}
            className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
              viewMode === 'archived' ? 'bg-white text-[#0A2540] shadow-xs' : 'text-[#687786]'
            }`}
          >
            Arquivados ({archivedClients.length})
          </button>
        </div>
      </div>

      {/* Data table */}
      <div className="rounded-lg border border-[#DCE3EB] bg-white overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm text-[#687786]">
              {viewMode === 'archived'
                ? 'Nenhum cliente arquivado nesta organização.'
                : 'Nenhum cliente encontrado para o filtro atual.'}
            </p>
            {viewMode === 'active' && canCreate && clients.length === 0 && (
              <button
                type="button"
                onClick={openCreate}
                className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-[#1677A8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#102B46]"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Cadastrar primeiro cliente</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#DCE3EB] bg-[#F3F6F9]/70 text-xs font-semibold text-[#475569]">
                  <th className="px-4 py-3">Código</th>
                  <th className="px-4 py-3">Cliente</th>
                  <th className="px-4 py-3">CNPJ / CPF</th>
                  <th className="px-4 py-3">Segmento</th>
                  <th className="px-4 py-3">Localização</th>
                  <th className="px-4 py-3 text-right">Edificações</th>
                  <th className="px-4 py-3 text-right">{t.common.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9] text-sm">
                {filtered.map((c) => {
                  const count = buildingCounts.get(c.id) ?? 0;
                  return (
                    <tr key={c.id} className="hover:bg-[#F3F6F9]/60 transition-colors">
                      <td className="px-4 py-3 font-mono text-xs text-[#475569] whitespace-nowrap">
                        {c.code}
                      </td>
                      <td className="px-4 py-3 min-w-[220px]">
                        <p className="font-semibold text-[#0A2540]">{c.tradeName || c.name}</p>
                        <p className="text-xs text-[#687786] truncate">
                          {c.name}
                          {c.isDemo && ' · Fictício [DEMO]'}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-[#475569] whitespace-nowrap">
                        {c.taxId || '—'}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#475569] whitespace-nowrap">
                        {c.segment}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#475569] whitespace-nowrap">
                        {c.city}/{c.state}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs font-semibold text-[#0A2540]">
                        {count}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setSelectedClient(c)}
                            aria-label={`Ver detalhes de ${c.name}`}
                            className="p-1.5 text-[#475569] hover:text-[#1677A8] hover:bg-[#F3F6F9] rounded"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          {viewMode === 'active' ? (
                            <>
                              {canUpdate && (
                                <button
                                  type="button"
                                  onClick={() => openEdit(c)}
                                  aria-label={`Editar ${c.name}`}
                                  className="p-1.5 text-[#475569] hover:text-[#0A2540] hover:bg-[#F3F6F9] rounded"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(c)}
                                  aria-label={`Arquivar ${c.name}`}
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
                                onClick={() => void handleRestore(c)}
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

      {/* Detail drawer modal */}
      {selectedClient && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#0A2540]/50"
          role="dialog"
          aria-modal="true"
          onClick={() => setSelectedClient(null)}
        >
          <div
            className="w-full max-w-lg bg-white h-full overflow-y-auto border-l border-[#DCE3EB] p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#DCE3EB]">
              <div>
                <p className="text-xs font-mono text-[#687786]">
                  {selectedClient.code} · {selectedClient.type} · v{selectedClient.version}
                </p>
                <h3 className="text-lg font-bold text-[#0A2540] mt-0.5">
                  {selectedClient.tradeName || selectedClient.name}
                </h3>
                <p className="text-xs text-[#687786]">{selectedClient.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedClient(null)}
                aria-label="Fechar detalhes"
                className="p-1 text-[#687786] hover:text-[#0A2540]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <dl className="grid grid-cols-2 gap-y-3 gap-x-4 text-xs">
              <div>
                <dt className="text-[#687786]">CNPJ / CPF</dt>
                <dd className="font-mono text-[#0A2540] mt-0.5">{selectedClient.taxId || '—'}</dd>
              </div>
              <div>
                <dt className="text-[#687786]">Segmento</dt>
                <dd className="text-[#0A2540] font-medium mt-0.5">{selectedClient.segment}</dd>
              </div>
              <div>
                <dt className="text-[#687786]">Contato principal</dt>
                <dd className="text-[#0A2540] mt-0.5">{selectedClient.primaryContact || '—'}</dd>
              </div>
              <div>
                <dt className="text-[#687786]">Telefone</dt>
                <dd className="text-[#0A2540] mt-0.5">{selectedClient.phone || '—'}</dd>
              </div>
              <div className="col-span-2">
                <dt className="text-[#687786]">E-mail</dt>
                <dd className="text-[#0A2540] mt-0.5">{selectedClient.email || '—'}</dd>
              </div>
              <div className="col-span-2">
                <dt className="text-[#687786]">Endereço</dt>
                <dd className="text-[#0A2540] mt-0.5">
                  {selectedClient.address ? `${selectedClient.address} — ` : ''}
                  {selectedClient.city}/{selectedClient.state} · {selectedClient.country}
                </dd>
              </div>
              {selectedClient.notes && (
                <div className="col-span-2">
                  <dt className="text-[#687786]">Observações</dt>
                  <dd className="text-[#475569] mt-0.5 leading-relaxed">{selectedClient.notes}</dd>
                </div>
              )}
            </dl>

            <div className="pt-4 border-t border-[#DCE3EB]">
              <h4 className="text-xs font-semibold text-[#0A2540] mb-2">
                Edificações vinculadas ({buildingCounts.get(selectedClient.id) ?? 0})
              </h4>
              <div className="divide-y divide-[#F1F5F9]">
                {buildings
                  .filter((b) => b.clientId === selectedClient.id)
                  .map((b) => (
                    <div key={b.id} className="py-2.5 text-xs flex items-center justify-between">
                      <div>
                        <p className="font-medium text-[#0A2540]">
                          <span className="font-mono text-[#687786] mr-1.5">{b.code}</span>
                          {b.name}
                        </p>
                        <p className="text-[#687786]">
                          {b.city}/{b.state} · Grupo {b.occupancyGroup}
                        </p>
                      </div>
                      <span className="font-mono tabular-nums text-[#0A2540]">
                        {b.builtAreaM2.toLocaleString('pt-BR')} m²
                      </span>
                    </div>
                  ))}
                {(buildingCounts.get(selectedClient.id) ?? 0) === 0 && (
                  <p className="text-xs text-[#687786] py-2">
                    Nenhuma edificação ativa vinculada.
                  </p>
                )}
              </div>
            </div>

            <p className="text-[11px] font-mono text-[#94A3B8] pt-4 border-t border-[#DCE3EB]">
              Identificador: {selectedClient.id}
            </p>
          </div>
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A2540]/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editing ? 'Editar cliente' : 'Novo cliente'}
        >
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-lg border border-[#DCE3EB] bg-white shadow-2xl">
            <div className="sticky top-0 bg-white px-6 py-4 border-b border-[#DCE3EB] flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#0A2540]">
                {editing ? `Editar cliente · ${editing.code}` : 'Novo cliente'}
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

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              {formError && (
                <div className="rounded-md border border-[#B91C1C]/30 bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
                  {formError}
                </div>
              )}

              <div className="grid sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">Código *</label>
                  <input
                    type="text"
                    required
                    value={form.code}
                    onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">Tipo *</label>
                  <select
                    value={form.type}
                    onChange={(e) => setForm({ ...form, type: e.target.value as ClientType })}
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm bg-white"
                  >
                    <option value="PJ">Pessoa Jurídica</option>
                    <option value="PF">Pessoa Física</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">
                    {form.type === 'PJ' ? 'CNPJ' : 'CPF'}
                  </label>
                  <input
                    type="text"
                    value={form.taxId}
                    onChange={(e) =>
                      setForm({ ...form, taxId: formatBrazilianTaxId(e.target.value) })
                    }
                    placeholder={form.type === 'PJ' ? '00.000.000/0001-00' : '000.000.000-00'}
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">
                    {form.type === 'PJ' ? 'Razão social *' : 'Nome completo *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">
                    Nome fantasia / Apelido
                  </label>
                  <input
                    type="text"
                    value={form.tradeName}
                    onChange={(e) => setForm({ ...form, tradeName: e.target.value })}
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">
                    Segmento *
                  </label>
                  <select
                    value={form.segment}
                    onChange={(e) => setForm({ ...form, segment: e.target.value })}
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm bg-white"
                  >
                    {SEGMENTS.map((seg) => (
                      <option key={seg} value={seg}>
                        {seg}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">
                    Contato principal
                  </label>
                  <input
                    type="text"
                    value={form.primaryContact}
                    onChange={(e) => setForm({ ...form, primaryContact: e.target.value })}
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">E-mail</label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">Telefone</label>
                  <input
                    type="text"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#0A2540] mb-1">Endereço</label>
                <input
                  type="text"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm"
                />
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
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
                    onChange={(e) => setForm({ ...form, state: e.target.value })}
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm bg-white"
                  >
                    {BRAZIL_STATES.map((s) => (
                      <option key={s.uf} value={s.uf}>
                        {s.uf} — {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">País</label>
                  <input
                    type="text"
                    value={form.country}
                    onChange={(e) => setForm({ ...form, country: e.target.value })}
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#0A2540] mb-1">Observações</label>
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
        title="Arquivar cliente?"
        message={`O cliente "${deleteTarget?.name ?? ''}" será arquivado (exclusão lógica). Caso existam edificações ativas vinculadas, a operação será bloqueada para preservar integridade referencial.`}
        confirmLabel="Arquivar"
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
