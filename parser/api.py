from __future__ import annotations

import hmac
import os
import tempfile
from pathlib import Path
from typing import Literal, Optional

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile

from parser.cli import parse_file

app = FastAPI(title="FinOps Pessoal — Serviço OCR & Parsing", version="1.1.0")


def _verify_token(x_parser_token: Optional[str]) -> None:
    expected = os.environ.get("PARSER_API_TOKEN", "").strip()
    if not expected:
        return
    if not x_parser_token or not hmac.compare_digest(x_parser_token.strip(), expected):
        raise HTTPException(status_code=401, detail="Token X-Parser-Token inválido ou ausente.")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/parse")
async def parse_endpoint(
    file: UploadFile = File(...),
    mode: Literal["auto", "pdf", "screenshot"] = Form("auto"),
    ref_date: str = Form("2026-12-28"),
    engine: Literal["auto", "rapidocr", "gemini"] = Form("auto"),
    x_parser_token: Optional[str] = Header(default=None, alias="X-Parser-Token"),
) -> dict:
    _verify_token(x_parser_token)

    suffix = Path(file.filename or "upload.bin").suffix or ".bin"
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Arquivo vazio.")

    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(content)
        tmp_path = Path(tmp.name)

    try:
        doc = parse_file(tmp_path, mode=mode, ref_date=ref_date, engine=engine)
        doc.nome_arquivo = file.filename or tmp_path.name
        return doc.model_dump()
    finally:
        tmp_path.unlink(missing_ok=True)
