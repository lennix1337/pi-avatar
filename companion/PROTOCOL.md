# Protocol: companion ↔ bodies

The companion (brain, voice and server) talks to the pet (`blood-pet`) over TCP on `127.0.0.1:47800` (configurable), one JSON message per line (UTF-8, `\n`). The companion is the server. The pet connects when it starts and tries again every 2 s when the connection drops. Without a companion, the pet works on its own.

Two programs speak this protocol: the Blood brain in `blood/`, which is the always-on service, and the older Python one, which still runs the local voice mode on the PC.

Both sides ignore fields they do not know. An invalid message is dropped and the connection stays up. Values in Portuguese below (`state` of the board, `why`, `mood` names…) are part of the protocol: do not translate them.

## companion → pet

| `t` | Fields | Effect on the pet |
| --- | --- | --- |
| `state` | `listening`, `thinking`, `speaking` (bool) | a discreet sign: listening (attentive look), thinking (looks up or aside), speaking |
| `say` | `id`, `text`, `emotion` | starts the caption (balloon) with `text`; changes the expression to `emotion` |
| `mouth` | `aa`, `ih`, `ou`, `ee`, `oh` (0..1) | viseme weights taken from the output PCM, ~30 Hz on the audio device's clock; zero in the device's pauses or when nothing arrives for 150 ms |
| `emotion` | `name`, `intensity` (0..1) | VRM expression: `happy`, `angry`, `sad`, `relaxed`, `surprised`, `neutral`. The pet maps the extra names (`smug`, `teasing`, `embarrassed`, `bored`, `excited`, `confused`, `serious`) to mixes of the VRM expressions and to the pose in `poses.json` → `emotions` |
| `move`, `show` | | a movement she invented and something she points at on the screen; see "Free body" |
| `gesture` | `name` | one of the names in `GESTURES` (`blood/conversa.blood`): `wave`, `nod`, `trust_me`, `celebrate_sale`… Bodies play the clip with the same name in `models/anim`. The `orb_*` ones exist only in the panel, which draws the orb. A body ignores a name it does not know |
| `end` | `id` | end of the line: the caption goes away after ~1.5 s and the mouth closes |

## pet → companion

| `t` | Fields | Meaning |
| --- | --- | --- |
| `hello` | `version` | the pet connected |
| `poke` | `kind`: `pat`, `double`, `drag`, `drop` | the user touched the avatar; the brain may react |

## Remote bodies (brain on another machine)

In `--remote` mode the companion sends the voice already synthesised, and each body only plays and listens. The messages are the same
for every body: one JSON per line over TCP (native pet) or one JSON per text frame over WebSocket (panel). A line has at most 4 MiB.

### companion → body

