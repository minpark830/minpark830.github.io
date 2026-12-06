"""Fetch the exact GPT-2 release used in both experiments."""
import argparse
import hashlib
import os
from pathlib import Path
import time

import requests

REVISION = "607a30d783dfa663caf39e06633721c8d4cfcd7e"
FILES = ["config.json", "tokenizer.json", "tokenizer_config.json", "model.safetensors"]

def fetch(destination):
    destination.mkdir(parents=True, exist_ok=True)
    for name in FILES:
        path = destination / name
        url = f"https://huggingface.co/openai-community/gpt2/resolve/{REVISION}/{name}"
        with requests.get(url, params={"download": "true", "nonce": str(time.time_ns())}, stream=True, timeout=(25, 180)) as response:
            response.raise_for_status()
            temporary = path.with_suffix(".part")
            digest = hashlib.sha256()
            with temporary.open("wb") as out:
                for chunk in response.iter_content(1024 * 1024):
                    out.write(chunk)
                    digest.update(chunk)
            os.replace(temporary, path)
            print(digest.hexdigest(), name, flush=True)

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    fetch(parser.parse_args().directory)
