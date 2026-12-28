import { createFinOpsDb } from "../src/lib/db/client";
import { SqliteFinOpsRepository } from "../src/lib/repositories/sqlite-repository";
import { runCloseDay22 } from "../src/lib/domain/automations";

async function main() {
  const dateArg = process.argv.find((a) => a.startsWith("--date="));
  const overrideDate = dateArg ? dateArg.split("=")[1] : undefined;

  const { client, db } = createFinOpsDb();
  try {
    const repo = new SqliteFinOpsRepository(db, client);
    const res = await runCloseDay22(repo, overrideDate);
    console.log("✅ Rotina de fechamento dia 22 concluída:", res);
  } finally {
    client.close();
  }
}

main().catch((err) => {
  console.error("❌ Erro na rotina de fechamento dia 22:", err);
  process.exit(1);
});
