"""O nome dela, reconhecido pelo som, sem esperar a transcrição: um ouvido treinado com muitas vozes e afinado com a dele.

A cada 80 ms o `speech_embedding` do Google (Apache-2.0; os dois ONNX vêm do openWakeWord) resume o último 0,8 s em 96
números, e uma rede pequena (`nome.npz`, treinada com vozes sintéticas brasileiras) diz se o nome acabou de ser dito.
O que é dele fica só em `<perfil>/voz/jeito.npz`, com modo 600. Para o log vão apenas notas e tempos."""

from __future__ import annotations

import difflib
import logging
import os
import re
import threading
from collections import deque
from pathlib import Path

import numpy as np

from .speech import MIC_SR, models_dir

log = logging.getLogger("companion.wake")
HOP = 1280                      # 80 ms
WINDOW, STEP, FRAMES = 512, 160, 76   # do mel, e quantos quadros dele cabem em cada resumo
BACK = (0, 1, 2, 4, 6)          # os resumos que a rede olha: o de agora e os de antes
MAX_CALLS = 12                  # chamadas confirmadas que ficam guardadas, além do ensino
LEARN_EVERY = 4                 # a cada tantas novas, o ouvido é afinado de novo
# Escolhidas para errar por não ouvir: o som sozinho só chama com nota que quase não aparece em conversa comum.
SURE, MAYBE = 9.0, 1.0          # nota de qualquer voz: é o nome; pode ser, se o texto concordar
HIS_SURE, HIS_MAYBE = 8.0, 1.0  # nota do jeito dele: a voz que ela conhece leva o benefício da dúvida
LEAD_S = 1.3                    # a rede olha isto para trás: as gravações curtas ganham o ruído do cômodo antes
VARIANTS = 6                    # cada gravação dele vira esta quantidade: mais baixa, mais rápida, com ruído

GREETS = r"(?:ei|hey|ê|ô|ó|oh|ou|oi|olá|alô|fala|escuta|olha|então|e aí|vem cá|peraí|tá bom|bom dia|boa tarde|boa noite|obrigado|valeu)"


class Spoken:
    """O nome no texto da transcrição. O primeiro de `names` é o dela; os outros são como ele costuma sair errado."""

    def __init__(self, names: tuple[str, ...]):
        self.name = names[0].capitalize()
        self._hers = re.compile(rf"\b{re.escape(names[0])}\b", re.IGNORECASE)
        self._like = re.compile(r"\b(?:%s)\b" % "|".join(map(re.escape, names)), re.IGNORECASE)
        # A short call has no context, and the transcription takes it for Russian or Ukrainian: "Гіка.", "Ой, рика.", "Огіка."
        self._foreign = re.compile(r"\bо?[гґхрж][иіїйы]+[кґ]+[аяьо]\b", re.IGNORECASE)
        self._near = re.compile(r"\b(?:\w{0,4}[ií][ck]{1,2}h?a|rita|rico|rick)\b", re.IGNORECASE)   # Kika, Henrica, Pika, dica: só valem com o som
        self._before = re.compile(rf"(?:^|[,.!?]\s*)(?:{GREETS}\W+)*$", re.IGNORECASE)

    def says(self, text: str) -> int:
        """2: o nome dela, em qualquer alfabeto. 1: um parecido, no lugar de quem é chamado. -1: a palavra comum ("uma família rica"). 0: nada."""
        if self._hers.search(text) or self._called_abroad(text):
            return 2
        found = [self._calls(text, m) for m in self._like.finditer(text)]
        return 0 if not found else 1 if any(found) else -1

    def _calls(self, text: str, m: re.Match) -> bool:
        """A palavra está no lugar de quem é chamado: no começo, depois de "ei", ou entre vírgulas."""
        return bool(self._before.search(text[:m.start()])) and not re.match(r"\s+(?:em|de|e)\b", text[m.end():])

    def _called_abroad(self, text: str) -> bool:
        return any(self._calls(text, m) for m in self._foreign.finditer(text))

    def called(self, text: str, sound: int | None) -> bool:
        """O texto e o som juntos. Sem o ouvido do som (`sound` None), basta qualquer uma das palavras no texto."""
        if sound is None:
            return bool(self._like.search(text)) or self._called_abroad(text)
        says = self.says(text)
        return says == 2 or (says == 1 and sound != 0) or (says == 0 and (sound == 2 or sound == 1 and any(self._calls(text, m) for m in self._near.finditer(text))))

    def named(self, text: str) -> str:
        """Ele chamou e a transcrição escreveu outra coisa: "Henrica, que horas são?" chega como "Rika, que horas são?"."""
        if self._hers.search(text):
            return text
        if self._foreign.search(text):
            return self._foreign.sub(self.name, text, count=1)
        words = re.findall(r"\w+", text)
        near = max(words, key=lambda w: difflib.SequenceMatcher(None, w.lower(), self.name.lower()).ratio(), default="")
        if near and difflib.SequenceMatcher(None, near.lower(), self.name.lower()).ratio() >= 0.5:
            return re.sub(rf"\b{re.escape(near)}\b", self.name, text, count=1)
        return f"{self.name}!" if len(words) < 3 else f"{self.name}, {text}"


