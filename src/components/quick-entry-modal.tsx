"use client";

import { useState, useMemo, useEffect } from "react";
import { X, Calendar, CheckCircle2, AlertTriangle } from "lucide-react";

const CATEGORIAS = [
  "Pix",
  "Alimentação",
  "Mercado",
  "Crédito",
  "Serviços",
  "Estudos",
  "Telefonia",
  "Cabelo",
  "Saúde",
  "Vestuário",
  "Outros",
];

const MEIOS = [
  { code: "ITAU_5222_JONATHAS", label: "Itaú Jonathas · final 5222" },
  { code: "ITAU_8605_ANA_JESSICA", label: "Itaú Ana Jéssica · final 8605" },
  { code: "REVOLUT_JONATHAS", label: "Cartão Revolut Próprio" },
  { code: "BOLETO_PROPRIO", label: "Boleto Próprio" },
  { code: "C6_ANA_JESSICA", label: "C6 Bank · Ana Jéssica" },
  { code: "OUTRO_CONFERIR", label: "Outro / Pix" },
];

const MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

function computeCycleClient(dateIso: string): {
  competencia: string;
  label: string;
  isBoundaryDay: boolean;
} {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) {
    return { competencia: "2027-01-01", label: "Jan/27", isBoundaryDay: false };
  }
  const [y, m, d] = dateIso.split("-").map(Number);
  let targetY = y;
  let targetM = m;
  if (d >= 22) {
    targetM += 1;
    if (targetM > 12) {
      targetM = 1;
      targetY += 1;
    }
  }
  const comp = `${targetY}-${String(targetM).padStart(2, "0")}-01`;
  const label = `${MESES[targetM - 1]}/${String(targetY).slice(-2)}`;
  return { competencia: comp, label, isBoundaryDay: d === 21 };
}

interface QuickEntryModalProps {
  open: boolean;
  onClose: () => void;
}

