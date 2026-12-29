"""Memória local por usuário: janela rolante de conversa + fatos e piadas internas resumidos pelo LLM."""

from __future__ import annotations

import json
import logging
import os
import re
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Awaitable, Callable

log = logging.getLogger("companion.memory")

MAX_FACTS = 40
MAX_JOKES = 12
MAX_OWN = 16
MAX_AVOID = 12
MAX_INITIATIVE_LINES = 12
MAX_SUMMARY_CHARS = 700


@dataclass
class Message:
    role: str                 # "user" | "companion"
    text: str
    at: float = 0.0           # epoch
    interrupted: bool = False


@dataclass
class MemoryData:
    facts: list[str] = field(default_factory=list)
    jokes: list[str] = field(default_factory=list)
    initiative_lines: list[str] = field(default_factory=list)
    subjects: list[str] = field(default_factory=list)   # o que ela já puxou por conta própria
    own: list[str] = field(default_factory=list)        # gostos, apostas e histórias dela, que continuam
    avoid: list[str] = field(default_factory=list)      # assuntos que ele mandou parar
    watch: dict = field(default_factory=dict)           # o que viram juntos e o que ele pediu sobre isso (remote/sofa.py)
    quiet_until: float = 0.0  # epoch: até lá ela só responde
    summary: str = ""
    recent: list[Message] = field(default_factory=list)
    unsummarized: int = 0     # mensagens ainda não resumidas (as últimas N de `recent`)
    last_seen: float = 0.0


SUMMARIZER_SYSTEM = (
    "Você mantém a memória de longo prazo de uma companheira virtual de desktop. "
    "Recebe a memória atual e as mensagens novas de uma conversa e devolve a memória atualizada. "
    "Responda SOMENTE com um objeto JSON, sem texto em volta, no formato "
    '{"facts": [...], "jokes": [...], "own": [...], "summary": "..."}. '
    "facts: mantenha os fatos duráveis já registrados e acrescente só o que a pessoa disse sobre si "
    "(gostos, rotina, projetos, pessoas importantes), em até 40 frases curtas, sem duplicar. "
    "Correções mais recentes substituem o fato antigo. Piada, suposição ou fala da companheira não é fato sobre a pessoa: se só a companheira afirmou, mesmo sobre o PC ou o dia dela, fica fora. "
    "jokes: só o que a pessoa começou, repetiu ou riu, contado como assunto (\"ele chama a loja de filha\"), no máximo 12. "
    "Nunca guarde como piada uma frase da companheira, nem chame uma frase dela de bordão: ela passaria a repetir. Tire da lista atual as que forem isso. "
    "own: a vida da própria companheira, no máximo 16 frases curtas na terceira pessoa: gostos e opiniões que ela defendeu, apostas e promessas com a pessoa, coleções, planos e histórias dela em andamento, com o ponto em que pararam. "
    "Guarde a ideia, nunca a frase. Atualize a história que avançou em vez de criar outra; se ela mudou de ideia, registre a nova e o motivo. Tire o que terminou, o que nunca voltou e o que a pessoa pediu para parar (a lista avoid, que você só lê). Reação do momento, comentário sobre o trabalho e elogio não entram. "
    "summary: até 600 caracteres sobre o andamento do relacionamento e dos assuntos em aberto. "
    "Não invente nada que não esteja na conversa."
)

Completer = Callable[[str], Awaitable[str]]   # prompt -> texto; o system prompt é SUMMARIZER_SYSTEM


def _dedupe(items: list[str], limit: int) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for item in items:
        item = " ".join(str(item).split())
        key = item.casefold()
        if item and key not in seen:
            seen.add(key)
            out.append(item)
    return out[-limit:]


def parse_summary_reply(text: str) -> dict | None:
    """Extrai o JSON da resposta do LLM, tolerando cercas de markdown e texto em volta."""
    match = re.search(r"\{.*\}", text, re.S)
    if not match:
        return None
    try:
        data = json.loads(match.group(0))
    except ValueError:
        return None
    return data if isinstance(data, dict) else None


