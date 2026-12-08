/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { AuthScreen } from './components/auth/AuthScreen';
import { GlobalSearchModal } from './components/layout/GlobalSearchModal';
import { Sidebar } from './components/layout/Sidebar';
import { TopBar } from './components/layout/TopBar';
import { Toast, type ToastMessage } from './components/ui/Toast';
import {
  getDatabaseOverviewCounts,
  listAuditLogs,
  listBuildings,
  listClients,
  listOrganizations,
  listSyncEvents,
  listUsers,
  recordLogout,
  switchActiveOrganization,
} from './core/services';
import { hasPermission } from './domain/permissions';
import type {
  ActiveRoute,
  AuditLog,
  Building,
  Client,
  DatabaseOverviewCounts,
  Organization,
  PublicUser,
  SessionState,
  SyncEvent,
} from './domain/types';
import { extractZodError } from './domain/validators';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { TRANSLATIONS, type LocaleCode } from './i18n/translations';
import { BackupAuditPage } from './pages/BackupAuditPage';
import { BuildingsPage } from './pages/BuildingsPage';
import { ClientsPage } from './pages/ClientsPage';
import { DashboardPage } from './pages/DashboardPage';
import { DrawingIntelligencePage } from './pages/DrawingIntelligencePage';
import { ManualPage } from './pages/ManualPage';
import { OrganizationsPage } from './pages/OrganizationsPage';
import { RiskAssessmentPage } from './pages/RiskAssessmentPage';
import { SygmaAiPage } from './pages/SygmaAiPage';
import { UsersPage } from './pages/UsersPage';

const PREF_LOCALE_KEY = 'sygma_ui_locale';
const PREF_SIDEBAR_KEY = 'sygma_ui_sidebar_collapsed';
const PREF_THEME_KEY = 'sygma_ui_theme';

type UiTheme = 'light' | 'dark';

