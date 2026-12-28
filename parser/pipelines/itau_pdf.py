from __future__ import annotations

import re
from pathlib import Path
from typing import Literal, Optional

import pdfplumber
from PIL import Image

from parser.engines.ocr_engine import (
    GeminiVisionEngine,
    OcrSpan,
    RapidOcrEngine,
    cluster_spans_into_lines,
)
from parser.engines.pdf_extractor import (
    crop_two_columns,
    probe_pdf_native_text,
    render_pdf_pages,
    strip_outlook_chrome,
)
from parser.pipelines.text_utils import (
    BRL_NUMBER_RE,
    clean_leading_icon_noise,
    extract_installment_from_desc,
    parse_brl_amount,
    parse_ddmmyyyy_to_iso,
    resolve_ddmm_to_iso,
)
from parser.schemas import (
    CardSubtotalValidation,
    FutureInstallmentsSummary,
    InvoiceMetadata,
    ParsedDocument,
    ParsedItem,
    ValidationReport,
)


CARD_HEADER_RE = re.compile(
    r"([A-ZÀ-Ÿ][A-ZÀ-Ÿ\s\.]{3,}?)\s*\(\s*final\s*[:.]?\s*(\d{4})\s*\)",
    re.IGNORECASE,
)
CARD_SUBTOTAL_RE = re.compile(
    r"lan[çc]amentos\s+no\s+cart[ãa]o\s*\(\s*final\s*[:.]?\s*(\d{4})\s*\)",
    re.IGNORECASE,
)
TX_DATE_START_RE = re.compile(r"^(\d{2}/\d{2})\b\s*(.*)$")

IGNORED_HEADERS = (
    "lançamentos: compras e saques",
    "lancamentos: compras e saques",
    "data estabelecimento valor em r$",
    "data estabelecimento valor em rs",
    "data descrição valor em r$",
    "continua",
    "previsão do próximo",
    "consulte outras",
    "o pagamento obrigatório",
    "caso você pague",
    "limites de crédito",
)


def _line_text(line: list[OcrSpan]) -> str:
    return " ".join(sp.text for sp in line).strip()


def _line_confidence(line: list[OcrSpan]) -> float:
    if not line:
        return 1.0
    return round(sum(sp.score for sp in line) / len(line), 4)


def _parse_page1_metadata(lines: list[list[OcrSpan]]) -> InvoiceMetadata:
    meta = InvoiceMetadata()
    for line in lines:
        txt = _line_text(line)
        low = txt.lower()

        if "emissão:" in low or "emissao:" in low:
            meta.emissao = parse_ddmmyyyy_to_iso(txt) or meta.emissao
        if "vencimento:" in low and not meta.vencimento:
            meta.vencimento = parse_ddmmyyyy_to_iso(txt) or meta.vencimento
        if "fechamento:" in low and not meta.previsao_prox_fechamento:
            meta.previsao_prox_fechamento = (
                parse_ddmmyyyy_to_iso(txt) or meta.previsao_prox_fechamento
            )
        if "lançamentos atuais" in low or "lancamentos atuais" in low:
            val = parse_brl_amount(txt)
            if val is not None:
                meta.lancamentos_atuais_declarado = val
        if "encargos (financiamento" in low or ("encargos" in low and "morat" in low):
            val = parse_brl_amount(txt)
            if val is not None:
                meta.encargos_declarado = val
        if "total desta fatura" in low:
            val = parse_brl_amount(txt)
            if val is not None:
                meta.total_fatura_declarado = val

    # Também verifica a linha de destaque ("O total da sua fatura é: | Com vencimento em: | Limite total de crédito:")
    for i, line in enumerate(lines):
        low = _line_text(line).lower()
        if "total da sua fatura" in low and i + 1 < len(lines):
            next_txt = _line_text(lines[i + 1])
            nums = [
                parse_brl_amount(m.group(0))
                for m in BRL_NUMBER_RE.finditer(next_txt)
            ]
            valid_nums = [n for n in nums if n is not None]
            if valid_nums and meta.total_fatura_declarado is None:
                meta.total_fatura_declarado = valid_nums[0]
            if meta.vencimento is None:
                meta.vencimento = parse_ddmmyyyy_to_iso(next_txt)
            if len(valid_nums) >= 2 and meta.limite_total is None:
                meta.limite_total = max(valid_nums)

    return meta


