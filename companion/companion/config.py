"""Configuração do companion: arquivo JSON no perfil do usuário, com padrões neutros."""

from __future__ import annotations

import dataclasses
import json
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any


def default_profile_dir() -> Path:
    appdata = os.environ.get("APPDATA")
    if appdata:
        return Path(appdata) / "pi-avatar"
    base = os.environ.get("XDG_CONFIG_HOME") or str(Path.home() / ".config")
    return Path(base) / "pi-avatar"


@dataclass
class InitiativeConfig:
    enabled: bool = True
    silence_s: float = 300.0       # silêncio até a primeira fala espontânea
    backoff: float = 2.0           # cada fala sem resposta multiplica o intervalo
    max_interval_s: float = 3600.0
    max_unanswered: int = 3        # depois disso, só volta quando ele falar
    jitter: float = 0.3            # ±30% no intervalo
    quiet_start_hour: int = 0      # madrugada quieta, salvo se ele estiver conversando
    quiet_end_hour: int = 7
    active_window_s: float = 600.0 # "conversando" = falou nos últimos 10 min
    harness_cooldown_s: float = 600.0
    poke_cooldown_s: float = 20.0


@dataclass
class RemoteConfig:
    """Modo --remote: cérebro e voz aqui, corpos em outras máquinas (PROTOCOL.md, "Corpos remotos")."""
    host: str = "127.0.0.1"         # endereço dos corpos TCP; na rede Tailscale, o IP desta máquina
    ws_port: int = 47801            # WebSocket local, atrás do servidor do painel
    board_url: str = ""             # quadro do trabalho em JSON
    assistant_file: str = ""        # JSON com `endpoint` e `token` do serviço que recebe os pedidos; o token também protege o ws
    profile_dir: str = ""           # pasta do coordenador: a conversa escrita entra na fala, e a fala vira voz.jsonl lá
    names: list = field(default_factory=lambda: ["rika", "rica", "ricka", "hika", "erika"])  # com o microfone aberto, só responde quando chamada; [] = responde a tudo
    name_by_sound: bool = False     # reconhece o nome também pelo som, com o jeito que ele ensinou; desligado, só pela transcrição
    natural_voice: str = ""         # pasta de remote/vozes, ex.: "rika": voz no processador desta máquina; vazio = só a neural
    hands_host: str = ""            # nome SSH do PC em que ela mexe; vazio = sem mãos
    hands_model: str = "anthropic/claude-haiku-5-5"
    hands_extensions: list = field(default_factory=lambda: ["~/projetos/pi-agent-desktop", "~/projetos/pi-browser-harness"])
    eyes_model: str = "anthropic/claude-haiku-5-5"   # olha a tela dele pelo pet e decide se vale comentar; vazio = sem olhos
    game_server: str = ""           # mundo do Minecraft em que ela entra, ex.: "100.115.59.64:25565"; vazio = não joga. Precisa de `npm install` em companion/jogo
    games_port: int = 0             # porta em que os jogos feitos para a Neuro falam com ela (games/README.md), ex.: 47802; 0 = não joga
    neural_voice: str = ""          # voz da Microsoft (ex.: pt-BR-ThalitaMultilingualNeural); vazio = só a local, nada sai da máquina
    pitch: int = 0                  # Hz acima do natural
    rate: int = 0                   # % acima do ritmo natural
    voice: str = "F1"               # voz local; também cobre quando a neural falha
    steps: int = 5                  # passos do TTS: menos é mais rápido e mais áspero
    threads: int = 2


@dataclass
class Config:
    name: str = "Jujuba"
    user_name: str = ""
    host: str = "127.0.0.1"
    port: int = 47800
    pi_command: str = "pi"
    model: str = "anthropic/claude-sonnet-5-5"
    spare_model: str = ""           # de outro provedor, para quando a cota do primeiro acaba; vazio = nenhum
    summarizer_model: str = ""      # vazio = o mesmo modelo da conversa
    thinking: str = "off"
    persona_path: str = ""          # vazio = persona embutida; "coordenadora" = a que fala pelo trabalho
    profile_dir: str = ""           # vazio = %APPDATA%/pi-avatar
    history_window: int = 30        # mensagens na janela rolante
    summarize_after: int = 16       # mensagens novas que disparam o resumo
    reset_session_after: int = 60   # turnos até recomeçar a sessão do Pi com memória fresca
    filler_after_s: float = 1.2     # LLM mais lento que isso → "hmm", "peraí"
    llm_timeout_s: float = 40.0
    text_mode: bool = False         # true = conversa digitada (como --text), sem microfone nem áudio
    voice: dict = field(default_factory=dict)   # sobrepõe os padrões de companion/voice/config.py (tts, stt, listen, output...)
    initiative: InitiativeConfig = field(default_factory=InitiativeConfig)
    remote: RemoteConfig = field(default_factory=RemoteConfig)

    @property
    def profile(self) -> Path:
        return Path(self.profile_dir) if self.profile_dir else default_profile_dir()

    @property
    def memory_dir(self) -> Path:
        return self.profile / "memory"


def _merge(obj: Any, data: dict[str, Any]) -> None:
    for f in dataclasses.fields(obj):
        if f.name not in data:
            continue
        cur, new = getattr(obj, f.name), data[f.name]
        if dataclasses.is_dataclass(cur) and isinstance(new, dict):
            _merge(cur, new)
        elif isinstance(new, type(cur)) or (isinstance(cur, float) and isinstance(new, int) and not isinstance(new, bool)):
            setattr(obj, f.name, new)


class ConfigError(ValueError):
    pass


def _reject_constant(name: str):
    raise ValueError(f"constante não permitida em JSON: {name}")


def load_config(path: str | Path | None = None) -> Config:
    cfg = Config()
    p = Path(path) if path else cfg.profile / "companion.json"
    if p.is_file():
        try:
            data = json.loads(p.read_text(encoding="utf-8"), parse_constant=_reject_constant)
        except (ValueError, RecursionError) as exc:
            where = f"linha {exc.lineno}, coluna {exc.colno}: {exc.msg}" if isinstance(exc, json.JSONDecodeError) else ("aninhamento profundo demais" if isinstance(exc, RecursionError) else str(exc))
            raise ConfigError(f"{p} não é um JSON válido ({where})") from exc
        if not isinstance(data, dict):
            raise ConfigError(f"{p} deve conter um objeto JSON ({{...}}), não {type(data).__name__}")
        _merge(cfg, data)
    return cfg
