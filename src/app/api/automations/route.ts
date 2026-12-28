import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getRepository } from "@/lib/repositories/sqlite-repository";
import {
  runCloseDay22,
  runConsolidateDay6,
  runUpdateEurRate,
} from "@/lib/domain/automations";

export async function GET() {
  try {
    const repo = getRepository();
    const [state, cotacoes, execucoes] = await Promise.all([
      repo.getFullState(),
      repo.listCotacoes(20),
      repo.listAutomacaoExecucoes(25),
    ]);
    return NextResponse.json({
      config: state.config,
      historicoMensal: state.historicoMensal,
      cotacoes,
      execucoes,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao carregar histórico/automações" },
      { status: 500 }
    );
  }
}

const runAutomationSchema = z.discriminatedUnion("job", [
  z.object({
    job: z.literal("COTACAO_EUR"),
    manualComercial: z.number().positive().optional(),
    spreadIofPct: z.number().min(0).max(0.25).optional(),
  }),
  z.object({
    job: z.literal("FECHAMENTO_DIA_22"),
    overrideDate: z.string().optional(),
  }),
  z.object({
    job: z.literal("CONSOLIDACAO_DIA_6"),
    overrideDate: z.string().optional(),
  }),
]);

export async function POST(req: NextRequest) {
  try {
    const payload = runAutomationSchema.parse(await req.json());
    const repo = getRepository();

    let result: unknown;
    if (payload.job === "COTACAO_EUR") {
      result = await runUpdateEurRate(repo, {
        manualComercial: payload.manualComercial,
        spreadIofPct: payload.spreadIofPct,
      });
    } else if (payload.job === "FECHAMENTO_DIA_22") {
      result = await runCloseDay22(repo, payload.overrideDate);
    } else {
      result = await runConsolidateDay6(repo, payload.overrideDate);
    }

    const [state, cotacoes, execucoes] = await Promise.all([
      repo.getFullState(),
      repo.listCotacoes(20),
      repo.listAutomacaoExecucoes(25),
    ]);

    return NextResponse.json({
      ok: true,
      result,
      config: state.config,
      historicoMensal: state.historicoMensal,
      cotacoes,
      execucoes,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao executar automação" },
      { status: 400 }
    );
  }
}