def _split_tx_line(line: list[OcrSpan], col_width: float) -> Optional[tuple[str, str, float]]:
    """
    Separa uma linha de lançamento em (ddmm, descricao, valor_brl).
    Usa tanto regex textual quanto posição horizontal do valor na coluna direita.
    """
    full_txt = _line_text(line)
    # Remove ruído de ícone no início da linha
    cleaned = clean_leading_icon_noise(full_txt)
    m_date = TX_DATE_START_RE.match(cleaned)
    if not m_date:
        return None

    ddmm = m_date.group(1)
    rest = m_date.group(2).strip()
    if not rest:
        return None

    # Extrai valor do último token numérico BR (preferencialmente na metade direita da coluna)
    amount_matches = list(BRL_NUMBER_RE.finditer(rest))
    if not amount_matches:
        return None

    last_m = amount_matches[-1]
    val = parse_brl_amount(last_m.group(0))
    if val is None:
        return None

    desc = rest[: last_m.start()].strip()
    # Se o sinal negativo ficou solto no final da descrição (ex.: "TESOURA DE OURO -")
    if desc.endswith("-") or desc.endswith("−"):
        desc = desc[:-1].strip()
        if val > 0:
            val = -val

    # Verifica também se o span do valor está minimamente à direita (evita confundir valor dentro da descrição)
    if col_width > 0 and len(line) >= 2 and line[-1].x1 < col_width * 0.55:
        return None

    if not desc:
        return None
    return ddmm, desc, val


def _extract_pdf_column_lines(
    image: Image.Image, page_num: int
) -> list[tuple[list[list[OcrSpan]], float]]:
    """Retorna [(lines_left, width_left), (lines_right, width_right)] para páginas 2..5."""
    left_img, right_img = crop_two_columns(image, page_num)
    left_lines = cluster_spans_into_lines(RapidOcrEngine.extract_spans(left_img))
    right_lines = cluster_spans_into_lines(RapidOcrEngine.extract_spans(right_img))
    return [(left_lines, float(left_img.width)), (right_lines, float(right_img.width))]


