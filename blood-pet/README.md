# O corpo da Rika em Blood: experimento

O miolo do pet escrito em [Blood](https://github.com/anomalyco/blood) 0.0.26: lê `neve.vrm` e os movimentos, move esqueleto, cabelo e
saia, pisca, anda e desenha na mesma janela transparente. `rika/*.blood` tem toda a lógica. `rika/win/host.c` é só a janela e o Direct3D 12.

**Não substitui o `rune-pet`.** Faltam fala e boca, balão e cartão, bandeja, som e microfone, conversa com o companion, humor, roupas, gelo,
cama, bola de neve e brincadeiras, subir em janelas, ver a tela e o modo grande.

## Medido (29 e 30/12, Ryzen 7 9800X3D, RTX 4070 SUPER, 160 Hz)

"Rust, mesmo miolo" é o código de hoje ligado à mesma `host.c`. Ele separa o que vem da linguagem do que vem de não usar o Rune.

| Mediana | Pet de hoje, completo | Miolo em Blood | Rust, mesmo miolo |
| --- | ---: | ---: | ---: |
| Abertura até o primeiro quadro (8 vezes) | 1.216 ms | 512 ms | 841 ms |
| Memória em uso, parada | 144 MB | 116 MB | 118 MB |
| Memória da placa | 100 MB | 104 MB | 104 MB |
| CPU parada, de um núcleo | 4,7% | 1,7% | 2,8% |
| CPU andando, de um núcleo | 5,2% | 3,4% | 3,7% |
| Placa de vídeo parada (o relógio dela varia) | 21% | 9% | 9% |
| Memória reservada, parada | 197 MB | 187 MB | 170 MB |
| Quadros por segundo andando | 80 | 80 | 80 |
| Entre quadros andando, p50 / p95 / p99 | 12,6 / 12,8 / 13,0 ms | 12,6 / 12,8 / 13,3 ms | 12,6 / 12,7 / 12,8 ms |
| Conta do esqueleto e das molas, por quadro | 0,0083 ms | 0,0076 ms | 0,0083 ms |
| Programa | 28,8 MB | 1,7 MB | não se aplica |
| Compilar do zero | 126 s | 5 s | não se aplica |
| Compilar depois de uma edição (release) | 57 a 62 s | 4 a 5 s | não se aplica |

- O pet de hoje faz muito mais que o miolo. As duas primeiras colunas não são uma troca de igual para igual; as duas últimas são.
- CPU e placa variam muito de uma vez para outra, porque o computador estava em uso. A diferença entre os dois miolos está dentro dessa variação.
- A CPU andando do pet de hoje vem de `hoje.jsonl`: em `intercalado.jsonl` outras compilações atrapalharam.
- A vantagem do Blood na abertura é ler as imagens do modelo: 91 ms contra 310 ms. Ler várias ao mesmo tempo em Rust leva 73 ms e baixa a
  abertura do pet de hoje de 1.216 para 1.026 ms (`abertura-rust-paralelo.csv`).
- Dados brutos em `docs/medidas`, roteiro em `medir.ps1`. As colunas de `abertura*.csv` são versão, rodada, `rustc` ativos, ms e uma sem uso.

## Qualidade

Rust à esquerda, Blood à direita. Cor, nitidez, contorno e transparência da borda iguais a olho. A pose não é do mesmo instante, por isso
cabelo e joelhos diferem. As posições dos ossos calculadas pelos dois lados diferem em menos de 0,02 mm.

![corpo](docs/corpo-rust-blood.png)
![rosto](docs/rosto-rust-blood.png)

## Limites do Blood encontrados

- Pré-alfa, sem compatibilidade entre versões antes da 1.0, e Windows experimental, pelo próprio README dele.
- Baixar pacotes falha com o Git para Windows 2.56 (`unable to access 'NUL'`). Por isso `vendor/image` é uma cópia do pacote na v0.0.26, sem os testes.
- Precisa de Clang 16 ou mais novo e das variáveis do Visual Studio (`vcvars64.bat`).

## Rodar

```powershell
cd blood-pet
pwsh rika/win/build-shaders.ps1   # só depois de mudar her.hlsl
blood build rika.main -o rika.exe
.\rika.exe --root ..\models --force-walk --stay-open-ms 20000
.\rika.exe --time ..\models       # as contas, sem janela
```
