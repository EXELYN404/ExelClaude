"""Bake both GGUF files into the image so a cold start does not download them."""

import os
from huggingface_hub import hf_hub_download

MODELS_DIR = os.environ.get("MODELS_DIR", "/models")

FILES = [
    ("Qwen/Qwen2.5-Coder-3B-Instruct-GGUF", "qwen2.5-coder-3b-instruct-q4_k_m.gguf", "qwen.gguf"),
    ("nvidia/NVIDIA-Nemotron-3-Nano-4B-GGUF", "NVIDIA-Nemotron3-Nano-4B-Q4_K_M.gguf", "nemotron.gguf"),
]


def main() -> None:
    os.makedirs(MODELS_DIR, exist_ok=True)
    for repo, filename, target in FILES:
        path = os.path.join(MODELS_DIR, target)
        if os.path.exists(path) and os.path.getsize(path) > 0:
            continue
        print(f"downloading {repo}/{filename}", flush=True)
        hf_hub_download(repo_id=repo, filename=filename, local_dir=MODELS_DIR)
        os.replace(os.path.join(MODELS_DIR, filename), path)


if __name__ == "__main__":
    main()
