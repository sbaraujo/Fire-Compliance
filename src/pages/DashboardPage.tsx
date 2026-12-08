import React, { useMemo, useState } from 'react';
import { ArrowRight, BookOpen, Building2, Compass, DatabaseBackup, Plus, ShieldAlert, Sparkles } from 'lucide-react';
import { BRAZIL_STATES, DOCUMENT_STATUS_OPTIONS, OCCUPANCY_GROUPS } from '../config/brazilNorms';
import { TECHNICAL_MEDIA } from '../config/media';
import { hasPermission, LICENSE_TIER_INFO } from '../domain/permissions';
import type {
  ActiveRoute,
  AuditLog,
  Building,
  Client,
  DocumentComplianceStatus,
  Organization,
  PublicUser,
  SyncEvent,
} from '../domain/types';
import type { TranslationDictionary } from '../i18n/translations';
import { SafeImage } from '../components/ui/SafeImage';

interface DashboardPageProps {
  activeOrg: Organization | null;
  organizations: Organization[];
  users: PublicUser[];
  clients: Client[];
  buildings: Building[];
  auditLogs: AuditLog[];
  syncEvents: SyncEvent[];
  user: PublicUser;
  onNavigate: (route: ActiveRoute) => void;
  t: TranslationDictionary;
}

