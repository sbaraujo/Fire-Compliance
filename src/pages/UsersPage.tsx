import React, { useState } from 'react';
import { Check, Minus, Pencil, Plus, Trash2, X } from 'lucide-react';
import { createUser, softDeleteUser, updateUser } from '../core/services';
import {
  hasPermission,
  PERMISSION_MATRIX_ROWS,
  ROLE_METADATA,
  ROLE_PERMISSIONS,
} from '../domain/permissions';
import type { Organization, PublicUser, SessionState, UserRole } from '../domain/types';
import { extractZodError } from '../domain/validators';
import type { TranslationDictionary } from '../i18n/translations';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';

interface UsersPageProps {
  session: SessionState;
  activeOrg: Organization | null;
  users: PublicUser[];
  onRefresh: () => Promise<void>;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
  t: TranslationDictionary;
}

const ALL_ROLES: UserRole[] = [
  'ADMIN',
  'ENGENHEIRO_RESPONSAVEL',
  'AUDITOR',
  'INSPETOR',
  'VISUALIZADOR',
];

const EMPTY_FORM = {
  fullName: '',
  email: '',
  role: 'ENGENHEIRO_RESPONSAVEL' as UserRole,
  jobTitle: '',
  professionalReg: '',
  phone: '',
  active: true,
  password: '',
};

