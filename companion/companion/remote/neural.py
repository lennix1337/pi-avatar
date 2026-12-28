"""Voz neural da Microsoft (edge-tts, sem chave): o texto falado vai para o serviço deles. Uma voz nativa por idioma, no mesmo tom."""

from __future__ import annotations

import io
import re

import numpy as np

from ..voice.lipsync import resample

VOICES = {"en": "en-US-EmmaMultilingualNeural", "es": "es-MX-DaliaNeural", "ja": "ja-JP-NanamiNeural", "fr": "fr-FR-DeniseNeural",
          "it": "it-IT-ElsaNeural", "de": "de-DE-KatjaNeural", "ko": "ko-KR-SunHiNeural", "zh": "zh-CN-XiaoyiNeural"}
SCRIPTS = (("ja", re.compile(r"[\u3040-\u30ff]")), ("ko", re.compile(r"[\uac00-\ud7af]")), ("zh", re.compile(r"[\u4e00-\u9fff]")))
# emoção → (Hz a mais, % de ritmo a mais)
MOODS = {"happy": (12, 4), "excited": (24, 10), "surprised": (22, 5), "teasing": (10, 0), "smug": (-4, -4), "embarrassed": (14, -6),
         "sad": (-18, -14), "angry": (-6, 8), "bored": (-16, -12), "relaxed": (0, -4), "confused": (12, -4)}
QUIET = 0.01


class NeuralVoice:
    def __init__(self, voice: str, pitch: int, rate: int):
        self.voice, self.pitch, self.rate = voice, pitch, rate

    def synth(self, text: str, emotion: str, lang: str, out_rate: int) -> np.ndarray:
        import edge_tts
        import soundfile as sf

        lang = next((name for name, script in SCRIPTS if script.search(text)), lang)
        up, faster = MOODS.get(emotion, (0, 0))
        stream = edge_tts.Communicate(text, VOICES.get(lang, self.voice), pitch=f"{self.pitch + up:+d}Hz", rate=f"{self.rate + faster:+d}%",
                                      connect_timeout=4, receive_timeout=8).stream_sync()
        audio, rate = sf.read(io.BytesIO(b"".join(c["data"] for c in stream if c["type"] == "audio")), dtype="float32")
        loud = np.flatnonzero(np.abs(audio) > QUIET)
        # O serviço devolve quase um segundo de silêncio no fim: entre frases, viraria uma pausa.
        return resample(audio[max(0, loud[0] - rate // 20):loud[-1] + rate // 6], rate, out_rate)
