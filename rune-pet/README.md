# Rika, o pet nativo

Desktop pet nativo em Rust (sem WebView e sem Electron) renderizando o avatar 3D VRM 1.0 (`../models/neve.vrm`, ou o que ele escolher, ver "Use o seu modelo") com o framework **Rune** (`anomalyco/rune`, rev `2312d60bf07a300a3142dace9d067b24f2454488`).

## Arquitetura e notas sobre o Rune

- **Janela nativa transparente e always-on-top**: o Rune oferece `WindowOptions { transparent: true, borderless: true, always_on_top: true, resizable: false, min_size: Some((0.0, 0.0)), ... }` com DirectComposition (`WS_EX_NOREDIRECTIONBITMAP`) no Windows, além de `App::open_inactive()` e `WindowHandle::set_position((x, y))`.
- **Fora da barra de tarefas e do Alt+Tab no Windows**: o pet ganha `WS_EX_TOOLWINDOW` e perde `WS_EX_APPWINDOW` antes de aparecer. Esses dois bits são preservados quando o click-through muda.
- **Renderização 3D VRM 1.0**: o renderizador padrão do Rune (`uber-quad` SDF + Taffy + Parley) é 2D e não inclui cena 3D nem loader VRM. Em vez de criar um segundo dispositivo GPU ou fazer readback para CPU, o `rune-pet` implementa um `rune::compose::Compositor<PetAppState>` (`src/renderer.rs`) que desenha diretamente no `wgpu::Device`, `wgpu::Queue` e `TextureView` do próprio Rune, com:
  - Loader GLB/VRM 1.0 nativo (`src/vrm.rs`): ossos humanoides normalizados (fórmula exata do `@pixiv/three-vrm`), `VRMC_node_constraint` (`aim`, `roll`, `rotation` para mangas/ombros/coxas) e morph targets esparsos/densos para expressões (`happy`, `blink`, etc.).
  - Shader MToon (`src/vrm.wgsl`) com skinning linear na GPU, materiais `MASK` (corte) e `BLEND` (íris e brilho dos olhos, depois do resto), MSAA 4× em alvo transparente e texturas HD até `2048×2048` com mipmaps em streaming (buffers CPU liberados imediatamente após upload para VRAM).
  - Pacing a ~60 FPS durante movimento e 0 FPS em `idle` estabilizado (máquina de estados a 4 Hz com ~0% CPU).
- **Tray e interação**: bandeja do sistema nativa via `rune::Tray`, clique simples (abre o cartão), arraste pela tela (`El::on_drag`) e clique duplo (`El::on_double_press_tx`) alternando poses `cheer` (braços levantados) e `wave`.

## Como preparar e compilar

No Windows, use o Rust com toolchain MSVC e o Windows SDK (inclui `rc.exe` para embutir o ícone e os metadados do EXE).

```powershell
cd rune-pet
pwsh scripts/setup-rune.ps1   # clone esparso pinado de anomalyco/rune em .rune-cache/
cargo test
cargo build --release
```

### Testes a partir da VM Linux

A VM não tem `cargo`. `npm test` na raiz (e a receita `.pi/checks.json`) roda `scripts/pc-test.cmd` no PC por `pc-task`: faz fast-forward de `origin/main` lá e executa `cargo test --quiet` em `rune-pet`. A saída completa fica em `~/.pi/agent/pc-task-logs/pet-test-*.log`; confira a linha `test result:` no log, não só o código de saída do comando.

## Execução e capturas headless

```powershell
# Desktop pet ao vivo na taskbar (bandeja: Pausar / Sair)
.\target\release\pi-avatar.exe
.\target\release\pi-avatar.exe --state-file caminho\harness-state.json   # reações do harness (JSON local)

# Medição solo: imprime avg/min/p5 FPS e working set (RAM) após N segundos e sai
.\target\release\pi-avatar.exe --force-walk --measure-secs 25 --stats-file stats.json

# Capturas PNG headless usando o tooling nativo do Rune (--snap + --scene)
.\target\release\pi-avatar.exe --snap docs\rune-shot-idle.png --scene idle --scale 2
# cenas: idle, walk, landing, drowsy, arms-up, mood-worried, mood-celebrate, mood-working, mood-wave, mood-sleep, delight-pat, fit,
#        talk-aa, talk-oh, emo-smug, emo-embarrassed, emo-excited, emo-confused, listening, thinking, subtitle-long, card, card-full, card-day, big-idle, big-talk, hands, big-hands
```

