import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getRepository } from "@/lib/repositories/sqlite-repository";
import { computeDashboard } from "@/lib/domain/cashflow";
import {
  addMonthsCompetencia,
  buildDedupHash,
  competenciaToIdx,
  round2,
} from "@/lib/domain/money";

const confirmSchema = z.object({
  importacaoId: z.number().int().positive(),
  competenciaAlvo: z.string().regex(/^\d{4}-\d{2}-01$/),
  descartar: z.boolean().optional(),
  itens: z
    .array(
      z.object({
        descricao: z.string().min(1),
        dataCompra: z.string().nullable().optional(),
        cartaoCode: z.string(),
        categoria: z.string().optional(),
        valorJonathas: z.number(),
        totalParcelas: z.number().int().nullable().optional(),
        parcelaAtual: z.number().int().nullable().optional(),
        acaoSugerida: z.enum([
          "CRIAR_AVULSO",
          "CRIAR_PARCELADO",
          "VINCULAR_EXISTENTE",
          "IGNORAR_TERCEIRO",
          "DUPLICATA",
        ]),
        selecionado: z.boolean(),
      })
    )
    .default([]),
});

export async function POST(req: NextRequest) {
  try {
    const body = confirmSchema.parse(await req.json());
    const repo = getRepository();

    if (body.descartar) {
      await repo.markImportacaoStatus(body.importacaoId, "DESCARTADA");
      return NextResponse.json({ ok: true, descartada: true });
    }

    const state = await repo.getFullState();
    let avulsosCriados = 0;
    let parceladosCriados = 0;

    for (const item of body.itens) {
      if (!item.selecionado) continue;
      if (item.acaoSugerida !== "CRIAR_AVULSO" && item.acaoSugerida !== "CRIAR_PARCELADO") {
        continue;
      }

      const meio =
        state.meiosPagamento.find((m) => m.code === item.cartaoCode) ??
        state.meiosPagamento[0];
      const dataCompra = item.dataCompra || body.competenciaAlvo;

      if (
        item.acaoSugerida === "CRIAR_PARCELADO" &&
        item.totalParcelas &&
        item.totalParcelas > 1
      ) {
        const parcelaAtual = item.parcelaAtual ?? 1;
        const mesesRestantes = Math.max(1, item.totalParcelas - parcelaAtual + 1);
        const mesInicioIdx = competenciaToIdx(
          body.competenciaAlvo,
          state.config.competenciaBaseIdx0
        );
        const mesFimIdx = mesInicioIdx + mesesRestantes - 1;
        const dataFinal = addMonthsCompetencia(body.competenciaAlvo, mesesRestantes - 1);

        await repo.createContaParcela({
          descricao: item.descricao,
          meioLabel: meio.label,
          cartaoCode: meio.code,
          destinatario: meio.destinatarioRepasse,
          tipo: "PARCELADO",
          categoria: item.categoria || "Parcelado",
          valorMensal: round2(item.valorJonathas),
          parcelaBaseDez26: parcelaAtual - mesInicioIdx,
          totalParcelas: item.totalParcelas,
          dataCompra,
          dataFinal,
          mesInicioIdx,
          mesFimIdx,
          origemImportacaoId: body.importacaoId,
          observacao: `Importado via OCR (#${body.importacaoId})`,
          ativo: true,
        });
        parceladosCriados++;
      } else {
        await repo.createAvulso({
          dataCompra,
          descricao: item.descricao,
          categoria: item.categoria || "Importado",
          tipoLancamento: item.valorJonathas < 0 ? "ESTORNO_CREDITO" : "GASTO_AVULSO",
          valor: round2(item.valorJonathas),
          cicloFatura: body.competenciaAlvo,
          meioLabel: meio.label,
          cartaoCode: meio.code,
          destinatario: meio.destinatarioRepasse,
          pago: false,
          hashDedup: buildDedupHash({
            dataCompra,
            descricao: item.descricao,
            valor: item.valorJonathas,
            cartaoCode: meio.code,
          }),
          origemImportacaoId: body.importacaoId,
          observacao: `Importado via OCR (#${body.importacaoId})`,
        });
        avulsosCriados++;
      }
    }

    await repo.markImportacaoStatus(body.importacaoId, "CONFIRMADA");
    const updatedState = await repo.getFullState();

    return NextResponse.json({
      ok: true,
      avulsosCriados,
      parceladosCriados,
      dashboard: computeDashboard(updatedState),
    });
  } catch (err) {
    console.error("POST /api/import/confirm error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao confirmar importação" },
      { status: 400 }
    );
  }
}
