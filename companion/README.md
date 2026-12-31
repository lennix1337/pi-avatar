# Companion

The brain of a desktop companion that speaks Brazilian Portuguese: she talks by voice (or text), has a personality, remembers the user, speaks on her own now and then, and drives the bodies (`blood-pet` and the web panel) with the protocol in `PROTOCOL.md`.

There are two programs here:

- **`blood/`: the remote brain, in Blood.** One program, always on, on a machine without a GPU. It is the one that runs as the `rika` service. There is no Python in it.
- **`companion/`: the older program, in Python.** It runs everything on the PC, with the local voice. The files that both share are data: the personas (`companion/brain/*.md`) and the game pages (`companion/games/paginas/`).

A change to a message or to what she does goes into both while the two exist.

## Remote brain

```
bodies ◄──TCP / WebSocket──► bin/cerebro --remote ──► pi (--mode rpc, persistent process, no tools)
 (pet, panel)                  │ listening, voice, turns, memory, initiative, notices, games
                               └─ ONNX Runtime and the voice, through their C interfaces
```

`blood/bin/cerebro --remote` puts brain and voice on an always-on machine and leaves only the body where he is: the module `web/dist/rika.js` on a page, or `blood-pet` on the PC. Voice and listening (Parakeet v3) run on the CPU.

- `scripts/setup-remote.sh --service` downloads the models, compiles and proves the program (`blood/montar.sh`), and starts the `rika` service. Run it again after a merge that changes `companion/`. It needs Linux arm64, clang 16 or newer, Rust, OpenSSL 3, `libmpg123` and `pi`.
- `blood/montar.sh` alone only compiles. The new program takes the place of the old one only after it passes `--prova` on that machine: each model and library opens, and `pi` starts the way the service starts it and answers. The old one stays in `blood/bin/cerebro.anterior`.
- With the microphone open, she recognises her name by its sound (`blood/nome.blood`), together with the transcription. Say "Rika, aprende a minha voz" to teach her your way of calling: it takes about a minute, "chega" pauses, "continua a aula" resumes and "esquece a minha voz" erases. The recordings stay only in `<profile>/voz/jeito.npz`, on that machine.
- `persona_path: "coordenadora"` turns the companion into the coordinator: she reads the work board (`remote.board_url`) and, with the tag `[encaminhar]`, delivers his words, unchanged, to the service in `remote.assistant_file`. She has no tools.
- She speaks up without being asked (`blood/avisos.blood`): a meeting ten and two minutes before, a bill or a deadline in the morning of the day and near the end, a sale, a site that is down. What has a time comes from `soon` in the board: `[{id, kind: meeting|deadline|bill, what, at, allDay?, ready?}]`. At most three notices an hour, except a meeting on the hour and a site that is down; during a call, only the caption. What was already said and the kinds he dismissed stay in `avisos.json`, in the profile folder.
- A body gets in only if it is a device of the same owner on the Tailscale network, and never from the machine itself.
- Measured on 4 ARM Neoverse-N1 cores: 1.4 GB of RAM with voice and listening in use, and the first sound of an answer 0.6 to 0.8 s after it starts to be made. Other work on the machine makes it slower.

The files she writes (memory, score, notices, mood) have the same format in both programs, so either one can take over the same profile folder.

## Games

With `remote.games_port`, she plays by herself any game that speaks Neuro's open protocol, and comments on it. It comes with a Connect Four at `http://<remote.host>:<games_port>/lig-4`. How to turn it on, how to make a new game and which ones exist: `companion/games/README.md`.

## Configuration

`~/.config/pi-avatar/companion.json` on Linux, `%APPDATA%\pi-avatar\companion.json` on Windows. Every field is optional:

| field | default | |
|---|---|---|
| `name` | `Jujuba` | the character's name |
| `user_name` | empty | what she calls the user (empty: "ele") |
| `model` | `anthropic/sonnet` | Pi's model. A family without a version (`sonnet`, `haiku`, `opus`; `luna`, `terra`, `sol` in `openai-codex`) opens its newest one; `summarizer_model` uses another one for the summaries |
| `pi_command` | `pi` | Pi's executable; the account and OAuth are Pi's own, the companion never touches them |
| `persona_path` | built in | your own persona file (`{name}` and `{user}` are replaced) |
| `filler_after_s` | `1.2` | fills the silence ("hmm", "peraí") only if the first token takes longer than this |
| `history_window`, `summarize_after`, `reset_session_after` | 30, 16, 60 | history window, new messages before a summary, turns before Pi's session restarts |
| `initiative` | see `blood/config.blood` | `silence_s`, `backoff`, `max_interval_s`, `max_unanswered`, `quiet_start_hour`/`quiet_end_hour`, cooldowns… |
| `remote` | see `blood/config.blood` | address, ports, board, voices and threads of the remote mode |

Memory and configuration stay in the profile folder (`memory/default.json`), never in the repository. `--profile-dir` changes the folder.

## How it works

Names of files are those of `blood/`; the Python program is divided in the same way.

