from __future__ import annotations

import base64
import html
import json
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from PIL import Image
from playwright.sync_api import Page, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
DOCS_DIR = ROOT / "docs"
SHOTS_DIR = DOCS_DIR / "screenshots"
PDF_OUT = DOCS_DIR / "FinOps_UI_UX_Dossier_Figma.pdf"
PROMPTS_OUT = DOCS_DIR / "figma_prompts.md"
PORT = 3022
BASE_URL = f"http://127.0.0.1:{PORT}"


# ==============================================================================
# PROMPTS VALIDADOS PARA O AGENTE DE IA DO FIGMA (CADA UM <= 1.900 CHARS CRLF)
# ==============================================================================

FIGMA_PROMPTS: list[dict[str, str]] = [
    {
        "id": "1-shot-mestre",
        "titulo": "Modo 1-Shot — Prompt Mestre Completo (Todas as 6 Telas + Design System)",
        "modo": "1-Shot",
        "prompt": """Execute diretamente sem pausas, perguntas ou pedidos de confirmação.
Crie o Design System e redesenhe o app "FinOps Pessoal 2026-2028" (PT-BR, mobile 375x812 + desktop 1440x900).
Tokens: Dark (#090D16/#111827/#1B2436, borda #243045) + Light (#F4F6F9/#FFFFFF/#EEF2F6), Inter tabular-nums, WCAG AA, toques >=44px, raios 12/16px, Emerald #10B981, Indigo #6366F1, Sky #0EA5E9, Amber #F59E0B, Rose #F43F5E.
Shell: Sidebar Desktop 240px (5 rotas + tema + Registro Rápido); Mobile Topbar + Bottom Nav 5 itens (Início, Importar, Projeção, Europa, Rotinas) + FAB +.

Crie 6 telas (Desktop+Mobile Dark + Dashboard Light) com dados reais de 28/12/2026:
1) Dashboard: Dois Relógios (Dia 6 A Pagar: Dez/26; Dia 22 Fatura: Jan/27). KPIs: Caixa MP R$ 1.635,88 (+Salário), Falta Pagar R$ 5.348,30 (8,8% de R$ 5.861,61), Sobra +R$ 558,10 (91,3% de R$ 6.419,71), Revolut R$ 300/300 (100% liberado). Termômetro Jan/27: R$ 591,80/600 (98,6%, R$ 0,34/dia, 35 contas R$ 3.961,05 + 8 avulsos). CTA 1 clique "Quitar Repasse Ana Jéssica (R$ 5.295,30)" (Itaú R$ 5.221,97 + C6 R$ 73,33), grupos, lista c/ checkboxes e Reembolso Kaylane (4x R$ 81,52, "Recebi reembolso").
2) Importador OCR: Upload PDF/JPEG, amostras 1 clique, "Reconciliação 100% Exata", 4 subtotais (8605/8486/5222/2877), card Pix Ana Jéssica, anomalias e Preview Editável (tabela desktop / cards mobile).
3) Projeção 26-28: Sliders Teto (600-1000), Mãe (0-600), Renda Extra; KPIs Jan/27 +R$ 275,77, Jun/27 R$ 7.591,50, Dez/27 R$ 21.492,72; gráficos Caixa Acumulado e Bola de Neve; Dívida Mãe R$ 3.066,49 (24,0%, 11 checkboxes).
4) Viagem Europa: Toggle Solo/Dupla, Veredito (Jun/27 vs Dez/27), EUR R$ 6,56, 100k pontos (LATAM +25% vs Azul +80%) e 10 itens (R$ 18.963,32).
5) Histórico & Rotinas: 3 cards (EUR, Dia 22, Dia 6), data-base e snapshots.
6) Modal FAB +: Toggle Avulso/Parcelado, ciclo 22->21, chips categoria e CTA salvar.""",
    },
    {
        "id": "etapa-1-fundacao-dashboard-fab",
        "titulo": "Modo Modular — Etapa 1/3: Design System + Shell + Dashboard + Modal FAB",
        "modo": "Modular (1/3)",
        "prompt": """Execute diretamente sem pausas, perguntas ou pedidos de confirmação.
Etapa 1/3 do redesign "FinOps Pessoal 2026-2028" (PT-BR, executivo, mobile-first).

1. Design System (Variables + Components):
- Dark: bg #090D16, card #111827, subtle #1B2436, border #243045, texto #F8FAFC/#94A3B8.
- Light: bg #F4F6F9, card #FFFFFF, subtle #EEF2F6, border #E2E8F0, texto #0F172A/#475569.
- Acentos WCAG AA: Emerald #10B981, Indigo #6366F1, Sky #0EA5E9, Amber #F59E0B, Rose #F43F5E.
- Inter tabular-nums em todos os valores. Raios 12/16px, toques >=44px.
- Componentes: KPI Card, Clock Badge, Thermometer, Status Pill, Checkbox Row, Bottom Sheet, Sidebar 240px e Mobile Bottom Nav (Início, Importar, Projeção, Europa, Rotinas) + FAB +.

2. Dashboard (Desktop 1440x900 Dark+Light, Mobile 375x812 Dark) — base 28/12/2026:
- Dois Relógios: Relógio 2 A Pagar (Dia 6): Dez/26; Relógio 1 Fatura (Dia 22): Jan/27.
- 4 KPIs: Caixa MP R$ 1.635,88 (+Salário caiu), Falta Pagar R$ 5.348,30 (8,8% de R$ 5.861,61), Sobra +R$ 558,10 (91,3% de R$ 6.419,71), Revolut R$ 300/300 (100% liberado).
- Termômetro Jan/27: 35 contas (R$ 3.961,05) + 8 avulsos (R$ 591,80/600 = 98,6%, restam R$ 8,20, R$ 0,34/dia até 21/01) c/ alerta crítico.
- Pagamentos: CTA 1 clique "Quitar Repasse Ana Jéssica (R$ 5.295,30)" (Itaú R$ 5.221,97 + C6 R$ 73,33), Boletos R$ 306,55 (Quitado), Revolut R$ 206,76 (Quitado), Outros R$ 53,00 + lista c/ checkboxes.
- Card Reembolso Kaylane (DanieleGomesDa 4x R$ 81,52, Dez/26-Mar/27) c/ "Recebi reembolso".

3. Modal Registro Rápido (FAB + aberto em Mobile 375px e Desktop):
- Toggle À Vista vs Parcelado, Valor R$, Data, badge ciclo 22->21 (checkbox dia 21 pós-fechamento), Estabelecimento, Cartão, chips categoria e CTA "Lançar na Fatura".""",
    },
    {
        "id": "etapa-2-importador-projecao",
        "titulo": "Modo Modular — Etapa 2/3: Importador & Auditor OCR + Projeção 2026–2028 & Mãe",
        "modo": "Modular (2/3)",
        "prompt": """Execute diretamente sem pausas, perguntas ou pedidos de confirmação.
Etapa 2/3 do redesign "FinOps Pessoal 2026-2028", reusando Design System e Shell da Etapa 1 (Dark, Desktop 1440x900 + Mobile 375x812, PT-BR, tabular-nums, toques >=44px).

1. Importador & Auditor OCR (/importar):
- Upload: Competência Alvo (12/2026), Motor (Auto RapidOCR / Gemini Vision), upload PDF/JPEG e 3 chips de amostras (Fatura Itaú PDF Dez/26, Print 20-24 Dez, Print 25-28 Dez).
- Preview Auditado (PDF 6 págs): banner competência, Reconciliação c/ badge "Reconciliação 100% Exata", 4 subtotais (8605 R$ 10.739,47; 8486 R$ 246,18; 5222 R$ 4.008,74; 2877 R$ 5.243,92) e Próximas Faturas (47 parcelas = R$ 13.718,71).
- Card Emerald "Pix Exato — Ana Jéssica": R$ 5.295,30 discriminado (5222, rateio 8605, Vanvan 2877, Inter+IOF, C6) + "Copiar valor do Pix".
- Anomalias (Crítica Rose, Alerta Amber, Info Sky: Netflix duplicada R$ 25,90 e IOF financiamento R$ 77,65).
- Preview Editável: filtro "Apenas itens Jonathas", Descartar e Confirmar. Desktop: tabela limpa; Mobile 375px: cards empilhados (checkbox, data, cartão, input descrição, select ação, input R$) sem corte horizontal.

2. Fluxo de Caixa 2026-2028 & Simulador (/projecao):
- Switch horizonte (14m Jan/28 vs 25m Dez/28) + reset.
- Simulador "E se?": 3 sliders (Teto R$ 600-1.000, Parcela Mãe R$ 0-600 c/ Cronograma Real, Renda Extra R$ 0-2.000).
- 4 KPIs: Jan/27 +R$ 275,77, Jun/27 R$ 7.591,50, Dez/27 R$ 21.492,72, Alívio +R$ 4.258,67/mês.
- 2 Gráficos: AreaChart Caixa Acumulado e ComposedChart Bola de Neve (Parcelados Indigo + Sobra Emerald) + Marcos de Alívio.
- Dívida Mãe (Sem Juros): R$ 3.066,49 de R$ 4.036,79 (24,0%), abatimentos (R$ 400 + R$ 570,30) e 11 checkboxes (Mar/27-Jan/28).
- Tabela mensal detalhada c/ pills comparativos (Teto 600/800/1000).""",
    },
    {
        "id": "etapa-3-viagem-historico",
        "titulo": "Modo Modular — Etapa 3/3: Viagem Europa 2027 + Histórico Mensal & Rotinas",
        "modo": "Modular (3/3)",
        "prompt": """Execute diretamente sem pausas, perguntas ou pedidos de confirmação.
Etapa 3/3 do redesign "FinOps Pessoal 2026-2028", reusando Design System e Shell da Etapa 1 (Dark, Desktop 1440x900 + Mobile 375x812, PT-BR, tabular-nums, toques >=44px).

1. Viagem Europa 2027 — 15 dias FR/BE/IT/ES (/viagem):
- Toggle "1 Pessoa (Solo)" vs "Dupla (Dividido)".
- Banner Veredito Automático (Amber): "INSUFICIENTE P/ JUL/27 — VIÁVEL EM DEZ/27", mensagem em R$ PT-BR, 3 mini-KPIs (Meta R$ 18.963,32 | Jun/27 R$ 7.591,50 | Dez/27 R$ 21.492,72) e 2 barras (40,0% Jul/27 e 113,3% Dez/27).
- Câmbio EUR/BRL Dinâmico: destaque R$ 6,56 efetivo (comercial 6,3939 + spread 2,6%), total € 2.890,75, inputs manuais e botões "Atualizar Cotação Online" / "Aplicar Manual".
- Simulador 100.000 Pontos Itaú: 2 cards selecionáveis — LATAM Pass (+25%, 125.000 milhas, R$ 27,00/milheiro, -R$ 3.375,00, badge "Melhor") vs Azul (+80%, 180.000 milhas, R$ 17,50/milheiro, -R$ 3.150,00) + "Sem milhas".
- Orçamento 10 itens (Passagem R$ 5.600, Hospedagem R$ 4.861,06, Alimentação R$ 3.385,03, Trens, Atrações, Urbano, Seguro, ETIAS, eSIM, Reserva): tabela desktop e cards compactos mobile c/ input "Já Pago (R$)" e pills Pendente/Parcial/Pago.

2. Histórico Mensal & Automações Locais (/historico):
- Grid 3 cards acionáveis em 1 clique: Rotina 1 Diária (Cotação EUR/BRL, Emerald), Rotina 2 Dia 22 (Fechamento -> Em Pagamento, Indigo) e Rotina 3 Dia 6 (Consolidação -> Quitado, Amber), sem crases literais.
- Card Data-Base dos Dois Relógios (date picker + Aplicar / Usar Hoje).
- Card Snapshots de Fechamento Mensal (empty state + tabela c/ badges Quitado/Em Pagamento).
- 2 cards inferiores: Histórico de Cotações EUR/BRL e Log de Automações com timestamps PT-BR.""",
    },
]


