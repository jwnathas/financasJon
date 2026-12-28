import { asc, desc, eq, sql } from "drizzle-orm";
import crypto from "crypto";
import type { Client, InStatement } from "@libsql/client";
import type { FinOpsDb } from "../db/client";
import { getDb, getLibsqlClient } from "../db/client";
import { seedDatabase } from "../db/seed";
import * as schema from "../db/schema";
import type {
  IFinOpsRepository,
  FullFinancialState,
  ConfigRow,
  ReembolsoParcelaRow,
  DividaMaeParcelaRow,
  GastoAvulsoRow,
  ContaParcelaRow,
  RendaMensalRow,
  ViagemConfigRow,
  ViagemItemRow,
  HistoricoMensalRow,
  CotacaoRow,
  AutomacaoExecucaoRow,
  ImportacaoRow,
  ImportacaoItemRow,
  AnomaliaRow,
} from "./types";

export class SqliteFinOpsRepository implements IFinOpsRepository {
  private initialized = false;

  constructor(
    private readonly db: FinOpsDb,
    private readonly client: Client
  ) {}

  private async ensureReady(): Promise<void> {
    if (this.initialized) return;
    try {
      const existing = await this.db
        .select({ id: schema.configuracoes.id })
        .from(schema.configuracoes)
        .limit(1);
      if (existing.length > 0) {
        this.initialized = true;
        return;
      }
    } catch {
      // Tabela ainda não existe -> inicializa schema + seed abaixo
    }
    await seedDatabase(this.db, this.client, { reset: false });
    this.initialized = true;
  }

  async getFullState(): Promise<FullFinancialState> {
    await this.ensureReady();

    const [
      configs,
      meiosPagamento,
      regrasRateio,
      rendaMensal,
      contas,
      pagamentosContas,
      avulsos,
      reembolsosRaw,
      reembolsosParcelasRaw,
      dividaMaeConfigs,
      dividaMaeAbatimentos,
      dividaMaeParcelas,
      viagemConfigs,
      viagemItens,
      historicoMensal,
    ] = await Promise.all([
      this.db.select().from(schema.configuracoes).limit(1),
      this.db.select().from(schema.meiosPagamento),
      this.db.select().from(schema.regrasRateio).where(eq(schema.regrasRateio.ativo, true)),
      this.db.select().from(schema.rendaMensal).orderBy(asc(schema.rendaMensal.competencia)),
      this.db.select().from(schema.contasEParcelas).where(eq(schema.contasEParcelas.ativo, true)).orderBy(asc(schema.contasEParcelas.id)),
      this.db.select().from(schema.pagamentosContas),
      this.db.select().from(schema.gastosAvulsos).orderBy(asc(schema.gastosAvulsos.dataCompra), asc(schema.gastosAvulsos.id)),
      this.db.select().from(schema.reembolsosAReceber).orderBy(asc(schema.reembolsosAReceber.id)),
      this.db.select().from(schema.reembolsosParcelas).orderBy(asc(schema.reembolsosParcelas.numeroParcela)),
      this.db.select().from(schema.dividaMaeConfig).limit(1),
      this.db.select().from(schema.dividaMaeAbatimentos).orderBy(asc(schema.dividaMaeAbatimentos.data)),
      this.db.select().from(schema.dividaMaeParcelas).orderBy(asc(schema.dividaMaeParcelas.mesRef)),
      this.db.select().from(schema.viagemEuropaConfig).limit(1),
      this.db.select().from(schema.viagemEuropaItens).orderBy(asc(schema.viagemEuropaItens.id)),
      this.db.select().from(schema.historicoMensal).orderBy(desc(schema.historicoMensal.competencia)),
    ]);

    const parcelasByReembolso = new Map<number, ReembolsoParcelaRow[]>();
    for (const p of reembolsosParcelasRaw) {
      const list = parcelasByReembolso.get(p.reembolsoId) ?? [];
      list.push(p);
      parcelasByReembolso.set(p.reembolsoId, list);
    }

    return {
      config: configs[0],
      meiosPagamento,
      regrasRateio,
      rendaMensal,
      contas,
      pagamentosContas,
      avulsos,
      reembolsos: reembolsosRaw.map((r) => ({
        ...r,
        parcelas: parcelasByReembolso.get(r.id) ?? [],
      })),
      dividaMae: {
        config: dividaMaeConfigs[0],
        abatimentos: dividaMaeAbatimentos,
        parcelas: dividaMaeParcelas,
      },
      viagemEuropa: {
        config: viagemConfigs[0],
        itens: viagemItens,
      },
      historicoMensal,
    };
  }

