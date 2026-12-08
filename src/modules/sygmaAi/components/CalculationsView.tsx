import React, { useMemo, useState } from 'react';
import { Calculator, CheckCircle2, Copy, Save, Trash2, AlertTriangle } from 'lucide-react';
import { generateUuid } from '../../../core/crypto';
import type { SessionState } from '../../../domain/types';
import {
  calcAutonomiaBaterias,
  calcBombaIncendio,
  calcCargaIncendioAux,
  calcCoberturaEquipamentos,
  calcDarcyWeisbach,
  calcHazenWilliams,
  calcHidrantesRti,
  calcSaidasPopulacao,
  calcSprinklers,
  type CalculationOutput,
} from '../calculationEngine';
import type { AnalyzerProject, CalculationKind, SavedCalculation } from '../types';

interface CalculationsViewProps {
  session: SessionState;
  project: AnalyzerProject;
  calculations: SavedCalculation[];
  onSaveCalculation: (c: SavedCalculation) => Promise<void>;
  onDeleteCalculation: (id: string) => Promise<void>;
  onNotify: (kind: 'success' | 'error' | 'info', msg: string) => void;
  canEdit: boolean;
}

const CALC_TABS: ReadonlyArray<{ kind: CalculationKind; label: string }> = [
  { kind: 'SAIDAS_POPULACAO', label: 'Saídas & UP' },
  { kind: 'HIDRANTES_RTI', label: 'Hidrantes & RTI' },
  { kind: 'PERDA_CARGA_HAZEN', label: 'Hazen-Williams' },
  { kind: 'PERDA_CARGA_DARCY', label: 'Darcy-Weisbach' },
  { kind: 'SPRINKLERS', label: 'Sprinklers' },
  { kind: 'BOMBA_INCENDIO', label: 'Bomba & NPSHd' },
  { kind: 'AUTONOMIA_BATERIAS', label: 'Baterias (Ah)' },
  { kind: 'COBERTURA_EQUIPAMENTOS', label: 'Cobertura Equip.' },
  { kind: 'CARGA_INCENDIO_AUX', label: 'Carga Incêndio qfi' },
];