def _parse_columns_state_machine(
    column_streams: list[tuple[list[list[OcrSpan]], float]],
    meta: InvoiceMetadata,
    ref_iso: str,
) -> tuple[
    list[ParsedItem],
    dict[str, tuple[str, Optional[float]]],
    FutureInstallmentsSummary,
]:
    """
    Máquina de estados sequencial que percorre todas as colunas das páginas 2..5 em ordem lógica.
    """
    items: list[ParsedItem] = []
    # card_final -> (titular, subtotal_declarado)
    card_registry: dict[str, tuple[str, Optional[float]]] = {}
    future_summary = FutureInstallmentsSummary()

    mode: Literal[
        "NACIONAL", "INTERNACIONAL", "OUTROS", "PROXIMAS_FATURAS", "ENCARGOS", "SKIP"
    ] = "NACIONAL"
    active_card_final: Optional[str] = None
    active_card_holder: Optional[str] = None
    last_item: Optional[ParsedItem] = None

    for lines, col_width in column_streams:
        for line in lines:
            txt = _line_text(line)
            low = txt.lower()
            conf = _line_confidence(line)

            if not txt:
                continue

            # Trocas explícitas de seção
            if "lançamentos internacionais" in low or "lancamentos internacionais" in low:
                mode = "INTERNACIONAL"
                last_item = None
                continue
            if "outros lançamentos" in low or "outros lancamentos" in low:
                mode = "OUTROS"
                last_item = None
                continue
            if "compras parceladas - próximas" in low or "compras parceladas - proximas" in low:
                mode = "PROXIMAS_FATURAS"
                last_item = None
                continue
            if "encargos cobrados nesta fatura" in low:
                mode = "ENCARGOS"
                last_item = None
                continue
            if (
                "limites de crédito" in low
                or "novo teto de juros" in low
                or "simulação de compras" in low
                or "simulação saque cash" in low
                or "fique atento aos encargos" in low
            ):
                mode = "SKIP"
                last_item = None
                continue

            if mode == "SKIP":
                continue

            # Totais de seção / cabeçalhos de cartão
            if "total dos lançamentos atuais" in low or "total dos lancamentos atuais" in low:
                val = parse_brl_amount(txt)
                if val is not None:
                    meta.lancamentos_atuais_declarado = val
                continue

            # Subtotal de cartão nacional
            m_sub = CARD_SUBTOTAL_RE.search(txt)
            if m_sub:
                final = m_sub.group(1)
                sub_val = parse_brl_amount(txt[m_sub.end() :])
                holder = card_registry.get(final, (active_card_holder or f"Cartão {final}", None))[0]
                card_registry[final] = (holder, sub_val)
                last_item = None
                continue

            # Cabeçalho de titular + cartão (ex: "JONATHAS BATISTA SILVA (final 5222)")
            m_card = CARD_HEADER_RE.search(txt)
            if m_card and not TX_DATE_START_RE.match(clean_leading_icon_noise(txt)):
                holder = re.sub(r"\s+", " ", m_card.group(1)).strip()
                final = m_card.group(2)
                active_card_final = final
                active_card_holder = holder
                if final not in card_registry and mode == "NACIONAL":
                    card_registry[final] = (holder, None)
                last_item = None
                continue

            if any(h in low for h in IGNORED_HEADERS):
                continue

            # === MODO NACIONAL ===
            if mode == "NACIONAL":
                parsed_tx = _split_tx_line(line, col_width)
                if parsed_tx:
                    ddmm, raw_desc, val = parsed_tx
                    clean_desc, p_cur, p_tot = extract_installment_from_desc(raw_desc)
                    item = ParsedItem(
                        secao="NACIONAL",
                        cartao_final=active_card_final,
                        titular_cartao=active_card_holder,
                        data_raw=ddmm,
                        data_compra=resolve_ddmm_to_iso(ddmm, ref_iso),
                        descricao=clean_desc,
                        valor_brl=val,
                        parcela_atual=p_cur,
                        total_parcelas=p_tot,
                        confianca_ocr=conf,
                    )
                    items.append(item)
                    last_item = item
                elif last_item is not None and last_item.secao == "NACIONAL":
                    # Linha secundária cinza de categoria/cidade (ex: "ALIMENTAÇÃO .BRASILIA")
                    if not BRL_NUMBER_RE.search(txt) and len(txt) <= 50:
                        last_item.categoria_fatura = txt.strip()
                continue

            # === MODO INTERNACIONAL ===
            if mode == "INTERNACIONAL":
                if "repasse de iof" in low:
                    val = parse_brl_amount(txt)
                    if val is not None:
                        meta.iof_internacional_declarado = val
                        items.append(
                            ParsedItem(
                                secao="IOF",
                                cartao_final=active_card_final,
                                titular_cartao=active_card_holder,
                                data_compra=last_item.data_compra if last_item else meta.emissao,
                                data_raw=last_item.data_raw if last_item else None,
                                descricao="Repasse de IOF Internacional",
                                valor_brl=val,
                                confianca_ocr=conf,
                            )
                        )
                    continue
                if "total lançamentos inter" in low or "total lancamentos inter" in low:
                    val = parse_brl_amount(txt)
                    if val is not None:
                        meta.total_internacional_declarado = val
                    continue
                if "total transações inter" in low or "total transacoes inter" in low:
                    continue

                parsed_tx = _split_tx_line(line, col_width)
                if parsed_tx:
                    ddmm, raw_desc, val = parsed_tx
                    item = ParsedItem(
                        secao="INTERNACIONAL",
                        cartao_final=active_card_final,
                        titular_cartao=active_card_holder,
                        data_raw=ddmm,
                        data_compra=resolve_ddmm_to_iso(ddmm, ref_iso),
                        descricao=raw_desc,
                        valor_brl=val,
                        confianca_ocr=conf,
                    )
                    items.append(item)
                    last_item = item
                elif last_item is not None and last_item.secao == "INTERNACIONAL":
                    # Linhas extras: "FORT LAUDER 25,00 USD 25,00" e "Dólar de Conversão R$ 6,07"
                    if "usd" in low or "eur" in low:
                        moeda = "USD" if "usd" in low else "EUR"
                        m_num = BRL_NUMBER_RE.search(txt)
                        last_item.moeda_original = moeda
                        if m_num:
                            last_item.valor_original_moeda = parse_brl_amount(m_num.group(0))
                    elif "convers" in low:
                        last_item.cotacao_conversao = parse_brl_amount(txt)
                continue

            # === MODO OUTROS ===
            if mode == "OUTROS":
                if "total de outros" in low:
                    val = parse_brl_amount(txt)
                    if val is not None:
                        meta.total_outros_declarado = val
                    continue
                parsed_tx = _split_tx_line(line, col_width)
                if parsed_tx:
                    ddmm, raw_desc, val = parsed_tx
                    items.append(
                        ParsedItem(
                            secao="OUTROS",
                            cartao_final=None,
                            data_raw=ddmm,
                            data_compra=resolve_ddmm_to_iso(ddmm, ref_iso),
                            descricao=raw_desc,
                            valor_brl=val,
                            confianca_ocr=conf,
                        )
                    )
                continue

            # === MODO PROXIMAS FATURAS ===
            if mode == "PROXIMAS_FATURAS":
                if "próxima fatura" in low or "proxima fatura" in low:
                    future_summary.proxima_fatura_declarado = parse_brl_amount(txt)
                    continue
                if "demais faturas" in low:
                    future_summary.demais_faturas_declarado = parse_brl_amount(txt)
                    continue
                if "total para próximas" in low or "total para proximas" in low:
                    future_summary.total_proximas_declarado = parse_brl_amount(txt)
                    mode = "SKIP"
                    continue
                parsed_tx = _split_tx_line(line, col_width)
                if parsed_tx:
                    ddmm, raw_desc, val = parsed_tx
                    clean_desc, p_cur, p_tot = extract_installment_from_desc(raw_desc)
                    items.append(
                        ParsedItem(
                            secao="PROXIMAS_FATURAS",
                            cartao_final=None,
                            data_raw=ddmm,
                            data_compra=resolve_ddmm_to_iso(ddmm, ref_iso),
                            descricao=clean_desc,
                            valor_brl=val,
                            parcela_atual=p_cur,
                            total_parcelas=p_tot,
                            confianca_ocr=conf,
                        )
                    )
                continue

            # === MODO ENCARGOS ===
            if mode == "ENCARGOS":
                if "total de encargos" in low:
                    val = parse_brl_amount(txt)
                    if val is not None:
                        meta.encargos_declarado = val
                    mode = "SKIP"
                    continue
                if "iof de financiamento" in low or "juros" in low or "multa" in low:
                    val = parse_brl_amount(txt)
                    if val is not None and val > 0:
                        items.append(
                            ParsedItem(
                                secao="ENCARGOS",
                                cartao_final=None,
                                data_compra=meta.emissao or ref_iso,
                                descricao=re.sub(r"\s*[\d.,]+%.*$", "", txt).strip(),
                                valor_brl=val,
                                confianca_ocr=conf,
                            )
                        )
                continue

    return items, card_registry, future_summary


