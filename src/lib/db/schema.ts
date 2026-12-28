import {
  sqliteTable,
  text,
  integer,
  real,
  uniqueIndex,
  index,
} from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

// 1. Configurações globais (singleton id = 1)
export const configuracoes = sqliteTable("configuracoes", {
  id: integer("id").primaryKey(),
  schemaVersion: text("schema_version").notNull().default("1.0.0"),
  titularSistema: text("titular_sistema").notNull().default("Jonathas Batista Silva"),
  dataBaseSimulacao: text("data_base_simulacao"), // NULL = data do sistema; ou YYYY-MM-DD
  modoCompetencia: text("modo_competencia").notNull().default("AUTO"), // AUTO | MANUAL
  competenciaManualPagar: text("competencia_manual_pagar"),
  competenciaManualFatura: text("competencia_manual_fatura"),
  competenciaBaseIdx0: text("competencia_base_idx_0").notNull().default("2026-12-01"),
  diaFechamentoFatura: integer("dia_fechamento_fatura").notNull().default(21),
  diaViradaFaturaAberta: integer("dia_virada_fatura_aberta").notNull().default(22),
  diaViradaMesAPagar: integer("dia_virada_mes_a_pagar").notNull().default(6),
  rendaMensalPadrao: real("renda_mensal_padrao").notNull().default(4189.0),
  salarioLiquido: real("salario_liquido").notNull().default(3189.0),
  beneficiosSaldoLivre: real("beneficios_saldo_livre").notNull().default(1000.0),
  tetoAvulsosPadrao: real("teto_avulsos_padrao").notNull().default(600.0),
  tetoAvulsosMin: real("teto_avulsos_min").notNull().default(600.0),
  tetoAvulsosMax: real("teto_avulsos_max").notNull().default(1000.0),
  revolutLimiteConstruido: real("revolut_limite_construido").notNull().default(300.0),
  saldoInicialEquivalenteDez26: real("saldo_inicial_equivalente_dez26").notNull().default(2149.19),
  eurComercialRef: real("eur_comercial_ref").notNull().default(6.3939),
  eurSpreadIofPct: real("eur_spread_iof_pct").notNull().default(0.026),
  eurEfetivoRef: real("eur_efetivo_ref").notNull().default(6.56),
  eurAtualizadoEm: text("eur_atualizado_em"),
  eurFonte: text("eur_fonte").notNull().default("MANUAL"), // API | MANUAL
  pontosItauDisponiveis: integer("pontos_itau_disponiveis").notNull().default(100000),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`CURRENT_TIMESTAMP`),
});

// 2. Meios de pagamento e cartões
export const meiosPagamento = sqliteTable("meios_pagamento", {
  code: text("code").primaryKey(),
  label: text("label").notNull(),
  instituicao: text("instituicao").notNull(), // ITAU | C6 | REVOLUT | BOLETO | OUTRO
  finalCartao: text("final_cartao"),
  titularCartao: text("titular_cartao"),
  destinatarioRepasse: text("destinatario_repasse").notNull(), // ANA_JESSICA | JONATHAS | OUTRO_CONFERIR
  pertenceJonathasPadrao: integer("pertence_jonathas_padrao", { mode: "boolean" })
    .notNull()
    .default(false),
  limiteConstruido: real("limite_construido"),
  ativo: integer("ativo", { mode: "boolean" }).notNull().default(true),
});

// 3. Regras de rateio para cartões compartilhados
export const regrasRateio = sqliteTable("regras_rateio", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  cartaoCode: text("cartao_code")
    .notNull()
    .references(() => meiosPagamento.code),
  padraoEstabelecimento: text("padrao_estabelecimento").notNull(),
  modoAtribuicao: text("modo_atribuicao").notNull(), // INTEGRAL_JONATHAS | VALOR_COMBINADO | PERCENTUAL | IGNORAR_TERCEIRO
  valorCombinado: real("valor_combinado"),
  percentual: real("percentual"),
  limiteOcorrenciasMes: integer("limite_ocorrencias_mes"),
  observacao: text("observacao").default(""),
  ativo: integer("ativo", { mode: "boolean" }).notNull().default(true),
});

// 4. Renda mensal por competência
export const rendaMensal = sqliteTable("renda_mensal", {
  competencia: text("competencia").primaryKey(), // YYYY-MM-01
  saldoInicialConta: real("saldo_inicial_conta").notNull().default(0.0),
  salarioLiquido: real("salario_liquido").notNull().default(3189.0),
  beneficiosSaldoLivre: real("beneficios_saldo_livre").notNull().default(1000.0),
  outrasEntradasReembolsos: real("outras_entradas_reembolsos").notNull().default(0.0),
  rendaExtra: real("renda_extra").notNull().default(0.0),
  salarioRecebido: integer("salario_recebido", { mode: "boolean" }).notNull().default(false),
  observacao: text("observacao").notNull().default(""),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`CURRENT_TIMESTAMP`),
});

