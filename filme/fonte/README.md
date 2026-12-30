# Filme do pi-avatar

22 segundos, escritos em Blood com o [Bloodshot](https://github.com/anomalyco/bloodshot). Imagem, letras, líquido e música saem daqui. Nada foi baixado, fora as duas letras (licença OFL, em `fontes/`).

## O que é cada arquivo

| Arquivo | Conteúdo |
|---|---|
| `pi_avatar/main.blood` | A montagem: cenas, palavras, tempos. Os números do cartão final são a constante `NUMEROS`. |
| `pi_avatar/gota.blood` | As cenas em 3D: a gota e o respingo. |
| `pi_avatar/mesa.blood` | O desktop: barra de tarefas, janelas, câmera. |
| `pi_avatar/tinta.blood` | Cores, pincelada e papel de parede de pontos (Metal). |
| `pi_avatar/som.blood` | A trilha e os efeitos, amostra por amostra. |
| `respingo.blood` | A coroa de sangue, esculpida quadro a quadro como campo de distância. Roda uma vez (1 minuto). |
| `tomadas.json`, `capturar.mjs` | As tomadas da personagem, filmadas pelo próprio pet. |
| `laco.mjs` | O filme como imagem animada, sem som. |

## Fazer de novo

Precisa de um PC com Windows (para o pet), de um Mac com Apple Silicon e Xcode (para o filme) e de FFmpeg nos dois. Tudo fica numa pasta só, `filme/`.

1. No Windows, filme a personagem. O nome do modelo é uma palavra: `models/<nome>.vrm`.

   ```
   node capturar.mjs --exe pi-avatar.exe --raiz <pasta com models/ e poses.json> --personagem carmim --saida tomadas --sem-cor
   ```

   Com `--sem-cor`, só a tomada `festa` troca de cor: o balão dela é verde no pet. Sem essa opção, o verde vira carmesim em todas.

2. No Mac, dentro de `filme/`, com esta pasta em `filme/fonte` e as tomadas em `filme/tomadas`:

   ```
   git clone https://github.com/anomalyco/bloodshot && cd bloodshot
   git checkout 66d4c0de2c7ddb5597998497d1265cdf8f19600f
   ./scripts/bloodshot setup
   mkdir -p src/examples/studies && cp -R ../fonte/pi_avatar src/examples/studies/
   cp ../fonte/respingo.blood src/examples/flagship/
   ./scripts/bloodshot build respingo && ./target/respingo ../cache/coroa 120
   ./scripts/bloodshot verify pi_avatar
   BLOODSHOT_DENOISE=oidn ./target/pi_avatar --preset print --crf 13 --set amostras=32 -o target/filme-mestre.mp4
   ```

   `verify` termina sem o `CLEAN`, com 178 avisos: 81 de coisas que entram ou saem de repente nos cortes, 96 de espaçamento e margem, e 1 do contraste de uma palavra em um quadro, enquanto ela some. Os três tipos já existiam; ninguém conferiu os avisos um por um.

   A luz foi conferida para não piscar mais de três vezes por segundo em área grande. Confira de novo se mexer em luz ou câmera:

   ```
   ./scripts/bloodshot qa --video target/filme-mestre.mp4 --seam
   ```

3. Para uma imagem só: `./target/pi_avatar --still quadro.png --at f0`.

4. As cópias para a página, com o filme mestre na mesma pasta:

   ```
   ffmpeg -y -i filme-mestre.mp4 -c:v libx264 -preset veryslow -b:v 3350k -maxrate 12M -bufsize 12M -pix_fmt yuv420p -pass 1 -an -f mp4 /dev/null
   ffmpeg -y -i filme-mestre.mp4 -c:v libx264 -preset veryslow -b:v 3350k -maxrate 12M -bufsize 12M -pix_fmt yuv420p -pass 2 -c:a aac -b:a 128k -movflags +faststart filme.mp4
   node laco.mjs filme-mestre.mp4 laco.webp
   ```