## Companion (conversa)

O pet é cliente TCP do companion (`companion/PROTOCOL.md`, linhas JSON). Conecta em `--companion host:porta`,
senão em `%APPDATA%\pi-avatar\pet.json` (`{"companion":"host:porta"}`), senão em `127.0.0.1:47800`,
e tenta de novo a cada 2 s; sem companion funciona como antes.

```powershell
.\target\release\pi-avatar.exe --companion 127.0.0.1:47800   # padrão
.\target\release\pi-avatar.exe --no-companion
.\target\release\pi-avatar.exe --companion-replay scripts\talk-20s.jsonl   # toca um fluxo gravado (t em segundos)

python scripts\fake_companion.py serve          # companion falso, conversa roteirizada
python scripts\fake_companion.py serve --remote  # quadro, voz (um tom), "ouvi", corte e outro corpo falando
python scripts\fake_companion.py emit > x.jsonl  # gera o fluxo de replay
pwsh scripts\measure-companion.ps1              # FPS/RAM: ocioso, sem companion, replay de 20 s e replay + cauda
```

### Corpo de um cérebro em outra máquina

- **Voz** (`src/audio.rs`): as frases de `audio` tocam em ordem no dispositivo padrão. O stream abre na taxa da
  frase e o Windows converte para a do dispositivo; ele fecha 1,5 s depois da última frase e na hora com `stop`.
  A boca segue `mouth` pelo relógio do que sai no alto-falante. Sem dispositivo de som, só a boca se mexe.
- **Microfone**: desligado até ele ligar, no cartão ou na bandeja. Vai em blocos de 40 ms a 16 kHz e nada é
  guardado. Aberto, há um selo âmbar ao lado dela e o botão do cartão fica âmbar.
- **Tecla de falar** (`src/keys.rs`): Ctrl+Alt+R, ou a de `talk_key` em `pet.json` (ex.: `"Ctrl+Shift+F9"`). Segurar abre o
  microfone enquanto dura, e o áudio vai com `to_her`. Um toque curto liga ou desliga o microfone, como o botão do cartão. Aberto, ele fica aberto
  também nas próximas vezes (`"mic": true` em `pet.json`), ela só responde ao nome, e o silêncio não sai do PC.
- **Parar**: Esc duas vezes em 480 ms, de qualquer programa, corta a voz e manda `halt`. Só vale enquanto ela fala ou
  mexe no PC (`board.hands`). Com um programa de administrador ou travado na frente o Windows esconde as teclas; enquanto ela
  mexe no PC, o Esc vira um atalho registrado e chega mesmo assim (`src/keys.rs`). Nesse caso há também um selo âmbar perto dela e "Parar" no topo do cartão.
- **Cartão** (`src/card.rs`, um overlay do Rune): um clique nela abre e fecha, e Esc fecha. Mostra o que ela está fazendo,
  "Precisa de você" (o item aberto tem as respostas prontas, um campo, "Já fiz" e "Retirar", que viram `act`), a equipe,
  os números do dia, a cota, as telas e a última fala. O que o `board` não traz não aparece. Enter envia o texto. Aberto, ela fica parada e o balão some.
- **Humor**: `board` usa os mesmos humores do arquivo de estado. A pose dura 15 s a cada mudança e depois ela
  volta a andar; o balão fica. Sem companion vale o `--state-file`.
- **Bandeja**: Falar com a Rika, Abrir painel, Silenciar voz, Modo grande, Pausar, Sair.

### Use o seu modelo

No cartão, abra "Personagem": a lista tem os `.vrm` de `../models` e os de `%APPDATA%\pi-avatar\models`. "Adicionar arquivo
.vrm…" copia um arquivo para essa pasta e já troca; soltar o arquivo em cima dela faz o mesmo. A troca é na hora e a
escolha fica em `pet.json` (`character`). Servem VRM 1.0 e VRM 0.x (`src/vrm0.rs` lê o formato antigo como o novo), por
exemplo os do VRoid Studio e do VRoid Hub. Texturas acima de 2048 são reduzidas. Se o arquivo não serve, fica quem estava e
o cartão diz por quê. O espaço dela na janela é medido em cada modelo com todas as poses (`VrmModel::figure`), então nada
é cortado além da cintura no modo grande. Para conferir, a cena `fit` desenha a janela inteira:

