"""O corpo livre: ela descreve um movimento em poucas palavras, e aqui ele vira os números de `move` (PROTOCOL.md).

`[corpo: mão direita no queixo, cabeça tomba esquerda, depois dedo aponta frente, 2s]`: vírgula separa o que se mexe ao mesmo tempo,
`depois` encadeia, `nome = ...` guarda e `[corpo: nome]` repete. Palavra que ninguém conhece é ignorada.
Medidas como em scripts/anim/act.mjs: graus em (arfagem, guinada, rolagem), centímetros no quadril, metros na mão, com x para fora do corpo.
Guinada positiva é para a esquerda dela; rolagem positiva tomba para a direita dela.
"""

from __future__ import annotations

import math
import re
import unicodedata
from dataclasses import dataclass, field, replace
from typing import Any

from .. import protocol

Vec = tuple[float, float, float]
ZERO: Vec = (0.0, 0.0, 0.0)
MAX_KEYS, MAX_S, MIN_S = 12, 12.0, 1.3
IN_S, OUT_S = 0.3, 0.5
LIMIT = {"torso": (24.0, 26.0, 20.0), "look": (24.0, 34.0, 22.0), "hips": (4.5, 5.0, 4.0), "shoulders": (16.0, 16.0)}
LOWEST = 14.0   # agachar desce mais do que um pulo sobe: os pés ficam no chão

# Dobra dos dedos em graus, da base à ponta, como em act.mjs; no polegar, o quarto número é a oposição.
SHAPES: dict[str, dict[str, Any]] = {
    "soft": {"Index": [10, 12, 6], "Middle": [16, 16, 9], "Ring": [21, 20, 11], "Little": [24, 22, 12], "Thumb": [8, 6, 4, 3], "spread": 4},
    "open": {"Index": [2, 5, 3], "Middle": [4, 6, 4], "Ring": [6, 8, 5], "Little": [7, 9, 6], "Thumb": [-4, 0, 0, -1], "spread": 6},
    "flat": {"Index": [3, 4, 2], "Middle": [3, 4, 2], "Ring": [4, 5, 3], "Little": [6, 6, 4], "Thumb": [12, 6, 4, 4], "spread": 0},
    "fist": {"Index": [68, 88, 55], "Middle": [72, 90, 58], "Ring": [74, 90, 58], "Little": [76, 88, 56], "Thumb": [34, 30, 34, 12], "spread": 0},
    "point": {"Index": [2, 4, 2], "Middle": [64, 88, 52], "Ring": [70, 90, 55], "Little": [72, 88, 54], "Thumb": [32, 28, 30, 11], "spread": 0},
    "peace": {"Index": [0, 3, 2], "Middle": [0, 3, 2], "Ring": [72, 90, 55], "Little": [74, 88, 54], "Thumb": [40, 34, 36, 14], "spread": 13},
    "chin": {"Index": [22, 34, 20], "Middle": [58, 70, 40], "Ring": [64, 74, 44], "Little": [66, 74, 44], "Thumb": [4, 6, 4, 1], "spread": 0},
    "three": {"Index": [0, 3, 2], "Middle": [0, 3, 2], "Ring": [0, 4, 3], "Little": [70, 86, 52], "Thumb": [40, 34, 36, 14], "spread": 9},
    "thumb": {"Index": [70, 90, 55], "Middle": [74, 92, 58], "Ring": [76, 92, 58], "Little": [78, 90, 56], "Thumb": [-34, -8, -10, -20], "spread": 0},
    "pinch": {"Index": [38, 48, 24], "Middle": [58, 66, 38], "Ring": [64, 70, 40], "Little": [66, 70, 40], "Thumb": [22, 18, 16, 26], "spread": 0},
    "paw": {"Index": [34, 74, 46], "Middle": [36, 76, 48], "Ring": [38, 78, 48], "Little": [40, 78, 48], "Thumb": [22, 20, 18, 8], "spread": 2},
    "cup": {"Index": [18, 26, 14], "Middle": [20, 28, 15], "Ring": [22, 29, 16], "Little": [24, 30, 17], "Thumb": [10, 10, 8, 10], "spread": 0},
    "heart": {"Index": [30, 50, 34], "Middle": [33, 52, 36], "Ring": [32, 62, 42], "Little": [40, 64, 42], "Thumb": [-92, 4, 4, 74], "spread": 0},
}


@dataclass(frozen=True)
class Hand:
    """Onde a mão fica, com que forma, e o que o resto do corpo faz para apoiá-la (números da mão direita)."""
    frame: str
    wrist: Vec
    points: Vec
    palm: Vec
    pole: Vec
    shape: str = "soft"
    torso: Vec = ZERO
    look: Vec = ZERO
    hips: Vec = ZERO
    touches: bool = False   # encosta no corpo: chega por fora e assenta


def _h(frame: str, wrist: Vec, points: Vec, palm: Vec, pole: Vec, shape: str = "soft", torso: Vec = ZERO, look: Vec = ZERO, hips: Vec = ZERO, touches: bool = False) -> Hand:
    return Hand(frame, wrist, points, palm, pole, shape, torso, look, hips, touches)