  async updateConfig(patch: Partial<ConfigRow>): Promise<ConfigRow> {
    await this.ensureReady();
    const { id: _ignore, ...safePatch } = patch;
    void _ignore;
    const [updated] = await this.db
      .update(schema.configuracoes)
      .set({ ...safePatch, updatedAt: new Date().toISOString() })
      .where(eq(schema.configuracoes.id, 1))
      .returning();
    return updated;
  }

  async toggleContaPagamento(params: {
    contaId: number;
    competencia: string;
    pago: boolean;
    lotePagamentoId?: string | null;
  }): Promise<void> {
    await this.ensureReady();
    const now = params.pago ? new Date().toISOString() : null;
    const res = await this.client.execute({
      sql: `INSERT INTO pagamentos_contas (conta_id, competencia, pago, valor_pago, pago_em, lote_pagamento_id)
            SELECT id, ?, ?, valor_mensal, ?, ?
            FROM contas_e_parcelas
            WHERE id = ?
            ON CONFLICT(conta_id, competencia) DO UPDATE SET
              pago = excluded.pago,
              valor_pago = excluded.valor_pago,
              pago_em = excluded.pago_em,
              lote_pagamento_id = excluded.lote_pagamento_id`,
      args: [
        params.competencia,
        params.pago ? 1 : 0,
        now,
        params.lotePagamentoId ?? null,
        params.contaId,
      ],
    });
    if (res.rowsAffected === 0) {
      throw new Error(`Conta ${params.contaId} não encontrada`);
    }
  }

  async toggleAvulsoPagamento(params: {
    avulsoId: number;
    pago: boolean;
    lotePagamentoId?: string | null;
  }): Promise<void> {
    await this.ensureReady();
    await this.db
      .update(schema.gastosAvulsos)
      .set({
        pago: params.pago,
        pagoEm: params.pago ? new Date().toISOString() : null,
        lotePagamentoId: params.lotePagamentoId ?? null,
      })
      .where(eq(schema.gastosAvulsos.id, params.avulsoId));
  }

  async quitarGrupoRepasse(params: {
    competencia: string;
    destinatario: string;
    pago: boolean;
    contaIds: number[];
    avulsoIds: number[];
  }): Promise<{ loteId: string }> {
    await this.ensureReady();
    const loteId = params.pago
      ? `LOTE_${params.destinatario}_${params.competencia}_${crypto.randomUUID().slice(0, 8)}`
      : "";
    const now = params.pago ? new Date().toISOString() : null;
    const loteVal = params.pago ? loteId : null;
    const pagoInt = params.pago ? 1 : 0;

    const statements: InStatement[] = [];

    if (params.contaIds.length > 0) {
      const placeholders = params.contaIds.map(() => "?").join(", ");
      statements.push({
        sql: `INSERT INTO pagamentos_contas (conta_id, competencia, pago, valor_pago, pago_em, lote_pagamento_id)
              SELECT id, ?, ?, valor_mensal, ?, ?
              FROM contas_e_parcelas
              WHERE id IN (${placeholders})
              ON CONFLICT(conta_id, competencia) DO UPDATE SET
                pago = excluded.pago,
                valor_pago = excluded.valor_pago,
                pago_em = excluded.pago_em,
                lote_pagamento_id = excluded.lote_pagamento_id`,
        args: [params.competencia, pagoInt, now, loteVal, ...params.contaIds],
      });
    }

    if (params.avulsoIds.length > 0) {
      const placeholders = params.avulsoIds.map(() => "?").join(", ");
      statements.push({
        sql: `UPDATE gastos_avulsos
              SET pago = ?, pago_em = ?, lote_pagamento_id = ?
              WHERE id IN (${placeholders})`,
        args: [pagoInt, now, loteVal, ...params.avulsoIds],
      });
    }

    if (statements.length > 0) {
      await this.client.batch(statements, "write");
    }

    return { loteId };
  }

  async toggleReembolsoParcela(params: {
    parcelaId: number;
    recebido: boolean;
  }): Promise<ReembolsoParcelaRow> {
    await this.ensureReady();
    const [updated] = await this.db
      .update(schema.reembolsosParcelas)
      .set({
        recebido: params.recebido,
        recebidoEm: params.recebido ? new Date().toISOString() : null,
      })
      .where(eq(schema.reembolsosParcelas.id, params.parcelaId))
      .returning();
    if (!updated) throw new Error(`Parcela de reembolso ${params.parcelaId} não encontrada`);
    return updated;
  }