const STATUS_META: Record<DocumentComplianceStatus, { label: string; textClass: string }> = {
  REGULARIZADO: { label: 'Regularizado', textClass: 'text-[#15803D]' },
  EM_ADEQUACAO: { label: 'Em adequação', textClass: 'text-[#1677A8]' },
  VENCENDO: { label: 'Próximo do vencimento', textClass: 'text-[#B45309]' },
  VENCIDO: { label: 'Vencido / Pendente', textClass: 'text-[#B91C1C]' },
  ISENTO_CONFIRMAR: { label: 'Possível dispensa', textClass: 'text-[#687786]' },
  NAO_INFORMADO: { label: 'Em levantamento', textClass: 'text-[#687786]' },
};

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatDate(dateStr: string | null): string {
  if (!dateStr) return '—';
  const [y, m, d] = dateStr.split('-');
  if (!y || !m || !d) return dateStr;
  return `${d}/${m}/${y}`;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  activeOrg,
  users,
  clients,
  buildings,
  auditLogs,
  syncEvents,
  user,
  onNavigate,
  t,
}) => {
  const [filterUf, setFilterUf] = useState<string>('ALL');
  const [filterClientId, setFilterClientId] = useState<string>('ALL');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');

  const clientMap = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);

  const availableUfs = useMemo(
    () => Array.from(new Set(buildings.map((b) => b.state))).sort(),
    [buildings]
  );

  const filteredBuildings = useMemo(() => {
    return buildings.filter((b) => {
      if (filterUf !== 'ALL' && b.state !== filterUf) return false;
      if (filterClientId !== 'ALL' && b.clientId !== filterClientId) return false;
      if (filterStatus !== 'ALL' && b.documentStatus !== filterStatus) return false;
      return true;
    });
  }, [buildings, filterUf, filterClientId, filterStatus]);

  const hasActiveFilter = filterUf !== 'ALL' || filterClientId !== 'ALL' || filterStatus !== 'ALL';

  const metrics = useMemo(() => {
    const totalArea = filteredBuildings.reduce((acc, b) => acc + (b.builtAreaM2 || 0), 0);
    const totalPop = filteredBuildings.reduce((acc, b) => acc + (b.estimatedPopulation || 0), 0);
    const expiring = filteredBuildings.filter((b) => b.documentStatus === 'VENCENDO').length;
    const expired = filteredBuildings.filter((b) => b.documentStatus === 'VENCIDO').length;
    const regular = filteredBuildings.filter((b) => b.documentStatus === 'REGULARIZADO').length;
    const statesCovered = new Set(filteredBuildings.map((b) => b.state)).size;
    const pendingSync = syncEvents.filter((s) => s.state === 'PENDING_SYNC').length;
    const conflicts = syncEvents.filter((s) => s.state === 'CONFLICT').length;
    return {
      totalArea,
      totalPop,
      expiring,
      expired,
      regular,
      statesCovered,
      pendingSync,
      conflicts,
    };
  }, [filteredBuildings, syncEvents]);

  const byStateBars = useMemo(() => {
    const map = new Map<string, { uf: string; count: number; area: number }>();
    for (const b of filteredBuildings) {
      const prev = map.get(b.state) ?? { uf: b.state, count: 0, area: 0 };
      prev.count += 1;
      prev.area += b.builtAreaM2;
      map.set(b.state, prev);
    }
    return Array.from(map.values()).sort((a, b) => b.area - a.area || b.count - a.count);
  }, [filteredBuildings]);

  const byOccupancyBars = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of filteredBuildings) {
      map.set(b.occupancyGroup, (map.get(b.occupancyGroup) ?? 0) + 1);
    }
    return Array.from(map.entries())
      .map(([code, count]) => ({
        code,
        label: OCCUPANCY_GROUPS.find((g) => g.code === code)?.label ?? `Grupo ${code}`,
        count,
      }))
      .sort((a, b) => b.count - a.count);
  }, [filteredBuildings]);

  const alertBuildings = useMemo(
    () =>
      filteredBuildings
        .filter((b) => b.documentStatus === 'VENCIDO' || b.documentStatus === 'VENCENDO')
        .sort((a, b) => (a.licenseExpiryDate ?? '9999').localeCompare(b.licenseExpiryDate ?? '9999')),
    [filteredBuildings]
  );

  const hasDemoRecords = useMemo(
    () => clients.some((c) => c.isDemo) || buildings.some((b) => b.isDemo),
    [clients, buildings]
  );

  const maxAreaBar = Math.max(...byStateBars.map((x) => x.area), 1);
  const maxOccBar = Math.max(...byOccupancyBars.map((x) => x.count), 1);

  return (
    <div className="space-y-6">
      {/* Header row with single primary CTA */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0A2540] tracking-tight">
            {t.pages.dashboardTitle}
          </h1>
          <p className="mt-1 text-sm text-[#687786]">
            {activeOrg?.tradeName} · {activeOrg?.city}/{activeOrg?.state} · Licença{' '}
            {activeOrg ? LICENSE_TIER_INFO[activeOrg.licenseTier].label : '—'}
            {hasDemoRecords && ' · Contém registros fictícios [DEMO]'}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('manual')}
            className="flex items-center gap-1.5 rounded-md border border-[#DCE3EB] bg-white px-3.5 py-2 text-xs font-medium text-[#0A2540] hover:bg-[#F3F6F9] transition-colors whitespace-nowrap shrink-0"
          >
            <BookOpen className="w-3.5 h-3.5 text-[#1677A8]" />
            <span>Manual PDF</span>
          </button>
          {hasPermission(user.role, 'building:create') && (
            <button
              type="button"
              onClick={() => onNavigate('buildings')}
              className="flex items-center gap-1.5 rounded-md bg-[#1677A8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#102B46] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nova edificação</span>
            </button>
          )}
        </div>
      </div>

      {/* Dominant visual focal anchor: compact executive banner with Portuguese technical photo */}
      <section className="grid lg:grid-cols-12 items-stretch rounded-lg border border-[#DCE3EB] bg-[#102B46] text-white overflow-hidden">
        <div className="lg:col-span-7 p-6 sm:p-7 flex flex-col justify-between gap-5">
          <div>
            <p className="text-xs font-medium text-[#00B4D8]">
              Engenharia de Segurança Contra Incêndios · Operação Online e Offline
            </p>
            <h2 className="mt-1.5 text-lg sm:text-xl font-bold text-white leading-snug max-w-xl">
              Análise de plantas PDF/CAD, conformidade normativa e gestão de edificações
            </h2>
            <p className="mt-2 text-sm text-[#CBD5E1] leading-relaxed max-w-xl">
              Todos os indicadores abaixo refletem os registros reais salvos neste dispositivo para
              a organização ativa. Importe plantas técnicas, calibre escalas em CAD e execute
              auditorias completas com apoio de inteligência artificial.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-3 border-t border-white/15 text-xs">
            <button
              type="button"
              onClick={() => onNavigate('drawing-intelligence')}
              className="inline-flex items-center gap-1.5 font-medium text-white hover:text-[#00B4D8] transition-colors whitespace-nowrap"
            >
              <Compass className="w-3.5 h-3.5 text-[#00B4D8]" />
              <span>Drawing · PDF &amp; CAD</span>
              <ArrowRight className="w-3 h-3" />
            </button>
            <span className="text-white/25" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              onClick={() => onNavigate('sygma-ai')}
              className="inline-flex items-center gap-1.5 font-medium text-white hover:text-[#00B4D8] transition-colors whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#00B4D8]" />
              <span>SYGMA AI · Projetos</span>
              <ArrowRight className="w-3 h-3" />
            </button>
            <span className="text-white/25" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              onClick={() => onNavigate('risk-assessment')}
              className="inline-flex items-center gap-1.5 font-medium text-white hover:text-[#00B4D8] transition-colors whitespace-nowrap"
            >
              <ShieldAlert className="w-3.5 h-3.5 text-[#00B4D8]" />
              <span>Risco &amp; Laudo PDF</span>
              <ArrowRight className="w-3 h-3" />
            </button>
            <span className="text-white/25" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              onClick={() => onNavigate('backup')}
              className="inline-flex items-center gap-1.5 font-medium text-white hover:text-[#00B4D8] transition-colors whitespace-nowrap"
            >
              <DatabaseBackup className="w-3.5 h-3.5 text-[#00B4D8]" />
              <span>Backup &amp; Restauração</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </div>

        <div className="lg:col-span-5 relative min-h-[190px] lg:min-h-0">
          <SafeImage
            src={TECHNICAL_MEDIA.projectAvcbPt.src}
            alt={TECHNICAL_MEDIA.projectAvcbPt.alt}
            loading="eager"
            className="w-full h-full object-cover object-center lg:h-full"
          />
          <div
            className="absolute inset-0 bg-gradient-to-r from-[#102B46] via-[#102B46]/25 to-transparent hidden lg:block"
            aria-hidden="true"
          />
          <div
            className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-[#0A2540]/90 to-transparent text-[11px] text-[#E2E8F0]"
          >
            Compatibilização AVCB / NBR 13434 · Operação offline-first
          </div>
        </div>
      </section>

      {/* Filter toolbar */}
      <section
        aria-label="Filtros do painel"
        className="flex flex-wrap items-center gap-3 rounded-lg border border-[#DCE3EB] bg-white px-4 py-3"
      >
        <span className="text-xs font-semibold text-[#0A2540] mr-1">Filtros:</span>

        <select
          aria-label="Filtrar por cliente"
          value={filterClientId}
          onChange={(e) => setFilterClientId(e.target.value)}
          className="rounded-md border border-[#DCE3EB] bg-white px-2.5 py-1.5 text-xs text-[#0A2540] focus:border-[#1677A8]"
        >
          <option value="ALL">Todos os clientes ({clients.length})</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.code} · {c.tradeName}
            </option>
          ))}
        </select>

        <select
          aria-label="Filtrar por estado"
          value={filterUf}
          onChange={(e) => setFilterUf(e.target.value)}
          className="rounded-md border border-[#DCE3EB] bg-white px-2.5 py-1.5 text-xs text-[#0A2540] focus:border-[#1677A8]"
        >
          <option value="ALL">Todos os estados ({availableUfs.length})</option>
          {availableUfs.map((uf) => {
            const st = BRAZIL_STATES.find((s) => s.uf === uf);
            return (
              <option key={uf} value={uf}>
                {uf} — {st?.name ?? uf}
              </option>
            );
          })}
        </select>

        <select
          aria-label="Filtrar por situação documental"
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className="rounded-md border border-[#DCE3EB] bg-white px-2.5 py-1.5 text-xs text-[#0A2540] focus:border-[#1677A8]"
        >
          <option value="ALL">Todas as situações documentais</option>
          {DOCUMENT_STATUS_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        {hasActiveFilter && (
          <button
            type="button"
            onClick={() => {
              setFilterClientId('ALL');
              setFilterUf('ALL');
              setFilterStatus('ALL');
            }}
            className="text-xs font-medium text-[#1677A8] hover:underline ml-auto"
          >
            {t.common.clearFilters}
          </button>
        )}
      </section>

      {/* Primary KPI strip (full-width row, single-elevation hairline dividers, tabular-nums) */}
      <section className="grid grid-cols-2 lg:grid-cols-4 rounded-lg border border-[#DCE3EB] bg-white divide-y lg:divide-y-0 lg:divide-x divide-[#DCE3EB]">
        <div className="p-5">
          <p className="text-xs font-medium text-[#687786]">Edificações cadastradas</p>
          <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-[#0A2540]">
            {filteredBuildings.length}
          </p>
          <p className="mt-1.5 text-xs text-[#687786] tabular-nums">
            {metrics.statesCovered} UF(s) · {metrics.regular} regularizada(s)
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-[#687786]">Área construída total</p>
          <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-[#0A2540]">
            {metrics.totalArea.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}
            <span className="text-sm font-normal text-[#687786] ml-1">m²</span>
          </p>
          <p className="mt-1.5 text-xs text-[#687786] tabular-nums">
            População est.: {metrics.totalPop.toLocaleString('pt-BR')} pessoas
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-[#687786]">Clientes / Usuários ativos</p>
          <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-[#0A2540]">
            {clients.length}
            <span className="text-base font-normal text-[#94A3B8] mx-1.5">/</span>
            {users.filter((u) => u.active).length}
          </p>
          <p className="mt-1.5 text-xs text-[#687786] tabular-nums">
            Limite licença: {activeOrg?.maxUsers ?? '—'} usuário(s)
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-[#687786]">Alertas documentais</p>
          <p
            className={`mt-2 text-3xl font-bold font-mono tabular-nums ${
              metrics.expired > 0
                ? 'text-[#B91C1C]'
                : metrics.expiring > 0
                ? 'text-[#B45309]'
                : 'text-[#15803D]'
            }`}
          >
            {metrics.expired + metrics.expiring}
          </p>
          <p className="mt-1.5 text-xs text-[#687786] tabular-nums">
            {metrics.expired} vencido(s) · {metrics.expiring} vencendo
          </p>
        </div>
      </section>

      {/* Quick operational indicators & module shortcuts */}
      <section className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="rounded-lg border border-[#DCE3EB] bg-white px-4 py-3.5">
          <p className="text-xs text-[#687786]">Alterações pendentes</p>
          <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-[#0A2540]">
            {metrics.pendingSync}
          </p>
          <p className="text-[11px] text-[#687786] mt-0.5">
            {metrics.conflicts > 0 ? `${metrics.conflicts} conflito(s)` : 'Sem conflitos'}
          </p>
        </div>
        <div className="rounded-lg border border-[#DCE3EB] bg-white px-4 py-3.5">
          <p className="text-xs text-[#687786]">Registros de auditoria</p>
          <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-[#0A2540]">
            {auditLogs.length}
          </p>
          <p className="text-[11px] text-[#687786] mt-0.5">Histórico preservado</p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('drawing-intelligence')}
          className="text-left rounded-lg border border-[#DCE3EB] bg-white px-4 py-3.5 hover:border-[#1677A8] transition-colors"
        >
          <p className="text-xs text-[#687786]">Plantas PDF &amp; CAD 2D</p>
          <p className="mt-1 text-sm font-semibold text-[#0A2540] flex items-center gap-1.5">
            <Compass className="w-4 h-4 text-[#1677A8]" />
            Abrir Estúdio
          </p>
          <p className="text-[11px] text-[#687786] mt-0.5">Calibração, snap e DXF</p>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('sygma-ai')}
          className="text-left rounded-lg border border-[#DCE3EB] bg-white px-4 py-3.5 hover:border-[#1677A8] transition-colors"
        >
          <p className="text-xs text-[#687786]">Auditoria de Projetos</p>
          <p className="mt-1 text-sm font-semibold text-[#0A2540] flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-[#1677A8]" />
            SYGMA AI
          </p>
          <p className="text-[11px] text-[#687786] mt-0.5">Análise normativa 27 UFs</p>
        </button>
      </section>

      {/* Charts: Distribution by UF & Occupancy Group */}
      <section className="grid lg:grid-cols-2 gap-6">
        <div className="rounded-lg border border-[#DCE3EB] bg-white p-5">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#DCE3EB]">
            <h3 className="text-sm font-semibold text-[#0A2540]">
              Área construída por estado (UF)
            </h3>
            <span className="text-xs text-[#687786] font-mono tabular-nums">m²</span>
          </div>

          {byStateBars.length === 0 ? (
            <div className="py-10 text-center">
              <Building2 className="w-6 h-6 text-[#94A3B8] mx-auto mb-2" />
              <p className="text-sm text-[#687786]">
                Cadastre edificações para visualizar a distribuição por estado.
              </p>
            </div>
          ) : (
            <div className="mt-4 space-y-3.5">
              {byStateBars.map((item) => {
                const st = BRAZIL_STATES.find((s) => s.uf === item.uf);
                const pct = Math.max(4, Math.round((item.area / maxAreaBar) * 100));
                return (
                  <div key={item.uf}>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-medium text-[#0A2540]">
                        {item.uf} · {st?.name ?? item.uf}{' '}
                        <span className="text-[#687786] font-normal">({st?.agency})</span>
                      </span>
                      <span className="font-mono tabular-nums text-[#0A2540]">
                        {item.area.toLocaleString('pt-BR')} m² · {item.count} un.
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-sm bg-[#F3F6F9] overflow-hidden">
                      <div
                        className="h-full bg-[#1677A8] rounded-sm transition-all duration-200"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-lg border border-[#DCE3EB] bg-white p-5">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#DCE3EB]">
            <h3 className="text-sm font-semibold text-[#0A2540]">
              Edificações por grupo de ocupação
            </h3>
            <span className="text-xs text-[#687786]">Confirmar decreto estadual</span>
          </div>

          {byOccupancyBars.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm text-[#687786]">Nenhuma edificação no filtro atual.</p>
            </div>
          ) : (
            <div className="mt-4 space-y-3.5">
              {byOccupancyBars.map((item) => {
                const pct = Math.max(6, Math.round((item.count / maxOccBar) * 100));
                return (
                  <div key={item.code}>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-medium text-[#0A2540] truncate pr-3">{item.label}</span>
                      <span className="font-mono tabular-nums text-[#0A2540] shrink-0">
                        {item.count} edif.
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-sm bg-[#F3F6F9] overflow-hidden">
                      <div
                        className="h-full bg-[#102B46] rounded-sm transition-all duration-200"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Bottom grid: License alerts + Recent audit activity */}
      <section className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 rounded-lg border border-[#DCE3EB] bg-white overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#DCE3EB] flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#0A2540]">
              AVCB / Licenças estaduais com atenção
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('buildings')}
              className="text-xs font-medium text-[#1677A8] hover:underline"
            >
              Ver todas
            </button>
          </div>

          {alertBuildings.length === 0 ? (
            <p className="px-5 py-8 text-sm text-[#687786]">
              Nenhuma edificação vencida ou próxima do vencimento no filtro atual.
            </p>
          ) : (
            <div className="divide-y divide-[#F1F5F9]">
              {alertBuildings.map((b) => {
                const client = clientMap.get(b.clientId);
                const meta = STATUS_META[b.documentStatus];
                return (
                  <div key={b.id} className="px-5 py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#0A2540] truncate">
                        <span className="font-mono text-xs text-[#687786] mr-1.5">{b.code}</span>
                        {b.name}
                      </p>
                      <p className="text-xs text-[#687786] truncate mt-0.5">
                        {client?.tradeName ?? 'Cliente'} · {b.city}/{b.state} ·{' '}
                        {b.licenseNomenclature || 'Licença estadual'}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className={`text-xs font-semibold ${meta.textClass}`}>{meta.label}</p>
                      <p className="text-xs font-mono tabular-nums text-[#687786] mt-0.5">
                        Validade: {formatDate(b.licenseExpiryDate)}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-6 rounded-lg border border-[#DCE3EB] bg-white overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#DCE3EB] flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#0A2540]">Atividades recentes</h3>
            <button
              type="button"
              onClick={() => onNavigate('backup')}
              className="text-xs font-medium text-[#1677A8] hover:underline"
            >
              Abrir auditoria
            </button>
          </div>

          {auditLogs.length === 0 ? (
            <p className="px-5 py-8 text-sm text-[#687786]">Nenhuma atividade registrada ainda.</p>
          ) : (
            <div className="divide-y divide-[#F1F5F9]">
              {auditLogs.slice(0, 7).map((log) => (
                <div key={log.id} className="px-5 py-3 flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-xs text-[#0A2540] leading-snug">{log.summary}</p>
                    <p className="text-[11px] text-[#687786] mt-0.5">
                      {log.actorName} · {log.action}
                    </p>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-[#687786] shrink-0">
                    {formatDateTime(log.timestamp)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
