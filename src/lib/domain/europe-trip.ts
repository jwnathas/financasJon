import type { FullFinancialState } from "../repositories/types";
import { computeProjection } from "./cashflow";
import { formatBRL, round2, sumMoney } from "./money";

export interface EuropeTripItemComputed {
  id: number;
  item: string;
  categoria: string;
  orcadoBrl: number;
  orcadoEur: number;
  pagoBrl: number;
  saldoBrl: number;
  status: string;
  mesAlvo: string;
  indexadoEur: boolean;
  compartilhavelDupla: boolean;
  observacao: string;
}

export interface PointsProgramSimulation {
  programa: "LATAM_PASS" | "AZUL";
  nome: string;
  pontosItau: number;
  bonusPct: number;
  milhasResultantes: number;
  valorMilheiroBrl: number;
  valorEstimadoBrl: number;
  abatimentoAplicavelPassagemBrl: number;
  custoPassagemLiquidoBrl: number;
}

export interface EuropeTripSummary {
  modoViagem: "SOLO" | "DUPLA";
  cotacaoComercialEur: number;
  spreadIofPct: number;
  cotacaoEfetivaEur: number;
  cotacaoAtualizadaEm: string | null;
  cotacaoFonte: string;
  dataEmbarque: string;
  mesesAcumulacao: number;
  reservaSeparadaBrl: number;
  programaMilhasSelecionado: "NENHUM" | "LATAM_PASS" | "AZUL";
  pontosDisponiveis: number;
  simulacaoPontos: {
    latamPass: PointsProgramSimulation;
    azul: PointsProgramSimulation;
    recomendado: "LATAM_PASS" | "AZUL";
  };
  abatimentoPontosBrl: number;
  totalOrcadoBrutoBrl: number;
  totalOrcadoBrutoEur: number;
  metaLiquidaDinheiroBrl: number;
  totalJaPagoBrl: number;
  saldoFaltanteBrl: number;
  aporteMensalNecessarioBrl: number;
  caixaProjetadoEmbarqueBrl: number;
  caixaProjetadoDez27Brl: number;
  diferencaEmbarqueBrl: number;
  diferencaDez27Brl: number;
  progressoEmbarquePct: number;
  progressoDez27Pct: number;
  veredito: {
    codigo: "VIAVEL" | "VIAVEL_COM_MILHAS" | "INSUFICIENTE_VER_DEZ27" | "INSUFICIENTE";
    titulo: string;
    mensagem: string;
  };
  itens: EuropeTripItemComputed[];
}

