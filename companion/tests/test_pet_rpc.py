import asyncio
from types import SimpleNamespace

import pytest

from companion.brain.llm import FakeLLM
from companion.remote.bodies import PetRpc
from companion.remote.eyes import MAX_JPEG, Eyes
from companion.remote.instant import NO_BODY, WHY_NOT, Instant


class FakeBody:
    def __init__(self, kind: str = "pet", on_send=None):
        self.kind = kind
        self.sent: list[dict] = []
        self._on_send = on_send

    def send_json(self, msg: dict) -> None:
        self.sent.append(msg)
        if self._on_send:
            self._on_send(msg)


def make_server(*bodies: FakeBody):
    return SimpleNamespace(bodies=list(bodies))


async def test_pet_rpc_returns_none_without_pet_body():
    panel = FakeBody(kind="painel")
    rpc = PetRpc(make_server(panel))

    assert await rpc.ask({"t": "glance"}, timeout=0.1) is None
    assert panel.sent == []
    assert rpc.pending == []


async def test_pet_rpc_matches_replies_and_allocates_monotonic_ids():
    pet = FakeBody(kind="pet")
    panel = FakeBody(kind="painel")
    rpc = PetRpc(make_server(panel, pet))

    first = asyncio.create_task(rpc.ask({"t": "trick", "name": "moon"}, timeout=1.0))
    second = asyncio.create_task(rpc.ask({"t": "trick", "name": "aurora"}, timeout=1.0))
    await asyncio.sleep(0)

    assert panel.sent == []
    assert pet.sent == [
        {"t": "trick", "name": "moon", "id": 1},
        {"t": "trick", "name": "aurora", "id": 2},
    ]
    assert len(rpc.pending) == 2

    # Resolve out of order to verify ID-based correlation.
    assert rpc.resolve({"t": "did", "id": 2, "ok": True}) is True
    assert rpc.resolve({"t": "did", "id": 1, "ok": False, "why": "agora não"}) is True

    assert await first == {"t": "did", "id": 1, "ok": False, "why": "agora não"}
    assert await second == {"t": "did", "id": 2, "ok": True}
    assert rpc.pending == []


async def test_pet_rpc_timeout_cleans_up_pending_future():
    pet = FakeBody(kind="pet")
    rpc = PetRpc(make_server(pet))

    assert await rpc.ask({"t": "glance"}, timeout=0.01) is None
    assert rpc.pending == []
    # Late reply after timeout is ignored cleanly.
    assert rpc.resolve({"t": "glance", "id": 1, "text": "late"}) is False


async def test_pet_rpc_cancellation_and_send_error_clean_up_pending_future():
    pet = FakeBody(kind="pet")
    rpc = PetRpc(make_server(pet))

    task = asyncio.create_task(rpc.ask({"t": "glance"}, timeout=5.0))
    await asyncio.sleep(0)
    assert len(rpc.pending) == 1

    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert rpc.pending == []
    assert rpc.resolve({"t": "glance", "id": 1, "text": "late"}) is False

    def boom(_msg: dict) -> None:
        raise RuntimeError("broken pipe")

    broken_pet = FakeBody(kind="pet", on_send=boom)
    broken_rpc = PetRpc(make_server(broken_pet))
    with pytest.raises(RuntimeError, match="broken pipe"):
        await broken_rpc.ask({"t": "glance"}, timeout=1.0)
    assert broken_rpc.pending == []


async def test_pet_rpc_ignores_unknown_duplicate_and_invalid_ids():
    pet = FakeBody(kind="pet")
    rpc = PetRpc(make_server(pet))

    task = asyncio.create_task(rpc.ask({"t": "glance"}, timeout=1.0))
    await asyncio.sleep(0)

    assert rpc.resolve({"t": "glance"}) is False
    assert rpc.resolve({"t": "glance", "id": 999}) is False
    assert rpc.resolve({"t": "glance", "id": True}) is False
    assert rpc.resolve({"t": "glance", "id": "1"}) is False
    assert rpc.resolve({"t": "glance", "id": ["bad"]}) is False
    assert len(rpc.pending) == 1

    assert rpc.resolve({"t": "glance", "id": 1, "text": "ok"}) is True
    assert rpc.resolve({"t": "glance", "id": 1, "text": "duplicate"}) is False
    assert await task == {"t": "glance", "id": 1, "text": "ok"}