export function QuickEntryModal({ open, onClose }: QuickEntryModalProps) {
  const todayDefault = useMemo(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
      now.getDate()
    ).padStart(2, "0")}`;
  }, []);

  const [modo, setModo] = useState<"AVULSO" | "PARCELADO">("AVULSO");
  const [descricao, setDescricao] = useState("");
  const [valorStr, setValorStr] = useState("");
  const [parcelas, setParcelas] = useState("2");
  const [dataCompra, setDataCompra] = useState(todayDefault);
  const [categoria, setCategoria] = useState("Pix");
  const [cartaoCode, setCartaoCode] = useState("ITAU_5222_JONATHAS");
  const [posFechamentoDia21, setPosFechamentoDia21] = useState(true);
  const [observacao, setObservacao] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const cycleInfo = useMemo(() => computeCycleClient(dataCompra), [dataCompra]);

  const effectiveCycle = useMemo(() => {
    if (cycleInfo.isBoundaryDay && posFechamentoDia21) {
      const [y, m] = cycleInfo.competencia.split("-").map(Number);
      const ny = m === 12 ? y + 1 : y;
      const nm = m === 12 ? 1 : m + 1;
      return {
        competencia: `${ny}-${String(nm).padStart(2, "0")}-01`,
        label: `${MESES[nm - 1]}/${String(ny).slice(-2)}`,
      };
    }
    return { competencia: cycleInfo.competencia, label: cycleInfo.label };
  }, [cycleInfo, posFechamentoDia21]);

  const valorNum = useMemo(() => {
    const clean = valorStr.replace(/\./g, "").replace(",", ".").trim();
    const n = Number(clean);
    return Number.isFinite(n) ? n : 0;
  }, [valorStr]);

  const parcelaNum = Math.max(2, Math.min(48, Number(parcelas) || 2));
  const valorParcelaPreview = modo === "PARCELADO" && valorNum > 0 ? valorNum / parcelaNum : 0;

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (!descricao.trim()) {
      setError("Informe a descrição da compra.");
      return;
    }
    if (!valorNum || valorNum === 0) {
      setError("Informe um valor válido (use negativo para estorno).");
      return;
    }

    setSubmitting(true);
    try {
      const resp = await fetch("/api/avulsos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          modo,
          dataCompra,
          descricao: descricao.trim(),
          categoria,
          valorTotal: valorNum,
          totalParcelas: modo === "PARCELADO" ? parcelaNum : undefined,
          cartaoCode,
          cicloOverride: effectiveCycle.competencia,
          observacao: observacao.trim(),
        }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        throw new Error(json.error || "Falha ao registrar lançamento");
      }

      setSuccessMsg(
        modo === "PARCELADO"
          ? `Parcelado ${parcelaNum}x lançado a partir de ${effectiveCycle.label}!`
          : `Avulso lançado na fatura ${effectiveCycle.label}!`
      );
      window.dispatchEvent(new CustomEvent("finops:refresh"));
      setTimeout(() => {
        setDescricao("");
        setValorStr("");
        setObservacao("");
        setSuccessMsg(null);
        onClose();
      }, 650);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-[500px] rounded-t-3xl sm:rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden max-h-[92vh] flex flex-col pb-safe">
        {/* Handle bar mobile */}
        <div className="sm:hidden flex justify-center pt-3 pb-1">
          <div className="h-1 w-10 rounded-full bg-slate-400/40" />
        </div>

        {/* Header */}
        <div className="flex items-start justify-between px-5 pt-4 pb-3">
          <div>
            <p className="text-[11px] font-bold tracking-[0.08em] uppercase text-emerald-600 dark:text-emerald-400">
              NOVO LANÇAMENTO
            </p>
            <h2 className="text-2xl font-bold tracking-tight mt-0.5">Registro rápido</h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Classificação automática · ciclo 22 → 21
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal"
            className="h-10 w-10 rounded-xl fin-subtle flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="px-5 pb-5 pt-1 space-y-3.5 overflow-y-auto">
          {/* Toggle Avulso vs Parcelado */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setModo("AVULSO")}
              className={`h-11 rounded-xl text-sm font-semibold transition cursor-pointer ${
                modo === "AVULSO"
                  ? "fin-hero-emerald text-emerald-700 dark:text-emerald-300"
                  : "fin-subtle text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              Avulso
            </button>
            <button
              type="button"
              onClick={() => setModo("PARCELADO")}
              className={`h-11 rounded-xl text-sm font-semibold transition cursor-pointer ${
                modo === "PARCELADO"
                  ? "fin-tint-indigo text-indigo-700 dark:text-indigo-300"
                  : "fin-subtle text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              Parcelado
            </button>
          </div>

          {/* Valor e Data */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {modo === "PARCELADO" ? "Valor total (R$)" : "Valor (R$)"}
              </label>
              <input
                type="text"
                inputMode="decimal"
                placeholder="Ex.: 79,90"
                value={valorStr}
                onChange={(e) => setValorStr(e.target.value)}
                autoFocus
                className="w-full h-11 rounded-xl bg-[var(--bg-subtle)] border border-emerald-500/60 px-3.5 text-sm font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-400/50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Data da compra
              </label>
              <input
                type="date"
                value={dataCompra}
                onChange={(e) => setDataCompra(e.target.value)}
                className="w-full h-11 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-strong)] px-3 text-sm font-medium tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-400/50"
              />
            </div>
          </div>

          {/* Badge de ciclo automático */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl fin-tint-indigo px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-2 text-indigo-700 dark:text-indigo-300 font-semibold">
              <Calendar className="h-4 w-4 shrink-0" />
              <span>Cai na fatura: {effectiveCycle.label}</span>
            </div>
            {cycleInfo.isBoundaryDay && (
              <label className="flex items-center gap-1.5 text-amber-700 dark:text-amber-300 cursor-pointer font-medium">
                <input
                  type="checkbox"
                  checked={posFechamentoDia21}
                  onChange={(e) => setPosFechamentoDia21(e.target.checked)}
                  className="rounded border-amber-400"
                />
                <span>Pós-fechamento (dia 21)</span>
              </label>
            )}
          </div>

          {/* Descrição */}
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Estabelecimento ou descrição
            </label>
            <input
              type="text"
              placeholder="Ex.: farmácia, mercado"
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              className="w-full h-11 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-strong)] px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400/40"
            />
          </div>

          {/* Parcelas se parcelado */}
          {modo === "PARCELADO" && (
            <div className="grid grid-cols-2 gap-3 items-center rounded-xl fin-subtle p-3">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Número de parcelas
                </label>
                <input
                  type="number"
                  min={2}
                  max={48}
                  value={parcelas}
                  onChange={(e) => setParcelas(e.target.value)}
                  className="w-full h-10 rounded-lg bg-[var(--bg-card)] border border-[var(--border-strong)] px-3 text-sm font-semibold tabular-nums"
                />
              </div>
              <div className="text-right">
                <p className="text-xs text-[var(--text-secondary)]">Parcela mensal</p>
                <p className="text-base font-bold text-indigo-600 dark:text-indigo-300 tabular-nums">
                  {parcelaNum}× R$ {valorParcelaPreview.toFixed(2).replace(".", ",")}
                </p>
              </div>
            </div>
          )}

          {/* Meio de Pagamento */}
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Cartão ou meio de pagamento
            </label>
            <select
              value={cartaoCode}
              onChange={(e) => setCartaoCode(e.target.value)}
              className="w-full h-11 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-strong)] px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400/40"
            >
              {MEIOS.map((m) => (
                <option key={m.code} value={m.code}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          {/* Categorias rápidas */}
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Categoria
            </label>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORIAS.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoria(cat)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                    categoria === cat
                      ? "fin-hero-emerald text-emerald-700 dark:text-emerald-300"
                      : "fin-subtle text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {/* Observação opcional */}
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Observação (opcional)
            </label>
            <input
              type="text"
              placeholder="Ex.: compra com reembolso"
              value={observacao}
              onChange={(e) => setObservacao(e.target.value)}
              className="w-full h-11 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-strong)] px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400/40"
            />
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-xl fin-tint-rose px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 font-medium">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div className="flex items-center gap-2 rounded-xl fin-hero-emerald px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-12 rounded-xl fin-btn-mint text-sm disabled:opacity-60 cursor-pointer"
          >
            {submitting
              ? "Salvando..."
              : modo === "PARCELADO"
                ? `Lançar parcelado (${parcelaNum}x)`
                : "Lançar na fatura"}
          </button>
        </form>
      </div>
    </div>
  );
}
