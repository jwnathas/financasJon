import type {
  FullFinancialState,
  ContaParcelaRow,
  GastoAvulsoRow,
  RendaMensalRow,
} from "../repositories/types";
import { resolveClocks, type DualClockState } from "./clocks";
import {
  competenciaToIdx,
  formatCompetenciaLabel,
  idxToCompetencia,
  round2,
  sumMoney,
} from "./money";

export interface PayableItemView {
  kind: "CONTA" | "AVULSO";
  id: number;
  descricao: string;
  cartaoCode: string;
  meioLabel: string;
  destinatario: string;
  tipo: string;
  categoria: string;
  valor: number;
  pago: boolean;
  pagoEm: string | null;
  parcelaLabel: string | null;
  dataCompra: string | null;
  observacao: string;
}

export interface PaymentGroupSummary {
  key: string;
  label: string;
  destinatario: string;
  quandoPagar: string;
  total: number;
  jaPago: number;
  saldoDevedor: number;
  percentualTotal: number;
  quitado: boolean;
  contaIds: number[];
  avulsoIds: number[];
  itensCount: number;
}

export interface RevolutLimitSummary {
  limiteConstruido: number;
  emAberto: number;
  jaPago: number;
  disponivel: number;
  liberadoTotal: boolean;
}

export interface OpenInvoiceSummary {
  competencia: string;
  label: string;
  idx: number;
  cicloInicio: string;
  cicloFim: string;
  diasRestantes: number;
  contasAtivasCount: number;
  contasAtivasTotal: number;
  fixosTotal: number;
  parceladosTotal: number;
  avulsosCount: number;
  avulsosTotal: number;
  tetoAvulsos: number;
  restanteTetoAvulsos: number;
  percentualTetoAvulsos: number;
  orcamentoDiarioRestante: number;
  totalFaturaProjetada: number;
  contasAtivas: PayableItemView[];
  avulsos: PayableItemView[];
}

export interface DividaMaeSummary {
  valorOriginal: number;
  dataEmprestimo: string;
  jurosAoMes: number;
  totalAbatimentosAnteriores: number;
  totalParcelasPagas: number;
  saldoDevedorAtual: number;
  percentualQuitado: number;
  totalPlanejadoRestante: number;
  abatimentos: FullFinancialState["dividaMae"]["abatimentos"];
  parcelas: FullFinancialState["dividaMae"]["parcelas"];
}

export interface ReembolsoSummary {
  id: number;
  pessoa: string;
  referenciaConta: string;
  valorTotal: number;
  valorParcela: number;
  totalParcelas: number;
  totalRecebido: number;
  totalPendente: number;
  parcelas: FullFinancialState["reembolsos"][number]["parcelas"];
}

export interface MonthlyDashboardSummary {
  clocks: DualClockState;
  competenciaPagar: string;
  competenciaPagarLabel: string;
  disponivelMes: number;
  rendaDetalhes: {
    saldoInicialConta: number;
    salarioLiquido: number;
    beneficiosSaldoLivre: number;
    outrasEntradasReembolsos: number;
    rendaExtra: number;
    salarioRecebido: boolean;
  };
  totalDespesasMes: number;
  fixosMes: number;
  parceladosMes: number;
  avulsosMes: number;
  reembolsoMaeMes: number;
  jaPagoMes: number;
  saldoDevedorMes: number;
  sobraMes: number;
  comprometimentoPct: number;
  percentualQuitadoMes: number;
  caixaMpHoje: number;
  repasseAnaJessicaTotal: number;
  repasseItauBlack: number;
  repasseC6Bank: number;
  boletosProprios: number;
  revolutTotal: number;
  presenteMaeOutros: number;
  revolutLimite: RevolutLimitSummary;
  gruposPagamento: PaymentGroupSummary[];
  itensAPagar: PayableItemView[];
  faturaAberta: OpenInvoiceSummary;
  reembolsos: ReembolsoSummary[];
  dividaMae: DividaMaeSummary;
}

