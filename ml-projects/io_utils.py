"""Download pinned public experiment inputs and emit small web artifacts."""
import hashlib
import json
from pathlib import Path
from urllib.request import urlopen

DATA = Path(__file__).parent / ".cache"
OUTPUT = Path(__file__).parents[1] / "src" / "data" / "ml"


def fetch(name, url, checksum, cache=DATA):
    cache.mkdir(parents=True, exist_ok=True)
    destination = cache / name
    if destination.exists() and hashlib.sha256(destination.read_bytes()).hexdigest() == checksum:
        return destination
    with urlopen(url, timeout=90) as response:
        content = response.read()
    if hashlib.sha256(content).hexdigest() != checksum:
        raise ValueError(f"Unexpected SHA-256 for {name}")
    destination.write_bytes(content)
    return destination


def save(name, data):
    OUTPUT.mkdir(parents=True, exist_ok=True)
    (OUTPUT / name).write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n")
