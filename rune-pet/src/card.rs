//! The card beside her: what she is doing, who is working, what waits for him, and a line to talk
//! to her. It is an overlay with its own state; the pet feeds it and decides where it goes.

use std::collections::HashMap;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use rune::{
    App, AppSpec, Color, ConfiguredOverlay, Cx, El, Icon, Key, KeyEvent, KeyPolicy, OverlayInput,
    OverlayOptions, OverlaySpec, ScrollSpec, TextEdit, TextStyle, Tx, col, el, icon, row, text, text_input,
};

use crate::audio::{self, Mic};
use crate::characters::Character;
use crate::companion;
use crate::protocol::{self, Board, BoardState, Todo};
use serde_json::Value;

pub const CARD_WIDTH: f32 = 340.0;
pub const CARD_HEIGHT: f32 = 640.0;
/// Room for the shadow around the card.
const MARGIN: f32 = 12.0;
const AGENTS_SHOWN: usize = 4;
pub const FIELD: &str = "rika-field";

/// Flipped by a click on her or Esc; the pet shows and hides the card to match.
pub static CARD_OPEN: AtomicBool = AtomicBool::new(false);
/// What he asked for in "Personagem"; the pet answers.
pub enum Ask {
    Character(String),
    Add,
    Folder,
}
pub static ASKED: Mutex<Option<Ask>> = Mutex::new(None);

fn ask(what: Ask) {
    *ASKED.lock().unwrap_or_else(|e| e.into_inner()) = Some(what);
}

/// Raised by the card's button; the pet changes size and lowers it.
pub static BIG_ASKED: AtomicBool = AtomicBool::new(false);

// Linear light; the web panel's palette.
pub const BACK: Color = Color { r: 0.0030, g: 0.0116, b: 0.0222, a: 1.0 }; // #0a1c29
const PANE: Color = Color { r: 0.0056, g: 0.0296, b: 0.0561, a: 1.0 }; // #113043
const LINE: Color = Color { r: 0.0086, g: 0.0369, b: 0.0685, a: 1.0 }; // #17364a
const INK: Color = Color { r: 0.7605, g: 0.8963, b: 0.9560, a: 1.0 }; // #e2f3fa
const MUTED: Color = Color { r: 0.2747, g: 0.4342, b: 0.5271, a: 1.0 }; // #8fb0c0
const ACCENT: Color = Color { r: 0.1746, g: 0.7379, b: 1.0000, a: 1.0 }; // #74dfff
pub const AMBER: Color = Color { r: 1.0000, g: 0.4735, b: 0.0953, a: 1.0 }; // #ffb757

const GOOD: Color = Color { r: 0.1529, g: 0.6867, b: 0.3613, a: 1.0 }; // #6dd7a2
const BAD: Color = Color { r: 1.0000, g: 0.1912, b: 0.1746, a: 1.0 }; // #ff7974

const TITLE: TextStyle = TextStyle::new(14.0, 600.0);
const BODY: TextStyle = TextStyle::new(12.5, 400.0);
const NAME: TextStyle = TextStyle::new(12.5, 600.0);
const SMALL: TextStyle = TextStyle::new(11.5, 500.0);
const FIGURE: TextStyle = TextStyle::new(15.0, 650.0);

pub static MIC_ICON: Icon = Icon {
    name: "rika-mic",
    view: 16.0,
    body: r#"<rect x="5.75" y="1.5" width="4.5" height="8" rx="2.25" fill="currentColor"/><path d="M3.25 7.5a4.75 4.75 0 0 0 9.5 0M8 12.25V14.5" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linecap="round"/>"#,
};
static PANEL_ICON: Icon = Icon {
    name: "rika-panel",
    view: 16.0,
    body: r#"<path d="M9.5 2.5H13.5V6.5M13.5 2.5L7.5 8.5M12 9.5V13.5H2.5V4H6.5" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>"#,
};