export interface ProjectionMonthRow {
  idx: number;
  competencia: string;
  label: string;
  disponivel: number;
  fixos: number;
  parcelados: number;
  reembolsoMae: number;
  avulsos: number;
  avulsosFonte: "REAL" | "TETO";
  totalSaidas: number;
  saldoMes: number;
  caixaAcumulado: number;
  comprometimentoPct: number;
  parcelasEncerrandoNesteMes: Array<{
    id: number;
    descricao: string;
    valorMensal: number;
  }>;
  alivioProximoMes: number;
}

export interface ProjectionSimulationInput {
  tetoAvulsos?: number; // default config.tetoAvulsosPadrao (600)
  parcelaMaeMensal?: number | null; // null/undefined = usa cronograma real; numero = simula parcela fixa (0..600)
  rendaExtraMensal?: number; // default 0 (aplicada de idx >= 1 em diante)
  mesesHorizonte?: number; // default 14 (Dez/26 a Jan/28), suporta até 25 (Dez/26 a Dez/28)
}

export interface ProjectionResult {
  params: {
    tetoAvulsos: number;
    parcelaMaeMensal: number | null;
    rendaExtraMensal: number;
    mesesHorizonte: number;
  };
  meses: ProjectionMonthRow[];
  resumo: {
    caixaJan27: number;
    caixaJun27: number;
    caixaDez27: number;
    caixaJan28: number;
    caixaFinal: number;
    totalRenda: number;
    totalSaidas: number;
    alivioTotalParcelas2027: number;
  };
  comparativoTetos: Array<{
    nome: string;
    teto: number;
    caixaJan27: number;
    caixaJun27: number;
    caixaDez27: number;
  }>;
  snowballMilestones: Array<{
    competenciaAlivio: string;
    labelAlivio: string;
    alivioMensal: number;
    alivioAcumulado: number;
    itensEncerrados: string[];
  }>;
}

function getRendaTotal(r: RendaMensalRow): number {
  return round2(
    r.saldoInicialConta +
      r.salarioLiquido +
      r.beneficiosSaldoLivre +
      r.outrasEntradasReembolsos +
      r.rendaExtra
  );
}

function formatParcelaLabel(conta: ContaParcelaRow, idx: number): string | null {
  if (conta.tipo !== "PARCELADO" || conta.totalParcelas == null) return null;
  const base = conta.parcelaBaseDez26 ?? 1;
  const atual = base + idx;
  if (atual < 1 || atual > conta.totalParcelas) return null;
  return `${String(atual).padStart(2, "0")}/${String(conta.totalParcelas).padStart(2, "0")}`;
}

export function computeDividaMae(state: FullFinancialState): DividaMaeSummary {
  const { config, abatimentos, parcelas } = state.dividaMae;
  const totalAbatimentosAnteriores = sumMoney(abatimentos.map((a) => a.valor));
  const totalParcelasPagas = sumMoney(
    parcelas.filter((p) => p.pago).map((p) => p.valorPago ?? p.valorPlanejado)
  );
  const saldoDevedorAtual = Math.max(
    0,
    round2(config.valorOriginal - totalAbatimentosAnteriores - totalParcelasPagas)
  );
  const percentualQuitado =
    config.valorOriginal > 0
      ? round2(((config.valorOriginal - saldoDevedorAtual) / config.valorOriginal) * 100)
      : 100;
  const totalPlanejadoRestante = sumMoney(
    parcelas.filter((p) => !p.pago).map((p) => p.valorPlanejado)
  );

  return {
    valorOriginal: config.valorOriginal,
    dataEmprestimo: config.dataEmprestimo,
    jurosAoMes: config.jurosAoMes,
    totalAbatimentosAnteriores,
    totalParcelasPagas,
    saldoDevedorAtual,
    percentualQuitado,
    totalPlanejadoRestante,
    abatimentos,
    parcelas,
  };
}