# Os alvos vêm de scripts/anim/actions.mjs, onde cada um já foi acertado no corpo dela.
PLACES: dict[str, Hand] = {
    "chin": _h("head", (0.065, -0.105, 0.135), (-0.5, 0.85, -0.15), (-0.6, -0.2, -0.75), (0.5, -1, 0.1), "chin", (3, 3, 1), (5, 4, 6), (0.8, -0.6, 0), True),
    "brow": _h("head", (0.085, 0.085, 0.137), (-0.95, 0.3, -0.12), (-0.1, 0.05, -1), (0.75, -0.9, 0.35), "flat", (6, 0, 1), (9, 0, 4), (0, -0.8, -0.5), True),
    "temple": _h("head", (0.125, -0.02, 0.085), (-0.35, 1, -0.05), (-1, 0, -0.35), (1, -0.8, 0.2), "point", (2, 3, 1), (3, 5, 5), (0.5, -0.3, 0), True),
    "eyes": _h("head", (0.046, -0.03, 0.137), (-0.22, 1, -0.12), (-0.12, 0.05, -1), (0.7, -1, 0.35), "flat", (6, 0, 1), (10, 0, 3), (0, -1, 0), True),
    "beside_eye": _h("head", (0.118, -0.05, 0.115), (-0.1, 1, 0.1), (-0.35, 0, 1), (0.9, -1, 0.1), "peace", (-1, -4, 2), (-1, 2, 9), (1.4, 0.2, 0)),
    "nose": _h("head", (0.045, -0.085, 0.165), (-0.3, 0.9, -0.3), (-0.6, 0, -0.75), (0.7, -1, 0.2), "point", (2, 0, 1), (3, 0, 4), (0, -0.3, 0), True),
    "mouth": _h("head", (0.045, -0.06, 0.145), (-0.75, 0.65, -0.05), (-0.25, -0.15, -1), (0.8, -1, 0.1), "soft", (4, -3, 0), (4, -4, 5), (-0.6, -0.4, 0), True),
    "lips": _h("head", (0.028, -0.092, 0.142), (-0.16, 1, -0.08), (-0.95, 0, 0.1), (0.75, -1, 0.1), "point", (5, 0, 0), (4, 0, 4), (0, -0.4, 0.6), True),
    "cheek": _h("head", (0.082, -0.078, 0.082), (-0.12, 1, 0.05), (-1, 0, -0.35), (0.75, -1, 0.25), "flat", (4, 2, 2), (5, 3, 9), (1.0, -0.6, 0), True),
    "ear": _h("head", (0.112, -0.05, 0.055), (-0.05, 1, 0.05), (-0.25, 0, 1), (1, -0.8, 0.1), "cup", (6, 9, 4), (0, 11, 7), (-1.4, -0.6, 0.8), True),
    "ears": _h("head", (0.118, -0.035, 0.03), (-0.02, 1, -0.2), (-1, 0, 0.05), (1, -0.7, 0.35), "flat", (8, 0, 0), (11, 0, 0), (0, -1.6, -0.5), True),
    "hair": _h("head", (0.14, -0.02, 0.055), (-0.15, 0.9, -0.45), (-1, 0, -0.1), (1, -0.6, 0.3), "chin", (1, -3, -1), (3, -6, -5), (-0.8, 0, 0), True),
    "crown": _h("head", (0.13, 0.17, 0.07), (-0.85, 0.45, -0.25), (-0.35, -0.9, -0.1), (1, -0.2, 0.25), "soft", (2, 0, 2), (4, 0, 6), (0.6, -0.3, 0), True),
    "nape": _h("head", (0.125, 0.03, -0.09), (-0.85, 0.5, -0.1), (-0.2, 0.1, 1), (1, 0.15, 0.1), "soft", (-5, 0, 0), (-2, 4, 4), (0.4, 0.2, 0.4), True),
    "neck": _h("head", (0.1, -0.12, 0.05), (-0.45, 0.75, -0.5), (-0.85, 0, -0.5), (0.9, -1, 0.2), "soft", (2, 0, 2), (4, 0, 8), (0.4, -0.3, 0), True),
    "shoulder": _h("chest", (-0.085, 0.06, 0.14), (-0.85, 0.45, -0.35), (0.1, -0.15, -1), (0.9, -0.8, 0.2), "soft", (2, 4, -1), (2, 6, -3), (0.4, -0.3, 0), True),
    "chest": _h("chest", (0.045, 0.0, 0.17), (-0.5, 0.75, 0.15), (-0.75, -0.55, -0.2), (0.9, -0.7, 0), "flat", (-3, -2, 0), (0, -2, 4), (0, 0.4, 0.5), True),
    "belly": _h("chest", (-0.01, -0.13, 0.145), (-1, 0.05, 0.1), (0, 0.1, -1), (1, -0.5, -0.1), "soft", (5, 0, 0), (6, 0, 2), (0, -0.8, -0.5), True),
    "waist": _h("hips", (0.135, 0.075, 0.01), (-0.35, -0.55, 0.75), (-0.9, -0.1, -0.3), (1, 0.1, -0.35), "soft", (-4, -3, -3), (-3, 2, 5), (1.5, 0.2, 0.6), True),
    "back": _h("hips", (0.06, 0.02, -0.15), (-0.8, -0.6, -0.05), (0, 0, -1), (1, 0.1, -0.5), "soft", (-3, 2, -1), (-1, 3, 4), (0.8, 0, 0.6), True),
    "lap": _h("hips", (0.05, 0.05, 0.19), (-0.6, -0.65, 0.35), (-0.3, 0, -1), (1, -0.1, -0.35), "soft", (3, 0, 0), (4, 0, 3), (0, -0.5, 0), True),
    "knee": _h("hips", (0.12, -0.05, 0.19), (0.0, -0.8, 0.6), (-0.1, -0.5, -0.85), (1, 0.1, -0.5), "soft", (18, 0, 0), (-8, 0, 3), (0, -2.2, -2.5), True),
    "cradle": _h("chest", (0.055, -0.06, 0.24), (-0.45, 0.35, 0.8), (-0.35, 0.9, -0.1), (0.85, -0.9, -0.3), "cup", (5, 0, 0), (9, 0, 3), (0, -0.6, -0.3)),
    "elbow": _h("chest", (-0.03, -0.125, 0.16), (-1, 0.12, 0.05), (0, 0.9, -0.45), (0.8, -0.7, -0.1), "soft", touches=True),
    "wrist": _h("chest", (0.0, 0.055, 0.285), (-0.75, -0.35, -0.2), (0.1, -0.85, -0.5), (0.95, -0.6, 0.1), "point", (4, 0, 0), (9, 0, 3), (0, -0.4, 0)),
    "watch": _h("chest", (0.03, 0.005, 0.215), (-1, 0.1, 0.05), (0.05, -0.75, -0.65), (0.95, -0.9, 0), "fist"),
    "table": _h("chest", (0.13, -0.13, 0.27), (-0.15, -0.15, 1), (-0.05, -1, -0.1), (0.85, -0.8, -0.4), "flat", (5, 0, 0), (7, -3, 2), (0, -0.4, 0)),
    "front": _h("chest", (0.2, -0.01, 0.25), (0.7, 0.4, 0.55), (-0.25, 0.8, 0.55), (0.6, -1, -0.3), "open", (4, 5, 1), (1, -3, 4), (0.3, -0.4, 0.8)),
    "stop": _h("chest", (0.155, 0.07, 0.33), (0.02, 1, 0.12), (-0.05, 0.05, 1), (0.7, -1, -0.1), "open", (-2, 6, 0), (2, -2, 2), (0, -0.2, -0.8)),
    "near": _h("chest", (0.105, 0.0, 0.19), (-0.15, 1, 0.1), (-0.35, 0.05, -1), (0.75, -1, -0.15), "soft", (3, 0, 0), (3, 0, 3), (0, -0.8, 0)),
    "side": _h("chest", (0.34, 0.03, 0.12), (0.85, 0.5, 0.3), (-0.2, 0.75, 0.65), (0.5, -1, -0.3), "open", (-2, -4, 2), (-1, -5, 4), (-0.8, 0, 0.3)),
    "up": _h("head", (0.2, 0.17, 0.07), (0.22, 1, 0.05), (-0.25, 0, 1), (1, -0.4, 0.1), "open", (-5, -2, -3), (-6, -2, 3), (1.0, 1.2, 0.4)),
    "high_side": _h("chest", (0.2, 0.2, 0.13), (0.1, 1, 0.05), (0, 0.05, 1), (0.7, -1, -0.15), "open", (-1, -3, 2), (-2, 1, 8), (0.8, 0.1, 0)),
    "down": _h("hips", (0.21, -0.02, 0.06), (0.12, -1, 0.2), (-1, 0, -0.1), (0.8, 0, -0.9), "soft"),
    "good": _h("chest", (0.17, 0.05, 0.27), (-0.62, 0.05, 0.78), (-0.78, 0, -0.62), (0.7, -1, -0.2), "thumb", (-2, 5, 0), (3, 0, 7), (0.4, 0, 0.6)),
    "paw": _h("head", (0.135, -0.03, 0.15), (-0.05, 1, 0.3), (-0.1, -0.3, 1), (0.9, -1, 0.05), "paw", (4, -4, -3), (-2, 0, -9), (1.6, -0.4, 0)),
    "tiny": _h("head", (0.115, -0.075, 0.185), (-0.45, 0.95, 0.15), (-0.7, 0.05, 0.6), (0.85, -1, 0), "pinch", (3, 3, 0), (3, 3, 7), (0.4, -0.4, 0.4)),
    "at_him": _h("chest", (0.17, 0.09, 0.36), (-0.12, 0.12, 1), (-0.45, -0.85, 0), (0.75, -1, -0.1), "point", (3, 9, 0), (1, -5, 4), (-0.5, -0.2, 0.9)),
    "point_side": _h("chest", (0.38, 0.09, 0.17), (1, 0.2, 0.35), (-0.15, -0.85, 0.5), (0.5, -1, -0.3), "point", (1, -11, 1), (-1, -14, 3), (-1.2, -0.2, 0.4)),
    "point_across": _h("chest", (0.0, 0.05, 0.31), (-0.9, 0.2, 0.45), (0.25, -0.6, -0.75), (0.8, -1, 0), "point", (3, 13, 0), (0, 12, -3), (1.2, -0.3, 0.4)),
    "point_up": _h("head", (0.155, 0.06, 0.1), (0.02, 1, 0.12), (-0.35, 0, 1), (0.9, -1, 0.1), "point", (-4, -3, 1), (-5, -2, 5), (0.4, 0.8, 0.2)),
    "point_down": _h("chest", (0.17, -0.14, 0.27), (-0.1, -0.85, 0.55), (-0.2, -0.45, -0.85), (0.9, -0.6, -0.4), "point", (8, 3, 0), (13, -2, 2), (0, -0.8, -0.4)),
    "together": _h("chest", (0.013, 0.045, 0.2), (-0.02, 1, 0.15), (-1, 0, 0), (0.95, -0.85, -0.1), "flat", (6, 0, 0), (7, 0, 3), (0, -0.9, -0.6)),
    "heart": _h("chest", (0.064, 0.04, 0.22), (0.1, 1, 0.1), (-1, -0.05, -0.12), (1, -0.75, 0), "heart", (-3, 0, 2), (-1, 0, 9), (-1, 0, 0.7)),
    "hug": _h("chest", (-0.105, -0.012, 0.145), (-0.72, 0.68, -0.25), (0.35, 0.1, -1), (1, -0.75, 0.1), "cup", (6, 0, 1), (6, 0, 5), (0, -1.2, -0.5), True),
    "crossed": _h("chest", (-0.075, -0.075, 0.175), (-0.95, 0.3, -0.12), (0.05, 0.1, -1), (1, -0.75, -0.1), "soft", (-3, -3, 0), (-3, 4, 4), (1.2, 0, 0.5), True),
}
# Com as duas mãos, estas não se espelham: uma fica por cima da outra.
UNDER = {"hug": (0.02, 0.032, -0.04), "crossed": (0.03, -0.045, -0.035), "belly": (-0.005, -0.03, -0.012), "chest": (0.0, -0.035, -0.012), "lap": (0.0, -0.012, 0.018), "back": (0.01, -0.03, -0.015)}


def plain(text: str) -> str:
    text = unicodedata.normalize("NFD", text.lower())
    return " ".join("".join(c for c in text if unicodedata.category(c) != "Mn").split())


def _table(rows: str) -> list[tuple[str, re.Pattern[str]]]:
    return [(name, re.compile(rf"\b(?:{words})\b")) for name, words in (row.strip().split(": ", 1) for row in rows.strip().splitlines())]


def _find(table: list[tuple[str, re.Pattern[str]]], text: str) -> str | None:
    return next((name for name, pattern in table if pattern.search(text)), None)


