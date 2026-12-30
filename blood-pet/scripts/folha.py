# Junta as capturas de uma pasta em uma imagem do README: `python folha.py pasta carmim|neve`. Precisa do Pillow.
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).parent.parent
INK, PANE, BLOOD, ICE = (12, 12, 12), (30, 26, 25), (220, 31, 58), (143, 200, 255)
FONT = ImageFont.truetype(str(HERE / "rika/win/fonts/JetBrainsMono-Bold.ttf"), 30)
WIDTH, GAP = 2400, 12
# Por folha: a cor da palavra e as filas. De cada quadro, a captura (o nome dela é a palavra) e a largura, 0 para o que sobra.
SHEETS = {
    "carmim": (BLOOD, [
        (640, [("ghouls", 1720), ("lua", 0)]),
        (720, [("jorro", 700), ("foice", 640), ("morcegos", 0)]),
        (540, [("rio", 520), ("trono", 390), ("caixão", 620), ("poça", 0)]),
    ]),
    "neve": (ICE, [(760, [("aurora", 760), ("boneco", 480), ("castelo", 0)])]),
}


def main():
    source, name = Path(sys.argv[1]), sys.argv[2]
    color, rows = SHEETS[name]
    out = Image.new("RGB", (WIDTH, sum(h + GAP for h, _ in rows) - GAP), INK)
    d = ImageDraw.Draw(out)
    y = 0
    for h, cells in rows:
        x = 0
        for label, w in cells:
            w = w or WIDTH - x
            i = Image.open(source / f"{label}.png").convert("RGBA")
            i = i.crop(i.getchannel("A").point(lambda a: 255 * (a > 3)).getbbox())
            k = min((w - 30) / i.width, (h - 74) / i.height)
            i = i.resize((int(i.width * k), int(i.height * k)), Image.LANCZOS)
            d.rounded_rectangle((x, y, x + w - 1, y + h - 1), 6, fill=PANE)
            out.paste(i, (x + (w - i.width) // 2, y + h - 54 - i.height), i)
            t = d.textlength(label, FONT)
            d.rectangle((x + 12, y + h - 46, x + 28 + t, y + h - 8), fill=color)
            d.text((x + 20, y + h - 48), label, font=FONT, fill=INK)
            x += w + GAP
        y += h + GAP
    out.save(HERE / f"docs/{name}.jpg", quality=88, optimize=True)


if __name__ == "__main__":
    main()