export function computeReembolsos(state: FullFinancialState): ReembolsoSummary[] {
  return state.reembolsos.map((r) => {
    const totalRecebido = sumMoney(r.parcelas.filter((p) => p.recebido).map((p) => p.valor));
    const totalPendente = sumMoney(r.parcelas.filter((p) => !p.recebido).map((p) => p.valor));
    return {
      id: r.id,
      pessoa: r.pessoa,
      referenciaConta: r.referenciaConta,
      valorTotal: r.valorTotal,
      valorParcela: r.valorParcela,
      totalParcelas: r.totalParcelas,
      totalRecebido,
      totalPendente,
      parcelas: r.parcelas,
    };
  });
}

function getPagamentoMapForCompetencia(
  state: FullFinancialState,
  competencia: string
): Map<number, { pago: boolean; pagoEm: string | null }> {
  const map = new Map<number, { pago: boolean; pagoEm: string | null }>();
  for (const p of state.pagamentosContas) {
    if (p.competencia === competencia) {
      map.set(p.contaId, { pago: p.pago, pagoEm: p.pagoEm });
    }
  }
  return map;
}

export function getActiveContasForIdx(state: FullFinancialState, idx: number): ContaParcelaRow[] {
  return state.contas.filter(
    (c) => c.ativo && c.mesInicioIdx <= idx && c.mesFimIdx >= idx
  );
}

export function getAvulsosForCompetencia(
  state: FullFinancialState,
  competencia: string
): GastoAvulsoRow[] {
  return state.avulsos.filter((a) => a.cicloFatura === competencia);
}

export function computeOpenInvoice(
  state: FullFinancialState,
  clocks: DualClockState
): OpenInvoiceSummary {
  const idx = clocks.faturaAbertaIdx;
  const comp = clocks.faturaAbertaCompetencia;
  const pagMap = getPagamentoMapForCompetencia(state, comp);

  const contasAtivasRows = getActiveContasForIdx(state, idx);
  const avulsosRows = getAvulsosForCompetencia(state, comp);

  const contasAtivas: PayableItemView[] = contasAtivasRows.map((c) => {
    const pag = pagMap.get(c.id);
    return {
      kind: "CONTA",
      id: c.id,
      descricao: c.descricao,
      cartaoCode: c.cartaoCode,
      meioLabel: c.meioLabel,
      destinatario: c.destinatario,
      tipo: c.tipo,
      categoria: c.categoria,
      valor: c.valorMensal,
      pago: pag?.pago ?? false,
      pagoEm: pag?.pagoEm ?? null,
      parcelaLabel: formatParcelaLabel(c, idx),
      dataCompra: c.dataCompra,
      observacao: c.observacao,
    };
  });

  const avulsos: PayableItemView[] = avulsosRows.map((a) => ({
    kind: "AVULSO",
    id: a.id,
    descricao: a.descricao,
    cartaoCode: a.cartaoCode,
    meioLabel: a.meioLabel,
    destinatario: a.destinatario,
    tipo: a.tipoLancamento,
    categoria: a.categoria,
    valor: a.valor,
    pago: a.pago,
    pagoEm: a.pagoEm,
    parcelaLabel: null,
    dataCompra: a.dataCompra,
    observacao: a.observacao,
  }));

  const fixosTotal = sumMoney(
    contasAtivasRows.filter((c) => c.tipo === "FIXO_MENSAL").map((c) => c.valorMensal)
  );
  const parceladosTotal = sumMoney(
    contasAtivasRows.filter((c) => c.tipo === "PARCELADO").map((c) => c.valorMensal)
  );
  const contasAtivasTotal = round2(fixosTotal + parceladosTotal);
  const avulsosTotal = sumMoney(avulsosRows.map((a) => a.valor));
  const tetoAvulsos = state.config.tetoAvulsosPadrao;
  const restanteTetoAvulsos = round2(tetoAvulsos - avulsosTotal);
  const percentualTetoAvulsos =
    tetoAvulsos > 0 ? round2((avulsosTotal / tetoAvulsos) * 100) : 0;
  const orcamentoDiarioRestante = round2(
    Math.max(0, restanteTetoAvulsos) / Math.max(1, clocks.diasRestantesFaturaAberta)
  );

  return {
    competencia: comp,
    label: clocks.faturaAbertaLabel,
    idx,
    cicloInicio: clocks.faturaAbertaCicloInicio,
    cicloFim: clocks.faturaAbertaCicloFim,
    diasRestantes: clocks.diasRestantesFaturaAberta,
    contasAtivasCount: contasAtivasRows.length,
    contasAtivasTotal,
    fixosTotal,
    parceladosTotal,
    avulsosCount: avulsosRows.length,
    avulsosTotal,
    tetoAvulsos,
    restanteTetoAvulsos,
    percentualTetoAvulsos,
    orcamentoDiarioRestante,
    totalFaturaProjetada: round2(contasAtivasTotal + avulsosTotal),
    contasAtivas,
    avulsos,
  };
}

