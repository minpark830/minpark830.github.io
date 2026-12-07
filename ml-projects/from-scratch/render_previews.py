"""Draw portfolio previews directly from the recorded training curves."""
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from common import ASSETS, OUTPUT

COLORS = dict(bg="#122633", ink="#ecf5fa", grid="#3c5765", pale="#cde2ed", mint="#87e8c5", blue="#9ecaff")
FONTS = Path("/usr/share/fonts/truetype/dejavu")


def text(draw, xy, value, size, key="ink"):
    font = ImageFont.truetype(FONTS/"DejaVuSans.ttf", size)
    draw.text(xy,value,font=font,fill=COLORS[key])


def panel(title, detail):
    image = Image.new("RGB",(800,450),COLORS["bg"])
    draw = ImageDraw.Draw(image)
    text(draw,(40,22),title,32)
    text(draw,(40,67),detail,19,"pale")
    return image,draw


def chart(draw, lines, limits, ticks, x_unit, y_format):
    x_max, y_min, y_max = limits
    def point(x,y):
        return (77+675*x/x_max,369-239*(y-y_min)/(y_max-y_min))
    for tick in ticks:
        _, y = point(0,tick)
        draw.line((77,y,752,y), fill=COLORS["grid"])
        text(draw,(12,y-11),y_format(tick),17,"pale")
    for values, color in lines:
        draw.line([point(x,y) for x,y in values],fill=COLORS[color],width=5)
    text(draw,(76,379),"0",16,"pale")
    text(draw,(625,379),str(x_max)+" "+x_unit,17,"pale")


def main():
    lm=json.loads((OUTPUT/"scratch-transformer.json").read_text())
    image,draw=panel("Transformer training","Tiny Shakespeare · validation loss in nats per character")
    chart(draw,[([(p["step"],p["validationLoss"]) for p in lm["history"]],"mint")],
          (lm["steps"],1.5,4.5),[1.5,2,2.5,3,3.5,4,4.5],"steps",lambda v:f"{v:.1f}")
    text(draw,(76,409),f'Held-out perplexity   {lm["baseline"]["perplexity"]:.2f} bigram  →  {lm["int8Test"]["perplexity"]:.2f} Transformer',19,"mint")
    image.save(ASSETS/"transformer.webp",quality=82,method=6)

    digits=json.loads((OUTPUT/"scratch-digits.json").read_text())["models"]
    image,draw=panel("Deep digit classifier","MNIST · validation accuracy on 5,000 separate images")
    chart(draw,[([(p["epoch"],100*p["accuracy"]) for p in digits[name]["history"]],color)
                for name,color in [("linear","blue"),("deep","mint")]],
          (len(digits["deep"]["history"]),85,100),[85,90,95,100],"epochs",lambda v:f"{v}%")
    text(draw,(76,409),"Linear baseline",19,"blue")
    text(draw,(281,409),"Deep network",19,"mint")
    image.save(ASSETS/"digits.webp",quality=82,method=6)


if __name__ == "__main__":
    main()