static BIG_ICON: Icon = Icon {
    name: "rika-big",
    view: 16.0,
    body: r#"<path d="M9.5 2.5H13.5V6.5M13.5 2.5L9.5 6.5M6.5 13.5H2.5V9.5M2.5 13.5L6.5 9.5" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>"#,
};
static SMALL_ICON: Icon = Icon {
    name: "rika-small",
    view: 16.0,
    body: r#"<path d="M13.5 6.5H9.5V2.5M9.5 6.5L13.5 2.5M2.5 9.5H6.5V13.5M6.5 9.5L2.5 13.5" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>"#,
};
static DOWN_ICON: Icon = Icon {
    name: "rika-down",
    view: 16.0,
    body: r#"<path d="M4 6.5L8 10.5L12 6.5" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>"#,
};
static UP_ICON: Icon = Icon {
    name: "rika-up",
    view: 16.0,
    body: r#"<path d="M4 9.5L8 5.5L12 9.5" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>"#,
};

#[derive(Clone, Debug, Default, PartialEq)]
pub struct CardData {
    pub connected: bool,
    pub board: Option<Board>,
    pub mic: Mic,
    pub big: bool,
    pub characters: Vec<Character>,
    /// The one showing, by its file name.
    pub character: String,
    /// Something went wrong, in one sentence.
    pub notice: Option<String>,
    /// The talk key belongs to another program.
    pub key_taken: bool,
    /// Her last words, and his since then.
    pub said: String,
    pub heard: Option<String>,
}

/// What came of a decision he took here, until the board drops the item.
enum Act {
    Sending,
    Done { ok: bool, text: String },
}

pub struct CardState {
    data: CardData,
    draft: TextEdit,
    /// The open item of "Precisa de você", and his answer to it.
    open: Option<String>,
    answer: TextEdit,
    acts: HashMap<String, Act>,
    /// The list of characters is open.
    choosing: bool,
}

impl Default for CardState {
    fn default() -> Self {
        Self { data: CardData::default(), draft: TextEdit::new(""), open: None, answer: TextEdit::new(""), acts: HashMap::new(), choosing: false }
    }
}

impl CardState {
    pub fn show(&mut self, data: CardData) {
        let there = |id: &String| data.board.as_ref().is_some_and(|b| b.todo.iter().any(|t| t.id.to_string() == *id));
        self.acts.retain(|id, act| there(id) && (data.connected || !matches!(act, Act::Sending)));
        if self.open.as_ref().is_some_and(|id| !there(id)) {
            self.open = None;
            self.answer.clear();
        }
        self.data = data;
    }

    pub fn acted(&mut self, id: &Value, ok: bool, text: String) {
        self.acts.insert(id.to_string(), Act::Done { ok, text });
    }

    fn act(&mut self, todo: &Todo, action: &str, text: Option<&str>) {
        if companion::connected() {
            companion::send(protocol::act_line(todo, action, text));
            self.acts.insert(todo.id.to_string(), Act::Sending);
        }
    }
}

pub fn overlay() -> ConfiguredOverlay<CardState> {
    OverlaySpec::new("Rika", (CARD_WIDTH, CARD_HEIGHT), view)
        .options(OverlayOptions { keys: KeyPolicy::OnDemand, input: OverlayInput::Regions, ..Default::default() })
        .on_key(|_, key, _| close_on_escape(key))
        .srgb_blend(false)
        .release_gpu_when_hidden()
}

fn close_on_escape(key: &KeyEvent) -> bool {
    let escape = key.key == Key::Escape;
    if escape {
        CARD_OPEN.store(false, Ordering::Relaxed);
    }
    escape
}

fn send(s: &mut CardState, _: &mut Tx) {
    let words = s.draft.text.trim().to_string();
    // Without a connection the draft stays in the field.
    if words.is_empty() || !companion::connected() {
        return;
    }
    companion::send(protocol::text_line(&words));
    s.data.heard = Some(words);
    s.draft.clear();
}

fn open_panel(s: &mut CardState, tx: &mut Tx) {
    if let Some(board) = &s.data.board {
        let _ = tx.open_url(&board.panel);
    }
}

