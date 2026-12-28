from __future__ import annotations

from pathlib import Path
from typing import Tuple

import numpy as np
import pypdf
import pypdfium2 as pdfium
from PIL import Image, ImageOps


ITAU_NATIVE_KEYWORDS = (
    "lançamentos no cartão",
    "lancamentos no cartao",
    "resumo da fatura",
    "compras parceladas",
    "lançamentos: compras e saques",
)


def probe_pdf_native_text(pdf_path: Path) -> Tuple[bool, list[str]]:
    """
    Inspeciona se o PDF possui texto nativo suficiente para parsing direto (sem OCR).
    PDFs impressos do Outlook Web têm ~180 chars/pág de cabeçalho/rodapé e 1 imagem rasterizada,
    portanto retornarão (False, page_texts).
    """
    reader = pypdf.PdfReader(str(pdf_path))
    page_texts: list[str] = []
    keyword_hits = 0

    for page in reader.pages:
        txt = (page.extract_text() or "").strip()
        page_texts.append(txt)
        low = txt.lower()
        if any(k in low for k in ITAU_NATIVE_KEYWORDS):
            keyword_hits += 1

    avg_len = sum(len(t) for t in page_texts) / max(1, len(page_texts))
    is_native = avg_len >= 350 and keyword_hits >= 1
    return is_native, page_texts


def render_pdf_pages(pdf_path: Path, dpi: int = 300) -> list[Image.Image]:
    """Rasteriza todas as páginas do PDF usando pypdfium2 a alta resolução."""
    scale = dpi / 72.0
    pdf = pdfium.PdfDocument(str(pdf_path))
    images: list[Image.Image] = []
    try:
        for i in range(len(pdf)):
            page = pdf[i]
            bitmap = page.render(scale=scale)
            pil_img = bitmap.to_pil().convert("RGB")
            images.append(pil_img)
            page.close()
    finally:
        pdf.close()
    return images


def strip_outlook_chrome(image: Image.Image) -> Image.Image:
    """Remove cabeçalho (data/título Outlook) e rodapé (URL/página) das bordas superior e inferior."""
    w, h = image.size
    top = int(h * 0.04)
    bottom = int(h * 0.955)
    return image.crop((0, top, w, bottom))


def find_two_column_split_x(image: Image.Image, page_num: int) -> int:
    """
    Detecta a calha vertical em branco entre as duas colunas de lançamentos da fatura Itaú.
    - Na página 2 há coluna lateral explicativa à esquerda, então a divisão entre as 2 colunas
      de tabela ocorre em torno de x ≈ 58% da largura.
    - Nas páginas 3, 4 e 5 a divisão ocorre em torno de x ≈ 58%–60% (pág 3/4) ou 58% (pág 5).
    Usa projeção vertical de pixels escuros na região central de conteúdo para localizar o maior
    corredor branco com precisão.
    """
    gray = np.array(ImageOps.grayscale(image))
    h, w = gray.shape

    # Analisa faixa vertical principal onde ficam as tabelas (12% a 78% da altura)
    y0 = int(h * 0.14)
    y1 = int(h * 0.72) if page_num == 2 else int(h * 0.85)
    roi = gray[y0:y1, :]

    # Pixels escuros (< 215)
    dark = (roi < 215).astype(np.int32)
    col_density = dark.sum(axis=0)

    # Busca corredor branco entre 52% e 64% da largura da página
    x_min = int(w * 0.52)
    x_max = int(w * 0.64)
    window = col_density[x_min:x_max]

    # Encontra a maior sequência contígua com densidade quase zero
    best_start = 0
    best_len = 0
    cur_start = 0
    cur_len = 0
    threshold = max(2, int((y1 - y0) * 0.005))

    for i, val in enumerate(window):
        if val <= threshold:
            if cur_len == 0:
                cur_start = i
            cur_len += 1
            if cur_len > best_len:
                best_len = cur_len
                best_start = cur_start
        else:
            cur_len = 0

    if best_len >= 12:
        return x_min + best_start + best_len // 2

    # Fallback baseado no layout real medido do Itaú Personnalité
    return int(w * 0.585)


def crop_two_columns(image: Image.Image, page_num: int) -> Tuple[Image.Image, Image.Image]:
    """Recorta a página em Coluna Esquerda e Coluna Direita preservando toda a tabela."""
    w, h = image.size
    split_x = find_two_column_split_x(image, page_num)

    # Na página 2, ignoramos a barra lateral esquerda explicativa ("Somente para correntistas", x < 24%)
    left_x0 = int(w * 0.245) if page_num == 2 else int(w * 0.22)
    # Na página 5, a tabela "Compras parceladas - próximas faturas" começa mais à esquerda (~25%)
    if page_num == 5:
        left_x0 = int(w * 0.24)

    # Na página 2, a tabela termina antes do rodapé institucional "30 horas" (~61% da altura)
    y_end = int(h * 0.60) if page_num == 2 else int(h * 0.94)

    left_col = image.crop((left_x0, int(h * 0.10), split_x, y_end))
    right_col = image.crop((split_x, int(h * 0.10), int(w * 0.94), y_end))
    return left_col, right_col
