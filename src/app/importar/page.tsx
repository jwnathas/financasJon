"use client";

import { useState } from "react";
import {
  Upload,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  Loader2,
  Info,
} from "lucide-react";
import { formatBRL, formatCompetenciaBR, formatDateBR } from "@/lib/domain/money";

interface PreviewItem {
  id?: number;
  secao: string;
  cartaoFinal: string | null;
  cartaoCode: string | null;
  dataCompra: string | null;
  descricao: string;
  categoriaFatura: string | null;
  valorBrl: number;
  valorTotalCompra: number | null;
  parcelaAtual: number | null;
  totalParcelas: number | null;
  atribuidoJonathas: boolean;
  valorJonathas: number;
  acaoSugerida:
    | "CRIAR_AVULSO"
    | "CRIAR_PARCELADO"
    | "VINCULAR_EXISTENTE"
    | "IGNORAR_TERCEIRO"
    | "DUPLICATA";
  selecionado: boolean;
  confiancaOcr: number;
}

interface PreviewResponse {
  competenciaAviso?: string | null;
  importacao: {
    id: number;
    tipoOrigem: string;
    nomeArquivo: string;
    competenciaAlvo: string;
    motorExtracao: string;
    totalFaturaDeclarado: number | null;
    totalExtraidoSoma: number;
    divergenciaValidacao: number;
  };
  itens: PreviewItem[];
  anomalias: Array<{
    id: number;
    severidade: "CRITICA" | "ALERTA" | "INFO";
    tipo: string;
    titulo: string;
    detalhes: string;
    valorImpacto: number | null;
  }>;
  validacao: {
    valido_geral: boolean;
    total_fatura_declarado: number | null;
    total_extraido_soma: number;
    divergencia_total: number;
    subtotais_cartoes: Array<{
      cartao_final: string;
      titular: string;
      subtotal_declarado: number | null;
      soma_extraida: number;
      diferenca: number;
      valido: boolean;
      qtd_itens: number;
    }>;
    proximas_faturas: {
      proxima_fatura_declarado: number | null;
      demais_faturas_declarado: number | null;
      total_proximas_declarado: number | null;
      soma_itens_extraidos: number;
      qtd_itens: number;
    };
    avisos: string[];
  };
  pixAnaJessicaCalculado: {
    itauJonathas5222: number;
    itauAnaJessica8605: number;
    itauNildomar2877: number;
    itauInternacionalIof: number;
    subtotalItauJonathas: number;
    c6BankJonathas: number;
    totalPixAnaJessica: number;
  };
}

