import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Crosshair,
  MessageSquare,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { generateUuid } from '../../../core/crypto';
import type { SessionState } from '../../../domain/types';
import {
  AUDIT_DISCIPLINES,
  ELEMENT_CATEGORIES,
  ELEMENT_CATEGORY_MAP,
  ENGINEERING_DISCLAIMER,
  EPISTEMIC_META,
  SEVERITY_META,
  VERIFICATION_META,
} from '../constants';
import { nextFindingCode } from '../store';
import type {
  ActiveJumpFocus,
  AnalyzerProject,
  AuditDiscipline,
  ChatMessage,
  ElementCategory,
  FindingResolutionStatus,
  FindingSeverity,
  PlanElement,
  ProjectDocument,
  ProjectFinding,
  ValidationStatus,
} from '../types';

export type InspectorTab = 'findings' | 'elements' | 'assistant' | 'deepaudit';

interface RightInspectorPaneProps {
  session: SessionState;
  project: AnalyzerProject;
  activeDoc: ProjectDocument | null;
  pageNumber: number;
  documents: ProjectDocument[];
  findings: ProjectFinding[];
  elements: PlanElement[];
  chatMessages: ChatMessage[];
  activeTab: InspectorTab;
  onChangeTab: (t: InspectorTab) => void;
  selectedFindingId: string | null;
  onJumpToPoint: (focus: ActiveJumpFocus) => void;
  onHighlightElement: (id: string | null, el?: PlanElement) => void;
  onUpdateFinding: (f: ProjectFinding) => Promise<void>;
  onCreateManualFinding: (f: ProjectFinding) => Promise<void>;
  onDeleteFinding: (id: string) => Promise<void>;
  onUpdateElement: (el: PlanElement) => Promise<void>;
  onDeleteElement: (id: string) => Promise<void>;
  onSendChat: (text: string, includeActivePage: boolean) => Promise<void>;
  onClearChat: () => Promise<void>;
  onRunDeepAudit: (mode: 'HYBRID' | 'OFFLINE') => Promise<void>;
  aiBusyLabel: string | null;
  aiError: string | null;
  onDismissAiError: () => void;
  isOnline: boolean;
  canEdit: boolean;
}

const QUICK_PROMPTS = [
  'Analise integralmente este projeto e priorize os riscos.',
  'Verifique a compatibilidade entre o memorial e a planta de hidrantes.',
  'Verifique as saídas de emergência e possíveis gargalos nas rotas de fuga.',
  'Quais informações estão faltando para protocolo no CBM?',
  'Gere uma lista objetiva de correções para o projetista.',
];

