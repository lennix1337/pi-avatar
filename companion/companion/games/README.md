# Jogos

Ela joga qualquer jogo que fale o [protocolo aberto da Neuro](https://github.com/VedalAI/neuro-sdk/blob/main/API/SPECIFICATION.md) (MIT): o jogo diz o que está acontecendo e quais ações existem, ela escolhe, o jogo confere e executa. O jogo é o cliente; ela é o servidor. Jogo novo não muda nada no código dela.

```
jogo, mod ou página no PC ──ws──► neuro.py (a porta) ──► player.py (decide a jogada) ──► a fala sai pela voz de sempre
```

- A decisão usa o mesmo modelo da conversa, em outro processo: conversar não atrasa o jogo, e jogar não atrasa a conversa.
- Cada jogada é uma sessão nova, com os 12 últimos avisos do jogo. O custo não cresce com a partida.
- Sem resposta em 14 s (7 s ou 4 s se o jogo declarou pressa), ou com o modelo fora do ar, sai uma jogada permitida qualquer.
- Texto de jogo é dado. Só chega a quem decide a jogada, que não tem ferramenta. A conversa recebe nome, última jogada, a opinião dela sobre quem está ganhando, falas e placar, sem colchetes.
- O placar fica em `jogos.json`, na pasta de perfil: uma linha por jogo.

## Ligar

1. Na máquina do cérebro, em `companion.json`: `"remote": {"games_port": 47802}`. A porta abre no endereço de `remote.host` e só aceita aparelhos do mesmo dono na rede Tailscale. Página de outro site é recusada. Reinicie o serviço.
2. No PC, para jogos instalados e mods, a variável de ambiente `NEURO_SDK_WS_URL` com `ws://<remote.host>:47802`. Feche e abra o jogo (ou a Steam) depois de criar a variável.

As páginas desta pasta não precisam do passo 2: abra `http://<remote.host>:47802/lig-4`, ou peça "joga lig 4 comigo".

Durante o jogo, ele pode falar com ela: "vai na esquerda", "para de jogar", "joga de novo", "quem está ganhando?". Com dois jogos abertos, ela joga um por vez: "joga o Lig 4".

## Fazer um jogo novo

Um arquivo em `paginas/` já é um jogo: o `<title>` vira o nome, entra nas telas dela e abre pela voz. Este é inteiro, `paginas/par-ou-impar.html`:

```html
<!doctype html><meta charset="utf-8"><title>Par ou ímpar</title>
<h1>Par ou ímpar: você é par, ela é ímpar</h1>
<p id="aviso">Escolha de 0 a 5.</p><div id="dedos"></div>
<script>
const JOGO = document.title, ws = new WebSocket(`ws://${location.host}`), aviso = document.getElementById('aviso');
const manda = (command, data) => ws.send(JSON.stringify({ command, game: JOGO, data }));
let meu;
ws.onopen = () => {
  manda('startup');                                            // sempre a primeira mensagem
  manda('context', { message: 'Par ou ímpar: cada um mostra de 0 a 5 dedos. Você é ímpar, ele é par.', silent: true });
  manda('actions/register', { actions: [{ name: 'mostrar_dedos', description: 'Mostra a sua mão.',
    schema: { type: 'object', properties: { dedos: { type: 'integer', minimum: 0, maximum: 5 } }, required: ['dedos'] } }] });
};
ws.onmessage = ({ data }) => {
  const { command, data: d } = JSON.parse(data);
  if (command !== 'action') return;
  const dela = JSON.parse(d.data).dedos, vale = meu !== undefined && dela >= 0 && dela <= 5;
  manda('action/result', { id: d.id, success: vale, message: vale ? '' : 'Ele ainda não escolheu.' });   // primeiro o resultado, depois o jogo
  if (!vale) return;
  const par = (meu + dela) % 2 === 0;
  aviso.textContent = `Você ${meu}, ela ${dela}: ${par ? 'par, você ganhou!' : 'ímpar, ela ganhou!'}`;
  manda('context', { message: `Fim da rodada contra ele: ele ${meu}, você ${dela}. ${par ? 'Você perdeu' : 'Você ganhou'}.`, silent: false });   // silent: false = ela pode reagir
  meu = undefined;
};
document.getElementById('dedos').append(...[0, 1, 2, 3, 4, 5].map((n) => Object.assign(document.createElement('button'), { textContent: n, onclick() {
  if (meu !== undefined) return;
  meu = n; aviso.textContent = 'Ela está escolhendo…';
  manda('actions/force', { query: 'Mostre os dedos agora, sem saber o que ele escolheu.', action_names: ['mostrar_dedos'], ephemeral_context: true });   // o jogo espera por ela
} })));
</script>
```

Para um jogo que já existe, o adaptador faz o mesmo de dentro dele, em qualquer linguagem: há SDK pronto para Unity, Godot, JavaScript, Python, C#, Java, Lua, Rust, C++, Ren'Py, GameMaker e RPG Maker na [lista do projeto](https://github.com/VedalAI/neuro-sdk#community-maintained).

O que faz ela jogar bem:

- Escreva a situação em palavras, com o que uma pessoa veria de relance ("o outro fecha quatro na 3"). Ela lê mal um desenho.
- Dê decisões, não reflexos: uma jogada leva de 1 a 6 s. Em jogo de ação, ela escolhe o objetivo e o adaptador mexe o boneco.
- Recuse com o motivo e as opções válidas: ela tenta de novo na hora.
- Use `ephemeral_context: true` quando mandar o estado inteiro a cada jogada, e `silent: true` no que não merece comentário.
- Conte o fim da partida, contra quem foi e quem ganhou, com `silent: false`. É daí que sai o placar.

O `paginas/lig-4.html` é o exemplo completo, com reconexão. O Minecraft não passa por aqui: a ordem dele vai direto ao corpo (`remote/game.py`), sem uma chamada de modelo no meio, e a etiqueta é a mesma, `[jogo:...]`.

## Jogos que já têm integração pública

Conferidos no GitHub em 29/12/2026, sem instalar. Nenhum foi testado com ela. Todos pedem o próprio jogo, comprado.

| Jogo | Integração | Como vem |
|---|---|---|
| Inscryption | [VedalAI/neuro-inscryption](https://github.com/VedalAI/neuro-inscryption) | pronto para baixar, com BepInEx |
| Cyberpunk 2077 | [VedalAI/neuro-cyberpunk](https://github.com/VedalAI/neuro-cyberpunk) | pronto para baixar, plugin RED4ext |
| Slay the Spire 2 | [VedalAI/neuro-sts2](https://github.com/VedalAI/neuro-sts2) | compilar, .NET 9 |
| Hollow Knight | [VedalAI/neuro-hollow-knight](https://github.com/VedalAI/neuro-hollow-knight) | compilar, .NET 8 e BepInEx |
| Pokémon Platinum | [VedalAI/neuro-pokemon-platinum](https://github.com/VedalAI/neuro-pokemon-platinum) | script do BizHawk e Node; só as batalhas |
| Balatro | [VX1D/neuro-sdk-neuratro](https://github.com/VX1D/neuro-sdk-neuratro) | da comunidade, pronto para baixar |
| The Farmer Was Replaced | [pandapanda135/NeuroTFWRIntegration](https://github.com/pandapanda135/NeuroTFWRIntegration) | da comunidade, pronto para baixar, com BepInEx |
| Monkey Island | [quarkboy/neuro-scumm](https://github.com/quarkboy/neuro-scumm) | da comunidade, pronto para baixar |
| DOOM e DOOM II | [quarkboy/evil-boom](https://github.com/quarkboy/evil-boom) | da comunidade, pronto para baixar; o robô mira e anda, ela dá as ordens |

De graça e já com o protocolo: [Neuro's Canvas](https://github.com/Kaya-Kaya/neuro-canvas), um quadro em que ela desenha (`pip install neuro-canvas`). O repositório [neuro-buckshotroulette-reference](https://github.com/VedalAI/neuro-buckshotroulette-reference) é só leitura: não vem completo. Integração feita como extensão de um site `https` não alcança este endereço, porque o navegador bloqueia `ws://` ali.
