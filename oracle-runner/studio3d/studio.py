"""SpotCLM Academy learning studio: the 3D room behind every lesson (replaces the vector room when its pictures are present).

A warm studio high above a city at dusk: floor-to-ceiling glass with the skyline behind, a walnut slatted wall holding the big TV with a blue
glow behind it, a polished oak floor that reflects the screen, a reading corner (sofa, rug, arc lamp, books) on the left and a board with the
contract lifecycle on the right. No rows of desks or chairs.

It is rendered twice from the same camera: with the room lights on (the wide shot) and dimmed (the stage fades to it as the camera moves in to
the screen, like a cinema). The camera looks straight at the TV so the screen is an exact rectangle at the position in assets/studio/manifest.json.

    py -3.11 studio3d/studio.py [--samples 128] [--width 2560] [--out assets/studio]
Writes room_lit.png and room_dim.png. Needs Blender's Python module (pip install bpy, Python 3.11). Textures come from studio3d/tex (made by
roomTextureSvg in src/stage/room.mjs: the city, the board and the sign).
"""
import argparse
import json
import math
import pathlib
import sys

import bpy
from mathutils import Vector

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from classroom import box, cyl, emit_mat, mat, plane, sphere, srgb  # noqa: E402

TEX = HERE / "tex"
MAN = json.loads((HERE.parent / "assets" / "studio" / "manifest.json").read_text())
PW, PH = MAN["plate"]["w"], MAN["plate"]["h"]
Q = MAN["plate"]["screen"]
SX0, SX1, SY0, SY1 = Q[0][0], Q[1][0], Q[0][1], Q[2][1]

# the TV picture in the world: 3.2 m wide, centred on x = 0, its bottom edge 0.36 m above the floor, on the wall at y = 6
SCR_W = 3.2
SCR_H = SCR_W * (SY1 - SY0) / (SX1 - SX0)
SCR_Z = 0.36 + SCR_H / 2
WALL_Y = 6.0
SCR_Y = WALL_Y - 0.26
LENS, SENSOR = 35.0, 36.0
CEIL = 3.4
SIGN = (0, 2.74, 2.5, 2.5 * 170 / 1040)     # the sign's white face: centre x, centre z, width, height


