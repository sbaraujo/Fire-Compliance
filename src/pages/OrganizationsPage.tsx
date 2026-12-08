import React, { useState } from 'react';
import { ArrowRightLeft, Pencil, Plus, Trash2, X } from 'lucide-react';
import { BRAZIL_STATES } from '../config/brazilNorms';
import {
  createOrganization,
  softDeleteOrganization,
  updateOrganization,
} from '../core/services';
import { hasPermission, LICENSE_TIER_INFO } from '../domain/permissions';
import type { LicenseTier, Organization, SessionState } from '../domain/types';
import { extractZodError, formatBrazilianTaxId } from '../domain/validators';
import type { TranslationDictionary } from '../i18n/translations';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';

interface OrganizationsPageProps {
  session: SessionState;
  organizations: Organization[];
  onRefresh: () => Promise<void>;
  onSwitchOrg: (orgId: string) => Promise<void>;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
  t: TranslationDictionary;
}

const EMPTY_FORM = {
  code: '',
  legalName: '',
  tradeName: '',
  taxId: '',
  email: '',
  phone: '',
  city: '',
  state: 'SP',
  country: 'Brasil',
  licenseTier: 'PROFESSIONAL' as LicenseTier,
  licenseValidUntil: '2027-12-31',
  maxUsers: 3,
  active: true,
  technicalDirector: '',
  creaCompanyReg: '',
  notes: '',
};

