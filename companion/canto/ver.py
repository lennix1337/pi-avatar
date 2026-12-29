"""Espectrogramas com a melodia por cima."""
import sys, numpy as np, soundfile as sf, librosa, matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
from musicas import NEVE, CIRANDA, eventos
fs = sys.argv[2:]; fig, ax = plt.subplots(len(fs), 1, figsize=(20, 4.6 * len(fs)), squeeze=False)
for a, f in zip(ax[:, 0], fs):
    x, sr = sf.read(f, dtype="float32"); S = librosa.amplitude_to_db(np.abs(librosa.stft(x, n_fft=1024, hop_length=120)), ref=np.max, top_db=75)
    a.imshow(S[: int(8000 / sr * 1024)], origin="lower", aspect="auto", extent=[0, len(x) / sr, 0, 8000], cmap="magma"); a.set_title(f)
    for _, s, n, t0, t1 in eventos(NEVE if "neve" in f else CIRANDA)[0]:
        h = 440 * 2 ** ((n - 69) / 12); a.plot([t0 + 1, t1 + 1], [h, h], c="cyan", lw=1); a.text(t0 + 1, 7300, s, color="w", fontsize=9); a.axvline(t0 + 1, c="w", lw=.3)
plt.tight_layout(); plt.savefig(sys.argv[1], dpi=60)
