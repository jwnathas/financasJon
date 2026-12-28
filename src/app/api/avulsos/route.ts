import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getRepository } from "@/lib/repositories/sqlite-repository";
import { computeDashboard } from "@/lib/domain/cashflow";
import { classifyPurchaseCycle } from "@/lib/domain/clocks";
import {
  addMonthsCompetencia,
  buildDedupHash,
  competenciaToIdx,
  round2,
} from "@/lib/domain/money";

const quickEntrySchema = z.object({
  modo: z.enum(["AVULSO", "PARCELADO"]).default("AVULSO"),
  dataCompra: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  descricao: z.string().min(2).max(160),
  categoria: z.string().min(1).default("Outros"),
  valorTotal: z.number(),
  totalParcelas: z.number().int().min(2).max(48).optional(),
  cartaoCode: z.string().default("ITAU_5222_JONATHAS"),
  cicloOverride: z
    .string()
    .regex(/^\d{4}-\d{2}-01$/)
    .optional(),
  observacao: z.string().optional().default(""),
});

export async function POST(req: NextRequest) {
  try {
    const input = quickEntrySchema.parse(await req.json());
    const repo = getRepository();
    const state = await repo.getFullState();

    const meio =
      state.meiosPagamento.find((m) => m.code === input.cartaoCode) ??
      state.meiosPagamento[0];
    const classified = classifyPurchaseCycle(
      input.dataCompra,
      state.config.diaViradaFaturaAberta
    );
    const cicloFatura = input.cicloOverride ?? classified.competencia;

    if (input.modo === "PARCELADO" && input.totalParcelas && input.totalParcelas >= 2) {
      const valorMensal = round2(input.valorTotal / input.totalParcelas);
      const mesInicioIdx = competenciaToIdx(cicloFatura, state.config.competenciaBaseIdx0);
      const mesFimIdx = mesInicioIdx + input.totalParcelas - 1;
      const dataFinal = addMonthsCompetencia(cicloFatura, input.totalParcelas - 1);

      const created = await repo.createContaParcela({
        descricao: input.descricao,
        meioLabel: meio.label,
        cartaoCode: meio.code,
        destinatario: meio.destinatarioRepasse,
        tipo: "PARCELADO",
        categoria: input.categoria,
        valorMensal,
        parcelaBaseDez26: 1 - mesInicioIdx,
        totalParcelas: input.totalParcelas,
        dataCompra: input.dataCompra,
        dataFinal,
        mesInicioIdx,
        mesFimIdx,
        observacao:
          input.observacao ||
          `Registro rápido (${input.totalParcelas}x de R$ ${valorMensal.toFixed(2)}, total R$ ${input.valorTotal.toFixed(2)})`,
        ativo: true,
      });

      const updatedState = await repo.getFullState();
      return NextResponse.json({
        ok: true,
        kind: "PARCELADO",
        cicloFatura,
        isBoundaryDay: classified.isBoundaryDay,
        created,
        dashboard: computeDashboard(updatedState),
      });
    }

    const created = await repo.createAvulso({
      dataCompra: input.dataCompra,
      descricao: input.descricao,
      categoria: input.categoria,
      tipoLancamento: input.valorTotal < 0 ? "ESTORNO_CREDITO" : "GASTO_AVULSO",
      valor: round2(input.valorTotal),
      cicloFatura,
      meioLabel: meio.label,
      cartaoCode: meio.code,
      destinatario: meio.destinatarioRepasse,
      pago: false,
      hashDedup: buildDedupHash({
        dataCompra: input.dataCompra,
        descricao: input.descricao,
        valor: input.valorTotal,
        cartaoCode: meio.code,
      }),
      observacao: input.observacao,
    });

    const updatedState = await repo.getFullState();
    return NextResponse.json({
      ok: true,
      kind: "AVULSO",
      cicloFatura,
      isBoundaryDay: classified.isBoundaryDay,
      created,
      dashboard: computeDashboard(updatedState),
    });
  } catch (err) {
    console.error("POST /api/avulsos error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao lançar compra" },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = Number(req.nextUrl.searchParams.get("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "ID inválido" }, { status: 400 });
    }
    const repo = getRepository();
    await repo.deleteAvulso(id);
    const updatedState = await repo.getFullState();
    return NextResponse.json({ ok: true, dashboard: computeDashboard(updatedState) });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao excluir lançamento" },
      { status: 400 }
    );
  }
}
