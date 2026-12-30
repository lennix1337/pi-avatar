# Desenha o ícone do pet: `python icone.py`. Precisa do Pillow.
import math
import random
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw

INK, BLOOD, DEEP, BRIGHT, BONE, SKIN, FLUSH = "#0c0c0c", "#dc1f3a", "#80031f", "#ff5a6c", "#f4f1ea", "#fbe6de", "#f3a7a5"
K = 8  # desenhado oito vezes maior que 256


def curve(points, n=60):
    """Bézier cúbicas encadeadas: p0, (c1, c2, p1), ..."""
    out, a = [], points[0]
    for i in range(1, len(points), 3):
        b, c, d = points[i:i + 3]
        for t in (j / n for j in range(n)):
            u = 1 - t
            out.append(tuple(u**3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t**3 * d[k] for k in (0, 1)))
        a = d
    return out


def drop(grow=0.0, rough=0.0):
    p = curve([(128, 6), (150, 52), (236, 92), (236, 154), (236, 214), (190, 250), (128, 250), (66, 250), (20, 214), (20, 154), (20, 92), (106, 52), (128, 6)])
    random.seed(7)
    out = []
    for x, y in p:
        dx, dy = x - 128, y - 146
        r = math.hypot(dx, dy) or 1
        g = grow + random.uniform(-rough, rough)
        out.append((x + dx / r * g, y + dy / r * g))
    return out


def draw(small):
    """`small`: para 16 a 24 pontos, só o que se lê nesse tamanho."""
    size = 256 * K
    im = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    on = lambda pts: [(x * K, y * K) for x, y in pts]
    d = ImageDraw.Draw(im)
    d.polygon(on(drop(5 if small else 4, 0 if small else 2.2)), fill=INK)
    d.polygon(on(drop(-3)), fill=BLOOD)

    face = Image.new("RGBA", im.size, (0, 0, 0, 0))
    f = ImageDraw.Draw(face)
    # Cabelo de trás, com as pontas mergulhadas.
    f.polygon(on(curve([(128, 58), (190, 58), (206, 112), (206, 150), (206, 190), (212, 226), (204, 262), (170, 262), (86, 262), (52, 262), (44, 226), (50, 190), (50, 150), (50, 112), (66, 58), (128, 58)])), fill=INK)
    dip = [(30, 262), (30, 214)] + [(30 + i * 12, 214 + (0 if i % 2 else 11)) for i in range(17)] + [(226, 262)]
    tips = Image.new("L", im.size, 0)
    ImageDraw.Draw(tips).polygon(on(dip), fill=255)
    hair = ImageChops.multiply(tips, face.getchannel("A"))
    face.paste(Image.new("RGBA", im.size, BRIGHT), (0, 0), hair)
    # Rosto.
    f.polygon(on(curve([(78, 128), (78, 190), (104, 218), (128, 222), (152, 218), (178, 190), (178, 128), (170, 96), (86, 96), (78, 128)])), fill=SKIN)
    for x in (101, 155):
        w, h = (13, 19) if small else (11.5, 17)
        f.ellipse(on([(x - w, 160 - h), (x + w, 160 + h)]), fill=INK)
        f.ellipse(on([(x - w + 3, 160 - h + 8), (x + w - 3, 160 + h - 2)]), fill=BLOOD)
        f.polygon(on([(x - 3.5, 152), (x - 7.5, 160), (x - 0.5, 160)]), fill=BONE)
        f.ellipse(on([(x - 7.6, 156), (x - 0.4, 163)]), fill=BONE)
        if not small:
            f.ellipse(on([(x - 13 + (x > 128) * 8, 182), (x + 5 + (x > 128) * 8, 190)]), fill=FLUSH)
    f.arc(on([(117, 184), (139, 201)]), 20, 160, fill=DEEP, width=int((5 if small else 3.6) * K))
    if not small:
        f.polygon(on([(134, 198), (139, 197), (137.5, 204)]), fill=BONE)
    # Franja reta.
    fringe = curve([(70, 138), (62, 82), (92, 62), (128, 62), (164, 62), (194, 82), (186, 138)])
    cut = [(186, 138), (172, 137), (170, 132), (150, 133), (148, 138), (130, 137), (127, 132), (108, 133), (106, 138), (88, 137), (85, 132), (70, 138)]
    f.polygon(on(fringe + cut), fill=INK)
    if not small:
        f.line(on(curve([(88, 98), (104, 82), (136, 80), (156, 86)], 30)), fill="#4a4447", width=int(5 * K), joint="curve")
    f.polygon(on([(182, 84), (170, 106), (194, 106)]), fill=BRIGHT)
    f.ellipse(on([(169, 97), (195, 121)]), fill=BRIGHT)
    f.ellipse(on([(174, 103), (181, 110)]), fill=BONE)
    # Só dentro da gota.
    keep = Image.new("L", im.size, 0)
    ImageDraw.Draw(keep).polygon(on(drop(-3)), fill=255)
    face.putalpha(ImageChops.multiply(face.getchannel("A"), keep))
    im.alpha_composite(face)
    return im


def main():
    win = Path(__file__).parent.parent / "rika" / "win"
    big, little = draw(False), draw(True)
    at = lambda n: (little if n <= 24 else big).resize((n, n), Image.LANCZOS)
    sizes = [256, 48, 32, 24, 16]
    at(256).save(win / "pi-avatar.ico", sizes=[(n, n) for n in sizes], append_images=[at(n) for n in sizes[1:]])
    at(32).save(win / "pi-avatar-32.png", optimize=True)


if __name__ == "__main__":
    main()
