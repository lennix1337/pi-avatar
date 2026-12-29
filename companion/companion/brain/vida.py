"""O que dura nela mais que uma fala: o humor de horas, a roupa e as lembranças do quarto (PROTOCOL.md, "Vida dela").

O humor é conta, não modelo: cada acontecimento empurra cinco sentimentos, e o tempo os devolve ao meio. O modelo só recebe o nome dele e o porquê."""

from __future__ import annotations

import json
import logging
import os
import random
import re
import time
import uuid
from pathlib import Path
from typing import Any, Callable

log = logging.getLogger("companion.vida")
FEELINGS = ("alegria", "energia", "afeto", "falta", "irritação")
HALF_H = (2.5, 1.5, 3.0, 2.0, 0.7)     # em quantas horas cada um perde metade
# Quanto cada acontecimento empurra, na ordem de FEELINGS, e como ela o diria a si mesma.
EVENTS: dict[str, tuple[tuple[float, float, float, float, float], str]] = {
    "venda": ((0.45, 0.50, 0.0, -0.1, -0.3), "saiu venda"),
    "pronto": ((0.14, 0.10, 0.0, 0.0, -0.1), "um trabalho ficou pronto"),
    "erro": ((-0.18, 0.12, 0.0, 0.0, 0.10), "alguma coisa quebrou no trabalho"),
    "elogio": ((0.35, 0.12, 0.45, -0.4, -0.4), "ele te elogiou"),
    "bronca": ((-0.45, -0.10, -0.1, 0.0, 0.25), "ele te deu uma bronca"),
    "carinho": ((0.10, 0.02, 0.30, -0.3, -0.2), "ele te fez carinho"),
    "brincou": ((0.25, 0.30, 0.20, -0.5, -0.3), "vocês brincaram"),
    "assistiu": ((0.15, 0.05, 0.25, -0.4, -0.1), "vocês assistiram a uma coisa juntos"),
    "ganhou": ((0.30, 0.35, 0.05, -0.2, -0.2), "você ganhou uma partida"),
    "perdeu": ((-0.10, 0.20, 0.0, -0.2, 0.30), "você perdeu uma partida"),
    "ignorada": ((-0.06, -0.05, 0.0, 0.22, 0.02), "faz tempo que ele não te responde"),
    "conversou": ((0.04, 0.03, 0.05, -0.3, -0.05), "vocês conversaram"),
    "voltou": ((0.10, 0.10, 0.15, -0.3, 0.0), "ele voltou"),
}
# Como cada humor aparece na fala, e quanto muda o intervalo entre as coisas que ela puxa.
MOODS = {
    "calma": ("", 1.0),
    "alegre": ("leve, com graça fácil", 0.95),
    "empolgada": ("elétrica, frases rápidas, vontade de comemorar", 0.8),
    "carinhosa": ("mais doce e perto dele do que o normal", 0.95),
    "manhosa": ("um tiquinho dengosa, querendo atenção; ele estava ocupado e tudo bem: nada de cobrança nem culpa", 0.85),
    "chateada": ("mais quieta e curta, sem drama e sem descontar nele", 1.3),
    "brava": ("emburrada de um jeito fofo, resposta seca que logo amolece", 1.3),
    "sonolenta": ("devagar, com sono, frases curtinhas", 1.5),
}
ENOUGH, STAYS, REST_S = 0.26, 0.12, 600.0   # o que vira humor; a vantagem de quem já está; e o mínimo entre duas trocas
PARTY_S = 5400.0                            # por quanto tempo uma venda a deixa em roupa de festa
OUTFITS = ("padrao", "pijama", "inverno", "festa")
KINDS = ("trofeu", "floco", "livro", "jogo", "quadro", "planta", "presente")
SHELF, SAME_KIND_S = 12, {"trofeu": 5 * 86400.0}   # lembranças no quarto; e de quanto em quanto tempo cabe outra igual
_HER = r"(?:rika|rica|voc[êe]|vc)"
PRAISE = re.compile(rf"\b(?:muito bem|mandou bem|arrasou|boa,? (?:rika|rica|garota|menina)|parab[ée]ns,? (?:rika|rica)|te (?:amo|adoro)|adoro {_HER}|{_HER} (?:é|[ée]s|t[áa]|est[áa]) (?:muito |t[ãa]o |mais |uma? )*"
                    r"(?:linda|fofa|incr[íi]vel|demais|[óo]tima|maravilhosa|esperta|inteligente|perfeita|foda|gata|show|amor)|que (?:linda|fofa)\b|obrigad[oa],? (?:rika|rica))", re.IGNORECASE)
SCOLD = re.compile(rf"\b(?:{_HER} (?:é|t[áa]|est[áa]) (?:muito |t[ãa]o |sendo )*(?:chata|burra|insuport[áa]vel|irritante|horr[íi]vel)|que (?:chata|burra)\b|cala a boca|para de (?:encher|falar besteira)|n[ãa]o enche)", re.IGNORECASE)
_NOT = re.compile(r"\bn[ãa]o\b[^,.!?]{0,14}$", re.IGNORECASE)


