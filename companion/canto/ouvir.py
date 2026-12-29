"""Transcreve com o reconhecedor que já está na VM (Parakeet), pelo código do companion."""
import sys, re, unicodedata, numpy as np, soundfile as sf
sys.path.insert(0, "/home/ubuntu/projetos/pi-avatar/companion")
from companion.remote.speech import Speech
from companion.voice.lipsync import resample
from musicas import NEVE, CIRANDA
sp = Speech(threads=2)
n = lambda t: "".join(c for c in unicodedata.normalize("NFD", t.lower()) if c.isalpha() or c == " ").split()


def lev(a, b):
    d = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        p, d[0] = d[0], i
        for j, y in enumerate(b, 1): p, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, p + (x != y))
    return d[-1]


for f in sys.argv[1:]:
    x, sr = sf.read(f, dtype="float32"); x = x.mean(1) if x.ndim > 1 else x
    t = sp.transcribe(resample(x, sr, 16000)); m = NEVE if "neve" in f else CIRANDA; r = n(" ".join(l[0] for l in m["linhas"])); h = n(t)
    print(f.split("/")[-1], "| WER %.2f CER %.2f |" % (lev(r, h) / len(r), lev("".join(r), "".join(h)) / len("".join(r))), t, flush=True)
