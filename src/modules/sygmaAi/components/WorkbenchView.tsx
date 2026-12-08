import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  Image as ImageIcon,
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Trash2,
  Upload,
} from 'lucide-react';
import type { SessionState } from '../../../domain/types';
import { PROJECT_DISCIPLINES } from '../constants';
import { ACCEPTED_EXTENSIONS, renderPdfThumbnails } from '../documentProcessor';
import type {
  ActiveJumpFocus,
  AnalyzerProject,
  ChatMessage,
  PageCalibration,
  PlanAnnotation,
  PlanElement,
  PlanMeasurement,
  ProjectDiscipline,
  ProjectDocument,
  ProjectFinding,
} from '../types';
import { PdfCadViewer, type LayerVisibility } from './PdfCadViewer';
import { RightInspectorPane, type InspectorTab } from './RightInspectorPane';

interface UploadTaskItem {
  id: string;
  fileName: string;
  stage: string;
  percent: number;
  error?: string;
}

interface WorkbenchViewProps {
  session: SessionState;
  project: AnalyzerProject;
  documents: ProjectDocument[];
  activeDocId: string | null;
  activeDocDataUrl: string | null;
  pageNumber: number;
  onSelectDocument: (docId: string, page?: number) => void;
  onChangePage: (page: number) => void;
  onUploadFiles: (files: File[], overrideRev?: string) => Promise<void>;
  onGenerateDemoPackage: () => Promise<void>;
  onUpdateDocumentMeta: (doc: ProjectDocument) => Promise<void>;
  onDeleteDocument: (docId: string) => Promise<void>;
  uploadQueue: UploadTaskItem[];
  calibrations: PageCalibration[];
  measurements: PlanMeasurement[];
  elements: PlanElement[];
  annotations: PlanAnnotation[];
  findings: ProjectFinding[];
  chatMessages: ChatMessage[];
  jumpFocus: ActiveJumpFocus | null;
  onJumpToPoint: (focus: ActiveJumpFocus) => void;
  onClearJumpFocus: () => void;
  inspectorTab: InspectorTab;
  onChangeInspectorTab: (tab: InspectorTab) => void;
  onSaveCalibration: (c: PageCalibration) => Promise<void>;
  onRemoveCalibration: (id: string) => Promise<void>;
  onSaveMeasurement: (m: PlanMeasurement) => Promise<void>;
  onRemoveMeasurement: (id: string) => Promise<void>;
  onSaveManualElement: (e: PlanElement) => Promise<void>;
  onUpdateElement: (e: PlanElement) => Promise<void>;
  onDeleteElement: (id: string) => Promise<void>;
  onSaveAnnotation: (a: PlanAnnotation) => Promise<void>;
  onRemoveAnnotation: (id: string) => Promise<void>;
  onUpdateFinding: (f: ProjectFinding) => Promise<void>;
  onCreateManualFinding: (f: ProjectFinding) => Promise<void>;
  onDeleteFinding: (id: string) => Promise<void>;
  onRunVisionAi: (imageBase64: string, mimeType: 'image/jpeg' | 'image/png') => Promise<void>;
  onRunOcrAi: (imageBase64: string, mimeType: 'image/jpeg' | 'image/png') => Promise<void>;
  onSendChat: (text: string, includeActivePage: boolean) => Promise<void>;
  onClearChat: () => Promise<void>;
  onRunDeepAudit: (mode: 'HYBRID' | 'OFFLINE') => Promise<void>;
  onCanvasReadyCapture: (fn: () => { dataUrl: string; mimeType: 'image/jpeg' } | null) => void;
  aiBusyLabel: string | null;
  aiError: string | null;
  onDismissAiError: () => void;
  isOnline: boolean;
  aiConfigured: boolean;
  canEdit: boolean;
}

