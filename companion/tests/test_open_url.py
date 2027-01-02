"""Roteamento de `open` para o corpo ativo (`home`) com fallback para `last_used`."""

from __future__ import annotations

import json
from pathlib import Path

from companion.__main__ import open_url_on
from companion.brain.llm import FakeLLM
from companion.config import Config
from companion.games import Games
from companion.remote.bodies import Body, BodyServer
from companion.remote.work import Work


def _make_body(kind: str, used_at: float = 0.0) -> tuple[Body, list[dict]]:
    sent: list[dict] = []
    body = Body(lambda text: sent.append(json.loads(text)), lambda: 0, lambda: None)
    body.kind = kind
    body.used_at = used_at
    return body, sent


def test_open_url_delivers_to_panel_only_session():
    server = BodyServer("127.0.0.1", 0, 0, "tok")
    panel, panel_sent = _make_body("painel", used_at=10.0)
    server.bodies.append(panel)
    server.home = panel

    open_url_on(server, "https://example.test:8725/quadro")

    assert panel_sent == [{"t": "open", "url": "https://example.test:8725/quadro"}]


def test_open_url_falls_back_to_last_used_when_home_unset_during_settle():
    server = BodyServer("127.0.0.1", 0, 0, "tok")
    panel, panel_sent = _make_body("painel", used_at=10.0)
    server.bodies.append(panel)
    server.home = None

    open_url_on(server, "https://example.test:8725/quadro")

    assert panel_sent == [{"t": "open", "url": "https://example.test:8725/quadro"}]


def test_open_url_delivers_to_focused_panel_when_pet_also_connected():
    server = BodyServer("127.0.0.1", 0, 0, "tok")
    pet, pet_sent = _make_body("pet", used_at=20.0)
    panel, panel_sent = _make_body("painel", used_at=10.0)
    server.bodies.extend([pet, panel])
    server.home = panel

    open_url_on(server, "https://example.test:8725/quadro")

    assert panel_sent == [{"t": "open", "url": "https://example.test:8725/quadro"}]
    assert pet_sent == []


def test_open_url_outside_the_panel_goes_to_the_pc_even_when_panel_focused():
    server = BodyServer("127.0.0.1", 0, 0, "tok")
    pet, pet_sent = _make_body("pet", used_at=5.0)
    panel, panel_sent = _make_body("painel", used_at=15.0)
    server.bodies.extend([pet, panel])
    server.home = panel

    open_url_on(server, "https://example.test/artigo")

    assert pet_sent == [{"t": "open", "url": "https://example.test/artigo"}]
    assert panel_sent == []


def test_open_url_delivers_to_pet_when_panel_unfocused():
    server = BodyServer("127.0.0.1", 0, 0, "tok")
    pet, pet_sent = _make_body("pet", used_at=5.0)
    panel, panel_sent = _make_body("painel", used_at=15.0)
    server.bodies.extend([pet, panel])
    server.home = pet

    open_url_on(server, "https://example.test:8725/quadro")

    assert pet_sent == [{"t": "open", "url": "https://example.test:8725/quadro"}]
    assert panel_sent == []


def test_open_url_falls_back_to_last_used_when_home_disconnected():
    server = BodyServer("127.0.0.1", 0, 0, "tok")
    stale_panel, stale_sent = _make_body("painel", used_at=30.0)
    pet, pet_sent = _make_body("pet", used_at=10.0)
    server.bodies.append(pet)
    server.home = stale_panel

    open_url_on(server, "https://example.test:8725/quadro")

    assert pet_sent == [{"t": "open", "url": "https://example.test:8725/quadro"}]
    assert stale_sent == []


def test_open_url_noop_without_connected_bodies():
    server = BodyServer("127.0.0.1", 0, 0, "tok")
    open_url_on(server, "https://example.test:8725/quadro")
    assert server.bodies == []


async def test_panel_only_callers_deliver_open_for_board_show_abrir_and_games(tmp_path: Path):
    server = BodyServer("127.0.0.1", 0, 0, "tok")
    panel, panel_sent = _make_body("painel", used_at=10.0)
    server.bodies.append(panel)
    server.home = panel

    work = Work("http://127.0.0.1:1/board", str(tmp_path / "assistant.json"))
    work.open_url = lambda url: open_url_on(server, url)

    # 1. Board `show` update
    links = [
        {"name": "Quadro", "url": "https://example.test:8725/quadro"},
        {"name": "Agenda", "url": "https://example.test:8725/agenda"},
    ]
    work._take({"state": "livre", "links": links, "show": {"at": 1, "url": "https://example.test:8725/inicial"}})
    assert panel_sent == []
    work._take({"state": "livre", "links": links, "show": {"at": 2, "url": "https://example.test:8725/quadro"}})
    assert panel_sent[-1] == {"t": "open", "url": "https://example.test:8725/quadro"}

    # 2. Voice `abrir` command
    work.begin_turn()
    reply = await work.command("abrir", "Agenda", "abre a agenda")
    assert reply is None
    assert panel_sent[-1] == {"t": "open", "url": "https://example.test:8725/agenda"}

    # 3. Game launch
    cfg = Config(profile_dir=str(tmp_path))
    cfg.remote.host = "127.0.0.1"
    cfg.remote.games_port = 47899
    games = Games(cfg, open_url=lambda url: work.open_url(url), llm=FakeLLM())
    games.pages = {"Velha": ("velha", tmp_path / "velha.html")}
    reply = await games.order("jogar velha")
    assert reply is None
    assert panel_sent[-1] == {"t": "open", "url": "http://127.0.0.1:47899/velha"}
