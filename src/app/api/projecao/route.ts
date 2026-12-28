import { NextRequest, NextResponse } from "next/server";
import { getRepository } from "@/lib/repositories/sqlite-repository";
import { computeDividaMae, computeProjection } from "@/lib/domain/cashflow";

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const teto = sp.get("teto") ? Number(sp.get("teto")) : undefined;
    const parcelaMaeRaw = sp.get("parcelaMae");
    const parcelaMaeMensal =
      parcelaMaeRaw !== null && parcelaMaeRaw !== "" ? Number(parcelaMaeRaw) : null;
    const rendaExtraMensal = sp.get("rendaExtra") ? Number(sp.get("rendaExtra")) : 0;
    const mesesHorizonte = sp.get("horizonte") ? Number(sp.get("horizonte")) : 14;

    const repo = getRepository();
    const state = await repo.getFullState();

    const projection = computeProjection(state, {
      tetoAvulsos: teto,
      parcelaMaeMensal,
      rendaExtraMensal,
      mesesHorizonte,
    });

    return NextResponse.json({
      projection,
      dividaMae: computeDividaMae(state),
      config: state.config,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao calcular projeção" },
      { status: 500 }
    );
  }
}
