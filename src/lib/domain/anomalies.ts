import type { ContaParcelaRow, FullFinancialState } from "../repositories/types";
import {
  buildDedupHash,
  competenciaToIdx,
  formatBRL,
  formatCompetenciaBR,
  formatDateBR,
  normalizeText,
  round2,
  sumMoney,
} from "./money";

export interface ParsedTransactionInput {
  secao:
    | "NACIONAL"
    | "INTERNACIONAL"
    | "IOF"
    | "OUTROS"
    | "ENCARGOS"
    | "PROXIMAS_FATURAS"
    | "PRINT_APP";
  cartaoFinal: string | null;
  dataCompra: string | null; // YYYY-MM-DD
  descricao: string;
  categoriaFatura?: string | null;
  valorBrl: number;
  valorTotalCompra?: number | null;
  valorOriginalMoeda?: number | null;
  moedaOriginal?: string | null;
  parcelaAtual?: number | null;
  totalParcelas?: number | null;
  confiancaOcr?: number;
}

export interface AuditedImportItem extends ParsedTransactionInput {
  cartaoCode: string;
  atribuidoJonathas: boolean;
  valorJonathas: number;
  acaoSugerida:
    | "CRIAR_AVULSO"
    | "CRIAR_PARCELADO"
    | "VINCULAR_EXISTENTE"
    | "IGNORAR_TERCEIRO"
    | "DUPLICATA";
  selecionado: boolean;
}

export interface DetectedAnomaly {
  severidade: "CRITICA" | "ALERTA" | "INFO";
  tipo:
    | "ASSINATURA_DUPLICADA"
    | "AUMENTO_VALOR"
    | "PARCELA_ENCERRADA_COBRADA"
    | "IOF_ENCARGO_INESPERADO"
    | "DIVERGENCIA_SUBTOTAL"
    | "DIVERGENCIA_PARCELA"
    | "DATA_CORTE_DIA_21";
  titulo: string;
  detalhes: string;
  valorImpacto: number | null;
}