def load_name(folder: Path) -> Name | None:
    """Sem os modelos na máquina, ela volta a depender só do texto."""
    try:
        return Name(folder)
    except Exception as exc:
        log.warning("sem o ouvido do nome (%s); rode scripts/setup-remote.sh", exc)
        return None


class Name:
    """Os modelos e o jeito dele de chamar. `learn` leva segundos: rode numa thread."""

    def __init__(self, folder: Path | None = None):
        import onnxruntime as ort

        opts = ort.SessionOptions()
        opts.intra_op_num_threads = opts.inter_op_num_threads = 1
        self._mel, self._embed = (ort.InferenceSession(str(models_dir() / "nome" / f), opts, providers=["CPUExecutionProvider"])
                                  for f in ("melspectrogram.onnx", "embedding_model.onnx"))
        with np.load(Path(__file__).with_name("nome.npz")) as z:
            self._net = {k: z[k].astype(np.float32) for k in z.files}
        self.general = self._net["c"]           # a cabeça que serve para qualquer voz
        self.file = folder / "jeito.npz" if folder else None
        self._lock = threading.Lock()           # apagar vale mesmo com uma gravação ou um aprendizado no meio
        self.forget(keep=True)
        self._load()

    # --- o som em números ---------------------------------------------
    def mel(self, audio: np.ndarray) -> np.ndarray:
        return np.squeeze(self._mel.run(None, {"input": audio[None].astype(np.float32) * 32767})[0], (0, 1)) / 10 + 2

    def embed(self, mels: np.ndarray) -> np.ndarray:
        return self._embed.run(None, {"input_1": mels[..., None].astype(np.float32)})[0].reshape(-1, 96)

    def hidden(self, embeds: np.ndarray) -> np.ndarray:
        """N × (resumos de BACK, em fila) → N × 33: a última camada da rede, mais o termo fixo."""
        n = self._net
        x = np.maximum(0, (embeds - n["mu"]) / n["sd"] @ n["a"] + n["a0"])
        return np.c_[np.maximum(0, x @ n["b"] + n["b0"]), np.ones(len(x), np.float32)]

    def track(self, audio: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """Uma gravação inteira: a última camada a cada 80 ms, e em que segundo cada uma termina."""
        mels = self.mel(audio)
        at = np.arange(0, len(mels) - FRAMES + 1, HOP // STEP)
        if not at.size:
            return np.zeros((0, len(self.general)), np.float32), np.zeros(0)
        embeds = self.embed(np.stack([mels[i:i + FRAMES] for i in at]))
        steps = np.arange(len(at))
        return self.hidden(np.concatenate([embeds[np.maximum(steps - b, 0)] for b in BACK], 1)), (WINDOW + STEP * (FRAMES - 1 + at)) / MIC_SR

    # --- o jeito dele --------------------------------------------------
    def heard(self, note: tuple[float, float] | None) -> int:
        """2: é o nome. 1: talvez. 0: não."""
        if note is None:
            return 0
        return 2 if note[0] >= SURE or note[1] >= HIS_SURE else 1 if note[0] >= MAYBE or note[1] >= HIS_MAYBE else 0

    def inside(self, take: np.ndarray, anyway: bool = False) -> np.ndarray | None:
        """O pedaço da gravação em que está o nome. Na aula ele é esperado, então basta o talvez."""
        hidden, ends = self.track(self._padded(take))
        notes = hidden @ self.general
        at = int(notes.argmax())
        if not anyway and not self.heard((float(notes[at]),) * 2):
            return None
        end = int((ends[at] - LEAD_S) * MIC_SR)
        return take[max(0, end - int(1.2 * MIC_SR)):end + MIC_SR // 4]

    def forget(self, keep: bool = False) -> None:
        with self._lock:
            self.step = 0                           # até onde a aula foi
            self.takes: list[np.ndarray] = []       # as chamadas do ensino
            self.talk: list[np.ndarray] = []        # frases comuns dele, que não são chamada
            self.calls: list[np.ndarray] = []       # chamadas confirmadas no dia a dia
            self.his: np.ndarray | None = None      # a cabeça afinada com a voz dele
            self._new = 0
            if self.file and not keep:
                self.file.unlink(missing_ok=True)

    def _load(self) -> None:
        if not self.file or not self.file.exists():
            return
        with np.load(self.file) as z:
            for name in ("takes", "talk", "calls"):
                audio = z[name].astype(np.float32) / 32767
                setattr(self, name, np.split(audio, np.cumsum(z[f"{name}_n"])[:-1]) if len(z[f"{name}_n"]) else [])
            self.step = int(z["step"])
            # Afinada sobre outra rede, a cabeça não serve: é refeita ao abrir.
            if z["his"].size and np.array_equal(z["general"], self.general):
                self.his = z["his"]

    def save(self) -> None:
        with self._lock:
            self._save()

    def _save(self) -> None:
        if not self.file or not (self.takes or self.talk):
            return
        self.file.parent.mkdir(parents=True, exist_ok=True)
        os.chmod(self.file.parent, 0o700)
        data = {"his": self.his if self.his is not None else np.zeros(0, np.float32), "general": self.general, "step": np.array(self.step)}
        for name in ("takes", "talk", "calls"):
            kept = getattr(self, name)
            data[name] = (np.concatenate(kept or [np.zeros(0)]) * 32767).astype(np.int16)
            data[f"{name}_n"] = np.array([a.size for a in kept], np.int64)
        tmp = self.file.with_suffix(".tmp")
        with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "wb") as out:
            np.savez(out, **data)
        os.replace(tmp, self.file)

    def learn(self) -> None:
        """Afina a cabeça com as gravações dele. Presa à genérica: poucas tomadas a puxam, não a substituem."""
        rng, takes = np.random.default_rng(0), self.takes
        called, other = [], []
        for take in [*takes, *self.calls]:
            for audio in self._variants(take, rng):
                hidden, _ = self.track(audio)
                at = int((hidden @ self.general).argmax())
                called.append(hidden[max(0, at - 1):at + 2])
                other.append(hidden[:max(0, at - 5)])       # antes do nome ainda não é chamada
        for talk in self.talk:
            other += [self.track(audio)[0] for audio in self._variants(talk, rng)]
        yes, no = np.concatenate(called), np.concatenate(other)
        net = self._net
        x = np.concatenate([yes, no, net["yes"], net["no"]]).astype(np.float64)
        y = np.repeat([1.0, 0.0, 1.0, 0.0], [len(yes), len(no), len(net["yes"]), len(net["no"])])
        weight = np.repeat([len(net["yes"]) / len(yes), 1.0, 0.5, 1.0], [len(yes), len(no), len(net["yes"]), len(net["no"])])
        w = self.general.astype(np.float64)
        for _ in range(25):                                 # Newton, com passo limitado
            p = 1 / (1 + np.exp(-np.clip(x @ w, -30, 30)))
            slope = x.T @ (weight * (p - y)) + (w - self.general)
            step = np.linalg.solve((x * (weight * p * (1 - p))[:, None]).T @ x + np.eye(len(w)), slope)
            w -= step * min(1.0, 3 / max(1e-9, np.abs(step).max()))
            if np.abs(step).max() < 1e-4:
                break
        with self._lock:
            if self.takes is takes:             # ele não mandou esquecer enquanto isso
                self.his, self._new = w.astype(np.float32), 0
                self._save()

    @staticmethod
    def _padded(take: np.ndarray) -> np.ndarray:
        """Com o ruído do próprio cômodo em volta."""
        rng, floor = np.random.default_rng(0), np.sort(np.abs(take))[take.size // 5] + 1e-5
        return np.concatenate([rng.normal(0, floor, int(LEAD_S * MIC_SR)), take, rng.normal(0, floor, int(0.3 * MIC_SR))]).astype(np.float32)

    @classmethod
    def _variants(cls, take: np.ndarray, rng: np.random.Generator) -> list[np.ndarray]:
        """A gravação como ela é e em outros dias: mais longe, mais rápida, com o ventilador ligado."""
        take = cls._padded(take)
        level = np.sqrt(np.mean(take[np.abs(take) > np.abs(take).max() / 20] ** 2))
        out = [take]
        for _ in range(VARIANTS - 1):
            audio = np.interp(np.arange(0, take.size, rng.uniform(0.9, 1.12)), np.arange(take.size), take)
            noise = np.convolve(rng.standard_normal(audio.size), np.ones(6) / 6, "same")
            audio += noise / noise.std() * level * 10 ** (-rng.uniform(8, 30) / 20)
            out.append(np.clip(audio * 10 ** (rng.uniform(-14, 6) / 20), -1, 1).astype(np.float32))
        return out

    def confirm(self, call: np.ndarray) -> bool:
        """Guarda uma chamada certa do dia a dia, no lugar da mais antiga. Verdadeiro quando já há o que aprender."""
        self.calls = [*self.calls, call][-MAX_CALLS:]
        self._new += 1
        return self._new >= LEARN_EVERY


class Ear:
    """O ouvido de um microfone. Sem fala, só guarda o que passou; com fala, dá a nota do nome a cada 80 ms."""

    def __init__(self, name: Name):
        self.name = name
        self._rest = np.zeros(0, np.float32)
        self._tail = np.zeros(WINDOW - STEP, np.float32)
        self._mels = np.zeros((FRAMES + HOP // STEP * max(BACK), 32), np.float32)
        self._embeds: deque[np.ndarray] = deque(maxlen=max(BACK) + 1)

    def push(self, audio: np.ndarray, talking: bool) -> tuple[float, float] | None:
        """A maior nota deste pedaço: para qualquer voz, e para o jeito dele (a mesma, se ele ainda não ensinou)."""
        self._rest = np.concatenate([self._rest, audio])
        best = None
        while self._rest.size >= HOP:
            piece, self._rest = np.concatenate([self._tail, self._rest[:HOP]]), self._rest[HOP:]
            self._tail = piece[-self._tail.size:]
            self._mels = np.concatenate([self._mels[HOP // STEP:], self.name.mel(piece)])
            if not talking:
                self._embeds.clear()
                continue
            missing = range(max(BACK), -1, -1) if not self._embeds else (0,)
            ends = [len(self._mels) - HOP // STEP * back for back in missing]
            self._embeds.extend(self.name.embed(np.stack([self._mels[end - FRAMES:end] for end in ends])))
            hidden = self.name.hidden(np.concatenate([self._embeds[-1 - back] for back in BACK])[None])[0]
            note = float(hidden @ self.name.general), float(hidden @ (self.name.general if self.name.his is None else self.name.his))
            best = note if best is None else (max(best[0], note[0]), max(best[1], note[1]))
        return best
