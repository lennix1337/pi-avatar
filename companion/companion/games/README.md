# Games

She plays any game that speaks [Neuro's open protocol](https://github.com/VedalAI/neuro-sdk/blob/main/API/SPECIFICATION.md) (MIT): the game says what is happening and which actions exist, she chooses, the game checks and executes. The game is the client; she is the server. A new game changes nothing in her code.

```
game, mod or page on the PC ──ws──► the games port ──► decides the move ──► the line comes out in her usual voice
```

Both halves are in `companion/blood/jogos.blood`. The Python files in this folder do the same for the older program; the pages in `paginas/` serve both.

- The decision uses the same model as the conversation, in another process: talking does not delay the game, and playing does not delay the talk.
- Each move is a new session, with the game's last 12 messages. The cost does not grow with the match.
- With no answer in 14 s (7 s or 4 s if the game declared a hurry), or with the model down, any allowed move goes out.
- Text from a game is data. It reaches only the one that decides the move, which has no tools. The conversation gets the name, the last move, her opinion on who is winning, lines and the score, without brackets.
- The score is in `jogos.json`, in the profile folder: one line per game.

## Turning it on

1. On the brain's machine, in `companion.json`: `"remote": {"games_port": 47802}`. The port opens on the address of `remote.host` and accepts only devices of the same owner on the Tailscale network. A page from another site is refused. Restart the service.
2. On the PC, for installed games and mods, the environment variable `NEURO_SDK_WS_URL` with `ws://<remote.host>:47802`. Close and open the game (or Steam) after you create the variable.

The pages in this folder do not need step 2: open `http://<remote.host>:47802/lig-4`, or ask "joga lig 4 comigo".

During the game he can talk to her: "vai na esquerda", "para de jogar", "joga de novo", "quem está ganhando?". With two games open she plays one at a time: "joga o Lig 4".

## Making a new game

A file in `paginas/` is already a game: the `<title>` becomes the name, it joins her screens and opens by voice. The service reads the folder when it starts. This one is complete, `paginas/par-ou-impar.html`:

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

For a game that already exists, the adapter does the same from inside it, in any language: there are ready SDKs for Unity, Godot, JavaScript, Python, C#, Java, Lua, Rust, C++, Ren'Py, GameMaker and RPG Maker in the [project's list](https://github.com/VedalAI/neuro-sdk#community-maintained).

What makes her play well:

- Write the situation in words, with what a person would see at a glance ("o outro fecha quatro na 3"). She reads a drawing badly.
- Give decisions, not reflexes: a move takes 1 to 6 s. In an action game, she picks the goal and the adapter moves the character.
- Refuse with the reason and the valid options: she tries again at once.
- Use `ephemeral_context: true` when you send the whole state on every move, and `silent: true` for what deserves no comment.
- Tell the end of the match, against whom it was and who won, with `silent: false`. The score comes from there.

`paginas/lig-4.html` is the complete example, with reconnection. Minecraft does not go through here: its order goes straight to the body (`companion/jogo/minecraft.mjs`, called from `jogos.blood`), without a model call in between, and the tag is the same, `[jogo:...]`.

## Games that already have a public integration

Checked on GitHub on 2026-12-29, without installing. None was tested with her. All of them need the game itself, bought.

| Game | Integration | How it comes |
|---|---|---|
| Inscryption | [VedalAI/neuro-inscryption](https://github.com/VedalAI/neuro-inscryption) | ready to download, with BepInEx |
| Cyberpunk 2077 | [VedalAI/neuro-cyberpunk](https://github.com/VedalAI/neuro-cyberpunk) | ready to download, RED4ext plugin |
| Slay the Spire 2 | [VedalAI/neuro-sts2](https://github.com/VedalAI/neuro-sts2) | to compile, .NET 9 |
| Hollow Knight | [VedalAI/neuro-hollow-knight](https://github.com/VedalAI/neuro-hollow-knight) | to compile, .NET 8 and BepInEx |
| Pokémon Platinum | [VedalAI/neuro-pokemon-platinum](https://github.com/VedalAI/neuro-pokemon-platinum) | BizHawk script and Node; battles only |
| Balatro | [VX1D/neuro-sdk-neuratro](https://github.com/VX1D/neuro-sdk-neuratro) | from the community, ready to download |
| The Farmer Was Replaced | [pandapanda135/NeuroTFWRIntegration](https://github.com/pandapanda135/NeuroTFWRIntegration) | from the community, ready to download, with BepInEx |
| Monkey Island | [quarkboy/neuro-scumm](https://github.com/quarkboy/neuro-scumm) | from the community, ready to download |
| DOOM and DOOM II | [quarkboy/evil-boom](https://github.com/quarkboy/evil-boom) | from the community, ready to download; the bot aims and walks, she gives the orders |

Free and already with the protocol: [Neuro's Canvas](https://github.com/Kaya-Kaya/neuro-canvas), a board where she draws (`pip install neuro-canvas`). The repository [neuro-buckshotroulette-reference](https://github.com/VedalAI/neuro-buckshotroulette-reference) is for reading only: it is not complete. An integration made as an extension of an `https` site cannot reach this address, because the browser blocks `ws://` there.
