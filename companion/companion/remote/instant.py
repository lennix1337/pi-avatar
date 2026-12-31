"""O que o pet faz no PC dele na hora, sem modelo e sem mouse: o som, abrir um programa, abrir um site que ele disse pelo nome."""

from __future__ import annotations

import asyncio
import re

ANSWER_S = 1.5
OPEN_S = 4.0   # a lista de programas pode estar fria
STEP = 20   # "abaixa o volume", sem dizer quanto
MEDIA = {"pausar": "pause", "tocar": "play", "proxima": "next", "próxima": "next", "anterior": "previous"}
NOTHING_PLAYS = "[confused] Ué, não achei nada tocando aqui."
NO_PET = "[confused] Não alcancei o som do seu PC agora."
NO_BODY = "[embarrassed] Isso eu só faço solta na sua área de trabalho."
TRICKS = {"deitar": "bed", "levantar": "wake", "subir": "up", "descer": "down", "soldados": "soldiers", "coluna": "pillar", "degraus": "steps", "patins": "skate", "rampa": "ramp", "espiritos": "spirits", "espíritos": "spirits", "brincar": "snowball",
          "morcegos": "bats", "lua": "moon", "foice": "scythe", "aurora": "aurora", "boneco": "snowman", "castelo": "castle"}
# O que o pet responde quando não dá, e o que ela diz no lugar.
WHY_NOT = {"sem janela": "[confused] Não tem janela solta para eu subir. Diminui uma?", "já em cima": "[teasing] Ué, eu já estou em cima.", "já no chão": "[teasing] Mas eu já estou no chão.",
           "já deitada": "[sleepy] Mas eu já estou deitada...", "já de pé": "[teasing] Ué, eu já estou de pé.",
           "no modo grande": "[embarrassed] Desse tamanho não dá. Me deixa pequena?", "no modo médio": "[embarrassed] Desse tamanho não dá. Me deixa pequena?", "agora não": "[embarrassed] Agora não consigo, me solta primeiro.",
           "outra personagem": "[teasing] Essa magia não é minha. É da outra."}
_BEFORE = (r"^\W*(?:(?:rika|rica|ei|oi|[oó]h?|ô|ok|t[áa]|bom|agora|ent[ãa]o|j[áa]|vai|vamos|anda|bora|pode|consegue|por favor|faz|fa[çc]a|fazer|usa|use|usar|chama|chame|chamar|mostra|mostre|mostrar|a[íi]|l[áa]|as?|os?|uma?|aquel[ea]s?|ess[ea]s?"
           r"|d[aeo]s?|teus?|tuas?|seus?|suas?|magia)\W+)*")
_AFTER = r"(?:\W+(?:agora|j[áa]|a[íi]|l[áa]|logo|de novo|por favor|pra mim|vai|ent[ãa]o|rika|um pouco|um pouquinho))*\W*$"
_BED = r"(?:cama|caix[ãa]o)"
# What her body does the moment he says it, before the model: the whole line has to be the order.
ORDERS = [(re.compile(f"{_BEFORE}(?:{what}){_AFTER}", re.IGNORECASE), name) for what, name in (
    (rf"(?:(?:se )?deit(?:a|e|ar)|dorm(?:e|ir)|nanar)(?: (?:n|pr)[ao] (?:tua |sua |teu |seu )?{_BED})?|(?:pr[ao] (?:a |o )?(?:tua |sua |teu |seu )?)?{_BED}", "deitar"),
    (rf"(?:se )?levant(?:a|e|ar)(?: d[ao] {_BED})?|acord(?:a|e|ar)|sai(?:r)? d[ao] {_BED}", "levantar"),
    (r"(?:sob(?:e|ir)|pul(?:a|ar)) (?:n[ao]|em|pr[ao]|pra cima d[ao]) (?:uma |minha )?(?:janela|aba)", "subir"),
    (r"desc(?:e|er)(?: d[ao] (?:janela|aba))?", "descer"),
    (r"subarus?|soldad(?:o|inho)s?(?: de (?:gelo|sangue))?", "soldados"),
    (r"patin(?:a|ar|s)|patina[çc][ãa]o", "patins"), ("rampa", "rampa"), ("coluna", "coluna"), ("degraus", "degraus"), ("esp[íi]ritos", "espiritos"),
    (r"jog(?:a|ar) (?:uma )?bola(?: de neve)?(?: comigo)?|brinc(?:a|ar)(?: comigo)?(?: de bola(?: de neve)?)?", "brincar"),
    ("morcegos?", "morcegos"), ("lua(?: de sangue)?", "lua"), ("foice", "foice"), ("aurora", "aurora"), ("boneco de neve", "boneco"), ("castelo(?: de gelo)?", "castelo"))]


ORDERS.append((re.compile(rf"^\W*(?:(?:rika|rica)\W+(?:(?:vai|vamos|agora|j[áa]|consegue|pode|por favor)\W+)*(?:sob(?:e|ir)|pul(?:a|ar)){_AFTER}|(?:sob(?:e|ir)|pul(?:a|ar))(?:\W+(?:agora|j[áa]|logo))*\W+(?:rika|rica)\W*$)", re.IGNORECASE), "subir"))


