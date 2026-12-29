"""Segundo ouvinte, mais forte para canto: Whisper large-v3-turbo já em cache na VM (só leitura)."""
import sys, glob, unicodedata, torch, soundfile as sf, librosa, os
from musicas import NEVE, CIRANDA
torch.set_num_threads(2)
from faster_whisper import WhisperModel
W = WhisperModel("modelos/turbo-int8", device="cpu", compute_type="int8", cpu_threads=2)
n = lambda t: "".join(c for c in unicodedata.normalize("NFD", t.lower()) if c.isalpha() or c == " ").split()


def lev(a, b):
    d = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        p, d[0] = d[0], i
        for j, y in enumerate(b, 1): p, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, p + (x != y))
    return d[-1]


for f in sys.argv[1:]:
    x, sr = sf.read(f, dtype="float32"); x = x.mean(1) if x.ndim > 1 else x
    segs, _ = W.transcribe(librosa.resample(x, orig_sr=sr, target_sr=16000), language="pt", beam_size=3, condition_on_previous_text=False, without_timestamps=True)
    t = " ".join(z.text.strip() for z in segs)
    m = NEVE if "neve" in f else CIRANDA; q = f.split("/")[-1].split("-"); r = n(" ".join(l[0] for l in m["linhas"]) if not q[1].isdigit() else m["linhas"][int(q[1])][0]); h = n(t)
    print(f.split("/")[-1], "| WER %.2f CER %.2f |" % (lev(r, h) / len(r), lev("".join(r), "".join(h)) / len("".join(r))), t, flush=True)
