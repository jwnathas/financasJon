import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getRepository } from "@/lib/repositories/sqlite-repository";
import { computeDashboard, computeDividaMae } from "@/lib/domain/cashflow";

const schema = z.object({
  parcelaId: z.number().int().positive(),
  pago: z.boolean(),
  valorPago: z.number().positive().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const payload = schema.parse(await req.json());
    const repo = getRepository();
    await repo.toggleDividaMaeParcela(payload);
    const state = await repo.getFullState();
    return NextResponse.json({
      ok: true,
      dividaMae: computeDividaMae(state),
      dashboard: computeDashboard(state),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao atualizar parcela da mãe" },
      { status: 400 }
    );
  }
}
