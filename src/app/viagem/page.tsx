"use client";

import { useEffect, useState, useCallback } from "react";
import { RefreshCw } from "lucide-react";
import type { EuropeTripSummary } from "@/lib/domain/europe-trip";
import {
  formatBRL,
  formatEUR,
  formatCompetenciaLabel,
  formatPct,
  formatRateBR,
} from "@/lib/domain/money";

export default function ViagemPage() {
  const [data, setData] = useState<EuropeTripSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [updatingEur, setUpdatingEur] = useState(false);
  const [manualEur, setManualEur] = useState("");
  const [spreadPct, setSpreadPct] = useState("2,6%");
  const [eurMsg, setEurMsg] = useState<string | null>(null);

  const loadTrip = useCallback(async () => {
    const resp = await fetch("/api/viagem", { cache: "no-store" });
    const json = await resp.json();
    if (json.viagem) {
      setData(json.viagem);
      setManualEur(formatRateBR(json.viagem.cotacaoComercialEur, 4));
      setSpreadPct(`${formatRateBR(json.viagem.spreadIofPct * 100, 1)}%`);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadTrip();
    const handler = () => loadTrip();
    window.addEventListener("finops:refresh", handler);
    return () => window.removeEventListener("finops:refresh", handler);
  }, [loadTrip]);

  async function patchConfig(patch: Record<string, unknown>) {
    const resp = await fetch("/api/viagem", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ config: patch }),
    });
    const json = await resp.json();
    if (json.viagem) setData(json.viagem);
  }

  async function patchItemPaid(id: number, pagoBrl: number, orcadoBrl: number) {
    const status =
      pagoBrl >= orcadoBrl - 0.01 ? "PAGO" : pagoBrl > 0 ? "PARCIAL" : "PENDENTE";
    const resp = await fetch("/api/viagem", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ item: { id, pagoBrl, status } }),
    });
    const json = await resp.json();
    if (json.viagem) setData(json.viagem);
  }

  async function handleUpdateEur(useManual: boolean) {
    setUpdatingEur(true);
    setEurMsg(null);
    try {
      const cleanSpread = Number(spreadPct.replace("%", "").replace(",", ".").trim());
      const payload: Record<string, unknown> = {
        job: "COTACAO_EUR",
        spreadIofPct: Number.isFinite(cleanSpread) ? Math.max(0, cleanSpread / 100) : 0.026,
      };
      if (useManual && manualEur.trim()) {
        const cleanEur = Number(manualEur.replace(",", ".").trim());
        if (Number.isFinite(cleanEur) && cleanEur > 0) {
          payload.manualComercial = cleanEur;
        }
      }
      const resp = await fetch("/api/automations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await resp.json();
      if (json.result?.mensagem) setEurMsg(json.result.mensagem);
      await loadTrip();
    } finally {
      setUpdatingEur(false);
    }
  }

  if (loading || !data) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-44 rounded-2xl fin-card" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="h-48 rounded-2xl fin-card" />
          <div className="h-48 rounded-2xl fin-card" />
        </div>
      </div>
    );
  }

  const isViableJul =
    data.veredito.codigo === "VIAVEL" || data.veredito.codigo === "VIAVEL_COM_MILHAS";

  const shortVerdictTitle = isViableJul
    ? "Viável em Jul/27"
    : data.veredito.codigo === "INSUFICIENTE_VER_DEZ27"
      ? "Viável em Dez/27"
      : "Replanejar orçamento";

  const shortVerdictDesc = isViableJul
    ? `O caixa projetado em Jun/27 cobre 100% da meta e deixa folga de ${formatBRL(data.diferencaEmbarqueBrl)}.`
    : data.veredito.codigo === "INSUFICIENTE_VER_DEZ27"
      ? `Para embarcar em Jul/27 faltam ${formatBRL(Math.abs(data.diferencaEmbarqueBrl))}. A projeção de Dez/27 cobre a viagem e deixa ${formatBRL(data.diferencaDez27Brl)}.`
      : `Mesmo em Dez/27 faltam ${formatBRL(Math.abs(data.diferencaDez27Brl))}. Use os 100k pontos Itaú ou ajuste o teto de avulsos.`;

  const statusLabel = (s: string) =>
    s === "PAGO" ? "Pago" : s === "PARCIAL" ? "Parcial" : "Pendente";

  return (
    <div className="space-y-4">
      {/* Header padrão Figma */}
      <div>
        <p className="text-[11px] font-bold tracking-[0.09em] uppercase text-emerald-600 dark:text-emerald-400">
          FINANÇAS PESSOAIS / 04
        </p>
        <h1 className="text-[28px] sm:text-[32px] font-bold tracking-tight leading-tight mt-0.5">
          Europa 2027
        </h1>
        <p className="text-sm text-[var(--text-secondary)] mt-0.5">
          Planejamento financeiro para 15 dias na França, Bélgica, Itália e Espanha.
        </p>
      </div>

      {/* Hero Verdict Banner (Amber / Emerald / Rose) + Toggle Solo/Dupla */}
      <section
        className={`rounded-2xl p-4 sm:p-5 space-y-4 ${
          isViableJul
            ? "fin-hero-emerald"
            : data.veredito.codigo === "INSUFICIENTE_VER_DEZ27"
              ? "fin-tint-amber"
              : "fin-tint-rose"
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold tracking-[0.08em] uppercase text-amber-700 dark:text-amber-400">
              VIAGEM / 15 DIAS
            </p>
            <h2 className="text-2xl sm:text-[28px] font-bold tracking-tight mt-0.5">
              {shortVerdictTitle}
            </h2>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-1">
              {shortVerdictDesc}
            </p>
          </div>

          <div className="inline-flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => patchConfig({ modoViagem: "SOLO" })}
              className={`h-10 px-4 rounded-xl text-xs font-semibold transition cursor-pointer ${
                data.modoViagem === "SOLO"
                  ? "fin-btn-mint"
                  : "fin-subtle text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              Solo
            </button>
            <button
              type="button"
              onClick={() => patchConfig({ modoViagem: "DUPLA" })}
              className={`h-10 px-4 rounded-xl text-xs font-semibold transition cursor-pointer ${
                data.modoViagem === "DUPLA"
                  ? "fin-btn-mint"
                  : "fin-subtle text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              Dupla
            </button>
          </div>
        </div>

        {/* 3 Mini KPIs inset */}
        <div className="grid grid-cols-3 gap-2.5 tabular-nums">
          <div className="rounded-xl bg-[var(--bg-card)]/90 border border-[var(--border-subtle)] px-3.5 py-3">
            <p className="text-[11px] text-[var(--text-secondary)]">Meta líquida</p>
            <p className="text-sm sm:text-lg font-bold mt-0.5">
              {formatBRL(data.metaLiquidaDinheiroBrl)}
            </p>
          </div>
          <div className="rounded-xl bg-[var(--bg-card)]/90 border border-[var(--border-subtle)] px-3.5 py-3">
            <p className="text-[11px] text-[var(--text-secondary)]">Jun/27</p>
            <p className="text-sm sm:text-lg font-bold mt-0.5 text-sky-600 dark:text-sky-400">
              {formatBRL(data.caixaProjetadoEmbarqueBrl)}
            </p>
          </div>
          <div className="rounded-xl bg-[var(--bg-card)]/90 border border-[var(--border-subtle)] px-3.5 py-3">
            <p className="text-[11px] text-[var(--text-secondary)]">Dez/27</p>
            <p className="text-sm sm:text-lg font-bold mt-0.5 text-emerald-600 dark:text-emerald-400">
              {formatBRL(data.caixaProjetadoDez27Brl)}
            </p>
          </div>
        </div>

        {/* 2 Barras de progresso */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs tabular-nums">
          <div className="space-y-1.5">
            <div className="flex justify-between">
              <span className="text-[var(--text-secondary)]">Caixa em Jun/27</span>
              <strong className="text-sky-600 dark:text-sky-400">
                {formatPct(data.progressoEmbarquePct)}
              </strong>
            </div>
            <div className="h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
              <div
                className="h-full rounded-full bg-sky-500"
                style={{ width: `${Math.min(100, data.progressoEmbarquePct)}%` }}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between">
              <span className="text-[var(--text-secondary)]">Caixa em Dez/27</span>
              <strong className="text-emerald-600 dark:text-emerald-400">
                {formatPct(data.progressoDez27Pct)}
              </strong>
            </div>
            <div className="h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
              <div
                className="h-full rounded-full bg-emerald-500"
                style={{ width: `${Math.min(100, data.progressoDez27Pct)}%` }}
              />
            </div>
          </div>
        </div>
      </section>

      {/* Grid: Câmbio Efetivo + 100.000 pontos Itaú */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Câmbio efetivo */}
        <section className="fin-card p-4 sm:p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[10px] font-bold tracking-[0.08em] uppercase text-sky-700 dark:text-sky-400">
                MOEDA / EUR–BRL
              </p>
              <h2 className="text-base sm:text-lg font-bold mt-0.5">Câmbio efetivo</h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5 tabular-nums">
                {formatEUR(data.totalOrcadoBrutoEur)} no total ·{" "}
                {data.cotacaoFonte === "MANUAL" ? "Cotação manual" : `Fonte ${data.cotacaoFonte}`}
              </p>
            </div>
            <p className="text-2xl sm:text-[28px] font-bold text-emerald-600 dark:text-emerald-400 tabular-nums shrink-0">
              {formatBRL(data.cotacaoEfetivaEur)}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-[var(--text-secondary)] mb-1.5">EUR comercial</label>
              <input
                type="text"
                value={manualEur}
                onChange={(e) => setManualEur(e.target.value)}
                className="w-full h-11 rounded-xl fin-subtle px-3.5 text-sm font-medium tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[var(--text-secondary)] mb-1.5">IOF + spread</label>
              <input
                type="text"
                value={spreadPct}
                onChange={(e) => setSpreadPct(e.target.value)}
                className="w-full h-11 rounded-xl fin-subtle px-3.5 text-sm font-medium tabular-nums"
              />
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={updatingEur}
              onClick={() => handleUpdateEur(false)}
              className="flex-1 h-11 px-4 rounded-xl fin-btn-mint text-xs sm:text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {updatingEur && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
              <span>Atualizar cotação</span>
            </button>
            <button
              type="button"
              disabled={updatingEur}
              onClick={() => handleUpdateEur(true)}
              className="h-11 px-4 rounded-xl fin-subtle hover:border-[var(--border-strong)] text-xs sm:text-sm font-semibold cursor-pointer transition"
            >
              Aplicar manual
            </button>
          </div>

          {eurMsg && (
            <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">{eurMsg}</p>
          )}
        </section>

        {/* Simulador 100.000 pontos Itaú */}
        <section className="fin-card p-4 sm:p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[10px] font-bold tracking-[0.08em] uppercase text-indigo-700 dark:text-indigo-400">
                PASSAGEM AÉREA
              </p>
              <h2 className="text-base sm:text-lg font-bold mt-0.5">
                {data.pontosDisponiveis.toLocaleString("pt-BR")} pontos Itaú
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Compare o abatimento estimado no preço da passagem.
              </p>
            </div>

            <button
              type="button"
              onClick={() => patchConfig({ programaMilhas: "NENHUM" })}
              className={`h-8 px-3 rounded-lg text-[11px] font-semibold cursor-pointer transition shrink-0 ${
                data.programaMilhasSelecionado === "NENHUM"
                  ? "fin-tint-indigo text-indigo-700 dark:text-indigo-200"
                  : "fin-subtle text-[var(--text-secondary)]"
              }`}
            >
              Sem milhas
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[data.simulacaoPontos.latamPass, data.simulacaoPontos.azul].map((sim) => {
              const selected = data.programaMilhasSelecionado === sim.programa;
              const isRec = data.simulacaoPontos.recomendado === sim.programa;
              const shortName = sim.programa === "LATAM_PASS" ? "LATAM Pass" : "Azul Fidelidade";
              const bonusText = `+${Math.round(sim.bonusPct * 100)}%`;
              return (
                <button
                  key={sim.programa}
                  type="button"
                  onClick={() => patchConfig({ programaMilhas: sim.programa })}
                  className={`text-left rounded-xl p-4 transition cursor-pointer fin-tint-indigo ${
                    selected ? "ring-2 ring-emerald-400" : "hover:brightness-110"
                  }`}
                >
                  <p className="text-xs font-bold">{shortName}</p>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 tabular-nums">
                    {bonusText} · {sim.milhasResultantes.toLocaleString("pt-BR")} milhas
                  </p>
                  <p className="text-xl font-bold text-indigo-700 dark:text-indigo-200 mt-2 tabular-nums">
                    −{formatBRL(sim.abatimentoAplicavelPassagemBrl)}
                  </p>
                  <p className="text-[11px] mt-1 font-medium">
                    {isRec ? (
                      <span className="text-emerald-600 dark:text-emerald-400">
                        Melhor abatimento
                      </span>
                    ) : (
                      <span className="text-[var(--text-secondary)] tabular-nums">
                        {formatBRL(sim.valorMilheiroBrl)}/milheiro
                      </span>
                    )}
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* Orçamento Detalhado — 10 itens */}
      <section className="fin-card p-4 sm:p-5 space-y-4">
        <div>
          <p className="text-[10px] font-bold tracking-[0.08em] uppercase text-sky-700 dark:text-sky-400">
            {data.modoViagem === "DUPLA" ? "DUPLA" : "SOLO"} / {data.itens.length} ITENS
          </p>
          <h2 className="text-base sm:text-lg font-bold mt-0.5">Orçamento detalhado</h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5 tabular-nums">
            Total {formatBRL(data.totalOrcadoBrutoBrl)} · Aporte necessário:{" "}
            {formatBRL(data.aporteMensalNecessarioBrl)}/mês até Jun/27
          </p>
        </div>

        {/* Mobile (< 640px): cards compactos */}
        <div className="sm:hidden space-y-2.5">
          {data.itens.map((item) => (
            <div key={item.id} className="rounded-xl fin-subtle p-3.5 space-y-2 text-xs tabular-nums">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-sm">{item.item}</p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {formatCompetenciaLabel(item.mesAlvo)} · {formatEUR(item.orcadoEur)}
                  </p>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-bold shrink-0 ${
                    item.status === "PAGO"
                      ? "fin-hero-emerald text-emerald-700 dark:text-emerald-300"
                      : item.status === "PARCIAL"
                        ? "fin-tint-amber text-amber-700 dark:text-amber-300"
                        : "bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)]"
                  }`}
                >
                  {statusLabel(item.status)}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 items-center pt-1">
                <div>
                  <p className="text-[10px] text-[var(--text-muted)]">Orçado</p>
                  <p className="font-bold">{formatBRL(item.orcadoBrl)}</p>
                </div>
                <div>
                  <p className="text-[10px] text-[var(--text-muted)]">Já pago</p>
                  <input
                    type="number"
                    step="10"
                    min="0"
                    defaultValue={item.pagoBrl}
                    onBlur={(e) =>
                      patchItemPaid(item.id, Number(e.target.value) || 0, item.orcadoBrl)
                    }
                    className="w-full h-8 rounded-lg bg-[var(--bg-card)] border border-[var(--border-strong)] px-2 text-right font-semibold"
                  />
                </div>
                <div className="text-right">
                  <p className="text-[10px] text-[var(--text-muted)]">Saldo</p>
                  <p className="font-bold">{formatBRL(item.saldoBrl)}</p>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop (>= 640px): linhas arredondadas estilo Figma */}
        <div className="hidden sm:block space-y-2 tabular-nums">
          <div className="grid grid-cols-[1fr_72px_104px_88px_104px_104px_82px] gap-3 px-4 text-[11px] font-semibold text-[var(--text-muted)]">
            <span>Item</span>
            <span>Mês-alvo</span>
            <span className="text-right">Orçado (R$)</span>
            <span className="text-right">Orçado (€)</span>
            <span className="text-right">Já pago (R$)</span>
            <span className="text-right">Saldo</span>
            <span className="text-center">Status</span>
          </div>

          {data.itens.map((item) => (
            <div
              key={item.id}
              className="grid grid-cols-[1fr_72px_104px_88px_104px_104px_82px] gap-3 items-center rounded-xl fin-subtle px-4 py-3 text-xs"
            >
              <div className="min-w-0">
                <p className="font-semibold text-sm truncate">{item.item}</p>
                <p className="text-[11px] text-[var(--text-secondary)] truncate">
                  {item.observacao}
                </p>
              </div>
              <span className="text-[var(--text-secondary)]">
                {formatCompetenciaLabel(item.mesAlvo)}
              </span>
              <span className="text-right font-medium">{formatBRL(item.orcadoBrl)}</span>
              <span className="text-right text-[var(--text-secondary)]">
                {formatEUR(item.orcadoEur)}
              </span>
              <input
                type="number"
                step="10"
                min="0"
                defaultValue={item.pagoBrl}
                onBlur={(e) =>
                  patchItemPaid(item.id, Number(e.target.value) || 0, item.orcadoBrl)
                }
                className="h-9 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] px-2.5 text-right font-bold"
              />
              <span className="text-right font-bold">{formatBRL(item.saldoBrl)}</span>
              <div className="text-center">
                <span
                  className={`inline-block px-2.5 py-1 rounded-lg text-[10px] font-bold ${
                    item.status === "PAGO"
                      ? "fin-hero-emerald text-emerald-700 dark:text-emerald-300"
                      : item.status === "PARCIAL"
                        ? "fin-tint-amber text-amber-700 dark:text-amber-300"
                        : "bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)]"
                  }`}
                >
                  {statusLabel(item.status)}
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
