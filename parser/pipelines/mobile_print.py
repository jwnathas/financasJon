from __future__ import annotations

import re
from pathlib import Path
from typing import Literal, Optional

from PIL import Image

from parser.engines.ocr_engine import (
    GeminiVisionEngine,
    RapidOcrEngine,
    cluster_spans_into_lines,
)
from parser.pipelines.text_utils import parse_brl_amount, parse_pt_date_header
from parser.schemas import (
    InvoiceMetadata,
    ParsedDocument,
    ParsedItem,
    ValidationReport,
)


CHANNEL_PATTERNS = (
    "cartão físico",
    "cartao fisico",
    "cartão virtual",
    "cartao virtual",
    "apple pay",
    "google pay",
    "samsung pay",
    "pagamento por aproximação",
)

AMOUNT_INSTALLMENT_RE = re.compile(
    r"R\$\s*([\d.]+,\d{2})(?:\s+em\s+(\d{1,2})\s*x)?", re.IGNORECASE
)


def _is_channel_line(text: str) -> bool:
    low = text.strip().lower()
    return any(p in low for p in CHANNEL_PATTERNS)


def parse_mobile_screenshot(
    image_path: Path,
    ref_date_iso: str = "2026-12-28",
    cartao_final: str = "5222",
    prefer_engine: Literal["auto", "rapidocr", "gemini"] = "auto",
) -> ParsedDocument:
    """
    Parser para prints mobile da timeline do app Itaú Cartões (ex.: 20-24 dezembro.jpeg, 25-28 dezembro.jpeg).
    Reconhece cabeçalhos de data em português ('Hoje, 28 de dezembro', '24 de dezembro'),
    canal ('Cartão físico', 'Apple pay'), estabelecimento e valores à vista ou 'em Nx' (calculando valor da parcela).
    """
    img = Image.open(image_path).convert("RGB")
    w, h = img.size

    if prefer_engine == "gemini" and GeminiVisionEngine.is_available():
        gem = _try_gemini_print(img, image_path.name, ref_date_iso, cartao_final)
        if gem is not None:
            return gem

    # Ignora ícones à esquerda (x < 12%) e setas '>' à direita (x > 92%), mas preserva cabeçalhos de data (x >= 0)
    spans = RapidOcrEngine.extract_spans(img)
    filtered_spans = [
        sp
        for sp in spans
        if sp.x0 < w * 0.90 and not (sp.text.strip() in (">", "›", "»", "⇌", "⇄"))
    ]
    lines = cluster_spans_into_lines(filtered_spans)

    items: list[ParsedItem] = []
    current_date_iso: Optional[str] = None
    pending_channel: Optional[str] = None
    pending_desc: Optional[str] = None
    pending_scores: list[float] = []

    for line in lines:
        txt = " ".join(sp.text for sp in line).strip()
        if not txt:
            continue
        conf = sum(sp.score for sp in line) / len(line)

        # 1. Cabeçalho de data ("Hoje, 28 de dezembro", "24 de dezembro")
        parsed_date = parse_pt_date_header(txt, ref_date_iso)
        if parsed_date:
            current_date_iso = parsed_date
            pending_channel = None
            pending_desc = None
            pending_scores = []
            continue

        # 2. Linha de canal ("Cartão físico", "Apple pay")
        if _is_channel_line(txt):
            pending_channel = txt
            pending_desc = None
            pending_scores = [conf]
            continue

        # 3. Linha de valor ("R$ 570,30 em 5x" ou "R$ 106,15")
        m_amt = AMOUNT_INSTALLMENT_RE.search(txt)
        if m_amt:
            total_val = parse_brl_amount(m_amt.group(1))
            parcelas = int(m_amt.group(2)) if m_amt.group(2) else None
            if total_val is not None and pending_desc:
                if parcelas and parcelas > 1:
                    valor_mensal = round(total_val / parcelas, 2)
                    valor_total_compra = total_val
                    p_atual = 1
                else:
                    valor_mensal = total_val
                    valor_total_compra = None
                    p_atual = None

                avg_conf = round(
                    sum([*pending_scores, conf]) / (len(pending_scores) + 1), 4
                )
                items.append(
                    ParsedItem(
                        secao="PRINT_APP",
                        cartao_final=cartao_final,
                        data_compra=current_date_iso or ref_date_iso,
                        data_raw=(
                            f"{current_date_iso[8:10]}/{current_date_iso[5:7]}"
                            if current_date_iso
                            else None
                        ),
                        descricao=pending_desc.strip(),
                        canal_pagamento=pending_channel,
                        valor_brl=valor_mensal,
                        valor_total_compra=valor_total_compra,
                        parcela_atual=p_atual,
                        total_parcelas=parcelas,
                        confianca_ocr=avg_conf,
                    )
                )
            pending_channel = None
            pending_desc = None
            pending_scores = []
            continue

        # 4. Descrição do estabelecimento (linha entre canal e valor)
        if pending_desc is None:
            pending_desc = txt
            pending_scores.append(conf)
        else:
            # Descrição quebrada em 2 linhas
            pending_desc = f"{pending_desc} {txt}".strip()
            pending_scores.append(conf)

    total_soma = round(sum(i.valor_brl for i in items), 2)
    avisos: list[str] = []
    for item in items:
        if item.data_compra and item.data_compra.endswith("-21"):
            avisos.append(
                f"Compra no dia de fechamento (21): {item.descricao} (R$ {item.valor_brl:.2f}) — confirme se é pós-fechamento."
            )

    return ParsedDocument(
        tipo_origem="PRINT_MOBILE",
        nome_arquivo=image_path.name,
        motor_extracao="RAPIDOCR",
        paginas_processadas=1,
        metadata=InvoiceMetadata(),
        itens=items,
        validacao=ValidationReport(
            valido_geral=len(items) > 0,
            total_fatura_declarado=None,
            total_extraido_soma=total_soma,
            divergencia_total=0.0,
            avisos=avisos,
        ),
    )