  async toggleDividaMaeParcela(params: {
    parcelaId: number;
    pago: boolean;
    valorPago?: number;
  }): Promise<DividaMaeParcelaRow> {
    await this.ensureReady();
    const now = params.pago ? new Date().toISOString() : null;
    const [updated] = await this.db
      .update(schema.dividaMaeParcelas)
      .set({
        pago: params.pago,
        valorPago: params.pago
          ? params.valorPago !== undefined
            ? params.valorPago
            : sql`${schema.dividaMaeParcelas.valorPlanejado}`
          : null,
        pagoEm: now,
      })
      .where(eq(schema.dividaMaeParcelas.id, params.parcelaId))
      .returning();
    if (!updated) throw new Error(`Parcela da dívida da mãe ${params.parcelaId} não encontrada`);
    return updated;
  }

  async createAvulso(
    input: Omit<typeof schema.gastosAvulsos.$inferInsert, "id" | "createdAt">
  ): Promise<GastoAvulsoRow> {
    await this.ensureReady();
    const [inserted] = await this.db
      .insert(schema.gastosAvulsos)
      .values(input)
      .returning();
    return inserted;
  }

  async deleteAvulso(id: number): Promise<void> {
    await this.ensureReady();
    await this.db.delete(schema.gastosAvulsos).where(eq(schema.gastosAvulsos.id, id));
  }

  async createContaParcela(
    input: Omit<typeof schema.contasEParcelas.$inferInsert, "id" | "createdAt" | "updatedAt">
  ): Promise<ContaParcelaRow> {
    await this.ensureReady();
    const [inserted] = await this.db
      .insert(schema.contasEParcelas)
      .values(input)
      .returning();
    return inserted;
  }

  async updateContaParcela(
    id: number,
    patch: Partial<typeof schema.contasEParcelas.$inferInsert>
  ): Promise<ContaParcelaRow> {
    await this.ensureReady();
    const [updated] = await this.db
      .update(schema.contasEParcelas)
      .set({ ...patch, updatedAt: new Date().toISOString() })
      .where(eq(schema.contasEParcelas.id, id))
      .returning();
    return updated;
  }

  async updateRendaMensal(
    competencia: string,
    patch: Partial<typeof schema.rendaMensal.$inferInsert>
  ): Promise<RendaMensalRow> {
    await this.ensureReady();
    const [existing] = await this.db
      .select()
      .from(schema.rendaMensal)
      .where(eq(schema.rendaMensal.competencia, competencia));

    if (existing) {
      const [updated] = await this.db
        .update(schema.rendaMensal)
        .set({ ...patch, updatedAt: new Date().toISOString() })
        .where(eq(schema.rendaMensal.competencia, competencia))
        .returning();
      return updated;
    }

    const [inserted] = await this.db
      .insert(schema.rendaMensal)
      .values({
        competencia,
        saldoInicialConta: patch.saldoInicialConta ?? 0,
        salarioLiquido: patch.salarioLiquido ?? 3189,
        beneficiosSaldoLivre: patch.beneficiosSaldoLivre ?? 1000,
        outrasEntradasReembolsos: patch.outrasEntradasReembolsos ?? 0,
        rendaExtra: patch.rendaExtra ?? 0,
        salarioRecebido: patch.salarioRecebido ?? false,
        observacao: patch.observacao ?? "",
      })
      .returning();
    return inserted;
  }

  async updateViagemConfig(patch: Partial<ViagemConfigRow>): Promise<ViagemConfigRow> {
    await this.ensureReady();
    const { id: _ignore, ...safePatch } = patch;
    void _ignore;
    const [updated] = await this.db
      .update(schema.viagemEuropaConfig)
      .set({ ...safePatch, updatedAt: new Date().toISOString() })
      .where(eq(schema.viagemEuropaConfig.id, 1))
      .returning();
    return updated;
  }

  async updateViagemItem(id: number, patch: Partial<ViagemItemRow>): Promise<ViagemItemRow> {
    await this.ensureReady();
    const { id: _ignore, ...safePatch } = patch;
    void _ignore;
    const [updated] = await this.db
      .update(schema.viagemEuropaItens)
      .set(safePatch)
      .where(eq(schema.viagemEuropaItens.id, id))
      .returning();
    return updated;
  }

  async upsertHistoricoMensal(
    entry: Omit<typeof schema.historicoMensal.$inferInsert, "id" | "updatedAt">
  ): Promise<HistoricoMensalRow> {
    await this.ensureReady();
    const existing = await this.db
      .select()
      .from(schema.historicoMensal)
      .where(eq(schema.historicoMensal.competencia, entry.competencia));

    if (existing.length > 0) {
      const [updated] = await this.db
        .update(schema.historicoMensal)
        .set({ ...entry, updatedAt: new Date().toISOString() })
        .where(eq(schema.historicoMensal.competencia, entry.competencia))
        .returning();
      return updated;
    }

    const [inserted] = await this.db
      .insert(schema.historicoMensal)
      .values(entry)
      .returning();
    return inserted;
  }

