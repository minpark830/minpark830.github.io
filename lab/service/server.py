"""Loopback inference service. Run from the repository root with python3 lab/service/server.py."""
from contextlib import closing
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
import sqlite3
import sys

DRIFT = Path(__file__).resolve().parents[1] / "drift"
sys.path.insert(0, str(DRIFT))
from predict import probabilities

WEIGHTS = (DRIFT/"model.json").read_bytes()
MODEL = json.loads(WEIGHTS)
VERSION = sha256(WEIGHTS).hexdigest()[:16]


def encode(data):
    return json.dumps(data, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


class Store:
    def __init__(self, db):
        self.db = db
        with closing(sqlite3.connect(db)) as con:
            con.execute("PRAGMA journal_mode=WAL")
            con.execute("""CREATE TABLE IF NOT EXISTS requests (
                k TEXT PRIMARY KEY, digest TEXT NOT NULL, model TEXT NOT NULL,
                answer BLOB NOT NULL, confidence REAL NOT NULL,
                hits INTEGER NOT NULL DEFAULT 0)""")

    def stats(self):
        with closing(sqlite3.connect(self.db)) as con:
            n, hits, score = con.execute(
                "SELECT COUNT(*), SUM(hits), AVG(confidence) FROM requests WHERE model=?",
                (VERSION,)).fetchone()
            return dict(model=VERSION, records=n, replays=hits or 0, mean_confidence=score)

    def predict(self, payload):
        if not isinstance(payload, dict) or set(payload) != {"key", "model", "values"}:
            return 400, dict(error="Expected key, model and values")
        key = payload["key"]
        if not isinstance(key, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", key):
            return 400, dict(error="Invalid request key")
        if payload["model"] != VERSION:
            return 412, dict(error="Model version mismatch", model=VERSION)
        try:
            scores = probabilities(MODEL, payload["values"])
            digest = sha256(encode([VERSION, payload["values"]])).hexdigest()
        except (ValueError, OverflowError):
            return 422, dict(error="Invalid feature vector")
        confidence = max(scores)
        answer = dict(model=VERSION, label=MODEL["classes"][scores.index(confidence)],
                      confidence=confidence)
        # Score outside the transaction. Concurrent retries may recompute, but
        # the unique key serializes persistence, even after a process restart.
        with closing(sqlite3.connect(self.db, timeout=5)) as con, con:
            con.execute("BEGIN IMMEDIATE")
            existing = con.execute("SELECT digest,answer FROM requests WHERE k=?", (key,)).fetchone()
            if existing:
                if existing[0] != digest:
                    return 409, dict(error="Key already used for another input")
                con.execute("UPDATE requests SET hits=hits+1 WHERE k=?", (key,))
                return 200, json.loads(existing[1])
            con.execute("INSERT INTO requests(k,digest,model,answer,confidence) VALUES(?,?,?,?,?)",
                        (key, digest, VERSION, encode(answer), confidence))
            return 201, answer


class Handler(BaseHTTPRequestHandler):
    def send_json(self, status, obj):
        body = encode(obj)
        self.send_response(status)
        self.send_header("Content-Type","application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/metrics":
            self.send_json(200, self.server.store.stats())
        else:
            self.send_json(404, dict(error="Unknown route"))

    def do_POST(self):
        if self.path != "/predict":
            return self.send_json(404, dict(error="Unknown route"))
        if self.headers.get_content_type() != "application/json":
            return self.send_json(415, dict(error="Use JSON"))
        try:
            size = int(self.headers.get("Content-Length","0"))
            if not 0 < size <= 16384:
                return self.send_json(413, dict(error="Invalid body size"))
            payload = json.loads(self.rfile.read(size))
        except (ValueError, RecursionError):
            return self.send_json(400, dict(error="Malformed request"))
        try:
            self.send_json(*self.server.store.predict(payload))
        except sqlite3.OperationalError:
            self.send_json(503, dict(error="Storage unavailable"))


def make_server(db, port=0, handler=Handler):
    service = ThreadingHTTPServer(("127.0.0.1", port), handler)
    service.store = Store(db)
    return service


if __name__ == "__main__":
    with make_server(sys.argv[1] if len(sys.argv)>1 else "lab/service/replay.sqlite", 8765) as app:
        print("Model", VERSION, "at http://127.0.0.1:8765")
        app.serve_forever()
