/**
 * PDF / DXF / Image Import Center — SYGMA FIRE DRAWING INTELLIGENCE
 * Multi-file queue with AbortSignal cancellation, security guards, working-copy page management
 * (never alters immutable original binary), semantic text editor, vector grouping, and DXF/JSON/CSV export.
 */

import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  Compass,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FileUp,
  Layers,
  Lock,
  RotateCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { Building, SessionState } from '../../../domain/types';
import { generateDemoBlueprintPackage } from '../../sygmaAi/demoBlueprintPdf';
import {
  downloadDxfFile,
  downloadEntitiesCsv,
  downloadSfddmJson,
} from '../dxfExporter';
import {
  DEFAULT_IMPORT_LIMITS,
  DI_ACCEPTED_EXTENSIONS,
  importDrawingFile,
} from '../pdfVectorEngine';
import {
  getConfidenceTier,
  PAGE_CLASSIFICATION_META,
  SEMANTIC_TEXT_META,
} from '../symbolLibrary';
import type {
  CustomSymbolRecord,
  DrawingPageWorkState,
  DrawingRecord,
  SemanticTextTag,
  SfddmEntity,
} from '../types';

interface Props {
  session: SessionState;
  drawings: DrawingRecord[];
  activeDrawing: DrawingRecord | null;
  activeEntities: SfddmEntity[];
  buildings: Building[];
  customSymbols: CustomSymbolRecord[];
  onSelectDrawing: (drawingId: string) => void;
  onDrawingImported: (drawing: DrawingRecord, originalDataUrl: string, entities: SfddmEntity[]) => Promise<void>;
  onUpdateDrawing: (drawing: DrawingRecord) => Promise<void>;
  onDeleteDrawing: (drawingId: string) => Promise<void>;
  onDownloadOriginal: (drawing: DrawingRecord) => Promise<void>;
  onUpdateEntities: (items: SfddmEntity[]) => Promise<void>;
  onOpenInCad: (drawingId: string, originalPageNumber: number) => void;
}

interface QueueItem {
  id: string;
  fileName: string;
  sizeBytes: number;
  status: 'PENDING' | 'RUNNING' | 'DONE' | 'ERROR' | 'CANCELLED';
  stage: string;
  percent: number;
  error?: string;
}

