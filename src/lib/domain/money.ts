import crypto from "crypto";

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function round4(value: number): number {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

export function sumMoney(values: number[]): number {
  const cents = values.reduce((acc, v) => acc + Math.round(v * 100), 0);
  return cents / 100;
}

export function formatBRL(value: number): string {
  const neg = value < 0;
  const abs = Math.abs(value);
  const formatted = abs.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return neg ? `-R$ ${formatted}` : `R$ ${formatted}`;
}

export function formatEUR(value: number): string {
  const neg = value < 0;
  const abs = Math.abs(value);
  const formatted = abs.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return neg ? `-€ ${formatted}` : `€ ${formatted}`;
}

export function formatPct(value: number, decimals = 1): string {
  return `${value.toLocaleString("pt-BR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}%`;
}

export function formatRateBR(value: number, decimals = 4): string {
  return value.toLocaleString("pt-BR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatDateBR(iso: string | null | undefined): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return iso || "-";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

export function normalizeText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function buildDedupHash(params: {
  dataCompra: string;
  descricao: string;
  valor: number;
  cartaoCode: string;
}): string {
  const payload = [
    params.dataCompra,
    normalizeText(params.descricao),
    round2(params.valor).toFixed(2),
    params.cartaoCode,
  ].join("|");
  return crypto.createHash("sha256").update(payload).digest("hex").slice(0, 24);
}

/**
 * Converte 'YYYY-MM-01' em índice relativo a baseCompetencia (padrão '2026-12-01' = 0).
 */
export function competenciaToIdx(
  competencia: string,
  baseCompetencia = "2026-12-01"
): number {
  const [y, m] = competencia.split("-").map(Number);
  const [by, bm] = baseCompetencia.split("-").map(Number);
  return (y - by) * 12 + (m - bm);
}

/**
 * Converte índice relativo em 'YYYY-MM-01'.
 */
export function idxToCompetencia(
  idx: number,
  baseCompetencia = "2026-12-01"
): string {
  const [by, bm] = baseCompetencia.split("-").map(Number);
  const totalMonths = by * 12 + (bm - 1) + idx;
  const year = Math.floor(totalMonths / 12);
  const month = (totalMonths % 12) + 1;
  return `${year}-${String(month).padStart(2, "0")}-01`;
}

const MESES_PT_CURTO = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
];

export function formatCompetenciaLabel(competencia: string): string {
  if (!competencia || !/^\d{4}-\d{2}/.test(competencia)) return competencia;
  const [y, m] = competencia.split("-").map(Number);
  const mes = MESES_PT_CURTO[(m - 1) % 12] ?? "???";
  return `${mes}/${String(y).slice(-2)}`;
}

export function formatCompetenciaBR(
  competencia: string,
  style: "short" | "numeric" = "short"
): string {
  if (!competencia || !/^\d{4}-\d{2}/.test(competencia)) return competencia;
  const [y, m] = competencia.split("-");
  if (style === "numeric") return `${m}/${y}`;
  return formatCompetenciaLabel(competencia);
}

export function addMonthsCompetencia(competencia: string, delta: number): string {
  return idxToCompetencia(delta, competencia);
}
