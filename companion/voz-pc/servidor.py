"""A voz natural da Rika na placa de vídeo do PC (VoxCPM2). O cérebro abre este processo por SSH e fala com ele pelo túnel.

POST / {"text", "style"} devolve PCM s16le mono a 48 kHz, à medida que sai. Fechar a conexão interrompe a fala.
Na saída padrão, uma linha por mudança: `pronta` ou `fora` (outro programa precisa da placa). Sai quando a entrada fecha."""

import gc
import json
import os
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import numpy as np
import pynvml
import torch
from voxcpm import VoxCPM

PORT = 47850
STEPS = 7            # medido na RTX 4070 SUPER: 0,74 do tempo real; com 10, 0,99, e a fala picota
RATE = 48000
LONGEST = lambda text: 1.2 + len(text) / 10  # segundos; numa frase curta o modelo às vezes repete um pedaço no fim
NEEDED = 7 << 30     # memória livre para carregar
BUSY, BUSY_TIMES = 50, 4       # um jogo: metade da placa por 20 s sem ela falar
CALM, CALM_TIMES = 25, 12      # um minuto calmo para voltar
EVERY_S = 5
HERE = Path(__file__).parent

model = None
gpu = threading.Lock()


def tell(state: str) -> None:
    print(state, flush=True)


def speak(text: str, style: str):
    prefix = f"({style})" if style else ""
    return model.generate_streaming(text=prefix + text, cfg_value=2.0, inference_timesteps=STEPS, reference_wav_path=str(HERE / "rika.flac"))


def load() -> None:
    global model
    model = VoxCPM.from_pretrained("openbmb/VoxCPM2", load_denoiser=False, optimize=False)
    for _ in range(2):
        for _ in speak("Aquecendo a voz, um segundinho.", ""):
            pass
    tell("pronta")


def unload() -> None:
    global model
    model = None
    gc.collect()
    torch.cuda.empty_cache()
    tell("fora")


def share() -> None:
    """Devolve a placa quando um jogo a usa e volta quando ela fica livre."""
    pynvml.nvmlInit()
    card = pynvml.nvmlDeviceGetHandleByIndex(0)
    busy, calm = 0, CALM_TIMES
    while True:
        if gpu.acquire(blocking=False):
            try:
                use = pynvml.nvmlDeviceGetUtilizationRates(card).gpu
                busy, calm = busy + 1 if use >= BUSY else 0, calm + 1 if use <= CALM else 0
                if model is None and calm >= CALM_TIMES and pynvml.nvmlDeviceGetMemoryInfo(card).free >= NEEDED:
                    load()
                elif model is not None and busy >= BUSY_TIMES:
                    unload()
            finally:
                gpu.release()
        else:
            busy = 0
        time.sleep(EVERY_S)


class Voice(BaseHTTPRequestHandler):
    def do_POST(self) -> None:
        asked = json.loads(self.rfile.read(int(self.headers["content-length"])))
        with gpu:
            if model is None:
                return self.send_error(503)
            self.send_response(200)
            self.end_headers()
            chunks = speak(asked["text"], asked.get("style", ""))
            left = int(LONGEST(asked["text"]) * RATE)
            try:
                for chunk in chunks:
                    sound = np.clip(np.asarray(chunk).reshape(-1), -1, 1)
                    if sound.size >= left:
                        sound = sound[:left] * np.linspace(1, 0, left)
                    self.wfile.write((sound * 32767).astype("<i2").tobytes())
                    left -= sound.size
                    if left <= 0:
                        break
            except OSError:
                pass  # ele interrompeu
            finally:
                chunks.close()

    def log_message(self, *_) -> None:
        pass


def leave_with_brain() -> None:
    sys.stdin.read()
    os._exit(0)


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Voice)
    threading.Thread(target=leave_with_brain, daemon=True).start()
    threading.Thread(target=share, daemon=True).start()
    server.serve_forever()
