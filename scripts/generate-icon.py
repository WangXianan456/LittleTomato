"""Generate the Little Tomato app icon PNG/ICO set from one procedural master.

Maintenance tool only; requires Pillow. Run from any directory:
    python scripts/generate-icon.py
"""
from PIL import Image, ImageDraw, ImageFilter
from pathlib import Path
import math
import numpy as np

S = 4096
OUT = Path(__file__).resolve().parents[1] / "src-tauri" / "icons"
OUT.mkdir(parents=True, exist_ok=True)

CREAM = (255, 248, 232, 255)
TOMATO_TOP = (255, 138, 116)
TOMATO_BOTTOM = (214, 56, 47)
LEAF = (76, 175, 80, 255)
LEAF_DARK = (61, 145, 73, 255)
VEIN = (47, 125, 56, 255)
BROWN = (87, 53, 47, 255)
PINK = (255, 158, 142, 255)

canvas = Image.new("RGBA", (S, S), (0, 0, 0, 0))
draw = ImageDraw.Draw(canvas)

# Rounded cream tile
margin = 190
radius = 780
draw.rounded_rectangle((margin, margin, S - margin, S - margin), radius=radius, fill=CREAM)
draw.rounded_rectangle((margin, margin, S - margin, S - margin), radius=radius, outline=(239, 221, 191, 255), width=20)

# Tomato silhouette: gently irregular ellipse
cx, cy = S // 2, 2370
rx, ry = 1180, 1070
points = []
for i in range(720):
    t = 2 * math.pi * i / 720
    wobble = 1 + 0.018 * math.sin(3 * t + 0.6) + 0.010 * math.cos(5 * t)
    points.append((cx + rx * wobble * math.cos(t), cy + ry * wobble * math.sin(t)))

mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).polygon(points, fill=255)

# Vertical gradient fill masked by the silhouette
t = np.linspace(0, 1, S)[:, None]
colors = np.zeros((S, S, 3), dtype=np.uint8)
for c in range(3):
    colors[:, :, c] = (TOMATO_TOP[c] + (TOMATO_BOTTOM[c] - TOMATO_TOP[c]) * t).astype(np.uint8)
body = np.dstack([colors, np.array(mask)])
body_img = Image.fromarray(body, "RGBA")
canvas.alpha_composite(body_img)

# Soft peach highlight, clipped to the body
highlight = Image.new("RGBA", (S, S), (0, 0, 0, 0))
hd = ImageDraw.Draw(highlight)
hd.ellipse((1180, 1620, 1680, 1960), fill=(255, 214, 200, 140))
highlight = highlight.filter(ImageFilter.GaussianBlur(70))
alpha = highlight.getchannel("A")
alpha = Image.composite(alpha, Image.new("L", (S, S), 0), mask)
highlight.putalpha(alpha)
canvas.alpha_composite(highlight)

# Calyx leaves
def leaf(base, tip, width):
    bx, by = base
    tx, ty = tip
    dx, dy = tx - bx, ty - by
    length = math.hypot(dx, dy)
    nx, ny = -dy / length, dx / length
    pts = []
    n = 48
    for i in range(n + 1):
        tt = i / n
        w = width * (math.sin(math.pi * tt) ** 0.65)
        pts.append((bx + dx * tt + nx * w, by + dy * tt + ny * w))
    for i in range(n, -1, -1):
        tt = i / n
        w = width * (math.sin(math.pi * tt) ** 0.65)
        pts.append((bx + dx * tt - nx * w, by + dy * tt - ny * w))
    return pts

base = (S // 2, 1520)
leaves = [
    ((S // 2 - 40, 1520), (1230, 1500), 210, LEAF_DARK),
    ((S // 2 + 40, 1520), (2860, 1500), 210, LEAF_DARK),
    ((S // 2, 1520), (1430, 1120), 220, LEAF),
    ((S // 2, 1520), (2660, 1120), 220, LEAF),
    ((S // 2, 1500), (S // 2 + 90, 940), 230, LEAF),
]
for b, tip, w, color in leaves:
    poly = leaf(b, tip, w)
    draw.polygon(poly, fill=color)
    draw.line([b, tip], fill=VEIN, width=16, joint="curve")

# Stem
draw.line([(S // 2, 1560), (S // 2 + 80, 1280), (S // 2 + 150, 1030)], fill=(107, 143, 78, 255), width=86, joint="curve")
draw.ellipse((S // 2 + 110, 990, S // 2 + 190, 1070), fill=(107, 143, 78, 255))

# Cheeks
cheeks = Image.new("RGBA", (S, S), (0, 0, 0, 0))
cd = ImageDraw.Draw(cheeks)
cd.ellipse((1460, 2400, 1730, 2540), fill=(255, 150, 140, 150))
cd.ellipse((2366, 2400, 2636, 2540), fill=(255, 150, 140, 150))
cheeks = cheeks.filter(ImageFilter.GaussianBlur(45))
canvas.alpha_composite(cheeks)

# Eyes and smile
eye_y = 2280
for ex in (1693, 2253):
    draw.ellipse((ex, eye_y, ex + 150, eye_y + 190), fill=BROWN)
    draw.ellipse((ex + 34, eye_y + 38, ex + 78, eye_y + 82), fill=(255, 255, 255, 255))
    draw.ellipse((ex + 92, eye_y + 118, ex + 124, eye_y + 150), fill=(255, 255, 255, 220))

# Eyebrows
draw.arc((1643, 2160, 1823, 2260), 200, 340, fill=(87, 53, 47, 230), width=14)
draw.arc((2203, 2160, 2383, 2260), 200, 340, fill=(87, 53, 47, 230), width=14)

# Smile
draw.arc((1908, 2460, 2188, 2650), 20, 160, fill=BROWN, width=22)

# Mouth fill (small warm opening)
draw.chord((1958, 2500, 2138, 2620), 20, 160, fill=(196, 68, 58, 255))

master = canvas.resize((1024, 1024), Image.LANCZOS)
master.save(OUT / "icon.png", "PNG", compress_level=9)
master.resize((256, 256), Image.LANCZOS).save(OUT / "128x128@2x.png", "PNG", compress_level=9)
master.resize((512, 512), Image.LANCZOS).save(OUT / "icon-512.png", "PNG")
master.resize((128, 128), Image.LANCZOS).save(OUT / "128x128.png", "PNG")
master.resize((64, 64), Image.LANCZOS).save(OUT / "64x64.png", "PNG")
master.resize((48, 48), Image.LANCZOS).save(OUT / "48x48.png", "PNG")
master.resize((32, 32), Image.LANCZOS).save(OUT / "32x32.png", "PNG")
master.resize((24, 24), Image.LANCZOS).save(OUT / "24x24.png", "PNG")
master.resize((16, 16), Image.LANCZOS).save(OUT / "16x16.png", "PNG")

for size, name in [
    (30, "Square30x30Logo.png"),
    (44, "Square44x44Logo.png"),
    (50, "StoreLogo.png"),
    (71, "Square71x71Logo.png"),
    (89, "Square89x89Logo.png"),
    (107, "Square107x107Logo.png"),
    (142, "Square142x142Logo.png"),
    (150, "Square150x150Logo.png"),
    (284, "Square284x284Logo.png"),
    (310, "Square310x310Logo.png"),
]:
    master.resize((size, size), Image.LANCZOS).save(OUT / name, "PNG", compress_level=9)

master.save(OUT / "icon.ico", format="ICO", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print("wrote icons", master.size, (OUT / "icon.ico").stat().st_size)
