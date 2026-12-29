"""Teto da rota B: a própria fala dela passa pelo modelo sem mudar nada. Se já aqui a dicção cai, o limite é o modelo."""
from b_svc import *
m = carrega(); V = "/home/ubuntu/projetos/pi-avatar/companion/companion/remote/vozes/rika/"
p, _ = sf.read(V + "happy.flac", dtype="float32"); pf = f0_50(p)
x, _ = sf.read("saida/0-fala-neve.wav", dtype="float32"); T = int(len(x) / 480); f0 = f0_50(x)[:T]; ct = feats(m, x)[:T]
for passos in (8,):
    y = gera(m, p, pf, ct, f0, passos); sf.write(f"saida/D-fala-neve-{passos}.wav", y, 24000)
y = m.vocoder(m.mel(torch.from_numpy(x)[None]).transpose(1, 2)).squeeze().detach().numpy(); sf.write("saida/D-vocoder-neve.wav", y, 24000)
W, _ = sf.read("saida/A-world-neve-happy_v3.wav", dtype="float32")
y = m.vocoder(m.mel(torch.from_numpy(W)[None]).transpose(1, 2)).squeeze().detach().numpy(); sf.write("saida/D-vocoder-world-neve.wav", y, 24000)