# A primeira linha que casa vence, então o mais específico vem antes.
WHERE = _table(r"""
nape: nuca|atras da cabeca|tras da cabeca
beside_eye: (?:ao|do|no) lado d[aoe]s? (?:olhos?|rosto|cabeca|bochecha)|perto d[oe]s? (?:olhos?|rosto)|canto do olho
up: acima da cabeca|(?:pro|para o|no|ao) (?:alto|ceu|ar)|la em cima|acima|cima|sobre a cabeca|erguid[ao]s?|levantad[ao]s?|estendid[ao]s? (?:pra|para) cima
back: atras das? costas?|n[ao]s? costas|costas|(?:pra|para) tras|atras
crown: topo da cabeca|cocuruto|alto da cabeca|(?:n[ao]|sobre a) cabeca
hair: cabelos?|franja|mechas?
chin: queixos?
temple: tempora
brow: testa
nose: nariz
lips: labios?
mouth: boca
cheek: bochechas?|(?:n[ao]|o) rosto|face
eyes: (?:n[ao]s?|os?|tampa\w*|cobre\w*|esfrega\w*) olhos?|olhos?|cara
ears: orelhas|ouvidos
ear: orelha|ouvido
neck: pescoco
shoulder: ombros?
elbow: cotovelos?
crossed: cruza\w*
hug: abraca\w*|abraco
heart: coracao com as maos|(?:formam?|fazem|fazendo|faz|em|forma de) (?:um )?(?:coracao|coracaozinho)
chest: peito|coracao
belly: barriga|estomago|umbigo
waist: cintura|quadris|quadril
lap: colo
knee: joelhos?|coxas?|pernas?
wrist: pulso|relogio
table: mesa|teclado|teclas
cradle: segurando
together: juntas?|juntam?|unidas?|entrelaca\w*|encostam?|se tocam|rezando|reza
side: (?:ao|pro|para o|no|de) lado|lados|abert[oa]s? (?:pr?os|para os|a?os) lados|afastad[ao]s?|lado|fora|lateral
front: frente|adiante|diante|(?:pra|para|n?a) camera|(?:pra|para) (?:ele|voce)|n?a tela|tela
up: sobem?|levanta\w*|ergue\w*
down: (?:pra|para) baixo|embaixo|baixo|chao|caid[ao]s?|caem|cai|descem?|desce|solt[ao]s?
""")
SHAPED = _table(r"""
peace: paz|vitoria|v|dois dedos|sinal de v
three: tres dedos
thumb: joinha|joia|legal|polega\w*
point: aponta\w*|indicador\w*|dedinhos?|dedos?|dedo em riste
pinch: pinca|beliscao|pitada|pinc\w+
paw: garras?|patas?|patinhas?|gato|gatinh\w+
cup: conchas?|cuia
fist: punhos?|fechad[ao]s?|socos?|cerrad[ao]s?|soca\w*
heart: em coracao|coracao
flat: retas?|planas?|continencia|esticad[ao]s?|espalmad[ao]s?
open: abert[ao]s?|abre\w*|abrindo|espalhad[ao]s?|leque
soft: relaxad[ao]s?|leves?|delicad[ao]s?|moles?
""")
MOVES = _table(r"""
openclose: abrem? e fecham?|abrindo e fechando|fecham? e abrem?
wave: acena\w*|tchau|abana\w*
clap: bate\w* palmas?|palmas|aplaude\w*
nod: (?:faz\w* |diz\w* |que |balanca\w* )*sim|concorda\w*|assente\w*|assentindo
shake: (?:faz\w* |diz\w* |que |balanca\w* )*nao|nega\w*
hop: pula\w*|quica\w*|salta\w*|pulinhos?|saltinhos?|saltita\w*
sway: balanca\w*|balanc\w+|danca\w*|rebola\w*|requebra\w*|ondula\w*|oscila\w*|vai e vem|mexe\w*|gangorra\w*|embala\w*|ninan\w*|de um lado (?:pro|para o|ao) outro|lado a lado
tap: bate\w*|batuca\w*|tamborila\w*|martela\w*|palmadinhas?|tapinhas?|toca\w*|soca\w*|digita\w*
poke: cutuca\w*|espeta\w*|aperta\w*|chama\w*
circle: desenha\w*|gira\w*|roda\w*|rodop\w+|circul\w+|rola\w*|enrola\w*|mexendo
rub: esfrega\w*|coca\w*|acaricia\w*|alisa\w*|afaga\w*|massage\w*|cafune|passa\w*|penteia\w*|limpa\w*
tremble: treme\w*|tremendo|trem\w+|vibra\w*|sacode\w*|sacud\w+|chacoalha\w*|agita\w*
""")
FACES = _table(r"""
happy: feliz|sorri\w*|sorris\w+|alegre|contente|happy
angry: infla\w*|brav[ao]|irritad[ao]|bico|zangad[ao]|emburrad[ao]|angry
sad: triste|tristinha|sad|chorosa
relaxed: calm[ao]|tranquil[ao]|relaxed|sonolenta|serena
surprised: surpres[ao]|assustad[ao]|espantad[ao]|chocad[ao]|arregalad[ao]s?|surprised
smug: convencid[ao]|metid[ao]|safad[ao]|orgulhos[ao]|debochad[ao]|smug
teasing: provocad?\w*|sapeca|travess[ao]|malandr[ao]|marota?|teasing
embarrassed: sem graca|envergonhad[ao]|vergonha|timid[ao]|corad[ao]|embarrassed
bored: entediad[ao]|tedio|bored
excited: animad[ao]|empolgad[ao]|excited
confused: confus[ao]|duvida|desconfiad[ao]|confused
serious: seri[ao]|concentrad[ao]|serious
""")
# Luzes: as que saltam ao lado da cabeça e as que ela segura.
SIGNS = _table(r"""
heart: coracao|coracoes|coracaozinho\w*
star: estrel\w+
sparkle: brilh\w+
music: notas?|musica
bulb: lampada|ideia
drop: gota|suor
bang: exclamacao
ask: interrogacao|duvida
vein: raiva
snooze: zzz|sono|soneca
dots: reticencias|pontinhos
burst: confetes?|explosao
""")
HELD = _table(r"""
cup: xicara|cha|cafe|caneca|copo
gift: presente
lens: lupa
phone: celular|telefone
card: cartao
note: papel|bilhete|bloquinho
ice_flower: flor
ice_crystal: cristal
ice_sword: espada
ice_scythe: foice
""")
LIGHTS = _table(r"""
snow: neve|nevando
swirl: flocos?|gelo|brisa
""")

HAND_WORDS = "maos?|maozinhas?|bracos?|dedos?|dedinhos?|punhos?|palmas?|indicador(?:es)?|polegar(?:es)?|patas?|patinhas?|garras?|antebracos?"
HANDS = re.compile(rf"\b(?:{HAND_WORDS})\b")
MANY = re.compile(r"\b(?:maos|maozinhas|bracos|dedos|punhos|palmas|indicadores|polegares|patas|patinhas|garras|duas|ambas|ambos)\b")
SIDED = re.compile(r"\b(?:(?:mao|maozinha|braco|dedo|dedinho|punho|palma|indicador|polegar|pata|patinha|garra|antebraco|cotovelo)(?: (?:indicador|aberta|fechada|em \w+))? (direit|esquerd)[ao]|(?:com |n?a )(direit|esquerd)a\b(?! d))")
SUBJECT = [(name, re.compile(rf"\b(?:{words})\b")) for name, words in (
    ("hand", HAND_WORDS), ("eyes", "olhos?|olhares|olhar|olha|olhando|palpebras?|pisca|piscada|piscadinha|piscadela|piscando"), ("shoulders", "ombros?|ombrinhos?"),
    ("hips", "quadril|quadris|joelhos?|pernas?|pes|pe|ponta|cintura|bumbum"), ("head", "cabeca|cabecinha|rosto|queixo|nariz|pescoco|testa|orelhas?"),
    ("torso", "tronco|corpo|corpinho|peito|costas|barriga|postura"), ("face", "cara|carinha|expressao|boca|sorriso|bico|bochechas? infla\\w*|infla\\w*"))]
# Verbo solto, sem dizer quem: o corpo que costuma fazer isso.
IMPLIED = [("hand", re.compile(r"\b(?:acena\w*|tchau|aponta\w*|aplaude\w*|joinha|paz|punho|segura\w*|abraca\w*|reza\w*|cutuca\w*|coca\w*|soca\w*|digita\w*|pinca)\b")),
           ("head", re.compile(r"\b(?:sim|nao|concorda\w*|nega\w*|assente\w*|tomba\w*)\b")),
           ("torso", re.compile(r"\b(?:pula\w*|danca\w*|gira\w*|rodop\w+|inclina\w*|curva\w*|balanca\w*|quica\w*|treme\w*|espreguica\w*|respira\w*|suspira\w*|encolhe\w*|debruca\w*|agacha\w*|abaixa\w*|chega\w*|rebola\w*|saltit\w+|reverencia)\b"))]