```powershell
$env:RIKA_CHARACTER = "avatar"; $env:RIKA_FIT = "big 0.45 gesture wave 1.2"   # modo, tamanho, pose|gesture|talk|walk|lip|film, nome, segundos
.\target\release\pi-avatar.exe --snap fit.png --scene fit --scale 1
```

### Movimentos

`src/motion.rs` toca os clipes de `../models/anim` (VRMA e `index.json`). Cada osso tem uma fonte por quadro: a pose parada, o
clipe do corpo, o da fala ou o gesto. Quando a fonte muda, o osso continua do ângulo e da velocidade que tinha e chega ao novo
movimento com início e fim suaves, então dá para interromper a qualquer hora. Parada, ela varia a cada 8 a 20 s; falando, o
clipe segue a emoção. Humor do trabalho vira um gesto e um jeito de ficar, nunca uma pose
parada. O quadril é medido em alturas de quadril, por isso os clipes servem em qualquer modelo. Sem a pasta, valem as poses de
`poses.json`; carregada, em queda e pousando, sempre. `film` roda o pet do primeiro quadro com uma história (`working`,
`waiting`, `greeting`, `drag`…): `$env:RIKA_FIT = "big 0.45 film working 3"`.

### Corpo livre

`src/free.rs` toca um movimento que o cérebro escreve na hora (`move` em `../companion/PROTOCOL.md`) por cima do que ela estiver
fazendo, com a mesma conta de `../scripts/anim/act.mjs`: mão no alvo, cotovelo pelo `pole`, pés no chão. O pulso e o antebraço têm
limite, e a mão e o cotovelo não entram no corpo. `src/target.rs` acha na janela da frente o texto que ela aponta, primeiro pelos
nomes que o programa dá às partes e depois pelo texto da imagem, sempre no PC e fora da linha que desenha. Janela reservada e
"Não olhar a tela" valem aqui também. `src/show.rs` leva ela até lá (`PetStateMachine::approach` escolhe o lugar) e responde `did`.

`film lines` toca as mensagens de um arquivo, uma por linha, `segundos json`: `$env:RIKA_LINES = "x.txt"; $env:RIKA_FIT = "small 0.45 film lines 3"`.
`--time-find "título" "texto"` diz em quanto tempo e onde o texto foi achado numa janela, nunca o que ela leu.

### Andar

São sete andares, escolhidos pelo humor, pela hora e pela distância: passeio, alegre, saltitado, na ponta dos pés, corrida,
arrastado e firme. Cada um tem começo (duas versões), ciclo, freada (duas) e meia-volta, em `../models/anim/pet`, uma pasta que
o painel e os programas antigos não leem. `scripts/anim/gaits.mjs` planeja os passos um a um: o pé que está no chão não se move,
e o chão percorrido (`root`, em alturas de quadril) sai dos passos. `src/gait.rs` junta as partes, sempre onde os pés combinam, e
a posição na tela vem de `root`. O clipe é feito para a direita; para a esquerda ele é espelhado.

No modo pequeno a janela fica parada e ela anda dentro da tela transparente, em fração de pixel: uma janela só para em pixel
inteiro e nunca se move no mesmo instante que o desenho. A janela só muda de lugar quando ela chegaria à borda. O ritmo dos
quadros é um número inteiro de atualizações do monitor (`src/pacing.rs`): a 160 Hz, 53 por segundo parada e 80 andando.

`RIKA_WALK` escolhe o andar de `--force-walk` e das cenas `film walk`, `go-right`, `go-left` e `go-edge`. Com `RIKA_TRACE=x.jsonl` a
cena grava, quadro a quadro, onde pés, quadril e mãos aparecem na área de trabalho: um pé de apoio não pode sair do lugar.

### Subir, cair e ser carregada

`src/stunt.rs` escolhe como ela sobe pela altura da borda: pulinho para sentar, salto com giro ou escalada pela lateral da janela, às
vezes com um escorregão. Ela anda até a lateral mais próxima que esteja à vista, comece a até um salto do chão e tenha espaço ao lado.
Alto demais e sem lateral para segurar, só o gelo leva. A queda depende do motivo (ela quis, a janela sumiu, ele soltou) e da altura:
curta, se debatendo, de costas, com cambalhota ou planando com a saia; o pouso começa um instante antes do chão. Na mão dele ela pende
como um pêndulo. Os clipes vêm de `scripts/anim/falls.mjs` (sobre as tomadas CC0 da Mesh2Motion) e `stunts.mjs`: mão e pé que seguram
ficam presos ao mundo, e `fit` marca os que esticam até a altura da janela.