fn button(key: &'static str, label: &'static str, image: &'static Icon, on: bool) -> El {
    row().key(key).size(32.0, 32.0).center().radius(8.0)
        .fill(if on { AMBER } else { LINE })
        .hover(if on { AMBER } else { PANE })
        .role("button").label(label)
        .child(icon(image, 16.0).color(if on { BACK } else { ACCENT }))
}

/// A tinted block with a few lines of text.
fn block(key: &'static str) -> El {
    col().key(key).w_full().padding(10.0).gap(3.0).radius(10.0).fill(PANE)
}

fn heading(words: &'static str) -> El {
    text(words).font(SMALL).color(MUTED).pt(2.0)
}

fn small_button(key: String, label: &str, ink: Color) -> El {
    row().key(key).px(10.0).py(5.0).max_w(CARD_WIDTH - 80.0).radius(7.0).fill(LINE).hover(BACK)
        .role("button").label(label.to_string())
        .child(text(label).font(NAME).color(ink).wrap().max_lines(3))
}

fn todo_item(s: &CardState, i: usize, todo: &Todo) -> El {
    let id = todo.id.to_string();
    let open = s.open.as_ref() == Some(&id);
    let act = s.acts.get(&id);
    let mut item = col().key(format!("todo-{i}")).w_full().radius(10.0).fill(PANE).border(1.0, AMBER.alpha(if open { 0.55 } else { 0.25 }));

    let toggle = id.clone();
    item = item.child(
        row().key("what").w_full().px(10.0).py(8.0).gap(6.0).radius(10.0).hover(LINE).items_start()
            .role("button").label(todo.what.clone())
            .child(text(todo.what.as_str()).font(NAME).color(INK).grow(1.0).min_w(0.0).wrap().max_lines(if open { 8 } else { 2 }))
            .child(icon(if open { &UP_ICON } else { &DOWN_ICON }, 16.0).color(MUTED))
            .on_press(move |s: &mut CardState| {
                s.open = if s.open.as_ref() == Some(&toggle) { None } else { Some(toggle.clone()) };
                s.answer.clear();
            }),
    );
    let done = match act {
        Some(Act::Sending) => Some(("Enviando", MUTED)),
        Some(Act::Done { ok, text }) => Some((text.as_str(), if *ok { GOOD } else { AMBER })),
        None => None,
    };
    if let Some((words, ink)) = done {
        item = item.child(text(words).key("act").font(BODY).color(ink).wrap().px(10.0).pb(8.0));
    }
    // Decided: nothing left to press unless it failed.
    if !open || matches!(act, Some(Act::Sending | Act::Done { ok: true, .. })) {
        return item;
    }

    let mut more = col().key("more").w_full().px(10.0).pb(10.0).gap(8.0);
    if !todo.next.is_empty() {
        more = more.child(text(todo.next.as_str()).key("next").font(BODY).color(MUTED).wrap().max_lines(8));
    }
    if !todo.choices.is_empty() {
        let mut choices = row().key("choices").w_full().flex_wrap().gap(6.0);
        for (k, choice) in todo.choices.iter().enumerate() {
            let (todo, words) = (todo.clone(), choice.clone());
            choices = choices.child(
                small_button(format!("choice-{k}"), choice, ACCENT)
                    .on_press(move |s: &mut CardState| s.act(&todo, "responder", Some(&words))),
            );
        }
        more = more.child(choices);
    }
    let answered = todo.clone();
    let field = text_input(&s.answer, BODY).key("answer").single_line().grow(1.0).min_w(0.0)
        .color(INK).caret(ACCENT, ACCENT.alpha(0.3))
        .placeholder("Outra resposta, Enter envia", MUTED)
        .label("Resposta")
        .on_edit(|s: &mut CardState| &mut s.answer)
        .on_input_key(|_: &mut CardState, key, _| close_on_escape(key))
        .on_submit(move |s: &mut CardState, _: &mut Tx| {
            let words = s.answer.text.trim().to_string();
            if !words.is_empty() {
                s.act(&answered, "responder", Some(&words));
            }
        });
    more = more.child(row().key("answer-box").w_full().h(30.0).px(10.0).center_y().radius(8.0).fill(BACK).child(field));
    let (finished, withdrawn) = (todo.clone(), todo.clone());
    more = more.child(
        row().key("close").w_full().gap(6.0).pt(2.0)
            .child(small_button("feito".into(), "Já fiz", GOOD).on_press(move |s: &mut CardState| s.act(&finished, "feito", None)))
            .child(el().grow(1.0))
            .child(small_button("retirar".into(), "Retirar", MUTED).on_press(move |s: &mut CardState| s.act(&withdrawn, "retirar", None))),
    );
    item.child(more)
}

