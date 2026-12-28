import { execFile } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { promisify } from "util";
import { parseWithGeminiVisionTS } from "./gemini-vision";

const execFileAsync = promisify(execFile);

export interface PythonParsedItem {
  secao:
    | "NACIONAL"
    | "INTERNACIONAL"
    | "IOF"
    | "OUTROS"
    | "ENCARGOS"
    | "PROXIMAS_FATURAS"
    | "PRINT_APP";
  cartao_final: string | null;
  titular_cartao: string | null;
  data_compra: string | null;
  data_raw: string | null;
  descricao: string;
  categoria_fatura: string | null;
  canal_pagamento: string | null;
  valor_brl: number;
  valor_total_compra: number | null;
  valor_original_moeda: number | null;
  moeda_original: string | null;
  cotacao_conversao: number | null;
  parcela_atual: number | null;
  total_parcelas: number | null;
  confianca_ocr: number;
}

export interface PythonParsedDocument {
  tipo_origem: "PDF_ITAU" | "PRINT_MOBILE";
  nome_arquivo: string;
  motor_extracao: "NATIVE_TEXT" | "RAPIDOCR" | "GEMINI_VISION";
  paginas_processadas: number;
  metadata: {
    emissao: string | null;
    vencimento: string | null;
    previsao_prox_fechamento: string | null;
    limite_total: number | null;
    lancamentos_atuais_declarado: number | null;
    encargos_declarado: number | null;
    total_fatura_declarado: number | null;
    total_internacional_declarado: number | null;
    iof_internacional_declarado: number | null;
    total_outros_declarado: number | null;
  };
  itens: PythonParsedItem[];
  validacao: {
    valido_geral: boolean;
    total_fatura_declarado: number | null;
    total_extraido_soma: number;
    divergencia_total: number;
    subtotais_cartoes: Array<{
      cartao_final: string;
      titular: string;
      subtotal_declarado: number | null;
      soma_extraida: number;
      diferenca: number;
      valido: boolean;
      qtd_itens: number;
    }>;
    proximas_faturas: {
      proxima_fatura_declarado: number | null;
      demais_faturas_declarado: number | null;
      total_proximas_declarado: number | null;
      soma_itens_extraidos: number;
      qtd_itens: number;
    };
    avisos: string[];
  };
}

function resolveLocalPythonBin(): string | null {
  if (process.env.PYTHON_BIN && fs.existsSync(process.env.PYTHON_BIN)) {
    return process.env.PYTHON_BIN;
  }
  const winVenv = path.resolve(process.cwd(), ".venv/Scripts/python.exe");
  if (fs.existsSync(winVenv)) return winVenv;
  const unixVenv = path.resolve(process.cwd(), ".venv/bin/python");
  if (fs.existsSync(unixVenv)) return unixVenv;
  return null;
}

export async function invokePythonParser(params: {
  filePath?: string;
  fileBuffer?: Buffer;
  originalName: string;
  mode?: "auto" | "pdf" | "screenshot";
  refDate?: string;
  engine?: "auto" | "rapidocr" | "gemini";
}): Promise<PythonParsedDocument> {
  const mode = params.mode ?? "auto";
  const refDate = params.refDate ?? "2026-12-28";
  const engine = params.engine ?? "auto";
  const buffer =
    params.fileBuffer ?? (params.filePath ? fs.readFileSync(params.filePath) : undefined);

  if (!buffer) {
    throw new Error("Nenhum conteúdo de arquivo fornecido para o parser.");
  }

  // Modo 0: Se o usuário selecionou Gemini explicitamente e não há FastAPI configurado, usa Gemini TS direto
  const apiUrl = process.env.PARSER_API_URL?.trim();
  const parserToken = process.env.PARSER_API_TOKEN?.trim();
  const hasGeminiKey = Boolean(process.env.GEMINI_API_KEY?.trim());

  if (engine === "gemini" && !apiUrl && hasGeminiKey) {
    return parseWithGeminiVisionTS({
      fileBuffer: buffer,
      originalName: params.originalName,
      mode,
      refDate,
    });
  }

  // Modo 1: Serviço FastAPI remoto ou local (Hugging Face Spaces / Render / Docker Compose)
  if (apiUrl) {
    try {
      const form = new FormData();
      form.append("file", new Blob([new Uint8Array(buffer)]), params.originalName);
      form.append("mode", mode);
      form.append("ref_date", refDate);
      form.append("engine", engine);

      const headers: Record<string, string> = {};
      if (parserToken) {
        headers["X-Parser-Token"] = parserToken;
      }

      const resp = await fetch(`${apiUrl.replace(/\/$/, "")}/parse`, {
        method: "POST",
        headers,
        body: form,
        signal: AbortSignal.timeout(120_000),
      });
      if (resp.ok) {
        const doc = (await resp.json()) as PythonParsedDocument;
        doc.nome_arquivo = params.originalName;
        return doc;
      }
      if (resp.status === 401) {
        throw new Error("Falha de autenticação no serviço OCR (verifique PARSER_API_TOKEN).");
      }
    } catch (err) {
      // Se estiver em ambiente serverless sem Python local, cai para Gemini Vision TS
      if (hasGeminiKey && !resolveLocalPythonBin()) {
        return parseWithGeminiVisionTS({
          fileBuffer: buffer,
          originalName: params.originalName,
          mode,
          refDate,
        });
      }
      if (!resolveLocalPythonBin()) {
        throw err instanceof Error
          ? err
          : new Error("Serviço OCR externo inacessível e GEMINI_API_KEY não configurada.");
      }
    }
  }

  // Modo 2: CLI Python local (.venv)
  const pyBin = resolveLocalPythonBin();
  if (pyBin) {
    let targetPath = params.filePath;
    let cleanupTmp = false;
    if (!targetPath) {
      const safeName = `${Date.now()}_${params.originalName.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      targetPath = path.join(os.tmpdir(), safeName);
      fs.writeFileSync(targetPath, buffer);
      cleanupTmp = true;
    }

    try {
      const { stdout, stderr } = await execFileAsync(
        pyBin,
        [
          "-m",
          "parser.cli",
          "parse",
          targetPath,
          "--mode",
          mode,
          "--ref-date",
          refDate,
          "--engine",
          engine,
        ],
        {
          cwd: process.cwd(),
          maxBuffer: 20 * 1024 * 1024,
          timeout: 180_000,
          env: { ...process.env, PYTHONIOENCODING: "utf-8" },
        }
      );

      const trimmed = stdout.trim();
      const jsonStart = trimmed.indexOf("{");
      if (jsonStart === -1) {
        throw new Error(`Saída inválida do parser Python: ${stderr || trimmed}`);
      }
      const parsed = JSON.parse(trimmed.slice(jsonStart)) as PythonParsedDocument;
      parsed.nome_arquivo = params.originalName;
      return parsed;
    } finally {
      if (cleanupTmp && targetPath) {
        fs.rmSync(targetPath, { force: true });
      }
    }
  }

  // Modo 3: Fallback serverless puro via Gemini Vision em TypeScript (Vercel)
  if (hasGeminiKey) {
    return parseWithGeminiVisionTS({
      fileBuffer: buffer,
      originalName: params.originalName,
      mode,
      refDate,
    });
  }

  throw new Error(
    "Nenhum motor OCR disponível neste ambiente. Configure PARSER_API_URL (FastAPI Docker) ou GEMINI_API_KEY nas variáveis de ambiente."
  );
}
