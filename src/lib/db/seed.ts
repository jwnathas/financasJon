import fs from "fs";
import path from "path";
import type { Client } from "@libsql/client";
import { ensureSchema, type FinOpsDb } from "./client";
import * as schema from "./schema";
import { buildDedupHash, round2 } from "../domain/money";

export interface SeedJsonData {
  meta: {
    schema_version: string;
    data_base: string;
    competencia_base_idx_0: string;
    dia_fechamento_fatura: number;
    dia_virada_fatura_aberta: number;
    dia_virada_mes_a_pagar: number;
    moeda: string;
    titular_sistema: string;
  };
  configuracoes: {
    renda_mensal_padrao: number;
    salario_liquido: number;
    beneficios_saldo_livre: number;
    teto_avulsos_padrao: number;
    teto_avulsos_min: number;
    teto_avulsos_max: number;
    revolut_limite_construido: number;
    caixa_mp_hoje_2026_12_28: number;
    saldo_inicial_equivalente_dez26: number;
    eur_comercial_ref: number;
    eur_spread_iof_pct: number;
    eur_efetivo_ref: number;
    pontos_itau_disponiveis: number;
  };
  divida_mae: {
    valor_original: number;
    data_emprestimo: string;
    abatimentos_anteriores: Array<{
      data: string;
      descricao: string;
      valor: number;
    }>;
    saldo_devedor_atual: number;
    juros_ao_mes: number;
    cronograma: Array<{
      id: number;
      mes_ref: string;
      forma: string;
      valor_planejado: number;
      pago: boolean;
    }>;
  };
  reembolsos_a_receber: Array<{
    pessoa: string;
    referencia_conta: string;
    valor_total: number;
    valor_parcela: number;
    total_parcelas: number;
    competencias: string[];
    recebidas: string[];
  }>;
  renda_mensal: Array<{
    competencia: string;
    saldo_inicial_conta: number;
    salario_liquido: number;
    beneficios_saldo_livre: number;
    outras_entradas_reembolsos: number;
    total_disponivel: number;
    observacao: string;
  }>;
  contas_e_parcelas: Array<{
    id: number;
    descricao: string;
    meio_label: string;
    cartao_code: string;
    destinatario: string;
    tipo: string;
    valor_mensal: number;
    parcela_base_dez26: number | null;
    total_parcelas: number | null;
    data_final: string | null;
    mes_inicio_idx: number;
    mes_fim_idx: number;
    pago_dez26: boolean;
    observacao: string;
  }>;
  gastos_avulsos: Array<{
    id: number;
    data_compra: string;
    descricao: string;
    categoria: string;
    tipo_lancamento: string;
    valor: number;
    ciclo_fatura: string;
    meio_label: string;
    cartao_code: string;
    destinatario: string;
    pago: boolean;
    observacao: string;
  }>;
  viagem_europa_2027: {
    meta_individual_brl: number;
    reserva_separada_brl: number;
    cotacao_efetiva_eur_brl: number;
    data_embarque: string;
    abatimento_pontos_itau_brl: number;
    itens: Array<{
      id: number;
      item: string;
      orcado_brl: number;
      pago_brl: number;
      status: string;
      mes_alvo: string;
      observacao: string;
    }>;
  };
}

export function loadSeedJson(customPath?: string): SeedJsonData {
  const seedPath =
    customPath || path.resolve(process.cwd(), "data/seed_dados_auditados.json");
  const raw = fs.readFileSync(seedPath, "utf-8");
  return JSON.parse(raw) as SeedJsonData;
}

function mapTipoLancamento(raw: string): string {
  const norm = raw.toLowerCase();
  if (norm.includes("iof")) return "IOF_INTERNACIONAL";
  if (norm.includes("estorno") || norm.includes("crédito") || norm.includes("credito")) {
    return "ESTORNO_CREDITO";
  }
  return "GASTO_AVULSO";
}

