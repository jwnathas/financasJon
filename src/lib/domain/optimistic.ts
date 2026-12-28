import type {
  DividaMaeSummary,
  MonthlyDashboardSummary,
  PayableItemView,
} from "./cashflow";
import { round2, sumMoney } from "./money";

/**
 * Recalcula todos os KPIs derivados do Dashboard em 0ms após mutações otimistas locais.
 * Preserva 100% da matemática auditada de cashflow.ts.
 */
function recomputeDashboardMetrics(
  prev: MonthlyDashboardSummary,
  nextItens: PayableItemView[],
  nextReembolsos: MonthlyDashboardSummary["reembolsos"],
  nextSalarioRecebido: boolean
): MonthlyDashboardSummary {
  const prevItensJaPago = sumMoney(prev.itensAPagar.filter((i) => i.pago).map((i) => i.valor));
  const nextItensJaPago = sumMoney(nextItens.filter((i) => i.pago).map((i) => i.valor));
  const deltaItensPago = round2(nextItensJaPago - prevItensJaPago);

  const prevReembRecebidoMes = sumMoney(
    prev.reembolsos.flatMap((r) =>
      r.parcelas
        .filter((p) => p.competencia === prev.competenciaPagar && p.recebido)
        .map((p) => p.valor)
    )
  );
  const nextReembRecebidoMes = sumMoney(
    nextReembolsos.flatMap((r) =>
      r.parcelas
        .filter((p) => p.competencia === prev.competenciaPagar && p.recebido)
        .map((p) => p.valor)
    )
  );
  const deltaReemb = round2(nextReembRecebidoMes - prevReembRecebidoMes);

  const salarioPacote = round2(
    prev.rendaDetalhes.salarioLiquido +
      prev.rendaDetalhes.beneficiosSaldoLivre +
      prev.rendaDetalhes.rendaExtra
  );
  const deltaSalario =
    nextSalarioRecebido === prev.rendaDetalhes.salarioRecebido
      ? 0
      : nextSalarioRecebido
        ? salarioPacote
        : -salarioPacote;

  const jaPagoMes = round2(prev.jaPagoMes + deltaItensPago);
  const saldoDevedorMes = round2(prev.totalDespesasMes - jaPagoMes);
  const percentualQuitadoMes =
    prev.totalDespesasMes > 0 ? round2((jaPagoMes / prev.totalDespesasMes) * 100) : 100;
  const caixaMpHoje = round2(prev.caixaMpHoje + deltaSalario + deltaReemb - deltaItensPago);

  const contaById = new Map<number, PayableItemView>();
  const avulsoById = new Map<number, PayableItemView>();
  for (const item of nextItens) {
    if (item.kind === "CONTA") contaById.set(item.id, item);
    else avulsoById.set(item.id, item);
  }

  const gruposPagamento = prev.gruposPagamento.map((grp) => {
    const grpItems: PayableItemView[] = [
      ...grp.contaIds.map((id) => contaById.get(id)).filter((x): x is PayableItemView => Boolean(x)),
      ...grp.avulsoIds
        .map((id) => avulsoById.get(id))
        .filter((x): x is PayableItemView => Boolean(x)),
    ];
    const jaPago = sumMoney(grpItems.filter((i) => i.pago).map((i) => i.valor));
    const saldoDevedor = round2(grp.total - jaPago);
    return {
      ...grp,
      jaPago,
      saldoDevedor,
      quitado: grpItems.length > 0 && Math.abs(saldoDevedor) < 0.01,
    };
  });

  const grpRevolut = gruposPagamento.find((g) => g.key === "JONATHAS_REVOLUT");
  const revolutEmAberto = Math.max(0, grpRevolut?.saldoDevedor ?? 0);
  const revolutLimite = {
    limiteConstruido: prev.revolutLimite.limiteConstruido,
    emAberto: revolutEmAberto,
    jaPago: grpRevolut?.jaPago ?? 0,
    disponivel: round2(Math.max(0, prev.revolutLimite.limiteConstruido - revolutEmAberto)),
    liberadoTotal: revolutEmAberto <= 0.005,
  };

  return {
    ...prev,
    rendaDetalhes: {
      ...prev.rendaDetalhes,
      salarioRecebido: nextSalarioRecebido,
    },
    jaPagoMes,
    saldoDevedorMes,
    percentualQuitadoMes,
    caixaMpHoje,
    revolutLimite,
    gruposPagamento,
    itensAPagar: nextItens,
    reembolsos: nextReembolsos,
  };
}