async def test_eyes_shown_filters_payload_and_enforces_max_jpeg():
    now = 10.0
    pet = FakeBody(kind="pet")
    eyes = Eyes(make_server(pet), "pi", "model", clock=lambda: now, llm=FakeLLM())

    # Valid payload with text and booleans.
    task = asyncio.create_task(eyes._capture())
    await asyncio.sleep(0)
    eyes.shown({"t": "glance", "id": 1, "app": "code", "title": "main.py", "text": "hello", "jpeg": "", "people": False, "game": True})
    view = await task
    assert view == {"app": "code", "title": "main.py", "text": "hello", "jpeg": "", "people": False, "game": True}
    assert eyes._view == (10.0, view)

    # Film capture does not overwrite cached _view.
    film_task = asyncio.create_task(eyes.film())
    await asyncio.sleep(0)
    assert pet.sent[-1] == {"t": "glance", "film": True, "id": 2}
    eyes.shown({"t": "glance", "id": 2, "text": "film frame"})
    assert (await film_task)["text"] == "film frame"
    assert eyes._view == (10.0, view)

    # Oversized JPEG is rejected and clears _view.
    oversized_task = asyncio.create_task(eyes._capture())
    await asyncio.sleep(0)
    eyes.shown({"t": "glance", "id": 3, "text": "still too big", "jpeg": "a" * (MAX_JPEG + 1)})
    assert await oversized_task is None
    assert eyes._view is None

    # Empty text and empty jpeg is rejected.
    empty_task = asyncio.create_task(eyes._capture())
    await asyncio.sleep(0)
    eyes.shown({"t": "glance", "id": 4, "app": "code", "title": "empty", "text": "", "jpeg": ""})
    assert await empty_task is None
    assert eyes._view is None


async def test_eyes_capture_cancellation_cleans_up_pending():
    pet = FakeBody(kind="pet")
    eyes = Eyes(make_server(pet), "pi", "model", clock=lambda: 1.0, llm=FakeLLM())

    task = asyncio.create_task(eyes._capture())
    await asyncio.sleep(0)
    assert len(eyes._rpc.pending) == 1

    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert eyes._rpc.pending == []


async def test_eyes_view_for_waits_for_pending_capture_and_ignores_instant_pending():
    now = 50.0
    pet = FakeBody(kind="pet")
    server = make_server(pet)
    eyes = Eyes(server, "pi", "model", clock=lambda: now, llm=FakeLLM())
    instant = Instant(server)

    # Keep an Instant request pending on the same server; Eyes.view_for must not wait on it.
    instant_task = asyncio.create_task(instant._ask({"t": "trick", "name": "moon"}, 5.0))
    await asyncio.sleep(0)
    assert len(instant._rpc.pending) == 1
    assert eyes._rpc.pending == []

    # Start a pending Eyes capture and ask view_for while it is in flight.
    capture_task = asyncio.create_task(eyes._capture())
    await asyncio.sleep(0)
    view_task = asyncio.create_task(eyes.view_for("olha esse erro aqui"))
    await asyncio.sleep(0)

    eyes.shown({"t": "glance", "id": 1, "app": "term", "title": "pytest", "text": "AssertionError"})
    view = await view_task
    await capture_task

    assert view is not None
    assert view["text"] == "AssertionError"
    assert len(instant._rpc.pending) == 1

    instant_task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await instant_task


async def test_instant_why_propagation_and_boolean_results():
    pet = FakeBody(kind="pet")
    instant = Instant(make_server(pet))

    # ok=False propagates why into user-facing reply.
    trick_task = asyncio.create_task(instant.trick("subir"))
    await asyncio.sleep(0)
    assert pet.sent[-1] == {"t": "trick", "name": "up", "id": 1}
    # Unknown ID must not overwrite _why or resolve the pending request.
    instant.done({"t": "did", "id": 999, "ok": False, "why": "outra personagem"})

    instant.done({"t": "did", "id": 1, "ok": False, "why": "sem janela"})
    # Duplicate ID must not overwrite _why.
    instant.done({"t": "did", "id": 1, "ok": False, "why": "outra personagem"})

    assert await trick_task == WHY_NOT["sem janela"]

    # Concurrent replies retain their own reasons even when both arrive before either caller resumes.
    first = asyncio.create_task(instant.trick("subir"))
    second = asyncio.create_task(instant.trick("lua"))
    await asyncio.sleep(0)
    instant.done({"t": "did", "id": 2, "ok": False, "why": "sem janela"})
    instant.done({"t": "did", "id": 3, "ok": False, "why": "agora não"})
    assert await asyncio.gather(first, second) == [WHY_NOT["sem janela"], WHY_NOT["agora não"]]

    # ok=True returns None from trick() (no error phrase).
    ok_task = asyncio.create_task(instant.trick("lua"))
    await asyncio.sleep(0)
    instant.done({"t": "did", "id": 4, "ok": True})
    assert await ok_task is None

    # Missing pet returns NO_BODY.
    no_pet_instant = Instant(make_server())
    assert await no_pet_instant.trick("lua") == NO_BODY