function inferViagemCategoria(item: string): {
  categoria: string;
  indexadoEur: boolean;
  compartilhavelDupla: boolean;
  fatorSolo: number;
} {
  const lower = item.toLowerCase();
  if (lower.includes("passagem")) {
    return { categoria: "PASSAGEM", indexadoEur: false, compartilhavelDupla: false, fatorSolo: 1.0 };
  }
  if (lower.includes("hospedagem")) {
    return { categoria: "HOSPEDAGEM", indexadoEur: true, compartilhavelDupla: true, fatorSolo: 1.65 };
  }
  if (lower.includes("alimenta")) {
    return { categoria: "ALIMENTACAO", indexadoEur: true, compartilhavelDupla: false, fatorSolo: 1.0 };
  }
  if (lower.includes("entre países") || lower.includes("trens")) {
    return { categoria: "TRANSPORTE_INTER", indexadoEur: true, compartilhavelDupla: false, fatorSolo: 1.0 };
  }
  if (lower.includes("atrações") || lower.includes("ingressos")) {
    return { categoria: "ATRACOES", indexadoEur: true, compartilhavelDupla: false, fatorSolo: 1.0 };
  }
  if (lower.includes("urbano") || lower.includes("metrô")) {
    return { categoria: "TRANSPORTE_URBANO", indexadoEur: true, compartilhavelDupla: false, fatorSolo: 1.0 };
  }
  if (lower.includes("seguro")) {
    return { categoria: "SEGURO", indexadoEur: false, compartilhavelDupla: false, fatorSolo: 1.0 };
  }
  if (lower.includes("etias")) {
    return { categoria: "DOCUMENTACAO", indexadoEur: true, compartilhavelDupla: false, fatorSolo: 1.0 };
  }
  if (lower.includes("chip") || lower.includes("esim")) {
    return { categoria: "CHIP", indexadoEur: false, compartilhavelDupla: false, fatorSolo: 1.0 };
  }
  return { categoria: "RESERVA", indexadoEur: true, compartilhavelDupla: false, fatorSolo: 1.0 };
}

