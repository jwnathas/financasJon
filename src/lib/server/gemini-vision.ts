import { round2 } from "@/lib/domain/money";
import type { PythonParsedDocument, PythonParsedItem } from "./parser-bridge";

interface GeminiRawResponse {
  metadata?: {
    emissao?: string | null;
    vencimento?: string | null;
    previsao_prox_fechamento?: string | null;
    limite_total?: number | null;
    lancamentos_atuais_declarado?: number | null;
    encargos_declarado?: number | null;
    total_fatura_declarado?: number | null;
    total_internacional_declarado?: number | null;
    iof_internacional_declarado?: number | null;
    total_outros_declarado?: number | null;
  };
  subtotais_cartoes?: Array<{
    cartao_final: string;
    titular?: string;
    subtotal_declarado?: number | null;
  }>;
  proximas_faturas_resumo?: {
    proxima_fatura_declarado?: number | null;
    demais_faturas_declarado?: number | null;
    total_proximas_declarado?: number | null;
  };
  itens?: Array<{
    secao?: PythonParsedItem["secao"];
    cartao_final?: string | null;
    titular_cartao?: string | null;
    data_compra?: string | null;
    data_raw?: string | null;
    descricao: string;
    categoria_fatura?: string | null;
    canal_pagamento?: string | null;
    valor_brl: number;
    valor_total_compra?: number | null;
    valor_original_moeda?: number | null;
    moeda_original?: string | null;
    cotacao_conversao?: number | null;
    parcela_atual?: number | null;
    total_parcelas?: number | null;
  }>;
}

