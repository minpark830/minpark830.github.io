"""Blender scene for the actual board layouts and the simulated warehouse map."""
import json
from math import radians
from pathlib import Path
import sys

import bpy
from mathutils import Matrix, Vector

WORK = Path(sys.argv[sys.argv.index("--") + 1])
MODE = sys.argv[sys.argv.index("--") + 2]

def shader(name, rgb, metal=0, rough=.4, emission=0):
    material = bpy.data.materials.new(name)
    material.diffuse_color = (*rgb, 1)
    material.use_nodes = True
    bsdf = material.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*rgb, 1)
    bsdf.inputs["Metallic"].default_value = metal
    bsdf.inputs["Roughness"].default_value = rough
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*rgb, 1)
        bsdf.inputs["Emission Strength"].default_value = emission
    return material

def box(name, center, size, material, bevel=.08, angle=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=center)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.rotation_euler.z = angle
    obj.data.materials.append(material)
    if bevel:
        rounded = obj.modifiers.new("Machined edges", "BEVEL")
        rounded.width = bevel
        rounded.segments = 3
        obj.modifiers.new("Surface normals", "WEIGHTED_NORMAL")
    return obj

def cylinder(name, xyz, radius, depth, material, segments=48):
    bpy.ops.mesh.primitive_cylinder_add(vertices=segments, radius=radius, depth=depth, location=xyz)
    obj = bpy.context.object
    obj.name = name
    obj.data.materials.append(material)
    return obj

def material_on(obj, material):
    for index in range(len(obj.material_slots)):
        obj.material_slots[index].material = material