LITTLE, MUCH = re.compile(r"\b(?:pouco|pouquinho|leve|levinho|levemente|de leve|sutil|tiquinho|suave|suavemente|mal)\b"), re.compile(r"\b(?:muito|bem|bastante|forte|todo|toda|tudo|grande|maximo|exagerad\w+)\b")
SLOW, FAST = re.compile(r"\b(?:devagar|devagarinho|lent[ao]s?|lentamente|calmamente|preguicos\w+)\b"), re.compile(r"\b(?:rapid[ao]s?|rapidinho|ligeir[ao]|depressa|acelerad\w+|frenetic\w+)\b")
SECONDS, TIMES = re.compile(r"\b(\d+(?:[.,]\d+)?) ?(?:s|seg|segundos?)\b"), re.compile(r"\b(?:(\d+) ?x|x ?(\d+)|(\d+|uma|duas|tres|quatro|cinco|seis) vez(?:es)?)\b")
NUMBER = {"uma": 1, "duas": 2, "tres": 3, "quatro": 4, "cinco": 5, "seis": 6}
PEEK = re.compile(r"\b(?:espia\w*|olha\w*) (?:por )?(?:de)?baixo da mao\b")   # a mão faz sombra nos olhos
LEFT, RIGHT = re.compile(r"\besquerd[ao]\b"), re.compile(r"\bdireit[ao]\b")
UP, DOWN = re.compile(r"\b(?:cima|alto|ceu|teto|ergue\w*|erguid[ao]s?|levanta\w*|sobe\w*|empina\w*|acima)\b"), re.compile(r"\b(?:baixo|baixa\w*|abaixa\w*|chao|desce\w*|cai\w*|caem|caid[ao]s?|murch\w+|despenca\w*)\b")
BACK, AHEAD = re.compile(r"\b(?:tras|recua\w*|afasta\w*)\b"), re.compile(r"\b(?:frente|adiante|chega\w*|avanca\w*|perto|debruca\w*)\b")
TILT, TURN = re.compile(r"\b(?:tomba\w*|inclina\w*|deita\w*|encosta\w*|cai|pende\w*|apoia\w*|de lado|torta?)\b"), re.compile(r"\b(?:vira\w*|gira\w*|olha\w*|torce\w*|rosto)\b")
CLOSED, WINK, HALF = re.compile(r"\bfech\w+\b"), re.compile(r"\bpisc\w+\b"), re.compile(r"\b(?:semicerrad\w+|entreabert\w+|meio fechad\w+|sonolent\w+|caid\w+|aperta\w*)\b")
PALM = re.compile(r"\bpalmas? (?:virad[ao]s? )?(?:(?:pra|para|a|de|pro) )?(cima|baixo|frente|dentro|si|mim|tras|fora|ele|voce)\b")
PALMS: dict[str, tuple[Vec, Vec]] = {"cima": ((0.15, 0.3, 0.95), (-0.15, 1, -0.2)), "baixo": ((-0.05, 0.1, 1), (-0.05, -1, 0.1)), "frente": ((0.02, 1, 0.1), (0, 0.05, 1)), "dentro": ((-0.05, 0.5, 0.85), (-1, 0, 0)), "si": ((-0.35, 0.95, 0), (-0.15, 0, -1))}
RELEASE = re.compile(r"\b(?:volta\w*|solta\w*|descansa\w*|recolhe\w*|relaxa\w*)\b")
REACH = re.compile(r"\b(?:estica\w*|estend\w+|alonga\w*|longe|espreguica\w*)\b")
OFFER = re.compile(r"\b(?:para|pare|empurra\w*|stop|barra\w*)\b$|\bpare\b|\bempurra\w*")
TARGET = re.compile(r'"([0-9a-f]+)"')
AIMED = re.compile(r"\baponta\w* (?:(?:pra|para|pro|o|a|no|na) )*(cursor|mouse|janela)\b")

# Meio ciclo de cada ação, em segundos, e quantos meios ciclos ela dá quando ninguém diz.
BEAT = {"wave": (0.22, 6), "clap": (0.16, 7), "nod": (0.24, 4), "shake": (0.21, 5), "hop": (0.2, 6), "sway": (0.46, 5), "tap": (0.17, 6), "poke": (0.17, 4), "circle": (0.2, 8), "rub": (0.22, 5), "tremble": (0.075, 7), "openclose": (0.26, 4)}


def _add(a: Vec, b: Vec, k: float = 1.0) -> Vec:
    return (a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k)


def _unit(v: Vec) -> Vec:
    n = math.sqrt(sum(x * x for x in v)) or 1.0
    return (v[0] / n, v[1] / n, v[2] / n)


def _mirror(v: Vec, side: str, name: str) -> Vec:
    """Um apoio do corpo, escrito para a mão direita, do lado que for."""
    return v if side == "right" else (-v[0], v[1], v[2]) if name == "hips" else (v[0], -v[1], -v[2])


@dataclass
class Beat:
    what: str       # wave, tap, sway…
    who: str        # left, right, hands, look, torso, shoulders
    k: float = 1.0


@dataclass
class Step:
    """O que acontece ao mesmo tempo."""
    hands: dict[str, Hand | None] = field(default_factory=dict)
    turns: dict[str, Vec] = field(default_factory=dict)   # torso, look, hips
    shoulders: tuple[float, float] | None = None
    beats: list[Beat] = field(default_factory=list)
    times: int | None = None
    seconds: float | None = None
    pace: float = 1.0
    eyes: tuple[float, float] | None = None
    wink: bool = False
    signs: list[tuple[str, str]] = field(default_factory=list)
    aim: tuple[str, dict] | None = None
    both: bool = False

    @property
    def moves(self) -> bool:
        return bool(self.hands or self.turns or self.shoulders or self.beats or self.eyes or self.wink or self.aim or self.signs)


@dataclass
class Reading:
    steps: list[Step] = field(default_factory=list)
    face: str | None = None
    unknown: list[str] = field(default_factory=list)   # trechos em que nada foi entendido


def read(description: str) -> Reading:
    """As palavras viram passos. Não reclama: o que não entende fica em `unknown`."""
    out, last_side, subject = Reading(), "right", None
    held: dict[str, Hand] = {}
    parts = [p for p in re.split(r"\bdepois\b|\be entao\b|\bentao\b|\bem seguida\b|;|->|→|>|\|", _split_safe(description)) if p.strip(" ,.")]
    for part in parts:
        step = Step()
        for raw in re.split(r",|\.(?!\d)|\benquanto\b|(?<!abre)(?<!fecha)(?<!vai) e (?=(?:as? |os? )?(?:maos?|bracos?|cabeca|tronco|ombros?|quadril|olhos?|corpo|dedos?|punhos?|rosto|queixo|depois|pisca|gira|acena|balanca|bate|inclina|tomba|vira|treme|pula|aponta|esfrega|cruza|levanta|abaixa|sorri|espia|olha|agacha)\b)", part):
            clause = PEEK.sub("mao na testa", raw.strip(" .!"))
            if not clause:
                continue
            before = repr((step, out.face))
            subject, last_side = _clause(clause, step, out, subject, last_side, held)
            if repr((step, out.face)) == before:
                out.unknown.append(clause)
        if step.moves or step.seconds:
            if out.steps and not step.moves:
                out.steps[-1].seconds = step.seconds
            elif step.moves:
                out.steps.append(step)
    return out


def _split_safe(text: str) -> str:
    """Sem acento. O que está entre aspas é o que se lê na tela: vai como ela escreveu, codificado para nenhuma palavra dali virar ordem."""
    pieces = re.split(r"([\"“”«»][^\"“”«»]{1,60}[\"“”«»])", text)
    return "".join(f'"{p[1:-1].encode().hex()}"' if i % 2 else re.sub(r"(?<=\d),(?=\d)", ".", f" {plain(p)} ") for i, p in enumerate(pieces)).strip()


def _amount(c: str) -> float:
    return 0.55 if LITTLE.search(c) else 1.45 if MUCH.search(c) else 1.0


def _clause(c: str, step: Step, out: Reading, subject: str | None, last_side: str, held: dict[str, Hand]) -> tuple[str | None, str]:
    k = _amount(c)
    if m := SECONDS.search(c):
        step.seconds = min(MAX_S, float(m[1].replace(",", ".")))
        c = c.replace(m[0], " ")
    if m := TIMES.search(c):
        n = m[1] or m[2] or m[3]
        step.times = max(1, min(6, NUMBER.get(n) or int(n)))
        c = c.replace(m[0], " ")
    if SLOW.search(c):
        step.pace = 1.6
    elif FAST.search(c):
        step.pace = 0.7
    if m := re.search(r"\b(?:com|solta\w*|segura\w*|segurando|fazendo|cria\w*|joga\w*|mostra\w*|oferece\w*|surge\w*|aparece\w*) (?:um |uma |uns |umas |o |a |os |as )?(?:luz de )?(\w+)", c):
        thing = m[1]
        found = next(((kind, name) for kind, table in (("held", HELD), ("sign", SIGNS), ("light", LIGHTS)) if (name := _find(table, thing))), None)
        if found and not (found[1] == "heart" and re.search(r"\bmaos\b|\bdedos\b", c)):
            step.signs.append(found)
            if found[0] == "held" and not HANDS.search(c):
                c = f"mao direita na frente {c}"
            elif found[0] == "held" and not _find(WHERE, c):
                c = f"{c} segurando"
            c = c.replace(thing, " ")
    elif not HANDS.search(c) and (name := _find(LIGHTS, c)):
        step.signs.append(("light", name))
    who = min(((m.start(), name) for name, pattern in SUBJECT if (m := pattern.search(c))), default=(0, None))[1]
    if who in (None, "face") and (mood := _find(FACES, c)):
        out.face = mood
        return subject, last_side
    if who == "eyes" and (mood := _find(FACES, c)) and not CLOSED.search(c):
        out.face = mood
    implied = next((name for name, pattern in IMPLIED if pattern.search(c)), None)
    if who is None:
        who = implied or ("hand" if _find(SHAPED, c) and subject in (None, "hand") else subject)
    if who is None and _find(WHERE, c):
        who = "hand"
    if who == "hand":
        return who, _hands(c, k, step, last_side, held)
    if who == "eyes":
        _eyes(c, k, step)
    elif who == "head":
        # "cabeça cai na mão": é a mão que segura a cabeça.
        if m := re.search(r"\bn?[ao]s? (?:mao|maos|punho|palma)\b(?: (direit|esquerd)a)?", c):
            side = {"direit": "right", "esquerd": "left"}.get(m[1] or "", last_side)
            step.hands[side] = held[side] = PLACES["cheek"] if "maos" not in m[0] else PLACES["chin"]
            c = c.replace(m[0], "direita" if side == "right" else "esquerda")
            last_side = side
        _head(c, k, step, last_side)
    elif who == "torso":
        _torso(c, k, step)
    elif who == "hips":
        _hips(c, k, step)
    elif who == "shoulders":
        _shoulders(c, k, step)
    return who, last_side


