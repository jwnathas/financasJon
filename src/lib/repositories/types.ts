import type * as schema from "../db/schema";

export type ConfigRow = typeof schema.configuracoes.$inferSelect;
export type MeioPagamentoRow = typeof schema.meiosPagamento.$inferSelect;
export type RegraRateioRow = typeof schema.regrasRateio.$inferSelect;
export type RendaMensalRow = typeof schema.rendaMensal.$inferSelect;
export type ContaParcelaRow = typeof schema.contasEParcelas.$inferSelect;
export type PagamentoContaRow = typeof schema.pagamentosContas.$inferSelect;
export type GastoAvulsoRow = typeof schema.gastosAvulsos.$inferSelect;
export type ReembolsoRow = typeof schema.reembolsosAReceber.$inferSelect;
export type ReembolsoParcelaRow = typeof schema.reembolsosParcelas.$inferSelect;
export type DividaMaeConfigRow = typeof schema.dividaMaeConfig.$inferSelect;
export type DividaMaeAbatimentoRow = typeof schema.dividaMaeAbatimentos.$inferSelect;
export type DividaMaeParcelaRow = typeof schema.dividaMaeParcelas.$inferSelect;
export type ViagemConfigRow = typeof schema.viagemEuropaConfig.$inferSelect;
export type ViagemItemRow = typeof schema.viagemEuropaItens.$inferSelect;
export type HistoricoMensalRow = typeof schema.historicoMensal.$inferSelect;
export type ImportacaoRow = typeof schema.importacoes.$inferSelect;
export type ImportacaoItemRow = typeof schema.importacaoItens.$inferSelect;
export type AnomaliaRow = typeof schema.anomaliasAuditoria.$inferSelect;
export type CotacaoRow = typeof schema.cotacoesHistorico.$inferSelect;
export type AutomacaoExecucaoRow = typeof schema.automacaoExecucoes.$inferSelect;

export interface FullFinancialState {
  config: ConfigRow;
  meiosPagamento: MeioPagamentoRow[];
  regrasRateio: RegraRateioRow[];
  rendaMensal: RendaMensalRow[];
  contas: ContaParcelaRow[];
  pagamentosContas: PagamentoContaRow[];
  avulsos: GastoAvulsoRow[];
  reembolsos: Array<ReembolsoRow & { parcelas: ReembolsoParcelaRow[] }>;
  dividaMae: {
    config: DividaMaeConfigRow;
    abatimentos: DividaMaeAbatimentoRow[];
    parcelas: DividaMaeParcelaRow[];
  };
  viagemEuropa: {
    config: ViagemConfigRow;
    itens: ViagemItemRow[];
  };
  historicoMensal: HistoricoMensalRow[];
}

/**
 * Interface limpa de repositório para isolar SQLite/Drizzle da camada de negócio
 * e permitir migração futura transparente para Postgres/Supabase.
 */
export interface IFinOpsRepository {
  getFullState(): Promise<FullFinancialState>;
  updateConfig(patch: Partial<ConfigRow>): Promise<ConfigRow>;

  toggleContaPagamento(params: {
    contaId: number;
    competencia: string;
    pago: boolean;
    lotePagamentoId?: string | null;
  }): Promise<void>;

  toggleAvulsoPagamento(params: {
    avulsoId: number;
    pago: boolean;
    lotePagamentoId?: string | null;
  }): Promise<void>;

  quitarGrupoRepasse(params: {
    competencia: string;
    destinatario: string;
    pago: boolean;
    contaIds: number[];
    avulsoIds: number[];
  }): Promise<{ loteId: string }>;

  toggleReembolsoParcela(params: {
    parcelaId: number;
    recebido: boolean;
  }): Promise<ReembolsoParcelaRow>;

  toggleDividaMaeParcela(params: {
    parcelaId: number;
    pago: boolean;
    valorPago?: number;
  }): Promise<DividaMaeParcelaRow>;

  createAvulso(input: Omit<typeof schema.gastosAvulsos.$inferInsert, "id" | "createdAt">): Promise<GastoAvulsoRow>;
  deleteAvulso(id: number): Promise<void>;

  createContaParcela(
    input: Omit<typeof schema.contasEParcelas.$inferInsert, "id" | "createdAt" | "updatedAt">
  ): Promise<ContaParcelaRow>;
  updateContaParcela(
    id: number,
    patch: Partial<typeof schema.contasEParcelas.$inferInsert>
  ): Promise<ContaParcelaRow>;

  updateRendaMensal(
    competencia: string,
    patch: Partial<typeof schema.rendaMensal.$inferInsert>
  ): Promise<RendaMensalRow>;

  updateViagemConfig(patch: Partial<ViagemConfigRow>): Promise<ViagemConfigRow>;
  updateViagemItem(id: number, patch: Partial<ViagemItemRow>): Promise<ViagemItemRow>;

  upsertHistoricoMensal(
    entry: Omit<typeof schema.historicoMensal.$inferInsert, "id" | "updatedAt">
  ): Promise<HistoricoMensalRow>;

  recordCotacao(entry: Omit<typeof schema.cotacoesHistorico.$inferInsert, "id">): Promise<CotacaoRow>;
  listCotacoes(limit?: number): Promise<CotacaoRow[]>;

  recordAutomacaoExecucao(
    entry: Omit<typeof schema.automacaoExecucoes.$inferInsert, "id">
  ): Promise<AutomacaoExecucaoRow>;
  listAutomacaoExecucoes(limit?: number): Promise<AutomacaoExecucaoRow[]>;

  createImportacaoPreview(params: {
    importacao: Omit<typeof schema.importacoes.$inferInsert, "id" | "createdAt">;
    itens: Array<Omit<typeof schema.importacaoItens.$inferInsert, "id" | "importacaoId">>;
    anomalias: Array<Omit<typeof schema.anomaliasAuditoria.$inferInsert, "id" | "importacaoId" | "createdAt">>;
  }): Promise<{
    importacao: ImportacaoRow;
    itens: ImportacaoItemRow[];
    anomalias: AnomaliaRow[];
  }>;

  getImportacao(id: number): Promise<{
    importacao: ImportacaoRow;
    itens: ImportacaoItemRow[];
    anomalias: AnomaliaRow[];
  } | null>;

  listImportacoes(limit?: number): Promise<ImportacaoRow[]>;

  markImportacaoStatus(id: number, status: "PREVIEW" | "CONFIRMADA" | "DESCARTADA"): Promise<void>;
}
