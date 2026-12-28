import type { IFinOpsRepository } from "../repositories/types";
import { computeDashboard } from "./cashflow";
import { resolveClocks } from "./clocks";
import { addMonthsCompetencia, formatBRL, formatDateBR, formatRateBR, round2, round4 } from "./money";

export interface EurUpdateResult {
  sucesso: boolean;
  fonte: "AWESOMEAPI" | "FRANKFURTER" | "MANUAL";
  taxaComercial: number;
  spreadIofPct: number;
  taxaEfetiva: number;
  atualizadoEm: string;
  mensagem: string;
}

/**
 * Rotina 1: Atualização diária da cotação EUR/BRL (AwesomeAPI -> Frankfurter -> fallback manual).
 */
export async function runUpdateEurRate(
  repo: IFinOpsRepository,
  options?: {
    manualComercial?: number;
    spreadIofPct?: number;
    skipNetwork?: boolean;
  }
): Promise<EurUpdateResult> {
  const state = await repo.getFullState();
  const spread = options?.spreadIofPct ?? state.config.eurSpreadIofPct;
  const nowIso = new Date().toISOString();

  let taxaComercial = options?.manualComercial;
  let fonte: "AWESOMEAPI" | "FRANKFURTER" | "MANUAL" = "MANUAL";
  let mensagem = "Cotação atualizada manualmente.";

  if (taxaComercial === undefined && !options?.skipNetwork) {
    // Tentativa 1: AwesomeAPI (rápida, foco BR)
    try {
      const resp = await fetch("https://economia.awesomeapi.com.br/json/last/EUR-BRL", {
        signal: AbortSignal.timeout(8000),
      });
      if (resp.ok) {
        const json = (await resp.json()) as { EURBRL?: { bid?: string; ask?: string } };
        const val = Number(json.EURBRL?.ask || json.EURBRL?.bid);
        if (Number.isFinite(val) && val > 1) {
          taxaComercial = round4(val);
          fonte = "AWESOMEAPI";
          mensagem = `Cotação EUR/BRL obtida via AwesomeAPI (${formatRateBR(taxaComercial, 4)}).`;
        }
      }
    } catch {
      // Fallback para Frankfurter
    }

    // Tentativa 2: Frankfurter (BCE)
    if (taxaComercial === undefined) {
      try {
        const resp = await fetch("https://api.frankfurter.app/latest?from=EUR&to=BRL", {
          signal: AbortSignal.timeout(8000),
        });
        if (resp.ok) {
          const json = (await resp.json()) as { rates?: { BRL?: number } };
          const val = Number(json.rates?.BRL);
          if (Number.isFinite(val) && val > 1) {
            taxaComercial = round4(val);
            fonte = "FRANKFURTER";
            mensagem = `Cotação EUR/BRL obtida via Frankfurter/BCE (${formatRateBR(taxaComercial, 4)}).`;
          }
        }
      } catch {
        // Fallback para referência atual
      }
    }
  }

  if (taxaComercial === undefined) {
    taxaComercial = state.config.eurComercialRef;
    fonte = "MANUAL";
    mensagem = "APIs indisponíveis — mantida cotação comercial de referência local.";
  }

  const taxaEfetiva = round2(taxaComercial * (1 + spread));

  await repo.updateConfig({
    eurComercialRef: taxaComercial,
    eurSpreadIofPct: spread,
    eurEfetivoRef: taxaEfetiva,
    eurAtualizadoEm: nowIso,
    eurFonte: fonte === "MANUAL" ? "MANUAL" : "API",
  });

  await repo.recordCotacao({
    par: "EUR_BRL",
    taxaComercial,
    spreadIofPct: spread,
    taxaEfetiva,
    fonte,
    coletadoEm: nowIso,
  });

  await repo.recordAutomacaoExecucao({
    job: "COTACAO_EUR",
    competenciaRef: null,
    status: "SUCESSO",
    detalhesJson: JSON.stringify({ taxaComercial, spread, taxaEfetiva, fonte, mensagem }),
    executadoEm: nowIso,
  });

  return {
    sucesso: true,
    fonte,
    taxaComercial,
    spreadIofPct: spread,
    taxaEfetiva,
    atualizadoEm: nowIso,
    mensagem,
  };
}

/**
 * Rotina 2: Fechamento dia 22 — salva snapshot da competência fechada em historico_mensal
 * como EM_PAGAMENTO e prepara a próxima competência de renda/ciclo aberto.
 */
