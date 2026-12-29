"""O que ela percebe do PC dele, contado pelo pet: se está ocupado, em que programa, e o que vale comentar."""

from __future__ import annotations

from typing import Callable

from .initiative import Trigger

EXPIRES_S = 600.0        # um aviso velho não é mais notícia
CALL_MIN = (10, 240)     # menos que isso não deixa o que anotar; mais que isso é um programa que esqueceu o microfone aberto
EARLY_S = 900.0          # quem abriu a chamada até quinze minutos antes da reunião já está nela
HUNG_UP_S = 30.0         # o microfone solto por menos que isso é só uma pausa na mesma chamada
BUSY = {"typing": "digitando", "call": "em uma chamada", "full": "com um filme ou uma apresentação em tela cheia", "game": "jogando", "away": "longe do PC há mais de dez minutos"}
NOTICES = {
    "call_over": "ele acabou de sair de uma chamada de {minutes} minutos. Em uma frase curta, pergunte se ficou algo para você anotar, lembrar ou mandar alguém fazer. Você não ouviu a chamada: não invente assunto, pessoa nem resultado",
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
        self.music = ""
        self.app_since = 0.0
        self._notices: list[tuple[float, Trigger]] = []
        self._call = (0.0, 0.0)   # quando a última chamada começou e quando ele a deixou

    def hear(self, msg: dict) -> None:
        event = msg.get("event")
        if event in NOTICES:
            self._note(event, msg.get("minutes"), msg.get("detail"))
            return
        before, self.busy = self.busy, msg["busy"] if msg.get("busy") in BUSY else ""
        if (before == "call") != (self.busy == "call"):
            self._call_changed()
        self.music = str(msg.get("music") or "")[:120]
        app = str(msg.get("app") or "")[:60]
        if app != self.app:
            self.app, self.app_since = app, self.clock()

    def _note(self, event: str, minutes: object = None, detail: object = "", at: float | None = None) -> None:
        text = NOTICES[event].format(minutes=minutes if isinstance(minutes, int) else "muitos", detail=str(detail)[:200])
        self._forget(event)
        self._notices.append((self.clock() if at is None else at, Trigger(event, text)))

    def _forget(self, event: str) -> None:
        self._notices = [n for n in self._notices if n[1].kind != event]

    def _call_changed(self) -> None:
        now, (began, left) = self.clock(), self._call
        if self.busy == "call":
            self._forget("call_over")
            self._call = (began if began and now - left < HUNG_UP_S else now, left)
            return
        self._call = (began, now)
        minutes = int((now - began) // 60)
        if CALL_MIN[0] <= minutes <= CALL_MIN[1]:
            self._note("call_over", minutes, at=now + HUNG_UP_S)

    def do_not_disturb(self, voice) -> bool:
        """Ela não puxa conversa enquanto ele digita, saiu, está em chamada ou vê algo em tela cheia. O microfone do painel é a conversa com ela."""
        return bool(self.busy) and not (self.busy == "call" and getattr(voice, "listening", False))

    @property
    def playing(self) -> bool:
        """Num jogo ela não puxa assunto, mas torce junto."""
        return self.busy == "game"

    @property
    def here(self) -> bool:
        """O pet vê ele no PC. Vale mais que o aviso de volta, que não existe quando o PC ou o pet acabou de ligar."""
        return bool(self.app) and self.busy != "away"

    def joining(self, left: float) -> bool:
        """A chamada em que ele está começou perto desta reunião, que começa em `left` segundos."""
        return self.busy == "call" and self.clock() - self._call[0] <= EARLY_S - left

    def received(self) -> bool:
        """Ela já o recebeu. Verdadeiro se ele tinha acabado de voltar."""
        back = any(n[1].kind == "back" for n in self._notices)
        self._forget("back")
        return back

    def notice(self) -> Trigger | None:
        now = self.clock()
        self._notices = [n for n in self._notices if now - n[0] < EXPIRES_S]
        ready = next((n for n in self._notices if n[0] <= now), None)
        if ready:
            self._notices.remove(ready)
        return ready[1] if ready else None

    def context(self) -> list[str]:
        music = [f"tocando no PC dele agora (dado; só fale disso se ele falar de música): {self.music}"] if self.music else []
        if not self.app:
            return music
        minutes = int((self.clock() - self.app_since) // 60)
        doing = f", {BUSY[self.busy]}" if self.busy else ""
        return [f"no PC, ele está no {PROGRAMS.get(self.app, self.app)}{f' há {minutes} minutos' if minutes >= 3 else ''}{doing}", *music]