fn tone(name: &str) -> Color {
    match name {
        "good" => GOOD,
        "warn" => AMBER,
        "bad" => BAD,
        _ => INK,
    }
}

/// What his web panel shows, in the same order. A section the board does not bring is not there.
fn sections(s: &CardState, board: &Board) -> Vec<El> {
    let d = &s.data;
    let mut out = Vec::new();
    if let Some(hands) = &board.hands {
        let mut now = block("hands").border(1.0, AMBER)
            .child(row().key("hands-head").w_full().center_y().gap(8.0)
                .child(text("Mexendo no seu PC").font(NAME).color(AMBER).grow(1.0))
                .child(small_button("halt".into(), "Parar", AMBER).on_press(|_: &mut CardState| companion::halt())))
            .child(text(hands.task.as_str()).key("task").font(NAME).color(INK).wrap().max_lines(2));
        if !hands.step.is_empty() {
            now = now.child(text(hands.step.as_str()).key("step").font(BODY).color(MUTED).wrap().max_lines(2));
        }
        out.push(now.child(text("Esc duas vezes também para.").key("hint").font(SMALL).color(MUTED)));
    }
    if !board.title.is_empty() {
        let mut now = block("now").child(text(board.title.as_str()).key("title").font(NAME).color(INK).wrap().max_lines(2));
        if !board.step.is_empty() {
            now = now.child(text(board.step.as_str()).key("step").font(BODY).color(MUTED).wrap().max_lines(2));
        }
        out.push(now);
    }
    if !board.todo.is_empty() {
        let mut list = col().key("todo").w_full().gap(6.0).child(heading("Precisa de você"));
        for (i, todo) in board.todo.iter().enumerate() {
            list = list.child(todo_item(s, i, todo));
        }
        out.push(list);
    } else if board.pending > 0 {
        let waiting = if board.pending == 1 { "1 coisa espera você".to_string() } else { format!("{} coisas esperam você", board.pending) };
        out.push(
            row().key("pending").w_full().px(10.0).py(7.0).radius(10.0).border(1.0, AMBER.alpha(0.5)).hover(PANE)
                .role("button").label("Abrir painel")
                .child(text(waiting).font(NAME).color(AMBER))
                .on_press_tx(open_panel),
        );
    }
    if !board.agents.is_empty() {
        let mut team = block("agents");
        for (i, a) in board.agents.iter().take(AGENTS_SHOWN).enumerate() {
            let doing = if a.task.is_empty() { &a.step } else { &a.task };
            team = team.child(
                row().key(format!("agent-{i}")).w_full().gap(8.0)
                    .child(text(a.name.as_str()).font(NAME).color(ACCENT).max_w(110.0).truncate())
                    .child(text(doing.as_str()).font(BODY).color(INK).grow(1.0).min_w(0.0).truncate()),
            );
        }
        if let more @ 1.. = board.agents.len().saturating_sub(AGENTS_SHOWN) {
            team = team.child(text(format!("e mais {more}")).key("agents-more").font(BODY).color(MUTED));
        }
        out.push(col().key("team").w_full().gap(6.0).child(heading("Equipe")).child(team));
    }
    if !board.today.figures.is_empty() || !board.today.note.is_empty() {
        let mut figures = row().key("figures").w_full().flex_wrap().gaps(8.0, 18.0);
        for (i, f) in board.today.figures.iter().enumerate() {
            let value = f.value.as_str().map_or_else(|| f.value.to_string(), str::to_string);
            figures = figures.child(
                col().key(format!("figure-{i}"))
                    .child(text(value).font(FIGURE).color(tone(&f.tone)))
                    .child(text(f.label.as_str()).font(SMALL).color(MUTED)),
            );
        }
        let mut today = block("today");
        if !board.today.figures.is_empty() {
            today = today.child(figures);
        }
        if !board.today.note.is_empty() {
            today = today.child(text(board.today.note.as_str()).key("note").font(BODY).color(MUTED).wrap().max_lines(3));
        }
        out.push(col().key("day").w_full().gap(6.0).child(heading("Hoje")).child(today));
    }
    if !board.quota.is_empty() {
        let mut bars = block("quota").gap(6.0);
        for (i, q) in board.quota.iter().enumerate() {
            let used = q.used.clamp(0.0, 100.0);
            let ink = if used >= 90.0 { BAD } else if used >= 75.0 { AMBER } else { ACCENT };
            bars = bars.child(
                row().key(format!("quota-{i}")).w_full().center_y().gap(8.0)
                    .child(text(q.name.as_str()).font(BODY).color(INK).w(110.0).truncate())
                    .child(row().key("bar").grow(1.0).h(6.0).radius(3.0).fill(LINE)
                        .child(el().key("used").w_frac(used / 100.0).h(6.0).radius(3.0).fill(ink)))
                    .child(row().w(36.0).justify_end().child(text(format!("{:.0}%", q.used)).font(SMALL).color(MUTED))),
            );
        }
        out.push(col().key("quotas").w_full().gap(6.0).child(heading("Cota")).child(bars));
    }
    if !board.links.is_empty() {
        let mut links = row().key("links").w_full().flex_wrap().gap(6.0);
        for (i, link) in board.links.iter().enumerate() {
            let url = link.url.clone();
            links = links.child(small_button(format!("link-{i}"), &link.name, ACCENT).on_press_tx(move |_: &mut CardState, tx: &mut Tx| {
                let _ = tx.open_url(&url);
            }));
        }
        out.push(col().key("screens").w_full().gap(6.0).child(heading("Telas")).child(links));
    }
    if !d.said.is_empty() {
        out.push(text(d.said.as_str()).key("said").font(BODY).color(INK).wrap().max_lines(4));
    }
    if let Some(heard) = &d.heard {
        out.push(text(format!("Você: {heard}")).key("heard").font(BODY).color(MUTED).wrap().max_lines(2));
    }
    out
}