  async recordCotacao(
    entry: Omit<typeof schema.cotacoesHistorico.$inferInsert, "id">
  ): Promise<CotacaoRow> {
    await this.ensureReady();
    const [inserted] = await this.db
      .insert(schema.cotacoesHistorico)
      .values(entry)
      .returning();
    return inserted;
  }

  async listCotacoes(limit = 30): Promise<CotacaoRow[]> {
    await this.ensureReady();
    return this.db
      .select()
      .from(schema.cotacoesHistorico)
      .orderBy(desc(schema.cotacoesHistorico.coletadoEm))
      .limit(limit);
  }

  async recordAutomacaoExecucao(
    entry: Omit<typeof schema.automacaoExecucoes.$inferInsert, "id">
  ): Promise<AutomacaoExecucaoRow> {
    await this.ensureReady();
    const [inserted] = await this.db
      .insert(schema.automacaoExecucoes)
      .values(entry)
      .returning();
    return inserted;
  }

  async listAutomacaoExecucoes(limit = 30): Promise<AutomacaoExecucaoRow[]> {
    await this.ensureReady();
    return this.db
      .select()
      .from(schema.automacaoExecucoes)
      .orderBy(desc(schema.automacaoExecucoes.executadoEm))
      .limit(limit);
  }

  async createImportacaoPreview(params: {
    importacao: Omit<typeof schema.importacoes.$inferInsert, "id" | "createdAt">;
    itens: Array<Omit<typeof schema.importacaoItens.$inferInsert, "id" | "importacaoId">>;
    anomalias: Array<
      Omit<typeof schema.anomaliasAuditoria.$inferInsert, "id" | "importacaoId" | "createdAt">
    >;
  }): Promise<{
    importacao: ImportacaoRow;
    itens: ImportacaoItemRow[];
    anomalias: AnomaliaRow[];
  }> {
    await this.ensureReady();
    const [importacao] = await this.db
      .insert(schema.importacoes)
      .values(params.importacao)
      .returning();

    const itens =
      params.itens.length > 0
        ? await this.db
            .insert(schema.importacaoItens)
            .values(params.itens.map((i) => ({ ...i, importacaoId: importacao.id })))
            .returning()
        : [];

    const anomalias =
      params.anomalias.length > 0
        ? await this.db
            .insert(schema.anomaliasAuditoria)
            .values(params.anomalias.map((a) => ({ ...a, importacaoId: importacao.id })))
            .returning()
        : [];

    return { importacao, itens, anomalias };
  }

  async getImportacao(id: number): Promise<{
    importacao: ImportacaoRow;
    itens: ImportacaoItemRow[];
    anomalias: AnomaliaRow[];
  } | null> {
    await this.ensureReady();
    const [importacao] = await this.db
      .select()
      .from(schema.importacoes)
      .where(eq(schema.importacoes.id, id));
    if (!importacao) return null;

    const [itens, anomalias] = await Promise.all([
      this.db
        .select()
        .from(schema.importacaoItens)
        .where(eq(schema.importacaoItens.importacaoId, id))
        .orderBy(asc(schema.importacaoItens.id)),
      this.db
        .select()
        .from(schema.anomaliasAuditoria)
        .where(eq(schema.anomaliasAuditoria.importacaoId, id))
        .orderBy(asc(schema.anomaliasAuditoria.id)),
    ]);

    return { importacao, itens, anomalias };
  }

  async listImportacoes(limit = 20): Promise<ImportacaoRow[]> {
    await this.ensureReady();
    return this.db
      .select()
      .from(schema.importacoes)
      .orderBy(desc(schema.importacoes.createdAt))
      .limit(limit);
  }

  async markImportacaoStatus(
    id: number,
    status: "PREVIEW" | "CONFIRMADA" | "DESCARTADA"
  ): Promise<void> {
    await this.ensureReady();
    await this.db
      .update(schema.importacoes)
      .set({
        status,
        confirmadaEm: status === "CONFIRMADA" ? new Date().toISOString() : null,
      })
      .where(eq(schema.importacoes.id, id));
  }
}

let defaultRepo: SqliteFinOpsRepository | null = null;

export function getRepository(): IFinOpsRepository {
  if (!defaultRepo) {
    defaultRepo = new SqliteFinOpsRepository(getDb(), getLibsqlClient());
  }
  return defaultRepo;
}
