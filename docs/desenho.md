# Como desenhar uma personagem

O que faz um desenho de anime parecer caro, como o pet faz cada coisa e onde mexer. Use antes de criar ou mudar uma personagem, uma roupa ou uma magia.

## O que faltava

A Neve e a Carmim de dezembro de 2026, ao lado de produções grandes, do mais ao menos grave:

1. **Nenhuma linha.** Anime é linha com cor dentro. O arquivo já trazia o contorno e o pet não o desenhava.
2. **Nenhuma sombra projetada.** A franja não fazia sombra na testa, nem o queixo no pescoço, nem o laço no peito. As peças pareciam coladas.
3. **Degradê em tudo.** Pincel macio sobre malha 3D parece plástico.
4. **Sombra cinza.** Escurecer sem mudar o tom deixa a pele suja e o preto morto.
5. **Detalhe igual em toda parte.** Fio fino e risco de mesma largura viram ruído. Falta uma forma grande, poucas médias e algumas pequenas.
6. **Rosto vazio.** Olho pequeno, bochecha grande, nariz borrado, boca larga e sem ponto escuro nos cantos.
7. **Silhueta com quinas.** Manga, laço e babado mostravam os polígonos.

## O que as produções fazem

| Prática | De onde vem | Aqui |
|---|---|---|
| Pouco detalhe na textura, dois ou três tons | Neople, que estudou *Violet Evergarden* | tinta chapada; a luz do shader faz a sombra |
| Cor de sombra própria para rosto, cabelo e roupa, viva e nunca cinza | Neople | `shade` de cada material |
| Mais linhas no cabelo e na gola, em vez de mais textura | Neople | contorno de cada mecha e linhas pintadas com ponta fina |
| Sobrancelha e cílio visíveis sobre a franja | Neople, *Star Rail* | material `lash`, desenhado de novo por cima |
| Rosto claro, com sombra desenhada e não calculada pela malha | *Re:Zero*, *Guilty Gear Xrd*, *Genshin* | o rosto é de um tom só, para onde ela virar; a sombra começa na orelha e no pescoço |
| Brilho do cabelo desenhado, que some fora da luz e dos lados | *Star Rail* | figura `light` do material |
| Qualquer defeito da normal vira mancha | *Guilty Gear Xrd* | normais suaves, sem `normal map` |

A luz existe duas vezes: no pet, em `blood-pet/rika/win/her.hlsl`; no painel, em `web/src/luz.js`. Quem muda uma muda a outra.

## Regras

### Linha
- Tem a cor da área que fecha, bem mais escura. Preto puro só nos cílios.
- Varia: grossa na silhueta e no peso do pano, fina dentro, e termina em ponta.
- Por dentro ela marca costura, dobra e sobreposição. Risco que não explica uma forma sai.

### Luz e sombra
- Dois tons com borda limpa. Um terceiro só no fundo de uma dobra.
- A sombra muda de tom: pele para coral, branco para lilás ou creme rosado, preto para vinho ou azul-noite, ouro para marrom-avermelhado.
- O que está na frente faz sombra no que está atrás. O rosto é a exceção: nada faz sombra nele. Com a cabeça erguida, qualquer mancha ali lê como osso.
- O branco puro é só do brilho do olho, do cabelo e do metal.

### Rosto
O traço da casa é o do anime *Re:Zero*: rosto curto e cheio, olho grande e alto, nariz e boca mínimos. Copie o modo de desenhar, nunca a personagem.

Medidas da ficha de rosto de frente, divididas pela largura do rosto na altura dos olhos. Fora delas o rosto vira boneco.

| Medida | *Re:Zero* | *Relink* e *Ryza 3* |
|---|---|---|
| Do olho ao queixo | 0,71 | 0,57 a 0,66 |
| Largura na altura da boca | 0,74 | 0,65 a 0,68 |
| Largura e altura da íris | 0,16 e 0,19 | 0,17 a 0,19 de largura |
| Distância entre as pupilas | 0,64 | 0,60 a 0,63 |
| Do olho ao nariz, e à boca | 0,39 e 0,71 do caminho até o queixo | |
| Largura da boca | 0,19; no sorriso largo, 0,40 | 0,28 |

