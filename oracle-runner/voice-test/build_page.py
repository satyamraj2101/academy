"""Builds listen.html: every clip in audio/ on one page, grouped by line, with a player for each engine. Audio is embedded, so the page is one file."""
import base64
import json
import pathlib
import re
import subprocess
import tempfile

HERE = pathlib.Path(__file__).resolve().parent
lines = json.loads((HERE / "lines.json").read_text(encoding="utf8"))
ENGINE_NOTE = {
    "kokoro": ("Kokoro", "What we use now. Fast, but flat."),
    "chatterbox-default_expressive": ("Chatterbox, default voice, expressive", "Emotion dial turned up."),
    "chatterbox-clone_flat": ("Chatterbox, character voice, calm", "Same character voice as Kokoro, emotion dial low."),
    "chatterbox-clone_expressive": ("Chatterbox, character voice, expressive", "Same character voice, emotion dial up."),
    "zonos-clone": ("Zonos, character voice, mood set per line", "Mood is chosen for each line."),
    "dia": ("Dia, one speaker", "Natural pauses and breath, random voice."),
}
ORDER = list(ENGINE_NOTE)


def mp3_b64(wav):
    with tempfile.TemporaryDirectory() as t:
        out = pathlib.Path(t) / "x.mp3"
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", str(wav), "-ac", "1", "-b:a", "56k", str(out)], check=True)
        return base64.b64encode(out.read_bytes()).decode()


clips = {}  # line id -> {engine key -> b64}
dialogue = {}
for f in sorted((HERE / "audio").glob("*.wav")):
    if f.name.startswith("ref_"):
        continue
    m = re.match(r"^(.+)_(\d-[a-z]+)\.wav$", f.name)
    if m:
        clips.setdefault(m.group(2), {})[m.group(1)] = mp3_b64(f)
        continue
    m = re.match(r"^dia-(\d-[a-z]+)\.wav$", f.name)
    if m:
        clips.setdefault(m.group(1), {})["dia"] = mp3_b64(f)
    elif f.name.startswith("dia-dialogue"):
        dialogue["dia"] = mp3_b64(f)

cards = []
for l in lines:
    rows = []
    for key in ORDER:
        b = clips.get(l["id"], {}).get(key)
        if not b:
            continue
        name, note = ENGINE_NOTE[key]
        rows.append(f'<div class="row"><div class="who"><b>{name}</b><span>{note}</span></div><audio controls preload="none" src="data:audio/mpeg;base64,{b}"></audio></div>')
    if rows:
        cards.append(f'<section><h2>{l["who"]} <small>{l["mood"]}</small></h2><p class="line">&ldquo;{l["text"]}&rdquo;</p>{"".join(rows)}</section>')
if dialogue:
    cards.append('<section><h2>Soomy and Indoo talking <small>two voices in one clip</small></h2><p class="line">A short exchange about why a contract is written down, with a laugh.</p>'
                 f'<div class="row"><div class="who"><b>Dia, two speakers</b><span>Both voices made together, with a laugh.</span></div><audio controls preload="none" src="data:audio/mpeg;base64,{dialogue["dia"]}"></audio></div></section>')

html = f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Voice listening test</title>
<style>
:root{{--bg:#f4f6fb;--card:#fff;--ink:#0b1f4a;--mute:#5b6b8c;--line:#dfe5f1;--accent:#0a255c}}
@media (prefers-color-scheme:dark){{:root{{--bg:#0a1220;--card:#101a2e;--ink:#e8eefc;--mute:#93a3c4;--line:#1f2d4a;--accent:#7cc4ff}}}}
*{{box-sizing:border-box}}body{{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 Inter,system-ui,sans-serif;padding:24px 16px 64px}}
main{{max-width:880px;margin:0 auto}}h1{{font-size:26px;margin:0 0 6px}}.sub{{color:var(--mute);margin:0 0 24px}}
section{{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:20px;margin:0 0 16px}}
h2{{font-size:17px;margin:0 0 8px}}h2 small{{font-weight:400;color:var(--mute);margin-left:8px}}
.line{{margin:0 0 14px;color:var(--ink)}}.row{{display:flex;gap:16px;align-items:center;justify-content:space-between;padding:10px 0;border-top:1px solid var(--line);flex-wrap:wrap}}
.who{{display:flex;flex-direction:column;min-width:220px;flex:1}}.who span{{color:var(--mute);font-size:13px}}audio{{height:40px;max-width:100%}}
</style></head><body><main><h1>Voice listening test</h1>
<p class="sub">The same lines, read by different free voice engines. Listen for: does it sound alive? Does the worry sound worried and the cheer sound cheerful? Would you trust it to teach a beginner?</p>
{"".join(cards)}</main></body></html>"""
(HERE / "listen.html").write_text(html, encoding="utf8")
print("page built:", len(html) // 1024, "KB,", len(cards), "cards")