export const CalculationsView: React.FC<CalculationsViewProps> = ({
  session,
  project,
  calculations,
  onSaveCalculation,
  onDeleteCalculation,
  onNotify,
  canEdit,
}) => {
  const [kind, setKind] = useState<CalculationKind>('SAIDAS_POPULACAO');
  const [customTitle, setCustomTitle] = useState('');

  // Form states for deterministic calculators
  const [saidas, setSaidas] = useState({
    areaM2: project.builtAreaM2 || 540,
    densidadeM2PorPessoa: 5,
    populacaoInformada: project.estimatedPopulation || 0,
    capacidadeC: 60,
    larguraUnitariaUPm: 0.55,
    larguraDisponivelM: 2.4,
    numSaidasDisponiveis: 2,
  });

  const [hidr, setHidr] = useState({
    numEsguichosSimultaneos: 2,
    vazaoPorEsguichoLmin: 150,
    tempoAutonomiaMin: 60,
    pressaoEsguichoMca: 15,
    perdaMangueiraMca: 8,
    perdaTubulacaoMca: 6.5,
    desnivelGeometricoM: 12,
    rtiProjetadaLitros: 18000,
  });

  const [hw, setHw] = useState({
    vazaoLmin: 300,
    diametroInternoMm: 68.8,
    comprimentoRealM: 48,
    comprimentoEquivalenteM: 22,
    coeficienteC: 120,
  });

  const [dw, setDw] = useState({
    vazaoLmin: 300,
    diametroInternoMm: 68.8,
    comprimentoTotalM: 70,
    rugosidadeAbsolutaMm: 0.045,
    viscosidadeCinematicaM2s: 1.004e-6,
  });

  const [spk, setSpk] = useState({
    areaOperacaoM2: 139,
    densidadeMmMin: 4.1,
    areaCoberturaBicoM2: 12.1,
    fatorK: 80,
    vazaoHidrantesAdicionalLmin: 250,
    tempoAutonomiaMin: 60,
  });

  const [bomba, setBomba] = useState({
    vazaoLmin: 300,
    amtMca: 42,
    rendimentoPercent: 60,
    fatorReservaMotor: 1.15,
    pressaoAtmMca: 10.1,
    alturaSuccaoM: 1.2,
    perdaSuccaoMca: 0.9,
    pressaoVaporMca: 0.24,
  });

  const [bat, setBat] = useState({
    correnteSupervisaoA: 0.25,
    horasSupervisao: 24,
    correnteAlarmeA: 1.8,
    minutosAlarme: 15,
    fatorSeguranca: 1.25,
    bateriaProjetadaAh: 12,
  });

  const [cob, setCob] = useState({
    tipoEquipamento: 'Detector óptico de fumaça',
    areaAmbienteM2: project.builtAreaM2 || 540,
    areaMaximaPorUnidadeM2: 81,
    unidadesEmPlanta: 6,
    raioCoberturaM: 6.3,
  });

  const [qfi, setQfi] = useState({
    areaPisoM2: 108,
    massaCombustivelKg: 3500,
    poderCalorificoMjKg: 19,
    alturaPeDireitoM: 4.2,
  });

  const output: CalculationOutput = useMemo(() => {
    switch (kind) {
      case 'SAIDAS_POPULACAO':
        return calcSaidasPopulacao(saidas);
      case 'HIDRANTES_RTI':
        return calcHidrantesRti(hidr);
      case 'PERDA_CARGA_HAZEN':
        return calcHazenWilliams(hw);
      case 'PERDA_CARGA_DARCY':
        return calcDarcyWeisbach(dw);
      case 'SPRINKLERS':
        return calcSprinklers(spk);
      case 'BOMBA_INCENDIO':
        return calcBombaIncendio(bomba);
      case 'AUTONOMIA_BATERIAS':
        return calcAutonomiaBaterias(bat);
      case 'COBERTURA_EQUIPAMENTOS':
        return calcCoberturaEquipamentos(cob);
      case 'CARGA_INCENDIO_AUX':
        return calcCargaIncendioAux(qfi);
    }
  }, [kind, saidas, hidr, hw, dw, spk, bomba, bat, cob, qfi]);

  const handleSave = async () => {
    await onSaveCalculation({
      id: generateUuid(),
      organizationId: session.activeOrganizationId,
      projectId: project.id,
      kind: output.kind,
      title: customTitle.trim() || output.title,
      discipline: output.discipline,
      formulaLatexText: output.formulaLatexText,
      variablesDesc: output.variablesDesc,
      inputs: output.inputs,
      hypotheses: output.hypotheses,
      results: output.results,
      consistencyChecks: output.consistencyChecks,
      normReference: output.normReference,
      memoryText: output.memoryText,
      createdBy: session.user.fullName,
      createdAt: new Date().toISOString(),
    });
    setCustomTitle('');
    onNotify('success', 'Memória de cálculo salva no projeto (integrada aos relatórios e confrontação).');
  };

  const numField = (label: string, value: number, onChange: (n: number) => void, step = 'any') => (
    <div>
      <label className="block text-[11px] font-medium text-[#334155] mb-1">{label}</label>
      <input
        type="number"
        step={step}
        value={Number.isFinite(value) ? value : 0}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs font-mono text-[#0A2540]"
      />
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-[#DCE3EB] bg-white p-5 space-y-4">
        <div>
          <h2 className="text-base font-display font-bold text-[#102B46] flex items-center gap-2">
            <Calculator className="w-4 h-4 text-[#1677A8]" /> Motor Determinístico de Cálculos de Engenharia
          </h2>
          <p className="text-xs text-[#687786] mt-0.5">
            100% independente da IA generativa e funcional offline. Os coeficientes/limites são informados explicitamente pelo engenheiro para evitar suposições normativas indevidas entre estados.
          </p>
        </div>

        {/* Sub-tabs */}
        <div className="flex flex-wrap gap-1.5 border-b border-[#DCE3EB] pb-3">
          {CALC_TABS.map((t) => (
            <button
              key={t.kind}
              type="button"
              onClick={() => setKind(t.kind)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                kind === t.kind
                  ? 'bg-[#102B46] text-white'
                  : 'bg-[#F3F6F9] text-[#334155] hover:bg-[#E2E8F0]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Inputs */}
          <div className="lg:col-span-5 space-y-3">
            <p className="text-xs font-bold text-[#102B46]">Dados de entrada</p>
            <div className="grid grid-cols-2 gap-3">
              {kind === 'SAIDAS_POPULACAO' && (
                <>
                  {numField('Área do pavimento (m²)', saidas.areaM2, (v) => setSaidas((s) => ({ ...s, areaM2: v })))}
                  {numField('Densidade d (m²/pessoa)', saidas.densidadeM2PorPessoa, (v) => setSaidas((s) => ({ ...s, densidadeM2PorPessoa: v })))}
                  {numField('Pop. manual (0=auto)', saidas.populacaoInformada, (v) => setSaidas((s) => ({ ...s, populacaoInformada: v })), '1')}
                  {numField('Capacidade C (pess/UP)', saidas.capacidadeC, (v) => setSaidas((s) => ({ ...s, capacidadeC: v })), '1')}
                  {numField('Largura 1 UP (m)', saidas.larguraUnitariaUPm, (v) => setSaidas((s) => ({ ...s, larguraUnitariaUPm: v })), '0.01')}
                  {numField('Largura livre disp. (m)', saidas.larguraDisponivelM, (v) => setSaidas((s) => ({ ...s, larguraDisponivelM: v })), '0.05')}
                  {numField('Qtd. saídas disponíveis', saidas.numSaidasDisponiveis, (v) => setSaidas((s) => ({ ...s, numSaidasDisponiveis: v })), '1')}
                </>
              )}
              {kind === 'HIDRANTES_RTI' && (
                <>
                  {numField('Esguichos simultâneos', hidr.numEsguichosSimultaneos, (v) => setHidr((s) => ({ ...s, numEsguichosSimultaneos: v })), '1')}
                  {numField('Vazão / esguicho (L/min)', hidr.vazaoPorEsguichoLmin, (v) => setHidr((s) => ({ ...s, vazaoPorEsguichoLmin: v })))}
                  {numField('Autonomia (min)', hidr.tempoAutonomiaMin, (v) => setHidr((s) => ({ ...s, tempoAutonomiaMin: v })), '1')}
                  {numField('Pressão esguicho (mca)', hidr.pressaoEsguichoMca, (v) => setHidr((s) => ({ ...s, pressaoEsguichoMca: v })))}
                  {numField('Perda mangueira (mca)', hidr.perdaMangueiraMca, (v) => setHidr((s) => ({ ...s, perdaMangueiraMca: v })))}
                  {numField('Perda tubulação (mca)', hidr.perdaTubulacaoMca, (v) => setHidr((s) => ({ ...s, perdaTubulacaoMca: v })))}
                  {numField('Desnível geom. (m)', hidr.desnivelGeometricoM, (v) => setHidr((s) => ({ ...s, desnivelGeometricoM: v })))}
                  {numField('RTI projetada (L)', hidr.rtiProjetadaLitros, (v) => setHidr((s) => ({ ...s, rtiProjetadaLitros: v })), '500')}
                </>
              )}
              {kind === 'PERDA_CARGA_HAZEN' && (
                <>
                  {numField('Vazão Q (L/min)', hw.vazaoLmin, (v) => setHw((s) => ({ ...s, vazaoLmin: v })))}
                  {numField('Diâm. interno D (mm)', hw.diametroInternoMm, (v) => setHw((s) => ({ ...s, diametroInternoMm: v })))}
                  {numField('Comp. real L (m)', hw.comprimentoRealM, (v) => setHw((s) => ({ ...s, comprimentoRealM: v })))}
                  {numField('Comp. equivalente (m)', hw.comprimentoEquivalenteM, (v) => setHw((s) => ({ ...s, comprimentoEquivalenteM: v })))}
                  {numField('Coeficiente C', hw.coeficienteC, (v) => setHw((s) => ({ ...s, coeficienteC: v })), '1')}
                </>
              )}
              {kind === 'PERDA_CARGA_DARCY' && (
                <>
                  {numField('Vazão Q (L/min)', dw.vazaoLmin, (v) => setDw((s) => ({ ...s, vazaoLmin: v })))}
                  {numField('Diâm. interno D (mm)', dw.diametroInternoMm, (v) => setDw((s) => ({ ...s, diametroInternoMm: v })))}
                  {numField('Comp. total L (m)', dw.comprimentoTotalM, (v) => setDw((s) => ({ ...s, comprimentoTotalM: v })))}
                  {numField('Rugosidade ε (mm)', dw.rugosidadeAbsolutaMm, (v) => setDw((s) => ({ ...s, rugosidadeAbsolutaMm: v })), '0.001')}
                </>
              )}
              {kind === 'SPRINKLERS' && (
                <>
                  {numField('Área de operação (m²)', spk.areaOperacaoM2, (v) => setSpk((s) => ({ ...s, areaOperacaoM2: v })))}
                  {numField('Densidade (mm/min)', spk.densidadeMmMin, (v) => setSpk((s) => ({ ...s, densidadeMmMin: v })), '0.1')}
                  {numField('Área / bico (m²)', spk.areaCoberturaBicoM2, (v) => setSpk((s) => ({ ...s, areaCoberturaBicoM2: v })), '0.1')}
                  {numField('Fator K métrico', spk.fatorK, (v) => setSpk((s) => ({ ...s, fatorK: v })))}
                  {numField('Vazão mang. adic. (L/min)', spk.vazaoHidrantesAdicionalLmin, (v) => setSpk((s) => ({ ...s, vazaoHidrantesAdicionalLmin: v })))}
                  {numField('Autonomia (min)', spk.tempoAutonomiaMin, (v) => setSpk((s) => ({ ...s, tempoAutonomiaMin: v })), '1')}
                </>
              )}
              {kind === 'BOMBA_INCENDIO' && (
                <>
                  {numField('Vazão Q (L/min)', bomba.vazaoLmin, (v) => setBomba((s) => ({ ...s, vazaoLmin: v })))}
                  {numField('AMT H (mca)', bomba.amtMca, (v) => setBomba((s) => ({ ...s, amtMca: v })))}
                  {numField('Rendimento η (%)', bomba.rendimentoPercent, (v) => setBomba((s) => ({ ...s, rendimentoPercent: v })))}
                  {numField('Fator margem motor', bomba.fatorReservaMotor, (v) => setBomba((s) => ({ ...s, fatorReservaMotor: v })), '0.05')}
                  {numField('Pressão atm. (mca)', bomba.pressaoAtmMca, (v) => setBomba((s) => ({ ...s, pressaoAtmMca: v })), '0.1')}
                  {numField('Altura sucção (+afog.) m', bomba.alturaSuccaoM, (v) => setBomba((s) => ({ ...s, alturaSuccaoM: v })), '0.1')}
                  {numField('Perda na sucção (mca)', bomba.perdaSuccaoMca, (v) => setBomba((s) => ({ ...s, perdaSuccaoMca: v })), '0.1')}
                  {numField('Pressão vapor (mca)', bomba.pressaoVaporMca, (v) => setBomba((s) => ({ ...s, pressaoVaporMca: v })), '0.01')}
                </>
              )}
              {kind === 'AUTONOMIA_BATERIAS' && (
                <>
                  {numField('I supervisão (A)', bat.correnteSupervisaoA, (v) => setBat((s) => ({ ...s, correnteSupervisaoA: v })), '0.01')}
                  {numField('Tempo supervisão (h)', bat.horasSupervisao, (v) => setBat((s) => ({ ...s, horasSupervisao: v })), '1')}
                  {numField('I alarme / emerg. (A)', bat.correnteAlarmeA, (v) => setBat((s) => ({ ...s, correnteAlarmeA: v })), '0.05')}
                  {numField('Tempo alarme (min)', bat.minutosAlarme, (v) => setBat((s) => ({ ...s, minutosAlarme: v })), '1')}
                  {numField('Fator segurança', bat.fatorSeguranca, (v) => setBat((s) => ({ ...s, fatorSeguranca: v })), '0.05')}
                  {numField('Bateria projetada (Ah)', bat.bateriaProjetadaAh, (v) => setBat((s) => ({ ...s, bateriaProjetadaAh: v })), '0.5')}
                </>
              )}
              {kind === 'COBERTURA_EQUIPAMENTOS' && (
                <>
                  <div className="col-span-2">
                    <label className="block text-[11px] font-medium text-[#334155] mb-1">Equipamento</label>
                    <input
                      type="text"
                      value={cob.tipoEquipamento}
                      onChange={(e) => setCob((s) => ({ ...s, tipoEquipamento: e.target.value }))}
                      className="w-full rounded-md border border-[#CBD5E1] px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  {numField('Área ambiente (m²)', cob.areaAmbienteM2, (v) => setCob((s) => ({ ...s, areaAmbienteM2: v })))}
                  {numField('Área máx / unidade (m²)', cob.areaMaximaPorUnidadeM2, (v) => setCob((s) => ({ ...s, areaMaximaPorUnidadeM2: v })))}
                  {numField('Unidades em planta', cob.unidadesEmPlanta, (v) => setCob((s) => ({ ...s, unidadesEmPlanta: v })), '1')}
                  {numField('Raio cobertura (m)', cob.raioCoberturaM, (v) => setCob((s) => ({ ...s, raioCoberturaM: v })), '0.1')}
                </>
              )}
              {kind === 'CARGA_INCENDIO_AUX' && (
                <>
                  {numField('Área do piso (m²)', qfi.areaPisoM2, (v) => setQfi((s) => ({ ...s, areaPisoM2: v })))}
                  {numField('Massa combustível (kg)', qfi.massaCombustivelKg, (v) => setQfi((s) => ({ ...s, massaCombustivelKg: v })))}
                  {numField('Poder calorífico (MJ/kg)', qfi.poderCalorificoMjKg, (v) => setQfi((s) => ({ ...s, poderCalorificoMjKg: v })))}
                  {numField('Pé-direito médio (m)', qfi.alturaPeDireitoM, (v) => setQfi((s) => ({ ...s, alturaPeDireitoM: v })), '0.1')}
                </>
              )}
            </div>

            {canEdit && (
              <div className="pt-2 space-y-2 border-t border-[#E2E8F0]">
                <input
                  type="text"
                  placeholder="Título opcional (ex.: Térreo — Trecho B1-H03)"
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  className="w-full rounded-md border border-[#CBD5E1] px-2.5 py-1.5 text-xs"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSave()}
                    className="flex-1 rounded-md bg-[#1677A8] text-white py-2 text-xs font-semibold hover:bg-[#102B46] flex items-center justify-center gap-1.5"
                  >
                    <Save className="w-3.5 h-3.5" /> Salvar memória no projeto
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(output.memoryText);
                      onNotify('info', 'Memória de cálculo copiada.');
                    }}
                    className="rounded-md border border-[#CBD5E1] px-3 py-2 text-xs text-[#334155] hover:bg-[#F3F6F9]"
                    title="Copiar memória"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Live Deterministic Results */}
          <div className="lg:col-span-7 space-y-3">
            <div className="rounded-md bg-[#0A2540] text-white p-3 font-mono text-[11.5px] overflow-x-auto">
              <span className="text-[#00B4D8] block text-[10px] mb-0.5">FÓRMULA(S):</span>
              {output.formulaLatexText}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {output.results.map((r, idx) => (
                <div
                  key={idx}
                  className={`rounded-md border p-3 ${
                    r.highlight ? 'border-[#1677A8] bg-[#F0F9FF]' : 'border-[#E2E8F0] bg-[#F8FAFC]'
                  }`}
                >
                  <p className="text-[10.5px] text-[#475569]">{r.label}</p>
                  <p className="text-base font-mono font-bold text-[#102B46] tabular-nums mt-0.5">
                    {r.value} <span className="text-[11px] font-normal text-[#687786]">{r.unit}</span>
                  </p>
                </div>
              ))}
            </div>

            <div className="space-y-1.5">
              {output.consistencyChecks.map((chk, idx) => (
                <div
                  key={idx}
                  className={`rounded-md border p-2.5 text-xs flex items-start gap-2 ${
                    chk.status === 'OK'
                      ? 'border-[#059669]/30 bg-[#ECFDF5] text-[#065F46]'
                      : 'border-[#D97706]/40 bg-[#FFFBEB] text-[#92400E]'
                  }`}
                >
                  {chk.status === 'OK' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{chk.message}</span>
                </div>
              ))}
            </div>

            <div className="text-[11px] text-[#475569] space-y-1 border-t border-[#E2E8F0] pt-2.5">
              <p><strong>Referência normativa:</strong> {output.normReference}</p>
              <p><strong>Hipóteses:</strong> {output.hypotheses.join(' ')}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Saved Calculations Archive */}
      <div className="rounded-lg border border-[#DCE3EB] bg-white overflow-hidden">
        <div className="px-5 py-3 border-b border-[#DCE3EB] bg-[#F8FAFC] flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#102B46]">
            Memórias de cálculo salvas ({calculations.length})
          </h3>
          <span className="text-[11px] text-[#687786]">
            Incluídas automaticamente no Relatório 6 e na auditoria cruzada
          </span>
        </div>
        {calculations.length === 0 ? (
          <p className="p-6 text-center text-xs text-[#687786]">Nenhuma memória salva ainda.</p>
        ) : (
          <div className="divide-y divide-[#E2E8F0]">
            {calculations.map((c) => (
              <details key={c.id} className="group">
                <summary className="px-5 py-3 flex items-center justify-between gap-3 cursor-pointer hover:bg-[#F8FAFC] text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-[#102B46] truncate">{c.title}</p>
                    <p className="text-[10.5px] font-mono text-[#687786]">
                      {c.discipline} · {new Date(c.createdAt).toLocaleString('pt-BR')} · por {c.createdBy}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono text-[11px] text-[#1677A8] hidden sm:inline">
                      {c.results
                        .filter((r) => r.highlight)
                        .slice(0, 2)
                        .map((r) => `${r.value} ${r.unit}`)
                        .join(' · ')}
                    </span>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          void onDeleteCalculation(c.id);
                        }}
                        className="text-[#94A3B8] hover:text-[#B91C1C] p-1"
                        title="Excluir memória"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </summary>
                <div className="px-5 pb-4 pt-1">
                  <pre className="whitespace-pre-wrap font-mono text-[11px] text-[#1E293B] bg-[#F8FAFC] border border-[#DCE3EB] rounded-md p-3">
                    {c.memoryText}
                  </pre>
                </div>
              </details>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
