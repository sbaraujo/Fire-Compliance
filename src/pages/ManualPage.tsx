import React, { useRef, useState } from 'react';
import { BookOpen, Download, FileDown, Printer } from 'lucide-react';
import { BRAZIL_STATES, NORMATIVE_HIERARCHY_NOTE, OCCUPANCY_GROUPS } from '../config/brazilNorms';
import { BRAND_ASSETS, TECHNICAL_MEDIA } from '../config/media';
import { generateUserManualPdf, triggerSafeNativePrint } from '../core/pdfGenerator';
import { escapeHtml, triggerFileDownload } from '../core/sanitize';
import {
  LICENSE_TIER_INFO,
  PERMISSION_MATRIX_ROWS,
  ROLE_METADATA,
  ROLE_PERMISSIONS,
} from '../domain/permissions';
import type { LicenseTier, Organization, PublicUser, UserRole } from '../domain/types';
import type { TranslationDictionary } from '../i18n/translations';
import {
  CONFIDENCE_DISCLAIMER,
  CONFIDENCE_TIERS,
  PAGE_CLASSIFICATION_META,
  STANDARD_FIRE_SYMBOLS,
  SYMBOL_GROUPS,
} from '../modules/drawingIntelligence/symbolLibrary';
import type { PageClassification } from '../modules/drawingIntelligence/types';
import { SafeImage } from '../components/ui/SafeImage';

interface ManualPageProps {
  activeOrg: Organization | null;
  user: PublicUser;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
  t: TranslationDictionary;
}

const CHAPTERS = [
  { id: 'man-cap-1', num: '01', title: 'Apresentação e Primeiros Passos' },
  { id: 'man-cap-2', num: '02', title: 'Instalação no Dispositivo e Uso Offline' },
  { id: 'man-cap-3', num: '03', title: 'Acesso, Contas e Segurança' },
  { id: 'man-cap-4', num: '04', title: 'Organizações e Perfis de Permissão' },
  { id: 'man-cap-5', num: '05', title: 'Painel Gerencial, Clientes e Edificações' },
  { id: 'man-cap-6', num: '06', title: 'Importação de Plantas PDF, DXF e Imagens' },
  { id: 'man-cap-7', num: '07', title: 'Calibração de Escala e Medições' },
  { id: 'man-cap-8', num: '08', title: 'Editor CAD 2D, Cobertura, Rotas e Exportação' },
  { id: 'man-cap-9', num: '09', title: 'Faixas de Confiança e Comparador Multi-Planta' },
  { id: 'man-cap-10', num: '10', title: 'SYGMA AI · Análise Inteligente de Projetos' },
  { id: 'man-cap-11', num: '11', title: 'Referencial Normativo Brasileiro (27 UFs)' },
  { id: 'man-cap-12', num: '12', title: 'Backup, LGPD, Dúvidas Frequentes e Glossário' },
] as const;

const ROLES_ORDER: UserRole[] = [
  'ADMIN',
  'ENGENHEIRO_RESPONSAVEL',
  'AUDITOR',
  'INSPETOR',
  'VISUALIZADOR',
];

const PAGE_CLASS_KEYS: PageClassification[] = [
  'A_VETORIAL',
  'B_RASTERIZADO',
  'C_HIBRIDO',
  'D_TEXTUAL',
  'E_TECNICO_DESENHOS',
];

const CAD_SHORTCUTS: ReadonlyArray<{ key: string; action: string }> = [
  { key: 'V / Esc', action: 'Selecionar elemento / cancelar comando ativo' },
  { key: 'H / Espaço', action: 'Mover a prancha livremente (Pan)' },
  { key: 'Roda do mouse', action: 'Aproximar ou afastar o zoom focado no cursor' },
  { key: 'L', action: 'Desenhar linha técnica (com suporte a Ortogonal e Snap)' },
  { key: 'P', action: 'Desenhar polilinha (duplo clique ou Enter finaliza)' },
  { key: 'R', action: 'Desenhar retângulo' },
  { key: 'C', action: 'Desenhar círculo' },
  { key: 'M', action: 'Medição linear rápida entre dois pontos' },
  { key: 'S', action: 'Alternar precisão de atração (Snap) ligada/desligada' },
  { key: 'O', action: 'Alternar modo Ortogonal (0° / 90°)' },
  { key: 'G', action: 'Exibir ou ocultar grade métrica' },
  { key: 'Ctrl + Z / Ctrl + Y', action: 'Desfazer / Refazer última ação no desenho' },
  { key: 'Delete / Backspace', action: 'Excluir elementos selecionados do desenho' },
];

const PRACTICAL_FAQ: ReadonlyArray<{ q: string; a: string }> = [
  {
    q: 'O sistema funciona sem conexão com a internet durante vistorias em campo?',
    a: 'Sim. Todos os cadastros, anexos, plantas importadas, calibrações de escala, desenhos CAD 2D e relatórios de impressão funcionam normalmente sem internet. Apenas o assistente de IA conversacional depende de conexão ativa para consultar o serviço inteligente.',
  },
  {
    q: 'Posso alterar a orientação ou excluir folhas de um PDF sem perder o arquivo original?',
    a: 'Sim. Ao importar um PDF, o arquivo original fica preservado de forma intocável para conferência e auditoria. Todas as rotações, reordenações, recortes e exclusões de folhas atuam exclusivamente sobre a cópia de trabalho.',
  },
  {
    q: 'O que fazer quando a cota escrita na planta não coincide com o tamanho medido no desenho?',
    a: 'Sempre que houver divergência relevante entre o texto da cota e a geometria calibrada, o sistema exibe um alerta. A divergência nunca é corrigida automaticamente: confira se a planta está fora de escala, recalibre usando múltiplas dimensões confiáveis e registre a decisão técnica antes de aprovar.',
  },
  {
    q: 'A cobertura circular de extintores, hidrantes e detectores equivale à aprovação normativa?',
    a: 'Não. A sobreposição de cobertura é um apoio geométrico baseado no raio informado e confirmado pelo engenheiro responsável. Obstáculos físicos, paredes, prateleiras, divisórias, altura de teto e regras específicas do Corpo de Bombeiros do estado devem sempre ser verificados manualmente.',
  },
  {
    q: 'O sistema pode ser usado em outro computador com os mesmos dados?',
    a: 'Sim. Na área Backup & Auditoria, exporte um pacote de backup verificado (.json) no computador de origem e restaure o arquivo no novo computador usando a opção "Mesclar registros" ou "Substituir base integral".',
  },
  {
    q: 'O que significam os itens marcados como [DEMO]?',
    a: 'São registros fictícios de demonstração criados para treinamento e testes. Nunca devem ser utilizados em processos reais de licenciamento. Administradores podem removê-los a qualquer momento na tela de Backup & Auditoria sem afetar os dados reais.',
  },
  {
    q: 'Como salvar este manual completo em PDF com as imagens e tabelas?',
    a: 'Clique no botão "Imprimir / Salvar PDF" no topo desta página. Na janela de impressão do navegador, escolha o destino "Salvar como PDF", selecione papel A4, margens padrão e marque a opção "Gráficos de segundo plano".',
  },
];

const ENGINEERING_GLOSSARY: ReadonlyArray<{ term: string; desc: string }> = [
  {
    term: 'AVCB / CLCB',
    desc: 'Auto de Vistoria e Certificado de Licença do Corpo de Bombeiros (nomenclatura adotada em SP e outros estados; varia conforme a UF).',
  },
  {
    term: 'Calibração de Escala',
    desc: 'Relação exata entre os pontos do arquivo PDF/imagem e as medidas reais da edificação em mm, cm, m, polegadas ou pés.',
  },
  {
    term: 'Cópia de Trabalho',
    desc: 'Versão editável da planta onde o engenheiro gira folhas, oculta páginas auxiliares, recorta pranchas e desenha camadas CAD sem alterar o original.',
  },
  {
    term: 'DXF (R12)',
    desc: 'Formato aberto de intercâmbio CAD 2D compatível com AutoCAD, LibreCAD, QCAD, ZWCAD, BricsCAD e demais softwares técnicos.',
  },
  {
    term: 'Faixa de Confiança',
    desc: 'Indicador operacional (de 0% a 100%) usado para priorizar a revisão humana de elementos detectados automaticamente em plantas.',
  },
  {
    term: 'Passaporte Digital',
    desc: 'Ficha consolidada e imprimível da edificação com identificação, jurisdição estadual, geometria, ocupação, reformas, anexos e histórico.',
  },
  {
    term: 'PDF Vetorial × Rasterizado',
    desc: 'PDF vetorial preserva linhas, arcos e textos reais exportados do CAD. PDF rasterizado é composto por imagem digitalizada (scanner).',
  },
  {
    term: 'PSCIP / PPCI',
    desc: 'Projeto de Segurança Contra Incêndio e Pânico / Plano de Prevenção e Proteção Contra Incêndio submetido ao Corpo de Bombeiros.',
  },
  {
    term: 'Snap (Atração)',
    desc: 'Recurso de precisão CAD que trava o cursor exatamente sobre extremidades, pontos médios, interseções, centros ou grade métrica.',
  },
  {
    term: 'TRRF',
    desc: 'Tempo Requerido de Resistência ao Fogo atribuído a elementos estruturais e de compartimentação conforme norma aplicável.',
  },
];

