import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import { getStorageEstimate } from '../core/database';
import { MAX_BACKUP_BYTES, triggerFileDownload } from '../core/sanitize';
import {
  clearDemoRecords,
  exportBackupPackage,
  exportLgpdPortability,
  injectDemoRecords,
  resolveSyncConflict,
  restoreBackupPackage,
  toggleSyncEventSelection,
  validateBackupJson,
} from '../core/services';
import { hasPermission } from '../domain/permissions';
import type { AuditLog, BackupPackage, SessionState, SyncEvent } from '../domain/types';
import { extractZodError } from '../domain/validators';
import type { TranslationDictionary } from '../i18n/translations';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';

interface BackupAuditPageProps {
  session: SessionState;
  isOnline: boolean;
  syncEvents: SyncEvent[];
  auditLogs: AuditLog[];
  hasDemoRecords: boolean;
  onRefresh: () => Promise<void>;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
  t: TranslationDictionary;
}

export const BackupAuditPage: React.FC<BackupAuditPageProps> = ({
  session,
  isOnline,
  syncEvents,
  auditLogs,
  hasDemoRecords,
  onRefresh,
  onNotify,
  t,
}) => {
  const canExport = hasPermission(session.user.role, 'backup:export');
  const canRestore = hasPermission(session.user.role, 'backup:restore');
  const canAudit = hasPermission(session.user.role, 'audit:read');
  const canSyncManage = hasPermission(session.user.role, 'sync:manage');
  const canDemo = hasPermission(session.user.role, 'demo:manage');

  const [tab, setTab] = useState<'backup' | 'sync' | 'audit'>('backup');
  const [storage, setStorage] = useState<{ usageBytes: number; quotaBytes: number } | null>(null);
  const [busy, setBusy] = useState(false);

  // Restore dry-run preview
  const [candidate, setCandidate] = useState<{
    fileName: string;
    pkg: BackupPackage;
    checksumValid: boolean;
  } | null>(null);
  const [restoreMode, setRestoreMode] = useState<'MERGE' | 'REPLACE'>('MERGE');
  const [confirmRestoreOpen, setConfirmRestoreOpen] = useState(false);
  const [confirmClearDemoOpen, setConfirmClearDemoOpen] = useState(false);
  const [auditFilter, setAuditFilter] = useState('');

  useEffect(() => {
    void getStorageEstimate().then(setStorage);
  }, [auditLogs.length, syncEvents.length]);

  const handleExport = async (scope: 'FULL' | 'ORGANIZATION') => {
    setBusy(true);
    try {
      const pkg = await exportBackupPackage(session, scope);
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      triggerFileDownload(
        JSON.stringify(pkg, null, 2),
        `sygma_backup_${scope.toLowerCase()}_${stamp}.json`,
        'application/json'
      );
      await onRefresh();
      onNotify(
        'success',
        `Backup exportado (${pkg.counts.clients} clientes, ${pkg.counts.buildings} edificações · código de verificação ${pkg.checksumSha256.slice(0, 10)}...).`
      );
    } catch (err) {
      onNotify('error', extractZodError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLgpdExport = async () => {
    setBusy(true);
    try {
      const data = await exportLgpdPortability(session);
      triggerFileDownload(
        JSON.stringify(data, null, 2),
        `sygma_lgpd_portabilidade_${new Date().toISOString().slice(0, 10)}.json`,
        'application/json'
      );
      await onRefresh();
      onNotify('success', 'Arquivo de portabilidade LGPD exportado (sem credenciais de senha).');
    } catch (err) {
      onNotify('error', extractZodError(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePickBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_BACKUP_BYTES) {
      onNotify('error', 'O arquivo de backup excede o limite de 20 MB.');
      return;
    }
    try {
      const text = await file.text();
      const validated = await validateBackupJson(text);
      setCandidate({ fileName: file.name, ...validated });
      if (!validated.checksumValid) {
        onNotify('error', 'Atenção: código de integridade inválido. Restauração bloqueada.');
      } else {
        onNotify('info', `Backup "${file.name}" verificado com sucesso. Revise antes de aplicar.`);
      }
    } catch (err) {
      setCandidate(null);
      onNotify('error', extractZodError(err));
    }
  };

  const handleExecuteRestore = async () => {
    if (!candidate || !candidate.checksumValid) return;
    setBusy(true);
    try {
      const res = await restoreBackupPackage(session, candidate.pkg, restoreMode);
      setCandidate(null);
      setConfirmRestoreOpen(false);
      await onRefresh();
      onNotify(
        'success',
        `Backup restaurado (${res.restoredCounts.organizations} orgs · ${res.restoredCounts.clients} clientes · ${res.restoredCounts.buildings} edificações).`
      );
    } catch (err) {
      onNotify('error', extractZodError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleInjectDemo = async () => {
    setBusy(true);
    try {
      const res = await injectDemoRecords(session);
      await onRefresh();
      onNotify(
        'success',
        `Dados fictícios [DEMO] inseridos: ${res.clientsAdded} clientes e ${res.buildingsAdded} edificações.`
      );
    } catch (err) {
      onNotify('error', extractZodError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleClearDemo = async () => {
    setBusy(true);
    try {
      const res = await clearDemoRecords(session);
      setConfirmClearDemoOpen(false);
      await onRefresh();
      onNotify('info', `${res.removedCount} registro(s) fictício(s) removido(s).`);
    } catch (err) {
      onNotify('error', extractZodError(err));
    } finally {
      setBusy(false);
    }
  };

  const filteredLogs = auditLogs.filter((l) => {
    const q = auditFilter.trim().toLowerCase();
    if (!q) return true;
    return (
      l.summary.toLowerCase().includes(q) ||
      l.actorName.toLowerCase().includes(q) ||
      l.action.toLowerCase().includes(q) ||
      l.entity.toLowerCase().includes(q)
    );
  });

  const pendingCount = syncEvents.filter((s) => s.state === 'PENDING_SYNC').length;
  const conflictCount = syncEvents.filter((s) => s.state === 'CONFLICT').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0A2540] tracking-tight">
            {t.pages.backupTitle}
          </h1>
          <p className="mt-1 text-sm text-[#687786]">{t.pages.backupSubtitle}</p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#E2E8F0]/70 rounded-lg shrink-0">
          <button
            type="button"
            onClick={() => setTab('backup')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              tab === 'backup' ? 'bg-white text-[#0A2540] shadow-xs' : 'text-[#475569]'
            }`}
          >
            Backup &amp; LGPD
          </button>
          <button
            type="button"
            onClick={() => setTab('sync')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              tab === 'sync' ? 'bg-white text-[#0A2540] shadow-xs' : 'text-[#475569]'
            }`}
          >
            Fila Sync ({pendingCount})
          </button>
          {canAudit && (
            <button
              type="button"
              onClick={() => setTab('audit')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                tab === 'audit' ? 'bg-white text-[#0A2540] shadow-xs' : 'text-[#475569]'
              }`}
            >
              Auditoria ({auditLogs.length})
            </button>
          )}
        </div>
      </div>

      {tab === 'backup' && (
        <div className="space-y-6">
          {/* Storage stats */}
          <div className="grid sm:grid-cols-3 rounded-lg border border-[#DCE3EB] bg-white divide-y sm:divide-y-0 sm:divide-x divide-[#DCE3EB]">
            <div className="p-4">
              <p className="text-xs text-[#687786]">Armazenamento local</p>
              <p className="mt-1 text-sm font-semibold text-[#0A2540]">
                Ativo neste dispositivo
              </p>
              <p className="text-[11px] text-[#687786] mt-0.5">Dados preservados offline</p>
            </div>
            <div className="p-4">
              <p className="text-xs text-[#687786]">Conectividade atual</p>
              <p
                className={`mt-1 text-sm font-semibold ${
                  isOnline ? 'text-[#15803D]' : 'text-[#B45309]'
                }`}
              >
                {isOnline ? 'Online (operação local ativa)' : 'Offline (100% operacional)'}
              </p>
              <p className="text-[11px] text-[#687786] mt-0.5">
                {pendingCount} alteração(ões) na fila · {conflictCount} conflito(s)
              </p>
            </div>
            <div className="p-4">
              <p className="text-xs text-[#687786]">Uso estimado de armazenamento</p>
              <p className="mt-1 text-sm font-semibold font-mono tabular-nums text-[#0A2540]">
                {storage
                  ? `${(storage.usageBytes / (1024 * 1024)).toFixed(2)} MB`
                  : 'Disponível localmente'}
              </p>
              <p className="text-[11px] text-[#687786] mt-0.5">
                {storage && storage.quotaBytes > 0
                  ? `Cota: ${(storage.quotaBytes / (1024 * 1024 * 1024)).toFixed(1)} GB`
                  : 'Persistido após fechar a aba'}
              </p>
            </div>
          </div>

          {/* Export & Restore grid */}
          <div className="grid lg:grid-cols-2 gap-6">
            <section className="rounded-lg border border-[#DCE3EB] bg-white p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Download className="w-4 h-4 text-[#1677A8]" />
                <h2 className="text-base font-bold text-[#0A2540]">Exportar Backup Verificado</h2>
              </div>
              <p className="text-xs text-[#475569] leading-relaxed">
                Gera um arquivo <span className="font-mono">.json</span> com verificação de
                integridade contendo organizações, usuários (senhas protegidas), clientes,
                edificações, anexos locais, fila de sincronização e histórico de auditoria.
              </p>

              <div className="flex flex-wrap gap-3 pt-1">
                {canExport ? (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleExport('ORGANIZATION')}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#1677A8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#102B46] disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Backup da organização ativa</span>
                    </button>
                    {session.user.role === 'ADMIN' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleExport('FULL')}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#102B46] px-4 py-2 text-xs font-semibold text-[#102B46] hover:bg-[#102B46] hover:text-white transition-colors disabled:opacity-50"
                      >
                        <Database className="w-3.5 h-3.5" />
                        <span>Backup completo (todas orgs)</span>
                      </button>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-[#687786]">{t.common.readOnlyHint}</p>
                )}
              </div>

              <div className="pt-4 border-t border-[#DCE3EB]">
                <h3 className="text-xs font-semibold text-[#0A2540]">
                  Portabilidade de Dados — LGPD (Lei nº 13.709/2018)
                </h3>
                <p className="text-xs text-[#687786] mt-1">
                  Exporta cadastros da organização ativa omitindo intencionalmente todas as
                  credenciais criptografadas de senha.
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleLgpdExport()}
                  className="mt-2.5 inline-flex items-center gap-1.5 rounded-md border border-[#DCE3EB] px-3 py-1.5 text-xs font-medium text-[#0A2540] hover:bg-[#F3F6F9]"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Exportar pacote LGPD (JSON)</span>
                </button>
              </div>
            </section>

            <section className="rounded-lg border border-[#DCE3EB] bg-white p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Upload className="w-4 h-4 text-[#1677A8]" />
                <h2 className="text-base font-bold text-[#0A2540]">Restaurar Backup</h2>
              </div>
              <p className="text-xs text-[#475569] leading-relaxed">
                O arquivo passa por verificação estrutural e de integridade antes de qualquer
                gravação neste dispositivo.
              </p>

              {canRestore ? (
                <>
                  <label className="inline-flex items-center gap-2 rounded-md border border-dashed border-[#1677A8] bg-[#F3F6F9] px-4 py-3 text-xs font-medium text-[#102B46] hover:bg-[#E0F2FE]/40 cursor-pointer">
                    <Upload className="w-4 h-4 text-[#1677A8]" />
                    <span>Selecionar arquivo .json de backup</span>
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={(e) => void handlePickBackupFile(e)}
                      className="sr-only"
                    />
                  </label>

                  {candidate && (
                    <div className="rounded-md border border-[#DCE3EB] bg-[#F3F6F9] p-4 space-y-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#0A2540] truncate">
                          {candidate.fileName}
                        </span>
                        {candidate.checksumValid ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#15803D] shrink-0">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Arquivo íntegro
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#B91C1C] shrink-0">
                            <ShieldAlert className="w-3.5 h-3.5" /> Adulterado
                          </span>
                        )}
                      </div>
                      <p className="text-[#475569] font-mono tabular-nums">
                        Escopo: {candidate.pkg.scope} ·{' '}
                        {new Date(candidate.pkg.exportedAt).toLocaleString('pt-BR')}
                      </p>
                      <p className="text-[#0A2540] tabular-nums">
                        <strong>{candidate.pkg.counts.organizations}</strong> org(s) ·{' '}
                        <strong>{candidate.pkg.counts.users}</strong> usuário(s) ·{' '}
                        <strong>{candidate.pkg.counts.clients}</strong> cliente(s) ·{' '}
                        <strong>{candidate.pkg.counts.buildings}</strong> edificação(ões) ·{' '}
                        <strong>{candidate.pkg.counts.attachments}</strong> anexo(s)
                      </p>

                      {candidate.checksumValid && (
                        <>
                          <div className="flex flex-wrap gap-4 pt-1">
                            <label className="flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="radio"
                                name="restoreMode"
                                checked={restoreMode === 'MERGE'}
                                onChange={() => setRestoreMode('MERGE')}
                              />
                              <span>Mesclar registros (recomendado)</span>
                            </label>
                            <label className="flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="radio"
                                name="restoreMode"
                                checked={restoreMode === 'REPLACE'}
                                onChange={() => setRestoreMode('REPLACE')}
                              />
                              <span className="text-[#B91C1C]">Substituir base integral</span>
                            </label>
                          </div>

                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setConfirmRestoreOpen(true)}
                              className="rounded-md bg-[#102B46] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0A2540]"
                            >
                              Aplicar restauração
                            </button>
                            <button
                              type="button"
                              onClick={() => setCandidate(null)}
                              className="px-3 py-1.5 text-xs text-[#687786] hover:text-[#0A2540]"
                            >
                              Cancelar
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <p className="text-xs text-[#687786]">
                  Apenas usuários com perfil ADMIN podem restaurar backups na base local.
                </p>
              )}
            </section>
          </div>

          {/* Demo Data Management */}
          {canDemo && (
            <section className="rounded-lg border border-[#DCE3EB] bg-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-[#0A2540]">
                  Dados Fictícios de Demonstração [DEMO]
                </h3>
                <p className="text-xs text-[#687786] mt-0.5">
                  Todos os registros de exemplo são sinalizados com o selo [DEMO] para nunca serem confundidos com dados reais de clientes ou normas.
                </p>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleInjectDemo()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#DCE3EB] px-3 py-1.5 text-xs font-medium text-[#0A2540] hover:bg-[#F3F6F9]"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Inserir exemplos [DEMO]</span>
                </button>
                {hasDemoRecords && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmClearDemoOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#B91C1C]/40 px-3 py-1.5 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Limpar [DEMO]</span>
                  </button>
                )}
              </div>
            </section>
          )}
        </div>
      )}

      {tab === 'sync' && (
        <div className="rounded-lg border border-[#DCE3EB] bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-[#DCE3EB]">
            <h2 className="text-sm font-bold text-[#0A2540]">
              Fila de Sincronização Local
            </h2>
            <p className="text-xs text-[#687786] mt-0.5">
              Cada alteração gera um registro com identificador único, organização, usuário, data,
              versão e situação. Selecione abaixo quais registros deverão ser sincronizados quando o
              serviço em nuvem estiver conectado.
            </p>
          </div>
          {syncEvents.length === 0 ? (
            <p className="p-8 text-sm text-center text-[#687786]">
              Nenhum evento pendente na fila desta organização.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#DCE3EB] bg-[#F3F6F9]/70 text-[#475569]">
                    <th className="px-4 py-2.5">Sync</th>
                    <th className="px-4 py-2.5">Entidade</th>
                    <th className="px-4 py-2.5">Operação</th>
                    <th className="px-4 py-2.5">ID do Registro</th>
                    <th className="px-4 py-2.5 text-right">Versão</th>
                    <th className="px-4 py-2.5">Estado</th>
                    <th className="px-4 py-2.5">Data/Hora</th>
                    <th className="px-4 py-2.5 text-right">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {syncEvents.slice(0, 80).map((ev) => (
                    <tr key={ev.id}>
                      <td className="px-4 py-2">
                        <input
                          type="checkbox"
                          checked={ev.selectedForSync}
                          disabled={!canSyncManage}
                          onChange={(e) =>
                            void toggleSyncEventSelection(session, ev.id, e.target.checked).then(
                              onRefresh
                            )
                          }
                          aria-label={`Selecionar evento ${ev.id}`}
                        />
                      </td>
                      <td className="px-4 py-2 font-mono text-[#0A2540]">{ev.entity}</td>
                      <td className="px-4 py-2 font-mono text-[#475569]">{ev.operation}</td>
                      <td className="px-4 py-2 font-mono text-[#687786]">
                        {ev.entityId.slice(0, 8)}…
                      </td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums">
                        v{ev.entityVersion}
                      </td>
                      <td className="px-4 py-2 font-medium">
                        <span
                          className={
                            ev.state === 'CONFLICT'
                              ? 'text-[#B91C1C]'
                              : ev.state === 'SYNCED'
                              ? 'text-[#15803D]'
                              : 'text-[#B45309]'
                          }
                        >
                          {ev.state}
                        </span>
                      </td>
                      <td className="px-4 py-2 font-mono tabular-nums text-[#687786] whitespace-nowrap">
                        {new Date(ev.timestamp).toLocaleString('pt-BR')}
                      </td>
                      <td className="px-4 py-2 text-right">
                        {ev.state === 'CONFLICT' && canSyncManage ? (
                          <button
                            type="button"
                            onClick={() =>
                              void resolveSyncConflict(session, ev.id, 'KEEP_LOCAL').then(onRefresh)
                            }
                            className="text-[#1677A8] hover:underline font-medium"
                          >
                            Manter local
                          </button>
                        ) : (
                          <span className="text-[#94A3B8]">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'audit' && canAudit && (
        <div className="rounded-lg border border-[#DCE3EB] bg-white overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#DCE3EB] flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-[#0A2540]">
              Histórico de Auditoria ({filteredLogs.length})
            </h2>
            <input
              type="text"
              value={auditFilter}
              onChange={(e) => setAuditFilter(e.target.value)}
              placeholder="Filtrar por ação, usuário ou descrição..."
              className="rounded-md border border-[#DCE3EB] px-3 py-1.5 text-xs w-64"
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#DCE3EB] bg-[#F3F6F9]/70 text-[#475569]">
                  <th className="px-4 py-2.5">Data/Hora</th>
                  <th className="px-4 py-2.5">Ação</th>
                  <th className="px-4 py-2.5">Entidade</th>
                  <th className="px-4 py-2.5">Usuário</th>
                  <th className="px-4 py-2.5">Resumo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {filteredLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-4 py-2 font-mono tabular-nums text-[#687786] whitespace-nowrap">
                      {new Date(log.timestamp).toLocaleString('pt-BR')}
                    </td>
                    <td className="px-4 py-2 font-mono font-semibold text-[#102B46] whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="px-4 py-2 font-mono text-[#475569]">{log.entity}</td>
                    <td className="px-4 py-2 text-[#0A2540] whitespace-nowrap">{log.actorName}</td>
                    <td className="px-4 py-2 text-[#475569]">{log.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmRestoreOpen}
        danger={restoreMode === 'REPLACE'}
        busy={busy}
        title={
          restoreMode === 'REPLACE'
            ? 'Substituir toda a base local?'
            : 'Mesclar registros do backup?'
        }
        message={
          restoreMode === 'REPLACE'
            ? 'ATENÇÃO: todos os dados atuais neste dispositivo serão limpos e substituídos pelo conteúdo verificado deste backup.'
            : 'Os registros do backup serão inseridos ou atualizados pelo identificador único, preservando os demais registros existentes.'
        }
        confirmLabel="Confirmar restauração"
        onConfirm={() => void handleExecuteRestore()}
        onCancel={() => setConfirmRestoreOpen(false)}
      />

      <ConfirmDialog
        open={confirmClearDemoOpen}
        danger
        busy={busy}
        title="Remover todos os registros [DEMO]?"
        message="Apenas clientes, edificações e organizações secundárias marcados como fictícios [DEMO] serão removidos. Seus dados reais serão preservados."
        confirmLabel="Remover [DEMO]"
        onConfirm={() => void handleClearDemo()}
        onCancel={() => setConfirmClearDemoOpen(false)}
      />
    </div>
  );
};
