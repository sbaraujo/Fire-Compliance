import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Briefcase, Building2, MapPin, Network, Search, ShieldAlert, Users, X } from 'lucide-react';
import { BRAZIL_STATES } from '../../config/brazilNorms';
import type { ActiveRoute, Building, Client, Organization, PublicUser } from '../../domain/types';

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (route: ActiveRoute, queryHint?: string) => void;
  organizations: Organization[];
  users: PublicUser[];
  clients: Client[];
  buildings: Building[];
}

interface SearchHit {
  id: string;
  group: 'Módulos' | 'Edificações' | 'Clientes' | 'Usuários' | 'Organizações' | 'Jurisdições (UF)' | 'Manual';
  title: string;
  subtitle: string;
  route: ActiveRoute;
}

const MANUAL_TOPICS = [
  { id: 'cap-1', title: 'Cap. 1 — Apresentação e Primeiros Passos', sub: 'Visão geral da plataforma' },
  { id: 'cap-2', title: 'Cap. 2 — Instalação no Dispositivo e Uso Offline', sub: 'Windows, Chrome, Edge, iOS Safari' },
  { id: 'cap-3', title: 'Cap. 3 — Acesso, Contas e Perfis de Permissão', sub: 'Login seguro e 5 níveis de acesso' },
  { id: 'cap-4', title: 'Cap. 4 — Organizações, Clientes e Edificações', sub: 'Cadastros, reformas, anexos e Passaporte Digital' },
  { id: 'cap-5', title: 'Cap. 5 — Importação de Plantas PDF, DXF e Imagens', sub: 'Classificação A–E, páginas e textos semânticos' },
  { id: 'cap-6', title: 'Cap. 6 — Calibração de Escala e Medições', sub: '4 métodos, 5 unidades e conferência de cotas' },
  { id: 'cap-7', title: 'Cap. 7 — Editor CAD 2D, Cobertura e Rotas de Fuga', sub: 'Desenho, snap, símbolos, Dijkstra e exportação DXF' },
  { id: 'cap-8', title: 'Cap. 8 — SYGMA AI · Análise Inteligente de Projetos', sub: 'Auditoria técnica e cruzamento de memoriais' },
  { id: 'cap-9', title: 'Cap. 9 — Backup, Restauração e Privacidade (LGPD)', sub: 'Exportação verificada e histórico de auditoria' },
  { id: 'cap-10', title: 'Cap. 10 — Dúvidas Frequentes e Verificação de Qualidade', sub: 'Solução rápida de problemas' },
];

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  open,
  onClose,
  onNavigate,
  organizations,
  users,
  clients,
  buildings,
}) => {
  const [term, setTerm] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setTerm('');
      window.setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const hits = useMemo<SearchHit[]>(() => {
    const q = term.trim().toLowerCase();
    const out: SearchHit[] = [];

    if (
      !q ||
      'avaliacao avaliacão risco incendio matriz 5x5 laudo pdf conformidade checklist plano acao'.includes(q) ||
      q.includes('risc') ||
      q.includes('pdf') ||
      q.includes('matriz') ||
      q.includes('laudo')
    ) {
      out.push({
        id: 'mod-risk-assessment',
        group: 'Módulos',
        title: 'Avaliação de Risco de Incêndio & Gerador de PDF',
        subtitle: 'Matriz 5×5, checklist de 14 sistemas, plano de ação e emissão A4 em PDF',
        route: 'risk-assessment',
      });
    }

    for (const b of buildings) {
      if (
        !q ||
        b.name.toLowerCase().includes(q) ||
        b.code.toLowerCase().includes(q) ||
        b.city.toLowerCase().includes(q) ||
        b.state.toLowerCase().includes(q) ||
        b.licenseNumber.toLowerCase().includes(q)
      ) {
        out.push({
          id: `b-${b.id}`,
          group: 'Edificações',
          title: `${b.code} · ${b.name}`,
          subtitle: `${b.city}/${b.state} · Grupo ${b.occupancyGroup} · ${b.builtAreaM2.toLocaleString('pt-BR')} m²`,
          route: 'buildings',
        });
      }
    }

    for (const c of clients) {
      if (
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.taxId.toLowerCase().includes(q) ||
        c.segment.toLowerCase().includes(q)
      ) {
        out.push({
          id: `c-${c.id}`,
          group: 'Clientes',
          title: `${c.code} · ${c.name}`,
          subtitle: `${c.segment} · ${c.city}/${c.state}`,
          route: 'clients',
        });
      }
    }

    for (const u of users) {
      if (!q || u.fullName.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)) {
        out.push({
          id: `u-${u.id}`,
          group: 'Usuários',
          title: u.fullName,
          subtitle: `${u.email} · ${u.role}`,
          route: 'users',
        });
      }
    }

    for (const o of organizations) {
      if (!q || o.tradeName.toLowerCase().includes(q) || o.code.toLowerCase().includes(q)) {
        out.push({
          id: `o-${o.id}`,
          group: 'Organizações',
          title: `${o.code} · ${o.tradeName}`,
          subtitle: `${o.city}/${o.state} · ${o.licenseTier}`,
          route: 'organizations',
        });
      }
    }

    if (q.length >= 2) {
      for (const st of BRAZIL_STATES) {
        if (
          st.uf.toLowerCase().includes(q) ||
          st.name.toLowerCase().includes(q) ||
          st.agency.toLowerCase().includes(q) ||
          st.typicalLicenseTerms.toLowerCase().includes(q)
        ) {
          out.push({
            id: `uf-${st.uf}`,
            group: 'Jurisdições (UF)',
            title: `${st.uf} — ${st.name} (${st.agency})`,
            subtitle: `${st.normPrefix} · ${st.typicalLicenseTerms}`,
            route: 'manual',
          });
        }
      }
    }

    for (const m of MANUAL_TOPICS) {
      if (!q || m.title.toLowerCase().includes(q) || m.sub.toLowerCase().includes(q)) {
        out.push({
          id: m.id,
          group: 'Manual',
          title: m.title,
          subtitle: m.sub,
          route: 'manual',
        });
      }
    }

    return out.slice(0, 18);
  }, [term, buildings, clients, users, organizations]);

  if (!open) return null;

  const iconFor = (group: SearchHit['group']) => {
    switch (group) {
      case 'Módulos':
        return <ShieldAlert className="w-4 h-4 text-[#00B4D8]" />;
      case 'Edificações':
        return <Building2 className="w-4 h-4 text-[#1677A8]" />;
      case 'Clientes':
        return <Briefcase className="w-4 h-4 text-[#102B46]" />;
      case 'Usuários':
        return <Users className="w-4 h-4 text-[#687786]" />;
      case 'Organizações':
        return <Network className="w-4 h-4 text-[#102B46]" />;
      case 'Jurisdições (UF)':
        return <MapPin className="w-4 h-4 text-[#00B4D8]" />;
      default:
        return <BookOpen className="w-4 h-4 text-[#687786]" />;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#0A2540]/60 pt-[10vh] px-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-label="Pesquisa global"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-lg border border-[#DCE3EB] bg-white shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-[#DCE3EB]">
          <Search className="w-4 h-4 text-[#687786] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="Buscar edificações, clientes, códigos, usuários, UF (ex.: CBPMESP, APPCI) ou manual..."
            className="w-full text-sm text-[#0A2540] placeholder:text-[#687786] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar pesquisa"
            className="text-[#687786] hover:text-[#0A2540] p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[58vh] overflow-y-auto divide-y divide-[#F1F5F9]">
          {hits.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-[#687786]">
              Nenhum resultado para &ldquo;{term}&rdquo; na organização ativa.
            </p>
          ) : (
            hits.map((hit) => (
              <button
                key={hit.id}
                type="button"
                onClick={() => {
                  onNavigate(hit.route, term);
                  onClose();
                }}
                className="w-full px-4 py-2.5 text-left hover:bg-[#F3F6F9] flex items-center justify-between gap-4 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="shrink-0">{iconFor(hit.group)}</span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#0A2540] truncate">{hit.title}</p>
                    <p className="text-xs text-[#687786] truncate">{hit.subtitle}</p>
                  </div>
                </div>
                <span className="text-[11px] font-medium text-[#687786] shrink-0">
                  {hit.group}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
