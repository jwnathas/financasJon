import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getRepository } from "@/lib/repositories/sqlite-repository";
import { computeDashboard } from "@/lib/domain/cashflow";

const paymentActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("toggle_conta"),
    contaId: z.number().int().positive(),
    competencia: z.string().regex(/^\d{4}-\d{2}-01$/),
    pago: z.boolean(),
  }),
  z.object({
    action: z.literal("toggle_avulso"),
    avulsoId: z.number().int().positive(),
    pago: z.boolean(),
  }),
  z.object({
    action: z.literal("quitar_grupo"),
    competencia: z.string().regex(/^\d{4}-\d{2}-01$/),
    destinatario: z.string(),
    pago: z.boolean(),
    contaIds: z.array(z.number().int().positive()),
    avulsoIds: z.array(z.number().int().positive()),
  }),
]);

export async function POST(req: NextRequest) {
  try {
    const payload = paymentActionSchema.parse(await req.json());
    const repo = getRepository();

    if (payload.action === "toggle_conta") {
      await repo.toggleContaPagamento({
        contaId: payload.contaId,
        competencia: payload.competencia,
        pago: payload.pago,
      });
    } else if (payload.action === "toggle_avulso") {
      await repo.toggleAvulsoPagamento({
        avulsoId: payload.avulsoId,
        pago: payload.pago,
      });
    } else if (payload.action === "quitar_grupo") {
      await repo.quitarGrupoRepasse({
        competencia: payload.competencia,
        destinatario: payload.destinatario,
        pago: payload.pago,
        contaIds: payload.contaIds,
        avulsoIds: payload.avulsoIds,
      });
    }

    const state = await repo.getFullState();
    return NextResponse.json({
      ok: true,
      dashboard: computeDashboard(state),
    });
  } catch (err) {
    console.error("POST /api/pagamentos error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao registrar pagamento" },
      { status: 400 }
    );
  }
}