export const RightInspectorPane: React.FC<RightInspectorPaneProps> = ({
  session,
  project,
  activeDoc,
  pageNumber,
  documents,
  findings,
  elements,
  chatMessages,
  activeTab,
  onChangeTab,
  selectedFindingId,
  onJumpToPoint,
  onHighlightElement,
  onUpdateFinding,
  onCreateManualFinding,
  onDeleteFinding,
  onUpdateElement,
  onDeleteElement,
  onSendChat,
  onClearChat,
  onRunDeepAudit,
  aiBusyLabel,
  aiError,
  onDismissAiError,
  isOnline,
  canEdit,
}) => {
  const [sevFilter, setSevFilter] = useState<string>('ALL');
  const [discFilter, setDiscFilter] = useState<string>('ALL');
  const [expandedFindingId, setExpandedFindingId] = useState<string | null>(selectedFindingId);
  const [elemFilter, setElemFilter] = useState<'ALL' | ValidationStatus>('ALL');
  const [chatInput, setChatInput] = useState('');
  const [attachPage, setAttachPage] = useState(true);
  const [showNewFinding, setShowNewFinding] = useState(false);
  const [newFindingForm, setNewFindingForm] = useState<{
    discipline: AuditDiscipline;
    severity: FindingSeverity;
    element: string;
    description: string;
    recommendation: string;
    normReference: string;
  }>({
    discipline: 'SAIDAS_EMERGENCIA',
    severity: 'MEDIA',
    element: '',
    description: '',
    recommendation: '',
    normReference: '',
  });

  const filteredFindings = useMemo(() => {
    return findings
      .filter((f) => (sevFilter === 'ALL' ? true : f.severity === sevFilter))
      .filter((f) => (discFilter === 'ALL' ? true : f.discipline === discFilter))
      .sort((a, b) => SEVERITY_META[b.severity].rank - SEVERITY_META[a.severity].rank || a.code.localeCompare(b.code));
  }, [findings, sevFilter, discFilter]);

  const filteredElements = useMemo(() => {
    return elements
      .filter((e) => (elemFilter === 'ALL' ? e.validationStatus !== 'REJEITADO' : e.validationStatus === elemFilter))
      .sort((a, b) => a.category.localeCompare(b.category) || a.label.localeCompare(b.label));
  }, [elements, elemFilter]);

  const pendingElementsCount = useMemo(
    () => elements.filter((e) => e.validationStatus === 'PENDENTE').length,
    [elements]
  );

  const openFindingsCount = useMemo(
    () => findings.filter((f) => f.status === 'ABERTA' || f.status === 'EM_REVISAO').length,
    [findings]
  );

  const elementSummaryByCat = useMemo(() => {
    const map = new Map<ElementCategory, number>();
    for (const el of elements) {
      if (el.validationStatus === 'REJEITADO') continue;
      map.set(el.category, (map.get(el.category) ?? 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [elements]);

  const handleCreateFindingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFindingForm.element.trim() || !newFindingForm.description.trim()) return;
    const now = new Date().toISOString();
    await onCreateManualFinding({
      id: generateUuid(),
      organizationId: session.activeOrganizationId,
      projectId: project.id,
      code: nextFindingCode(findings),
      revision: project.activeRevision,
      discipline: newFindingForm.discipline,
      floorLabel: activeDoc?.floorLabel ?? 'Geral',
      documentId: activeDoc?.id ?? null,
      documentName: activeDoc?.fileName ?? 'Projeto Geral',
      pageNumber: activeDoc ? pageNumber : null,
      coord: activeDoc && (activeDoc.format === 'PDF' || activeDoc.format === 'IMAGE') ? { x: 0.5, y: 0.5 } : null,
      element: newFindingForm.element.trim(),
      description: newFindingForm.description.trim(),
      evidence: 'Registrado manualmente pelo engenheiro responsável.',
      normReference: newFindingForm.normReference.trim() || `Confirmar norma estadual (${project.stateUf}) / ABNT`,
      criterion: 'Verificação técnica direta',
      severity: newFindingForm.severity,
      verificationStatus: 'COMPROVADO',
      epistemicType: 'FATO_DOCUMENTAL',
      consequence: 'Avaliar impacto na segurança e protocolo junto ao CBM.',
      recommendation: newFindingForm.recommendation.trim() || 'Revisar desenho/memorial e atualizar revisão.',
      priority: newFindingForm.severity === 'CRITICA' ? 'IMEDIATA' : newFindingForm.severity === 'ALTA' ? 'ALTA' : 'MEDIA',
      status: 'ABERTA',
      designerResponse: '',
      responsible: project.technicalResponsible,
      source: 'MANUAL',
      createdAt: now,
      updatedAt: now,
    });
    setNewFindingForm({
      discipline: 'SAIDAS_EMERGENCIA',
      severity: 'MEDIA',
      element: '',
      description: '',
      recommendation: '',
      normReference: '',
    });
    setShowNewFinding(false);
  };

  const handleChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const txt = chatInput.trim();
    if (!txt || aiBusyLabel) return;
    setChatInput('');
    await onSendChat(txt, attachPage && Boolean(activeDoc && (activeDoc.format === 'PDF' || activeDoc.format === 'IMAGE')));
  };

  const snap = project.lastDeepAuditSummary;

  return (
    <div className="h-full flex flex-col bg-white min-w-0">
      {/* Right Tabs */}
      <div className="grid grid-cols-4 border-b border-[#DCE3EB] bg-[#F8FAFC] text-[11px] font-semibold">
        {(
          [
            { id: 'findings', label: `Ocorr. (${openFindingsCount})` },
            { id: 'elements', label: `Símbolos (${elements.filter((e) => e.validationStatus !== 'REJEITADO').length})` },
            { id: 'assistant', label: 'IA Chat' },
            { id: 'deepaudit', label: 'Deep Audit' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChangeTab(tab.id)}
            className={`py-2.5 px-1 text-center border-b-2 transition-colors truncate ${
              activeTab === tab.id
                ? 'border-[#1677A8] text-[#102B46] bg-white'
                : 'border-transparent text-[#687786] hover:text-[#0A2540]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Transparent AI error banner (never masked with fake output!) */}
      {aiError && (
        <div className="m-2.5 rounded-md border border-[#B91C1C]/35 bg-[#FEF2F2] p-2.5 text-[11px] text-[#991B1B] flex items-start justify-between gap-2">
          <div className="flex items-start gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{aiError}</span>
          </div>
          <button type="button" onClick={onDismissAiError} className="text-[#991B1B] hover:opacity-70">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* TAB 1: OCORRÊNCIAS */}
      {activeTab === 'findings' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="p-2.5 border-b border-[#DCE3EB] space-y-2 bg-white">
            <div className="flex items-center gap-1.5">
              <select
                value={sevFilter}
                onChange={(e) => setSevFilter(e.target.value)}
                className="flex-1 rounded border border-[#CBD5E1] px-2 py-1 text-[11px] text-[#0A2540]"
              >
                <option value="ALL">Todas gravidades</option>
                <option value="CRITICA">Crítica</option>
                <option value="ALTA">Alta</option>
                <option value="MEDIA">Média</option>
                <option value="BAIXA">Baixa</option>
                <option value="INFORMATIVA">Informativa</option>
              </select>
              <select
                value={discFilter}
                onChange={(e) => setDiscFilter(e.target.value)}
                className="flex-1 rounded border border-[#CBD5E1] px-2 py-1 text-[11px] text-[#0A2540]"
              >
                <option value="ALL">Todas disciplinas</option>
                {AUDIT_DISCIPLINES.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.short}
                  </option>
                ))}
              </select>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setShowNewFinding((v) => !v)}
                  className="p-1.5 rounded bg-[#102B46] text-white hover:bg-[#1677A8]"
                  title="Registrar ocorrência manual"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {showNewFinding && (
              <form onSubmit={(e) => void handleCreateFindingSubmit(e)} className="rounded-md border border-[#CBD5E1] bg-[#F8FAFC] p-2.5 space-y-2 text-[11px]">
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    value={newFindingForm.discipline}
                    onChange={(e) => setNewFindingForm((s) => ({ ...s, discipline: e.target.value as AuditDiscipline }))}
                    className="rounded border border-[#CBD5E1] bg-white px-1.5 py-1"
                  >
                    {AUDIT_DISCIPLINES.map((d) => (
                      <option key={d.value} value={d.value}>{d.short}</option>
                    ))}
                  </select>
                  <select
                    value={newFindingForm.severity}
                    onChange={(e) => setNewFindingForm((s) => ({ ...s, severity: e.target.value as FindingSeverity }))}
                    className="rounded border border-[#CBD5E1] bg-white px-1.5 py-1"
                  >
                    <option value="CRITICA">Crítica</option>
                    <option value="ALTA">Alta</option>
                    <option value="MEDIA">Média</option>
                    <option value="BAIXA">Baixa</option>
                    <option value="INFORMATIVA">Informativa</option>
                  </select>
                </div>
                <input
                  type="text"
                  required
                  placeholder="Elemento analisado (ex.: Porta saída depósito)"
                  value={newFindingForm.element}
                  onChange={(e) => setNewFindingForm((s) => ({ ...s, element: e.target.value }))}
                  className="w-full rounded border border-[#CBD5E1] bg-white px-2 py-1"
                />
                <textarea
                  required
                  rows={2}
                  placeholder="Descrição técnica da ocorrência..."
                  value={newFindingForm.description}
                  onChange={(e) => setNewFindingForm((s) => ({ ...s, description: e.target.value }))}
                  className="w-full rounded border border-[#CBD5E1] bg-white px-2 py-1"
                />
                <input
                  type="text"
                  placeholder="Referência normativa (ex.: NBR 9077 / IT UF)"
                  value={newFindingForm.normReference}
                  onChange={(e) => setNewFindingForm((s) => ({ ...s, normReference: e.target.value }))}
                  className="w-full rounded border border-[#CBD5E1] bg-white px-2 py-1"
                />
                <input
                  type="text"
                  placeholder="Recomendação de correção"
                  value={newFindingForm.recommendation}
                  onChange={(e) => setNewFindingForm((s) => ({ ...s, recommendation: e.target.value }))}
                  className="w-full rounded border border-[#CBD5E1] bg-white px-2 py-1"
                />
                <div className="flex justify-end gap-1.5">
                  <button type="button" onClick={() => setShowNewFinding(false)} className="px-2 py-1 text-[#475569]">
                    Cancelar
                  </button>
                  <button type="submit" className="px-2.5 py-1 rounded bg-[#1677A8] text-white font-semibold">
                    Registrar
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[#E2E8F0]">
            {filteredFindings.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#687786]">
                <ShieldAlert className="w-7 h-7 mx-auto mb-2 text-[#94A3B8]" />
                Nenhuma ocorrência para os filtros atuais. Execute o <strong>Deep Audit</strong> ou a detecção visual na planta.
              </div>
            ) : (
              filteredFindings.map((f) => {
                const sev = SEVERITY_META[f.severity];
                const isOpen = expandedFindingId === f.id || selectedFindingId === f.id;
                const canPoint = Boolean(f.documentId && f.coord);
                return (
                  <div key={f.id} className={`p-3 text-xs transition-colors ${isOpen ? 'bg-[#F8FAFC]' : 'hover:bg-[#F8FAFC]/60'}`}>
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setExpandedFindingId(isOpen ? null : f.id)}
                        className="text-left min-w-0 flex-1"
                      >
                        <div className="flex items-center gap-1.5 font-mono text-[10.5px]">
                          <span className="font-bold text-[#0A2540]">{f.code}</span>
                          <span className="text-[#94A3B8]">·</span>
                          <span className={`font-bold ${sev.text}`}>{sev.label.toUpperCase()}</span>
                          <span className="text-[#94A3B8]">·</span>
                          <span className="text-[#687786] truncate">{f.status}</span>
                        </div>
                        <p className="font-semibold text-[#0A2540] mt-0.5 leading-snug">{f.element}</p>
                        <p className="text-[11px] text-[#475569] mt-0.5 line-clamp-2">{f.description}</p>
                        <p className="text-[10.5px] text-[#687786] mt-1">
                          {f.floorLabel} · {VERIFICATION_META[f.verificationStatus].short}
                        </p>
                      </button>

                      {canPoint && (
                        <button
                          type="button"
                          onClick={() =>
                            onJumpToPoint({
                              documentId: f.documentId!,
                              pageNumber: f.pageNumber ?? 1,
                              x: f.coord!.x,
                              y: f.coord!.y,
                              label: `${f.code} — ${f.element}`,
                              findingId: f.id,
                              detail: `${f.description} | Rec.: ${f.recommendation}`,
                              severity: f.severity,
                              timestamp: Date.now(),
                            })
                          }
                          title="Apontar diretamente na planta"
                          className="shrink-0 p-1.5 rounded border border-[#1677A8]/40 text-[#1677A8] hover:bg-[#1677A8] hover:text-white transition-colors"
                        >
                          <Crosshair className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {isOpen && (
                      <div className="mt-2.5 pt-2.5 border-t border-[#E2E8F0] space-y-1.5 text-[11px] text-[#334155]">
                        <p><strong>Natureza:</strong> {EPISTEMIC_META[f.epistemicType].label}</p>
                        <p><strong>Evidência:</strong> {f.evidence}</p>
                        <p><strong>Referência normativa:</strong> {f.normReference}</p>
                        <p><strong>Consequência potencial:</strong> {f.consequence}</p>
                        <p><strong>Recomendação técnica:</strong> {f.recommendation}</p>
                        <p className="text-[10.5px] text-[#687786] font-mono">
                          Origem: {f.documentName}{f.pageNumber ? ` · pág. ${f.pageNumber}` : ''} · {f.revision}
                        </p>

                        {canEdit && (
                          <div className="pt-2 space-y-1.5">
                            <div className="flex items-center gap-2">
                              <select
                                value={f.status}
                                onChange={(e) =>
                                  void onUpdateFinding({
                                    ...f,
                                    status: e.target.value as FindingResolutionStatus,
                                  })
                                }
                                className="flex-1 rounded border border-[#CBD5E1] bg-white px-2 py-1 text-[11px]"
                              >
                                <option value="ABERTA">Aberta</option>
                                <option value="EM_REVISAO">Em revisão</option>
                                <option value="RESOLVIDA">Resolvida</option>
                                <option value="JUSTIFICADA">Justificada tecnicamente</option>
                              </select>
                              <button
                                type="button"
                                onClick={() => void onDeleteFinding(f.id)}
                                className="p-1 text-[#94A3B8] hover:text-[#B91C1C]"
                                title="Excluir ocorrência"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <textarea
                              rows={2}
                              defaultValue={f.designerResponse}
                              onBlur={(e) => {
                                if (e.target.value !== f.designerResponse) {
                                  void onUpdateFinding({ ...f, designerResponse: e.target.value });
                                }
                              }}
                              placeholder="Manifestação / justificativa do projetista..."
                              className="w-full rounded border border-[#CBD5E1] bg-white px-2 py-1 text-[11px]"
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 2: ELEMENTOS / SÍMBOLOS COM VALIDAÇÃO HUMANA */}
      {activeTab === 'elements' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="p-2.5 border-b border-[#DCE3EB] space-y-2">
            {pendingElementsCount > 0 && (
              <div className="rounded bg-[#FFFBEB] border border-[#F59E0B]/40 px-2.5 py-1.5 text-[11px] text-[#92400E] flex items-center justify-between gap-2">
                <span>{pendingElementsCount} símbolo(s) IA aguardando validação humana.</span>
              </div>
            )}
            <select
              value={elemFilter}
              onChange={(e) => setElemFilter(e.target.value as 'ALL' | ValidationStatus)}
              className="w-full rounded border border-[#CBD5E1] px-2 py-1 text-[11px] text-[#0A2540]"
            >
              <option value="ALL">Ativos (Pendentes + Confirmados)</option>
              <option value="PENDENTE">Pendentes de validação ({pendingElementsCount})</option>
              <option value="CONFIRMADO">Confirmados</option>
              <option value="CORRIGIDO">Corrigidos</option>
              <option value="REJEITADO">Rejeitados</option>
            </select>
            {elementSummaryByCat.length > 0 && (
              <div className="text-[10.5px] text-[#475569] leading-relaxed">
                {elementSummaryByCat.slice(0, 8).map(([cat, qty], idx) => (
                  <span key={cat}>
                    {idx > 0 && ' · '}
                    <strong className="font-mono text-[#0A2540]">{qty}</strong> {ELEMENT_CATEGORY_MAP[cat]?.shortCode ?? cat}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[#E2E8F0]">
            {filteredElements.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#687786]">
                Nenhum símbolo identificado. Clique em <strong>Detectar IA</strong> no visualizador ou use a ferramenta <strong>Símbolo</strong> para marcar manualmente.
              </div>
            ) : (
              filteredElements.map((el) => {
                const cat = ELEMENT_CATEGORY_MAP[el.category];
                return (
                  <div
                    key={el.id}
                    className="p-2.5 text-[11px] hover:bg-[#F8FAFC] flex items-start justify-between gap-2"
                    onMouseEnter={() => onHighlightElement(el.id)}
                    onMouseLeave={() => onHighlightElement(null)}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onHighlightElement(el.id, el);
                        onJumpToPoint({
                          documentId: el.documentId,
                          pageNumber: el.pageNumber,
                          x: el.bbox.x + el.bbox.w / 2,
                          y: el.bbox.y + el.bbox.h / 2,
                          label: `${el.label} (${cat?.label ?? el.category})`,
                          detail: `Confiança: ${Math.round(el.confidence * 100)}% · Status: ${el.validationStatus}${el.notes ? ` · ${el.notes}` : ''}`,
                          timestamp: Date.now(),
                        });
                      }}
                      className="text-left min-w-0 flex-1"
                    >
                      <div className="flex items-center gap-1.5">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: cat?.color ?? '#1677A8' }}
                        />
                        <span className="font-mono font-bold text-[#0A2540]">{el.label}</span>
                        <span className="text-[#687786] truncate">{cat?.label ?? el.category}</span>
                      </div>
                      <p className="text-[10.5px] text-[#687786] mt-0.5 font-mono">
                        Pág. {el.pageNumber} · {el.source === 'AI_VISION' ? `IA ${Math.round(el.confidence * 100)}%` : 'Manual'} ·{' '}
                        <span
                          className={
                            el.validationStatus === 'CONFIRMADO' || el.validationStatus === 'CORRIGIDO'
                              ? 'text-[#047857] font-semibold'
                              : el.validationStatus === 'REJEITADO'
                              ? 'text-[#B91C1C]'
                              : 'text-[#B45309] font-semibold'
                          }
                        >
                          {el.validationStatus}
                        </span>
                      </p>
                      {canEdit && el.validationStatus === 'PENDENTE' && (
                        <select
                          value={el.category}
                          onClick={(ev) => ev.stopPropagation()}
                          onChange={(ev) =>
                            void onUpdateElement({
                              ...el,
                              category: ev.target.value as ElementCategory,
                              validationStatus: 'CORRIGIDO',
                              validatedBy: session.user.fullName,
                              validatedAt: new Date().toISOString(),
                            })
                          }
                          className="mt-1 rounded border border-[#CBD5E1] bg-white px-1.5 py-0.5 text-[10.5px] text-[#0A2540]"
                        >
                          {ELEMENT_CATEGORIES.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              Corrigir: {opt.label}
                            </option>
                          ))}
                        </select>
                      )}
                    </button>

                    {canEdit && (
                      <div className="flex items-center gap-0.5 shrink-0">
                        {el.validationStatus !== 'CONFIRMADO' && (
                          <button
                            type="button"
                            onClick={() =>
                              void onUpdateElement({
                                ...el,
                                validationStatus: 'CONFIRMADO',
                                validatedBy: session.user.fullName,
                                validatedAt: new Date().toISOString(),
                              })
                            }
                            title="Confirmar detecção"
                            className="p-1 rounded text-[#047857] hover:bg-[#ECFDF5]"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {el.validationStatus !== 'REJEITADO' && (
                          <button
                            type="button"
                            onClick={() =>
                              void onUpdateElement({
                                ...el,
                                validationStatus: 'REJEITADO',
                                validatedBy: session.user.fullName,
                                validatedAt: new Date().toISOString(),
                              })
                            }
                            title="Rejeitar falso positivo"
                            className="p-1 rounded text-[#B91C1C] hover:bg-[#FEF2F2]"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void onDeleteElement(el.id)}
                          title="Excluir registro"
                          className="p-1 rounded text-[#94A3B8] hover:text-[#B91C1C]"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 3: ASSISTENTE CONVERSACIONAL DE ENGENHARIA */}
      {activeTab === 'assistant' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="px-3 py-2 border-b border-[#DCE3EB] bg-[#F8FAFC] flex items-center justify-between text-[11px]">
            <span className="font-semibold text-[#102B46] flex items-center gap-1.5">
              <MessageSquare className="w-3.5 h-3.5 text-[#1677A8]" /> Assistente Técnico ({project.stateUf})
            </span>
            {chatMessages.length > 0 && (
              <button
                type="button"
                onClick={() => void onClearChat()}
                className="text-[10.5px] text-[#687786] hover:text-[#B91C1C]"
              >
                Limpar
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {chatMessages.length === 0 ? (
              <div className="space-y-2.5">
                <p className="text-xs text-[#475569]">
                  Consulte o SYGMA AI com base nos documentos, calibrações, medições, símbolos e cálculos determinísticos deste projeto:
                </p>
                <div className="space-y-1.5">
                  {QUICK_PROMPTS.map((qp) => (
                    <button
                      key={qp}
                      type="button"
                      disabled={!isOnline || Boolean(aiBusyLabel)}
                      onClick={() =>
                        void onSendChat(
                          qp,
                          attachPage && Boolean(activeDoc && (activeDoc.format === 'PDF' || activeDoc.format === 'IMAGE'))
                        )
                      }
                      className="w-full text-left rounded-md border border-[#DCE3EB] px-2.5 py-2 text-[11px] text-[#0A2540] hover:border-[#1677A8] hover:bg-[#F3F6F9] transition-colors disabled:opacity-45"
                    >
                      {qp}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              chatMessages.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-lg p-2.5 text-xs space-y-1.5 ${
                    m.role === 'user'
                      ? 'bg-[#102B46] text-white ml-6'
                      : 'bg-[#F8FAFC] border border-[#DCE3EB] text-[#0A2540] mr-2'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px] opacity-75 font-mono">
                    <span>{m.role === 'user' ? 'Projetista' : 'SYGMA AI'}</span>
                    <span>{new Date(m.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                  {m.attachedPageLabel && (
                    <p className="text-[10px] font-mono text-[#00B4D8]">Imagem anexada: {m.attachedPageLabel}</p>
                  )}
                  <div className="whitespace-pre-wrap leading-relaxed text-[11.5px]">{m.content}</div>
                  {m.jumpTargets.length > 0 && (
                    <div className="pt-1.5 border-t border-[#E2E8F0] flex flex-wrap gap-1.5">
                      {m.jumpTargets.map((jt, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            const matchedFinding = jt.findingCode
                              ? findings.find((f) => f.code.toUpperCase() === jt.findingCode?.toUpperCase())
                              : undefined;
                            const docId =
                              matchedFinding?.documentId ??
                              jt.documentId ??
                              documents.find((d) => d.docKind === 'PLANTA')?.id;
                            if (!docId) return;
                            onJumpToPoint({
                              documentId: docId,
                              pageNumber: matchedFinding?.pageNumber ?? jt.pageNumber ?? 1,
                              x: matchedFinding?.coord?.x ?? (typeof jt.x === 'number' && jt.x >= 0 ? (jt.x > 1 ? jt.x / 1000 : jt.x) : 0.5),
                              y: matchedFinding?.coord?.y ?? (typeof jt.y === 'number' && jt.y >= 0 ? (jt.y > 1 ? jt.y / 1000 : jt.y) : 0.5),
                              label: jt.label,
                              findingId: matchedFinding?.id,
                              detail: matchedFinding?.description,
                              timestamp: Date.now(),
                            });
                          }}
                          className="inline-flex items-center gap-1 rounded border border-[#1677A8]/40 bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#1677A8] hover:bg-[#1677A8] hover:text-white"
                        >
                          <Crosshair className="w-3 h-3" /> {jt.label}
                        </button>
                      ))}
                    </div>
                  )}
                  {m.citations.length > 0 && (
                    <p className="text-[10px] text-[#687786] pt-1 border-t border-[#E2E8F0]">
                      <strong>Refs.:</strong> {m.citations.join(' · ')}
                    </p>
                  )}
                  {m.epistemicNotes && (
                    <p className="text-[10px] text-[#92400E] italic">{m.epistemicNotes}</p>
                  )}
                </div>
              ))
            )}
          </div>

          <form onSubmit={(e) => void handleChatSubmit(e)} className="p-2.5 border-t border-[#DCE3EB] bg-white space-y-1.5">
            {activeDoc && (activeDoc.format === 'PDF' || activeDoc.format === 'IMAGE') && (
              <label className="flex items-center gap-1.5 text-[10.5px] text-[#475569] cursor-pointer">
                <input
                  type="checkbox"
                  checked={attachPage}
                  onChange={(e) => setAttachPage(e.target.checked)}
                  className="rounded border-[#CBD5E1]"
                />
                <span>Enviar imagem da pág. {pageNumber} ({activeDoc.fileName.slice(0, 22)})</span>
              </label>
            )}
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                disabled={!isOnline || Boolean(aiBusyLabel)}
                placeholder={isOnline ? 'Pergunte sobre o projeto...' : 'Chat IA indisponível offline'}
                className="flex-1 rounded-md border border-[#CBD5E1] px-2.5 py-1.5 text-xs text-[#0A2540] disabled:bg-[#F3F6F9]"
              />
              <button
                type="submit"
                disabled={!isOnline || Boolean(aiBusyLabel) || !chatInput.trim()}
                className="p-2 rounded-md bg-[#1677A8] text-white hover:bg-[#102B46] disabled:opacity-40"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TAB 4: AI PROJECT DEEP AUDIT */}
      {activeTab === 'deepaudit' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
          <div className="rounded-lg border border-[#102B46]/20 bg-[#F8FAFC] p-3 space-y-2.5">
            <p className="font-bold text-[#102B46] flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-[#00B4D8]" /> AI PROJECT DEEP AUDIT
            </p>
            <p className="text-[11px] text-[#475569] leading-snug">
              Auditoria cruzada simultânea de plantas, memoriais, calibrações, símbolos, cálculos determinísticos e jurisdição estadual (<strong>{project.stateUf}</strong>).
            </p>
            {canEdit && (
              <div className="space-y-1.5">
                <button
                  type="button"
                  disabled={!isOnline || Boolean(aiBusyLabel)}
                  onClick={() => void onRunDeepAudit('HYBRID')}
                  className="w-full rounded-md bg-[#102B46] text-white py-2 px-3 text-xs font-semibold hover:bg-[#1677A8] disabled:opacity-45 flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#00B4D8]" />
                  {aiBusyLabel ? aiBusyLabel : 'Executar Deep Audit Completo (IA + Motor)'}
                </button>
                <button
                  type="button"
                  disabled={Boolean(aiBusyLabel)}
                  onClick={() => void onRunDeepAudit('OFFLINE')}
                  className="w-full rounded-md border border-[#CBD5E1] bg-white text-[#0A2540] py-1.5 px-3 text-[11px] font-medium hover:bg-[#F3F6F9] disabled:opacity-45"
                >
                  Auditoria Determinística (100% Offline)
                </button>
              </div>
            )}
          </div>

          {snap ? (
            <div className="space-y-3">
              <div className="rounded-md border border-[#DCE3EB] p-2.5 space-y-1 text-[11px]">
                <p className="font-semibold text-[#102B46] flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#047857]" /> Última auditoria registrada
                </p>
                <p className="font-mono text-[10.5px] text-[#687786]">
                  {new Date(snap.executedAt).toLocaleString('pt-BR')} · {snap.mode === 'HYBRID_AI_DETERMINISTIC' ? 'Híbrida IA' : 'Offline'}
                </p>
                <p className="text-[#334155]">
                  {snap.filesProcessed} arq. · {snap.pagesAnalyzed} pág. · {snap.elementsRecognized} símbolos · {snap.validatedMeasurements} med. válidas
                </p>
              </div>

              <div>
                <p className="font-semibold text-[#102B46] mb-1">Diagnóstico Geral</p>
                <p className="text-[11px] text-[#334155] leading-relaxed whitespace-pre-wrap">{snap.executiveDiagnosis}</p>
              </div>

              <div className="grid grid-cols-1 gap-2 text-[11px]">
                <div className="rounded border border-[#DCE3EB] p-2">
                  <p className="font-semibold text-[#047857]">Disciplinas presentes ({snap.presentDisciplines.length})</p>
                  <p className="text-[#475569] mt-0.5">{snap.presentDisciplines.join(' · ') || 'Nenhuma'}</p>
                </div>
                <div className="rounded border border-[#DCE3EB] p-2">
                  <p className="font-semibold text-[#B45309]">Disciplinas ausentes / não importadas ({snap.missingDisciplines.length})</p>
                  <p className="text-[#475569] mt-0.5">{snap.missingDisciplines.join(' · ') || 'Nenhuma'}</p>
                </div>
              </div>

              <div>
                <p className="font-semibold text-[#102B46] mb-1">Parecer Técnico Preliminar</p>
                <p className="text-[11px] text-[#334155] leading-relaxed whitespace-pre-wrap">{snap.preliminaryOpinion}</p>
              </div>

              {snap.limitations.length > 0 && (
                <div className="rounded border border-[#F59E0B]/40 bg-[#FFFBEB] p-2.5 text-[10.5px] text-[#92400E] space-y-1">
                  <p className="font-semibold">Limitações registradas:</p>
                  {snap.limitations.map((lim, i) => (
                    <p key={i}>• {lim}</p>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="text-[11px] text-[#687786]">
              Nenhuma auditoria executada ainda para este empreendimento.
            </p>
          )}

          <p className="text-[10px] text-[#687786] border-t border-[#E2E8F0] pt-2 leading-snug">
            {ENGINEERING_DISCLAIMER}
          </p>
        </div>
      )}
    </div>
  );
};
