import { createClient, type Client } from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import path from "path";
import fs from "fs";
import * as schema from "./schema";

export type FinOpsDb = LibSQLDatabase<typeof schema>;

const globalForDb = globalThis as unknown as {
  __finopsClient?: Client;
  __finopsDb?: FinOpsDb;
};

export function resolveDatabaseUrl(customUrl?: string): string {
  const url = (customUrl || process.env.DATABASE_URL || "file:./data/finops.db").trim();
  if (url === ":memory:") return url;
  if (url.startsWith("libsql://") || url.startsWith("https://") || url.startsWith("http://")) {
    return url;
  }
  if (url.startsWith("file:")) {
    const rawPath = url.slice("file:".length);
    const absPath = path.isAbsolute(rawPath)
      ? rawPath
      : path.resolve(process.cwd(), rawPath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    return `file:${absPath.replace(/\\/g, "/")}`;
  }
  return url;
}

export function createFinOpsDb(
  customUrl?: string,
  customAuthToken?: string
): { client: Client; db: FinOpsDb } {
  const url = resolveDatabaseUrl(customUrl);
  const isRemote =
    url.startsWith("libsql://") || url.startsWith("https://") || url.startsWith("http://");
  const authToken = isRemote
    ? (customAuthToken || process.env.DATABASE_AUTH_TOKEN || undefined)
    : undefined;
  const client = createClient({ url, authToken });
  const db = drizzle(client, { schema });
  return { client, db };
}

export function getDb(): FinOpsDb {
  if (!globalForDb.__finopsDb) {
    const { client, db } = createFinOpsDb();
    globalForDb.__finopsClient = client;
    globalForDb.__finopsDb = db;
  }
  return globalForDb.__finopsDb;
}

export function getLibsqlClient(): Client {
  if (!globalForDb.__finopsClient) {
    getDb();
  }
  return globalForDb.__finopsClient!;
}

/**
 * Garante que todas as tabelas existem no banco SQLite (útil para bancos :memory: em testes
 * e bootstrap inicial sem exigir passo manual extra).
 */
export async function ensureSchema(client: Client): Promise<void> {
  const statements = [
    `PRAGMA foreign_keys = ON;`,
    `CREATE TABLE IF NOT EXISTS configuracoes (
      id INTEGER PRIMARY KEY,
      schema_version TEXT NOT NULL DEFAULT '1.0.0',
      titular_sistema TEXT NOT NULL DEFAULT 'Jonathas Batista Silva',
      data_base_simulacao TEXT,
      modo_competencia TEXT NOT NULL DEFAULT 'AUTO',
      competencia_manual_pagar TEXT,
      competencia_manual_fatura TEXT,
      competencia_base_idx_0 TEXT NOT NULL DEFAULT '2026-12-01',
      dia_fechamento_fatura INTEGER NOT NULL DEFAULT 21,
      dia_virada_fatura_aberta INTEGER NOT NULL DEFAULT 22,
      dia_virada_mes_a_pagar INTEGER NOT NULL DEFAULT 6,
      renda_mensal_padrao REAL NOT NULL DEFAULT 4189.0,
      salario_liquido REAL NOT NULL DEFAULT 3189.0,
      beneficios_saldo_livre REAL NOT NULL DEFAULT 1000.0,
      teto_avulsos_padrao REAL NOT NULL DEFAULT 600.0,
      teto_avulsos_min REAL NOT NULL DEFAULT 600.0,
      teto_avulsos_max REAL NOT NULL DEFAULT 1000.0,
      revolut_limite_construido REAL NOT NULL DEFAULT 300.0,
      saldo_inicial_equivalente_dez26 REAL NOT NULL DEFAULT 2149.19,
      eur_comercial_ref REAL NOT NULL DEFAULT 6.3939,
      eur_spread_iof_pct REAL NOT NULL DEFAULT 0.026,
      eur_efetivo_ref REAL NOT NULL DEFAULT 6.56,
      eur_atualizado_em TEXT,
      eur_fonte TEXT NOT NULL DEFAULT 'MANUAL',
      pontos_itau_disponiveis INTEGER NOT NULL DEFAULT 100000,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,
    `CREATE TABLE IF NOT EXISTS meios_pagamento (
      code TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      instituicao TEXT NOT NULL,
      final_cartao TEXT,
      titular_cartao TEXT,
      destinatario_repasse TEXT NOT NULL,
      pertence_jonathas_padrao INTEGER NOT NULL DEFAULT 0,
      limite_construido REAL,
      ativo INTEGER NOT NULL DEFAULT 1
    );`,
    `CREATE TABLE IF NOT EXISTS regras_rateio (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cartao_code TEXT NOT NULL REFERENCES meios_pagamento(code),
      padrao_estabelecimento TEXT NOT NULL,
      modo_atribuicao TEXT NOT NULL,
      valor_combinado REAL,
      percentual REAL,
      limite_ocorrencias_mes INTEGER,
      observacao TEXT DEFAULT '',
      ativo INTEGER NOT NULL DEFAULT 1
    );`,
    `CREATE TABLE IF NOT EXISTS renda_mensal (
      competencia TEXT PRIMARY KEY,
      saldo_inicial_conta REAL NOT NULL DEFAULT 0.0,
      salario_liquido REAL NOT NULL DEFAULT 3189.0,
      beneficios_saldo_livre REAL NOT NULL DEFAULT 1000.0,
      outras_entradas_reembolsos REAL NOT NULL DEFAULT 0.0,
      renda_extra REAL NOT NULL DEFAULT 0.0,
      salario_recebido INTEGER NOT NULL DEFAULT 0,
      observacao TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,
    `CREATE TABLE IF NOT EXISTS importacoes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tipo_origem TEXT NOT NULL,
      nome_arquivo TEXT NOT NULL,
      sha256_arquivo TEXT NOT NULL,
      competencia_alvo TEXT NOT NULL,
      motor_extracao TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PREVIEW',
      total_fatura_declarado REAL,
      total_extraido_soma REAL NOT NULL DEFAULT 0.0,
      divergencia_validacao REAL NOT NULL DEFAULT 0.0,
      resumo_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      confirmada_em TEXT
    );`,
    `CREATE TABLE IF NOT EXISTS contas_e_parcelas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      descricao TEXT NOT NULL,
      meio_label TEXT NOT NULL,
      cartao_code TEXT NOT NULL REFERENCES meios_pagamento(code),
      destinatario TEXT NOT NULL,
      tipo TEXT NOT NULL,
      categoria TEXT NOT NULL DEFAULT 'Geral',
      valor_mensal REAL NOT NULL,
      valor_fatura_cheio REAL,
      parcela_base_dez26 INTEGER,
      total_parcelas INTEGER,
      data_compra TEXT,
      data_final TEXT,
      mes_inicio_idx INTEGER NOT NULL,
      mes_fim_idx INTEGER NOT NULL,
      dia_vencimento INTEGER,
      observacao TEXT NOT NULL DEFAULT '',
      ativo INTEGER NOT NULL DEFAULT 1,
      origem_importacao_id INTEGER REFERENCES importacoes(id),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,
    `CREATE INDEX IF NOT EXISTS idx_contas_intervalo ON contas_e_parcelas (mes_inicio_idx, mes_fim_idx, ativo);`,
    `CREATE TABLE IF NOT EXISTS pagamentos_contas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conta_id INTEGER NOT NULL REFERENCES contas_e_parcelas(id) ON DELETE CASCADE,
      competencia TEXT NOT NULL,
      pago INTEGER NOT NULL DEFAULT 0,
      valor_pago REAL NOT NULL,
      pago_em TEXT,
      lote_pagamento_id TEXT
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS uq_pagamentos_conta_comp ON pagamentos_contas (conta_id, competencia);`,
    `CREATE INDEX IF NOT EXISTS idx_pagamentos_comp ON pagamentos_contas (competencia, pago);`,
    `CREATE TABLE IF NOT EXISTS gastos_avulsos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      data_compra TEXT NOT NULL,
      descricao TEXT NOT NULL,
      categoria TEXT NOT NULL DEFAULT 'Outros',
      tipo_lancamento TEXT NOT NULL DEFAULT 'GASTO_AVULSO',
      valor REAL NOT NULL,
      ciclo_fatura TEXT NOT NULL,
      meio_label TEXT NOT NULL,
      cartao_code TEXT NOT NULL REFERENCES meios_pagamento(code),
      destinatario TEXT NOT NULL,
      pago INTEGER NOT NULL DEFAULT 0,
      pago_em TEXT,
      lote_pagamento_id TEXT,
      moeda_original TEXT,
      valor_original REAL,
      cotacao_conversao REAL,
      hash_dedup TEXT,
      origem_importacao_id INTEGER REFERENCES importacoes(id),
      observacao TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,
    `CREATE INDEX IF NOT EXISTS idx_avulsos_ciclo ON gastos_avulsos (ciclo_fatura, cartao_code);`,
    `CREATE INDEX IF NOT EXISTS idx_avulsos_dedup ON gastos_avulsos (hash_dedup);`,
    `CREATE TABLE IF NOT EXISTS reembolsos_a_receber (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pessoa TEXT NOT NULL,
      referencia_conta TEXT NOT NULL,
      conta_id INTEGER REFERENCES contas_e_parcelas(id),
      valor_total REAL NOT NULL,
      valor_parcela REAL NOT NULL,
      total_parcelas INTEGER NOT NULL,
      observacao TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,
    `CREATE TABLE IF NOT EXISTS reembolsos_parcelas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reembolso_id INTEGER NOT NULL REFERENCES reembolsos_a_receber(id) ON DELETE CASCADE,
      numero_parcela INTEGER NOT NULL,
      competencia TEXT NOT NULL,
      valor REAL NOT NULL,
      recebido INTEGER NOT NULL DEFAULT 0,
      recebido_em TEXT
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS uq_reembolso_comp ON reembolsos_parcelas (reembolso_id, competencia);`,
    `CREATE TABLE IF NOT EXISTS divida_mae_config (
      id INTEGER PRIMARY KEY,
      valor_original REAL NOT NULL DEFAULT 4036.79,
      data_emprestimo TEXT NOT NULL DEFAULT '2026-11-03',
      juros_ao_mes REAL NOT NULL DEFAULT 0.0,
      observacao TEXT NOT NULL DEFAULT ''
    );`,
    `CREATE TABLE IF NOT EXISTS divida_mae_abatimentos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      data TEXT NOT NULL,
      descricao TEXT NOT NULL,
      valor REAL NOT NULL,
      conta_id INTEGER REFERENCES contas_e_parcelas(id),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,
    `CREATE TABLE IF NOT EXISTS divida_mae_parcelas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mes_ref TEXT NOT NULL UNIQUE,
      forma TEXT NOT NULL DEFAULT 'Pix',
      valor_planejado REAL NOT NULL,
      pago INTEGER NOT NULL DEFAULT 0,
      valor_pago REAL,
      pago_em TEXT,
      observacao TEXT NOT NULL DEFAULT ''
    );`,
    `CREATE TABLE IF NOT EXISTS viagem_europa_config (
      id INTEGER PRIMARY KEY,
      modo_viagem TEXT NOT NULL DEFAULT 'DUPLA',
      meta_individual_brl REAL NOT NULL DEFAULT 18963.32,
      reserva_separada_brl REAL NOT NULL DEFAULT 0.0,
      data_embarque TEXT NOT NULL DEFAULT '2027-07-01',
      programa_milhas TEXT NOT NULL DEFAULT 'NENHUM',
      pontos_usar INTEGER NOT NULL DEFAULT 100000,
      bonus_latam_pct REAL NOT NULL DEFAULT 0.25,
      bonus_azul_pct REAL NOT NULL DEFAULT 0.8,
      valor_milheiro_latam REAL NOT NULL DEFAULT 27.0,
      valor_milheiro_azul REAL NOT NULL DEFAULT 17.5,
      abatimento_pontos_itau_brl REAL NOT NULL DEFAULT 0.0,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,
    `CREATE TABLE IF NOT EXISTS viagem_europa_itens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item TEXT NOT NULL,
      categoria TEXT NOT NULL,
      orcado_brl_base REAL NOT NULL,
      base_eur REAL NOT NULL,
      indexado_eur INTEGER NOT NULL DEFAULT 1,
      compartilhavel_dupla INTEGER NOT NULL DEFAULT 0,
      fator_solo REAL NOT NULL DEFAULT 1.0,
      pago_brl REAL NOT NULL DEFAULT 0.0,
      status TEXT NOT NULL DEFAULT 'PENDENTE',
      mes_alvo TEXT NOT NULL,
      observacao TEXT NOT NULL DEFAULT ''
    );`,
    `CREATE TABLE IF NOT EXISTS historico_mensal (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      competencia TEXT NOT NULL UNIQUE,
      fechado_em TEXT NOT NULL,
      disponivel_mes REAL NOT NULL,
      total_contas_mes REAL NOT NULL,
      total_pago REAL NOT NULL,
      saldo_devedor_restante REAL NOT NULL,
      repasse_ana_jessica REAL NOT NULL,
      boletos_revolut_outros REAL NOT NULL,
      reembolso_mae REAL NOT NULL,
      sobra_mes REAL NOT NULL,
      status_pagamento TEXT NOT NULL,
      origem TEXT NOT NULL,
      observacao TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,
    `CREATE TABLE IF NOT EXISTS importacao_itens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      importacao_id INTEGER NOT NULL REFERENCES importacoes(id) ON DELETE CASCADE,
      secao TEXT NOT NULL,
      cartao_final TEXT,
      cartao_code TEXT,
      data_compra TEXT,
      descricao TEXT NOT NULL,
      categoria_fatura TEXT,
      valor_brl REAL NOT NULL,
      valor_total_compra REAL,
      valor_original_moeda REAL,
      moeda_original TEXT,
      parcela_atual INTEGER,
      total_parcelas INTEGER,
      atribuido_jonathas INTEGER NOT NULL DEFAULT 0,
      valor_jonathas REAL NOT NULL DEFAULT 0.0,
      acao_sugerida TEXT NOT NULL,
      selecionado INTEGER NOT NULL DEFAULT 1,
      confianca_ocr REAL NOT NULL DEFAULT 1.0
    );`,
    `CREATE TABLE IF NOT EXISTS anomalias_auditoria (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      importacao_id INTEGER NOT NULL REFERENCES importacoes(id) ON DELETE CASCADE,
      severidade TEXT NOT NULL,
      tipo TEXT NOT NULL,
      titulo TEXT NOT NULL,
      detalhes TEXT NOT NULL,
      valor_impacto REAL,
      resolvida INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,
    `CREATE TABLE IF NOT EXISTS cotacoes_historico (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      par TEXT NOT NULL DEFAULT 'EUR_BRL',
      taxa_comercial REAL NOT NULL,
      spread_iof_pct REAL NOT NULL,
      taxa_efetiva REAL NOT NULL,
      fonte TEXT NOT NULL,
      coletado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,
    `CREATE TABLE IF NOT EXISTS automacao_execucoes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job TEXT NOT NULL,
      competencia_ref TEXT,
      status TEXT NOT NULL,
      detalhes_json TEXT NOT NULL DEFAULT '{}',
      executado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,
  ];

  for (const stmt of statements) {
    await client.execute(stmt);
  }
}
