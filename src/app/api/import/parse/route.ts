import crypto from "crypto";
import fs from "fs";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { getRepository } from "@/lib/repositories/sqlite-repository";
import { invokePythonParser } from "@/lib/server/parser-bridge";
import { auditParsedImport } from "@/lib/domain/anomalies";
import { resolveClocks } from "@/lib/domain/clocks";
import { formatCompetenciaBR } from "@/lib/domain/money";

export const maxDuration = 180;

export async function GET() {
  try {
    const repo = getRepository();
    const historico = await repo.listImportacoes(15);
    return NextResponse.json({ importacoes: historico });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao listar importações" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get("file");
    const sampleName = formData.get("sampleName")?.toString();
    const mode = (formData.get("mode")?.toString() || "auto") as "auto" | "pdf" | "screenshot";
    const engine = (formData.get("engine")?.toString() || "auto") as "auto" | "rapidocr" | "gemini";
    const competenciaForm = formData.get("competenciaAlvo")?.toString();

    const repo = getRepository();
    const state = await repo.getFullState();
    const clocks = resolveClocks(state.config);
    const competenciaAlvo = competenciaForm || clocks.faturaAbertaCompetencia;

    let filePath: string | undefined;
    let originalName: string;
    let fileBuffer: Buffer;

    if (sampleName) {
      // Permite testar com 1 clique diretamente nos arquivos reais de raw/ (somente leitura)
      const safeBase = path.basename(sampleName);
      const samplePath = path.resolve(process.cwd(), "raw", safeBase);
      if (!fs.existsSync(samplePath)) {
        return NextResponse.json(
          {
            error: `Amostra "${safeBase}" disponível apenas no ambiente local (pasta raw/ não é enviada para a nuvem). Envie o PDF ou print pelo botão "Enviar PDF ou imagem".`,
          },
          { status: 404 }
        );
      }
      filePath = samplePath;
      originalName = safeBase;
      fileBuffer = fs.readFileSync(samplePath);
    } else if (file instanceof File) {
      const arrayBuf = await file.arrayBuffer();
      fileBuffer = Buffer.from(arrayBuf);
      if (fileBuffer.length === 0) {
        return NextResponse.json({ error: "Arquivo vazio" }, { status: 400 });
      }
      originalName = file.name || "upload.bin";
    } else {
      return NextResponse.json(
        { error: "Envie um arquivo PDF/JPEG ou selecione uma amostra local" },
        { status: 400 }
      );
    }

    const sha256 = crypto.createHash("sha256").update(fileBuffer).digest("hex");

    const parsed = await invokePythonParser({
      filePath,
      fileBuffer,
      originalName,
      mode,
      refDate: clocks.referenceDate,
      engine,
    });

    // Se o PDF declara emissão/competência diferente da selecionada pelo usuário,
    // ajusta automaticamente antes da auditoria de anomalias e retorna aviso transparente.
    let competenciaEfetiva = competenciaAlvo;
    let competenciaAviso: string | null = null;
    if (parsed.tipo_origem === "PDF_ITAU" && parsed.metadata.emissao) {
      const pdfComp = `${parsed.metadata.emissao.slice(0, 7)}-01`;
      if (pdfComp !== competenciaAlvo) {
        competenciaAviso = `Competência ajustada automaticamente de ${formatCompetenciaBR(competenciaAlvo, "numeric")} para ${formatCompetenciaBR(pdfComp, "numeric")} conforme emissão da fatura PDF.`;
        competenciaEfetiva = pdfComp;
      }
    }

    const audit = auditParsedImport({
      state,
      competenciaAlvo: competenciaEfetiva,
      tipoOrigem: parsed.tipo_origem,
      divergenciaValidacao: parsed.validacao.divergencia_total,
      itens: parsed.itens.map((i) => ({
        secao: i.secao,
        cartaoFinal: i.cartao_final,
        dataCompra: i.data_compra,
        descricao: i.descricao,
        categoriaFatura: i.categoria_fatura,
        valorBrl: i.valor_brl,
        valorTotalCompra: i.valor_total_compra,
        valorOriginalMoeda: i.valor_original_moeda,
        moedaOriginal: i.moeda_original,
        parcelaAtual: i.parcela_atual,
        totalParcelas: i.total_parcelas,
        confiancaOcr: i.confianca_ocr,
      })),
    });

    const savedPreview = await repo.createImportacaoPreview({
      importacao: {
        tipoOrigem: parsed.tipo_origem,
        nomeArquivo: originalName,
        sha256Arquivo: sha256,
        competenciaAlvo: competenciaEfetiva,
        motorExtracao: parsed.motor_extracao,
        status: "PREVIEW",
        totalFaturaDeclarado: parsed.validacao.total_fatura_declarado,
        totalExtraidoSoma: parsed.validacao.total_extraido_soma,
        divergenciaValidacao: parsed.validacao.divergencia_total,
        resumoJson: JSON.stringify({
          metadata: parsed.metadata,
          validacao: parsed.validacao,
          pixAnaJessicaCalculado: audit.pixAnaJessicaCalculado,
          competenciaAviso,
        }),
      },
      itens: audit.itensAuditados.map((i) => ({
        secao: i.secao,
        cartaoFinal: i.cartaoFinal,
        cartaoCode: i.cartaoCode,
        dataCompra: i.dataCompra,
        descricao: i.descricao,
        categoriaFatura: i.categoriaFatura ?? null,
        valorBrl: i.valorBrl,
        valorTotalCompra: i.valorTotalCompra ?? null,
        valorOriginalMoeda: i.valorOriginalMoeda ?? null,
        moedaOriginal: i.moedaOriginal ?? null,
        parcelaAtual: i.parcelaAtual ?? null,
        totalParcelas: i.totalParcelas ?? null,
        atribuidoJonathas: i.atribuidoJonathas,
        valorJonathas: i.valorJonathas,
        acaoSugerida: i.acaoSugerida,
        selecionado: i.selecionado,
        confiancaOcr: i.confiancaOcr ?? 1.0,
      })),
      anomalias: audit.anomalias.map((a) => ({
        severidade: a.severidade,
        tipo: a.tipo,
        titulo: a.titulo,
        detalhes: a.detalhes,
        valorImpacto: a.valorImpacto,
        resolvida: false,
      })),
    });

    return NextResponse.json({
      ok: true,
      competenciaAviso,
      importacao: savedPreview.importacao,
      itens: savedPreview.itens,
      anomalias: savedPreview.anomalias,
      metadata: parsed.metadata,
      validacao: parsed.validacao,
      pixAnaJessicaCalculado: audit.pixAnaJessicaCalculado,
    });
  } catch (err) {
    console.error("POST /api/import/parse error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao processar arquivo no parser OCR" },
      { status: 500 }
    );
  }
}
