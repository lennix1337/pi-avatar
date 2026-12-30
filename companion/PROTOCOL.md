# Protocolo companion ↔ corpos

O `companion/` (processo Python: cérebro, voz e servidor) fala com o pet (`blood-pet`) por TCP em `127.0.0.1:47800` (configurável), uma mensagem JSON por linha (UTF-8, `\n`). O companion é o servidor; o pet conecta ao iniciar e tenta de novo a cada 2 s quando a conexão cai. Sem companion, o pet funciona como hoje.

Campos desconhecidos são ignorados pelos dois lados; mensagem inválida é descartada sem derrubar a conexão.

## companion → pet

| `t` | Campos | Efeito no pet |
| --- | --- | --- |
| `state` | `listening`, `thinking`, `speaking` (bool) | indicador discreto: ouvindo (olhar atento), pensando (olhar para cima/lado), falando |
| `say` | `id`, `text`, `emotion` | começa a legenda (balão) com `text`; troca a expressão para `emotion` |
| `mouth` | `aa`, `ih`, `ou`, `ee`, `oh` (0..1) | pesos de visema extraídos do PCM de saída, ~30 Hz no relógio do dispositivo de áudio; zero nas pausas do dispositivo ou se nada chegar por 150 ms |
| `emotion` | `name`, `intensity` (0..1) | expressão VRM: `happy`, `angry`, `sad`, `relaxed`, `surprised`, `neutral`; nomes extras (`smug`, `teasing`, `embarrassed`, `bored`, `excited`, `confused`, `serious`) são mapeados pelo pet para combinações das expressões VRM e da pose em `poses.json` → `emotions` |
| `move`, `show` | | um movimento que ela inventou e algo que ela mostra na tela; ver "Corpo livre" |
| `gesture` | `name` | um dos nomes de `GESTURES` em `companion/protocol.py`: `wave`, `nod`, `trust_me`, `celebrate_sale`… Os corpos tocam o clipe de mesmo nome em `models/anim`; os `orb_*` só existem no painel, que desenha o orbe. Nome que o corpo não conhece é ignorado |
| `end` | `id` | fim da fala: a legenda some depois de ~1,5 s, boca fecha |

## pet → companion

| `t` | Campos | Significado |
| --- | --- | --- |
| `hello` | `version` | pet conectado |
| `poke` | `kind`: `pat`, `double`, `drag`, `drop` | o usuário mexeu no avatar; o cérebro pode reagir |

## Corpos remotos (cérebro em outra máquina)

Com o companion em modo `--remote`, a voz sai dele já sintetizada e cada corpo só toca e escuta. As mensagens são as mesmas
em todo corpo: JSON por linha no TCP (pet nativo) ou um JSON por quadro de texto no WebSocket (painel). Linha de até 4 MiB.

### companion → corpo

