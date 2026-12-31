"""Etiquetas inline da persona: `[smug]` (emoção) e `[gesture:tilt]` (gesto). Saem do texto falado."""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from ..protocol import EMOTIONS, GESTURES

LAUGHS = ("risadinha", "risada")

_TAG = re.compile(r"\[\s*([A-Za-zçÇãÃ_]+)\s*(?::\s*([A-Za-z_]+)\s*)?\]")
# qualquer colchete curto que sobrar (ex.: "[risos]") também não deve ser lido em voz alta
# O corpo inventado e o que ela mostra (corpo.py). Sem os dois-pontos, ou cortado no meio, também não é lido em voz alta.
_BODY = re.compile(r"\[\s*(corpo|mostrar)\b\s*:?\s*(?:([^\[\]]*)\]|([^\[\].!?\n]*))", re.IGNORECASE)
_COMMANDS = "encaminhar|pc|abrir|decidir|confirmar|jogo|quieta|largar|lembrar|avisos|som|janela|pagina|tamanho|magia|arquivo|roupa|assistir"
_COMMAND = re.compile(rf"\[\s*({_COMMANDS})\s*(?::\s*([^\[\]]*?)\s*)?\]", re.IGNORECASE)
_STRAY = re.compile(r"\[[^\[\]\n]{1,30}\]")
# A resposta pode acabar no meio de uma etiqueta: o pedaço não é ordem nem fala.
_CUT = re.compile(rf"\[\s*(?:{_COMMANDS})\b[^\[\]]*\Z|\[[^\[\].!?\n]*\Z", re.IGNORECASE)
_ALIASES = {"laughs": "laugh", "smirk": "smug", "tease": "teasing",
            "blush": "embarrassed", "shy": "embarrassed", "sleepy": "bored", "thinking": "confused",
            "lean": "lean_in", "lookaway": "look_away"}


@dataclass
class Segment:
    """Uma frase falada, já sem etiquetas, com a emoção e os gestos que ela pediu."""
    text: str
    emotion: str | None = None
    gestures: list[str] = field(default_factory=list)
    lang: str | None = None  # `[lang:en]`: idioma da frase, quando não é português
    laugh: str | None = None  # `[risadinha]`: riso gravado que soa antes da frase
    moves: list[str] = field(default_factory=list)   # `[corpo:mão direita no queixo, cabeça tomba]`
    show: str | None = None   # `[mostrar:Publicar]`, `[mostrar:Publicar|encostar]`
    commands: list[tuple[str, str]] = field(default_factory=list)  # `[encaminhar]`, `[pc]`, `[abrir:Vendas]`, `[decidir:2:feito]`, `[confirmar]`, `[jogo:seguir]`, `[quieta:60]`, `[largar:a aposta]`, `[lembrar:+20|Olha o bolo!]`, `[avisos:não|venda]`, `[som:pausar]`


def parse_segment(raw: str) -> Segment:
    emotion: str | None = None
    gestures: list[str] = []
    lang: str | None = None
    laugh: str | None = None

    def take(match: re.Match[str]) -> str:
        nonlocal emotion, lang, laugh
        head, tail = match.group(1).lower(), (match.group(2) or "").lower()
        head = _ALIASES.get(head, head)
        tail = tail if tail in GESTURES else _ALIASES.get(tail, tail)
        if head in ("gesture", "gesto") and tail in GESTURES:
            gestures.append(tail)
        elif head in ("emotion", "emocao", "emoção") and tail in EMOTIONS:
            emotion = emotion or tail
        elif not tail and head in LAUGHS:
            laugh = head
        elif not tail and head in EMOTIONS:
            emotion = emotion or head
        elif not tail and head in GESTURES:
            gestures.append(head)
        elif head == "lang" and len(tail) == 2:
            lang = tail
        return " "

    body = [(m[1].lower(), text) for m in _BODY.finditer(raw) if (text := (m[2] or m[3] or "").strip())]
    raw = _BODY.sub(" ", raw)
    commands = [(m[1].lower(), m[2] or "") for m in _COMMAND.finditer(raw)]
    text = _TAG.sub(take, _COMMAND.sub(" ", raw))
    text = _CUT.sub(" ", _STRAY.sub(" ", text))
    text = re.sub(r"\s+", " ", text).strip()
    return Segment(text=text, emotion=emotion, gestures=gestures, lang=lang, laugh=laugh, moves=[text for name, text in body if name == "corpo"],
                   show=next((text for name, text in body if name == "mostrar"), None), commands=commands)
