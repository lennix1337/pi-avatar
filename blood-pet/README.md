# Rika em Blood

O pet inteiro escrito em [Blood](https://github.com/anomalyco/blood) 0.0.27. Lê `../models` e `../poses.json`.
Ele tomou o lugar de um pet em Rust (`rune-pet`), que está no histórico do Git até a #119.

- `rika/*.blood`: toda a lógica, do esqueleto à conversa.
- `rika/win/*.c`, `*.cpp`: só a conversa com o Windows (janela e Direct3D 12, letras, som, teclas, OCR, bandeja, arrastar arquivos).
- `rika/win/*.hlsl`: o desenho dela e do gelo. Depois de mudar, `pwsh rika/win/build-shaders.ps1`.

## Compilar e rodar

Precisa do Visual C++ e do Clang (o do Visual Studio ou o avulso).

```powershell
pwsh blood-pet/scripts/preparar.ps1    # baixa o Blood para blood-pet/.blood, uma vez
pwsh blood-pet/scripts/compilar.ps1    # blood-pet/target/pi-avatar.exe
.\blood-pet\target\pi-avatar.exe --test-instance --no-companion --stay-open-ms 20000
.\blood-pet\target\pi-avatar.exe --snap foto.png --scene card-full
```

`--test-instance` abre uma segunda, sem tocar na que está em uso.

## Medido contra o pet em Rust

Os dois pets completos, no mesmo PC (Ryzen 7 9800X3D, RTX 4070 SUPER, 160 Hz), em voltas alternadas de 10 s, sem jogo e sem compilação. Mediana.

| | Rust | Blood |
| --- | ---: | ---: |
| Abrir até aparecer (8 vezes cada) | 1.188 ms | **535 ms** |
| Memória em uso, parada / andando / falando | 144 / 145 / 151 MB | **130 / 129 / 139 MB** |
| Memória reservada, parada / andando / falando | 198 / 200 / 215 MB | **191 / 189 / 202 MB** |
| Memória da placa de vídeo | **100 MB** | 104 MB |
| Processador, de um núcleo: parada / andando / falando | 5,0 / 5,8 / 4,5% | **0,8 / 2,7** / 4,8% |
| Quadros por segundo, andando | 80 | 80 |
| Entre quadros andando, p50 / p99 | 12,5 / 12,9 ms | 12,6 / 13,1 ms |
| Entre quadros falando, p50 / p99 | 12,5 / 12,9 ms | 12,5 / 14,2 ms |
| Programa | 28,8 MB | **4,9 MB** |
| Compilar do zero, sem cache | 126 s | **15 s** |

- O processador varia de uma volta para outra: parada, de 1,3 a 7,0% em Rust e de 0,5 a 2,5% em Blood. Falando, há empate.
- O uso da placa de vídeo variou mais entre voltas do que entre os programas, porque o relógio dela muda. Não dá para dizer quem ganha.
- A tabela é da 0.0.26. A 0.0.27, em voltas alternadas com ela, deu o mesmo dentro da variação: abrir em 563 contra 557 ms, 130 contra 130 MB andando (`docs/medidas/0.0.27.jsonl`; `b26` e `b27` são as versões).
- O desenho com contorno e sombra projetada custa mais à placa de vídeo: de 0,16 para 0,3 ms por quadro no tamanho de uso, e de 0,35 para até 0,9 ms com ela em 3154 × 1449. O programa passou a 5,8 MB com as fontes e as magias.
- Roteiro em `scripts/medir.ps1`, dados em `docs/medidas/completos.jsonl`.

## Igual ao pet em Rust

Os dois programas fizeram as mesmas cenas, com o mesmo relógio, e as imagens foram comparadas ponto a ponto. Rust à esquerda, Blood à direita.

- Corpo, cabelo, roupas, gelo, cama, bola, turma e arquivo: diferença média de 0,05 a 0,4 em 255.
- Letras do cartão e dos balões: até 1 ponto de deslocamento.
- Ossos, em 20 filmes de até 12 s: no máximo 0,014 ponto de tela.

![gelo](docs/gelo.jpg)
![brincadeiras e roupas](docs/brincar.jpg)
![rosto](docs/rosto.jpg)
![cartão e fala](docs/texto.jpg)

## Diferente do pet em Rust

- O tema: cartão, balões e ícone em tinta, osso e carmim (`rika/theme.blood`). As imagens acima são de antes dele.
- A magia vem do modelo: com `asset.extras.magic: "blood"` no VRM, cada peça de `rika/ice.blood` é desenhada por `rika/blood.blood` (sangue líquido, laca, osso e carne em `win/props.hlsl`), e o que ela segura troca `ice_x` por `blood_x` em `models/anim/props.json`. As magias só da Neve estão em `rika/winter.blood`. `asset.extras.arms_open` abre os braços dela, em radianos, para a mão não entrar na saia.
- Ela acha a batida da música e dança. No Rust a captura do som do PC não entrega nada (cpal 0.18.2).
- O ícone da bandeja volta quando o Explorer reinicia.
- Enquanto ele arrasta um arquivo dos braços dela, ela continua se mexendo.

## Limites do Blood

- Pré-alfa: uma versão nova pode quebrar o código. Por isso `preparar.ps1` fixa a 0.0.27 e confere o SHA-256.
- `vendor/image` é o pacote oficial `image` da 0.0.27, sem os testes. Baixar pacotes falha com o Git para Windows 2.56.0.windows.1
  (`unable to access 'NUL'`), corrigido na 2.56.0.windows.2.