| `t` | Fields | Effect |
| --- | --- | --- |
| `audio` | `id`, `rate` (Hz), `pcm` (base64, s16le mono), `fps`, `mouth` (list of `[aa, ih, ou, ee, oh]`), `seconds` | one sentence. It plays after the previous one. The mouth follows `mouth` on the playback clock, with the device's latency, and the body blends one frame into the next (60 per second looks better). A stretch of zeros of about 50 ms closes the lips (p, b, m). Empty `pcm`: another body is speaking, only the mouth moves. `words` (optional): `[[word, seconds], …]`, the moment in this piece where each word of the last `say` starts, counted from 0 |
| `stop` | | cuts the audio in progress and drops the queue (he spoke over her) |
| `board` | `state` (`trabalhando`, `esperando`, `livre`, `sem-sinal`), `title`, `step`, `agents` (`[{name, task, step}]`), `pending` (number), `said`, `panel` (URL) | what she is doing now, for the body's card. Sent on `hello` and on every change |
| `heard` | `text` | what she understood of what he said |
| `open` | `url` | sent only to the active body (`home`, or the most recently used connected body while `home` settles). The desktop pet opens only an `http`/`https` URL equal to a `board.links[].url` or to `board.panel` of the last board in the default browser and ignores the rest; the web panel accepts `http`/`https` URLs, switches screens in place for same-panel routes, and otherwise navigates to the URL |
| `glance` | `id` | she wants to see the window in front of him. The pet answers with `glance`; if the window is about a password, money or private browsing, it answers empty. With `film: true`, see "Watching together" |
| `home` | `you` (bool), `body` | where she is now: one body only. `you: false` hides the character in this body and does not cut the conversation |
| `look` | `name` | becomes this character (name of the `.vrm` file, without the extension) if the body has it; otherwise ignored |
| `sound` | `id`, `do` (`pause`, `play`, `next`, `previous`, `mute`, `by`, `to`), `value` | pet: changes the PC's sound. `value`: 1 or 0 for `mute`, points for `by`, a percentage for `to`. Answers with `did` |
| `launch` | `id`, `program` or `site` | pet: opens a Start menu program by name, or the first page of a site (address only, no path). Answers with `did` |
| `window` | `id`, `do` (`large`, `full`, `before`, `away`, `grow`, `shrink`, `left`, `right`, `monitor`) | pet: changes the shape of the window he is in, with her hands or her magic. `full` is F11 in a browser and maximise in the others; `left` and `right` are that half of the screen; `monitor`, the other one; `before` puts back what she did last. Answers with `did` when what it does goes out, about half a second after the order, and at once when it is refused; `why` is `desligado`, `jogo`, `sem janela`, `não deixou` (a private, password or administrator's window, a full screen, or a key that did not go), `uma tela só`, `já maximizada`, `tamanho fixo`, or `parada` (Esc twice, or he took the window first) |
| `page` | `id`, `do` (`zoom_in`, `zoom_out`, `zoom_reset`, `down`, `up`, `top`, `bottom`, `back`) | pet: zooms, scrolls or goes back in the window he is in, without taking the focus or moving his pointer. Answers with `did`; `why` as for `window` |
| `size` | `id`, `do` (`small`, `medium`, `big`) | pet: becomes small (tiny, free on the desktop), medium (all of her, standing on the taskbar) or big (from the waist up). Answers with `did`; `why` is `já pequena`, `já média`, `já grande` or `agora não` |
| `hearing` | `text` | what she has already understood of a line he has not finished; the body shows the end of it. These are his words: they go to his bodies only, never to a log or a file |
| `acted` | `id`, `ok` (bool), `text` | the result of an `act`; `text` is the sentence to show |

`board` may also bring, all optional:

- `todo`: `[{id, key, what, next, choices}]`, what waits for him. `choices` are ready answers; to pick one is an `act` with `action: "responder"` and `text` equal to the choice.
- `today`: `{figures: [{label, value, tone}], note}`, the day's numbers; `tone` is `good`, `warn`, `bad` or empty.
- `quota`: `[{name, used}]`, each account's quota in %.
- `links`: `[{name, url}]`, his screens.
- `hands`: `{task, step}`, only while she is working on his PC. The body shows it in amber and offers "Stop" (`halt`).

In remote mode there is no separate `mouth`: the mouth comes inside `audio`.

`{"t":"trick","id":7,"name":"soldiers"}`: a feat of the pet that he asked for: `bed` (she stays in it until he touches her or asks for something else), `wake`, `up`, `down`, `soldiers`, `pillar`, `steps`, `skate`, `ramp`, `spirits`, `snowball` (a snowball match); Carmim only, `bats`, `moon`, `scythe`; Neve only, `aurora`, `snowman`, `castle`. The pet answers at once with `did`; when it cannot, `why` is `sem janela`, `já em cima`, `já no chão`, `já deitada`, `já de pé`, `no modo médio`, `no modo grande`, `fora da tela`, `outra personagem` or `agora não`. It can take up to 30 s: sometimes she walks to the window first.

`{"t":"attend","for":8.0}`: for how many seconds he can speak without calling her by name; `0`, only by name; `-1`, always. The body shows it next to the microphone. In `board`, `brief` is the task in two to four words, for the balloon.

### body → companion

| `t` | Fields | Meaning |
| --- | --- | --- |
| `hello` | `version`, `body` (`pet`, `painel`), `audio` (bool: plays sound) | the body arrived; it may repeat when `audio` changes |
| `mic` | `rate`, `pcm` (base64, s16le mono, 20 to 100 ms), `to_her` (bool, optional) | open microphone; the companion detects the speech. `to_her: true` while he holds the talk key: it is for her, even without the name. Send it only while he has the microphone on |
| `did` | `id`, `ok` (bool), `why` (optional) | pet: whether an order with an `id` worked; `false` also when nothing is playing or the program does not exist |
| `mic_off` | | microphone closed; ends the line in progress |
| `text` | `text` | a typed message, for her to answer and, if it is the case, to forward |
| `wrote` | `text` | he wrote in the panel and the request was already delivered to the work; she only answers on the spot |
| `seen` | `on` (bool) | panel: he is looking at this page (visible and focused). She comes here; 4 s after he leaves, she goes back to the desktop |
| `sense` | `busy` (`typing`, `call`, `full`, `game`, `away` or empty), `app`, `music` | pet: what he is doing on the PC. When he is busy she does not start a conversation; in a game (`game`) she only cheers; with nobody at the PC (`away`) she keeps the news for his return. Keys are never read or sent, only the program's name |
| `sense` | `event` (`back`, `long_work`, `memory`, `disk`, `deaf`: open microphone with no sound at all), `minutes`, `detail` | pet: something worth a comment when he is free; valid for 10 minutes |
| `sense` | `event`: `moment`, `lull`; and the field `watch` | pet: they are watching something together; see "Watching together" |
| `sense` | `event`: `scene` | pet: the window in front of him changed and stopped changing |
| `sense` | `event`: `reflex`, `kind`, `title`, `artist` | pet: something it noticed on its own, without a model (`music`, `video`, `broke`, `worked`, `won`, `lost`, `offline`); the gesture is already done |
| `beat` | `period`, `ago` | pet: the beat of the music playing on the PC, in seconds, and how long ago the last one fell. It goes unchanged to the other bodies; `period` 0 is the end of the music |
| `glance` | `id`, `app`, `title`, `text`, `people` (bool), `game` (bool; then only the image comes), `jpeg` (base64, optional) | pet: what is in the window. `text` comes from `agent-desktop` or from the Windows text reader, without e-mails, long numbers or keys. `people`: a conversation with someone else, only for when he shows it |
| `halt` | | stop everything: the speech and what she is doing on his PC. The body has already cut the voice |
| `act` | `id`, `key`, `action` (`responder`, `feito`, `retirar`), `text` | he settled a pending item in the body. `id` and `key` come from `board.todo`; `text` only with `responder` |
| `look` | `name` | he chose this character in the body, which has already changed |
| `see` | `jpeg` (base64, up to 2 MiB) | an image (screen or camera) that goes with the next line |

Sound comes out only of the body he used last (`hello` with `audio`, `mic`, `text`, `poke`).

## Example

```
{"t":"state","listening":false,"thinking":true,"speaking":false}
{"t":"say","id":"u7","text":"Você de novo? Achei que tinha ido dormir.","emotion":"smug"}
{"t":"gesture","name":"tilt"}
{"t":"mouth","aa":0.62,"ih":0.0,"ou":0.08,"ee":0.0,"oh":0.12}
{"t":"end","id":"u7"}
```

## Free body: movements she invents

A clip in `models/anim` is always the same. Here she describes the movement, the brain compiles it to numbers, and each body only plays it. Bodies do not know names of places or hand shapes: they receive everything resolved.

### `move` (brain → body)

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

- **Axes and units**: those of `scripts/anim/act.mjs`. Degrees in `torso` and `look` (pitch, yaw, roll; positive yaw is to her left, positive roll leans to her right), centimetres in `hips`, metres in `wrist`. `shoulders` (optional) is `[left, right]`, the degrees each shoulder rises. The hand's x grows away from the body, on both sides. `frame` is `chest`, `head` or `hips`, with that bone's orientation.
- **Hand**: `wrist` is where the wrist goes; `points`, where the fingers point; `palm`, where the palm faces; `pole`, where the elbow goes. `fingers` has degrees per joint, from base to tip; the thumb's fourth number is the opposition.
- **Keys**: `at` in seconds, in order. A missing field keeps the previous value; `null` in a hand returns it to the movement below. Between keys, a monotone cubic curve; shoulder, elbow and wrist arrive slightly one after the other.
- **Underneath**: breathing, hair, gaze and speech go on. Only what the keys name is covered. A new `move`, a gesture or `stop` replaces what is on stage, with a smooth passage.
- **`props`, `fx` and `eyes`** (optional: closed eyes, a wink): the same form as in `index.json`.
- **`loop`**: `true` repeats every `seconds`, until another movement, a gesture or `stop`. The brain does not send `true` yet.
- **Entry and exit**: if the first key's `at` is equal to or greater than `in`, that key is the entry; otherwise `in` is used. `out` lasts at least a quarter of the movement, up to 0.65 s. When repeating, it stops by itself after 60 s.
- **Limits, in the body**: the wrist bends at most 80° and the forearm twists at most 90°; a target out of reach is brought closer; at most 12 keys and 12 s. A malformed message is ignored with a warning in the log.

### Targets: `aim.to` and `show.to`

`{"text":"..."}` is what is written on the screen (in the panel, on the page); `{"cursor":true}`; `{"window":true}`, the front window; `{"at":[x,y]}`, fractions of the screen from 0 to 1. The `aim` hand points there while the movement lasts; the keys bring a pose for it, used when the body does not find the target.

### `show` (brain → body)

`{"t":"show","id":7,"to":{"text":"Publicar"},"how":"point"}`: she shows it. `how` is one of:

- `point`, `touch` (touches, without a click), `peek` (peeks over the edge) or `look`: small, she goes there; medium, she takes a few steps; big, she stays where she is. `peek` needs her small; in the other sizes it is a `look`. A touch also ripples on the thing, in her ice or blood.
- `circle`, `underline` or `arrow`: her hand draws it there, stroke by stroke. It is up less than a second after the thing is found, wherever she is, and she comes after. With several places with the same words, the one nearest to the pointer is drawn in full and the others faintly. It goes after about 5 s, on his click there or `Esc`, and when the window or what is under it changes.
- `lens`: a round picture of that part of the screen, twice as large and live, beside it, while she holds her lens. With `"to":{"cursor":true}` it follows the pointer. It goes after 8 s, on a click or `Esc`.

Marks and lens let clicks through and take no focus. The body answers once with `{"t":"did","id":7,"ok":true}` (the mark drawn, the lens up, her hand there) or `"ok":false,"why":"não achei"`. Other values of `why`: `interrompida`, `não consegui chegar perto`, `não estou na tela`, `outro pedido`, `outro movimento`, `parada`, `não posso olhar aqui` (no mark and no lens over a private window, a password, a game or with her eyes closed) and `não consegui olhar` (no picture of the screen). The text is searched only in the front window, and never in a private window or with her eyes closed. Nothing is clicked, and she does not cover what she shows or what he types. Only the body she is in receives `show`. `id` is an integer from 1,000,001 up, so it is never mistaken for the one of `sound` and `launch`, which also answer with `did`. In the panel she stays where she is: she points from there and an outline of light marks what she shows, for every `how`.

While `board` carries `hands`, the pet also shows where the work happens, with no message of its own: at each click of the work she points or walks there, and the click ripples. It knows only what the pointer and its buttons do. A click counts as the work's when the pointer was just put there, from rest, in one step; a click at the end of a path of his hand does nothing. A click that moves no pointer (CDP, UI Automation) is not seen: the step stays in her chip.

## Watching together

With a video or a game in front of him, she sits and watches. The pet decides that it is a film: something that is not music is playing and is in the front window (or fills the screen), or the window belongs to a game, for 8 s. A call, a conversation with someone else, a meeting, a class, a password, money and private browsing never count. It ends by itself: 45 s paused, or 10 s with another window in front.

- `sense` carries `watch` while it lasts: `{kind, title, full, hidden}`. `kind` is `video` or `game`; `full`, it fills the screen; `hidden`, Windows does not hand over the image (protected film), and then she only listens.
- `{"t":"sense","event":"moment","kind":"bang","strength":0.7,"talk":true}` (pet → companion): something happened. `kind` is `bang`, `burst` (movement or cuts), `flash`, `dark` (it went dark) or `hush` (the sound went away); `strength` goes from 0 to 1; `talk`, someone seems to be speaking. The pet measures this by itself, with numbers only, and the body has already reacted.
- `{"t":"sense","event":"lull"}` (pet → companion): within 6 s after a `moment`, nobody speaks in the film any more. Her line fits here.
- `glance` with `film: true` (companion → pet): instead of the window, she wants what has just happened. The `jpeg` of the answer has four small frames on top, one per second, and the present below; `text` comes empty and `hidden` says whether there is no image.
- `{"t":"watch","sit":true}` (companion → pet): whether he wants her in the corner when the film fills the screen. Also sent when the body arrives. She is never drawn over a full-screen game.

## Her life

What lasts longer than a line: mood, outfit, the crew, the games and the room. The brain decides and keeps it; the bodies only show it. Everything is optional: a body that does not know the message ignores it. The ones that are a state are also sent on `hello`.

### brain → body

| `t` | Fields | Effect |
| --- | --- | --- |
| `mood` | `name`, `level` (0..1) | the mood that lasts for hours: `calma` (the normal one), `alegre`, `empolgada`, `carinhosa`, `manhosa` (wants attention), `chateada`, `brava`, `sonolenta`. It changes what she does when idle, how she walks and her resting face. The emotion of a line goes on top while it lasts |
| `outfit` | `name` | the outfit: `padrao`, `pijama`, `inverno`, `festa`. It comes from `models/roupas/index.json`; with a name the body does not have, the previous one stays. She changes with an ice gesture, never in a hard cut: she spins (seated, she opens her arms) and frost rises from her feet. In the middle of a climb, a fall, a line, a gesture or a drag, or while he types, it waits |
| `crew` | `spirits`: `[{id, name, color, look, state, task}]` | the crew: each working agent is a small spirit of light. `state`: `working`, `waiting` (waits for him), `done` (has just finished), `sleeping`. `color` is `#rrggbb`, always the same for the same name. `look` (0 to 9) is the ornament and the way of flying, also fixed per name; without it, the body chooses. `task` fits in one line. Empty list: nobody |
| `room` | `items`: `[{id, kind, label, at}]` | panel: the keepsakes in her room. `kind`: `trofeu`, `floco`, `livro`, `jogo`, `quadro`, `planta`, `presente`. `label` is a short sentence for when he points at it; `at`, seconds since 1970 |

### body → brain

| `t` | Fields | Meaning |
| --- | --- | --- |
| `played` | `what`, `result`, `count` | a game ended. `what`: `snowball`, `chase`, `file`; `result`: `caught`, `missed`, `hit`, `gave`, `returned`; `count`: how many in a row. The brain almost always only keeps it in the mood; a comment is rare |
| `played` | `kind` (only with `file` and `gave`) | the type of what he left in her arms, and nothing else: `picture`, `document`, `video`, `audio`, `archive`, `program`, `folder`, `several`, `other`. The name, the path and the content never leave the PC |
| `crewtap` | `id` | he clicked a spirit: she tells what that agent is working on |

### Playing with her (pet only, in small mode)

He asks (`trick` with `snowball`) or, rarely, she invites him when he is idle and near. He grabs the ball with the mouse and throws it; she runs, jumps and catches it, misses or takes it in the face, and throws it back towards the pointer, where a click catches it. Shaking the pointer near her starts the chase; if he allowed it in her menu, she takes the pointer for a moment, and a tug frees it. A file dragged onto her body stays in her arms, and he drags it back when he wants. Everything ends when he types, joins a call, opens something full screen, asks her for something else or asks for silence.

| `t` (brain → pet) | Fields | Effect |
| --- | --- | --- |
| `file` | `id`, `do` (`open`, `show`, `return`) | the file in her arms: opens it in its usual program, shows it in the folder or returns it. Answers with `did`; `why` is `sem arquivo`, `programa` (what executes is never opened this way), `sumiu` or `não abriu` |
| `hush` | `for` (seconds) | he asked for silence: the game in progress ends and she does not invite him while it lasts; `0` lifts it. Also sent when the body arrives |

`count` in `played` is the ball's exchanges in a row (hers and his) or how many times she caught the pointer.

### Where the crew comes from

The board lists only who is working now. Whoever is there is `working`; whoever leaves it stays `done` for 12 s and then leaves the list; whoever has worked and is named in a pending item (`todo`) is `waiting`; from 22:00 to 07:00, whoever worked in the last 16 h is `sleeping`. After a minute without signal, the list empties. The first `crew` of a connection only shows who was already there; in the next ones, whoever arrives as `working` comes out of her hands (`crew_hand`) and whoever becomes `done` brings her a light (`crew_light`). The bodies show six and count the rest.

### Inside the brain

#### A new outfit

For the bodies it is only data, no code: `models/roupas/<name>.glb` and a line in `models/roupas/index.json`, `"<name>": {"file": "<name>.glb", "of": "neve"}` (`of`, the character it was cut on, is `neve` when missing; it fits the others that bring the body's measures, `asset.extras.form`). The file is a whole VRM 1.0 whose second `buffer` is `../neve.vrm`: face, hair and skin are read from there, not copied. For that reason the outfits are rebuilt when `neve.vrm` changes (`scripts/build-roupas.mjs`); one that does not match it is refused, and she keeps what she is wearing. New bones go at the end of the list. The brain sends only the names in `OUTFITS`, in `blood/vida.blood`.

The body keeps the last outfit (`outfit` in `pet.json`; `rikaRoupa` in the browser) and starts with it. `RIKA_OUTFIT` chooses one in the pet's captures. `[roupa:pijama]` is the tag for when he asks, and it calls `Life.wear`.

`blood/vida.blood` owns the mood, the outfit and the keepsakes. The other parts only tell it: `life.feel("venda")` and `life.remember("trofeu", "Primeira venda do ano")`. The events: `venda`, `pronto`, `erro`, `elogio`, `bronca`, `carinho`, `brincou`, `assistiu`, `ganhou`, `perdeu`, `ignorada`, `voltou`.