export function computeEuropeTrip(
  state: FullFinancialState,
  overrides?: {
    modoViagem?: "SOLO" | "DUPLA";
    cotacaoEfetivaEur?: number;
    programaMilhas?: "NENHUM" | "LATAM_PASS" | "AZUL";
    tetoAvulsos?: number;
  }
): EuropeTripSummary {
  const cfg = state.viagemEuropa.config;
  const globalCfg = state.config;

  const modoViagem = (overrides?.modoViagem ?? cfg.modoViagem) as "SOLO" | "DUPLA";
  const cotacaoComercialEur = globalCfg.eurComercialRef;
  const spreadIofPct = globalCfg.eurSpreadIofPct;
  const cotacaoEfetivaEur =
    overrides?.cotacaoEfetivaEur ??
    globalCfg.eurEfetivoRef ??
    round2(cotacaoComercialEur * (1 + spreadIofPct));
  const cotacaoBaseSeed = 6.56;

  const itens: EuropeTripItemComputed[] = state.viagemEuropa.itens.map((row) => {
    const fatorModo =
      modoViagem === "SOLO" && row.compartilhavelDupla ? row.fatorSolo : 1.0;

    // Se a cotação efetiva for igual à base do seed (6,56), mantém o valor auditado exato
    const brlBase =
      row.indexadoEur && Math.abs(cotacaoEfetivaEur - cotacaoBaseSeed) > 0.001
        ? round2(row.baseEur * cotacaoEfetivaEur)
        : row.orcadoBrlBase;

    const orcadoBrl = round2(brlBase * fatorModo);
    const orcadoEur = round2(orcadoBrl / cotacaoEfetivaEur);
    const saldoBrl = round2(Math.max(0, orcadoBrl - row.pagoBrl));

    return {
      id: row.id,
      item: row.item,
      categoria: row.categoria,
      orcadoBrl,
      orcadoEur,
      pagoBrl: row.pagoBrl,
      saldoBrl,
      status: row.status,
      mesAlvo: row.mesAlvo,
      indexadoEur: row.indexadoEur,
      compartilhavelDupla: row.compartilhavelDupla,
      observacao: row.observacao,
    };
  });

  const passagemItem = itens.find((i) => i.categoria === "PASSAGEM");
  const custoPassagem = passagemItem?.orcadoBrl ?? 5600;

  const pontosUsar = cfg.pontosUsar || globalCfg.pontosItauDisponiveis;

  const buildPointsSim = (
    programa: "LATAM_PASS" | "AZUL",
    nome: string,
    bonusPct: number,
    valorMilheiroBrl: number
  ): PointsProgramSimulation => {
    const milhasResultantes = Math.round(pontosUsar * (1 + bonusPct));
    const valorEstimadoBrl = round2((milhasResultantes / 1000) * valorMilheiroBrl);
    const abatimentoAplicavelPassagemBrl = round2(Math.min(custoPassagem, valorEstimadoBrl));
    return {
      programa,
      nome,
      pontosItau: pontosUsar,
      bonusPct,
      milhasResultantes,
      valorMilheiroBrl,
      valorEstimadoBrl,
      abatimentoAplicavelPassagemBrl,
      custoPassagemLiquidoBrl: round2(custoPassagem - abatimentoAplicavelPassagemBrl),
    };
  };

  const latamPass = buildPointsSim(
    "LATAM_PASS",
    "LATAM Pass (+25% bônus)",
    cfg.bonusLatamPct,
    cfg.valorMilheiroLatam
  );
  const azul = buildPointsSim(
    "AZUL",
    "Azul Fidelidade (+80% bônus)",
    cfg.bonusAzulPct,
    cfg.valorMilheiroAzul
  );
  const recomendado =
    latamPass.abatimentoAplicavelPassagemBrl >= azul.abatimentoAplicavelPassagemBrl
      ? "LATAM_PASS"
      : "AZUL";

  const programaMilhasSelecionado = (overrides?.programaMilhas ??
    cfg.programaMilhas) as "NENHUM" | "LATAM_PASS" | "AZUL";

  let abatimentoPontosBrl = cfg.abatimentoPontosItauBrl;
  if (programaMilhasSelecionado === "LATAM_PASS") {
    abatimentoPontosBrl = latamPass.abatimentoAplicavelPassagemBrl;
  } else if (programaMilhasSelecionado === "AZUL") {
    abatimentoPontosBrl = azul.abatimentoAplicavelPassagemBrl;
  } else if (overrides?.programaMilhas === "NENHUM") {
    abatimentoPontosBrl = 0;
  }

  const totalOrcadoBrutoBrl = sumMoney(itens.map((i) => i.orcadoBrl));
  const totalOrcadoBrutoEur = round2(totalOrcadoBrutoBrl / cotacaoEfetivaEur);
  const metaLiquidaDinheiroBrl = round2(Math.max(0, totalOrcadoBrutoBrl - abatimentoPontosBrl));
  const totalJaPagoBrl = sumMoney(itens.map((i) => i.pagoBrl));
  const saldoFaltanteBrl = round2(
    Math.max(0, metaLiquidaDinheiroBrl - totalJaPagoBrl - cfg.reservaSeparadaBrl)
  );

  const mesesAcumulacao = 6; // Jan–Jun/27 para embarque em Jul/27
  const aporteMensalNecessarioBrl = round2(saldoFaltanteBrl / mesesAcumulacao);

  const proj = computeProjection(state, {
    tetoAvulsos: overrides?.tetoAvulsos ?? globalCfg.tetoAvulsosPadrao,
    mesesHorizonte: 14,
  });

  const caixaProjetadoEmbarqueBrl = round2(proj.resumo.caixaJun27 + cfg.reservaSeparadaBrl);
  const caixaProjetadoDez27Brl = round2(proj.resumo.caixaDez27 + cfg.reservaSeparadaBrl);
  const diferencaEmbarqueBrl = round2(caixaProjetadoEmbarqueBrl - metaLiquidaDinheiroBrl);
  const diferencaDez27Brl = round2(caixaProjetadoDez27Brl - metaLiquidaDinheiroBrl);

  const progressoEmbarquePct =
    metaLiquidaDinheiroBrl > 0
      ? round2((caixaProjetadoEmbarqueBrl / metaLiquidaDinheiroBrl) * 100)
      : 100;
  const progressoDez27Pct =
    metaLiquidaDinheiroBrl > 0
      ? round2((caixaProjetadoDez27Brl / metaLiquidaDinheiroBrl) * 100)
      : 100;

  let veredito: EuropeTripSummary["veredito"];
  if (diferencaEmbarqueBrl >= 0) {
    veredito = {
      codigo: abatimentoPontosBrl > 0 ? "VIAVEL_COM_MILHAS" : "VIAVEL",
      titulo: "VIÁVEL PARA JULHO/2027",
      mensagem: `Caixa projetado em Jun/27 cobre 100% da meta líquida com folga de ${formatBRL(diferencaEmbarqueBrl)}.`,
    };
  } else if (diferencaDez27Brl >= 0) {
    veredito = {
      codigo: "INSUFICIENTE_VER_DEZ27",
      titulo: "INSUFICIENTE P/ JUL/27 — VIÁVEL EM DEZ/27",
      mensagem: `Faltam ${formatBRL(Math.abs(diferencaEmbarqueBrl))} para embarcar em Jul/27, mas em Dez/27 o caixa projetado (${formatBRL(caixaProjetadoDez27Brl)}) cobre a viagem com sobra de ${formatBRL(diferencaDez27Brl)}.`,
    };
  } else {
    veredito = {
      codigo: "INSUFICIENTE",
      titulo: "REPLANEJAR ORÇAMENTO OU DATA",
      mensagem: `Mesmo em Dez/27 faltam ${formatBRL(Math.abs(diferencaDez27Brl))}. Considere usar os 100k pontos Itaú ou ajustar o teto de avulsos.`,
    };
  }

  return {
    modoViagem,
    cotacaoComercialEur,
    spreadIofPct,
    cotacaoEfetivaEur,
    cotacaoAtualizadaEm: globalCfg.eurAtualizadoEm,
    cotacaoFonte: globalCfg.eurFonte,
    dataEmbarque: cfg.dataEmbarque,
    mesesAcumulacao,
    reservaSeparadaBrl: cfg.reservaSeparadaBrl,
    programaMilhasSelecionado,
    pontosDisponiveis: pontosUsar,
    simulacaoPontos: {
      latamPass,
      azul,
      recomendado,
    },
    abatimentoPontosBrl,
    totalOrcadoBrutoBrl,
    totalOrcadoBrutoEur,
    metaLiquidaDinheiroBrl,
    totalJaPagoBrl,
    saldoFaltanteBrl,
    aporteMensalNecessarioBrl,
    caixaProjetadoEmbarqueBrl,
    caixaProjetadoDez27Brl,
    diferencaEmbarqueBrl,
    diferencaDez27Brl,
    progressoEmbarquePct,
    progressoDez27Pct,
    veredito,
    itens,
  };
}
