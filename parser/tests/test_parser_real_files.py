from __future__ import annotations

from pathlib import Path

import pytest

from parser.cli import parse_file
from parser.engines.pdf_extractor import probe_pdf_native_text


ROOT = Path(__file__).resolve().parents[2]
RAW_DIR = ROOT / "raw"
PDF_SAMPLE = RAW_DIR / "Caixa de Entrada - Ana Jéssica - Outlook.pdf"
PRINT_20_24 = RAW_DIR / "20-24 dezembro.jpeg"
PRINT_25_28 = RAW_DIR / "25-28 dezembro.jpeg"


@pytest.mark.skipif(not PDF_SAMPLE.exists(), reason="PDF real não encontrado em raw/")
def test_pdf_detects_rasterized_and_reconciles_itau_invoice() -> None:
    # 1. Confirma que o PDF impresso do Outlook Web é detectado como imagem (sem texto nativo suficiente)
    is_native, texts = probe_pdf_native_text(PDF_SAMPLE)
    assert is_native is False
    assert len(texts) == 6

    # 2. Executa o parser completo com RapidOCR + split 2 colunas
    doc = parse_file(PDF_SAMPLE, mode="pdf", ref_date="2026-12-28")
    assert doc.tipo_origem == "PDF_ITAU"
    assert doc.motor_extracao == "RAPIDOCR"
    assert doc.paginas_processadas == 6

    # 3. Metadados da página 1
    assert doc.metadata.total_fatura_declarado == pytest.approx(20460.29, abs=0.02)
    assert doc.metadata.lancamentos_atuais_declarado == pytest.approx(20382.64, abs=0.02)

    # 4. Cartões identificados (8605, 5222, 2877 e 8486)
    cartoes = {s.cartao_final: s for s in doc.validacao.subtotais_cartoes}
    assert "8605" in cartoes
    assert "5222" in cartoes
    assert "2877" in cartoes

    # Cartão 5222 (Jonathas): subtotal declarado R$ 4.008,74 e reconciliação exata
    c5222 = cartoes["5222"]
    assert c5222.subtotal_declarado == pytest.approx(4008.74, abs=0.02)
    assert c5222.soma_extraida == pytest.approx(4008.74, abs=0.05)

    # Internacional + IOF (LETICIA C G US$ 25 -> R$ 151,75 + IOF R$ 5,34)
    inter = [i for i in doc.itens if i.secao == "INTERNACIONAL"]
    iof = [i for i in doc.itens if i.secao == "IOF"]
    assert len(inter) >= 1
    assert any(abs(i.valor_brl - 151.75) < 0.05 for i in inter)
    assert any(abs(i.valor_brl - 5.34) < 0.05 for i in iof)

    # Estornos negativos no cartão 5222 (ex.: -111,53 EBN*TIKTOK SH)
    estornos_5222 = [
        i for i in doc.itens if i.secao == "NACIONAL" and i.cartao_final == "5222" and i.valor_brl < 0
    ]
    assert any(abs(i.valor_brl + 111.53) < 0.05 for i in estornos_5222)

    # Quadro "Compras parceladas - próximas faturas"
    prox = [i for i in doc.itens if i.secao == "PROXIMAS_FATURAS"]
    assert len(prox) >= 20
    assert doc.validacao.proximas_faturas.proxima_fatura_declarado == pytest.approx(
        13718.71, abs=0.05
    )

    # Validação geral da reconciliação
    assert abs(doc.validacao.divergencia_total) <= 0.05, (
        f"Divergência encontrada: {doc.validacao.divergencia_total} | avisos={doc.validacao.avisos}"
    )


@pytest.mark.skipif(not PRINT_20_24.exists(), reason="Print 20-24 dezembro não encontrado em raw/")
def test_mobile_print_20_24_dezembro() -> None:
    doc = parse_file(PRINT_20_24, mode="screenshot", ref_date="2026-12-28")
    assert doc.tipo_origem == "PRINT_MOBILE"
    assert len(doc.itens) == 6

    valores = sorted(round(i.valor_brl, 2) for i in doc.itens)
    assert valores == [19.17, 24.49, 73.22, 78.04, 88.99, 117.14]

    # Confirma datas corretas (20, 21, 22, 24 de dezembro)
    datas = {i.data_compra for i in doc.itens}
    assert {"2026-12-20", "2026-12-21", "2026-12-22", "2026-12-24"}.issubset(datas)


@pytest.mark.skipif(not PRINT_25_28.exists(), reason="Print 25-28 dezembro não encontrado em raw/")
def test_mobile_print_25_28_dezembro() -> None:
    doc = parse_file(PRINT_25_28, mode="screenshot", ref_date="2026-12-28")
    assert doc.tipo_origem == "PRINT_MOBILE"
    assert len(doc.itens) == 7

    # Confirma compras parceladas extraídas com valor mensal = total / parcelas
    by_desc = {i.descricao.lower(): i for i in doc.itens}

    ml = next(v for k, v in by_desc.items() if "someway" in k)
    assert ml.total_parcelas == 5
    assert ml.valor_total_compra == pytest.approx(570.30, abs=0.01)
    assert ml.valor_brl == pytest.approx(114.06, abs=0.01)
    assert ml.data_compra == "2026-12-28"

    genera = next(v for k, v in by_desc.items() if "genera" in k)
    assert genera.total_parcelas == 4
    assert genera.valor_total_compra == pytest.approx(346.50, abs=0.01)
    assert genera.valor_brl == pytest.approx(86.63, abs=0.01)

    mirante = next(v for k, v in by_desc.items() if "mirante" in k)
    assert mirante.total_parcelas is None
    assert mirante.valor_brl == pytest.approx(106.15, abs=0.01)
    assert mirante.canal_pagamento and "apple" in mirante.canal_pagamento.lower()

    tiktok = next(v for k, v in by_desc.items() if "tiktok" in k)
    assert tiktok.total_parcelas == 2
    assert tiktok.valor_total_compra == pytest.approx(149.90, abs=0.01)
    assert tiktok.valor_brl == pytest.approx(74.95, abs=0.01)