def _try_gemini_print(
    img: Image.Image, filename: str, ref_iso: str, cartao_final: str
) -> Optional[ParsedDocument]:
    prompt = (
        f"Extraia todas as compras deste print mobile do app Itaú (data de referência {ref_iso}) em JSON: "
        "{itens: [{data_compra (YYYY-MM-DD), canal_pagamento, descricao, valor_total_brl (float), total_parcelas (int ou null)}]}."
    )
    try:
        data = GeminiVisionEngine.extract_structured_json([img], prompt)
        if not data or "itens" not in data:
            return None
        items: list[ParsedItem] = []
        for raw in data["itens"]:
            total = round(float(raw["valor_total_brl"]), 2)
            parcelas = raw.get("total_parcelas")
            valor_brl = round(total / parcelas, 2) if parcelas and parcelas > 1 else total
            items.append(
                ParsedItem(
                    secao="PRINT_APP",
                    cartao_final=cartao_final,
                    data_compra=raw.get("data_compra") or ref_iso,
                    descricao=str(raw.get("descricao", "")).strip(),
                    canal_pagamento=raw.get("canal_pagamento"),
                    valor_brl=valor_brl,
                    valor_total_compra=total if parcelas and parcelas > 1 else None,
                    parcela_atual=1 if parcelas and parcelas > 1 else None,
                    total_parcelas=parcelas,
                    confianca_ocr=0.98,
                )
            )
        return ParsedDocument(
            tipo_origem="PRINT_MOBILE",
            nome_arquivo=filename,
            motor_extracao="GEMINI_VISION",
            paginas_processadas=1,
            itens=items,
            validacao=ValidationReport(
                valido_geral=len(items) > 0,
                total_extraido_soma=round(sum(i.valor_brl for i in items), 2),
                divergencia_total=0.0,
            ),
        )
    except Exception:
        return None