- **Model** (`pi.blood`): one persistent `pi --mode rpc --no-session --no-tools --no-extensions … --system-prompt <persona>`. Only Pi (OAuth) talks to the model. The text arrives in pieces; it is cut into sentences, and the first one is already spoken while the rest is still being generated.
- **Persona** (`companion/brain/persona.md`): an original character, sarcastic and affectionate, with examples of tone, rules of speech and tags such as `[smug]` and `[gesture:tilt]`. `conversa.blood` turns them into `emotion` and `gesture` messages and takes them out of the spoken text.
- **Memory** (`memoria.blood`): a sliding window plus a periodic summary (facts, inside jokes, a digest) made by the model away from the conversation and placed at the start of each Pi session.
- **Initiative** (`iniciativa.blood`): a greeting when she starts, a line after silence with exponential backoff and jitter, quiet at dawn (unless he is talking), a comment on "still awake", and reactions to the work and to touches on the pet.
- **Turns** (`turno.blood`): the states `listening/thinking/speaking` for the bodies, barge-in (cuts the speech and the generation, and keeps the interrupted part in the history), a filler only if the first token takes more than 1.2 s, and a spoken answer if Pi fails.
- **Tasks and state** (`laco.blood`, `estado.blood`): one state behind one lock. Whoever waits for something rings when the state changes; heavy work (`oficina.blood`) runs in its own lanes.
- **Safety**: Pi runs without tools, extensions or MCP; the companion executes no commands from the model and sends messages to nobody. The hands on his PC are a separate Pi, only if configured.

## Local program (Python)

**On the PC (Windows), one command starts everything**, pet, brain and voice:

```
scripts\start-companion.cmd                  # real voice (Windows default microphone and speaker)
scripts\start-companion.cmd --text           # same pet, typed conversation
scripts\start-companion.cmd --doctor         # checks pi, port, voice extra, microphone and speaker, without opening audio
scripts\start-companion.cmd --no-pet --model anthropic/haiku
```

The first time it downloads the voice dependencies (`uv sync --extra voice`) and compiles the pet; the next ones open in seconds. The pet is opened if it is not running yet and closed when the companion leaves. Audio devices, STT, TTS and echo cancelling are in `"voice": {...}` of `companion.json` (`"text_mode": true` makes `--text` the default). Without the `voice` extra only `--text` works, and plain `uv run pytest` passes all the same.

Only the companion, without the pet:

```
cd companion
uv run python -m companion --text            # typed conversation, no audio (needs Pi logged in)
uv run python -m companion --text --fake-llm # no network, made-up answers
uv run python -m companion --state-file C:\path\harness.json   # harness events (ciRed, merged, workers, waitingOperator, idleMinutes)
uv run pytest                                              # brain (without the extra)
uv run --extra voice pytest tests voice-tests              # brain and voice
uv run --extra voice python scripts/e2e_voice.py --out docs/e2e   # a whole conversation without a microphone
```

`/sair` ends the text mode. The orchestrator talks to the voice through `voiceapi.VoiceIO` (`listen()`, `speak(text, emotion, on_mouth)`, `cancel()`, callback `on_speech_start`). `create_voice()` in `__main__.py` chooses the real one (`companion.voice`) or `FakeVoice`, a console version for `--text` and tests.

### Measures

**Offline voice, from the end of his speech to the first PCM.** In `companion/`, run the same script on the base revision and on the current version, on the same machine:

```sh
base=$(mktemp -d)
git archive df1e36e:companion | tar -x -C "$base"
PI_AVATAR_BENCH_SOURCE="$base" uv run --with numpy --with scipy --with soundfile python scripts/bench_voice_latency.py --save "$base/before.json"
uv run --with numpy --with scipy --with soundfile python scripts/bench_voice_latency.py --before "$base/before.json"
```

The replay uses a simulated microphone in real time and fake STT, LLM and TTS. It measures from the last frame of speech to the first queued PCM, without the filler or the speaker's physical delay. The app records `end_to_first_audio_s` for the first PCM of a sentence of the answer. `!` and `?` close the first sentence even if the next token has not arrived; a plain full stop still waits for context.

The voice tests record `user_onset_to_virtual_sink_clear_ms` and `cancel_to_dac_abort_ms` in the JUnit file (`-o junit_family=legacy --junitxml=/tmp/voice.xml`). The `auto` mode uses the recent output PCM to subtract delayed copies before the VAD and the transcription. It does not replace a check with a real microphone and speaker: rooms and devices can change or delay the echo.

**Persona and Pi.** `uv run python scripts/eval_persona.py` runs 15 turns in Brazilian Portuguese without Pi, audio or network and prints the transcript. It checks brevity, memory after a restart, repetition and identity with simulated answers; it does not judge the real model's quality.

`uv run python scripts/bench.py --models anthropic/claude-haiku-5-5 ... --turns 13` measures, with the real Pi, the time from the end of the text to the first complete sentence. `scripts/sample_conversation.py` makes the transcript in `docs/`.

| model (real Pi, 13 turns) | 1st token p50 | 1st sentence p50 | p90 | max |
|---|---|---|---|---|
| anthropic/claude-haiku-4-5 | 0.37 s | 0.54 s | 0.87 s | 0.93 s |
| anthropic/claude-haiku-5-5 | 0.50 s | 0.63 s | 0.83 s | 0.96 s |
| anthropic/claude-sonnet-5-5 | 0.96 s | 1.33 s | 2.11 s | 4.94 s |
| anthropic/claude-sonnet-4-6 | 1.13 s | 1.73 s | 2.17 s | 2.25 s |

(In an earlier round, sonnet-5-5 had a p50 of 0.76 s; the network varies.) The default is the newest sonnet: in the transcript, haiku speaks in paragraphs and asks a question in every line; sonnet answers short and with an opinion, more human. For the lowest latency, use `anthropic/haiku` in `companion.json`.

Sample conversation: `docs/sample-conversation.md`.
