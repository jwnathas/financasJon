import { defineConfig } from "drizzle-kit";

const dbUrl = (process.env.DATABASE_URL || "file:./data/finops.db").trim();
const isTurso =
  dbUrl.startsWith("libsql://") ||
  dbUrl.startsWith("https://") ||
  dbUrl.startsWith("http://");

export default defineConfig({
  schema: "./src/lib/db/schema.ts",
  out: "./drizzle",
  dialect: isTurso ? "turso" : "sqlite",
  dbCredentials: isTurso
    ? {
        url: dbUrl,
        authToken: process.env.DATABASE_AUTH_TOKEN,
      }
    : {
        url: dbUrl,
      },
});
