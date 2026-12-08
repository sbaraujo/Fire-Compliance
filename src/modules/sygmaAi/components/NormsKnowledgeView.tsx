import React, { useMemo, useState } from 'react';
import { BookMarked, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { BRAZIL_STATES, NORMATIVE_HIERARCHY_NOTE } from '../../../config/brazilNorms';
import { generateUuid } from '../../../core/crypto';
import type { SessionState } from '../../../domain/types';
import { getStateJurisdiction } from '../normsCatalog';
import type { AnalyzerProject, NormRecord, NormValidityStatus } from '../types';

interface NormsKnowledgeViewProps {
  session: SessionState;
  project: AnalyzerProject;
  norms: NormRecord[];
  onSaveNorm: (n: NormRecord) => Promise<void>;
  onDeleteNorm: (id: string) => Promise<void>;
  onNotify: (kind: 'success' | 'error' | 'info', msg: string) => void;
  canEdit: boolean;
}

const VALIDITY_LABELS: Record<NormValidityStatus, { label: string; cls: string }> = {
  CONFIRMAR_VIGENCIA: { label: 'Confirmar vigência', cls: 'text-[#B45309]' },
  VIGENTE_CONFIRMADA: { label: 'Vigente (confirmada)', cls: 'text-[#047857]' },
  EM_REVISAO: { label: 'Em revisão', cls: 'text-[#0369A1]' },
  REVOGADA: { label: 'Revogada', cls: 'text-[#B91C1C]' },
};

export const NormsKnowledgeView: React.FC<NormsKnowledgeViewProps> = ({
  session,
  project,
  norms,
  onSaveNorm,
  onDeleteNorm,
  onNotify,
  canEdit,
}) => {
  const state = getStateJurisdiction(project.stateUf);
  const [search, setSearch] = useState('');
  const [scopeFilter, setScopeFilter] = useState<'APPLICABLE' | 'ALL'>('APPLICABLE');
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({
    code: '',
    title: '',
    category: 'IT_CBM' as NormRecord['category'],
    jurisdiction: project.stateUf,
    edition: '',
    publishedDate: '',
    validityStatus: 'CONFIRMAR_VIGENCIA' as NormValidityStatus,
    sourceOrigin: `${state.agency} — Portal Oficial`,
    applicability: '',
    userExcerpt: '',
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return norms
      .filter((n) => {
        if (scopeFilter === 'APPLICABLE') {
          return n.jurisdiction === 'BR' || n.jurisdiction.toUpperCase() === project.stateUf.toUpperCase();
        }
        return true;
      })
      .filter((n) =>
        !q
          ? true
          : `${n.code} ${n.title} ${n.jurisdiction} ${n.applicability} ${n.userExcerpt}`
              .toLowerCase()
              .includes(q)
      )
      .sort((a, b) => {
        if (a.jurisdiction === project.stateUf && b.jurisdiction !== project.stateUf) return -1;
        if (b.jurisdiction === project.stateUf && a.jurisdiction !== project.stateUf) return 1;
        return a.code.localeCompare(b.code);
      });
  }, [norms, scopeFilter, search, project.stateUf]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.code.trim() || !form.title.trim()) return;
    const now = new Date().toISOString();
    await onSaveNorm({
      id: generateUuid(),
      organizationId: session.activeOrganizationId,
      code: form.code.trim(),
      title: form.title.trim(),
      category: form.category,
      jurisdiction: form.jurisdiction.toUpperCase(),
      edition: form.edition.trim() || 'Confirmar edição',
      publishedDate: form.publishedDate,
      validityStatus: form.validityStatus,
      sourceOrigin: form.sourceOrigin.trim() || 'Fornecido pelo usuário',
      applicability: form.applicability.trim(),
      disciplines: ['GERAL_DOCUMENTAL'],
      userExcerpt: form.userExcerpt.trim(),
      updateHistory: [{ date: now.slice(0, 10), note: 'Cadastrada manualmente.', by: session.user.fullName }],
      updatedAt: now,
    });
    setForm({
      code: '',
      title: '',
      category: 'IT_CBM',
      jurisdiction: project.stateUf,
      edition: '',
      publishedDate: '',
      validityStatus: 'CONFIRMAR_VIGENCIA',
      sourceOrigin: `${state.agency} — Portal Oficial`,
      applicability: '',
      userExcerpt: '',
    });
    setShowAdd(false);
    onNotify('success', 'Norma adicionada à base de conhecimento da organização.');
  };

  return (
    <div className="space-y-5">
      {/* Jurisdiction Banner */}
      <div className="rounded-lg border border-[#1677A8]/30 bg-white p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-mono font-semibold text-[#1677A8]">
              JURISDIÇÃO ATIVA DO EMPREENDIMENTO: {state.name.toUpperCase()} ({state.uf}) · {state.agency} ({state.normPrefix})
            </p>
            <h2 className="text-base font-display font-bold text-[#102B46] mt-0.5 flex items-center gap-2">
              <BookMarked className="w-4 h-4 text-[#1677A8]" /> Banco de Conhecimento Normativo Brasileiro
            </h2>
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={() => setShowAdd((v) => !v)}
              className="rounded-md bg-[#102B46] text-white px-3 py-2 text-xs font-semibold hover:bg-[#1677A8] flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" /> Cadastrar norma / IT estadual
            </button>
          )}
        </div>
        <p className="text-xs text-[#475569] leading-relaxed">{NORMATIVE_HIERARCHY_NOTE}</p>
        <p className="text-[11px] text-[#92400E] bg-[#FFFBEB] border border-[#F59E0B]/40 rounded px-3 py-2">
          <strong>Política antialucinação normativa:</strong> O SYGMA AI não inventa artigos, tabelas ou parâmetros e não afirma vigência sem confirmação oficial. Itens sem texto integral autorizado ficam marcados como <strong>Confirmar vigência</strong>. Normas de outros estados são isoladas automaticamente para nunca aplicar uma IT de SP em MG, RJ ou outra UF.
        </p>
      </div>

      {/* Add Form */}
      {showAdd && canEdit && (
        <form onSubmit={(e) => void handleAdd(e)} className="rounded-lg border border-[#CBD5E1] bg-white p-5 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-[#102B46]">Adicionar Norma / Instrução Técnica / Decreto</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-medium mb-1">Número / Código *</label>
              <input
                type="text"
                required
                placeholder={`Ex.: ${state.normPrefix.split('/')[0].trim()}-11`}
                value={form.code}
                onChange={(e) => setForm((s) => ({ ...s, code: e.target.value }))}
                className="w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium mb-1">Tipo</label>
              <select
                value={form.category}
                onChange={(e) => setForm((s) => ({ ...s, category: e.target.value as NormRecord['category'] }))}
                className="w-full rounded border border-[#CBD5E1] px-2.5 py-1.5"
              >
                <option value="IT_CBM">Instrução / Norma Técnica CBM</option>
                <option value="LEGISLACAO_ESTADUAL">Legislação Estadual</option>
                <option value="DECRETO">Decreto Estadual</option>
                <option value="ABNT_NBR">ABNT NBR</option>
                <option value="MUNICIPAL">Exigência Municipal</option>
                <option value="OCUPACAO">Requisito de Ocupação</option>
                <option value="USUARIO">Documento fornecido</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium mb-1">Jurisdição</label>
              <select
                value={form.jurisdiction}
                onChange={(e) => setForm((s) => ({ ...s, jurisdiction: e.target.value }))}
                className="w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 font-mono"
              >
                <option value="BR">BR (Nacional / ABNT)</option>
                {BRAZIL_STATES.map((st) => (
                  <option key={st.uf} value={st.uf}>{st.uf} — {st.agency}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium mb-1">Título *</label>
              <input
                type="text"
                required
                placeholder="Ex.: Saídas de emergência"
                value={form.title}
                onChange={(e) => setForm((s) => ({ ...s, title: e.target.value }))}
                className="w-full rounded border border-[#CBD5E1] px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium mb-1">Edição / Portaria</label>
              <input
                type="text"
                placeholder="Ex.: Edição 2025 / Portaria XX"
                value={form.edition}
                onChange={(e) => setForm((s) => ({ ...s, edition: e.target.value }))}
                className="w-full rounded border border-[#CBD5E1] px-2.5 py-1.5"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-medium mb-1">Data publicação</label>
              <input
                type="date"
                value={form.publishedDate}
                onChange={(e) => setForm((s) => ({ ...s, publishedDate: e.target.value }))}
                className="w-full rounded border border-[#CBD5E1] px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium mb-1">Vigência</label>
              <select
                value={form.validityStatus}
                onChange={(e) => setForm((s) => ({ ...s, validityStatus: e.target.value as NormValidityStatus }))}
                className="w-full rounded border border-[#CBD5E1] px-2.5 py-1.5"
              >
                <option value="CONFIRMAR_VIGENCIA">Confirmar vigência</option>
                <option value="VIGENTE_CONFIRMADA">Vigente (confirmada oficialmente)</option>
                <option value="EM_REVISAO">Em revisão</option>
                <option value="REVOGADA">Revogada</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium mb-1">Origem / Fonte oficial</label>
              <input
                type="text"
                value={form.sourceOrigin}
                onChange={(e) => setForm((s) => ({ ...s, sourceOrigin: e.target.value }))}
                className="w-full rounded border border-[#CBD5E1] px-2.5 py-1.5"
              />
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-medium mb-1">Aplicabilidade</label>
            <input
              type="text"
              placeholder="Ocupações, alturas ou áreas onde se aplica"
              value={form.applicability}
              onChange={(e) => setForm((s) => ({ ...s, applicability: e.target.value }))}
              className="w-full rounded border border-[#CBD5E1] px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium mb-1">Trecho oficial autorizado / notas técnicas (usado pelo Deep Audit)</label>
            <textarea
              rows={3}
              placeholder="Cole aqui requisitos ou parâmetros oficiais verificados..."
              value={form.userExcerpt}
              onChange={(e) => setForm((s) => ({ ...s, userExcerpt: e.target.value }))}
              className="w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 font-mono text-[11px]"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowAdd(false)} className="px-3 py-1.5 rounded border border-[#CBD5E1]">
              Cancelar
            </button>
            <button type="submit" className="px-4 py-1.5 rounded bg-[#1677A8] text-white font-semibold">
              Salvar norma
            </button>
          </div>
        </form>
      )}

      {/* Filters & Table */}
      <div className="rounded-lg border border-[#DCE3EB] bg-white overflow-hidden">
        <div className="p-3.5 border-b border-[#DCE3EB] flex flex-wrap items-center justify-between gap-2 bg-[#F8FAFC]">
          <input
            type="text"
            placeholder="Filtrar por código, título ou assunto (ex.: NBR 9077, hidrantes)..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="flex-1 min-w-[220px] rounded-md border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs"
          />
          <div className="flex items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setScopeFilter('APPLICABLE')}
              className={`px-3 py-1.5 rounded font-medium ${
                scopeFilter === 'APPLICABLE' ? 'bg-[#102B46] text-white' : 'border border-[#CBD5E1] bg-white text-[#334155]'
              }`}
            >
              Aplicáveis ({project.stateUf} + BR)
            </button>
            <button
              type="button"
              onClick={() => setScopeFilter('ALL')}
              className={`px-3 py-1.5 rounded font-medium ${
                scopeFilter === 'ALL' ? 'bg-[#102B46] text-white' : 'border border-[#CBD5E1] bg-white text-[#334155]'
              }`}
            >
              Todas ({norms.length})
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-[#102B46] text-white text-[11px]">
                <th className="px-3 py-2.5">Código</th>
                <th className="px-3 py-2.5">Título / Aplicabilidade</th>
                <th className="px-3 py-2.5">UF</th>
                <th className="px-3 py-2.5">Edição / Data</th>
                <th className="px-3 py-2.5">Vigência</th>
                {canEdit && <th className="px-3 py-2.5 text-right">Ações</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {filtered.map((n) => {
                const vMeta = VALIDITY_LABELS[n.validityStatus];
                const isOtherState = n.jurisdiction !== 'BR' && n.jurisdiction.toUpperCase() !== project.stateUf.toUpperCase();
                return (
                  <tr key={n.id} className={isOtherState ? 'bg-[#F8FAFC] opacity-65' : 'hover:bg-[#F8FAFC]'}>
                    <td className="px-3 py-2.5 font-mono font-bold text-[#102B46] whitespace-nowrap align-top">
                      {n.code}
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <p className="font-semibold text-[#0A2540]">{n.title}</p>
                      <p className="text-[11px] text-[#475569] mt-0.5">{n.applicability}</p>
                      {n.userExcerpt && (
                        <p className="text-[10.5px] font-mono text-[#0369A1] mt-1 bg-[#F0F9FF] px-2 py-1 rounded">
                          Trecho oficial: {n.userExcerpt.slice(0, 180)}
                          {n.userExcerpt.length > 180 ? '...' : ''}
                        </p>
                      )}
                      <p className="text-[10px] text-[#687786] mt-0.5">
                        Origem: {n.sourceOrigin} · Hist.: {n.updateHistory.length} reg.
                      </p>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] align-top">
                      {n.jurisdiction}
                      {isOtherState && <span className="block text-[9.5px] text-[#B45309]">Outra UF</span>}
                    </td>
                    <td className="px-3 py-2.5 text-[11px] text-[#475569] align-top">
                      <p>{n.edition}</p>
                      {n.publishedDate && <p className="font-mono text-[10px]">{n.publishedDate}</p>}
                    </td>
                    <td className="px-3 py-2.5 align-top whitespace-nowrap">
                      {canEdit ? (
                        <select
                          value={n.validityStatus}
                          onChange={(e) => {
                            const nextStatus = e.target.value as NormValidityStatus;
                            void onSaveNorm({
                              ...n,
                              validityStatus: nextStatus,
                              updateHistory: [
                                ...n.updateHistory,
                                {
                                  date: new Date().toISOString().slice(0, 10),
                                  note: `Situação alterada para ${nextStatus}`,
                                  by: session.user.fullName,
                                },
                              ],
                            });
                          }}
                          className={`rounded border border-[#CBD5E1] bg-white px-2 py-1 text-[11px] font-semibold ${vMeta.cls}`}
                        >
                          <option value="CONFIRMAR_VIGENCIA">Confirmar vigência</option>
                          <option value="VIGENTE_CONFIRMADA">Vigente (confirmada)</option>
                          <option value="EM_REVISAO">Em revisão</option>
                          <option value="REVOGADA">Revogada</option>
                        </select>
                      ) : (
                        <span className={`font-semibold text-[11px] ${vMeta.cls}`}>{vMeta.label}</span>
                      )}
                    </td>
                    {canEdit && (
                      <td className="px-3 py-2.5 text-right align-top whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => void onDeleteNorm(n.id)}
                          className="text-[#94A3B8] hover:text-[#B91C1C] p-1"
                          title="Remover norma"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-2.5 bg-[#F8FAFC] border-t border-[#DCE3EB] text-[11px] text-[#687786] flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-[#047857]" />
          <span>Exibindo {filtered.length} referência(s) · Nenhuma regra de outro estado é aplicada ao projeto em {project.stateUf}.</span>
        </div>
      </div>
    </div>
  );
};
