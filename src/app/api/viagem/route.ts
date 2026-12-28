import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getRepository } from "@/lib/repositories/sqlite-repository";
import { computeEuropeTrip } from "@/lib/domain/europe-trip";

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const modo = sp.get("modo") as "SOLO" | "DUPLA" | null;
    const programa = sp.get("programa") as "NENHUM" | "LATAM_PASS" | "AZUL" | null;
    const teto = sp.get("teto") ? Number(sp.get("teto")) : undefined;

    const repo = getRepository();
    const state = await repo.getFullState();
    const viagem = computeEuropeTrip(state, {
      modoViagem: modo ?? undefined,
      programaMilhas: programa ?? undefined,
      tetoAvulsos: teto,
    });

    return NextResponse.json({
      viagem,
      viagemConfig: state.viagemEuropa.config,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao calcular Viagem Europa" },
      { status: 500 }
    );
  }
}

const patchViagemSchema = z.object({
  config: z
    .object({
      modoViagem: z.enum(["SOLO", "DUPLA"]).optional(),
      reservaSeparadaBrl: z.number().min(0).optional(),
      programaMilhas: z.enum(["NENHUM", "LATAM_PASS", "AZUL"]).optional(),
      pontosUsar: z.number().int().min(0).max(500000).optional(),
      valorMilheiroLatam: z.number().min(5).max(100).optional(),
      valorMilheiroAzul: z.number().min(5).max(100).optional(),
      dataEmbarque: z.string().optional(),
    })
    .optional(),
  item: z
    .object({
      id: z.number().int().positive(),
      pagoBrl: z.number().min(0),
      status: z.enum(["PENDENTE", "PARCIAL", "PAGO"]).optional(),
    })
    .optional(),
});

export async function PATCH(req: NextRequest) {
  try {
    const body = patchViagemSchema.parse(await req.json());
    const repo = getRepository();

    if (body.config) {
      await repo.updateViagemConfig(body.config);
    }
    if (body.item) {
      await repo.updateViagemItem(body.item.id, {
        pagoBrl: body.item.pagoBrl,
        status: body.item.status ?? (body.item.pagoBrl > 0 ? "PARCIAL" : "PENDENTE"),
      });
    }

    const state = await repo.getFullState();
    return NextResponse.json({
      ok: true,
      viagem: computeEuropeTrip(state),
      viagemConfig: state.viagemEuropa.config,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao atualizar Viagem Europa" },
      { status: 400 }
    );
  }
}
