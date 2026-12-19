"""Export a review model for the Spectra-128 case. Run with cadquery==2.6.1.

Coordinates in mm. Origin at the centre of top copper, +Y toward J1. The STEP
is an industrial-design envelope. The cap is keyed to SW1.
Retention, tolerances, light diffusion, electrical isolation and thermal
performance still need a prototype. Small graphics and knurling are omitted.
"""
from pathlib import Path
import csv
import re
import math
import cadquery as cq

ROOT = Path(__file__).resolve().parent.parent
PCB = ROOT / "circuit-projects" / "spectra"
TARGET = ROOT / "public/assets/hardware/spectra-enclosure.step"

with (PCB / "BOM.csv").open() as f:
    centers = {row["Ref"]: (float(row["X mm"]) - 103.5, 47 - float(row["Y mm"]))
               for row in csv.DictReader(f)}
source = (PCB / "spectra.kicad_pcb").read_text()
bores = [(float(x)-103.5, 47-float(y)) for x,y in re.findall(
    r'\(gr_circle\s+\(center ([\d.]+) ([\d.]+)\)[^\n]*\s+\(end [^)]*\)\s+\(stroke[^"]*\(layer "Edge\.Cuts"\)', source)]
assert len(bores) == 4
usb = centers['U1'][0]
power = centers['J1'][0]
display = tuple((u+v)/2 for u,v in zip(centers["D1"],centers["D128"]))
dial = centers['SW1']


def block(w, h, z0, z1, r, xy=(0,0)):
    shape = cq.Workplane("XY",origin=(*xy,z0)).box(w,h,z1-z0,centered=(True,True,False))
    return shape.edges("|Z").fillet(r) if r else shape


def disc(xy, radius, z0, z1):
    return cq.Workplane("XY",origin=(*xy,z0)).circle(radius).extrude(z1-z0)


def port(x,y,z,w,h,r):
    return cq.Workplane("XY",origin=(x,y,z)).box(w,12,h).edges("|Y").fillet(r)


# Vented base. Drill the four pilot bores from the actual KiCad mounting pattern.
tray = block(217,104,-7.4,9.7,9).edges("<Z").fillet(2.2)
tray = tray.cut(block(211,98,-4.8,11,6))
tray = tray.cut(port(usb,-51,4.7,14,7.7,2.1)).cut(port(power,51,4.1,14,8,1.6))
for i in range(14):
    vent = cq.Workplane("XY",origin=(0,(i-6.5)*4.4,2)).box(222,1.85,8.9).edges("|X").fillet(.92)
    tray = tray.cut(vent)
for xy in bores:
    tray = tray.union(disc(xy,2.8,-4.81,-1.6)).cut(disc(xy,1.1,-4.6,-1.5))

seal = block(215.7,102.7,9.7,10.42,8.35).cut(block(212.1,99.1,9,11,6.55))
lid = block(217,104,10.42,15,9).edges(">Z").fillet(1.8).edges("<Z").chamfer(.54)
lid = lid.cut(block(211,98,9,12,6))
lid = lid.cut(block(134,83,11.8,16,4,display)).cut(block(137,86,13.35,16,5.5,display))
lens = block(136.4,85.4,13.35,14.83,5.2,display).edges(">Z").chamfer(.32)
# PEC11R-4215F-S0024, nominal geometry in mm. The bushing ends just
# below the lid. The panel does not clamp the PCB-mounted switch.
lid = lid.cut(disc(dial,4.2,11.9,16))
collar = disc(dial,14.3,15,15.56).edges(">Z").chamfer(.35).cut(disc(dial,4.2,14,16))


def keyed(radius, flat, z0, z1):
    # Flat toward the pointer. The flat starts 7 mm from the tip.
    tool = block(12,12,z0-1,z1+1,0,(dial[0],dial[1]+flat-6))
    return disc(dial,radius,z0,z1).intersect(tool).rotate((*dial,0),(*dial,1),30)


