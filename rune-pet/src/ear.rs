//! Whether she hears him, where he can see it: a mark by her head while the microphone is open, and in the place of her
//! speech what she makes of it: call me, go on, I hear you, I am thinking.

use std::collections::VecDeque;

use rune::{Color, El, Icon, TextStyle, col, el, icon, row, text};

use crate::audio::Mic;
use crate::card;

const INK: Color = Color { r: 0.09, g: 0.11, b: 0.15, a: 1.0 };
const PAPER: Color = Color { r: 0.99, g: 0.99, b: 1.0, a: 0.96 };
/// His colour in the subtitles too.
const HIS: Color = Color { r: 0.0044, g: 0.3763, b: 0.5841, a: 1.0 };
const BRIGHT: Color = Color { r: 0.1746, g: 0.7379, b: 1.0, a: 1.0 };
const WRONG: Color = Color { r: 1.0, g: 0.13, b: 0.10, a: 1.0 };

static MIC_CUT: Icon = Icon {
    name: "rika-mic-cut",
    view: 16.0,
    body: r#"<rect x="5.75" y="1.5" width="4.5" height="8" rx="2.25" fill="currentColor"/><path d="M3.25 7.5a4.75 4.75 0 0 0 9.5 0M8 12.25V14.5M2 2L14 14" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round"/>"#,
};

const BARS: usize = 7;
const BAR_SEC: f32 = 0.055;
/// How long a passing word stays, and the least time between two hints that she has to be called.
const WORD_SEC: f32 = 2.6;
const HINT_SEC: f32 = 600.0;
/// Speech this long without her name earns the hint.
const UNCALLED_SEC: f32 = 1.6;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Hearing {
    /// The microphone is closed.
    #[default]
    Closed,
    /// It is open and nothing comes out of it, or it does not open.
    Silent,
    /// She only answers to her name now.
    Waiting,
    /// He can go on without her name.
    Open,
    /// It is him, and it is for her.
    Hears,
}

/// What the brain said and what the microphone gives, for one frame.
pub struct Now {
    pub mic: Mic,
    /// From 0 to 1; and whether nothing at all comes out of it.
    pub level: f32,
    pub silent: bool,
    pub listening: bool,
    pub thinking: bool,
    pub speaking: bool,
}

#[derive(Default)]
pub struct Ear {
    pub state: Hearing,
    /// Seconds he can still go on without her name; `None` when she never needs it.
    open: Option<f32>,
    levels: VecDeque<f32>,
    since_bar: f32,
    level: f32,
    word: Option<(&'static str, f32)>,
    uncalled: f32,
    next_hint: f32,
    thinking: f32,
    shown: f32,
    clock: f32,
}

impl Ear {
    /// Until the brain says otherwise, she has to be called.
    pub fn new() -> Self {
        Self { open: Some(0.0), ..Self::default() }
    }

    /// From the brain: for how long he needs not call her. Below zero, for ever.
    pub fn attend(&mut self, seconds: f32) {
        self.open = (seconds >= 0.0).then_some(seconds);
    }

    pub fn step(&mut self, dt: f32, now: &Now) {
        self.clock += dt;
        self.open = self.open.map(|left| (left - dt).max(0.0));
        self.next_hint = (self.next_hint - dt).max(0.0);
        self.word = self.word.map(|(w, left)| (w, left - dt)).filter(|w| w.1 > 0.0);
        let level = if now.mic == Mic::On { now.level } else { 0.0 };
        self.level += (level - self.level) * (1.0 - (-dt * if level > self.level { 30.0 } else { 9.0 }).exp());
        self.since_bar += dt;
        if self.since_bar >= BAR_SEC {
            self.since_bar = 0.0;
            self.levels.push_back(self.level);
            while self.levels.len() > BARS {
                self.levels.pop_front();
            }
        }
        let free = self.open.is_none_or(|left| left > 0.0);
        let state = match now.mic {
            Mic::Off => Hearing::Closed,
            Mic::Failed => Hearing::Silent,
            Mic::On if now.silent => Hearing::Silent,
            // At once, before the brain knows: her answer to a voice must not wait for the network.
            Mic::On if now.listening || free && level > 0.12 && !now.speaking => Hearing::Hears,
            Mic::On if self.state == Hearing::Hears && self.level > 0.05 && free => Hearing::Hears,
            Mic::On if free => Hearing::Open,
            Mic::On => Hearing::Waiting,
        };
        if state != self.state {
            match (self.state, state) {
                (_, Hearing::Closed) => self.say("Microfone fechado"),
                (_, Hearing::Silent) => self.say("Seu microfone está sem som"),
                (Hearing::Closed | Hearing::Silent, Hearing::Waiting) => self.say("Me chame: Rika"),
                (_, Hearing::Open | Hearing::Hears) => self.word = None,
                _ => {}
            }
            self.state = state;
        }
        self.uncalled = if state == Hearing::Waiting && level > 0.12 { self.uncalled + dt } else { (self.uncalled - dt * 0.5).max(0.0) };
        if self.uncalled > UNCALLED_SEC && self.next_hint == 0.0 {
            (self.uncalled, self.next_hint) = (0.0, HINT_SEC);
            self.say("Me chame: Rika");
        }
        self.thinking = if now.thinking && !now.speaking { self.thinking + dt } else { 0.0 };
        let goal = f32::from(self.words().is_some());
        self.shown += (goal - self.shown) * (1.0 - (-dt * 14.0).exp());
    }