export function computeDashboard(
  state: FullFinancialState,
  overrideDateIso?: string
): MonthlyDashboardSummary {
  const clocks = resolveClocks(state.config, overrideDateIso);
  const compPagar = clocks.mesAPagarCompetencia;
  const idxPagar = clocks.mesAPagarIdx;

  const rendaRow: RendaMensalRow = state.rendaMensal.find(
    (r) => r.competencia === compPagar
  ) ?? {
    competencia: compPagar,
    saldoInicialConta: 0,
    salarioLiquido: state.config.salarioLiquido,
    beneficiosSaldoLivre: state.config.beneficiosSaldoLivre,
    outrasEntradasReembolsos: 0,
    rendaExtra: 0,
    salarioRecebido: false,
    observacao: "",
    updatedAt: "",
  };

  const disponivelMes = getRendaTotal(rendaRow);
  const pagMap = getPagamentoMapForCompetencia(state, compPagar);
  const contasRows = getActiveContasForIdx(state, idxPagar);
  const avulsosRows = getAvulsosForCompetencia(state, compPagar);

  const maeParcelaMes = state.dividaMae.parcelas.find((p) => p.mesRef === compPagar);
  const reembolsoMaeMes = maeParcelaMes ? maeParcelaMes.valorPlanejado : 0;
  const reembolsoMaePagoMes =
    maeParcelaMes && maeParcelaMes.pago
      ? (maeParcelaMes.valorPago ?? maeParcelaMes.valorPlanejado)
      : 0;

  const itensAPagar: PayableItemView[] = [
    ...contasRows.map((c) => {
      const pag = pagMap.get(c.id);
      return {
        kind: "CONTA" as const,
        id: c.id,
        descricao: c.descricao,
        cartaoCode: c.cartaoCode,
        meioLabel: c.meioLabel,
        destinatario: c.destinatario,
        tipo: c.tipo,
        categoria: c.categoria,
        valor: c.valorMensal,
        pago: pag?.pago ?? false,
        pagoEm: pag?.pagoEm ?? null,
        parcelaLabel: formatParcelaLabel(c, idxPagar),
        dataCompra: c.dataCompra,
        observacao: c.observacao,
      };
    }),
    ...avulsosRows.map((a) => ({
      kind: "AVULSO" as const,
      id: a.id,
      descricao: a.descricao,
      cartaoCode: a.cartaoCode,
      meioLabel: a.meioLabel,
      destinatario: a.destinatario,
      tipo: a.tipoLancamento,
      categoria: a.categoria,
      valor: a.valor,
      pago: a.pago,
      pagoEm: a.pagoEm,
      parcelaLabel: null,
      dataCompra: a.dataCompra,
      observacao: a.observacao,
    })),
  ];

  const fixosMes = sumMoney(
    contasRows.filter((c) => c.tipo === "FIXO_MENSAL").map((c) => c.valorMensal)
  );
  const parceladosMes = sumMoney(
    contasRows.filter((c) => c.tipo === "PARCELADO").map((c) => c.valorMensal)
  );
  const avulsosMes = sumMoney(avulsosRows.map((a) => a.valor));
  const totalDespesasMes = round2(fixosMes + parceladosMes + avulsosMes + reembolsoMaeMes);

  const jaPagoItens = sumMoney(itensAPagar.filter((i) => i.pago).map((i) => i.valor));
  const jaPagoMes = round2(jaPagoItens + reembolsoMaePagoMes);
  const saldoDevedorMes = round2(totalDespesasMes - jaPagoMes);
  const sobraMes = round2(disponivelMes - totalDespesasMes);
  const comprometimentoPct =
    disponivelMes > 0 ? round2((totalDespesasMes / disponivelMes) * 100) : 0;
  const percentualQuitadoMes =
    totalDespesasMes > 0 ? round2((jaPagoMes / totalDespesasMes) * 100) : 100;

  // Caixa real hoje no Mercado Pago:
  // saldo_inicial_conta (2.149,19 em Dez/26) + salário se já recebido + reembolsos já recebidos do mês - total já pago do mês
  const reembolsosRecebidosMes = sumMoney(
    state.reembolsos.flatMap((r) =>
      r.parcelas
        .filter((p) => p.competencia === compPagar && p.recebido)
        .map((p) => p.valor)
    )
  );
  const salarioJaEmConta = rendaRow.salarioRecebido
    ? round2(rendaRow.salarioLiquido + rendaRow.beneficiosSaldoLivre + rendaRow.rendaExtra)
    : 0;
  const baseSaldoMp =
    compPagar === state.config.competenciaBaseIdx0
      ? rendaRow.saldoInicialConta || state.config.saldoInicialEquivalenteDez26
      : rendaRow.saldoInicialConta;
  const caixaMpHoje = round2(baseSaldoMp + salarioJaEmConta + reembolsosRecebidosMes - jaPagoMes);

  // Quebra por destino / grupo
  const isItau = (i: PayableItemView) => i.cartaoCode.startsWith("ITAU_");
  const isC6 = (i: PayableItemView) => i.cartaoCode === "C6_ANA_JESSICA";
  const isBoleto = (i: PayableItemView) => i.cartaoCode === "BOLETO_PROPRIO";
  const isRevolut = (i: PayableItemView) => i.cartaoCode === "REVOLUT_JONATHAS";
  const isOutro = (i: PayableItemView) =>
    !isItau(i) && !isC6(i) && !isBoleto(i) && !isRevolut(i);

  const buildGroup = (
    key: string,
    label: string,
    destinatario: string,
    quandoPagar: string,
    items: PayableItemView[]
  ): PaymentGroupSummary => {
    const total = sumMoney(items.map((i) => i.valor));
    const jaPago = sumMoney(items.filter((i) => i.pago).map((i) => i.valor));
    const saldoDevedor = round2(total - jaPago);
    return {
      key,
      label,
      destinatario,
      quandoPagar,
      total,
      jaPago,
      saldoDevedor,
      percentualTotal: totalDespesasMes > 0 ? round2((total / totalDespesasMes) * 100) : 0,
      quitado: items.length > 0 && Math.abs(saldoDevedor) < 0.01,
      contaIds: items.filter((i) => i.kind === "CONTA").map((i) => i.id),
      avulsoIds: items.filter((i) => i.kind === "AVULSO").map((i) => i.id),
      itensCount: items.length,
    };
  };

  const itauItems = itensAPagar.filter(isItau);
  const c6Items = itensAPagar.filter(isC6);
  const boletoItems = itensAPagar.filter(isBoleto);
  const revolutItems = itensAPagar.filter(isRevolut);
  const outroItems = itensAPagar.filter(isOutro);

  const grpItau = buildGroup(
    "ANA_JESSICA_ITAU",
    "Ana Jéssica — Itaú Black (5222 + 8605 + 2877)",
    "ANA_JESSICA",
    "1º dia útil do mês seguinte",
    itauItems
  );
  const grpC6 = buildGroup(
    "ANA_JESSICA_C6",
    "Ana Jéssica — C6 Bank (Celular C6)",
    "ANA_JESSICA",
    "1º dia útil do mês seguinte",
    c6Items
  );
  const grpBoletos = buildGroup(
    "JONATHAS_BOLETOS",
    "Jonathas — Boletos Próprios (Internet, Vivo, Ipanema, Nubank)",
    "JONATHAS",
    "Dia 24 a 30 do mês",
    boletoItems
  );
  const grpRevolut = buildGroup(
    "JONATHAS_REVOLUT",
    "Jonathas — Cartão Revolut (Limite Construído R$ 300)",
    "JONATHAS",
    "Fatura Revolut própria",
    revolutItems
  );
  const grpOutros = buildGroup(
    "OUTROS",
    "Presente de Mãe / Outros",
    "OUTRO_CONFERIR",
    "Conferir Pix / banco",
    outroItems
  );

  const repasseItauBlack = grpItau.total;
  const repasseC6Bank = grpC6.total;
  const repasseAnaJessicaTotal = round2(repasseItauBlack + repasseC6Bank);

  // Limite construído Revolut: liberado automaticamente quando itens Revolut são pagos
  const revolutLimite: RevolutLimitSummary = {
    limiteConstruido: state.config.revolutLimiteConstruido,
    emAberto: Math.max(0, grpRevolut.saldoDevedor),
    jaPago: grpRevolut.jaPago,
    disponivel: round2(
      Math.max(0, state.config.revolutLimiteConstruido - Math.max(0, grpRevolut.saldoDevedor))
    ),
    liberadoTotal: grpRevolut.saldoDevedor <= 0.005,
  };

  return {
    clocks,
    competenciaPagar: compPagar,
    competenciaPagarLabel: clocks.mesAPagarLabel,
    disponivelMes,
    rendaDetalhes: {
      saldoInicialConta: rendaRow.saldoInicialConta,
      salarioLiquido: rendaRow.salarioLiquido,
      beneficiosSaldoLivre: rendaRow.beneficiosSaldoLivre,
      outrasEntradasReembolsos: rendaRow.outrasEntradasReembolsos,
      rendaExtra: rendaRow.rendaExtra,
      salarioRecebido: rendaRow.salarioRecebido,
    },
    totalDespesasMes,
    fixosMes,
    parceladosMes,
    avulsosMes,
    reembolsoMaeMes,
    jaPagoMes,
    saldoDevedorMes,
    sobraMes,
    comprometimentoPct,
    percentualQuitadoMes,
    caixaMpHoje,
    repasseAnaJessicaTotal,
    repasseItauBlack,
    repasseC6Bank,
    boletosProprios: grpBoletos.total,
    revolutTotal: grpRevolut.total,
    presenteMaeOutros: grpOutros.total,
    revolutLimite,
    gruposPagamento: [grpItau, grpC6, grpBoletos, grpRevolut, grpOutros],
    itensAPagar,
    faturaAberta: computeOpenInvoice(state, clocks),
    reembolsos: computeReembolsos(state),
    dividaMae: computeDividaMae(state),
  };
}

