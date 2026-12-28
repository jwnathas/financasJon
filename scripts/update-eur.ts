import { createFinOpsDb } from "../src/lib/db/client";
import { SqliteFinOpsRepository } from "../src/lib/repositories/sqlite-repository";
import { runUpdateEurRate } from "../src/lib/domain/automations";

async function main() {
  const manualArg = process.argv.find((a) => a.startsWith("--manual="));
  const spreadArg = process.argv.find((a) => a.startsWith("--spread="));
  const manualComercial = manualArg ? Number(manualArg.split("=")[1]) : undefined;
  const spreadIofPct = spreadArg ? Number(spreadArg.split("=")[1]) : undefined;

  const { client, db } = createFinOpsDb();
  try {
    const repo = new SqliteFinOpsRepository(db, client);
    const res = await runUpdateEurRate(repo, { manualComercial, spreadIofPct });
    console.log("✅ Cotação EUR/BRL atualizada:", res);
  } finally {
    client.close();
  }
}

main().catch((err) => {
  console.error("❌ Erro na rotina de cotação EUR/BRL:", err);
  process.exit(1);
});
