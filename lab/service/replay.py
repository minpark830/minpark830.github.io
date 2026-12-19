"""Real loopback requests over HTTP. Synthetic vectors exercise protocol behavior only."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from http.client import HTTPConnection
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread

from server import Handler, MODEL, VERSION, encode, make_server


class Quiet(Handler):
    def log_message(self, *args):
        pass


@contextmanager
def running(db):
    with make_server(db, handler=Quiet) as http:
        worker = Thread(target=http.serve_forever, kwargs={"poll_interval":.02})
        worker.start()
        try:
            yield http.server_port
        finally:
            http.shutdown()
            worker.join()


def request(port, payload=None):
    conn = HTTPConnection("127.0.0.1", port, timeout=8)
    try:
        if payload is None:
            conn.request("GET", "/metrics")
        else:
            body = payload if isinstance(payload, bytes) else encode(payload)
            conn.request("POST", "/predict", body, {"Content-Type":"application/json"})
        response = conn.getresponse()
        return response.status, json.loads(response.read())
    finally:
        conn.close()


def replay(db, name, initial):
    rows = []
    specs = []
    for i in range(24):
        key = i
        kind = "New input"
        values = [float(v)*(1+i/100) for v in MODEL["mean"]]
        if name == "Retries" and i%4 in (1,2):
            kind = "Retry"
            key = i-i%4
            values = specs[key]["values"]
        if name == "Bad inputs" and i%4:
            kind = ["", "Key conflict", "Stale model", "Short vector"][i%4]
            if i%4 == 1:
                key = i-1
            elif i%4 == 3:
                values = values[:-1]
        specs.append(dict(key=f"sample-{key}", values=values,
                          model="old" if kind == "Stale model" else VERSION))
        rows.append(kind)
    responses = []
    # Close and reopen the server halfway through the sequence.
    for start in [0, 12]:
        with running(db) as port:
            for i in range(start, start+12):
                code, body = request(port,specs[i])
                assert code == {"Retry":200,"New input":201,"Key conflict":409,
                                "Short vector":422,"Stale model":412}[rows[i]]
                if code == 200:
                    assert body == responses[i-i%4][1]
                _, m = request(port)
                responses.append((code,body,m))
    writes = [m["records"] for _,_,m in responses]
    hits = [m["replays"] for _,_,m in responses]
    rejected = [i+1-a-b for i,(a,b) in enumerate(zip(writes,hits))]
    assert [writes[-1], hits[-1], rejected[-1]] == initial
    return dict(name=name, x=list(range(1,25)), y=[writes,hits,rejected],
                focus=13, stats=list(map(str, initial)),
                detail=[f"{s['key']} · {kind} · HTTP {res[0]}" for s,kind,res in zip(specs,rows,responses)])


def check(db):
    payload = dict(key="collision",model=VERSION,values=[1]*128)
    with running(db) as port, ThreadPoolExecutor(6) as pool:
        results = list(pool.map(lambda _: request(port,payload), range(48)))
        assert sorted(s for s,_ in results) == [200]*47+[201]
        assert all(obj == results[0][1] for _,obj in results)
        assert request(port,b"{")[0] == 400
        assert request(port,b"x"*16385)[0] == 413
        assert request(port,dict(payload, values=[False]*128))[0] == 422
        assert request(port,dict(payload, values=[0]*128))[0] == 409
    with running(db) as port:
        assert request(port, payload) == (200, results[0][1])
        assert request(port)[1]["replays"] == 48


if __name__ == "__main__":
    with TemporaryDirectory() as folder:
        check(Path(folder)/"race.db")
        cases = [replay(Path(folder)/f"{i}.db", name, want) for i,(name,want) in enumerate([
            ("Retries",[12,12,0]), ("Bad inputs",[6,0,18]), ("Clean",[24,0,0])])]
    Path("public/assets/lab/service.json").write_text(json.dumps(cases,separators=(",",":"))+"\n")
    print(VERSION, "race, restart, malformed inputs and 72 sequential requests passed")
