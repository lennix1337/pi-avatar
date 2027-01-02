# pi-avatar

Rika: a VRM avatar that lives on your desktop. The pet is `blood-pet/`, written in [Blood](https://github.com/anomalyco/blood) 0.0.28.
The previous one, in Rust, stays in the Git history up to #119 (`git show 15e054b:rune-pet/`).

- `companion/`: brain and voice. The always-on service is in Blood (`companion/blood/`, built by `montar.sh`); the older program is in Python. What she does goes into both. `companion/PROTOCOL.md` is the contract with the bodies. Whoever changes a message changes both sides.
- `web/`: the panel. Both bodies read `models/`, `models/anim/` and `poses.json`. The `scripts/build-*.mjs` scripts generate them: change the script, not the file.

## Build and check

```powershell
pwsh blood-pet/scripts/preparar.ps1               # once: Blood goes to blood-pet/.blood
pwsh blood-pet/scripts/compilar.ps1 -SoConferir   # types, in seconds
pwsh blood-pet/scripts/compilar.ps1 -Testar       # Blood unit tests
pwsh blood-pet/scripts/compilar.ps1               # blood-pet/target/pi-avatar.exe
.\blood-pet\target\pi-avatar.exe --snap foto.png --scene walk --scale 2   # image without opening a window
```

- Look at the image after you change something visible. The scenes are in `rika/scenes.blood`. `--scene fit` with `RIKA_FIT="small 0.45 film walk 3"` walks for 3 s. `RIKA_LINES=<file>` sends the companion lines at their set times. `RIKA_OUTFIT` and `RIKA_CHARACTER` choose the outfit and the character.
- Live, always use `--test-instance`: the open Rika is the one in use. Do not close her or touch her `pet.json`.
- Character, outfit, face or hair: read `docs/drawing.md` first. The art style is that of the *Re:Zero* anime. Put the result next to one of its character sheets. Pass the judge (`docs/judge.md`) before you show it to the owner.
- Magic: a new shape in `rika/ice.blood` needs a Carmim version in `rika/blood.blood`. Give it another shape, not only another color. Look at both characters, on a dark and on a white background.
- Performance: `blood-pet/scripts/medir.ps1`, with no game and no build running on the PC. A `rustc` alongside changes every timing.
- Companion: `uv run --locked --group voice-logic pytest tests voice-tests` in `companion/`, and `./companion/blood/conferir.sh` for the Blood brain static checks and unit tests (`blood check`, `cargo check --locked`, `clang -O2 -Wall -fsyntax-only`, and `blood test --engine native --release` on Linux x86_64/arm64).
- Web: `npm ci --ignore-scripts && npm run build` in `web/`, then `git diff --exit-code -- web/dist` from the repository root.

## Writing Blood here

Read `blood-pet/.blood/share/blood/skill` and `guide/traps.md` before your first edit. These cost the most during the port:

- `.None` inside `if`/`else` needs the full type: `Option<T>.None`. `str` has no `+`: use `"$a$b"` or `.push`. A slice of a `str` that you store needs `.clone()`.
- Text does not cross into C: pass `[u8]`. A buffer that C fills is `mut out: [u8]`.
- What two tasks share (`Link`) is a plain `struct`, never `linear`: `fork` rejects it.
- Inside `fork`, `Env` exists only with `provide { std.sys.Env.Snapshot }` around it.
- The tasks share as many threads as there are cores. Only a wait inside C holds one; channels and mutexes do not.
- Everything for Windows lives in `rika/win/*.c|cpp`, behind an `extern service`. The logic stays in Blood.
- The loop (`run.blood`) times its rest from the start of the iteration, not from the end of the drawing. Otherwise each extra job delays the next frame.

## Owner's rules

- She walks on the floor of the taskbar and climbs onto windows: both stay.
- In the big mode she stands behind the bottom of the screen and rests her free arms on the top of the taskbar, or on the edge where there is none: `Stream.ledge` says where it is, `Shape.lean_on` puts her on it.
- She never takes focus, and never takes his clicks outside her body.
- The repository is public: no names, personal paths or conversations in code, text or images.