export interface ImportAuditResult {
  itensAuditados: AuditedImportItem[];
  anomalias: DetectedAnomaly[];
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

function mapCardFinalToCode(cartaoFinal: string | null): string {
  switch (cartaoFinal) {
    case "5222":
      return "ITAU_5222_JONATHAS";
    case "8605":
      return "ITAU_8605_ANA_JESSICA";
    case "8486":
      return "ITAU_8486_ANA_JESSICA";
    case "2877":
      return "ITAU_2877_NILDOMAR";
    default:
      return "ITAU_5222_JONATHAS";
  }
}

/**
 * Pareia um item extraído com a melhor conta cadastrada no mesmo cartão.
 * Quando várias contas compartilham prefixo (ex.: MERCADO*MERCADOLIV Veículos R$ 86,05 vs Vestuário R$ 237,41,
 * ou múltiplas VANVAN PASTEIS / MP *JONATHASBATIS), desempata por proximidade de valor_mensal e total_parcelas.
 */
export function findBestMatchingConta(params: {
  contas: ContaParcelaRow[];
  cartaoCode: string | null;
  descricao: string;
  valorReferencia: number;
  totalParcelas?: number | null;
  requireParcelado?: boolean;
}): ContaParcelaRow | undefined {
  const normDesc = normalizeText(params.descricao);
  const descPrefix = normDesc.slice(0, 10);

  const candidates = params.contas.filter((c) => {
    if (params.cartaoCode && c.cartaoCode !== params.cartaoCode) return false;
    if (params.requireParcelado && c.tipo !== "PARCELADO") return false;

    const cNorm = normalizeText(c.descricao);
    const tokenA = cNorm.split(" ")[0];
    const tokenMatches =
      (tokenA.length >= 4 && normDesc.includes(tokenA)) ||
      (descPrefix.length >= 6 && cNorm.includes(descPrefix)) ||
      (cNorm.slice(0, 10).length >= 6 && normDesc.includes(cNorm.slice(0, 10)));

    if (!tokenMatches) return false;

    if (params.requireParcelado) {
      return Math.abs(c.valorMensal - params.valorReferencia) <= 0.15;
    }

    return (
      c.tipo === "FIXO_MENSAL" ||
      (c.totalParcelas != null &&
        params.totalParcelas != null &&
        c.totalParcelas === params.totalParcelas) ||
      Math.abs(c.valorMensal - params.valorReferencia) <= 0.15
    );
  });

  if (candidates.length === 0) return undefined;
  if (candidates.length === 1) return candidates[0];

  // Desempate determinístico por proximidade de valor_mensal e correspondência de total_parcelas
  return [...candidates].sort((a, b) => {
    const diffA = Math.abs(a.valorMensal - params.valorReferencia);
    const diffB = Math.abs(b.valorMensal - params.valorReferencia);
    if (Math.abs(diffA - diffB) > 0.005) return diffA - diffB;

    const parcMatchA =
      params.totalParcelas != null && a.totalParcelas === params.totalParcelas ? 0 : 1;
    const parcMatchB =
      params.totalParcelas != null && b.totalParcelas === params.totalParcelas ? 0 : 1;
    if (parcMatchA !== parcMatchB) return parcMatchA - parcMatchB;

    return a.id - b.id;
  })[0];
}

export function auditParsedImport(params: {
  state: FullFinancialState;
  competenciaAlvo: string;
  tipoOrigem: "PDF_ITAU" | "PRINT_MOBILE";
  itens: ParsedTransactionInput[];
  divergenciaValidacao?: number;
}): ImportAuditResult {
  const { state, competenciaAlvo, tipoOrigem, itens, divergenciaValidacao = 0 } = params;
  const idxAlvo = competenciaToIdx(competenciaAlvo, state.config.competenciaBaseIdx0);
  const compAlvoLabel = formatCompetenciaBR(competenciaAlvo, "short");
  const anomalias: DetectedAnomaly[] = [];

  if (Math.abs(divergenciaValidacao) > 0.01) {
    anomalias.push({
      severidade: "CRITICA",
      tipo: "DIVERGENCIA_SUBTOTAL",
      titulo: "Divergência na reconciliação matemática do PDF",
      detalhes: `A soma dos itens extraídos difere em ${formatBRL(Math.abs(divergenciaValidacao))} do subtotal declarado na fatura. Revise os valores antes de salvar.`,
      valorImpacto: round2(divergenciaValidacao),
    });
  }

  const existingHashes = new Set(
    state.avulsos.map((a) => a.hashDedup).filter((h): h is string => Boolean(h))
  );

  // Rastreia ocorrências de regras com limite mensal (ex.: Netflix 1x por mês)
  const ruleHitCount = new Map<number, number>();
  // Rastreia assinaturas no mesmo arquivo para detectar duplicidade
  const subscriptionHits = new Map<string, ParsedTransactionInput[]>();

  const itensAuditados: AuditedImportItem[] = [];

  for (const item of itens) {
    const cartaoCode =
      tipoOrigem === "PRINT_MOBILE"
        ? "ITAU_5222_JONATHAS"
        : mapCardFinalToCode(item.cartaoFinal);

    // 1. Encargos inesperados (IOF de financiamento, juros, multa)
    if (item.secao === "ENCARGOS" && item.valorBrl > 0) {
      anomalias.push({
        severidade: "CRITICA",
        tipo: "IOF_ENCARGO_INESPERADO",
        titulo: `Encargo detectado na fatura: ${item.descricao}`,
        detalhes: `Cobrança de ${formatBRL(item.valorBrl)} em Encargos. Verifique com Ana Jéssica se houve financiamento ou atraso.`,
        valorImpacto: item.valorBrl,
      });
      itensAuditados.push({
        ...item,
        cartaoCode,
        atribuidoJonathas: false,
        valorJonathas: 0,
        acaoSugerida: "IGNORAR_TERCEIRO",
        selecionado: false,
      });
      continue;
    }

    // 2. Quadro "Compras parceladas - próximas faturas" → confere total_parcelas com desempate por valor
    if (item.secao === "PROXIMAS_FATURAS") {
      if (item.totalParcelas) {
        const match = findBestMatchingConta({
          contas: state.contas,
          cartaoCode: null,
          descricao: item.descricao,
          valorReferencia: item.valorBrl,
          totalParcelas: item.totalParcelas,
          requireParcelado: true,
        });
        if (match && match.totalParcelas && match.totalParcelas !== item.totalParcelas) {
          anomalias.push({
            severidade: "ALERTA",
            tipo: "DIVERGENCIA_PARCELA",
            titulo: `Divergência de parcelas em ${item.descricao}`,
            detalhes: `A conta "${match.descricao}" está cadastrada em ${match.totalParcelas}x, mas o quadro Próximas Faturas indica ${item.totalParcelas}x (${formatBRL(item.valorBrl)}).`,
            valorImpacto: round2((item.totalParcelas - match.totalParcelas) * item.valorBrl),
          });
        }
      }
      itensAuditados.push({
        ...item,
        cartaoCode,
        atribuidoJonathas: false,
        valorJonathas: 0,
        acaoSugerida: "VINCULAR_EXISTENTE",
        selecionado: false,
      });
      continue;
    }

    // 3. Aplica regras de atribuição/rateio
    const meio = state.meiosPagamento.find((m) => m.code === cartaoCode);
    let atribuidoJonathas = Boolean(meio?.pertenceJonathasPadrao);
    let valorJonathas = atribuidoJonathas ? item.valorBrl : 0;

    if (!atribuidoJonathas) {
      const matchingRule = state.regrasRateio.find((r) => {
        if (r.cartaoCode !== cartaoCode) return false;
        try {
          return new RegExp(r.padraoEstabelecimento, "i").test(item.descricao);
        } catch {
          return item.descricao.toLowerCase().includes(r.padraoEstabelecimento.toLowerCase());
        }
      });

      if (matchingRule && matchingRule.modoAtribuicao !== "IGNORAR_TERCEIRO") {
        const hits = (ruleHitCount.get(matchingRule.id) ?? 0) + 1;
        ruleHitCount.set(matchingRule.id, hits);

        if (
          matchingRule.limiteOcorrenciasMes &&
          hits > matchingRule.limiteOcorrenciasMes
        ) {
          anomalias.push({
            severidade: "CRITICA",
            tipo: "ASSINATURA_DUPLICADA",
            titulo: `Assinatura duplicada detectada: ${item.descricao}`,
            detalhes: `Ocorrência nº ${hits} no cartão ${item.cartaoFinal ?? cartaoCode} (limite configurado: ${matchingRule.limiteOcorrenciasMes} por mês). Ignorada no repasse do Jonathas.`,
            valorImpacto: item.valorBrl,
          });
          atribuidoJonathas = false;
          valorJonathas = 0;
        } else {
          atribuidoJonathas = true;
          if (
            matchingRule.modoAtribuicao === "VALOR_COMBINADO" &&
            matchingRule.valorCombinado != null
          ) {
            valorJonathas = matchingRule.valorCombinado;
          } else if (
            matchingRule.modoAtribuicao === "PERCENTUAL" &&
            matchingRule.percentual != null
          ) {
            valorJonathas = round2(item.valorBrl * matchingRule.percentual);
          } else {
            valorJonathas = item.valorBrl;
          }
        }
      }
    }

    // Detecta assinaturas potencialmente duplicadas em qualquer cartão do Jonathas
    const subKey = normalizeText(item.descricao).split(" ")[0];
    if (
      ["netflix", "spotify", "google", "serasa", "amazon", "icloud", "chatgpt"].includes(subKey) &&
      item.secao === "NACIONAL"
    ) {
      const arr = subscriptionHits.get(`${cartaoCode}:${subKey}`) ?? [];
      arr.push(item);
      subscriptionHits.set(`${cartaoCode}:${subKey}`, arr);
    }

    // 4. Verifica aumento de valor ou parcela encerrada cobrada novamente (com desempate por proximidade de valor_mensal)
    const matchedConta = findBestMatchingConta({
      contas: state.contas,
      cartaoCode,
      descricao: item.descricao,
      valorReferencia: valorJonathas,
      totalParcelas: item.totalParcelas,
    });

    if (matchedConta && atribuidoJonathas) {
      if (matchedConta.tipo === "PARCELADO" && matchedConta.mesFimIdx < idxAlvo) {
        anomalias.push({
          severidade: "CRITICA",
          tipo: "PARCELA_ENCERRADA_COBRADA",
          titulo: `Parcela que já deveria ter encerrado: ${item.descricao}`,
          detalhes: `A conta "${matchedConta.descricao}" estava prevista para encerrar antes de ${compAlvoLabel}, mas apareceu cobrada por ${formatBRL(valorJonathas)}.`,
          valorImpacto: valorJonathas,
        });
      }

      if (
        matchedConta.tipo === "FIXO_MENSAL" &&
        valorJonathas > matchedConta.valorMensal + 0.05
      ) {
        anomalias.push({
          severidade: "ALERTA",
          tipo: "AUMENTO_VALOR",
          titulo: `Aumento em assinatura/fixo: ${matchedConta.descricao}`,
          detalhes: `Valor esperado ${formatBRL(matchedConta.valorMensal)} → cobrado ${formatBRL(valorJonathas)} (+${formatBRL(valorJonathas - matchedConta.valorMensal)}).`,
          valorImpacto: round2(valorJonathas - matchedConta.valorMensal),
        });
      }
    }

    // 5. Verifica aviso de dia de corte (dia 21) em prints mobile
    if (tipoOrigem === "PRINT_MOBILE" && item.dataCompra?.endsWith("-21")) {
      anomalias.push({
        severidade: "INFO",
        tipo: "DATA_CORTE_DIA_21",
        titulo: `Compra no dia do fechamento (21): ${item.descricao}`,
        detalhes: `Lançamento de ${formatDateBR(item.dataCompra)} (${formatBRL(item.valorBrl)}). Confirme se entrou na fatura fechada ou pós-fechamento.`,
        valorImpacto: item.valorBrl,
      });
    }

    // 6. Deduplicação contra gastos_avulsos já cadastrados
    const dedupHash = item.dataCompra
      ? buildDedupHash({
          dataCompra: item.dataCompra,
          descricao: item.descricao,
          valor: valorJonathas,
          cartaoCode,
        })
      : null;

    const isExactDuplicate =
      (dedupHash != null && existingHashes.has(dedupHash)) ||
      (item.dataCompra != null &&
        state.avulsos.some(
          (a) =>
            a.dataCompra === item.dataCompra &&
            a.cartaoCode === cartaoCode &&
            Math.abs(a.valor - valorJonathas) < 0.02
        ));

    let acaoSugerida: AuditedImportItem["acaoSugerida"];
    let selecionado = atribuidoJonathas;

    if (!atribuidoJonathas) {
      acaoSugerida = "IGNORAR_TERCEIRO";
      selecionado = false;
    } else if (isExactDuplicate) {
      acaoSugerida = "DUPLICATA";
      selecionado = false;
    } else if (matchedConta && tipoOrigem === "PDF_ITAU") {
      acaoSugerida = "VINCULAR_EXISTENTE";
      selecionado = false; // Já está lançada em contas_e_parcelas
    } else if (item.totalParcelas && item.totalParcelas > 1) {
      acaoSugerida = "CRIAR_PARCELADO";
      selecionado = true;
    } else {
      acaoSugerida = "CRIAR_AVULSO";
      selecionado = true;
    }

    itensAuditados.push({
      ...item,
      cartaoCode,
      atribuidoJonathas,
      valorJonathas: round2(valorJonathas),
      acaoSugerida,
      selecionado,
    });
  }

  // Consolida duplicidades de assinatura detectadas fora de regras com limite
  for (const [key, list] of subscriptionHits.entries()) {
    if (list.length > 1) {
      const alreadyReported = anomalias.some(
        (a) =>
          a.tipo === "ASSINATURA_DUPLICADA" &&
          normalizeText(a.titulo).includes(key.split(":")[1])
      );
      if (!alreadyReported) {
        anomalias.push({
          severidade: "CRITICA",
          tipo: "ASSINATURA_DUPLICADA",
          titulo: `Possível assinatura duplicada: ${list[0].descricao}`,
          detalhes: `${list.length} cobranças semelhantes detectadas (${list.map((i) => formatBRL(i.valorBrl)).join(" + ")}).`,
          valorImpacto: sumMoney(list.slice(1).map((i) => i.valorBrl)),
        });
      }
    }
  }

  // Calcula Pix exato para Ana Jéssica com base nos itens atribuídos ao Jonathas
  const sumSection = (pred: (i: AuditedImportItem) => boolean) =>
    sumMoney(
      itensAuditados
        .filter((i) => i.atribuidoJonathas && pred(i))
        .map((i) => i.valorJonathas)
    );

  const itauJonathas5222 = sumSection(
    (i) =>
      i.cartaoCode === "ITAU_5222_JONATHAS" &&
      (i.secao === "NACIONAL" || i.secao === "PRINT_APP")
  );
  const itauAnaJessica8605 = sumSection(
    (i) => i.cartaoCode === "ITAU_8605_ANA_JESSICA" && i.secao === "NACIONAL"
  );
  const itauNildomar2877 = sumSection(
    (i) => i.cartaoCode === "ITAU_2877_NILDOMAR" && i.secao === "NACIONAL"
  );
  const itauInternacionalIof = sumSection(
    (i) => i.secao === "INTERNACIONAL" || i.secao === "IOF"
  );
  const subtotalItauJonathas = round2(
    itauJonathas5222 + itauAnaJessica8605 + itauNildomar2877 + itauInternacionalIof
  );

  // Soma parcelas C6 ativas na competência alvo
  const c6BankJonathas = sumMoney(
    state.contas
      .filter(
        (c) =>
          c.ativo &&
          c.cartaoCode === "C6_ANA_JESSICA" &&
          c.mesInicioIdx <= idxAlvo &&
          c.mesFimIdx >= idxAlvo
      )
      .map((c) => c.valorMensal)
  );

  return {
    itensAuditados,
    anomalias,
    pixAnaJessicaCalculado: {
      itauJonathas5222,
      itauAnaJessica8605,
      itauNildomar2877,
      itauInternacionalIof,
      subtotalItauJonathas,
      c6BankJonathas,
      totalPixAnaJessica: round2(subtotalItauJonathas + c6BankJonathas),
    },
  };
}