| `t` | Campos | Efeito |
| --- | --- | --- |
| `audio` | `id`, `rate` (Hz), `pcm` (base64, s16le mono), `fps`, `mouth` (lista de `[aa, ih, ou, ee, oh]`), `seconds` | uma frase. Toca depois da anterior; a boca segue `mouth` pelo relógio da reprodução, com a latência do dispositivo, e o corpo liga um quadro ao outro (60 por segundo fica melhor). Um trecho de zeros de uns 50 ms fecha os lábios (p, b, m). `pcm` vazio: outro corpo está falando, só a boca se mexe. `words` (opcional): `[[palavra, segundos], …]`, em que instante deste trecho começa cada palavra do último `say`, contando de 0 |
| `stop` | | corta o áudio em curso e descarta a fila (ele falou por cima) |
| `board` | `state` (`trabalhando`, `esperando`, `livre`, `sem-sinal`), `title`, `step`, `agents` (`[{name, task, step}]`), `pending` (número), `said`, `panel` (URL) | o que ela está fazendo agora, para o cartão do corpo. Vai no `hello` e a cada mudança |
| `heard` | `text` | o que ela entendeu da fala dele |
| `open` | `url` | abre a URL no navegador padrão. O corpo só abre `http`/`https` igual a um `board.links[].url` ou a `board.panel` do último quadro; o resto é ignorado |
| `glance` | `id` | quer ver a janela na frente dele. O pet responde com `glance`; se a janela é de senha, dinheiro ou navegação privada, responde vazio. Com `film: true`, ver "Assistir junto" |
| `home` | `you` (bool), `body` | onde ela está agora: um corpo só. `you: false` esconde a personagem neste corpo, sem cortar a conversa |
| `look` | `name` | vira este personagem (nome do arquivo `.vrm`, sem a extensão), se o corpo o tem; senão ignora |
| `sound` | `id`, `do` (`pause`, `play`, `next`, `previous`, `mute`, `by`, `to`), `value` | pet: mexe no som do PC. `value`: 1 ou 0 em `mute`, pontos em `by`, porcentagem em `to`. Responde com `did` |
| `launch` | `id`, `program` ou `site` | pet: abre um programa do menu Iniciar pelo nome, ou a primeira página de um site (só o endereço, sem caminho). Responde com `did` |
| `window` | `id`, `do` (`large`, `full`, `before`, `away`) | pet: muda a janela em que ele está. `full` é F11 num navegador e maximizar nos outros. Responde com `did`; `why` diz `desligado`, `jogo`, `sem janela` ou `não deixou` |
| `size` | `id`, `do` (`small`, `big`) | pet: fica pequena ou grande. Responde com `did`; `why` diz `já pequena`, `já grande` ou `agora não` |
| `hearing` | `text` | o que ela já entendeu da fala que ele ainda não terminou; o corpo mostra o fim dela |
| `acted` | `id`, `ok` (bool), `text` | resultado de um `act`; `text` é a frase para mostrar |

O `board` também pode trazer, todos opcionais:

- `todo`: `[{id, key, what, next, choices}]`, o que espera por ele. `choices` são respostas prontas; escolher uma é `act` com `action: "responder"` e `text` igual à escolha.
- `today`: `{figures: [{label, value, tone}], note}`, os números do dia; `tone` é `good`, `warn`, `bad` ou vazio.
- `quota`: `[{name, used}]`, cota de cada conta em %.
- `links`: `[{name, url}]`, as telas dele.
- `hands`: `{task, step}`, só enquanto ela mexe no PC dele. O corpo avisa em âmbar e oferece "Parar" (`halt`).

Em modo remoto não há `mouth` solto: a boca vem dentro de `audio`.

`{"t":"trick","id":7,"name":"soldiers"}`: uma façanha do pet que ele pediu: `up`, `down`, `soldiers`, `pillar`, `steps`, `skate`, `ramp`, `spirits`, `snowball` (uma partida de bola de neve); só da Carmim, `bats`, `moon`, `scythe`; só da Neve, `aurora`, `snowman`, `castle`. O pet responde na hora com `did`; quando não dá, `why` é `sem janela`, `já em cima`, `já no chão`, `no modo grande`, `fora da tela`, `outra personagem` ou `agora não`. Pode levar até 30 s: ela às vezes anda até a janela primeiro.

`{"t":"attend","for":8.0}`: por quantos segundos ele pode falar sem chamá-la pelo nome; `0`, só chamando; `-1`, sempre. O corpo mostra isso junto do microfone. No `board`, `brief` é a tarefa em duas a quatro palavras, para o balão.

### corpo → companion

