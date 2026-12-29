"""Acompanhamento feito em código (caixinha de música, baixo e almofada) e a mistura com a voz."""
import sys, numpy as np, soundfile as sf
from scipy.signal import butter, sosfilt, fftconvolve
from musicas import NEVE, CIRANDA
SR = 24000
AC = {"C": (48, [60, 64, 67, 72]), "Am": (45, [57, 60, 64, 69]), "F": (41, [57, 60, 65, 69]), "G": (43, [59, 62, 67, 71]), "D": (50, [57, 62, 66, 69])}
hz = lambda m: 440 * 2 ** ((m - 69) / 12)


def sino(m, d=1.6):
    t = np.arange(int(d * SR)) / SR; f = hz(m)
    return sum(a * np.sin(2 * np.pi * f * r * t) * np.exp(-t * k) for a, r, k in ((1, 1, 3.2), (.35, 2, 5), (.18, 3.93, 9), (.06, 6.1, 16)))


def baixo(m, d):
    t = np.arange(int(d * SR)) / SR; f = hz(m)
    return (np.sin(2 * np.pi * f * t) + .3 * np.sin(4 * np.pi * f * t)) * np.exp(-t * 1.6) * np.clip(t / .008, 0, 1) * np.clip((d - t) / .05, 0, 1)


def pad(ns, d):
    t = np.arange(int(d * SR)) / SR
    y = sum(np.sin(2 * np.pi * hz(n) * (1 + c) * t + k) for k, n in enumerate(ns) for c in (-.0015, .0015))
    return y * np.clip(t / .25, 0, 1) * np.clip((d - t) / .3, 0, 1)


def base(m, dur, ini=1.0):
    y = np.zeros(int((dur + 2) * SR)); b = 60 / m["bpm"]; comp = m.get("compasso", 4)

    def bota(s, t, g):
        i = int(t * SR); s = s[: len(y) - i]; y[i:i + len(s)] += g * s
    t0 = ini + m.get("pickup", 0) * b
    for k, a in enumerate(m["acordes"]):
        r, ns = AC[a]; t = t0 + k * comp * b
        bota(baixo(r, comp * b * .95), t, .22); bota(pad(ns[:3], comp * b + .25), t, .018)
        for j in range(comp * 2):
            bota(sino(ns[[0, 2, 1, 3][j % 4]] + 12), t + j * b / 2, .055 if j % 2 else .075)
    r, ns = AC[m["acordes"][0]]
    for j in range(3): bota(sino(ns[j] + 12), max(.05, t0 - 1.0) + j * .28, .06)
    fim = t0 + len(m["acordes"]) * comp * b
    for j, n in enumerate(ns): bota(sino(n + 12, 2.2), fim + j * .07, .07)
    bota(baixo(r, 1.6), fim, .2)
    return y


def mistura(voz, m, sr=SR):
    dur = len(voz) / SR; y = base(m, dur); v = np.zeros_like(y); v[: len(voz)] = voz
    v = sosfilt(butter(2, 90, "highpass", fs=SR, output="sos"), v); v /= np.sqrt((v[np.abs(v) > .02] ** 2).mean())
    rng = np.random.default_rng(1); n = int(1.1 * SR); ir = rng.normal(size=(n,)) * np.exp(-np.arange(n) / SR * 5.5); ir[: int(.018 * SR)] = 0
    ir = sosfilt(butter(2, [350, 6000], "bandpass", fs=SR, output="sos"), ir); ir /= np.sqrt((ir ** 2).sum())
    w = fftconvolve(v, ir)[: len(v)]
    y = y / np.sqrt((y ** 2).mean()) * .30 + fftconvolve(y, ir)[: len(y)] * .3
    z = v + .16 * w + y; z *= .89 / np.abs(z).max(); k = int(.6 * SR); z[-k:] *= np.linspace(1, 0, k)
    return z.astype(np.float32)


if __name__ == "__main__":
    for f in sys.argv[1:]:
        v, _ = sf.read(f, dtype="float32"); sf.write(f.replace(".wav", "+base.wav"), mistura(v, NEVE if "neve" in f else CIRANDA), SR)