export async function seedDatabase(
  db: FinOpsDb,
  client: Client,
  options: { reset?: boolean; seedPath?: string } = {}
): Promise<{ seeded: boolean; counts: Record<string, number> }> {
  await ensureSchema(client);

  const existing = await db.select().from(schema.configuracoes);
  if (existing.length > 0 && !options.reset) {
    return { seeded: false, counts: {} };
  }

  if (options.reset) {
    // Limpeza respeitando FKs
    const tables = [
      "anomalias_auditoria",
      "importacao_itens",
      "pagamentos_contas",
      "gastos_avulsos",
      "reembolsos_parcelas",
      "reembolsos_a_receber",
      "divida_mae_abatimentos",
      "divida_mae_parcelas",
      "divida_mae_config",
      "contas_e_parcelas",
      "importacoes",
      "regras_rateio",
      "renda_mensal",
      "viagem_europa_itens",
      "viagem_europa_config",
      "historico_mensal",
      "cotacoes_historico",
      "automacao_execucoes",
      "meios_pagamento",
      "configuracoes",
    ];
    await client.execute("PRAGMA foreign_keys = OFF;");
    for (const t of tables) {
      await client.execute(`DELETE FROM ${t};`);
      await client.execute(`DELETE FROM sqlite_sequence WHERE name = '${t}';`).catch(() => {});
    }
    await client.execute("PRAGMA foreign_keys = ON;");
  }

  const data = loadSeedJson(options.seedPath);

  // 1. Configurações
  await db.insert(schema.configuracoes).values({
    id: 1,
    schemaVersion: data.meta.schema_version,
    titularSistema: data.meta.titular_sistema,
    dataBaseSimulacao: null, // Usa data real do SO (em 28/12/2026 já bate exatamente)
    modoCompetencia: "AUTO",
    competenciaBaseIdx0: data.meta.competencia_base_idx_0,
    diaFechamentoFatura: data.meta.dia_fechamento_fatura,
    diaViradaFaturaAberta: data.meta.dia_virada_fatura_aberta,
    diaViradaMesAPagar: data.meta.dia_virada_mes_a_pagar,
    rendaMensalPadrao: data.configuracoes.renda_mensal_padrao,
    salarioLiquido: data.configuracoes.salario_liquido,
    beneficiosSaldoLivre: data.configuracoes.beneficios_saldo_livre,
    tetoAvulsosPadrao: data.configuracoes.teto_avulsos_padrao,
    tetoAvulsosMin: data.configuracoes.teto_avulsos_min,
    tetoAvulsosMax: data.configuracoes.teto_avulsos_max,
    revolutLimiteConstruido: data.configuracoes.revolut_limite_construido,
    saldoInicialEquivalenteDez26: data.configuracoes.saldo_inicial_equivalente_dez26,
    eurComercialRef: data.configuracoes.eur_comercial_ref,
    eurSpreadIofPct: data.configuracoes.eur_spread_iof_pct,
    eurEfetivoRef: data.configuracoes.eur_efetivo_ref,
    eurAtualizadoEm: `${data.meta.data_base}T09:00:00-03:00`,
    eurFonte: "MANUAL",
    pontosItauDisponiveis: data.configuracoes.pontos_itau_disponiveis,
  });

  // 2. Meios de pagamento
  await db.insert(schema.meiosPagamento).values([
    {
      code: "ITAU_5222_JONATHAS",
      label: "Cartão Itaú — Jonathas (5222) [Pagar Jéssica]",
      instituicao: "ITAU",
      finalCartao: "5222",
      titularCartao: "JONATHAS BATISTA SILVA",
      destinatarioRepasse: "ANA_JESSICA",
      pertenceJonathasPadrao: true,
      limiteConstruido: null,
      ativo: true,
    },
    {
      code: "ITAU_8605_ANA_JESSICA",
      label: "Cartão Itaú — Ana Jéssica (8605) [Pagar Jéssica]",
      instituicao: "ITAU",
      finalCartao: "8605",
      titularCartao: "ANA JESSICA BATISTA SILV",
      destinatarioRepasse: "ANA_JESSICA",
      pertenceJonathasPadrao: false,
      limiteConstruido: null,
      ativo: true,
    },
    {
      code: "ITAU_8486_ANA_JESSICA",
      label: "Cartão Itaú — Ana Jéssica Virtual (8486)",
      instituicao: "ITAU",
      finalCartao: "8486",
      titularCartao: "ANA JESSICA SILVA",
      destinatarioRepasse: "ANA_JESSICA",
      pertenceJonathasPadrao: false,
      limiteConstruido: null,
      ativo: true,
    },
    {
      code: "ITAU_2877_NILDOMAR",
      label: "Cartão Itaú — Nildomar (2877) [Pagar Jéssica]",
      instituicao: "ITAU",
      finalCartao: "2877",
      titularCartao: "NILDOMAR TRAJANO",
      destinatarioRepasse: "ANA_JESSICA",
      pertenceJonathasPadrao: false,
      limiteConstruido: null,
      ativo: true,
    },
    {
      code: "C6_ANA_JESSICA",
      label: "C6 Bank — Ana Jéssica [Pagar Jéssica]",
      instituicao: "C6",
      finalCartao: null,
      titularCartao: "ANA JESSICA",
      destinatarioRepasse: "ANA_JESSICA",
      pertenceJonathasPadrao: true,
      limiteConstruido: null,
      ativo: true,
    },
    {
      code: "BOLETO_PROPRIO",
      label: "Boleto Próprio (Jonathas)",
      instituicao: "BOLETO",
      finalCartao: null,
      titularCartao: "JONATHAS BATISTA SILVA",
      destinatarioRepasse: "JONATHAS",
      pertenceJonathasPadrao: true,
      limiteConstruido: null,
      ativo: true,
    },
    {
      code: "REVOLUT_JONATHAS",
      label: "Cartão Revolut Próprio (Jonathas)",
      instituicao: "REVOLUT",
      finalCartao: null,
      titularCartao: "JONATHAS BATISTA SILVA",
      destinatarioRepasse: "JONATHAS",
      pertenceJonathasPadrao: true,
      limiteConstruido: data.configuracoes.revolut_limite_construido,
      ativo: true,
    },
    {
      code: "OUTRO_CONFERIR",
      label: "Outro / Conferir",
      instituicao: "OUTRO",
      finalCartao: null,
      titularCartao: "JONATHAS BATISTA SILVA",
      destinatarioRepasse: "OUTRO_CONFERIR",
      pertenceJonathasPadrao: true,
      limiteConstruido: null,
      ativo: true,
    },
  ]);

  // 3. Regras de rateio para cartões compartilhados (8605 e 2877)
  await db.insert(schema.regrasRateio).values([
    {
      cartaoCode: "ITAU_8605_ANA_JESSICA",
      padraoEstabelecimento: "NETFLIX",
      modoAtribuicao: "INTEGRAL_JONATHAS",
      limiteOcorrenciasMes: 1,
      observacao: "1 assinatura confirmada (R$ 25,90) — sinalizar se cobrar 2x",
      ativo: true,
    },
    {
      cartaoCode: "ITAU_8605_ANA_JESSICA",
      padraoEstabelecimento: "LOJAS LEAL",
      modoAtribuicao: "VALOR_COMBINADO",
      valorCombinado: 48.99,
      observacao: "Valor combinado com irmã (fatura cheia R$ 118,51)",
      ativo: true,
    },
    {
      cartaoCode: "ITAU_8605_ANA_JESSICA",
      padraoEstabelecimento: "JIM\\.COM\\*\\s*LUANNE",
      modoAtribuicao: "VALOR_COMBINADO",
      valorCombinado: 101.0,
      observacao: "Valor combinado com irmã (fatura cheia R$ 202,96)",
      ativo: true,
    },
    {
      cartaoCode: "ITAU_8605_ANA_JESSICA",
      padraoEstabelecimento: "99\\s*\\*?99Pay\\*?JONATHAS",
      modoAtribuicao: "INTEGRAL_JONATHAS",
      observacao: "Parcelado Jonathas no cartão 8605",
      ativo: true,
    },
    {
      cartaoCode: "ITAU_8605_ANA_JESSICA",
      padraoEstabelecimento: "BdrServicos",
      modoAtribuicao: "INTEGRAL_JONATHAS",
      observacao: "Parcelado Jonathas no cartão 8605",
      ativo: true,
    },
    {
      cartaoCode: "ITAU_8605_ANA_JESSICA",
      padraoEstabelecimento: "GRAN\\s*EDUCACAO",
      modoAtribuicao: "INTEGRAL_JONATHAS",
      observacao: "Assinatura/parcelado Gran Educação no cartão 8605",
      ativo: true,
    },
    {
      cartaoCode: "ITAU_2877_NILDOMAR",
      padraoEstabelecimento: "VANVAN\\s*PASTEIS",
      modoAtribuicao: "INTEGRAL_JONATHAS",
      observacao: "Único item do Jonathas no cartão 2877 (Nildomar)",
      ativo: true,
    },
  ]);

  // 4. Renda mensal (14 competências auditadas)
  await db.insert(schema.rendaMensal).values(
    data.renda_mensal.map((r) => ({
      competencia: r.competencia,
      saldoInicialConta: r.saldo_inicial_conta,
      salarioLiquido: r.salario_liquido,
      beneficiosSaldoLivre: r.beneficios_saldo_livre,
      outrasEntradasReembolsos: r.outras_entradas_reembolsos,
      rendaExtra: 0.0,
      salarioRecebido: false,
      observacao: r.observacao,
    }))
  );

  // 5. Contas e Parcelas (43 itens)
  for (const c of data.contas_e_parcelas) {
    let valorFaturaCheio: number | null = null;
    if (c.id === 6) valorFaturaCheio = 118.51;
    if (c.id === 21) valorFaturaCheio = 202.96;

    let diaVencimento: number | null = null;
    if (c.descricao.includes("Dia 25")) diaVencimento = 25;
    if (c.descricao.includes("dia 24")) diaVencimento = 24;
    if (c.descricao.includes("Dia 30")) diaVencimento = 30;

    await db.insert(schema.contasEParcelas).values({
      id: c.id,
      descricao: c.descricao,
      meioLabel: c.meio_label,
      cartaoCode: c.cartao_code,
      destinatario: c.destinatario,
      tipo: c.tipo,
      categoria: c.tipo === "FIXO_MENSAL" ? "Fixo" : "Parcelado",
      valorMensal: c.valor_mensal,
      valorFaturaCheio,
      parcelaBaseDez26: c.parcela_base_dez26,
      totalParcelas: c.total_parcelas,
      dataFinal: c.data_final,
      mesInicioIdx: c.mes_inicio_idx,
      mesFimIdx: c.mes_fim_idx,
      diaVencimento,
      observacao: c.observacao,
      ativo: true,
    });

    // 6. Pagamento inicial para competência Dez/26 (idx 0)
    if (c.mes_inicio_idx <= 0 && c.mes_fim_idx >= 0 && c.pago_dez26) {
      await db.insert(schema.pagamentosContas).values({
        contaId: c.id,
        competencia: "2026-12-01",
        pago: true,
        valorPago: c.valor_mensal,
        pagoEm: "2026-12-28T10:00:00-03:00",
      });
    }
  }

  // 7. Gastos Avulsos (33 itens)
  await db.insert(schema.gastosAvulsos).values(
    data.gastos_avulsos.map((a) => ({
      id: a.id,
      dataCompra: a.data_compra,
      descricao: a.descricao,
      categoria: a.categoria,
      tipoLancamento: mapTipoLancamento(a.tipo_lancamento),
      valor: a.valor,
      cicloFatura: a.ciclo_fatura,
      meioLabel: a.meio_label,
      cartaoCode: a.cartao_code,
      destinatario: a.destinatario,
      pago: a.pago,
      pagoEm: a.pago ? "2026-12-28T10:00:00-03:00" : null,
      moedaOriginal: a.descricao.includes("US$ 25,00") ? "USD" : null,
      valorOriginal: a.descricao.includes("US$ 25,00") ? 25.0 : null,
      cotacaoConversao: a.descricao.includes("US$ 25,00") ? 6.07 : null,
      hashDedup: buildDedupHash({
        dataCompra: a.data_compra,
        descricao: a.descricao,
        valor: a.valor,
        cartaoCode: a.cartao_code,
      }),
      observacao: a.observacao,
    }))
  );

  // 8. Reembolsos a Receber (Kaylane)
  for (const r of data.reembolsos_a_receber) {
    const [inserted] = await db
      .insert(schema.reembolsosAReceber)
      .values({
        pessoa: r.pessoa,
        referenciaConta: r.referencia_conta,
        contaId: 31, // DanieleGomesDa (04/12)
        valorTotal: r.valor_total,
        valorParcela: r.valor_parcela,
        totalParcelas: r.total_parcelas,
        observacao: "Separado do passivo — reembolso mensal via Pix",
      })
      .returning({ id: schema.reembolsosAReceber.id });

    await db.insert(schema.reembolsosParcelas).values(
      r.competencias.map((comp, idx) => ({
        reembolsoId: inserted.id,
        numeroParcela: idx + 1,
        competencia: comp,
        valor: r.valor_parcela,
        recebido: r.recebidas.includes(comp),
        recebidoEm: r.recebidas.includes(comp) ? "2026-12-28T10:00:00-03:00" : null,
      }))
    );
  }

  // 9. Dívida com a Mãe
  await db.insert(schema.dividaMaeConfig).values({
    id: 1,
    valorOriginal: data.divida_mae.valor_original,
    dataEmprestimo: data.divida_mae.data_emprestimo,
    jurosAoMes: data.divida_mae.juros_ao_mes,
    observacao: "Empréstimo familiar sem juros — abatimento gradual de Mar/27 a Jan/28",
  });

  await db.insert(schema.dividaMaeAbatimentos).values(
    data.divida_mae.abatimentos_anteriores.map((ab) => ({
      data: ab.data,
      descricao: ab.descricao,
      valor: ab.valor,
      contaId: ab.descricao.toLowerCase().includes("someway") ? 43 : null,
    }))
  );

  await db.insert(schema.dividaMaeParcelas).values(
    data.divida_mae.cronograma.map((p) => ({
      id: p.id,
      mesRef: p.mes_ref,
      forma: p.forma,
      valorPlanejado: p.valor_planejado,
      pago: p.pago,
      valorPago: p.pago ? p.valor_planejado : null,
      pagoEm: p.pago ? "2026-12-28T10:00:00-03:00" : null,
      observacao: "",
    }))
  );

  // 10. Viagem Europa 2027
  await db.insert(schema.viagemEuropaConfig).values({
    id: 1,
    modoViagem: "DUPLA",
    metaIndividualBrl: data.viagem_europa_2027.meta_individual_brl,
    reservaSeparadaBrl: data.viagem_europa_2027.reserva_separada_brl,
    dataEmbarque: data.viagem_europa_2027.data_embarque,
    programaMilhas: "NENHUM",
    pontosUsar: data.configuracoes.pontos_itau_disponiveis,
    bonusLatamPct: 0.25,
    bonusAzulPct: 0.8,
    valorMilheiroLatam: 27.0,
    valorMilheiroAzul: 17.5,
    abatimentoPontosItauBrl: data.viagem_europa_2027.abatimento_pontos_itau_brl,
  });

  const eurRef = data.viagem_europa_2027.cotacao_efetiva_eur_brl;
  await db.insert(schema.viagemEuropaItens).values(
    data.viagem_europa_2027.itens.map((item) => {
      const meta = inferViagemCategoria(item.item);
      return {
        id: item.id,
        item: item.item,
        categoria: meta.categoria,
        orcadoBrlBase: item.orcado_brl,
        baseEur: round2(item.orcado_brl / eurRef),
        indexadoEur: meta.indexadoEur,
        compartilhavelDupla: meta.compartilhavelDupla,
        fatorSolo: meta.fatorSolo,
        pagoBrl: item.pago_brl,
        status: item.status.toUpperCase(),
        mesAlvo: item.mes_alvo,
        observacao: item.observacao,
      };
    })
  );

  // 13. Cotação inicial no histórico
  await db.insert(schema.cotacoesHistorico).values({
    par: "EUR_BRL",
    taxaComercial: data.configuracoes.eur_comercial_ref,
    spreadIofPct: data.configuracoes.eur_spread_iof_pct,
    taxaEfetiva: data.configuracoes.eur_efetivo_ref,
    fonte: "MANUAL",
    coletadoEm: `${data.meta.data_base}T09:00:00-03:00`,
  });

  return {
    seeded: true,
    counts: {
      renda_mensal: data.renda_mensal.length,
      contas_e_parcelas: data.contas_e_parcelas.length,
      gastos_avulsos: data.gastos_avulsos.length,
      divida_mae_parcelas: data.divida_mae.cronograma.length,
      reembolsos_a_receber: data.reembolsos_a_receber.length,
      viagem_europa_itens: data.viagem_europa_2027.itens.length,
    },
  };
}