def tex_plane(name, path, size, loc, emit=0.0, rough=0.5, rot=(math.pi / 2, 0, 0)):
    """A picture on a flat surface, facing the camera (−y). emit > 0 lets it glow a little so it reads in the dim room too."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    img = nt.nodes.new("ShaderNodeTexImage")
    img.image = bpy.data.images.load(str(path))
    nt.links.new(img.outputs["Color"], b.inputs["Base Color"])
    nt.links.new(img.outputs["Alpha"], b.inputs["Alpha"])
    b.inputs["Roughness"].default_value = rough
    if emit:
        nt.links.new(img.outputs["Color"], b.inputs["Emission Color"])
        b.inputs["Emission Strength"].default_value = emit
    return plane(size, loc, m, rot=rot)


def oak_floor():
    """Long oak planks (a brick pattern stretched along x), polished so the TV and the lights reflect in it."""
    m = bpy.data.materials.new("oak")
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Rotation"].default_value = (0, 0, math.pi / 2)    # planks run away from the camera
    br = nt.nodes.new("ShaderNodeTexBrick")
    br.inputs["Color1"].default_value = srgb("#DCE2EA")
    br.inputs["Color2"].default_value = srgb("#D0D7E1")
    br.inputs["Mortar"].default_value = srgb("#B9C3D1")
    br.inputs["Mortar Size"].default_value = 0.006
    br.inputs["Scale"].default_value = 1.0
    br.inputs["Brick Width"].default_value = 1.4
    br.inputs["Row Height"].default_value = 0.19
    br.offset = 0.37
    br.squash = 1.0
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 60
    noise.inputs["Detail"].default_value = 6
    mp2 = nt.nodes.new("ShaderNodeMapping")
    mp2.inputs["Scale"].default_value = (3.0, 0.08, 1)
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 0.25
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], br.inputs["Vector"])
    nt.links.new(tc.outputs["Object"], mp2.inputs["Vector"])
    nt.links.new(mp2.outputs["Vector"], noise.inputs["Vector"])
    nt.links.new(br.outputs["Color"], mix.inputs[6])
    nt.links.new(noise.outputs["Color"], mix.inputs[7])
    nt.links.new(mix.outputs[2], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.3
    b.inputs["Coat Weight"].default_value = 0.15
    b.inputs["Coat Roughness"].default_value = 0.06
    return m


def build_room():
    # the city behind the glass, far away, glowing on its own (it is dusk outside whether the room lights are on or not)
    tex_plane("city", TEX / "city.png", (22, 22 * 1060 / 2560), (0, 16, 22 * 1060 / 2560 / 2 - 2.6), emit=1.0, rough=1)
    # the glass wall: mullions and a transom (the glass itself is left out: it would only cost render time)
    frame = mat("frame", "#1B2233", 0.35, metal=0.6)
    for x in (-6.4, -4.75, -3.1, 3.1, 4.75, 6.4):
        box((0.09, 0.12, CEIL), (x, WALL_Y + 0.05, CEIL / 2), frame)
    box((14, 0.12, 0.08), (0, WALL_Y + 0.05, 2.35), frame)
    box((14, 0.14, 0.1), (0, WALL_Y + 0.05, 0.05), frame)
    # floor and ceiling
    plane((16, 16), (0, 2, 0), oak_floor())
    plane((16, 16), (0, 2, CEIL), mat("ceil", "#F4F7FB", 0.9), rot=(math.pi, 0, 0))
    box((14, 0.3, 0.25), (0, WALL_Y - 0.1, CEIL - 0.12), mat("bulkhead", "#FFFFFF", 0.9))

    # the walnut wall that holds the TV: a dark backing with vertical slats
    box((5.8, 0.1, CEIL), (0, WALL_Y, CEIL / 2), mat("backing", "#061637", 0.8))
    slat = mat("navySlat", "#0A255C", 0.4, coat=0.2)
    n = 52
    for i in range(n):
        x = -2.85 + i * 5.7 / (n - 1)
        box((0.055, 0.06, CEIL - 0.25), (x, WALL_Y - 0.07, (CEIL - 0.25) / 2), slat, bevel=0.008, seg=2)

    # the TV: a slim dark frame, a picture that lights the room, and a blue glow on the wall behind it
    box((SCR_W + 0.09, 0.06, SCR_H + 0.09), (0, SCR_Y + 0.04, SCR_Z), mat("bezel", "#0B0E16", 0.3, metal=0.4), bevel=0.012)
    plane((SCR_W, SCR_H), (0, SCR_Y, SCR_Z), emit_mat("screen", "#EEF3FA", 2.2), rot=(math.pi / 2, 0, 0))
    # the sign above it: the company logo as on spotclm.com, on a lit white panel in a thin navy frame standing just off the slats
    box((2.6, 0.04, 0.5), (0, WALL_Y - 0.12, 2.74), mat("signFrame", "#061637", 0.5), bevel=0.015)
    # the panel glows white; the logo itself is laid on it by the stage, in the logo's exact colours (a render would shift them), at SIGN below
    plane(SIGN[2:], (0, WALL_Y - 0.142, 2.74), emit_mat("signFace", "#FFFFFF", 1.2 if LIT else 1.0), rot=(math.pi / 2, 0, 0))
    # a low floating console under it, with a thin lit edge
    box((3.4, 0.42, 0.22), (0, WALL_Y - 0.45, 0.2), mat("console", "#F4F7FB", 0.4), bevel=0.02)
    box((3.4, 0.01, 0.012), (0, WALL_Y - 0.665, 0.3), emit_mat("consoleEdge", "#5BC8F5", 4.0))
    # floating shelves on the right of the wall with books and a small plant
    shelf = mat("shelf", "#FFFFFF", 0.5)
    for z in (1.15, 1.75):
        box((1.0, 0.26, 0.04), (2.25, WALL_Y - 0.23, z), shelf, bevel=0.01)
    colors = ["#1460C8", "#E9E2D6", "#0D1F4A", "#5BC8F5", "#2563EB", "#F3EEE6", "#1460C8"]
    x = 1.85
    for i, c in enumerate(colors):
        w = 0.05 + (i % 3) * 0.012
        h = 0.22 + (i * 37 % 7) * 0.012
        box((w, 0.18, h), (x, WALL_Y - 0.24, 1.17 + h / 2), mat(f"book{i}", c, 0.6))
        x += w + 0.006
    cyl(0.07, 0.14, (2.55, WALL_Y - 0.24, 1.24), mat("pot1", "#FFFFFF", 0.6))
    sphere(0.13, (2.55, WALL_Y - 0.24, 1.38), mat("leaf1", "#3E8E5E", 0.6), scale=(1, 1, 0.8))
    box((0.26, 0.2, 0.18), (2.0, WALL_Y - 0.24, 1.86), mat("box1", "#FFFFFF", 0.7), bevel=0.01)
    sphere(0.06, (2.45, WALL_Y - 0.24, 1.83), mat("globe", "#1460C8", 0.3))


def build_rug():
    """A large soft rug in front of the TV, where Soomy and Indoo stand."""
    bpy.ops.mesh.primitive_cylinder_add(radius=1, depth=0.014, location=(0.5, 4.3, 0.007), vertices=96)
    o = bpy.context.object
    o.scale = (2.15, 0.95, 1)
    o.data.materials.append(mat("bigRug", "#1460C8", 1.0))
    bpy.ops.mesh.primitive_cylinder_add(radius=1, depth=0.016, location=(0.5, 4.3, 0.008), vertices=96)
    o = bpy.context.object
    o.scale = (2.0, 0.86, 1)
    o.data.materials.append(mat("bigRugIn", "#D6E6F7", 1.0))


def build_lounge():
    """The reading corner on the left: a rug, a soft sofa with cushions, a side table with books and a mug, an arc lamp."""
    rx, ry = -3.35, 4.3
    cyl(1.35, 0.012, (rx, ry, 0.006), mat("rug", "#FFFFFF", 1.0))
    cyl(1.25, 0.014, (rx, ry, 0.007), mat("rugIn", "#E8EFF8", 1.0))
    fabric = mat("fabric", "#12326F", 0.95)
    fabric2 = mat("fabric2", "#1A3F85", 0.95)
    root = bpy.data.objects.new("sofa", None)
    bpy.context.collection.objects.link(root)
    root.location = (rx - 0.1, ry + 0.25, 0)
    root.rotation_euler = (0, 0, math.radians(-28))
    box((2.1, 0.85, 0.22), (0, 0, 0.28), fabric, root, bevel=0.06)
    box((2.0, 0.7, 0.16), (0, -0.05, 0.47), fabric2, root, bevel=0.07)
    box((2.1, 0.24, 0.62), (0, 0.33, 0.58), fabric, root, bevel=0.09)
    for sx in (-1.0, 1.0):
        box((0.2, 0.85, 0.42), (sx, 0, 0.45), fabric, root, bevel=0.08)
    box((0.48, 0.16, 0.4), (-0.55, 0.15, 0.72), mat("cush1", "#FFFFFF", 0.9), root, bevel=0.07, rot=(0.25, 0, 0.12))
    box((0.48, 0.16, 0.4), (0.5, 0.15, 0.72), mat("cush2", "#5BC8F5", 0.9), root, bevel=0.07, rot=(0.25, 0, -0.1))
    for sx in (-0.9, 0.9):
        for sy in (-0.32, 0.32):
            cyl(0.025, 0.18, (sx, sy, 0.09), mat("leg", "#0A1F4A", 0.5), root)
    # side table with books and a mug
    tx, ty = rx + 1.45, ry - 0.35
    cyl(0.32, 0.03, (tx, ty, 0.55), mat("tableTop", "#FFFFFF", 0.4), bevel=0.01)
    cyl(0.025, 0.55, (tx, ty, 0.275), mat("tableLeg", "#2B2F3A", 0.4, metal=0.6))
    cyl(0.2, 0.02, (tx, ty, 0.01), mat("tableFoot", "#2B2F3A", 0.4, metal=0.6))
    for i, (c, h) in enumerate((("#1460C8", 0.04), ("#E9E2D6", 0.035), ("#0D1F4A", 0.03))):
        box((0.26 - i * 0.02, 0.19, h), (tx - 0.06, ty, 0.57 + sum((0.04, 0.035, 0.03)[:i]) + h / 2), mat(f"tb{i}", c, 0.6), rot=(0, 0, 0.15 * i))
    cyl(0.04, 0.1, (tx + 0.18, ty - 0.05, 0.62), mat("mug", "#FFFFFF", 0.3))
    # the arc lamp, its shade over the sofa
    steel = mat("lampSteel", "#2B2F3A", 0.3, metal=0.8)
    bx, by = rx - 1.25, ry + 0.6
    cyl(0.22, 0.04, (bx, by, 0.02), steel)
    pts = [Vector((bx + 1.1 * (1 - math.cos(a)) * 0.9, by - 0.25 * math.sin(a), 2.2 * math.sin(a) + 0.04)) for a in [i * math.pi / 2 / 12 for i in range(13)]]
    pts += [Vector((bx + 1.0 + 0.55 * math.sin(a), by - 0.25 - 0.15 * math.sin(a), 2.24 - 0.35 * (1 - math.cos(a)))) for a in [i * math.pi / 2 / 6 for i in range(1, 7)]]
    for a, b in zip(pts, pts[1:]):
        d = b - a
        bpy.ops.mesh.primitive_cylinder_add(radius=0.018, depth=d.length, location=(a + b) / 2, vertices=16)
        o = bpy.context.object
        o.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
        o.data.materials.append(steel)
    lx, ly, lz = pts[-1].x, pts[-1].y, pts[-1].z - 0.1
    bpy.ops.mesh.primitive_cone_add(radius1=0.24, radius2=0.08, depth=0.22, location=(lx, ly, lz), vertices=48)
    bpy.context.object.data.materials.append(mat("shade", "#2B2F3A", 0.4, metal=0.5))
    sphere(0.06, (lx, ly, lz - 0.1), emit_mat("bulb", "#FFF4E6", 30 if LIT else 4))
    # a glass pendant over the side table
    cyl(0.006, CEIL - 2.35, (tx, ty, (CEIL + 2.35) / 2), steel)
    sphere(0.17, (tx, ty, 2.2), mat("pendGlass", "#FFFFFF", 0.2, emit="#FFF1DE", strength=6 if LIT else 0.6), scale=(1, 1, 0.85))
    return (lx, ly, lz - 0.15)


def build_board():
    """A glass board on a stand, on the right. It is left empty: the stage writes the lesson's outline on it for each frame (boardSvg in room.mjs)."""
    bx, by = 2.95, 4.9
    steel = mat("boardSteel", "#9AA3B5", 0.3, metal=0.8)
    for dx in (-0.62, 0.62):
        cyl(0.02, 1.95, (bx + dx, by, 0.975), steel)
        box((0.05, 0.5, 0.03), (bx + dx, by, 0.015), steel)
    box((1.3, 0.02, 1.66), (bx, by + 0.012, 1.2), mat("boardGlass", "#F4F8FC", 0.15), bevel=0.01)
    tex_plane("board", TEX / "board.png", (1.22, 1.22 * 600 / 470), (bx, by - 0.003, 1.2), emit=0.35, rough=0.6)
    return (bx, by - 0.003, 1.2, 1.22, 1.22 * 600 / 470)


