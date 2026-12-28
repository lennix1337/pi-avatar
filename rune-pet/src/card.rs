//! The card beside her: what she is doing, who is working, what waits for him, and a line to talk
//! to her. It is an overlay with its own state; the pet feeds it and decides where it goes.

use std::sync::atomic::{AtomicBool, Ordering};

use rune::{
    App, AppSpec, Color, ConfiguredOverlay, Cx, El, Icon, Key, KeyEvent, KeyPolicy, OverlayInput,
    OverlayOptions, OverlaySpec, TextEdit, TextStyle, Tx, col, el, icon, row, text, text_input,
};

use crate::audio::{self, Mic};
use crate::companion;
use crate::protocol::{self, Board, BoardState};

pub const CARD_WIDTH: f32 = 340.0;
pub const CARD_HEIGHT: f32 = 460.0;
/// Room for the shadow around the card.
const MARGIN: f32 = 12.0;
const AGENTS_SHOWN: usize = 4;
pub const FIELD: &str = "rika-field";

/// Flipped by a click on her or Esc; the pet shows and hides the card to match.
pub static CARD_OPEN: AtomicBool = AtomicBool::new(false);

// Linear light; the web panel's palette.
pub const BACK: Color = Color { r: 0.0030, g: 0.0116, b: 0.0222, a: 1.0 }; // #0a1c29
const PANE: Color = Color { r: 0.0056, g: 0.0296, b: 0.0561, a: 1.0 }; // #113043
const LINE: Color = Color { r: 0.0086, g: 0.0369, b: 0.0685, a: 1.0 }; // #17364a
const INK: Color = Color { r: 0.7605, g: 0.8963, b: 0.9560, a: 1.0 }; // #e2f3fa
const MUTED: Color = Color { r: 0.2747, g: 0.4342, b: 0.5271, a: 1.0 }; // #8fb0c0
const ACCENT: Color = Color { r: 0.1746, g: 0.7379, b: 1.0000, a: 1.0 }; // #74dfff
pub const AMBER: Color = Color { r: 1.0000, g: 0.4735, b: 0.0953, a: 1.0 }; // #ffb757

const TITLE: TextStyle = TextStyle::new(14.0, 600.0);
const BODY: TextStyle = TextStyle::new(12.5, 400.0);
const NAME: TextStyle = TextStyle::new(12.5, 600.0);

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

#[derive(Clone, Debug, Default, PartialEq)]
pub struct CardData {
    pub connected: bool,
    pub board: Option<Board>,
    pub mic: Mic,
    /// Her last words, and his since then.
    pub said: String,
    pub heard: Option<String>,
}

pub struct CardState {
    pub data: CardData,
    draft: TextEdit,
}

impl Default for CardState {
    fn default() -> Self {
        Self { data: CardData::default(), draft: TextEdit::new("") }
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
        .child(text(status).key("status").font(BODY).color(MUTED).grow(1.0));
    if !board.panel.is_empty() {
        header = header.child(button("panel", "Abrir painel", &PANEL_ICON, false).on_press_tx(open_panel));
    }

    let mut card = col().key("card").w_full().padding(14.0).gap(10.0).radius(16.0).fill(BACK).border(1.0, LINE)
        .shadow(3.0, 10.0, Color { r: 0.0, g: 0.0, b: 0.0, a: 0.35 })
        .hit()
        .child(header);

    if !board.title.is_empty() {
        let mut now = block("now").child(text(board.title.as_str()).key("title").font(NAME).color(INK).wrap().max_lines(2));
        if !board.step.is_empty() {
            now = now.child(text(board.step.as_str()).key("step").font(BODY).color(MUTED).wrap().max_lines(2));
        }
        card = card.child(now);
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
        card = card.child(team);
    }
    if board.pending > 0 {
        let waiting = if board.pending == 1 { "1 coisa espera você".to_string() } else { format!("{} coisas esperam você", board.pending) };
        card = card.child(
            row().key("pending").w_full().px(10.0).py(7.0).radius(10.0).border(1.0, AMBER.alpha(0.5)).hover(PANE)
                .role("button").label("Abrir painel")
                .child(text(waiting).font(NAME).color(AMBER))
                .on_press_tx(open_panel),
        );
    }
    if !d.said.is_empty() {
        card = card.child(text(d.said.as_str()).key("said").font(BODY).color(INK).wrap().max_lines(4));
    }
    if let Some(heard) = &d.heard {
        card = card.child(text(format!("Você: {heard}")).key("heard").font(BODY).color(MUTED).wrap().max_lines(2));
    }
    if d.mic == Mic::Failed {
        card = card.child(text("Não consegui abrir o microfone.").key("mic-failed").font(BODY).color(AMBER));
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
        said: "Já achei o erro: a fila travava quando o servidor caía. Falta só rodar os testes.".into(),
        heard: Some("e quanto falta?".into()),
    };
}

/// `--snap card.png --scene card`: overlays have no headless mode, so the view runs as an app.
pub fn run_scene(args: Vec<String>) {
    let spec = AppSpec { scenes: &[("card", scene)], ..AppSpec::new("Rika", (CARD_WIDTH, CARD_HEIGHT), CardState::default, view) };
    App::new(spec).args(args).srgb_blend(false).run();
}
