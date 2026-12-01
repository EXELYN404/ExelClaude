# llama.cpp's own server image carries the compiled binary and its shared libs;
# the router and the model download are layered on top.
FROM ghcr.io/ggml-org/llama.cpp:server

USER root
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-venv ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && python3 -m venv /opt/venv \
 && /opt/venv/bin/pip install --no-cache-dir "fastapi" "uvicorn[standard]" "httpx" "huggingface_hub"
ENV PATH=/opt/venv/bin:$PATH
ENV MODELS_DIR=/models

COPY download.py /app/download.py
RUN python3 /app/download.py

COPY router.py /app/router.py

EXPOSE 7860
CMD ["python3", "/app/router.py"]
