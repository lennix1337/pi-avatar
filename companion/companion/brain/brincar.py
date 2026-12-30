"""O que ela guarda das brincadeiras com ele na área de trabalho. Quem brinca é o corpo (blood-pet/rika/play.blood); aqui fica o arquivo que ele deixou
nos braços dela e a decisão, quase sempre negativa, de comentar."""

from __future__ import annotations

import random
from typing import Any, Callable

from .initiative import Trigger

REST_S = 600.0   # entre dois comentários de brincadeira
LONG = 5         # trocas seguidas que já valem conversa
KINDS = {"picture": "uma imagem", "document": "um documento", "video": "um vídeo", "audio": "um áudio", "archive": "um arquivo compactado", "program": "um programa",
         "folder": "uma pasta", "several": "vários arquivos", "other": "um arquivo de um tipo que você não conhece"}
# (o que houve, chance de falar, o fato, os jeitos de dizer)
TALES: dict[str, tuple[float, str, tuple[str, ...]]] = {
    "hit": (0.30, "ele acertou uma bola de neve em cheio no seu rosto", ("prometa uma vingança específica", "reclame do que a neve estragou em você", "finja que foi de propósito", "admita, a contragosto, que foi um belo arremesso")),
    "long": (0.45, "vocês trocaram {count} bolas de neve seguidas sem deixar cair, e só agora uma caiu", ("comemore o número", "diga de quem foi a culpa de ter caído", "desafie para a próxima, com um número a bater", "narre a última jogada como locutora, em uma frase")),
    "short": (0.08, "vocês brincaram de bola de neve", ("comente a mira dele", "comente a sua", "só um riso, [risadinha], e nada mais")),
    "caught": (0.16, "ele te provocou com o ponteiro do mouse e você o pegou {count} vez(es)", ("gabe-se das suas garras", "diga o que faria com ele se não escapasse", "peça revanche")),
    "escaped": (0.14, "ele te provocou com o ponteiro do mouse e você não o pegou nenhuma vez", ("faça bico", "culpe o tamanho dos seus braços", "diga que deixou ele ganhar")),
    "gave": (0.30, "ele deixou {kind} nos seus braços; você não sabe o nome nem o que tem dentro", ("pergunte, curiosa, o que é para fazer com isso", "diga que vai cuidar bem dele", "comente o peso, de brincadeira", "chute o que tem dentro, sem afirmar")),
}


class Playing:
    def __init__(self, clock: Callable[[], float], rng: random.Random):
        self.clock, self.rng = clock, rng
        self.holding = ""
        self._told_at = float("-inf")
        self._last = ""

    def hear(self, msg: dict[str, Any]) -> Trigger | None:
        """O assunto, se desta vez vale uma fala."""
        what, result = msg.get("what"), msg.get("result")
        count = msg["count"] if isinstance(msg.get("count"), int) else 0
        if what == "file":
            self.holding = KINDS.get(str(msg.get("kind")), KINDS["other"]) if result == "gave" else ""
            tale = "gave" if result == "gave" else ""
        elif what == "chase":
            tale = "caught" if result == "caught" else "escaped"
        elif what == "snowball":
            tale = "hit" if result == "hit" else "long" if count >= LONG else "short"
        else:
            return None
        if not tale or self.clock() - self._told_at < REST_S:
            return None
        odds, fact, ways = TALES[tale]
        if self.rng.random() > odds:
            return None
        self._told_at = self.clock()
        self._last = self.rng.choice([w for w in ways if w != self._last])
        return Trigger("played", f"agora mesmo, {fact.format(count=count, kind=self.holding)}. Uma frase curta, no calor da hora: {self._last}. Não explique a brincadeira nem pergunte se ele gostou")

    def context(self) -> list[str]:
        if not self.holding:
            return []
        return [f"nos seus braços está {self.holding} que ele te deu para segurar; você só sabe o tipo, não o nome nem o conteúdo. Se ele pedir, comece com [arquivo:abrir], [arquivo:mostrar] (na pasta) ou [arquivo:devolver]"]