/// Folded, it is one line with her name.
fn character_section(s: &CardState) -> El {
    let d = &s.data;
    let current = d.characters.iter().find(|c| c.stem == d.character);
    let mut section = col().key("character").w_full().radius(10.0).fill(PANE).child(
        row().key("character-head").w_full().px(10.0).py(8.0).gap(8.0).center_y().radius(10.0).hover(LINE)
            .role("button").label("Personagem")
            .child(text("Personagem").font(BODY).color(MUTED))
            .child(text(current.map_or("", |c| c.name.as_str())).font(NAME).color(INK).grow(1.0).min_w(0.0).truncate())
            .child(icon(if s.choosing { &UP_ICON } else { &DOWN_ICON }, 16.0).color(MUTED))
            .on_press(|s: &mut CardState| s.choosing = !s.choosing),
    );
    if !s.choosing {
        return section;
    }
    let mut list = row().key("character-list").w_full().px(10.0).pb(10.0).flex_wrap().gap(6.0);
    for c in &d.characters {
        let stem = c.stem.clone();
        list = list.child(
            small_button(format!("who-{}", c.stem), &c.name, if c.stem == d.character { AMBER } else { ACCENT })
                .on_press(move |_: &mut CardState| ask(Ask::Character(stem.clone()))),
        );
    }
    list = list
        .child(small_button("who-add".into(), "Adicionar arquivo .vrm…", INK).on_press(|_: &mut CardState| ask(Ask::Add)))
        .child(small_button("who-folder".into(), "Abrir pasta", INK).on_press(|_: &mut CardState| ask(Ask::Folder)));
    section = section.child(list);
    section
}

