# Rika in Blood

The whole pet, written in [Blood](https://github.com/anomalyco/blood) 0.0.28. It reads `../models` and `../poses.json`.
It replaced a pet in Rust (`rune-pet`), which stays in the Git history up to #119.

- `rika/*.blood`: all the logic, from the skeleton to the conversation.
- `rika/win/*.c`, `*.cpp`: only the talk with Windows (window and Direct3D 12, text, sound, keys, OCR, tray, file drag and drop).
- `rika/win/*.hlsl`: the drawing of her and of the ice. After a change, run `pwsh rika/win/build-shaders.ps1`.

## Build and run

You need Visual C++ and Clang (the one in Visual Studio or a standalone one).

```powershell
pwsh blood-pet/scripts/preparar.ps1            # downloads Blood to blood-pet/.blood, once
pwsh blood-pet/scripts/compilar.ps1 -Testar    # Blood unit tests
pwsh blood-pet/scripts/compilar.ps1            # blood-pet/target/pi-avatar.exe
.\blood-pet\target\pi-avatar.exe --test-instance --no-companion --stay-open-ms 20000
.\blood-pet\target\pi-avatar.exe --snap foto.png --scene card-full
```

`--test-instance` opens a second one, without touching the one in use.

## Her sizes

Chosen in the tray menu, on the card or by the companion's `size` message. Ctrl and the wheel over her resize the two large ones.

- **Small:** tiny and free on the desktop. She walks, climbs windows, is thrown, does her magic and plays.
- **Medium:** all of her, standing on the taskbar, 90% of the work area high (50 to 95%). It is the small lens drawn larger, so her pace, her fall and her drag follow her height. She has only the floor and her own body there: no climbing, no throws, no magic, no games (`PetStateMachine.set_grounded`, `State.no_room`).
- **Big:** from the waist up, behind the bottom of the screen.

Shake the pointer around her, small or medium, and she tries to catch it. Only while she may touch the mouse. The rule and its numbers are at the top of `rika/chase.blood`.

## Measured against the Rust pet

Both complete pets, on the same PC (Ryzen 7 9800X3D, RTX 4070 SUPER, 160 Hz), in alternating 10 s runs, with no game and no build. Median.

| | Rust | Blood |
| --- | ---: | ---: |
| Launch until visible (8 times each) | 1,188 ms | **535 ms** |
| Memory in use, idle / walking / talking | 144 / 145 / 151 MB | **130 / 129 / 139 MB** |
| Memory committed, idle / walking / talking | 198 / 200 / 215 MB | **191 / 189 / 202 MB** |
| Graphics card memory | **100 MB** | 104 MB |
| Processor, of one core: idle / walking / talking | 5.0 / 5.8 / 4.5% | **0.8 / 2.7** / 4.8% |
| Frames per second, walking | 80 | 80 |
| Between frames walking, p50 / p99 | 12.5 / 12.9 ms | 12.6 / 13.1 ms |
| Between frames talking, p50 / p99 | 12.5 / 12.9 ms | 12.5 / 14.2 ms |
| Program | 28.8 MB | **4.9 MB** |
| Clean build, no cache | 126 s | **15 s** |

- Processor use varies from run to run: idle, from 1.3 to 7.0% in Rust and from 0.5 to 2.5% in Blood. Talking, it is a tie.
- Graphics card use varied more between runs than between the programs, because the card's clock changes. There is no clear winner.
- The table is from 0.0.26. Version 0.0.27, in runs alternated with it, gave the same results within the variation. It opened in 563 against 557 ms and used 130 against 130 MB walking (`docs/medidas/0.0.28.jsonl`; `b26` and `b27` are the versions).
- Drawing with outlines and cast shadows costs the graphics card more. It went from 0.16 to 0.3 ms per frame at the size in use. With her at 3154 × 1449, it went from 0.35 to as much as 0.9 ms. The program is at 5.8 MB.
- The procedure is in `scripts/medir.ps1`, the data in `docs/medidas/completos.jsonl`.

## Same as the Rust pet

The two programs played the same scenes, with the same clock, and the images were compared pixel by pixel. Rust on the left, Blood on the right.

- Body, hair, outfits, ice, bed, ball, crew and file: average difference of 0.05 to 0.4 out of 255.
- Text on the card and in the bubbles: up to 1 pixel of offset.
- Bones, in 20 films of up to 12 s: at most 0.014 screen pixel.

![ice](docs/gelo.jpg)
![play and outfits](docs/brincar.jpg)
![face](docs/rosto.jpg)
![card and speech](docs/texto.jpg)

## Different from the Rust pet

- The theme: card, bubbles and icon in ink, bone and carmine (`rika/theme.blood`). The images above predate it.
- The magic comes from the model. With `asset.extras.magic: "blood"` in the VRM, `rika/blood.blood` draws each piece of `rika/ice.blood`: liquid blood, lacquer, bone and flesh in `win/props.hlsl`. What she holds swaps `ice_x` for `blood_x` in `models/anim/props.json`. The spells that are only Neve's are in `rika/winter.blood`. `asset.extras.arms_open` opens her arms, in radians, so that her hand does not go into her skirt.
- She finds the beat of the music and dances. In Rust, the capture of the PC's sound delivers nothing (cpal 0.18.2).
- The tray icon comes back when Explorer restarts.
- While he drags a file from her arms, she keeps moving.

## Limits of Blood

- Pre-alpha: a new version can break the code. So `preparar.ps1` pins 0.0.28 and checks the SHA-256.
- `vendor/image` is the official `image` package from 0.0.27, without the tests. Package downloads fail with Git for Windows 2.56.0.windows.1
  (`unable to access 'NUL'`), fixed in 2.56.0.windows.2.
