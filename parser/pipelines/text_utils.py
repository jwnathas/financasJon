from __future__ import annotations

import re
from datetime import date
from typing import Optional, Tuple


BRL_NUMBER_RE = re.compile(r"(-\s*)?(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2})")
DATE_DDMM_RE = re.compile(r"\b(\d{2})/(\d{2})\b")
DATE_DDMMYYYY_RE = re.compile(r"\b(\d{2})/(\d{2})/(\d{4})\b")

MESES_PT = {
    "janeiro": 1,
    "fevereiro": 2,
    "marco": 3,
    "março": 3,
    "abril": 4,
    "maio": 5,
    "junho": 6,
    "julho": 7,
    "agosto": 8,
    "setembro": 9,
    "outubro": 10,
    "novembro": 11,
    "dezembro": 12,
}

PT_DATE_HEADER_RE = re.compile(
    r"(?:hoje\s*,\s*)?(\d{1,2})\s+de\s+([a-zçáéíóúâêôãõ]+)(?:\s+de\s+(\d{4}))?",
    re.IGNORECASE,
)


def parse_brl_amount(text: str) -> Optional[float]:
    """Converte string monetária BR ('10.739,47', '- 111,53', 'R$ 570,30') em float arredondado."""
    if not text:
        return None
    cleaned = text.strip().replace("−", "-").replace("–", "-")
    matches = list(BRL_NUMBER_RE.finditer(cleaned))
    if not matches:
        return None
    m = matches[-1]
    neg = bool(m.group(1))
    num_str = m.group(2).replace(".", "").replace(",", ".")
    try:
        val = round(float(num_str), 2)
        return -val if neg else val
    except ValueError:
        return None


def parse_ddmmyyyy_to_iso(text: str) -> Optional[str]:
    m = DATE_DDMMYYYY_RE.search(text)
    if not m:
        return None
    d, mo, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
    if 1 <= mo <= 12 and 1 <= d <= 31:
        return f"{y:04d}-{mo:02d}-{d:02d}"
    return None


def resolve_ddmm_to_iso(ddmm: str, ref_iso: str) -> Optional[str]:
    """Resolve DD/MM para YYYY-MM-DD usando a data de emissão/referência (evita virada errada de ano)."""
    m = DATE_DDMM_RE.search(ddmm)
    if not m:
        return None
    day, month = int(m.group(1)), int(m.group(2))
    if not (1 <= month <= 12 and 1 <= day <= 31):
        return None

    ref_y, ref_m, _ = [int(x) for x in ref_iso[:10].split("-")]
    year = ref_y
    # Se a fatura é de Jan/2027 (ref_m=1) e a compra foi em Nov/Dez (month >= 11), pertence ao ano anterior
    if month > ref_m + 1:
        year = ref_y - 1
    try:
        return date(year, month, day).isoformat()
    except ValueError:
        return None


def parse_pt_date_header(text: str, ref_iso: str) -> Optional[str]:
    """Converte 'Hoje, 28 de dezembro' ou '24 de dezembro' em '2026-12-28'."""
    m = PT_DATE_HEADER_RE.search(text.strip())
    if not m:
        return None
    day = int(m.group(1))
    month_name = m.group(2).lower()
    month = MESES_PT.get(month_name)
    if not month:
        return None
    ref_y, ref_m, _ = [int(x) for x in ref_iso[:10].split("-")]
    if m.group(3):
        year = int(m.group(3))
    else:
        year = ref_y - 1 if month > ref_m + 1 else ref_y
    try:
        return date(year, month, day).isoformat()
    except ValueError:
        return None


# Padrões de parcela na fatura Itaú:
# 1) 'MAPFRE*pcl3de10' -> (3, 10)
# 2) 'TikTok Shop *ANDRE04/05' ou 'LOJAS LEAL 10/10' -> (4, 5) / (10, 10)
INSTALLMENT_PCL_RE = re.compile(r"pcl\s*(\d{1,2})\s*de\s*(\d{1,2})\b", re.IGNORECASE)
INSTALLMENT_SLASH_RE = re.compile(r"(\d{2})/(\d{2})\s*$")


def extract_installment_from_desc(desc: str) -> Tuple[str, Optional[int], Optional[int]]:
    """Extrai (descricao_limpa, parcela_atual, total_parcelas) de uma descrição Itaú."""
    clean = re.sub(r"\s+", " ", desc).strip()

    m_pcl = INSTALLMENT_PCL_RE.search(clean)
    if m_pcl:
        cur, tot = int(m_pcl.group(1)), int(m_pcl.group(2))
        if 1 <= cur <= tot <= 48:
            return clean, cur, tot

    m_slash = INSTALLMENT_SLASH_RE.search(clean)
    if m_slash:
        cur, tot = int(m_slash.group(1)), int(m_slash.group(2))
        if 1 <= cur <= tot <= 48:
            base_desc = clean[: m_slash.start()].strip()
            return (base_desc or clean), cur, tot

    return clean, None, None


def clean_leading_icon_noise(text: str) -> str:
    """Remove artefatos OCR comuns dos ícones Itaú à esquerda da data (@, ))), [], etc.)."""
    t = text.strip()
    t = re.sub(r"^[^0-9A-Za-zÀ-ÿ-]+", "", t)
    # Remove prefixo solto antes de DD/MM (ex.: '0 23/08', 'D 14/09', '@06/10')
    m = re.match(r"^[A-Za-z0-9@()\[\]|]{1,3}\s*(\d{2}/\d{2}\b.*)$", t)
    if m:
        return m.group(1).strip()
    return t
