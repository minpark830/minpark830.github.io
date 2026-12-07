"""Render the site previews from `node robotics/export.ts` on stdin."""
import json
from pathlib import Path
import sys

from PIL import Image, ImageDraw, ImageFont

ASSETS = Path(__file__).resolve().parents[1] / "public/assets/robotics"
FONTS = Path("/usr/share/fonts/truetype/dejavu")
BG, INK, MINT, BLUE, AMBER = "#10232e", "#ecf6fa", "#87e8c5", "#9ecaff", "#ffb374"


def label(draw, x, y, text, size, color=INK, bold=False):
    font = ImageFont.truetype(FONTS / ("DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"), size)
    draw.text((x, y), text, fill=color, font=font)


def panel(title, subtitle):
    image = Image.new("RGB", (800, 450), BG)
    draw = ImageDraw.Draw(image)
    label(draw, 32, 22, title, 29, bold=True)
    label(draw, 33, 63, subtitle, 18, "#c7dce6")
    return image, draw


def planning(data):
    closure = next(row for row in data["planning"] if row["id"] == "closure")
    original = data["planning"][0]["astar"]["path"]
    image, draw = panel("Warehouse route replanning", f"Aisle closure at the checkpoint · {closure['metres']:.1f} m detour")
    x0, y0, pitch = 139, 95, 16

    def cell(x, y, color):
        draw.rectangle((x0 + x*pitch, y0 + y*pitch, x0 + (x+1)*pitch - 1, y0 + (y+1)*pitch - 1), fill=color)

    def point(cell_xy):
        x, y = cell_xy
        return x0 + pitch*(x+.5), y0 + pitch*(y+.5)

    for i, blocked in enumerate(closure["blocked"]):
        if blocked:
            cell(i % 32, i // 32, "#657785" if closure["occupied"][i] else "#334b5b")
    for x, y in closure["astar"]["expanded"]:
        cell(x, y, "#205e62")
    for x, y in map(point, original):
        draw.ellipse((x-2, y-2, x+2, y+2), fill=AMBER)
    draw.line([point(p) for p in closure["astar"]["path"]], fill=MINT, width=5)
    for name, location in (("A", closure["start"]), ("B", closure["goal"])):
        x, y = point(location)
        draw.ellipse((x-5,y-5,x+5,y+5), fill=BLUE)
        label(draw, x-5, y-23, name, 15, bold=True)
    label(draw, 139, 423, "A* detour", 16, MINT, True)
    label(draw, 274, 423, "Original route", 16, AMBER, True)
    image.save(ASSETS / "warehouse-planning.webp", quality=83, method=6)


def localization(data):
    run = next(row for row in data["localization"] if row["id"] == "combined")
    image, draw = panel("Robot localization under faults", "Wheel slip, a pose-fix outage and three injected outliers")
    frames = run["frames"]
    keys = ["truth", "wheel", "adaptive"]
    points = [row[key] for key in keys for row in frames]
    left = min(p[0] for p in points) - .5
    right = max(p[0] for p in points) + .5
    bottom = min(p[1] for p in points) - .5
    top = max(p[1] for p in points) + .5
    scale = min(692 / (right-left), 304 / (top-bottom))
    x0 = (800 - (right-left) * scale) / 2

    def point(p):
        return x0 + (p[0]-left)*scale, 98 + (top-p[1])*scale

    for y in range(int(bottom), int(top)+1, 2):
        draw.line([point([left,y]),point([right,y])], fill="#344f5e", width=1)
    for x in range(int(left), int(right)+1, 2):
        draw.line([point([x,bottom]),point([x,top])], fill="#344f5e", width=1)
    for key, color in zip(keys, [BLUE, AMBER, MINT]):
        draw.line([point(row[key]) for row in frames], fill=color, width=4)
    for fix in run["fixes"]:
        if fix["corrupted"]:
            x, y = point(fix["pose"])
            draw.line((x-5,y-5,x+5,y+5), fill="#ff9191", width=3)
            draw.line((x+5,y-5,x-5,y+5), fill="#ff9191", width=3)
    label(draw, 34, 415, "Ground truth", 17, BLUE, True)
    label(draw, 205, 415, "Wheel odometry", 17, AMBER, True)
    label(draw, 415, 415, "Gyro-aided EKF", 17, MINT, True)
    image.save(ASSETS / "warehouse-localization.webp", quality=83, method=6)


if __name__ == "__main__":
    ASSETS.mkdir(parents=True, exist_ok=True)
    benchmark = json.load(sys.stdin)
    planning(benchmark)
    localization(benchmark)
