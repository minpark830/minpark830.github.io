"""Draw small portfolio images using the measured project results. Requires Pillow."""
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from io_utils import OUTPUT

ASSETS = OUTPUT.parents[2] / "public" / "assets" / "ml"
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


if __name__ == "__main__":
    ASSETS.mkdir(parents=True,exist_ok=True)
    forecast()
    retrieval()