| `t` | Campos | Significado |
| --- | --- | --- |
| `hello` | `version`, `body` (`pet`, `painel`), `audio` (bool: toca som) | o corpo entrou; pode repetir quando `audio` muda |
| `mic` | `rate`, `pcm` (base64, s16le mono, 20 a 100 ms), `to_her` (bool, opcional) | microfone aberto; o companion detecta a fala. `to_her: true` quando ele segura a tecla de falar: é com ela, mesmo sem dizer o nome. Mandar só enquanto ele deixou o microfone ligado |
| `did` | `id`, `ok` (bool) | pet: se um `sound` ou `launch` deu certo; `false` também quando não há nada tocando ou o programa não existe |
| `mic_off` | | microfone fechado; fecha a fala em curso |
| `text` | `text` | mensagem digitada, para ela responder e, se for o caso, encaminhar |
| `wrote` | `text` | ele escreveu no painel e o pedido já foi entregue ao trabalho; ela só responde na hora |
| `seen` | `on` (bool) | painel: ele está olhando para esta página (visível e com o foco). Ela vem para cá; 4 s depois de ele sair, volta para a área de trabalho |
| `sense` | `busy` (`typing`, `call`, `full`, `game`, `away` ou vazio), `app`, `music` | pet: o que ele faz no PC. Ocupado, ela não puxa conversa; num jogo (`game`), só torce; sem ninguém no PC (`away`), guarda as novidades para a volta. Tecla nunca é lida nem enviada, só o nome do programa |
| `sense` | `event` (`back`, `long_work`, `memory`, `disk`, `deaf`: microfone aberto sem som nenhum), `minutes`, `detail` | pet: algo que vale comentar quando ele estiver livre; vale por 10 minutos |
| `sense` | `event`: `moment`, `lull`; e o campo `watch` | pet: eles assistem a algo juntos; ver "Assistir junto" |
| `sense` | `event`: `scene` | pet: a janela na frente dele mudou e parou de mudar |
| `sense` | `event`: `reflex`, `kind`, `title`, `artist` | pet: algo que ele notou sozinho, sem modelo (`music`, `video`, `broke`, `worked`, `won`, `lost`, `offline`); o gesto já foi feito |
| `beat` | `period`, `ago` | pet: a batida da música que toca no PC, em segundos, e há quanto tempo caiu a última. Vai igual para os outros corpos; `period` 0 é o fim da música |
| `glance` | `id`, `app`, `title`, `text`, `people` (bool), `game` (bool; aí só vem a imagem), `jpeg` (base64, opcional) | pet: o que há na janela. `text` vem do `agent-desktop` ou do leitor de texto do Windows, sem e-mail, número comprido nem chave. `people`: conversa com outra pessoa, só para quando ele mostrar |
| `halt` | | pare tudo: a fala e o que ela faz no PC dele. O corpo já cortou a voz |
| `act` | `id`, `key`, `action` (`responder`, `feito`, `retirar`), `text` | ele decidiu uma pendência no corpo. `id` e `key` vêm de `board.todo`; `text` só em `responder` |
| `look` | `name` | ele escolheu este personagem no corpo, que já trocou |
| `see` | `jpeg` (base64, até 2 MiB) | uma imagem (tela ou câmera) que acompanha a próxima fala |

O som sai só no corpo em que ele mexeu por último (`hello` com `audio`, `mic`, `text`, `poke`).

## Exemplo

```
{"t":"state","listening":false,"thinking":true,"speaking":false}
{"t":"say","id":"u7","text":"Você de novo? Achei que tinha ido dormir.","emotion":"smug"}
{"t":"gesture","name":"tilt"}
{"t":"mouth","aa":0.62,"ih":0.0,"ou":0.08,"ee":0.0,"oh":0.12}
{"t":"end","id":"u7"}
```

## Corpo livre: movimentos que ela inventa

Um clipe de `models/anim` é sempre igual. Aqui ela descreve o movimento, o cérebro compila em números e cada corpo só toca. Os corpos não conhecem nomes de lugares nem formas de mão: recebem tudo resolvido.

### `move` (cérebro → corpo)

