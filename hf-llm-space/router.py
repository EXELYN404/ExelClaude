"""OpenAI-compatible router: two llama-server children behind one port.

llama-server serves one model per process, and the model ids we must expose
contain a colon, which llama-server's router mode cannot express. Two children
on loopback ports plus this dispatcher keep the exact ids intact.
"""

import os
import signal
import subprocess
import sys
import threading
import time
from contextlib import asynccontextmanager

import httpx
import uvicorn
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response, StreamingResponse

MODELS_DIR = os.environ.get("MODELS_DIR", "/models")
CONTEXT = os.environ.get("LLAMA_CONTEXT", "8192")
PARALLEL = os.environ.get("LLAMA_PARALLEL", "2")
BINARY = os.environ.get("LLAMA_SERVER", "/app/llama-server")

QWEN_ID = "Qwen/Qwen2.5-Coder-3B-Instruct-GGUF:Q4_K_M"
NEMOTRON_ID = "nvidia/NVIDIA-Nemotron-3-Nano-4B-GGUF:Q4_K_M"

CHILDREN = [
    {"id": QWEN_ID, "port": 8081, "file": "qwen.gguf"},
    {"id": NEMOTRON_ID, "port": 8082, "file": "nemotron.gguf"},
]

processes: list[subprocess.Popen] = []


def spawn(child: dict) -> subprocess.Popen:
    cmd = [
        BINARY,
        "--model", os.path.join(MODELS_DIR, child["file"]),
        "--alias", child["id"],
        "--ctx-size", CONTEXT,
        "--parallel", PARALLEL,
        "--host", "127.0.0.1",
        "--port", str(child["port"]),
        "--jinja",
        "--no-webui",
    ]
    print(f"starting {child['id']} on {child['port']}", flush=True)
    return subprocess.Popen(cmd, stdout=sys.stdout, stderr=sys.stderr)


def wait_ready(port: int, timeout: float = 600.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with httpx.Client(timeout=2.0) as client:
                if client.get(f"http://127.0.0.1:{port}/health").status_code == 200:
                    return
        except Exception:
            pass
        time.sleep(2.0)
    raise RuntimeError(f"llama-server on {port} did not become ready")


@asynccontextmanager
async def lifespan(_: FastAPI):
    for child in CHILDREN:
        processes.append(spawn(child))
    threading.Thread(
        target=lambda: [wait_ready(child["port"]) for child in CHILDREN],
        daemon=True,
    ).start()
    yield
    for process in processes:
        if process.poll() is None:
            process.send_signal(signal.SIGTERM)


app = FastAPI(lifespan=lifespan)


def upstream_for(model: str | None) -> dict:
    for child in CHILDREN:
        if child["id"] == model:
            return child
    # Unknown id: keep the request alive on the code model instead of a 404.
    return CHILDREN[0]


@app.get("/")
def root():
    return {
        "service": "EXELYN LLM Router",
        "models": [child["id"] for child in CHILDREN],
        "usage": "POST /v1/chat/completions with Authorization: Bearer sk-no-key",
    }


@app.get("/health")
def health():
    ready = []
    for child in CHILDREN:
        try:
            with httpx.Client(timeout=2.0) as client:
                ready.append(client.get(f"http://127.0.0.1:{child['port']}/health").status_code == 200)
        except Exception:
            ready.append(False)
    return JSONResponse({"ok": all(ready), "ready": ready}, status_code=200 if all(ready) else 503)


@app.get("/v1/models")
def models():
    created = int(time.time())
    return {
        "object": "list",
        "data": [
            {"id": child["id"], "object": "model", "created": created, "owned_by": "exelyn"}
            for child in CHILDREN
        ],
    }


@app.post("/v1/chat/completions")
async def chat_completions(request: Request):
    body = await request.json()
    child = upstream_for(body.get("model"))
    body["model"] = child["id"]
    url = f"http://127.0.0.1:{child['port']}/v1/chat/completions"

    if body.get("stream"):
        client = httpx.AsyncClient(timeout=None)
        upstream = client.stream("POST", url, json=body)
        response = await upstream.__aenter__()

        async def relay():
            try:
                async for chunk in response.aiter_raw():
                    yield chunk
            finally:
                await response.aclose()
                await client.aclose()

        return StreamingResponse(
            relay(),
            media_type=response.headers.get("content-type", "text/event-stream"),
        )

    async with httpx.AsyncClient(timeout=None) as client:
        response = await client.post(url, json=body)
    return Response(
        content=response.content,
        status_code=response.status_code,
        media_type=response.headers.get("content-type", "application/json"),
    )


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "7860")))
