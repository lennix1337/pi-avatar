# Roteiro: `pi-avatar`, filme de abertura do README

22 s, 1920x1080, 60 quadros por segundo, 120 batidas por minuto (1 batida = 30 quadros). Fecha em laço: a última imagem encosta na primeira.

**Ideia.** A gota é a casa dela. Ela dorme dentro de uma gota de sangue; a gota cai na barra de tarefas; do respingo nasce a maga, pequena, no seu desktop. Ela faz as coisas que faz de verdade. No fim, o pingo do "i" de `pi-avatar` é a mesma gota, e a câmera entra nela: volta ao começo.

**Cores.** Tinta `#0c0c0c`, tinta clara `#171412`, carmesim `#dc1f3a`, carmesim vivo `#ff4157`, carmesim fundo `#80031f`, osso `#f4f1ea`, cinza `#8a8580`. Nada mais.

**Palavras.** Um verbo por cena, na batida, sobre uma pincelada. Letras: Anton (verbos e nome), JetBrains Mono (o resto).

| Batidas | Tempo | Cena | O que se vê | Palavras | Som |
|---|---|---|---|---|---|
| 0–4 | 0,0–2,0 | GOTA (3D) | Gota de vidro carmesim, enorme, no escuro. Ela está encolhida lá dentro. A gota pulsa com o coração. Na batida 3 estica e se solta. | nenhuma | coração, e só |
| 4–8 | 2,0–4,0 | RESPINGO (3D) | A coroa de sangue abre em câmera lenta: parede fina, dedos altos, gotas que saem das pontas e ficam no ar. Ela sobe do meio e abre os braços. | `CARMIM` | baque, a música entra |
| 8–12 | 4,0–6,0 | ESCALA | Um desktop escuro, com janelas em duas distâncias. Ela anda na barra de tarefas. A câmera chega perto. | `mora na sua barra de tarefas` | passos no tempo |
| 12–16 | 6,0–8,0 | SOBE | Um pilar de cristal de sangue brota da barra e a leva até a borda de uma janela. Ela senta. | `SOBE` | cristal crescendo |
| 16–18 | 8,0–9,0 | PATINA | Ela passa patinando e deixa um rastro de cristal. A câmera corre junto. | `PATINA` | chicote |
| 18–20 | 9,0–10,0 | AGARRA | A bola que você jogou cai, ela pega. | `AGARRA` | estalo na mão |
| 20–25 | 10,0–12,5 | DANÇA | Duas batidas inteira, três de perto. As barras da música e o fundo batem com ela. | `DANÇA` | a música inteira |
| 25–29 | 12,5–14,5 | CÓDIGO | Terminal: duas linhas vermelhas. Ela arma sete lanças; na segunda batida elas voam e cravam nas linhas, que se desfazem. Na batida 27 as linhas voltam certas, e ela comemora. | `DEFENDE` → `COMEMORA` | alarme, sete golpes, vidro |
| 29–32 | 14,5–16,0 | DORME | A cama de cristal dela. Tudo quieto. | `DORME` | sobra o coração |
| 32–42 | 16,0–21,0 | NOME | Três pinceladas: `pi-avatar`, `escrita em Blood`, os números, um por batida. O pingo do "i" é a gota, e bate. Ela está sentada no traço, balançando os pés. | `pi-avatar` · `escrita em Blood` · `abre em 0,5 s · 4,9 MB · 1 programa` | três baques |
| 42–44 | 21,0–22,0 | VOLTA | A câmera mergulha na gota do "i". Dentro, ela dorme. É a primeira imagem. | saem | subida, corta no coração |

**A personagem.** É sempre o modelo do pet, desenhada pelo próprio pet (`pi-avatar.exe --snap`), quadro a quadro: movimento, sombra e contorno iguais aos do desktop. Na gota e no respingo ela entra como carta na cena 3D: a gota refrata a imagem dela e a coroa passa na frente dela. As lanças que voam são desenhadas pelo filme, a partir de onde as do pet estavam.

**Trocar a personagem.** `node capturar.mjs --personagem carmim ...`, uma palavra só. Nada mais muda.

**Trocar os números.** Constante `NUMEROS`, no começo de `pi_avatar/main.blood`.