class Memory:
    def __init__(self, path: Path, window: int = 30, summarize_after: int = 16, clock: Callable[[], float] = time.time):
        self.path = path
        self.window = window
        self.summarize_after = summarize_after
        self.clock = clock
        self.data = MemoryData()
        self._load()

    # --- persistência -------------------------------------------------
    def _load(self) -> None:
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return
        if not isinstance(raw, dict):
            return
        d = self.data
        d.facts = [str(x) for x in raw.get("facts", [])]
        d.jokes = [str(x) for x in raw.get("jokes", [])]
        d.own = [str(x) for x in raw.get("own", [])]
        lines = raw.get("initiative_lines")
        if isinstance(lines, list):
            d.initiative_lines = [line for line in lines[-MAX_INITIATIVE_LINES:] if isinstance(line, str)]
        d.subjects = [str(x) for x in raw.get("subjects", [])]
        d.avoid = [str(x) for x in raw.get("avoid", [])]
        d.watch = raw["watch"] if isinstance(raw.get("watch"), dict) else {}
        d.quiet_until = float(raw.get("quiet_until", 0.0))
        d.summary = str(raw.get("summary", ""))
        d.unsummarized = int(raw.get("unsummarized", 0))
        d.last_seen = float(raw.get("last_seen", 0.0))
        d.recent = [Message(**m) for m in raw.get("recent", []) if isinstance(m, dict) and "role" in m and "text" in m]

    def save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(asdict(self.data), ensure_ascii=False, indent=1), encoding="utf-8")
        os.replace(tmp, self.path)

    # --- conversa -----------------------------------------------------
    def add(self, role: str, text: str, interrupted: bool = False) -> None:
        text = text.strip()
        if not text:
            return
        d = self.data
        d.recent.append(Message(role, text, self.clock(), interrupted))
        d.recent = d.recent[-self.window:]
        d.unsummarized = min(d.unsummarized + 1, len(d.recent))
        d.last_seen = self.clock()
        self.save()

    def add_initiative(self, text: str, lines: list[str], interrupted: bool = False) -> None:
        """Registra a fala e as frases completas ouvidas no mesmo save."""
        self.data.initiative_lines = (self.data.initiative_lines + lines)[-MAX_INITIATIVE_LINES:]
        self.add("companion", text, interrupted)

    def drop(self, subject: str) -> None:
        """Ele mandou parar com isto: sai da vida dela agora e não volta."""
        words = lambda text: set(re.findall(r"\w{5,}", text.casefold()))
        parts = [w for part in re.split(r"\be\b|,|;", subject) if (w := words(part))]
        def about(line: str) -> bool:
            return any(2 * len(w & words(line)) >= len(w) for w in parts)
        d = self.data
        d.own = [o for o in d.own if not about(o)]
        if "seen" in d.watch:
            d.watch["seen"] = [s for s in d.watch["seen"] if not about(s["title"])]
        d.avoid = _dedupe([*d.avoid, subject[:120]], MAX_AVOID)
        self.save()

    def hush(self, minutes: int) -> None:
        self.data.quiet_until = self.clock() + 60 * minutes if minutes else 0.0
        self.save()

    @property
    def hushed(self) -> bool:
        return self.clock() < self.data.quiet_until

    def needs_summary(self, min_messages: int | None = None) -> bool:
        return self.data.unsummarized >= (self.summarize_after if min_messages is None else min_messages)

    def seconds_since_seen(self) -> float | None:
        return self.clock() - self.data.last_seen if self.data.last_seen else None

    # --- resumo (fora do caminho quente) ------------------------------
    async def summarize(self, complete: Completer) -> bool:
        """Funde as mensagens novas na memória de longo prazo. Falhar não perde nada: tenta de novo depois."""
        d = self.data
        fresh = d.recent[-d.unsummarized:] if d.unsummarized else []
        if not fresh:
            return False
        prompt = (
            "MEMÓRIA ATUAL\n" + json.dumps({"facts": d.facts, "jokes": d.jokes, "own": d.own, "avoid": d.avoid, "summary": d.summary}, ensure_ascii=False)
            + "\n\nMENSAGENS NOVAS\n" + render_transcript(fresh, "a pessoa", "a companheira")
        )
        try:
            reply = await complete(prompt)
        except Exception:
            log.exception("resumo da memória falhou")
            return False
        parsed = parse_summary_reply(reply)
        if parsed is None:
            log.warning("resumo da memória veio sem JSON válido")
            return False
        facts = parsed.get("facts", d.facts)
        jokes = parsed.get("jokes", d.jokes)
        d.facts = _dedupe(list(facts) if isinstance(facts, list) else d.facts, MAX_FACTS)
        d.jokes = _dedupe(list(jokes) if isinstance(jokes, list) else d.jokes, MAX_JOKES)
        own = parsed.get("own", d.own)
        d.own = _dedupe(list(own) if isinstance(own, list) else d.own, MAX_OWN)
        summary = parsed.get("summary", d.summary)
        d.summary = str(summary)[:MAX_SUMMARY_CHARS]
        # A janela pode ter girado durante o await. Só retire as mensagens do lote original.
        last_summarized = next((i for i, m in enumerate(d.recent) if m is fresh[-1]), -1)
        d.unsummarized = len(d.recent) - last_summarized - 1
        self.save()
        return True

    # --- o que entra no prompt ----------------------------------------
    def prompt_block(self, user_label: str, name: str) -> str:
        d = self.data
        parts: list[str] = []
        if d.facts:
            parts.append("O que você sabe dele:\n" + "\n".join(f"- {f}" for f in d.facts))
        if d.jokes:
            parts.append("Assuntos que ele puxa (lembre, não repita a mesma graça):\n" + "\n".join(f"- {j}" for j in d.jokes))
        if d.own:
            parts.append("O que você já contou de você (seja coerente; pode mudar de ideia, desde que diga que mudou):\n" + "\n".join(f"- {o}" for o in d.own))
        if seen := d.watch.get("seen"):
            parts.append("O que vocês viram ou jogaram juntos (dado; puxe quando couber, e nunca conte o que vem depois do ponto em que pararam):\n" + "\n".join(
                f"- {s['title']}, {humanize_gap(self.clock() - s['at'])}: pararam em {s['where']}" + (f"; o que marcou: {'; '.join(s['moments'])}" if s["moments"] else "") for s in seen[-5:]))
        if d.avoid:
            parts.append("Ele mandou parar com isto. Não volte ao assunto, nem para brincar que parou:\n" + "\n".join(f"- {a}" for a in d.avoid))
        if d.summary:
            parts.append("Resumo do que já rolou entre vocês: " + d.summary)
        ago = self.seconds_since_seen()
        if ago is not None:
            parts.append("Última conversa: " + humanize_gap(ago) + ".")
        if d.recent:
            parts.append("Últimas mensagens:\n" + render_transcript(d.recent, user_label, name))
        return "\n\n".join(parts)


def render_transcript(messages: list[Message], user_label: str, name: str) -> str:
    lines = []
    for m in messages:
        who = user_label if m.role == "user" else name
        lines.append(f"{who}: {m.text}" + (" [interrompida]" if m.interrupted else ""))
    return "\n".join(lines)


def humanize_gap(seconds: float) -> str:
    if seconds < 90:
        return "agora há pouco"
    if seconds < 3600:
        return f"há {int(seconds // 60)} minutos"
    if seconds < 86400:
        return f"há {int(seconds // 3600)} horas"
    days = int(seconds // 86400)
    return "há 1 dia" if days == 1 else f"há {days} dias"