// 12a. Importações (declarado antes para FK de contas e avulsos)
export const importacoes = sqliteTable("importacoes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  tipoOrigem: text("tipo_origem").notNull(), // PDF_ITAU | PRINT_MOBILE
  nomeArquivo: text("nome_arquivo").notNull(),
  sha256Arquivo: text("sha256_arquivo").notNull(),
  competenciaAlvo: text("competencia_alvo").notNull(),
  motorExtracao: text("motor_extracao").notNull(), // NATIVE_TEXT | RAPIDOCR | GEMINI_VISION
  status: text("status").notNull().default("PREVIEW"), // PREVIEW | CONFIRMADA | DESCARTADA
  totalFaturaDeclarado: real("total_fatura_declarado"),
  totalExtraidoSoma: real("total_extraido_soma").notNull().default(0.0),
  divergenciaValidacao: real("divergencia_validacao").notNull().default(0.0),
  resumoJson: text("resumo_json").notNull().default("{}"),
  createdAt: text("created_at")
    .notNull()
    .default(sql`CURRENT_TIMESTAMP`),
  confirmadaEm: text("confirmada_em"),
});

// 5. Contas fixas e compras parceladas
export const contasEParcelas = sqliteTable(
  "contas_e_parcelas",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    descricao: text("descricao").notNull(),
    meioLabel: text("meio_label").notNull(),
    cartaoCode: text("cartao_code")
      .notNull()
      .references(() => meiosPagamento.code),
    destinatario: text("destinatario").notNull(), // ANA_JESSICA | JONATHAS | OUTRO_CONFERIR
    tipo: text("tipo").notNull(), // FIXO_MENSAL | PARCELADO
    categoria: text("categoria").notNull().default("Geral"),
    valorMensal: real("valor_mensal").notNull(),
    valorFaturaCheio: real("valor_fatura_cheio"),
    parcelaBaseDez26: integer("parcela_base_dez26"),
    totalParcelas: integer("total_parcelas"),
    dataCompra: text("data_compra"),
    dataFinal: text("data_final"),
    mesInicioIdx: integer("mes_inicio_idx").notNull(),
    mesFimIdx: integer("mes_fim_idx").notNull(),
    diaVencimento: integer("dia_vencimento"),
    observacao: text("observacao").notNull().default(""),
    ativo: integer("ativo", { mode: "boolean" }).notNull().default(true),
    origemImportacaoId: integer("origem_importacao_id").references(() => importacoes.id),
    createdAt: text("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    index("idx_contas_intervalo").on(table.mesInicioIdx, table.mesFimIdx, table.ativo),
  ]
);

// 6. Ledger de baixas mensais para contas_e_parcelas
export const pagamentosContas = sqliteTable(
  "pagamentos_contas",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    contaId: integer("conta_id")
      .notNull()
      .references(() => contasEParcelas.id, { onDelete: "cascade" }),
    competencia: text("competencia").notNull(),
    pago: integer("pago", { mode: "boolean" }).notNull().default(false),
    valorPago: real("valor_pago").notNull(),
    pagoEm: text("pago_em"),
    lotePagamentoId: text("lote_pagamento_id"),
  },
  (table) => [
    uniqueIndex("uq_pagamentos_conta_comp").on(table.contaId, table.competencia),
    index("idx_pagamentos_comp").on(table.competencia, table.pago),
  ]
);

// 7. Gastos avulsos, IOF internacional e estornos/ajustes
export const gastosAvulsos = sqliteTable(
  "gastos_avulsos",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    dataCompra: text("data_compra").notNull(),
    descricao: text("descricao").notNull(),
    categoria: text("categoria").notNull().default("Outros"),
    tipoLancamento: text("tipo_lancamento").notNull().default("GASTO_AVULSO"),
    valor: real("valor").notNull(),
    cicloFatura: text("ciclo_fatura").notNull(),
    meioLabel: text("meio_label").notNull(),
    cartaoCode: text("cartao_code")
      .notNull()
      .references(() => meiosPagamento.code),
    destinatario: text("destinatario").notNull(),
    pago: integer("pago", { mode: "boolean" }).notNull().default(false),
    pagoEm: text("pago_em"),
    lotePagamentoId: text("lote_pagamento_id"),
    moedaOriginal: text("moeda_original"),
    valorOriginal: real("valor_original"),
    cotacaoConversao: real("cotacao_conversao"),
    hashDedup: text("hash_dedup"),
    origemImportacaoId: integer("origem_importacao_id").references(() => importacoes.id),
    observacao: text("observacao").notNull().default(""),
    createdAt: text("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    index("idx_avulsos_ciclo").on(table.cicloFatura, table.cartaoCode),
    index("idx_avulsos_dedup").on(table.hashDedup),
  ]
);