def look_at(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()

def light(name, xyz, color, energy, size, target=(0,0,0)):
    data = bpy.data.lights.new(name,"AREA")
    data.energy, data.color, data.shape, data.size = energy, color, "DISK", size
    obj = bpy.data.objects.new(name,data)
    bpy.context.collection.objects.link(obj)
    obj.location = xyz
    look_at(obj,target)

def studio(camera, target, ortho, resolution, transparency):
    scene=bpy.context.scene
    bpy.ops.object.camera_add(location=camera)
    scene.camera=bpy.context.object
    look_at(scene.camera,target)
    scene.camera.data.type="ORTHO"
    scene.camera.data.ortho_scale=ortho
    scene.render.engine="CYCLES"
    scene.cycles.samples=72
    scene.cycles.use_denoising=False
    scene.cycles.max_bounces=5
    scene.render.resolution_x,scene.render.resolution_y=resolution
    scene.render.resolution_percentage=100
    scene.render.film_transparent=transparency
    scene.render.image_settings.color_mode="RGBA" if transparency else "RGB"
    scene.world=bpy.data.worlds.new("Studio ambience")
    scene.world.use_nodes=True
    bg=scene.world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value=(.18,.21,.27,1)
    bg.inputs["Strength"].default_value=.4
    scene.view_settings.view_transform="AgX"
    scene.view_settings.look="AgX - Medium High Contrast"
    light("Softbox",(-1,-5,11),(0.81,.91,1),1800,9)
    light("Warm rim",(4,5,7),(1,.62,.37),1450,6)
    light("Blue fill",(-8,4,3),(.35,.71,1),1000,7)
    light("Top bounce",(1,1,12),(1,1,1),650,8)
    return scene

BOARD_MASK = {
    "adc-input-filter": (.025,.17,.13),
    "i2c-level-shifter": (.075,.095,.22),
}

def circuit(name, exploded=False):
    info=json.loads((WORK/(name+".json")).read_text())
    center=info["center"]
    scale=.245
    # KiCad's GLB maps native x/y into Blender x/−y and millimetres into metres.
    transform=Matrix.Diagonal((1000*scale,1000*scale,1000*scale,1)) @ Matrix.Translation((-center[0]/1000,center[1]/1000,0))
    bpy.ops.import_scene.gltf(filepath=str(WORK/(name+".glb")))
    copper=shader("Copper · studio finish",(.78,.35,.105),.77,.30)
    pad=shader("Plated gold",(.86,.56,.24),.77,.28)
    mask=shader("PCB laminate",BOARD_MASK.get(name, (.028,.105,.105)),.31,.4)
    silk=shader("Silk markings",(.70,.84,.83),.04,.55)
    chip=shader("Black epoxy",(.021,.027,.038),.28,.42)
    header=shader("Header insulation",(.014,.022,.03),.19,.37)
    ceramic=shader("Ceramic dielectric",(.49,.30,.15),.14,.45)
    nickel=shader("Lead plating",(.60,.66,.70),.81,.25)
    for obj in list(bpy.context.scene.objects):
        if obj.type != "MESH":
            continue
        old=next(iter(obj.data.materials)).name
        obj.matrix_world=transform @ obj.matrix_world.copy()
        if old in ("mat_3","mat_4"):
            # Leave copper visible in this cutaway-style visualization.
            obj.hide_render=True
            continue
        material_on(obj, {"mat_0": copper, "mat_1": pad,"mat_2": silk,"mat_5": mask}[old])
        if exploded:
            obj.location.z += -.40 if old=="mat_5" else .65

    surface=info["thickness"]*scale
    lift=2.0 if exploded else 0
    def at(pin, height):
        return ((pin[0]-center[0])*scale,(center[1]-pin[1])*scale,height)
    def package(ref, xy, dims, material, angle, thickness=None):
        w,l,h=dims
        return box(ref,at(xy,surface+lift+h*scale/2+.015),
                   tuple(d*scale for d in dims),material, thickness if thickness is not None else .035,angle)
    for part in info["parts"]:
        ref, pkg, origin, pins=part["reference"],part["package"],part["position"],part["pads"]
        angle=radians(part["angle"])
        if pkg.startswith("TestPoint"):
            continue  # The native copper pad is the entire test point.
        if pkg.startswith("PinHeader"):
            for point in pins:
                package(ref+" insulator",point,(2.2,2.2,2.1),header,angle)
                box(ref+" pin",at(point,surface+lift+4.3*scale),(.64*scale,.64*scale,5.6*scale),pad,.018,angle)
        elif pkg.startswith("SOT") or pkg.startswith("SOIC"):
            body=(1.65,2.9,1.05) if pkg.startswith("SOT") else (3.9,4.9,1.52)
            package(ref+" IC",origin,body,chip,angle)
            for pin in pins:
                package(ref+" lead",pin,(.99,.32,.18),nickel,angle,.016)
            x,y,z=at(origin,surface+lift+(body[-1]+.07)*scale)
            cylinder("Pin one", (x-.12,y+.21,z),.055,.011,nickel,24)
        else:
            dims={"2512":(6.3,3.2,.68), "0805":(2,1.25,.65)}.get(pkg.split("_")[1], (1.6,.82,.65))
            package(ref,origin,dims,ceramic if ref.startswith("C") else chip,angle)
            for pin in pins:
                width=.88 if "2512" in pkg else .43
                package(ref+" end cap",pin,(width,dims[1]*.93,dims[2]*.65),nickel,angle,.022)
    if name == "current-monitor":
        scene=studio((7,-11,12.0),(0,0,.9 if exploded else .3),12.4 if exploded else 11.4,(1040,830),True)
    elif name in BOARD_MASK:
        ortho = (13.4 if exploded else 12.2) if name == "adc-input-filter" else (14.7 if exploded else 13.5)
        scene=studio((7,-11,12),(0,0,.9 if exploded else .3),ortho,(1040,830),True)
    else:
        scene=studio((8,-10,15.5),(0,0,.4),18.6,(960,540),True)
    return scene

def warehouse():
    model=json.loads((WORK/"warehouse.json").read_text())
    closed=model["planning"][1]
    opening=model["planning"][0]["astar"]["path"]
    floor=shader("Floor",(.035,.058,.10),.28,.43)
    lines=shader("Floor seams",(.048,.103,.138),.26,.5)
    shelf=shader("Rack uprights",(.14,.28,.42),.42,.38)
    shelf_top=shader("Rack tops",(.24,.43,.58),.58,.29)
    crate=shader("Totes",(.08,.18,.23),.13,.38)
    amber=shader("Closed aisle",(.95,.31,.06),.41,.29,.12)
    green=shader("Replanned route",(.05,.83,.57),.30,.35,.42)
    body=shader("Mobile robot",(.79,.89,.92),.30,.24)
    wheel=shader("Rubber",(.018,.023,.034),.07,.49)
    def spot(x,y,z=0):
        return ((x-15.5)*.37,(9.5-y)*.37,z)
    box("Map base",(0,0,-.27),(11.85,7.45,.46),floor,.15)
    for x in range(0,32,2):
        px,_,_=spot(x,0)
        box("Floor seam",(px,0,-.035),(.012,7.36,.012),lines,0)
    for y in range(0,20,2):
        _,py,_=spot(0,y)
        box("Floor seam",(0,py,-.034),(11.77,.012,.011),lines,0)
    for x in (8,15,22):
        for y in (5.5,13.5):
            pos=spot(x,y,.48)
            box("Shelf frame",pos,(1.05,1.42,.92),shelf,.06)
            for c in (-.33,0,.33):
                box("Storage tote",(pos[0]+c,pos[1],.75),(.29,1.28,.31),crate,.045)
            box("Shelf cap",(pos[0],pos[1],1.0),(1.15,1.50,.10),shelf_top,.05)
    for x,y in opening:
        box("Original route",spot(x,y,.01),(.16,.055,.025),amber,.012)
    box("Aisle obstruction",spot(15,9.5,.32),(1.03,1.38,.65),amber,.07)
    for a,b in zip(closed["astar"]["path"], closed["astar"]["path"][1:]):
        x,y,_=spot(*a)
        q,r,_=spot(*b)
        box("Replanned route",((x+q)/2,(y+r)/2,.026),
            (.38 if x!=q else .088,.38 if y!=r else .088,.05),green,.024)
    x,y,_=spot(*closed["start"])
    box("Robot chassis",(x,y,.24),(.60,.50,.28),body,.11)
    for sy in (-.27,.27):
        motor=cylinder("Drive wheel",(x,y+sy,.145),.14,.08,wheel)
        motor.rotation_euler.x=radians(90)
    cylinder("Sensor",(x-.12,y,.43),.13,.10,shelf_top)
    cylinder("Goal marker",spot(*closed["goal"],.056),.15,.11,green)
    return studio((7,-12,14),(.05,0,.15),17.8,(960,540),True)

bpy.ops.wm.read_factory_settings(use_empty=True)
if MODE=="warehouse":
    scene=warehouse()
elif MODE in ("assembly", "exploded", "rs485"):
    scene=circuit("rs485-interface" if MODE=="rs485" else "current-monitor", exploded=MODE=="exploded")
else:
    board = MODE.removesuffix("-exploded")
    scene=circuit(board, exploded=(MODE != board))
scene.render.filepath=str(WORK/(MODE+".png"))
bpy.ops.render.render(write_still=True)
