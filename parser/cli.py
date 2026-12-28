from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Literal

from parser.pipelines.itau_pdf import parse_itau_pdf
from parser.pipelines.mobile_print import parse_mobile_screenshot
from parser.schemas import ParsedDocument


def parse_file(
    file_path: Path,
    mode: Literal["auto", "pdf", "screenshot"] = "auto",
    ref_date: str = "2026-12-28",
    engine: Literal["auto", "rapidocr", "gemini"] = "auto",
) -> ParsedDocument:
    ext = file_path.suffix.lower()
    resolved_mode = mode
    if mode == "auto":
        resolved_mode = "pdf" if ext == ".pdf" else "screenshot"

    if resolved_mode == "pdf":
        return parse_itau_pdf(file_path, ref_date_iso=ref_date, prefer_engine=engine)
    return parse_mobile_screenshot(file_path, ref_date_iso=ref_date, prefer_engine=engine)


def main(argv: list[str] | None = None) -> int:
    # Garante saída UTF-8 limpa no Windows PowerShell
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")

    argp = argparse.ArgumentParser(description="FinOps Pessoal — Parser OCR Itaú PDF & Prints")
    sub = argp.add_subparsers(dest="command", required=True)

    p_parse = sub.add_parser("parse", help="Processa um PDF de fatura ou print mobile")
    p_parse.add_argument("file", type=Path, help="Caminho do arquivo .pdf, .jpg, .jpeg ou .png")
    p_parse.add_argument("--mode", choices=["auto", "pdf", "screenshot"], default="auto")
    p_parse.add_argument("--ref-date", default="2026-12-28", help="Data de referência YYYY-MM-DD")
    p_parse.add_argument("--engine", choices=["auto", "rapidocr", "gemini"], default="auto")
    p_parse.add_argument("--pretty", action="store_true")

    args = argp.parse_args(argv)
    if args.command == "parse":
        if not args.file.exists():
            print(json.dumps({"error": f"Arquivo não encontrado: {args.file}"}), file=sys.stderr)
            return 2
        doc = parse_file(args.file, mode=args.mode, ref_date=args.ref_date, engine=args.engine)
        indent = 2 if args.pretty else None
        print(json.dumps(doc.model_dump(), ensure_ascii=False, indent=indent))
        return 0
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
