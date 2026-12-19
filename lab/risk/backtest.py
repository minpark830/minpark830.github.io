"""One-step EUR/USD variance forecasts. No prices from the forecast day enter a fit."""
from datetime import datetime
from hashlib import sha256
from pathlib import Path
import json
import re
import sys
from urllib.request import urlopen

import numpy as np

ROOT = Path(__file__).resolve().parent
URL = "https://www.federalreserve.gov/releases/h10/hist/dat00_eu.htm"
CSV = ROOT / "h10.csv"
GRID = [.80, .85, .90, .94, .97, .99]


def snapshot(html):
    rows = []
    for stamp, rate in re.findall(r">(\s*\d{1,2}-[A-Z]{3}-\d\d)\s*</th>\s*<td[^>]*>\s*([\d.]+)\s*</td>", html):
        day = datetime.strptime(stamp.strip(), "%d-%b-%y").date()
        if 2000 <= day.year <= 2025:
            rows.append(f"{day},{rate}")
    if len(rows) < 6300 or not rows[-1].startswith("2025-12-31,"):
        raise ValueError("Check the source format and date range")
    return "date,usd_per_euro\n"+"\n".join(rows)+"\n"


def forecasts(r, decay):
    sq = r*r
    ewma = np.empty(len(r))
    ewma[0] = .01**2
    for t in range(1, len(r)):
        ewma[t] = decay*ewma[t-1] + (1-decay)*sq[t-1]
    cumulative = np.r_[0, np.cumsum(sq)]
    t = np.arange(len(r))
    rolling = (cumulative[t]-cumulative[np.maximum(t-21, 0)]) / np.clip(t, 1, 21)
    expanding = cumulative[t] / np.maximum(t, 1)
    return np.maximum([ewma, rolling, expanding], 1e-12)


def loss(r, variance):
    # Gaussian quasi-likelihood, up to terms that cancel in paired comparisons.
    return np.log(variance) + (r**2)/variance


def paired_interval(diff, length, repeats=2000):
    rng = np.random.default_rng(830)
    n = len(diff)
    boot = []
    for _ in range(repeats):
        starts = rng.integers(n, size=(n+length-1)//length)
        indices = (starts[:, None] + np.arange(length)) % n
        boot.append(diff[indices.ravel()[:n]].mean())
    return np.quantile(boot, [.025, .975])


def backtest():
    data = np.loadtxt(CSV, delimiter=",", skiprows=1, dtype=str)
    dates = data[1:,0]
    assert np.all(data[1:,0] > data[:-1,0])
    r = np.diff(np.log(data[:,1].astype(float)))
    tune = (dates >= "2001") & (dates < "2008")
    test = dates >= "2008"
    decay = min(GRID, key=lambda d: loss(r[tune], forecasts(r, d)[0, tune]).mean())
    v = forecasts(r, decay)
    cut = len(r)//2
    shocked = r.copy()
    shocked[cut:] += .4
    np.testing.assert_array_equal(v[:,:cut+1], forecasts(shocked, decay)[:,:cut+1])
    np.testing.assert_allclose(v[1,cut], np.mean(r[cut-21:cut]**2))
    scores = loss(r, v)
    gap = scores[0]-scores[1]
    print("λ", decay, "N", test.sum(), "QLIKE gaps to rolling", (scores[:,test]-scores[1,test]).mean(1))
    intervals = {}
    for b in [5, 21, 63]:
        intervals[b] = paired_interval(gap[test], b).round(5).tolist()
    print("Paired intervals", intervals, "CSV SHA256", sha256(CSV.read_bytes()).hexdigest())
    annual = []
    for year in range(2008, 2026):
        mask = np.char.startswith(dates, str(year))
        annual.append(dict(year=year, n=int(mask.sum()), gap=round(float(gap[mask].mean()),5)))
    print("Wins",sum(d["gap"] < 0 for d in annual))
    cases = []
    for year in [2020, 2008, 2022, 2025]:
        mask = np.char.startswith(dates, str(year))
        vol = 100*np.sqrt(v[:,mask]*252)
        stats = [str(int(mask.sum())), f"{gap[mask].mean():+.3f}", f"{vol[0].max():.1f}%"]
        print(year, stats)
        cases.append(dict(name=str(year), x=dates[mask].tolist(), y=vol.round(3).tolist(),
                          focus=int(vol[0].argmax()), stats=stats))
    cases[0]["evaluation"] = dict(annual=annual, intervals=intervals, decay=decay,
                                 gap=round(float(gap[test].mean()),5))
    Path("public/assets/lab/risk.json").write_text(json.dumps(cases,separators=(",",":"))+"\n")


if __name__ == "__main__":
    if len(sys.argv) > 1:
        html = urlopen(URL, timeout=45).read() if sys.argv[1]=="--fetch" else Path(sys.argv[1]).read_bytes()
        csv = snapshot(html.decode("utf8"))
        if CSV.exists() and csv != CSV.read_text():
            raise ValueError("Source changed. Review revisions before replacing the pinned copy.")
        CSV.write_text(csv)
    backtest()
