import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getRepository } from "@/lib/repositories/sqlite-repository";
import { computeDashboard } from "@/lib/domain/cashflow";

export async function GET(req: NextRequest) {
  try {
    const repo = getRepository();
    const state = await repo.getFullState();
    const overrideDate = req.nextUrl.searchParams.get("date") || undefined;
    const dashboard = computeDashboard(state, overrideDate);
    return NextResponse.json({
      dashboard,
      config: state.config,
      meiosPagamento: state.meiosPagamento,
    });
  } catch (err) {
    console.error("GET /api/dashboard error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao carregar dashboard" },
      { status: 500 }
    );
  }
}

const patchConfigSchema = z.object({
  modoCompetencia: z.enum(["AUTO", "MANUAL"]).optional(),
  competenciaManualPagar: z.string().nullable().optional(),
  competenciaManualFatura: z.string().nullable().optional(),
  dataBaseSimulacao: z.string().nullable().optional(),
  tetoAvulsosPadrao: z.number().min(100).max(5000).optional(),
  salarioRecebidoCompetencia: z
    .object({
      competencia: z.string(),
      recebido: z.boolean(),
    })
    .optional(),
});

export async function PATCH(req: NextRequest) {
  try {
    const body = patchConfigSchema.parse(await req.json());
    const repo = getRepository();

    if (body.salarioRecebidoCompetencia) {
      await repo.updateRendaMensal(body.salarioRecebidoCompetencia.competencia, {
        salarioRecebido: body.salarioRecebidoCompetencia.recebido,
      });
    }

    const configPatch: Record<string, unknown> = {};
    if (body.modoCompetencia !== undefined) configPatch.modoCompetencia = body.modoCompetencia;
    if (body.competenciaManualPagar !== undefined)
      configPatch.competenciaManualPagar = body.competenciaManualPagar;
    if (body.competenciaManualFatura !== undefined)
      configPatch.competenciaManualFatura = body.competenciaManualFatura;
    if (body.dataBaseSimulacao !== undefined)
      configPatch.dataBaseSimulacao = body.dataBaseSimulacao;
    if (body.tetoAvulsosPadrao !== undefined)
      configPatch.tetoAvulsosPadrao = body.tetoAvulsosPadrao;

    if (Object.keys(configPatch).length > 0) {
      await repo.updateConfig(configPatch);
    }

    const state = await repo.getFullState();
    return NextResponse.json({
      dashboard: computeDashboard(state),
      config: state.config,
    });
  } catch (err) {
    console.error("PATCH /api/dashboard error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao atualizar configurações" },
      { status: 400 }
    );
  }
}
