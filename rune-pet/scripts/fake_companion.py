#!/usr/bin/env python3
"""Fake companion for the pet: a scripted ~20 s conversation speaking companion/PROTOCOL.md.

  python fake_companion.py serve [--port 47800] [--loop]   # TCP server the pet connects to
  python fake_companion.py serve --remote                  # remote body: board, voice (a tone), heard, stop
  python fake_companion.py serve --remote --mute           # the same with a silent voice
  python fake_companion.py emit talk-20s.jsonl [--lead 2]  # timestamped stream for --companion-replay

`serve` and `emit` play the same script. The mouth is streamed at 30 Hz with a syllable-like envelope
and a cycling vowel, like a real lip-sync feed. Lines the pet sends are printed, except the
microphone and the text he types: only their sizes. Nothing is stored.
Standard library only.
"""
import argparse
import array
import base64
import json
import math
import socket
import sys
import threading
import time

MOUTH_HZ = 30.0
VOWELS = ["aa", "ih", "ou", "ee", "oh"]


def mouth_frames(t0, duration, seed, hz=MOUTH_HZ):
    """Mouth messages at `hz` over [t0, t0 + duration): syllables of ~0.17 s, a vowel each."""
    out = []
    n = int(duration * hz)
    for i in range(n):
        t = i / hz
        syllable = int(t / 0.17)
        phase = (t % 0.17) / 0.17
        level = math.sin(math.pi * phase) ** 0.7 * (0.55 + 0.4 * ((syllable * 7 + seed) % 5) / 4)
        vowel = VOWELS[(syllable * 3 + seed) % 5]
        msg = {"t": "mouth", vowel: round(level, 3)}
        if (syllable + seed) % 4 == 0:
            msg[VOWELS[(syllable + 1) % 5]] = round(level * 0.3, 3)
        out.append((t0 + t, msg))
    return out


def script():
    """The conversation as sorted (seconds, message) pairs, 20 s long."""
    ev = []

    def at(when, **m):
        ev.append((when, m))

    at(0.0, t="state", listening=True)
    at(2.0, t="gesture", name="nod")
    at(3.0, t="state", listening=False, thinking=True)
    # 1: friendly greeting.
    at(4.5, t="say", id="u1", text="Oi! Eu sou a Pi. Agora consigo falar com você de verdade.", emotion="happy")
    at(4.5, t="state", thinking=False, speaking=True)
    at(5.0, t="gesture", name="wave")
    ev += mouth_frames(4.7, 3.6, 1)
    at(8.4, t="end", id="u1")
    at(8.4, t="state", speaking=False)
    # 2: smug, longer text that has to scroll.
    at(9.5, t="say", id="u2", text="Eu avisei que ia dar certo. Os testes passaram de primeira, o build ficou verde e ninguém precisou abrir o depurador. Mais um para a conta.", emotion="smug")
    at(9.5, t="state", speaking=True)
    at(11.0, t="gesture", name="tilt")
    ev += mouth_frames(9.7, 6.0, 2)
    at(15.8, t="end", id="u2")
    at(15.8, t="state", speaking=False)
    # 3: embarrassed, short.
    at(16.8, t="say", id="u3", text="Ah... não precisa elogiar tanto.", emotion="embarrassed")
    at(16.8, t="state", speaking=True)
    at(17.4, t="gesture", name="shake")
    ev += mouth_frames(17.0, 2.2, 3)
    at(19.3, t="end", id="u3")
    at(19.3, t="state", speaking=False)
    at(20.0, t="emotion", name="neutral", intensity=0.0)
    ev.sort(key=lambda p: p[0])
    return ev


RATE = 24000
VOICE_HZ = 60  # mouth frames inside a sentence
VOLUME = 2500


def audio(id, seconds, freq, silent=False):
    """One sentence: a tone that opens and closes with the mouth."""
    mouth = []
    for _, m in mouth_frames(0.0, seconds, len(id), VOICE_HZ):
        mouth.append([m.get(v, 0.0) for v in VOWELS])
    pcm = array.array("h", (
        int(VOLUME * max(mouth[min(int(i / RATE * VOICE_HZ), len(mouth) - 1)]) * math.sin(2 * math.pi * freq * i / RATE))
        for i in range(int(seconds * RATE))))
    return {"t": "audio", "id": id, "rate": RATE, "fps": VOICE_HZ, "seconds": seconds, "mouth": mouth,
            "pcm": "" if silent else base64.b64encode(pcm.tobytes()).decode()}