const DISCIPLINE_OPTIONS = [
  'Prevenção e Combate a Incêndio',
  'Arquitetura / Planta Baixa',
  'Hidrantes e Mangotinhos',
  'Sprinklers (Chuveiros Automáticos)',
  'Detecção e Alarme (SDAI)',
  'Iluminação e Sinalização',
  'Controle de Fumaça / Pressurização',
  'Compartimentação / Proteção Passiva',
  'Implantação / Situação',
  'Cortes e Fachadas',
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const PdfImportCenterPanel: React.FC<Props> = ({
  session,
  drawings,
  activeDrawing,
  activeEntities,
  buildings,
  customSymbols,
  onSelectDrawing,
  onDrawingImported,
  onUpdateDrawing,
  onDeleteDrawing,
  onDownloadOriginal,
  onUpdateEntities,
  onOpenInCad,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [analysisDpi, setAnalysisDpi] = useState<number>(150);
  const [maxPages, setMaxPages] = useState<number>(30);
  const [pageRangeInput, setPageRangeInput] = useState<string>('');
  const [vectorMode, setVectorMode] = useState<'FAST_IMG' | 'LIGHT' | 'STANDARD' | 'DETAILED'>('STANDARD');
  const [generateThumbnails, setGenerateThumbnails] = useState<boolean>(true);
  const [revisionInput, setRevisionInput] = useState<string>('');
  const [disciplineInput, setDisciplineInput] = useState<string>(DISCIPLINE_OPTIONS[0]);
  const [buildingId, setBuildingId] = useState<string>('');

  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [isImporting, setIsImporting] = useState(false);
  const [importFeedback, setImportFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [subTab, setSubTab] = useState<'PAGES' | 'TEXTS' | 'VECTORS' | 'EXPORT'>('PAGES');
  const [textSearch, setTextSearch] = useState('');
  const [textTagFilter, setTextTagFilter] = useState<SemanticTextTag | 'ALL'>('ALL');
  const [textPageFilter, setTextPageFilter] = useState<number | 'ALL'>('ALL');
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [editingTextVal, setEditingTextVal] = useState('');
  const [editingTextTag, setEditingTextTag] = useState<SemanticTextTag>('OUTRO');
  const [editingFloorPageId, setEditingFloorPageId] = useState<string | null>(null);
  const [editingFloorVal, setEditingFloorVal] = useState('');

  const [exportIncludeOrigVectors, setExportIncludeOrigVectors] = useState(true);
  const [exportPageNum, setExportPageNum] = useState<number>(1);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const orderedPages = useMemo<DrawingPageWorkState[]>(() => {
    if (!activeDrawing) return [];
    return [...activeDrawing.pages].sort((a, b) => a.displayOrder - b.displayOrder);
  }, [activeDrawing]);

  const processFiles = async (files: File[], isDemo = false) => {
    if (files.length === 0 || isImporting) return;
    setImportFeedback(null);
    setIsImporting(true);

    const initialQueue: QueueItem[] = files.map((f, idx) => ({
      id: `${Date.now()}-${idx}`,
      fileName: f.name,
      sizeBytes: f.size,
      status: 'PENDING',
      stage: 'Na fila...',
      percent: 0,
    }));
    setQueue(initialQueue);

    const controller = new AbortController();
    abortRef.current = controller;

    let importedCount = 0;
    let workingList = [...drawings];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const qid = initialQueue[i].id;

      if (controller.signal.aborted) {
        setQueue((prev) =>
          prev.map((q) => (q.id === qid ? { ...q, status: 'CANCELLED', stage: 'Cancelado pelo usuário' } : q))
        );
        continue;
      }

      setQueue((prev) =>
        prev.map((q) => (q.id === qid ? { ...q, status: 'RUNNING', stage: 'Iniciando leitura...', percent: 4 } : q))
      );

      const fileStart = performance.now();
      const maxVectorsPerPage =
        vectorMode === 'LIGHT' ? 1000 : vectorMode === 'DETAILED' ? 6000 : 2500;
      try {
        const res = await importDrawingFile({
          file,
          organizationId: session.activeOrganizationId,
          projectId: null,
          buildingId: buildingId || null,
          importedBy: session.user.fullName,
          existingDrawings: workingList,
          customSymbols,
          limits: {
            ...DEFAULT_IMPORT_LIMITS,
            analysisDpi,
            maxPages: Math.max(1, Math.min(60, maxPages)),
            maxVectorsPerPage,
            pageRange: pageRangeInput.trim() || undefined,
            generateThumbnails,
            skipVectorExtraction: vectorMode === 'FAST_IMG',
          },
          revision: revisionInput.trim() || undefined,
          discipline: disciplineInput,
          isDemo,
          signal: controller.signal,
          onProgress: (p) => {
            setQueue((prev) =>
              prev.map((q) => (q.id === qid ? { ...q, stage: p.stage, percent: p.percent } : q))
            );
          },
        });

        await onDrawingImported(res.drawing, res.dataUrl, res.entities);
        workingList = [res.drawing, ...workingList];
        importedCount += 1;
        const elapsedSec = ((performance.now() - fileStart) / 1000).toFixed(1).replace('.', ',');

        setQueue((prev) =>
          prev.map((q) =>
            q.id === qid
              ? {
                  ...q,
                  status: 'DONE',
                  stage: `${res.drawing.totalPages} pág. · ${res.entities.length} elementos · ${elapsedSec} s`,
                  percent: 100,
                }
              : q
          )
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const cancelled = controller.signal.aborted || /cancelada/i.test(msg);
        setQueue((prev) =>
          prev.map((q) =>
            q.id === qid
              ? {
                  ...q,
                  status: cancelled ? 'CANCELLED' : 'ERROR',
                  stage: cancelled ? 'Cancelado' : 'Falha na importação',
                  error: msg,
                }
              : q
          )
        );
      }
    }

    abortRef.current = null;
    setIsImporting(false);
    if (importedCount > 0) {
      setImportFeedback({
        kind: 'ok',
        text: `${importedCount} arquivo(s) importado(s) com original preservado intacto e cópia de trabalho pronta para calibração e edição CAD.`,
      });
    } else if (controller.signal.aborted) {
      setImportFeedback({ kind: 'err', text: 'Importação cancelada pelo usuário.' });
    }
  };

  const handleCancelImport = () => {
    abortRef.current?.abort();
  };

  const handleLoadDemo = async () => {
    const selectedBld = buildings.find((b) => b.id === buildingId);
    const uf = selectedBld?.state || 'SP';
    const pkg = generateDemoBlueprintPackage(uf);
    await processFiles([pkg.pdfRev00File, pkg.pdfRev01File], true);
  };

  const handleReorderPage = async (index: number, delta: -1 | 1) => {
    if (!activeDrawing) return;
    const list = [...orderedPages];
    const target = index + delta;
    if (target < 0 || target >= list.length) return;
    const temp = list[index];
    list[index] = list[target];
    list[target] = temp;
    const updated = list.map((p, i) => ({ ...p, displayOrder: i }));
    await onUpdateDrawing({ ...activeDrawing, pages: updated });
  };

  const handleRotatePage = async (pageId: string) => {
    if (!activeDrawing) return;
    const updated = activeDrawing.pages.map((p) => {
      if (p.id !== pageId) return p;
      const nextRot = (((p.rotationDeg + 90) % 360) as 0 | 90 | 180 | 270);
      return { ...p, rotationDeg: nextRot };
    });
    await onUpdateDrawing({ ...activeDrawing, pages: updated });
  };

  const handleToggleIncludePage = async (pageId: string) => {
    if (!activeDrawing) return;
    const updated = activeDrawing.pages.map((p) =>
      p.id === pageId ? { ...p, included: !p.included } : p
    );
    await onUpdateDrawing({ ...activeDrawing, pages: updated });
  };

  const handleClearCrop = async (pageId: string) => {
    if (!activeDrawing) return;
    const updated = activeDrawing.pages.map((p) =>
      p.id === pageId ? { ...p, cropBox: null } : p
    );
    await onUpdateDrawing({ ...activeDrawing, pages: updated });
  };

  const handleSaveFloorLabel = async (pageId: string) => {
    if (!activeDrawing) return;
    const clean = editingFloorVal.trim();
    if (!clean) {
      setEditingFloorPageId(null);
      return;
    }
    const targetPage = activeDrawing.pages.find((p) => p.id === pageId);
    const updated = activeDrawing.pages.map((p) =>
      p.id === pageId ? { ...p, floorLabel: clean } : p
    );
    await onUpdateDrawing({ ...activeDrawing, pages: updated });
    if (targetPage) {
      const affected = activeEntities
        .filter((e) => e.pageNumber === targetPage.originalPageNumber)
        .map((e) => ({ ...e, floorLabel: clean }));
      if (affected.length > 0 && affected.length <= 1500) {
        await onUpdateEntities(affected);
      }
    }
    setEditingFloorPageId(null);
  };

  // Semantic texts filtered
  const textEntities = useMemo(() => {
    const q = textSearch.trim().toLowerCase();
    return activeEntities.filter((e) => {
      if (e.geomType !== 'TEXT') return false;
      if (textPageFilter !== 'ALL' && e.pageNumber !== textPageFilter) return false;
      if (textTagFilter !== 'ALL' && e.semanticTag !== textTagFilter) return false;
      if (q && !(e.text ?? '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [activeEntities, textPageFilter, textTagFilter, textSearch]);

  // Semantic tag counts
  const tagCounts = useMemo(() => {
    const map = new Map<SemanticTextTag, number>();
    for (const e of activeEntities) {
      if (e.geomType === 'TEXT' && e.semanticTag) {
        map.set(e.semanticTag, (map.get(e.semanticTag) ?? 0) + 1);
      }
    }
    return map;
  }, [activeEntities]);

  // Vector grouping by color + thickness + orientation
  const vectorGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        color: string;
        lineWidth: number;
        orientation: string;
        total: number;
        lines: number;
        polylines: number;
        rects: number;
        images: number;
        other: number;
      }
    >();
    for (const e of activeEntities) {
      if (e.geomType === 'TEXT' || e.geomType === 'SYMBOL') continue;
      if (e.originLayer !== 'A_ORIGINAL') continue;
      const key = e.groupKey || `${e.color} · ${e.lineWidth}pt · ${e.orientationTag ?? 'DIAG'}`;
      const row = map.get(key) ?? {
        key,
        color: e.color,
        lineWidth: e.lineWidth,
        orientation: e.orientationTag ?? 'DIAG',
        total: 0,
        lines: 0,
        polylines: 0,
        rects: 0,
        images: 0,
        other: 0,
      };
      row.total += 1;
      if (e.geomType === 'LINE') row.lines += 1;
      else if (e.geomType === 'POLYLINE' || e.geomType === 'POLYGON') row.polylines += 1;
      else if (e.geomType === 'RECT') row.rects += 1;
      else if (e.geomType === 'IMAGE_REGION') row.images += 1;
      else row.other += 1;
      map.set(key, row);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [activeEntities]);

  const handleSaveTextEdit = async (entity: SfddmEntity) => {
    const now = new Date().toISOString();
    const updated: SfddmEntity = {
      ...entity,
      text: editingTextVal.trim(),
      semanticTag: editingTextTag,
      originLayer: 'C_CORRIGIDA',
      validationStatus: 'CORRIGIDO',
      validatedBy: session.user.fullName,
      validatedAt: now,
      updatedAt: now,
      history: [
        ...entity.history,
        {
          at: now,
          by: session.user.fullName,
          action: `Texto editado manualmente (${SEMANTIC_TEXT_META[editingTextTag].label})`,
        },
      ],
    };
    await onUpdateEntities([updated]);
    setEditingTextId(null);
  };

  const handleQuickValidateText = async (entity: SfddmEntity, status: 'CONFIRMADO' | 'REJEITADO') => {
    const now = new Date().toISOString();
    const updated: SfddmEntity = {
      ...entity,
      validationStatus: status,
      validatedBy: session.user.fullName,
      validatedAt: now,
      updatedAt: now,
      history: [
        ...entity.history,
        {
          at: now,
          by: session.user.fullName,
          action: status === 'CONFIRMADO' ? 'Texto confirmado' : 'Texto descartado da análise',
        },
      ],
    };
    await onUpdateEntities([updated]);
  };

  const selectedExportPage = useMemo(() => {
    if (!activeDrawing || activeDrawing.pages.length === 0) return null;
    return (
      activeDrawing.pages.find((p) => p.originalPageNumber === exportPageNum) ??
      orderedPages[0] ??
      null
    );
  }, [activeDrawing, exportPageNum, orderedPages]);

  return (
    <div className="space-y-5">
      {/* Top Import Area + Options */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Drag & Drop Zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            const dropped = Array.from(e.dataTransfer.files);
            void processFiles(dropped);
          }}
          className={`xl:col-span-7 bg-white border rounded-sm p-6 flex flex-col justify-between transition-colors ${
            isDragging ? 'border-[#1677A8] bg-[#F0F9FF]' : 'border-[#DCE3EB]'
          }`}
        >
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-sm bg-[#0A2540] text-white flex items-center justify-center shrink-0">
                <FileUp className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-[#0A2540]">
                  Importar Plantas e Pranchas Técnicas (PDF, DXF ou Imagem)
                </h2>
                <p className="text-xs text-[#475569] mt-1 leading-relaxed">
                  Arraste um ou mais arquivos para cá ou clique para selecionar. O arquivo original é mantido
                  intacto com verificação de duplicidade; todas as edições e exclusões de páginas atuam apenas
                  sobre a cópia de trabalho.
                </p>
                <p className="text-[11px] text-[#64748B] mt-2 font-mono">
                  Aceitos: {DI_ACCEPTED_EXTENSIONS.join(', ')} · Máx. 35 MB/arquivo · PDFs com senha ou scripts ativos são bloqueados
                </p>
              </div>
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-[#E2E8F0] flex flex-wrap items-center gap-2.5">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={DI_ACCEPTED_EXTENSIONS.join(',')}
              className="hidden"
              onChange={(e) => {
                const chosen = e.target.files ? Array.from(e.target.files) : [];
                e.target.value = '';
                void processFiles(chosen);
              }}
            />
            <button
              type="button"
              disabled={isImporting}
              onClick={() => fileInputRef.current?.click()}
              className="px-3.5 py-2 bg-[#0A2540] hover:bg-[#102B46] text-white text-xs font-medium rounded-sm flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <FileUp className="w-3.5 h-3.5" />
              Selecionar Arquivos
            </button>

            <button
              type="button"
              disabled={isImporting}
              onClick={() => void handleLoadDemo()}
              className="px-3.5 py-2 bg-white hover:bg-[#F3F6F9] text-[#0A2540] border border-[#CBD5E1] text-xs font-medium rounded-sm flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#1677A8]" />
              Carregar Pranchas Exemplo [DEMO] (Rev. 00 + 01)
            </button>

            {isImporting && (
              <button
                type="button"
                onClick={handleCancelImport}
                className="px-3 py-2 bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B91C1C] border border-[#FECACA] text-xs font-medium rounded-sm flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                Cancelar
              </button>
            )}
          </div>
        </div>

        {/* Import Parameters */}
        <div className="xl:col-span-5 bg-white border border-[#DCE3EB] rounded-sm p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-[#0A2540]">
              Parâmetros de Leitura
            </span>
            <span className="text-[11px] text-[#64748B] flex items-center gap-1">
              <Lock className="w-3 h-3 text-[#047857]" />
              Original imutável
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[11px] font-medium text-[#475569]">Resolução da Planta (DPI)</span>
              <select
                value={analysisDpi}
                onChange={(e) => setAnalysisDpi(Number(e.target.value))}
                className="mt-1 w-full px-2.5 py-1.5 text-xs bg-white border border-[#CBD5E1] rounded-sm text-[#0A2540]"
              >
                <option value={72}>72 DPI — Prévia rápida</option>
                <option value={150}>150 DPI — Padrão técnico</option>
                <option value={200}>200 DPI — Alta definição</option>
                <option value={300}>300 DPI — Precisão máxima</option>
              </select>
            </label>

            <label className="block">
              <span className="text-[11px] font-medium text-[#475569]">Limite de páginas/PDF</span>
              <input
                type="number"
                min={1}
                max={60}
                value={maxPages}
                onChange={(e) => setMaxPages(Number(e.target.value) || 30)}
                className="mt-1 w-full px-2.5 py-1.5 text-xs bg-white border border-[#CBD5E1] rounded-sm text-[#0A2540] font-mono tabular-nums"
              />
            </label>

            <label className="block col-span-2 sm:col-span-1">
              <span className="text-[11px] font-medium text-[#475569]">Perfil de leitura PDF</span>
              <select
                value={vectorMode}
                onChange={(e) => setVectorMode(e.target.value as 'FAST_IMG' | 'LIGHT' | 'STANDARD' | 'DETAILED')}
                className="mt-1 w-full px-2.5 py-1.5 text-xs bg-white border border-[#CBD5E1] rounded-sm text-[#0A2540]"
              >
                <option value="STANDARD">Padrão (2.500 vetores/pág.)</option>
                <option value="LIGHT">Leve / Rápido (1.000 vetores)</option>
                <option value="DETAILED">Detalhado (6.000 vetores)</option>
                <option value="FAST_IMG">Ultra-rápido (só imagem/scanner)</option>
              </select>
            </label>

            <label className="block col-span-2 sm:col-span-1">
              <span className="text-[11px] font-medium text-[#475569]">Faixa de páginas (opcional)</span>
              <input
                type="text"
                placeholder="Ex.: 1-4, 7 (vazio = todas)"
                value={pageRangeInput}
                onChange={(e) => setPageRangeInput(e.target.value)}
                className="mt-1 w-full px-2.5 py-1.5 text-xs bg-white border border-[#CBD5E1] rounded-sm text-[#0A2540] font-mono"
              />
            </label>

            <label className="block col-span-2 sm:col-span-1">
              <span className="text-[11px] font-medium text-[#475569]">Disciplina principal</span>
              <select
                value={disciplineInput}
                onChange={(e) => setDisciplineInput(e.target.value)}
                className="mt-1 w-full px-2.5 py-1.5 text-xs bg-white border border-[#CBD5E1] rounded-sm text-[#0A2540]"
              >
                {DISCIPLINE_OPTIONS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </label>

            <label className="block col-span-2 sm:col-span-1">
              <span className="text-[11px] font-medium text-[#475569]">Revisão (opcional)</span>
              <input
                type="text"
                placeholder="Ex.: Rev. 02 (automático)"
                value={revisionInput}
                onChange={(e) => setRevisionInput(e.target.value)}
                className="mt-1 w-full px-2.5 py-1.5 text-xs bg-white border border-[#CBD5E1] rounded-sm text-[#0A2540]"
              />
            </label>
          </div>

          <label className="inline-flex items-center gap-2 text-[11px] text-[#475569] cursor-pointer">
            <input
              type="checkbox"
              checked={generateThumbnails}
              onChange={(e) => setGenerateThumbnails(e.target.checked)}
            />
            <span>Gerar miniaturas das folhas (desmarque para acelerar PDFs muito extensos)</span>
          </label>

          <label className="block">
            <span className="text-[11px] font-medium text-[#475569]">Vincular à Edificação (opcional)</span>
            <select
              value={buildingId}
              onChange={(e) => setBuildingId(e.target.value)}
              className="mt-1 w-full px-2.5 py-1.5 text-xs bg-white border border-[#CBD5E1] rounded-sm text-[#0A2540]"
            >
              <option value="">Sem vínculo específico</option>
              {buildings.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} — {b.city}/{b.state}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* Live Queue / Feedback */}
      {importFeedback && (
        <div
          className={`px-4 py-2.5 rounded-sm border text-xs flex items-center justify-between ${
            importFeedback.kind === 'ok'
              ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
          }`}
        >
          <span>{importFeedback.text}</span>
          <button type="button" onClick={() => setImportFeedback(null)} className="opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {queue.length > 0 && (
        <div className="bg-white border border-[#DCE3EB] rounded-sm p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#0A2540]">Fila de Importação ({queue.length})</span>
            {!isImporting && (
              <button
                type="button"
                onClick={() => setQueue([])}
                className="text-[11px] text-[#64748B] hover:text-[#0A2540]"
              >
                Limpar histórico
              </button>
            )}
          </div>
          <div className="divide-y divide-[#E2E8F0]">
            {queue.map((q) => (
              <div key={q.id} className="py-2 flex flex-col gap-1">
                <div className="flex items-center justify-between text-xs gap-3">
                  <span className="font-medium text-[#0A2540] truncate">{q.fileName}</span>
                  <span className="text-[11px] font-mono tabular-nums text-[#64748B] shrink-0">
                    {formatBytes(q.sizeBytes)} ·{' '}
                    <span
                      className={
                        q.status === 'DONE'
                          ? 'text-[#047857]'
                          : q.status === 'ERROR' || q.status === 'CANCELLED'
                          ? 'text-[#B91C1C]'
                          : 'text-[#1677A8]'
                      }
                    >
                      {q.status === 'DONE' ? 'Concluído' : q.status === 'ERROR' ? 'Erro' : q.status === 'CANCELLED' ? 'Cancelado' : `${q.percent}%`}
                    </span>
                  </span>
                </div>
                <div className="w-full h-1.5 bg-[#E2E8F0] rounded-xs overflow-hidden">
                  <div
                    className={`h-full transition-all duration-200 ${
                      q.status === 'ERROR' || q.status === 'CANCELLED'
                        ? 'bg-[#DC2626]'
                        : q.status === 'DONE'
                        ? 'bg-[#047857]'
                        : 'bg-[#1677A8]'
                    }`}
                    style={{ width: `${q.status === 'ERROR' ? 100 : q.percent}%` }}
                  />
                </div>
                <p className={`text-[11px] ${q.error ? 'text-[#B91C1C]' : 'text-[#64748B]'}`}>
                  {q.error || q.stage}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main Split: Imported Drawings List + Active Drawing Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Imported Files List */}
        <div className="xl:col-span-4 bg-white border border-[#DCE3EB] rounded-sm overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between">
            <span className="text-xs font-semibold text-[#0A2540]">
              Pranchas Importadas ({drawings.length})
            </span>
            <span className="text-[11px] text-[#64748B]">Armazenamento local</span>
          </div>

          {drawings.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#64748B] space-y-2">
              <FileText className="w-7 h-7 mx-auto text-[#94A3B8]" />
              <p className="font-medium text-[#334155]">Nenhuma planta importada ainda</p>
              <p>Envie arquivos PDF, DXF ou imagem acima, ou carregue as pranchas de demonstração.</p>
            </div>
          ) : (
            <div className="divide-y divide-[#E2E8F0] max-h-[540px] overflow-y-auto">
              {drawings.map((d) => {
                const isActive = activeDrawing?.id === d.id;
                const includedCount = d.pages.filter((p) => p.included).length;
                const calibratedCount = d.pages.filter((p) => p.calibration !== null).length;
                return (
                  <div
                    key={d.id}
                    onClick={() => {
                      onSelectDrawing(d.id);
                      setExportPageNum(d.pages[0]?.originalPageNumber ?? 1);
                    }}
                    className={`p-3.5 cursor-pointer transition-colors ${
                      isActive ? 'bg-[#F0F9FF]' : 'hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[11px] font-mono text-[#64748B]">
                          <span className="font-semibold text-[#0A2540]">{d.code}</span>
                          <span>·</span>
                          <span>{d.format}</span>
                          <span>·</span>
                          <span>{d.revision}</span>
                          {d.isDemo && (
                            <>
                              <span>·</span>
                              <span className="text-[#1677A8] font-semibold">DEMO</span>
                            </>
                          )}
                        </div>
                        <p className="text-xs font-semibold text-[#0A2540] truncate mt-0.5" title={d.fileName}>
                          {d.fileName}
                        </p>
                        <p className="text-[11px] text-[#64748B] mt-1 font-mono tabular-nums">
                          {includedCount}/{d.totalPages} pág. ativas · {calibratedCount} calibrada(s) · {formatBytes(d.sizeBytes)}
                        </p>
                        {d.duplicateOfDrawingId && (
                          <p className="text-[11px] text-[#B45309] mt-1 flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            Arquivo duplicado detectado
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        title="Excluir prancha"
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDeleteId(d.id);
                        }}
                        className="p-1.5 text-[#94A3B8] hover:text-[#B91C1C] rounded-sm shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Active Drawing Details */}
        <div className="xl:col-span-8 bg-white border border-[#DCE3EB] rounded-sm overflow-hidden flex flex-col">
          {!activeDrawing ? (
            <div className="p-12 text-center text-xs text-[#64748B]">
              Selecione uma prancha à esquerda para gerenciar páginas, textos semânticos, vetores extraídos e exportação CAD.
            </div>
          ) : (
            <>
              {/* Active Header */}
              <div className="px-4 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-[#0A2540] truncate">{activeDrawing.fileName}</h3>
                  </div>
                  <p className="text-[11px] text-[#64748B] mt-0.5 font-mono">
                    {activeDrawing.code} · {activeDrawing.discipline} · {activeDrawing.revision} · {activeDrawing.analysisDpi} DPI · Original preservado ({activeDrawing.originalSha256.slice(0, 10)})
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void onDownloadOriginal(activeDrawing)}
                    className="px-2.5 py-1.5 text-xs bg-white hover:bg-[#F3F6F9] text-[#0A2540] border border-[#CBD5E1] rounded-sm flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Original
                  </button>
                  {orderedPages[0] && (
                    <button
                      type="button"
                      onClick={() => onOpenInCad(activeDrawing.id, orderedPages[0].originalPageNumber)}
                      className="px-3 py-1.5 text-xs bg-[#1677A8] hover:bg-[#0F5F87] text-white font-medium rounded-sm flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Compass className="w-3.5 h-3.5" />
                      Abrir no Editor CAD
                    </button>
                  )}
                </div>
              </div>

              {activeDrawing.warnings.length > 0 && (
                <div className="px-4 py-2 bg-[#FFFBEB] border-b border-[#FDE68A] text-[11px] text-[#92400E] space-y-0.5">
                  {activeDrawing.warnings.map((w, i) => (
                    <div key={i} className="flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Sub-tabs */}
              <div className="px-4 border-b border-[#E2E8F0] flex items-center gap-5 overflow-x-auto bg-white">
                {(
                  [
                    { key: 'PAGES', label: `Páginas (${activeDrawing.pages.length})` },
                    {
                      key: 'TEXTS',
                      label: `Textos Semânticos (${activeEntities.filter((e) => e.geomType === 'TEXT').length})`,
                    },
                    { key: 'VECTORS', label: `Vetores Extraídos (${vectorGroups.reduce((a, g) => a + g.total, 0)})` },
                    { key: 'EXPORT', label: 'Exportar DXF / Dados' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setSubTab(t.key)}
                    className={`py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                      subTab === t.key
                        ? 'border-[#1677A8] text-[#0A2540]'
                        : 'border-transparent text-[#64748B] hover:text-[#0A2540]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Sub-tab content */}
              <div className="p-4">
                {subTab === 'PAGES' && (
                  <div className="space-y-3">
                    <p className="text-[11px] text-[#64748B]">
                      Reordene, rotacione ou exclua páginas da análise sem modificar o documento original. Para recortar uma região específica, abra a página no Editor CAD e utilize a ferramenta <strong className="text-[#0A2540]">Recortar Área</strong>.
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                      {orderedPages.map((pg, idx) => {
                        const clsMeta = PAGE_CLASSIFICATION_META[pg.classification];
                        const isEditingFloor = editingFloorPageId === pg.id;
                        return (
                          <div
                            key={pg.id}
                            className={`border rounded-sm p-3 flex flex-col gap-2.5 transition-opacity ${
                              pg.included ? 'border-[#CBD5E1] bg-white' : 'border-[#E2E8F0] bg-[#F8FAFC] opacity-60'
                            }`}
                          >
                            <div className="flex gap-3">
                              {/* Thumbnail */}
                              <div className="w-28 h-20 bg-[#F3F6F9] border border-[#DCE3EB] rounded-xs overflow-hidden flex items-center justify-center shrink-0">
                                {pg.thumbnailDataUrl ? (
                                  <img
                                    src={pg.thumbnailDataUrl}
                                    alt={`Página ${pg.originalPageNumber}`}
                                    className="max-w-full max-h-full object-contain transition-transform"
                                    style={{ transform: `rotate(${pg.rotationDeg}deg)` }}
                                  />
                                ) : (
                                  <div className="text-[10px] font-mono text-[#64748B] text-center px-1">
                                    {activeDrawing.format === 'DXF' ? 'VETOR DXF' : `Pág. ${pg.originalPageNumber}`}
                                  </div>
                                )}
                              </div>

                              {/* Metadata */}
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] font-mono font-semibold text-[#0A2540]">
                                    Ordem {idx + 1} · Orig. Pág. {pg.originalPageNumber}
                                  </span>
                                  <span
                                    className="text-[10px] font-semibold uppercase tracking-wide shrink-0"
                                    style={{ color: clsMeta.color }}
                                  >
                                    {clsMeta.code} · {clsMeta.short}
                                  </span>
                                </div>

                                {isEditingFloor ? (
                                  <div className="flex items-center gap-1">
                                    <input
                                      type="text"
                                      value={editingFloorVal}
                                      onChange={(e) => setEditingFloorVal(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') void handleSaveFloorLabel(pg.id);
                                        if (e.key === 'Escape') setEditingFloorPageId(null);
                                      }}
                                      className="flex-1 px-1.5 py-0.5 text-xs border border-[#1677A8] rounded-xs"
                                      autoFocus
                                    />
                                    <button
                                      type="button"
                                      onClick={() => void handleSaveFloorLabel(pg.id)}
                                      className="p-1 text-[#047857]"
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ) : (
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-xs font-medium text-[#0A2540] truncate">{pg.floorLabel}</span>
                                    <button
                                      type="button"
                                      title="Renomear pavimento/página"
                                      onClick={() => {
                                        setEditingFloorPageId(pg.id);
                                        setEditingFloorVal(pg.floorLabel);
                                      }}
                                      className="text-[#94A3B8] hover:text-[#0A2540]"
                                    >
                                      <Edit3 className="w-3 h-3" />
                                    </button>
                                  </div>
                                )}

                                <p className="text-[11px] font-mono tabular-nums text-[#475569]">
                                  {pg.sheetFormat} ({pg.widthMm}×{pg.heightMm} mm · {pg.orientation === 'PAISAGEM' ? 'Paisagem' : 'Retrato'}) · Rot. {pg.rotationDeg}°
                                </p>
                                <p className="text-[11px] font-mono tabular-nums text-[#64748B]">
                                  {pg.vectorCount} vetores · {pg.textCount} textos · {pg.embeddedImageCount} img
                                </p>
                                {pg.declaredScales.length > 0 && (
                                  <p className="text-[11px] text-[#0369A1] font-mono">
                                    Escala(s) no carimbo: {pg.declaredScales.join(', ')}
                                  </p>
                                )}
                                <p className="text-[11px] font-mono">
                                  {pg.calibration ? (
                                    <span className="text-[#047857] font-medium">
                                      Calibrada ({pg.calibration.unit} · ±{pg.calibration.uncertaintyPercent.toFixed(2)}%)
                                    </span>
                                  ) : (
                                    <span className="text-[#B45309]">Aguardando calibração de escala</span>
                                  )}
                                  {pg.cropBox && (
                                    <>
                                      {' · '}
                                      <button
                                        type="button"
                                        onClick={() => void handleClearCrop(pg.id)}
                                        className="text-[#1677A8] underline"
                                      >
                                        limpar recorte
                                      </button>
                                    </>
                                  )}
                                </p>
                              </div>
                            </div>

                            <p className="text-[11px] text-[#64748B] leading-snug border-t border-[#F1F5F9] pt-2">
                              {pg.classificationReason}
                            </p>

                            {/* Page Action Controls */}
                            <div className="flex items-center justify-between gap-1.5 pt-1">
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  title="Mover página para trás"
                                  disabled={idx === 0}
                                  onClick={() => void handleReorderPage(idx, -1)}
                                  className="p-1.5 border border-[#CBD5E1] rounded-xs text-[#334155] hover:bg-[#F3F6F9] disabled:opacity-35"
                                >
                                  <ArrowLeft className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  title="Mover página para frente"
                                  disabled={idx === orderedPages.length - 1}
                                  onClick={() => void handleReorderPage(idx, 1)}
                                  className="p-1.5 border border-[#CBD5E1] rounded-xs text-[#334155] hover:bg-[#F3F6F9] disabled:opacity-35"
                                >
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  title="Rotacionar 90° na cópia de trabalho"
                                  onClick={() => void handleRotatePage(pg.id)}
                                  className="p-1.5 border border-[#CBD5E1] rounded-xs text-[#334155] hover:bg-[#F3F6F9]"
                                >
                                  <RotateCw className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  title={pg.included ? 'Excluir da análise (preserva original)' : 'Reincluir na análise'}
                                  onClick={() => void handleToggleIncludePage(pg.id)}
                                  className="px-2 py-1 border border-[#CBD5E1] rounded-xs text-[11px] text-[#334155] hover:bg-[#F3F6F9] flex items-center gap-1 whitespace-nowrap"
                                >
                                  {pg.included ? <Eye className="w-3 h-3 text-[#047857]" /> : <EyeOff className="w-3 h-3 text-[#94A3B8]" />}
                                  {pg.included ? 'Ativa' : 'Excluída'}
                                </button>
                              </div>

                              <button
                                type="button"
                                onClick={() => onOpenInCad(activeDrawing.id, pg.originalPageNumber)}
                                className="px-2.5 py-1 bg-[#0A2540] hover:bg-[#102B46] text-white text-[11px] font-medium rounded-xs flex items-center gap-1 whitespace-nowrap shrink-0"
                              >
                                <Compass className="w-3 h-3" />
                                Calibrar / CAD
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {subTab === 'TEXTS' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative flex-1 min-w-[180px]">
                        <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-2.5 top-2" />
                        <input
                          type="text"
                          value={textSearch}
                          onChange={(e) => setTextSearch(e.target.value)}
                          placeholder="Buscar texto, cota, DN, ambiente..."
                          className="w-full pl-8 pr-3 py-1.5 text-xs border border-[#CBD5E1] rounded-sm"
                        />
                      </div>
                      <select
                        value={textTagFilter}
                        onChange={(e) => setTextTagFilter(e.target.value as SemanticTextTag | 'ALL')}
                        className="px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-sm bg-white"
                      >
                        <option value="ALL">Todas as categorias ({activeEntities.filter((e) => e.geomType === 'TEXT').length})</option>
                        {(Object.keys(SEMANTIC_TEXT_META) as SemanticTextTag[]).map((tag) => {
                          const c = tagCounts.get(tag) ?? 0;
                          if (c === 0) return null;
                          return (
                            <option key={tag} value={tag}>
                              {SEMANTIC_TEXT_META[tag].label} ({c})
                            </option>
                          );
                        })}
                      </select>
                      <select
                        value={textPageFilter}
                        onChange={(e) =>
                          setTextPageFilter(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))
                        }
                        className="px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-sm bg-white"
                      >
                        <option value="ALL">Todas as páginas</option>
                        {orderedPages.map((p) => (
                          <option key={p.id} value={p.originalPageNumber}>
                            Pág. {p.originalPageNumber} — {p.floorLabel}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="border border-[#E2E8F0] rounded-sm overflow-x-auto max-h-[420px] overflow-y-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] uppercase tracking-wide text-[#475569] sticky top-0">
                          <tr>
                            <th className="px-3 py-2">Pág.</th>
                            <th className="px-3 py-2">Texto Extraído</th>
                            <th className="px-3 py-2">Classificação</th>
                            <th className="px-3 py-2 text-right">Conf.</th>
                            <th className="px-3 py-2">Status</th>
                            <th className="px-3 py-2 text-right">Ações</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F1F5F9]">
                          {textEntities.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="px-3 py-6 text-center text-[#64748B]">
                                Nenhum texto encontrado com os filtros atuais.
                              </td>
                            </tr>
                          ) : (
                            textEntities.slice(0, 250).map((te) => {
                              const tag = te.semanticTag ?? 'OUTRO';
                              const meta = SEMANTIC_TEXT_META[tag];
                              const tier = getConfidenceTier(te.confidence);
                              const isEditing = editingTextId === te.id;
                              return (
                                <tr key={te.id} className="hover:bg-[#F8FAFC]">
                                  <td className="px-3 py-2 font-mono tabular-nums text-[#64748B] whitespace-nowrap">
                                    P.{te.pageNumber}
                                  </td>
                                  <td className="px-3 py-2 text-[#0A2540] max-w-[260px]">
                                    {isEditing ? (
                                      <input
                                        type="text"
                                        value={editingTextVal}
                                        onChange={(e) => setEditingTextVal(e.target.value)}
                                        className="w-full px-2 py-1 text-xs border border-[#1677A8] rounded-xs"
                                      />
                                    ) : (
                                      <span className={te.validationStatus === 'REJEITADO' ? 'line-through text-[#94A3B8]' : ''}>
                                        {te.text}
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-3 py-2 whitespace-nowrap">
                                    {isEditing ? (
                                      <select
                                        value={editingTextTag}
                                        onChange={(e) => setEditingTextTag(e.target.value as SemanticTextTag)}
                                        className="px-1.5 py-1 text-xs border border-[#CBD5E1] rounded-xs bg-white"
                                      >
                                        {(Object.keys(SEMANTIC_TEXT_META) as SemanticTextTag[]).map((k) => (
                                          <option key={k} value={k}>
                                            {SEMANTIC_TEXT_META[k].label}
                                          </option>
                                        ))}
                                      </select>
                                    ) : (
                                      <span className="text-[11px] font-medium" style={{ color: meta.color }}>
                                        {meta.label}
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap" style={{ color: tier.textColor }}>
                                    {te.confidence.toFixed(0)}%
                                  </td>
                                  <td className="px-3 py-2 text-[11px] whitespace-nowrap text-[#475569]">
                                    {te.validationStatus}
                                  </td>
                                  <td className="px-3 py-2 text-right whitespace-nowrap">
                                    {isEditing ? (
                                      <div className="inline-flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => void handleSaveTextEdit(te)}
                                          className="px-2 py-0.5 text-[11px] bg-[#047857] text-white rounded-xs"
                                        >
                                          Salvar
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setEditingTextId(null)}
                                          className="px-2 py-0.5 text-[11px] border border-[#CBD5E1] rounded-xs"
                                        >
                                          Cancelar
                                        </button>
                                      </div>
                                    ) : (
                                      <div className="inline-flex items-center gap-1">
                                        <button
                                          type="button"
                                          title="Editar texto ou categoria"
                                          onClick={() => {
                                            setEditingTextId(te.id);
                                            setEditingTextVal(te.text ?? '');
                                            setEditingTextTag(tag);
                                          }}
                                          className="p-1 text-[#64748B] hover:text-[#0A2540]"
                                        >
                                          <Edit3 className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          title="Confirmar"
                                          onClick={() => void handleQuickValidateText(te, 'CONFIRMADO')}
                                          className="p-1 text-[#64748B] hover:text-[#047857]"
                                        >
                                          <Check className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          title="Descartar"
                                          onClick={() => void handleQuickValidateText(te, 'REJEITADO')}
                                          className="p-1 text-[#64748B] hover:text-[#B91C1C]"
                                        >
                                          <X className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                    {textEntities.length > 250 && (
                      <p className="text-[11px] text-[#64748B]">
                        Exibindo os primeiros 250 de {textEntities.length} textos. Utilize a busca para refinar ou exporte o CSV completo.
                      </p>
                    )}
                  </div>
                )}

                {subTab === 'VECTORS' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs text-[#475569]">
                      <span className="flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-[#1677A8]" />
                        Agrupamento geométrico por cor, espessura de traço e orientação (camada original preservada)
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-[#64748B]">
                        {vectorGroups.length} grupo(s)
                      </span>
                    </div>
                    <div className="border border-[#E2E8F0] rounded-sm overflow-x-auto max-h-[420px] overflow-y-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] uppercase tracking-wide text-[#475569] sticky top-0">
                          <tr>
                            <th className="px-3 py-2">Cor / Grupo</th>
                            <th className="px-3 py-2 text-right">Espess.</th>
                            <th className="px-3 py-2">Orient.</th>
                            <th className="px-3 py-2 text-right">Linhas</th>
                            <th className="px-3 py-2 text-right">Polilinhas</th>
                            <th className="px-3 py-2 text-right">Retâng.</th>
                            <th className="px-3 py-2 text-right">Imagens</th>
                            <th className="px-3 py-2 text-right">Total</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F1F5F9] font-mono tabular-nums">
                          {vectorGroups.length === 0 ? (
                            <tr>
                              <td colSpan={8} className="px-3 py-6 text-center font-sans text-[#64748B]">
                                Nenhum vetor nativo encontrado (prancha rasterizada/imagem).
                              </td>
                            </tr>
                          ) : (
                            vectorGroups.map((g) => (
                              <tr key={g.key} className="hover:bg-[#F8FAFC]">
                                <td className="px-3 py-2 font-sans text-[#0A2540]">
                                  <span className="inline-flex items-center gap-2">
                                    <span
                                      className="w-3 h-3 rounded-xs border border-[#CBD5E1] shrink-0"
                                      style={{ backgroundColor: g.color }}
                                    />
                                    <span className="text-[11px] font-mono">{g.key}</span>
                                  </span>
                                </td>
                                <td className="px-3 py-2 text-right text-[#475569]">{g.lineWidth.toFixed(1)} pt</td>
                                <td className="px-3 py-2 text-[#475569]">{g.orientation}</td>
                                <td className="px-3 py-2 text-right">{g.lines}</td>
                                <td className="px-3 py-2 text-right">{g.polylines}</td>
                                <td className="px-3 py-2 text-right">{g.rects}</td>
                                <td className="px-3 py-2 text-right">{g.images}</td>
                                <td className="px-3 py-2 text-right font-semibold text-[#0A2540]">{g.total}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {subTab === 'EXPORT' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                      {/* DXF Export */}
                      <div className="border border-[#CBD5E1] rounded-sm p-4 space-y-3">
                        <div className="flex items-start gap-2.5">
                          <FileCode2 className="w-5 h-5 text-[#1677A8] shrink-0 mt-0.5" />
                          <div>
                            <h4 className="text-xs font-semibold text-[#0A2540]">
                              Exportar DXF R12 (AutoCAD / LibreCAD / SygmaCADFire2D)
                            </h4>
                            <p className="text-[11px] text-[#64748B] mt-0.5">
                              Gera desenho vetorial em metros reais (quando a página estiver calibrada) ou em milímetros da folha, preservando camadas e cores.
                            </p>
                          </div>
                        </div>

                        <div className="space-y-2">
                          <label className="block">
                            <span className="text-[11px] text-[#475569]">Página para exportar</span>
                            <select
                              value={selectedExportPage?.originalPageNumber ?? 1}
                              onChange={(e) => setExportPageNum(Number(e.target.value))}
                              className="mt-1 w-full px-2 py-1.5 text-xs border border-[#CBD5E1] rounded-xs bg-white"
                            >
                              {orderedPages.map((p) => (
                                <option key={p.id} value={p.originalPageNumber}>
                                  Pág. {p.originalPageNumber} — {p.floorLabel} ({p.calibration ? 'Calibrada · metros' : 'Sem escala · mm'})
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="flex items-center gap-2 text-xs text-[#334155]">
                            <input
                              type="checkbox"
                              checked={exportIncludeOrigVectors}
                              onChange={(e) => setExportIncludeOrigVectors(e.target.checked)}
                            />
                            Incluir vetores originais extraídos do PDF
                          </label>
                        </div>

                        <button
                          type="button"
                          disabled={!selectedExportPage}
                          onClick={() => {
                            if (!selectedExportPage) return;
                            downloadDxfFile({
                              drawing: activeDrawing,
                              page: selectedExportPage,
                              entities: activeEntities,
                              includeOriginalVectors: exportIncludeOrigVectors,
                            });
                          }}
                          className="w-full py-2 bg-[#0A2540] hover:bg-[#102B46] text-white text-xs font-medium rounded-sm flex items-center justify-center gap-2"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Baixar Arquivo .DXF
                        </button>
                      </div>

                      {/* CSV + JSON + Original */}
                      <div className="border border-[#CBD5E1] rounded-sm p-4 space-y-3 flex flex-col justify-between">
                        <div className="space-y-2.5">
                          <div className="flex items-start gap-2.5">
                            <FileSpreadsheet className="w-5 h-5 text-[#047857] shrink-0 mt-0.5" />
                            <div>
                              <h4 className="text-xs font-semibold text-[#0A2540]">
                                Planilha CSV & Modelo Digital Completo (JSON)
                              </h4>
                              <p className="text-[11px] text-[#64748B] mt-0.5">
                                Exporte todos os textos, cotas, medições, símbolos e faixas de confiança para Excel ou intercâmbio técnico.
                              </p>
                            </div>
                          </div>
                        </div>

                        <div className="space-y-2">
                          <button
                            type="button"
                            onClick={() => downloadEntitiesCsv(activeDrawing, activeEntities)}
                            className="w-full py-2 bg-white hover:bg-[#F3F6F9] text-[#0A2540] border border-[#CBD5E1] text-xs font-medium rounded-sm flex items-center justify-center gap-2"
                          >
                            <FileSpreadsheet className="w-3.5 h-3.5 text-[#047857]" />
                            Baixar Planilha .CSV (Excel)
                          </button>

                          <button
                            type="button"
                            onClick={() => downloadSfddmJson(activeDrawing, activeEntities)}
                            className="w-full py-2 bg-white hover:bg-[#F3F6F9] text-[#0A2540] border border-[#CBD5E1] text-xs font-medium rounded-sm flex items-center justify-center gap-2"
                          >
                            <FileCode2 className="w-3.5 h-3.5 text-[#1677A8]" />
                            Baixar Modelo Digital .JSON
                          </button>

                          <button
                            type="button"
                            onClick={() => void onDownloadOriginal(activeDrawing)}
                            className="w-full py-2 bg-white hover:bg-[#F3F6F9] text-[#475569] border border-[#E2E8F0] text-xs font-medium rounded-sm flex items-center justify-center gap-2"
                          >
                            <Lock className="w-3.5 h-3.5 text-[#047857]" />
                            Baixar Original Intacto ({activeDrawing.format})
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Delete Confirmation Modal (no window.confirm) */}
      {confirmDeleteId && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white border border-[#CBD5E1] rounded-sm max-w-md w-full p-5 space-y-4">
            <h3 className="text-sm font-semibold text-[#0A2540]">Excluir prancha importada?</h3>
            <p className="text-xs text-[#475569] leading-relaxed">
              Esta ação removerá o arquivo original armazenado localmente, a cópia de trabalho, calibrações e elementos desenhados nesta prancha. Não é possível desfazer.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="px-3 py-1.5 text-xs border border-[#CBD5E1] rounded-sm text-[#334155] hover:bg-[#F3F6F9]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={async () => {
                  const id = confirmDeleteId;
                  setConfirmDeleteId(null);
                  await onDeleteDrawing(id);
                }}
                className="px-3 py-1.5 text-xs bg-[#B91C1C] hover:bg-[#991B1B] text-white font-medium rounded-sm"
              >
                Excluir definitivamente
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