function buildSimulatedMaeSchedule(
  state: FullFinancialState,
  parcelaMaeMensal: number | null | undefined,
  mesesHorizonte: number
): Map<string, number> {
  const map = new Map<string, number>();

  if (parcelaMaeMensal === null || parcelaMaeMensal === undefined) {
    for (const p of state.dividaMae.parcelas) {
      map.set(p.mesRef, p.valorPlanejado);
    }
    return map;
  }

  if (parcelaMaeMensal <= 0) {
    return map;
  }

  // Simula quitação a partir de Mar/27 (idx 3) até zerar o saldo devedor atual
  const divida = computeDividaMae(state);
  let restante = round2(divida.saldoDevedorAtual + divida.totalParcelasPagas);
  for (let idx = 3; idx < mesesHorizonte && restante > 0.005; idx++) {
    const comp = idxToCompetencia(idx, state.config.competenciaBaseIdx0);
    const parcela = round2(Math.min(parcelaMaeMensal, restante));
    map.set(comp, parcela);
    restante = round2(restante - parcela);
  }
  return map;
}

export function computeProjection(
  state: FullFinancialState,
  input: ProjectionSimulationInput = {}
): ProjectionResult {
  const tetoAvulsos = input.tetoAvulsos ?? state.config.tetoAvulsosPadrao;
  const parcelaMaeMensal = input.parcelaMaeMensal ?? null;
  const rendaExtraMensal = input.rendaExtraMensal ?? 0;
  const mesesHorizonte = Math.max(14, Math.min(25, input.mesesHorizonte ?? 14));

  const rendaByComp = new Map(state.rendaMensal.map((r) => [r.competencia, r]));
  const maeMap = buildSimulatedMaeSchedule(state, parcelaMaeMensal, mesesHorizonte);

  const meses: ProjectionMonthRow[] = [];
  let caixaAcumulado = 0;

  for (let idx = 0; idx < mesesHorizonte; idx++) {
    const comp = idxToCompetencia(idx, state.config.competenciaBaseIdx0);
    const rendaRow = rendaByComp.get(comp);
    const baseDisponivel = rendaRow
      ? getRendaTotal(rendaRow)
      : state.config.rendaMensalPadrao;
    const disponivel = round2(baseDisponivel + (idx >= 1 ? rendaExtraMensal : 0));

    const activeContas = getActiveContasForIdx(state, idx);
    const fixos = sumMoney(
      activeContas.filter((c) => c.tipo === "FIXO_MENSAL").map((c) => c.valorMensal)
    );
    const parcelados = sumMoney(
      activeContas.filter((c) => c.tipo === "PARCELADO").map((c) => c.valorMensal)
    );
    const reembolsoMae = maeMap.get(comp) ?? 0;

    const avulsosMesRows = getAvulsosForCompetencia(state, comp);
    const hasRealAvulsos = avulsosMesRows.length > 0;
    const avulsos = hasRealAvulsos ? sumMoney(avulsosMesRows.map((a) => a.valor)) : tetoAvulsos;

    const totalSaidas = round2(fixos + parcelados + reembolsoMae + avulsos);
    const saldoMes = round2(disponivel - totalSaidas);
    caixaAcumulado = round2(caixaAcumulado + saldoMes);
    const comprometimentoPct =
      disponivel > 0 ? round2((totalSaidas / disponivel) * 100) : 0;

    const parcelasEncerrandoNesteMes = activeContas
      .filter((c) => c.tipo === "PARCELADO" && c.mesFimIdx === idx)
      .map((c) => ({ id: c.id, descricao: c.descricao, valorMensal: c.valorMensal }));

    const alivioProximoMes = sumMoney(
      parcelasEncerrandoNesteMes.map((p) => p.valorMensal)
    );

    meses.push({
      idx,
      competencia: comp,
      label: formatCompetenciaLabel(comp),
      disponivel,
      fixos,
      parcelados,
      reembolsoMae,
      avulsos,
      avulsosFonte: hasRealAvulsos ? "REAL" : "TETO",
      totalSaidas,
      saldoMes,
      caixaAcumulado,
      comprometimentoPct,
      parcelasEncerrandoNesteMes,
      alivioProximoMes,
    });
  }

  const findCaixa = (comp: string) =>
    meses.find((m) => m.competencia === comp)?.caixaAcumulado ?? 0;

  // Marcos do Efeito Bola de Neve (alívio acumulado no mês seguinte ao término de cada bloco)
  const snowballMilestones: ProjectionResult["snowballMilestones"] = [];
  let alivioAcumulado = 0;
  for (let i = 0; i < meses.length - 1; i++) {
    const m = meses[i];
    if (m.alivioProximoMes > 0) {
      alivioAcumulado = round2(alivioAcumulado + m.alivioProximoMes);
      const next = meses[i + 1];
      snowballMilestones.push({
        competenciaAlivio: next.competencia,
        labelAlivio: next.label,
        alivioMensal: m.alivioProximoMes,
        alivioAcumulado,
        itensEncerrados: m.parcelasEncerrandoNesteMes.map((p) => p.descricao),
      });
    }
  }

  // Comparativo padrão dos 3 cenários de teto (600, 800, 1000) mantendo mesma parcela mãe/renda extra
  const comparativoTetos = [
    { nome: "Econômico (Recomendado)", teto: 600 },
    { nome: "Equilibrado", teto: 800 },
    { nome: "Teto Máximo", teto: 1000 },
  ].map((cen) => {
    const sim =
      cen.teto === tetoAvulsos
        ? meses
        : computeProjectionMonthsOnly(
            state,
            cen.teto,
            parcelaMaeMensal,
            rendaExtraMensal,
            Math.max(14, mesesHorizonte)
          );
    const getC = (comp: string) => sim.find((x) => x.competencia === comp)?.caixaAcumulado ?? 0;
    return {
      nome: cen.nome,
      teto: cen.teto,
      caixaJan27: getC("2027-01-01"),
      caixaJun27: getC("2027-06-01"),
      caixaDez27: getC("2027-12-01"),
    };
  });

  const parceladosDez26 = meses[0]?.parcelados ?? 0;
  const parceladosDez27 = meses.find((m) => m.competencia === "2027-12-01")?.parcelados ?? 0;

  return {
    params: {
      tetoAvulsos,
      parcelaMaeMensal,
      rendaExtraMensal,
      mesesHorizonte,
    },
    meses,
    resumo: {
      caixaJan27: findCaixa("2027-01-01"),
      caixaJun27: findCaixa("2027-06-01"),
      caixaDez27: findCaixa("2027-12-01"),
      caixaJan28: findCaixa("2028-01-01"),
      caixaFinal: meses[meses.length - 1]?.caixaAcumulado ?? 0,
      totalRenda: sumMoney(meses.map((m) => m.disponivel)),
      totalSaidas: sumMoney(meses.map((m) => m.totalSaidas)),
      alivioTotalParcelas2027: round2(Math.max(0, parceladosDez26 - parceladosDez27)),
    },
    comparativoTetos,
    snowballMilestones,
  };
}