fn view(s: &CardState, _: &mut Cx<CardState>) -> El {
    let d = &s.data;
    let nothing = Board::default();
    let board = d.board.as_ref().unwrap_or(&nothing);
    let (status, light) = match board.state {
        _ if !d.connected => ("sem conexão", MUTED),
        BoardState::Trabalhando => ("trabalhando", ACCENT),
        BoardState::Esperando => ("esperando você", AMBER),
        BoardState::SemSinal => ("sem sinal", AMBER),
        BoardState::Livre => ("livre", MUTED),
    };

    let mut header = row().key("header").w_full().center_y().gap(8.0)
        .child(el().size(8.0, 8.0).radius(4.0).fill(light))
        .child(text("Rika").font(TITLE).color(INK))
        .child(text(status).key("status").font(BODY).color(MUTED).grow(1.0))
        .child(
            button("mode", if d.big { "Modo pequeno" } else { "Modo grande" }, if d.big { &SMALL_ICON } else { &BIG_ICON }, false)
                .on_press(|_: &mut CardState| BIG_ASKED.store(true, Ordering::Relaxed)),
        );
    if !board.panel.is_empty() {
        header = header.child(button("panel", "Abrir painel", &PANEL_ICON, false).on_press_tx(open_panel));
    }

    let mut card = col().key("card").w_full().max_h(CARD_HEIGHT - 2.0 * MARGIN).shrink().padding(14.0).gap(10.0).radius(16.0).fill(BACK).border(1.0, LINE)
        .shadow(3.0, 10.0, Color { r: 0.0, g: 0.0, b: 0.0, a: 0.35 })
        .hit()
        .child(header);

    if let Some(notice) = &d.notice {
        card = card.child(text(notice.as_str()).key("notice").font(BODY).color(AMBER).wrap().max_lines(3));
    }
    if !d.characters.is_empty() {
        card = card.child(character_section(s));
    }
    let sections = sections(s, board);
    if !sections.is_empty() {
        card = card.child(
            col().key("scroll").w_full().shrink().min_h(0.0).scroll(ScrollSpec { stick_bottom: false })
                .child(col().key("sections").w_full().gap(10.0).children(sections)),
        );
    }
    if d.mic == Mic::Failed {
        card = card.child(text("Não consegui abrir o microfone.").key("mic-failed").font(BODY).color(AMBER));
    }

    if d.key_taken {
        card = card.child(text("O atalho de falar já é de outro programa.").key("key-taken").font(BODY).color(AMBER));
    }

    let field = text_input(&s.draft, BODY).key(FIELD).single_line().grow(1.0).min_w(0.0)
        .color(INK).caret(ACCENT, ACCENT.alpha(0.3))
        .placeholder(if d.mic == Mic::On { "Ouvindo você" } else { "Escreva para a Rika" }, MUTED)
        .label("Mensagem para a Rika")
        .on_edit(|s: &mut CardState| &mut s.draft)
        .on_input_key(|_: &mut CardState, key, _| close_on_escape(key))
        .on_submit(send);
    let field = row().key("field").grow(1.0).min_w(0.0).h(32.0).px(10.0).center_y().radius(8.0).fill(PANE).child(field);
    let mic = button("mic", if d.mic == Mic::On { "Fechar o microfone" } else { "Abrir o microfone" }, &MIC_ICON, d.mic == Mic::On)
        .on_press(|s: &mut CardState| {
            audio::toggle_mic();
            s.data.mic = audio::mic();
        });
    card = card.child(row().key("talk").w_full().center_y().gap(8.0).child(field).child(mic));

    col().key("card-surface").w_full().h_full().padding(MARGIN).justify_end().child(card)
}

