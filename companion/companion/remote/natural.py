"""A voz natural, na placa de vídeo do PC dele (`voz-pc/servidor.py`). O SSH que abre o processo é também o caminho do som."""

from __future__ import annotations

import asyncio
import json
import logging
from typing import AsyncIterator

log = logging.getLogger("companion.natural")
PORT = 47850
RATE = 48000
RETRY_S = 30.0
FIRST_S, NEXT_S = 0.32, 0.48   # o primeiro pedaço sai cedo; os outros, maiores, seguem a boca melhor
SILENT_S = 4.0
STYLES = {"neutral": "natural, conversational", "happy": "cheerful, smiling", "excited": "very excited, energetic", "surprised": "surprised, wide-eyed",
          "teasing": "teasing, playful", "smug": "smug, playful", "embarrassed": "shy, embarrassed, soft", "sad": "sad, gentle", "angry": "annoyed, pouting",
          "bored": "bored, sighing", "relaxed": "calm, warm", "confused": "confused, curious"}


class NaturalVoice:
    def __init__(self, host: str, command: str):
        self.host, self.command = host, command
        self.ready = False
        self._turn = asyncio.Lock()   # a placa faz uma frase por vez, na ordem

    async def keep(self) -> None:
        """Mantém o processo aberto; PC desligado ou placa ocupada deixam `ready` falso, e a outra voz assume."""
        while True:
            process = await asyncio.create_subprocess_exec(
                "ssh", "-T", "-o", "BatchMode=yes", "-o", "ControlMaster=no", "-o", "ControlPath=none", "-o", "ConnectTimeout=10", "-o", "ExitOnForwardFailure=yes",
                "-o", "ServerAliveInterval=5", "-o", "ServerAliveCountMax=3", "-L", f"127.0.0.1:{PORT}:127.0.0.1:{PORT}", self.host, self.command,
                stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)
            try:
                while line := await process.stdout.readline():
                    self.ready = line.strip() == b"pronta"
                    log.info("voz natural: %s", "pronta" if self.ready else line.decode(errors="replace").strip()[:80])
            finally:
                self.ready = False
                if process.returncode is None:
                    process.terminate()
            log.info("voz natural desligada; tento de novo em %d s", RETRY_S)
            await asyncio.sleep(RETRY_S)

    async def pieces(self, text: str, emotion: str) -> AsyncIterator[bytes]:
        """PCM s16le a RATE, em pedaços prontos para tocar."""
        body = json.dumps({"text": text, "style": STYLES.get(emotion, "")}).encode()
        async with self._turn:
            reader, writer = await asyncio.open_connection("127.0.0.1", PORT)
            try:
                writer.write(b"POST / HTTP/1.0\r\ncontent-length: %d\r\n\r\n" % len(body) + body)
                head = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), SILENT_S)
                if b" 200 " not in head.split(b"\r\n", 1)[0]:
                    raise ConnectionError("placa ocupada")
                size = int(FIRST_S * RATE) * 2
                while True:
                    try:
                        yield await asyncio.wait_for(reader.readexactly(size), SILENT_S)
                    except asyncio.IncompleteReadError as end:
                        if len(end.partial) > 1:
                            yield end.partial[:len(end.partial) // 2 * 2]
                        return
                    size = int(NEXT_S * RATE) * 2
            finally:
                writer.close()