    fn say(&mut self, words: &'static str) {
        self.word = Some((words, WORD_SEC));
    }

    /// She turns to him before the brain says so.
    pub fn hears(&self) -> bool {
        self.state == Hearing::Hears
    }

    /// Something of it moves: the frames have to go on.
    pub fn moves(&self) -> bool {
        self.word.is_some() || self.level > 0.01 || self.thinking > 0.0 || self.hears() || self.state == Hearing::Open && self.open.is_some()
    }

    fn words(&self) -> Option<&'static str> {
        match self.state {
            Hearing::Hears => Some("Ouvindo você"),
            _ if self.thinking > 0.15 => Some("Pensando"),
            Hearing::Open if self.open.is_some() && self.word.is_none() => Some("Pode falar"),
            _ => self.word.map(|w| w.0),
        }
    }

    /// In the place of her speech, `k` times its small size.
    pub fn bubble(&self, k: f32) -> Option<El> {
        let words = self.words()?;
        let (hears, thinks) = (self.hears(), words == "Pensando");
        // In the colours: this window does not draw a see-through group.
        let seen = |c: Color, a: f32| Color { a: c.a * a * self.shown, ..c };
        let ink = if words == "Seu microfone está sem som" { WRONG } else { HIS };
        let mut pill = row().key("ear-pill").center().gap(7.0 * k).px(10.0 * k).py(5.0 * k).radius(13.0 * k).fill(seen(PAPER, 1.0)).border(1.2 * k, seen(ink, 0.8))
            .shadow(2.0, 8.0, seen(Color { r: 0.0, g: 0.0, b: 0.0, a: 0.16 }, 1.0));
        if hears || self.state == Hearing::Open && !thinks {
            let mut bars = row().key("ear-bars").center_y().gap(2.0 * k).h(14.0 * k);
            for i in 0..BARS {
                // The newest in the middle, going outwards.
                let far = i.abs_diff(BARS / 2);
                let v = self.levels.len().checked_sub(1 + far).and_then(|n| self.levels.get(n)).copied().unwrap_or(0.0) * (1.0 - 0.13 * far as f32);
                bars = bars.child(el().key(format!("bar-{i}")).size(2.6 * k, (3.0 + 11.0 * v) * k).radius(1.3 * k).fill(seen(HIS, 1.0)));
            }
            pill = pill.child(bars);
        } else if thinks {
            let mut dots = row().key("ear-dots").center_y().gap(3.0 * k).h(14.0 * k);
            for i in 0..3 {
                let up = (self.clock * 5.5 - i as f32 * 0.9).sin().max(0.0);
                dots = dots.child(el().key(format!("dot-{i}")).size(4.4 * k, 4.4 * k).radius(2.2 * k).fill(seen(HIS, 0.35 + 0.65 * up)));
            }
            pill = pill.child(dots);
        }
        let mut words = col().key("ear-words").items_center().gap(2.0 * k).child(text(words).key("ear-text").font(TextStyle::new(11.5 * k, 600.0)).color(seen(INK, 1.0)));
        if let (Hearing::Open, Some(left)) = (self.state, self.open.filter(|_| !thinks)) {
            // What is left of the time to go on.
            words = words.child(el().key("ear-left").w(52.0 * k).h(2.0 * k).radius(k).fill(seen(HIS, 0.18))
                .child(el().key("ear-left-in").w(52.0 * k * (left / 8.0).min(1.0)).h(2.0 * k).radius(k).fill(seen(HIS, 1.0))));
        }
        Some(pill.child(words))
    }

    /// By her head, all the time the microphone is open.
    pub fn mark(&self, k: f32) -> Option<El> {
        let size = 22.0 * k;
        let (fill, ink, edge) = match self.state {
            Hearing::Closed => return None,
            Hearing::Silent => (card::BACK, WRONG, WRONG),
            Hearing::Waiting => (Color { a: 0.75, ..card::BACK }, Color { a: 0.65, ..BRIGHT }, Color { a: 0.25 + 0.5 * self.level, ..BRIGHT }),
            Hearing::Open => (card::BACK, BRIGHT, BRIGHT),
            Hearing::Hears => (BRIGHT, card::BACK, BRIGHT),
        };
        let icon_of = if self.state == Hearing::Silent { &MIC_CUT } else { &card::MIC_ICON };
        let halo = size + if self.hears() { (5.0 + 13.0 * self.level) * k } else { 0.0 };
        let round = |key: &'static str, d: f32| row().key(key).size(d, d).center().radius(d * 0.5);
        Some(round("ear-place", 44.0 * k).child(round("ear-halo", halo).fill(Color { a: if self.hears() { 0.28 } else { 0.0 }, ..BRIGHT })
            .child(round("ear-mark", size).fill(fill).border(1.3 * k, edge).child(icon(icon_of, 13.0 * k).color(ink)))))
    }
}