def _build_validation(
    items: list[ParsedItem],
    card_registry: dict[str, tuple[str, Optional[float]]],
    future_summary: FutureInstallmentsSummary,
    meta: InvoiceMetadata,
) -> ValidationReport:
    avisos: list[str] = []
    subtotais: list[CardSubtotalValidation] = []

    for final, (holder, declared) in card_registry.items():
        card_items = [i for i in items if i.secao == "NACIONAL" and i.cartao_final == final]
        soma = round(sum(i.valor_brl for i in card_items), 2)
        diff = round(soma - declared, 2) if declared is not None else 0.0
        valido = declared is None or abs(diff) <= 0.01
        if not valido:
            avisos.append(
                f"Cartão final {final} ({holder}): soma extraída R$ {soma:.2f} difere do subtotal R$ {declared:.2f} (Δ R$ {diff:+.2f})."
            )
        subtotais.append(
            CardSubtotalValidation(
                cartao_final=final,
                titular=holder,
                subtotal_declarado=declared,
                soma_extraida=soma,
                diferenca=diff,
                valido=valido,
                qtd_itens=len(card_items),
            )
        )

    fut_items = [i for i in items if i.secao == "PROXIMAS_FATURAS"]
    future_summary.soma_itens_extraidos = round(sum(i.valor_brl for i in fut_items), 2)
    future_summary.qtd_itens = len(fut_items)

    soma_lancamentos = round(
        sum(
            i.valor_brl
            for i in items
            if i.secao in ("NACIONAL", "INTERNACIONAL", "IOF", "OUTROS")
        ),
        2,
    )
    soma_encargos = round(sum(i.valor_brl for i in items if i.secao == "ENCARGOS"), 2)
    total_extraido = round(soma_lancamentos + soma_encargos, 2)

    alvo_validacao = meta.total_fatura_declarado or meta.lancamentos_atuais_declarado
    if meta.total_fatura_declarado is not None:
        divergencia = round(total_extraido - meta.total_fatura_declarado, 2)
    elif meta.lancamentos_atuais_declarado is not None:
        divergencia = round(soma_lancamentos - meta.lancamentos_atuais_declarado, 2)
    else:
        divergencia = 0.0

    if abs(divergencia) > 0.01:
        avisos.append(
            f"Total extraído (R$ {total_extraido:.2f}) difere do total declarado na fatura (R$ {alvo_validacao:.2f}) em R$ {divergencia:+.2f}."
        )

    valido_geral = abs(divergencia) <= 0.01 and all(s.valido for s in subtotais)

    return ValidationReport(
        valido_geral=valido_geral,
        total_fatura_declarado=meta.total_fatura_declarado,
        total_extraido_soma=total_extraido,
        divergencia_total=divergencia,
        subtotais_cartoes=subtotais,
        proximas_faturas=future_summary,
        avisos=avisos,
    )


