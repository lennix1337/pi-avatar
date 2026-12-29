"""Corta o texto que chega em pedaços do LLM em frases prontas para falar, o mais cedo possível."""

from __future__ import annotations

import re

# !/? já fecham uma frase no fim de um token; ponto espera contexto (abreviações, decimais).
_END = re.compile(r"[.!?…]+[\"')\]]*(?=\s|\[)|[!?]+[\"')\]]*$|\n+")
_TAG_ONLY = re.compile(r"\[[^\[\]]*\]")
_ALONE = re.compile(r"\[\s*(?:risad(?:a|inha)\s*\]|(?:corpo|mostrar)\b)", re.IGNORECASE)   # um riso ou um movimento sozinho também vale
# "Dr. Silva" não termina a frase: o ponto de uma abreviação de tratamento espera a palavra seguinte.
_ABBREVIATION = re.compile(r"(?:^|[^\w])(?:dr|dra|sr|sra|srta|prof|profa|eng|av|ex|ilmo|ilma|exmo|exma|sta|cel|gen|dep|sgt|maj|brig|alm|mons|pe|sto|fr|a\.m|p\.m)\.$", re.IGNORECASE)
_OPEN_TAG = re.compile(r"\[[^\[\]]*(?:\]|$)")
MIN_CHARS = 10   # frase mais curta que isso (sem etiquetas) espera a próxima, p.ex. "Hm." + "Então..."
MAX_CHARS = 160  # sem pontuação por tanto tempo: corta numa vírgula


def _visible(s: str) -> str:
    return _TAG_ONLY.sub("", s).strip()


class SentenceChunker:
    def __init__(self) -> None:
        self._buf = ""

    def feed(self, delta: str) -> list[str]:
        self._buf += delta
        out: list[str] = []
        while True:
            sentence = self._take()
            if sentence is None:
                break
            out.append(sentence)
        return out

    def flush(self) -> list[str]:
        rest, self._buf = self._buf.strip(), ""
        return [rest] if _visible(rest) or _ALONE.search(rest) else []

    def _take(self) -> str | None:
        buf = self._buf
        for m in _END.finditer(buf):
            end = m.end()
            # uma etiqueta aberta ("[smug") no meio da frase não pode ser cortada
            candidate = buf[:end]
            if candidate.count("[") != candidate.count("]"):
                continue
            if _ABBREVIATION.search(candidate):
                continue
            if len(_visible(candidate)) < MIN_CHARS and not self._exclaims(candidate):
                continue
            self._buf = buf[end:].lstrip(" \t")
            return candidate.strip()
        if len(_visible(buf)) > MAX_CHARS:
            # A vírgula de dentro de uma etiqueta não é lugar de cortar.
            plain = _OPEN_TAG.sub(lambda m: "\0" * len(m[0]), buf)
            limit = MAX_CHARS + plain.count("\0")
            cut = max(plain.rfind(", ", 0, limit), plain.rfind("; ", 0, limit), plain.rfind(" — ", 0, limit))
            if cut > 40:
                self._buf = buf[cut + 1:].lstrip()
                return buf[: cut + 1].strip()
        return None

    @staticmethod
    def _exclaims(candidate: str) -> bool:
        # "Ué?" e "Não!" são curtas mas completas; só ponto simples ("Hm.") espera
        return bool(re.search(r"[!?]", _visible(candidate)))
