import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createFinOpsDb } from "@/lib/db/client";
import { seedDatabase } from "@/lib/db/seed";
import { SqliteFinOpsRepository } from "@/lib/repositories/sqlite-repository";
import { computeDashboard, computeProjection } from "@/lib/domain/cashflow";
import { classifyPurchaseCycle, resolveClocks } from "@/lib/domain/clocks";

describe("FinOps Pessoal 2026–2028 — Critérios de Aceite (28/12/2026)", () => {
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

  it("valida todos os números exatos do seed auditado em 28/12/2026", async () => {
    const state = await repo.getFullState();
    const dash = computeDashboard(state, "2026-12-28");

    // Relógio 1 (Fatura Aberta) e Relógio 2 (Contas a Pagar)
    expect(dash.clocks.mesAPagarCompetencia).toBe("2026-12-01");
    expect(dash.clocks.faturaAbertaCompetencia).toBe("2027-01-01");

    // KPIs obrigatórios de Dez/2026
    expect(dash.disponivelMes).toBe(6419.71);
    expect(dash.totalDespesasMes).toBe(5861.61);
    expect(dash.jaPagoMes).toBe(513.31);
    expect(dash.saldoDevedorMes).toBe(5348.3);
    expect(dash.sobraMes).toBe(558.1);
    expect(dash.caixaMpHoje).toBe(1635.88);

    // Repasse Ana Jéssica (Itaú + C6)
    expect(dash.repasseAnaJessicaTotal).toBe(5295.3);
    expect(dash.repasseItauBlack).toBe(5221.97);
    expect(dash.repasseC6Bank).toBe(73.33);

    // Demais grupos
    expect(dash.boletosProprios).toBe(306.55);
    expect(dash.revolutTotal).toBe(206.76);
    expect(dash.presenteMaeOutros).toBe(53.0);

    // Fatura Aberta Jan/2027 (Relógio 1)
    expect(dash.faturaAberta.contasAtivasCount).toBe(35);
    expect(dash.faturaAberta.contasAtivasTotal).toBe(3961.05);
    expect(dash.faturaAberta.avulsosCount).toBe(8);
    expect(dash.faturaAberta.avulsosTotal).toBe(591.8);
    expect(dash.faturaAberta.restanteTetoAvulsos).toBe(8.2);

    // Dívida da Mãe
    expect(dash.dividaMae.valorOriginal).toBe(4036.79);
    expect(dash.dividaMae.saldoDevedorAtual).toBe(3066.49);
    expect(dash.dividaMae.parcelas.length).toBe(11);

    // Reembolso Kaylane
    expect(dash.reembolsos).toHaveLength(1);
    expect(dash.reembolsos[0].pessoa).toBe("Kaylane");
    expect(dash.reembolsos[0].valorTotal).toBe(326.08);
    expect(dash.reembolsos[0].parcelas).toHaveLength(4);
  });

  it("valida projeção financeira 2026–2028 com teto R$ 600, R$ 800 e R$ 1.000", async () => {
    const state = await repo.getFullState();
    const proj = computeProjection(state, { tetoAvulsos: 600 });

    expect(proj.resumo.caixaJan27).toBe(275.77);
    expect(proj.resumo.caixaJun27).toBe(7591.5);
    expect(proj.resumo.caixaDez27).toBe(21492.72);
    expect(proj.resumo.caixaJan28).toBe(24229.7);

    // Comparativo de tetos
    const c600 = proj.comparativoTetos.find((c) => c.teto === 600)!;
    const c800 = proj.comparativoTetos.find((c) => c.teto === 800)!;
    const c1000 = proj.comparativoTetos.find((c) => c.teto === 1000)!;

    expect(c600.caixaJun27).toBe(7591.5);
    expect(c600.caixaDez27).toBe(21492.72);
    expect(c800.caixaJun27).toBe(6591.5);
    expect(c800.caixaDez27).toBe(19292.72);
    expect(c1000.caixaJun27).toBe(5591.5);
    expect(c1000.caixaDez27).toBe(17092.72);

    // Efeito Bola de Neve: em Jan/27 há alívio imediato das 8 parcelas encerradas em Dez/26
    expect(proj.snowballMilestones.length).toBeGreaterThan(3);
    expect(proj.snowballMilestones[0].competenciaAlivio).toBe("2027-01-01");
  });

  it("atualiza saldo MP, saldo devedor e limite Revolut em tempo real nas baixas em 1 clique", async () => {
    const stateBefore = await repo.getFullState();
    const dashBefore = computeDashboard(stateBefore, "2026-12-28");

    // Revolut (id 16, R$ 206,76) já está pago no seed -> limite construído R$ 300 totalmente liberado
    expect(dashBefore.revolutLimite.liberadoTotal).toBe(true);
    expect(dashBefore.revolutLimite.disponivel).toBe(300);

    // Desmarcar Revolut -> volta a ficar em aberto, MP sobe R$ 206,76 e limite disponível cai para R$ 93,24
    await repo.toggleAvulsoPagamento({ avulsoId: 16, pago: false });
    const dashRevolutOpen = computeDashboard(await repo.getFullState(), "2026-12-28");
    expect(dashRevolutOpen.caixaMpHoje).toBe(1842.64);
    expect(dashRevolutOpen.revolutLimite.liberadoTotal).toBe(false);
    expect(dashRevolutOpen.revolutLimite.disponivel).toBe(93.24);

    // Re-quitar Revolut -> limite volta a R$ 300,00
    await repo.toggleAvulsoPagamento({ avulsoId: 16, pago: true });
    const dashRevolutPaid = computeDashboard(await repo.getFullState(), "2026-12-28");
    expect(dashRevolutPaid.revolutLimite.disponivel).toBe(300);
    expect(dashRevolutPaid.caixaMpHoje).toBe(1635.88);

    // Receber reembolso Kaylane de Dez/26 (+R$ 81,52 no MP)
    const parcelaDezKaylane = dashRevolutPaid.reembolsos[0].parcelas.find(
      (p) => p.competencia === "2026-12-01"
    )!;
    await repo.toggleReembolsoParcela({ parcelaId: parcelaDezKaylane.id, recebido: true });
    const dashAfterKaylane = computeDashboard(await repo.getFullState(), "2026-12-28");
    expect(dashAfterKaylane.caixaMpHoje).toBe(1717.4);

    // Quitar repasse Ana Jéssica em 1 clique (Itaú + C6 = R$ 5.295,30)
    const grpItau = dashAfterKaylane.gruposPagamento.find((g) => g.key === "ANA_JESSICA_ITAU")!;
    const grpC6 = dashAfterKaylane.gruposPagamento.find((g) => g.key === "ANA_JESSICA_C6")!;
    await repo.quitarGrupoRepasse({
      competencia: "2026-12-01",
      destinatario: "ANA_JESSICA",
      pago: true,
      contaIds: [...grpItau.contaIds, ...grpC6.contaIds],
      avulsoIds: [...grpItau.avulsoIds, ...grpC6.avulsoIds],
    });

    const dashAfterAna = computeDashboard(await repo.getFullState(), "2026-12-28");
    expect(dashAfterAna.jaPagoMes).toBe(5808.61); // 513.31 + 5295.30
    expect(dashAfterAna.saldoDevedorMes).toBe(53.0); // Restou apenas Presente de Mãe
  });

  it("valida virada correta dos Dois Relógios e classificação do ciclo 22->21", async () => {
    const state = await repo.getFullState();

    // Em 21/12/2026: ambos ainda em Dez/26
    const c21 = resolveClocks(state.config, "2026-12-21");
    expect(c21.faturaAbertaCompetencia).toBe("2026-12-01");
    expect(c21.mesAPagarCompetencia).toBe("2026-12-01");

    // Em 22/12/2026: Relógio 1 vira para Jan/27, Relógio 2 continua em Dez/26
    const c22 = resolveClocks(state.config, "2026-12-22");
    expect(c22.faturaAbertaCompetencia).toBe("2027-01-01");
    expect(c22.mesAPagarCompetencia).toBe("2026-12-01");

    // Em 05/01/2027: Relógio 2 ainda mantém Dez/26 (1º-5º dia útil)
    const c05 = resolveClocks(state.config, "2027-01-05");
    expect(c05.faturaAbertaCompetencia).toBe("2027-01-01");
    expect(c05.mesAPagarCompetencia).toBe("2026-12-01");

    // Em 06/01/2027: Relógio 2 vira para Jan/27
    const c06 = resolveClocks(state.config, "2027-01-06");
    expect(c06.faturaAbertaCompetencia).toBe("2027-01-01");
    expect(c06.mesAPagarCompetencia).toBe("2027-01-01");

    // Classificação de ciclo de compra 22 -> 21
    expect(classifyPurchaseCycle("2026-12-20")).toEqual({
      competencia: "2026-12-01",
      isBoundaryDay: false,
    });
    expect(classifyPurchaseCycle("2026-12-21")).toEqual({
      competencia: "2026-12-01",
      isBoundaryDay: true,
    });
    expect(classifyPurchaseCycle("2026-12-22")).toEqual({
      competencia: "2027-01-01",
      isBoundaryDay: false,
    });
  });

  it("abate corretamente parcelas marcadas na dívida da mãe", async () => {
    const state = await repo.getFullState();
    const primeira = state.dividaMae.parcelas[0]; // Mar/27 - R$ 300,00
    await repo.toggleDividaMaeParcela({ parcelaId: primeira.id, pago: true });

    const dash = computeDashboard(await repo.getFullState(), "2026-12-28");
    expect(dash.dividaMae.saldoDevedorAtual).toBe(2766.49);
    expect(dash.dividaMae.totalParcelasPagas).toBe(300.0);
  });
});