export const WorkbenchView: React.FC<WorkbenchViewProps> = ({
  session,
  project,
  documents,
  activeDocId,
  activeDocDataUrl,
  pageNumber,
  onSelectDocument,
  onChangePage,
  onUploadFiles,
  onGenerateDemoPackage,
  onUpdateDocumentMeta,
  onDeleteDocument,
  uploadQueue,
  calibrations,
  measurements,
  elements,
  annotations,
  findings,
  chatMessages,
  jumpFocus,
  onJumpToPoint,
  onClearJumpFocus,
  inspectorTab,
  onChangeInspectorTab,
  onSaveCalibration,
  onRemoveCalibration,
  onSaveMeasurement,
  onRemoveMeasurement,
  onSaveManualElement,
  onUpdateElement,
  onDeleteElement,
  onSaveAnnotation,
  onRemoveAnnotation,
  onUpdateFinding,
  onCreateManualFinding,
  onDeleteFinding,
  onRunVisionAi,
  onRunOcrAi,
  onSendChat,
  onClearChat,
  onRunDeepAudit,
  onCanvasReadyCapture,
  aiBusyLabel,
  aiError,
  onDismissAiError,
  isOnline,
  aiConfigured,
  canEdit,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [revFilter, setRevFilter] = useState<string>('ALL');
  const [floorFilter, setFloorFilter] = useState<string>('ALL');
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [thumbs, setThumbs] = useState<Array<{ pageNumber: number; dataUrl: string }>>([]);
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null);
  const [highlightedElementId, setHighlightedElementId] = useState<string | null>(null);
  const [layers, setLayers] = useState<LayerVisibility>({
    measurements: true,
    elements: true,
    findings: true,
    annotations: true,
    calibrations: true,
  });

  const activeDoc = useMemo(
    () => documents.find((d) => d.id === activeDocId) ?? null,
    [documents, activeDocId]
  );

  // Build thumbnails for active multi-page PDF
  useEffect(() => {
    let cancelled = false;
    setThumbs([]);
    if (!activeDoc || activeDoc.format !== 'PDF' || !activeDocDataUrl || activeDoc.pageCount < 2) {
      return;
    }
    void renderPdfThumbnails(activeDocDataUrl, 12)
      .then((res) => {
        if (!cancelled) setThumbs(res);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeDoc, activeDocDataUrl]);

  const uniqueRevisions = useMemo(
    () => Array.from(new Set(documents.map((d) => d.revision))).sort(),
    [documents]
  );
  const uniqueFloors = useMemo(
    () => Array.from(new Set(documents.map((d) => d.floorLabel))).sort(),
    [documents]
  );

  const filteredDocs = useMemo(
    () =>
      documents
        .filter((d) => (revFilter === 'ALL' ? true : d.revision === revFilter))
        .filter((d) => (floorFilter === 'ALL' ? true : d.floorLabel === floorFilter)),
    [documents, revFilter, floorFilter]
  );

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    if (!canEdit) return;
    const files = Array.from(e.dataTransfer.files);
    if (files.length > 0) void onUploadFiles(files);
  };

  const docIcon = (doc: ProjectDocument) => {
    if (doc.format === 'IMAGE' || doc.format === 'TIFF') return <ImageIcon className="w-3.5 h-3.5 text-[#0891B2] shrink-0" />;
    if (doc.format === 'XLSX' || doc.format === 'CSV') return <FileSpreadsheet className="w-3.5 h-3.5 text-[#047857] shrink-0" />;
    return <FileText className="w-3.5 h-3.5 text-[#1677A8] shrink-0" />;
  };

  return (
    <div className="rounded-lg border border-[#DCE3EB] bg-white overflow-hidden flex flex-col h-[calc(100vh-195px)] min-h-[600px]">
      {/* Thin Pane Toggle Bar */}
      <div className="h-8 bg-[#102B46] text-white px-2.5 flex items-center justify-between text-[11px] shrink-0">
        <button
          type="button"
          onClick={() => setLeftOpen((v) => !v)}
          className="flex items-center gap-1.5 text-[#CBD5E1] hover:text-white"
        >
          {leftOpen ? <PanelLeftClose className="w-3.5 h-3.5" /> : <PanelLeftOpen className="w-3.5 h-3.5" />}
          <span>Central de Documentos ({documents.length})</span>
        </button>

        <span className="font-mono text-[#94A3B8] hidden sm:inline truncate px-3">
          {project.code} · {project.stateUf} · {project.activeRevision} · {activeDoc ? activeDoc.fileName : 'Selecione um arquivo'}
        </span>

        <button
          type="button"
          onClick={() => setRightOpen((v) => !v)}
          className="flex items-center gap-1.5 text-[#CBD5E1] hover:text-white"
        >
          <span>IA, Símbolos &amp; Ocorrências</span>
          {rightOpen ? <PanelRightClose className="w-3.5 h-3.5" /> : <PanelRightOpen className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* 3-Pane Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* LEFT PANE: Document Center, Thumbnails & Layers */}
        {leftOpen && (
          <aside className="w-[272px] shrink-0 bg-white flex flex-col min-h-0 overflow-hidden">
            {/* Multi-file Drop Zone */}
            {canEdit && (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={handleDrop}
                className={`p-2.5 border-b border-[#DCE3EB] transition-colors ${
                  dragOver ? 'bg-[#E0F2FE]' : 'bg-[#F8FAFC]'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept={ACCEPTED_EXTENSIONS.join(',')}
                  onChange={(e) => {
                    const list = e.target.files ? Array.from(e.target.files) : [];
                    if (list.length > 0) void onUploadFiles(list);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full rounded-md border border-dashed border-[#1677A8]/60 bg-white hover:bg-[#F0F9FF] px-3 py-2 text-xs font-semibold text-[#102B46] flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Upload className="w-3.5 h-3.5 text-[#1677A8]" /> Importar arquivos
                </button>
                <p className="text-[10px] text-[#687786] text-center mt-1">
                  PDF, DOCX, XLSX, CSV, JPG, PNG, TIFF (múltiplos)
                </p>
                {documents.length === 0 && (
                  <button
                    type="button"
                    onClick={() => void onGenerateDemoPackage()}
                    className="w-full mt-2 rounded-md bg-[#0A2540] text-[#00B4D8] hover:bg-[#102B46] px-2.5 py-1.5 text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <FlaskConical className="w-3.5 h-3.5" /> Gerar Plantas PDF + Memorial [DEMO]
                  </button>
                )}
              </div>
            )}

            {/* Async Processing Queue */}
            {uploadQueue.length > 0 && (
              <div className="p-2 border-b border-[#DCE3EB] bg-[#F0F9FF] space-y-1.5">
                {uploadQueue.map((task) => (
                  <div key={task.id} className="text-[10.5px]">
                    <div className="flex justify-between gap-1 text-[#0A2540] font-medium">
                      <span className="truncate">{task.fileName}</span>
                      <span className="font-mono shrink-0">{task.percent}%</span>
                    </div>
                    <div className="h-1 bg-[#CBD5E1] rounded overflow-hidden mt-0.5">
                      <div
                        className={`h-full transition-all ${task.error ? 'bg-[#B91C1C]' : 'bg-[#00B4D8]'}`}
                        style={{ width: `${task.percent}%` }}
                      />
                    </div>
                    <p className={`text-[9.5px] mt-0.5 ${task.error ? 'text-[#B91C1C]' : 'text-[#475569]'}`}>
                      {task.error ?? task.stage}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* Filters */}
            {documents.length > 0 && (
              <div className="p-2 border-b border-[#DCE3EB] grid grid-cols-2 gap-1.5">
                <select
                  value={revFilter}
                  onChange={(e) => setRevFilter(e.target.value)}
                  className="rounded border border-[#CBD5E1] px-1.5 py-1 text-[10.5px] text-[#0A2540]"
                >
                  <option value="ALL">Todas revisões</option>
                  {uniqueRevisions.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
                <select
                  value={floorFilter}
                  onChange={(e) => setFloorFilter(e.target.value)}
                  className="rounded border border-[#CBD5E1] px-1.5 py-1 text-[10.5px] text-[#0A2540]"
                >
                  <option value="ALL">Todos pavim.</option>
                  {uniqueFloors.map((f) => (
                    <option key={f} value={f}>{f}</option>
                  ))}
                </select>
              </div>
            )}

            {/* Document List */}
            <div className="flex-1 overflow-y-auto divide-y divide-[#E2E8F0]">
              {filteredDocs.map((doc) => {
                const isActive = doc.id === activeDocId;
                const isCalibrated = calibrations.some((c) => c.documentId === doc.id);
                const docFindings = findings.filter((f) => f.documentId === doc.id && f.status !== 'RESOLVIDA').length;
                const discShort =
                  PROJECT_DISCIPLINES.find((p) => p.value === doc.discipline)?.short ?? doc.discipline;
                const isEditing = editingDocId === doc.id;

                return (
                  <div
                    key={doc.id}
                    className={`p-2.5 text-[11px] transition-colors ${
                      isActive ? 'bg-[#E0F2FE]/65' : 'hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => onSelectDocument(doc.id, 1)}
                        className="flex items-start gap-2 min-w-0 flex-1 text-left"
                      >
                        <span className="mt-0.5">{docIcon(doc)}</span>
                        <span className="min-w-0 flex-1">
                          <span className={`block truncate ${isActive ? 'font-bold text-[#102B46]' : 'font-medium text-[#0A2540]'}`}>
                            {doc.fileName}
                          </span>
                          <span className="block text-[10px] text-[#687786] mt-0.5 truncate">
                            {discShort} · {doc.floorLabel} · {doc.revision}
                          </span>
                          <span className="block text-[10px] font-mono text-[#687786] mt-0.5">
                            {doc.pageCount} pág.
                            {doc.docKind === 'PLANTA' && (
                              <span className={isCalibrated ? ' text-[#047857]' : ' text-[#B45309]'}>
                                {' · '}
                                {isCalibrated ? 'Calib.' : 'Sem escala'}
                              </span>
                            )}
                            {docFindings > 0 && (
                              <span className="text-[#B91C1C]"> · {docFindings} ocorr.</span>
                            )}
                          </span>
                          {doc.duplicateOfDocId && (
                            <span className="inline-flex items-center gap-1 text-[9.5px] text-[#B45309] font-semibold mt-0.5">
                              <Copy className="w-2.5 h-2.5" /> Duplicado (SHA-256)
                            </span>
                          )}
                          {doc.isScannedLikely && !doc.pagesMeta.some((p) => p.ocrApplied) && (
                            <span className="inline-flex items-center gap-1 text-[9.5px] text-[#0369A1] mt-0.5 ml-1">
                              <AlertTriangle className="w-2.5 h-2.5" /> OCR pendente
                            </span>
                          )}
                        </span>
                      </button>

                      {canEdit && (
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setEditingDocId(isEditing ? null : doc.id)}
                            className="text-[10px] text-[#1677A8] hover:underline"
                          >
                            {isEditing ? 'OK' : 'Meta'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeleteDocument(doc.id)}
                            className="text-[#94A3B8] hover:text-[#B91C1C]"
                            title="Remover documento"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>

                    {isEditing && (
                      <div className="mt-2 pt-2 border-t border-[#CBD5E1] space-y-1.5 text-[10.5px]">
                        <select
                          value={doc.discipline}
                          onChange={(e) => {
                            const val = e.target.value as ProjectDiscipline;
                            const meta = PROJECT_DISCIPLINES.find((p) => p.value === val);
                            void onUpdateDocumentMeta({
                              ...doc,
                              discipline: val,
                              docKind: meta?.defaultKind ?? doc.docKind,
                            });
                          }}
                          className="w-full rounded border border-[#CBD5E1] bg-white px-1.5 py-1"
                        >
                          {PROJECT_DISCIPLINES.map((p) => (
                            <option key={p.value} value={p.value}>{p.label}</option>
                          ))}
                        </select>
                        <div className="grid grid-cols-2 gap-1">
                          <input
                            type="text"
                            defaultValue={doc.floorLabel}
                            onBlur={(e) =>
                              e.target.value.trim() &&
                              e.target.value !== doc.floorLabel &&
                              void onUpdateDocumentMeta({ ...doc, floorLabel: e.target.value.trim() })
                            }
                            placeholder="Pavimento"
                            className="rounded border border-[#CBD5E1] bg-white px-1.5 py-0.5"
                          />
                          <input
                            type="text"
                            defaultValue={doc.revision}
                            onBlur={(e) =>
                              e.target.value.trim() &&
                              e.target.value !== doc.revision &&
                              void onUpdateDocumentMeta({ ...doc, revision: e.target.value.trim() })
                            }
                            placeholder="Rev. 00"
                            className="rounded border border-[#CBD5E1] bg-white px-1.5 py-0.5 font-mono"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {documents.length > 0 && canEdit && (
                <div className="p-2.5">
                  <button
                    type="button"
                    onClick={() => void onGenerateDemoPackage()}
                    className="w-full rounded border border-[#DCE3EB] py-1.5 text-[10.5px] text-[#475569] hover:bg-[#F3F6F9] flex items-center justify-center gap-1"
                  >
                    <FlaskConical className="w-3 h-3" /> Carregar pacote [DEMO]
                  </button>
                </div>
              )}
            </div>

            {/* PDF Thumbnails */}
            {thumbs.length > 1 && (
              <div className="border-t border-[#DCE3EB] p-2 bg-[#F8FAFC]">
                <p className="text-[10px] font-semibold text-[#687786] mb-1.5">
                  Miniaturas ({activeDoc?.pageCount} págs.)
                </p>
                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  {thumbs.map((th) => (
                    <button
                      key={th.pageNumber}
                      type="button"
                      onClick={() => onChangePage(th.pageNumber)}
                      className={`shrink-0 rounded border overflow-hidden ${
                        th.pageNumber === pageNumber
                          ? 'border-[#1677A8] ring-1 ring-[#1677A8]'
                          : 'border-[#CBD5E1]'
                      }`}
                    >
                      <img src={th.dataUrl} alt={`Pág. ${th.pageNumber}`} className="h-12 w-auto block" />
                      <span className="block text-[9px] font-mono text-center bg-white text-[#0A2540]">
                        p.{th.pageNumber}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Layer Toggles */}
            <div className="border-t border-[#DCE3EB] p-2.5 bg-[#F8FAFC] space-y-1">
              <p className="text-[10px] font-semibold text-[#687786] flex items-center gap-1 mb-1">
                <Layers className="w-3 h-3" /> Camadas sobrepostas
              </p>
              {(
                [
                  { key: 'findings', label: 'Ocorrências IA / Auditoria' },
                  { key: 'elements', label: 'Símbolos / Equipamentos' },
                  { key: 'measurements', label: 'Medições CAD' },
                  { key: 'annotations', label: 'Anotações e ambientes' },
                  { key: 'calibrations', label: 'Calibrações de escala' },
                ] as const
              ).map((item) => {
                const visible = layers[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setLayers((prev) => ({ ...prev, [item.key]: !prev[item.key] }))}
                    className={`w-full flex items-center justify-between text-[11px] px-1.5 py-0.5 rounded hover:bg-white transition-colors ${
                      visible ? 'text-[#0A2540] font-medium' : 'text-[#94A3B8]'
                    }`}
                  >
                    <span>{item.label}</span>
                    {visible ? <Eye className="w-3 h-3 text-[#1677A8]" /> : <EyeOff className="w-3 h-3" />}
                  </button>
                );
              })}
            </div>
          </aside>
        )}

        {/* CENTER PANE: Interactive CAD PDF Viewer */}
        <section className="flex-1 min-w-0 h-full">
          <PdfCadViewer
            session={session}
            projectId={project.id}
            document={activeDoc}
            documentDataUrl={activeDocDataUrl}
            pageNumber={pageNumber}
            onChangePage={onChangePage}
            calibrations={calibrations}
            measurements={measurements}
            elements={elements}
            annotations={annotations}
            findings={findings}
            layers={layers}
            jumpFocus={jumpFocus}
            onClearJumpFocus={onClearJumpFocus}
            highlightedElementId={highlightedElementId}
            onSaveCalibration={onSaveCalibration}
            onRemoveCalibration={onRemoveCalibration}
            onSaveMeasurement={onSaveMeasurement}
            onRemoveMeasurement={onRemoveMeasurement}
            onSaveManualElement={onSaveManualElement}
            onSaveAnnotation={onSaveAnnotation}
            onRemoveAnnotation={onRemoveAnnotation}
            onSelectFinding={(f) => {
              setSelectedFindingId(f.id);
              onChangeInspectorTab('findings');
              if (!rightOpen) setRightOpen(true);
              if (f.documentId && f.coord) {
                onJumpToPoint({
                  documentId: f.documentId,
                  pageNumber: f.pageNumber ?? 1,
                  x: f.coord.x,
                  y: f.coord.y,
                  label: `${f.code} — ${f.element}`,
                  findingId: f.id,
                  detail: `${f.description} | Rec.: ${f.recommendation}`,
                  severity: f.severity,
                  timestamp: Date.now(),
                });
              }
            }}
            onRunVisionAi={onRunVisionAi}
            onRunOcrAi={onRunOcrAi}
            aiBusyLabel={aiBusyLabel}
            isOnline={isOnline}
            aiConfigured={aiConfigured}
            canEdit={canEdit}
            onCanvasReadyCapture={onCanvasReadyCapture}
          />
        </section>

        {/* RIGHT PANE: AI Assistant, Findings, Elements, Deep Audit */}
        {rightOpen && (
          <aside className="w-[336px] shrink-0 h-full overflow-hidden">
            <RightInspectorPane
              session={session}
              project={project}
              activeDoc={activeDoc}
              pageNumber={pageNumber}
              documents={documents}
              findings={findings}
              elements={elements}
              chatMessages={chatMessages}
              activeTab={inspectorTab}
              onChangeTab={onChangeInspectorTab}
              selectedFindingId={selectedFindingId}
              onJumpToPoint={onJumpToPoint}
              onHighlightElement={(id) => setHighlightedElementId(id)}
              onUpdateFinding={onUpdateFinding}
              onCreateManualFinding={onCreateManualFinding}
              onDeleteFinding={onDeleteFinding}
              onUpdateElement={onUpdateElement}
              onDeleteElement={onDeleteElement}
              onSendChat={onSendChat}
              onClearChat={onClearChat}
              onRunDeepAudit={onRunDeepAudit}
              aiBusyLabel={aiBusyLabel}
              aiError={aiError}
              onDismissAiError={onDismissAiError}
              isOnline={isOnline}
              canEdit={canEdit}
            />
          </aside>
        )}
      </div>
    </div>
  );
};