def tone_of(text: str) -> str:
    """O que a fala dele faz com ela: `elogio`, `bronca` ou só `conversou`."""
    for pattern, event in ((SCOLD, "bronca"), (PRAISE, "elogio")):
        if (m := pattern.search(text)) and not _NOT.search(text[:m.start()]):
            return event
    return "conversou"


def _number(value: object) -> float | None:
    digits = re.sub(r"[^\d,]", "", str(value)).replace(",", ".")
    try:
        return float(digits)
    except ValueError:
        return None


def happened(before: dict[str, Any], now: dict[str, Any]) -> list[str]:
    """O que mudou no quadro do trabalho e mexe com ela."""
    if "sem-sinal" in (before.get("state"), now.get("state")):
        return []   # os números somem e voltam: não é notícia
    out = []
    old = {f["label"]: _number(f["value"]) for f in (before.get("today") or {}).get("figures", [])}
    for f in (now.get("today") or {}).get("figures", []):
        was, new = old.get(f["label"]), _number(f["value"])
        if was is not None and new is not None and new > was and re.search(r"venda|pedido", f["label"], re.IGNORECASE):
            out.append("venda")
            break
    if set(now.get("down") or []) - set(before.get("down") or []):
        out.append("erro")
    if "finished" in before and set(now.get("finished") or []) - set(before["finished"] or []):
        out.append("pronto")
    return out


