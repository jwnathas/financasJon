from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, Field


SectionType = Literal[
    "NACIONAL",
    "INTERNACIONAL",
    "IOF",
    "OUTROS",
    "ENCARGOS",
    "PROXIMAS_FATURAS",
    "PRINT_APP",
]


class ParsedItem(BaseModel):
    secao: SectionType
    cartao_final: Optional[str] = None
    titular_cartao: Optional[str] = None
    data_compra: Optional[str] = None  # YYYY-MM-DD
    data_raw: Optional[str] = None  # DD/MM
    descricao: str
    categoria_fatura: Optional[str] = None
    canal_pagamento: Optional[str] = None  # Cartão físico / Apple pay
    valor_brl: float
    valor_total_compra: Optional[float] = None  # Em prints "R$ 570,30 em 5x"
    valor_original_moeda: Optional[float] = None
    moeda_original: Optional[str] = None
    cotacao_conversao: Optional[float] = None
    parcela_atual: Optional[int] = None
    total_parcelas: Optional[int] = None
    confianca_ocr: float = 1.0


class CardSubtotalValidation(BaseModel):
    cartao_final: str
    titular: str
    subtotal_declarado: Optional[float] = None
    soma_extraida: float
    diferenca: float
    valido: bool
    qtd_itens: int


class FutureInstallmentsSummary(BaseModel):
    proxima_fatura_declarado: Optional[float] = None
    demais_faturas_declarado: Optional[float] = None
    total_proximas_declarado: Optional[float] = None
    soma_itens_extraidos: float = 0.0
    qtd_itens: int = 0


class InvoiceMetadata(BaseModel):
    emissao: Optional[str] = None
    vencimento: Optional[str] = None
    previsao_prox_fechamento: Optional[str] = None
    limite_total: Optional[float] = None
    lancamentos_atuais_declarado: Optional[float] = None
    encargos_declarado: Optional[float] = None
    total_fatura_declarado: Optional[float] = None
    total_internacional_declarado: Optional[float] = None
    iof_internacional_declarado: Optional[float] = None
    total_outros_declarado: Optional[float] = None


class ValidationReport(BaseModel):
    valido_geral: bool
    total_fatura_declarado: Optional[float] = None
    total_extraido_soma: float
    divergencia_total: float
    subtotais_cartoes: list[CardSubtotalValidation] = Field(default_factory=list)
    proximas_faturas: FutureInstallmentsSummary = Field(default_factory=FutureInstallmentsSummary)
    avisos: list[str] = Field(default_factory=list)


class ParsedDocument(BaseModel):
    tipo_origem: Literal["PDF_ITAU", "PRINT_MOBILE"]
    nome_arquivo: str
    motor_extracao: Literal["NATIVE_TEXT", "RAPIDOCR", "GEMINI_VISION"]
    paginas_processadas: int
    metadata: InvoiceMetadata = Field(default_factory=InvoiceMetadata)
    itens: list[ParsedItem] = Field(default_factory=list)
    validacao: ValidationReport