interface FigureProps {
  num: number;
  src: string;
  alt: string;
  caption: string;
  aspect?: string;
}

const ManualFigure: React.FC<FigureProps> = ({
  num,
  src,
  alt,
  caption,
  aspect = 'aspect-[16/9]',
}) => (
  <figure className="my-4 rounded-md border border-[#DCE3EB] overflow-hidden bg-[#F8FAFC] print-avoid-break">
    <div className={`${aspect} w-full overflow-hidden bg-[#102B46]`}>
      <SafeImage src={src} alt={alt} className="w-full h-full object-cover object-center" />
    </div>
    <figcaption className="px-3.5 py-2 text-[11px] text-[#475569] border-t border-[#DCE3EB] bg-white leading-snug">
      <strong className="text-[#102B46]">Figura {num} — </strong>
      {caption}
    </figcaption>
  </figure>
);

const EngineerWorkflowDiagram: React.FC = () => (
  <figure className="my-4 rounded-md border border-[#DCE3EB] bg-white p-4 print-avoid-break">
    <svg
      viewBox="0 0 820 170"
      className="w-full h-auto"
      role="img"
      aria-label="Fluxo prático de trabalho em 4 etapas no SYGMA FIRE COMPLIANCE AI"
    >
      <rect x="0" y="0" width="820" height="170" rx="6" fill="#F8FAFC" />
      <text
        x="24"
        y="28"
        fontFamily="Inter, Segoe UI, Arial, sans-serif"
        fontSize="11"
        fontWeight="700"
        fill="#102B46"
      >
        FLUXO PRÁTICO DE TRABALHO DO ENGENHEIRO — DO CADASTRO AO RELATÓRIO FINAL
      </text>

      {[
        {
          x: 24,
          num: 'ETAPA 01',
          title: 'Cadastrar',
          l1: 'Organização, clientes e',
          l2: 'edificações com UF, área,',
          l3: 'ocupação e anexos.',
          accent: '#102B46',
        },
        {
          x: 222,
          num: 'ETAPA 02',
          title: 'Importar PDF / DXF',
          l1: 'Subir plantas, classificar',
          l2: 'folhas (A–E), girar/recortar',
          l3: 'e preservar original.',
          accent: '#1677A8',
        },
        {
          x: 420,
          num: 'ETAPA 03',
          title: 'Calibrar & Editar CAD',
          l1: 'Definir escala (4 métodos),',
          l2: 'medir, inserir símbolos,',
          l3: 'coberturas e rotas de fuga.',
          accent: '#0F766E',
        },
        {
          x: 618,
          num: 'ETAPA 04',
          title: 'Auditar & Exportar',
          l1: 'Cruzar memorial × planta',
          l2: 'no SYGMA AI e emitir',
          l3: 'DXF, CSV, PDF e Passaporte.',
          accent: '#B91C1C',
        },
      ].map((step, idx) => (
        <g key={step.num}>
          <rect
            x={step.x}
            y="46"
            width="176"
            height="102"
            rx="6"
            fill="#FFFFFF"
            stroke="#CBD5E1"
            strokeWidth="1.2"
          />
          <rect x={step.x} y="46" width="176" height="24" rx="6" fill={step.accent} />
          <rect x={step.x} y="62" width="176" height="8" fill={step.accent} />
          <text
            x={step.x + 12}
            y="62"
            fontFamily="Inter, Segoe UI, Arial, sans-serif"
            fontSize="9.5"
            fontWeight="700"
            fill="#FFFFFF"
          >
            {step.num}
          </text>
          <text
            x={step.x + 12}
            y="90"
            fontFamily="Inter, Segoe UI, Arial, sans-serif"
            fontSize="12"
            fontWeight="700"
            fill="#0A2540"
          >
            {step.title}
          </text>
          <text
            x={step.x + 12}
            y="108"
            fontFamily="Inter, Segoe UI, Arial, sans-serif"
            fontSize="9.5"
            fill="#475569"
          >
            {step.l1}
          </text>
          <text
            x={step.x + 12}
            y="122"
            fontFamily="Inter, Segoe UI, Arial, sans-serif"
            fontSize="9.5"
            fill="#475569"
          >
            {step.l2}
          </text>
          <text
            x={step.x + 12}
            y="136"
            fontFamily="Inter, Segoe UI, Arial, sans-serif"
            fontSize="9.5"
            fill="#475569"
          >
            {step.l3}
          </text>
          {idx < 3 && (
            <g>
              <line
                x1={step.x + 178}
                y1="97"
                x2={step.x + 193}
                y2="97"
                stroke="#1677A8"
                strokeWidth="2"
              />
              <polygon
                points={`${step.x + 198},97 ${step.x + 190},92 ${step.x + 190},102`}
                fill="#1677A8"
              />
            </g>
          )}
        </g>
      ))}
    </svg>
    <figcaption className="mt-2 pt-2 text-[11px] text-[#475569] border-t border-[#DCE3EB]">
      <strong className="text-[#102B46]">Esquema 1 — </strong>
      Sequência recomendada de trabalho no dia a dia: do cadastro da edificação até a auditoria
      inteligente e entrega dos arquivos técnicos (DXF, CSV e PDF).
    </figcaption>
  </figure>
);

const CalibrationMethodsDiagram: React.FC = () => (
  <figure className="my-4 rounded-md border border-[#DCE3EB] bg-white p-4 print-avoid-break">
    <svg
      viewBox="0 0 820 148"
      className="w-full h-auto"
      role="img"
      aria-label="Comparativo visual dos 4 métodos de calibração de escala"
    >
      <rect x="0" y="0" width="820" height="148" rx="6" fill="#F8FAFC" />
      <text
        x="24"
        y="26"
        fontFamily="Inter, Segoe UI, Arial, sans-serif"
        fontSize="11"
        fontWeight="700"
        fill="#102B46"
      >
        OS 4 MÉTODOS DE CALIBRAÇÃO DE ESCALA DISPONÍVEIS NO EDITOR CAD 2D
      </text>

      {[
        {
          x: 24,
          badge: '1. Escala Declarada',
          example: 'Ex.: 1:50, 1:75, 1:100',
          desc1: 'Ideal para PDF vetorial',
          desc2: 'gerado direto do CAD na',
          desc3: 'folha correta (A0 a A4).',
          color: '#102B46',
        },
        {
          x: 222,
          badge: '2. Cota Conhecida',
          example: 'Ex.: vão de porta 0,90 m',
          desc1: 'Clique em dois pontos de',
          desc2: 'uma cota confiável e digite',
          desc3: 'a medida real do projeto.',
          color: '#1677A8',
        },
        {
          x: 420,
          badge: '3. Dois Pontos Livres',
          example: 'Ex.: fachada 24,50 m',
          desc1: 'Prefira a maior dimensão',
          desc2: 'horizontal/vertical para',
          desc3: 'reduzir erro percentual.',
          color: '#0F766E',
        },
        {
          x: 618,
          badge: '4. Múltiplas Dimensões',
          example: 'Ex.: 3 a 6 cotas X e Y',
          desc1: 'Ajuste combinado que',
          desc2: 'calcula resíduo e estima',
          desc3: 'incerteza (±%) da folha.',
          color: '#B45309',
        },
      ].map((m) => (
        <g key={m.badge}>
          <rect
            x={m.x}
            y="42"
            width="176"
            height="88"
            rx="5"
            fill="#FFFFFF"
            stroke="#CBD5E1"
            strokeWidth="1.2"
          />
          <rect x={m.x} y="42" width="4" height="88" rx="2" fill={m.color} />
          <text
            x={m.x + 14}
            y="62"
            fontFamily="Inter, Segoe UI, Arial, sans-serif"
            fontSize="10.5"
            fontWeight="700"
            fill="#0A2540"
          >
            {m.badge}
          </text>
          <text
            x={m.x + 14}
            y="77"
            fontFamily="JetBrains Mono, monospace"
            fontSize="9"
            fill={m.color}
          >
            {m.example}
          </text>
          <text
            x={m.x + 14}
            y="95"
            fontFamily="Inter, Segoe UI, Arial, sans-serif"
            fontSize="9.2"
            fill="#475569"
          >
            {m.desc1}
          </text>
          <text
            x={m.x + 14}
            y="108"
            fontFamily="Inter, Segoe UI, Arial, sans-serif"
            fontSize="9.2"
            fill="#475569"
          >
            {m.desc2}
          </text>
          <text
            x={m.x + 14}
            y="121"
            fontFamily="Inter, Segoe UI, Arial, sans-serif"
            fontSize="9.2"
            fill="#475569"
          >
            {m.desc3}
          </text>
        </g>
      ))}
    </svg>
    <figcaption className="mt-2 pt-2 text-[11px] text-[#475569] border-t border-[#DCE3EB]">
      <strong className="text-[#102B46]">Esquema 2 — </strong>
      Escolha do método de calibração conforme a origem da planta. Para plantas digitalizadas
      (scanner), recomenda-se sempre o método de Múltiplas Dimensões.
    </figcaption>
  </figure>
);