Cada personagem tem as suas em `FACE`, no `scripts/build-*.mjs` dela. O molde do rosto do VRoid já é quase o da ficha: mude pouco, e compare a cada mudança.

- O contorno é um arco só, da bochecha ao queixo, sem quina e sem trecho reto. Quina na bochecha com reta até o queixo lê como caveira.
- Olho redondo muito aberto e brilho branco grande também viram boneco.
- Do olho ao topo do cabelo vai 1,95 vez a distância entre as pupilas. Acima disso a testa vira parede. `crown(...)`, em `scripts/figura.mjs`, faz esse ajuste.
- A boca aberta tem contorno fechado, dentes em cima, fundo escuro e língua embaixo (`mouthOf`, em `scripts/rosto.mjs`). Na alegria ela ocupa um quarto do rosto.
- No tamanho de uso, só sobrevivem a cor da íris, a linha do cílio e a da boca. O shader reforça as três.
- Os olhos ficam na metade de baixo da cabeça.
- A íris é alta, a pálpebra de cima a corta e a de baixo quase a toca.
- Da íris para fora: cílio grosso que engrossa para o canto de fora, ponta com a cor da personagem, vinco fino acima, sombra do cílio na íris e no branco do olho.
- Dentro da íris: borda escura, topo escuro, pupila, meia-lua clara embaixo, um brilho grande em cima e um pequeno do lado oposto.
- O branco do olho nunca é branco: é claro, com sombra em cima.
- O nariz é uma marca mínima. A boca é uma linha fina, mais estreita que a distância entre as pupilas, com cantos mais escuros e uma sombra curta embaixo do lábio.
- O queixo é pequeno, com a ponta arredondada.
- O corado é largo e fraco, com dois ou três traços finos.

### Expressão
- Na tristeza o canto de fora do olho cai e a sobrancelha sobe junto ao nariz. Na raiva é o contrário. O molde do VRoid quase não faz isso: as formas estão em `acting`, em `scripts/rosto.mjs`.
- A cabeça baixa pouco: de cima só se vê cabelo.
- A sobrancelha e a pálpebra dizem quase tudo. A boca muda pouco, menos na alegria e no susto.
- O rosto tem cor: cora com a vergonha, a alegria e o carinho; a sombra desce da testa na raiva e na seriedade. São `blush` e `gloom` de cada emoção em `poses.json`, pintados na figura `moods` do rosto.
- A cor chega mais devagar que o olhar.

### Corpo
- Ombro estreito, cintura marcada, quadril e coxa cheios, canela e tornozelo finos. O busto é cheio embaixo e desce suave de cima.
- As medidas de cada uma estão em `figure(...)`, em `scripts/figura.mjs`: ele move o corpo e a roupa juntos, sem mexer nos ossos.