def plant(x, y, s=1.0):
    pot = mat(f"pot{x}", "#FFFFFF", 0.6)
    bpy.ops.mesh.primitive_cone_add(radius1=0.18 * s, radius2=0.24 * s, depth=0.5 * s, location=(x, y, 0.25 * s), vertices=48)
    bpy.context.object.data.materials.append(pot)
    leaf = mat(f"leaf{x}", "#2F7A4F", 0.55)
    leaf2 = mat(f"leafB{x}", "#3E9A62", 0.55)
    import random
    rnd = random.Random(int(x * 100))
    for i in range(16):
        a = rnd.uniform(0, 2 * math.pi)
        tilt = rnd.uniform(0.25, 0.9)
        L = rnd.uniform(0.55, 1.0) * s
        bpy.ops.mesh.primitive_uv_sphere_add(radius=1, location=(0, 0, 0), segments=24, ring_count=12)
        o = bpy.context.object
        o.scale = (0.09 * s, 0.02 * s, L / 2)
        o.location = (x + math.sin(tilt) * math.cos(a) * L / 2, y + math.sin(tilt) * math.sin(a) * L / 2, 0.5 * s + math.cos(tilt) * L / 2)
        o.rotation_euler = (math.cos(a) * -tilt * 0 + -math.sin(a) * tilt, math.cos(a) * tilt, a)
        o.data.materials.append(leaf if i % 2 else leaf2)
        for p in o.data.polygons:
            p.use_smooth = True


