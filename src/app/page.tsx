"use client";

import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import {
  Clock,
  Check,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  X,
} from "lucide-react";
import type { MonthlyDashboardSummary, PayableItemView } from "@/lib/domain/cashflow";
import {
  applyOptimisticQuitarGrupo,
  applyOptimisticToggleItem,
  applyOptimisticToggleReembolso,
  applyOptimisticToggleSalario,
} from "@/lib/domain/optimistic";
import {
  formatBRL,
  formatCompetenciaLabel,
  formatDateBR,
  formatPct,
} from "@/lib/domain/money";

export default function DashboardPage() {
  const [data, setData] = useState<MonthlyDashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorToast, setErrorToast] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<"TODOS" | "PENDENTES" | "PAGOS">("TODOS");
  const [filterDest, setFilterDest] = useState<string>("TODOS");
  const [showOpenInvoiceItems, setShowOpenInvoiceItems] = useState(false);
  const [showDetailedItems, setShowDetailedItems] = useState(false);

  // Fila leve de mutações: garante 0ms na UI + ordem estrita no Turso + sincronização apenas ao drenar
  const inFlightRef = useRef(0);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const lastServerSnapshotRef = useRef<MonthlyDashboardSummary | null>(null);

  const loadDashboard = useCallback(async () => {
    try {
      const resp = await fetch("/api/dashboard", { cache: "no-store" });
      if (!resp.ok) return;
      const json = await resp.json();
      if (json.dashboard) {
        lastServerSnapshotRef.current = json.dashboard;
        if (inFlightRef.current === 0) {
          setData(json.dashboard);
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
    const handler = () => loadDashboard();
    window.addEventListener("finops:refresh", handler);
    return () => window.removeEventListener("finops:refresh", handler);
  }, [loadDashboard]);

  const enqueueOptimisticMutation = useCallback(
    (
      optimisticUpdate: (prev: MonthlyDashboardSummary) => MonthlyDashboardSummary,
      requestFn: () => Promise<Response>
    ) => {
      setErrorToast(null);
      setData((prev) => (prev ? optimisticUpdate(prev) : prev));
      inFlightRef.current += 1;

      queueRef.current = queueRef.current
        .then(async () => {
          const resp = await requestFn();
          const json = await resp.json().catch(() => ({}));
          if (!resp.ok) {
            throw new Error(json.error || "Falha ao sincronizar com o banco.");
          }
          if (json.dashboard) {
            lastServerSnapshotRef.current = json.dashboard;
            if (inFlightRef.current === 1) {
              setData(json.dashboard);
            }
          }
        })
        .catch((err) => {
          // Rollback seguro para último snapshot confirmado do servidor
          if (lastServerSnapshotRef.current) {
            setData(lastServerSnapshotRef.current);
          }
          setErrorToast(
            err instanceof Error
              ? err.message
              : "Não foi possível salvar a alteração. Estado revertido."
          );
        })
        .finally(() => {
          inFlightRef.current = Math.max(0, inFlightRef.current - 1);
          if (inFlightRef.current === 0 && lastServerSnapshotRef.current) {
            setData(lastServerSnapshotRef.current);
          }
        });
    },
    []
  );

  function toggleItem(item: PayableItemView) {
    if (!data) return;
    const nextPago = !item.pago;
    const competencia = data.competenciaPagar;
    const payload =
      item.kind === "CONTA"
        ? {
            action: "toggle_conta",
            contaId: item.id,
            competencia,
            pago: nextPago,
          }
        : {
            action: "toggle_avulso",
            avulsoId: item.id,
            pago: nextPago,
          };

    enqueueOptimisticMutation(
      (prev) =>
        applyOptimisticToggleItem(prev, {
          kind: item.kind,
          id: item.id,
          pago: nextPago,
        }),
      () =>
        fetch("/api/pagamentos", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
    );
  }

  function quitarGrupo(
    _key: string,
    destinatario: string,
    contaIds: number[],
    avulsoIds: number[],
    pago: boolean
  ) {
    if (!data) return;
    const competencia = data.competenciaPagar;

    enqueueOptimisticMutation(
      (prev) => applyOptimisticQuitarGrupo(prev, { contaIds, avulsoIds, pago }),
      () =>
        fetch("/api/pagamentos", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "quitar_grupo",
            competencia,
            destinatario,
            pago,
            contaIds,
            avulsoIds,
          }),
        })
    );
  }

  function toggleReembolso(parcelaId: number, recebido: boolean) {
    enqueueOptimisticMutation(
      (prev) => applyOptimisticToggleReembolso(prev, { parcelaId, recebido }),
      () =>
        fetch("/api/reembolsos", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ parcelaId, recebido }),
        })
    );
  }

  function toggleSalarioRecebido() {
    if (!data) return;
    const nextRecebido = !data.rendaDetalhes.salarioRecebido;
    const competencia = data.competenciaPagar;

    enqueueOptimisticMutation(
      (prev) => applyOptimisticToggleSalario(prev, nextRecebido),
      () =>
        fetch("/api/dashboard", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            salarioRecebidoCompetencia: {
              competencia,
              recebido: nextRecebido,
            },
          }),
        })
    );
  }

  const filteredGroups = useMemo(() => {
    if (!data) return [];
    return data.gruposPagamento.filter((grp) => {
      if (filterStatus === "PENDENTES" && grp.quitado) return false;
      if (filterStatus === "PAGOS" && !grp.quitado) return false;
      return true;
    });
  }, [data, filterStatus]);

  const filteredItems = useMemo(() => {
    if (!data) return [];
    return data.itensAPagar.filter((item) => {
      if (filterStatus === "PENDENTES" && item.pago) return false;
      if (filterStatus === "PAGOS" && !item.pago) return false;
      if (filterDest !== "TODOS" && item.destinatario !== filterDest) return false;
      return true;
    });
  }, [data, filterStatus, filterDest]);

  if (loading || !data) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-16 rounded-2xl fin-card" />
        <div className="grid grid-cols-2 gap-3">
          <div className="h-20 rounded-2xl fin-card" />
          <div className="h-20 rounded-2xl fin-card" />
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          {[1, 2, 3, 4].map((k) => (
            <div key={k} className="h-32 rounded-2xl fin-card" />
          ))}
        </div>
      </div>
    );
  }

  const anaItau = data.gruposPagamento.find((g) => g.key === "ANA_JESSICA_ITAU");
  const anaC6 = data.gruposPagamento.find((g) => g.key === "ANA_JESSICA_C6");
  const anaAllContaIds = [...(anaItau?.contaIds ?? []), ...(anaC6?.contaIds ?? [])];
  const anaAllAvulsoIds = [...(anaItau?.avulsoIds ?? []), ...(anaC6?.avulsoIds ?? [])];
  const anaTotalSaldoDevedor = (anaItau?.saldoDevedor ?? 0) + (anaC6?.saldoDevedor ?? 0);
  const anaTotalQuitado = anaTotalSaldoDevedor <= 0.01;

  const thermoPct = Math.min(100, Math.max(0, data.faturaAberta.percentualTetoAvulsos));
  const thermoDanger = data.faturaAberta.percentualTetoAvulsos >= 90;
  const thermoWarn = data.faturaAberta.percentualTetoAvulsos >= 70 && !thermoDanger;

  const groupMetaMap: Record<string, { title: string; subtitle: string }> = {
    ANA_JESSICA_ITAU: {
      title: "Ana Jéssica · Itaú",
      subtitle: "Cartões 5222, 8605 e 2877",
    },
    ANA_JESSICA_C6: {
      title: "Ana Jéssica · C6",
      subtitle: "Celular C6",
    },
    JONATHAS_BOLETOS: {
      title: "Boletos próprios",
      subtitle: "Internet, Vivo, Ipanema e Nubank",
    },
    JONATHAS_REVOLUT: {
      title: "Cartão Revolut",
      subtitle: "Limite construído R$ 300",
    },
    OUTROS: {
      title: "Outros",
      subtitle: "Presente e outros gastos",
    },
  };

  return (
    <div className="space-y-4">
      {/* Page Header — padrão Figma */}
      <div>
        <p className="text-[11px] font-bold tracking-[0.09em] uppercase text-emerald-600 dark:text-emerald-400">
          FINANÇAS PESSOAIS / 01
        </p>
        <h1 className="text-[28px] sm:text-[32px] font-bold tracking-tight leading-tight mt-0.5">
          Visão geral
        </h1>
        <p className="text-sm text-[var(--text-secondary)] mt-0.5">
          Acompanhe seu caixa e faça a gestão dos dois ciclos.
        </p>
      </div>

      {/* Feedback discreto em caso de rollback */}
      {errorToast && (
        <div className="rounded-xl fin-tint-rose px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2 font-medium">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{errorToast}</span>
          </span>
          <button
            type="button"
            onClick={() => setErrorToast(null)}
            aria-label="Dispensar aviso"
            className="p-1 rounded-lg hover:bg-black/10 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Linha 1: Dois Relógios */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
        <div className="fin-card px-2.5 sm:px-4 py-3 sm:py-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <div className="h-8 w-8 sm:h-10 sm:w-10 rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Clock className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[9.5px] sm:text-[10px] font-bold tracking-[0.03em] sm:tracking-[0.06em] uppercase text-amber-700 dark:text-amber-400 whitespace-nowrap">
                DIA 06 · A PAGAR
              </p>
              <p className="text-lg sm:text-xl font-bold leading-tight mt-0.5">
                {data.competenciaPagarLabel}
              </p>
            </div>
          </div>
          <span className="hidden sm:inline text-xs font-semibold text-amber-700 dark:text-amber-400 shrink-0">
            {data.saldoDevedorMes <= 0.01 ? "Quitado" : "Em pagamento"}
          </span>
        </div>

        <div className="fin-card px-2.5 sm:px-4 py-3 sm:py-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <div className="h-8 w-8 sm:h-10 sm:w-10 rounded-xl bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Clock className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[9.5px] sm:text-[10px] font-bold tracking-[0.03em] sm:tracking-[0.06em] uppercase text-indigo-700 dark:text-indigo-400 whitespace-nowrap">
                DIA 22 · FATURA
              </p>
              <p className="text-lg sm:text-xl font-bold leading-tight mt-0.5">
                {data.faturaAberta.label}
              </p>
            </div>
          </div>
          <span className="hidden sm:inline text-xs font-semibold text-indigo-700 dark:text-indigo-400 shrink-0">
            Ciclo em andamento
          </span>
        </div>
      </div>

      {/* Linha 2: 4 KPI Cards (2×2 no mobile, 4 cols no desktop) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-3.5">
        {/* KPI 1: Caixa Mercado Pago (Emerald Hero) */}
        <div className="rounded-2xl fin-hero-emerald p-4 flex flex-col justify-between min-h-[132px]">
          <div>
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Caixa Mercado Pago
            </p>
            <p
              className={`text-[22px] sm:text-[26px] font-bold tracking-tight mt-1 tabular-nums leading-tight ${
                data.caixaMpHoje >= 0
                  ? "text-emerald-700 dark:text-emerald-400"
                  : "text-rose-600 dark:text-rose-400"
              }`}
            >
              {formatBRL(data.caixaMpHoje)}
            </p>
            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 sm:hidden">
              Disponível hoje
            </p>
          </div>

          <button
            type="button"
            onClick={toggleSalarioRecebido}
            className="mt-3 inline-flex items-center gap-2 text-xs font-medium text-[var(--text-primary)] cursor-pointer w-fit"
          >
            <span
              className={`relative inline-flex h-5 w-9 items-center rounded-full transition ${
                data.rendaDetalhes.salarioRecebido
                  ? "bg-emerald-500"
                  : "bg-slate-300 dark:bg-slate-700"
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition ${
                  data.rendaDetalhes.salarioRecebido ? "translate-x-4.5" : "translate-x-1"
                }`}
              />
            </span>
            <span>+ Salário caiu</span>
          </button>
        </div>

        {/* KPI 2: Falta pagar */}
        <div className="fin-card p-4 flex flex-col justify-between min-h-[132px]">
          <div>
            <p className="text-xs font-medium text-[var(--text-secondary)]">Falta pagar</p>
            <p className="text-[22px] sm:text-[26px] font-bold tracking-tight mt-1 tabular-nums leading-tight text-rose-700 dark:text-rose-400">
              {formatBRL(data.saldoDevedorMes)}
            </p>
          </div>
          <div className="mt-2.5 space-y-0.5">
            <p className="text-[11px] text-[var(--text-secondary)] tabular-nums">
              {formatPct(data.percentualQuitadoMes)} quitado de{" "}
              {formatBRL(data.totalDespesasMes)}
            </p>
            <p className="text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--text-muted)]">
              {data.competenciaPagarLabel}
            </p>
          </div>
        </div>

        {/* KPI 3: Sobra livre */}
        <div className="fin-card p-4 flex flex-col justify-between min-h-[132px]">
          <div>
            <p className="text-xs font-medium text-[var(--text-secondary)]">Sobra livre</p>
            <p
              className={`text-[22px] sm:text-[26px] font-bold tracking-tight mt-1 tabular-nums leading-tight ${
                data.sobraMes >= 0
                  ? "text-sky-700 dark:text-sky-400"
                  : "text-rose-600 dark:text-rose-400"
              }`}
            >
              {data.sobraMes >= 0 ? "+" : ""}
              {formatBRL(data.sobraMes)}
            </p>
          </div>
          <div className="mt-2.5 space-y-0.5">
            <p className="text-[11px] text-[var(--text-secondary)] tabular-nums">
              {formatPct(data.comprometimentoPct)} de {formatBRL(data.disponivelMes)}{" "}
              <span className="hidden sm:inline">comprometido</span>
            </p>
            <p className="text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--text-muted)]">
              {data.competenciaPagarLabel}
            </p>
          </div>
        </div>

        {/* KPI 4: Limite Revolut */}
        <div className="fin-card p-4 flex flex-col justify-between min-h-[132px]">
          <div>
            <p className="text-xs font-medium text-[var(--text-secondary)]">Limite Revolut</p>
            <p className="text-[22px] sm:text-[26px] font-bold tracking-tight mt-1 tabular-nums leading-tight">
              R$ {Math.round(data.revolutLimite.disponivel)} /{" "}
              {Math.round(data.revolutLimite.limiteConstruido)}
            </p>
          </div>
          <div className="mt-2.5 space-y-0.5">
            <p className="text-[11px] text-[var(--text-secondary)] tabular-nums">
              {data.revolutLimite.liberadoTotal
                ? "100% liberado"
                : `${formatBRL(data.revolutLimite.emAberto)} em aberto`}
            </p>
            <p
              className={`text-[10px] font-bold uppercase tracking-[0.06em] ${
                data.revolutLimite.liberadoTotal
                  ? "text-emerald-700 dark:text-emerald-400"
                  : "text-amber-600 dark:text-amber-400"
              }`}
            >
              CRÉDITO CONSTRUÍDO
            </p>
          </div>
        </div>
      </div>

      {/* Linha 3: Termômetro de Avulsos (Fatura Aberta) */}
      <section className="fin-card p-4 sm:p-5 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold tracking-[0.08em] uppercase text-indigo-700 dark:text-indigo-400">
              FATURA ABERTA / {data.faturaAberta.label.toUpperCase()}
            </p>
            <h2 className="text-base sm:text-lg font-bold mt-0.5">Termômetro de avulsos</h2>
            <div className="flex items-baseline gap-1.5 mt-1 tabular-nums">
              <span className="text-2xl sm:text-[28px] font-bold tracking-tight">
                {formatBRL(data.faturaAberta.avulsosTotal)}
              </span>
              <span className="text-sm text-[var(--text-secondary)]">
                / {formatBRL(data.faturaAberta.tetoAvulsos)}
              </span>
            </div>
          </div>

          <div className="text-right space-y-2 shrink-0">
            <span
              className={`inline-block px-2.5 py-1 rounded-lg text-[11px] font-bold tabular-nums ${
                thermoDanger
                  ? "fin-tint-rose text-rose-700 dark:text-rose-300"
                  : thermoWarn
                    ? "fin-tint-amber text-amber-700 dark:text-amber-300"
                    : "fin-hero-emerald text-emerald-700 dark:text-emerald-300"
              }`}
            >
              {formatPct(data.faturaAberta.percentualTetoAvulsos)} do teto
            </span>
            <p className="text-sm font-bold text-amber-700 dark:text-amber-400 tabular-nums">
              {formatBRL(data.faturaAberta.orcamentoDiarioRestante)}/dia
            </p>
          </div>
        </div>

        {/* Barra de progresso gradiente fiel ao Figma */}
        <div className="h-2.5 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              thermoDanger
                ? "bg-gradient-to-r from-amber-400 via-orange-500 to-rose-500"
                : thermoWarn
                  ? "bg-gradient-to-r from-emerald-400 to-amber-400"
                  : "bg-emerald-500"
            }`}
            style={{ width: `${thermoPct}%` }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)] tabular-nums">
          <span>
            {data.faturaAberta.contasAtivasCount} contas ·{" "}
            {formatBRL(data.faturaAberta.contasAtivasTotal)} +{" "}
            {data.faturaAberta.avulsosCount} avulsos
          </span>
          <button
            type="button"
            onClick={() => setShowOpenInvoiceItems((v) => !v)}
            className="inline-flex items-center gap-1 font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
          >
            {showOpenInvoiceItems ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" /> Ocultar avulsos
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" /> Ver {data.faturaAberta.avulsosCount} avulsos
              </>
            )}
          </button>
        </div>

        {/* Faixa de atenção */}
        <div
          className={`rounded-xl px-3.5 py-2.5 text-xs font-medium tabular-nums ${
            thermoDanger
              ? "fin-tint-rose text-rose-700 dark:text-rose-300"
              : "fin-subtle text-[var(--text-secondary)]"
          }`}
        >
          {data.faturaAberta.restanteTetoAvulsos >= 0
            ? `Atenção: restam ${formatBRL(data.faturaAberta.restanteTetoAvulsos)} até ${formatDateBR(data.faturaAberta.cicloFim)}.`
            : `Atenção: teto excedido em ${formatBRL(Math.abs(data.faturaAberta.restanteTetoAvulsos))} até ${formatDateBR(data.faturaAberta.cicloFim)}.`}
        </div>

        {showOpenInvoiceItems && (
          <div className="pt-2 border-t border-[var(--border-subtle)] grid grid-cols-1 sm:grid-cols-2 gap-2">
            {data.faturaAberta.avulsos.map((av) => (
              <div
                key={av.id}
                className="flex items-center justify-between rounded-xl fin-subtle px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0 pr-2">
                  <p className="font-semibold truncate">{av.descricao}</p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {formatDateBR(av.dataCompra)} · {av.categoria}
                  </p>
                </div>
                <span className="font-bold tabular-nums shrink-0">{formatBRL(av.valor)}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Linha 4: Pagamentos por destino (2 cols) + Reembolso Kaylane (1 col) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        {/* Pagamentos por destino */}
        <section className="lg:col-span-2 fin-card p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-[10px] font-bold tracking-[0.08em] uppercase text-amber-700 dark:text-amber-400">
                CONTAS A PAGAR / {data.competenciaPagarLabel.toUpperCase()}
              </p>
              <h2 className="text-base sm:text-lg font-bold mt-0.5">Pagamentos por destino</h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1">
                {(["TODOS", "PENDENTES", "PAGOS"] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setFilterStatus(st)}
                    className={`px-3 h-9 rounded-xl text-xs font-semibold transition cursor-pointer ${
                      filterStatus === st
                        ? "fin-tint-indigo text-indigo-700 dark:text-indigo-200"
                        : "fin-subtle text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {st === "TODOS" ? "Todos" : st === "PENDENTES" ? "Pendentes" : "Pagos"}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() =>
                  quitarGrupo(
                    "ANA_ALL",
                    "ANA_JESSICA",
                    anaAllContaIds,
                    anaAllAvulsoIds,
                    !anaTotalQuitado
                  )
                }
                className={`h-10 px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition ${
                  anaTotalQuitado
                    ? "fin-hero-emerald text-emerald-700 dark:text-emerald-300"
                    : "fin-btn-mint"
                }`}
              >
                <span>
                  {anaTotalQuitado
                    ? "Repasse Ana Jéssica quitado ✓"
                    : `Quitar Repasse Ana Jéssica (${formatBRL(anaTotalSaldoDevedor)})`}
                </span>
              </button>
            </div>
          </div>

          {/* Linhas de grupos clicáveis com checkbox quadrado estilo Figma */}
          <div className="space-y-2">
            {filteredGroups.map((grp) => {
              const meta = groupMetaMap[grp.key] ?? {
                title: grp.label,
                subtitle: grp.quandoPagar,
              };
              return (
                <button
                  key={grp.key}
                  type="button"
                  disabled={grp.itensCount === 0}
                  onClick={() =>
                    quitarGrupo(
                      grp.key,
                      grp.destinatario,
                      grp.contaIds,
                      grp.avulsoIds,
                      !grp.quitado
                    )
                  }
                  className="w-full text-left flex items-center justify-between gap-3 rounded-xl fin-subtle hover:border-[var(--border-strong)] px-3.5 py-3 transition cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`h-5 w-5 rounded-md flex items-center justify-center shrink-0 border transition ${
                        grp.quitado
                          ? "bg-emerald-500/18 border-emerald-500 text-emerald-600 dark:text-emerald-400"
                          : "border-slate-400/60 dark:border-slate-500"
                      }`}
                    >
                      {grp.quitado && <Check className="h-3.5 w-3.5 stroke-[2.8]" />}
                    </span>
                    <div className="min-w-0">
                      <p
                        className={`text-sm font-semibold truncate ${
                          grp.quitado ? "line-through text-[var(--text-secondary)]" : ""
                        }`}
                      >
                        {meta.title}
                      </p>
                      <p
                        className={`text-xs truncate ${
                          grp.quitado
                            ? "text-emerald-600 dark:text-emerald-400 font-medium"
                            : "text-[var(--text-secondary)]"
                        }`}
                      >
                        {grp.quitado
                          ? "Quitado"
                          : `${meta.subtitle} · ${grp.itensCount} itens`}
                      </p>
                    </div>
                  </div>
                  <span className="text-sm font-bold tabular-nums shrink-0">
                    {formatBRL(grp.total)}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Toggle para baixar itens individuais */}
          <div className="pt-2 border-t border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => setShowDetailedItems((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              {showDetailedItems ? (
                <>
                  <ChevronUp className="h-4 w-4" /> Ocultar detalhamento individual (
                  {data.itensAPagar.length} itens)
                </>
              ) : (
                <>
                  <ChevronDown className="h-4 w-4" /> Baixar item individual (
                  {data.itensAPagar.length} lançamentos de {data.competenciaPagarLabel})
                </>
              )}
            </button>

            {showDetailedItems && (
              <div className="mt-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-[var(--text-secondary)]">
                    Exibindo {filteredItems.length} itens
                  </span>
                  <select
                    value={filterDest}
                    onChange={(e) => setFilterDest(e.target.value)}
                    className="h-9 rounded-lg fin-subtle px-2.5 text-xs"
                  >
                    <option value="TODOS">Todos os destinos</option>
                    <option value="ANA_JESSICA">Ana Jéssica</option>
                    <option value="JONATHAS">Jonathas (Próprios)</option>
                    <option value="OUTRO_CONFERIR">Outros</option>
                  </select>
                </div>

                <div className="max-h-[420px] overflow-y-auto space-y-1.5 pr-1">
                  {filteredItems.map((item) => {
                    const key = `${item.kind}-${item.id}`;
                    return (
                      <div
                        key={key}
                        onClick={() => toggleItem(item)}
                        className={`flex items-center justify-between gap-3 rounded-xl fin-subtle px-3 py-2.5 transition cursor-pointer ${
                          item.pago ? "opacity-65" : ""
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`h-5 w-5 rounded-md flex items-center justify-center shrink-0 border ${
                              item.pago
                                ? "bg-emerald-500/18 border-emerald-500 text-emerald-600 dark:text-emerald-400"
                                : "border-slate-400/60 dark:border-slate-500"
                            }`}
                          >
                            {item.pago && <Check className="h-3.5 w-3.5 stroke-[2.8]" />}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p
                                className={`text-xs sm:text-sm font-medium truncate ${
                                  item.pago ? "line-through text-[var(--text-secondary)]" : ""
                                }`}
                              >
                                {item.descricao}
                              </p>
                              {item.parcelaLabel && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded fin-tint-indigo text-indigo-700 dark:text-indigo-300 shrink-0 tabular-nums">
                                  {item.parcelaLabel}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[var(--text-secondary)] truncate">
                              {item.meioLabel}
                              {item.dataCompra ? ` · ${formatDateBR(item.dataCompra)}` : ""}
                            </p>
                          </div>
                        </div>

                        <span
                          className={`text-xs sm:text-sm font-bold tabular-nums shrink-0 ${
                            item.valor < 0 ? "text-emerald-600 dark:text-emerald-400" : ""
                          }`}
                        >
                          {formatBRL(item.valor)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* A Receber — Reembolso Kaylane */}
        <section className="fin-card p-4 sm:p-5 space-y-3.5">
          <div>
            <p className="text-[10px] font-bold tracking-[0.08em] uppercase text-sky-700 dark:text-sky-400">
              A RECEBER
            </p>
            {data.reembolsos.map((reemb) => (
              <div key={reemb.id} className="mt-1 space-y-3.5">
                <div>
                  <h2 className="text-base sm:text-lg font-bold">Reembolso {reemb.pessoa}</h2>
                  <p className="text-xs text-[var(--text-secondary)] tabular-nums mt-0.5">
                    {reemb.referenciaConta.split(" ")[0]} · {reemb.totalParcelas}×{" "}
                    {formatBRL(reemb.valorParcela)}
                  </p>
                </div>

                <div className="space-y-2">
                  {reemb.parcelas.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-2 py-1.5 border-b last:border-b-0 border-[var(--border-subtle)]"
                    >
                      <div className="tabular-nums">
                        <p className="text-xs font-semibold">
                          {p.numeroParcela}/{reemb.totalParcelas} ·{" "}
                          {formatCompetenciaLabel(p.competencia)}
                        </p>
                        <p className="text-xs text-[var(--text-secondary)]">
                          {formatBRL(p.valor)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleReembolso(p.id, !p.recebido)}
                        className={`h-9 px-3 rounded-xl text-xs font-semibold transition cursor-pointer shrink-0 ${
                          p.recebido
                            ? "fin-hero-emerald text-emerald-700 dark:text-emerald-300"
                            : "fin-subtle hover:border-[var(--border-strong)] text-[var(--text-primary)]"
                        }`}
                      >
                        {p.recebido ? "Recebido ✓" : "Recebi reembolso"}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
