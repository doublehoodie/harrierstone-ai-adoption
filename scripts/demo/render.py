"""
Renders a captured clip (scripts/demo/recorder.ts) to a 1920 x 1080 mp4 and a poster image.

Draws the cursor, a ripple on each click, a label that follows the cursor while dragging,
eased zooms, and a white fade in and out.

    python3 scripts/demo/render.py <capture dir> <out.mp4> <poster.jpg> <ffmpeg>
"""
import json
import math
import os
import subprocess
import sys

from PIL import Image, ImageDraw, ImageFont

OUT_W, OUT_H, FPS = 1920, 1080, 30
FADE_IN, FADE_OUT = 350, 500
RIPPLE_MS = 480
FONT_PATHS = ["/System/Library/Fonts/HelveticaNeue.ttc", "/System/Library/Fonts/Helvetica.ttc"]


def ease(p):
    p = max(0.0, min(1.0, p))
    return 4 * p * p * p if p < 0.5 else 1 - math.pow(-2 * p + 2, 3) / 2


def cursor_sprite(height=34):
    """A black arrow with a white edge and a soft shadow, drawn large and scaled down for smooth edges."""
    k = 8
    shape = [(0, 0), (0, 17), (4.6, 12.9), (7.6, 19.6), (10.2, 18.5), (7.3, 12.0), (12.8, 12.0)]
    unit = height / 20.5
    size = (int(15 * unit * k), int(23 * unit * k))
    big = Image.new("RGBA", size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(big)
    pts = [((x * unit + 2) * k, (y * unit + 2) * k) for x, y in shape]
    shadow = [(x + 1.2 * k, y + 1.6 * k) for x, y in pts]
    draw.polygon(shadow, fill=(0, 0, 0, 60))
    draw.polygon(pts, fill=(255, 255, 255, 255))
    inner = shrink(pts, 1.7 * k)
    draw.polygon(inner, fill=(17, 17, 17, 255))
    sprite = big.resize((size[0] // k, size[1] // k), Image.LANCZOS)
    return sprite, (2, 2)


def shrink(points, by):
    cx = sum(x for x, _ in points) / len(points)
    cy = sum(y for _, y in points) / len(points)
    out = []
    for x, y in points:
        dx, dy = x - cx, y - cy
        d = math.hypot(dx, dy) or 1
        out.append((x - dx / d * by, y - dy / d * by))
    return out


def font(size):
    for candidate in FONT_PATHS:
        if os.path.exists(candidate):
            return ImageFont.truetype(candidate, size)
    return ImageFont.load_default()


def lerp(a, b, p):
    return a + (b - a) * p


def cursor_at(frames, t):
    if t <= frames[0]["t"]:
        return frames[0]["x"], frames[0]["y"]
    for a, b in zip(frames, frames[1:]):
        if a["t"] <= t <= b["t"]:
            span = b["t"] - a["t"]
            p = ease((t - a["t"]) / span) if span > 0 else 1
            return lerp(a["x"], b["x"], p), lerp(a["y"], b["y"], p)
    return frames[-1]["x"], frames[-1]["y"]


def view_at(zooms, t, w, h):
    state = (w / 2, h / 2, 1.0)
    for zoom in zooms:
        if t < zoom["t"]:
            break
        p = ease((t - zoom["t"]) / zoom["ms"]) if zoom["ms"] > 0 else 1
        target = (zoom["cx"], zoom["cy"], zoom["scale"])
        state = tuple(lerp(a, b, p) for a, b in zip(state, target))
    cx, cy, scale = state
    cw, ch = w / scale, h / scale
    x0 = min(max(cx - cw / 2, 0), w - cw)
    y0 = min(max(cy - ch / 2, 0), h - ch)
    return x0, y0, cw, ch


def main():
    src, out_mp4, out_poster, ffmpeg = sys.argv[1:5]
    with open(os.path.join(src, "timeline.json")) as handle:
        tl = json.load(handle)
    w, h = tl["width"], tl["height"]
    duration = tl["duration"]
    shots = tl["shots"]
    sprite, hotspot = cursor_sprite()
    label_font = font(22)
    total = int(math.ceil(duration * FPS / 1000))
    poster_t = tl["poster"] if tl["poster"] is not None else max(0, duration - FADE_OUT - 300)

    proc = subprocess.Popen(
        [ffmpeg, "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{OUT_W}x{OUT_H}",
         "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-preset", "slow", "-crf", "21", "-pix_fmt", "yuv420p",
         "-movflags", "+faststart", out_mp4],
        stdin=subprocess.PIPE,
    )
    loaded = {}
    base_key, base = None, None
    shot_index = 0
    poster_done = False
    for frame in range(total):
        t = frame * 1000 / FPS
        while shot_index + 1 < len(shots) and shots[shot_index + 1]["t"] <= t:
            shot_index += 1
        file = shots[shot_index]["file"]
        if file not in loaded:
            loaded.clear()
            loaded[file] = Image.open(os.path.join(src, file)).convert("RGB")
        image = loaded[file]
        sx = image.width / w
        x0, y0, cw, ch = view_at(tl["zooms"], t, w, h)
        key = (file, round(x0, 2), round(y0, 2), round(cw, 2))
        if key != base_key:
            box = (x0 * sx, y0 * sx, (x0 + cw) * sx, (y0 + ch) * sx)
            base = image.resize((OUT_W, OUT_H), Image.LANCZOS, box=box)
            base_key = key
        canvas = base.copy()

        def to_screen(px, py):
            return (px - x0) / cw * OUT_W, (py - y0) / ch * OUT_H

        overlay = Image.new("RGBA", (OUT_W, OUT_H), (0, 0, 0, 0))
        draw = ImageDraw.Draw(overlay)
        pressed = False
        for click in tl["clicks"]:
            age = t - click["t"]
            if 0 <= age <= RIPPLE_MS:
                p = age / RIPPLE_MS
                r = 12 + 34 * ease(p)
                cx, cy = to_screen(click["x"], click["y"])
                alpha = int(70 * (1 - p))
                draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(20, 20, 20, alpha))
                pressed = pressed or age < 120
        mx, my = to_screen(*cursor_at(tl["cursor"], t))
        for label in tl["labels"]:
            if label["start"] <= t <= label["end"] + 150:
                text = label["text"]
                tw = draw.textlength(text, font=label_font)
                lx, ly = mx + 26, my + 30
                draw.rounded_rectangle((lx, ly, lx + tw + 28, ly + 40), radius=8, fill=(17, 17, 17, 235))
                draw.text((lx + 14, ly + 8), text, font=label_font, fill=(255, 255, 255, 255))
        canvas = canvas.convert("RGBA")
        canvas.alpha_composite(overlay)
        cursor = sprite if not pressed else sprite.resize((int(sprite.width * 0.9), int(sprite.height * 0.9)), Image.LANCZOS)
        canvas.alpha_composite(cursor, (int(mx - hotspot[0]), int(my - hotspot[1])))
        fade = 0.0
        if t < FADE_IN:
            fade = 1 - ease(t / FADE_IN)
        elif t > duration - FADE_OUT:
            fade = ease((t - (duration - FADE_OUT)) / FADE_OUT)
        rgb = canvas.convert("RGB")
        if fade > 0:
            rgb = Image.blend(rgb, Image.new("RGB", rgb.size, (255, 255, 255)), fade)
        if not poster_done and t >= poster_t:
            rgb.save(out_poster, quality=84, optimize=True, progressive=True)
            poster_done = True
        proc.stdin.write(rgb.tobytes())
    proc.stdin.close()
    if proc.wait() != 0:
        sys.exit("ffmpeg failed")
    print(f"{tl['name']}: {duration / 1000:.1f} s, {total} frames")


if __name__ == "__main__":
    main()
