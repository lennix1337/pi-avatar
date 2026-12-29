"""Escolhe a tomada de cada linha: a que o alinhador reconhece letra por letra, e entre as boas a mais sustentada."""
import sys, glob, json, numpy as np, soundfile as sf, alinhar
from musicas import NEVE, CIRANDA
melhor = {}
for m in (NEVE, CIRANDA):
    for i, (t, _) in enumerate(m["linhas"]):
        notas = []
        for f in sorted(g for tag in sys.argv[2].split(",") for g in glob.glob(f"falas/{m['nome']}-{i}-{tag}-*.wav")):
            w, _ = sf.read(f, dtype="float32"); ls, p = alinhar.letras(w, 24000, t); som = ls[-1][2] - ls[0][1]
            pior = min(x[1] for x in alinhar.por_letra if x[0] not in "|h")
            notas.append((max(pior, -8) * .25 + p + .8 * np.log2(max(som, .5)), f, round(p, 2), pior, round(som, 1)))
        notas.sort(reverse=True); melhor[m["nome"] + str(i)] = notas[0][1].split("-", 2)[2][:-4]
        print(m["nome"], i, [(n[1].split("-", 2)[2], *n[2:]) for n in notas[:4]], flush=True)
json.dump(melhor, open(sys.argv[1], "w")); print(melhor)