def _side_of(c: str) -> int:
    """1 para a esquerda dela, -1 para a direita, 0 sem lado."""
    left, right = LEFT.search(c), RIGHT.search(c)
    return 0 if bool(left) == bool(right) else 1 if left else -1


def _hands(c: str, k: float, step: Step, last_side: str, held: dict[str, Hand]) -> str:
    sides: list[str]
    named = [m for m in SIDED.finditer(c)]
    towards = 0   # "aponta à esquerda" diz a mão e também para onde
    if re.search(r"\baponta\w*", c) and (ways := [m for m in named if m[2]]):
        towards = 1 if ways[-1][2] == "esquerd" else -1
        for m in ways:
            c = c.replace(m[0], "")
        named = [m for m in named if m[1]] or ways
    if named:
        sides = list(dict.fromkeys("right" if (m[1] or m[2]) == "direit" else "left" for m in named))
        for m in named:
            c = c.replace(m[0], re.sub(r" ?(?:direit|esquerd)[ao]\b", "", m[0]))
    elif re.search(r"\boutr[ao]\b", c):
        sides = ["left" if last_side == "right" else "right"]
    elif MANY.search(re.sub(r"\b(?:dois|tres) dedos\b|\bbate\w* palmas\b|\bpalmas? (?:pra|para|virad)", " ", c)) or re.search(r"\bpalmas\b|\baplaude\w*|\babraca\w*|\breza\w*|\bcruza\w*", c):
        sides = ["left", "right"]
    else:
        sides = [last_side]
    palm = PALM.search(c)
    if palm:
        c = c.replace(palm[0], "mao")
    text = {}
    if (m := TARGET.search(c)) and re.search(r"\baponta\w*|\bmostra\w*|\bdedo\b", c):
        text = {"text": bytes.fromhex(m[1]).decode().strip()}
        c = c.replace(m[0], " frente ")
    elif m := AIMED.search(c):
        text = {"window": True} if m[1] == "janela" else {"cursor": True}
    move = _find(MOVES, c)
    shape = _find(SHAPED, re.sub(r"\bbate\w* palmas\b|\bpalmas\b", " ", c))
    where = "table" if "digita" in c else _find(WHERE, re.sub(r"\b(?:de um lado (?:pro|para o|ao) outro|lado a lado)\b", " ", c))
    if where in ("chest", "chin", "front") and len(sides) == 2 and re.search(r"\bjunt[ao]s\b", c):
        where = "together"
    if move == "wave" and where in ("ear", "cheek", "temple", "hair", "brow", "neck"):
        where = None
    if where == "eyes" and shape == "peace":
        where = "beside_eye"
    if where == "chest" and shape == "heart" and not re.search(r"\bem coracao|forma", c):
        shape = None
    if shape == "heart" and len(sides) == 1:
        shape = "pinch" if where != "heart" else "heart"
    lateral = _side_of(c) or towards
    if where is None and lateral and move not in ("sway", "wave"):
        where = "side"
    step.both = len(sides) == 2
    for side in sides:
        outward = lateral * (1 if side == "left" else -1)   # 1: para fora, do lado da própria mão
        base = _target(where, shape, move, c, side, outward, held.get(side), len(sides) == 2)
        if RELEASE.search(c) and where in (None, "down") and not move:
            step.hands[side] = None
            held.pop(side, None)
            continue
        if palm and (turn := PALMS.get({"mim": "si", "tras": "si", "fora": "frente", "ele": "frente", "voce": "frente"}.get(palm[1], palm[1]))):
            base = replace(base, points=turn[0], palm=turn[1], shape=shape or ("open" if base.shape in ("soft", "chin") else base.shape))
        if shape and shape != "soft" and not (shape == "open" and base.shape == "flat" and base.touches):
            base = replace(base, shape=shape)
        if REACH.search(c) and not base.touches:
            x, y, z = base.wrist
            base = replace(base, wrist=(x * 1.2 + 0.02, y * 1.15 + (0.05 if where == "up" else 0), z * 1.15))
        elif k != 1 and not base.touches and where in ("up", "side", "front"):
            base = replace(base, wrist=tuple(v * (0.82 if k < 1 else 1.12) for v in base.wrist))
        step.hands[side] = held[side] = base
    if step.both and where in UNDER and (left := step.hands.get("left")):
        step.hands["left"] = replace(left, wrist=_add(left.wrist, UNDER[where]))
    if text:
        step.aim = (sides[0], text)
    if move:
        step.beats.append(Beat(move, "hands" if len(sides) == 2 else sides[0], k))
    if where == "wrist" and len(sides) == 1:
        # O outro braço traz o pulso para a frente, como quem olha a hora.
        other = "left" if sides[0] == "right" else "right"
        step.hands[other] = held[other] = PLACES["watch"]
    return sides[0] if len(sides) == 1 else "right"


def _target(where: str | None, shape: str | None, move: str | None, c: str, side: str, outward: int, now: Hand | None, both: bool) -> Hand:
    pointing = shape == "point" and re.search(r"\baponta\w*|\bem riste\b", c)
    if pointing and where in (None, "front", "side", "up", "down", "table", "back"):
        if where == "up":
            return PLACES["point_up"]
        if where == "down":
            return PLACES["point_down"]
        return PLACES["point_side" if outward > 0 else "point_across" if outward < 0 else "point_side" if where == "side" else "at_him"]
    if where == "mouth" and shape == "point":
        return PLACES["lips"]
    if where == "ear" and both:
        return PLACES["ears"]
    if where == "chin" and shape == "point":
        return replace(PLACES["chin"], wrist=(0.055, -0.116, 0.145), points=(-0.35, 0.9, -0.25), palm=(-0.75, -0.1, -0.6))
    if where == "cheek" and shape in ("point", "fist", "paw"):
        # A ponta do dedo encosta onde a palma encostaria.
        at = PLACES["cheek"]
        return replace(at, wrist=(0.115, -0.085, 0.12), points=(-0.4, 0.85, -0.3)) if shape == "point" else replace(at, wrist=(0.088, -0.088, 0.105), points=(-0.35, 0.95, -0.1), palm=(-0.8, 0, -0.6))
    if where in ("eyes", "brow") and shape == "point":
        return PLACES["temple"]
    if where == "eyes" and shape in ("fist", "paw"):
        return replace(PLACES["eyes"], wrist=(0.062, -0.005, 0.13), points=(-0.42, 1, -0.2), palm=(-0.35, 0, -1))
    if where == "brow" and shape == "flat" and "continencia" in c:
        return replace(PLACES["brow"], wrist=(0.125, 0.062, 0.085), points=(-0.72, 0.6, 0.12), palm=(-0.2, -0.55, 0.75), pole=(1, -0.55, 0.05), look=(-3, 0, 0), torso=(-4, 0, 0))
    if where == "waist" and shape == "fist":
        return replace(PLACES["waist"], points=(-0.5, -0.5, 0.55))
    if where == "side" and outward < 0:
        return replace(PLACES["front"], wrist=(-0.03, 0.02, 0.28), points=(-0.5, 0.6, 0.6), torso=(2, 9, 0), look=(0, 9, -2))
    if where == "front":
        if OFFER.search(c):
            return PLACES["stop"]
        if shape == "point":
            return replace(PLACES["stop"], wrist=(0.15, 0.08, 0.27), points=(0.0, 1, 0.15), palm=(-0.15, 0, 1))
        if shape in ("fist", "thumb"):
            return PLACES["good"]
        if shape == "peace" or shape == "three":
            return replace(PLACES["stop"], wrist=(0.15, 0.1, 0.27))
        return PLACES["front"]
    if where == "up" and shape == "fist":
        return replace(PLACES["up"], points=(-0.05, 1, 0.08), palm=(-0.75, 0, 0.6))
    if where == "cradle" and not both:
        return replace(PLACES["cradle"], wrist=(0.12, 0.0, 0.23), look=(5, -3, 5))
    if where:
        return PLACES[where]
    if move == "clap":
        return replace(PLACES["together"], wrist=(0.014, 0.025, 0.19), points=(-0.12, 0.8, 0.5), torso=(0, 0, 0), look=(-1, 0, 6))
    if move == "wave" and (now is None or now.touches):
        return PLACES["high_side"]
    if move == "sway" and shape == "point" and (now is None or now.touches):
        return PLACES["point_up"]
    if shape == "heart" and both:
        return PLACES["heart"]
    if now is not None and shape != "open":
        return now
    return PLACES[{"peace": "beside_eye", "three": "beside_eye", "thumb": "good", "fist": "near", "paw": "paw", "pinch": "tiny", "point": "point_up", "flat": "stop"}.get(shape or "", "front")]


