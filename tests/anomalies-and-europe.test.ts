import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createFinOpsDb } from "@/lib/db/client";
import { seedDatabase } from "@/lib/db/seed";
import { SqliteFinOpsRepository } from "@/lib/repositories/sqlite-repository";
import { computeEuropeTrip } from "@/lib/domain/europe-trip";
import { auditParsedImport, findBestMatchingConta } from "@/lib/domain/anomalies";

describe("Módulo Viagem Europa 2027 & Auditor de Anomalias", () => {
  let repo: SqliteFinOpsRepository;
  let closeClient: () => void;

  beforeEach(async () => {
    const { client, db } = createFinOpsDb(":memory:");
    closeClient = () => client.close();
    await seedDatabase(db, client, { reset: true });
    repo = new SqliteFinOpsRepository(db, client);
  });

  afterEach(() => {
    closeClient();
  });

  it("calcula Viagem Europa 2027 (Dupla vs Solo, 100k pontos LATAM/Azul e veredito automático)", async () => {
    const state = await repo.getFullState();

    // Base DUPLA sem milhas
    const dupla = computeEuropeTrip(state, { modoViagem: "DUPLA", programaMilhas: "NENHUM" });
    expect(dupla.totalOrcadoBrutoBrl).toBe(18963.32);
    expect(dupla.caixaProjetadoEmbarqueBrl).toBe(7591.5);
    expect(dupla.caixaProjetadoDez27Brl).toBe(21492.72);
    expect(dupla.veredito.codigo).toBe("INSUFICIENTE_VER_DEZ27");

    // Modo SOLO eleva hospedagem (fator 1.65)
    const solo = computeEuropeTrip(state, { modoViagem: "SOLO", programaMilhas: "NENHUM" });
    expect(solo.totalOrcadoBrutoBrl).toBeGreaterThan(dupla.totalOrcadoBrutoBrl);

    // Simulador 100.000 pontos Itaú: LATAM +25% (125k) vs Azul +80% (180k)
    const comLatam = computeEuropeTrip(state, {
      modoViagem: "DUPLA",
      programaMilhas: "LATAM_PASS",
    });
    expect(comLatam.simulacaoPontos.latamPass.milhasResultantes).toBe(125000);
    expect(comLatam.simulacaoPontos.azul.milhasResultantes).toBe(180000);
    expect(comLatam.abatimentoPontosBrl).toBe(3375); // 125 * 27
    expect(comLatam.metaLiquidaDinheiroBrl).toBe(15588.32);
  });

  it("detecta assinatura duplicada, aumento de valor, encargos inesperados e calcula Pix Ana Jéssica", async () => {
    const state = await repo.getFullState();

    const audit = auditParsedImport({
      state,
      competenciaAlvo: "2027-01-01",
      tipoOrigem: "PDF_ITAU",
      divergenciaValidacao: 0,
      itens: [
        // Duplicidade Netflix no cartão 8605
        {
          secao: "NACIONAL",
          cartaoFinal: "8605",
          dataCompra: "2026-12-05",
          descricao: "NETFLIX.COM",
          valorBrl: 25.9,
        },
        {
          secao: "NACIONAL",
          cartaoFinal: "8605",
          dataCompra: "2026-12-07",
          descricao: "NETFLIX ENTRETENIMENTO",
          valorBrl: 25.9,
        },
        // Valor combinado Lojas Leal (118.51 na fatura -> 48.99 pro Jonathas)
        {
          secao: "NACIONAL",
          cartaoFinal: "8605",
          dataCompra: "2026-03-08",
          descricao: "LOJAS LEAL",
          valorBrl: 118.51,
          parcelaAtual: 10,
          totalParcelas: 10,
        },
        // Aumento de valor no Google One (23.99 -> 29.99)
        {
          secao: "NACIONAL",
          cartaoFinal: "5222",
          dataCompra: "2027-01-11",
          descricao: "Google One",
          valorBrl: 29.99,
        },
        // Encargo inesperado
        {
          secao: "ENCARGOS",
          cartaoFinal: null,
          dataCompra: "2026-12-21",
          descricao: "IOF de financiamento",
          valorBrl: 77.65,
        },
      ],
    });

    const tipos = audit.anomalias.map((a) => a.tipo);
    expect(tipos).toContain("ASSINATURA_DUPLICADA");
    expect(tipos).toContain("AUMENTO_VALOR");
    expect(tipos).toContain("IOF_ENCARGO_INESPERADO");
    expect(tipos).toContain("PARCELA_ENCERRADA_COBRADA"); // Lojas Leal encerrou em Dez/26 (idx 0) e foi cobrada em Jan/27!

    // Pix Ana Jéssica: 25.90 (1x Netflix) + 48.99 (Lojas Leal combinado) + 29.99 (Google One) + 73.33 (C6)
    expect(audit.pixAnaJessicaCalculado.itauAnaJessica8605).toBe(74.89);
    expect(audit.pixAnaJessicaCalculado.itauJonathas5222).toBe(29.99);
    expect(audit.pixAnaJessicaCalculado.c6BankJonathas).toBe(73.33);
    expect(audit.pixAnaJessicaCalculado.totalPixAnaJessica).toBe(178.21);

    // Mensagens formatadas em PT-BR (sem datas ISO cruas ou ponto decimal em R$)
    for (const an of audit.anomalias) {
      expect(an.detalhes).not.toMatch(/\d{4}-\d{2}-\d{2}/);
      expect(an.detalhes).not.toMatch(/R\$\s*\d+\.\d{2}/);
    }
  });

  it("desempata contas com mesmo prefixo por proximidade de valor_mensal (MERCADO*MERCADOLIV)", async () => {
    const state = await repo.getFullState();

    const veiculos = findBestMatchingConta({
      contas: state.contas,
      cartaoCode: "ITAU_5222_JONATHAS",
      descricao: "MERCADO*MERCADOLIV",
      valorReferencia: 86.05,
      totalParcelas: 4,
    });
    const vestuario = findBestMatchingConta({
      contas: state.contas,
      cartaoCode: "ITAU_5222_JONATHAS",
      descricao: "MERCADO*MERCADOLIV",
      valorReferencia: 237.41,
      totalParcelas: 4,
    });

    expect(veiculos?.descricao).toContain("Veículos");
    expect(vestuario?.descricao).toContain("Vestuário");
  });
});
