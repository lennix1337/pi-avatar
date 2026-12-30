# Junta as capturas de uma pasta na imagem do README: `python folha.py pasta`. Precisa do Pillow.
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).parent.parent
INK, PANE, BLOOD = (12, 12, 12), (30, 26, 25), (220, 31, 58)
FONT = ImageFont.truetype(str(HERE / "rika/win/fonts/JetBrainsMono-Bold.ttf"), 30)
WIDTH, GAP = 2400, 12
# Nome da captura, largura do quadro, palavra e quanto da esquerda dela sai.
ROWS = [
    (744, [("h", 790, "conversa", 0), ("a", 800, "sobe", 0), ("g", 0, "cartão", 0)]),
    (744, [("d", 330, "brinca", 0), ("e", 330, "guarda", 0), ("b", 560, "assiste", 0), ("c", 570, "dorme", 0), ("f", 0, "patina", 0.52)]),
]


def main():
    source = Path(sys.argv[1])
    out = Image.new("RGB", (WIDTH, sum(h for h, _ in ROWS) + GAP), INK)
    d = ImageDraw.Draw(out)
    y = 0
    for h, cells in ROWS:
        x = 0
        for name, w, label, cut in cells:
            w = w or WIDTH - x
            i = Image.open(source / f"{name}.png").convert("RGBA")
            i = i.crop(i.getchannel("A").getbbox())
            i = i.crop((int(i.width * cut), 0, i.width, i.height))
            k = min((w - 30) / i.width, (h - 74) / i.height)
            i = i.resize((int(i.width * k), int(i.height * k)), Image.LANCZOS)
            d.rounded_rectangle((x, y, x + w - 1, y + h - 1), 6, fill=PANE)
            out.paste(i, (x + (w - i.width) // 2, y + h - 54 - i.height), i)
            t = d.textlength(label, FONT)
            d.rectangle((x + 12, y + h - 46, x + 28 + t, y + h - 8), fill=BLOOD)
            d.text((x + 20, y + h - 48), label, font=FONT, fill=INK)
            x += w + GAP
        y += h + GAP
    out.save(HERE / "docs/carmim.jpg", quality=88, optimize=True)


if __name__ == "__main__":
    main()
