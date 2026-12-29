//! What she does without being told: she reacts to the work, to his hand, to the late hour and to
//! silence. `models/anim/moments.json` says which gestures suit each moment; the web body reads it too.

use std::collections::{HashMap, VecDeque};
use std::path::Path;

use crate::protocol::{Board, BoardState, GestureKind};

/// Gestures that do not come back so soon, and the rest between two that nobody asked for.
const REMEMBERED: usize = 6;
const REST_SEC: f32 = 20.0;
const URGENT: [&str; 4] = ["sale", "broke", "decide_no_orb", "drop"];
const STEPS: [(&[&str], &str); 5] = [
    (&["editando", "escrevendo"], "write"),
    (&["lendo", "procurando", "pesquisando", "consultando"], "read"),
    (&["olhando", "navegador"], "look"),
    (&["testes"], "test"),
    (&["publicando", "git"], "ship"),
];

#[derive(Default)]
pub struct Moments {
    lists: HashMap<String, Vec<String>>,
    done: VecDeque<String>,
    known: Option<Board>,
    waiting: Vec<(&'static str, f32)>,
    /// Since her last gesture of her own, and until the next quiet one.
    since: f32,
    next: f32,
    alone: f32,
    pokes: u32,
    since_poke: f32,
    seed: u32,
}

/// How many sales the board counts today, when it was read.
fn sales(board: &Board) -> Option<u32> {
    let figure = board.today.figures.iter().find(|f| matches!(f.label.as_str(), "venda" | "vendas"));
    figure.map(|f| f.value.as_u64().map_or_else(|| f.value.as_str().and_then(|v| v.trim().parse().ok()).unwrap_or(0), |n| n as u32)).or((!board.today.note.is_empty()).then_some(0))
}

impl Moments {
    pub fn load(dir: &Path, seed: u32) -> Self {
        let lists = std::fs::read(dir.join("moments.json")).ok()
            .and_then(|text| serde_json::from_slice(&text).inspect_err(|e| eprintln!("moments.json: {e}")).ok())
            .unwrap_or_default();
        Self { lists, seed, since: REST_SEC, next: 240.0, since_poke: 60.0, ..Self::default() }
    }

    fn rand(&mut self) -> f32 {
        self.seed = self.seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        (self.seed >> 8) as f32 / (1u32 << 24) as f32
    }

    /// A gesture for this moment, and not one of the last few.
    fn pick(&mut self, moment: &str) -> Option<GestureKind> {
        let all: Vec<(String, GestureKind)> = self.lists.get(moment)?.iter()
            .filter_map(|name| Some((name.clone(), GestureKind::from_name(name)?))).collect();
        let fresh: Vec<_> = all.iter().filter(|(name, _)| !self.done.contains(name)).cloned().collect();
        let from = if fresh.is_empty() { all } else { fresh };
        let (name, kind) = from.get((self.rand() * from.len() as f32) as usize)?.clone();
        self.done.push_back(name);
        if self.done.len() > REMEMBERED {
            self.done.pop_front();
        }
        self.since = 0.0;
        Some(kind)
    }

    fn note(&mut self, moment: &'static str) {
        self.waiting.retain(|w| w.0 != moment);
        self.waiting.push((moment, if URGENT.contains(&moment) { 30.0 } else { 8.0 }));
        self.waiting.sort_by_key(|w| !URGENT.contains(&w.0));
    }

    /// The first board is only remembered.
    pub fn board(&mut self, board: &Board) {
        let Some(before) = self.known.replace(board.clone()) else { return };
        let (was, is) = (before.state, board.state);
        if is == BoardState::SemSinal {
            // Without a signal the team and the figures come empty: that is not news.
            self.known = Some(Board { state: is, ..before });
            if was != is {
                self.note("broke");
            }
            return;
        }
        if was == BoardState::SemSinal {
            self.note("fixed");
        }
        if sales(board).zip(sales(&before)).is_some_and(|(now, then)| now > then) {
            self.note("sale");
        }
        if board.pending > before.pending {
            self.note("decide_no_orb");
        }
        if let (Some(now), Some(then)) = (&board.down, &before.down) {
            if now.iter().any(|d| !then.contains(d)) {
                self.note("broke");
            } else if then.iter().any(|d| !now.contains(d)) {
                self.note("fixed");
            }
        }
        // What is finished is known by name; without that list, one hand less at work tells it.
        if match (&board.finished, &before.finished) {
            (Some(now), Some(then)) => now.iter().any(|f| !then.contains(f)),
            _ => board.agents.len() < before.agents.len(),
        } {
            self.note("done");
        }
        match (was, is) {
            (BoardState::Livre, BoardState::Trabalhando) => self.note("start"),
            (BoardState::Trabalhando, BoardState::Livre) => self.note("finish"),
            _ => {}
        }
    }

    /// The crew comes and goes in its own way: she already has something to do for it.
    pub fn leave_to_crew(&mut self) {
        self.waiting.retain(|w| !matches!(w.0, "start" | "done"));
    }

    pub fn poke(&mut self) -> Option<GestureKind> {
        self.pokes = if self.since_poke < 6.0 { self.pokes + 1 } else { 1 };
        (self.since_poke, self.alone) = (0.0, 0.0);
        if self.pokes > 4 && !self.pokes.is_multiple_of(3) {
            return None;
        }
        self.pick(if self.pokes > 3 { "poke_again" } else { "poke" })
    }

    /// For when she lands.
    pub fn dropped(&mut self) {
        self.alone = 0.0;
        self.note("drop");
    }

    /// Something waits that is worth stopping a walk for.
    pub fn eager(&self) -> bool {
        self.waiting.iter().any(|w| URGENT.contains(&w.0))
    }

    /// `free`: standing, with nobody talking and no gesture going on. `present`: he is at the PC.
    pub fn step(&mut self, dt: f32, free: bool, present: bool, hour: Option<u16>) -> Option<GestureKind> {
        self.since += dt;
        self.since_poke += dt;
        self.next -= dt;
        self.alone = if present { 0.0 } else { self.alone + dt };
        self.waiting.iter_mut().for_each(|w| w.1 -= dt);
        self.waiting.retain(|w| w.1 > 0.0);
        if !free {
            return None;
        }
        if let Some((moment, _)) = self.waiting.first().copied() {
            if URGENT.contains(&moment) || self.since > REST_SEC {
                self.waiting.remove(0);
                return self.pick(moment);
            }
            return None;
        }
        if self.next > 0.0 || self.since < REST_SEC {
            return None;
        }
        self.next = 240.0 + 240.0 * self.rand();
        let state = self.known.as_ref().map(|b| b.state);
        let moment = match state {
            Some(BoardState::Trabalhando) => {
                let step = self.known.as_ref().map(|b| b.step.to_lowercase()).unwrap_or_default();
                STEPS.iter().find(|(words, _)| words.iter().any(|w| step.contains(w))).map_or("work", |s| s.1)
            }
            Some(BoardState::Esperando) => "waiting",
            _ if hour.is_some_and(|h| !(6..23).contains(&h)) => "late",
            _ if self.alone > 360.0 => "alone",
            _ => return None,
        };
        self.pick(moment)
    }
}