export const UsersPage: React.FC<UsersPageProps> = ({
  session,
  activeOrg,
  users,
  onRefresh,
  onNotify,
  t,
}) => {
  const canCreate = hasPermission(session.user.role, 'user:create');
  const canUpdate = hasPermission(session.user.role, 'user:update');
  const canDelete = hasPermission(session.user.role, 'user:delete');

  const [tab, setTab] = useState<'list' | 'matrix'>('list');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PublicUser | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PublicUser | null>(null);

  const activeCount = users.filter((u) => u.active).length;

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (u: PublicUser) => {
    setEditing(u);
    setForm({
      fullName: u.fullName,
      email: u.email,
      role: u.role,
      jobTitle: u.jobTitle,
      professionalReg: u.professionalReg,
      phone: u.phone,
      active: u.active,
      password: '',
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
        await updateUser(session, editing.id, {
          fullName: form.fullName,
          email: form.email,
          role: form.role,
          jobTitle: form.jobTitle,
          professionalReg: form.professionalReg,
          phone: form.phone,
          active: form.active,
          newPassword: form.password || undefined,
        });
        onNotify('success', `Usuário "${form.fullName}" atualizado.`);
      } else {
        await createUser(session, {
          fullName: form.fullName,
          email: form.email,
          role: form.role,
          jobTitle: form.jobTitle,
          professionalReg: form.professionalReg,
          phone: form.phone,
          active: form.active,
          password: form.password,
        });
        onNotify('success', `Usuário "${form.fullName}" criado com senha criptografada.`);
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
      await softDeleteUser(session, deleteTarget.id);
      onNotify('info', `Usuário "${deleteTarget.fullName}" removido.`);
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
            {t.pages.usersTitle}
          </h1>
          <p className="mt-1 text-sm text-[#687786]">
            {activeOrg?.tradeName} ·{' '}
            <span className="font-mono tabular-nums">
              {activeCount}/{activeOrg?.maxUsers ?? '—'}
            </span>{' '}
            usuário(s) ativo(s) na licença
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-[#E2E8F0]/70 rounded-md">
            <button
              type="button"
              onClick={() => setTab('list')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                tab === 'list' ? 'bg-white text-[#0A2540] shadow-xs' : 'text-[#475569] hover:text-[#0A2540]'
              }`}
            >
              Usuários ({users.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('matrix')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                tab === 'matrix' ? 'bg-white text-[#0A2540] shadow-xs' : 'text-[#475569] hover:text-[#0A2540]'
              }`}
            >
              Matriz RBAC
            </button>
          </div>

          {canCreate && (
            <button
              type="button"
              onClick={openCreate}
              className="flex items-center gap-1.5 rounded-md bg-[#1677A8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#102B46] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Novo usuário</span>
            </button>
          )}
        </div>
      </div>

      {tab === 'list' ? (
        <div className="rounded-lg border border-[#DCE3EB] bg-white overflow-hidden">
          {users.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm text-[#687786]">
                Nenhum usuário vinculado a esta organização.
              </p>
              {canCreate && (
                <button
                  type="button"
                  onClick={openCreate}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-[#1677A8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#102B46]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Cadastrar primeiro usuário</span>
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#DCE3EB] bg-[#F3F6F9]/70 text-xs font-semibold text-[#475569]">
                    <th className="px-4 py-3">Nome / E-mail</th>
                    <th className="px-4 py-3">Perfil RBAC</th>
                    <th className="px-4 py-3">Cargo</th>
                    <th className="px-4 py-3">CREA / CAU</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">{t.common.actions}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9] text-sm">
                  {users.map((u) => {
                    const isSelf = u.id === session.user.id;
                    return (
                      <tr key={u.id} className="hover:bg-[#F3F6F9]/60 transition-colors">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-[#0A2540]">
                            {u.fullName}
                            {isSelf && (
                              <span className="ml-2 text-xs font-medium text-[#1677A8]">· Você</span>
                            )}
                          </p>
                          <p className="text-xs text-[#687786]">{u.email}</p>
                        </td>
                        <td className="px-4 py-3 text-xs font-medium text-[#102B46] whitespace-nowrap">
                          {ROLE_METADATA[u.role].shortLabel}
                        </td>
                        <td className="px-4 py-3 text-xs text-[#475569]">{u.jobTitle || '—'}</td>
                        <td className="px-4 py-3 font-mono text-xs text-[#475569] whitespace-nowrap">
                          {u.professionalReg || '—'}
                        </td>
                        <td className="px-4 py-3 text-xs font-medium whitespace-nowrap">
                          <span className={u.active ? 'text-[#15803D]' : 'text-[#B91C1C]'}>
                            {u.active ? 'Ativo' : 'Inativo'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {canUpdate && (
                              <button
                                type="button"
                                onClick={() => openEdit(u)}
                                aria-label={`Editar ${u.fullName}`}
                                className="p-1.5 text-[#475569] hover:text-[#0A2540] hover:bg-[#F3F6F9] rounded"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canDelete && !isSelf && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(u)}
                                aria-label={`Excluir ${u.fullName}`}
                                className="p-1.5 text-[#687786] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded"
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
          )}
        </div>
      ) : (
        <div className="rounded-lg border border-[#DCE3EB] bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-[#DCE3EB]">
            <h2 className="text-sm font-semibold text-[#0A2540]">
              Matriz de Permissões por Perfil
            </h2>
            <p className="text-xs text-[#687786] mt-0.5">
              Todas as operações abaixo são verificadas automaticamente conforme o perfil de acesso antes de salvar.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#DCE3EB] bg-[#F3F6F9]/70 text-[#475569]">
                  <th className="px-4 py-2.5 font-semibold">Domínio</th>
                  <th className="px-4 py-2.5 font-semibold">Permissão</th>
                  {ALL_ROLES.map((r) => (
                    <th key={r} className="px-3 py-2.5 text-center font-semibold whitespace-nowrap">
                      {ROLE_METADATA[r].shortLabel}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {PERMISSION_MATRIX_ROWS.map((row) => (
                  <tr key={row.key}>
                    <td className="px-4 py-2 text-[#687786] whitespace-nowrap">{row.domain}</td>
                    <td className="px-4 py-2 text-[#0A2540]">{row.label}</td>
                    {ALL_ROLES.map((r) => {
                      const allowed = ROLE_PERMISSIONS[r].has(row.key);
                      return (
                        <td key={r} className="px-3 py-2 text-center">
                          {allowed ? (
                            <Check
                              className="w-4 h-4 text-[#15803D] inline-block"
                              aria-label="Permitido"
                            />
                          ) : (
                            <Minus
                              className="w-3.5 h-3.5 text-[#CBD5E1] inline-block"
                              aria-label="Negado"
                            />
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A2540]/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editing ? 'Editar usuário' : 'Novo usuário'}
        >
          <div className="w-full max-w-lg rounded-lg border border-[#DCE3EB] bg-white shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#DCE3EB] flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#0A2540]">
                {editing ? 'Editar usuário' : 'Novo usuário'}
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

              <div>
                <label className="block text-xs font-medium text-[#0A2540] mb-1">
                  Nome completo *
                </label>
                <input
                  type="text"
                  required
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm text-[#0A2540]"
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">E-mail *</label>
                  <input
                    type="email"
                    required
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm text-[#0A2540]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">
                    Perfil RBAC *
                  </label>
                  <select
                    value={form.role}
                    disabled={editing?.id === session.user.id}
                    onChange={(e) => setForm({ ...form, role: e.target.value as UserRole })}
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm bg-white text-[#0A2540]"
                  >
                    {ALL_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_METADATA[r].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <p className="text-[11px] text-[#687786] bg-[#F3F6F9] rounded px-3 py-2">
                {ROLE_METADATA[form.role].description}
              </p>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">
                    Cargo / Função
                  </label>
                  <input
                    type="text"
                    value={form.jobTitle}
                    onChange={(e) => setForm({ ...form, jobTitle: e.target.value })}
                    placeholder="Ex.: Eng. de Segurança"
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm text-[#0A2540]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">
                    CREA / CAU / CRT
                  </label>
                  <input
                    type="text"
                    value={form.professionalReg}
                    onChange={(e) => setForm({ ...form, professionalReg: e.target.value })}
                    placeholder="CREA-UF 000000"
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm font-mono text-[#0A2540]"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">Telefone</label>
                  <input
                    type="text"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm text-[#0A2540]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">
                    {editing ? 'Nova senha (opcional)' : 'Senha (mín. 8 caracteres) *'}
                  </label>
                  <input
                    type="password"
                    required={!editing}
                    minLength={editing ? undefined : 8}
                    autoComplete="new-password"
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    placeholder={editing ? 'Deixe em branco para manter' : ''}
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm text-[#0A2540]"
                  />
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-[#0A2540]">
                <input
                  type="checkbox"
                  checked={form.active}
                  disabled={editing?.id === session.user.id}
                  onChange={(e) => setForm({ ...form, active: e.target.checked })}
                />
                <span>Conta ativa para login</span>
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
        title="Excluir usuário?"
        message={`O usuário "${deleteTarget?.fullName ?? ''}" será desativado e arquivado logicamente.`}
        confirmLabel="Excluir"
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
