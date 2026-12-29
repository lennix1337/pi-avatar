"""Com o python do companion (só leitura): a voz falada dela diz cada linha."""
import sys, hashlib, numpy as np, soundfile as sf
from pathlib import Path
from musicas import NEVE, CIRANDA
import inspect
from pokka import PokkaTTS
REV = "1d01f1defb43f71f35869675f0dd00be3a366ed1"
eng = PokkaTTS.from_pretrained("bgub/pokka", variant="pokka", revision=REV, backend="cpu")
V = Path.home() / "projetos/pi-avatar/companion/companion/remote/vozes/rika"
def tom(n):
    return np.load(Path.home() / ".cache/pi-avatar/tons" / f"{hashlib.sha1((V/f'{n}.flac').read_bytes()).hexdigest()}.npy")
out = Path("falas"); out.mkdir(exist_ok=True)
for m in (NEVE, CIRANDA):
    for i, (texto, _) in enumerate(m["linhas"]):
        for emo in sys.argv[1].split(","):
            for k in range(int(sys.argv[2])):
                w, info = eng.generate(texto, "pt", voice=tom(emo), variety="pt-BR", temp=0.25)
                w = np.asarray(w, np.float32).reshape(-1)
                sf.write(out / f"{m['nome']}-{i}-{emo}-{k}.wav", w, 24000)
                print(m["nome"], i, emo, k, round(len(w) / 24000, 2), flush=True)
for k, t in enumerate(["Oi, eu estava aqui olhando a neve cair pela janela e pensei em você.", "Hoje eu quero ficar quietinha no meu canto, tomando um chocolate bem quente."]):
    w, _ = eng.generate(t, "pt", voice=tom("neutral"), variety="pt-BR"); sf.write(out / f"fala-{k}.wav", np.asarray(w, np.float32).reshape(-1), 24000)