```json
{"t":"move","id":"m12","name":"espreguiça torto","seconds":2.4,"in":0.35,"out":0.45,"loop":false,"face":"smug",
 "keys":[
  {"at":0.6,"torso":[8,-10,0],"look":[4,12,-6],"hips":[0,-1.5,0],
   "right":{"frame":"head","wrist":[0.16,0.2,0.08],"points":[0.1,1,0.05],"palm":[-0.25,0.1,0.95],"pole":[1,-0.4,0.1],
            "fingers":{"Index":[2,5,3],"Middle":[4,6,4],"Ring":[6,8,5],"Little":[7,9,6],"Thumb":[-4,0,0,0],"spread":6}},
   "left":null}],
 "aim":{"hand":"right","to":{"text":"Publicar"}},
 "props":[],"fx":[]}
```

- **Eixos e medidas**: os de `scripts/anim/act.mjs`. Graus em `torso` e `look` (arfagem, guinada, rolagem; guinada positiva é para a esquerda dela, rolagem positiva tomba para a direita dela), centímetros em `hips`, metros em `wrist`. `shoulders` (opcional) é `[esquerdo, direito]`, graus que cada ombro sobe. O x da mão cresce para fora do corpo, dos dois lados. `frame` é `chest`, `head` ou `hips`, com a orientação daquele osso.
- **Mão**: `wrist` é onde fica o pulso; `points`, para onde vão os dedos; `palm`, para onde olha a palma; `pole`, para onde vai o cotovelo. `fingers` traz graus por junta, da base à ponta; o quarto número do polegar é a oposição.
- **Chaves**: `at` em segundos, em ordem. Campo ausente mantém o valor anterior; `null` numa mão a devolve ao movimento de baixo. Entre chaves, curva cúbica monótona; ombro, cotovelo e pulso chegam um pouco depois um do outro.
- **Por baixo**: respiração, cabelo, olhar e fala continuam. Só o que as chaves citam é coberto. Um `move` novo, um gesto ou `stop` substitui o que está em cena, com passagem suave.
- **`props`, `fx` e `eyes`** (opcional: olhos fechados, piscada): a mesma forma do `index.json`.
- **`loop`**: `true` repete a cada `seconds`, até outro movimento, um gesto ou `stop`. O cérebro ainda não manda `true`.
- **Entrada e saída**: se a primeira chave tem `at` igual ou maior que `in`, ela mesma é a entrada; senão vale `in`. `out` dura pelo menos um quarto do movimento, até 0,65 s. Em repetição, para sozinho depois de 60 s.
- **Limites, no corpo**: o pulso não dobra mais que 80° nem o antebraço torce mais que 90°; alvo fora do alcance é trazido para perto; no máximo 12 chaves e 12 s. Mensagem malformada é ignorada com um aviso no registro.

### Alvos: `aim.to` e `show.to`

`{"text":"..."}` é o que está escrito na tela (no painel, na página); `{"cursor":true}`; `{"window":true}`, a janela da frente; `{"at":[x,y]}`, partes da tela de 0 a 1. A mão de `aim` aponta para lá enquanto o movimento dura; as chaves trazem uma pose para ela, que vale quando o corpo não acha o alvo.

### `show` (cérebro → corpo)

`{"t":"show","id":7,"to":{"text":"Publicar"},"how":"point"}`: ela vai até lá e mostra. `how` é `point`, `touch` (encosta, sem clicar), `peek` (espia por cima da borda) ou `look`. O corpo responde uma vez com `{"t":"did","id":7,"ok":true}` ou `"ok":false,"why":"não achei"`. Outros valores de `why`: `interrompida`, `não consegui chegar perto`, `não estou na tela`, `outro pedido`, `outro movimento`, `parada`. O texto é procurado só na janela da frente, e nunca em janela privada nem com os olhos dela fechados. Nada é clicado, e ela não cobre o que mostra nem o que ele digita. Só o corpo em que ela está recebe `show`. `id` é um inteiro a partir de 1.000.001: não se confunde com o de `sound` e `launch`, que também respondem com `did`. No painel, ela não sai do lugar: aponta dali e um contorno de luz marca o que ela mostra.

## Assistir junto