- De lado, a testa, a ponta do nariz e o queixo ficam quase numa reta, com a boca para dentro dela. `depth` em `scripts/rosto.mjs` cuida da profundidade: mudar só a frente deixa um focinho que aparece quando ela olha para cima.
- A mandíbula se confere em cinco vistas: frente, três quartos, perfil, cabeça baixa e erguida. De lado, a borda de baixo sobe em linha quase reta do queixo até embaixo da orelha. Bochecha larga demais nessa altura vira caixa em três quartos; estreita demais vira um V quando ela abaixa a cabeça (`cheeks` e `short` em cada `build-*.mjs`).
- Franja: um arco. No meio acaba sobre a sobrancelha; nas têmporas desce e vira a mecha do lado do rosto, sem corte. Cinco ou seis riscos em grupos desiguais, nunca um pente. A ponta some na pele acompanhando o arco (`hem` e `fade` em `scripts/franja.mjs`).
- Braço: solto, o cotovelo cai na cintura e o pulso perto da virilha. O do VRoid já cumpre a regra (751 mm contra 754 da virilha), mas na ficha da Elsa ele aparenta uns 80% disso. `ARM` em `scripts/juntas.mjs` fica no meio, em 0,87, e encurta ossos, malha e roupa juntos; a mão guarda o tamanho. Meça antes de mudar: braço que parece comprido costuma ser cotovelo travado ou aberto.
- Em repouso e em quase todo gesto o cotovelo pende ao lado do corpo. Cotovelo aberto na altura do peito parece quebrado (`hand` em `scripts/anim/act.mjs`).
- O corpo é sólido ao vivo (`blood-pet/rika/body.blood`): mede a si mesmo pela malha, tira antebraço e mão de dentro do tronco e da cabeça, não deixa o cotovelo travar e limita o punho. `pi-avatar --check-body models/<ela>.vrm` roda todos os gestos em menos de um segundo e diz o que falha, gravado e ao vivo.
- Manga larga é pano, não sino: fios em volta da boca, amarrados entre si (`Sleeve_*`), que caem e batem no braço (`springs.blood`). Um sino preso a um osso funde uma manga na outra. O forro fecha em volta do braço perto da boca: com o braço dobrado, o que está atrás (a própria manga, uma mecha) não aparece dentro dela.
- O contorno se compara inteiro, sobreposto à ficha, nunca por uma largura só. Meia largura por altura abaixo dos olhos, tudo em distâncias entre as pupilas: 0,50 → 0,78; 0,62 → 0,73; 0,72 → 0,65; 0,86 → 0,49; 0,94 → 0,38; 1,02 → 0,25; 1,10 → 0,08; o queixo acaba em 1,14. Cinco por cento mais estreito em toda a volta já parece osso. `cheeks` em cada `build-*.mjs` faz a curva: perto de 1 ou acima, porque o modelo de base já é redondo.
- O braço não é um tubo e nunca é igual dos dois lados. A ficha dele está em `ARM`, em `scripts/braco.mjs`: quanto mede para cima, para baixo, para a frente e para trás em cada altura. Ombro cheio que acaba mais alto por fora; mais fino logo antes do cotovelo; antebraço mais grosso um palmo abaixo dele, mais alto do lado do polegar; pulso achatado, com 0,7 da parte mais grossa. A pele toma essa forma e a manga só diz a folga que tem dela. Mude o braço na ficha, nunca na manga.
- Cotovelo dobrado são duas retas e um canto curto, não uma curva. Dois tubos dobrados fazem um canto que sai 1,41 raio para fora a 90°; na ficha da Elsa ele sai 1,25. O motor calcula esse canto a cada quadro (`point_elbows` em `blood-pet/rika/rig.blood`).
- Os clipes têm 30 quadros por segundo e a tela mostra mais. `Clip.at` (no painel, `Curva`) passa uma curva por eles; em linha reta a velocidade muda em degraus e ela treme.
- Limite de movimento é do motor, medido no modelo, nunca da animação. A coxa sobe até a cintura da saia que ela veste (`Shape.lap`): passando disso, o quadril fica mais alto e os pés não saem do lugar (`Shape.crouch`). Troca de roupa mede de novo.
- Pendurada na mão dele, ela não é tábua: o corpo é um pêndulo, as pernas são outro, preso no quadril, e a cabeça tenta ficar em pé.
- Jogada, ela voa com a velocidade da mão. O giro também vem da mão (`Tumble`) e fecha as voltas a tempo de os pés acharem o chão. No chão ela não para do nada: corre, desliza ou patina no gelo ou no sangue dela (`landings_going`).
- Mão que descansa na outra fica por cima dela, medida pela face e não pelo centro (`THICK`, `BROAD`), e não troca de lugar enquanto as duas se tocam. Sem isso os dedos afundam.
- Cotovelo é dobradiça: dobra só para a frente do braço. O clipe diz onde ficam a mão e o cotovelo; o motor gira o braço no ombro até as costas dele ficarem no canto (`hinged` em `blood-pet/rika/body.blood`). Sem isso, a ponta do osso sai do lado errado e o cotovelo parece uma salsicha. `--check-body` conta os que dobram de lado.
- Braço dobrado atrás da cabeça: a mão vai para o alto da cabeça, não para a nuca. Com o pulso na altura do ombro, os dois ossos se sobrepõem e viram uma nadadeira.
- O painel segue as mesmas regras em `web/src/solido.js`, as da roupa em `web/src/medida.js` e o desenho dos bichinhos em `web/src/bichinho.js`. Mudou um número no pet, mude lá também.
- Num gesto de uma mão, a outra fica onde estava: o clipe não traz esse braço (`unused` em `scripts/anim/act.mjs`). Ao passar na frente do corpo, o antebraço abre para o lado; apontado para quem olha, ele some atrás da mão (`seen`).
- Entre uma junta e outra há ossos que nenhum gesto move (`scripts/juntas.mjs`): dividem a torção ao longo do braço, dobram pela metade no cotovelo e no joelho e no cotovelo levam a ponta para fora. Toda malha passa por `jointed`, e o cotovelo só dobra para a frente.

