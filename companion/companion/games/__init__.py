"""Os jogos dela. Quem fala o protocolo da Neuro entra pela porta de `neuro.py`, sem nada novo aqui; o Minecraft tem corpo próprio, em `remote/game.py`.

A jogada sai sozinha (`player.py`); o que ela diz nela sai pela voz de sempre, quando ela pode falar. A conversa só recebe nome, última jogada, opinião dela, falas e placar: nunca o texto cru do jogo."""

from __future__ import annotations

import asyncio
import json
import logging
import os
import random
import re
import time
from collections import deque
from pathlib import Path
from typing import Any, Callable

from ..brain.initiative import Trigger, line_key
from ..brain.llm import LLM, PiRpcLLM
from ..config import Config
from ..remote.bodies import Peer, tailscale_peer
from .neuro import NOTE, NeuroServer, Seat, clean
from .player import Choice, question, read, rules, spare, wrong

log = logging.getLogger("companion.games")
THINK_S = {"high": 7.0, "critical": 4.0}   # pressa que o jogo declarou
THINK_DEFAULT_S = 14.0     # depois disso sai uma jogada permitida qualquer: o jogo nunca espera mais que isso
THINKS, TRIES = 3, 12      # tentativas com o modelo, e no total, no mesmo pedido
THINKS_AN_HOUR = 500       # um jogo esquecido aberto não gasta a cota do dia
BREATH_S = 1.5             # o jogo costuma contar algo e logo pedir a jogada: uma resposta só
STIR_EVERY_S = 5.0         # entre duas vezes em que ela age sem o jogo ter pedido
TALK_EVERY_S = 18.0        # entre duas falas de jogada
FRESH_S, END_FRESH_S = 8.0, 30.0   # fala de lance velho não sai; a do fim espera a vez
ADVICE_S, ADVICE_MOVES = 600.0, 4
IDLE_S = 300.0
REST_S = 60.0              # o provedor recusou, ou falhou duas vezes seguidas: ela joga na reserva por um tempo, sem insistir no mesmo pedido
BLIP = re.compile(r"connection|ECONN|socket|overloaded|\b5\d\d\b", re.IGNORECASE)   # queda de rede: vale tentar de novo na mesma jogada
BACK_S = 60.0              # o jogo que recarrega continua como estava
ABOUT_GAMES = re.compile(r"\b(jog\w*|partida\w*|placar|revanche|ganh\w*|perd\w*|venc\w*|vit[óo]ria|derrota)\b", re.IGNORECASE)
RULES = ("você está jogando {name} no PC dele, de verdade. As jogadas saem sozinhas, em outra parte de você: não invente jogada nem diga que já fez. Só durante o jogo existem estas etiquetas, no começo da resposta: "
         "[jogo:dica vai na esquerda] quando ele sugere ou pede uma jogada, com o pedido dele; [jogo:pausar] quando ele manda parar de jogar; [jogo:jogar {name}] quando ele manda voltar ou trocar de jogo. "
         "Para isso, nunca [pc] nem [encaminhar]")


def pages() -> dict[str, tuple[str, Path]]:
    """Os jogos que vêm com ela: cada `paginas/*.html` é um, com o `<title>` como nome."""
    files = sorted(Path(__file__).with_name("paginas").glob("*.html"))
    return {m[1].strip(): (f.stem, f) for f in files if (m := re.search(r"<title>(.*?)</title>", f.read_text(encoding="utf-8")))}