def _eyes(c: str, k: float, step: Step) -> None:
    if WINK.search(c):
        step.wink = True
    elif HALF.search(c):
        step.eyes = (0.5, 0.5)
    elif CLOSED.search(c):
        step.eyes = (1.0, 1.0)
    side, up = _side_of(c), 1 if UP.search(c) else -1 if DOWN.search(c) or "dentro" in c else 0
    if side or up or re.search(r"\b(?:lado|revira\w*)\b", c):
        side = side or (1 if "lado" in c else 0)
        old = step.turns.get("look", ZERO)
        step.turns["look"] = (old[0] - 9 * k * up - (7 if "revira" in c else 0), old[1] + 16 * k * side, old[2])
        if "revira" in c:
            step.eyes = step.eyes or (0.35, 0.35)


def _head(c: str, k: float, step: Step, last_side: str) -> None:
    pitch, yaw, roll = step.turns.get("look", ZERO)
    start = (pitch, yaw, roll)
    side = _side_of(c)
    if (move := _find(MOVES, c)) and not (move == "circle" and side):
        step.beats.append(Beat({"wave": "nod", "tap": "nod", "hop": "nod", "rub": "sway", "poke": "nod"}.get(move, move), "look", k))
    if TILT.search(c) and not (AHEAD.search(c) or BACK.search(c)):
        toward = side or (1 if last_side == "left" and step.hands else -1)
        roll -= 13 * k * toward
        yaw += 3 * k * toward
    elif side:
        yaw += (22 if TURN.search(c) or not move else 10) * k * side
        roll += 3 * side
    elif TURN.search(c) and "lado" in c:
        yaw -= 20 * k
    if UP.search(c):
        pitch -= 13 * k
    elif DOWN.search(c) and not (TILT.search(c) and side):
        pitch += 14 * k
    elif BACK.search(c):
        pitch -= 15 * k
    elif AHEAD.search(c):
        pitch += 5 * k
        step.turns["torso"] = _add(step.turns.get("torso", ZERO), (9 * k, 0, 0))
    if (pitch, yaw, roll) != start:
        step.turns["look"] = (pitch, yaw, roll)


def _torso(c: str, k: float, step: Step) -> None:
    torso, look, hips = (step.turns.get(name, ZERO) for name in ("torso", "look", "hips"))
    start, side, move = (torso, look, hips), _side_of(c), _find(MOVES, c)
    if move and not (move == "circle" and side):
        step.beats.append(Beat({"wave": "sway", "tap": "hop", "nod": "nod", "shake": "shake", "rub": "sway", "poke": "hop", "openclose": "sway"}.get(move, move), "torso", k))
    if "danca" in c and not step.hands:
        # Dançar com os braços parados parece defeito.
        step.hands.update({s: PLACES["near"] for s in ("left", "right")})
        step.hands = {s: replace(h, shape="fist") for s, h in step.hands.items()}
        step.both = True
        step.beats.append(Beat("sway", "hands", k))
    if side and TURN.search(c) and not TILT.search(c):
        torso, look = _add(torso, (0, 17 * k * side, 0)), _add(look, (0, -5 * k * side, 0))
    elif side and not move:
        # O quadril vai para o outro lado: é ele que segura o peso.
        torso, look, hips = _add(torso, (0, 0, -10 * k * side)), _add(look, (0, 0, 4 * k * side)), _add(hips, (-1.8 * k * side, 0, 0))
    if re.search(r"\b(?:estufa\w*|empina\w*|ergue\w*|estica\w*|espreguica\w*|endireita\w*|abre\w*|ereta?|cresce\w*)\b", c) or (UP.search(c) and not move):
        torso, hips, look = _add(torso, (-8 * k, 0, 0)), _add(hips, (0, 0.8, 0.8 * k)), _add(look, (-3 * k, 0, 0))
    elif "agacha" in c:
        # Os pés ficam no chão: os joelhos dobram de verdade, e ela continua olhando para ele.
        torso, hips, look = _add(torso, (16 * k, 0, 0)), _add(hips, (0, -13 * k, -3)), _add(look, (-8 * k, 0, 0))
    elif re.search(r"\b(?:encolhe\w*|murch\w*|desaba\w*|fecha\w*|curvad\w+|derret\w*)\b", c) or (DOWN.search(c) and not side):
        torso, hips, look = _add(torso, (12 * k, 0, 0)), _add(hips, (0, -1.8 * k, -0.6)), _add(look, (7 * k, 0, 0))
    elif BACK.search(c):
        torso, hips, look = _add(torso, (-9 * k, 0, 0)), _add(hips, (0, -0.4, -1.8 * k)), _add(look, (3 * k, 0, 0))
    elif AHEAD.search(c) or (not side and re.search(r"\b(?:inclina\w*|curva\w*|reverencia)\b", c)):
        bow = "reverencia" in c or "curva" in c
        # Inclina sem deixar de olhar para ele; na reverência, o olhar desce junto.
        torso, hips, look = _add(torso, ((20 if bow else 12) * k, 0, 0)), _add(hips, (0, -0.6, -2.2 * k)), _add(look, ((8 if bow else -7) * k, 0, 0))
    elif re.search(r"\b(?:suspira\w*|respira\w*)\b", c):
        torso, look = _add(torso, (-5 * k, 0, 0)), _add(look, (-4, 0, 0))
        step.shoulders = (7.0, 7.0)
    if (torso, look, hips) != start:
        step.turns.update(torso=torso, look=look, hips=hips)


def _hips(c: str, k: float, step: Step) -> None:
    hips, torso = step.turns.get("hips", ZERO), step.turns.get("torso", ZERO)
    start, side, move = (hips, torso), _side_of(c), _find(MOVES, c)
    if move and not (move == "circle" and side):
        step.beats.append(Beat({"wave": "sway", "tap": "hop", "shake": "sway", "rub": "sway", "poke": "hop"}.get(move, move), "torso", k * 1.15))
    elif side or re.search(r"\blado\b", c):
        side = side or 1
        hips, torso = _add(hips, (3 * k * side, -0.3, 0)), _add(torso, (0, 0, 5 * k * side))
    elif "agacha" in c:
        hips, torso = _add(hips, (0, -13 * k, -3)), _add(torso, (12 * k, 0, 0))
    elif re.search(r"\b(?:dobra\w*|flexiona\w*)\b", c) or DOWN.search(c):
        hips, torso = _add(hips, (0, -3.6 * k, -0.6)), _add(torso, (5 * k, 0, 0))
    elif UP.search(c) or "ponta" in c:
        hips, torso = _add(hips, (0, 2.2 * k, 0.6)), _add(torso, (-3 * k, 0, 0))
    if (hips, torso) != start:
        step.turns.update(hips=hips, torso=torso)


def _shoulders(c: str, k: float, step: Step) -> None:
    move, side = _find(MOVES, c), _side_of(c)
    if move:
        step.beats.append(Beat("tremble" if move == "tremble" else "sway", "shoulders", k))
        return
    up = (-6.0 if DOWN.search(c) or re.search(r"\brelaxa\w*", c) else 13.0) * k
    step.shoulders = (up if side >= 0 else 2.0, up * 0.92 if side <= 0 else 2.0)


# --- dos passos aos números ------------------------------------------------
Pose = dict[str, Any]   # torso, look, hips: Vec; shoulders: (esquerdo, direito); left, right: Hand | None


def _pose(step: Step, before: Pose) -> Pose:
    """A pose de um passo: o que ela pediu, mais o corpo apoiando as mãos."""
    pose: Pose = {"left": before["left"], "right": before["right"], "shoulders": step.shoulders or (before["shoulders"][0] * 0.3, before["shoulders"][1] * 0.3)}
    if before.get("pair") and step.hands and not step.both:
        pose.update(left=None, right=None)   # as duas estavam juntas numa coisa só: a que não foi chamada volta
    pose["pair"] = step.both if step.hands else before.get("pair", False)
    pose.update(step.hands)
    arms = [(side, pose[side]) for side in ("right", "left") if pose[side]]
    for name in ("torso", "look", "hips"):
        support = ZERO
        for n, (side, hand) in enumerate(arms):
            support = _add(support, _mirror(getattr(hand, name), side, name), 1.0 if len(arms) == 1 else 0.62 if n == 0 else 0.36)
        asked = step.turns.get(name)
        kept = before["asked"].get(name, ZERO)
        pose[name] = _add(asked, support, 0.35) if asked else _add(support, kept, 0.4)
    pose["asked"] = {**{n: tuple(v * 0.5 for v in x) for n, x in before["asked"].items()}, **step.turns}
    return pose


def _away(hand: Hand) -> Vec:
    return _unit((-hand.palm[0], -hand.palm[1], -hand.palm[2]))