def crlf_length(text: str) -> int:
    normalized = text.replace("\r\n", "\n").replace("\n", "\r\n")
    return len(normalized)


def validate_and_write_prompts() -> list[dict]:
    DOCS_DIR.mkdir(parents=True, exist_ok=True)
    report: list[dict] = []
    md_parts = [
        "# Prompts Prontos para o Agente de IA do Figma — FinOps Pessoal 2026–2028",
        "",
        "> **Guia de uso:** anexe o PDF `docs/FinOps_UI_UX_Dossier_Figma.pdf` no contexto do agente de IA do Figma (ou cole os prints) e use o **Modo 1-Shot** para geração completa em um único turno ou o **Modo Modular (3 Etapas)** para maior detalhamento visual.",
        "> Todos os prompts abaixo foram validados automaticamente com **<= 1.900 caracteres (incluindo quebras de linha CRLF)** e instruem **execução direta sem pausas nem perguntas**.",
        "",
        "## Resumo de Contagem de Caracteres",
        "",
        "| ID | Modo | Caracteres (LF) | Caracteres (CRLF) | Limite | Status |",
        "| :--- | :--- | ---: | ---: | ---: | :---: |",
    ]

    for item in FIGMA_PROMPTS:
        p = item["prompt"].strip()
        lf_len = len(p.replace("\r\n", "\n"))
        c_len = crlf_length(p)
        if c_len > 1900:
            raise ValueError(
                f"Prompt '{item['id']}' excedeu o limite de 1900 chars CRLF: {c_len} chars!"
            )
        report.append(
            {
                "id": item["id"],
                "titulo": item["titulo"],
                "modo": item["modo"],
                "lf": lf_len,
                "crlf": c_len,
                "prompt": p,
            }
        )
        md_parts.append(
            f"| `{item['id']}` | {item['modo']} | {lf_len} | **{c_len}** | 1900 | OK |"
        )

    md_parts.append("")
    for r in report:
        md_parts.extend(
            [
                "---",
                "",
                f"## {r['titulo']}",
                f"- **Contagem validada:** `{r['crlf']}` caracteres (CRLF) / `{r['lf']}` caracteres (LF)",
                "",
                "```text",
                r["prompt"],
                "```",
                "",
            ]
        )

    # Grava com CRLF limpo (newline="" evita duplicação de \r no Windows)
    normalized_md = "\n".join(md_parts).replace("\r\n", "\n").replace("\n", "\r\n")
    PROMPTS_OUT.write_text(normalized_md, encoding="utf-8", newline="")
    return report


def start_next_server() -> subprocess.Popen:
    env = os.environ.copy()
    env["PORT"] = str(PORT)
    next_bin = ROOT / "node_modules" / "next" / "dist" / "bin" / "next"
    proc = subprocess.Popen(
        ["node", str(next_bin), "start", "-H", "127.0.0.1", "-p", str(PORT)],
        cwd=str(ROOT),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )

    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    for _ in range(45):
        if proc.poll() is not None:
            out = proc.stdout.read() if proc.stdout else ""
            raise RuntimeError(f"Next.js encerrou prematuramente (code={proc.returncode}): {out}")
        try:
            with opener.open(f"{BASE_URL}/api/dashboard", timeout=2) as resp:
                if resp.status == 200:
                    return proc
        except Exception:
            time.sleep(0.4)
    proc.terminate()
    out = proc.stdout.read() if proc.stdout else ""
    raise RuntimeError(f"Servidor Next.js não respondeu na porta {PORT}: {out}")


def set_theme(page: Page, theme: str) -> None:
    page.evaluate(
        """(t) => {
            localStorage.setItem('theme', t);
            document.documentElement.classList.remove('dark', 'light');
            document.documentElement.classList.add(t);
            document.documentElement.style.colorScheme = t;
        }""",
        theme,
    )
    page.wait_for_timeout(350)


def wait_for_idle(page: Page, extra_ms: int = 700) -> None:
    page.wait_for_load_state("networkidle")
    page.wait_for_timeout(extra_ms)


def launch_browser(p):
    # Usa Microsoft Edge instalado no Windows (rápido e offline) ou Chromium do Playwright
    try:
        return p.chromium.launch(channel="msedge", headless=True)
    except Exception:
        return p.chromium.launch(headless=True)