export async function runCloseDay22(
  repo: IFinOpsRepository,
  overrideDateIso?: string
): Promise<{
  competenciaFechada: string;
  proximaFaturaAberta: string;
  statusPagamento: string;
  snapshotSalvo: boolean;
}> {
  const state = await repo.getFullState();
  const clocks = resolveClocks(state.config, overrideDateIso);
  const compFechada = clocks.mesAPagarCompetencia;
  const dash = computeDashboard(state, overrideDateIso);
  const nowIso = new Date().toISOString();

  const statusPagamento = dash.saldoDevedorMes <= 0.01 ? "QUITADO" : "EM_PAGAMENTO";

  await repo.upsertHistoricoMensal({
    competencia: compFechada,
    fechadoEm: nowIso,
    disponivelMes: dash.disponivelMes,
    totalContasMes: dash.totalDespesasMes,
    totalPago: dash.jaPagoMes,
    saldoDevedorRestante: dash.saldoDevedorMes,
    repasseAnaJessica: dash.repasseAnaJessicaTotal,
    boletosRevolutOutros: round2(
      dash.boletosProprios + dash.revolutTotal + dash.presenteMaeOutros
    ),
    reembolsoMae: dash.reembolsoMaeMes,
    sobraMes: dash.sobraMes,
    statusPagamento,
    origem: "AUTO_DIA_22",
    observacao: `Fechamento automático do ciclo em ${formatDateBR(clocks.referenceDate)}`,
  });

  // Garante existência da linha de renda da próxima competência aberta
  const proximaFatura = clocks.faturaAbertaCompetencia;
  const hasProximaRenda = state.rendaMensal.some((r) => r.competencia === proximaFatura);
  if (!hasProximaRenda) {
    await repo.updateRendaMensal(proximaFatura, {
      saldoInicialConta: 0,
      salarioLiquido: state.config.salarioLiquido,
      beneficiosSaldoLivre: state.config.beneficiosSaldoLivre,
      outrasEntradasReembolsos: 0,
      rendaExtra: 0,
      observacao: "Competência aberta automaticamente pela rotina do dia 22",
    });
  }

  await repo.recordAutomacaoExecucao({
    job: "FECHAMENTO_DIA_22",
    competenciaRef: compFechada,
    status: "SUCESSO",
    detalhesJson: JSON.stringify({
      competenciaFechada: compFechada,
      proximaFaturaAberta: proximaFatura,
      totalDespesas: dash.totalDespesasMes,
      saldoDevedor: dash.saldoDevedorMes,
      statusPagamento,
    }),
    executadoEm: nowIso,
  });

  return {
    competenciaFechada: compFechada,
    proximaFaturaAberta: proximaFatura,
    statusPagamento,
    snapshotSalvo: true,
  };
}

/**
 * Rotina 3: Consolidação dia 6 — verifica se o mês anterior está quitado, marca como QUITADO
 * em historico_mensal e avança o Relógio 2 (se em modo manual, atualiza competenciaManualPagar).
 */
export async function runConsolidateDay6(
  repo: IFinOpsRepository,
  overrideDateIso?: string
): Promise<{
  competenciaConsolidada: string;
  novoMesAPagar: string;
  statusPagamento: "QUITADO" | "EM_PAGAMENTO";
  saldoDevedorRestante: number;
}> {
  const state = await repo.getFullState();
  const clocks = resolveClocks(state.config, overrideDateIso);
  // Se já estamos no dia >= 6, consolidamos o mês anterior ao atual; caso contrário, o mês a pagar corrente
  const day = Number(clocks.referenceDate.slice(8, 10));
  const compConsolidada =
    day >= state.config.diaViradaMesAPagar
      ? addMonthsCompetencia(clocks.mesAPagarCompetencia, -1)
      : clocks.mesAPagarCompetencia;

  // Avalia dashboard na competência que está sendo consolidada (simulando data no dia 4 do mês seguinte)
  const nextMonth = addMonthsCompetencia(compConsolidada, 1);
  const evalDate = `${nextMonth.slice(0, 7)}-04`;
  const dashComp = computeDashboard(state, evalDate);

  const statusPagamento: "QUITADO" | "EM_PAGAMENTO" =
    dashComp.saldoDevedorMes <= 0.01 ? "QUITADO" : "EM_PAGAMENTO";
  const nowIso = new Date().toISOString();

  await repo.upsertHistoricoMensal({
    competencia: compConsolidada,
    fechadoEm: nowIso,
    disponivelMes: dashComp.disponivelMes,
    totalContasMes: dashComp.totalDespesasMes,
    totalPago: dashComp.jaPagoMes,
    saldoDevedorRestante: dashComp.saldoDevedorMes,
    repasseAnaJessica: dashComp.repasseAnaJessicaTotal,
    boletosRevolutOutros: round2(
      dashComp.boletosProprios + dashComp.revolutTotal + dashComp.presenteMaeOutros
    ),
    reembolsoMae: dashComp.reembolsoMaeMes,
    sobraMes: dashComp.sobraMes,
    statusPagamento,
    origem: "AUTO_DIA_6",
    observacao:
      statusPagamento === "QUITADO"
        ? "Competência 100% quitada na consolidação do dia 6"
        : `Ainda restam ${formatBRL(dashComp.saldoDevedorMes)} em aberto`,
  });

  const novoMesAPagar = addMonthsCompetencia(compConsolidada, 1);
  if (state.config.modoCompetencia === "MANUAL") {
    await repo.updateConfig({ competenciaManualPagar: novoMesAPagar });
  }

  await repo.recordAutomacaoExecucao({
    job: "CONSOLIDACAO_DIA_6",
    competenciaRef: compConsolidada,
    status: "SUCESSO",
    detalhesJson: JSON.stringify({
      competenciaConsolidada: compConsolidada,
      novoMesAPagar,
      statusPagamento,
      saldoDevedorRestante: dashComp.saldoDevedorMes,
    }),
    executadoEm: nowIso,
  });

  return {
    competenciaConsolidada: compConsolidada,
    novoMesAPagar,
    statusPagamento,
    saldoDevedorRestante: dashComp.saldoDevedorMes,
  };
}
