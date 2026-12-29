"""Semelhança de voz: canto contra a fala dela, com o piso (outras mulheres) e o teto (ela contra ela)."""
import glob, itertools, numpy as np, soundfile as sf
from medir import emb
E = lambda f: emb(*sf.read(f, dtype="float32"))
fala = {f: E(f) for f in ["saida/0-fala-neve.wav", "saida/0-fala-ciranda.wav", "falas/fala-0.wav", "falas/fala-1.wav"]}
p = [a @ b for a, b in itertools.combinations(fala.values(), 2)]; print("ela x ela falando: media %.2f min %.2f max %.2f" % (np.mean(p), min(p), max(p)))
for f in sorted(glob.glob("outras/*.wav")) + sorted(glob.glob("saida/*boas_v5.wav")):
    e = E(f); s = [e @ x for x in fala.values()]; print("SIM", f, "media %.2f min %.2f max %.2f" % (np.mean(s), min(s), max(s)), flush=True)
