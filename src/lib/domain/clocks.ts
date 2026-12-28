import type { ConfigRow } from "../repositories/types";
import { addMonthsCompetencia, competenciaToIdx, formatCompetenciaLabel } from "./money";

export interface DualClockState {
  referenceDate: string; // YYYY-MM-DD
  modo: "AUTO" | "MANUAL";
  // Relógio 1: Fatura Aberta (vira todo dia 22)
  faturaAbertaCompetencia: string;
  faturaAbertaLabel: string;
  faturaAbertaIdx: number;
  faturaAbertaCicloInicio: string; // YYYY-MM-22
  faturaAbertaCicloFim: string; // YYYY-MM-21
  diasRestantesFaturaAberta: number;
  // Relógio 2: Contas a Pagar (vira todo dia 6)
  mesAPagarCompetencia: string;
  mesAPagarLabel: string;
  mesAPagarIdx: number;
}

export function getTodayIsoLocal(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseIsoDateParts(iso: string): { year: number; month: number; day: number } {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return { year: y, month: m, day: d };
}

function toCompetencia(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}-01`;
}

/**
 * Classifica uma data de compra (YYYY-MM-DD) no ciclo de fatura 22 -> 21.
 * Compras entre 22/(M-1) e 21/M caem na competência M.
 * Ex.: 22/12/2026 -> '2027-01-01'; 21/12/2026 -> '2026-12-01' (com aviso de pós-fechamento no dia 21).
 */
export function classifyPurchaseCycle(
  purchaseDateIso: string,
  diaViradaFatura = 22
): { competencia: string; isBoundaryDay: boolean } {
  const { year, month, day } = parseIsoDateParts(purchaseDateIso);
  const currentComp = toCompetencia(year, month);
  const competencia =
    day >= diaViradaFatura ? addMonthsCompetencia(currentComp, 1) : currentComp;
  const isBoundaryDay = day === diaViradaFatura - 1;
  return { competencia, isBoundaryDay };
}

/**
 * Retorna limites do ciclo de fatura para uma competência (22/MM-1 até 21/MM).
 */
export function getCycleBounds(
  competencia: string,
  diaFechamento = 21,
  diaVirada = 22
): { inicio: string; fim: string } {
  const prevComp = addMonthsCompetencia(competencia, -1);
  const prev = parseIsoDateParts(prevComp);
  const curr = parseIsoDateParts(competencia);
  const inicio = `${prev.year}-${String(prev.month).padStart(2, "0")}-${String(diaVirada).padStart(2, "0")}`;
  const fim = `${curr.year}-${String(curr.month).padStart(2, "0")}-${String(diaFechamento).padStart(2, "0")}`;
  return { inicio, fim };
}

/**
 * Calcula quantos dias restam até a data de fechamento (inclusive o dia de fechamento, mínimo 1).
 */
export function getDaysUntilClosing(referenceDateIso: string, closingDateIso: string): number {
  const ref = parseIsoDateParts(referenceDateIso);
  const close = parseIsoDateParts(closingDateIso);
  const refUtc = Date.UTC(ref.year, ref.month - 1, ref.day);
  const closeUtc = Date.UTC(close.year, close.month - 1, close.day);
  const diffDays = Math.ceil((closeUtc - refUtc) / (1000 * 60 * 60 * 24));
  return Math.max(1, diffDays);
}

/**
 * Resolve a arquitetura de Dois Relógios:
 * - Relógio 1 (Fatura Aberta): vira todo dia 22 (em 28/12/2026 -> Jan/2027).
 * - Relógio 2 (Contas a Pagar): vira todo dia 6 (em 28/12/2026 -> Dez/2026;
 *   entre 01/01 e 05/01/2027 continua Dez/2026; em 06/01/2027 vira Jan/2027).
 */
export function resolveClocks(
  config: Pick<
    ConfigRow,
    | "dataBaseSimulacao"
    | "modoCompetencia"
    | "competenciaManualPagar"
    | "competenciaManualFatura"
    | "competenciaBaseIdx0"
    | "diaFechamentoFatura"
    | "diaViradaFaturaAberta"
    | "diaViradaMesAPagar"
  >,
  overrideDateIso?: string
): DualClockState {
  const referenceDate = overrideDateIso || config.dataBaseSimulacao || getTodayIsoLocal();
  const { year, month, day } = parseIsoDateParts(referenceDate);
  const currentMonthComp = toCompetencia(year, month);

  const autoFatura =
    day >= config.diaViradaFaturaAberta
      ? addMonthsCompetencia(currentMonthComp, 1)
      : currentMonthComp;

  const autoPagar =
    day < config.diaViradaMesAPagar
      ? addMonthsCompetencia(currentMonthComp, -1)
      : currentMonthComp;

  const isManual = config.modoCompetencia === "MANUAL";
  const faturaAbertaCompetencia =
    isManual && config.competenciaManualFatura ? config.competenciaManualFatura : autoFatura;
  const mesAPagarCompetencia =
    isManual && config.competenciaManualPagar ? config.competenciaManualPagar : autoPagar;

  const bounds = getCycleBounds(
    faturaAbertaCompetencia,
    config.diaFechamentoFatura,
    config.diaViradaFaturaAberta
  );

  return {
    referenceDate,
    modo: isManual ? "MANUAL" : "AUTO",
    faturaAbertaCompetencia,
    faturaAbertaLabel: formatCompetenciaLabel(faturaAbertaCompetencia),
    faturaAbertaIdx: competenciaToIdx(faturaAbertaCompetencia, config.competenciaBaseIdx0),
    faturaAbertaCicloInicio: bounds.inicio,
    faturaAbertaCicloFim: bounds.fim,
    diasRestantesFaturaAberta: getDaysUntilClosing(referenceDate, bounds.fim),
    mesAPagarCompetencia,
    mesAPagarLabel: formatCompetenciaLabel(mesAPagarCompetencia),
    mesAPagarIdx: competenciaToIdx(mesAPagarCompetencia, config.competenciaBaseIdx0),
  };
}
