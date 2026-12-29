"""Mede cada amostra: afinação contra a melodia, semelhança de voz, artefatos. O texto sai em ouvir.py."""
import sys, glob, pickle, json, numpy as np, soundfile as sf, librosa, torch, torchcrepe
torch.set_num_threads(2)
from musicas import NEVE, CIRANDA, eventos
from speechbrain.inference.speaker import EncoderClassifier
import os
ec = EncoderClassifier.from_hparams(source=glob.glob("/home/ubuntu/.cache/huggingface/hub/models--speechbrain--spkrec-ecapa-voxceleb/snapshots/*")[0], savedir="hf/ecapa", overrides={"pretrained_path": glob.glob("/home/ubuntu/.cache/huggingface/hub/models--speechbrain--spkrec-ecapa-voxceleb/snapshots/*")[0]})


def emb(x, sr):
    x = librosa.resample(x, orig_sr=sr, target_sr=16000) if sr != 16000 else x
    iv = librosa.effects.split(x, top_db=35); x = np.concatenate([x[a:b] for a, b in iv])
    e = ec.encode_batch(torch.from_numpy(x)[None])[0, 0].numpy(); return e / np.linalg.norm(e)


V = "/home/ubuntu/projetos/pi-avatar/companion/companion/remote/vozes/rika/"
R = [emb(*sf.read(f, dtype="float32")) for f in sorted(glob.glob(V + "*.flac"))]; C = np.mean(R, 0); C /= np.linalg.norm(C)


def tom(x, sr, modelo="tiny"):
    y = torch.from_numpy(librosa.resample(x, orig_sr=sr, target_sr=16000))[None]
    f, p = torchcrepe.predict(y, 16000, 160, 100, 1000, modelo, return_periodicity=True, batch_size=256, decoder=torchcrepe.decode.viterbi)
    return f[0].numpy(), torchcrepe.filter.median(p, 3)[0].numpy()


def mede(arq, m, ini=1.0):
    x, sr = sf.read(arq, dtype="float32"); f, p = tom(x, sr); ev, _ = eventos(m); erros, dentro, vis, notas = [], [], [], []
    for _, s, n, a, b in ev:
        a, b = a + ini, b + ini; d = b - a; k = slice(int((a + min(.08, .25 * d)) * 100), int((b - min(.12, .3 * d)) * 100))
        v = p[k] > .5; c = 1200 * np.log2(f[k] / (440 * 2 ** ((n - 69) / 12)))
        vis.append(v.mean())
        if v.sum() > 3:
            erros += list(np.abs(c[v])); dentro += list(np.abs(c[v]) < 50); notas.append((s, round(float(np.median(c[v])))))
    e = emb(x, sr)
    sil = x[: int(.6 * sr)]; pico = np.abs(x).max()
    return dict(arq=os.path.basename(arq), erro_cents=round(float(np.median(erros)), 1), p90=round(float(np.percentile(erros, 90))), afinado=round(float(np.mean(dentro)), 3), nota_mediana=round(float(np.median([abs(z) for _, z in notas])), 1), notas_ok=round(float(np.mean([abs(z) < 35 for _, z in notas])), 2), sonoro=round(float(np.mean(vis)), 2),
                sim_ref=round(float(np.mean([e @ r for r in R])), 3), sim_centro=round(float(e @ C), 3), corte=int((np.abs(x) > .999).sum()), ruido_db=round(float(20 * np.log10((np.sqrt((sil ** 2).mean()) + 1e-9) / pico)), 1), piores=[z for z in notas if abs(z[1]) > 35])


if __name__ == "__main__":
    if sys.argv[1] == "base":
        P = [R[i] @ R[j] for i in range(len(R)) for j in range(i)]; print("entre gravações dela: média", np.mean(P).round(3), "mín", np.min(P).round(3))
        for f in sorted(glob.glob("falas/fala-*.wav") + glob.glob("falas/*-0-*-0.wav") + glob.glob("outras/*.wav")):
            e = emb(*sf.read(f, dtype="float32")); print(f, "sim_ref", round(float(np.mean([e @ r for r in R])), 3), "centro", round(float(e @ C), 3))
    else:
        for f in sys.argv[1:]:
            print(json.dumps(mede(f, NEVE if "neve" in f else CIRANDA), ensure_ascii=False), flush=True)
