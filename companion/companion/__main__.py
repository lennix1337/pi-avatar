"""`python -m companion`: sobe o servidor do pet, o cérebro e a voz (ou o chat digitado com --text)."""

from __future__ import annotations

import argparse
import asyncio
import importlib
import json
import logging
import sys
import time
from pathlib import Path
from urllib.parse import urlsplit

from .app import FILLERS, Companion
from .brain import persona
from .brain.initiative import NEAR_S
from .brain.llm import LLM, FakeLLM, PiRpcLLM
from .brain.memory import SUMMARIZER_SYSTEM, Memory
from .config import Config, ConfigError, load_config
from .fakevoice import FakeVoice
from .server import PetServer
from .voiceapi import VoiceIO


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="companion", description="Companion do Pi Avatar (cérebro + voz + servidor do pet).")
    p.add_argument("--text", action="store_true", help="conversa digitada no terminal, sem microfone nem áudio")
    p.add_argument("--remote", action="store_true", help="cérebro e voz aqui, corpos (painel, pet) em outras máquinas")
    p.add_argument("--config", help="arquivo companion.json (padrão: %%APPDATA%%/pi-avatar/companion.json)")
    p.add_argument("--state-file", help="JSON do harness (ciRed, merged, workers, waitingOperator, idleMinutes)")
    p.add_argument("--port", type=int, help="porta TCP do servidor do pet (padrão 47800)")
    p.add_argument("--model", help="modelo do Pi, ex.: anthropic/haiku")
    p.add_argument("--name", help="nome da companheira")
    p.add_argument("--profile-dir", help="pasta de perfil (config e memória); padrão %%APPDATA%%/pi-avatar")
    p.add_argument("--no-initiative", action="store_true", help="não fala sozinha")
    p.add_argument("--fake-llm", action="store_true", help="respostas de mentira, sem chamar o Pi")
    p.add_argument("--instant", action="store_true", help="a fala digitada não demora (sem tempo de voz simulado)")
    p.add_argument("--doctor", action="store_true", help="confere pi, porta, extra de voz e dispositivos de áudio e sai")
    p.add_argument("-v", "--verbose", action="store_true")
    return p


def make_llms(cfg: Config, fake: bool) -> tuple[LLM, LLM | None]:
    if fake:
        return FakeLLM(), FakeLLM()
    chat = PiRpcLLM(cfg.pi_command, cfg.model, persona.load_persona(cfg), cfg.thinking, cfg.llm_timeout_s, spare=cfg.spare_model, long_cache=True)
    summarizer = PiRpcLLM(cfg.pi_command, cfg.summarizer_model or cfg.model, SUMMARIZER_SYSTEM, "off", 90.0, spare=cfg.spare_model)
    return chat, summarizer


def create_voice(cfg: Config, text: bool = False, instant: bool = False) -> VoiceIO:
    """A voz real (padrão); o modo digitado (FakeVoice) com --text ou `"text_mode": true` no companion.json."""
    if text or cfg.text_mode:
        return FakeVoice(realtime=not instant)
    try:
        module = importlib.import_module("companion.voice")
    except ImportError as exc:
        sys.exit(f"Voz real indisponível ({exc}). Instale o extra: uv sync --extra voice (ou use --text).")
    return module.create_voice(cfg.voice)


# As portas do painel, as mesmas de `DESTE_PAINEL` em web/src/rika.js: só as telas dele o painel abre.
PANEL_PORTS = (8723, 8725)


def open_url_on(server, url: str) -> None:
    """O pet abre no navegador do PC. Uma tela do painel abre no painel que ele olha; sem pet, no corpo que houver."""
    home = server.home if server.home in server.bodies else None
    pet = max((b for b in server.bodies if b.kind == "pet"), key=lambda b: b.used_at, default=None)
    if home and home.kind == "painel" and urlsplit(url).port in PANEL_PORTS:
        target = home
    else:
        target = pet or home or server.last_used
    if target:
        target.send_json({"t": "open", "url": url})