// 8. Reembolsos a receber (Kaylane)
export const reembolsosAReceber = sqliteTable("reembolsos_a_receber", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  pessoa: text("pessoa").notNull(),
  referenciaConta: text("referencia_conta").notNull(),
  contaId: integer("conta_id").references(() => contasEParcelas.id),
  valorTotal: real("valor_total").notNull(),
  valorParcela: real("valor_parcela").notNull(),
  totalParcelas: integer("total_parcelas").notNull(),
  observacao: text("observacao").notNull().default(""),
  createdAt: text("created_at")
    .notNull()
    .default(sql`CURRENT_TIMESTAMP`),
});

export const reembolsosParcelas = sqliteTable(
  "reembolsos_parcelas",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    reembolsoId: integer("reembolso_id")
      .notNull()
      .references(() => reembolsosAReceber.id, { onDelete: "cascade" }),
    numeroParcela: integer("numero_parcela").notNull(),
    competencia: text("competencia").notNull(),
    valor: real("valor").notNull(),
    recebido: integer("recebido", { mode: "boolean" }).notNull().default(false),
    recebidoEm: text("recebido_em"),
  },
  (table) => [
    uniqueIndex("uq_reembolso_comp").on(table.reembolsoId, table.competencia),
  ]
);

// 9. Dívida com a mãe (sem juros)
export const dividaMaeConfig = sqliteTable("divida_mae_config", {
  id: integer("id").primaryKey(),
  valorOriginal: real("valor_original").notNull().default(4036.79),
  dataEmprestimo: text("data_emprestimo").notNull().default("2026-11-03"),
  jurosAoMes: real("juros_ao_mes").notNull().default(0.0),
  observacao: text("observacao").notNull().default(""),
});

export const dividaMaeAbatimentos = sqliteTable("divida_mae_abatimentos", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  data: text("data").notNull(),
  descricao: text("descricao").notNull(),
  valor: real("valor").notNull(),
  contaId: integer("conta_id").references(() => contasEParcelas.id),
  createdAt: text("created_at")
    .notNull()
    .default(sql`CURRENT_TIMESTAMP`),
});

export const dividaMaeParcelas = sqliteTable("divida_mae_parcelas", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  mesRef: text("mes_ref").notNull().unique(),
  forma: text("forma").notNull().default("Pix"),
  valorPlanejado: real("valor_planejado").notNull(),
  pago: integer("pago", { mode: "boolean" }).notNull().default(false),
  valorPago: real("valor_pago"),
  pagoEm: text("pago_em"),
  observacao: text("observacao").notNull().default(""),
});

// 10. Módulo Viagem Europa 2027
export const viagemEuropaConfig = sqliteTable("viagem_europa_config", {
  id: integer("id").primaryKey(),
  modoViagem: text("modo_viagem").notNull().default("DUPLA"), // SOLO | DUPLA
  metaIndividualBrl: real("meta_individual_brl").notNull().default(18963.32),
  reservaSeparadaBrl: real("reserva_separada_brl").notNull().default(0.0),
  dataEmbarque: text("data_embarque").notNull().default("2027-07-01"),
  programaMilhas: text("programa_milhas").notNull().default("NENHUM"), // NENHUM | LATAM_PASS | AZUL
  pontosUsar: integer("pontos_usar").notNull().default(100000),
  bonusLatamPct: real("bonus_latam_pct").notNull().default(0.25),
  bonusAzulPct: real("bonus_azul_pct").notNull().default(0.8),
  valorMilheiroLatam: real("valor_milheiro_latam").notNull().default(27.0),
  valorMilheiroAzul: real("valor_milheiro_azul").notNull().default(17.5),
  abatimentoPontosItauBrl: real("abatimento_pontos_itau_brl").notNull().default(0.0),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`CURRENT_TIMESTAMP`),
});

