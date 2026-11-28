"""Renders stills of the 3D classroom on Modal's CPU (free credit). No GPU needed.

    modal run studio3d/render.py --shot wide --samples 96 --name hook
Writes studio3d/out/<name>.png. Speech bubbles (Indoo, Lily) are drawn on top after the 3D render, at positions taken from the 3D scene.
"""
import json
import pathlib

import modal

HERE = pathlib.Path(__file__).resolve().parent
FONTS = HERE.parent / "assets" / "fonts"
app = modal.App("academy-studio3d")
image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("libx11-6", "libxi6", "libxxf86vm1", "libxfixes3", "libxrender1", "libgl1", "libsm6", "libegl1", "libxkbcommon0", "libgomp1")
    .pip_install("bpy==5.0.1", "pillow", "numpy")
    .add_local_file(HERE / "classroom.py", "/app/classroom.py", copy=True)
    .add_local_dir(FONTS, "/app/fonts", copy=True)
    .add_local_dir(HERE / "cards", "/app/cards", copy=True)
)

INK, MUTE, BLUE, NAVY = "#0A1F4A", "#34456B", "#2563EB", "#0A255C"

# What each shot puts on the big screen (a card drawn by cards.mjs), and who talks in text.
SHOTS = {
    "wide": dict(card="hook", bubbles=[]),
    "close": dict(card="needs", bubbles=[("indoo", "Only four? That sounds simple!", (130, -10), 300)]),
    "story": dict(card="lilystory", bubbles=[]),
    "timeline": dict(card="timeline", bubbles=[]),
    "hero": dict(card="lilystory", bubbles=[]),
    "stage": dict(card="lilystory", bubbles=[]),
    "stage_empty": dict(card="lilystory", bubbles=[]),
}


def font(w, s):
    from PIL import ImageFont

    return ImageFont.truetype(f"/app/fonts/Inter_{w}.ttf", s)