### Conviver com ele

`src/sense.rs` olha o que ele faz: que uma tecla desceu (nunca qual), o cursor, o ponto de texto e se algo ocupa a tela inteira. Se ela
cobre o que ele digita, ou o cursor para em cima dela enquanto ele trabalha, ela fica transparente ao clique na hora e vai para o lugar
menos usado. Se ele vai atrás, é com ela: para e olha. Enquanto ele escreve, nada de acenar nem escalar; com jogo ou apresentação em tela cheia,
ela some, e ao lado de um filme ela senta no canto (abaixo). Ela é uma só: quando ele olha o painel, `home` a tira daqui, e na volta ela desce planando. `film type` e `film reach` mostram.

### Ver a tela dele

`src/eyes.rs` compara uma miniatura da janela da frente a cada 1,5 s. Quando ela muda e para, `src/reading.rs` lê o texto pelo próprio
Windows e `src/reflex.rs` reage sozinho: música, vídeo, erro no terminal, teste que passou, vitória. Nada disso usa modelo. O cérebro só
pede a janela (`glance`) quando quer comentar ou quando ele começa a falar; aí o texto vem do `agent-desktop` das mãos dela, se ele
estiver neste PC. Senha, banco, compra e navegação privada nunca são olhados, e a decisão é tomada aqui. "Não olhar a tela", na bandeja, desliga tudo.
`pi-avatar.exe --time-eyes` mede cada parte e grava só os tempos em `%TEMP%\rika-olhos.txt`.

### Assistir junto

`src/sofa.rs` percebe que ele vê um vídeo ou joga e ela senta numa poltrona de gelo no canto, virada para a tela. Enquanto dura, e só aí,
`src/film.rs` sente o filme cinco vezes por segundo: 40 por 24 pontos da imagem e o volume do que o PC toca viram um número, e quando ele
salta ela se assusta na hora e avisa o cérebro (`moment`). Só números saem dali; os quatro quadrinhos dos últimos segundos ficam na memória
e só vão quando o cérebro pede. `--time-film imagens.rgb som.f32` passa um filme gravado pelo mesmo caminho (quadros crus de 160 por 96, cinco por
segundo, e som de dois canais a 48 000 em `f32`) e grava os momentos em `%TEMP%\rika-filme.txt`. `RIKA_FILM="0 0 2560 1440 full"` com `film lines` a mostra sentada.

`--act "climb side 700"` ou `--act "fall gone air_flail land_sit 800"` repetem uma cena na tela com `--test-instance`; `--frames-file x.csv`
grava o tempo de cada quadro.

### Gelo

Perto de uma em cada três subidas e quedas é com magia, sem repetir a última. Sobe por uma coluna que cresce sob os pés, por degraus
ou pelas costas de soldados de gelo que saltam em corrente e caem de polegar para cima. Desce por uma rampa de patins, com espíritos,
na neve, sobre uma flor de gelo ou no colo de dois soldados. De vez em quando patina na barra de tarefas. `src/ice.rs` desenha tudo
com triângulos no mesmo passe dos adereços; sem magia, nada é calculado. O gelo não entra na máscara de clique.

Para as capturas: `RIKA_FIT="small 0.45 film climb 3"` com `RIKA_STUNT="soldiers 700"` (jeito e altura da borda), ou `film fall` com
`RIKA_STUNT="dropped air_back land_sit 600"` (motivo, queda, pouso, altura). `RIKA_ICE` força uma ajuda (`Caught`, `Ramp`, `Snow`,
`Shield`, `Spirits`) ou nenhuma (`no`).

`src/moments.rs` faz ela reagir por conta própria ao quadro, ao carinho, à hora e ao silêncio, com os gestos de `moments.json`.
`src/props.rs` desenha o que ela segura. Emoção ou traço que o programa não conhece em `poses.json` é ignorado.

### Uma só

Há um pet por sessão do Windows: abrir de novo só faz a que já está rodando dar sinal. Um build de teste usa
`--test-instance` para rodar ao lado.

### Modo grande