export const viagemEuropaItens = sqliteTable("viagem_europa_itens", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  item: text("item").notNull(),
  categoria: text("categoria").notNull(),
  orcadoBrlBase: real("orcado_brl_base").notNull(),
  baseEur: real("base_eur").notNull(),
  indexadoEur: integer("indexado_eur", { mode: "boolean" }).notNull().default(true),
  compartilhavelDupla: integer("compartilhavel_dupla", { mode: "boolean" })
    .notNull()
    .default(false),
  fatorSolo: real("fator_solo").notNull().default(1.0),
  pagoBrl: real("pago_brl").notNull().default(0.0),
  status: text("status").notNull().default("PENDENTE"), // PENDENTE | PARCIAL | PAGO
  mesAlvo: text("mes_alvo").notNull(),
  observacao: text("observacao").notNull().default(""),
});

// 11. Histórico mensal (fechamentos dia 22 e dia 6)
export const historicoMensal = sqliteTable("historico_mensal", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  competencia: text("competencia").notNull().unique(),
  fechadoEm: text("fechado_em").notNull(),
  disponivelMes: real("disponivel_mes").notNull(),
  totalContasMes: real("total_contas_mes").notNull(),
  totalPago: real("total_pago").notNull(),
  saldoDevedorRestante: real("saldo_devedor_restante").notNull(),
  repasseAnaJessica: real("repasse_ana_jessica").notNull(),
  boletosRevolutOutros: real("boletos_revolut_outros").notNull(),
  reembolsoMae: real("reembolso_mae").notNull(),
  sobraMes: real("sobra_mes").notNull(),
  statusPagamento: text("status_pagamento").notNull(), // ABERTA | EM_PAGAMENTO | QUITADO
  origem: text("origem").notNull(), // AUTO_DIA_22 | AUTO_DIA_6 | MANUAL
  observacao: text("observacao").notNull().default(""),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`CURRENT_TIMESTAMP`),
});

// 12b. Itens de importação e anomalias
export const importacaoItens = sqliteTable("importacao_itens", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  importacaoId: integer("importacao_id")
    .notNull()
    .references(() => importacoes.id, { onDelete: "cascade" }),
  secao: text("secao").notNull(),
  cartaoFinal: text("cartao_final"),
  cartaoCode: text("cartao_code"),
  dataCompra: text("data_compra"),
  descricao: text("descricao").notNull(),
  categoriaFatura: text("categoria_fatura"),
  valorBrl: real("valor_brl").notNull(),
  valorTotalCompra: real("valor_total_compra"),
  valorOriginalMoeda: real("valor_original_moeda"),
  moedaOriginal: text("moeda_original"),
  parcelaAtual: integer("parcela_atual"),
  totalParcelas: integer("total_parcelas"),
  atribuidoJonathas: integer("atribuido_jonathas", { mode: "boolean" })
    .notNull()
    .default(false),
  valorJonathas: real("valor_jonathas").notNull().default(0.0),
  acaoSugerida: text("acao_sugerida").notNull(),
  selecionado: integer("selecionado", { mode: "boolean" }).notNull().default(true),
  confiancaOcr: real("confianca_ocr").notNull().default(1.0),
});

export const anomaliasAuditoria = sqliteTable("anomalias_auditoria", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  importacaoId: integer("importacao_id")
    .notNull()
    .references(() => importacoes.id, { onDelete: "cascade" }),
  severidade: text("severidade").notNull(), // CRITICA | ALERTA | INFO
  tipo: text("tipo").notNull(),
  titulo: text("titulo").notNull(),
  detalhes: text("detalhes").notNull(),
  valorImpacto: real("valor_impacto"),
  resolvida: integer("resolvida", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at")
    .notNull()
    .default(sql`CURRENT_TIMESTAMP`),
});

// 13. Histórico de cotações e log de automações
export const cotacoesHistorico = sqliteTable("cotacoes_historico", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  par: text("par").notNull().default("EUR_BRL"),
  taxaComercial: real("taxa_comercial").notNull(),
  spreadIofPct: real("spread_iof_pct").notNull(),
  taxaEfetiva: real("taxa_efetiva").notNull(),
  fonte: text("fonte").notNull(), // AWESOMEAPI | FRANKFURTER | MANUAL
  coletadoEm: text("coletado_em")
    .notNull()
    .default(sql`CURRENT_TIMESTAMP`),
});

export const automacaoExecucoes = sqliteTable("automacao_execucoes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  job: text("job").notNull(), // COTACAO_EUR | FECHAMENTO_DIA_22 | CONSOLIDACAO_DIA_6
  competenciaRef: text("competencia_ref"),
  status: text("status").notNull(), // SUCESSO | IGNORADO_JA_EXECUTADO | ERRO
  detalhesJson: text("detalhes_json").notNull().default("{}"),
  executadoEm: text("executado_em")
    .notNull()
    .default(sql`CURRENT_TIMESTAMP`),
});