fn scene(s: &mut CardState) {
    let line = r#"{"t":"board","state":"trabalhando","title":"Corrigir a fila de e-mails do painel","step":"rodando os testes do envio","agents":[{"name":"revisor","task":"revisar o PR da fila"},{"name":"testes","task":"suíte de integração do servidor de mensagens"}],"pending":2,"panel":"https://exemplo.test/"}"#;
    let Some(protocol::Incoming::Board(board)) = protocol::parse_line(line) else { return };
    s.data = CardData {
        connected: true,
        board: Some(board),
        mic: Mic::On,
        big: false,
        key_taken: false,
        characters: Vec::new(),
        character: String::new(),
        notice: None,
        said: "Já achei o erro: a fila travava quando o servidor caía. Falta só rodar os testes.".into(),
        heard: Some("e quanto falta?".into()),
    };
    let who = |stem: &str, name: &str| Character { stem: stem.into(), name: name.into(), path: stem.into() };
    s.data.characters = vec![who("avatar", "Seed-san"), who("neve", "Neve"), who("rika", "Rika")];
    s.data.character = "rika".into();
    s.data.notice = Some("Não consegui usar \"boneco\": o arquivo não é um VRM.".into());
    s.choosing = true;
}

/// Every section, the first item open and the second already answered.
fn scene_full(s: &mut CardState) {
    let line = r#"{"t":"board","state":"esperando","title":"Corrigir a fila de e-mails do painel","step":"rodando os testes do envio","agents":[{"name":"revisor","task":"revisar o PR da fila"},{"name":"testes","task":"suíte de integração do servidor de mensagens"}],"pending":3,"panel":"https://exemplo.test/","todo":[{"id":"a1","key":"k1","what":"Publicar a versão 1.4 do painel?","next":"Os testes passaram e o banco não muda. Publicar leva dois minutos e dá para voltar.","choices":["Publica agora","Espera até amanhã"]},{"id":"a2","key":"k2","what":"Escolher o nome do domínio novo","next":"","choices":[]},{"id":"a3","key":"k3","what":"Conferir a nota do contador, que chegou com o valor diferente do combinado em outubro","next":"","choices":[]}],"today":{"figures":[{"label":"PRs","value":7,"tone":"good"},{"label":"falhas","value":1,"tone":"bad"},{"label":"tarefas","value":"12/15","tone":""},{"label":"custo","value":"R$ 38","tone":"warn"}],"note":"Dia calmo: a única falha já tem conserto a caminho."},"quota":[{"name":"principal","used":42},{"name":"reserva","used":81},{"name":"testes","used":96.4}],"hands":{"task":"Baixar a nota do contador","step":"abrindo o site da prefeitura"},"links":[{"name":"Painel","url":"https://exemplo.test/"},{"name":"Métricas","url":"https://exemplo.test/m"},{"name":"Repositório","url":"https://exemplo.test/r"}]}"#;
    let Some(protocol::Incoming::Board(board)) = protocol::parse_line(line) else { return };
    s.show(CardData { connected: true, board: Some(board), ..Default::default() });
    s.open = Some("\"a1\"".into());
    s.acted(&"a2".into(), true, "Entregue. Ela já está cuidando disso.".into());
}

/// The sections below the fold of `card-full`.
fn scene_day(s: &mut CardState) {
    scene_full(s);
    if let Some(board) = &mut s.data.board {
        board.todo.clear();
        board.pending = 0;
    }
}

/// `--snap card.png --scene card`: overlays have no headless mode, so the view runs as an app.
pub fn run_scene(args: Vec<String>) {
    let spec = AppSpec { scenes: &[("card", scene), ("card-full", scene_full), ("card-day", scene_day)], ..AppSpec::new("Rika", (CARD_WIDTH, CARD_HEIGHT), CardState::default, view) };
    App::new(spec).args(args).srgb_blend(false).run();
}