def light(kind, name, energy, color, loc, rot=(0, 0, 0), size=0.2, spot=None):
    d = bpy.data.lights.new(name, kind)
    d.energy = energy
    d.color = color
    if kind == "AREA":
        d.size = size
    else:
        d.shadow_soft_size = size
    if spot:
        d.spot_size = math.radians(spot)
        d.spot_blend = 0.6
    o = bpy.data.objects.new(name, d)
    bpy.context.collection.objects.link(o)
    o.location = loc
    o.rotation_euler = rot
    return o


def build_lights(lit, lamp):
    w = bpy.data.worlds.new("w")
    bpy.context.scene.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = srgb("#7A93C8")
    bg.inputs["Strength"].default_value = 0.35 if lit else 0.06
    warm = (1.0, 0.95, 0.88)
    # the TV washes its wall with blue, lit or not
    # LED strips behind the TV: small blue lights around its back edge, so the slats around it glow
    for i in range(10):
        f = i / 9
        for x, z in ((-SCR_W / 2 + 0.1 + f * (SCR_W - 0.2), SCR_Z + SCR_H / 2 - 0.08), (-SCR_W / 2 + 0.1 + f * (SCR_W - 0.2), SCR_Z - SCR_H / 2 + 0.08)):
            light("POINT", "led", 30 if lit else 40, (0.08, 0.42, 1.0), (x, SCR_Y + 0.11, z), size=0.03)
    for i in range(5):
        for x in (-SCR_W / 2 + 0.08, SCR_W / 2 - 0.08):
            light("POINT", "ledS", 30 if lit else 40, (0.08, 0.42, 1.0), (x, SCR_Y + 0.11, SCR_Z - SCR_H / 2 + 0.15 + i * (SCR_H - 0.3) / 4), size=0.03)
    light("AREA", "tvSpill", 180 if lit else 140, (0.9, 0.95, 1.0), (0, SCR_Y - 0.15, SCR_Z), rot=(-math.pi / 2, 0, 0), size=2.6)
    lx, ly, lz = lamp
    light("POINT", "pendant", 60 if lit else 8, (1.0, 0.9, 0.75), (-3.35 + 1.45, 4.3 - 0.35, 2.05), size=0.15)
    light("POINT", "lamp", 140 if lit else 25, (1.0, 0.9, 0.75), (lx, ly, lz), size=0.12)
    if not lit:
        return
    # recessed downlights in two rows, and a soft warm fill from behind the camera (the room's "lights on")
    for x in (-3.6, -1.8, 0, 1.8, 3.6):
        for y in (2.2, 4.6):
            light("SPOT", f"down{x}{y}", 220, warm, (x, y, CEIL - 0.02), size=0.06, spot=75)
            box((0.14, 0.14, 0.005), (x, y, CEIL - 0.004), emit_mat(f"dl{x}{y}", "#FFFFFF", 25))
    light("AREA", "wash", 380, (0.92, 0.95, 1.0), (0, WALL_Y - 0.6, CEIL - 0.1), rot=(math.radians(-20), 0, 0), size=5.5)
    light("AREA", "fill", 320, (1.0, 0.95, 0.88), (0, -3.0, 3.2), rot=(math.radians(68), 0, 0), size=6)


