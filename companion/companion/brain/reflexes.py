"""O que ela diz na hora, sem modelo: o pet já reagiu sozinho ao que leu ou ouviu, e aqui saem as palavras."""

from __future__ import annotations

import random

LINES = {
    "music": (
        "[happy] {artist}! Deixa essa tocar até o fim.", "[smug] {artist}, né? Hoje você tá com bom gosto.", "[teasing] Aumenta um tiquinho, vai.", "[relaxed] Ai, essa combina com trabalhar quietinho.",
        "[excited] Opa, trilha sonora nova!", "[happy] Tá, agora eu também tô balançando a cabeça.",
    ),
    "video": (
        "[teasing] Só um vídeo, hein? Tô contando.", "[happy] Chega pra lá que eu também quero ver.", "[smug] Isso é pesquisa, né? Claro que é.", "[relaxed] Ebaa, pausa pra vídeo.",
    ),
    "broke": (
        "[surprised] Ih, deu erro aí. Quer que eu olhe?", "[confused] Ué, isso aí ficou vermelho.", "[serious] Quebrou alguma coisa. Lê a primeira linha, não a última.", "[teasing] Eu não encostei em nada, juro.", "[relaxed] Calma, erro novo já é progresso.",
    ),
    "worked": (
        "[excited] Passou! Passou tudo!", "[happy] Aí sim, verdinho.", "[smug] Eu sabia que ia dar certo. Quase sabia.", "[happy] Boa! Salva antes de mexer de novo.",
    ),
    "won": ("[excited] Ganhou! Eu vi, eu vi!", "[smug] Fui eu que dei sorte, tá?", "[excited] Isso! Mais uma, vai!"),
    "lost": ("[sad] Aff, essa doeu até em mim.", "[teasing] Foi o mouse, né? Sempre é o mouse.", "[happy] Quase! Na próxima você leva."),
    "offline": ("[surprised] Ué, a internet foi passear?", "[confused] Essa página não quer abrir. É só aí ou caiu tudo?"),
}


class Reflexes:
    def __init__(self, rng: random.Random):
        self.rng = rng
        self._last: dict[str, str] = {}

    def line(self, kind: str, artist: str) -> str | None:
        """Uma fala que ainda não foi a última desse tipo; as que citam o artista só saem quando há um."""
        artist = artist if 1 < len(artist) <= 30 else ""
        choices = [text for text in LINES.get(kind, ()) if text != self._last.get(kind) and (artist or "{artist}" not in text)]
        if not choices:
            return None
        self._last[kind] = text = self.rng.choice(choices)
        return text.replace("{artist}", artist)