def remote_script():
    """What a remote companion sends: a board, two sentences, one cut by `stop`, one played by another body."""
    board = {"t": "board", "state": "trabalhando", "title": "Corrigir a fila de e-mails do painel", "step": "rodando os testes",
             "agents": [{"name": "revisor", "task": "revisar o PR da fila", "step": ""}, {"name": "testes", "task": "suíte de integração", "step": ""}],
             "pending": 0, "said": "", "panel": "http://127.0.0.1:9/"}
    full = {**board, "state": "esperando", "pending": 2,
            "todo": [
                {"id": "a1", "key": "k1", "what": "Publicar a versão 1.4 do painel?", "next": "Os testes passaram. Publicar leva dois minutos e dá para voltar.",
                 "choices": ["Publica agora", "Espera até amanhã"]},
                {"id": "a2", "key": "k2", "what": "Conferir a nota do contador", "next": "", "choices": []}],
            "today": {"figures": [{"label": "PRs", "value": 7, "tone": "good"}, {"label": "falhas", "value": 1, "tone": "bad"}, {"label": "tarefas", "value": "12/15", "tone": ""}],
                      "note": "A única falha já tem conserto a caminho."},
            "quota": [{"name": "principal", "used": 42}, {"name": "reserva", "used": 81}],
            "hands": {"task": "Baixar a nota do contador", "step": "abrindo o site"},
            "links": [{"name": "Painel", "url": "http://127.0.0.1:9/"}, {"name": "Métricas", "url": "http://127.0.0.1:9/m"}]}
    say = lambda id, text, emotion: {"t": "say", "id": id, "text": text, "emotion": emotion}
    return [
        (0.0, board),
        (2.0, say("r1", "Oi! Agora a minha voz vem de outra máquina.", "happy")),
        (2.0, audio("r1", 2.5, 330)),
        (4.5, audio("r2", 2.0, 392)),
        (6.6, {"t": "end", "id": "r1"}),
        (8.0, {"t": "heard", "text": "e agora, o que você está fazendo?"}),
        (10.0, say("r3", "Esta frase é cortada no meio porque você falou por cima.", "smug")),
        (10.0, audio("r3", 6.0, 262)),
        (12.0, {"t": "stop"}),
        (12.0, {"t": "end", "id": "r3"}),
        (14.0, say("r4", "Esta sai em outro corpo, aqui só a boca se mexe.", "relaxed")),
        (14.0, audio("r4", 3.0, 330, silent=True)),
        (17.0, {"t": "end", "id": "r4"}),
        (19.0, {**full, "said": "Preciso de duas respostas suas."}),
        (22.0, {"t": "open", "url": "http://127.0.0.1:9/outro"}),   # not in the board: must be ignored
        (45.0, {**board, "state": "sem-sinal"}),
        (50.0, {**board, "state": "livre", "title": "", "step": "", "agents": []}),
    ]


def emit(path, lead):
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        for t, m in script():
            f.write(json.dumps({"at": round(t + lead, 3), **m}, separators=(",", ":")) + "\n")


def describe(line):
    try:
        m = json.loads(line)
    except ValueError:
        return f"{len(line)} bytes (blank or invalid)"
    if m.get("t") == "mic":
        return f"mic{' to_her' if m.get('to_her') else ''}: {len(base64.b64decode(m['pcm']))} bytes at {m['rate']} Hz"
    if m.get("t") == "text":
        return f"text: {len(m['text'].encode())} bytes"
    return line.decode("utf-8", "replace")


def answer(conn, line):
    """Every `act` works after a second; the item leaves the board two seconds later."""
    m = json.loads(line) if b'"act"' in line else {}
    if m.get("t") != "act":
        return
    send = lambda msg: conn.sendall((json.dumps(msg, separators=(",", ":")) + "\n").encode())
    board = next(b for _, b in remote_script() if "todo" in b)
    DECIDED.add(m["id"])
    time.sleep(1.0)
    send({"t": "acted", "id": m["id"], "ok": True, "text": "Entregue. Ela já está cuidando disso."})
    time.sleep(2.0)
    left = [t for t in board["todo"] if t["id"] not in DECIDED]
    send({**board, "todo": left, "pending": len(left)})


DECIDED = set()


def reader(conn):
    buf = b""
    while True:
        try:
            chunk = conn.recv(4096)
        except OSError:
            return
        if not chunk:
            return
        buf += chunk
        while b"\n" in buf:
            line, buf = buf.split(b"\n", 1)
            print(f"{time.monotonic():.2f} pet ->", describe(line), flush=True)
            threading.Thread(target=answer, args=(conn, line), daemon=True).start()


def serve(port, loop, script):
    srv = socket.socket()
    srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    srv.bind(("127.0.0.1", port))
    srv.listen(1)
    print(f"fake companion on 127.0.0.1:{port}", flush=True)
    while True:
        conn, _ = srv.accept()
        print("pet connected", flush=True)
        threading.Thread(target=reader, args=(conn,), daemon=True).start()
        try:
            while True:
                start = time.monotonic()
                for t, m in script():
                    wait = start + t - time.monotonic()
                    if wait > 0:
                        time.sleep(wait)
                    print(f"{time.monotonic():.2f} -> {m['t']}", flush=True) if m["t"] != "mouth" else None
                    conn.sendall((json.dumps(m, separators=(",", ":")) + "\n").encode())
                if not loop:
                    time.sleep(2.0 if script is not remote_script else 30.0)
                    break
        except OSError:
            print("pet disconnected", flush=True)
            continue
        conn.close()
        if not loop:
            return


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("serve")
    s.add_argument("--port", type=int, default=47800)
    s.add_argument("--loop", action="store_true")
    s.add_argument("--remote", action="store_true", help="play the remote-body script")
    e = sub.add_parser("emit")
    e.add_argument("path")
    e.add_argument("--lead", type=float, default=0.0, help="seconds of quiet before the script starts")
    s.add_argument("--mute", action="store_true", help="the voice of --remote is silence; the mouth still moves")
    a = ap.parse_args()
    if getattr(a, "mute", False):
        global VOLUME
        VOLUME = 0
    if a.cmd == "serve":
        serve(a.port, a.loop, remote_script if a.remote else script)
    else:
        emit(a.path, a.lead)


if __name__ == "__main__":
    sys.exit(main())