export const ManualPage: React.FC<ManualPageProps> = ({ activeOrg, user, onNotify, t }) => {
  const [includeStateTable, setIncludeStateTable] = useState(true);
  const [pdfBusy, setPdfBusy] = useState(false);
  const articleRef = useRef<HTMLElement>(null);
  const emissionDate = new Date().toLocaleDateString('pt-BR');

  const handleDownloadPdf = async () => {
    setPdfBusy(true);
    try {
      const fileName = await generateUserManualPdf({
        activeOrg,
        user,
        includeStateTable,
        chapters: CHAPTERS,
        shortcuts: CAD_SHORTCUTS,
        faq: PRACTICAL_FAQ,
        glossary: ENGINEERING_GLOSSARY,
      });
      onNotify('success', `Manual oficial baixado em PDF: ${fileName}`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao gerar PDF do manual.');
    } finally {
      setPdfBusy(false);
    }
  };

  const handlePrintPdf = () => {
    triggerSafeNativePrint(onNotify);
  };

  const handleDownloadHtml = () => {
    const safeOrg = escapeHtml(activeOrg?.tradeName ?? 'SYGMA AIS');
    const safeUser = escapeHtml(user.fullName);
    const safeDate = escapeHtml(emissionDate);
    const summaryRows = CHAPTERS.map(
      (c) => `<li><strong>${escapeHtml(c.num)}.</strong> ${escapeHtml(c.title)}</li>`
    ).join('');

    const htmlBody = articleRef.current ? articleRef.current.innerText : '';
    const paragraphs = htmlBody
      .split(/\n{2,}/)
      .map((block) => block.trim())
      .filter(Boolean)
      .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br/>')}</p>`)
      .join('\n');

    const doc = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Manual Oficial de Uso — SYGMA FIRE COMPLIANCE AI (MAN-SYGMA-FC-002)</title>
  <style>
    @page { size: A4; margin: 18mm 15mm; }
    body { font-family: "Segoe UI", Arial, sans-serif; color: #0A2540; line-height: 1.55; max-width: 820px; margin: 0 auto; padding: 24px; }
    header { background: #102B46; color: #fff; padding: 28px; border-radius: 6px; margin-bottom: 24px; }
    h1 { margin: 8px 0 4px; font-size: 24px; }
    .meta { font-size: 12px; color: #CBD5E1; margin-top: 12px; }
    .toc { background: #F3F6F9; border: 1px solid #DCE3EB; padding: 16px 24px; border-radius: 6px; margin-bottom: 24px; }
    .toc ol { columns: 2; gap: 24px; padding-left: 18px; font-size: 12px; }
    .toc li { margin-bottom: 6px; }
    p { font-size: 12px; margin: 0 0 10px; white-space: pre-wrap; }
    footer { border-top: 1px solid #DCE3EB; padding-top: 12px; margin-top: 28px; font-size: 11px; color: #687786; }
  </style>
</head>
<body>
  <header>
    <div style="font-size:11px;letter-spacing:1.2px;text-transform:uppercase;color:#7DD3FC;">SYGMA AIS — Artificial Intelligence Systems</div>
    <h1>SYGMA FIRE COMPLIANCE AI — Manual Oficial de Uso</h1>
    <div>Documento: MAN-SYGMA-FC-002 · Revisão 02 · Direção Técnica: Prof. Sérgio Araújo</div>
    <div class="meta">Organização: ${safeOrg} · Emitido por: ${safeUser} · Data: ${safeDate}</div>
  </header>
  <section class="toc">
    <h2 style="font-size:14px;margin:0 0 10px;color:#102B46;">Sumário Geral</h2>
    <ol>${summaryRows}</ol>
  </section>
  <main>
    ${paragraphs}
  </main>
  <footer>
    SYGMA FIRE COMPLIANCE AI · SYGMA AIS — Artificial Intelligence Systems · Direção Técnica: Prof. Sérgio Araújo · Emitido em ${safeDate}.
  </footer>
</body>
</html>`;

    triggerFileDownload(
      doc,
      `manual_sygma_fire_compliance_rev02_${new Date().toISOString().slice(0, 10)}.html`,
      'text/html;charset=utf-8'
    );
    onNotify('success', 'Manual completo (Rev. 02) baixado em formato HTML imprimível.');
  };

  return (
    <div className="space-y-6">
      {/* Top Action Bar (hidden on print) */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 no-print">
        <div>
          <h1 className="text-2xl font-bold text-[#0A2540] tracking-tight">
            {t.pages.manualTitle}
          </h1>
          <p className="mt-1 text-sm text-[#687786]">{t.pages.manualSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="inline-flex items-center gap-2 rounded-md border border-[#DCE3EB] bg-white px-3 py-1.5 text-xs text-[#475569] cursor-pointer">
            <input
              type="checkbox"
              checked={includeStateTable}
              onChange={(e) => setIncludeStateTable(e.target.checked)}
            />
            <span>Incluir tabela das 27 UFs na impressão</span>
          </label>
          <button
            type="button"
            onClick={handleDownloadHtml}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#DCE3EB] bg-white px-3 py-2 text-xs font-medium text-[#0A2540] hover:bg-[#F3F6F9]"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Baixar HTML</span>
          </button>
          <button
            type="button"
            onClick={handlePrintPdf}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#DCE3EB] bg-white px-3 py-2 text-xs font-medium text-[#0A2540] hover:bg-[#F3F6F9]"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Imprimir</span>
          </button>
          <button
            type="button"
            disabled={pdfBusy}
            onClick={() => void handleDownloadPdf()}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#1677A8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#102B46] disabled:opacity-50"
          >
            <FileDown className="w-3.5 h-3.5" />
            <span>{pdfBusy ? 'Gerando PDF...' : 'Baixar PDF (A4)'}</span>
          </button>
        </div>
      </div>

      {/* Main layout: sticky index sidebar + printable A4 document */}
      <div className="grid xl:grid-cols-[248px_minmax(0,1fr)] gap-6 items-start">
        <aside className="hidden xl:block sticky top-20 rounded-lg border border-[#DCE3EB] bg-white p-4 space-y-3 no-print">
          <div className="flex items-center gap-2 pb-2 border-b border-[#DCE3EB]">
            <BookOpen className="w-4 h-4 text-[#1677A8]" />
            <span className="text-xs font-bold text-[#0A2540] uppercase tracking-wider">
              Sumário · Rev. 02
            </span>
          </div>
          <nav className="space-y-1">
            {CHAPTERS.map((c) => (
              <a
                key={c.id}
                href={`#${c.id}`}
                className="flex items-start gap-2 rounded px-2 py-1.5 text-xs text-[#475569] hover:bg-[#F3F6F9] hover:text-[#0A2540] leading-snug"
              >
                <span className="font-mono text-[10px] font-semibold text-[#1677A8] pt-0.5 shrink-0">
                  {c.num}
                </span>
                <span>{c.title}</span>
              </a>
            ))}
          </nav>
          <p className="text-[10px] text-[#687786] pt-2 border-t border-[#DCE3EB] leading-relaxed">
            Dica: ao imprimir em PDF, ative <strong>Gráficos de segundo plano</strong> e papel{' '}
            <strong>A4</strong> para preservar capa, cabeçalhos e figuras.
          </p>
        </aside>

        {/* Printable Document */}
        <article
          ref={articleRef}
          className="print-container print-force-light rounded-lg border border-[#DCE3EB] bg-white overflow-hidden"
        >
          {/* Official Cover */}
          <header className="bg-[#102B46] text-white p-8 sm:p-12 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/15 pb-6">
              <div className="flex items-center gap-3.5">
                <div className="bg-white/10 p-2 rounded">
                  <SafeImage
                    src={BRAND_ASSETS.logo}
                    alt="Logotipo SYGMA SMS"
                    className="h-9 w-auto object-contain"
                  />
                </div>
                <SafeImage
                  src={BRAND_ASSETS.icon}
                  alt="Ícone SYGMA Fire Compliance AI"
                  className="w-9 h-9 object-contain"
                />
              </div>
              <div className="text-right text-xs font-mono text-[#CBD5E1] space-y-0.5">
                <p>CÓDIGO: MAN-SYGMA-FC-002</p>
                <p>REVISÃO: 02 (ATUALIZADA)</p>
                <p>IDIOMA: PT-BR</p>
              </div>
            </div>

            <div className="space-y-2.5 max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-widest text-[#7DD3FC]">
                Manual Oficial de Uso · Guia Prático Ilustrado
              </p>
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight leading-tight">
                SYGMA FIRE COMPLIANCE AI
              </h2>
              <p className="text-sm sm:text-base text-[#E2E8F0] leading-relaxed">
                Plataforma Profissional de Engenharia de Segurança Contra Incêndios, Importação e
                Calibração de Plantas PDF/CAD 2D e Auditoria Inteligente de Projetos.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-6 border-t border-white/15 text-xs">
              <div>
                <p className="text-[#94A3B8]">Proprietário</p>
                <p className="font-semibold text-white mt-0.5">SYGMA AIS</p>
              </div>
              <div>
                <p className="text-[#94A3B8]">Direção Técnica</p>
                <p className="font-semibold text-white mt-0.5">Prof. Sérgio Araújo</p>
              </div>
              <div>
                <p className="text-[#94A3B8]">Organização Emitente</p>
                <p className="font-semibold text-white mt-0.5">
                  {activeOrg?.tradeName ?? 'Não selecionada'}
                </p>
              </div>
              <div>
                <p className="text-[#94A3B8]">Emissão / Responsável</p>
                <p className="font-semibold text-white mt-0.5">
                  {emissionDate} · {user.fullName}
                </p>
              </div>
            </div>
          </header>

          {/* Document Body */}
          <div className="p-6 sm:p-10 space-y-10 text-sm text-[#334155] leading-relaxed">
            {/* Printable Table of Contents */}
            <section className="rounded-md border border-[#DCE3EB] bg-[#F8FAFC] p-5 print-avoid-break">
              <h3 className="text-sm font-bold text-[#0A2540] uppercase tracking-wider pb-2 border-b border-[#DCE3EB]">
                Sumário Geral — 12 Capítulos
              </h3>
              <ol className="mt-3 grid sm:grid-cols-2 gap-x-8 gap-y-1.5 text-xs">
                {CHAPTERS.map((c) => (
                  <li key={c.id} className="flex items-baseline gap-2">
                    <span className="font-mono font-bold text-[#1677A8]">{c.num}.</span>
                    <a href={`#${c.id}`} className="text-[#0A2540] hover:underline">
                      {c.title}
                    </a>
                  </li>
                ))}
              </ol>
              <p className="mt-3 pt-2 border-t border-[#DCE3EB] text-[11px] text-[#687786]">
                <strong>Nota de Responsabilidade Técnica:</strong> Este software é uma ferramenta
                de apoio à engenharia. Todos os projetos, calibrações, medições, laudos, pareceres
                e relatórios devem ser conferidos e validados pelo profissional legalmente
                habilitado (CREA / CAU) conforme a legislação vigente do Corpo de Bombeiros do
                estado da edificação.
              </p>
            </section>

            {/* CHAPTER 01 */}
            <section id="man-cap-1" className="space-y-4 scroll-mt-20">
              <header className="border-b-2 border-[#102B46] pb-2">
                <p className="text-xs font-mono font-semibold text-[#1677A8]">CAPÍTULO 01</p>
                <h3 className="text-xl font-bold text-[#0A2540]">
                  Apresentação e Primeiros Passos
                </h3>
              </header>
              <p>
                O <strong>SYGMA FIRE COMPLIANCE AI</strong> foi desenvolvido pela{' '}
                <strong>SYGMA AIS — Artificial Intelligence Systems</strong>, sob direção técnica
                do <strong>Prof. Sérgio Araújo</strong>, para apoiar engenheiros autônomos,
                projetistas, consultorias, escritórios de engenharia, indústrias, hospitais,
                hotéis, condomínios e administradoras de edificações no Brasil.
              </p>
              <div className="grid sm:grid-cols-2 gap-4 text-xs print-avoid-break">
                <div className="rounded-md border border-[#DCE3EB] p-4 bg-[#F8FAFC]">
                  <p className="font-bold text-[#0A2540]">Principais recursos disponíveis</p>
                  <ul className="mt-2 space-y-1 list-disc list-inside text-[#475569]">
                    <li>Cadastro completo de organizações, clientes e edificações.</li>
                    <li>Emissão do Passaporte Digital da edificação em PDF e JSON.</li>
                    <li>Importação de plantas PDF, DXF e imagens com original preservado.</li>
                    <li>Calibração de escala por 4 métodos e medições em 5 unidades.</li>
                    <li>Editor CAD 2D com 42 símbolos de incêndio, cobertura e rotas de fuga.</li>
                    <li>Auditoria inteligente e cruzamento memorial × planta (SYGMA AI).</li>
                  </ul>
                </div>
                <div className="rounded-md border border-[#DCE3EB] p-4 bg-[#F8FAFC]">
                  <p className="font-bold text-[#0A2540]">Idiomas e operação prática</p>
                  <ul className="mt-2 space-y-1 list-disc list-inside text-[#475569]">
                    <li>Interface disponível em PT-BR, PT-PT, Espanhol e Inglês.</li>
                    <li>Busca global rápida (<span className="font-mono">Ctrl + K</span>) na barra superior.</li>
                    <li>Salvamento automático no dispositivo, pronto para uso offline.</li>
                    <li>Exportação profissional em DXF R12, CSV, JSON, PNG e PDF A4.</li>
                    <li>Controle de acessos por perfil e histórico completo de alterações.</li>
                    <li>Backup verificado com exportação de portabilidade LGPD.</li>
                  </ul>
                </div>
              </div>

              <EngineerWorkflowDiagram />

              <ManualFigure
                num={1}
                src={TECHNICAL_MEDIA.projectAvcbPt.src}
                alt={TECHNICAL_MEDIA.projectAvcbPt.alt}
                caption={TECHNICAL_MEDIA.projectAvcbPt.caption}
              />
            </section>

            {/* CHAPTER 02 */}
            <section id="man-cap-2" className="space-y-4 scroll-mt-20">
              <header className="border-b-2 border-[#102B46] pb-2">
                <p className="text-xs font-mono font-semibold text-[#1677A8]">CAPÍTULO 02</p>
                <h3 className="text-xl font-bold text-[#0A2540]">
                  Instalação no Dispositivo e Uso Offline
                </h3>
              </header>
              <p>
                A plataforma pode ser utilizada diretamente no navegador ou instalada como aplicativo
                no computador, tablet ou celular. Uma vez aberta, os arquivos e dados ficam
                armazenados no próprio dispositivo, permitindo trabalhar em obras, subsolos, casas
                de bombas e áreas industriais sem sinal de internet.
              </p>
              <div className="grid md:grid-cols-3 gap-4 text-xs print-avoid-break">
                <div className="rounded-md border border-[#DCE3EB] p-4 space-y-1.5">
                  <p className="font-bold text-[#0A2540]">Windows / macOS (Chrome ou Edge)</p>
                  <ol className="list-decimal list-inside space-y-1 text-[#475569]">
                    <li>Abra o endereço da plataforma no navegador.</li>
                    <li>Clique no ícone <strong>Instalar</strong> na barra de endereços ou no botão do topo.</li>
                    <li>Confirme a criação do atalho na área de trabalho.</li>
                  </ol>
                </div>
                <div className="rounded-md border border-[#DCE3EB] p-4 space-y-1.5">
                  <p className="font-bold text-[#0A2540]">Android (Tablets e Celulares)</p>
                  <ol className="list-decimal list-inside space-y-1 text-[#475569]">
                    <li>Abra o sistema no Google Chrome.</li>
                    <li>Toque no menu superior (três pontos).</li>
                    <li>Selecione <strong>Instalar aplicativo</strong> ou <strong>Adicionar à tela inicial</strong>.</li>
                  </ol>
                </div>
                <div className="rounded-md border border-[#DCE3EB] p-4 space-y-1.5">
                  <p className="font-bold text-[#0A2540]">iPad / iPhone (Safari)</p>
                  <ol className="list-decimal list-inside space-y-1 text-[#475569]">
                    <li>Abra o sistema no navegador Safari.</li>
                    <li>Toque no ícone <strong>Compartilhar</strong>.</li>
                    <li>Escolha <strong>Adicionar à Tela de Início</strong> e confirme.</li>
                  </ol>
                </div>
              </div>
              <div className="rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-xs text-[#92400E] print-avoid-break">
                <strong>Recomendação de campo:</strong> ao finalizar uma vistoria ou edição offline
                extensa, acesse <strong>Backup &amp; Auditoria</strong> e salve uma cópia de
                segurança (.json) em pasta externa ou nuvem corporativa. Evite limpar &quot;dados de
                sites&quot; do navegador antes de realizar backup.
              </div>
              <ManualFigure
                num={2}
                src={TECHNICAL_MEDIA.industrialInspectionPt.src}
                alt={TECHNICAL_MEDIA.industrialInspectionPt.alt}
                caption={TECHNICAL_MEDIA.industrialInspectionPt.caption}
              />
            </section>

            {/* CHAPTER 03 */}
            <section id="man-cap-3" className="space-y-4 scroll-mt-20">
              <header className="border-b-2 border-[#102B46] pb-2">
                <p className="text-xs font-mono font-semibold text-[#1677A8]">CAPÍTULO 03</p>
                <h3 className="text-xl font-bold text-[#0A2540]">
                  Acesso, Contas e Segurança
                </h3>
              </header>
              <p>
                No primeiro uso em um dispositivo novo, o sistema apresenta o assistente de
                configuração inicial para criar a primeira organização e a conta do administrador
                responsável.
              </p>
              <ol className="list-decimal list-inside space-y-1.5 text-xs text-[#334155]">
                <li>
                  Preencha o <strong>Nome Fantasia</strong>, o <strong>CNPJ</strong> (opcional),
                  município e estado (UF) da organização.
                </li>
                <li>
                  Informe o nome completo, e-mail, registro profissional (CREA/CAU, se aplicável) e
                  uma <strong>senha forte</strong> (mínimo de 8 caracteres, combinando letras e
                  números).
                </li>
                <li>
                  Opcionalmente, marque a caixa de <strong>exemplos fictícios [DEMO]</strong> caso
                  deseje explorar o sistema com dados ilustrativos desde o primeiro minuto.
                </li>
                <li>
                  Para alterar sua senha a qualquer momento, clique no seu perfil ou acesse{' '}
                  <strong>Usuários</strong> e selecione a ação de redefinição.
                </li>
                <li>
                  Ao utilizar computadores compartilhados, sempre clique em <strong>Sair</strong> na
                  barra lateral ao encerrar o expediente.
                </li>
              </ol>
              <div className="rounded-md border border-[#DCE3EB] bg-[#F8FAFC] p-4 text-xs text-[#475569] print-avoid-break">
                <strong>Proteção de credenciais:</strong> as senhas nunca são exibidas ou gravadas
                em texto aberto e são protegidas com criptografia no próprio dispositivo. Nos
                arquivos de portabilidade LGPD, todas as credenciais de senha são omitidas.
              </div>
            </section>

            {/* CHAPTER 04 */}
            <section id="man-cap-4" className="space-y-4 scroll-mt-20">
              <header className="border-b-2 border-[#102B46] pb-2">
                <p className="text-xs font-mono font-semibold text-[#1677A8]">CAPÍTULO 04</p>
                <h3 className="text-xl font-bold text-[#0A2540]">
                  Organizações e Perfis de Permissão
                </h3>
              </header>
              <p>
                É possível gerenciar mais de uma empresa, filial ou consultoria no mesmo ambiente,
                mantendo clientes, edificações, plantas e auditorias rigorosamente separados por
                organização. Administradores podem alternar a organização ativa pela barra superior.
              </p>

              <div className="overflow-x-auto print-avoid-break">
                <table className="w-full text-left border-collapse text-xs border border-[#DCE3EB]">
                  <thead>
                    <tr className="bg-[#102B46] text-white">
                      <th className="px-3 py-2 font-semibold">Categoria de Licença</th>
                      <th className="px-3 py-2 font-semibold">Público-alvo</th>
                      <th className="px-3 py-2 text-right font-semibold">Limite padrão</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE3EB]">
                    {(Object.keys(LICENSE_TIER_INFO) as LicenseTier[]).map((tier) => (
                      <tr key={tier} className="bg-white">
                        <td className="px-3 py-2 font-semibold text-[#0A2540]">
                          {LICENSE_TIER_INFO[tier].label}
                        </td>
                        <td className="px-3 py-2 text-[#475569]">
                          {LICENSE_TIER_INFO[tier].audience}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[#0A2540]">
                          {LICENSE_TIER_INFO[tier].defaultMaxUsers} usuário(s)
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <h4 className="text-sm font-bold text-[#0A2540] pt-2">
                Matriz de Permissões por Perfil de Acesso
              </h4>
              <p className="text-xs text-[#475569]">
                Cada usuário recebe um dos cinco perfis abaixo, controlando automaticamente o que
                pode visualizar, cadastrar, editar, excluir, importar ou exportar:
              </p>
              <div className="overflow-x-auto print-avoid-break">
                <table className="w-full text-left border-collapse text-[11px] border border-[#DCE3EB]">
                  <thead>
                    <tr className="bg-[#F3F6F9] border-b border-[#DCE3EB] text-[#0A2540]">
                      <th className="px-2.5 py-2 font-semibold">Área</th>
                      <th className="px-2.5 py-2 font-semibold">Ação permitida</th>
                      {ROLES_ORDER.map((r) => (
                        <th key={r} className="px-2 py-2 text-center font-semibold">
                          {ROLE_METADATA[r].shortLabel}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {PERMISSION_MATRIX_ROWS.map((row) => (
                      <tr key={row.key}>
                        <td className="px-2.5 py-1.5 text-[#687786] whitespace-nowrap">
                          {row.domain}
                        </td>
                        <td className="px-2.5 py-1.5 text-[#0A2540]">{row.label}</td>
                        {ROLES_ORDER.map((r) => {
                          const ok = ROLE_PERMISSIONS[r].has(row.key);
                          return (
                            <td
                              key={r}
                              className={`px-2 py-1.5 text-center font-mono font-bold ${
                                ok ? 'text-[#15803D]' : 'text-[#CBD5E1]'
                              }`}
                            >
                              {ok ? '✓' : '—'}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <ManualFigure
                num={3}
                src={TECHNICAL_MEDIA.operationsCenter.src}
                alt={TECHNICAL_MEDIA.operationsCenter.alt}
                caption={TECHNICAL_MEDIA.operationsCenter.caption}
              />
            </section>

            {/* CHAPTER 05 */}
            <section id="man-cap-5" className="space-y-4 scroll-mt-20">
              <header className="border-b-2 border-[#102B46] pb-2">
                <p className="text-xs font-mono font-semibold text-[#1677A8]">CAPÍTULO 05</p>
                <h3 className="text-xl font-bold text-[#0A2540]">
                  Painel Gerencial, Clientes e Edificações
                </h3>
              </header>
              <p>
                O <strong>Painel Gerencial</strong> resume a situação documental da organização
                ativa com indicadores de licenças vigentes, em renovação, próximas do vencimento,
                vencidas e sem documentação informada, além de atalhos diretos para{' '}
                <strong>Drawing · PDF &amp; CAD</strong>, <strong>SYGMA AI · Projetos</strong> e{' '}
                <strong>Backup</strong>.
              </p>
              <div className="grid sm:grid-cols-2 gap-4 text-xs print-avoid-break">
                <div className="rounded-md border border-[#DCE3EB] p-4 space-y-1.5">
                  <p className="font-bold text-[#0A2540]">Cadastro de Clientes</p>
                  <p className="text-[#475569]">
                    Registre pessoa jurídica ou física com CPF/CNPJ formatado, contatos, endereço e
                    observações. Clientes com edificações ativas são protegidos contra exclusão
                    acidental. A tabela pode ser exportada em <strong>CSV</strong>.
                  </p>
                </div>
                <div className="rounded-md border border-[#DCE3EB] p-4 space-y-1.5">
                  <p className="font-bold text-[#0A2540]">Edificações e Passaporte Digital</p>
                  <p className="text-[#475569]">
                    Cadastre área construída, área do terreno, altura, pavimentos, subsolos, grupo
                    e divisão de ocupação, população estimada, sistemas instalados, histórico de
                    reformas e anexos (PDFs, fotos, ARTs). Clique em <strong>Passaporte</strong>{' '}
                    para imprimir ou salvar a ficha completa da edificação em PDF ou JSON.
                  </p>
                </div>
              </div>

              <h4 className="text-sm font-bold text-[#0A2540] pt-1">
                Grupos de Ocupação de Referência (A a M)
              </h4>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs print-avoid-break">
                {OCCUPANCY_GROUPS.map((g) => (
                  <div
                    key={g.code}
                    className="rounded border border-[#DCE3EB] bg-[#F8FAFC] px-3 py-2"
                  >
                    <span className="font-mono font-bold text-[#1677A8]">{g.code}</span>{' '}
                    <span className="text-[#0A2540] font-medium">
                      — {g.label.replace(/^Grupo [A-Z]\s*—\s*/i, '')}
                    </span>
                  </div>
                ))}
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <ManualFigure
                  num={4}
                  src={TECHNICAL_MEDIA.hospitalInspection.src}
                  alt={TECHNICAL_MEDIA.hospitalInspection.alt}
                  caption={TECHNICAL_MEDIA.hospitalInspection.caption}
                />
                <ManualFigure
                  num={5}
                  src={TECHNICAL_MEDIA.extinguisherQrInspection.src}
                  alt={TECHNICAL_MEDIA.extinguisherQrInspection.alt}
                  caption={TECHNICAL_MEDIA.extinguisherQrInspection.caption}
                />
              </div>
            </section>

            {/* CHAPTER 06 */}
            <section id="man-cap-6" className="space-y-4 scroll-mt-20">
              <header className="border-b-2 border-[#102B46] pb-2">
                <p className="text-xs font-mono font-semibold text-[#1677A8]">CAPÍTULO 06</p>
                <h3 className="text-xl font-bold text-[#0A2540]">
                  Importação de Plantas PDF, DXF e Imagens
                </h3>
              </header>
              <p>
                O módulo <strong>Drawing · PDF &amp; CAD</strong> reúne a central profissional de
                importação de pranchas técnicas. Ele aceita múltiplos arquivos simultaneamente em{' '}
                <strong>PDF</strong> (vetorial, rasterizado ou híbrido), <strong>DXF ASCII</strong>{' '}
                e imagens (<strong>PNG, JPG, WebP</strong>).
              </p>

              <div className="grid sm:grid-cols-2 gap-4 text-xs print-avoid-break">
                <div className="rounded-md border border-[#DCE3EB] p-4 space-y-1.5 bg-[#F8FAFC]">
                  <p className="font-bold text-[#0A2540]">Configurações antes de importar</p>
                  <ul className="list-disc list-inside space-y-1 text-[#475569]">
                    <li>
                      <strong>Vínculo com edificação:</strong> associe a prancha à edificação
                      correspondente para rastreabilidade.
                    </li>
                    <li>
                      <strong>Disciplina e revisão:</strong> informe Arquitetura, Hidrantes,
                      Sprinklers, SDAI, Emergência, etc., e o código da revisão (Rev.00, Rev.01…).
                    </li>
                    <li>
                      <strong>Resolução (DPI):</strong> escolha 72 (prévia rápida), 150 (padrão),
                      200 (alta nitidez) ou 300 DPI (pranchas grandes com textos pequenos).
                    </li>
                    <li>
                      <strong>Cancelamento seguro:</strong> a fila exibe progresso por arquivo e
                      permite cancelar importações longas a qualquer instante.
                    </li>
                  </ul>
                </div>
                <div className="rounded-md border border-[#DCE3EB] p-4 space-y-1.5 bg-[#F8FAFC]">
                  <p className="font-bold text-[#0A2540]">Original imutável × Cópia de trabalho</p>
                  <ul className="list-disc list-inside space-y-1 text-[#475569]">
                    <li>
                      <strong>Original protegido:</strong> o arquivo enviado é arquivado sem
                      modificações e protegido contra duplicidade acidental.
                    </li>
                    <li>
                      <strong>Segurança:</strong> arquivos protegidos por senha, corrompidos ou com
                      scripts embutidos são bloqueados automaticamente.
                    </li>
                    <li>
                      <strong>Organização de folhas:</strong> na cópia de trabalho você pode girar
                      cada folha (0°, 90°, 180°, 270°), reordenar páginas, ocultar pranchas
                      auxiliares da análise e recortar a área útil do desenho.
                    </li>
                    <li>
                      <strong>Leitura de textos:</strong> textos são classificados por categoria
                      (ambiente, pavimento, cota, escala, diâmetro DN, vazão, pressão, equipamento,
                      norma) e podem ser revisados.
                    </li>
                  </ul>
                </div>
              </div>

              <h4 className="text-sm font-bold text-[#0A2540] pt-1">
                Classificação Automática das Páginas (Tipos A a E)
              </h4>
              <div className="overflow-x-auto print-avoid-break">
                <table className="w-full text-left border-collapse text-xs border border-[#DCE3EB]">
                  <thead>
                    <tr className="bg-[#F3F6F9] border-b border-[#DCE3EB] text-[#0A2540]">
                      <th className="px-3 py-2 font-semibold">Código</th>
                      <th className="px-3 py-2 font-semibold">Classificação</th>
                      <th className="px-3 py-2 font-semibold">Uso prático recomendado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {PAGE_CLASS_KEYS.map((k) => {
                      const meta = PAGE_CLASSIFICATION_META[k];
                      const tip =
                        k === 'A_VETORIAL'
                          ? 'Melhor precisão: linhas e cantos permitem atração (Snap) direta aos vetores.'
                          : k === 'B_RASTERIZADO'
                          ? 'Planta digitalizada: use 200–300 DPI e calibre com Múltiplas Dimensões.'
                          : k === 'C_HIBRIDO'
                          ? 'Mistura base de imagem com traços vetoriais: confira a calibração em X e Y.'
                          : k === 'D_TEXTUAL'
                          ? 'Ideal para memoriais, legendas, quadros de áreas e especificações.'
                          : 'Prancha completa com carimbo, notas técnicas e elementos gráficos.';
                      return (
                        <tr key={k}>
                          <td className="px-3 py-2 font-mono font-bold text-[#102B46]">
                            {meta.code}
                          </td>
                          <td className="px-3 py-2 font-medium text-[#0A2540]">{meta.label}</td>
                          <td className="px-3 py-2 text-[#475569]">{tip}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <ManualFigure
                num={6}
                src={TECHNICAL_MEDIA.bimPipingCutaway.src}
                alt={TECHNICAL_MEDIA.bimPipingCutaway.alt}
                caption={TECHNICAL_MEDIA.bimPipingCutaway.caption}
              />
            </section>

            {/* CHAPTER 07 */}
            <section id="man-cap-7" className="space-y-4 scroll-mt-20">
              <header className="border-b-2 border-[#102B46] pb-2">
                <p className="text-xs font-mono font-semibold text-[#1677A8]">CAPÍTULO 07</p>
                <h3 className="text-xl font-bold text-[#0A2540]">
                  Calibração de Escala e Medições de Precisão
                </h3>
              </header>
              <p>
                Antes de realizar medições, lançar raios de cobertura ou traçar rotas de fuga, é
                obrigatório calibrar a escala da folha ativa. A plataforma trabalha com{' '}
                <strong>5 unidades de medida</strong> (<strong>mm, cm, m, in, ft</strong>) e{' '}
                <strong>4 métodos de calibração</strong>.
              </p>

              <CalibrationMethodsDiagram />

              <div className="space-y-2 text-xs">
                <h4 className="text-sm font-bold text-[#0A2540]">
                  Passo a passo para calibrar por 2 Pontos ou Cota Conhecida
                </h4>
                <ol className="list-decimal list-inside space-y-1 text-[#334155]">
                  <li>Abra a prancha na aba <strong>Editor CAD 2D</strong>.</li>
                  <li>
                    No painel direito, localize o bloco <strong>Calibração de Escala</strong> e
                    escolha a unidade desejada (padrão: <strong>m</strong>).
                  </li>
                  <li>
                    Selecione o método (por exemplo, <strong>2 Pontos</strong> ou{' '}
                    <strong>Cota conhecida</strong>) e clique em <strong>Iniciar calibração</strong>.
                  </li>
                  <li>
                    Ative o <strong>Snap</strong> para travar o cursor com exatidão nas duas
                    extremidades de uma parede ou cota longa do desenho.
                  </li>
                  <li>
                    Digite o valor real correspondente (ex.: <span className="font-mono">12,50</span>{' '}
                    m) e clique em <strong>Aplicar calibração</strong>.
                  </li>
                  <li>
                    Valide o resultado medindo outra cota conhecida perpendicular à primeira. Em
                    plantas escaneadas, prefira <strong>Múltiplas dimensões</strong> (3 ou mais
                    segmentos) para calcular o erro residual e a incerteza estimada (±%).
                  </li>
                </ol>
              </div>

              <div className="grid sm:grid-cols-2 gap-4 text-xs print-avoid-break">
                <div className="rounded-md border border-[#DCE3EB] p-4 bg-[#F8FAFC]">
                  <p className="font-bold text-[#0A2540]">Ferramentas de medição disponíveis</p>
                  <ul className="mt-1.5 list-disc list-inside space-y-1 text-[#475569]">
                    <li><strong>Linear:</strong> distância exata entre dois pontos.</li>
                    <li><strong>Ângulo (°):</strong> medição angular por 3 pontos.</li>
                    <li><strong>Área e Perímetro:</strong> cálculo automático de polígonos fechados.</li>
                    <li><strong>Largura de Porta:</strong> conferência de vãos livres de saída.</li>
                    <li><strong>Largura de Corredor:</strong> verificação de gargalos de circulação.</li>
                    <li><strong>Distância entre Equipamentos:</strong> conferência de espaçamentos.</li>
                  </ul>
                </div>
                <div className="rounded-md border border-[#FECACA] p-4 bg-[#FEF2F2] text-[#7F1D1D]">
                  <p className="font-bold">Alerta de discrepância (cota × geometria)</p>
                  <p className="mt-1.5 leading-relaxed">
                    Quando uma cota escrita no PDF diverge significativamente do comprimento real
                    medido após a calibração, o sistema destaca a diferença. Por segurança técnica,
                    o sistema <strong>nunca corrige automaticamente</strong> a divergência — o
                    engenheiro deve inspecionar a prancha e decidir manualmente.
                  </p>
                </div>
              </div>
            </section>

            {/* CHAPTER 08 */}
            <section id="man-cap-8" className="space-y-4 scroll-mt-20">
              <header className="border-b-2 border-[#102B46] pb-2">
                <p className="text-xs font-mono font-semibold text-[#1677A8]">CAPÍTULO 08</p>
                <h3 className="text-xl font-bold text-[#0A2540]">
                  Editor CAD 2D, Cobertura, Rotas de Fuga e Exportação
                </h3>
              </header>
              <p>
                A área de trabalho CAD 2D é organizada em quatro zonas: barra superior (modos de
                visualização, zoom, tela cheia e exportações), barra esquerda (ferramentas de
                desenho, medição e edição), prancha central interativa e painel direito (camadas,
                calibração, símbolos, propriedades, cobertura e rotas de fuga).
              </p>

              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs print-avoid-break">
                <div className="rounded border border-[#DCE3EB] p-3">
                  <p className="font-bold text-[#0A2540]">5 Modos de Visualização</p>
                  <p className="text-[#475569] mt-1">
                    Alterne entre <strong>Original</strong>, <strong>Vetorizado</strong>,{' '}
                    <strong>Reconhecido</strong>, <strong>Analisado</strong> e{' '}
                    <strong>Corrigido</strong> para comparar a planta original com as camadas
                    editadas.
                  </p>
                </div>
                <div className="rounded border border-[#DCE3EB] p-3">
                  <p className="font-bold text-[#0A2540]">Desenho e Edição CAD</p>
                  <p className="text-[#475569] mt-1">
                    Linha, Polilinha, Retângulo, Círculo, Arco, Polígono, Hachura, Texto, Cota e
                    Símbolo. Edite com Mover, Copiar, Rotacionar, Escalar, Espelhar (H/V), Offset,
                    Excluir e Desfazer/Refazer.
                  </p>
                </div>
                <div className="rounded border border-[#DCE3EB] p-3">
                  <p className="font-bold text-[#0A2540]">4 Origens de Camada</p>
                  <p className="text-[#475569] mt-1">
                    Separação clara entre geometria <strong>Original</strong> (travável),{' '}
                    <strong>Reconhecida</strong>, <strong>Corrigida</strong> e{' '}
                    <strong>Desenhada pelo usuário</strong>.
                  </p>
                </div>
              </div>

              <h4 className="text-sm font-bold text-[#0A2540] pt-1">
                Biblioteca de Símbolos Técnicos ({STANDARD_FIRE_SYMBOLS.length} símbolos em{' '}
                {SYMBOL_GROUPS.length} categorias)
              </h4>
              <p className="text-xs text-[#475569]">
                Além dos símbolos padronizados abaixo, o escritório pode cadastrar símbolos
                próprios na aba <strong>Símbolos &amp; Confiança</strong> mediante declaração de
                autoria/autorização.
              </p>
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs print-avoid-break">
                {SYMBOL_GROUPS.map((grp) => {
                  const count = STANDARD_FIRE_SYMBOLS.filter((s) => s.group === grp.key).length;
                  return (
                    <div
                      key={grp.key}
                      className="rounded border border-[#DCE3EB] bg-[#F8FAFC] p-3"
                    >
                      <p className="font-mono text-[10px] font-bold text-[#1677A8]">
                        GRUPO {grp.code} · {count} SÍMBOLO(S)
                      </p>
                      <p className="font-semibold text-[#0A2540] mt-0.5">{grp.label}</p>
                    </div>
                  );
                })}
              </div>

              <div className="grid sm:grid-cols-2 gap-4 text-xs print-avoid-break">
                <div className="rounded-md border border-[#DCE3EB] p-4 space-y-1.5">
                  <p className="font-bold text-[#0A2540]">Sobreposição de Cobertura Geométrica</p>
                  <p className="text-[#475569]">
                    Visualize raios de alcance sobre extintores, hidrantes, mangotinhos, detectores
                    ou sprinklers informando o <strong>raio desejado</strong> e a{' '}
                    <strong>fonte normativa</strong>. O recurso destaca áreas cobertas e lacunas
                    visuais; não substitui a verificação de obstáculos e das instruções técnicas do
                    estado.
                  </p>
                </div>
                <div className="rounded-md border border-[#DCE3EB] p-4 space-y-1.5">
                  <p className="font-bold text-[#0A2540]">Rotas de Fuga e Gargalos</p>
                  <p className="text-[#475569]">
                    Marque nós de circulação, saídas de emergência e larguras de passagem para
                    calcular automaticamente o menor percurso até a saída, sugerir{' '}
                    <strong>rota alternativa</strong> e apontar o ponto mais estreito (gargalo) do
                    trajeto.
                  </p>
                </div>
              </div>

              <h4 className="text-sm font-bold text-[#0A2540] pt-1">Atalhos Rápidos de Teclado</h4>
              <div className="overflow-x-auto print-avoid-break">
                <table className="w-full text-left border-collapse text-xs border border-[#DCE3EB]">
                  <thead>
                    <tr className="bg-[#F3F6F9] border-b border-[#DCE3EB] text-[#0A2540]">
                      <th className="px-3 py-1.5 font-semibold w-44">Tecla / Combinação</th>
                      <th className="px-3 py-1.5 font-semibold">Função no Editor CAD 2D</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {CAD_SHORTCUTS.map((sc) => (
                      <tr key={sc.key}>
                        <td className="px-3 py-1.5 font-mono font-semibold text-[#102B46]">
                          {sc.key}
                        </td>
                        <td className="px-3 py-1.5 text-[#475569]">{sc.action}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="rounded-md border border-[#DCE3EB] bg-[#F8FAFC] p-4 text-xs print-avoid-break">
                <p className="font-bold text-[#0A2540]">Formatos de exportação do desenho</p>
                <p className="text-[#475569] mt-1">
                  <strong>DXF R12 (.dxf):</strong> compatível com softwares CAD profissionais com
                  camadas preservadas · <strong>CSV (.csv):</strong> tabela de elementos, símbolos,
                  dimensões e quantitativos segura para planilhas · <strong>JSON (.json):</strong>{' '}
                  cópia estruturada do projeto · <strong>PNG (.png):</strong> imagem da prancha
                  anotada · <strong>Impressão / PDF:</strong> visualização com legenda, escala e
                  carimbo técnico.
                </p>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <ManualFigure
                  num={7}
                  src={TECHNICAL_MEDIA.cadDesignDesk.src}
                  alt={TECHNICAL_MEDIA.cadDesignDesk.alt}
                  caption={TECHNICAL_MEDIA.cadDesignDesk.caption}
                />
                <ManualFigure
                  num={8}
                  src={TECHNICAL_MEDIA.evacuationConcept.src}
                  alt={TECHNICAL_MEDIA.evacuationConcept.alt}
                  caption={TECHNICAL_MEDIA.evacuationConcept.caption}
                />
              </div>
            </section>

            {/* CHAPTER 09 */}
            <section id="man-cap-9" className="space-y-4 scroll-mt-20">
              <header className="border-b-2 border-[#102B46] pb-2">
                <p className="text-xs font-mono font-semibold text-[#1677A8]">CAPÍTULO 09</p>
                <h3 className="text-xl font-bold text-[#0A2540]">
                  Faixas de Confiança e Comparador Multi-Planta
                </h3>
              </header>
              <p>
                Todo elemento identificado automaticamente em uma planta recebe uma pontuação de
                confiança classificada em <strong>4 faixas operacionais</strong> para orientar a
                revisão humana do engenheiro responsável:
              </p>

              <div className="overflow-x-auto print-avoid-break">
                <table className="w-full text-left border-collapse text-xs border border-[#DCE3EB]">
                  <thead>
                    <tr className="bg-[#102B46] text-white">
                      <th className="px-3 py-2 font-semibold">Faixa</th>
                      <th className="px-3 py-2 font-semibold">Classificação</th>
                      <th className="px-3 py-2 font-semibold">Ação recomendada</th>
                      <th className="px-3 py-2 text-center font-semibold">Validação em lote</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE3EB]">
                    {CONFIDENCE_TIERS.map((tier) => (
                      <tr key={tier.key} className="bg-white">
                        <td className="px-3 py-2 font-mono font-bold text-[#0A2540]">
                          {tier.rangeLabel}
                        </td>
                        <td className="px-3 py-2 font-semibold text-[#0A2540]">{tier.title}</td>
                        <td className="px-3 py-2 text-[#475569]">{tier.treatment}</td>
                        <td className="px-3 py-2 text-center font-medium text-[#0A2540]">
                          {tier.allowBatchValidate ? 'Permitida' : 'Somente individual'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-[#687786] italic">{CONFIDENCE_DISCLAIMER}</p>

              <div className="rounded-md border border-[#DCE3EB] bg-[#F8FAFC] p-4 text-xs space-y-1.5 print-avoid-break">
                <p className="font-bold text-[#0A2540]">
                  Comparador Multi-Planta (Rev.00 × Rev.01)
                </p>
                <p className="text-[#475569]">
                  Na aba <strong>Comparador &amp; Testes</strong>, selecione duas pranchas ou
                  revisões diferentes para sobrepô-las visualmente. Ajuste deslocamento horizontal e
                  vertical (X/Y), rotação, escala e transparência (opacidade) para detectar
                  alterações arquitetônicas, novos equipamentos ou diferenças de quantitativo entre
                  revisões.
                </p>
              </div>
            </section>

            {/* CHAPTER 10 */}
            <section id="man-cap-10" className="space-y-4 scroll-mt-20">
              <header className="border-b-2 border-[#102B46] pb-2">
                <p className="text-xs font-mono font-semibold text-[#1677A8]">CAPÍTULO 10</p>
                <h3 className="text-xl font-bold text-[#0A2540]">
                  SYGMA AI · Análise Inteligente de Projetos
                </h3>
              </header>
              <p>
                O módulo <strong>SYGMA AI · Projetos</strong> centraliza a auditoria técnica
                completa de projetos de segurança contra incêndio (PSCIP/PPCI), integrando plantas,
                memoriais descritivos, memoriais de cálculo, especificações e planilhas.
              </p>
              <div className="grid sm:grid-cols-2 gap-4 text-xs print-avoid-break">
                <ul className="list-disc list-inside space-y-1.5 rounded-md border border-[#DCE3EB] p-4 text-[#475569]">
                  <li>
                    <strong className="text-[#0A2540]">Central de Documentos:</strong> importe
                    arquivos por disciplina (arquitetura, hidrantes, sprinklers, SDAI, iluminação,
                    sinalização, gás, controle de fumaça, pressurização).
                  </li>
                  <li>
                    <strong className="text-[#0A2540]">Auditoria Multidisciplinar:</strong>{' '}
                    identifique inconsistências, pendências de compatibilização e itens críticos
                    classificados por severidade.
                  </li>
                  <li>
                    <strong className="text-[#0A2540]">Cruzamento Memorial × Planta:</strong>{' '}
                    confronte áreas, populações, ocupação, vazões, pressões e quantitativos entre o
                    texto do memorial e as pranchas.
                  </li>
                </ul>
                <ul className="list-disc list-inside space-y-1.5 rounded-md border border-[#DCE3EB] p-4 text-[#475569]">
                  <li>
                    <strong className="text-[#0A2540]">Cálculos e Parâmetros:</strong> registre
                    conferências de saídas de emergência, carga de incêndio, hidrantes e sistemas
                    especiais de forma reproduzível.
                  </li>
                  <li>
                    <strong className="text-[#0A2540]">Assistente Normativo (IA):</strong> tire
                    dúvidas técnicas contextualizadas ao projeto em análise (requer conexão ativa
                    com a internet).
                  </li>
                  <li>
                    <strong className="text-[#0A2540]">Relatórios Técnicos:</strong> exporte
                    pareceres de auditoria organizados para envio ao projetista ou cliente final.
                  </li>
                </ul>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <ManualFigure
                  num={9}
                  src={TECHNICAL_MEDIA.detectionAlarmZones.src}
                  alt={TECHNICAL_MEDIA.detectionAlarmZones.alt}
                  caption={TECHNICAL_MEDIA.detectionAlarmZones.caption}
                />
                <ManualFigure
                  num={10}
                  src={TECHNICAL_MEDIA.pumpRoomAudit.src}
                  alt={TECHNICAL_MEDIA.pumpRoomAudit.alt}
                  caption={TECHNICAL_MEDIA.pumpRoomAudit.caption}
                />
              </div>
            </section>

            {/* CHAPTER 11 */}
            <section id="man-cap-11" className="space-y-4 scroll-mt-20">
              <header className="border-b-2 border-[#102B46] pb-2">
                <p className="text-xs font-mono font-semibold text-[#1677A8]">CAPÍTULO 11</p>
                <h3 className="text-xl font-bold text-[#0A2540]">
                  Referencial Normativo Brasileiro — 27 Unidades Federativas
                </h3>
              </header>
              <p className="text-xs text-[#475569]">{NORMATIVE_HIERARCHY_NOTE}</p>
              <p className="text-xs text-[#475569]">
                Ao cadastrar uma edificação, selecione a <strong>UF</strong> correta para que o
                sistema identifique automaticamente o Corpo de Bombeiros competente, o prefixo das
                instruções/normas técnicas e a nomenclatura usual do documento de licenciamento.
              </p>

              {includeStateTable ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[11px] border border-[#DCE3EB]">
                    <thead>
                      <tr className="bg-[#102B46] text-white">
                        <th className="px-2.5 py-2 font-semibold">UF</th>
                        <th className="px-2.5 py-2 font-semibold">Estado</th>
                        <th className="px-2.5 py-2 font-semibold">Órgão</th>
                        <th className="px-2.5 py-2 font-semibold">Prefixo Normativo</th>
                        <th className="px-2.5 py-2 font-semibold">Licença Usual</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {BRAZIL_STATES.map((st) => (
                        <tr key={st.uf} className="bg-white">
                          <td className="px-2.5 py-1.5 font-mono font-bold text-[#102B46]">
                            {st.uf}
                          </td>
                          <td className="px-2.5 py-1.5 text-[#0A2540]">{st.name}</td>
                          <td className="px-2.5 py-1.5 font-mono text-[#475569]">{st.agency}</td>
                          <td className="px-2.5 py-1.5 text-[#475569]">{st.normPrefix}</td>
                          <td className="px-2.5 py-1.5 text-[#0A2540]">
                            {st.typicalLicenseTerms}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="rounded border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-3 text-xs text-[#687786]">
                  Tabela detalhada das 27 UFs ocultada para esta impressão. Marque a caixa no topo
                  da tela caso deseje incluí-la no PDF.
                </p>
              )}
            </section>

            {/* CHAPTER 12 */}
            <section id="man-cap-12" className="space-y-5 scroll-mt-20">
              <header className="border-b-2 border-[#102B46] pb-2">
                <p className="text-xs font-mono font-semibold text-[#1677A8]">CAPÍTULO 12</p>
                <h3 className="text-xl font-bold text-[#0A2540]">
                  Backup, LGPD, Dúvidas Frequentes e Glossário
                </h3>
              </header>

              <div className="grid sm:grid-cols-2 gap-4 text-xs print-avoid-break">
                <div className="rounded-md border border-[#DCE3EB] p-4 space-y-1.5 bg-[#F8FAFC]">
                  <p className="font-bold text-[#0A2540]">Rotina recomendada de backup</p>
                  <ul className="list-disc list-inside space-y-1 text-[#475569]">
                    <li>
                      Exporte um backup verificado (<span className="font-mono">.json</span>) ao
                      final de cada semana ou entrega importante.
                    </li>
                    <li>
                      Na restauração, arquivos adulterados ou corrompidos são bloqueados
                      automaticamente antes de gravar no dispositivo.
                    </li>
                    <li>
                      Use <strong>Mesclar registros</strong> para unir dados sem apagar cadastros
                      recentes, ou <strong>Substituir base integral</strong> para clonar um backup.
                    </li>
                  </ul>
                </div>
                <div className="rounded-md border border-[#DCE3EB] p-4 space-y-1.5 bg-[#F8FAFC]">
                  <p className="font-bold text-[#0A2540]">
                    Privacidade (LGPD) e Verificação de Qualidade
                  </p>
                  <ul className="list-disc list-inside space-y-1 text-[#475569]">
                    <li>
                      Em <strong>Backup &amp; Auditoria</strong>, gere o pacote de portabilidade
                      conforme a Lei nº 13.709/2018 (sem credenciais de senha).
                    </li>
                    <li>
                      Consulte o <strong>Histórico de Auditoria</strong> para rastrear quem criou,
                      editou ou exportou cada registro.
                    </li>
                    <li>
                      As abas de verificação interna em <strong>Drawing · PDF &amp; CAD</strong> e{' '}
                      <strong>SYGMA AI</strong> executam rotinas automáticas em ambiente isolado
                      para confirmar o bom funcionamento do aplicativo sem tocar nos seus dados.
                    </li>
                  </ul>
                </div>
              </div>

              <div className="space-y-2.5">
                <h4 className="text-sm font-bold text-[#0A2540]">
                  Dúvidas Frequentes (FAQ)
                </h4>
                <div className="divide-y divide-[#DCE3EB] rounded-md border border-[#DCE3EB]">
                  {PRACTICAL_FAQ.map((item) => (
                    <div key={item.q} className="p-3.5 text-xs print-avoid-break">
                      <p className="font-bold text-[#0A2540]">{item.q}</p>
                      <p className="text-[#475569] mt-1 leading-relaxed">{item.a}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                <h4 className="text-sm font-bold text-[#0A2540]">
                  Glossário Prático de Engenharia e Operação
                </h4>
                <div className="overflow-x-auto print-avoid-break">
                  <table className="w-full text-left border-collapse text-xs border border-[#DCE3EB]">
                    <thead>
                      <tr className="bg-[#F3F6F9] border-b border-[#DCE3EB] text-[#0A2540]">
                        <th className="px-3 py-2 font-semibold w-48">Termo</th>
                        <th className="px-3 py-2 font-semibold">Significado prático</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {ENGINEERING_GLOSSARY.map((g) => (
                        <tr key={g.term}>
                          <td className="px-3 py-1.5 font-semibold text-[#102B46]">{g.term}</td>
                          <td className="px-3 py-1.5 text-[#475569]">{g.desc}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>

            {/* Footer */}
            <footer className="pt-6 border-t border-[#102B46] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-[#687786]">
              <div>
                <strong className="text-[#0A2540]">SYGMA FIRE COMPLIANCE AI</strong> · Manual
                Oficial de Uso (MAN-SYGMA-FC-002 · Revisão 02)
              </div>
              <div>
                SYGMA AIS — Artificial Intelligence Systems · Direção Técnica: Prof. Sérgio Araújo
                · {emissionDate}
              </div>
            </footer>
          </div>
        </article>
      </div>
    </div>
  );
};
