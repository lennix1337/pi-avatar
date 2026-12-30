# Companion

Cérebro de uma companheira de desktop em pt-BR: conversa por voz (ou por texto), tem personalidade, lembra do usuário, fala sozinha de vez em quando e comanda o pet (`blood-pet`) pelo protocolo de `PROTOCOL.md` (TCP `127.0.0.1:47800`, JSON por linha; o companion é o servidor).

```
voz/texto ──► Companion (app.py) ──► Pi (--mode rpc, processo persistente, sem ferramentas)
                 │  ▲                     │ tokens em streaming
                 │  └── memória, iniciativa, persona
                 ▼
            PetServer ──► blood-pet  (state, say, mouth, emotion, gesture, end)
```

## Rodar

**No PC (Windows), um comando sobe tudo** — pet + cérebro + voz real:

```
scripts\start-companion.cmd                  # voz real (microfone e alto-falante padrão do Windows)
scripts\start-companion.cmd --text           # mesmo pet, conversa digitada
scripts\start-companion.cmd --doctor         # confere pi, porta, extra de voz e microfone/caixa de som, sem abrir áudio
scripts\start-companion.cmd --no-pet --model anthropic/claude-haiku-5-5
```

Na primeira vez baixa as dependências de voz (`uv sync --extra voice`) e compila o pet; as seguintes abrem em segundos.
O pet é aberto se ainda não estiver rodando e fechado quando o companion sai. Dispositivos de áudio, STT, TTS e
anti-eco ficam em `"voice": {...}` do `companion.json` (`"text_mode": true` faz `--text` virar o padrão).
Sem o extra `voice` (por exemplo na VM Linux) só o modo `--text` funciona e o `uv run pytest` simples passa do mesmo jeito.

Só o companion, sem o pet:

```
cd companion
uv run python -m companion --text            # conversa digitada, sem áudio (precisa do Pi logado)
uv run python -m companion --text --fake-llm # sem rede, respostas de mentira
uv run python -m companion --state-file C:\caminho\harness.json   # eventos do harness (ciRed, merged, workers, waitingOperator, idleMinutes)
uv run pytest                                              # cérebro (sem o extra)
uv run --extra voice pytest tests voice-tests              # cérebro + voz
uv run --extra voice python scripts/e2e_voice.py --out docs/e2e   # conversa completa sem microfone (ver abaixo)
```

`/sair` encerra o modo texto. A voz real é o pacote `companion.voice` (`create_voice()` em `__main__.py` a escolhe; `--text` ou `"text_mode": true` trocam por `FakeVoice`).

## Cérebro remoto

`blood/bin/cerebro --remote`, um programa em Blood (`blood/`), põe cérebro e voz numa máquina sempre ligada, sem GPU, e deixa só o corpo onde ele está: o módulo
`web/dist/rika.js` numa página, ou o `blood-pet` no PC. A voz (Supertonic) e a escuta (Parakeet v3) rodam em CPU.

- `scripts/setup-remote.sh --service` baixa os modelos, compila e prova o programa (`blood/montar.sh`) e liga o serviço `rika`. Rode de novo depois de um merge que mude `companion/`. O programa de antes fica em `blood/bin/cerebro.anterior`.
- Com o microfone aberto, ela reconhece o nome pelo som (`remote/wake.py`), junto com a transcrição. Diga "Rika, aprende a minha voz" para ensinar o seu jeito de chamar: leva cerca de um minuto, "chega" pausa, "continua a aula" retoma e "esquece a minha voz" apaga. As gravações ficam só em `<perfil>/voz/jeito.npz`, nesta máquina.
- `persona_path: "coordenadora"` troca a companhia pela coordenadora: ela lê o quadro do trabalho (`remote.board_url`) e, com a etiqueta
  `[encaminhar]`, entrega as palavras dele, sem mudar nada, ao serviço de `remote.assistant_file`. Ela não tem ferramentas.
- Ela avisa sem ele pedir (`brain/avisos.py`): reunião dez e dois minutos antes, conta e prazo na manhã do dia e perto do fim, venda, site fora do ar.
  O que tem hora vem de `soon` no quadro: `[{id, kind: meeting|deadline|bill, what, at, allDay?, ready?}]`. São até três avisos por hora, fora reunião na hora e
  site fora do ar; em chamada, só a legenda. O que já foi dito e os tipos que ele dispensou ficam em `avisos.json`, na pasta do perfil.
- Um corpo só entra se for um aparelho do mesmo dono na rede Tailscale, e nunca da própria máquina.
- Medido em 4 núcleos ARM Neoverse-N1 já ocupados: escuta de uma fala de 5 s em 0,3 a 0,8 s; uma frase curta de voz em 0,7 a 1,7 s; 2 GB de RAM.

## Jogos

Com `remote.games_port`, ela joga sozinha qualquer jogo que fale o protocolo aberto da Neuro, e narra. Vem um Lig 4 em `http://<remote.host>:<games_port>/lig-4`. Como ligar, fazer um jogo novo e quais já existem: `companion/games/README.md`.

## Configuração

`%APPDATA%\pi-avatar\companion.json` (Linux: `~/.config/pi-avatar/`), todos os campos opcionais:

