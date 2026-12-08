import React, { useMemo, useState } from 'react';
import { FileDown, FileSpreadsheet, FileText, Printer } from 'lucide-react';
import { BRAND_ASSETS } from '../../../config/media';
import { generateStructuredReportPdf, triggerSafeNativePrint } from '../../../core/pdfGenerator';
import type { Organization, PublicUser } from '../../../domain/types';
import { SafeImage } from '../../../components/ui/SafeImage';
import {
  AUDIT_DISCIPLINES,
  ELEMENT_CATEGORY_MAP,
  ENGINEERING_DISCLAIMER,
  EPISTEMIC_META,
  REPORT_CATALOG,
  SEVERITY_META,
  VERIFICATION_META,
} from '../constants';
import { formatArea, formatLength } from '../geometry';
import { getStateJurisdiction } from '../normsCatalog';
import { downloadBlobFile, generateDocxBlob, generateXlsxBlob, type DocxSection } from '../officeExporter';
import { computeDivergenceMatrix, type LoadedProjectBundle } from '../store';
import type { AnalyzerProject, NormRecord } from '../types';

interface ReportsGeneratorViewProps {
  activeOrg: Organization | null;
  user: PublicUser;
  project: AnalyzerProject;
  bundle: LoadedProjectBundle;
  norms: NormRecord[];
  onNotify: (kind: 'success' | 'error' | 'info', msg: string) => void;
}