Com um vídeo na frente dele, ou um jogo, ela senta e assiste. Quem decide que é um filme é o pet: algo que não é música toca e está na janela da frente (ou enche a tela), ou a janela é de um jogo, há 8 s. Chamada, conversa com outra pessoa, reunião, aula, senha, dinheiro e navegação privada nunca contam. Acaba sozinho: 45 s em pausa, ou 10 s com outra janela na frente.

- `sense` ganha `watch` enquanto dura: `{kind, title, full, hidden}`. `kind` é `video` ou `game`; `full`, enche a tela; `hidden`, o Windows não entrega a imagem (filme protegido), e aí ela só ouve.
- `{"t":"sense","event":"moment","kind":"bang","strength":0.7,"talk":true}` (pet → companion): algo aconteceu. `kind` é `bang` (estouro), `burst` (movimento ou cortes), `flash`, `dark` (apagou) ou `hush` (o som sumiu); `strength` vai de 0 a 1; `talk`, alguém parece estar falando. O pet mede isso sozinho, só com números, e o corpo já reagiu.
- `{"t":"sense","event":"lull"}` (pet → companion): até 6 s depois de um `moment`, ninguém fala mais no filme. A fala dela cabe aqui.
- `glance` com `film: true` (companion → pet): em vez da janela, quer o que acabou de acontecer. A `jpeg` da resposta traz em cima quatro quadros pequenos, um por segundo, e embaixo o agora; `text` vem vazio e `hidden` diz se não há imagem.
- `{"t":"watch","sit":true}` (companion → pet): se ele a quer no canto quando o filme enche a tela. Vai também quando o corpo entra. Sobre um jogo em tela cheia ela nunca é desenhada.

## Vida dela

O que dura mais que uma fala: humor, roupa, a turma, as brincadeiras e o quarto. O cérebro decide e guarda; os corpos só mostram. Tudo é opcional: corpo que não conhece a mensagem a ignora. As de estado vão também no `hello`.

### cérebro → corpo

| `t` | Campos | Efeito |
| --- | --- | --- |
| `mood` | `name`, `level` (0..1) | o humor que dura horas: `calma` (o normal), `alegre`, `empolgada`, `carinhosa`, `manhosa` (quer atenção), `chateada`, `brava`, `sonolenta`. Muda o que ela faz parada, como anda, a cara de descanso. A emoção de uma fala vale por cima, enquanto dura |
| `outfit` | `name` | a roupa: `padrao`, `pijama`, `inverno`, `festa`. Vem de `models/roupas/index.json`; nome que o corpo não tem, fica a de antes. Ela troca com um gesto de gelo, nunca num corte seco: gira (sentada, abre os braços) e a geada sobe dos pés. No meio de uma escalada, queda, fala, gesto ou arrasto, ou com ele digitando, espera acabar |
| `crew` | `spirits`: `[{id, name, color, look, state, task}]` | a turma: cada agente que trabalha é um pequeno espírito de luz. `state`: `working`, `waiting` (espera por ele), `done` (acabou agora), `sleeping`. `color` é `#rrggbb`, sempre a mesma para o mesmo nome. `look` (0 a 9) é o enfeite e o jeito de voar, também fixos por nome; sem ele, o corpo escolhe. `task` cabe em uma linha. Lista vazia: ninguém |
| `room` | `items`: `[{id, kind, label, at}]` | painel: as lembranças no quarto dela. `kind`: `trofeu`, `floco`, `livro`, `jogo`, `quadro`, `planta`, `presente`. `label` é uma frase curta para quando ele aponta; `at`, segundos desde 1970 |

### corpo → cérebro

