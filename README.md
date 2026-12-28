# FinOps Pessoal 2026–2028

Web App pessoal de controle financeiro em **Regime de Caixa** com **Arquitetura de Dois Relógios (Dia 6 vs. Dia 22)**, banco SQLite local / Turso libSQL na nuvem (Drizzle ORM), serviço OCR para faturas PDF rasterizadas e prints mobile, simulador de fluxo de caixa 2026–2028, planejador **Viagem Europa 2027** e **PWA nativo para iPhone**.

---

## Stack
- **Frontend & API:** Next.js 15 (App Router), TypeScript, Tailwind CSS v4, Recharts, Lucide Icons, tema Dark/Light executivo (Design System Figma Obsidian + Mint), PWA iOS (`manifest.ts`, `apple-touch-icon`, `viewportFit: cover` e safe areas).
- **Banco de Dados:** SQLite local (`data/finops.db`) ou **Turso libSQL** na nuvem via Drizzle ORM + Repository Pattern (`IFinOpsRepository`).
- **Ingestão & OCR:**
  - **Local / Docker (`parser/`):** Python (`pypdf` + `pdfplumber` + `pypdfium2` 300 DPI + split vertical 2 colunas + `rapidocr` ONNX offline) com FastAPI e proteção opcional `X-Parser-Token`.
  - **Serverless (Vercel):** fallback nativo em TypeScript via **Gemini Vision** (`GEMINI_API_KEY`) com o mesmo contrato JSON e reconciliação matemática.
- **Segurança:** Middleware Edge com cookie `HttpOnly; Secure; SameSite=Lax` assinado por HMAC-SHA256 (`APP_PIN`) + `Authorization: Bearer <CRON_SECRET>` nas rotas `/api/automations`.
- **Testes:** Vitest (regras financeiras, critérios de aceite, automações e auth) e Pytest (PDF real de 6 páginas e 2 prints JPEG).

---

## Uso Local (PC)

```powershell
pnpm dev
```
Acesse `http://localhost:3000`. Sem `APP_PIN` configurado, o acesso local é direto.

Para resetar o banco local com a base auditada (`28/12/2026`):
```powershell
pnpm db:reset
```

### Testes Obrigatórios
```powershell
pnpm typecheck
pnpm test
.venv\Scripts\pytest.exe parser\tests -v
pnpm build
```

---

## Deploy Gratuito 24/7 (Vercel + Turso + OCR + Cron + Instalação no iPhone)

Você pode rodar o FinOps Pessoal **24/7 na nuvem a custo zero**, sem depender do PC ligado:

### 1. Criar Banco Gratuito no Turso (libSQL)
1. Crie uma conta gratuita em `https://turso.tech` e crie o banco `finops-pessoal`.
2. Gere a URL (`libsql://finops-pessoal-SEU_USER.turso.io`) e o token (`DATABASE_AUTH_TOKEN`).
3. Do seu PC (uma única vez), popule o banco remoto com a base auditada:
   ```powershell
   $env:DATABASE_URL="libsql://finops-pessoal-SEU_USER.turso.io"
   $env:DATABASE_AUTH_TOKEN="seu-token-turso"
   pnpm db:seed
   ```
   *(Como `data/seed_dados_auditados.json` e `raw/` ficam fora do Git via `.gitignore`, seus dados sensíveis nunca vão para o repositório.)*

### 2. Escolher o Motor OCR na Nuvem (2 opções gratuitas)
- **Opção A — Zero servidor extra (mais simples):** gere uma chave gratuita do Google AI Studio e defina `GEMINI_API_KEY` na Vercel. A rota `/api/import/parse` usa automaticamente o fallback **Gemini Vision em TypeScript** com a mesma reconciliação matemática.
- **Opção B — Container RapidOCR gratuito (Hugging Face Spaces ou Render):**
  1. Crie um Space Docker no Hugging Face (ou Web Service Docker no Render) apontando para `parser/Dockerfile`.
  2. Defina `PARSER_API_TOKEN` no container (e opcionalmente `GEMINI_API_KEY`).
  3. Na Vercel, configure `PARSER_API_URL=https://seu-espaco.hf.space` e o mesmo `PARSER_API_TOKEN`.

### 3. Deploy do App na Vercel (Grátis)
1. Suba o repositório para um repositório **privado** no GitHub (verifique que `raw/`, `data/finops.db`, `data/seed_dados_auditados.json` e `.env*` estão ignorados).
2. Importe o projeto na `https://vercel.com` e adicione as variáveis de ambiente:
   - `DATABASE_URL` (URL Turso `libsql://...`)
   - `DATABASE_AUTH_TOKEN` (token Turso)
   - `APP_PIN` (PIN/senha para proteger acesso na internet)
   - `SESSION_SECRET` (string aleatória longa)
   - `CRON_SECRET` (segredo para agendamentos)
   - `GEMINI_API_KEY` e/ou `PARSER_API_URL` + `PARSER_API_TOKEN`
3. Clique em **Deploy**. Ao abrir a URL, a tela `/login` solicitará seu PIN e salvará a sessão por 30 dias em cookie assinado.

### 4. Agendar as 3 Rotinas Gratuitamente (`cron-job.org` ou GitHub Actions)
Configure chamadas `POST https://SEU_APP.vercel.app/api/automations` com header `Authorization: Bearer SEU_CRON_SECRET` e `Content-Type: application/json`:
- **Diária (09h00 — EUR/BRL):** body `{"job":"COTACAO_EUR"}`
- **Dia 22 (08h00 — Fechamento de Ciclo):** body `{"job":"FECHAMENTO_DIA_22"}`
- **Dia 6 (08h00 — Consolidação de Quitação):** body `{"job":"CONSOLIDACAO_DIA_6"}`

### 5. Instalar como App Nativo no iPhone (PWA iOS)
1. Abra a URL do seu app na Vercel pelo **Safari** no iPhone.
2. Toque no botão **Compartilhar** (quadrado com seta para cima) → **Adicionar à Tela de Início** → **Adicionar**.
3. Abra o ícone **FinOps** na tela inicial: ele abre em tela cheia (`standalone`), respeitando Dynamic Island/notch e barra Home, com desbloqueio por PIN.

### Alternativa: Docker Compose (VM gratuita / Oracle Cloud / Self-hosted)
```bash
cp .env.example .env
# Preencha APP_PIN, CRON_SECRET, etc. em .env
docker compose up -d --build
```
Sobe o Next.js (`:3000`) integrado ao serviço Python RapidOCR (`:7860`).
