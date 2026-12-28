import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createFinOpsDb } from "@/lib/db/client";
import { seedDatabase } from "@/lib/db/seed";
import { SqliteFinOpsRepository } from "@/lib/repositories/sqlite-repository";
import { computeDashboard, computeDividaMae } from "@/lib/domain/cashflow";
import {
  applyOptimisticQuitarGrupo,
  applyOptimisticToggleDividaMae,
  applyOptimisticToggleItem,
  applyOptimisticToggleReembolso,
  applyOptimisticToggleSalario,
} from "@/lib/domain/optimistic";

describe("Optimistic UI (0ms) — Paridade exata com cálculo do servidor", () => {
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

  it("recalcula item individual, Revolut, salário, Kaylane e lote Ana Jéssica com 0 centavo de diferença do servidor", async () => {
    const initial = computeDashboard(await repo.getFullState(), "2026-12-28");

    // 1. Desmarcar Revolut (avulso id 16)
    const optRevolut = applyOptimisticToggleItem(initial, {
      kind: "AVULSO",
      id: 16,
      pago: false,
    });
    await repo.toggleAvulsoPagamento({ avulsoId: 16, pago: false });
    const srvRevolut = computeDashboard(await repo.getFullState(), "2026-12-28");

    expect(optRevolut.caixaMpHoje).toBe(srvRevolut.caixaMpHoje);
    expect(optRevolut.jaPagoMes).toBe(srvRevolut.jaPagoMes);
    expect(optRevolut.saldoDevedorMes).toBe(srvRevolut.saldoDevedorMes);
    expect(optRevolut.revolutLimite).toEqual(srvRevolut.revolutLimite);

    // 2. Marcar salário recebido
    const optSal = applyOptimisticToggleSalario(optRevolut, true);
    await repo.updateRendaMensal("2026-12-01", { salarioRecebido: true });
    const srvSal = computeDashboard(await repo.getFullState(), "2026-12-28");
    expect(optSal.caixaMpHoje).toBe(srvSal.caixaMpHoje);

    // 3. Receber reembolso Kaylane Dez/26
    const pDez = optSal.reembolsos[0].parcelas.find((p) => p.competencia === "2026-12-01")!;
    const optKay = applyOptimisticToggleReembolso(optSal, {
      parcelaId: pDez.id,
      recebido: true,
    });
    await repo.toggleReembolsoParcela({ parcelaId: pDez.id, recebido: true });
    const srvKay = computeDashboard(await repo.getFullState(), "2026-12-28");
    expect(optKay.caixaMpHoje).toBe(srvKay.caixaMpHoje);
    expect(optKay.reembolsos[0].totalRecebido).toBe(srvKay.reembolsos[0].totalRecebido);

    // 4. Quitar Repasse Ana Jéssica em lote (client.batch em 1 roundtrip)
    const grpItau = optKay.gruposPagamento.find((g) => g.key === "ANA_JESSICA_ITAU")!;
    const grpC6 = optKay.gruposPagamento.find((g) => g.key === "ANA_JESSICA_C6")!;
    const contaIds = [...grpItau.contaIds, ...grpC6.contaIds];
    const avulsoIds = [...grpItau.avulsoIds, ...grpC6.avulsoIds];

    const optAna = applyOptimisticQuitarGrupo(optKay, { contaIds, avulsoIds, pago: true });
    await repo.quitarGrupoRepasse({
      competencia: "2026-12-01",
      destinatario: "ANA_JESSICA",
      pago: true,
      contaIds,
      avulsoIds,
    });
    const srvAna = computeDashboard(await repo.getFullState(), "2026-12-28");

    expect(optAna.caixaMpHoje).toBe(srvAna.caixaMpHoje);
    expect(optAna.jaPagoMes).toBe(srvAna.jaPagoMes);
    expect(optAna.saldoDevedorMes).toBe(srvAna.saldoDevedorMes);
    expect(optAna.percentualQuitadoMes).toBe(srvAna.percentualQuitadoMes);
  });

  it("recalcula Dívida da Mãe otimisticamente igual ao servidor", async () => {
    const state = await repo.getFullState();
    const initialMae = computeDividaMae(state);
    const p1 = initialMae.parcelas[0];

    const optMae = applyOptimisticToggleDividaMae(initialMae, { parcelaId: p1.id, pago: true });
    await repo.toggleDividaMaeParcela({ parcelaId: p1.id, pago: true });
    const srvMae = computeDividaMae(await repo.getFullState());

    expect(optMae.saldoDevedorAtual).toBe(srvMae.saldoDevedorAtual);
    expect(optMae.totalParcelasPagas).toBe(srvMae.totalParcelasPagas);
    expect(optMae.percentualQuitado).toBe(srvMae.percentualQuitado);
    expect(optMae.totalPlanejadoRestante).toBe(srvMae.totalPlanejadoRestante);
  });
});
