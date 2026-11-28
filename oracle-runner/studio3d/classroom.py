"""SpotCLM Academy classroom: the 3D set where Soomy, Indoo and Lily teach.

Built once with Blender (bpy) and reused for every lesson. Run inside the Modal image from render.py; it reads textures from a folder
(the lesson's cards drawn by the video engine are put on the big screen) and writes one PNG.

    render_shot(shot, out_png, tex_dir, samples, width, height)
"""
import math
import random

import bpy
from mathutils import Euler, Vector

# --- colour: brand palette, converted from sRGB hex to the linear values Blender wants ----------------------------------------
def srgb(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    return (*lin, 1.0)


NAVY, NAVY2, SKY, SKY2, WHITE = "#0A255C", "#12326F", "#5BC8F5", "#0284C7", "#F4F8FF"
WOOD, WOOD2, CREAM, PALEBLUE = "#C48F5E", "#9C6B3F", "#F3EDE2", "#BFD9F0"


def _set(node, names, value):
    for n in names if isinstance(names, (list, tuple)) else [names]:
        if n in node.inputs:
            node.inputs[n].default_value = value
            return True
    return False


def mat(name, color, rough=0.5, metal=0.0, emit=None, strength=0.0, coat=0.0, alpha=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    _set(b, "Base Color", srgb(color) if isinstance(color, str) else color)
    _set(b, "Roughness", rough)
    _set(b, "Metallic", metal)
    if coat:
        _set(b, ["Coat Weight", "Clearcoat"], coat)
        _set(b, ["Coat Roughness", "Clearcoat Roughness"], 0.08)
    if emit:
        _set(b, ["Emission Color", "Emission"], srgb(emit))
        _set(b, "Emission Strength", strength)
    if alpha is not None:
        _set(b, "Alpha", alpha)
    return m


def emit_mat(name, color, strength=1.0):
    """A material that only gives light (no shine), so lettering and light strips stay clean."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = srgb(color)
    em.inputs["Strength"].default_value = strength
    nt.links.new(em.outputs["Emission"], nt.nodes["Material Output"].inputs["Surface"])
    return m


def tex_mat(name, path, strength=1.0, rough=0.4, emissive=True):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    img = nt.nodes.new("ShaderNodeTexImage")
    img.image = bpy.data.images.load(path)
    _set(b, "Roughness", rough)
    if not emissive:
        nt.links.new(img.outputs["Color"], b.inputs["Base Color"])
    else:
        _set(b, "Base Color", (0.0, 0.0, 0.0, 1.0))  # a screen glows with its picture; it should not also be lit like paper
    if emissive:
        # A screen is a light, not a mirror: a pure emission shader, so nothing reflects off it and the picture keeps its full contrast.
        em = nt.nodes.new("ShaderNodeEmission")
        em.inputs["Strength"].default_value = strength
        nt.links.new(img.outputs["Color"], em.inputs["Color"])
        out = nt.nodes["Material Output"]
        nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
    return m


# --- primitives -------------------------------------------------------------------------------------------------------------
def _finish(o, material, parent, bevel=0.0, seg=5, smooth=True):
    if material is not None:
        o.data.materials.append(material)
    if bevel:
        bm = o.modifiers.new("bevel", "BEVEL")
        bm.width = bevel
        bm.segments = seg
        bm.limit_method = "ANGLE"
        bm.angle_limit = math.radians(35)
    if smooth:
        for p in o.data.polygons:
            p.use_smooth = True
    if parent is not None:
        o.parent = parent
    return o


def box(size, loc, material, parent=None, bevel=0.0, rot=(0, 0, 0), seg=5):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.object
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.rotation_euler = Euler(rot)
    return _finish(o, material, parent, bevel, seg)


def sphere(radius, loc, material, parent=None, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=radius, location=loc, segments=48, ring_count=24)
    o = bpy.context.object
    o.scale = scale
    return _finish(o, material, parent)


def cyl(radius, depth, loc, material, parent=None, rot=(0, 0, 0), bevel=0.0):
    bpy.ops.mesh.primitive_cylinder_add(radius=radius, depth=depth, location=loc, vertices=48)
    o = bpy.context.object
    o.rotation_euler = Euler(rot)
    return _finish(o, material, parent, bevel)


def plane(size, loc, material, parent=None, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_plane_add(size=1, location=loc)
    o = bpy.context.object
    o.scale = (size[0], size[1], 1)
    o.rotation_euler = Euler(rot)
    return _finish(o, material, parent, smooth=False)


def limb(p0, p1, r, material, parent=None):
    """A rounded bar from p0 to p1: a cylinder with a ball on each end."""
    a, b = Vector(p0), Vector(p1)
    d = b - a
    mid = (a + b) / 2
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=d.length, location=mid, vertices=40)
    o = bpy.context.object
    o.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    _finish(o, material, parent)
    sphere(r, a, material, parent)
    sphere(r, b, material, parent)
    return o


def group(name, loc=(0, 0, 0), rot_z=0.0):
    e = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(e)
    e.location = loc
    e.rotation_euler = (0, 0, rot_z)
    return e


# --- the room ---------------------------------------------------------------------------------------------------------------
def build_room(tex):
    wall = mat("wall", CREAM, 0.9)
    wain = mat("wainscot", PALEBLUE, 0.7)
    floor = mat("floor", WOOD, 0.3)
    ceil = mat("ceiling", "#FFFFFF", 0.95)
    trim = mat("trim", "#FFFFFF", 0.5)
    # shell: floor, ceiling, back wall, left and right walls (the camera stands inside, in front of the room)
    box((14, 14, 0.2), (0, 3, -0.1), floor)
    box((14, 14, 0.2), (0, 3, 3.6), ceil)
    box((14, 0.2, 3.6), (0, 6.1, 1.8), wall)
    box((0.2, 14, 3.6), (-7, 3, 1.8), wall)
    box((0.2, 14, 3.6), (7, 3, 1.8), wall)
    box((14, 0.2, 3.6), (0, -4.2, 1.8), wall)
    # wainscot and skirting
    box((13.8, 0.06, 0.95), (0, 5.97, 0.475), wain, bevel=0.01)
    box((13.8, 0.08, 0.08), (0, 5.95, 0.95), trim, bevel=0.015)
    box((0.06, 13.8, 0.95), (-6.87, 3, 0.475), wain)
    box((0.06, 13.8, 0.95), (6.87, 3, 0.475), wain)
    # a wooden floor with planks (just lines, cheap): thin darker strips
    plank = mat("plank", "#7A5230", 0.5)
    for i in range(-6, 7):
        box((0.02, 13.6, 0.004), (i * 0.9, 3, 0.002), plank)
    # rug under the teaching area
    rug = mat("rug", SKY2, 0.95)
    box((5.6, 3.6, 0.025), (-0.4, 3.2, 0.012), rug, bevel=0.012)
    box((5.2, 3.2, 0.03), (-0.4, 3.2, 0.014), mat("rug2", "#0B4F8A", 0.95), bevel=0.01)

    box((6.7, 0.06, 2.55), (0.55, 5.97, 2.225), mat("accent", NAVY, 0.55), bevel=0.01)
    # the big screen: our lesson cards appear here
    frame = mat("frame", NAVY, 0.3, coat=0.4)
    box((4.5, 0.12, 2.65), (0.9, 5.88, 1.72), frame, bevel=0.06)
    plane((4.2, 2.36), (0.9, 5.81, 1.72), tex_mat("screen", tex["screen"], 2.3, 0.25), rot=(math.pi / 2, 0, 0))
    # sign above
    plane((2.5, 0.4), (0.9, 5.9, 3.27), tex_mat("sign", tex["sign"], 1.2, 0.5), rot=(math.pi / 2, 0, 0))
    # two tall windows on the back wall left, sunny sky
    sky = mat("sky", "#DFF3FF", 0.5, emit="#BFE6FF", strength=3.2)
    for x in (-5.4, -3.6):
        box((1.35, 0.1, 1.9), (x, 5.97, 1.9), mat("winframe", "#FFFFFF", 0.4), bevel=0.02)
        plane((1.15, 1.7), (x, 5.9, 1.9), sky, rot=(math.pi / 2, 0, 0))
        box((0.04, 0.06, 1.7), (x, 5.88, 1.9), mat("mull", "#FFFFFF", 0.4))
        box((1.15, 0.06, 0.04), (x, 5.88, 1.9), mat("mull2", "#FFFFFF", 0.4))
    # bookshelf, right of the screen: an open frame with books standing on its shelves
    shelf = mat("shelf", WOOD2, 0.5)
    inner = mat("shelfin", "#6E4B2A", 0.7)
    box((1.92, 0.03, 2.5), (5.0, 5.93, 1.3), inner)
    box((0.05, 0.42, 2.64), (4.02, 5.75, 1.3), shelf, bevel=0.01)
    box((0.05, 0.42, 2.64), (5.98, 5.75, 1.3), shelf, bevel=0.01)
    box((2.0, 0.42, 0.05), (5.0, 5.75, 2.62), shelf, bevel=0.01)
    box((2.0, 0.42, 0.05), (5.0, 5.75, 0.02), shelf, bevel=0.01)
    rnd = random.Random(7)
    cols = [NAVY, SKY2, "#F2B134", "#E85D75", "#34B79A", "#FFFFFF", "#7A5AF8"]
    for r in range(4):
        top = 0.04 + (r + 1) * 0.6
        box((1.94, 0.4, 0.03), (5.0, 5.75, top), shelf)
        x = 4.06
        while x < 5.9:
            w = rnd.uniform(0.05, 0.11)
            h = rnd.uniform(0.34, 0.5)
            box((w, 0.28, h), (x + w / 2, 5.72, top + 0.015 + h / 2), mat("book", rnd.choice(cols), 0.55), bevel=0.006)
            x += w + 0.012
    # wall clock and a poster
    cyl(0.3, 0.06, (-2.05, 5.88, 2.55), mat("clockface", "#FFFFFF", 0.4), rot=(math.pi / 2, 0, 0), bevel=0.01)
    cyl(0.33, 0.05, (-2.05, 5.9, 2.55), frame, rot=(math.pi / 2, 0, 0))
    # pendant lamps
    lamp = mat("lamp", "#FFF3D6", 0.4, emit="#FFE2A8", strength=9)
    for x, y in ((-2.2, 3.0), (2.4, 3.0), (5.0, 4.4)):
        cyl(0.012, 0.6, (x, y, 3.3), mat("wire", "#222222", 0.5))
        sphere(0.2, (x, y, 2.98), lamp, scale=(1, 1, 0.62))
    # desks and chairs, to the right and left of the teaching area
    desk = mat("desk", "#F2E2C4", 0.5)
    leg = mat("leg", NAVY, 0.4, metal=0.5)
    seat = mat("seat", SKY2, 0.6)
    for dx, dy, rz in ((4.1, 2.0, 0.0), (4.1, 3.5, 0.0), (-5.2, 1.4, 0.0)):
        top = box((1.25, 0.65, 0.05), (dx, dy, 0.74), desk, bevel=0.012)
        for lx in (-0.55, 0.55):
            for ly in (-0.27, 0.27):
                cyl(0.022, 0.72, (dx + lx, dy + ly, 0.36), leg)
        box((0.45, 0.42, 0.05), (dx, dy - 0.62, 0.45), seat, bevel=0.015)
        box((0.45, 0.05, 0.38), (dx, dy - 0.82, 0.68), seat, bevel=0.015)
        for lx in (-0.18, 0.18):
            cyl(0.015, 0.45, (dx + lx, dy - 0.62, 0.22), leg)
        box((0.32, 0.22, 0.03), (dx - 0.2, dy, 0.785), mat("paper", "#FFFFFF", 0.7), bevel=0.004)
    # plants
    pot = mat("pot", "#C8643C", 0.7)
    g1, g2 = mat("leaf1", "#2E9E6A", 0.6), mat("leaf2", "#5BC27F", 0.6)
    for px, py, s in ():   # no plants: a pot on the floor sits under the player's side tab and the question card, so the set has none
        cyl(0.26 * s, 0.42 * s, (px, py, 0.21 * s), pot, bevel=0.02)
        for k in range(9):
            a = k / 9 * math.tau
            sphere(0.14 * s, (px + math.cos(a) * 0.13 * s, py + math.sin(a) * 0.13 * s, (0.62 + (k % 3) * 0.12) * s), g1 if k % 2 else g2, scale=(0.7, 0.7, 1.7))
    # a globe
    cyl(0.03, 0.55, (-6.0, 3.0, 0.3), mat("gstand", NAVY, 0.4))
    sphere(0.3, (-6.0, 3.0, 0.82), mat("globe", "#2B7BD6", 0.35, coat=0.5))
    # low shelf under the windows with a few props
    box((3.8, 0.4, 0.5), (-4.5, 5.65, 0.25), shelf, bevel=0.02)


def build_ship_room(tex):
    """The same classroom as a starship learning deck: bright and warm inside, with space outside the big window."""
    hull = mat("hull", "#E4EAF5", 0.38, coat=0.25)
    hull2 = mat("hull2", "#C9D4E6", 0.4, coat=0.2)
    dark = mat("deck", "#16264E", 0.6, metal=0.25)
    navy = mat("shipnavy", NAVY, 0.35, coat=0.4)
    glow = mat("glowsky", SKY, 0.3, emit=SKY, strength=6)
    glow_soft = mat("glowsoft", SKY, 0.3, emit=SKY, strength=1.6)
    white_light = mat("panellight", "#FFFFFF", 0.3, emit="#F4F8FF", strength=7)
    # shell
    box((14, 14, 0.2), (0, 3, -0.1), dark)
    box((14, 14, 0.2), (0, 3, 3.6), mat("shipceil", "#8FA2C8", 0.5))
    box((14, 0.2, 3.6), (0, 6.1, 1.8), hull)
    box((0.2, 14, 3.6), (-7, 3, 1.8), hull)
    box((0.2, 14, 3.6), (7, 3, 1.8), hull)
    box((14, 0.2, 3.6), (0, -4.2, 1.8), hull)
    # deck lines, and a glowing pad under the teaching area
    for i in range(-6, 7):
        box((0.014, 13.6, 0.004), (i * 1.2, 3, 0.002), glow_soft)
    for j in range(-1, 7):
        box((13.6, 0.014, 0.004), (0, j * 1.2 + 0.6, 0.002), glow_soft)
    cyl(2.9, 0.02, (-0.3, 2.9, 0.012), glow)
    cyl(2.78, 0.03, (-0.3, 2.9, 0.016), mat("pad", "#0B2A63", 0.6, metal=0.2, coat=0.05))
    cyl(1.4, 0.032, (-0.3, 2.9, 0.018), mat("pad2", "#0E347C", 0.65, metal=0.15, coat=0.0))
    # wall panels with glowing lines
    for z in (0.9, 3.0):
        box((13.8, 0.03, 0.05), (0, 5.96, z), glow)
        box((0.03, 13.8, 0.05), (-6.88, 3, z), glow)
        box((0.03, 13.8, 0.05), (6.88, 3, z), glow)
    for x in range(-6, 7, 2):
        box((0.05, 0.03, 2.2), (x + 0.0, 5.96, 1.95), hull2)
    for y in range(-2, 6, 2):
        box((0.03, 0.05, 2.2), (-6.88, y + 0.0, 1.95), hull2)
        box((0.03, 0.05, 2.2), (6.88, y + 0.0, 1.95), hull2)
    # ceiling lights
    for x in (-4.5, -1.5, 1.5, 4.5):
        box((0.35, 3.2, 0.04), (x, 3.0, 3.5), white_light)
    box((13, 0.1, 0.05), (0, 5.9, 3.45), glow)
    # navy wall behind the screen, the screen and the sign
    box((6.7, 0.06, 2.55), (0.55, 5.97, 2.225), mat("accent", NAVY, 0.55), bevel=0.01)
    frame = mat("frame", NAVY, 0.3, coat=0.4)
    box((4.5, 0.12, 2.65), (0.9, 5.88, 1.72), frame, bevel=0.06)
    plane((4.2, 2.36), (0.9, 5.81, 1.72), tex_mat("screen", tex["screen"], 2.3, 0.25), rot=(math.pi / 2, 0, 0))
    # the big window onto space, left of the screen
    box((3.3, 0.12, 2.4), (-4.2, 5.95, 1.95), frame, bevel=0.05)
    plane((3.1, 2.2), (-4.2, 5.88, 1.95), tex_mat("space", tex["space"], 1.9, 0.4), rot=(math.pi / 2, 0, 0))
    box((0.06, 0.08, 2.2), (-4.2, 5.86, 1.95), navy)
    box((3.1, 0.08, 0.06), (-4.2, 5.86, 1.95), navy)
    # a clock-like mission badge on the navy wall
    cyl(0.34, 0.06, (-2.05, 5.9, 2.55), frame, rot=(math.pi / 2, 0, 0), bevel=0.01)
    plane((0.62, 0.62), (-2.05, 5.855, 2.55), tex_mat("badge", tex["badge"], 0.9, 0.3), rot=(math.pi / 2, 0, 0))
    # structure: ceiling ribs with a glow line, a rim of light around the window, console panels on the side walls
    for x in (-6.0, -3.0, 3.6, 6.0):
        box((0.16, 13.6, 0.16), (x, 3.0, 3.48), hull2, bevel=0.03)
        box((0.04, 13.6, 0.03), (x, 3.0, 3.39), glow)
    for y in (0.0, 2.8, 5.6):
        box((13.6, 0.12, 0.14), (0, y, 3.48), hull2, bevel=0.03)
    box((3.5, 0.03, 0.04), (-4.2, 5.86, 3.18), glow)
    box((3.5, 0.03, 0.04), (-4.2, 5.86, 0.72), glow)
    box((0.04, 0.03, 2.5), (-5.9, 5.86, 1.95), glow)
    box((0.04, 0.03, 2.5), (-2.5, 5.86, 1.95), glow)
    cons = tex_mat("console", tex["console"], 1.3, 0.3)
    for sx, rz in ((-6.55, 0.0), (6.55, 0.0)):
        for cy in (0.7, 3.0):
            box((0.55, 1.5, 0.9), (sx, cy, 0.45), hull2, bevel=0.04)
            plane((0.5, 0.34), (sx - math.copysign(0.285, sx), cy, 0.6), cons, rot=(math.pi / 2, 0, math.pi / 2 * (1 if sx < 0 else -1)))
    # a garden bench along the right wall, so green is part of the ship
    box((0.7, 3.4, 0.5), (6.35, 2.6, 0.25), mat("bench", "#C9D4E6", 0.45), bevel=0.04)
    for k in range(9):
        py = 1.0 + k * 0.37
        sphere(0.16, (6.35, py, 0.72), mat("gleaf", "#34B79A" if k % 2 else "#2E9E6A", 0.6), scale=(0.9, 0.9, 1.4))
    # floating light orbs near the ceiling
    for ox, oy, oz in ((-3.4, 4.6, 3.05), (2.9, 4.4, 3.15), (5.2, 3.2, 2.95), (-1.0, 4.9, 3.2)):
        sphere(0.07, (ox, oy, oz), glow)
    # foreground: a holographic table on the left and a lit console on the right, so the room has depth
    tbl = mat("tbl", "#C9D4E6", 0.4, coat=0.3)
    cyl(0.12, 0.7, (-3.6, 0.9, 0.35), tbl)
    cyl(0.55, 0.05, (-3.6, 0.9, 0.72), navy)
    cyl(0.5, 0.012, (-3.6, 0.9, 0.755), glow)
    sphere(0.17, (-3.6, 0.9, 1.05), mat("holoplanet", "#2B8BE8", 0.3, emit="#4FA8FF", strength=2.4))
    cyl(0.3, 0.008, (-3.6, 0.9, 1.05), glow, rot=(0.4, 0, 0))
    box((1.1, 0.6, 0.9), (3.9, 0.7, 0.45), hull2, bevel=0.05)
    plane((0.9, 0.34), (3.9, 0.39, 0.62), tex_mat("console2", tex["console"], 1.3, 0.3), rot=(math.pi / 2 - 0.35, 0, 0))
    # warm props: the shelf, desks and plants keep it a place to learn
    shelf = mat("shelf", WOOD2, 0.5)
    inner = mat("shelfin", "#6E4B2A", 0.7)
    box((1.92, 0.03, 2.5), (5.0, 5.93, 1.3), inner)
    box((0.05, 0.42, 2.64), (4.02, 5.75, 1.3), shelf, bevel=0.01)
    box((0.05, 0.42, 2.64), (5.98, 5.75, 1.3), shelf, bevel=0.01)
    box((2.0, 0.42, 0.05), (5.0, 5.75, 2.62), shelf, bevel=0.01)
    box((2.0, 0.42, 0.05), (5.0, 5.75, 0.02), shelf, bevel=0.01)
    rnd = random.Random(7)
    cols = [NAVY, SKY2, "#F2B134", "#E85D75", "#34B79A", "#FFFFFF", "#7A5AF8"]
    for r in range(4):
        top = 0.04 + (r + 1) * 0.6
        box((1.94, 0.4, 0.03), (5.0, 5.75, top), shelf)
        x = 4.06
        while x < 5.9:
            w = rnd.uniform(0.05, 0.11)
            h = rnd.uniform(0.34, 0.5)
            box((w, 0.28, h), (x + w / 2, 5.72, top + 0.015 + h / 2), mat("book", rnd.choice(cols), 0.55), bevel=0.006)
            x += w + 0.012
    # desks and chairs, to the right and left of the teaching area
    desk = mat("desk", "#F2E2C4", 0.5)
    leg = mat("leg", NAVY, 0.4, metal=0.5)
    seat = mat("seat", SKY2, 0.6)
    for dx, dy, rz in ((4.1, 2.0, 0.0), (4.1, 3.5, 0.0), (-5.6, 1.6, 0.0)):
        top = box((1.25, 0.65, 0.05), (dx, dy, 0.74), desk, bevel=0.012)
        for lx in (-0.55, 0.55):
            for ly in (-0.27, 0.27):
                cyl(0.022, 0.72, (dx + lx, dy + ly, 0.36), leg)
        box((0.45, 0.42, 0.05), (dx, dy - 0.62, 0.45), seat, bevel=0.015)
        box((0.45, 0.05, 0.38), (dx, dy - 0.82, 0.68), seat, bevel=0.015)
        for lx in (-0.18, 0.18):
            cyl(0.015, 0.45, (dx + lx, dy - 0.62, 0.22), leg)
        box((0.32, 0.22, 0.03), (dx - 0.2, dy, 0.785), mat("paper", "#FFFFFF", 0.7), bevel=0.004)
    # plants
    pot = mat("pot", "#C8643C", 0.7)
    g1, g2 = mat("leaf1", "#2E9E6A", 0.6), mat("leaf2", "#5BC27F", 0.6)
    for px, py, s in ():   # no plants: a pot on the floor sits under the player's side tab and the question card, so the set has none
        cyl(0.26 * s, 0.42 * s, (px, py, 0.21 * s), pot, bevel=0.02)
        for k in range(9):
            a = k / 9 * math.tau
            sphere(0.14 * s, (px + math.cos(a) * 0.13 * s, py + math.sin(a) * 0.13 * s, (0.62 + (k % 3) * 0.12) * s), g1 if k % 2 else g2, scale=(0.7, 0.7, 1.7))


def build_ship_lights():
    w = bpy.data.worlds.new("w")
    bpy.context.scene.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = srgb("#0A1A44")
    bg.inputs["Strength"].default_value = 0.05
    # starlight and planet light through the big window
    a = bpy.data.lights.new("space", "AREA")
    a.energy = 700
    a.size = 3.2
    a.size_y = 2.0
    a.color = (0.55, 0.78, 1.0)
    o = bpy.data.objects.new("space", a)
    bpy.context.collection.objects.link(o)
    o.location = (-4.2, 5.4, 1.95)
    o.rotation_euler = (-math.pi / 2, 0, 0)
    # white light from the ceiling panels
    for x in (-3.0, 0.0, 3.0):
        pl = bpy.data.lights.new("ceil", "AREA")
        pl.energy = 120
        pl.size = 1.4
        pl.size_y = 3.0
        pl.color = (0.95, 0.97, 1.0)
        o = bpy.data.objects.new("ceil", pl)
        bpy.context.collection.objects.link(o)
        o.location = (x, 3.0, 3.35)
        o.rotation_euler = (0, 0, 0)
    key = bpy.data.lights.new("key", "AREA")
    key.energy = 200
    key.size = 4
    key.color = (1.0, 0.96, 0.9)
    o = bpy.data.objects.new("key", key)
    bpy.context.collection.objects.link(o)
    o.location = (0.0, -2.8, 3.1)
    o.rotation_euler = (math.radians(55), 0, 0)
    # the big screen is a light: it washes Soomy, Indoo and the deck in its own blue
    sl = bpy.data.lights.new("screenlight", "AREA")
    sl.energy = 620
    sl.size = 4.2
    sl.size_y = 2.3
    sl.color = (0.5, 0.74, 1.0)
    o = bpy.data.objects.new("screenlight", sl)
    bpy.context.collection.objects.link(o)
    o.location = (0.9, 5.5, 1.72)
    o.rotation_euler = (-math.pi / 2, 0, 0)
    # cool rim lights so Soomy and Indoo glow at the edges
    for x, col in ((-4.5, (0.4, 0.75, 1.0)), (4.0, (0.7, 0.85, 1.0))):
        r = bpy.data.lights.new("rim", "POINT")
        r.energy = 260
        r.color = col
        r.shadow_soft_size = 0.4
        o = bpy.data.objects.new("rim", r)
        bpy.context.collection.objects.link(o)
        o.location = (x, 4.2, 1.6)


def build_sign_3d(tex, center=(0.9, 5.84, 3.34)):
    """'SpotCLM Academy' as real letters (Inter ExtraBold) with depth, lit from within, on a navy plate with a glowing rim."""
    cx, cy, cz = center
    # the real SpotCLM logo, drawn at high resolution and lit from within
    plate = mat("signplate", "#071B4A", 0.75)
    box((3.0, 0.08, 0.44), (cx, cy + 0.04, cz), plate, bevel=0.04)
    plane((2.92, 0.43), (cx, cy - 0.006, cz), tex_mat("signtex", tex["sign"], 1.5, 0.4), rot=(math.pi / 2, 0, 0))
    rim = emit_mat("signrim", SKY, 3.0)
    for dz in (-0.225, 0.225):
        box((2.96, 0.02, 0.014), (cx, cy - 0.012, cz + dz), rim)
    for dx in (-1.5, 1.5):
        box((0.014, 0.02, 0.44), (cx + dx, cy - 0.012, cz), rim)
    a = bpy.data.lights.new("signglow", "AREA")
    a.energy = 40
    a.size = 3.0
    a.size_y = 0.5
    a.color = (0.6, 0.82, 1.0)
    lo = bpy.data.objects.new("signglow", a)
    bpy.context.collection.objects.link(lo)
    lo.location = (cx, cy - 0.5, cz - 0.1)
    lo.rotation_euler = (math.pi / 2, 0, 0)


# --- Soomy: the teacher robot -------------------------------------------------------------------------------------------
def build_soomy(tex, loc=(-2.0, 2.6, 0), rot_z=0.38, pose="point"):
    g = group("Soomy", loc, rot_z)
    shell = mat("shell", WHITE, 0.22, coat=0.7)
    navy = mat("navyplastic", NAVY, 0.3, coat=0.5)
    joint = mat("joint", NAVY2, 0.35, metal=0.3)
    glow = mat("antglow", SKY, 0.2, emit=SKY, strength=12)
    face = tex_mat("face", tex["face"], 1.3, 0.2)
    chest = tex_mat("chest", tex["chest"], 1.4, 0.35)
    # legs and feet
    for sx in (-1, 1):
        limb((sx * 0.14, 0, 0.12), (sx * 0.14, 0, 0.58), 0.065, joint, g)
        box((0.2, 0.3, 0.1), (sx * 0.14, 0.04, 0.06), shell, g, bevel=0.04)
        box((0.2, 0.12, 0.04), (sx * 0.14, 0.15, 0.04), navy, g, bevel=0.015)
    # body
    box((0.62, 0.4, 0.62), (0, 0, 0.95), shell, g, bevel=0.14, seg=8)
    box((0.64, 0.42, 0.1), (0, 0, 0.68), navy, g, bevel=0.04)
    plane((0.34, 0.2), (0, -0.2165, 0.98), chest, g, rot=(math.pi / 2, 0, 0))
    box((0.4, 0.02, 0.26), (0, -0.202, 0.98), navy, g, bevel=0.012)
    # neck and head
    cyl(0.07, 0.1, (0, 0, 1.31), joint, g)
    box((0.78, 0.52, 0.56), (0, 0, 1.62), shell, g, bevel=0.18, seg=10)
    box((0.62, 0.02, 0.38), (0, -0.265, 1.62), mat("bezel", NAVY, 0.15, coat=0.6), g, bevel=0.03)
    plane((0.56, 0.32), (0, -0.278, 1.62), face, g, rot=(math.pi / 2, 0, 0))
    for sx in (-1, 1):
        cyl(0.11, 0.08, (sx * 0.42, 0, 1.62), navy, g, rot=(0, math.pi / 2, 0), bevel=0.02)
        cyl(0.065, 0.02, (sx * 0.47, 0, 1.62), glow, g, rot=(0, math.pi / 2, 0))
    cyl(0.012, 0.22, (0, 0, 2.0), joint, g)
    sphere(0.055, (0, 0, 2.13), glow, g)
    # arms: shoulders, then a pose
    for sx in (-1, 1):
        sphere(0.09, (sx * 0.38, 0, 1.15), joint, g)
    poses = {
        "point": dict(L=((-0.38, 0, 1.15), (-0.5, -0.05, 0.9), (-0.42, -0.2, 0.72)), R=((0.38, 0, 1.15), (0.62, 0.0, 1.32), (0.98, 0.12, 1.52))),
        "wave": dict(L=((-0.38, 0, 1.15), (-0.5, -0.05, 0.9), (-0.42, -0.2, 0.72)), R=((0.38, 0, 1.15), (0.62, 0, 1.42), (0.66, -0.1, 1.78))),
        "rest": dict(L=((-0.38, 0, 1.15), (-0.48, 0, 0.9), (-0.46, -0.06, 0.66)), R=((0.38, 0, 1.15), (0.48, 0, 0.9), (0.46, -0.06, 0.66))),
    }
    p = poses[pose]
    for side in ("L", "R"):
        s, e, h = p[side]
        limb(s, e, 0.055, shell, g)
        limb(e, h, 0.05, shell, g)
        sphere(0.075, h, navy, g)
        sphere(0.06, e, joint, g)
    return g


# --- Indoo: the small mop robot -----------------------------------------------------------------------------------------------
def build_indoo(loc=(-0.75, 1.9, 0), rot_z=0.2):
    g = group("Indoo", loc, rot_z)
    g.scale = (1.15, 1.15, 1.15)
    body = mat("indoo_body", "#E8F4FF", 0.25, coat=0.6)
    navy = mat("indoo_navy", NAVY, 0.3, coat=0.5)
    strand = mat("strand", "#8FD3F4", 0.6)
    eye_w = mat("eye_w", "#FFFFFF", 0.1, coat=1.0)
    eye_b = mat("eye_b", "#101C3A", 0.05, coat=1.0)
    glow = mat("eyeglow", SKY, 0.2, emit=SKY, strength=6)
    # mop strands (hanging legs)
    rnd = random.Random(3)
    for k in range(26):
        a = k / 26 * math.tau
        r = 0.17 + rnd.uniform(-0.02, 0.02)
        x, y = math.cos(a) * r, math.sin(a) * r
        limb((x, y, 0.28), (x * 1.25, y * 1.25, 0.04 + rnd.uniform(0, 0.05)), 0.012, strand, g)
    sphere(0.22, (0, 0, 0.36), body, g, scale=(1, 0.95, 0.72))
    sphere(0.2, (0, 0, 0.46), body, g, scale=(1, 0.9, 0.66))
    # big glossy eyes
    for sx in (-1, 1):
        sphere(0.085, (sx * 0.09, -0.18, 0.46), eye_w, g, scale=(1, 0.5, 1.1))
        sphere(0.055, (sx * 0.09, -0.215, 0.46), eye_b, g, scale=(1, 0.4, 1.1))
        sphere(0.018, (sx * 0.075, -0.235, 0.485), glow, g)
    # bow tie
    bow = mat("bow", "#38BDF8", 0.3, coat=0.5)
    for sx in (-1, 1):
        sphere(0.045, (sx * 0.05, -0.185, 0.275), bow, g, scale=(1.3, 0.6, 0.9))
    sphere(0.022, (0, -0.2, 0.275), navy, g)
    # antenna
    cyl(0.008, 0.12, (0, 0, 0.68), navy, g)
    sphere(0.025, (0, 0, 0.75), glow, g)
    return g


# --- Lily: the new CLM analyst the lessons follow ---------------------------------------------------------------------------
def build_lily(loc=(0.8, 2.4, 0), rot_z=-0.35, folder=True):
    g = group("Lily", loc, rot_z)
    skin = mat("skin", "#E7B28C", 0.5)
    hair = mat("hair", "#2A1A14", 0.45)
    blouse = mat("blouse", "#38BDF8", 0.5)
    pants = mat("pants", NAVY2, 0.55)
    shoe = mat("shoe", "#F4F8FF", 0.4)
    dark = mat("eyes", "#14142A", 0.2, coat=1.0)
    blush = mat("blush", "#F0958E", 0.6)
    # legs and shoes
    for sx in (-1, 1):
        limb((sx * 0.1, 0, 0.1), (sx * 0.1, 0, 0.62), 0.065, pants, g)
        box((0.14, 0.26, 0.09), (sx * 0.1, 0.04, 0.045), shoe, g, bevel=0.03)
    # body: blouse, with a navy jacket over it
    box((0.42, 0.26, 0.5), (0, 0, 0.9), blouse, g, bevel=0.1, seg=8)
    box((0.46, 0.28, 0.34), (0, 0.005, 0.8), pants, g, bevel=0.08, seg=8)
    cyl(0.05, 0.1, (0, 0, 1.2), skin, g)
    # head, hair, face
    sphere(0.19, (0, 0, 1.42), skin, g, scale=(1, 0.95, 1.05))
    sphere(0.205, (0, 0.03, 1.48), hair, g, scale=(1, 0.95, 0.85))
    sphere(0.09, (0, 0.12, 1.66), hair, g)  # the bun
    for sx in (-1, 1):
        sphere(0.026, (sx * 0.07, -0.172, 1.43), dark, g, scale=(1, 0.5, 1.25))
        sphere(0.03, (sx * 0.115, -0.15, 1.38), blush, g, scale=(1, 0.4, 0.7))
    sphere(0.02, (0, -0.19, 1.36), mat("mouth", "#B5524B", 0.4), g, scale=(1.6, 0.4, 0.7))
    # arms
    for sx in (-1, 1):
        sphere(0.07, (sx * 0.25, 0, 1.08), pants, g)
    limb((-0.25, 0, 1.08), (-0.3, -0.06, 0.84), 0.05, pants, g)
    limb((-0.3, -0.06, 0.84), (-0.18, -0.2, 0.78), 0.045, skin, g)
    limb((0.25, 0, 1.08), (0.3, -0.06, 0.84), 0.05, pants, g)
    limb((0.3, -0.06, 0.84), (0.14, -0.2, 0.78), 0.045, skin, g)
    if folder:
        box((0.32, 0.04, 0.4), (0, -0.23, 0.8), mat("folder", NAVY, 0.45), g, bevel=0.01, rot=(0.1, 0, 0))
        box((0.26, 0.01, 0.34), (0, -0.255, 0.8), mat("folderpage", "#FFFFFF", 0.7), g, rot=(0.1, 0, 0))
    return g


# --- light, camera, render ----------------------------------------------------------------------------------------------------
def build_lights():
    w = bpy.data.worlds.new("w")
    bpy.context.scene.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = srgb("#EAF4FF")
    bg.inputs["Strength"].default_value = 0.22
    # soft daylight coming in from the left windows
    for x in (-5.4, -3.6):
        a = bpy.data.lights.new("win", "AREA")
        a.energy = 420
        a.size = 1.4
        a.size_y = 1.9
        a.color = (0.85, 0.93, 1.0)
        o = bpy.data.objects.new("win", a)
        bpy.context.collection.objects.link(o)
        o.location = (x, 5.4, 1.9)
        o.rotation_euler = (-math.pi / 2, 0, 0)  # shines toward -y, into the room
    for x, y in ((-2.2, 3.0), (2.4, 3.0), (5.0, 4.4)):
        pl = bpy.data.lights.new("pend", "POINT")
        pl.energy = 80
        pl.color = (1.0, 0.9, 0.72)
        pl.shadow_soft_size = 0.2
        o = bpy.data.objects.new("pend", pl)
        bpy.context.collection.objects.link(o)
        o.location = (x, y, 2.85)
    key = bpy.data.lights.new("key", "AREA")
    key.energy = 140
    key.size = 4
    key.color = (1.0, 0.97, 0.92)
    o = bpy.data.objects.new("key", key)
    bpy.context.collection.objects.link(o)
    o.location = (0.0, -2.8, 3.2)
    o.rotation_euler = (math.radians(55), 0, 0)


SHOTS = {
    # name: (camera location, look-at, focal length, focus distance)
    "wide": ((0.3, -3.2, 1.5), (0.0, 6.0, 1.5), 28, 5.8),
    "close": ((0.1, -1.9, 1.45), (0.2, 5.8, 1.6), 30, 5.0),
    "story": ((0.9, -1.6, 1.55), (0.9, 6.0, 1.7), 30, 5.6),
    "hero": ((0.9, -2.3, 1.2), (0.9, 6.0, 1.8), 27, 7.2),
    "stage": ((0.9, -2.3, 1.5), (0.9, 6.0, 1.5), 27, 7.2),
    "stage_empty": ((0.9, -2.3, 1.5), (0.9, 6.0, 1.5), 27, 7.2),
}
# who stands where in each shot: (x, y, rot_z, pose)
CAST = {
    "wide": dict(soomy=(-2.0, 2.6, 0.38, "point"), indoo=(-0.75, 1.9, 0.2), lily=None),
    "close": dict(soomy=(-2.3, 3.0, 0.5, "point"), indoo=(-0.9, 2.3, 0.15), lily=None),
    "story": dict(soomy=(-2.2, 2.6, 0.3, "point"), indoo=(3.6, 2.0, -0.35), lily=None),
    "hero": dict(soomy=(-2.15, 2.6, 0.45, "point"), indoo=(2.3, 1.7, -0.35), lily=None),
    "stage": dict(soomy=(-1.45, 2.6, 0.45, "point"), indoo=(2.8, 1.7, -0.35), lily=None, raw=True),
    "stage_empty": dict(soomy=None, indoo=None, lily=None, raw=True),
}


def render_shot(shot, out_png, tex, samples=48, width=1280, height=720, pose=None, theme="classroom"):
    from bpy_extras.object_utils import world_to_camera_view

    bpy.ops.wm.read_factory_settings(use_empty=True)
    cast = dict(CAST[shot])
    if theme == "ship" and not cast.get("raw"):
        a = cast["soomy"]
        cast["soomy"] = (a[0] + 0.7, *a[1:])
        b = cast["indoo"]
        cast["indoo"] = (b[0] + 0.5, *b[1:])
    (build_ship_room if theme == "ship" else build_room)(tex)
    heads = {}
    if cast["soomy"]:
        sx, sy, sr, sp = cast["soomy"]
        build_soomy(tex, loc=(sx, sy, 0), rot_z=sr, pose=pose or sp)
        heads["soomy"] = (sx, sy, 2.2)
    if cast["indoo"]:
        ix, iy, ir = cast["indoo"]
        build_indoo(loc=(ix, iy, 0), rot_z=ir)
        heads["indoo"] = (ix, iy, 0.95)
    if cast["lily"]:
        lx, ly, lr = cast["lily"]
        build_lily(loc=(lx, ly, 0), rot_z=lr)
        heads["lily"] = (lx, ly, 1.75)
    (build_ship_lights if theme == "ship" else build_lights)()
    if theme == "ship":
        ring = mat("ring", SKY, 0.3, emit=SKY, strength=4)
        if cast["soomy"]:
            cyl(0.72, 0.012, (sx, sy, 0.03), ring)
            cyl(0.66, 0.016, (sx, sy, 0.034), mat("ringin", "#0B2A63", 0.4))
        if cast["indoo"]:
            cyl(0.5, 0.012, (ix, iy, 0.03), ring)
            cyl(0.45, 0.016, (ix, iy, 0.034), mat("ringin2", "#0B2A63", 0.4))
    sc = bpy.context.scene
    loc, target, lens, focus = SHOTS[shot]
    cam = bpy.data.cameras.new("cam")
    cam.lens = lens
    cam.sensor_width = 36
    cam.dof.use_dof = True
    cam.dof.focus_distance = focus
    cam.dof.aperture_fstop = 6.0
    co = bpy.data.objects.new("cam", cam)
    bpy.context.collection.objects.link(co)
    co.location = loc
    d = Vector(target) - Vector(loc)
    co.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    sc.camera = co
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 6
    sc.render.resolution_x, sc.render.resolution_y = width, height
    sc.render.resolution_percentage = 100
    try:
        sc.view_settings.view_transform = "AgX"
        sc.view_settings.look = "AgX - Medium High Contrast"
        sc.view_settings.exposure = -0.2
    except Exception:
        pass
    sc.render.image_settings.file_format = "PNG"
    sc.render.filepath = out_png
    bpy.context.view_layer.update()
    anchors = {}
    for k, v in heads.items():
        c = world_to_camera_view(sc, co, Vector(v))
        anchors[k] = (round(c.x * width), round((1 - c.y) * height))
    # the four corners of the big screen's picture, in pixels, so a lesson card can be placed exactly on it
    corners = []
    for dx, dz in ((-2.1, 1.18), (2.1, 1.18), (2.1, -1.18), (-2.1, -1.18)):
        c = world_to_camera_view(sc, co, Vector((0.9 + dx, 5.81, 1.72 + dz)))
        corners.append((round(c.x * width, 1), round((1 - c.y) * height, 1)))
    anchors["screen"] = corners
    if cast["soomy"]:
        # where Soomy's face is in this picture, so the lesson video can keep it moving with his voice in the wide shot too
        fx0, fy0, frz, _p = cast["soomy"]
        face = []
        for lx, lz in ((-0.28, 1.78), (0.28, 1.78), (0.28, 1.46), (-0.28, 1.46)):
            wx = fx0 + lx * math.cos(frz) - (-0.278) * math.sin(frz)
            wy = fy0 + lx * math.sin(frz) + (-0.278) * math.cos(frz)
            c = world_to_camera_view(sc, co, Vector((wx, wy, lz)))
            face.append((round(c.x * width, 1), round((1 - c.y) * height, 1)))
        anchors["soomyFace"] = face
    bpy.ops.render.render(write_still=True)
    return anchors


def _aim(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()


def render_sprite(who, out_png, tex, samples=96, width=1200, height=1600, pose="point"):
    """One character on a transparent background, lit like a studio portrait, to be placed over lesson content."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if who == "soomy":
        build_soomy(tex, loc=(0, 0, 0), rot_z=0.28, pose=pose)
        target, dist = (0.0, 0.0, 1.12), 3.4
    else:
        build_indoo(loc=(0, 0, 0), rot_z=0.15)
        target, dist = (0.0, 0.0, 0.46), 1.9
    sc = bpy.context.scene
    w = bpy.data.worlds.new("w")
    sc.world = w
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs["Color"].default_value = srgb("#6FA0E8")
    w.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.5
    for name, en, size, loc, col in (("key", 520, 3.0, (-2.4, -2.6, 3.2), (1.0, 0.96, 0.9)), ("fill", 220, 3.0, (2.8, -2.2, 1.4), (0.7, 0.85, 1.0)), ("rim", 650, 2.5, (1.8, 2.4, 2.6), (0.5, 0.78, 1.0))):
        ld = bpy.data.lights.new(name, "AREA")
        ld.energy, ld.size, ld.color = en, size, col
        lo = bpy.data.objects.new(name, ld)
        bpy.context.collection.objects.link(lo)
        lo.location = loc
        _aim(lo, target)
    # a soft contact shadow under the feet (it is kept in the picture's transparency)
    bpy.ops.mesh.primitive_plane_add(size=8, location=(0, 0, 0))
    sh = bpy.context.object
    sh.is_shadow_catcher = True
    cam = bpy.data.cameras.new("cam")
    cam.lens = 50
    cam.sensor_width = 36
    co = bpy.data.objects.new("cam", cam)
    bpy.context.collection.objects.link(co)
    co.location = (0, -dist, target[2])
    _aim(co, target)
    sc.camera = co
    sc.render.resolution_x, sc.render.resolution_y = width, height
    bpy.context.view_layer.update()
    info = {}
    if who == "soomy":
        from bpy_extras.object_utils import world_to_camera_view

        rz = 0.28
        corners = []
        for lx, lz in ((-0.28, 1.78), (0.28, 1.78), (0.28, 1.46), (-0.28, 1.46)):
            wx = lx * math.cos(rz) - (-0.278) * math.sin(rz)
            wy = lx * math.sin(rz) + (-0.278) * math.cos(rz)
            c = world_to_camera_view(sc, co, Vector((wx, wy, lz)))
            corners.append((round(c.x * width, 1), round((1 - c.y) * height, 1)))
        info["face"] = corners
        info["size"] = [width, height]
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    try:
        sc.view_settings.view_transform = "AgX"
        sc.view_settings.look = "AgX - Medium High Contrast"
        sc.view_settings.exposure = -0.1
    except Exception:
        pass
    sc.render.filepath = out_png
    bpy.ops.render.render(write_still=True)
    return info