def _swing(pose: Pose, beats: list[Beat], i: int, fade: float) -> Pose:
    """A pose no meio-ciclo `i` das ações: para um lado, para o outro, morrendo aos poucos."""
    s, out = (1 if i % 2 else -1), dict(pose)
    for beat in beats:
        k = beat.k * fade
        if beat.who in ("left", "right", "hands"):
            for side in ("left", "right") if beat.who == "hands" else (beat.who,):
                if hand := out[side]:
                    out[side] = _hand_beat(hand, beat.what, s, i, k, side, beat.who == "hands")
            lead = -1 if beat.who == "left" else 1
            if beat.what == "clap":
                out["look"], out["hips"] = _add(out["look"], (0, 0, 2.5 * (1 if i % 4 < 2 else -1))), _add(out["hips"], (0.7 * (1 if i % 4 < 2 else -1), 0, 0))
            elif beat.what in ("wave", "sway", "circle"):
                out["look"], out["torso"] = _add(out["look"], (0, 0, 1.8 * s * lead * k)), _add(out["torso"], (0, 0, -1.2 * s * lead * k))
            elif beat.what in ("tap", "poke", "rub"):
                out["look"], out["torso"] = _add(out["look"], (1.3 * s * k, 0, 0)), _add(out["torso"], (0.8 * s * k, 0, 0))
        elif beat.who == "look":
            out["look"] = _add(out["look"], {"nod": (8.5 * s * k, 0, 0), "shake": (0, 13 * s * k, 1.5 * s * k), "tremble": (0.6 * s, 1.6 * s * k, 0),
                                             "circle": (7 * k * math.cos(i * math.pi / 2), 6 * k * math.sin(i * math.pi / 2), -9 * k * math.sin(i * math.pi / 2))}.get(beat.what, (0, 2 * s * k, 9 * s * k)))
            if beat.what == "nod":
                out["torso"] = _add(out["torso"], (1.6 * s * k, 0, 0))
        elif beat.who == "shoulders":
            shake = 5.5 * k if beat.what == "tremble" else 9 * k
            a, b = out["shoulders"]
            out["shoulders"] = (a + shake * (s if beat.what != "tremble" else 1) * (1 if beat.what != "tremble" else s), b + shake * (-s if beat.what != "tremble" else s))
            out["torso"] = _add(out["torso"], (0, 0, 1.5 * s * k) if beat.what != "tremble" else (0.8 * s, 0, 0))
        elif beat.what == "hop":
            out["hips"], out["torso"], out["look"] = _add(out["hips"], (0, (1.6 if s > 0 else -2.2) * k, 0)), _add(out["torso"], (-2.5 * s * k, 0, 0)), _add(out["look"], (-3 * s * k, 0, 0))
        elif beat.what == "tremble":
            out["torso"], out["hips"], out["look"] = _add(out["torso"], (0, 1.5 * s * k, 0.9 * s * k)), _add(out["hips"], (0.4 * s * k, 0, 0)), _add(out["look"], (0, -0.8 * s, 0))
        elif beat.what == "circle":
            a = i * math.pi / 2
            out["hips"], out["torso"] = _add(out["hips"], (2.4 * k * math.sin(a), -0.4, 1.4 * k * math.cos(a))), _add(out["torso"], (4 * k * math.cos(a), 3 * k * math.sin(a), 5 * k * math.sin(a)))
        elif beat.what == "nod":
            out["torso"], out["look"] = _add(out["torso"], (4 * s * k, 0, 0)), _add(out["look"], (3 * s * k, 0, 0))
        else:
            # O quadril puxa para um lado, o tronco compensa e a cabeça fica por último.
            out["hips"], out["torso"], out["look"] = _add(out["hips"], (3.8 * s * k, -0.8 if i % 2 else 0, 0)), _add(out["torso"], (0, 5 * s * k, 9 * s * k)), _add(out["look"], (0, -3 * s * k, -7 * s * k))
            a, b = out["shoulders"]
            out["shoulders"] = (a + 3 * s * k, b - 3 * s * k)
    return out


def _hand_beat(hand: Hand, what: str, s: int, i: int, k: float, side: str, both: bool) -> Hand:
    if what == "openclose":
        return replace(hand, shape=("fist" if hand.shape != "fist" else "open") if s > 0 else hand.shape)
    if what in ("wave", "sway", "shake") and not hand.touches:
        # As duas mãos vão para o mesmo lado do quarto, e a ponta dos dedos passa do pulso.
        x = s * k * (1 if not both or side == "right" else -1)
        free = hand.points[1] > 0.5
        return replace(hand, wrist=_add(hand.wrist, (0.04 * x, -0.006 * abs(s), 0)), points=_add(_unit(hand.points), (0.5 * x, 0, 0) if free else (0.2 * x, 0.15 * x, 0)))
    if what == "circle":
        a = i * math.pi / 2
        return replace(hand, wrist=_add(hand.wrist, (0.045 * k * math.sin(a), 0.045 * k * math.cos(a), 0)), points=_add(_unit(hand.points), (0.25 * k * math.sin(a), 0, 0)))
    if what == "clap":
        return replace(hand, wrist=_add(hand.wrist, (0.0, -0.012, -0.004) if side == "right" else ZERO) if s < 0 else _add(hand.wrist, (0.066 * min(1.3, k), 0.01, 0)))
    if what == "rub" or (what in ("sway", "wave", "shake") and hand.touches):
        along = _unit(hand.points)
        return replace(hand, wrist=_add(hand.wrist, along, 0.014 * s * k))
    if what == "tremble":
        return replace(hand, wrist=_add(hand.wrist, (0.007 * s * k, 0.004 * s, 0)))
    if what == "hop":
        return replace(hand, wrist=_add(hand.wrist, (0, 0.03 * s * k, 0)))
    if what == "poke" or (what == "tap" and hand.shape == "point" and not hand.touches and hand.palm[1] > -0.7):
        return replace(hand, wrist=_add(hand.wrist, _unit(hand.points), 0.02 * s * k))
    # Bater: recua pelas costas da mão e volta ao lugar, sem atravessar.
    if s < 0:
        return hand
    return replace(hand, wrist=_add(hand.wrist, _away(hand), 0.034 * k), points=_add(_unit(hand.points), _away(hand), 0.18 * k))


@dataclass
class _Key:
    at: float
    pose: Pose
    spare: int = 0   # 0 fica sempre; o maior sai primeiro quando passam de doze


def _hand_json(hand: Hand | None) -> dict[str, Any] | None:
    if hand is None:
        return None
    fingers = SHAPES[hand.shape]
    return {"frame": hand.frame, "wrist": [round(v, 3) for v in hand.wrist], "points": [round(v, 2) for v in _unit(hand.points)],
            "palm": [round(v, 2) for v in _unit(hand.palm)], "pole": [round(v, 2) for v in _unit(hand.pole)], "fingers": fingers}


def _clamped(name: str, values: tuple[float, ...]) -> list[float]:
    return [round(max(-LOWEST if name == "hips" and i == 1 else -top, min(top, v)), 1) for i, (v, top) in enumerate(zip(values, LIMIT[name]))]


def _far(hand: Hand | None) -> bool:
    """Acima ou atrás dela: o caminho é mais comprido."""
    return hand is not None and (hand.frame == "head" and (hand.wrist[1] > 0.12 or hand.wrist[2] < 0) or hand.frame == "hips" and hand.wrist[2] < 0)


def _outside(a: Hand | None, b: Hand | None) -> Hand | None:
    """No caminho entre dois lugares, a mão abre um arco por fora: em linha reta ela atravessaria a cabeça ou o corpo."""
    if not a or not b or a.wrist == b.wrist:
        return b
    middle = b if b.frame == "head" or a.frame != "head" else a
    if a.frame == b.frame:
        middle = replace(b, wrist=_add(_add(ZERO, a.wrist, 0.5), b.wrist, 0.5))
    if _far(a) or _far(b):
        # Dando a volta na cabeça ou nas costas, a palma vira de lado: o giro de trás para a frente não tem outro caminho curto.
        # Longe do ombro e com o cotovelo para baixo: a mão que passa rente ao ombro faz o braço girar de uma vez.
        if "hips" not in (a.frame, b.frame):
            return replace(middle, frame="head", wrist=(0.22, 0.02, 0.15), points=(0.1, 1, 0.1), palm=(-1, 0, 0.3), pole=(0.6, -1, -0.5), touches=False)
        return replace(middle, frame="chest", wrist=(0.3, -0.1, 0.12), points=(0.6, 0.0, 0.8), palm=(-0.8, -0.3, 0.2), pole=(0.3, -1, -0.7), touches=False)
    return replace(middle, wrist=_add(middle.wrist, (0.035, 0.0, 0.035)), points=_add(_unit(a.points), _unit(b.points)), palm=_add(_add(_unit(a.palm), _unit(b.palm)), (-0.4, 0, 0)), touches=False)