| campo | padrão | |
|---|---|---|
| `name` | `Jujuba` | nome da personagem |
| `user_name` | vazio | como ela chama o usuário (vazio: "ele") |
| `model` | `anthropic/claude-sonnet-5-5` | modelo do Pi (`provider/id`); `summarizer_model` usa outro para os resumos |
| `pi_command` | `pi` | executável do Pi; a conta/OAuth é a do próprio Pi, o companion nunca mexe nelas |
| `persona_path` | embutida | arquivo de persona próprio (`{name}` e `{user}` são substituídos) |
| `filler_after_s` | `1.2` | só enche o silêncio ("hmm", "peraí") se o primeiro token demorar mais que isso |
| `history_window`, `summarize_after`, `reset_session_after` | 30, 16, 60 | janela de histórico, mensagens novas até resumir, turnos até reiniciar a sessão do Pi |
| `initiative` | ver `config.py` | `silence_s`, `backoff`, `max_interval_s`, `max_unanswered`, `quiet_start_hour`/`quiet_end_hour`, cooldowns… |

Memória e config ficam na pasta de perfil (`memory/default.json`), nunca no repositório. `--profile-dir` troca a pasta.

## Como funciona

- **LLM** (`brain/llm.py`): um `pi --mode rpc --no-session --no-tools --no-extensions ... --system-prompt <persona>` persistente. Só o Pi (OAuth) fala com o modelo. O texto chega em deltas; `SentenceChunker` corta em frases e a primeira frase já é falada enquanto o resto ainda é gerado.
- **Persona** (`brain/persona.md`): personagem original, sarcástica e carinhosa, com exemplos de tom, regras de fala e etiquetas `[smug]`, `[gesture:tilt]` que `brain/tags.py` converte em mensagens `emotion`/`gesture` e remove do texto falado.
- **Memória** (`brain/memory.py`): janela deslizante + resumo periódico (fatos, piadas internas, resumo) feito pelo LLM fora do caminho quente e injetado no começo de cada sessão do Pi.
- **Iniciativa** (`brain/initiative.py`): cumprimento ao subir, fala após silêncio com recuo exponencial e jitter, calada de madrugada (a menos que ele esteja falando), comentário de "ainda acordado", reação a eventos do harness (CI vermelho, merge, esperando por ele) e a toques do pet.
- **Turnos** (`app.py`): estados `listening/thinking/speaking` para o pet, barge-in (corta a fala e a geração, mantém o trecho interrompido no histórico), filler só se o 1º token passar de 1,2 s, resposta de falha falada se o Pi cair.
- **Segurança**: o Pi roda sem ferramentas, sem extensões e sem MCP; o companion não executa comandos nem envia mensagens a ninguém.

## Voz

O orquestrador conversa com a voz por `voiceapi.VoiceIO` (`listen()`, `speak(text, emotion, on_mouth)`, `cancel()`, callback `on_speech_start`). `FakeVoice` implementa isso em console para `--text` e testes.

## Medidas

### Voz offline: fim da fala → primeiro PCM

Em `companion/`, rode o mesmo script contra a revisão base e a versão atual, na mesma máquina:

```sh
base=$(mktemp -d)
git archive df1e36e:companion | tar -x -C "$base"
PI_AVATAR_BENCH_SOURCE="$base" uv run --with numpy --with scipy --with soundfile python scripts/bench_voice_latency.py --save "$base/before.json"
uv run --with numpy --with scipy --with soundfile python scripts/bench_voice_latency.py --before "$base/before.json"
```

O replay usa mic simulado em tempo real e STT/LLM/TTS falsos; mede do último frame de fala até o primeiro PCM enfileirado, sem contar filler nem o atraso físico do alto-falante. O app registra `end_to_first_audio_s` para o primeiro PCM de uma frase da resposta. `!` e `?` fecham a primeira frase mesmo se o próximo token ainda não chegou; o ponto simples ainda espera contexto.

Os testes de voz registram `user_onset_to_virtual_sink_clear_ms` e `cancel_to_dac_abort_ms` no JUnit (`-o junit_family=legacy --junitxml=/tmp/voice.xml`). O modo `auto` usa o PCM recente da saída para subtrair cópias atrasadas antes do VAD e da transcrição. Não substitui a validação com microfone e alto-falante reais; salas e dispositivos podem alterar ou atrasar o eco.

### Persona e Pi RPC

`uv run python scripts/eval_persona.py` roda 15 turnos em pt-BR sem Pi, áudio ou rede e imprime o transcrito. O replay checa brevidade, memória após reinício, repetição e identidade com respostas simuladas; não avalia a qualidade do modelo real.

`uv run python scripts/bench.py --models anthropic/claude-haiku-5-5 ... --turns 13` mede, com o Pi real, o tempo do fim do texto até a primeira frase pronta. `scripts/sample_conversation.py` gera o transcrito de `docs/`.

### Latência (Pi real, 13 turnos, fim do texto → primeira frase pronta)

| modelo | 1º token p50 | 1ª frase p50 | p90 | máx |
|---|---|---|---|---|
| anthropic/claude-haiku-4-5 | 0.37 s | 0.54 s | 0.87 s | 0.93 s |
| anthropic/claude-haiku-5-5 | 0.50 s | 0.63 s | 0.83 s | 0.96 s |
| anthropic/claude-sonnet-5-5 | 0.96 s | 1.33 s | 2.11 s | 4.94 s |
| anthropic/claude-sonnet-4-6 | 1.13 s | 1.73 s | 2.17 s | 2.25 s |

(Numa segunda rodada anterior, sonnet-5-5 deu 0.76 s de p50; há variação de rede.) O padrão é `claude-sonnet-5-5`: no transcrito, o haiku fala em parágrafos e faz pergunta em toda fala; o sonnet responde curto e com opinião, mais humano. Quem preferir latência mínima troca para `anthropic/claude-haiku-5-5` em `companion.json` (p50 0.63 s).

Conversa de exemplo: `docs/sample-conversation.md`.
