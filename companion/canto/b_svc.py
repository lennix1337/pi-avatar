"""Rota B: SoulX-Singer-SVC (MeanFlow) recebe o conteúdo da fala dela e o contorno de tom da música."""
import sys, pickle, time, argparse, numpy as np, torch, soundfile as sf, librosa, pyworld as pw
sys.path.insert(0, "soulx")
from omegaconf import OmegaConf
from safetensors.torch import load_file
torch.set_num_threads(2)


def carrega():
    from soulxsinger.models.soulxsinger_svc import SoulXSingerSVC
    import torch.nn as nn
    cfg = OmegaConf.load("soulx/soulxsinger/config/soulxsinger.yaml")
    guarda = torch.Tensor.normal_, torch.Tensor.uniform_
    torch.Tensor.normal_ = torch.Tensor.uniform_ = lambda self, *a, **k: self   # os pesos vêm do arquivo: sortear 700 M valores antes só gasta minutos
    m = SoulXSingerSVC(cfg)
    torch.Tensor.normal_, torch.Tensor.uniform_ = guarda
    sd = {k: v.float() if v.is_floating_point() else v for k, v in load_file("modelos/svc-mf.safetensors").items()}
    d = m.cfm_decoder.model.diff_estimator
    d.interval = nn.Linear(d.diff_step_embedding.dim, d.diff_step_embedding.dim, bias=False); m.meanflow = True
    m.load_state_dict(sd, strict=True)
    return m.eval()


def f0_50(x, sr=24000):
    f, t = pw.harvest(x.astype(np.float64), sr, f0_floor=100, f0_ceil=700, frame_period=20.0)
    return pw.stonemask(x.astype(np.float64), f, t, sr).astype(np.float32)


@torch.no_grad()
def feats(m, x):
    return m.whisper_encoder.encode(torch.from_numpy(np.asarray(x, np.float32))[None], sr=24000)[0]


@torch.no_grad()
def gera(m, prompt, pf0, cont, f0, passos=8, semente=0, partida=None, t0=0.0):
    """cont: [T,512] a 50 Hz; f0: [T] em Hz."""
    torch.manual_seed(semente)
    ptm = m.mel(torch.from_numpy(prompt)[None]); L = ptm.shape[1]
    pf = torch.from_numpy(np.pad(pf0, (0, max(0, L - len(pf0))))[:L])[None]
    pc = feats(m, prompt); pc = torch.nn.functional.pad(pc, (0, 0, 0, max(0, L - len(pc))))[:L][None]
    fz = torch.cat([m.f0_to_coarse(pf), m.f0_to_coarse(torch.from_numpy(f0.astype(np.float32))[None])], 1)
    h = torch.cat([pc, cont[None]], 1) + m.f0_encoder(fz)
    fm = m.cfm_decoder.model; cond = fm.cond_emb(h); N = cond.shape[1] - L
    xt = torch.randn(1, N, 128)
    if t0:   # parte do canto do vocoder com ruído por cima, e não de ruído puro: a dicção dele fica, o som vira voz
        pm = m.mel(torch.from_numpy(partida)[None])[:, :N]; pm = torch.nn.functional.pad(pm, (0, 0, 0, N - pm.shape[1]), value=float(pm.min()))
        xt = (1 - t0) * xt + t0 * pm
    passo = 1 / passos
    for k in range(round(t0 * passos), passos):
        v = fm.diff_estimator(torch.cat([ptm, xt], 1), torch.tensor([[k * passo, passo]]), cond, torch.ones(1, L + N))
        xt = xt + passo * v[:, L:]
    mel = xt
    return m.vocoder(mel.transpose(1, 2)[0:1]).squeeze().float().numpy()


def conteudo_de_fala(m, c, T):
    """O que o Whisper ouve na fala natural, esticado no tempo do canto (e não o som esticado)."""
    vazio = feats(m, np.zeros(24000, np.float32))[10:40].mean(0)
    out = vazio[None].repeat(T, 1)
    for k0, k1, pts, i in c["conteudo"]:
        ft = feats(m, np.concatenate([np.zeros(4800, np.float32), c["falas"][i], np.zeros(4800, np.float32)]))
        a, b = int(np.ceil(pts[0, 0] * 50)), int(pts[-1, 0] * 50)
        tq = np.arange(a, b) / 50
        x = (np.interp(tq, pts[:, 0], pts[:, 1]) + .2) * 50 - .5
        j = np.clip(np.floor(x).astype(int), 0, len(ft) - 2); w = torch.from_numpy((x - j).clip(0, 1).astype(np.float32))[:, None]
        out[a:b] = (1 - w) * ft[j] + w * ft[j + 1]
    return out


if __name__ == "__main__":
    A = argparse.ArgumentParser(); A.add_argument("nomes"); A.add_argument("--emo", default="happy"); A.add_argument("--prompt", default="happy")
    A.add_argument("--modo", default="fala,som"); A.add_argument("--passos", type=int, default=8); A.add_argument("--semente", type=int, default=0); A.add_argument("--tag", default=""); A.add_argument("--t0", default="0")
    a = A.parse_args()
    t0 = time.time(); m = carrega(); print("carga", round(time.time() - t0, 1))
    V = "/home/ubuntu/projetos/pi-avatar/companion/companion/remote/vozes/rika/"
    p, sr = sf.read(V + a.prompt + ".flac", dtype="float32"); p = librosa.resample(p, orig_sr=sr, target_sr=24000) if sr != 24000 else p
    p = p[:24000 * 8]; pf = f0_50(p); print("tom do prompt", np.median(pf[pf > 0]), "s", len(p) / 24000)
    for nome in a.nomes.split(","):
        c = pickle.load(open(f"saida/{nome}-{a.emo}{a.tag}.pkl", "rb")); T = int(c["dur"] * 50)
        f0 = c["f0"][np.minimum((np.arange(T) * 4), len(c["f0"]) - 1)]
        onda, _ = sf.read(f"saida/A-world-{nome}-{a.emo}{a.tag}.wav", dtype="float32")
        for modo, ti in [(x, float(z)) for x in a.modo.split(",") for z in a.t0.split(",")]:
            t1, c1 = time.time(), time.process_time()
            if modo == "fala":
                ct = conteudo_de_fala(m, c, T)
            else:
                ct = feats(m, onda); ct = torch.nn.functional.pad(ct, (0, 0, 0, max(0, T - len(ct))))[:T]
            y = gera(m, p, pf, ct, f0, a.passos, a.semente, onda, ti)
            f = f"saida/B-{modo}{ti:g}-{nome}-{a.emo}{a.tag}.wav"; sf.write(f, y, 24000)
            print(f, "pico", round(float(np.abs(y).max()), 3), "s", round(len(y) / 24000, 1), "relógio", round(time.time() - t1, 1), "cpu", round(time.process_time() - c1, 1), flush=True)