function guessMimeType(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

function buildReconciliation(
  raw: GeminiRawResponse,
  items: PythonParsedItem[],
  tipoOrigem: "PDF_ITAU" | "PRINT_MOBILE"
): PythonParsedDocument["validacao"] {
  const avisos: string[] = [];
  const subtotais_cartoes: PythonParsedDocument["validacao"]["subtotais_cartoes"] = [];

  for (const sub of raw.subtotais_cartoes ?? []) {
    const final = String(sub.cartao_final || "").trim();
    if (!final) continue;
    const cardItems = items.filter((i) => i.secao === "NACIONAL" && i.cartao_final === final);
    const soma = round2(cardItems.reduce((acc, i) => acc + i.valor_brl, 0));
    const declared = sub.subtotal_declarado ?? null;
    const diff = declared !== null ? round2(soma - declared) : 0;
    const valido = declared === null || Math.abs(diff) <= 0.01;
    if (!valido) {
      avisos.push(
        `Cartão final ${final}: soma extraída R$ ${soma.toFixed(2)} difere do subtotal R$ ${declared.toFixed(2)}.`
      );
    }
    subtotais_cartoes.push({
      cartao_final: final,
      titular: sub.titular || `Cartão ${final}`,
      subtotal_declarado: declared,
      soma_extraida: soma,
      diferenca: diff,
      valido,
      qtd_itens: cardItems.length,
    });
  }

  const futItems = items.filter((i) => i.secao === "PROXIMAS_FATURAS");
  const proximas_faturas = {
    proxima_fatura_declarado: raw.proximas_faturas_resumo?.proxima_fatura_declarado ?? null,
    demais_faturas_declarado: raw.proximas_faturas_resumo?.demais_faturas_declarado ?? null,
    total_proximas_declarado: raw.proximas_faturas_resumo?.total_proximas_declarado ?? null,
    soma_itens_extraidos: round2(futItems.reduce((acc, i) => acc + i.valor_brl, 0)),
    qtd_itens: futItems.length,
  };

  if (tipoOrigem === "PRINT_MOBILE") {
    const soma = round2(items.reduce((acc, i) => acc + i.valor_brl, 0));
    return {
      valido_geral: items.length > 0,
      total_fatura_declarado: null,
      total_extraido_soma: soma,
      divergencia_total: 0,
      subtotais_cartoes: [],
      proximas_faturas,
      avisos,
    };
  }

  const somaLancamentos = round2(
    items
      .filter((i) => ["NACIONAL", "INTERNACIONAL", "IOF", "OUTROS"].includes(i.secao))
      .reduce((acc, i) => acc + i.valor_brl, 0)
  );
  const somaEncargos = round2(
    items.filter((i) => i.secao === "ENCARGOS").reduce((acc, i) => acc + i.valor_brl, 0)
  );
  const totalExtraido = round2(somaLancamentos + somaEncargos);
  const totalDeclarado = raw.metadata?.total_fatura_declarado ?? null;
  const lancDeclarado = raw.metadata?.lancamentos_atuais_declarado ?? null;

  let divergencia = 0;
  if (totalDeclarado !== null) {
    divergencia = round2(totalExtraido - totalDeclarado);
  } else if (lancDeclarado !== null) {
    divergencia = round2(somaLancamentos - lancDeclarado);
  }

  if (Math.abs(divergencia) > 0.01) {
    avisos.push(
      `Total extraído (R$ ${totalExtraido.toFixed(2)}) difere do total declarado em R$ ${divergencia.toFixed(2)}.`
    );
  }

  return {
    valido_geral: Math.abs(divergencia) <= 0.01 && subtotais_cartoes.every((s) => s.valido),
    total_fatura_declarado: totalDeclarado,
    total_extraido_soma: totalExtraido,
    divergencia_total: divergencia,
    subtotais_cartoes,
    proximas_faturas,
    avisos,
  };
}

/**
 * Fallback nativo em TypeScript via Gemini Vision API (100% compatível com Vercel serverless).
 * Mantém o mesmo contrato JSON e reconciliação matemática do serviço Python.
 */
export async function parseWithGeminiVisionTS(params: {
  fileBuffer: Buffer;
  originalName: string;
  mode: "auto" | "pdf" | "screenshot";
  refDate: string;
}): Promise<PythonParsedDocument> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY não configurada para fallback Vision em nuvem.");
  }

  const mimeType = guessMimeType(params.originalName);
  const isPdf =
    params.mode === "pdf" ||
    (params.mode === "auto" && mimeType === "application/pdf");
  const tipoOrigem: "PDF_ITAU" | "PRINT_MOBILE" = isPdf ? "PDF_ITAU" : "PRINT_MOBILE";
  const model =
    process.env.GEMINI_MODEL?.trim() ||
    process.env.GEMINI_VISION_MODEL?.trim() ||
    "gemini-3.5-flash-lite";

  const prompt = isPdf
    ? `Você é um auditor financeiro especialista em faturas Itaú Personnalité Mastercard Black.
Extraia TODOS os lançamentos deste PDF (incluindo páginas com 2 colunas) em JSON estrito com esta estrutura:
{
  "metadata": {
    "emissao": "YYYY-MM-DD ou null",
    "vencimento": "YYYY-MM-DD ou null",
    "previsao_prox_fechamento": "YYYY-MM-DD ou null",
    "limite_total": number|null,
    "lancamentos_atuais_declarado": number|null,
    "encargos_declarado": number|null,
    "total_fatura_declarado": number|null,
    "total_internacional_declarado": number|null,
    "iof_internacional_declarado": number|null,
    "total_outros_declarado": number|null
  },
  "subtotais_cartoes": [{"cartao_final": "5222", "titular": "...", "subtotal_declarado": number}],
  "proximas_faturas_resumo": {"proxima_fatura_declarado": number|null, "demais_faturas_declarado": number|null, "total_proximas_declarado": number|null},
  "itens": [{
    "secao": "NACIONAL"|"INTERNACIONAL"|"IOF"|"OUTROS"|"ENCARGOS"|"PROXIMAS_FATURAS",
    "cartao_final": "5222"|"8605"|"8486"|"2877"|null,
    "titular_cartao": string|null,
    "data_compra": "YYYY-MM-DD",
    "data_raw": "DD/MM",
    "descricao": string,
    "categoria_fatura": string|null,
    "valor_brl": number,
    "valor_original_moeda": number|null,
    "moeda_original": "USD"|"EUR"|null,
    "cotacao_conversao": number|null,
    "parcela_atual": number|null,
    "total_parcelas": number|null
  }]
}
Use valores negativos para estornos/ajustes/créditos. Data de referência: ${params.refDate}.`
    : `Extraia todas as compras deste print mobile do app Itaú Cartões (data de referência ${params.refDate}) em JSON estrito:
{
  "itens": [{
    "secao": "PRINT_APP",
    "cartao_final": "5222",
    "data_compra": "YYYY-MM-DD",
    "data_raw": "DD/MM",
    "canal_pagamento": "Cartão físico"|"Apple pay"|string|null,
    "descricao": string,
    "valor_brl": number,
    "valor_total_compra": number|null,
    "parcela_atual": number|null,
    "total_parcelas": number|null
  }]
}
IMPORTANTE: se uma linha tiver "R$ 570,30 em 5x", informe valor_total_compra=570.30, total_parcelas=5, parcela_atual=1 e valor_brl=114.06 (valor mensal arredondado em 2 casas).`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: prompt },
            {
              inline_data: {
                mime_type: mimeType,
                data: params.fileBuffer.toString("base64"),
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0,
        responseMimeType: "application/json",
      },
    }),
    signal: AbortSignal.timeout(120_000),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error(
      `Gemini Vision (${model}) retornou HTTP ${resp.status}: ${errText || resp.statusText}`
    );
  }

  const data = (await resp.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    throw new Error("Gemini Vision não retornou conteúdo estruturado.");
  }

  const parsedRaw = JSON.parse(rawText) as GeminiRawResponse;
  const items: PythonParsedItem[] = (parsedRaw.itens ?? []).map((it) => {
    const totalParcelas = it.total_parcelas ?? null;
    let valorBrl = round2(Number(it.valor_brl || 0));
    const valorTotalCompra =
      it.valor_total_compra != null ? round2(Number(it.valor_total_compra)) : null;

    if (
      tipoOrigem === "PRINT_MOBILE" &&
      totalParcelas &&
      totalParcelas > 1 &&
      valorTotalCompra &&
      Math.abs(valorBrl - valorTotalCompra) < 0.02
    ) {
      valorBrl = round2(valorTotalCompra / totalParcelas);
    }

    return {
      secao: it.secao || (tipoOrigem === "PRINT_MOBILE" ? "PRINT_APP" : "NACIONAL"),
      cartao_final: it.cartao_final ?? (tipoOrigem === "PRINT_MOBILE" ? "5222" : null),
      titular_cartao: it.titular_cartao ?? null,
      data_compra: it.data_compra ?? params.refDate,
      data_raw: it.data_raw ?? null,
      descricao: String(it.descricao || "").trim(),
      categoria_fatura: it.categoria_fatura ?? null,
      canal_pagamento: it.canal_pagamento ?? null,
      valor_brl: valorBrl,
      valor_total_compra: valorTotalCompra,
      valor_original_moeda: it.valor_original_moeda ?? null,
      moeda_original: it.moeda_original ?? null,
      cotacao_conversao: it.cotacao_conversao ?? null,
      parcela_atual: it.parcela_atual ?? (totalParcelas && totalParcelas > 1 ? 1 : null),
      total_parcelas: totalParcelas,
      confianca_ocr: 0.96,
    };
  });

  const validacao = buildReconciliation(parsedRaw, items, tipoOrigem);

  return {
    tipo_origem: tipoOrigem,
    nome_arquivo: params.originalName,
    motor_extracao: "GEMINI_VISION",
    paginas_processadas: isPdf ? 6 : 1,
    metadata: {
      emissao: parsedRaw.metadata?.emissao ?? null,
      vencimento: parsedRaw.metadata?.vencimento ?? null,
      previsao_prox_fechamento: parsedRaw.metadata?.previsao_prox_fechamento ?? null,
      limite_total: parsedRaw.metadata?.limite_total ?? null,
      lancamentos_atuais_declarado: parsedRaw.metadata?.lancamentos_atuais_declarado ?? null,
      encargos_declarado: parsedRaw.metadata?.encargos_declarado ?? null,
      total_fatura_declarado: parsedRaw.metadata?.total_fatura_declarado ?? null,
      total_internacional_declarado: parsedRaw.metadata?.total_internacional_declarado ?? null,
      iof_internacional_declarado: parsedRaw.metadata?.iof_internacional_declarado ?? null,
      total_outros_declarado: parsedRaw.metadata?.total_outros_declarado ?? null,
    },
    itens: items,
    validacao,
  };
}