export const ReportsGeneratorView: React.FC<ReportsGeneratorViewProps> = ({
  activeOrg,
  user,
  project,
  bundle,
  norms,
  onNotify,
}) => {
  const [selectedReportId, setSelectedReportId] = useState<number>(1);
  const [includeCover, setIncludeCover] = useState(true);
  const [exporting, setExporting] = useState(false);

  const reportMeta = REPORT_CATALOG.find((r) => r.id === selectedReportId) ?? REPORT_CATALOG[0];
  const state = getStateJurisdiction(project.stateUf);
  const applicableNorms = useMemo(
    () => norms.filter((n) => n.jurisdiction === 'BR' || n.jurisdiction.toUpperCase() === project.stateUf.toUpperCase()),
    [norms, project.stateUf]
  );
  const divergences = useMemo(
    () => computeDivergenceMatrix(project, bundle.documents, bundle.memorials, bundle.elements, bundle.calculations),
    [project, bundle]
  );
  const sortedFindings = useMemo(
    () => [...bundle.findings].sort((a, b) => SEVERITY_META[b.severity].rank - SEVERITY_META[a.severity].rank || a.code.localeCompare(b.code)),
    [bundle.findings]
  );
  const activeElements = useMemo(
    () => bundle.elements.filter((e) => e.validationStatus !== 'REJEITADO'),
    [bundle.elements]
  );

  const todayStr = new Date().toLocaleDateString('pt-BR');
  const slug = project.code.replace(/[^A-Za-z0-9_-]/g, '_');

  const buildReportSections = (): DocxSection[] => {
    const sections: DocxSection[] = [
      {
        heading: '1. Identificação do Empreendimento e Documentos Analisados',
          paragraphs: [
            `Empreendimento: ${project.name} (${project.code})`,
            `Jurisdição: ${state.name} (${state.uf}) — ${state.agency} (${state.normPrefix})`,
            `Responsável Técnico: ${project.technicalResponsible} ${project.creaReg ? `(${project.creaReg})` : ''}`,
            `Área construída: ${project.builtAreaM2.toLocaleString('pt-BR')} m² | Altura: ${project.heightM.toFixed(1)} m | Pavimentos: ${project.floorsCount} | População: ${project.estimatedPopulation}`,
            `Revisão ativa: ${project.activeRevision} | Total de documentos: ${bundle.documents.length}`,
          ],
          table: {
            headers: ['Arquivo', 'Disciplina', 'Pavimento', 'Revisão', 'Págs', 'Tipo'],
            rows: bundle.documents.map((d) => [
              d.fileName,
              d.discipline,
              d.floorLabel,
              d.revision,
              String(d.pageCount),
              d.isVectorPdf ? 'PDF vetorial' : d.format,
            ]),
          },
        },
        {
          heading: '2. Metodologia e Rastreabilidade',
          paragraphs: [
            'A análise combina processamento nativo de PDF/DOCX/XLSX, calibração métrica por dimensão conhecida, geometria determinística, cálculos matemáticos independentes, banco normativo isolado por UF e raciocínio assistido por IA.',
            'Todas as ocorrências distinguem fato documental, resultado de cálculo, inferência da IA e itens não verificáveis.',
          ],
        },
      ];

      if ([1, 5, 7, 8].includes(selectedReportId) && sortedFindings.length > 0) {
        sections.push({
          heading: '3. Matriz de Ocorrências / Plano de Correções',
          table: {
            headers: ['Código', 'Gravidade', 'Disciplina', 'Local/Pág', 'Elemento', 'Descrição', 'Recomendação', 'Status'],
            rows: sortedFindings.map((f) => [
              f.code,
              f.severity,
              f.discipline,
              `${f.floorLabel}${f.pageNumber ? ` p.${f.pageNumber}` : ''}`,
              f.element,
              f.description,
              f.recommendation,
              `${f.status}${f.designerResponse ? ` — ${f.designerResponse}` : ''}`,
            ]),
          },
        });
      }

      if ([1, 2, 8].includes(selectedReportId)) {
        sections.push({
          heading: 'Referências Normativas Aplicáveis (Confirmar Edição Vigente)',
          table: {
            headers: ['Código', 'Título', 'UF', 'Edição', 'Situação'],
            rows: applicableNorms.map((n) => [n.code, n.title, n.jurisdiction, n.edition, n.validityStatus]),
          },
        });
      }

      if ([1, 3].includes(selectedReportId)) {
        sections.push({
          heading: 'Calibrações e Medições em Planta',
          table: {
            headers: ['Rótulo', 'Tipo', 'Pág', 'Valor', 'Validade'],
            rows: bundle.measurements.map((m) => [
              m.label,
              m.toolType,
              String(m.pageNumber),
              m.areaM2 !== null ? formatArea(m.areaM2, m.displayUnit) : formatLength(m.valueMeters, m.displayUnit),
              m.isCalibrated ? 'Válida (calibrada)' : 'NÃO VÁLIDA',
            ]),
          },
        });
        sections.push({
          heading: 'Elementos / Símbolos Identificados',
          table: {
            headers: ['Rótulo', 'Categoria', 'Pág', 'Fonte', 'Confiança', 'Validação'],
            rows: activeElements.map((e) => [
              e.label,
              ELEMENT_CATEGORY_MAP[e.category]?.label ?? e.category,
              String(e.pageNumber),
              e.source,
              `${Math.round(e.confidence * 100)}%`,
              e.validationStatus,
            ]),
          },
        });
      }

      if ([1, 4].includes(selectedReportId) && divergences.length > 0) {
        sections.push({
          heading: 'Matriz de Divergências (Memorial × Plantas × Cálculos)',
          table: {
            headers: ['Tópico', 'Memorial', 'Plantas/Sistema', 'Gravidade', 'Recomendação'],
            rows: divergences.map((d) => [d.topic, d.memorialValue, d.plansOrSystemValue, d.severity, d.recommendation]),
          },
        });
      }

      if ([1, 6].includes(selectedReportId) && bundle.calculations.length > 0) {
        sections.push({
          heading: 'Memórias de Cálculo Determinísticas',
          paragraphs: bundle.calculations.map((c) => c.memoryText),
        });
      }

      if (project.lastDeepAuditSummary) {
        sections.push({
          heading: 'Diagnóstico e Parecer Técnico Preliminar',
          paragraphs: [
            project.lastDeepAuditSummary.executiveDiagnosis,
            project.lastDeepAuditSummary.preliminaryOpinion,
            ...project.lastDeepAuditSummary.limitations.map((l) => `Limitação: ${l}`),
          ],
        });
      }

    return sections;
  };

  const handleExportPdf = async () => {
    setExporting(true);
    try {
      const sections = buildReportSections();
      const openFindings = sortedFindings.filter((f) => f.status !== 'RESOLVIDA' && f.status !== 'JUSTIFICADA').length;
      const fileName = await generateStructuredReportPdf({
        title: reportMeta.title,
        subtitle: reportMeta.subtitle,
        code: reportMeta.code,
        revision: project.activeRevision,
        orgName: activeOrg?.tradeName ?? 'SYGMA AIS',
        authorName: project.technicalResponsible || user.fullName,
        authorReg: project.creaReg || user.professionalReg || undefined,
        includeCover,
        kpis: [
          { label: 'Documentos', value: String(bundle.documents.length) },
          { label: 'Ocorrências abertas', value: `${openFindings}/${sortedFindings.length}` },
          { label: 'Medições válidas', value: `${bundle.measurements.filter((m) => m.isCalibrated).length}/${bundle.measurements.length}` },
          { label: 'Símbolos ativos', value: String(activeElements.length) },
        ],
        sections,
        disclaimer: ENGINEERING_DISCLAIMER,
        fileName: `SYGMA_${reportMeta.code}_${slug}_${project.activeRevision.replace(/\s+/g, '')}.pdf`,
      });
      onNotify('success', `${reportMeta.code} baixado em PDF: ${fileName}`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao gerar PDF.');
    } finally {
      setExporting(false);
    }
  };

  const handleExportDocx = async () => {
    setExporting(true);
    try {
      const sections = buildReportSections();
      const blob = await generateDocxBlob({
        title: `${reportMeta.code} — ${reportMeta.title}`,
        subtitle: reportMeta.subtitle,
        metadataLines: [
          `Organização: ${activeOrg?.tradeName ?? 'SYGMA AIS'}`,
          `Empreendimento: ${project.name} (${project.stateUf})`,
          `Emitido por: ${user.fullName} · Data: ${todayStr} · Revisão: ${project.activeRevision}`,
        ],
        disclaimer: ENGINEERING_DISCLAIMER,
        sections,
      });
      downloadBlobFile(blob, `SYGMA_${reportMeta.code}_${slug}_${project.activeRevision.replace(/\s+/g, '')}.docx`);
      onNotify('success', `${reportMeta.code} exportado em formato DOCX (Word).`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao gerar DOCX.');
    } finally {
      setExporting(false);
    }
  };

  const handleExportXlsx = async () => {
    setExporting(true);
    try {
      const blob = await generateXlsxBlob([
        {
          name: 'Ocorrencias',
          headers: [
            'Código',
            'Revisão',
            'Disciplina',
            'Pavimento',
            'Documento',
            'Página',
            'Elemento',
            'Descrição',
            'Evidência',
            'Natureza',
            'Comprovação',
            'Referência Normativa',
            'Gravidade',
            'Prioridade',
            'Recomendação',
            'Status',
            'Manifestação Projetista',
          ],
          rows: sortedFindings.map((f) => [
            f.code,
            f.revision,
            f.discipline,
            f.floorLabel,
            f.documentName,
            f.pageNumber ?? '',
            f.element,
            f.description,
            f.evidence,
            f.epistemicType,
            f.verificationStatus,
            f.normReference,
            f.severity,
            f.priority,
            f.recommendation,
            f.status,
            f.designerResponse,
          ]),
        },
        {
          name: 'Divergencias',
          headers: ['Categoria', 'Tópico', 'Memorial', 'Plantas/Sistema', 'Documento', 'Gravidade', 'Status', 'Recomendação'],
          rows: divergences.map((d) => [
            d.category,
            d.topic,
            d.memorialValue,
            d.plansOrSystemValue,
            d.sourceDoc,
            d.severity,
            d.verificationStatus,
            d.recommendation,
          ]),
        },
        {
          name: 'Medicoes',
          headers: ['Rótulo', 'Ferramenta', 'Pavimento', 'Página', 'Comprimento (m)', 'Área (m²)', 'Válida?', 'Nota'],
          rows: bundle.measurements.map((m) => [
            m.label,
            m.toolType,
            m.floorLabel,
            m.pageNumber,
            m.valueMeters !== null ? Number(m.valueMeters.toFixed(3)) : '',
            m.areaM2 !== null ? Number(m.areaM2.toFixed(3)) : '',
            m.isCalibrated ? 'SIM' : 'NAO',
            m.validityNote,
          ]),
        },
        {
          name: 'Simbolos',
          headers: ['Rótulo', 'Categoria', 'Pavimento', 'Página', 'Fonte', 'Confiança %', 'Validação'],
          rows: activeElements.map((e) => [
            e.label,
            e.category,
            e.floorLabel,
            e.pageNumber,
            e.source,
            Math.round(e.confidence * 100),
            e.validationStatus,
          ]),
        },
        {
          name: 'Normas_UF',
          headers: ['Código', 'Título', 'UF', 'Edição', 'Situação', 'Origem'],
          rows: applicableNorms.map((n) => [n.code, n.title, n.jurisdiction, n.edition, n.validityStatus, n.sourceOrigin]),
        },
      ]);
      downloadBlobFile(blob, `SYGMA_Dados_${slug}_${project.activeRevision.replace(/\s+/g, '')}.xlsx`);
      onNotify('success', 'Planilha multi-abas XLSX (Excel) exportada.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao gerar XLSX.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Selector & Export Actions (hidden on print) */}
      <div className="rounded-lg border border-[#DCE3EB] bg-white p-5 space-y-4 no-print">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-display font-bold text-[#102B46]">
              Central de Relatórios Técnicos (8 Modelos Oficiais)
            </h2>
            <p className="text-xs text-[#687786] mt-0.5">
              Identidade visual SYGMA AIS, capa A4, índice automático, tabelas, memórias de cálculo e exportação real em <strong>PDF</strong>, <strong>DOCX</strong> e <strong>XLSX</strong>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-[#334155] mr-1">
              <input
                type="checkbox"
                checked={includeCover}
                onChange={(e) => setIncludeCover(e.target.checked)}
              />
              Capa A4
            </label>
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportPdf()}
              className="rounded-md bg-[#1677A8] text-white px-3.5 py-2 text-xs font-semibold hover:bg-[#102B46] flex items-center gap-1.5 disabled:opacity-45"
            >
              <FileDown className="w-3.5 h-3.5" /> {exporting ? 'Gerando...' : 'Baixar PDF (A4)'}
            </button>
            <button
              type="button"
              onClick={() => triggerSafeNativePrint(onNotify)}
              className="rounded-md border border-[#CBD5E1] text-[#0A2540] bg-white px-3 py-2 text-xs font-semibold hover:bg-[#F3F6F9] flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" /> Imprimir
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportDocx()}
              className="rounded-md border border-[#1677A8] text-[#1677A8] bg-white px-3 py-2 text-xs font-semibold hover:bg-[#F0F9FF] flex items-center gap-1.5 disabled:opacity-45"
            >
              <FileText className="w-3.5 h-3.5" /> Exportar DOCX
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportXlsx()}
              className="rounded-md border border-[#047857] text-[#047857] bg-white px-3 py-2 text-xs font-semibold hover:bg-[#ECFDF5] flex items-center gap-1.5 disabled:opacity-45"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Exportar XLSX
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {REPORT_CATALOG.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setSelectedReportId(r.id)}
              className={`text-left rounded-md border p-3 transition-colors ${
                selectedReportId === r.id
                  ? 'border-[#1677A8] bg-[#F0F9FF]'
                  : 'border-[#DCE3EB] hover:bg-[#F8FAFC]'
              }`}
            >
              <p className="font-mono text-[10.5px] font-bold text-[#1677A8]">{r.code}</p>
              <p className="text-xs font-bold text-[#102B46] mt-0.5">{r.title}</p>
              <p className="text-[10.5px] text-[#687786] mt-0.5 leading-snug">{r.subtitle}</p>
            </button>
          ))}
        </div>
      </div>

      {/* Printable A4 Report Preview */}
      <article className="print-container print-force-light rounded-lg border border-[#DCE3EB] bg-white shadow-sm overflow-hidden">
        {includeCover && (
          <div className="print-cover bg-[#102B46] text-white p-8 sm:p-12 space-y-8 print-page-break">
            <div className="flex items-center justify-between gap-4 border-b border-white/15 pb-6">
              <div className="flex items-center gap-3">
                <SafeImage src={BRAND_ASSETS.icon} alt="SYGMA Fire" className="w-11 h-11 object-contain" loading="eager" />
                <SafeImage src={BRAND_ASSETS.logo} alt="SYGMA AIS" className="h-9 w-auto object-contain rounded-sm" loading="eager" />
              </div>
              <div className="text-right font-mono text-xs text-[#94A3B8]">
                <p>{reportMeta.code}</p>
                <p>{project.activeRevision}</p>
              </div>
            </div>

            <div className="space-y-3 py-8">
              <p className="text-xs font-mono tracking-widest uppercase text-[#00B4D8]">
                SYGMA AI — Fire Protection Project Analyzer
              </p>
              <h1 className="text-2xl sm:text-3xl font-display font-bold leading-tight">
                {reportMeta.title}
              </h1>
              <p className="text-sm text-[#CBD5E1] max-w-xl">{reportMeta.subtitle}</p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 border-t border-white/15 pt-6 text-xs">
              <div>
                <p className="text-[#94A3B8] text-[10.5px]">Empreendimento</p>
                <p className="font-semibold mt-0.5">{project.name}</p>
              </div>
              <div>
                <p className="text-[#94A3B8] text-[10.5px]">Localização / CBM</p>
                <p className="font-semibold mt-0.5">{project.city || '—'}/{state.uf} · {state.agency}</p>
              </div>
              <div>
                <p className="text-[#94A3B8] text-[10.5px]">Responsável Técnico</p>
                <p className="font-semibold mt-0.5">{project.technicalResponsible} {project.creaReg && `(${project.creaReg})`}</p>
              </div>
              <div>
                <p className="text-[#94A3B8] text-[10.5px]">Organização</p>
                <p className="font-semibold mt-0.5">{activeOrg?.tradeName ?? 'SYGMA AIS'}</p>
              </div>
              <div>
                <p className="text-[#94A3B8] text-[10.5px]">Emitido por</p>
                <p className="font-semibold mt-0.5">{user.fullName}</p>
              </div>
              <div>
                <p className="text-[#94A3B8] text-[10.5px]">Data / Versão</p>
                <p className="font-mono font-semibold mt-0.5">{todayStr} · {project.activeRevision}</p>
              </div>
            </div>

            <p className="text-[10.5px] text-[#CBD5E1] border-t border-white/15 pt-4 leading-relaxed">
              {ENGINEERING_DISCLAIMER}
            </p>
          </div>
        )}

        <div className="p-6 sm:p-10 space-y-8 text-xs text-[#1E293B]">
          {/* Auto Index */}
          <section className="border-b border-[#E2E8F0] pb-5">
            <h2 className="text-sm font-bold text-[#102B46] uppercase tracking-wide mb-2">
              Sumário — {reportMeta.code}: {reportMeta.title}
            </h2>
            <ol className="list-decimal pl-5 space-y-1 text-[#475569]">
              <li>Identificação do empreendimento e documentos analisados ({bundle.documents.length})</li>
              <li>Metodologia de análise e critérios de confiabilidade</li>
              {[1, 3].includes(selectedReportId) && <li>Análise das plantas: calibrações, medições ({bundle.measurements.length}) e símbolos ({activeElements.length})</li>}
              {[1, 4].includes(selectedReportId) && <li>Análise dos memoriais ({bundle.memorials.length}) e matriz de divergências ({divergences.length})</li>}
              {[1, 2, 8].includes(selectedReportId) && <li>Referências normativas aplicáveis ({state.uf} + ABNT: {applicableNorms.length})</li>}
              {[1, 5, 7, 8].includes(selectedReportId) && <li>Ocorrências / Plano de correções ({sortedFindings.length})</li>}
              {[1, 6].includes(selectedReportId) && <li>Memórias de cálculo determinísticas ({bundle.calculations.length})</li>}
              <li>Conclusões, limitações e ressalvas técnicas</li>
            </ol>
          </section>

          {/* 1. Project & Documents */}
          <section className="space-y-3 print-avoid-break">
            <h3 className="text-sm font-bold text-[#102B46] border-b border-[#102B46] pb-1">
              1. Identificação do Empreendimento e Documentos Analisados
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded p-3">
              <div><span className="text-[#687786]">Código:</span> <strong className="font-mono">{project.code}</strong></div>
              <div><span className="text-[#687786]">UF / CBM:</span> <strong>{state.uf} ({state.agency})</strong></div>
              <div><span className="text-[#687786]">Ocupação:</span> <strong>Grupo {project.occupancyGroup} {project.occupancyDivision}</strong></div>
              <div><span className="text-[#687786]">Área:</span> <strong className="font-mono">{project.builtAreaM2.toLocaleString('pt-BR')} m²</strong></div>
              <div><span className="text-[#687786]">Altura:</span> <strong className="font-mono">{project.heightM.toFixed(1)} m</strong></div>
              <div><span className="text-[#687786]">Pavimentos:</span> <strong className="font-mono">{project.floorsCount}</strong></div>
              <div><span className="text-[#687786]">População:</span> <strong className="font-mono">{project.estimatedPopulation}</strong></div>
              <div><span className="text-[#687786]">Revisão:</span> <strong className="font-mono">{project.activeRevision}</strong></div>
            </div>

            {bundle.documents.length > 0 && (
              <table className="w-full text-[11px] border border-[#CBD5E1] border-collapse">
                <thead>
                  <tr className="bg-[#102B46] text-white">
                    <th className="p-2 text-left">Arquivo</th>
                    <th className="p-2 text-left">Disciplina</th>
                    <th className="p-2 text-left">Pavimento</th>
                    <th className="p-2 text-left">Rev.</th>
                    <th className="p-2 text-left">Págs</th>
                    <th className="p-2 text-left">Cód. Verificação</th>
                  </tr>
                </thead>
                <tbody>
                  {bundle.documents.map((d) => (
                    <tr key={d.id} className="border-t border-[#E2E8F0]">
                      <td className="p-2 font-medium">{d.fileName}</td>
                      <td className="p-2">{d.discipline}</td>
                      <td className="p-2">{d.floorLabel}</td>
                      <td className="p-2 font-mono">{d.revision}</td>
                      <td className="p-2 font-mono">{d.pageCount}</td>
                      <td className="p-2 font-mono text-[10px]">{d.sha256.slice(0, 12)}…</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {/* 2. Methodology */}
          <section className="space-y-1.5">
            <h3 className="text-sm font-bold text-[#102B46] border-b border-[#102B46] pb-1">
              2. Metodologia e Rastreabilidade
            </h3>
            <p className="leading-relaxed text-[#334155]">
              A auditoria do SYGMA AI integra arquitetura híbrida: processamento vetorial/textual local de documentos, calibração métrica de escalas por dimensão conhecida, motor matemático determinístico independente, catálogo normativo estadual isolado ({state.agency} — {state.uf}) e interpretação multimodal por IA com validação humana obrigatória.
            </p>
          </section>

          {/* Visual Discipline Summary Bar on General / Opinion reports */}
          {[1, 8].includes(selectedReportId) && (
            <section className="space-y-2.5 print-avoid-break">
              <h3 className="text-sm font-bold text-[#102B46] border-b border-[#102B46] pb-1">
                Resumo Gráfico por Disciplina
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {AUDIT_DISCIPLINES.map((disc) => {
                  const open = bundle.findings.filter((f) => f.discipline === disc.value && f.status !== 'RESOLVIDA' && f.status !== 'JUSTIFICADA').length;
                  const tot = bundle.findings.filter((f) => f.discipline === disc.value).length;
                  return (
                    <div key={disc.value} className="flex items-center justify-between border border-[#E2E8F0] rounded px-3 py-1.5 text-[11px]">
                      <span>{disc.label}</span>
                      <span className="font-mono font-bold">{open} aberta(s) / {tot} total</span>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Plans Analysis (REL 1 & 3) */}
          {[1, 3].includes(selectedReportId) && (
            <section className="space-y-3 print-avoid-break">
              <h3 className="text-sm font-bold text-[#102B46] border-b border-[#102B46] pb-1">
                Análise das Plantas — Calibrações, Medições e Símbolos
              </h3>
              <p className="text-[11px] text-[#475569]">
                Calibrações registradas: <strong>{bundle.calibrations.length}</strong> · Medições: <strong>{bundle.measurements.length}</strong> ({bundle.measurements.filter((m) => m.isCalibrated).length} válidas) · Símbolos ativos: <strong>{activeElements.length}</strong> ({activeElements.filter((e) => e.validationStatus === 'CONFIRMADO' || e.validationStatus === 'CORRIGIDO').length} validados).
              </p>
              {bundle.measurements.length > 0 && (
                <table className="w-full text-[11px] border border-[#CBD5E1] border-collapse">
                  <thead>
                    <tr className="bg-[#F1F5F9] text-[#0A2540]">
                      <th className="p-2 text-left">Medição</th>
                      <th className="p-2 text-left">Tipo</th>
                      <th className="p-2 text-left">Pág.</th>
                      <th className="p-2 text-left">Valor</th>
                      <th className="p-2 text-left">Validade técnica</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bundle.measurements.map((m) => (
                      <tr key={m.id} className="border-t border-[#E2E8F0]">
                        <td className="p-2">{m.label}</td>
                        <td className="p-2">{m.toolType}</td>
                        <td className="p-2 font-mono">{m.pageNumber}</td>
                        <td className="p-2 font-mono font-bold">
                          {m.areaM2 !== null ? formatArea(m.areaM2, m.displayUnit) : formatLength(m.valueMeters, m.displayUnit)}
                        </td>
                        <td className={`p-2 ${m.isCalibrated ? 'text-[#047857]' : 'text-[#B91C1C] font-semibold'}`}>
                          {m.validityNote}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}

          {/* Memorials & Divergences (REL 1 & 4) */}
          {[1, 4].includes(selectedReportId) && (
            <section className="space-y-3 print-avoid-break">
              <h3 className="text-sm font-bold text-[#102B46] border-b border-[#102B46] pb-1">
                Análise dos Memoriais e Matriz de Divergências
              </h3>
              {divergences.length === 0 ? (
                <p className="text-[#687786]">Nenhuma divergência automática registrada.</p>
              ) : (
                <table className="w-full text-[11px] border border-[#CBD5E1] border-collapse">
                  <thead>
                    <tr className="bg-[#102B46] text-white">
                      <th className="p-2 text-left">Tópico</th>
                      <th className="p-2 text-left">Memorial</th>
                      <th className="p-2 text-left">Plantas / Sistema</th>
                      <th className="p-2 text-left">Gravidade</th>
                      <th className="p-2 text-left">Recomendação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {divergences.map((d) => (
                      <tr key={d.id} className="border-t border-[#E2E8F0]">
                        <td className="p-2 font-semibold">{d.topic}</td>
                        <td className="p-2 font-mono">{d.memorialValue}</td>
                        <td className="p-2 font-mono">{d.plansOrSystemValue}</td>
                        <td className="p-2 font-bold">{d.severity}</td>
                        <td className="p-2">{d.recommendation}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}

          {/* Normative Analysis (REL 1, 2, 8) */}
          {[1, 2, 8].includes(selectedReportId) && (
            <section className="space-y-3 print-avoid-break">
              <h3 className="text-sm font-bold text-[#102B46] border-b border-[#102B46] pb-1">
                Referências Normativas Aplicáveis ({state.uf} + ABNT)
              </h3>
              <table className="w-full text-[11px] border border-[#CBD5E1] border-collapse">
                <thead>
                  <tr className="bg-[#F1F5F9]">
                    <th className="p-2 text-left">Código</th>
                    <th className="p-2 text-left">Título</th>
                    <th className="p-2 text-left">UF</th>
                    <th className="p-2 text-left">Edição</th>
                    <th className="p-2 text-left">Situação</th>
                  </tr>
                </thead>
                <tbody>
                  {applicableNorms.map((n) => (
                    <tr key={n.id} className="border-t border-[#E2E8F0]">
                      <td className="p-2 font-mono font-semibold">{n.code}</td>
                      <td className="p-2">{n.title}</td>
                      <td className="p-2 font-mono">{n.jurisdiction}</td>
                      <td className="p-2">{n.edition}</td>
                      <td className="p-2 font-mono text-[10px]">{n.validityStatus}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {/* Findings Matrix / Correction Plan (REL 1, 5, 7, 8) */}
          {[1, 5, 7, 8].includes(selectedReportId) && (
            <section className="space-y-3">
              <h3 className="text-sm font-bold text-[#102B46] border-b border-[#102B46] pb-1">
                {selectedReportId === 7 ? 'Plano de Correções Priorizado' : 'Matriz de Ocorrências e Não Conformidades'}
              </h3>
              {sortedFindings.length === 0 ? (
                <p className="text-[#687786]">Nenhuma ocorrência registrada.</p>
              ) : (
                <table className="w-full text-[10.5px] border border-[#CBD5E1] border-collapse">
                  <thead>
                    <tr className="bg-[#102B46] text-white">
                      <th className="p-2 text-left">Cód.</th>
                      <th className="p-2 text-left">Grav. / Pri.</th>
                      <th className="p-2 text-left">Disciplina / Local</th>
                      <th className="p-2 text-left">Elemento &amp; Ocorrência</th>
                      <th className="p-2 text-left">Recomendação / Manifestação</th>
                      <th className="p-2 text-left">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedFindings.map((f) => (
                      <tr key={f.id} className="border-t border-[#E2E8F0] align-top print-avoid-break">
                        <td className="p-2 font-mono font-bold whitespace-nowrap">{f.code}</td>
                        <td className="p-2 whitespace-nowrap">
                          <span className={`font-bold ${SEVERITY_META[f.severity].text}`}>{f.severity}</span>
                          <span className="block text-[9.5px] text-[#687786]">{f.priority}</span>
                        </td>
                        <td className="p-2">
                          <p className="font-semibold">{f.discipline}</p>
                          <p className="text-[#687786]">{f.floorLabel}{f.pageNumber ? ` · p.${f.pageNumber}` : ''}</p>
                        </td>
                        <td className="p-2">
                          <p className="font-semibold">{f.element}</p>
                          <p>{f.description}</p>
                          <p className="text-[9.5px] text-[#687786] mt-0.5">
                            {EPISTEMIC_META[f.epistemicType].label} · {VERIFICATION_META[f.verificationStatus].short} · Ref.: {f.normReference}
                          </p>
                        </td>
                        <td className="p-2">
                          <p>{f.recommendation}</p>
                          {f.designerResponse && (
                            <p className="mt-1 italic text-[#0369A1]">Projetista: {f.designerResponse}</p>
                          )}
                        </td>
                        <td className="p-2 font-mono">{f.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}

          {/* Calculations (REL 1 & 6) */}
          {[1, 6].includes(selectedReportId) && (
            <section className="space-y-3">
              <h3 className="text-sm font-bold text-[#102B46] border-b border-[#102B46] pb-1">
                Memórias de Cálculo Determinísticas
              </h3>
              {bundle.calculations.length === 0 ? (
                <p className="text-[#687786]">Nenhuma memória de cálculo salva ainda.</p>
              ) : (
                bundle.calculations.map((c) => (
                  <pre
                    key={c.id}
                    className="whitespace-pre-wrap font-mono text-[10.5px] bg-[#F8FAFC] border border-[#CBD5E1] rounded p-3 print-avoid-break"
                  >
                    {c.memoryText}
                  </pre>
                ))
              )}
            </section>
          )}

          {/* Conclusions & Limitations */}
          <section className="space-y-2 border-t border-[#CBD5E1] pt-4 print-avoid-break">
            <h3 className="text-sm font-bold text-[#102B46]">Conclusões, Limitações e Ressalvas Técnicas</h3>
            {project.lastDeepAuditSummary ? (
              <>
                <p className="leading-relaxed whitespace-pre-wrap">{project.lastDeepAuditSummary.executiveDiagnosis}</p>
                <p className="leading-relaxed whitespace-pre-wrap font-medium text-[#0A2540]">
                  {project.lastDeepAuditSummary.preliminaryOpinion}
                </p>
                {project.lastDeepAuditSummary.limitations.length > 0 && (
                  <ul className="list-disc pl-5 text-[11px] text-[#475569]">
                    {project.lastDeepAuditSummary.limitations.map((l, i) => (
                      <li key={i}>{l}</li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <p className="text-[#475569]">
                Execute o AI Project Deep Audit para incorporar o diagnóstico executivo consolidado neste parecer preliminar.
              </p>
            )}
            <p className="text-[10.5px] text-[#92400E] bg-[#FFFBEB] border border-[#F59E0B]/40 rounded p-3 mt-3">
              {ENGINEERING_DISCLAIMER}
            </p>
            <div className="pt-8 grid grid-cols-2 gap-8 text-center text-[11px] text-[#475569]">
              <div className="border-t border-[#64748B] pt-1.5">
                <p className="font-semibold text-[#0A2540]">{project.technicalResponsible || 'Engenheiro Responsável'}</p>
                <p className="font-mono text-[10px]">{project.creaReg || 'CREA / CAU'}</p>
              </div>
              <div className="border-t border-[#64748B] pt-1.5">
                <p className="font-semibold text-[#0A2540]">SYGMA FIRE COMPLIANCE AI</p>
                <p className="font-mono text-[10px]">Gerado em {todayStr} · Apoio Técnico (Não substitui ART/RRT)</p>
              </div>
            </div>
          </section>
        </div>
      </article>
    </div>
  );
};