def make_textures(shot):
    import math

    from PIL import Image, ImageDraw

    out = {}
    import shutil

    shutil.copy(f"/app/cards/{SHOTS[shot]['card']}.png", "/tmp/screen.png"); out["screen"] = "/tmp/screen.png"
    shutil.copy("/app/cards/badge.png", "/tmp/badge.png"); out["badge"] = "/tmp/badge.png"
    shutil.copy("/app/cards/console.png", "/tmp/console.png"); out["console"] = "/tmp/console.png"
    # the view from the big window: deep space, a planet, a moon and a comet
    import random

    import numpy as np
    from PIL import ImageFilter

    W, H = 2400, 1300
    yy = np.linspace(0, 1, H)[:, None]
    base = np.zeros((H, W, 3), dtype=np.float32)
    top, bot = np.array([4, 9, 30]), np.array([14, 36, 92])
    base[:] = (top * (1 - yy) + bot * yy)[:, None, :] if False else (top[None, None, :] * (1 - yy[:, :, None]) + bot[None, None, :] * yy[:, :, None])
    sp = Image.fromarray(base.clip(0, 255).astype("uint8"))
    sd = ImageDraw.Draw(sp)
    rnd = random.Random(11)
    for _ in range(1100):
        x, y = rnd.randrange(W), rnd.randrange(H)
        v = rnd.randrange(120, 255)
        r2 = rnd.choice((1, 1, 1, 2, 2, 3))
        sd.ellipse((x - r2, y - r2, x + r2, y + r2), fill=(v, v, min(255, v + 20)))
    nb = Image.new("RGB", (W, H), (0, 0, 0))
    nd = ImageDraw.Draw(nb)
    nd.ellipse((200, 100, 1100, 700), fill=(40, 30, 120))
    nd.ellipse((1100, 500, 2200, 1200), fill=(10, 70, 130))
    sp = Image.blend(sp, Image.fromarray(np.clip(np.asarray(sp, dtype=np.float32) + np.asarray(nb.filter(ImageFilter.GaussianBlur(260)), dtype=np.float32) * 0.55, 0, 255).astype("uint8")), 0.9)
    glow = Image.new("RGB", (W, H), (0, 0, 0))
    gd = ImageDraw.Draw(glow)
    cx, cy, R = 1650, 820, 470
    gd.ellipse((cx - R - 40, cy - R - 40, cx + R + 40, cy + R + 40), fill=(40, 120, 220))
    sp = Image.fromarray(np.clip(np.asarray(sp, dtype=np.float32) + np.asarray(glow.filter(ImageFilter.GaussianBlur(60)), dtype=np.float32) * 0.8, 0, 255).astype("uint8"))
    pl = Image.new("RGB", (2 * R, 2 * R), (0, 0, 0))
    pa = np.zeros((2 * R, 2 * R, 3), dtype=np.float32)
    ys, xs = np.mgrid[0:2 * R, 0:2 * R]
    dx, dy = (xs - R) / R, (ys - R) / R
    rr2 = np.sqrt(dx ** 2 + dy ** 2)
    light = np.clip(1 - ((dx + 0.55) ** 2 + (dy + 0.45) ** 2) / 1.9, 0, 1)
    bands = 0.5 + 0.5 * np.sin(dy * 9 + np.sin(dx * 3) * 1.2)
    pa[..., 0] = 30 + 70 * light + 30 * bands
    pa[..., 1] = 90 + 120 * light + 30 * bands
    pa[..., 2] = 170 + 80 * light
    mask = Image.fromarray(((rr2 < 1) * 255).astype("uint8")).filter(ImageFilter.GaussianBlur(1.5))
    sp.paste(Image.fromarray(pa.clip(0, 255).astype("uint8")), (cx - R, cy - R), mask)
    sd = ImageDraw.Draw(sp)
    sd.ellipse((330, 880, 470, 1020), fill=(205, 215, 235))
    sd.ellipse((345, 895, 400, 950), fill=(185, 197, 222))
    # comet: bright head, long fading tail
    tail = Image.new("RGB", (W, H), (0, 0, 0))
    td = ImageDraw.Draw(tail)
    for i in range(60):
        t = i / 60
        x, y = 620 - t * 520, 260 + t * 90
        rad = 26 * (1 - t) + 2
        v = int(255 * (1 - t) ** 1.5)
        td.ellipse((x - rad, y - rad, x + rad, y + rad), fill=(v // 2, v * 3 // 4, v))
    tail = tail.filter(ImageFilter.GaussianBlur(10))
    sp = Image.fromarray(np.clip(np.asarray(sp, dtype=np.float32) + np.asarray(tail, dtype=np.float32), 0, 255).astype("uint8"))
    ImageDraw.Draw(sp).ellipse((595, 248, 645, 298), fill=(255, 255, 255))
    sp.save("/tmp/space.png"); out["space"] = "/tmp/space.png"
    shutil.copy("/app/cards/sign.png", "/tmp/sign.png"); out["sign"] = "/tmp/sign.png"
    im = Image.new("RGB", (560, 320), "#07163A")
    dr = ImageDraw.Draw(im)
    pts = [(40 + i * 8, 160 + math.sin(i * 0.5) * 70 * math.sin(i * 0.11 + 0.4)) for i in range(65)]
    dr.line(pts, fill="#5BC8F5", width=10, joint="curve")
    im.save("/tmp/face.png"); out["face"] = "/tmp/face.png"
    im = Image.new("RGB", (340, 200), NAVY)
    dr = ImageDraw.Draw(im)
    t = "SpotCLM"
    w = dr.textlength(t, font=font("800ExtraBold", 64))
    dr.text(((340 - w) / 2, 62), t, font=font("800ExtraBold", 64), fill="#FFFFFF")
    im.save("/tmp/chest.png"); out["chest"] = "/tmp/chest.png"
    return out


def finish(im):
    """The last touch on the 3D picture: a soft bloom on bright lights, a gentle vignette, and fine film grain."""
    import numpy as np
    from PIL import Image, ImageFilter

    a = np.asarray(im, dtype=np.float32) / 255
    bright = np.clip(a - 0.86, 0, 1) * 1.8
    bl = np.asarray(Image.fromarray((bright * 255).clip(0, 255).astype("uint8")).filter(ImageFilter.GaussianBlur(22)), dtype=np.float32) / 255
    bl2 = np.asarray(Image.fromarray((bright * 255).clip(0, 255).astype("uint8")).filter(ImageFilter.GaussianBlur(7)), dtype=np.float32) / 255
    a = a + bl * 0.4 + bl2 * 0.12
    h, w = a.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    d = np.sqrt(((xx - w / 2) / (w / 2)) ** 2 + ((yy - h / 2) / (h / 2)) ** 2)
    a = a * (1 - 0.28 * np.clip(d - 0.55, 0, 1) ** 1.6)[..., None]
    a = a + np.random.default_rng(3).normal(0, 0.006, a.shape)
    return Image.fromarray((np.clip(a, 0, 1) * 255).astype("uint8"))


def bubble(img, anchor, who, text, offset, width):
    """A speech bubble with a name tag, a soft shadow and a tail that points to the speaker."""
    from PIL import Image, ImageDraw, ImageFilter

    pad, f = 26, font("600SemiBold", 30)
    words, lines, cur = text.split(), [], ""
    probe = ImageDraw.Draw(img)
    for w in words:
        t = (cur + " " + w).strip()
        if probe.textlength(t, font=f) > width - 2 * pad and cur:
            lines.append(cur); cur = w
        else:
            cur = t
    lines.append(cur)
    lh = 40
    h = pad * 2 + lh * len(lines) + 34
    ax, ay = anchor
    x0, y0 = ax + offset[0], ay + offset[1]
    x0 = max(20, min(x0, img.width - width - 20)); y0 = max(40, y0)
    fill, edge = ("#FFFFFF", "#BBD2F2") if who == "lily" else ("#E6F6FF", "#7CD0F7")
    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    sh = Image.new("RGBA", img.size, (0, 0, 0, 0))
    sd = ImageDraw.Draw(sh)
    sd.rounded_rectangle((x0 + 4, y0 + 10, x0 + width + 4, y0 + h + 10), 28, fill=(10, 30, 70, 90))
    img.alpha_composite(sh.filter(ImageFilter.GaussianBlur(14)))
    d = ImageDraw.Draw(layer)
    cx = min(max(ax, x0 + 50), x0 + width - 50)
    d.polygon([(cx - 22, y0 + h - 2), (cx + 22, y0 + h - 2), (ax, ay + (10 if y0 + h < ay else -10))], fill=fill, outline=edge)
    d.rounded_rectangle((x0, y0, x0 + width, y0 + h), 28, fill=fill, outline=edge, width=3)
    d.rectangle((cx - 20, y0 + h - 4, cx + 20, y0 + h - 1), fill=fill)
    tag = "Lily" if who == "lily" else "Indoo AI"
    tw = d.textlength(tag, font=font("700Bold", 22)) + 30
    d.rounded_rectangle((x0 + 20, y0 - 18, x0 + 20 + tw, y0 + 14), 16, fill="#0A255C" if who == "lily" else "#0284C7")
    d.text((x0 + 35, y0 - 15), tag, font=font("700Bold", 22), fill="#FFFFFF")
    for i, ln in enumerate(lines):
        d.text((x0 + pad, y0 + pad + 10 + i * lh), ln, font=f, fill=INK)
    img.alpha_composite(layer)


@app.function(image=image, cpu=8, memory=16384, timeout=1500)
def render(shot: str, samples: int, width: int, height: int, theme: str = "classroom") -> dict:
    import sys
    import traceback

    sys.path.insert(0, "/app")
    try:
        import classroom
        from PIL import Image

        if shot.startswith("sprite_"):
            _, who, pose = shot.split("_")
            info = classroom.render_sprite(who, "/tmp/out.png", make_textures("wide"), samples=samples, width=width, height=height, pose=pose)
            return {"png": open("/tmp/out.png", "rb").read(), "error": None, "anchors": info}
        tex = make_textures(shot)
        anchors = classroom.render_shot(shot, "/tmp/out.png", tex, samples=samples, width=width, height=height, theme=theme)
        img = finish(Image.open("/tmp/out.png").convert("RGB")).convert("RGBA")
        k = width / 1280
        for who, text, off, w in SHOTS[shot]["bubbles"]:
            bubble(img, anchors[who], who, text, (off[0] * k, off[1] * k), int(w * k))
        img.convert("RGB").save("/tmp/final.png")
        return {"png": open("/tmp/final.png", "rb").read(), "error": None, "anchors": anchors}
    except Exception:
        return {"png": None, "error": traceback.format_exc()[-3000:]}


@app.local_entrypoint()
def main(shot: str = "wide", samples: int = 48, width: int = 1280, height: int = 720, name: str = "", theme: str = "classroom"):
    r = render.remote(shot, samples, width, height, theme)
    if r["error"]:
        print("RENDER FAILED:\n" + r["error"])
        return
    out = HERE / "out"
    out.mkdir(exist_ok=True)
    path = out / f"{name or shot}.png"
    path.write_bytes(r["png"])
    (out / f"{name or shot}.json").write_text(json.dumps(r.get("anchors") or {}))
    print("wrote", path, r.get("anchors"))