def _extract_native_columns(pdf_path: Path) -> tuple[list[list[OcrSpan]], list[tuple[list[list[OcrSpan]], float]]]:
    """Extração por coordenadas X/Y usando pdfplumber quando o PDF possui texto nativo."""
    p1_lines: list[list[OcrSpan]] = []
    streams: list[tuple[list[list[OcrSpan]], float]] = []

    with pdfplumber.open(str(pdf_path)) as pdf:
        for idx, page in enumerate(pdf.pages):
            words = page.extract_words() or []
            spans = [
                OcrSpan(
                    x0=float(w["x0"]),
                    y0=float(w["top"]),
                    x1=float(w["x1"]),
                    y1=float(w["bottom"]),
                    text=str(w["text"]),
                    score=1.0,
                )
                for w in words
            ]
            if idx == 0:
                p1_lines = cluster_spans_into_lines(spans, y_tolerance=4.0)
            elif idx <= 4:
                mid = float(page.width) * 0.56
                left_spans = [s for s in spans if s.x_center < mid]
                right_spans = [s for s in spans if s.x_center >= mid]
                streams.append((cluster_spans_into_lines(left_spans, y_tolerance=4.0), mid))
                streams.append(
                    (cluster_spans_into_lines(right_spans, y_tolerance=4.0), float(page.width) - mid)
                )

    return p1_lines, streams