# "A cama?" is a question; "consegue fazer a lua?" is an order.
_ASKS = re.compile(r"^(?!.*\b(?:consegue|consegues|pode|podia|poderia|por favor|pra mim|faz|fa[çc]a|mostra|mostre|usa|use|chama|chame|vai|vamos|anda|bora)\b).*\?\W*$", re.IGNORECASE)


def body_order(text: str) -> str:
    text = " ".join(text.split())
    return "" if _ASKS.search(text) else next((name for rule, name in ORDERS if rule.search(text)), "")


# O corpo dela muda a magia: o que o cérebro sabe de cada personagem, a cada fala.
WHO = {"carmim": ("você está no corpo da Carmim, uma maga de sangue de casaco preto. A sua magia é de sangue, nunca de gelo: a coluna é um jorro, a rampa é um rio, os soldados são ghouls com asas que saem do sangue, "
                  "os espíritos são morcegos, a bola é de sangue, a sua cama é um caixão e o seu assento, um trono. Só suas: `[magia:morcegos]` (você vira um bando de morcegos e reaparece em outro lugar), "
                  "`[magia:lua]` (uma lua de sangue nasce atrás de você) e `[magia:foice]` (tira do ar a sua foice e dá um golpe). Com as mãos: `[gesture:ice_flower]` é um lírio vermelho, `[gesture:ice_snow]`, pétalas"),
       "neve": ("você está no corpo da Neve, uma maga de gelo. Só suas: `[magia:aurora]` (acende uma aurora no céu atrás de você), `[magia:boneco]` (um boneco de neve se monta do seu lado e acena para ele) "
                "e `[magia:castelo]` (um castelo de gelo cresce atrás de você)")}

WINDOW = {"grande": "large", "maximizar": "large", "cheia": "full", "tela cheia": "full", "normal": "before", "voltar": "before", "desfazer": "before", "minimizar": "away", "guardar": "away",
          "maior": "grow", "menor": "shrink", "esquerda": "left", "direita": "right", "outra": "monitor", "outra tela": "monitor"}
PAGE = {"aproximar": "zoom_in", "afastar": "zoom_out", "normal": "zoom_reset", "descer": "down", "subir": "up", "topo": "top", "fim": "bottom", "voltar": "back"}
# O que ela sabe das próprias mãos, a cada fala.
WINDOW_HOW = ("na janela em que ele está você mexe na hora, se ele pedir: comece com [janela:grande] (maximiza), [janela:cheia] (tela cheia), [janela:maior], [janela:menor], [janela:esquerda] ou [janela:direita] (metade da tela), [janela:outra] (no outro monitor), [janela:normal] (desfaz o que você mexeu) ou [janela:minimizar]; "
              "na página aberta nela: [pagina:aproximar], [pagina:afastar], [pagina:normal] (zoom de volta), [pagina:descer], [pagina:subir], [pagina:topo], [pagina:fim] ou [pagina:voltar]; para isso não use [pc]")
SIZE = {"pequena": "small", "pequeno": "small", "normal": "small", "média": "medium", "media": "medium", "médio": "medium", "medio": "medium", "grande": "big"}
SIZE_HOW = "se ele pedir para você ficar pequena, média ou grande, é na hora: comece com [tamanho:pequena], [tamanho:media] (de corpo inteiro, em pé na barra de tarefas, quase da altura da tela) ou [tamanho:grande] (de perto, da cintura para cima)"
SIZE_NOT = {"já pequena": "[teasing] Mas eu já estou pequena.", "já média": "[teasing] Mas eu já estou média.", "já grande": "[teasing] Maior que isso eu não caibo.", "agora não": "[embarrassed] Calma, estou mudando de tamanho."}
WINDOW_NOT = {"desligado": "[teasing] Você me proibiu de mexer nas suas janelas. Libera no meu menu?", "jogo": "[serious] Na janela do jogo eu não mexo.",
              "sem janela": "[confused] Que janela? Não tem nenhuma na frente.", "não deixou": "[sad] Essa janela não me deixou mexer.",
              "uma tela só": "[confused] Só tem uma tela aqui.", "já maximizada": "[teasing] Mas ela já está maximizada.", "tamanho fixo": "[sad] Essa janela não muda de tamanho.", "parada": "[serious] Tá, parei."}
ERRANDS = {"abrir": "open", "mostrar": "show", "mostrar na pasta": "show", "devolver": "return"}
NO_FILE = "[confused] Ué, não tô com arquivo nenhum. Arrasta ele até mim?"
NOT_DONE = {"sem arquivo": NO_FILE, "programa": "[serious] Isso é um programa. Esse eu não abro só de ouvir, abre você.", "sumiu": "[surprised] Ele não está mais no lugar onde estava."}


