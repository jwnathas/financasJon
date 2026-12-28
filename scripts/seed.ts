import fs from "fs";
import path from "path";
import { createFinOpsDb } from "../src/lib/db/client";
import { seedDatabase } from "../src/lib/db/seed";

function loadLocalEnvFiles() {
  for (const fname of [".env.local", ".env"]) {
    const full = path.resolve(process.cwd(), fname);
    if (!fs.existsSync(full)) continue;
    const lines = fs.readFileSync(full, "utf-8").split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      if (!(key in process.env)) {
        process.env[key] = val;
      }
    }
  }
}

async function main() {
  loadLocalEnvFiles();
  const reset = process.argv.includes("--reset");
  const { client, db } = createFinOpsDb();
  try {
    const result = await seedDatabase(db, client, { reset });
    if (result.seeded) {
      console.log("✅ Banco populado com sucesso:", result.counts);
    } else {
      console.log("ℹ️ Banco já possui dados. Use --reset para recriar a partir do seed auditado.");
    }
  } finally {
    client.close();
  }
}

main().catch((err) => {
  console.error("❌ Erro ao executar seed:", err);
  process.exit(1);
});