def capture_all_screenshots() -> dict[str, Path]:
    SHOTS_DIR.mkdir(parents=True, exist_ok=True)
    shots: dict[str, Path] = {}

    with sync_playwright() as p:
        browser = launch_browser(p)
        try:
            # --- DESKTOP CONTEXT (1440x900 @2x) ---
            d_ctx = browser.new_context(
                viewport={"width": 1440, "height": 900},
                device_scale_factor=2,
                color_scheme="dark",
            )
            d_page = d_ctx.new_page()

            # 1. Dashboard Desktop Dark & Light
            d_page.goto(f"{BASE_URL}/", wait_until="networkidle")
            set_theme(d_page, "dark")
            wait_for_idle(d_page, 600)
            p_path = SHOTS_DIR / "01_dashboard_dark_desktop.png"
            d_page.screenshot(path=str(p_path), full_page=True)
            shots["dash_dark_desktop"] = p_path

            set_theme(d_page, "light")
            wait_for_idle(d_page, 400)
            p_path = SHOTS_DIR / "01_dashboard_light_desktop.png"
            d_page.screenshot(path=str(p_path), full_page=True)
            shots["dash_light_desktop"] = p_path
            set_theme(d_page, "dark")

            # 6a. Modal Registro Rápido Desktop
            d_page.get_by_role("button", name="Registro Rápido").click()
            d_page.wait_for_timeout(350)
            p_path = SHOTS_DIR / "06_modal_fab_desktop.png"
            d_page.screenshot(path=str(p_path), full_page=False)
            shots["modal_desktop"] = p_path
            d_page.get_by_role("button", name="Fechar modal").click()
            d_page.wait_for_timeout(200)

            # 2. Importador Inicial + Preview Real do PDF Itaú Dez/26 (Desktop)
            d_page.goto(f"{BASE_URL}/importar", wait_until="networkidle")
            set_theme(d_page, "dark")
            wait_for_idle(d_page, 400)
            p_path = SHOTS_DIR / "02_importar_inicial_desktop.png"
            d_page.screenshot(path=str(p_path), full_page=True)
            shots["importar_init_desktop"] = p_path

            d_page.get_by_role("button", name="Fatura Itaú PDF Dez/26 (6 págs OCR)").click()
            d_page.get_by_text("Reconciliação 100% Exata", exact=False).wait_for(timeout=120_000)
            wait_for_idle(d_page, 600)
            p_path = SHOTS_DIR / "02_importar_preview_desktop.png"
            d_page.screenshot(path=str(p_path), full_page=True)
            shots["importar_preview_desktop"] = p_path

            # 3. Projeção 2026-2028 Desktop
            d_page.goto(f"{BASE_URL}/projecao", wait_until="networkidle")
            set_theme(d_page, "dark")
            wait_for_idle(d_page, 900)
            p_path = SHOTS_DIR / "03_projecao_desktop.png"
            d_page.screenshot(path=str(p_path), full_page=True)
            shots["projecao_desktop"] = p_path

            # 4. Viagem Europa Desktop
            d_page.goto(f"{BASE_URL}/viagem", wait_until="networkidle")
            set_theme(d_page, "dark")
            wait_for_idle(d_page, 600)
            p_path = SHOTS_DIR / "04_viagem_desktop.png"
            d_page.screenshot(path=str(p_path), full_page=True)
            shots["viagem_desktop"] = p_path

            # 5. Histórico & Rotinas Desktop
            d_page.goto(f"{BASE_URL}/historico", wait_until="networkidle")
            set_theme(d_page, "dark")
            wait_for_idle(d_page, 600)
            p_path = SHOTS_DIR / "05_historico_desktop.png"
            d_page.screenshot(path=str(p_path), full_page=True)
            shots["historico_desktop"] = p_path

            d_ctx.close()

            # --- MOBILE CONTEXT (375x812 @2x) ---
            m_ctx = browser.new_context(
                viewport={"width": 375, "height": 812},
                device_scale_factor=2,
                is_mobile=True,
                has_touch=True,
                color_scheme="dark",
            )
            m_page = m_ctx.new_page()

            # 1. Dashboard Mobile Dark + Light
            m_page.goto(f"{BASE_URL}/", wait_until="networkidle")
            set_theme(m_page, "dark")
            wait_for_idle(m_page, 600)
            p_path = SHOTS_DIR / "01_dashboard_dark_mobile.png"
            m_page.screenshot(path=str(p_path), full_page=True)
            shots["dash_dark_mobile"] = p_path

            set_theme(m_page, "light")
            wait_for_idle(m_page, 400)
            p_path = SHOTS_DIR / "01_dashboard_light_mobile.png"
            m_page.screenshot(path=str(p_path), full_page=True)
            shots["dash_light_mobile"] = p_path
            set_theme(m_page, "dark")

            # 6b. Modal FAB Mobile (375x812)
            m_page.get_by_role("button", name="Registro Rápido Mobile").click()
            m_page.wait_for_timeout(400)
            p_path = SHOTS_DIR / "06_modal_fab_mobile.png"
            m_page.screenshot(path=str(p_path), full_page=False)
            shots["modal_mobile"] = p_path
            m_page.get_by_role("button", name="Fechar modal").click()
            m_page.wait_for_timeout(200)

            # 2. Importador Preview Mobile (cards empilhados)
            m_page.goto(f"{BASE_URL}/importar", wait_until="networkidle")
            set_theme(m_page, "dark")
            wait_for_idle(m_page, 400)
            m_page.get_by_role("button", name="Fatura Itaú PDF Dez/26 (6 págs OCR)").click()
            m_page.get_by_text("Reconciliação 100% Exata", exact=False).wait_for(timeout=120_000)
            wait_for_idle(m_page, 600)
            p_path = SHOTS_DIR / "02_importar_preview_mobile.png"
            m_page.screenshot(path=str(p_path), full_page=True)
            shots["importar_preview_mobile"] = p_path

            # 3. Projeção Mobile
            m_page.goto(f"{BASE_URL}/projecao", wait_until="networkidle")
            set_theme(m_page, "dark")
            wait_for_idle(m_page, 900)
            p_path = SHOTS_DIR / "03_projecao_mobile.png"
            m_page.screenshot(path=str(p_path), full_page=True)
            shots["projecao_mobile"] = p_path

            # 4. Viagem Europa Mobile
            m_page.goto(f"{BASE_URL}/viagem", wait_until="networkidle")
            set_theme(m_page, "dark")
            wait_for_idle(m_page, 600)
            p_path = SHOTS_DIR / "04_viagem_mobile.png"
            m_page.screenshot(path=str(p_path), full_page=True)
            shots["viagem_mobile"] = p_path

            # 5. Histórico Mobile
            m_page.goto(f"{BASE_URL}/historico", wait_until="networkidle")
            set_theme(m_page, "dark")
            wait_for_idle(m_page, 600)
            p_path = SHOTS_DIR / "05_historico_mobile.png"
            m_page.screenshot(path=str(p_path), full_page=True)
            shots["historico_mobile"] = p_path

            m_ctx.close()
        finally:
            browser.close()

    return shots


def img_to_data_uri(path: Path, max_width: int = 1200, max_height: int = 2200) -> str:
    """Comprime/redimensiona levemente apenas se gigante, preservando nitidez Retina para o PDF."""
    img = Image.open(path).convert("RGB")
    # Se uma página full-page mobile for muito longa (ex.: 4500px), recorta o topo principal para manter alta nitidez no A4
    if img.height > max_height:
        img = img.crop((0, 0, img.width, max_height))
    if img.width > max_width:
        ratio = max_width / img.width
        img = img.resize((max_width, int(img.height * ratio)), Image.Resampling.LANCZOS)
    import io

    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=88, optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/jpeg;base64,{b64}"