export const OrganizationsPage: React.FC<OrganizationsPageProps> = ({
  session,
  organizations,
  onRefresh,
  onSwitchOrg,
  onNotify,
  t,
}) => {
  const canCreate = hasPermission(session.user.role, 'org:create');
  const canUpdate = hasPermission(session.user.role, 'org:update');
  const canDelete = hasPermission(session.user.role, 'org:delete');
  const canSwitch = hasPermission(session.user.role, 'org:switch');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Organization | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Organization | null>(null);

  const openCreate = () => {
    setEditing(null);
    setForm({
      ...EMPTY_FORM,
      code: `ORG-${String(organizations.length + 1).padStart(3, '0')}`,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (org: Organization) => {
    setEditing(org);
    setForm({
      code: org.code,
      legalName: org.legalName,
      tradeName: org.tradeName,
      taxId: org.taxId,
      email: org.email,
      phone: org.phone,
      city: org.city,
      state: org.state,
      country: org.country,
      licenseTier: org.licenseTier,
      licenseValidUntil: org.licenseValidUntil ?? '',
      maxUsers: org.maxUsers,
      active: org.active,
      technicalDirector: org.technicalDirector,
      creaCompanyReg: org.creaCompanyReg,
      notes: org.notes,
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
        await updateOrganization(session, editing.id, form);
        onNotify('success', `Organização "${form.tradeName}" atualizada.`);
      } else {
        await createOrganization(session, form);
        onNotify('success', `Organização "${form.tradeName}" criada com isolamento próprio.`);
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
      await softDeleteOrganization(session, deleteTarget.id);
      onNotify('info', `Organização "${deleteTarget.tradeName}" arquivada.`);
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      onNotify('error', extractZodError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0A2540] tracking-tight">
            {t.pages.organizationsTitle}
          </h1>
          <p className="mt-1 text-sm text-[#687786]">{t.pages.organizationsSubtitle}</p>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={openCreate}
            className="flex items-center gap-1.5 rounded-md bg-[#1677A8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#102B46] transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nova organização</span>
          </button>
        )}
      </div>

      {!canCreate && (
        <p className="text-xs text-[#687786] border border-[#DCE3EB] bg-white rounded-md px-4 py-2.5">
          {t.common.readOnlyHint} Usuários não administradores visualizam exclusivamente sua
          própria organização.
        </p>
      )}

      {/* Organizations table */}
      <div className="rounded-lg border border-[#DCE3EB] bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#DCE3EB] bg-[#F3F6F9]/70 text-xs font-semibold text-[#475569]">
                <th className="px-4 py-3">Código</th>
                <th className="px-4 py-3">Organização</th>
                <th className="px-4 py-3">CNPJ</th>
                <th className="px-4 py-3">Localização</th>
                <th className="px-4 py-3">Licença</th>
                <th className="px-4 py-3 text-right">Limite</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">{t.common.actions}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9] text-sm">
              {organizations.map((org) => {
                const isActiveTenant = org.id === session.activeOrganizationId;
                return (
                  <tr
                    key={org.id}
                    className={`hover:bg-[#F3F6F9]/60 transition-colors ${
                      isActiveTenant ? 'bg-[#F3F6F9]/40' : ''
                    }`}
                  >
                    <td className="px-4 py-3 font-mono text-xs text-[#475569] whitespace-nowrap">
                      {org.code}
                    </td>
                    <td className="px-4 py-3 min-w-[220px]">
                      <p className="font-semibold text-[#0A2540]">
                        {org.tradeName}
                        {isActiveTenant && (
                          <span className="ml-2 text-xs font-medium text-[#1677A8]">
                            · Em uso
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-[#687786] truncate">
                        {org.legalName}
                        {org.isDemo && ' · Fictício [DEMO]'}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[#475569] whitespace-nowrap">
                      {org.taxId || '—'}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#475569] whitespace-nowrap">
                      {org.city}/{org.state}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#0A2540] whitespace-nowrap">
                      <span className="font-medium">{LICENSE_TIER_INFO[org.licenseTier].label}</span>
                      {org.licenseValidUntil && (
                        <span className="block font-mono text-[11px] text-[#687786]">
                          até {org.licenseValidUntil}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-[#0A2540]">
                      {org.maxUsers} usr
                    </td>
                    <td className="px-4 py-3 text-xs font-medium whitespace-nowrap">
                      <span className={org.active ? 'text-[#15803D]' : 'text-[#B91C1C]'}>
                        {org.active ? 'Ativa' : 'Inativa'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {canSwitch && !isActiveTenant && org.active && (
                          <button
                            type="button"
                            onClick={() => void onSwitchOrg(org.id)}
                            title="Alternar para esta organização"
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#1677A8] hover:bg-[#E0F2FE]/60 rounded transition-colors"
                          >
                            <ArrowRightLeft className="w-3.5 h-3.5" />
                            <span>Usar</span>
                          </button>
                        )}
                        {canUpdate && (
                          <button
                            type="button"
                            onClick={() => openEdit(org)}
                            aria-label={`Editar ${org.tradeName}`}
                            className="p-1.5 text-[#475569] hover:text-[#0A2540] hover:bg-[#F3F6F9] rounded transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canDelete && !isActiveTenant && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(org)}
                            aria-label={`Arquivar ${org.tradeName}`}
                            className="p-1.5 text-[#687786] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Commercial licensing tiers reference (Prompt §22) */}
      <section className="rounded-lg border border-[#DCE3EB] bg-white p-5">
        <h2 className="text-sm font-semibold text-[#0A2540]">
          Categorias de Licenciamento Comercial (Modelo Híbrido)
        </h2>
        <p className="text-xs text-[#687786] mt-1">
          O limite de usuários por organização é validado automaticamente no cadastro de novos
          acessos.
        </p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#DCE3EB] text-[#687786]">
                <th className="py-2 pr-4 font-semibold">Categoria</th>
                <th className="py-2 pr-4 font-semibold">Público-alvo</th>
                <th className="py-2 text-right font-semibold">Usuários padrão</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {(Object.keys(LICENSE_TIER_INFO) as LicenseTier[]).map((tier) => (
                <tr key={tier}>
                  <td className="py-2.5 pr-4 font-semibold text-[#0A2540]">
                    {LICENSE_TIER_INFO[tier].label}
                  </td>
                  <td className="py-2.5 pr-4 text-[#475569]">
                    {LICENSE_TIER_INFO[tier].audience}
                  </td>
                  <td className="py-2.5 text-right font-mono tabular-nums text-[#0A2540]">
                    {LICENSE_TIER_INFO[tier].defaultMaxUsers}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A2540]/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editing ? 'Editar organização' : 'Nova organização'}
        >
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-lg border border-[#DCE3EB] bg-white shadow-2xl">
            <div className="sticky top-0 bg-white px-6 py-4 border-b border-[#DCE3EB] flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#0A2540]">
                {editing ? `Editar organização · ${editing.code}` : 'Nova organização'}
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

              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">Código *</label>
                  <input
                    type="text"
                    required
                    value={form.code}
                    onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm font-mono text-[#0A2540]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">
                    Nome fantasia *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.tradeName}
                    onChange={(e) => setForm({ ...form, tradeName: e.target.value })}
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm text-[#0A2540]"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">
                    Razão social *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.legalName}
                    onChange={(e) => setForm({ ...form, legalName: e.target.value })}
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm text-[#0A2540]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">CNPJ</label>
                  <input
                    type="text"
                    value={form.taxId}
                    onChange={(e) =>
                      setForm({ ...form, taxId: formatBrazilianTaxId(e.target.value) })
                    }
                    placeholder="00.000.000/0001-00"
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm font-mono text-[#0A2540]"
                  />
                </div>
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
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm text-[#0A2540]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">UF *</label>
                  <select
                    value={form.state}
                    onChange={(e) => setForm({ ...form, state: e.target.value })}
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm bg-white text-[#0A2540]"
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
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm text-[#0A2540]"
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
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm text-[#0A2540]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">Telefone</label>
                  <input
                    type="text"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm text-[#0A2540]"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">
                    Responsável técnico
                  </label>
                  <input
                    type="text"
                    value={form.technicalDirector}
                    onChange={(e) => setForm({ ...form, technicalDirector: e.target.value })}
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm text-[#0A2540]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">
                    Registro empresa (CREA / CAU)
                  </label>
                  <input
                    type="text"
                    value={form.creaCompanyReg}
                    onChange={(e) => setForm({ ...form, creaCompanyReg: e.target.value })}
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm font-mono text-[#0A2540]"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-3 pt-2 border-t border-[#DCE3EB]">
                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">
                    Plano de licença
                  </label>
                  <select
                    value={form.licenseTier}
                    onChange={(e) => {
                      const tier = e.target.value as LicenseTier;
                      setForm({
                        ...form,
                        licenseTier: tier,
                        maxUsers: LICENSE_TIER_INFO[tier].defaultMaxUsers,
                      });
                    }}
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm bg-white text-[#0A2540]"
                  >
                    {(Object.keys(LICENSE_TIER_INFO) as LicenseTier[]).map((tier) => (
                      <option key={tier} value={tier}>
                        {LICENSE_TIER_INFO[tier].label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">
                    Limite de usuários
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={5000}
                    required
                    value={form.maxUsers}
                    onChange={(e) => setForm({ ...form, maxUsers: Number(e.target.value) })}
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm font-mono text-[#0A2540]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">
                    Validade licença
                  </label>
                  <input
                    type="date"
                    value={form.licenseValidUntil}
                    onChange={(e) => setForm({ ...form, licenseValidUntil: e.target.value })}
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm font-mono text-[#0A2540]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#0A2540] mb-1">Observações</label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm text-[#0A2540]"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-[#0A2540]">
                <input
                  type="checkbox"
                  checked={form.active}
                  disabled={editing?.id === session.activeOrganizationId}
                  onChange={(e) => setForm({ ...form, active: e.target.checked })}
                />
                <span>Organização ativa</span>
              </label>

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
        title="Arquivar organização?"
        message={`A organização "${deleteTarget?.tradeName ?? ''}" será marcada como arquivada (exclusão lógica). Os registros vinculados permanecem preservados para auditoria.`}
        confirmLabel="Arquivar"
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
