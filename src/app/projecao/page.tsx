"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import { AlertTriangle, Check, RotateCcw, X } from "lucide-react";
import type { DividaMaeSummary, ProjectionResult } from "@/lib/domain/cashflow";
import { applyOptimisticToggleDividaMae } from "@/lib/domain/optimistic";
import { formatBRL, formatCompetenciaLabel, formatPct } from "@/lib/domain/money";

export default function ProjecaoPage() {
  const [teto, setTeto] = useState(600);
  const [useCustomMae, setUseCustomMae] = useState(false);
  const [parcelaMae, setParcelaMae] = useState(300);
  const [rendaExtra, setRendaExtra] = useState(0);
  const [horizonte, setHorizonte] = useState<14 | 25>(14);

  const [projection, setProjection] = useState<ProjectionResult | null>(null);
  const [dividaMae, setDividaMae] = useState<DividaMaeSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorToast, setErrorToast] = useState<string | null>(null);

  const maeInFlightRef = useRef(0);
  const maeQueueRef = useRef<Promise<void>>(Promise.resolve());
  const lastMaeServerRef = useRef<DividaMaeSummary | null>(null);

  const fetchData = useCallback(async () => {
    const params = new URLSearchParams({
      teto: String(teto),
      rendaExtra: String(rendaExtra),
      horizonte: String(horizonte),
    });
    if (useCustomMae) {
      params.set("parcelaMae", String(parcelaMae));
    }
    const resp = await fetch(`/api/projecao?${params.toString()}`, { cache: "no-store" });
    const json = await resp.json();
    if (json.projection) setProjection(json.projection);
    if (json.dividaMae) {
      lastMaeServerRef.current = json.dividaMae;
      if (maeInFlightRef.current === 0) {
        setDividaMae(json.dividaMae);
      }
    }
    setLoading(false);
  }, [teto, useCustomMae, parcelaMae, rendaExtra, horizonte]);

  useEffect(() => {
    fetchData();
    const handler = () => fetchData();
    window.addEventListener("finops:refresh", handler);
    return () => window.removeEventListener("finops:refresh", handler);
  }, [fetchData]);

  function toggleMaeParcela(parcelaId: number, pago: boolean) {
    setErrorToast(null);
    setDividaMae((prev) =>
      prev ? applyOptimisticToggleDividaMae(prev, { parcelaId, pago }) : prev
    );
    maeInFlightRef.current += 1;

    maeQueueRef.current = maeQueueRef.current
      .then(async () => {
        const resp = await fetch("/api/divida-mae", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ parcelaId, pago }),
        });
        const json = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          throw new Error(json.error || "Falha ao atualizar parcela da mãe.");
        }
        if (json.dividaMae) {
          lastMaeServerRef.current = json.dividaMae;
          if (maeInFlightRef.current === 1) {
            setDividaMae(json.dividaMae);
          }
        }
      })
      .catch((err) => {
        if (lastMaeServerRef.current) {
          setDividaMae(lastMaeServerRef.current);
        }
        setErrorToast(
          err instanceof Error
            ? err.message
            : "Não foi possível salvar a parcela. Estado revertido."
        );
      })
      .finally(() => {
        maeInFlightRef.current = Math.max(0, maeInFlightRef.current - 1);
        if (maeInFlightRef.current === 0 && lastMaeServerRef.current) {
          setDividaMae(lastMaeServerRef.current);
        }
      });
  }

  function resetSimulation() {
    setTeto(600);
    setUseCustomMae(false);
    setParcelaMae(300);
    setRendaExtra(0);
    setHorizonte(14);
  }

  if (loading || !projection || !dividaMae) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-36 rounded-2xl fin-card" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((k) => (
            <div key={k} className="h-24 rounded-2xl fin-card" />
          ))}
        </div>
        <div className="h-64 rounded-2xl fin-card" />
      </div>
    );
  }

  const chartData = projection.meses.map((m) => ({
    label: m.label,
    parcelados: m.parcelados,
    caixaAcumulado: m.caixaAcumulado,
    saldoMes: m.saldoMes,
  }));

  return (
    <div className="space-y-4">
      {/* Header padrão Figma */}
      <div>
        <p className="text-[11px] font-bold tracking-[0.09em] uppercase text-emerald-600 dark:text-emerald-400">
          FINANÇAS PESSOAIS / 03
        </p>
        <h1 className="text-[28px] sm:text-[32px] font-bold tracking-tight leading-tight mt-0.5">
          Projeção 2026–2028
        </h1>
        <p className="text-sm text-[var(--text-secondary)] mt-0.5">
          Simule cenários e acompanhe a evolução do caixa.
        </p>
      </div>

      {/* Card Simulador "E se?" */}
      <section className="fin-card p-4 sm:p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold tracking-[0.08em] uppercase text-sky-700 dark:text-sky-400">
              CENÁRIO BASE AUDITADO
            </p>
            <h2 className="text-base sm:text-lg font-bold mt-0.5">Simulador “E se?”</h2>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setHorizonte(14)}
              className={`h-10 px-3.5 rounded-xl text-xs font-semibold cursor-pointer transition ${
                horizonte === 14
                  ? "fin-tint-indigo text-indigo-700 dark:text-indigo-200"
                  : "fin-subtle text-[var(--text-secondary)]"
              }`}
            >
              14 meses
            </button>
            <button
              type="button"
              onClick={() => setHorizonte(25)}
              className={`h-10 px-3.5 rounded-xl text-xs font-semibold cursor-pointer transition ${
                horizonte === 25
                  ? "fin-tint-indigo text-indigo-700 dark:text-indigo-200"
                  : "fin-subtle text-[var(--text-secondary)]"
              }`}
            >
              25 meses
            </button>
            <button
              type="button"
              onClick={resetSimulation}
              aria-label="Resetar simulação"
              className="h-10 w-10 rounded-xl fin-subtle flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer transition"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 3 Sliders com cores semânticas do Figma */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold">Teto de avulsos</span>
              <strong className="text-emerald-600 dark:text-emerald-400 tabular-nums">
                {formatBRL(teto)}
              </strong>
            </div>
            <input
              type="range"
              min={600}
              max={1000}
              step={50}
              value={teto}
              onChange={(e) => setTeto(Number(e.target.value))}
              style={{ ["--slider-color" as string]: "#10b981" }}
              className="w-full fin-slider"
            />
            <div className="flex justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
              <span>R$ 600</span>
              <span>R$ 1.000</span>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold">Parcela da mãe</span>
              <button
                type="button"
                onClick={() => setUseCustomMae((v) => !v)}
                className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer tabular-nums"
              >
                {useCustomMae ? `${formatBRL(parcelaMae)} (voltar real)` : "Cronograma real"}
              </button>
            </div>
            <input
              type="range"
              min={0}
              max={600}
              step={50}
              value={parcelaMae}
              onChange={(e) => {
                setUseCustomMae(true);
                setParcelaMae(Number(e.target.value));
              }}
              style={{ ["--slider-color" as string]: "#818cf8" }}
              className="w-full fin-slider"
            />
            <div className="flex justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
              <span>R$ 0</span>
              <span>R$ 600</span>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold">Renda extra</span>
              <strong className="text-sky-600 dark:text-sky-400 tabular-nums">
                {formatBRL(rendaExtra)}/mês
              </strong>
            </div>
            <input
              type="range"
              min={0}
              max={2000}
              step={100}
              value={rendaExtra}
              onChange={(e) => setRendaExtra(Number(e.target.value))}
              style={{ ["--slider-color" as string]: "#38bdf8" }}
              className="w-full fin-slider"
            />
            <div className="flex justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
              <span>R$ 0</span>
              <span>R$ 2.000</span>
            </div>
          </div>
        </div>
      </section>

      {/* 4 KPIs (2×2 mobile, 4 cols desktop) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-3.5">
        <div className="fin-card p-4">
          <p className="text-xs text-[var(--text-secondary)]">Caixa Jan/27</p>
          <p
            className={`text-xl sm:text-2xl font-bold tabular-nums mt-1 ${
              projection.resumo.caixaJan27 >= 0
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-rose-500"
            }`}
          >
            {projection.resumo.caixaJan27 >= 0 ? "+" : ""}
            {formatBRL(projection.resumo.caixaJan27)}
          </p>
        </div>

        <div className="fin-card p-4">
          <p className="text-xs text-[var(--text-secondary)]">Caixa Jun/27</p>
          <p className="text-xl sm:text-2xl font-bold tabular-nums mt-1 text-sky-600 dark:text-sky-400">
            {formatBRL(projection.resumo.caixaJun27)}
          </p>
        </div>

        <div className="fin-card p-4">
          <p className="text-xs text-[var(--text-secondary)]">Caixa Dez/27</p>
          <p className="text-xl sm:text-2xl font-bold tabular-nums mt-1 text-emerald-600 dark:text-emerald-400">
            {formatBRL(projection.resumo.caixaDez27)}
          </p>
        </div>

        <div className="fin-card p-4">
          <p className="text-xs text-[var(--text-secondary)]">Alívio em Dez/27</p>
          <p className="text-xl sm:text-2xl font-bold tabular-nums mt-1 text-indigo-600 dark:text-indigo-400">
            +{formatBRL(projection.resumo.alivioTotalParcelas2027)}/mês
          </p>
        </div>
      </div>

      {/* 2 Gráficos */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="fin-card p-4 sm:p-5">
          <p className="text-[10px] font-bold tracking-[0.08em] uppercase text-sky-700 dark:text-sky-400">
            EVOLUÇÃO / R$
          </p>
          <h2 className="text-base sm:text-lg font-bold mt-0.5">Caixa acumulado</h2>
          <p className="text-xs text-[var(--text-secondary)] mb-4">
            Pontos auditados · {projection.meses[0]?.label} a{" "}
            {projection.meses[projection.meses.length - 1]?.label}
          </p>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData}>
                <defs>
                  <linearGradient id="figmaCaixaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#34d399" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#34d399" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#64748b" opacity={0.16} vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fontSize: 11, fill: "#94a3b8" }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `${Math.round(v / 1000)} mil`}
                />
                <Tooltip
                  formatter={(value: number) => formatBRL(value)}
                  contentStyle={{
                    borderRadius: "12px",
                    border: "1px solid #263248",
                    backgroundColor: "#101726",
                    color: "#f8fafc",
                    fontSize: "12px",
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="caixaAcumulado"
                  name="Caixa acumulado"
                  stroke="#34d399"
                  strokeWidth={2.5}
                  dot={{ r: 3, fill: "#34d399", strokeWidth: 0 }}
                  fill="url(#figmaCaixaGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="fin-card p-4 sm:p-5">
          <p className="text-[10px] font-bold tracking-[0.08em] uppercase text-sky-700 dark:text-sky-400">
            PARCELAS × SOBRA
          </p>
          <h2 className="text-base sm:text-lg font-bold mt-0.5">Efeito bola de neve</h2>
          <p className="text-xs text-[var(--text-secondary)] mb-4 flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-indigo-400 inline-block" /> Parcelas
              (índigo)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 inline-block" /> Sobra mensal
              (verde)
            </span>
          </p>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#64748b" opacity={0.16} vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fontSize: 11, fill: "#94a3b8" }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `${Math.round(v / 1000)} mil`}
                />
                <Tooltip
                  formatter={(value: number) => formatBRL(value)}
                  contentStyle={{
                    borderRadius: "12px",
                    border: "1px solid #263248",
                    backgroundColor: "#101726",
                    color: "#f8fafc",
                    fontSize: "12px",
                  }}
                />
                <Bar
                  dataKey="parcelados"
                  name="Parcelados"
                  fill="#818cf8"
                  barSize={14}
                  radius={[5, 5, 0, 0]}
                />
                <Line
                  type="monotone"
                  dataKey="saldoMes"
                  name="Sobra mensal"
                  stroke="#34d399"
                  strokeWidth={2.5}
                  dot={{ r: 3, fill: "#34d399", strokeWidth: 0 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Dívida com a mãe (Sem juros) — layout horizontal clean do Figma */}
      <section className="fin-card p-4 sm:p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold tracking-[0.08em] uppercase text-sky-700 dark:text-sky-400">
              SEM JUROS / 0% A.M.
            </p>
            <h2 className="text-base sm:text-lg font-bold mt-0.5">Dívida com a mãe</h2>
            <p className="text-2xl sm:text-[28px] font-bold tracking-tight tabular-nums mt-0.5">
              {formatBRL(dividaMae.saldoDevedorAtual)}
            </p>
            <p className="text-xs text-[var(--text-secondary)] mt-1 tabular-nums">
              De {formatBRL(dividaMae.valorOriginal)} · Abatimentos de{" "}
              {dividaMae.abatimentos.map((a) => formatBRL(a.valor)).join(" + ")}
            </p>
          </div>
          <span className="px-3 py-1 rounded-xl fin-hero-emerald text-emerald-700 dark:text-emerald-300 text-xs font-bold tabular-nums shrink-0">
            {formatPct(dividaMae.percentualQuitado)} quitado
          </span>
        </div>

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

        {/* 11 Checkboxes compactos estilo Figma */}
        <div className="flex flex-wrap gap-2">
          {dividaMae.parcelas.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => toggleMaeParcela(p.id, !p.pago)}
              title={`${formatCompetenciaLabel(p.mesRef)} · ${formatBRL(p.valorPlanejado)} (${p.forma})`}
              className={`h-11 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition cursor-pointer ${
                p.pago
                  ? "fin-hero-emerald text-emerald-700 dark:text-emerald-300"
                  : "fin-subtle hover:border-[var(--border-strong)] text-[var(--text-primary)]"
              }`}
            >
              <span
                className={`h-4 w-4 rounded-sm border flex items-center justify-center ${
                  p.pago
                    ? "bg-emerald-500/20 border-emerald-500 text-emerald-600 dark:text-emerald-400"
                    : "border-slate-400/70"
                }`}
              >
                {p.pago && <Check className="h-3 w-3 stroke-[3]" />}
              </span>
              <span>{formatCompetenciaLabel(p.mesRef)}</span>
            </button>
          ))}
        </div>

        {/* Faixa de marcos de alívio Bola de Neve */}
        {projection.snowballMilestones.length > 0 && (
          <p className="text-xs text-[var(--text-secondary)] tabular-nums">
            {projection.snowballMilestones
              .slice(0, 4)
              .map((m) => `${m.labelAlivio} +${formatBRL(m.alivioMensal)}/mês`)
              .join(" · ")}
          </p>
        )}
      </section>

      {/* Tabela Mensal Detalhada + Comparativo de Tetos */}
      <section className="fin-card p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm sm:text-base font-bold">Detalhamento mensal</h2>
          <div className="flex flex-wrap gap-1.5 text-[11px] tabular-nums">
            {projection.comparativoTetos.map((c) => (
              <span
                key={c.teto}
                className={`px-2.5 py-1 rounded-lg ${
                  c.teto === teto
                    ? "fin-hero-emerald text-emerald-700 dark:text-emerald-300 font-semibold"
                    : "fin-subtle text-[var(--text-secondary)]"
                }`}
              >
                Teto {c.teto}: Dez/27 {formatBRL(c.caixaDez27)}
              </span>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs tabular-nums">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                <th className="py-2.5 px-2 text-left">Mês</th>
                <th className="py-2.5 px-2 text-right">Renda</th>
                <th className="py-2.5 px-2 text-right">Fixos</th>
                <th className="py-2.5 px-2 text-right">Parcelados</th>
                <th className="py-2.5 px-2 text-right">Mãe</th>
                <th className="py-2.5 px-2 text-right">Avulsos</th>
                <th className="py-2.5 px-2 text-right">Saídas</th>
                <th className="py-2.5 px-2 text-right">Saldo</th>
                <th className="py-2.5 px-2 text-right">Acumulado</th>
                <th className="py-2.5 px-2 text-right">% Comp.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {projection.meses.map((m) => (
                <tr key={m.competencia} className="hover:bg-[var(--bg-subtle)]/50">
                  <td className="py-2.5 px-2 font-semibold">{m.label}</td>
                  <td className="py-2.5 px-2 text-right">{formatBRL(m.disponivel)}</td>
                  <td className="py-2.5 px-2 text-right">{formatBRL(m.fixos)}</td>
                  <td className="py-2.5 px-2 text-right text-indigo-600 dark:text-indigo-400 font-medium">
                    {formatBRL(m.parcelados)}
                  </td>
                  <td className="py-2.5 px-2 text-right">{formatBRL(m.reembolsoMae)}</td>
                  <td className="py-2.5 px-2 text-right">
                    {formatBRL(m.avulsos)}
                    <span className="ml-1 text-[9px] text-[var(--text-muted)]">
                      {m.avulsosFonte === "REAL" ? "real" : "teto"}
                    </span>
                  </td>
                  <td className="py-2.5 px-2 text-right font-medium">
                    {formatBRL(m.totalSaidas)}
                  </td>
                  <td
                    className={`py-2.5 px-2 text-right font-semibold ${
                      m.saldoMes >= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-500"
                    }`}
                  >
                    {m.saldoMes >= 0 ? "+" : ""}
                    {formatBRL(m.saldoMes)}
                  </td>
                  <td className="py-2.5 px-2 text-right font-bold">
                    {formatBRL(m.caixaAcumulado)}
                  </td>
                  <td className="py-2.5 px-2 text-right">{formatPct(m.comprometimentoPct)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
