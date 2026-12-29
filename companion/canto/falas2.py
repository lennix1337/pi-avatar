"""A voz de fala dela, mas com um trecho já cantado como gravação de referência: ela fala devagar e sustentado?"""
import sys, os, numpy as np, soundfile as sf
from musicas import NEVE, CIRANDA
from pokka import PokkaTTS
eng = PokkaTTS.from_pretrained("bgub/pokka", variant="pokka", revision="1d01f1defb43f71f35869675f0dd00be3a366ed1", backend="cpu")
for arg in sys.argv[1:]:   # etiqueta=arquivo:início:fim+arquivo:início:fim
    tag, partes = arg.split("="); w = []
    for p in partes.split("+"):
        arq, a, b = p.split(":"); x, sr = sf.read(arq, dtype="float32"); x = x[int(float(a) * sr):int(float(b) * sr)]; w.append(x * .1 / np.sqrt((x ** 2).mean()))
    w = np.concatenate(w); sf.write("saida/canto-ref.wav", w, sr)
    v = eng.encode_voice("saida/canto-ref.wav")
    for m in (NEVE, CIRANDA):
        for i, (t, _) in enumerate(m["linhas"]):
            for k in range(int(os.environ.get("TOMADAS", 1))):
                y, _ = eng.generate(t, "pt", voice=v, variety="pt-BR", temp=0.25, seed=470 + k); y = np.asarray(y, np.float32).reshape(-1)
                sf.write(f"falas/{m['nome']}-{i}-{tag}-{k}.wav", y, 24000); print(tag, m["nome"], i, k, round(len(y) / 24000, 2), flush=True)
