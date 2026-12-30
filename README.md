# pi-avatar

[![Carmim nasce de uma gota de sangue, anda na barra de tarefas, sobe num jorro de sangue, patina, dança, defende o código e dorme](filme/laco.webp)](filme/filme.mp4)

<sub>Clique para ver com som. O filme também é em Blood, feito com o [Bloodshot](https://github.com/anomalyco/bloodshot): [fontes](filme/fonte/README.md).</sub>

**Uma maga de sangue que mora na sua barra de tarefas.** Ela anda, sobe nas janelas, conversa, brinca, dorme no caixão dela e reage ao seu código: CI vermelho, PR mesclado, sua vez.

Escrita em [Blood](https://github.com/anomalyco/blood). Sem WebView e sem Electron: um programa de 6 MB que abre em meio segundo no Windows.

![Carmim entre quatro ghouls, sob a lua de sangue, no alto de um jorro, com a foice, virando morcegos, descendo um rio de sangue, no trono, no caixão e na poça que a segura na queda](blood-pet/docs/carmim.jpg)

## Personagens

| | |
| --- | --- |
| **Carmim** | A maga de sangue. Jorros, rios e ghouls no lugar do gelo. Só dela: virar morcegos, a foice e a lua de sangue. Veste as roupas da Neve na cor dela. Um morceguinho redondo a visita e dorme no ombro dela. |
| **Neve** | A maga de gelo, com quatro roupas. Só dela: a aurora, o boneco de neve e o castelo. Quem a visita é uma raposinha de neve. |
| **A sua** | Qualquer VRM: arraste o arquivo até ela, ou use "Adicionar arquivo" no cartão. |

![Neve sob a aurora, com o boneco de neve e diante do castelo de gelo](blood-pet/docs/neve.jpg)

A escolha fica no cartão, que abre com um clique nela. As magias saem sozinhas de vez em quando, ou quando você pede: "faz a lua", "chama os soldados", "vira morcego".

**Pegue e jogue.** Ela balança na sua mão, voa com a velocidade do arremesso e gira conforme ele. No chão ela corre, desliza ou patina no gelo ou no sangue dela.

**Ela mexe no seu PC, se você deixar.** Provoque com o mouse perto dela: ela tenta pegar, e quando pega leva o ponteiro na mão por um instante. Um puxão devolve. Peça "tela cheia", "maximiza" ou "minimiza" e ela muda a janela em que você está. Sozinha, ela aumenta o vídeo que você parou para ver e pausa a música numa chamada. No menu da bandeja, "Não mexer no mouse e nas janelas" desliga tudo isso. Ela nunca clica nem escreve.

## O que tem aqui

- `blood-pet/`: o pet. Como compilar, medidas e comparação no [README dele](blood-pet/README.md).
- `companion/`: o cérebro e a voz, em Python. O contrato com o pet está em `companion/PROTOCOL.md`.
- `models/avatar.vrm`: modelo de exemplo (licença MIT da pixiv, em `models/avatar.vrm.LICENSE.txt`).
- `models/neve.vrm` e `models/carmim.vrm`: as personagens da casa, geradas por `scripts/build-neve.mjs` e `scripts/build-carmim.mjs` (origem e licença no `.LICENSE.txt` de cada uma). Os scripts dividem `vroid.mjs` (leitura, tinta e gravação), `medidas.mjs` (roupa medida no corpo), `pano.mjs` (costura e desenho) e `enfeites.mjs` (laço, vivo de ouro, joia e o traço das dobras). O cabelo da Neve fica em `neve/cabelo.mjs`.
- `models/roupas/`: as roupas, cortadas na Neve e geradas por `scripts/build-roupas.mjs`. São refeitas quando `neve.vrm` muda. Servem em qualquer personagem da casa: o motor ajusta a roupa ao corpo de quem veste. Como criar outra: `companion/PROTOCOL.md`, "Uma roupa nova".
- `models/anim/`: biblioteca de movimentos em VRMA (CC0), gerada por `scripts/build-anim.mjs`. O `index.json` diz tipo, corpo, laço, tempos de entrada e saída, emoções, peso e alcance das mãos. Com `"arms": false`, o clipe só move tronco e cabeça: os braços ficam com o movimento de baixo. Um clipe pode trazer rosto, boca, pálpebras e objetos de luz (`props.json`); `moments.json` diz que gestos cabem em cada momento (venda, tarefa pronta, algo quebrou), e o painel e o pet leem o mesmo arquivo.
- `docs/desenho.md`: como desenhar uma personagem no traço da casa: medidas do rosto, linha, sombra, cabelo e roupa.
- `poses.json`: poses e as 13 emoções. `shapes` são os traços do rosto do VRoid (sobrancelha, olho, boca); `expr` é a mistura das cinco expressões do VRM, para um modelo sem esses traços.

## Início rápido (Windows)

Precisa do Visual C++ e do Clang.

```powershell
pwsh blood-pet/scripts/preparar.ps1
pwsh blood-pet/scripts/compilar.ps1
.\blood-pet\target\pi-avatar.exe
```

Para ligar o humor do pet a um harness, passe `--state-file caminho\estado.json` com os campos `ciRed`, `merged`, `workers`, `waitingOperator` e `idleMinutes`.

## Medido

RTX 4070 SUPER, contra o mesmo pet em Rust: abre em 535 ms (antes 1.188), usa 130 MB (antes 144) e 5 MB de disco (antes 29). A tabela inteira e as imagens lado a lado estão no [README do pet](blood-pet/README.md).
