import React from 'react';
import {
  BookOpen,
  Building2,
  ChevronLeft,
  ChevronRight,
  Compass,
  DatabaseBackup,
  LayoutDashboard,
  Network,
  ShieldAlert,
  Sparkles,
  Users,
  Briefcase,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { BRAND_ASSETS } from '../../config/media';
import type { ActiveRoute } from '../../domain/types';
import type { TranslationDictionary } from '../../i18n/translations';
import { SafeImage } from '../ui/SafeImage';

interface SidebarProps {
  activeRoute: ActiveRoute;
  onNavigate: (route: ActiveRoute) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  isOnline: boolean;
  pendingSyncCount: number;
  conflictCount: number;
  t: TranslationDictionary;
  counts: {
    organizations: number;
    users: number;
    clients: number;
    buildings: number;
  };
  canReadUsers: boolean;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeRoute,
  onNavigate,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  isOnline,
  pendingSyncCount,
  conflictCount,
  t,
  counts,
  canReadUsers,
}) => {
  const activeItems: Array<{
    route: ActiveRoute;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
    hidden?: boolean;
  }> = [
    { route: 'dashboard', label: t.nav.dashboard, icon: LayoutDashboard },
    { route: 'drawing-intelligence', label: t.nav.drawingIntelligence, icon: Compass },
    { route: 'sygma-ai', label: t.nav.sygmaAi, icon: Sparkles },
    { route: 'risk-assessment', label: t.nav.riskAssessment, icon: ShieldAlert },
    { route: 'clients', label: t.nav.clients, icon: Briefcase, count: counts.clients },
    { route: 'buildings', label: t.nav.buildings, icon: Building2, count: counts.buildings },
    { route: 'organizations', label: t.nav.organizations, icon: Network, count: counts.organizations },
    { route: 'users', label: t.nav.users, icon: Users, count: counts.users, hidden: !canReadUsers },
  ];

  const governanceItems: Array<{
    route: ActiveRoute;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { route: 'backup', label: t.nav.backupAudit, icon: DatabaseBackup },
    { route: 'manual', label: t.nav.manual, icon: BookOpen },
  ];

  const handleSelect = (route: ActiveRoute) => {
    onNavigate(route);
    onCloseMobile();
  };

  const renderNavButton = (item: {
    route: ActiveRoute;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }) => {
    const Icon = item.icon;
    const isActive = activeRoute === item.route;
    return (
      <button
        key={item.route}
        type="button"
        onClick={() => handleSelect(item.route)}
        title={collapsed ? item.label : undefined}
        aria-current={isActive ? 'page' : undefined}
        className={`w-full flex items-center ${
          collapsed ? 'justify-center px-2' : 'justify-between px-3'
        } py-2.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
          isActive
            ? 'bg-[#1677A8] text-white'
            : 'text-[#CBD5E1] hover:bg-white/8 hover:text-white'
        }`}
      >
        <span className="flex items-center gap-3 min-w-0">
          <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-[#00B4D8]'}`} />
          {!collapsed && <span className="truncate">{item.label}</span>}
        </span>
        {!collapsed && typeof item.count === 'number' && (
          <span
            className={`font-mono text-xs tabular-nums ml-2 shrink-0 ${
              isActive ? 'text-white/90' : 'text-[#94A3B8]'
            }`}
          >
            {item.count}
          </span>
        )}
      </button>
    );
  };

  const content = (
    <div className="flex h-full flex-col bg-[#102B46] text-white select-none">
      {/* Brand header using official Logo_SYGMA_SMS_III_reduzido_4.jpg & fire-cog.png */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-4 border-b border-white/10 bg-[#0A2540]">
        {collapsed ? (
          <button
            type="button"
            onClick={() => handleSelect('dashboard')}
            className="mx-auto flex items-center justify-center rounded-md p-1 hover:bg-white/10 transition-colors"
            title="SYGMA FIRE COMPLIANCE AI"
          >
            <SafeImage
              src={BRAND_ASSETS.icon}
              alt="SYGMA Fire Compliance AI"
              className="w-8 h-8 object-contain"
              loading="eager"
            />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => handleSelect('dashboard')}
            className="flex items-center gap-2.5 min-w-0 text-left"
          >
            <SafeImage
              src={BRAND_ASSETS.icon}
              alt="Ícone SYGMA Fire"
              className="w-8 h-8 object-contain shrink-0"
              loading="eager"
            />
            <div className="min-w-0">
              <div className="h-6 flex items-center overflow-hidden rounded-sm">
                <SafeImage
                  src={BRAND_ASSETS.logo}
                  alt="Logotipo SYGMA SMS"
                  className="h-6 w-auto object-contain"
                  loading="eager"
                />
              </div>
              <p className="text-[10.5px] font-medium text-[#94A3B8] truncate tracking-wide mt-0.5">
                Fire Compliance AI
              </p>
            </div>
          </button>
        )}

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Fechar menu"
          className="lg:hidden p-1.5 text-[#CBD5E1] hover:text-white rounded"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Primary navigation */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-6" aria-label="Navegação principal">
        <div>
          {!collapsed && (
            <p className="px-3 mb-2 text-[11px] font-medium text-[#94A3B8]">
              {t.nav.groupActive}
            </p>
          )}
          <div className="space-y-1">
            {activeItems.filter((i) => !i.hidden).map(renderNavButton)}
          </div>
        </div>

        <div className="pt-4 border-t border-white/10">
          {!collapsed && (
            <p className="px-3 mb-2 text-[11px] font-medium text-[#94A3B8]">
              {t.nav.groupGovernance}
            </p>
          )}
          <div className="space-y-1">{governanceItems.map(renderNavButton)}</div>
        </div>
      </nav>

      {/* Real offline-first connectivity & sync queue status (Prompt §20) */}
      <div className="border-t border-white/10 px-3 py-3 bg-[#0A2540]/70 space-y-2.5">
        <button
          type="button"
          onClick={() => handleSelect('backup')}
          className={`w-full flex items-center ${
            collapsed ? 'justify-center' : 'justify-between'
          } gap-2 text-xs text-[#CBD5E1] hover:text-white transition-colors`}
          title={
            isOnline
              ? `${t.topbar.online} · ${pendingSyncCount} ${t.topbar.pendingSync}`
              : `${t.topbar.offline} · ${pendingSyncCount} ${t.topbar.pendingSync}`
          }
        >
          <span className="flex items-center gap-2 min-w-0">
            {isOnline ? (
              <Wifi className="w-3.5 h-3.5 text-[#00B4D8] shrink-0" />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
            )}
            {!collapsed && (
              <span className="truncate">
                {isOnline ? t.topbar.online : t.topbar.offline}
                {' · '}
                {conflictCount > 0
                  ? `${conflictCount} conflito(s)`
                  : pendingSyncCount > 0
                  ? `${pendingSyncCount} fila`
                  : 'Local OK'}
              </span>
            )}
          </span>
        </button>

        <button
          type="button"
          onClick={onToggleCollapse}
          className="hidden lg:flex w-full items-center justify-center gap-2 rounded-md border border-white/15 py-1.5 text-xs text-[#CBD5E1] hover:bg-white/10 hover:text-white transition-colors"
          aria-label={collapsed ? t.nav.expand : t.nav.collapse}
        >
          {collapsed ? (
            <ChevronRight className="w-3.5 h-3.5" />
          ) : (
            <>
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>{t.nav.collapse}</span>
            </>
          )}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop collapsible sidebar */}
      <aside
        className={`hidden lg:block shrink-0 border-r border-[#0A2540] transition-[width] duration-150 no-print ${
          collapsed ? 'w-[68px]' : 'w-[252px]'
        }`}
      >
        <div className="sticky top-0 h-screen">{content}</div>
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden no-print">
          <div
            className="fixed inset-0 bg-[#0A2540]/60"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[264px] max-w-[85vw] h-full shadow-2xl">
            {content}
          </aside>
        </div>
      )}
    </>
  );
};