### Roupa e corpo são separados
- Cada personagem leva no arquivo as medidas da pele por baixo da roupa (`asset.extras.form`): os mesmos pontos do modelo de base, na mesma ordem. A roupa leva as medidas do corpo em que foi cortada.
- Ao vestir, o motor compara as duas e leva cada ponto do pano para onde a pele está no outro corpo (`blood-pet/rika/fit.blood`). A roupa traz os ossos de pano dela; rosto, cabelo e pele são de quem veste. O que ficava na cabeça da outra não vem.
- Para um corpo novo, mude as medidas em `figure(...)` e a ficha do braço e gere o `.vrm`. As roupas servem sem refazer nada.
- Roupa de gelo na personagem de sangue muda de cor sozinha: azul e violeta viram vinho (`in_blood` em `blood-pet/rika/model.blood`). Branco, dourado e preto ficam.

### Cabelo
- Primeiro a forma grande, depois 5 a 9 mechas médias que viram em S, e por fim poucas mechas finas soltas.
- A mecha começa fina, engorda e acaba em ponta. Larguras desiguais, pontas em alturas diferentes.
- A camada de dentro é mais escura e saturada.
- Mechas vizinhas se sobrepõem até o meio e só se separam perto da ponta: a linha sobe do vão e morre ali.
- No alto da cabeça não nasce mecha: o cabelo é uma capa lisa, cortada em 5 a 7 peças largas que se tocam até a cintura (`piece` em `scripts/neve/cabelo.mjs`). Mecha que sai do topo vira tira solta.
- De perfil, a mecha ao lado do rosto fica entre o olho e a orelha e deixa os dois livres.
- O brilho são poucos ovais pequenos, em grupos de dois ou três, numa fileira ao redor da cabeça.
- Um ou dois traços por mecha, da raiz ou da ponta. O meio fica limpo.
- **Franja:** uma cortina, e não tufos soltos: tufo que acaba em ponta parece cabelo molhado, barra reta parece viseira, e 5 ou 6 pedaços largos parecem seis fios. São 8 a 12 mechas de larguras diferentes, com pontas em alturas próximas.
  - **Cabelo claro** (`clear`): a ponta fica transparente onde há rosto atrás e é cabelo até o fim quando vista de lado. Cor de pele pintada na ponta vira placa quando ela cora. Sem contorno: linhas longas, da raiz à ponta, continuam por cima da pele.
  - **Cabelo escuro:** poucas fendas fundas de larguras diferentes, as outras só linha, e cada ponta em gancho para o mesmo lado.