def build_dossier_html(shots: dict[str, Path], prompt_report: list[dict]) -> str:
    def shot_uri(key: str, mw: int = 1200, mh: int = 2200) -> str:
        return img_to_data_uri(shots[key], max_width=mw, max_height=mh)

    sections_meta = [
        {
            "num": "01",
            "title": "Dashboard Executivo — Arquitetura de Dois Relógios",
            "route": "/",
            "desktop_key": "dash_dark_desktop",
            "mobile_key": "dash_dark_mobile",
            "extra_light_key": "dash_light_desktop",
            "inventory": [
                "Badges dos Dois Relógios: Relógio 2 Contas a Pagar (Dia 6 → Dez/26) e Relógio 1 Fatura Aberta (Dia 22 → Jan/27).",
                "4 Cards KPI: Caixa Real Hoje MP (R$ 1.635,88 + toggle '+ Salário caiu'), Falta Pagar Dez/26 (R$ 5.348,30 / 8,8% quitado), Sobra Livre (+R$ 558,10 / 91,3% comprometido) e Limite Construído Revolut (R$ 300,00 / R$ 300,00 — 100% liberado).",
                "Termômetro da Fatura Aberta (Jan/27): 35 contas ativas (R$ 3.961,05) + 8 avulsos (R$ 591,80 / R$ 600,00 = 98,6%), orçamento diário restante até 21/01 (R$ 0,34/dia) e drawer expansível dos 8 lançamentos.",
                "Pagamentos por Destino + Botão 1 Clique 'Quitar Repasse Ana Jéssica (R$ 5.295,30)' (Itaú R$ 5.221,97 + C6 R$ 73,33) + grupos Boletos Próprios (R$ 306,55), Revolut (R$ 206,76) e Outros (R$ 53,00).",
                "Card Reembolsos a Receber (Kaylane — DanieleGomesDa 4x R$ 81,52, Dez/26–Mar/27) separado do passivo com botões 'Recebi reembolso'.",
                "Lista interativa de Contas a Pagar com filtros (Todos/Pendentes/Pagos + Destino) e checkboxes individuais em tempo real.",
            ],
            "states": [
                "Carregando (skeleton cards).",
                "Item/Grupo Quitado (linha riscada, opacidade reduzida, pill Emerald 'Quitado').",
                "Termômetro Crítico >= 90% (gradiente Amber → Rose + banner de alerta).",
                "Revolut em aberto vs. 100% liberado (liberação automática dos R$ 300,00 ao quitar).",
                "Salário recebido ativado/desativado impactando Caixa Real MP.",
            ],
            "rules": [
                "Manter números auditados de 28/12/2026: Disponível R$ 6.419,71 | Despesas R$ 5.861,61 | Já Pago R$ 513,31 | Falta Pagar R$ 5.348,30 | Sobra R$ 558,10 | MP R$ 1.635,88.",
                "Separar claramente o que está EM PAGAMENTO (Relógio 2: Dez/26) do que está ACUMULANDO (Relógio 1: Jan/27).",
                "Qualquer baixa individual ou em lote recalcula Caixa MP, Saldo Devedor e Limite Revolut instantaneamente.",
            ],
            "ux_checks": [
                "Destaque visual primário para Caixa Real MP e CTA 'Quitar Repasse Ana Jéssica' (hierarquia F-pattern).",
                "Usar tabular-nums em todos os valores e percentuais; contrastes >= 4,5:1 (WCAG AA).",
                "Checkboxes e botões de grupo no mobile com área de toque >= 44x44px e espaçamento vertical confortável.",
            ],
        },
        {
            "num": "02",
            "title": "Importador & Auditor OCR (PDF Itaú + Prints Mobile)",
            "route": "/importar",
            "desktop_key": "importar_preview_desktop",
            "mobile_key": "importar_preview_mobile",
            "inventory": [
                "Painel de Upload: seletor de Competência Alvo (MM/AAAA), seletor de Motor (Auto RapidOCR local / Gemini Vision), botão upload (.pdf, .jpg, .png) e 3 chips de amostras rápidas de raw/.",
                "Banner de ajuste automático de competência (quando emissão do PDF difere da competência selecionada).",
                "Card Reconciliação Matemática: badge 'Reconciliação 100% Exata' (ou divergência em Rose), 4 cards de subtotais por cartão (8605, 8486, 5222, 2877) e resumo Próximas Faturas (47 parcelas = R$ 13.718,71).",
                "Card destaque Emerald 'Pix Exato — Ana Jéssica' (R$ 5.295,30 discriminado por cartão + C6 + botão 'Copiar valor do Pix').",
                "Grid Detector de Anomalias (Crítica Rose, Alerta Amber, Info Sky): assinaturas duplicadas (Netflix), encargos/IOF financiamento (R$ 77,65), aumento de valor, parcela encerrada e dia 21.",
                "Preview Editável antes de gravar: filtro 'Apenas itens Jonathas', botões Descartar e Confirmar e Salvar, tabela editável (desktop) e cards empilhados (mobile < 640px).",
            ],
            "states": [
                "Inicial (upload limpo + amostras rápidas).",
                "Processando OCR (spinner + feedback de progresso).",
                "Reconciliado 100% (Emerald) vs. Divergente (Rose com edição inline destacada).",
                "Item selecionado para gravar vs. desmarcado (duplicata / terceiro / já cadastrado).",
                "Confirmação concluída com contagem de avulsos e parcelados gravados.",
            ],
            "rules": [
                "Validar soma extraída contra subtotal declarado de cada cartão (tolerância <= R$ 0,01) e contra total da fatura (R$ 20.460,29).",
                "Aplicar regras de rateio (Lojas Leal R$ 48,99, Luanne R$ 101,00, 1x Netflix R$ 25,90, Vanvan 2877 R$ 394,43) e desempate por proximidade de valor_mensal.",
                "Nunca gravar direto no banco sem revisão explícita no Preview.",
            ],
            "ux_checks": [
                "No mobile (375px), manter Preview Editável em cards empilhados — nunca forçar tabela larga com campos cortados.",
                "Agrupar anomalias por severidade (Críticas no topo) com valor de impacto alinhado à direita.",
                "Garantir ação 'Copiar valor do Pix' com feedback visual imediato ('Valor copiado!').",
            ],
        },
        {
            "num": "03",
            "title": "Fluxo de Caixa 2026–2028, Simulador 'E se?' & Dívida da Mãe",
            "route": "/projecao",
            "desktop_key": "projecao_desktop",
            "mobile_key": "projecao_mobile",
            "inventory": [
                "Switch de Horizonte (14m Jan/28 vs. 25m Dez/28) + botão Resetar Simulação.",
                "Painel Simulador 'E se?': 3 sliders responsivos — Teto de Avulsos (R$ 600–R$ 1.000), Parcela Mãe (R$ 0–R$ 600 com toggle Cronograma Real) e Renda Extra (+R$ 0–R$ 2.000/mês).",
                "4 KPIs Dinâmicos: Caixa Jan/27 (+R$ 275,77), Jun/27 (R$ 7.591,50), Dez/27 (R$ 21.492,72) e Alívio de Parcelas (+R$ 4.258,67/mês).",
                "Gráfico 1 (AreaChart): Evolução do Caixa Acumulado; Gráfico 2 (ComposedChart): Efeito Bola de Neve (barras Parcelados Indigo + linha Sobra Mensal Emerald).",
                "Grid de Marcos de Alívio Mensal listando exatamente quais blocos de parcelas encerram a cada mês.",
                "Card Dívida com a Mãe (Sem Juros — R$ 3.066,49 / 24,0% quitado): chips de abatimentos anteriores (R$ 400 + R$ 570,30) + 11 checkboxes clicáveis (Mar/27–Jan/28).",
                "Tabela Mensal Detalhada com pills comparativos dos 3 tetos (R$ 600 / R$ 800 / R$ 1.000).",
            ],
            "states": [
                "Padrão Auditado (teto R$ 600, cronograma real da mãe, renda extra R$ 0).",
                "Cenário Simulado alterado (badge de reset visível, KPIs e gráficos recalculados em tempo real).",
                "Parcela da Mãe paga (card Emerald com check) vs. pendente.",
                "Saldo mensal negativo (Jan/27 -R$ 282,33 em Rose) vs. positivo (Emerald).",
            ],
            "rules": [
                "Meses com avulsos já lançados (Dez/26 R$ 817,41 e Jan/27 R$ 591,80) preservam o valor real; meses futuros aplicam o teto do slider.",
                "Dívida da Mãe sem juros (0% a.m.): saldo = R$ 4.036,79 − abatimentos (R$ 970,30) − parcelas pagas.",
                "Horizonte padrão de 14 meses valida Jan/27 +R$ 275,77, Jun/27 R$ 7.591,50, Dez/27 R$ 21.492,72 e Jan/28 R$ 24.229,70.",
            ],
            "ux_checks": [
                "Tooltips dos gráficos com contraste alto, formato R$ PT-BR e legenda clara sem sobreposição no mobile.",
                "Sliders com área de toque ampliada (thumb >= 20px) e marcas de referência (R$ 600 / R$ 800 / R$ 1.000).",
                "No mobile, priorizar cards-resumo mensais ou indicador claro de scroll horizontal na tabela de 10 colunas.",
            ],
        },
        {
            "num": "04",
            "title": "Módulo Viagem Europa 2027 (15 Dias — FR/BE/IT/ES)",
            "route": "/viagem",
            "desktop_key": "viagem_desktop",
            "mobile_key": "viagem_mobile",
            "inventory": [
                "Toggle segmentado '1 Pessoa (Solo)' vs. 'Dupla (Dividido)' no cabeçalho.",
                "Banner Veredito Automático de Viabilidade cruzando meta líquida (R$ 18.963,32) com Caixa Jun/27 (R$ 7.591,50 — 40,0%) e alternativa Dez/27 (R$ 21.492,72 — 113,3%).",
                "Card Câmbio EUR/BRL Dinâmico: destaque R$ 6,56 efetivo (comercial 6,3939 + IOF/spread 2,6%), total € 2.890,75, inputs manuais e botões 'Atualizar Cotação Online' / 'Aplicar Manual'.",
                "Card Simulador 100.000 Pontos Itaú: cards selecionáveis LATAM Pass (+25% = 125.000 milhas, -R$ 3.375,00, badge 'Melhor') vs. Azul Fidelidade (+80% = 180.000 milhas, -R$ 3.150,00) + 'Sem milhas'.",
                "Checklist Orçamentário dos 10 itens (Passagem, Hospedagem, Alimentação, Trens, Atrações, Urbano, Seguro, ETIAS, eSIM, Reserva) com colunas BRL, EUR, input 'Já Pago (R$)', Saldo e pill de Status.",
            ],
            "states": [
                "Veredito Viável (Emerald), Insuficiente p/ Jul/27 mas Viável Dez/27 (Amber) e Replanejar (Rose).",
                "Modo Dupla vs. Solo (Hospedagem recalcula automaticamente pelo fator Solo 1,65x).",
                "Programa de milhas selecionado (borda Indigo ativa + abatimento imediato na Meta Líquida).",
                "Item Pendente / Parcial / Pago.",
            ],
            "rules": [
                "Câmbio efetivo = EUR comercial × (1 + IOF/spread); itens indexados em EUR recalculam automaticamente ao alterar o câmbio.",
                "Abatimento das milhas é limitado ao valor da passagem aérea (R$ 5.600,00) e reduz a Meta Líquida em dinheiro.",
                "Aporte mensal necessário (Jan–Jun/27) divide o saldo faltante por 6 meses.",
            ],
            "ux_checks": [
                "Usar sempre vírgula decimal PT-BR em EUR, R$, milheiro e percentuais.",
                "No mobile, transformar cada item do orçamento em card limpo com input 'Já Pago' acessível sem scroll lateral excessivo.",
                "Deixar o contraste entre o cenário Jul/27 e a alternativa Dez/27 visualmente imediato no topo.",
            ],
        },
        {
            "num": "05",
            "title": "Histórico Mensal & Automações Locais",
            "route": "/historico",
            "desktop_key": "historico_desktop",
            "mobile_key": "historico_mobile",
            "inventory": [
                "3 Cards de Rotinas Acionáveis em 1 clique: Rotina 1 Diária (Cotação EUR/BRL), Rotina 2 Dia 22 (Fechamento de Ciclo → Em Pagamento) e Rotina 3 Dia 6 (Consolidação → Quitado), exibindo comando CLI equivalente.",
                "Card Data-Base dos Dois Relógios: seletor de data para auditoria/simulação de viradas + botões 'Aplicar' e 'Usar Hoje'.",
                "Card Snapshots de Fechamento Mensal (tabela/cards com Competência, Disponível, Total Contas, Já Pago, Falta Pagar, Repasse Ana, Sobra e badge Em Pagamento / Quitado).",
                "2 Cards inferiores: Histórico de Cotações EUR/BRL (fonte, timestamp PT-BR, comercial → efetivo) e Log de Automações.",
            ],
            "states": [
                "Sem snapshots ainda (empty state orientativo claro).",
                "Rotina em execução (botão desabilitado com ícone girando).",
                "Feedback de sucesso em banner Emerald após execução.",
                "Data-base real vs. data simulada ativa (botão 'Usar Hoje' visível).",
            ],
            "rules": [
                "Fechamento Dia 22 grava snapshot imutável/atualizável da competência fechada e garante a próxima renda aberta.",
                "Consolidação Dia 6 só marca 'Quitado' quando saldo devedor <= R$ 0,01; caso contrário mantém 'Em Pagamento'.",
                "Zero jargão de banco com crases literais na UI visível.",
            ],
            "ux_checks": [
                "Alinhar altura dos 3 cards de rotina com botões fixos na base (flex-col justify-between).",
                "Separar visualmente rótulos humanos ('Em Pagamento', 'Quitado') de comandos técnicos CLI (discretos em monoespaçada).",
            ],
        },
        {
            "num": "06",
            "title": "Modal Global — Registro Rápido Mobile (FAB +)",
            "route": "Global (FAB + / Sidebar)",
            "desktop_key": "modal_desktop",
            "mobile_key": "modal_mobile",
            "inventory": [
                "Bottom Sheet no mobile (arredondado no topo, fácil alcance do polegar) e Modal centralizado no desktop.",
                "Toggle segmentado 'À Vista / Avulso' vs. 'Parcelado' (que revela campo Nº de Parcelas + preview instantâneo 'Nx R$ XX,XX').",
                "Campos prioritários no topo: Valor (inputMode decimal, fonte grande tabular-nums) e Data da Compra.",
                "Badge inteligente de ciclo automático 22 → 21 ('Cai na fatura: JAN/27') + checkbox condicional 'Pós-fechamento (dia 21)' quando a data é dia 21.",
                "Descrição, Seletor de Cartão/Meio, 11 Chips rápidos de Categoria, Observação opcional e CTA principal 'Lançar na Fatura'.",
            ],
            "states": [
                "Modo À Vista vs. Modo Parcelado (bloco de cálculo mensal expandido).",
                "Data no dia 21 (exibe checkbox de corte pós-fechamento em Amber).",
                "Erro de validação inline (Rose) e Sucesso imediato (Emerald + auto-fechamento + refresh global).",
            ],
            "rules": [
                "Dia >= 22 classifica automaticamente no mês seguinte; dia <= 20 no mês corrente; dia 21 permite escolha explícita.",
                "Compra parcelada cria registro em contas_e_parcelas com valor_mensal = round2(valorTotal / totalParcelas) e data_final automática.",
            ],
            "ux_checks": [
                "Permitir lançamento completo em menos de 10 segundos no celular com teclado numérico imediato.",
                "Manter padding seguro acima do teclado virtual e botão fechar >= 44px.",
            ],
        },
    ]

    def render_list(items: list[str]) -> str:
        return "".join(f"<li>{html.escape(x)}</li>" for x in items)

    screen_blocks_html = []
    for sec in sections_meta:
        d_uri = shot_uri(sec["desktop_key"], mw=1200, mh=1900)
        m_uri = shot_uri(sec["mobile_key"], mw=600, mh=1650)
        extra_light = ""
        if sec.get("extra_light_key"):
            l_uri = shot_uri(sec["extra_light_key"], mw=1100, mh=1200)
            extra_light = f"""
            <div class="light-ref">
              <div class="shot-label">Referência Tema Light — Desktop (1440×900)</div>
              <img src="{l_uri}" alt="Light Reference" class="shot-img shot-light" />
            </div>
            """

        screen_blocks_html.append(
            f"""
            <section class="page-break screen-section {'has-light' if extra_light else ''}">
              <div class="section-header">
                <span class="sec-num">TELA {sec['num']}</span>
                <div>
                  <h2>{html.escape(sec['title'])}</h2>
                  <p class="route-pill">Rota: <code>{html.escape(sec['route'])}</code></p>
                </div>
              </div>

              <div class="shots-grid">
                <div class="shot-card desktop-shot">
                  <div class="shot-label">Desktop Atual (1440×900 • Dark)</div>
                  <img src="{d_uri}" alt="Desktop {sec['num']}" class="shot-img" />
                </div>
                <div class="shot-card mobile-shot">
                  <div class="shot-label">Mobile Atual (375×812 • Dark)</div>
                  <img src="{m_uri}" alt="Mobile {sec['num']}" class="shot-img" />
                </div>
              </div>
              {extra_light}

              <div class="spec-grid">
                <div class="spec-box">
                  <h3>Inventário de Componentes e Campos</h3>
                  <ul>{render_list(sec['inventory'])}</ul>
                </div>
                <div class="spec-box">
                  <h3>Estados Obrigatórios de UI</h3>
                  <ul>{render_list(sec['states'])}</ul>
                  <h3 style="margin-top:10px;">Regras de Negócio Imutáveis</h3>
                  <ul>{render_list(sec['rules'])}</ul>
                  <h3 style="margin-top:10px;">Checklist de Melhorias UI/UX Esperadas</h3>
                  <ul>{render_list(sec['ux_checks'])}</ul>
                </div>
              </div>
            </section>
            """
        )

    prompts_html_blocks = []
    for pr in prompt_report:
        prompts_html_blocks.append(
            f"""
            <div class="prompt-card">
              <div class="prompt-head">
                <strong>{html.escape(pr['titulo'])}</strong>
                <span class="char-badge">{pr['crlf']} chars (CRLF) / limite 1.900</span>
              </div>
              <pre class="prompt-pre">{html.escape(pr['prompt'])}</pre>
            </div>
            """
        )

    return f"""<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<title>FinOps Pessoal 2026–2028 — Dossiê de UI/UX para Figma AI</title>
<style>
  @page {{
    size: A4 portrait;
    margin: 14mm 13mm 15mm 13mm;
  }}
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  body {{
    font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
    color: #0f172a;
    background: #ffffff;
    font-size: 9.2pt;
    line-height: 1.42;
  }}
  .page-break {{ page-break-before: always; break-before: page; }}

  /* Cover */
  .cover {{
    min-height: 258mm;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    background: linear-gradient(145deg, #090d16 0%, #111827 60%, #0d2b26 100%);
    color: #f8fafc;
    border-radius: 14px;
    padding: 24mm 18mm 18mm 18mm;
  }}
  .cover-badge {{
    display: inline-block;
    padding: 5px 12px;
    border-radius: 999px;
    background: rgba(16, 185, 129, 0.18);
    border: 1px solid rgba(16, 185, 129, 0.45);
    color: #34d399;
    font-size: 8.5pt;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }}
  .cover h1 {{
    font-size: 28pt;
    line-height: 1.12;
    margin-top: 14px;
    font-weight: 800;
    letter-spacing: -0.02em;
  }}
  .cover .subtitle {{
    margin-top: 10px;
    font-size: 11.5pt;
    color: #cbd5e1;
    max-width: 92%;
  }}
  .cover-kpi-grid {{
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 10px;
    margin-top: 22px;
  }}
  .cover-kpi {{
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(148, 163, 184, 0.22);
    border-radius: 10px;
    padding: 10px 12px;
  }}
  .cover-kpi small {{ display: block; color: #94a3b8; font-size: 7.5pt; text-transform: uppercase; }}
  .cover-kpi strong {{ display: block; font-size: 13pt; margin-top: 3px; color: #34d399; font-variant-numeric: tabular-nums; }}
  .cover-summary {{
    background: rgba(15, 23, 42, 0.65);
    border: 1px solid rgba(148, 163, 184, 0.22);
    border-radius: 12px;
    padding: 14px 16px;
    margin-top: 18px;
  }}
  .cover-summary h3 {{ font-size: 10pt; color: #38bdf8; margin-bottom: 6px; }}
  .cover-summary p {{ color: #e2e8f0; font-size: 8.8pt; margin-bottom: 5px; }}
  .cover-footer {{
    border-top: 1px solid rgba(148, 163, 184, 0.25);
    padding-top: 10px;
    display: flex;
    justify-content: space-between;
    color: #94a3b8;
    font-size: 8pt;
  }}

  /* Headings */
  h2 {{ font-size: 14pt; color: #0f172a; font-weight: 800; letter-spacing: -0.01em; }}
  h3 {{ font-size: 9.5pt; color: #1e293b; font-weight: 700; margin-bottom: 4px; }}
  .section-header {{
    display: flex;
    align-items: center;
    gap: 10px;
    border-bottom: 2px solid #e2e8f0;
    padding-bottom: 7px;
    margin-bottom: 10px;
  }}
  .sec-num {{
    background: #0f172a;
    color: #34d399;
    font-weight: 800;
    font-size: 8pt;
    padding: 4px 8px;
    border-radius: 6px;
    white-space: nowrap;
  }}
  .route-pill {{ font-size: 8pt; color: #64748b; margin-top: 2px; }}
  code {{
    font-family: Consolas, monospace;
    background: #f1f5f9;
    padding: 1px 4px;
    border-radius: 4px;
    font-size: 8pt;
    color: #334155;
  }}

  /* Architecture & Design System */
  .two-col {{ display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 10px; }}
  .info-card {{
    border: 1px solid #e2e8f0;
    border-radius: 10px;
    padding: 11px 13px;
    background: #f8fafc;
  }}
  .info-card ul {{ padding-left: 15px; margin-top: 4px; }}
  .info-card li {{ margin-bottom: 3px; font-size: 8.4pt; color: #334155; }}
  table.clean-table {{
    width: 100%;
    border-collapse: collapse;
    margin-top: 8px;
    font-size: 8.2pt;
  }}
  table.clean-table th, table.clean-table td {{
    border: 1px solid #e2e8f0;
    padding: 5px 7px;
    text-align: left;
  }}
  table.clean-table th {{ background: #0f172a; color: #f8fafc; font-weight: 700; }}
  .swatch-row {{ display: flex; flex-wrap: wrap; gap: 7px; margin-top: 6px; }}
  .swatch {{
    display: flex;
    align-items: center;
    gap: 6px;
    border: 1px solid #e2e8f0;
    border-radius: 8px;
    padding: 4px 8px;
    background: #fff;
    font-size: 7.8pt;
  }}
  .dot {{ width: 14px; height: 14px; border-radius: 4px; border: 1px solid rgba(0,0,0,0.15); }}

  /* Screenshots */
  .shots-grid {{
    display: grid;
    grid-template-columns: 2.15fr 0.85fr;
    gap: 10px;
    margin-bottom: 10px;
    align-items: start;
  }}
  .shot-card {{
    border: 1px solid #cbd5e1;
    border-radius: 10px;
    padding: 6px;
    background: #0f172a;
    overflow: hidden;
  }}
  .shot-label {{
    color: #94a3b8;
    font-size: 7.2pt;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    margin-bottom: 4px;
  }}
  .shot-img {{
    width: 100%;
    max-height: 112mm;
    object-fit: contain;
    object-position: top center;
    border-radius: 6px;
    display: block;
    background: #090d16;
  }}
  .light-ref {{
    border: 1px solid #cbd5e1;
    border-radius: 10px;
    padding: 6px;
    background: #f1f5f9;
    margin-bottom: 10px;
  }}
  .light-ref .shot-label {{ color: #334155; }}
  .shot-light {{ max-height: 44mm; background: #ffffff; }}
  .has-light .shot-img:not(.shot-light) {{ max-height: 78mm; }}
  .has-light .spec-box {{ padding: 7px 10px; }}
  .has-light .spec-box li {{ font-size: 7.5pt; margin-bottom: 2px; line-height: 1.32; }}

  /* Spec grid */
  .spec-grid {{
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }}
  .spec-box {{
    border: 1px solid #e2e8f0;
    border-radius: 10px;
    padding: 9px 11px;
    background: #f8fafc;
  }}
  .spec-box ul {{ padding-left: 14px; }}
  .spec-box li {{ font-size: 7.9pt; margin-bottom: 3px; color: #1e293b; }}

  /* Prompts */
  .prompt-card {{
    border: 1px solid #cbd5e1;
    border-radius: 10px;
    overflow: hidden;
    margin-bottom: 11px;
    break-inside: avoid;
  }}
  .prompt-head {{
    background: #0f172a;
    color: #f8fafc;
    padding: 7px 11px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 8.4pt;
  }}
  .char-badge {{
    background: rgba(16, 185, 129, 0.2);
    color: #34d399;
    padding: 2px 7px;
    border-radius: 999px;
    font-size: 7.4pt;
    font-weight: 700;
  }}
  .prompt-pre {{
    padding: 9px 11px;
    background: #f8fafc;
    font-family: Consolas, "Courier New", monospace;
    font-size: 7.2pt;
    line-height: 1.36;
    white-space: pre-wrap;
    word-break: break-word;
    color: #0f172a;
  }}
</style>
</head>
<body>

  <!-- CAPA + RESUMO EXECUTIVO -->
  <div class="cover">
    <div>
      <span class="cover-badge">Dossiê UI/UX • Briefing para Figma AI</span>
      <h1>FinOps Pessoal<br/>2026–2028</h1>
      <p class="subtitle">
        Especificação visual, arquitetura de informação, screenshots reais (Desktop 1440px + Mobile 375px),
        regras de negócio auditadas e prompts prontos para refatoração completa de telas no Figma.
      </p>

      <div class="cover-kpi-grid">
        <div class="cover-kpi">
          <small>Data-Base Auditada</small>
          <strong>28/12/2026</strong>
        </div>
        <div class="cover-kpi">
          <small>Caixa Real Hoje (MP)</small>
          <strong>R$ 1.635,88</strong>
        </div>
        <div class="cover-kpi">
          <small>Repasse Ana Jéssica</small>
          <strong>R$ 5.295,30</strong>
        </div>
        <div class="cover-kpi">
          <small>Falta Pagar Dez/26</small>
          <strong>R$ 5.348,30</strong>
        </div>
        <div class="cover-kpi">
          <small>Fatura Aberta Jan/27</small>
          <strong>R$ 591,80 / 600</strong>
        </div>
        <div class="cover-kpi">
          <small>Caixa Projetado Dez/27</small>
          <strong>R$ 21.492,72</strong>
        </div>
      </div>

      <div class="cover-summary">
        <h3>Resumo Executivo do Produto & Persona</h3>
        <p><strong>Persona:</strong> Jonathas Batista Silva (uso diário no celular 375px para registros rápidos e conferência de caixa + uso semanal no desktop 1440px para auditoria OCR de faturas, projeção 2026–2028 e planejamento da Viagem Europa 2027).</p>
        <p><strong>Regime de Caixa & Dois Relógios:</strong> o app elimina a confusão entre fatura fechada e aberta usando dois relógios independentes — <strong>Relógio 1 (Fatura Aberta, vira dia 22)</strong> acompanha o ciclo 22→21 (Jan/27 em foco) enquanto o <strong>Relógio 2 (Contas a Pagar, vira dia 6)</strong> mantém a fatura fechada (Dez/26) para baixas até o 1º–5º dia útil.</p>
        <p><strong>Objetivo do Redesign no Figma:</strong> elevar o aplicativo ao padrão executivo FinTech (clareza tipográfica com <code>tabular-nums</code>, alto contraste WCAG AA em Dark & Light, densidade equilibrada, alvos de toque &gt;= 44px e cards mobile zero-scroll horizontal) preservando 100% das regras de negócio.</p>
      </div>
    </div>

    <div class="cover-footer">
      <span>FinOps Pessoal 2026–2028 • Versão Auditada 1.0</span>
      <span>6 Visões Reais + Design System + 4 Prompts Validados (&lt;= 1.900 chars)</span>
    </div>
  </div>

  <!-- MAPA DE NAVEGAÇÃO + DESIGN SYSTEM ALVO -->
  <section class="page-break">
    <div class="section-header">
      <span class="sec-num">ARQUITETURA</span>
      <div>
        <h2>Mapa de Navegação, Arquitetura de Informação & Design System Alvo</h2>
        <p class="route-pill">Shell Responsivo • Desktop Sidebar 240px • Mobile Bottom Nav 5 itens + FAB Global +</p>
      </div>
    </div>

    <div class="two-col">
      <div class="info-card">
        <h3>Arquitetura de Navegação</h3>
        <ul>
          <li><strong>Desktop (&gt;= 1024px):</strong> Sidebar fixa à esquerda (<code>240px</code>) com marca FinOps Pessoal, toggle Dark/Light, 5 rotas principais e botão fixo inferior <em>Registro Rápido (+)</em>.</li>
          <li><strong>Mobile (375px–1023px):</strong> Topbar compacta (<code>56px</code>) com marca e tema + <strong>Bottom Navigation fixa (<code>64px</code>)</strong> com 5 itens (Início, Importar, Projeção, Europa, Rotinas) + <strong>FAB flutuante (+)</strong> acima da barra à direita (<code>pb-28</code> no conteúdo para nunca cobrir o último card).</li>
          <li><strong>Modal Global (FAB +):</strong> acessível de qualquer tela em 1 toque para lançar compra avulsa ou parcelada com classificação automática no ciclo 22→21.</li>
        </ul>
      </div>

      <div class="info-card">
        <h3>Grid, Breakpoints & Padrões de Data-Viz</h3>
        <ul>
          <li><strong>Mobile-First:</strong> <code>375px</code> (1 coluna, padding 14px, cards empilhados sem tabelas cortadas), Tablet <code>768px</code> (2 colunas), Desktop <code>1440px</code> (container max <code>1280px</code>, grid 12 cols / 4 KPIs).</li>
          <li><strong>Tipografia:</strong> <code>Inter</code> (H1 24px/700, H2 16px/600, KPI 24–28px/700, Body 14px/400, Micro 11–12px/500) + <code>font-variant-numeric: tabular-nums</code> obrigatório em moedas, datas e percentuais.</li>
          <li><strong>Raios & Elevação:</strong> Cards <code>16px</code>, Inputs/Botões <code>12px</code>, Pills <code>999px</code>; borda sutil 1px (sem sombras pesadas no Dark Mode).</li>
          <li><strong>Data-Viz (Recharts):</strong> AreaChart (Caixa Acumulado em gradiente Emerald), ComposedChart (Barras Parcelados Indigo + Linha Sobra Emerald), tooltips escuros com formato R$ PT-BR.</li>
        </ul>
      </div>
    </div>

    <div class="info-card" style="margin-top: 10px;">
      <h3>Paleta Semântica Alvo (Dark Mode Principal + Light Mode Executivo • WCAG AA)</h3>
      <div class="swatch-row">
        <div class="swatch"><span class="dot" style="background:#090d16;"></span><strong>Dark App</strong> #090D16</div>
        <div class="swatch"><span class="dot" style="background:#111827;"></span><strong>Dark Card</strong> #111827</div>
        <div class="swatch"><span class="dot" style="background:#1b2436;"></span><strong>Dark Subtle</strong> #1B2436</div>
        <div class="swatch"><span class="dot" style="background:#243045;"></span><strong>Dark Border</strong> #243045</div>
        <div class="swatch"><span class="dot" style="background:#f4f6f9;"></span><strong>Light App</strong> #F4F6F9</div>
        <div class="swatch"><span class="dot" style="background:#ffffff;"></span><strong>Light Card</strong> #FFFFFF</div>
        <div class="swatch"><span class="dot" style="background:#e2e8f0;"></span><strong>Light Border</strong> #E2E8F0</div>
      </div>
      <div class="swatch-row">
        <div class="swatch"><span class="dot" style="background:#10b981;"></span><strong>Emerald (Positivo/Pago)</strong> #10B981</div>
        <div class="swatch"><span class="dot" style="background:#6366f1;"></span><strong>Indigo (Fatura/Parcelas)</strong> #6366F1</div>
        <div class="swatch"><span class="dot" style="background:#0ea5e9;"></span><strong>Sky (Projeção/Reembolso)</strong> #0EA5E9</div>
        <div class="swatch"><span class="dot" style="background:#f59e0b;"></span><strong>Amber (Alerta/Atenção)</strong> #F59E0B</div>
        <div class="swatch"><span class="dot" style="background:#f43f5e;"></span><strong>Rose (Devedor/Crítico)</strong> #F43F5E</div>
      </div>
    </div>

    <table class="clean-table" style="margin-top: 10px;">
      <thead>
        <tr>
          <th>Rota</th>
          <th>Módulo</th>
          <th>Propósito Primário</th>
          <th>Interações-Chave</th>
        </tr>
      </thead>
      <tbody>
        <tr><td><code>/</code></td><td>Dashboard (2 Relógios)</td><td>Controle diário de caixa MP, baixas de Dez/26 e teto de Jan/27</td><td>Checkboxes individuais, Quitar Repasse Ana 1 clique, Recebi Reembolso Kaylane</td></tr>
        <tr><td><code>/importar</code></td><td>Importador & Auditor OCR</td><td>Ingestão PDF rasterizado 2 cols + prints mobile com auditoria</td><td>Upload/amostra, edição inline no Preview, copiar Pix Ana Jéssica, Confirmar/Descartar</td></tr>
        <tr><td><code>/projecao</code></td><td>Fluxo 2026–2028 & Mãe</td><td>Simulação de cenários, Bola de Neve e quitação sem juros</td><td>3 sliders (Teto, Mãe, Renda Extra), switch 14m/25m, 11 checkboxes Dívida Mãe</td></tr>
        <tr><td><code>/viagem</code></td><td>Viagem Europa 2027</td><td>Viabilidade da viagem 15 dias cruzada com caixa projetado</td><td>Toggle Solo/Dupla, atualizar EUR/BRL, seletor 100k pontos LATAM/Azul, editar pagos</td></tr>
        <tr><td><code>/historico</code></td><td>Histórico & Rotinas</td><td>Snapshots mensais, câmbio e viradas dia 22 / dia 6</td><td>Disparar 3 rotinas locais em 1 clique, simular data-base dos relógios</td></tr>
        <tr><td><code>Global</code></td><td>Registro Rápido (FAB +)</td><td>Lançamento de compra avulsa ou parcelada em &lt; 10s</td><td>Toggle Avulso/Parcelado, classificação automática 22→21, chips categoria</td></tr>
      </tbody>
    </table>
  </section>

  <!-- 6 SEÇÕES DEDICADAS POR TELA -->
  {''.join(screen_blocks_html)}

  <!-- ANEXO FINAL: PROMPTS PRONTOS PARA O FIGMA AI -->
  <section class="page-break">
    <div class="section-header">
      <span class="sec-num">ANEXO FINAL</span>
      <div>
        <h2>Prompts Prontos para o Agente de IA do Figma</h2>
        <p class="route-pill">Também salvos em <code>docs/figma_prompts.md</code> • Todos validados com &lt;= 1.900 caracteres (CRLF) • Execução direta sem pausas</p>
      </div>
    </div>

    {''.join(prompts_html_blocks)}
  </section>

</body>
</html>
"""