def parse_itau_pdf(
    pdf_path: Path,
    ref_date_iso: str = "2026-12-28",
    prefer_engine: Literal["auto", "rapidocr", "gemini"] = "auto",
) -> ParsedDocument:
    """
    Pipeline completo de ingestão para faturas PDF Itaú Personnalité:
    1) Probe texto nativo (pypdf + pdfplumber)
    2) Fallback automático para pypdfium2 (300 DPI) + split 2 colunas + RapidOCR
    3) Fallback opcional Gemini Vision se GEMINI_API_KEY estiver configurada e houver divergência
    """
    is_native, _ = probe_pdf_native_text(pdf_path)

    if is_native and prefer_engine == "auto":
        p1_lines, streams = _extract_native_columns(pdf_path)
        meta = _parse_page1_metadata(p1_lines)
        ref_iso = meta.emissao or ref_date_iso
        items, card_reg, fut = _parse_columns_state_machine(streams, meta, ref_iso)
        validacao = _build_validation(items, card_reg, fut, meta)
        return ParsedDocument(
            tipo_origem="PDF_ITAU",
            nome_arquivo=pdf_path.name,
            motor_extracao="NATIVE_TEXT",
            paginas_processadas=len(streams) // 2 + 1,
            metadata=meta,
            itens=items,
            validacao=validacao,
        )

    # Pipeline OCR rasterizado
    raw_pages = render_pdf_pages(pdf_path, dpi=300)
    clean_pages = [strip_outlook_chrome(img) for img in raw_pages]

    # Página 1: Resumo da fatura
    p1_spans = RapidOcrEngine.extract_spans(clean_pages[0]) if clean_pages else []
    p1_lines = cluster_spans_into_lines(p1_spans)
    meta = _parse_page1_metadata(p1_lines)
    ref_iso = meta.emissao or ref_date_iso

    # Páginas 2..5: Lançamentos em 2 colunas (página 6 é oferta de parcelamento)
    streams: list[tuple[list[list[OcrSpan]], float]] = []
    for idx in range(1, min(len(clean_pages), 5)):
        page_num = idx + 1
        streams.extend(_extract_pdf_column_lines(clean_pages[idx], page_num))

    items, card_reg, fut = _parse_columns_state_machine(streams, meta, ref_iso)
    validacao = _build_validation(items, card_reg, fut, meta)

    # Fallback opcional para Gemini Vision se houver divergência e chave configurada
    if (
        (prefer_engine == "gemini" or not validacao.valido_geral)
        and GeminiVisionEngine.is_available()
    ):
        gemini_doc = _try_gemini_pdf_fallback(clean_pages[:5], pdf_path.name, ref_iso)
        if gemini_doc is not None and (
            prefer_engine == "gemini"
            or abs(gemini_doc.validacao.divergencia_total) < abs(validacao.divergencia_total)
        ):
            return gemini_doc

    return ParsedDocument(
        tipo_origem="PDF_ITAU",
        nome_arquivo=pdf_path.name,
        motor_extracao="RAPIDOCR",
        paginas_processadas=len(raw_pages),
        metadata=meta,
        itens=items,
        validacao=validacao,
    )


def _try_gemini_pdf_fallback(
    pages: list[Image.Image], filename: str, ref_iso: str
) -> Optional[ParsedDocument]:
    prompt = (
        "Extraia todos os lançamentos desta fatura Itaú Personnalité em JSON com as chaves: "
        "metadata {emissao, vencimento, total_fatura_declarado, lancamentos_atuais_declarado, encargos_declarado}, "
        "subtotais_cartoes [{cartao_final, titular, subtotal_declarado}], "
        "itens [{secao (NACIONAL|INTERNACIONAL|IOF|OUTROS|ENCARGOS|PROXIMAS_FATURAS), cartao_final, data_raw, descricao, valor_brl, parcela_atual, total_parcelas}]. "
        "Use números float negativos para estornos/créditos."
    )
    try:
        data = GeminiVisionEngine.extract_structured_json(pages, prompt)
        if not data or "itens" not in data:
            return None
        meta = InvoiceMetadata(**(data.get("metadata") or {}))
        items: list[ParsedItem] = []
        for raw in data.get("itens", []):
            ddmm = raw.get("data_raw")
            items.append(
                ParsedItem(
                    secao=raw.get("secao", "NACIONAL"),
                    cartao_final=raw.get("cartao_final"),
                    data_raw=ddmm,
                    data_compra=resolve_ddmm_to_iso(ddmm, ref_iso) if ddmm else None,
                    descricao=str(raw.get("descricao", "")).strip(),
                    valor_brl=round(float(raw.get("valor_brl", 0.0)), 2),
                    parcela_atual=raw.get("parcela_atual"),
                    total_parcelas=raw.get("total_parcelas"),
                    confianca_ocr=0.98,
                )
            )
        card_reg = {
            str(s["cartao_final"]): (str(s.get("titular", "")), s.get("subtotal_declarado"))
            for s in data.get("subtotais_cartoes", [])
            if s.get("cartao_final")
        }
        validacao = _build_validation(items, card_reg, FutureInstallmentsSummary(), meta)
        return ParsedDocument(
            tipo_origem="PDF_ITAU",
            nome_arquivo=filename,
            motor_extracao="GEMINI_VISION",
            paginas_processadas=len(pages),
            metadata=meta,
            itens=items,
            validacao=validacao,
        )
    except Exception:
        return None
