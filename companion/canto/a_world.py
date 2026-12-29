import sys, pickle, time, numpy as np, soundfile as sf
from musicas import NEVE, CIRANDA
import alinhar, canto
emo = sys.argv[1] if len(sys.argv) > 1 else "happy"; tag = sys.argv[2] if len(sys.argv) > 2 else ""
import json, os
troca = json.load(open(emo)) if emo.endswith(".json") else {}; emo = os.path.basename(emo)[:-5] if troca else emo
troca |= dict(x.split("=") for x in sys.argv[3:])   # neve2=world: a linha 2 usa outra tomada
for m in (NEVE, CIRANDA):
    fs, al = [], []
    for i, (texto, notas) in enumerate(m["linhas"]):
        w, _ = sf.read(f"falas/{m['nome']}-{i}-{troca.get(m['nome'] + str(i), emo + '-0')}.wav", dtype="float32"); fs.append(w)
        arq = f"falas/{m['nome']}-{i}-{troca.get(m['nome'] + str(i), emo + '-0')}.json"
        if os.path.exists(arq): ls, prob = json.load(open(arq))
        else: ls, prob = alinhar.letras(w, 24000, texto); json.dump([ls, prob], open(arq, "w"))
        sil = alinhar.silabas(ls, [e.split(":")[0].replace("_", " ") for e in notas.split() if e[0] != "-"]); al.append(sil)
        print(m["nome"], i, "prob", round(prob, 2), " ".join(f"{s[4]}[{s[0]:.2f} {s[1]:.2f}-{s[2]:.2f} {s[3]:.2f}]" for s in sil))
    t = time.process_time(); c = canto.juntar(m, fs, al); y = canto.world(c)
    y *= .7 / np.abs(y).max(); print("cpu", round(time.process_time() - t, 1), "dur", c["dur"])
    sf.write(f"saida/A-world-{m['nome']}-{emo}{tag}.wav", y, 24000)
    c["falas"], c["alinhas"] = fs, al
    pickle.dump(c, open(f"saida/{m['nome']}-{emo}{tag}.pkl", "wb"))