def compile_move(description: str, id: str = "m1", name: str = "") -> dict[str, Any] | None:
    """A mensagem `move`, ou None quando nada do que ela escreveu é um movimento. A mesma descrição dá sempre os mesmos números."""
    reading = read(description)
    steps = reading.steps
    if not steps:
        return None
    if len(steps) > 4:
        steps = steps[:4]
    own = [s.seconds for s in steps if s.seconds]
    total = own[0] if len(own) == 1 else None   # um tempo só vale para o movimento inteiro
    pace = next((s.pace for s in steps if s.pace != 1), 1.0) if sum(s.pace != 1 for s in steps) == 1 and steps[-1].pace != 1 else None
    rest: Pose = {"torso": ZERO, "look": ZERO, "hips": ZERO, "shoulders": (0.0, 0.0), "left": None, "right": None, "asked": {}}
    keys: list[_Key] = []
    plan: list[tuple[Step, float, float, int, float]] = []
    for n, step in enumerate(steps):
        speed = pace or step.pace
        arms = any(step.hands.values()) or step.aim
        travel = (0.68 if any(_far(h) for h in step.hands.values()) else 0.54 if arms else 0.4) * (0.8 + 0.2 * speed if speed < 1 else speed ** 0.7)
        half, count = max((BEAT[b.what] for b in step.beats), key=lambda x: x[0], default=(0.0, 0))
        if step.times and step.beats:
            count = step.times * (4 if any(b.what == "circle" for b in step.beats) else 2)
        plan.append((step, travel, half * speed, count, 0.6 if step.beats else 1.35 if arms else 0.9))
    room = max(2, (MAX_KEYS - 1 - 2 * len(steps)) // max(1, sum(bool(s.beats) for s in steps)))
    plan = [(s, t, h, min(c, room), hold) for s, t, h, c, hold in plan]
    if total or own:
        # O tempo que ela pediu estica ou encolhe a pausa, depois o vaivém; a chegada muda menos.
        needs = [t + h * c + hold for _, t, h, c, hold in plan]
        want = max(MIN_S, total) - OUT_S if total else None
        for i, (s, t, h, c, hold) in enumerate(plan):
            goal = want * needs[i] / sum(needs) if want else (s.seconds or needs[i])
            t = min(t, max(0.3, goal * 0.45))
            hold = max(0.1, goal - t - h * c)
            if h and hold > 0.6:
                h, hold = min(h * 1.35, (goal - t - 0.3) / c), 0.3
            elif h and t + h * c + hold > goal + 0.05:
                c = max(2, min(c, int((goal - t - 0.1) / h)))
            plan[i] = (s, t, h, c, max(0.1, goal - t - h * c))
    t, pose = 0.0, rest
    spans: list[tuple[float, float]] = []   # quando cada passo chega e termina
    for n, (step, travel, half, count, hold) in enumerate(plan):
        old, pose = pose, _pose(step, pose)
        changed = [side for side in ("left", "right") if pose[side] is not old[side] and pose[side]]
        if n == 0:
            # Um respiro ao contrário antes de sair: o corpo junta impulso.
            keys.append(_Key(round(min(0.17, travel * 0.34), 2), {**rest, "torso": _add(ZERO, pose["torso"], -0.22), "look": _add((2.5 if changed else 0, 0, 0), pose["look"], -0.18), "hips": (-0.25 * pose["hips"][0], -0.6, 0)}, 2))
        elif changed and any(old[s] for s in changed):
            if any(_far(h) for s in changed for h in (old[s], pose[s])) or any(old[s] and not pose[s] for s in ("left", "right")):
                travel += 0.15
            keys.append(_Key(t + travel * 0.5, {**{c: _mid(old[c], pose[c]) for c in ("torso", "look", "hips", "shoulders")}, **{s: _outside(old[s], pose[s]) if s in changed else old[s] for s in ("left", "right")}}, 1))
        t += travel
        arrived = t
        over = {**pose, "torso": _add(pose["torso"], pose["torso"], 0.16), "look": _add(pose["look"], pose["look"], 0.14)}
        for side in changed:
            hand = pose[side]
            over[side] = replace(hand, wrist=_add(hand.wrist, _away(hand), 0.012)) if hand.touches else replace(hand, wrist=_add(hand.wrist, _unit(hand.points), 0.014))
        keys.append(_Key(t, over))
        settle = 0.2 if hold + half * count > 0.35 else 0.0
        if settle and not count:
            keys.append(_Key(t + settle, pose, 1))
        for i in range(count):
            t += half
            keys.append(_Key(t, _swing(pose, step.beats, i, 1 - 0.35 * i / count)))
        t += hold
        if n < len(plan) - 1 or hold > 0.6 or count:
            # Ninguém fica parado: enquanto segura a pose, a cabeça e as mãos seguem mudando um nada.
            lead = 1 if pose["right"] else -1
            still = {**pose, "look": _add(pose["look"], (-1.5, 2.2 * lead, 1.2 * lead)), "torso": _add(pose["torso"], (0.8, -1.0 * lead, 0))}
            for side in ("left", "right"):
                if still[side]:
                    still[side] = replace(still[side], wrist=_add(still[side].wrist, (0, -0.004, 0)))
            keys.append(_Key(t, still, 0 if n < len(plan) - 1 else 1))
        spans.append((arrived, t))
    while len(keys) > MAX_KEYS:
        spare = max(k.spare for k in keys)
        keys.pop(max(i for i, k in enumerate(keys) if k.spare == spare and (spare or i < len(keys) - 1)))
    squeeze = min(1.0, (MAX_S - OUT_S) / t)   # passos com tempo próprio podem somar mais que o limite
    seconds = round(max(MIN_S, t * squeeze + OUT_S), 2)
    used = {c for c in ("torso", "look", "hips", "shoulders") if any(any(abs(v) > 0.2 for v in k.pose[c]) for k in keys)}
    out_keys, armed = [], set()
    for key in keys:
        line: dict[str, Any] = {"at": round(key.at * squeeze, 2), **{c: _clamped(c, key.pose[c]) for c in ("torso", "look", "hips", "shoulders") if c in used}}
        for side in ("left", "right"):
            hand = key.pose[side]
            if hand:
                armed.add(side)
            if side in armed:
                line[side] = _asym(hand, key.pose, side)
        out_keys.append(line)
    move = protocol.move(id, seconds, out_keys, **{"name": name, "in": IN_S, "out": OUT_S}, **({"face": reading.face} if reading.face else {}))
    if aim := next((s.aim for s in steps if s.aim), None):
        move["aim"] = {"hand": aim[0], "to": aim[1]}
    timed = [(s, a * squeeze, b * squeeze) for s, (a, b) in zip(steps, spans)]
    if wink := next(((a, b) for s, a, b in timed if s.wink), None):
        arrive, ends = wink
        side = 0 if any(s.hands.get("left") for s in steps) else 1
        shut = [float(side == 0), float(side == 1)]
        move["eyes"] = [[round(arrive, 2), 0, 0], [round(arrive + 0.12, 2), *shut], [round(arrive + 0.75, 2), *shut], [round(arrive + 0.9, 2), 0, 0]]
    elif shut_step := next(((s.eyes, a, b) for s, a, b in timed if s.eyes), None):
        lids, arrive, ends = shut_step
        move["eyes"] = [[round(arrive - 0.2, 2), 0, 0], [round(arrive, 2), *lids], [round(ends, 2), *lids], [round(ends + 0.25, 2), 0, 0]]
    props, fx = [], []
    for step, arrive, ends in timed:
        more = _lights(step.signs[:3], arrive, ends, "left" if step.hands.get("left") and not step.hands.get("right") else "right")
        props, fx = [*props, *more[0]][:4], [*fx, *more[1]][:2]
    move["props"], move["fx"] = props, fx
    return move


def _mid(a: tuple[float, ...], b: tuple[float, ...]) -> tuple[float, ...]:
    return tuple((x + y) / 2 for x, y in zip(a, b))


def _asym(hand: Hand | None, pose: Pose, side: str) -> dict[str, Any] | None:
    """As duas mãos nunca são o espelho exato uma da outra."""
    other = pose["left"]
    if hand and side == "right" and other and other.frame == hand.frame and all(abs(a - b) < 0.02 for a, b in zip(other.wrist, hand.wrist)) and abs(hand.wrist[0]) > 0.03:
        hand = replace(hand, wrist=_add(hand.wrist, (-0.005, 0.009, 0.004)))
    return _hand_json(hand)


def _lights(signs: list[tuple[str, str]], start: float, end: float, side: str) -> tuple[list[dict], list[dict]]:
    props, fx, s = [], [], 1 if side == "left" else -1
    for n, (kind, name) in enumerate(signs):
        at = round(start + n * 0.18, 2)
        if kind == "sign":
            x, y, z = (0.17, 0.2, 0.06) if (n + (side == "left")) % 2 == 0 else (-0.17, 0.17, 0.06)
            stay = round(max(at + 0.7, min(end, at + 1.6)), 2)
            props.append({"shape": name, "bone": "head", "turn": "camera", "over": True, "keys": [[at, round(x * 0.8, 3), y - 0.03, z, 0.2, 0], [round(at + 0.16, 2), x, y, z, 1.25, 1], [round(at + 0.32, 2), x, y, z, 1, 1], [stay, x, y + 0.02, z, 1, 1], [round(stay + 0.35, 2), x, y + 0.06, z, 0.8, 0]]})
        elif kind == "held":
            x, y, z = s * 0.075, -0.075 if name.startswith("ice_") else -0.05, 0.012
            props.append({"shape": name, "bone": f"{side}Hand", "turn": "camera", "keys": [[round(at * 0.7, 2), x, y, z, 0.4, 0], [round(at + 0.1, 2), x, y, z, 1, 1], [round(end, 2), x, y, z, 1, 1], [round(end + 0.3, 2), x, y, z, 0.6, 0]]})
        else:
            fx.append({"kind": name, "bone": "chest", "at": [0, 0.1, 0.1], "from": round(at * 0.5, 2), "until": round(end + 0.4, 2), "count": 90 if name == "snow" else 40, "size": 0.6 if name == "snow" else 0.4})
    return props, fx
