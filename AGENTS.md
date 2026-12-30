# pi-avatar

A Rika: um avatar VRM que vive na área de trabalho. O pet é o `blood-pet/`, escrito em [Blood](https://github.com/anomalyco/blood) 0.0.27.
O anterior, em Rust, está no histórico do Git até a #119 (`git show 15e054b:rune-pet/`).

- `companion/`: cérebro e voz, em Python. O contrato com os corpos é `companion/PROTOCOL.md`; quem muda uma mensagem muda os dois lados.
- `web/`: o painel. `models/`, `models/anim/`, `poses.json`: o que os dois corpos leem. São gerados pelos `scripts/build-*.mjs`: mude o script, não o arquivo.

## Compilar e conferir

```powershell
pwsh blood-pet/scripts/preparar.ps1               # uma vez: o Blood vai para blood-pet/.blood
pwsh blood-pet/scripts/compilar.ps1 -SoConferir   # tipos, em segundos
pwsh blood-pet/scripts/compilar.ps1               # blood-pet/target/pi-avatar.exe
.\blood-pet\target\pi-avatar.exe --snap foto.png --scene walk --scale 2   # imagem sem abrir janela
```

- Olhe a imagem depois de mudar o que se vê. As cenas estão em `rika/scenes.blood`: `--scene fit` com `RIKA_FIT="small 0.45 film walk 3"` anda 3 s; `RIKA_LINES=arquivo` manda as linhas do companion na hora marcada; `RIKA_OUTFIT` e `RIKA_CHARACTER` escolhem roupa e personagem.
- Ao vivo, sempre com `--test-instance`: a Rika aberta é a que está em uso. Não a feche nem mexa no `pet.json` dela.
- Personagem, roupa, rosto ou cabelo: leia `docs/desenho.md` antes. O traço é o do anime *Re:Zero*; ponha o resultado ao lado de uma ficha dele e passe pelo juiz (`docs/juiz.md`) antes de mostrar ao dono.
- Magia: uma forma nova em `rika/ice.blood` pede a versão da Carmim em `rika/blood.blood`, com outra forma e não só outra cor. Olhe as duas personagens, em fundo escuro e branco.
- Desempenho: `blood-pet/scripts/medir.ps1`, com o PC sem jogo nem compilação. Um `rustc` ao lado muda todos os tempos.
- Companion: `uv run pytest` em `companion/`.

## Escrever Blood aqui

Leia `blood-pet/.blood/share/blood/skill` e `guide/traps.md` antes da primeira edição. O que mais custou no porte:

- `.None` dentro de `if`/`else` pede o tipo inteiro: `Option<T>.None`. `str` não tem `+`: use `"$a$b"` ou `.push`. Um pedaço de `str` que fica guardado precisa de `.clone()`.
- Texto não cruza para o C: passe `[u8]`. Buffer que o C preenche é `mut out: [u8]`.
- O que duas tarefas dividem (`Link`) é `struct` comum, nunca `linear`: `fork` recusa.
- Dentro de `fork`, `Env` só existe com `provide { std.sys.Env.Snapshot }` em volta.
- As tarefas dividem um número de threads igual ao de núcleos. Só espera dentro do C prende uma; canal e mutex não prendem.
- Tudo do Windows fica em `rika/win/*.c|cpp`, atrás de um `extern service`. A lógica fica em Blood.
- O laço (`run.blood`) descansa a partir do começo da volta, não do fim do desenho. Senão cada trabalho extra atrasa o quadro seguinte.

## Regras do dono

- Ela anda no chão da barra de tarefas e sobe nas janelas: os dois ficam.
- Ela nunca pega o foco nem o clique dele fora do corpo dela.
- O repositório é público: nada de nome, caminho pessoal ou conversa em código, texto ou imagem.
