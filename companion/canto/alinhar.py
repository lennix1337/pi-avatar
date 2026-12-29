"""Onde soa cada letra da fala: Viterbi sobre um CTC em português, com a fronteira levada ao ponto de maior mudança do espectro."""
import json, unicodedata, numpy as np, torch, librosa
from pathlib import Path
M = Path(__file__).parent / "modelos/w2v"
VOG = set("aeiouáâãàéêíóôõúü")
_m = None


def modelo():
    global _m
    if _m is None:
        from transformers import Wav2Vec2Config, Wav2Vec2ForCTC
        cfg = Wav2Vec2Config.from_json_file(str(M / "config.json"))
        _m = Wav2Vec2ForCTC(cfg)
        sd = torch.load(M / "pytorch_model.bin", map_location="cpu", weights_only=True, mmap=True)
        sd = {k.replace("weight_g", "parametrizations.weight.original0").replace("weight_v", "parametrizations.weight.original1") if "parametrizations" in "".join(_m.state_dict().keys()) else k: v for k, v in sd.items()}
        r = _m.load_state_dict(sd, strict=False)
        assert not r.missing_keys or all("masked_spec" in k for k in r.missing_keys), r
        _m.eval()
    return _m


@torch.no_grad()
def letras(wav, sr, texto):
    """[(letra, início, fim)] só com letras e '|' entre palavras."""
    voc = json.loads((M / "vocab.json").read_text())
    x = librosa.resample(wav, orig_sr=sr, target_sr=16000)
    x = (x - x.mean()) / (x.std() + 1e-7)
    # Deslocar a entrada em meio quadro e intercalar dobra a resolução: 10 ms.
    P = []
    for d in (0, 160):
        P.append(torch.log_softmax(modelo()(torch.from_numpy(np.concatenate([x[d:], np.zeros(d + 400, np.float32)]))[None]).logits[0], -1).numpy())
    n = min(map(len, P)); lp = np.empty((2 * n, P[0].shape[1])); lp[0::2], lp[1::2] = P[0][:n], P[1][:n]
    t = "".join(c for c in texto.lower() if c.isalpha() or c == " ").strip()
    alvo = [c if c != " " else "|" for c in t]
    ids = [voc[c] for c in alvo]
    S = [0]
    for i in ids: S += [i, 0]
    N, T = len(S), len(lp)
    sc = np.full(N, -1e9); sc[0], sc[1] = lp[0, 0], lp[0, S[1]]; bk = np.zeros((T, N), int)
    for k in range(1, T):
        a = sc; b = np.r_[-1e9, sc[:-1]]; c = np.r_[-1e9, -1e9, sc[:-2]]
        ok = np.array([j > 1 and S[j] != 0 and S[j] != S[j - 2] for j in range(N)])
        c = np.where(ok, c, -1e9); o = np.stack([a, b, c]); w = o.argmax(0); bk[k] = np.arange(N) - w
        sc = o[w, np.arange(N)] + lp[k, S]
    j = N - 1 if sc[-1] > sc[-2] else N - 2; path = []
    for k in range(T - 1, -1, -1):
        path.append(j); j = bk[k, j]
    path = np.array(path[::-1])
    pico = [float(np.mean(np.where(path == 2 * i + 1)[0])) * .01 + .0125 for i in range(len(ids))]
    prob = float(np.mean([lp[path == 2 * i + 1, ids[i]].mean() for i in range(len(ids))]))
    global por_letra; por_letra = [(alvo[i], round(float(lp[path == 2 * i + 1, ids[i]].max()), 1)) for i in range(len(ids))]
    # Fronteira entre letras vizinhas: maior mudança do log-mel entre os dois picos.
    mel = librosa.power_to_db(librosa.feature.melspectrogram(y=wav, sr=sr, n_fft=512, hop_length=120, n_mels=40), top_db=60)
    dm = np.r_[np.zeros(2), np.sqrt(((mel[:, 4:] - mel[:, :-4]) ** 2).mean(0)), np.zeros(2)]
    loud = mel.max(0) > mel.max() - 45
    on, off = np.where(loud)[0][[0, -1]] * 120 / sr
    cortes = [max(0., min(on, pico[0]) - .01)]
    for a, b in zip(pico, pico[1:]):
        i0 = min(int(a * sr / 120), len(dm) - 2); i1 = max(i0 + 1, int(b * sr / 120))
        cortes.append((i0 + int(np.argmax(dm[i0:i1]))) * 120 / sr)
    cortes.append(max(off, pico[-1]) + .02)
    return [(c, cortes[i], cortes[i + 1]) for i, c in enumerate(alvo)], prob


def silabas(ls, sils):
    """Para cada sílaba: (início, vogal_ini, vogal_fim, fim) na fala."""
    out, p = [], 0
    for s in sils:
        while p < len(ls) and ls[p][0] == "|": p += 1
        cs = [c for c in s.lower() if c.isalpha() or c == " "]
        seg = []
        for c in cs:
            if c == " ":
                p += ls[p][0] == "|"; continue
            assert ls[p][0] == c, (s, c, ls[p]); seg.append(ls[p]); p += 1
        v = [i for i, x in enumerate(seg) if x[0] in VOG]
        if len(v) > 1 and seg[v[0]][0] == "u" and v[0] and seg[v[0] - 1][0] in "gq": v = v[1:]
        a, v0, v1, b = seg[0][1], seg[v[0]][1], seg[v[-1]][2], seg[-1][2]
        falta = .055 - (v1 - v0)
        if falta > 0:   # vogal engolida: toma um pouco das vizinhas
            v0 = max(a, v0 - falta * .6); v1 = v1 + falta * .4; b = max(b, v1)
        v2 = seg[v[0]][2] if len(v) > 1 else v1   # fim da primeira vogal: num ditongo é ela que se sustenta
        out.append((a, v0, v1, b, s, max(min(v2, v1), v0 + .03)))
    return out