cap = disc(dial,11.98,16.8,23.5).edges(">Z").chamfer(.6).edges("<Z").chamfer(.45)
cap = cap.cut(keyed(3.12,1.62,16,21.85))
pointer = block(1.15,5.25,23.15,23.5,.56,(dial[0],dial[1]+8.25))
pointer = pointer.rotate((*dial,0),(*dial,1),30)
cap = cap.cut(pointer)

parts = [
    ("Graphite tray",tray,"#323941"), ("Perimeter seal",seal,"#15171a"),
    ("Satin lid",lid,"#c9c9c5"), ("Smoked lens",lens,"#141b25"),
    ("Dial collar",collar,"#24292c"), ("SW1 keyed knob",cap,"#ff5018"),
    ("Index",pointer,"#ffffff"),
]
for i,xy in enumerate([(-94,-39),(-94,39),(94,-39),(94,39)]):
    parts.append((f"Foot {i+1}",disc(xy,5.6,-8.8,-7.4).edges("<Z").fillet(.45),"#17191b"))

# Conservative keep-out: carrier and components below the panel,
# the lead envelope below, and the Pico overhang. Add two cable approach gauges.
envelope = block(207,94,-3,10.61,0).edges("|Z").chamfer(2)
for xy in bores:
    envelope = envelope.cut(disc(xy,3.5,-3.1,-1.6))
envelope = envelope.union(block(8,6,3.54,6.2,0,(usb,-45)))
# 6.5 mm body + 5 mm bushing, 15 mm shaft above the body. Check
# both ends of the 0.5 mm stroke, including the moving D-shaped tip.
bushing = disc(dial,3.5,6.5,11.5)
gauges = [envelope,bushing,port(usb,-51,4.7,12,6,1.5),port(power,51,4.1,12,6,1.5)]
for ref,point in centers.items():
    if ref.startswith("D"):
        assert all(abs(p-c)+2.5<b for p,c,b in zip(point,display,(67,41.5)))


def overlap(a,b):
    return sum(s.Volume() for s in a.val().intersect(b.val()).Solids())


for stroke in (0, .5):
    shaft = disc(dial,3,11.5,14.5-stroke).union(keyed(3,1.5,14.5-stroke,21.5-stroke))
    for name,obj,_ in parts:
        moved = obj.translate((0,0,-stroke)) if obj is cap or obj is pointer else obj
        assert overlap(moved,shaft)<1e-5, (name,stroke)
        if obj is cap:
            for fixed in [collar,lid,bushing]:
                assert overlap(moved,fixed)<1e-5, (name,stroke)

product = cq.Assembly(name="Spectra 128 - enclosure concept")
for i,(name,obj,color) in enumerate(parts):
    assert obj.val().isValid() and len(obj.val().Solids())==1, name
    for label,other,_ in parts[:i]:
        assert overlap(obj,other)<1e-5, (name,label)
    for gauge in gauges:
        assert overlap(obj,gauge)<1e-5, name
    product.add(obj,name=name,color=cq.Color(*(int(color[k:k+2],16)/255 for k in (1,3,5))))
product.export(str(TARGET))
# Normalize padding from the STEP writer before verifying the published bytes.
TARGET.write_text("".join(line.rstrip()+"\n" for line in TARGET.read_text().splitlines()))
check = cq.importers.importStep(str(TARGET))
assert len(check.solids().vals())==len(parts)
assert all(s.isValid() for s in check.solids().vals())
b = check.val().BoundingBox()
assert all(math.isclose(a,d,abs_tol=.001) for a,d in zip((b.xlen,b.ylen,b.zlen),(217,104,32.3)))
print(f"{TARGET.name}: {len(parts)} solids, {b.xlen:.2f} x {b.ylen:.2f} x {b.zlen:.2f} mm")
print("No volume intersections with other parts, carrier envelope or port gauges. SW1 released and pressed clear.")
