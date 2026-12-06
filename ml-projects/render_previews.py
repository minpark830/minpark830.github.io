"""Draw small portfolio images using the measured project results. Requires Pillow."""
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from io_utils import OUTPUT

ASSETS = OUTPUT.parents[2] / "public" / "assets" / "ml"
FRONTIER = Path(__file__).parent / "frontier-lm"
FONT = Path("/usr/share/fonts/truetype/dejavu")
COLORS = {"bg":"#10232e","paper":"#edf6fa","grid":"#415b6a","mint":"#87e8c5",
          "blue":"#9ecaff","orange":"#ffb374","dim":"#c8dbe4"}


def panel(title, subtitle):
    im = Image.new("RGB",(800,450),COLORS["bg"])
    draw = ImageDraw.Draw(im)
    label(draw,(42,29),title,31,True,"paper")
    label(draw,(42,77),subtitle,18,False,"dim")
    return im,draw


def label(draw, at, text, size, bold, color):
    font = ImageFont.truetype(FONT/("DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"),size)
    draw.text(at,text,font=font,fill=COLORS[color])


def forecast():
    data = json.loads((OUTPUT/"demand.json").read_text())
    rows = data["weeks"][0]["rows"][:72]
    im,d = panel("Next-hour demand","Held-out Capital Bikeshare forecasts · September 2012")
    limit = 1000
    def xy(n,v):
        return (80+670*n/(len(rows)-1),378-252*v/limit)
    for tick in (0,250,500,750,1000):
        _,y = xy(0,tick)
        d.line((80,y,750,y),fill=COLORS["grid"],width=1)
        label(d,(14,y-9),str(tick),17,False,"dim")
    for i,color in ((0,"blue"),(1,"mint")):
        previous = None
        for j,row in enumerate(rows):
            if row is None:
                previous = None
                continue
            point = xy(j,row[i])
            if previous: d.line((*previous,*point),fill=COLORS[color],width=4)
            previous = point
    label(d,(83,399),"Actual rentals",20,True,"blue")
    label(d,(339,399),"Boosted-tree forecast",20,True,"mint")
    im.save(ASSETS/"demand.webp",quality=78,method=6)


def retrieval():
    data = json.loads((OUTPUT/"retrieval.json").read_text())
    im,d = panel("Scientific evidence search","Mean Recall@10 · 300 SciFact queries")
    for i,(key,name,color) in enumerate([("bm25","BM25","orange"),
                                          ("dense","MiniLM","blue"),
                                          ("hybrid","Hybrid","mint")]):
        y = 141+85*i
        score = data["metrics"][key]["recall"]
        label(d,(43,y+2),name,23,True,"paper")
        d.rounded_rectangle((179,y,627,y+30),radius=5,fill=COLORS["grid"])
        d.rounded_rectangle((179,y,179+448*score,y+30),radius=5,fill=COLORS[color])
        label(d,(648,y-3),f"{100*score:.1f}%",25,True,color)
    label(d,(179,398),"0%",17,False,"dim")
    label(d,(573,398),"100%",17,False,"dim")
    im.save(ASSETS/"retrieval.webp",quality=78,method=6)



def measured_bars(filename, title, subtitle, rows, max_value, display):
    im, draw = panel(title, subtitle)
    row_height = 68 if len(rows) == 4 else 85
    for i, (name, value, color) in enumerate(rows):
        y = 137 + i * row_height
        label(draw, (42, y + 3), name, 18, True, "paper")
        left, right = 349, 650
        draw.rounded_rectangle((left, y, right, y + 30), radius=5, fill=COLORS["grid"])
        width = round((right - left) * value / max_value)
        if width:
            draw.rounded_rectangle((left, y, left + width, y + 30), radius=5, fill=COLORS[color])
        label(draw, (668, y + 1), display(value), 19, True, color)
    im.save(ASSETS / filename, quality=78, method=6)


def frontier():
    benchmark = json.loads((FRONTIER / "inference" / "results.json").read_text())
    throughput = [row["tokens_per_second"] for methods in benchmark["summary"].values() for row in methods]
    labels = ["Repeat · cached greedy", "Repeat · prompt lookup", "Prose · cached greedy", "Prose · prompt lookup"]
    measured_bars("exact-decoding.webp", "Decoding throughput", "GPT-2 on one CPU · generated tokens per second",
                  list(zip(labels, throughput, ["blue", "mint"] * 2)), 100, lambda v: f"{v:.1f}")

    patch = json.loads((FRONTIER / "interpretability" / "results.json").read_text())["summary"]
    controls = [
        ("Layer 8, head 10", "selected_effect", "mint"),
        ("Different head", "other_head", "blue"),
        ("Previous position", "previous_position", "orange"),
    ]
    measured_bars("attention-patching.webp", "Causal attention-head patching",
                  "Mean recipient logit margin change · 32 held-out prompts",
                  [(name, patch[key]["delta_logits"], color) for name, key, color in controls],
                  2, lambda v: f"{v:+.3f}")


def qa():
    evaluation = json.loads((OUTPUT / "selective-qa.json").read_text())
    policies = {row["key"]: row for row in evaluation["policies"]}
    baseline, locked = policies["all"], policies["locked"]
    rows = [
        ("Always answer · unsupported", baseline["unsupported"] / baseline["impossible"], "orange"),
        ("Gated · unsupported", locked["unsupported"] / locked["impossible"], "orange"),
        ("Always answer · exact match", baseline["correct"] / baseline["answerable"], "blue"),
        ("Gated · exact match", locked["correct"] / locked["answerable"], "mint"),
    ]
    measured_bars("answer-abstention.webp", "When should a QA model abstain?",
                  "Unsupported spans and answerable exact match · SQuAD 2.0",
                  rows, 1, lambda v: f"{v:.1%}")


if __name__ == "__main__":
    ASSETS.mkdir(parents=True,exist_ok=True)
    forecast()
    retrieval()
    frontier()
    qa()