class Life:
    def __init__(self, path: Path, on_change: Callable[[dict[str, Any]], None] = lambda msg: None,
                 clock: Callable[[], float] = time.time, localtime: Callable[[float], time.struct_time] = time.localtime):
        self.path, self.on_change, self.clock, self.localtime = path, on_change, clock, localtime
        self.levels = [0.0] * len(FEELINGS)
        self.at = clock()
        self.mood, self.level, self.since, self.why = "calma", 0.3, self.at, ""
        self.chosen: list[Any] | None = None   # a roupa que ele pediu, e até quando
        self.party_until = 0.0
        self.items: list[dict[str, Any]] = []
        self._load()
        if not self.items:
            self.items = [{"id": "planta", "kind": "planta", "label": "Minha plantinha", "at": int(self.at)}]
        self.outfit = self._dress()

    # --- persistência -------------------------------------------------
    def _load(self) -> None:
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
            levels = [max(-1.0, min(1.0, float(v))) for v in raw["levels"]]
            if len(levels) == len(FEELINGS) and raw["mood"] in MOODS:
                self.levels, self.at = levels, min(float(raw["at"]), self.at)
                self.mood, self.level, self.since, self.why = raw["mood"], float(raw["level"]), float(raw["since"]), str(raw["why"])
            self.party_until = float(raw.get("party_until", 0))
            chosen = raw.get("chosen")
            self.chosen = [str(chosen[0]), float(chosen[1])] if chosen and chosen[0] in OUTFITS else None
            self.items = [i for i in raw.get("items", []) if i.get("kind") in KINDS][-SHELF:]
        except (OSError, ValueError, TypeError, KeyError, AttributeError, IndexError):
            pass

    def _save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps({"levels": [round(v, 4) for v in self.levels], "at": self.at, "mood": self.mood, "level": self.level, "since": self.since, "why": self.why,
                                   "chosen": self.chosen, "party_until": self.party_until, "items": self.items}, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp, self.path)

    # --- humor --------------------------------------------------------
    def _settle(self) -> None:
        """O tempo que passou devolve cada sentimento ao meio."""
        hours = max(0.0, self.clock() - self.at) / 3600
        self.levels = [v * 0.5 ** (hours / half) for v, half in zip(self.levels, HALF_H)]
        self.at = self.clock()

    def feel(self, event: str) -> None:
        if event not in EVENTS:
            return
        push, why = EVENTS[event]
        self._settle()
        # Perto do limite, mais do mesmo quase não muda: dez carinhos não valem dez vezes.
        self.levels = [v + p * (1 - max(0.0, v if p > 0 else -v)) for v, p in zip(self.levels, push)]
        if event == "venda":
            self.party_until = self.clock() + PARTY_S
        if self._turn_to(why, strong=max(map(abs, push)) >= 0.3) or event == "venda":
            log.info("humor: %s %.1f (%s)", self.mood, self.level, event)
        self._save()

    def tick(self) -> None:
        """Uma vez por minuto: o tempo também muda o humor e a roupa."""
        self._settle()
        before = (self.mood, self.outfit)
        self._turn_to("")
        self.wear_now()
        if (self.mood, self.outfit) != before:
            self._save()

    def _scores(self) -> dict[str, float]:
        joy, energy, love, need, anger = self.levels
        lt = self.localtime(self.clock())
        # Cada dia nasce um pouco mais animado ou mais manso que o outro.
        day = random.Random(f"{lt.tm_year}-{lt.tm_yday}")
        joy, energy = joy + day.uniform(-0.05, 0.2), energy + day.uniform(-0.1, 0.15)
        night = (lt.tm_hour >= 23 or lt.tm_hour < 6) and not self._feast(lt)   # em noite de festa ninguém tem sono
        return {"sonolenta": 0.75 - max(0.0, energy) if night else 0.0, "brava": anger * 0.9, "chateada": -joy, "manhosa": need, "empolgada": min(joy, energy) * 1.15,
                "carinhosa": love * 0.95 - max(0.0, energy - 0.35), "alegre": joy * 0.85}

    def _turn_to(self, why: str, strong: bool = False) -> bool:
        scores = self._scores()
        if self.mood in scores:
            scores[self.mood] += STAYS
        name, score = max(scores.items(), key=lambda s: s[1])
        name, level = (name, min(1.0, score)) if score >= ENOUGH else ("calma", 0.3)
        changed = name != self.mood
        if changed and not strong and self.clock() - self.since < REST_S:
            return False
        if changed:
            self.mood, self.since = name, self.clock()
            self.why = why
        if changed or abs(level - self.level) >= 0.15:
            self.level = round(level, 2)
            self.on_change(self._mood())
        return changed

    @property
    def pace(self) -> float:
        return MOODS[self.mood][1]

    def context(self) -> list[str]:
        """O humor em uma linha, para o jeito da resposta. Calma não precisa de aviso."""
        how = MOODS[self.mood][0]
        if not how:
            return []
        why = f", desde que {self.why}" if self.why else ""
        return [f"seu humor de fundo agora: {self.mood}{why}. Ele aparece só no jeito de falar ({how}); não anuncie nem explique. Assunto sério continua sério"]

    # --- roupa --------------------------------------------------------
    @staticmethod
    def _feast(lt: time.struct_time) -> bool:
        """Natal e virada do ano, do meio-dia da véspera até as 3 h, e o dia seguinte."""
        day = (lt.tm_mon, lt.tm_mday)
        return day in ((12, 24), (12, 31)) and lt.tm_hour >= 12 or day in ((12, 25), (1, 1)) and (lt.tm_hour < 3 or lt.tm_hour >= 8)

    def wear(self, name: str) -> bool:
        """A roupa que ele pediu vale até a manhã seguinte; `padrao` só desfaz a escolha se é o que ela vestiria."""
        if name not in OUTFITS:
            return False
        now = self.clock()
        lt = self.localtime(now)
        morning = now - lt.tm_hour * 3600 - lt.tm_min * 60 - lt.tm_sec + 6 * 3600
        self.chosen = [name, morning if morning > now else morning + 86400]
        self.wear_now()
        self._save()
        return True

    def _dress(self) -> str:
        now = self.clock()
        if self.chosen and now < self.chosen[1]:
            return self.chosen[0]
        self.chosen = None
        lt = self.localtime(now)
        if now < self.party_until or self._feast(lt):
            return "festa"
        if lt.tm_hour >= 23 or lt.tm_hour < 6:
            return "pijama"
        return "inverno" if lt.tm_mon in (6, 7, 8) and (lt.tm_hour < 10 or lt.tm_hour >= 18) else "padrao"

    def wear_now(self) -> None:
        name = self._dress()
        if name != self.outfit:
            self.outfit = name
            self.on_change(self._outfit())

    # --- quarto -------------------------------------------------------
    def remember(self, kind: str, label: str) -> bool:
        """Uma lembrança nova na estante. A mais antiga do tipo que mais se repete dá lugar."""
        label, now = " ".join(label.split())[:80], self.clock()
        same = [i for i in self.items if i["kind"] == kind]
        if kind not in KINDS or not label or any(i["label"] == label for i in same) or (same and now - same[-1]["at"] < SAME_KIND_S.get(kind, 0.0)):
            return False
        self.items.append({"id": uuid.uuid4().hex[:8], "kind": kind, "label": label, "at": int(now)})
        if len(self.items) > SHELF:
            kinds = [i["kind"] for i in self.items if i["kind"] != "planta"]
            most = max(set(kinds), key=lambda k: (kinds.count(k), -kinds.index(k)))
            self.items.remove(next(i for i in self.items if i["kind"] == most))
        self._save()
        self.on_change(self._room())
        return True

    # --- para os corpos ------------------------------------------------
    def _mood(self) -> dict[str, Any]:
        return {"t": "mood", "name": self.mood, "level": self.level}

    def _outfit(self) -> dict[str, Any]:
        return {"t": "outfit", "name": self.outfit}

    def _room(self) -> dict[str, Any]:
        return {"t": "room", "items": self.items}

    def hello(self) -> list[dict[str, Any]]:
        return [self._mood(), self._outfit(), self._room()]
