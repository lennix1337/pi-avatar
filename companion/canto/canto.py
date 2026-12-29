"""Monta o canto: mapa de tempo da fala para as notas, contorno de tom, e as vozes que o tocam."""
import numpy as np, soundfile as sf, librosa, pyworld as pw
from musicas import eventos
SR, HOP = 24000, .005
SURDAS = set("ptkcqfsxçh")


CONS = 1.2          # consoante cantada dura um pouco mais que a falada


def mapa(sil, notas, firme=None, folga=.06):
    """Pontos (t_canto, t_fala). A vogal cai na batida; a consoante vem antes; só o ponto mais firme da primeira vogal estica."""
    pts, espaço = [], []
    n = len(sil)
    ataque = [min((v0 - a) * CONS, .19) for a, v0, *_ in sil]
    for i, ((a, v0, v1, b, s, v2), (t0, t1)) in enumerate(zip(sil, notas)):
        ons = ataque[i] if i == 0 or notas[i][0] - notas[i - 1][1] > .02 else min(ataque[i], .45 * (notas[i - 1][1] - notas[i - 1][0]))
        if i + 1 < n and notas[i + 1][0] - t1 < .02:
            fim = notas[i + 1][0] - min(ataque[i + 1], .45 * (t1 - t0))
        else:
            fim = t1 - folga
        coda = min((b - v1) * CONS, .15 if t1 - t0 > .5 else .10)
        ini, vf = t0 - ons, max(fim - coda, t0 + .06)
        dur, tem = vf - t0, max(v1 - v0, .03)
        pts += [(ini, max(a, v0 - .19)), (t0, v0)]
        if dur > tem + .02:
            # o ponto onde o som menos muda dentro da primeira vogal
            c = firme(v0 + .3 * (v2 - v0), v0 + .8 * (v2 - v0)) if firme else (v0 + v2) / 2
            if v2 - v0 > .16:   # vogal já longa: estica o corpo todo, e não um ponto
                c, w = (v0 + v2) / 2, (v2 - v0) / 2 - .05
            else:
                w = min(.012, c - v0, v1 - c)
            pts += [(t0 + (c - w - v0), c - w), (vf - (v1 - c - w), c + w)]
        pts += [(vf, v1), (fim, min(b, v1 + .15))]
        espaço.append((ini, t0, vf, fim))
    q = [pts[0]]
    for t, x in pts[1:]:
        q.append((max(t, q[-1][0] + 1e-4), max(x, q[-1][1] - .03)))
    return np.array(q), espaço