Pela bandeja ou pelo botão do cartão ela aparece da cintura para cima no canto inferior direito, com 45% da altura da
tela (`src/stream.rs`). Não anda nem sobe em janelas: respira, balança, segue o cursor e olha em volta, e se mexe mais com
o volume da voz. Cabelo, saia, mangas e acessórios usam as molas do próprio modelo, com uma brisa leve (`src/springs.rs`), nos dois modos. A legenda é branca com contorno, em duas linhas.
Arrastar muda o lugar e Ctrl+roda sobre ela muda o tamanho, de 30% a 80%. Modo, tamanho e lugar ficam em `pet.json`
(`mode`, `size`, `x`, `y`). Entre os dois modos ela cresce ou encolhe em 0,6 s: a janela é uma tela transparente fixa,
com lugar para o maior tamanho e os braços abertos, e só a câmera se move. Se um gesto passaria da borda do monitor, ela
chega um pouco para o lado ou encolhe enquanto ele dura. Roda a 30 FPS parada e a 60 quando fala ou se mexe.

Lábios (aa/ih/ou/ee/oh) animados pelos visemas do PCM, sincronizados ao relógio de saída. Sem
`mouth`, começam a fechar após 150 ms. Os perfis em `poses.json` → `emotions` combinam pesos
VRM (`expr`: happy, angry, sad, relaxed, surprised), pálpebras e postura sutil;
gestos são animações aditivas curtas; a fala sobrepõe os humores do harness e aparece como legenda
no balão (quebra de linha, até 3 linhas visíveis, some ~1,5 s após `end`). Durante a conversa o
pet fica parado; o loop só é acordado pelo companion quando a conversa está inativa, porque o Rune
renderiza a cada wake e um wake por mensagem `mouth` somaria quadros ao pacer de 60 FPS.

A versão release do Windows abre sem console e fica acessível pelo ícone **Rika**
na bandeja. Clique com o botão direito no ícone e escolha **Sair** para fechar.
Para gravar a saída de `--measure-secs`, use `--stats-file stats.json` ou, no cmd:

```cmd
target\release\pi-avatar.exe --measure-secs 25 > stats.json
```

No modo ocioso, o pet alterna olhares laterais e pequenos suspiros. Ao aproximar o cursor,
os olhos reagem primeiro e a cabeça acompanha; carícias lentas também contam em telas com DPI alto.
O piscar varia de ritmo, às vezes vem em dobro, e dá lugar aos olhos fechados no sono.
Na fala, os olhares e piscadas ociosos cedem aos gestos e expressões da conversa.
Ao mudar o humor do harness, o pet faz um gesto breve: abaixa a cabeça com o CI vermelho,
se anima com um PR mesclado ou acena com a cabeça quando está trabalhando ou precisa da sua atenção.

Em modo automático, a pose ociosa fica sonolenta após um período de inatividade no Windows, mais cedo à noite. O avatar consulta apenas o tempo agregado desde a última atividade e a hora local; não recebe eventos de teclado nem guarda ou envia esses sinais. A expressão cede ao olhar, ao carinho e aos humores do harness. As cenas headless e os modos forçados não consultam esses sinais.

## Métricas medidas (Windows, NVIDIA GeForce RTX 4070 SUPER, DX12, pet sozinho, 25 s)

| | Antes (v1) | Depois (v2) |
| --- | ---: | ---: |
| FPS médio (idle) | 27,7 | **60,33** |
| FPS médio (walk) | não medido | **60,33** |
| FPS médio (auto) | não medido | **60,33** |
| FPS mínimo / p5 (walk) | — | 54,13 / 58,17 |
| RAM idle (working set) | 113 MB | **129,1 MB** |
| RAM walk | 117 MB | **117,4 MB** |
| RAM auto | — | 109,3 MB |
| Binário release | 22,05 MB | 23,4 MB |

Com a Rika (28/12, 15 s, mesma placa): 60,0 FPS parada e andando (p5 58,7 e 58,4), 122 MB nas duas.
Com as texturas de 2048 (28/12): pequena 60,0 FPS e 156 MB; grande parada 30,0 FPS e 156 MB; grande falando 58,8 FPS e 147 MB.

O pacer (`src/pacing.rs`) ancora o próximo frame no instante atual quando o timer dispara cedo,
evitando que ticks de 15,6 ms do Windows derrubem 1 frame a cada ~16 (teste de regressão
`jittered_15_6ms_windows_ticks_stay_above_55_fps`).

Capturas em `docs/rune-shot-*.png` (idle, walk, arms-up, cada humor do harness e o toque extra, `delight-pat`: faíscas ao fazer carinho na cabeça / duplo clique).