function computeProjectionMonthsOnly(
  state: FullFinancialState,
  tetoAvulsos: number,
  parcelaMaeMensal: number | null,
  rendaExtraMensal: number,
  mesesHorizonte: number
): Array<{ competencia: string; caixaAcumulado: number }> {
  const rendaByComp = new Map(state.rendaMensal.map((r) => [r.competencia, r]));
  const maeMap = buildSimulatedMaeSchedule(state, parcelaMaeMensal, mesesHorizonte);
  const out: Array<{ competencia: string; caixaAcumulado: number }> = [];
  let acum = 0;
  for (let idx = 0; idx < mesesHorizonte; idx++) {
    const comp = idxToCompetencia(idx, state.config.competenciaBaseIdx0);
    const r = rendaByComp.get(comp);
    const disp = round2((r ? getRendaTotal(r) : state.config.rendaMensalPadrao) + (idx >= 1 ? rendaExtraMensal : 0));
    const active = getActiveContasForIdx(state, idx);
    const contasTotal = sumMoney(active.map((c) => c.valorMensal));
    const mae = maeMap.get(comp) ?? 0;
    const avRows = getAvulsosForCompetencia(state, comp);
    const av = avRows.length > 0 ? sumMoney(avRows.map((a) => a.valor)) : tetoAvulsos;
    acum = round2(acum + (disp - round2(contasTotal + mae + av)));
    out.push({ competencia: comp, caixaAcumulado: acum });
  }
  return out;
}

export { competenciaToIdx, idxToCompetencia };