| `t` | Campos | Significado |
| --- | --- | --- |
| `played` | `what`, `result`, `count` | uma brincadeira acabou. `what`: `snowball`, `chase`, `file`; `result`: `caught`, `missed`, `hit`, `gave`, `returned`; `count`: quantas seguidas. O cérebro quase sempre só guarda no humor; comentar é raro |
| `played` | `kind` (só com `file` e `gave`) | o tipo do que ele deixou nos braços dela, e nada mais: `picture`, `document`, `video`, `audio`, `archive`, `program`, `folder`, `several`, `other`. O nome, o caminho e o conteúdo nunca saem do PC |
| `crewtap` | `id` | ele clicou num espírito: ela conta no que aquele agente está |

### Brincar com ela (só no pet, no modo pequeno)

Ele pede (`trick` com `snowball`) ou, raramente, ela convida quando ele está parado e perto. Ele agarra a bola com o mouse e joga; ela corre, pula e pega, erra ou leva no rosto, e devolve em direção ao ponteiro, onde um clique a pega. Sacudir o ponteiro perto dela começa a perseguição; o ponteiro dele nunca é movido nem preso. Um arquivo arrastado até o corpo dela fica nos braços dela, e ele o arrasta de volta quando quiser. Tudo acaba quando ele digita, entra em chamada, abre algo em tela cheia, chama outra coisa dela ou pede silêncio.

| `t` (cérebro → pet) | Campos | Efeito |
| --- | --- | --- |
| `file` | `id`, `do` (`open`, `show`, `return`) | o arquivo que está nos braços dela: abre no programa de costume, mostra na pasta ou devolve. Responde com `did`; `why` é `sem arquivo`, `programa` (o que executa nunca é aberto assim), `sumiu` ou `não abriu` |
| `hush` | `for` (segundos) | ele pediu silêncio: a brincadeira em curso acaba e ela não convida enquanto durar; `0` libera. Vai também quando o corpo entra |

`count` em `played` são as trocas seguidas da bola (as dela e as dele) ou quantas vezes ela pegou o ponteiro.

### De onde vem a turma

O quadro só lista quem trabalha agora. Quem está lá é `working`; quem some dele fica `done` por 12 s e sai da lista; quem já trabalhou e é citado pelo nome numa pendência (`todo`) é `waiting`; das 22h às 7h, quem trabalhou nas últimas 16 h é `sleeping`. Sem sinal por um minuto, a lista esvazia. A primeira `crew` de uma conexão só mostra quem já estava lá; nas seguintes, quem chega em `working` sai das mãos dela (`crew_hand`) e quem passa a `done` traz uma luz para ela (`crew_light`). Os corpos mostram seis e contam o resto.

### Dentro do cérebro

#### Uma roupa nova

Para os corpos é só dado, sem código: `models/roupas/<nome>.glb` e uma linha em `models/roupas/index.json`, `"<nome>": {"file": "<nome>.glb", "of": "neve"}` (`of`, em qual personagem ela foi cortada, vale `neve` se faltar; ela serve nas outras que trazem as medidas do corpo, `asset.extras.form`). O arquivo é um VRM 1.0 inteiro cujo segundo `buffer` é `../neve.vrm`: rosto, cabelo e pele são lidos de lá, não copiados. Por isso as roupas são refeitas quando `neve.vrm` muda (`scripts/build-roupas.mjs`); uma que não confere com ele é recusada, e ela fica com a que está. Ossos novos vão no fim da lista. O cérebro só manda os nomes de `OUTFITS`, em `vida.py`.

O corpo guarda a última roupa (`outfit` no `pet.json`; `rikaRoupa` no navegador) e já nasce com ela. `RIKA_OUTFIT` escolhe uma nas capturas do pet. `[roupa:pijama]` é a etiqueta de quando ele pede, e chama `life.wear`.

`brain/vida.py` é o dono do humor, da roupa e das lembranças. As outras partes só avisam: `life.feel("venda")` e `life.remember("trofeu", "Primeira venda do ano")`. Os acontecimentos: `venda`, `pronto`, `erro`, `elogio`, `bronca`, `carinho`, `brincou`, `assistiu`, `ganhou`, `perdeu`, `ignorada`, `voltou`.