export default function ImportarPage() {
  const [competenciaAlvo, setCompetenciaAlvo] = useState("2026-12-01");
  const [engine, setEngine] = useState<"auto" | "rapidocr" | "gemini">("auto");
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmMessage, setConfirmMessage] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [editableItems, setEditableItems] = useState<PreviewItem[]>([]);
  const [onlyJonathas, setOnlyJonathas] = useState(true);
  const [copiedPix, setCopiedPix] = useState(false);

  async function runParse(formData: FormData) {
    setParsing(true);
    setError(null);
    setConfirmMessage(null);
    try {
      const resp = await fetch("/api/import/parse", {
        method: "POST",
        body: formData,
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || "Erro ao processar arquivo");
      setPreview(json);
      setEditableItems(json.itens);
      if (json.importacao?.competenciaAlvo) {
        setCompetenciaAlvo(json.importacao.competenciaAlvo);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao processar arquivo");
    } finally {
      setParsing(false);
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    fd.append("competenciaAlvo", competenciaAlvo);
    fd.append("engine", engine);
    runParse(fd);
    e.target.value = "";
  }

  function handleSample(sampleName: string, comp: string) {
    setCompetenciaAlvo(comp);
    const fd = new FormData();
    fd.append("sampleName", sampleName);
    fd.append("competenciaAlvo", comp);
    fd.append("engine", engine);
    runParse(fd);
  }

  function updateItem(idx: number, patch: Partial<PreviewItem>) {
    setEditableItems((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item))
    );
  }

  async function handleConfirm(descartar = false) {
    if (!preview) return;
    setSaving(true);
    setError(null);
    try {
      const resp = await fetch("/api/import/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          importacaoId: preview.importacao.id,
          competenciaAlvo: preview.importacao.competenciaAlvo,
          descartar,
          itens: editableItems.map((i) => ({
            descricao: i.descricao,
            dataCompra: i.dataCompra,
            cartaoCode: i.cartaoCode || "ITAU_5222_JONATHAS",
            categoria: i.categoriaFatura || "Importado",
            valorJonathas: Number(i.valorJonathas),
            totalParcelas: i.totalParcelas,
            parcelaAtual: i.parcelaAtual,
            acaoSugerida: i.acaoSugerida,
            selecionado: i.selecionado,
          })),
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || "Erro ao confirmar importação");

      if (descartar) {
        setPreview(null);
        setEditableItems([]);
        setConfirmMessage("Prévia descartada sem alterações no banco.");
      } else {
        setConfirmMessage(
          `Importação confirmada: ${json.avulsosCriados} avulso(s) e ${json.parceladosCriados} parcelado(s) gravados!`
        );
        setPreview(null);
        setEditableItems([]);
        window.dispatchEvent(new CustomEvent("finops:refresh"));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar");
    } finally {
      setSaving(false);
    }
  }

  function copyPixValue() {
    if (!preview) return;
    navigator.clipboard?.writeText(
      preview.pixAnaJessicaCalculado.totalPixAnaJessica.toFixed(2).replace(".", ",")
    );
    setCopiedPix(true);
    setTimeout(() => setCopiedPix(false), 1800);
  }

  const visibleItems = editableItems
    .map((item, idx) => ({ item, idx }))
    .filter(({ item }) =>
      onlyJonathas ? item.atribuidoJonathas || item.selecionado : item.secao !== "PROXIMAS_FATURAS"
    );

  const selectedCount = editableItems.filter(
    (i) =>
      i.selecionado &&
      (i.acaoSugerida === "CRIAR_AVULSO" || i.acaoSugerida === "CRIAR_PARCELADO")
  ).length;

  return (
    <div className="space-y-4">
      {/* Header padrão Figma */}
      <div>
        <p className="text-[11px] font-bold tracking-[0.09em] uppercase text-emerald-600 dark:text-emerald-400">
          FINANÇAS PESSOAIS / 02
        </p>
        <h1 className="text-[28px] sm:text-[32px] font-bold tracking-tight leading-tight mt-0.5">
          Importador OCR
        </h1>
        <p className="text-sm text-[var(--text-secondary)] mt-0.5">
          Importe, confira e reconcilie os lançamentos antes de salvar.
        </p>
      </div>

      {/* 01 / ORIGEM */}
      <section className="fin-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold tracking-[0.08em] uppercase text-sky-700 dark:text-sky-400">
              01 / ORIGEM
            </p>
            <h2 className="text-base sm:text-lg font-bold mt-0.5">
              Enviar fatura ou comprovante
            </h2>
          </div>

          <div className="hidden lg:flex items-center gap-2">
            <span className="text-xs text-[var(--text-muted)]">Amostras:</span>
            <button
              type="button"
              disabled={parsing}
              onClick={() =>
                handleSample("Caixa de Entrada - Ana Jéssica - Outlook.pdf", "2026-12-01")
              }
              className="h-9 px-3 rounded-xl fin-subtle hover:border-[var(--border-strong)] text-xs font-semibold cursor-pointer disabled:opacity-50 transition"
            >
              Fatura Itaú · Dez/26
            </button>
            <button
              type="button"
              disabled={parsing}
              onClick={() => handleSample("20-24 dezembro.jpeg", "2027-01-01")}
              className="h-9 px-3 rounded-xl fin-subtle hover:border-[var(--border-strong)] text-xs font-semibold cursor-pointer disabled:opacity-50 transition"
            >
              Print · 20 a 24/12
            </button>
            <button
              type="button"
              disabled={parsing}
              onClick={() => handleSample("25-28 dezembro.jpeg", "2027-01-01")}
              className="h-9 px-3 rounded-xl fin-subtle hover:border-[var(--border-strong)] text-xs font-semibold cursor-pointer disabled:opacity-50 transition"
            >
              Print · 25 a 28/12
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_1fr_auto] gap-3 items-end">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Competência alvo
            </label>
            <input
              type="month"
              value={competenciaAlvo.slice(0, 7)}
              onChange={(e) => setCompetenciaAlvo(`${e.target.value}-01`)}
              className="w-full h-11 rounded-xl fin-subtle px-3.5 text-sm font-medium"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Motor de extração
            </label>
            <select
              value={engine}
              onChange={(e) => setEngine(e.target.value as "auto" | "rapidocr" | "gemini")}
              className="w-full h-11 rounded-xl fin-subtle px-3.5 text-sm font-medium"
            >
              <option value="auto">Automático · RapidOCR / Nuvem</option>
              <option value="rapidocr">RapidOCR (PDF 2 colunas)</option>
              <option value="gemini">Gemini Vision (nuvem)</option>
            </select>
          </div>

          <label className="h-11 px-5 rounded-xl fin-btn-mint text-sm inline-flex items-center justify-center gap-2 cursor-pointer shrink-0">
            {parsing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
            <span>{parsing ? "Processando OCR..." : "Enviar PDF ou imagem"}</span>
            <input
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.webp"
              onChange={handleFileChange}
              disabled={parsing}
              className="hidden"
            />
          </label>
        </div>

        {/* Botões de amostra no Mobile (3 colunas como no Figma) */}
        <div className="grid grid-cols-3 gap-2 lg:hidden">
          <button
            type="button"
            disabled={parsing}
            onClick={() =>
              handleSample("Caixa de Entrada - Ana Jéssica - Outlook.pdf", "2026-12-01")
            }
            className="h-11 px-2 rounded-xl fin-subtle text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            Fatura Itaú
          </button>
          <button
            type="button"
            disabled={parsing}
            onClick={() => handleSample("20-24 dezembro.jpeg", "2027-01-01")}
            className="h-11 px-2 rounded-xl fin-subtle text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            Print 20–24
          </button>
          <button
            type="button"
            disabled={parsing}
            onClick={() => handleSample("25-28 dezembro.jpeg", "2027-01-01")}
            className="h-11 px-2 rounded-xl fin-subtle text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            Print 25–28
          </button>
        </div>
      </section>

      {error && (
        <div className="rounded-xl fin-tint-rose p-3.5 text-sm text-rose-700 dark:text-rose-300 flex items-center gap-2 font-medium">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {confirmMessage && (
        <div className="rounded-xl fin-hero-emerald p-3.5 text-sm text-emerald-700 dark:text-emerald-300 flex items-center gap-2 font-semibold">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{confirmMessage}</span>
        </div>
      )}

      {preview && (
        <div className="space-y-4">
          {preview.competenciaAviso && (
            <div className="rounded-xl fin-tint-indigo p-3.5 text-xs sm:text-sm text-indigo-700 dark:text-indigo-200 flex items-center gap-2 font-medium">
              <Info className="h-4 w-4 shrink-0" />
              <span>{preview.competenciaAviso}</span>
            </div>
          )}

          {/* 02 / CONFERÊNCIA + REPASSE CONCILIADO */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
            <div className="lg:col-span-2 fin-card p-4 sm:p-5 flex flex-col justify-between gap-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-[10px] font-bold tracking-[0.08em] uppercase text-sky-700 dark:text-sky-400">
                    02 / CONFERÊNCIA
                  </p>
                  <h2 className="text-base sm:text-lg font-bold mt-0.5">
                    Conferência por cartão
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                    {preview.importacao.nomeArquivo} ·{" "}
                    {formatCompetenciaBR(preview.importacao.competenciaAlvo, "short")} · Motor{" "}
                    {preview.importacao.motorExtracao}
                  </p>
                </div>

                <span
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
                    preview.validacao.valido_geral
                      ? "fin-hero-emerald text-emerald-700 dark:text-emerald-300"
                      : "fin-tint-rose text-rose-700 dark:text-rose-300"
                  }`}
                >
                  {preview.validacao.valido_geral
                    ? "Reconciliação 100% Exata"
                    : `Divergência ${formatBRL(preview.validacao.divergencia_total)}`}
                </span>
              </div>

              {preview.validacao.subtotais_cartoes.length > 0 && (
                <div className="grid grid-cols-2 gap-2.5">
                  {preview.validacao.subtotais_cartoes.map((sub) => (
                    <div
                      key={sub.cartao_final}
                      className="rounded-xl fin-subtle p-3.5 space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-[var(--text-secondary)] font-medium">
                          Final {sub.cartao_final}
                        </span>
                        <span
                          className={`text-xs font-bold ${
                            sub.valido
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {sub.valido ? "✓" : `Δ ${formatBRL(sub.diferenca)}`}
                        </span>
                      </div>
                      <p className="text-base sm:text-lg font-bold tabular-nums">
                        {formatBRL(sub.soma_extraida)}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {preview.validacao.proximas_faturas.qtd_itens > 0 && (
                <p className="text-xs font-medium text-indigo-700 dark:text-indigo-300 tabular-nums">
                  Próximas faturas · {preview.validacao.proximas_faturas.qtd_itens} parcelas ·{" "}
                  {formatBRL(preview.validacao.proximas_faturas.soma_itens_extraidos)}
                </p>
              )}
            </div>

            {/* Card Emerald Hero: Pix exato Ana Jéssica */}
            <div className="rounded-2xl fin-hero-emerald p-5 flex flex-col justify-between gap-4">
              <div>
                <p className="text-[10px] font-bold tracking-[0.08em] uppercase text-emerald-700 dark:text-emerald-400">
                  REPASSE CONCILIADO
                </p>
                <h3 className="text-base font-bold mt-0.5">Pix exato — Ana Jéssica</h3>
                <p className="text-3xl font-bold tracking-tight text-emerald-700 dark:text-emerald-400 mt-1.5 tabular-nums">
                  {formatBRL(preview.pixAnaJessicaCalculado.totalPixAnaJessica)}
                </p>

                <div className="mt-4 space-y-1.5 text-xs tabular-nums">
                  <div className="flex justify-between text-[var(--text-secondary)]">
                    <span>Itaú · cartão 5222</span>
                    <strong className="text-[var(--text-primary)]">
                      {formatBRL(preview.pixAnaJessicaCalculado.itauJonathas5222)}
                    </strong>
                  </div>
                  <div className="flex justify-between text-[var(--text-secondary)]">
                    <span>Rateio · cartão 8605</span>
                    <strong className="text-[var(--text-primary)]">
                      {formatBRL(preview.pixAnaJessicaCalculado.itauAnaJessica8605)}
                    </strong>
                  </div>
                  <div className="flex justify-between text-[var(--text-secondary)]">
                    <span>Vanvan · cartão 2877</span>
                    <strong className="text-[var(--text-primary)]">
                      {formatBRL(preview.pixAnaJessicaCalculado.itauNildomar2877)}
                    </strong>
                  </div>
                  <div className="flex justify-between text-[var(--text-secondary)]">
                    <span>Internacional + IOF</span>
                    <strong className="text-[var(--text-primary)]">
                      {formatBRL(preview.pixAnaJessicaCalculado.itauInternacionalIof)}
                    </strong>
                  </div>
                  <div className="flex justify-between text-[var(--text-secondary)]">
                    <span>C6 · parcela ativa</span>
                    <strong className="text-[var(--text-primary)]">
                      {formatBRL(preview.pixAnaJessicaCalculado.c6BankJonathas)}
                    </strong>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={copyPixValue}
                className="w-full h-11 rounded-xl fin-subtle hover:border-[var(--border-strong)] font-semibold text-xs flex items-center justify-center gap-2 transition cursor-pointer"
              >
                {copiedPix ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
                <span>{copiedPix ? "Valor copiado!" : "Copiar valor do Pix"}</span>
              </button>
            </div>
          </div>

          {/* ATENÇÃO / ANOMALIAS */}
          {preview.anomalias.length > 0 && (
            <section className="fin-card p-4 sm:p-5 space-y-3">
              <p className="text-[10px] font-bold tracking-[0.08em] uppercase text-amber-700 dark:text-amber-400">
                ATENÇÃO / {preview.anomalias.length} OCORRÊNCIA
                {preview.anomalias.length > 1 ? "S" : ""}
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {preview.anomalias.map((an) => (
                  <div
                    key={an.id}
                    className={`rounded-xl p-3.5 text-xs ${
                      an.severidade === "CRITICA"
                        ? "fin-tint-rose"
                        : an.severidade === "ALERTA"
                          ? "fin-tint-amber"
                          : "fin-tint-indigo"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 font-bold">
                      <span className="text-sm">{an.titulo}</span>
                      {an.valorImpacto !== null && (
                        <span
                          className={`tabular-nums shrink-0 ${
                            an.severidade === "CRITICA"
                              ? "text-rose-700 dark:text-rose-300"
                              : "text-amber-700 dark:text-amber-300"
                          }`}
                        >
                          {formatBRL(an.valorImpacto)}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-[var(--text-secondary)]">{an.detalhes}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 03 / REVISÃO — Prévia editável */}
          <section className="fin-card p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold tracking-[0.08em] uppercase text-sky-700 dark:text-sky-400">
                  03 / REVISÃO
                </p>
                <h2 className="text-base sm:text-lg font-bold mt-0.5">Prévia editável</h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Confira os lançamentos antes de salvar ({visibleItems.length} exibidos ·{" "}
                  {selectedCount} serão gravados).
                </p>
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyJonathas}
                  onChange={(e) => setOnlyJonathas(e.target.checked)}
                  className="h-4 w-4 rounded"
                />
                <span>Apenas itens Jonathas</span>
              </label>
            </div>

            {/* Mobile (< 640px): cards empilhados */}
            <div className="sm:hidden space-y-2.5">
              {visibleItems.map(({ item, idx }) => (
                <div
                  key={idx}
                  className={`rounded-xl fin-subtle p-3.5 space-y-2.5 text-xs ${
                    item.selecionado ? "" : "opacity-60"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={item.selecionado}
                        onChange={(e) => updateItem(idx, { selecionado: e.target.checked })}
                        className="h-4 w-4 rounded"
                      />
                      <span className="tabular-nums text-[var(--text-secondary)]">
                        {formatDateBR(item.dataCompra)}
                      </span>
                    </label>
                    <span className="px-2 py-0.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] font-mono text-[11px]">
                      Final {item.cartaoFinal ?? "N/A"}
                    </span>
                  </div>

                  <div>
                    <input
                      type="text"
                      value={item.descricao}
                      onChange={(e) => updateItem(idx, { descricao: e.target.value })}
                      className="w-full h-10 font-semibold text-sm bg-[var(--bg-card)] rounded-lg border border-[var(--border-strong)] px-3"
                    />
                    {item.totalParcelas && (
                      <p className="text-[11px] text-indigo-600 dark:text-indigo-400 font-medium mt-1">
                        Parcela {item.parcelaAtual ?? 1}/{item.totalParcelas}
                        {item.valorTotalCompra
                          ? ` (total ${formatBRL(item.valorTotalCompra)})`
                          : ""}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2 items-center">
                    <select
                      value={item.acaoSugerida}
                      onChange={(e) =>
                        updateItem(idx, {
                          acaoSugerida: e.target.value as PreviewItem["acaoSugerida"],
                        })
                      }
                      className="w-full h-10 rounded-lg bg-[var(--bg-card)] border border-[var(--border-strong)] px-2.5 text-xs"
                    >
                      <option value="CRIAR_AVULSO">Criar avulso</option>
                      <option value="CRIAR_PARCELADO">Criar parcelado</option>
                      <option value="VINCULAR_EXISTENTE">Já cadastrado</option>
                      <option value="DUPLICATA">Ignorar duplicata</option>
                      <option value="IGNORAR_TERCEIRO">Terceiro</option>
                    </select>

                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[11px] text-[var(--text-muted)]">
                        R$
                      </span>
                      <input
                        type="number"
                        step="0.01"
                        value={item.valorJonathas}
                        onChange={(e) =>
                          updateItem(idx, { valorJonathas: Number(e.target.value) })
                        }
                        className="w-full h-10 text-right font-bold tabular-nums rounded-lg bg-[var(--bg-card)] border border-[var(--border-strong)] pl-8 pr-3"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop (>= 640px): linhas limpas no estilo Figma */}
            <div className="hidden sm:block max-h-[380px] overflow-y-auto space-y-2 pr-1">
              <div className="grid grid-cols-[44px_86px_1fr_72px_150px_112px] gap-2.5 px-3 text-[11px] font-semibold text-[var(--text-muted)]">
                <span>Seleção</span>
                <span>Data</span>
                <span>Descrição</span>
                <span>Cartão</span>
                <span>Ação</span>
                <span className="text-right">Valor</span>
              </div>
              {visibleItems.map(({ item, idx }) => (
                <div
                  key={idx}
                  className={`grid grid-cols-[44px_86px_1fr_72px_150px_112px] gap-2.5 items-center rounded-xl fin-subtle px-3 py-2 text-xs ${
                    item.selecionado ? "" : "opacity-60"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={item.selecionado}
                    onChange={(e) => updateItem(idx, { selecionado: e.target.checked })}
                    className="h-4 w-4 rounded"
                  />
                  <span className="tabular-nums text-[var(--text-secondary)]">
                    {formatDateBR(item.dataCompra)}
                  </span>
                  <div className="min-w-0">
                    <input
                      type="text"
                      value={item.descricao}
                      onChange={(e) => updateItem(idx, { descricao: e.target.value })}
                      className="w-full h-9 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] px-2.5 text-xs font-medium focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <span className="font-mono text-xs text-[var(--text-secondary)]">
                    {item.cartaoFinal ?? "—"}
                  </span>
                  <select
                    value={item.acaoSugerida}
                    onChange={(e) =>
                      updateItem(idx, {
                        acaoSugerida: e.target.value as PreviewItem["acaoSugerida"],
                      })
                    }
                    className="h-9 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] px-2 text-xs"
                  >
                    <option value="CRIAR_AVULSO">Criar avulso</option>
                    <option value="CRIAR_PARCELADO">Criar parcelado</option>
                    <option value="VINCULAR_EXISTENTE">Já cadastrado</option>
                    <option value="DUPLICATA">Ignorar duplicata</option>
                    <option value="IGNORAR_TERCEIRO">Terceiro</option>
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    value={item.valorJonathas}
                    onChange={(e) =>
                      updateItem(idx, { valorJonathas: Number(e.target.value) })
                    }
                    className="h-9 text-right font-bold tabular-nums rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] px-2.5"
                  />
                </div>
              ))}
            </div>

            {/* Footer ações */}
            <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-[var(--text-muted)]">
                Revise os lançamentos selecionados antes de gravar no banco.
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleConfirm(true)}
                  className="h-11 px-4 rounded-xl fin-subtle hover:border-rose-500/50 text-xs font-semibold cursor-pointer transition"
                >
                  Descartar
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleConfirm(false)}
                  className="h-11 px-5 rounded-xl fin-btn-mint text-xs cursor-pointer"
                >
                  {saving ? "Gravando..." : `Confirmar e salvar (${selectedCount})`}
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