function loadInitialLocale(): LocaleCode {
  try {
    const saved = localStorage.getItem(PREF_LOCALE_KEY);
    if (saved === 'pt-BR' || saved === 'pt-PT' || saved === 'es' || saved === 'en') {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return 'pt-BR';
}

function loadInitialTheme(): UiTheme {
  try {
    const saved = localStorage.getItem(PREF_THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore storage errors
  }
  return 'light';
}

export default function App() {
  const isOnline = useOnlineStatus();

  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [dbCounts, setDbCounts] = useState<DatabaseOverviewCounts>({
    organizations: 0,
    users: 0,
    clients: 0,
    buildings: 0,
    isEmpty: true,
  });

  // Session stays strictly in React memory (never written to localStorage/sessionStorage)
  const [session, setSession] = useState<SessionState | null>(null);
  const [activeRoute, setActiveRoute] = useState<ActiveRoute>('dashboard');
  const [riskTargetBuildingId, setRiskTargetBuildingId] = useState<string | null>(null);
  const [locale, setLocale] = useState<LocaleCode>(loadInitialLocale);
  const [theme, setTheme] = useState<UiTheme>(loadInitialTheme);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(PREF_SIDEBAR_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    root.style.colorScheme = theme;
    try {
      localStorage.setItem(PREF_THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  // Tenant-scoped data state hydrated directly from IndexedDB
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [archivedClients, setArchivedClients] = useState<Client[]>([]);
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [archivedBuildings, setArchivedBuildings] = useState<Building[]>([]);
  const [syncEvents, setSyncEvents] = useState<SyncEvent[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  const t = TRANSLATIONS[locale];

  const notify = useCallback((kind: ToastMessage['kind'], text: string) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToast({ id, kind, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const refreshOverviewCounts = useCallback(async () => {
    try {
      const counts = await getDatabaseOverviewCounts();
      setDbCounts(counts);
      setBootError(null);
    } catch (err) {
      setBootError(extractZodError(err));
    } finally {
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    void refreshOverviewCounts();
  }, [refreshOverviewCounts]);

  const loadWorkspaceData = useCallback(async (activeSession: SessionState) => {
    const canReadUsers = hasPermission(activeSession.user.role, 'user:read');
    const [orgs, usrs, allClients, allBuildings, syncs, logs, overview] = await Promise.all([
      listOrganizations(activeSession, false),
      canReadUsers ? listUsers(activeSession) : Promise.resolve<PublicUser[]>([]),
      listClients(activeSession, true),
      listBuildings(activeSession, true),
      listSyncEvents(activeSession),
      listAuditLogs(activeSession, 250),
      getDatabaseOverviewCounts(),
    ]);

    setOrganizations(orgs);
    setUsers(usrs);
    setClients(allClients.filter((c) => !c.deletedAt));
    setArchivedClients(allClients.filter((c) => !!c.deletedAt));
    setBuildings(allBuildings.filter((b) => !b.deletedAt));
    setArchivedBuildings(allBuildings.filter((b) => !!b.deletedAt));
    setSyncEvents(syncs);
    setAuditLogs(logs);
    setDbCounts(overview);
  }, []);

  useEffect(() => {
    if (!session) return;
    void loadWorkspaceData(session).catch((err) => {
      notify('error', extractZodError(err));
    });
  }, [session, loadWorkspaceData, notify]);

  // Global keyboard shortcut Ctrl+K / Cmd+K for search
  useEffect(() => {
    if (!session) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [session]);

  const handleChangeLocale = (next: LocaleCode) => {
    setLocale(next);
    try {
      localStorage.setItem(PREF_LOCALE_KEY, next);
    } catch {
      // ignore
    }
  };

  const handleToggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(PREF_SIDEBAR_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleSwitchOrg = async (targetOrgId: string) => {
    if (!session) return;
    try {
      const nextSession = await switchActiveOrganization(session, targetOrgId);
      setSession(nextSession);
      const target = organizations.find((o) => o.id === targetOrgId);
      notify('info', `Organização ativa alterada para "${target?.tradeName ?? 'selecionada'}".`);
    } catch (err) {
      notify('error', extractZodError(err));
    }
  };

  const handleLogout = async () => {
    if (session) {
      await recordLogout(session).catch(() => undefined);
    }
    setSession(null);
    setActiveRoute('dashboard');
    await refreshOverviewCounts();
  };

  const activeOrg = useMemo(
    () => organizations.find((o) => o.id === session?.activeOrganizationId) ?? null,
    [organizations, session]
  );

  const pendingSyncCount = useMemo(
    () => syncEvents.filter((s) => s.state === 'PENDING_SYNC').length,
    [syncEvents]
  );

  const conflictCount = useMemo(
    () => syncEvents.filter((s) => s.state === 'CONFLICT').length,
    [syncEvents]
  );

  const hasDemoRecords = useMemo(
    () =>
      clients.some((c) => c.isDemo) ||
      buildings.some((b) => b.isDemo) ||
      organizations.some((o) => o.isDemo),
    [clients, buildings, organizations]
  );

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#102B46] text-white p-6">
        <div className="text-center space-y-2">
          <p className="text-base font-display font-bold tracking-tight">
            SYGMA FIRE COMPLIANCE AI
          </p>
          <p className="text-xs text-[#CBD5E1]">{t.common.loading}</p>
        </div>
      </div>
    );
  }

  if (bootError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F3F6F9] p-6">
        <div className="max-w-md rounded-lg border border-[#B91C1C]/30 bg-white p-6 space-y-3">
          <h1 className="text-lg font-bold text-[#991B1B]">
            Erro ao inicializar o armazenamento local
          </h1>
          <p className="text-sm text-[#475569]">{bootError}</p>
          <button
            type="button"
            onClick={() => void refreshOverviewCounts()}
            className="rounded-md bg-[#1677A8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#102B46]"
          >
            Tentar novamente
          </button>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <AuthScreen
        counts={dbCounts}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onAuthenticated={(newSession) => {
          setSession(newSession);
          setActiveRoute('dashboard');
          notify('success', `Bem-vindo(a), ${newSession.user.fullName}.`);
        }}
      />
    );
  }

  const canReadUsers = hasPermission(session.user.role, 'user:read');
  const canSwitchOrg = hasPermission(session.user.role, 'org:switch');

  return (
    <div className="min-h-screen flex bg-[#F3F6F9] text-[#0A2540]">
      <Sidebar
        activeRoute={activeRoute}
        onNavigate={(route) => setActiveRoute(route)}
        collapsed={sidebarCollapsed}
        onToggleCollapse={handleToggleSidebar}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        isOnline={isOnline}
        pendingSyncCount={pendingSyncCount}
        conflictCount={conflictCount}
        t={t}
        counts={{
          organizations: organizations.length,
          users: users.length,
          clients: clients.length,
          buildings: buildings.length,
        }}
        canReadUsers={canReadUsers}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar
          activeRoute={activeRoute}
          activeOrganization={activeOrg}
          organizations={organizations}
          canSwitchOrg={canSwitchOrg}
          onSwitchOrg={(id) => void handleSwitchOrg(id)}
          user={session.user}
          onLogout={() => void handleLogout()}
          onOpenSearch={() => setSearchOpen(true)}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          locale={locale}
          onChangeLocale={handleChangeLocale}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          t={t}
        />

        {!isOnline && (
          <div
            role="status"
            className="bg-[#FEF3C7] border-b border-[#F59E0B]/40 px-4 lg:px-6 py-2 text-xs text-[#92400E] flex items-center gap-2 no-print"
          >
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span>
              <strong>Modo Offline ativo</strong> — todas as alterações estão sendo salvas
              localmente no dispositivo com segurança.
            </span>
          </div>
        )}

        <main
          className={`flex-1 w-full mx-auto ${
            activeRoute === 'sygma-ai' ||
            activeRoute === 'drawing-intelligence' ||
            activeRoute === 'risk-assessment'
              ? 'p-3 sm:p-4 lg:p-5 max-w-[1680px]'
              : 'p-4 sm:p-6 lg:p-8 max-w-[1400px]'
          }`}
        >
          {activeRoute === 'dashboard' && (
            <DashboardPage
              activeOrg={activeOrg}
              organizations={organizations}
              users={users}
              clients={clients}
              buildings={buildings}
              auditLogs={auditLogs}
              syncEvents={syncEvents}
              user={session.user}
              onNavigate={setActiveRoute}
              t={t}
            />
          )}

          {activeRoute === 'drawing-intelligence' && (
            <DrawingIntelligencePage session={session} />
          )}

          {activeRoute === 'sygma-ai' && (
            <SygmaAiPage
              session={session}
              activeOrg={activeOrg}
              clients={clients}
              buildings={buildings}
              isOnline={isOnline}
              onNotify={notify}
            />
          )}

          {activeRoute === 'risk-assessment' && (
            <RiskAssessmentPage
              session={session}
              activeOrg={activeOrg}
              clients={clients}
              buildings={buildings}
              initialSelectedBuildingId={riskTargetBuildingId}
              onClearInitialBuilding={() => setRiskTargetBuildingId(null)}
              onNotify={notify}
              t={t}
            />
          )}

          {activeRoute === 'organizations' && (
            <OrganizationsPage
              session={session}
              organizations={organizations}
              onRefresh={() => loadWorkspaceData(session)}
              onSwitchOrg={handleSwitchOrg}
              onNotify={notify}
              t={t}
            />
          )}

          {activeRoute === 'users' && canReadUsers && (
            <UsersPage
              session={session}
              activeOrg={activeOrg}
              users={users}
              onRefresh={() => loadWorkspaceData(session)}
              onNotify={notify}
              t={t}
            />
          )}

          {activeRoute === 'clients' && (
            <ClientsPage
              session={session}
              clients={clients}
              archivedClients={archivedClients}
              buildings={buildings}
              onRefresh={() => loadWorkspaceData(session)}
              onNotify={notify}
              t={t}
            />
          )}

          {activeRoute === 'buildings' && (
            <BuildingsPage
              session={session}
              activeOrg={activeOrg}
              clients={clients}
              buildings={buildings}
              archivedBuildings={archivedBuildings}
              auditLogs={auditLogs}
              onRefresh={() => loadWorkspaceData(session)}
              onNotify={notify}
              onOpenRiskAssessment={(buildingId) => {
                setRiskTargetBuildingId(buildingId);
                setActiveRoute('risk-assessment');
              }}
              t={t}
            />
          )}


          {activeRoute === 'backup' && (
            <BackupAuditPage
              session={session}
              isOnline={isOnline}
              syncEvents={syncEvents}
              auditLogs={auditLogs}
              hasDemoRecords={hasDemoRecords}
              onRefresh={() => loadWorkspaceData(session)}
              onNotify={notify}
              t={t}
            />
          )}

          {activeRoute === 'manual' && (
            <ManualPage
              activeOrg={activeOrg}
              user={session.user}
              onNotify={notify}
              t={t}
            />
          )}
        </main>

        <footer className="border-t border-[#DCE3EB] bg-white px-4 lg:px-8 py-3 text-[11px] text-[#687786] flex flex-wrap items-center justify-between gap-2 no-print">
          <span>
            © {new Date().getFullYear()} SYGMA AIS — Artificial Intelligence Systems · Direção
            técnica: Prof. Sérgio Araújo
          </span>
          <span>SYGMA FIRE COMPLIANCE AI · Brasil</span>
        </footer>
      </div>

      <GlobalSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onNavigate={(route) => setActiveRoute(route)}
        organizations={organizations}
        users={users}
        clients={clients}
        buildings={buildings}
      />

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
