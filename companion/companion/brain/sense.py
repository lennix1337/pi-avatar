"""O que ela percebe do PC dele, contado pelo pet: se está ocupado, em que programa, e o que vale comentar."""

from __future__ import annotations

from typing import Callable

from .initiative import Trigger

EXPIRES_S = 600.0        # um aviso velho não é mais notícia
BUSY = {"typing": "digitando", "call": "em uma chamada", "full": "com um filme ou uma apresentação em tela cheia", "game": "jogando", "away": "longe do PC há mais de dez minutos"}
NOTICES = {
    "back": "ele voltou para o PC depois de {minutes} minutos fora. Receba em uma frase curta e, se algo do quadro mudou ou espera por ele, diga só o mais importante",
    "long_work": "ele está no PC há {minutes} minutos sem parar. Puxe a orelha dele com carinho para uma pausa curta, com uma ideia concreta; sem sermão de saúde",
    "deaf": "o microfone que ele deixou aberto para falar com você não manda som nenhum há uns vinte minutos: o fone deve estar desligado ou no mudo do próprio botão. Avise em uma ou duas frases, com leveza, para ele conferir. Não tenha certeza da causa",
    "memory": "o PC dele está ficando sem memória: {detail}. Avise em uma frase e diga o que fechar. Não invente outro programa",
    "disk": "o disco do PC dele está quase cheio: {detail}. Avise em uma frase e ofereça limpar o que é seguro",
}
# O nome do executável como ele chama o programa; os outros ficam como vieram.
PROGRAMS = {"code": "VS Code", "cursor": "Cursor", "windowsterminal": "terminal", "explorer": "Explorador de Arquivos", "msedge": "Edge", "chrome": "Chrome",
            "brave": "Brave", "firefox": "Firefox", "slack": "Slack", "discord": "Discord", "whatsapp": "WhatsApp", "claude": "Claude", "excel": "Excel", "winword": "Word"}


class Sense:
    def __init__(self, clock: Callable[[], float]):
        self.clock = clock
        self.busy = ""
        self.app = ""
        self.app_since = 0.0
        self._notices: list[tuple[float, Trigger]] = []

    def hear(self, msg: dict) -> None:
        event = msg.get("event")
        if event in NOTICES:
            minutes, detail = msg.get("minutes"), msg.get("detail")
            text = NOTICES[event].format(minutes=minutes if isinstance(minutes, int) else "muitos", detail=str(detail)[:200])
            self._notices = [n for n in self._notices if n[1].kind != event] + [(self.clock(), Trigger(event, text))]
            return
        self.busy = msg["busy"] if msg.get("busy") in BUSY else ""
        app = str(msg.get("app") or "")[:60]
        if app != self.app:
            self.app, self.app_since = app, self.clock()

    def do_not_disturb(self, voice) -> bool:
        """Ela não puxa conversa enquanto ele digita, saiu, está em chamada ou vê algo em tela cheia. O microfone do painel é a conversa com ela."""
        return bool(self.busy) and not (self.busy == "call" and getattr(voice, "listening", False))

    @property
    def playing(self) -> bool:
        """Num jogo ela não puxa assunto, mas torce junto."""
        return self.busy == "game"

    def came_back(self) -> bool:
        """Ele acabou de voltar ao PC e ela ainda não o recebeu."""
        return any(n[1].kind == "back" and self.clock() - n[0] < EXPIRES_S for n in self._notices)

    def received(self) -> None:
        self._notices = [n for n in self._notices if n[1].kind != "back"]

    def notice(self) -> Trigger | None:
        now = self.clock()
        self._notices = [n for n in self._notices if now - n[0] < EXPIRES_S]
        return self._notices.pop(0)[1] if self._notices else None

    def context(self) -> list[str]:
        if not self.app:
            return []
        minutes = int((self.clock() - self.app_since) // 60)
        doing = f", {BUSY[self.busy]}" if self.busy else ""
        return [f"no PC, ele está no {PROGRAMS.get(self.app, self.app)}{f' há {minutes} minutos' if minutes >= 3 else ''}{doing}"]
