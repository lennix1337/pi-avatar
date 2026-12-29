"""Ele ensina o jeito dele de chamar: ela pede, ouve, diz quando não valeu e segue. As falas são fixas; nada disto passa por modelo de conversa."""

from __future__ import annotations

import re

import numpy as np

from .speech import MIC_SR
from .wake import Name

_VOICE = r"(?:a )?minha voz|(?:o )?meu jeito|(?:como|quando) eu te cham\w+|a me (?:ouvir|escutar|reconhecer)"
TEACH = re.compile(rf"\b(?:aprend\w+|decor\w+|grav[ae]\w*|trein\w+|ensin\w+|reconhec\w+)\b.{{0,30}}(?:{_VOICE})|\bcontinua\w* (?:a aula|a lição|o ensino)", re.IGNORECASE)
FORGET = re.compile(r"\b(?:esque[cç]\w*|apag\w+|delet\w+)\b.{0,20}\b(?:minha voz|meu jeito)\b", re.IGNORECASE)
STOP = re.compile(r"\b(?:par[ae]|parou|chega|cancela\w*|depois|agora não|deixa pra lá)\b", re.IGNORECASE)
CALLS = (
    "Primeiro, só o meu nome, do seu jeito.", "Agora: ei, Rika!", "Boa. Agora: ô, Rika!", "E: oi, Rika!", "Agora: alô, Rika!",
    "Essa, bem baixinho: fala, Rika!", "Agora, de longe do microfone: escuta, Rika!", "Última: Rika, vem cá!",
)
TALK = (
    "Agora duas frases comuns, pra eu não me confundir. Repete: amanhã eu preciso olhar aquela nota fiscal com calma.",
    "E esta: acho que vai chover mais tarde, melhor levar o guarda-chuva.",
)
START = "[excited] Ebaa, aula! Eu peço, você fala, um de cada vez. Pra dar um tempo, é só dizer chega."
RESUME = "[happy] Vamos de onde a gente parou!"
PAUSE = "[happy] Tá, paramos aqui. Eu guardei até onde fomos: é só dizer continua a aula."
DONE = "[happy] Pronto, guardei o seu jeito de me chamar!"
FORGOT = "[sad] Tá bom, apaguei a sua voz. Se quiser, me ensina de novo."
TRIES = 3            # tomadas ruins no mesmo pedido até ela seguir em frente
FEWEST = 4           # chamadas boas sem as quais não há o que aprender
WAIT_S = 9.0         # sem ele dizer nada, ela repete o pedido; na segunda vez, dá um tempo


class Lesson:
    """`take` recebe cada fala dele durante a aula e devolve o que ela diz. A aula acaba quando `on` fica falso."""

    def __init__(self, name: Name):
        self.name = name
        self.on = False
        self._bad = self._silent = 0

    @property
    def ask(self) -> str:
        return (CALLS + TALK)[self.name.step]

    def start(self) -> str:
        again = 0 < self.name.step < len(CALLS + TALK)
        if not again:
            self.name.step, self.name.takes, self.name.talk = 0, [], []
        self.on, self._bad, self._silent = True, 0, 0
        return f"{RESUME if again else START} {self.ask}"

    def pause(self) -> str:
        self.on = False
        return PAUSE

    def silence(self) -> str:
        self._silent += 1
        return self.pause() if self._silent > 1 else f"[confused] Não ouvi nada. {self.ask}"

    @staticmethod
    def stops(text: str) -> bool:
        return len(text.split()) < 5 and bool(STOP.search(text))   # "para o" dentro de uma frase não é ordem

    def take(self, audio: np.ndarray, text: str) -> str | None:
        """O que ela diz agora; None quando a aula terminou e falta `finish`."""
        self._silent = 0
        if self.stops(text):
            return self.pause()
        calling = self.name.step < len(CALLS)
        problem = self._problem(audio, calling) or (None if calling or len(text.split()) > 3 else "Foi muito curtinha. Repete a frase inteira?")
        if calling and not problem:
            # Na última tentativa vale assim mesmo: a voz que ela ainda não reconhece é a que mais precisa ser aprendida.
            call = self.name.inside(audio, self._bad == TRIES - 1)
            audio, problem = (call, None) if call is not None else (audio, "Hmm, não ouvi o meu nome aí. Fala de novo?")
        if problem and self._bad < TRIES - 1:
            self._bad += 1
            return f"[confused] {problem}"
        if not problem:
            (self.name.takes if calling else self.name.talk).append(audio)
        self._bad = 0
        self.name.step += 1
        self.name.save()
        if self.name.step < len(CALLS + TALK):
            return f"[happy] {'Deixa essa pra lá.' if problem else ''} {self.ask}".replace("  ", " ")
        self.on = False
        return None if len(self.name.takes) >= FEWEST else "[sad] Hoje não deu, o som não está chegando bem. Arruma o microfone e a gente tenta de novo."

    def finish(self) -> str:
        """Demora segundos: rode numa thread."""
        self.name.learn()
        return DONE

    def _problem(self, audio: np.ndarray, calling: bool) -> str | None:
        size = MIC_SR // 50
        power = 20 * np.log10(np.sqrt(np.mean(audio[:audio.size // size * size].reshape(-1, size) ** 2, 1)) + 1e-6)
        floor, voice = np.quantile(power, 0.1), np.quantile(power, 0.9)
        if np.mean(np.abs(audio) > 0.985) > 0.001:
            return "Estourou o som. Fala um pouquinho mais longe do microfone?"
        if voice < -58:
            return "Saiu baixo demais, quase não ouvi. De novo, um tiquinho mais alto?"
        if voice - floor < 8:
            return "Tem muito barulho junto. Tenta de novo?"
        if calling and audio.size > 6 * MIC_SR:
            return "Só a chamadinha, curtinha. De novo?"
        return None
