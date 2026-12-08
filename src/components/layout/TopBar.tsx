import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Globe, LogOut, Menu, Moon, Search, Sun, Building } from 'lucide-react';
import { ROLE_METADATA } from '../../domain/permissions';
import type { ActiveRoute, Organization, PublicUser } from '../../domain/types';
import { LOCALE_OPTIONS, type LocaleCode, type TranslationDictionary } from '../../i18n/translations';
import { PWAInstallButton } from './PWAInstallButton';

interface TopBarProps {
  activeRoute: ActiveRoute;
  activeOrganization: Organization | null;
  organizations: Organization[];
  canSwitchOrg: boolean;
  onSwitchOrg: (orgId: string) => void;
  user: PublicUser;
  onLogout: () => void;
  onOpenSearch: () => void;
  onOpenMobileMenu: () => void;
  locale: LocaleCode;
  onChangeLocale: (locale: LocaleCode) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  t: TranslationDictionary;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeRoute,
  activeOrganization,
  organizations,
  canSwitchOrg,
  onSwitchOrg,
  user,
  onLogout,
  onOpenSearch,
  onOpenMobileMenu,
  locale,
  onChangeLocale,
  theme,
  onToggleTheme,
  t,
}) => {
  const [orgMenuOpen, setOrgMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const orgRef = useRef<HTMLDivElement>(null);
  const userRef = useRef<HTMLDivElement>(null);
  const langRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (orgRef.current && !orgRef.current.contains(target)) setOrgMenuOpen(false);
      if (userRef.current && !userRef.current.contains(target)) setUserMenuOpen(false);
      if (langRef.current && !langRef.current.contains(target)) setLangMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const routeLabelMap: Record<ActiveRoute, string> = {
    dashboard: t.nav.dashboard,
    'drawing-intelligence': t.nav.drawingIntelligence,
    'sygma-ai': t.nav.sygmaAi,
    'risk-assessment': t.nav.riskAssessment,
    organizations: t.nav.organizations,
    users: t.nav.users,
    clients: t.nav.clients,
    buildings: t.nav.buildings,
    backup: t.nav.backupAudit,
    manual: t.nav.manual,
  };

  const initials = user.fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <header className="sticky top-0 z-30 h-14 bg-white border-b border-[#DCE3EB] px-4 lg:px-6 flex items-center justify-between gap-4 no-print">
      {/* Zone 1: Breadcrumb & Mobile Menu */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Abrir menu lateral"
          className="lg:hidden p-2 -ml-1 text-[#0A2540] hover:bg-[#F3F6F9] rounded-md"
        >
          <Menu className="w-5 h-5" />
        </button>

        <nav aria-label="Localização atual" className="flex items-center gap-2 text-sm min-w-0">
          <div ref={orgRef} className="relative min-w-0">
            {canSwitchOrg && organizations.length > 1 ? (
              <button
                type="button"
                onClick={() => setOrgMenuOpen((v) => !v)}
                className="flex items-center gap-1.5 text-[#0A2540] font-semibold hover:text-[#1677A8] transition-colors whitespace-nowrap max-w-[200px] sm:max-w-[240px]"
                title={t.topbar.organization}
              >
                <Building className="w-3.5 h-3.5 text-[#687786] shrink-0" />
                <span className="truncate">{activeOrganization?.tradeName ?? 'Organização'}</span>
                <ChevronDown className="w-3.5 h-3.5 text-[#687786] shrink-0" />
              </button>
            ) : (
              <span className="flex items-center gap-1.5 text-[#0A2540] font-semibold whitespace-nowrap max-w-[200px] truncate">
                <Building className="w-3.5 h-3.5 text-[#687786] shrink-0" />
                <span className="truncate">{activeOrganization?.tradeName ?? 'Organização'}</span>
              </span>
            )}

            {orgMenuOpen && (
              <div className="absolute left-0 mt-2 w-72 rounded-lg border border-[#DCE3EB] bg-white py-1.5 shadow-lg z-40">
                <p className="px-3 py-1.5 text-[11px] font-medium text-[#687786] border-b border-[#DCE3EB]">
                  {t.topbar.organization}
                </p>
                {organizations
                  .filter((o) => o.active && !o.deletedAt)
                  .map((org) => {
                    const current = org.id === activeOrganization?.id;
                    return (
                      <button
                        key={org.id}
                        type="button"
                        onClick={() => {
                          setOrgMenuOpen(false);
                          if (!current) onSwitchOrg(org.id);
                        }}
                        className={`w-full px-3 py-2 text-left text-sm transition-colors flex items-center justify-between gap-2 ${
                          current
                            ? 'bg-[#F3F6F9] text-[#102B46] font-semibold'
                            : 'text-[#0A2540] hover:bg-[#F3F6F9]'
                        }`}
                      >
                        <span className="truncate">{org.tradeName}</span>
                        <span className="font-mono text-xs text-[#687786] shrink-0">
                          {org.state}
                        </span>
                      </button>
                    );
                  })}
              </div>
            )}
          </div>

          <span className="text-[#94A3B8] hidden sm:inline" aria-hidden="true">
            /
          </span>
          <span className="text-[#475569] font-medium truncate hidden sm:inline">
            {routeLabelMap[activeRoute]}
          </span>
        </nav>
      </div>

      {/* Zone 2: Global Search trigger */}
      <button
        type="button"
        onClick={onOpenSearch}
        className="hidden md:flex items-center justify-between gap-3 w-full max-w-xs px-3 py-1.5 rounded-md border border-[#DCE3EB] bg-[#F3F6F9]/70 text-xs text-[#687786] hover:border-[#1677A8] hover:text-[#0A2540] transition-colors whitespace-nowrap"
      >
        <span className="flex items-center gap-2 truncate">
          <Search className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{t.topbar.searchPlaceholder}</span>
        </span>
        <span className="font-mono text-[10px] text-[#687786] shrink-0">Ctrl+K</span>
      </button>

      {/* Zone 3: Language, PWA Install & User Profile */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        <button
          type="button"
          onClick={onOpenSearch}
          aria-label="Pesquisar"
          className="md:hidden p-2 text-[#475569] hover:text-[#0A2540] hover:bg-[#F3F6F9] rounded-md"
        >
          <Search className="w-4 h-4" />
        </button>

        <PWAInstallButton label={t.topbar.installApp} compact />

        {/* Day / Night theme toggle */}
        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'dark' ? t.topbar.lightMode : t.topbar.darkMode}
          aria-label={theme === 'dark' ? t.topbar.lightMode : t.topbar.darkMode}
          aria-pressed={theme === 'dark'}
          className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#475569] hover:text-[#0A2540] hover:bg-[#F3F6F9] rounded-md border border-[#DCE3EB] transition-colors whitespace-nowrap shrink-0"
        >
          {theme === 'dark' ? (
            <>
              <Sun className="w-3.5 h-3.5 text-[#FBBF24]" />
              <span className="hidden sm:inline">{t.topbar.lightMode}</span>
            </>
          ) : (
            <>
              <Moon className="w-3.5 h-3.5 text-[#1677A8]" />
              <span className="hidden sm:inline">{t.topbar.darkMode}</span>
            </>
          )}
        </button>

        {/* Language switcher */}
        <div ref={langRef} className="relative">
          <button
            type="button"
            onClick={() => setLangMenuOpen((v) => !v)}
            className="flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-[#475569] hover:text-[#0A2540] hover:bg-[#F3F6F9] rounded-md transition-colors whitespace-nowrap shrink-0"
            aria-label="Selecionar idioma"
          >
            <Globe className="w-3.5 h-3.5" />
            <span className="font-mono">
              {LOCALE_OPTIONS.find((l) => l.code === locale)?.short ?? 'PT-BR'}
            </span>
          </button>
          {langMenuOpen && (
            <div className="absolute right-0 mt-1.5 w-44 rounded-lg border border-[#DCE3EB] bg-white py-1 shadow-lg z-40">
              {LOCALE_OPTIONS.map((opt) => (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => {
                    onChangeLocale(opt.code);
                    setLangMenuOpen(false);
                  }}
                  className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between ${
                    opt.code === locale
                      ? 'bg-[#F3F6F9] font-semibold text-[#102B46]'
                      : 'text-[#475569] hover:bg-[#F3F6F9]'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span className="font-mono text-[10px] text-[#687786]">{opt.short}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* User profile dropdown */}
        <div ref={userRef} className="relative">
          <button
            type="button"
            onClick={() => setUserMenuOpen((v) => !v)}
            className="flex items-center gap-2 pl-1.5 pr-2 py-1 rounded-md hover:bg-[#F3F6F9] transition-colors whitespace-nowrap shrink-0"
          >
            <span className="w-7 h-7 rounded-md bg-[#102B46] text-white text-xs font-semibold flex items-center justify-center shrink-0">
              {initials || 'US'}
            </span>
            <span className="hidden xl:block text-left leading-tight">
              <span className="block text-xs font-semibold text-[#0A2540] max-w-[140px] truncate">
                {user.fullName}
              </span>
              <span className="block text-[11px] text-[#687786]">
                {ROLE_METADATA[user.role].shortLabel}
              </span>
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-[#687786] hidden sm:block" />
          </button>

          {userMenuOpen && (
            <div className="absolute right-0 mt-1.5 w-64 rounded-lg border border-[#DCE3EB] bg-white py-2 shadow-lg z-40">
              <div className="px-3.5 pb-2 border-b border-[#DCE3EB]">
                <p className="text-sm font-semibold text-[#0A2540] truncate">{user.fullName}</p>
                <p className="text-xs text-[#687786] truncate">{user.email}</p>
                <p className="text-xs text-[#1677A8] font-medium mt-1">
                  {ROLE_METADATA[user.role].label}
                </p>
                {user.professionalReg && (
                  <p className="text-[11px] font-mono text-[#687786] mt-0.5">
                    {user.professionalReg}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setUserMenuOpen(false);
                  onLogout();
                }}
                className="w-full mt-1 px-3.5 py-2 text-left text-sm text-[#B91C1C] hover:bg-[#FEF2F2] flex items-center gap-2 transition-colors"
              >
                <LogOut className="w-4 h-4" />
                <span>{t.topbar.signOut}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
