import random

from companion.brain import corpo
from companion.brain.corpo import compile_move
from companion.brain.movimentos import KEEP, Body
from companion.brain.tags import parse_segment

WORDS = ("mão direita", "mão esquerda", "mãos", "cabeça", "tronco", "ombros", "quadril", "olhos", "dedo", "punho", "no queixo", "na nuca", "nas costas", "acima", "pra frente", "de lado",
         "esquerda", "direita", "balança", "bate", "gira", "treme", "acena", "fechados", "pisca", "muito", "devagar", "rápido", "3x", "9 vezes", "0.2s", "2s", "40s", "com coração", "segura flor",
         "depois", "depois", ",", ",", ",", "=", "xyz", '"Publicar"', "aponta", "abre e fecha", "volta", "agacha")


def test_no_description_makes_a_move_the_body_would_drop():
    """Movimento fora do contrato é ignorado no corpo sem ninguém ver: aqui é o único lugar em que isso aparece."""
    rng, made = random.Random(7), 0
    low = lambda name, i, top: corpo.LOWEST if name == "hips" and i == 1 else top
    for _ in range(3000):
        text = " ".join(rng.choice(WORDS) for _ in range(rng.randint(1, 16)))
        move = compile_move(text)
        if not move:
            continue
        made += 1
        at = [k["at"] for k in move["keys"]]
        assert 1 <= len(at) <= 12 and at == sorted(set(at)) and 0 <= at[0] and at[-1] <= move["seconds"] <= 12, text
        for key in move["keys"]:
            assert all(-low(name, i, top) <= v <= top for name, tops in corpo.LIMIT.items() if name in key for i, (v, top) in enumerate(zip(key[name], tops))), text
            for side in ("left", "right"):
                hand = key.get(side)
                assert hand is None or (hand["frame"] in ("chest", "head", "hips") and all(abs(v) < 0.6 for v in hand["wrist"]) and any(hand["points"]) and any(hand["palm"])), text
    assert made > 2000


def test_named_moves_survive_a_restart_and_never_reach_the_voice(tmp_path):
    sent = []
    body = Body(tmp_path / "movimentos.json", random.Random(1), sent.append)
    for raw in ("Vendeu! [corpo: dança da venda = punhos acima, quadril balança]", "[corpo: Dança da Venda = mãos acima, corpo pula]"):
        seg = parse_segment(raw)
        assert "corpo" not in seg.text and body.perform(seg)
    body = Body(tmp_path / "movimentos.json", random.Random(1), sent.append)
    assert body.repertoire.names == ["Dança da Venda"]
    assert body.perform(parse_segment("[corpo: dança da venda rápido 2x]")) and sent[-1]["name"] == "Dança da Venda" and sent[-1]["keys"]
    for n in range(80):
        body.repertoire.keep(f"m{n}", f"mão direita acima, {n}s")
    assert len(body.repertoire.items) == KEEP and "Dança da Venda" in [m["name"] for m in body.repertoire.items]