def contorno(ev, espaço, dur, hop=HOP, rng=None, vib=38.0, expr=1.0):
    """Tom em cents MIDI por quadro (contínuo) e o volume: ligadura entre notas, ataque por baixo, vibrato que chega tarde, deriva pequena."""
    rng = rng or np.random.default_rng(7)
    T = np.arange(int(dur / hop)) * hop
    base = np.full(len(T), ev[0][2] * 100.0)
    for i, (_, s, m, t0, t1) in enumerate(ev):
        base[T >= t0 - .045] = m * 100
    # liga as notas por uma curva em S de ~90 ms
    k = np.hanning(int(.11 / hop) | 1); k /= k.sum()
    p = np.convolve(np.pad(base, len(k) // 2, mode="edge"), k, "valid")
    amp = np.ones(len(T))
    for i, (_, s, m, t0, t1) in enumerate(ev):
        novo = i == 0 or t0 - ev[i - 1][4] > .1
        fim_frase = i == len(ev) - 1 or ev[i + 1][3] - t1 > .1
        d = t1 - t0
        if novo:   # entra de baixo
            j = (T >= t0 - .12) & (T < t0 + .12); p[j] -= expr * 70 * np.clip((t0 + .12 - T[j]) / .16, 0, 1) ** 1.5
        if d > .5:
            j = (T >= t0 + .28) & (T < t1); x = T[j] - (t0 + .28)
            fase = 2 * np.pi * np.cumsum(5.4 + .5 * x / max(x.max(), .1)) * hop
            p[j] += vib * np.clip(x / .35, 0, 1) * np.clip((t1 - .03 - T[j]) / .12, 0, 1) * np.sin(fase)
            amp[j] *= 1 + .04 * np.clip(x / .35, 0, 1) * np.sin(fase + .6)
            y = (T >= t0) & (T < t1); u = (T[y] - t0) / d
            amp[y] *= .88 + .2 * np.sin(np.pi * np.clip(u * .9 + .1, 0, 1))
        if fim_frase:
            j = (T >= t1 - .16) & (T < t1 + .1); p[j] -= expr * 45 * np.clip((T[j] - (t1 - .16)) / .16, 0, 1.3) ** 2
            amp[j] *= np.clip(1 - .75 * (T[j] - (t1 - .16)) / .16, .05, 1)
    rui = np.convolve(rng.normal(size=len(T) + 80), np.hanning(81) / np.hanning(81).sum(), "valid")[:len(T)]
    p += 5.0 * rui / (rui.std() + 1e-9)
    return T, p, amp


def respiro(dur, sp_a, sr=SR, rng=None):
    """Um fôlego: o timbre de uma vogal dela soprado, sem voz."""
    rng = rng or np.random.default_rng(3)
    n = int(dur / HOP); env = np.sin(np.pi * np.linspace(0, 1, n) ** .7) ** 1.3
    sp = np.repeat(sp_a[None], n, 0) * (env ** 2)[:, None]
    f = np.linspace(0, sr / 2, sp.shape[1]); sp *= (np.clip(f / 1500, .02, 1) ** 2)[None]
    return sp, env


def juntar(m, falas, alinhas):
    """Prepara os quadros WORLD da música inteira. Devolve dict com f0, sp, ap, voz, mapa e eventos."""
    ev, total = eventos(m)
    # Sem pausa escrita, a última nota longa da linha cede o fim para o fôlego.
    ev = [(l, s, n, a, b - .24 if i + 1 < len(ev) and ev[i + 1][0] != l and b - a > .6 and ev[i + 1][3] - b < .02 else b) for i, (l, s, n, a, b) in enumerate(ev)]
    ini = 1.0
    ev = [(l, s, n, a + ini, b + ini) for l, s, n, a, b in ev]
    dur = total + ini + .8
    nf = int(dur / HOP); fft = pw.get_cheaptrick_fft_size(SR)
    sp = np.full((nf, fft // 2 + 1), 1e-12); ap = np.ones_like(sp); voz = np.zeros(nf)
    ref, conteudo, esp_all = None, [], []
    for i, (wav, sil) in enumerate(zip(falas, alinhas)):
        x = wav.astype(np.float64)
        f, t = pw.harvest(x, SR, f0_floor=120, f0_ceil=600, frame_period=HOP * 1000); f = pw.stonemask(x, f, t, SR)
        s, a = pw.cheaptrick(x, f, t, SR), pw.d4c(x, f, t, SR)
        L = [e for e in ev if e[0] == i]
        ls_ = np.log(s + 1e-12); muda = np.convolve(np.r_[0, np.abs(np.diff(ls_, axis=0)).mean(1)], np.ones(5) / 5, "same")
        forte = 10 * np.log10(s.sum(1) + 1e-12); custo = muda / (np.median(muda) + 1e-9) + .15 * (forte.max() - forte) + 6 * (f[: len(s)] <= 0)
        def firme(a_, b_):
            i0, i1 = int(a_ / HOP), max(int(a_ / HOP) + 1, int(b_ / HOP)); return (i0 + int(np.argmin(custo[i0:i1]))) * HOP
        pts, esp = mapa(sil, [(e[3], e[4]) for e in L], firme); esp_all += esp
        k0, k1 = int(pts[0, 0] / HOP), min(int(pts[-1, 0] / HOP), nf - 1)
        tq = np.arange(k0, k1) * HOP; xq = np.interp(tq, pts[:, 0], pts[:, 1]) / HOP
        j = np.clip(xq.astype(int), 0, len(s) - 2); w = np.clip(xq - j, 0, 1)[:, None]
        sp[k0:k1] = np.exp((1 - w) * np.log(s[j] + 1e-14) + w * np.log(s[j + 1] + 1e-14))
        ap[k0:k1] = (1 - w) * a[j] + w * a[j + 1]
        voz[k0:k1] = f[np.clip(np.round(xq).astype(int), 0, len(f) - 1)] > 0
        conteudo.append((k0, k1, pts, i))
        if ref is None:
            v = np.argmax(np.where(f[: len(s)] > 0, s.sum(1), 0)); ref = s[v]
    # as vogais são sempre voz
    for (a0, t0, vf, fim) in esp_all:
        voz[int((t0 + .01) / HOP):int((vf - .005) / HOP)] = 1
    # Vogal que ela disse soprada: no canto tem voz, então recebe a aspereza das outras.
    tipico = np.median(ap[(voz > 0) & (ap[:, 5:40].mean(1) < .3)], 0)
    for (a0, t0, vf, fim) in esp_all:
        j = slice(int((t0 + .01) / HOP), int((vf - .005) / HOP)); ruim = ap[j][:, 5:40].mean(1) > .5; ap[j] = np.where(ruim[:, None], tipico[None], ap[j])
    voz = librosa.util.normalize(np.convolve(voz, np.ones(3), "same")) > .5
    T, p, amp = contorno(ev, esp_all, dur)
    amp = amp[:nf]
    # Na fala as sílabas fracas quase somem; no canto cada nota tem corpo. Iguala 75 % do volume das vogais.
    vol = np.array([10 * np.log10(sp[int(t0 / HOP):max(int(vf / HOP), int(t0 / HOP) + 4)].sum(1).mean() * 1.0) for (_, t0, vf, _) in esp_all])
    alvo = np.median(vol) + np.array([1.5 if e[4] - e[3] > .55 else 0 for e in ev])
    g = np.interp(np.arange(nf) * HOP, np.ravel([[z[1], z[2]] for z in esp_all]), np.repeat(np.clip(.75 * (alvo - vol), -8, 14), 2))
    amp = amp * 10 ** (g / 20)
    sp *= (amp ** 2)[:nf, None]
    fol = []
    for i in range(len(falas)):   # fôlego antes de cada linha que tem espaço
        k_ = [e[0] for e in ev].index(i); a = esp_all[k_][0]; antes = esp_all[k_ - 1][3] if k_ else 0.0
        d = min(a - antes - .02, .34)
        if d > .14:
            s_, env = respiro(d, ref); k = int((a - d - .01) / HOP)
            sp[k:k + len(s_)] = s_ * .02; ap[k:k + len(s_)] = .999; voz[k:k + len(s_)] = 0; fol.append((k * HOP, d))
    f0 = np.where(voz, 440 * 2 ** ((p[:nf] - 6900) / 1200), 0.0)
    return dict(ev=ev, dur=dur, f0=f0, tom=p[:nf], sp=sp, ap=ap, voz=voz, amp=amp, esp=esp_all, conteudo=conteudo, folegos=fol)


def world(c):
    y = pw.synthesize(c["f0"], np.maximum(c["sp"], 1e-13).copy(order="C"), np.clip(c["ap"], 1e-4, 1 - 1e-4).copy(order="C"), SR, HOP * 1000)
    return y.astype(np.float32)
