"""As duas músicas do teste: letra em sílabas, notas e batidas."""
NOTAS = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def midi(n):
    return 12 * (int(n[-1]) + 1) + NOTAS[n[0]] + (1 if "#" in n else 0)


# Cada linha: (texto falado, [(sílaba, nota, batidas)...]); nota "-" é pausa.
NEVE = dict(nome="neve", bpm=100, linhas=[
    ("Neve no nariz, gelo no pé.", "Ne:E4:1 ve:E4:.5 no:E4:.5 na:F4:.5 riz:G4:1.5 ge:A4:1 lo:G4:.5 no:E4:.5 pé:G4:1.5 -::.5"),
    ("Canto baixinho pra ver quem é.", "Can:A4:1 to:F4:.5 bai:F4:.5 xi:G4:.5 nho:A4:1.5 pra:G4:.5 ver:E4:1 quem:D4:.5 é:D4:1.5 -::.5"),
    ("Se derreter, não chore não.", "Se:E4:.5 der:F4:.5 re:G4:.5 ter:A4:2 -::.5 não:C5:1 cho:A4:.5 re:G4:.5 não:A4:1.5 -::.5"),
    ("Guardo um floco na palma da mão.", "Guar:G4:.5 do_um:F4:.5 flo:E4:1 co:F4:.5 na:G4:.5 pal:A4:1 ma:G4:.5 da:B4:.5 mão:C5:2.5 -::.5"),
], acordes=["C", "Am", "F", "G", "F", "Am", "F", "C"])   # um por compasso de 4

# Cantiga de roda anônima (a partitura do acervo da Wikimedia traz "Anônimo"): sem autor conhecido, é domínio público (Lei 9.610, art. 45, II).
CIRANDA = dict(nome="ciranda", bpm=76, pickup=.5, linhas=[
    ("Ciranda, cirandinha.", "Ci:D4:.5 ran:G4:.5 da:G4:.5 ci:B4:.5 ran:B4:.5 di:D5:.5 nha:D5:.5"),
    ("Vamos todos cirandar.", "va:C5:.5 mos:B4:.5 to:A4:.5 dos:D5:.5 ci:B4:.5 ran:A4:.5 dar:G4:1"),
    ("Vamos dar a meia volta.", "va:B4:.5 mos:D5:.5 dar:C5:.5 a:B4:.5 mei:A4:.5 a:G4:.5 vol:F#4:.5 ta:D4:.5"),
    ("Volta e meia vamos dar.", "vol:C5:.5 ta_e:A4:.5 mei:B4:.5 a:G4:.5 va:A4:.5 mos:F#4:.5 dar:G4:2"),
], acordes=["G", "G", "D", "G", "C", "D", "G", "G"], compasso=2)


def eventos(m):
    """[(linha, sílaba, midi, início_s, fim_s)] a contar da primeira nota."""
    b, t, out = 60 / m["bpm"], 0.0, []
    for i, (_, notas) in enumerate(m["linhas"]):
        for ev in notas.split():
            s, n, d = ev.split(":")
            d = float(d) * b
            if s != "-":
                out.append((i, s.replace("_", " "), midi(n), t, t + d))
            t += d
    return out, t
