"""Compress studio renders and fit the project cards without cropping the geometry."""
from pathlib import Path
import sys

from PIL import Image, ImageDraw, ImageOps

ROOT = Path(__file__).resolve().parents[1]
WORK = Path(sys.argv[1])
DEST = ROOT / "public" / "assets" / "showcase"
DEST.mkdir(parents=True, exist_ok=True)

def render(name):
    return Image.open(WORK/(name + ".png")).convert("RGBA")

def save(img, name, quality=80):
    img.save(DEST/(name+".webp"), format="WEBP", quality=quality, method=6)

def card(image, name):
    width, height=800,450
    gradient = Image.radial_gradient("L").resize((width,height),Image.Resampling.BICUBIC)
    background = ImageOps.colorize(gradient, "#204651", "#0a1823").convert("RGBA")
    image = image.crop(image.getchannel("A").getbbox())
    image.thumbnail((712,384), Image.Resampling.LANCZOS)
    grid = ImageDraw.Draw(background, "RGBA")
    for x in range(0,width,30):
        grid.line((x,0,x,height), fill="#547982")
    for y in range(0,height,30):
        grid.line((0,y,width,y), fill="#547982")
    background = Image.blend(ImageOps.colorize(gradient, "#204651", "#0a1823").convert("RGBA"), background, .26)
    background.alpha_composite(image, ((width-image.width)//2,(height-image.height)//2))
    save(background.convert("RGB"), name)

if not sys.argv[2:]:
    assembly=render("assembly")
    save(assembly,"pcb-assembly")
    save(assembly.resize((520,415),Image.Resampling.LANCZOS),"pcb-assembly-small",77)
    save(render("exploded"),"pcb-exploded")
    card(assembly,"current-monitor")
    card(render("rs485"),"rs485-interface")
    card(render("warehouse"),"warehouse-detour")

for name in sys.argv[2:] or ("adc-input-filter", "i2c-level-shifter"):
    card(render(name),name)
    exploded = name + "-exploded"
    card(render(exploded),exploded)