class Games:
    def __init__(self, cfg: Config, minecraft=None, open_url: Callable[[str], None] = lambda url: None, allowed: Peer = tailscale_peer,
                 llm: LLM | None = None, clock: Callable[[], float] = time.monotonic, rng: random.Random | None = None):
        r = cfg.remote
        self.minecraft, self.open_url, self.clock, self.rng, self.user = minecraft, open_url, clock, rng or random.Random(), cfg.user_name
        self.llm = llm or PiRpcLLM(cfg.pi_command, cfg.model, rules(cfg.name, cfg.user_name), cfg.thinking, 30.0, spare=cfg.spare_model)
        self.pages = pages() if r.games_port else {}
        self.life = None   # `Life`
        self.server = NeuroServer(r.host, r.games_port, cfg.name, allowed, self._changed, {path: file for path, file in self.pages.values()}) if r.games_port else None
        self.address = f"http://{r.host}:{r.games_port}"
        self.scores = cfg.profile / "jogos.json"
        self.seats: list[Seat] = []
        self.seat: Seat | None = None    # o jogo em que ela está: um por vez
        self.paused = ""                 # o jogo que ele mandou parar
        self._opening = ""               # o que ela abriu na tela dele e ainda não ligou
        self._gone: dict[str, tuple[float, Seat]] = {}
        self._advice: tuple[str, float, int] | None = None   # o que ele disse, quando, e quantas jogadas ela fez depois
        self._line: tuple[str, float] | None = None          # a fala pronta, e até quando vale
        self._told_at = self._stir_at = float("-inf")
        self.lines: deque[str] = deque(maxlen=4)
        self._moves = 0                  # desde o último fim de partida
        self._thinks: deque[float] = deque()
        self._rest_until = float("-inf")
        self._failed = False             # a última chamada ao modelo caiu
        self._thinking: asyncio.Task | None = None
        self._player: asyncio.Task | None = None
        self._wake = asyncio.Event()

    # --- vida -----------------------------------------------------------
    async def start(self) -> None:
        if not self.server:
            return
        try:
            await self.server.start()
        except OSError as exc:
            log.error("sem jogos: a porta não abriu (%s)", exc)
            self.pages = {}
            return
        self._player = asyncio.create_task(self._play())

    async def close(self) -> None:
        if self.minecraft:
            await self.minecraft.close()
        for task in (self._player, self._thinking):
            if task:
                task.cancel()
        if self.server:
            await self.server.close()
        await self.llm.close()

    # --- o que a conversa vê e pede ---------------------------------------
    def links(self, board: list[dict[str, str]]) -> list[dict[str, str]]:
        """Os jogos que vêm com ela entram nas telas do quadro: `[abrir:Lig 4]` já funciona, sem etiqueta nova."""
        mine = [{"name": title, "url": f"{self.address}/{path}"} for title, (path, _) in self.pages.items()]
        return [*(x for x in board if x not in mine), *mine]

    def context(self, text: str = "") -> list[str]:
        out = self.minecraft.context() if self.minecraft else []
        if self.seat:
            now = {"jogo": self.seat.name, "parado a pedido dele": self._stopped, "a sua última jogada": self.seat.last, "quem está ganhando, na sua opinião": self.seat.standing, "o que você falou no jogo": list(self.lines),
                   "outros jogos abertos": [s.name for s in self.seats if s.name != self.seat.name]}
            out += [RULES.format(name=self.seat.name), f"o jogo agora (dados): {json.dumps({k: v for k, v in now.items() if v}, ensure_ascii=False)}"]
        elif self.pages and ABOUT_GAMES.search(text):
            out.append(f"nenhum jogo aberto agora. Você joga de verdade com ele: {', '.join(self.pages)}. Se ele quer jogar um desses, comece com a etiqueta [jogo:jogar {next(iter(self.pages))}], que abre o jogo na tela dele")
        if self.seat or ABOUT_GAMES.search(text):
            names = [self.seat.name] if self.seat else list(self._scores())[-3:]
            out += [f"placar de vocês (lembrança): {name}: {line}" for name in names if (line := self._score(name))]
        return out

    def news(self, may_talk: bool = True) -> Trigger | None:
        """Notícia do Minecraft ou a fala pronta de uma jogada. Se ela não pode falar agora, a fala se perde: lance velho não tem graça."""
        if self.minecraft and (told := self.minecraft.news()):
            return told
        if not self._line or (self.seat and self.seat.someone_speaks):
            return None
        (line, until), self._line = self._line, None
        if not may_talk or self.clock() > until:
            return None
        self._told_at = self.clock()
        self.lines.append(clean(re.sub(r"\[[^\]]*\]", "", line)))
        return Trigger("play", line)

    def spoke(self, cancelled: bool) -> None:
        """Há jogo que espera ela terminar de falar."""
        if self.seat:
            self.seat.send({"command": "speech_finished", "data": {"isFinal": True, **({"cancelled": True, "reason": "interrupted"} if cancelled else {})}})

    async def order(self, words: str) -> str | None:
        """O que veio em `[jogo:...]`. Devolve a frase a dizer quando não dá."""
        verb, _, rest = words.strip().partition(" ")
        if verb == "dica" and self.seat:
            self._advice = (clean(rest, 200), self.clock(), 0)
            self._forget_thought()   # se já pensava na jogada, pensa de novo com o conselho
            if self.seat.actions and not self.seat.force:
                self.seat.stirred = self.clock()
            self._wake.set()
        elif verb == "pausar" and self.seat:
            self.paused = self.seat.name
            self._forget_thought()
        elif verb == "jogar" and (self.seat or line_key(rest) in map(line_key, self.pages)):
            wanted = next((s for s in self.seats if line_key(s.name) == line_key(rest)), None)
            if not wanted and (page := next((p for title, (p, _) in self.pages.items() if line_key(title) == line_key(rest)), None)) is not None:
                self._opening = line_key(rest)   # quando ele ligar, é nele que ela joga
                self.open_url(f"{self.address}/{page}")
                return None
            if not wanted and line_key(rest):
                return "[confused] Esse jogo não está aberto aqui."
            self.paused = ""
            self._sit(wanted or self.seat)
        elif self.minecraft:
            return await self.minecraft.order(words)
        else:
            return "[confused] Não tem jogo aberto para mim agora."
        return None

    # --- os jogos que entram e saem ----------------------------------------
    def _changed(self, seat: Seat, command: str) -> None:
        if not command:
            if seat in self.seats:
                self.seats.remove(seat)
                self._gone = {**dict(list(self._gone.items())[-7:]), seat.name: (self.clock(), seat)}
                log.info("%s saiu", seat.name)
                if seat is self.seat:
                    self._sit(next(iter(self.seats[::-1]), None))
            return
        if seat not in self.seats:
            self.seats.append(seat)
            log.info("%s entrou", seat.name)
            at, before = self._gone.pop(seat.name, (float("-inf"), None))
            if before:   # o que ela sabia do jogo sobrevive à queda
                seat.notes.extendleft(list(before.notes)[::-1][:seat.notes.maxlen - len(seat.notes)])
                seat.last, seat.standing = before.last, before.standing
            if self.paused == seat.name and self.clock() - at > BACK_S:
                self.paused = ""
            if not self.seat or self.seat.name == seat.name or line_key(seat.name) == self._opening:
                self._opening = ""
                self._sit(seat)
        if seat is self.seat:
            if command in ("actions/force", "startup"):
                self._forget_thought()   # pedido novo: o que ela pensava já não serve
            self._wake.set()

    def _sit(self, seat: Seat | None) -> None:
        if seat is not self.seat:
            self._forget_thought()
            self.seat, self._advice, self._moves = seat, None, 0
        self._wake.set()

    def _forget_thought(self) -> None:
        if self._thinking:
            self._thinking.cancel()

    @property
    def _stopped(self) -> bool:
        return bool(self.seat) and self.paused == self.seat.name

    # --- jogar ---------------------------------------------------------------
    async def _play(self) -> None:
        while True:
            try:
                await asyncio.wait_for(self._wake.wait(), IDLE_S)
            except asyncio.TimeoutError:
                if not self.seats:
                    await self.llm.close()   # sem jogo aberto, o processo do modelo não ocupa memória
                continue
            self._wake.clear()
            try:
                if self.seat and not self._stopped:
                    await self._turn(self.seat)
            except Exception:
                log.exception("a jogada falhou")

    def _due(self, seat: Seat) -> bool:
        """Sem pedido do jogo, ela reage ao que ele contou, com intervalo."""
        wait = max(seat.stirred + BREATH_S, self._stir_at + STIR_EVERY_S) - self.clock()
        if seat.stirred and wait > 0:
            asyncio.get_running_loop().call_later(wait, self._wake.set)
        return bool(seat.stirred) and wait <= 0

    async def _turn(self, seat: Seat) -> None:
        force = seat.force
        if not force:
            if not self._due(seat):
                return
            self._stir_at = self.clock()
        stirred, seat.stirred = seat.stirred, 0.0
        began = self.clock()
        deadline = began + (THINK_S.get(force["priority"], THINK_DEFAULT_S) if force else THINK_DEFAULT_S)
        refused: list[tuple[str, Any, str]] = []
        thinks = 0
        for _ in range(TRIES):
            options = {n: a for n, a in seat.actions.items() if not force or n in force["names"]}
            if force and not options:
                seat.force = None   # as ações do pedido já saíram: a especificação manda ignorá-lo
                return
            choice, advice = None, self._advice
            if thinks < THINKS and deadline - self.clock() > 1:
                thinks += 1
                choice = await self._think(seat, force, options, refused, deadline - self.clock())
                if seat.force is not force or seat is not self.seat or self._stopped:
                    seat.stirred = seat.stirred or stirred   # o que o jogo contou ainda não teve resposta
                    return   # mudou enquanto ela pensava; quem mudou já a chamou de novo
                if self._advice is not advice and thinks < THINKS:
                    continue   # ele deu um conselho no meio: vale o conselho
            if choice:
                seat.standing = choice.standing or seat.standing
                if not stirred or not self._moves:
                    choice.end = None   # ela já cantava a vitória na própria jogada: só vale o fim que o jogo contou, uma vez por partida
                if choice.end:
                    self._ended(seat, choice.end)
            if not force and not (choice and choice.name):
                if choice:
                    self._say(choice)
                return
            if choice and choice.name:
                why = "essa ação não existe agora" if choice.name not in options or choice.name not in seat.actions else wrong(options[choice.name]["schema"], choice.data)
                if why:
                    refused.append((choice.name[:100], choice.data, why))
                    log.info("%s: jogada inválida do modelo (%s)", seat.name, why)
                    continue
                name, data = choice.name, choice.data
            elif choice or thinks < THINKS and deadline - self.clock() > 1:
                continue   # veio sem ação, ou não deu para ler: pergunta de novo
            else:
                name, data = spare({n: a for n, a in options.items() if n in seat.actions} or options, refused, self.rng)
            if name not in seat.actions:
                continue
            ok, message = await seat.act(name, data)
            log.info("%s: %s em %.1f s (%s, %s)", seat.name, clean(name), self.clock() - began, "modelo" if choice else "reserva", {True: "valeu", False: "recusada", None: "sem resposta"}[ok])
            if ok:
                self._moved(seat, force, name, data, message)
                if choice:
                    self._say(choice)
                return
            if ok is None:
                break   # o jogo não respondeu a tempo: o pedido caducou
            refused.append((name, data, message or "o jogo não aceitou"))
            if not force:
                seat.notes.append(f"o jogo recusou {name}: {message}"[:NOTE])
                return
            if seat.force is not force:
                return
        if seat.force is force:
            seat.force = None

    async def _ask(self, prompt: str) -> Choice | None:
        await self.llm.new_session()
        return read("".join([chunk async for chunk in self.llm.stream(prompt)]))

    async def _think(self, seat: Seat, force: dict[str, Any] | None, options: dict[str, dict[str, Any]], refused: list, seconds: float) -> Choice | None:
        """A resposta do modelo, ou nada: demorou, falhou, perdeu o sentido ou a conta da hora acabou."""
        now = self.clock()
        while self._thinks and now - self._thinks[0] > 3600:
            self._thinks.popleft()
        if len(self._thinks) >= THINKS_AN_HOUR or now < self._rest_until:
            return None
        self._thinks.append(now)
        extra = []
        if self._advice and now - self._advice[1] < ADVICE_S and self._advice[2] < ADVICE_MOVES:
            extra.append(f"## {self.user or 'Ele'} aconselhou há {int(now - self._advice[1])} s, e você jogou {self._advice[2]} vezes desde então\n{json.dumps(self._advice[0], ensure_ascii=False)}")
        if score := self._score(seat.name):
            extra.append(f"## Placar contra {self.user or 'ele'}\n{score}")
        if self.lines:
            extra.append(f"## Suas últimas falas\n{json.dumps(list(self.lines), ensure_ascii=False)}")
        talk = not (force and (force["silent"] or force["priority"] in THINK_S)) and now - self._told_at >= TALK_EVERY_S or not force
        self._thinking = task = asyncio.create_task(self._ask(question(seat, force, options, refused, extra, talk)))
        task.add_done_callback(lambda t: t.cancelled() or t.exception())
        done, _ = await asyncio.wait({task}, timeout=seconds)
        self._thinking = None
        if not done:
            task.cancel()
            log.warning("%s: o modelo não decidiu em %.0f s", seat.name, seconds)
        elif not task.cancelled() and task.exception():
            log.warning("%s: o modelo falhou: %s", seat.name, task.exception())
            if self._failed or not BLIP.search(str(task.exception())):
                self._rest_until = self.clock() + REST_S
            self._failed = True
        elif not task.cancelled():
            self._failed = False
        return task.result() if done and not task.cancelled() and not task.exception() else None

    def _moved(self, seat: Seat, force: dict[str, Any] | None, name: str, data: dict[str, Any], message: str) -> None:
        self._moves += 1
        if self._advice:
            self._advice = (*self._advice[:2], self._advice[2] + 1)
        if force and not force["ephemeral"] and 0 < len(force["state"]) <= NOTE:
            seat.notes.append(force["state"])
        seat.last = clean(f"{name} {json.dumps(data, ensure_ascii=False) if data else ''}")
        seat.notes.append(f"você fez {name} {json.dumps(data, ensure_ascii=False) if data else ''} {message}"[:NOTE])

    # --- falar e lembrar -------------------------------------------------------
    def _say(self, choice: Choice) -> None:
        if choice.line and (choice.end or self.clock() - self._told_at >= TALK_EVERY_S):
            self._line = (choice.line, self.clock() + (END_FRESH_S if choice.end else FRESH_S))

    def _scores(self) -> dict[str, Any]:
        try:
            data = json.loads(self.scores.read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else {}
        except (OSError, ValueError):
            return {}

    def _score(self, name: str) -> str:
        s = self._scores().get(name)
        if not s:
            return ""
        games = f"você ganhou {s['ganhei']}, ele ganhou {s['perdi']}, empates {s['empatei']}. " if s["ganhei"] + s["perdi"] + s["empatei"] else ""
        return f"{games}Da última vez, em {s['quando']}: {s['lembrar']}"

    def _ended(self, seat: Seat, end: dict[str, str]) -> None:
        """O fim da partida vira uma linha de memória e, contra ele, conta no placar."""
        self._moves = 0
        scores = self._scores()
        mine = {"ganhei": 0, "perdi": 0, "empatei": 0, **scores.pop(seat.name, {}), "quando": time.strftime("%d/%m"), "lembrar": end["lembrar"]}
        if end["contra"] == "ele":
            mine[end["resultado"]] += 1
        tmp = self.scores.with_suffix(".tmp")
        self.scores.parent.mkdir(parents=True, exist_ok=True)
        tmp.write_text(json.dumps({**dict(list(scores.items())[-19:]), seat.name: mine}, ensure_ascii=False, indent=1), encoding="utf-8")
        os.replace(tmp, self.scores)
        log.info("%s: %s contra %s", seat.name, end["resultado"], end["contra"])
        if self.life and end["resultado"] != "empatei":
            self.life.feel("ganhou" if end["resultado"] == "ganhei" else "perdeu")
            if end["resultado"] == "ganhei":
                self.life.remember("jogo", f"Minha primeira vitória no {seat.name}")
