"""Icoon voor App-overzicht: vier afgeronde tegels. Pillow, eenmalig.

    python3 apps/make_icons.py
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

OUT = Path(__file__).resolve().parent / "icons"
COLORS = ("#FB7185", "#C4B5FD", "#5EEAD4", "#FBBF24")


def rgb(value):
    value = value.lstrip("#")
    return tuple(int(value[i : i + 2], 16) for i in (0, 2, 4))


def background(size):
    img = Image.new("RGBA", (size, size))
    top, bot = rgb("#3B2768"), rgb("#120E1C")
    draw = ImageDraw.Draw(img)
    for y in range(size):
        t = y / max(1, size - 1)
        draw.line(
            [(0, y), (size, y)],
            fill=tuple(int(top[i] + (bot[i] - top[i]) * t) for i in range(3)) + (255,),
        )
    glow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse(
        [size * 0.02, -size * 0.08, size * 0.78, size * 0.48],
        fill=(251, 113, 133, 46),
    )
    return Image.alpha_composite(img, glow)


def icon(size, pad=0.0):
    scale = 4
    canvas = size * scale
    img = background(canvas)
    margin = canvas * (0.15 + pad)
    gap = canvas * 0.045
    cell = (canvas - 2 * margin - gap) / 2
    radius = cell * 0.28
    tiles = []
    for row in range(2):
        for col in range(2):
            x = margin + col * (cell + gap)
            y = margin + row * (cell + gap)
            tiles.append((x, y, COLORS[row * 2 + col]))
    shadow = Image.new("RGBA", (canvas, canvas), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    for x, y, _color in tiles:
        sd.rounded_rectangle(
            [x, y + canvas * 0.012, x + cell, y + cell + canvas * 0.012],
            radius=radius,
            fill=(0, 0, 0, 80),
        )
    img = Image.alpha_composite(img, shadow.filter(ImageFilter.GaussianBlur(canvas * 0.012)))
    draw = ImageDraw.Draw(img)
    for x, y, color in tiles:
        draw.rounded_rectangle([x, y, x + cell, y + cell], radius=radius, fill=rgb(color) + (255,))
        gloss = Image.new("RGBA", (canvas, canvas), (0, 0, 0, 0))
        ImageDraw.Draw(gloss).rounded_rectangle(
            [x + cell * 0.14, y + cell * 0.1, x + cell * 0.86, y + cell * 0.34],
            radius=radius * 0.45,
            fill=(255, 255, 255, 58),
        )
        img = Image.alpha_composite(img, gloss)
    return img.resize((size, size), Image.Resampling.LANCZOS).convert("RGB")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    icon(180).save(OUT / "apple-touch-icon.png")
    icon(192).save(OUT / "icon-192.png")
    icon(512).save(OUT / "icon-512.png")
    icon(512, pad=0.12).save(OUT / "icon-maskable-512.png")
    icon(32).save(OUT / "favicon-32.png")
    print("iconen geschreven in", OUT)


if __name__ == "__main__":
    main()
