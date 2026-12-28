import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getRepository } from "@/lib/repositories/sqlite-repository";
import { computeDashboard } from "@/lib/domain/cashflow";

const schema = z.object({
  parcelaId: z.number().int().positive(),
  recebido: z.boolean(),
});

export async function POST(req: NextRequest) {
  try {
    const { parcelaId, recebido } = schema.parse(await req.json());
    const repo = getRepository();
    await repo.toggleReembolsoParcela({ parcelaId, recebido });
    const state = await repo.getFullState();
    return NextResponse.json({
      ok: true,
      dashboard: computeDashboard(state),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao atualizar reembolso" },
      { status: 400 }
    );
  }
}