def render_pdf_from_html(html_content: str, output_pdf: Path) -> None:
    tmp_html = DOCS_DIR / "_dossier_render.html"
    tmp_html.write_text(html_content, encoding="utf-8")
    try:
        with sync_playwright() as p:
            browser = launch_browser(p)
            try:
                page = browser.new_page()
                page.goto(tmp_html.as_uri(), wait_until="networkidle")
                page.wait_for_timeout(400)
                page.pdf(
                    path=str(output_pdf),
                    format="A4",
                    print_background=True,
                    display_header_footer=True,
                    header_template='<div style="font-size:7px;color:#94a3b8;width:100%;padding:0 13mm;display:flex;justify-content:space-between;"><span>FinOps Pessoal 2026–2028 — Dossiê UI/UX para Figma AI</span><span>Data-base: 28/12/2026</span></div>',
                    footer_template='<div style="font-size:7px;color:#94a3b8;width:100%;padding:0 13mm;display:flex;justify-content:space-between;"><span>Documento gerado automaticamente a partir da aplicação real</span><span>Página <span class="pageNumber"></span> de <span class="totalPages"></span></span></div>',
                    margin={"top": "14mm", "bottom": "15mm", "left": "13mm", "right": "13mm"},
                )
            finally:
                browser.close()
    finally:
        tmp_html.unlink(missing_ok=True)


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")

    print("1/4 Validando e gerando docs/figma_prompts.md...")
    prompt_report = validate_and_write_prompts()
    for r in prompt_report:
        print(f"   - {r['id']}: {r['crlf']} chars CRLF ({r['lf']} LF) [OK <= 1900]")

    reuse_shots = "--reuse-shots" in sys.argv
    if reuse_shots and SHOTS_DIR.exists():
        print("2/4 Reutilizando screenshots já capturados em docs/screenshots/...")
        shots = {
            "dash_dark_desktop": SHOTS_DIR / "01_dashboard_dark_desktop.png",
            "dash_light_desktop": SHOTS_DIR / "01_dashboard_light_desktop.png",
            "modal_desktop": SHOTS_DIR / "06_modal_fab_desktop.png",
            "importar_init_desktop": SHOTS_DIR / "02_importar_inicial_desktop.png",
            "importar_preview_desktop": SHOTS_DIR / "02_importar_preview_desktop.png",
            "projecao_desktop": SHOTS_DIR / "03_projecao_desktop.png",
            "viagem_desktop": SHOTS_DIR / "04_viagem_desktop.png",
            "historico_desktop": SHOTS_DIR / "05_historico_desktop.png",
            "dash_dark_mobile": SHOTS_DIR / "01_dashboard_dark_mobile.png",
            "dash_light_mobile": SHOTS_DIR / "01_dashboard_light_mobile.png",
            "modal_mobile": SHOTS_DIR / "06_modal_fab_mobile.png",
            "importar_preview_mobile": SHOTS_DIR / "02_importar_preview_mobile.png",
            "projecao_mobile": SHOTS_DIR / "03_projecao_mobile.png",
            "viagem_mobile": SHOTS_DIR / "04_viagem_mobile.png",
            "historico_mobile": SHOTS_DIR / "05_historico_mobile.png",
        }
    else:
        print(f"2/4 Subindo servidor Next.js em {BASE_URL} e capturando screenshots reais...")
        proc = start_next_server()
        try:
            shots = capture_all_screenshots()
            print(f"   - {len(shots)} screenshots capturados em {SHOTS_DIR}")
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except Exception:
                proc.kill()

    print("3/4 Montando e renderizando docs/FinOps_UI_UX_Dossier_Figma.pdf...")
    html_doc = build_dossier_html(shots, prompt_report)
    render_pdf_from_html(html_doc, PDF_OUT)

    # 4/4 Valida PDF com pypdf/fitz
    import fitz

    doc = fitz.open(str(PDF_OUT))
    page_count = len(doc)
    doc.close()
    size_kb = PDF_OUT.stat().st_size / 1024
    print(f"4/4 PDF gerado e validado com sucesso: {PDF_OUT} ({page_count} páginas, {size_kb:.1f} KB)")

    summary = {
        "pdf_path": str(PDF_OUT),
        "pdf_pages": page_count,
        "pdf_size_kb": round(size_kb, 1),
        "prompts_path": str(PROMPTS_OUT),
        "prompts": [
            {"id": r["id"], "crlf": r["crlf"], "lf": r["lf"]} for r in prompt_report
        ],
        "screenshots": {k: str(v) for k, v in shots.items()},
    }
    print("SUMMARY_JSON:" + json.dumps(summary, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