export function applyOptimisticToggleItem(
  prev: MonthlyDashboardSummary,
  params: { kind: "CONTA" | "AVULSO"; id: number; pago: boolean }
): MonthlyDashboardSummary {
  const now = params.pago ? new Date().toISOString() : null;
  const nextItens = prev.itensAPagar.map((item) =>
    item.kind === params.kind && item.id === params.id
      ? { ...item, pago: params.pago, pagoEm: now }
      : item
  );
  return recomputeDashboardMetrics(
    prev,
    nextItens,
    prev.reembolsos,
    prev.rendaDetalhes.salarioRecebido
  );
}

export function applyOptimisticQuitarGrupo(
  prev: MonthlyDashboardSummary,
  params: { contaIds: number[]; avulsoIds: number[]; pago: boolean }
): MonthlyDashboardSummary {
  const contaSet = new Set(params.contaIds);
  const avulsoSet = new Set(params.avulsoIds);
  const now = params.pago ? new Date().toISOString() : null;

  const nextItens = prev.itensAPagar.map((item) => {
    const match =
      item.kind === "CONTA" ? contaSet.has(item.id) : avulsoSet.has(item.id);
    return match ? { ...item, pago: params.pago, pagoEm: now } : item;
  });

  return recomputeDashboardMetrics(
    prev,
    nextItens,
    prev.reembolsos,
    prev.rendaDetalhes.salarioRecebido
  );
}

export function applyOptimisticToggleSalario(
  prev: MonthlyDashboardSummary,
  recebido: boolean
): MonthlyDashboardSummary {
  return recomputeDashboardMetrics(prev, prev.itensAPagar, prev.reembolsos, recebido);
}

export function applyOptimisticToggleReembolso(
  prev: MonthlyDashboardSummary,
  params: { parcelaId: number; recebido: boolean }
): MonthlyDashboardSummary {
  const now = params.recebido ? new Date().toISOString() : null;
  const nextReembolsos = prev.reembolsos.map((r) => {
    const nextParcelas = r.parcelas.map((p) =>
      p.id === params.parcelaId
        ? { ...p, recebido: params.recebido, recebidoEm: now }
        : p
    );
    return {
      ...r,
      parcelas: nextParcelas,
      totalRecebido: sumMoney(nextParcelas.filter((p) => p.recebido).map((p) => p.valor)),
      totalPendente: sumMoney(nextParcelas.filter((p) => !p.recebido).map((p) => p.valor)),
    };
  });

  return recomputeDashboardMetrics(
    prev,
    prev.itensAPagar,
    nextReembolsos,
    prev.rendaDetalhes.salarioRecebido
  );
}

export function applyOptimisticToggleDividaMae(
  prev: DividaMaeSummary,
  params: { parcelaId: number; pago: boolean }
): DividaMaeSummary {
  const now = params.pago ? new Date().toISOString() : null;
  const nextParcelas = prev.parcelas.map((p) =>
    p.id === params.parcelaId
      ? {
          ...p,
          pago: params.pago,
          valorPago: params.pago ? p.valorPlanejado : null,
          pagoEm: now,
        }
      : p
  );
  const totalParcelasPagas = sumMoney(
    nextParcelas.filter((p) => p.pago).map((p) => p.valorPago ?? p.valorPlanejado)
  );
  const saldoDevedorAtual = Math.max(
    0,
    round2(prev.valorOriginal - prev.totalAbatimentosAnteriores - totalParcelasPagas)
  );
  const percentualQuitado =
    prev.valorOriginal > 0
      ? round2(((prev.valorOriginal - saldoDevedorAtual) / prev.valorOriginal) * 100)
      : 100;
  const totalPlanejadoRestante = sumMoney(
    nextParcelas.filter((p) => !p.pago).map((p) => p.valorPlanejado)
  );

  return {
    ...prev,
    parcelas: nextParcelas,
    totalParcelasPagas,
    saldoDevedorAtual,
    percentualQuitado,
    totalPlanejadoRestante,
  };
}
