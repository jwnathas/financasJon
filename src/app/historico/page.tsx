"use client";

import { useEffect, useState, useCallback } from "react";
import {
  RefreshCw,
  Calendar,
  CheckCircle2,
  Euro,
} from "lucide-react";
import type {
  AutomacaoExecucaoRow,
  ConfigRow,
  CotacaoRow,
  HistoricoMensalRow,
} from "@/lib/repositories/types";
import {
  formatBRL,
  formatCompetenciaLabel,
  formatDateBR,
  formatPct,
  formatRateBR,
} from "@/lib/domain/money";

export default function HistoricoPage() {
  const [config, setConfig] = useState<ConfigRow | null>(null);
  const [historico, setHistorico] = useState<HistoricoMensalRow[]>([]);
  const [cotacoes, setCotacoes] = useState<CotacaoRow[]>([]);
  const [execucoes, setExecucoes] = useState<AutomacaoExecucaoRow[]>([]);
  const [runningJob, setRunningJob] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [simDate, setSimDate] = useState("");

  const loadAll = useCallback(async () => {
    const resp = await fetch("/api/automations", { cache: "no-store" });
    const json = await resp.json();
    if (json.config) {
      setConfig(json.config);
      setSimDate(json.config.dataBaseSimulacao || "");
    }
    if (json.historicoMensal) setHistorico(json.historicoMensal);
    if (json.cotacoes) setCotacoes(json.cotacoes);
    if (json.execucoes) setExecucoes(json.execucoes);
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function runJob(job: "COTACAO_EUR" | "FECHAMENTO_DIA_22" | "CONSOLIDACAO_DIA_6") {
    setRunningJob(job);
    setFeedback(null);
    try {
      const resp = await fetch("/api/automations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ job }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || "Erro na rotina");
      setConfig(json.config);
      setHistorico(json.historicoMensal);
      setCotacoes(json.cotacoes);
      setExecucoes(json.execucoes);
      setFeedback(`Rotina executada com sucesso.`);
      window.dispatchEvent(new CustomEvent("finops:refresh"));
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Erro ao executar rotina");
    } finally {
      setRunningJob(null);
    }
  }

  async function saveSimulationDate(val: string | null) {
    await fetch("/api/dashboard", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dataBaseSimulacao: val }),
    });
    setSimDate(val || "");
    setFeedback(
      val
        ? `Data-base simulada definida para ${formatDateBR(val)}.`
        : "Data-base restaurada para data real do sistema."
    );
    window.dispatchEvent(new CustomEvent("finops:refresh"));
    await loadAll();
  }

  return (
    <div className="space-y-4">
      {/* Header padrão Figma */}
      <div>
        <p className="text-[11px] font-bold tracking-[0.09em] uppercase text-emerald-600 dark:text-emerald-400">
          FINANÇAS PESSOAIS / 05
        </p>
        <h1 className="text-[28px] sm:text-[32px] font-bold tracking-tight leading-tight mt-0.5">
          Histórico e rotinas
        </h1>
        <p className="text-sm text-[var(--text-secondary)] mt-0.5">
          Acompanhe fechamentos e execute as rotinas dos dois relógios.
        </p>
      </div>

      {feedback && (
        <div className="rounded-xl fin-hero-emerald px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300 font-semibold flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* 3 Cards de Rotinas — estilo Figma */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="fin-card p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
              <Euro className="h-4 w-4" />
              <span className="text-[10px] font-bold tracking-[0.08em] uppercase">
                01 / DIÁRIA
              </span>
            </div>
            <h2 className="text-base font-bold">Cotação EUR/BRL</h2>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Atualiza a cotação do euro com IOF e spread de{" "}
              {formatPct((config?.eurSpreadIofPct ?? 0.026) * 100)}.
            </p>
          </div>
          <div className="space-y-2">
            <p className="text-[11px] font-mono text-[var(--text-muted)]">pnpm auto:eur</p>
            <button
              type="button"
              disabled={runningJob !== null}
              onClick={() => runJob("COTACAO_EUR")}
              className="w-full h-11 rounded-xl fin-btn-mint text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {runningJob === "COTACAO_EUR" && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
              <span>Atualizar cotação</span>
            </button>
          </div>
        </div>

        <div className="fin-card p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400">
              <Calendar className="h-4 w-4" />
              <span className="text-[10px] font-bold tracking-[0.08em] uppercase">
                02 / DIA 22
              </span>
            </div>
            <h2 className="text-base font-bold">Fechamento de ciclo</h2>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Arquiva a competência como Em pagamento e abre o próximo ciclo.
            </p>
          </div>
          <div className="space-y-2">
            <p className="text-[11px] font-mono text-[var(--text-muted)]">pnpm auto:day22</p>
            <button
              type="button"
              disabled={runningJob !== null}
              onClick={() => runJob("FECHAMENTO_DIA_22")}
              className="w-full h-11 rounded-xl fin-tint-indigo text-indigo-700 dark:text-indigo-200 hover:brightness-110 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 transition"
            >
              {runningJob === "FECHAMENTO_DIA_22" && (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              )}
              <span>Executar fechamento</span>
            </button>
          </div>
        </div>

        <div className="fin-card p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
              <CheckCircle2 className="h-4 w-4" />
              <span className="text-[10px] font-bold tracking-[0.08em] uppercase">
                03 / DIA 06
              </span>
            </div>
            <h2 className="text-base font-bold">Consolidação de quitação</h2>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Marca a competência como Quitado se o saldo devedor for de até R$ 0,01.
            </p>
          </div>
          <div className="space-y-2">
            <p className="text-[11px] font-mono text-[var(--text-muted)]">pnpm auto:day6</p>
            <button
              type="button"
              disabled={runningJob !== null}
              onClick={() => runJob("CONSOLIDACAO_DIA_6")}
              className="w-full h-11 rounded-xl fin-tint-amber text-amber-700 dark:text-amber-300 hover:brightness-110 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 transition"
            >
              {runningJob === "CONSOLIDACAO_DIA_6" && (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              )}
              <span>Executar consolidação</span>
            </button>
          </div>
        </div>
      </div>

      {/* Data-base dos dois relógios */}
      <section className="fin-card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold tracking-[0.08em] uppercase text-sky-700 dark:text-sky-400">
            SIMULAÇÃO / {config?.dataBaseSimulacao ? "DATA SIMULADA" : "DATA REAL"}
          </p>
          <h2 className="text-base font-bold mt-0.5">Data-base dos dois relógios</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Simule as viradas do dia 6 e do dia 22 sem alterar a data real.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={simDate}
            onChange={(e) => setSimDate(e.target.value)}
            className="h-11 rounded-xl fin-subtle px-3 text-xs font-medium tabular-nums"
          />
          <button
            type="button"
            onClick={() => saveSimulationDate(simDate || null)}
            className="h-11 px-4 rounded-xl fin-btn-mint text-xs cursor-pointer"
          >
            Aplicar
          </button>
          <button
            type="button"
            onClick={() => saveSimulationDate(null)}
            className="h-11 px-4 rounded-xl fin-subtle hover:border-[var(--border-strong)] text-xs font-semibold cursor-pointer"
          >
            Usar hoje
          </button>
        </div>
      </section>

      {/* Arquivo Mensal — Snapshots */}
      <section className="fin-card p-4 sm:p-5 space-y-3">
        <div>
          <p className="text-[10px] font-bold tracking-[0.08em] uppercase text-indigo-700 dark:text-indigo-400">
            ARQUIVO MENSAL
          </p>
          <h2 className="text-base font-bold mt-0.5">Snapshots de fechamento mensal</h2>
        </div>

        {historico.length === 0 ? (
          <div className="rounded-xl fin-subtle p-4 flex items-start gap-3">
            <Calendar className="h-4 w-4 text-indigo-500 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-semibold">Nenhum fechamento registrado</p>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Execute a rotina do dia 22 para arquivar a primeira competência.
              </p>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs tabular-nums">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                  <th className="py-2.5 px-2 text-left">Competência</th>
                  <th className="py-2.5 px-2 text-right">Disponível</th>
                  <th className="py-2.5 px-2 text-right">Total contas</th>
                  <th className="py-2.5 px-2 text-right">Já pago</th>
                  <th className="py-2.5 px-2 text-right">Falta pagar</th>
                  <th className="py-2.5 px-2 text-right">Repasse Ana</th>
                  <th className="py-2.5 px-2 text-right">Sobra</th>
                  <th className="py-2.5 px-2 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {historico.map((h) => (
                  <tr key={h.id}>
                    <td className="py-2.5 px-2 font-semibold">
                      {formatCompetenciaLabel(h.competencia)}
                    </td>
                    <td className="py-2.5 px-2 text-right">{formatBRL(h.disponivelMes)}</td>
                    <td className="py-2.5 px-2 text-right">{formatBRL(h.totalContasMes)}</td>
                    <td className="py-2.5 px-2 text-right">{formatBRL(h.totalPago)}</td>
                    <td className="py-2.5 px-2 text-right">{formatBRL(h.saldoDevedorRestante)}</td>
                    <td className="py-2.5 px-2 text-right">{formatBRL(h.repasseAnaJessica)}</td>
                    <td className="py-2.5 px-2 text-right font-semibold">
                      {formatBRL(h.sobraMes)}
                    </td>
                    <td className="py-2.5 px-2 text-center">
                      <span
                        className={`px-2.5 py-0.5 rounded-lg text-[10px] font-bold ${
                          h.statusPagamento === "QUITADO"
                            ? "fin-hero-emerald text-emerald-700 dark:text-emerald-300"
                            : "fin-tint-amber text-amber-700 dark:text-amber-300"
                        }`}
                      >
                        {h.statusPagamento === "QUITADO" ? "Quitado" : "Em pagamento"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Bottom 2-col: Histórico EUR/BRL + Registro de automações */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="fin-card p-4 sm:p-5 space-y-2.5">
          <h3 className="text-base font-bold">Histórico EUR/BRL</h3>
          <div className="divide-y divide-[var(--border-subtle)] text-xs tabular-nums">
            {cotacoes.slice(0, 8).map((c) => (
              <div key={c.id} className="py-2.5 space-y-0.5">
                <p className="text-[var(--text-secondary)]">
                  {formatDateBR(c.coletadoEm)} às {c.coletadoEm.slice(11, 16)} ·{" "}
                  {c.fonte === "MANUAL" ? "Manual" : c.fonte}
                </p>
                <p className="font-medium">
                  Comercial {formatRateBR(c.taxaComercial, 4)} · Efetivo{" "}
                  <strong className="text-emerald-600 dark:text-emerald-400">
                    {formatBRL(c.taxaEfetiva)}
                  </strong>
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="fin-card p-4 sm:p-5 space-y-2.5">
          <h3 className="text-base font-bold">Registro de automações</h3>
          {execucoes.length === 0 ? (
            <div className="py-2 text-xs text-[var(--text-secondary)] space-y-0.5">
              <p>Nenhuma rotina executada ainda.</p>
              <p>As próximas execuções aparecerão aqui.</p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)] text-xs">
              {execucoes.slice(0, 8).map((ex) => (
                <div key={ex.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold">{ex.job}</p>
                    <p className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                      {formatDateBR(ex.executadoEm)} às {ex.executadoEm.slice(11, 19)}
                    </p>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-lg fin-hero-emerald text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                    {ex.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