def create_remote(cfg: Config):
    from .brain.avisos import Avisos
    from .games import Games
    from .remote.bodies import BodyServer
    from .remote.diary import Diary
    from .remote.instant import Instant
    from .remote.eyes import Eyes
    from .remote.game import Game
    from .remote.hands import Hands
    from .remote.openers import openers
    from .remote.natural import NaturalVoice
    from .remote.neural import NeuralVoice
    from .remote.speech import SileroOnnx, Speech
    from .remote.voice import RemoteVoice
    from .remote.wake import load_name
    from .remote.work import Work

    r = cfg.remote
    hands = Hands(cfg.pi_command, r.hands_model, r.hands_extensions, r.hands_host, lambda: work.refresh()) if r.hands_host else None
    work = Work(r.board_url, r.assistant_file, Diary(r.profile_dir) if r.profile_dir else None, hands)
    token = json.loads(Path(r.assistant_file).read_text(encoding="utf-8"))["token"]
    server = BodyServer(r.host, cfg.port, r.ws_port, token)
    look = cfg.profile / "personagem"   # a escolha vale em todos os corpos, também depois de um reinício
    server.on_look = lambda name: look.write_text(name, encoding="utf-8")
    server.greeting = lambda: [*([{"t": "look", "name": look.read_text(encoding="utf-8")}] if look.exists() else []), *([work.for_body(), work.crew.message] if work.board else [])]
    work.on_change = server.broadcast
    work.who = lambda: look.read_text(encoding="utf-8").strip() if look.exists() else "neve"

    def open_url(url: str) -> None:
        open_url_on(server, url)

    work.open_url = open_url
    work.instant = Instant(server)
    if r.eyes_model:
        work.eyes = Eyes(server, cfg.pi_command, r.eyes_model)
        server.on_glance = work.eyes.shown
    if r.game_server or r.games_port:
        work.game = Games(cfg, Game(r.game_server, cfg.name) if r.game_server else None, lambda url: work.open_url(url))
    work.day_file = cfg.profile / "dia"
    work.avisos = Avisos(cfg.profile / "avisos.json")
    work.at_panel = lambda: any(b.kind == "painel" and b.used_at and time.monotonic() - b.used_at < NEAR_S for b in server.bodies)
    work.screen = lambda: server.last_used.screen if server.last_used else ""
    deciding: set[asyncio.Task] = set()

    async def decide(body, msg) -> None:
        body.send_json(await work.decide(msg))

    def on_act(body, msg) -> None:
        task = asyncio.create_task(decide(body, msg))
        deciding.add(task)
        task.add_done_callback(deciding.discard)

    server.on_act = on_act
    voice = RemoteVoice(server, Speech(r.voice, r.steps, r.threads, NeuralVoice(r.neural_voice, r.pitch, r.rate) if r.neural_voice else None, openers(cfg.user_name)), SileroOnnx, FILLERS, tuple(r.names),
                       NaturalVoice(r.natural_voice, FILLERS) if r.natural_voice else None, load_name(cfg.profile / "voz"), r.name_by_sound)
    before = server.greeting
    server.greeting = lambda: [*before(), voice.attending()]
    return voice, server, work


async def _stdin_loop(voice: FakeVoice, name: str) -> None:
    loop = asyncio.get_running_loop()
    print(f"{name} está no ar. Digite e dê Enter; /sair encerra.", flush=True)
    while True:
        line = await loop.run_in_executor(None, sys.stdin.readline)
        if not line or line.strip() in ("/sair", "/quit"):
            voice.finish()
            return
        voice.feed(line)


async def amain(args: argparse.Namespace) -> None:
    cfg = load_config(args.config if args.config else (Path(args.profile_dir) / "companion.json" if args.profile_dir else None))
    if args.profile_dir:
        cfg.profile_dir = args.profile_dir
    if args.port:
        cfg.port = args.port
    if args.model:
        cfg.model = args.model
    if args.name:
        cfg.name = args.name
    if args.no_initiative:
        cfg.initiative.enabled = False
    llm, summarizer = make_llms(cfg, args.fake_llm)
    memory = Memory(cfg.memory_dir / "default.json", cfg.history_window, cfg.summarize_after)
    if args.remote:
        voice, server, work = create_remote(cfg)
    else:
        voice, server, work = create_voice(cfg, args.text, args.instant), PetServer(cfg.host, cfg.port), None
    harness = Path(args.state_file) if args.state_file else None
    companion = Companion(cfg, llm, voice, server, memory, summarizer, harness, work=work)
    if work:
        server.on_halt = companion.halt
        said = server.greeting
        server.greeting = lambda: [*said(), *companion.life.hello()]
        if work.game:
            work.game.life = companion.life
        server.on_did = lambda msg: companion.body.did(msg) or work.instant.done(msg)
        work.shorten = summarizer.complete if summarizer else None
    reader = asyncio.create_task(_stdin_loop(voice, cfg.name)) if isinstance(voice, FakeVoice) else None
    try:
        await companion.run()
    finally:
        if reader:
            reader.cancel()


def _doctor(args: argparse.Namespace) -> int:
    from .doctor import render, run_checks

    cfg = load_config(args.config if args.config else (Path(args.profile_dir) / "companion.json" if args.profile_dir else None))
    if args.port is not None:
        cfg.port = args.port
    if args.text:
        cfg.text_mode = True
    checks = run_checks(cfg)
    print(render(checks))
    return 0 if all(c.ok for c in checks) else 1


def main() -> None:
    args = build_parser().parse_args()
    try:
        if args.doctor:
            sys.exit(_doctor(args))
        logging.basicConfig(level=logging.DEBUG if args.verbose else logging.INFO if args.remote else logging.WARNING, format="%(asctime)s %(name)s %(message)s")
        try:
            asyncio.run(amain(args))
        except KeyboardInterrupt:
            pass
    except ConfigError as exc:
        print(f"Configuração inválida: {exc}", file=sys.stderr)
        sys.exit(2)


if __name__ == "__main__":
    main()
