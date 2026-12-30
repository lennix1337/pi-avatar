"""Mensagens JSON-por-linha entre o companion (servidor) e o pet. Contrato em companion/PROTOCOL.md."""

from __future__ import annotations

import json
from typing import Any

EMOTIONS = (
    "neutral", "happy", "angry", "sad", "relaxed", "surprised",
    "smug", "teasing", "embarrassed", "bored", "excited", "confused", "serious",
)
GESTURES = (
    "nod", "shake", "tilt", "laugh", "shrug", "lean_in", "look_away", "wave", "cheer", "clap", "point", "bow", "shy",
    "surprised", "hands_on_hips", "arms_crossed", "peace", "heart", "dance", "dance_sway", "pout", "giggle",
    "facepalm", "sulk", "gasp", "relief", "eureka", "hide_face", "stomp", "yawn", "sneeze", "wipe_tear", "proud",
    "wink", "shiver", "swoon", "pray", "nervous", "determined", "fist_pump", "jump_joy", "sigh", "mind_blown",
    "scheming", "cover_ears", "trust_me", "firm_nod", "take_charge", "ice_flakes", "ice_flower", "ice_crystal",
    "ice_breath", "ice_guard", "ice_shatter", "ice_lance", "ice_snow", "ice_arms", "ice_scythe", "ice_spirits", "whisper", "secret",
    "count_three", "stop", "come_here", "wait_sec", "thumbs_up", "finger_wag", "salute", "blow_kiss", "high_five",
    "offer", "ta_da", "tiny_bit", "finger_heart", "hear_me", "curtsy", "type", "read", "write_note", "magnify",
    "carry", "check_time", "headphones", "phone_call", "show_screen", "celebrate_sale", "tick_off", "sip",
    "sort_cards", "twirl", "dance_bounce", "dance_point", "dance_wave", "side_stretch", "cat", "look_far",
    "air_guitar", "orb_conjure", "orb_spin", "orb_toss", "orb_stretch", "orb_peek", "orb_warm", "orb_hug", "orb_poke",
    "orb_balance",
)
POKE_KINDS = ("pat", "double", "drag", "drop")
MOUTH_KEYS = ("aa", "ih", "ou", "ee", "oh")


def encode(msg: dict[str, Any]) -> bytes:
    return (json.dumps(msg, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")


def decode(line: bytes | str) -> dict[str, Any] | None:
    """Uma linha do pet; devolve None para o que for inválido (descartado sem derrubar a conexão)."""
    try:
        text = line.decode("utf-8") if isinstance(line, bytes) else line
        msg = json.loads(text)
    except (UnicodeDecodeError, ValueError):
        return None
    if not isinstance(msg, dict) or not isinstance(msg.get("t"), str):
        return None
    return msg


def _clamp(value: float) -> float:
    return round(min(1.0, max(0.0, float(value))), 3)


def state(listening: bool, thinking: bool, speaking: bool) -> dict[str, Any]:
    return {"t": "state", "listening": listening, "thinking": thinking, "speaking": speaking}


def say(id: str, text: str, emotion: str = "neutral") -> dict[str, Any]:
    return {"t": "say", "id": id, "text": text, "emotion": emotion if emotion in EMOTIONS else "neutral"}


def mouth(aa: float = 0.0, ih: float = 0.0, ou: float = 0.0, ee: float = 0.0, oh: float = 0.0) -> dict[str, Any]:
    return {"t": "mouth", "aa": _clamp(aa), "ih": _clamp(ih), "ou": _clamp(ou), "ee": _clamp(ee), "oh": _clamp(oh)}


def emotion(name: str, intensity: float = 0.8) -> dict[str, Any]:
    return {"t": "emotion", "name": name if name in EMOTIONS else "neutral", "intensity": round(_clamp(intensity), 2)}


def gesture(name: str) -> dict[str, Any]:
    return {"t": "gesture", "name": name}


def move(id: str, seconds: float, keys: list[dict[str, Any]], **more: Any) -> dict[str, Any]:
    """Um movimento que ela inventou, já em números (brain/corpo.py)."""
    return {"t": "move", "id": id, "seconds": seconds, "loop": False, **more, "keys": keys}


def show(id: int, to: dict[str, Any], how: str) -> dict[str, Any]:
    return {"t": "show", "id": id, "to": to, "how": how}


def hush(seconds: float) -> dict[str, Any]:
    """Ele quer silêncio por este tempo; 0: já pode."""
    return {"t": "hush", "for": round(max(0.0, seconds))}


def end(id: str) -> dict[str, Any]:
    return {"t": "end", "id": id}