- Mecha solta tem ossos próprios, mais moles perto da ponta (`looseFrom` em `scripts/neve/cabelo.mjs`).
- **Pontas:** cada mecha larga acaba em duas pontas desiguais: uma menor sai de um lado dela, mais curta ou mais comprida. Ela nasce em ponta e por baixo; topo quadrado aparece como remendo. Fio solto só nos lados, dois ou três, numa curva longa: fio fino no meio das costas parece arame.
- **Luz:** quatro a seis gotas separadas, na mesma altura de frente e de lado, nunca uma faixa. Elas ficam debaixo da lâmpada e escorregam pela cabeça quando ela olha para baixo.
- **Cabelo preto** é um cinza quente (`NIGHT` em `scripts/build-carmim.mjs`), com sombra e linha mais escuras que ele. Preto de verdade não deixa ver mecha nenhuma.

#### Em movimento
Jogo grande simula o cabelo fio a fio, e só isso custa mais de 9 ms por quadro. Aqui poucas mechas são simuladas e muitas as seguem (`blood-pet/rika/springs.blood`; no painel, `web/src/cabelo.js`):
- **A mecha guarda a curva do desenho** (`DRAWN`): cada junta mira no lugar em que foi desenhada, e não só na junta de antes. Sem isso a ponta vai primeiro para o lado contrário.
- **Cabeça baixa não entorta o cabelo:** ele segue para onde ela olha, não o quanto ela se inclina. O das costas deita nas costas dela.
- **As mechas de trás se seguram** nas vizinhas (`HairBack`): perto da cabeça andam como um lençol, na ponta se abrem.
- **Cada osso de trás tem um que chega depois** (`_late`, de 45 a 130 ms). A mecha que pesa mais nele se atrasa mais: parado o cabelo é um só, em movimento se abre em fios. Quem não conhece esses ossos vê o cabelo inteiro andar junto.
- **Manga larga empurra o cabelo:** o motor mede a boca da manga onde ela está pendurada, e a mecha passa por fora.
- **Ponta de faixa e de laço** pende como mecha: ossos próprios (`looseEnd` em `scripts/pano.mjs`, grupo `Ribbon`) e a mesma física. A que fica sobre a saia guarda de que lado dela foi desenhada (`under`) e nunca entra por baixo.
- `--time-rig modelo.vrm` diz quanto custa cada etapa do quadro e como a ponta do cabelo responde quando ela anda 10 cm.

### Roupa
- 70% de área calma e 30% de detalhe, perto do rosto, da cintura e das barras.
- O pano tem espessura: barra dobrada, forro de outra cor, costura.
- A dobra nasce de um ponto de tensão (ombro, cotovelo, cintura) e abre dali.
- A borda da roupa é uma linha de vértices, com vivo em geometria (`piping` em `scripts/enfeites.mjs`). Borda recortada na tinta serrilha.
- Metal tem uma faixa escura entre duas claras. Joia tem borda e topo escuros, luz embaixo e um ponto branco.
- A silhueta não mostra polígono na escala de 1,2.

## Como conferir
Antes de mostrar ao dono, passe pelo [juiz](juiz.md).

0. Ponha o rosto ao lado de um de produção grande, na mesma altura do olho ao queixo. Medir sem ver engana, e ver sem medir também.
1. A 1,2, a 0,45 (o tamanho de uso) e só a silhueta.
2. Sobre fundo claro e escuro, de frente, de lado e de costas, com a cabeça reta, erguida e baixa.
3. Olhos fechados, boca aberta e cada expressão.
4. A 0,45 o rosto tem de ser a primeira coisa que se vê.

## Fontes
- [Neople: técnicas de toon shading](https://labs.invenglobal.com/articles/22927/natural-toon-shading-techniques-from-a-dungeon-fighter-technical-artist-at-neople)
- [Guilty Gear Xrd, GDC 2015](https://gdcvault.com/play/1022031/GuiltyGearXrd-s-Art-Style-The), lido em resumo: o PDF estava fora do ar
- [StarRailNPRShader](https://github.com/stalomeow/StarRailNPRShader) e [URPSimpleGenshinShaders](https://github.com/NoiRC256/URPSimpleGenshinShaders), reconstruções de fãs. Só lemos a técnica; nenhum código veio de lá.

As regras de proporção do rosto, de mecha e de dobra são prática comum de desenho, sem uma fonte única.