def parse(arg: str) -> dict | None:
    """`pausar`, `proxima`, `mudo`, `+20`, `-20`, `40` → o que o pet entende."""
    arg = arg.strip().lower().rstrip("%")
    if arg in MEDIA:
        return {"do": MEDIA[arg]}
    if arg in ("mudo", "som"):
        return {"do": "mute", "value": int(arg == "mudo")}
    if arg in ("mais", "menos"):
        return {"do": "by", "value": STEP if arg == "mais" else -STEP}
    if re.fullmatch(r"[+-]\d{1,3}", arg):
        return {"do": "by", "value": max(-100, min(100, int(arg)))}
    if re.fullmatch(r"\d{1,3}", arg):
        return {"do": "to", "value": min(100, int(arg))}
    return None


def site_he_named(name: str, his: str) -> str | None:
    """`youtube.com`, se ele disse "youtube". Sem isso, um texto na tela poderia mandar abrir o endereço de outro."""
    host = re.sub(r"^https?://", "", name.strip().lower()).rstrip("/")
    if not re.fullmatch(r"[a-z0-9-]+(\.[a-z0-9-]+)+", host):
        return None
    said = re.sub(r"[^a-z0-9]", "", his.lower())
    # O nome que vale é o do dono do endereço: em `youtube.outro.com`, é `outro`.
    label = re.sub(r"(\.(com|net|org|gov|edu|app|dev))?(\.[a-z]{2})?$", "", host).split(".")[-1]
    return host if len(label) > 2 and label.replace("-", "") in said else None


class Instant:
    def __init__(self, server):
        self.server = server
        self._ids = 0
        self._asked: dict[int, asyncio.Future] = {}
        self._why = ""   # por que o último pedido não deu

    async def sound(self, arg: str) -> str | None:
        """Devolve a frase a dizer quando não deu certo."""
        what = parse(arg)
        ok = await self._ask({"t": "sound", **what}, ANSWER_S) if what else None
        return None if ok else NOTHING_PLAYS if ok is False and arg.strip().lower() in MEDIA else NO_PET

    async def trick(self, arg: str) -> str | None:
        """Uma façanha do corpo que ele pediu. Devolve a frase a dizer quando não dá."""
        name = TRICKS.get(arg.strip().lower())
        if not name:
            return "[confused] Essa magia eu não conheço."
        ok = await self._ask({"t": "trick", "name": name}, ANSWER_S)
        return None if ok else WHY_NOT.get(self._why if ok is False else "", NO_BODY)

    async def window(self, arg: str) -> str | None:
        """A janela em que ele está. Devolve a frase a dizer quando não dá."""
        what = WINDOW.get(arg.strip().lower())
        if not what:
            return "[confused] Quer maior, menor, de um lado, na outra tela, normal ou minimizada?"
        return await self._hand("window", what)

    async def page(self, arg: str) -> str | None:
        """A página aberta na janela em que ele está."""
        what = PAGE.get(arg.strip().lower())
        if not what:
            return "[confused] Aproximo, afasto, subo, desço ou volto?"
        return await self._hand("page", what)

    async def _hand(self, kind: str, what: str) -> str | None:
        ok = await self._ask({"t": kind, "do": what}, ANSWER_S)
        return None if ok else WINDOW_NOT.get(self._why if ok is False else "", NO_BODY)

    async def size(self, arg: str) -> str | None:
        """O tamanho dela. Devolve a frase a dizer quando não dá."""
        what = SIZE.get(arg.strip().lower())
        if not what:
            return "[confused] Pequena, média ou grande?"
        ok = await self._ask({"t": "size", "do": what}, ANSWER_S)
        return None if ok else SIZE_NOT.get(self._why if ok is False else "", NO_BODY)

    async def file(self, arg: str) -> str | None:
        """O que fazer com o arquivo que ele deixou nos braços dela. Devolve a frase a dizer quando não dá."""
        errand = ERRANDS.get(arg.strip().lower())
        if not errand:
            return "[confused] Quer que eu abra, mostre na pasta ou devolva?"
        ok = await self._ask({"t": "file", "do": errand}, OPEN_S)
        return None if ok else NOT_DONE.get(self._why, "[sad] Não consegui mexer nele agora.") if ok is False else NO_BODY

    async def open(self, name: str, his: str) -> bool:
        """Um programa instalado ou um site; `False` quando não achou, e aí é com as mãos."""
        site = site_he_named(name, his)
        return bool(await self._ask({"t": "launch", **({"site": site} if site else {"program": name.strip()[:60]})}, OPEN_S))

    async def _ask(self, msg: dict, seconds: float) -> bool | None:
        """`None` quando o pet não está ou não respondeu."""
        pet = next((b for b in self.server.bodies if b.kind == "pet"), None)
        if not pet:
            return None
        self._ids += 1
        mine = self._ids
        future = self._asked[mine] = asyncio.get_running_loop().create_future()
        pet.send_json({**msg, "id": mine})
        try:
            return await asyncio.wait_for(future, seconds)
        except asyncio.TimeoutError:
            return None
        finally:
            self._asked.pop(mine, None)

    def done(self, msg: dict) -> None:
        future = self._asked.get(msg.get("id"))
        if future and not future.done():
            self._why = str(msg.get("why") or "")
            future.set_result(msg.get("ok") is True)
