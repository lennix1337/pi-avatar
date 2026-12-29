import numpy as np, soundfile as sf, os
from musicas import NEVE
from pokka import PokkaTTS
eng = PokkaTTS.from_pretrained("bgub/pokka", variant="pokka", revision="1d01f1defb43f71f35869675f0dd00be3a366ed1", backend="cpu")
os.makedirs("outras", exist_ok=True); vs = eng.list_voices(); print(vs)
f = [v for v in vs if v.endswith("-f") or "-f" in v]; f = [v for v in f if v.startswith("pt")] + [v for v in f if not v.startswith("pt")]
for v in f[:3]:
    y, _ = eng.generate(" ".join(l[0] for l in NEVE["linhas"]), "pt", voice=v, variety="pt-BR"); sf.write(f"outras/{v}.wav", np.asarray(y, np.float32).reshape(-1), 24000); print(v, flush=True)