def camera():
    """Straight at the TV from in front, so the picture is a rectangle exactly where the manifest says."""
    sc = bpy.context.scene
    cam = bpy.data.cameras.new("cam")
    cam.lens, cam.sensor_width, cam.sensor_fit = LENS, SENSOR, "HORIZONTAL"
    frac = (SX1 - SX0) / PW                      # the picture's share of the frame width
    dist = SCR_W * LENS / (SENSOR * frac)
    cam.shift_x = -(((SX0 + SX1) / 2) - PW / 2) / PW
    cam.shift_y = -(PH / 2 - (SY0 + SY1) / 2) / PW
    cam.dof.use_dof = True
    cam.dof.focus_distance = dist
    cam.dof.aperture_fstop = 8.0
    co = bpy.data.objects.new("cam", cam)
    bpy.context.collection.objects.link(co)
    co.location = (0, SCR_Y - dist, SCR_Z)
    co.rotation_euler = (math.pi / 2, 0, 0)
    sc.camera = co
    return co


LIT = True


def render(lit, out, samples, width):
    global LIT
    LIT = lit
    bpy.ops.wm.read_factory_settings(use_empty=True)
    build_room()
    lamp = build_lounge()
    bd = build_board()
    build_rug()
    plant(4.55, 4.2, 1.25)
    plant(-5.2, 5.2, 1.1)
    build_lights(lit, lamp)
    co = camera()
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 6
    sc.render.resolution_x, sc.render.resolution_y = width, round(width * PH / PW)
    sc.render.resolution_percentage = 100
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Medium High Contrast"
    sc.view_settings.exposure = 0.15 if lit else -0.9
    sc.render.image_settings.file_format = "PNG"
    sc.render.filepath = str(out)
    bpy.context.view_layer.update()
    from bpy_extras.object_utils import world_to_camera_view
    got = [world_to_camera_view(sc, co, Vector((x, SCR_Y, z))) for x, z in ((-SCR_W / 2, SCR_Z + SCR_H / 2), (SCR_W / 2, SCR_Z - SCR_H / 2))]
    print("screen in plate px:", [(round(c.x * PW, 1), round((1 - c.y) * PH, 1)) for c in got], "want", (SX0, SY0), (SX1, SY1))
    # where the board's writing area is in the picture, so the stage can write on it (it faces the camera, so it is a plain rectangle)
    bx, by, bz, bw, bh = bd
    c0 = world_to_camera_view(sc, co, Vector((bx - bw / 2, by, bz + bh / 2)))
    c1 = world_to_camera_view(sc, co, Vector((bx + bw / 2, by, bz - bh / 2)))
    s0 = world_to_camera_view(sc, co, Vector((-SIGN[2] / 2, WALL_Y - 0.142, SIGN[1] + SIGN[3] / 2)))
    s1 = world_to_camera_view(sc, co, Vector((SIGN[2] / 2, WALL_Y - 0.142, SIGN[1] - SIGN[3] / 2)))
    px = lambda a, b: [round(a.x * PW, 1), round((1 - a.y) * PH, 1), round(b.x * PW, 1), round((1 - b.y) * PH, 1)]
    (pathlib.Path(out).parent / "room.json").write_text(json.dumps({"board": px(c0, c1), "sign": px(s0, s1)}, indent=1))
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--samples", type=int, default=128)
    ap.add_argument("--width", type=int, default=2560)
    ap.add_argument("--out", default=str(HERE.parent / "assets" / "studio"))
    ap.add_argument("--only", choices=["lit", "dim"])
    a = ap.parse_args()
    out = pathlib.Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    for name, lit in (("lit", True), ("dim", False)):
        if a.only and a.only != name:
            continue
        render(lit, (out / f"room_{name}.png").resolve(), a.samples, a.width)
