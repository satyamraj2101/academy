"""The script-writing model, hosted on Modal (uses the free credit; billed by the second only while it runs).

An open model (OpenAI's gpt-oss-120b, Apache 2.0) served by vLLM as an OpenAI-compatible web server. It replaces the free API tiers
(daily quotas, tiny per-minute token limits) for writing lesson scripts, so script writing is consistent and never waits on a vendor.

    modal secret create academy-llm LLM_API_KEY=<a long random key> MODAL_LLM_KEY=<the same key>
    modal deploy cloud/llm.py            -> prints the URL; the first request starts the GPU (about 5-10 minutes the very first time,
                                            when the 65 GB of weights are downloaded into a Volume, then about 2-4 minutes)
    modal run cloud/llm.py               -> a short test

The container stays up for 10 minutes after the last request, so a batch of lessons shares one start. Cost is the GPU time:
about $4.5 an hour on an H200 (the 120B model does not fit an 80 GB H100 with room to run).
"""
import json
import os
import subprocess
import urllib.request

import modal

MODEL = "openai/gpt-oss-120b"
VLLM_PORT = 8000
MINUTES = 60

app = modal.App("academy-llm")
image = (
    modal.Image.from_registry("nvidia/cuda:12.8.1-devel-ubuntu22.04", add_python="3.12")
    .entrypoint([])
    .uv_pip_install("vllm==0.18.1", "huggingface_hub[hf_transfer]==0.36.0")
    .env({"HF_HUB_ENABLE_HF_TRANSFER": "1"})
)
hf_cache = modal.Volume.from_name("huggingface-cache", create_if_missing=True)
vllm_cache = modal.Volume.from_name("vllm-cache", create_if_missing=True)


@app.function(
    image=image,
    gpu="H200",
    scaledown_window=4 * MINUTES,      # stay warm this long after the last request (jobs queued together share one start; an idle GPU costs about $4.50 an hour)
    timeout=30 * MINUTES,
    volumes={"/root/.cache/huggingface": hf_cache, "/root/.cache/vllm": vllm_cache},
    secrets=[modal.Secret.from_name("academy-llm")],
)
@modal.concurrent(max_inputs=8)
@modal.web_server(port=VLLM_PORT, startup_timeout=30 * MINUTES)
def serve():
    cmd = [
        "vllm", "serve", MODEL,
        "--served-model-name", MODEL, "llm",
        "--host", "0.0.0.0", "--port", str(VLLM_PORT),
        "--api-key", os.environ["LLM_API_KEY"],
        "--async-scheduling",
        "--tensor-parallel-size", "1",
        "--kv-cache-dtype", "fp8",
        "--max-model-len", "32768",
        "--max-num-batched-tokens", "16384",
        "--max-num-seqs", "8",
    ]
    subprocess.Popen(cmd)


@app.local_entrypoint()
def test(url: str = ""):
    """A short test: wakes the server, asks one question and prints the answer."""
    url = url or serve.get_web_url()
    key = os.environ.get("MODAL_LLM_KEY", "")
    print("server:", url)
    import time
    for _ in range(120):                       # the first start can take a few minutes
        try:
            if urllib.request.urlopen(url + "/health", timeout=60).status == 200:
                break
        except Exception:
            time.sleep(10)
    req = urllib.request.Request(url + "/v1/chat/completions", method="POST",
                                 headers={"Content-Type": "application/json", "Authorization": f"Bearer {key}"},
                                 data=json.dumps({"model": "llm", "max_tokens": 400, "messages": [{"role": "system", "content": "Reasoning: low"}, {"role": "user", "content": "In one sentence, what is a contract?"}]}).encode())
    print(json.loads(urllib.request.urlopen(req, timeout=600).read())["choices"][0]["message"]["content"])
