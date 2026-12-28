FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=7860

RUN apt-get update && apt-get install -y --no-install-recommends \
    libglib2.0-0 \
    libsm6 \
    libxext6 \
    libxrender1 \
    libgl1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY parser/requirements.txt ./parser/requirements.txt
RUN pip install --no-cache-dir -r parser/requirements.txt

COPY parser ./parser

EXPOSE 7860

CMD ["sh", "-c", "uvicorn parser.api:app --host 0.0.0.0 --port ${PORT:-7860}"]
