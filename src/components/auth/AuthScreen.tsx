import React, { useState } from 'react';
import { ArrowRight, Database, Eye, EyeOff, Lock, Moon, ShieldCheck, Sun } from 'lucide-react';
import { BRAZIL_STATES } from '../../config/brazilNorms';
import { BRAND_ASSETS, TECHNICAL_MEDIA } from '../../config/media';
import { authenticateUser, bootstrapFirstRun } from '../../core/services';
import { LICENSE_TIER_INFO } from '../../domain/permissions';
import type { DatabaseOverviewCounts, LicenseTier, SessionState } from '../../domain/types';
import { extractZodError, formatBrazilianTaxId } from '../../domain/validators';
import { SafeImage } from '../ui/SafeImage';

interface AuthScreenProps {
  counts: DatabaseOverviewCounts;
  onAuthenticated: (session: SessionState) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  counts,
  onAuthenticated,
  theme,
  onToggleTheme,
}) => {
  const isFirstRun = counts.isEmpty;

  // Login state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  // First-run setup/claim state (no hardcoded password — user chooses their own)
  const [orgTradeName, setOrgTradeName] = useState('SYGMA Engenharia Contra Incêndio');
  const [orgLegalName, setOrgLegalName] = useState('SYGMA Engenharia e Consultoria Ltda.');
  const [orgCode, setOrgCode] = useState('SYG-001');
  const [orgTaxId, setOrgTaxId] = useState('');
  const [orgCity, setOrgCity] = useState('São Paulo');
  const [orgState, setOrgState] = useState('SP');
  const [licenseTier, setLicenseTier] = useState<LicenseTier>('ENGINEERING_OFFICE');
  const [adminFullName, setAdminFullName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminProfReg, setAdminProfReg] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminPasswordConfirm, setAdminPasswordConfirm] = useState('');
  const [seedDemoData, setSeedDemoData] = useState(true);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const session = await authenticateUser(loginEmail, loginPassword);
      onAuthenticated(session);
    } catch (err) {
      setError(extractZodError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (adminPassword !== adminPasswordConfirm) {
      setError('A confirmação de senha não confere.');
      return;
    }
    setBusy(true);
    try {
      const session = await bootstrapFirstRun({
        orgTradeName,
        orgLegalName,
        orgCode,
        orgTaxId,
        orgCity,
        orgState,
        licenseTier,
        adminFullName,
        adminEmail,
        adminProfessionalReg: adminProfReg,
        adminPassword,
        seedDemoData,
      });
      onAuthenticated(session);
    } catch (err) {
      setError(extractZodError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-[#F3F6F9]">
      {/* Left technical identity showcase (Navy #102B46 + official Portuguese photograph) */}
      <section className="relative lg:col-span-5 xl:col-span-6 bg-[#102B46] text-white flex flex-col justify-between overflow-hidden min-h-[280px] lg:min-h-screen">
        <SafeImage
          src={TECHNICAL_MEDIA.industrialInspectionPt.src}
          alt={TECHNICAL_MEDIA.industrialInspectionPt.alt}
          loading="eager"
          className="absolute inset-0 w-full h-full object-cover object-center opacity-40"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-[#0A2540] via-[#102B46]/75 to-[#0A2540]/85"
          aria-hidden="true"
        />

        <div className="relative z-10 p-6 sm:p-10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <SafeImage
              src={BRAND_ASSETS.icon}
              alt="Ícone oficial fire-cog"
              loading="eager"
              className="w-10 h-10 object-contain"
            />
            <SafeImage
              src={BRAND_ASSETS.logo}
              alt="Logotipo SYGMA SMS"
              loading="eager"
              className="h-9 w-auto object-contain rounded-sm"
            />
          </div>
          <span className="text-xs font-mono text-[#CBD5E1] hidden sm:inline">
            Engenharia · Brasil
          </span>
        </div>

        <div className="relative z-10 p-6 sm:p-10 lg:pb-12 max-w-xl">
          <p className="text-xs font-medium text-[#00B4D8] tracking-wide">
            SYGMA AIS · Artificial Intelligence Systems
          </p>
          <h1 className="mt-2 text-2xl sm:text-4xl font-bold tracking-tight leading-tight text-white">
            SYGMA FIRE COMPLIANCE AI
          </h1>
          <p className="mt-3 text-sm sm:text-base text-[#CBD5E1] leading-relaxed">
            Plataforma profissional offline-first para Engenharia de Segurança Contra Incêndios,
            conformidade documental estadual (26 estados e DF) e gestão técnica de edificações.
          </p>

          <dl className="mt-8 pt-6 border-t border-white/15 grid grid-cols-3 gap-4 text-left">
            <div>
              <dt className="text-[11px] text-[#94A3B8]">Operação</dt>
              <dd className="text-sm font-semibold text-white mt-0.5">Armazenamento local</dd>
            </div>
            <div>
              <dt className="text-[11px] text-[#94A3B8]">Segurança</dt>
              <dd className="text-sm font-semibold text-white mt-0.5">Acesso criptografado</dd>
            </div>
            <div>
              <dt className="text-[11px] text-[#94A3B8]">Integridade</dt>
              <dd className="text-sm font-semibold text-white mt-0.5">Backup verificado</dd>
            </div>
          </dl>

          <p className="mt-6 text-xs text-[#94A3B8]">
            Direção técnica: Prof. Sérgio Araújo · Brasil
          </p>
        </div>
      </section>

      {/* Right panel: First-run admin setup OR Login */}
      <section className="relative lg:col-span-7 xl:col-span-6 flex items-center justify-center p-6 sm:p-10 lg:p-12">
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Ativar Modo Dia' : 'Ativar Modo Noite'}
          aria-pressed={theme === 'dark'}
          className="absolute top-4 right-4 sm:top-6 sm:right-6 inline-flex items-center gap-1.5 rounded-md border border-[#DCE3EB] bg-white px-3 py-1.5 text-xs font-medium text-[#0A2540] hover:bg-[#F3F6F9] transition-colors"
        >
          {theme === 'dark' ? (
            <>
              <Sun className="w-3.5 h-3.5 text-[#FBBF24]" />
              <span>Modo Dia</span>
            </>
          ) : (
            <>
              <Moon className="w-3.5 h-3.5 text-[#1677A8]" />
              <span>Modo Noite</span>
            </>
          )}
        </button>
        <div className="w-full max-w-lg bg-white border border-[#DCE3EB] rounded-lg p-6 sm:p-8">
          {isFirstRun ? (
            <>
              <div className="flex items-center gap-2 text-xs font-medium text-[#1677A8]">
                <ShieldCheck className="w-4 h-4" />
                <span>Configuração inicial da instalação local</span>
              </div>
              <h2 className="mt-2 text-xl sm:text-2xl font-bold text-[#0A2540]">
                Criar Organização e Administrador
              </h2>
              <p className="mt-1.5 text-sm text-[#687786] leading-relaxed">
                Nenhum usuário foi encontrado neste dispositivo. Defina sua organização inicial e a
                senha da conta administradora — os dados ficam salvos localmente no dispositivo com
                proteção criptográfica.
              </p>

              <form onSubmit={handleBootstrap} className="mt-6 space-y-5">
                {error && (
                  <div
                    role="alert"
                    className="rounded-md border border-[#B91C1C]/30 bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]"
                  >
                    {error}
                  </div>
                )}

                <fieldset className="space-y-3">
                  <legend className="text-xs font-semibold text-[#102B46] pb-1 border-b border-[#DCE3EB] w-full">
                    1. Organização inicial
                  </legend>
                  <div className="grid sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-[#0A2540] mb-1">
                        Nome fantasia *
                      </label>
                      <input
                        type="text"
                        required
                        value={orgTradeName}
                        onChange={(e) => setOrgTradeName(e.target.value)}
                        className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm text-[#0A2540] focus:border-[#1677A8]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#0A2540] mb-1">
                        Código *
                      </label>
                      <input
                        type="text"
                        required
                        value={orgCode}
                        onChange={(e) => setOrgCode(e.target.value.toUpperCase())}
                        className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm font-mono text-[#0A2540] focus:border-[#1677A8]"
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
                        value={orgLegalName}
                        onChange={(e) => setOrgLegalName(e.target.value)}
                        className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm text-[#0A2540] focus:border-[#1677A8]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#0A2540] mb-1">
                        CNPJ (opcional)
                      </label>
                      <input
                        type="text"
                        value={orgTaxId}
                        onChange={(e) => setOrgTaxId(formatBrazilianTaxId(e.target.value))}
                        placeholder="00.000.000/0001-00"
                        className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm font-mono text-[#0A2540] focus:border-[#1677A8]"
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
                        value={orgCity}
                        onChange={(e) => setOrgCity(e.target.value)}
                        className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm text-[#0A2540] focus:border-[#1677A8]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#0A2540] mb-1">UF *</label>
                      <select
                        value={orgState}
                        onChange={(e) => setOrgState(e.target.value)}
                        className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm text-[#0A2540] bg-white focus:border-[#1677A8]"
                      >
                        {BRAZIL_STATES.map((st) => (
                          <option key={st.uf} value={st.uf}>
                            {st.uf} — {st.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#0A2540] mb-1">
                        Licença
                      </label>
                      <select
                        value={licenseTier}
                        onChange={(e) => setLicenseTier(e.target.value as LicenseTier)}
                        className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm text-[#0A2540] bg-white focus:border-[#1677A8]"
                      >
                        {(Object.keys(LICENSE_TIER_INFO) as LicenseTier[]).map((tier) => (
                          <option key={tier} value={tier}>
                            {LICENSE_TIER_INFO[tier].label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </fieldset>

                <fieldset className="space-y-3">
                  <legend className="text-xs font-semibold text-[#102B46] pb-1 border-b border-[#DCE3EB] w-full">
                    2. Conta Administradora (ADMIN)
                  </legend>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#0A2540] mb-1">
                        Nome completo *
                      </label>
                      <input
                        type="text"
                        required
                        value={adminFullName}
                        onChange={(e) => setAdminFullName(e.target.value)}
                        placeholder="Ex.: Prof. Sérgio Araújo"
                        className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm text-[#0A2540] focus:border-[#1677A8]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#0A2540] mb-1">
                        CREA / CAU (opcional)
                      </label>
                      <input
                        type="text"
                        value={adminProfReg}
                        onChange={(e) => setAdminProfReg(e.target.value)}
                        placeholder="Ex.: CREA-SP 000000"
                        className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm font-mono text-[#0A2540] focus:border-[#1677A8]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#0A2540] mb-1">
                      E-mail de acesso *
                    </label>
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      placeholder="engenheiro@empresa.com.br"
                      className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm text-[#0A2540] focus:border-[#1677A8]"
                    />
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#0A2540] mb-1">
                        Senha (mín. 8 caracteres) *
                      </label>
                      <div className="relative">
                        <input
                          type={showPass ? 'text' : 'password'}
                          required
                          minLength={8}
                          autoComplete="new-password"
                          value={adminPassword}
                          onChange={(e) => setAdminPassword(e.target.value)}
                          className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 pr-9 text-sm text-[#0A2540] focus:border-[#1677A8]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPass((v) => !v)}
                          aria-label={showPass ? 'Ocultar senha' : 'Mostrar senha'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#687786] hover:text-[#0A2540]"
                        >
                          {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#0A2540] mb-1">
                        Confirmar senha *
                      </label>
                      <input
                        type={showPass ? 'text' : 'password'}
                        required
                        minLength={8}
                        autoComplete="new-password"
                        value={adminPasswordConfirm}
                        onChange={(e) => setAdminPasswordConfirm(e.target.value)}
                        className="w-full rounded-md border border-[#DCE3EB] px-3 py-2 text-sm text-[#0A2540] focus:border-[#1677A8]"
                      />
                    </div>
                  </div>
                </fieldset>

                <label className="flex items-start gap-2.5 rounded-md border border-[#DCE3EB] bg-[#F3F6F9] p-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={seedDemoData}
                    onChange={(e) => setSeedDemoData(e.target.checked)}
                    className="mt-0.5 rounded border-[#94A3B8] text-[#1677A8]"
                  />
                  <span className="text-xs text-[#475569] leading-relaxed">
                    <strong className="text-[#0A2540]">
                      Carregar dados fictícios de demonstração [DEMO]
                    </strong>{' '}
                    (1 organização filial, 5 clientes e 6 edificações em SP/MG/RJ/BA/PR — claramente
                    sinalizados como fictícios e removíveis em 1 clique em Backup &amp; Auditoria).
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full flex items-center justify-center gap-2 rounded-md bg-[#1677A8] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#102B46] transition-colors disabled:opacity-50"
                >
                  <span>{busy ? 'Inicializando base local...' : 'Inicializar plataforma e entrar'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 text-xs font-medium text-[#1677A8]">
                <Lock className="w-4 h-4" />
                <span>Autenticação local segura</span>
              </div>
              <h2 className="mt-2 text-2xl font-bold text-[#0A2540]">Entrar na plataforma</h2>
              <p className="mt-1.5 text-sm text-[#687786]">
                Sua sessão permanece ativa apenas enquanto a janela estiver aberta. Todos os seus
                cadastros e plantas ficam salvos localmente neste dispositivo.
              </p>

              {/* Persisted DB aggregate counts (zero PII) */}
              <div className="mt-4 flex items-center gap-2.5 text-xs text-[#475569] border border-[#DCE3EB] rounded-md px-3.5 py-2.5 bg-[#F3F6F9]">
                <Database className="w-4 h-4 text-[#1677A8] shrink-0" />
                <span className="tabular-nums">
                  Base local ativa: <strong>{counts.organizations}</strong> org(s) ·{' '}
                  <strong>{counts.users}</strong> usuário(s) · <strong>{counts.clients}</strong>{' '}
                  cliente(s) · <strong>{counts.buildings}</strong> edificação(ões)
                </span>
              </div>

              <form onSubmit={handleLogin} className="mt-6 space-y-4">
                {error && (
                  <div
                    role="alert"
                    className="rounded-md border border-[#B91C1C]/30 bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]"
                  >
                    {error}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">
                    E-mail cadastrado
                  </label>
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="engenheiro@empresa.com.br"
                    className="w-full rounded-md border border-[#DCE3EB] px-3 py-2.5 text-sm text-[#0A2540] focus:border-[#1677A8]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#0A2540] mb-1">Senha</label>
                  <div className="relative">
                    <input
                      type={showPass ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      className="w-full rounded-md border border-[#DCE3EB] px-3 py-2.5 pr-10 text-sm text-[#0A2540] focus:border-[#1677A8]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      aria-label={showPass ? 'Ocultar senha' : 'Mostrar senha'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#687786] hover:text-[#0A2540]"
                    >
                      {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full flex items-center justify-center gap-2 rounded-md bg-[#1677A8] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#102B46] transition-colors disabled:opacity-50"
                >
                  <span>{busy ? 'Verificando credenciais...' : 'Entrar'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              <p className="mt-6 pt-4 border-t border-[#DCE3EB] text-xs text-[#687786] leading-relaxed">
                Verificação de senha executada localmente no dispositivo, mesmo sem internet. Caso
                tenha esquecido a senha em ambiente local, limpe os dados do site no navegador para
                reinicializar ou restaure uma cópia de segurança autorizada.
              </p>
            </>
          )}
        </div>
      </section>
    </div>
  );
};
