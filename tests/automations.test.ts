import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createFinOpsDb } from "@/lib/db/client";
import { seedDatabase } from "@/lib/db/seed";
import { SqliteFinOpsRepository } from "@/lib/repositories/sqlite-repository";
import {
  runCloseDay22,
  runConsolidateDay6,
  runUpdateEurRate,
} from "@/lib/domain/automations";
import { computeDashboard } from "@/lib/domain/cashflow";

describe("Automações Locais (Cotação EUR, Fechamento Dia 22 e Consolidação Dia 6)", () => {
  let repo: SqliteFinOpsRepository;
  let closeClient: () => void;

  beforeEach(async () => {
    const { client, db } = createFinOpsDb(":memory:");
    closeClient = () => client.close();
    await seedDatabase(db, client, { reset: true });
    repo = new SqliteFinOpsRepository(db, client);
  });

  afterEach(() => {
    closeClient();
  });

  it("atualiza EUR/BRL com fallback manual e margem configurável IOF+spread", async () => {
    const res = await runUpdateEurRate(repo, {
      manualComercial: 6.2,
      spreadIofPct: 0.026,
      skipNetwork: true,
    });
    expect(res.sucesso).toBe(true);
    expect(res.taxaComercial).toBe(6.2);
    expect(res.taxaEfetiva).toBe(6.36);

    const state = await repo.getFullState();
    expect(state.config.eurEfetivoRef).toBe(6.36);
    const cotacoes = await repo.listCotacoes(5);
    expect(cotacoes.length).toBeGreaterThanOrEqual(2);
  });

  it("executa fechamento dia 22 (EM_PAGAMENTO) e consolidação dia 6 (QUITADO após baixa total)", async () => {
    // 1. Fechamento dia 22 em 22/12/2026: salva Dez/26 como EM_PAGAMENTO
    const closeRes = await runCloseDay22(repo, "2026-12-22");
    expect(closeRes.competenciaFechada).toBe("2026-12-01");
    expect(closeRes.proximaFaturaAberta).toBe("2027-01-01");
    expect(closeRes.statusPagamento).toBe("EM_PAGAMENTO");

    let state = await repo.getFullState();
    const snap1 = state.historicoMensal.find((h) => h.competencia === "2026-12-01")!;
    expect(snap1.statusPagamento).toBe("EM_PAGAMENTO");
    expect(snap1.saldoDevedorRestante).toBe(5348.3);

    // 2. Quita todas as pendências de Dez/26 (Ana Jéssica + Presente Mãe)
    const dash = computeDashboard(state, "2026-12-28");
    const openContas = dash.itensAPagar
      .filter((i) => i.kind === "CONTA" && !i.pago)
      .map((i) => i.id);
    const openAvulsos = dash.itensAPagar
      .filter((i) => i.kind === "AVULSO" && !i.pago)
      .map((i) => i.id);
    await repo.quitarGrupoRepasse({
      competencia: "2026-12-01",
      destinatario: "TODOS",
      pago: true,
      contaIds: openContas,
      avulsoIds: openAvulsos,
    });

    // 3. Consolidação dia 6 em 06/01/2027 -> marca Dez/26 como QUITADO e aponta Jan/27
    const consRes = await runConsolidateDay6(repo, "2027-01-06");
    expect(consRes.competenciaConsolidada).toBe("2026-12-01");
    expect(consRes.novoMesAPagar).toBe("2027-01-01");
    expect(consRes.statusPagamento).toBe("QUITADO");
    expect(consRes.saldoDevedorRestante).toBe(0);

    state = await repo.getFullState();
    const snap2 = state.historicoMensal.find((h) => h.competencia === "2026-12-01")!;
    expect(snap2.statusPagamento).toBe("QUITADO");
  });
});
