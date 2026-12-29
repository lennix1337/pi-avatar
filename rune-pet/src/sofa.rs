//! She watches with him. While a film plays in front of him, or a game, she sits down and looks at it; this feels what
//! happens in it (`film.rs`), makes her flinch at once and tells the brain, which looks only then. Nothing of it runs at
//! any other time, and only numbers leave it: the few small pictures it holds go out when the brain asks to see.

use std::collections::VecDeque;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use crate::beat::{Ear, Meter};
use crate::film::{self, Film, Kind, Moment};
use crate::pet_state::Rect;
use crate::reading::Playing;
use crate::stream::Screen;
use crate::{audio, companion, eyes, ice, protocol, reflex, win32};

/// He settles down to it, and is gone from it: paused, or with another window in front.
const SETTLES: f64 = 8.0;
const PAUSED: f64 = 45.0;
const LEFT: f64 = 10.0;
/// In a game she looks less often: his frames come first.
const EVERY_IN_GAME: f64 = 0.4;
/// The picture she holds, four of them, one a second: what just happened. Four by four of its points are one of `film`.
pub const SHOT: (i32, i32) = (film::SMALL.0 * 4, film::SMALL.1 * 4);
pub const SHOTS: usize = 4;
/// What is taken from the screen for it: single points, sixteen for each of its own.
const GLIMPSE: (i32, i32) = (SHOT.0 * 4, SHOT.1 * 4);
/// He scrolls, seeks or types: what moves is him, not the film.
const HIS_HAND: u32 = 2;
/// So long after a moment a quieter one still helps her to speak.
const WAITS: f64 = 6.0;
/// She takes half a second of nobody talking for the end of what they said.
const PAUSE: f64 = 0.5;
/// From the side of the screen to the middle of her seat, in points, and how close the pointer may come before the other
/// side is better.
const ASIDE: f32 = 116.0;

/// What they watch.
#[derive(Clone, Debug, PartialEq)]
pub struct Watching {
    pub game: bool,
    pub title: String,
    pub rect: Rect,
    /// It fills the screen.
    pub full: bool,
    /// Windows gives no picture of it.
    pub hidden: bool,
}

#[derive(Default)]
struct Now {
    watching: Option<Watching>,
    /// It goes on now; paused, nothing is felt.
    runs: bool,
    /// Of the thread that feels it: a new one takes the place of the last.
    turn: u32,
    shots: VecDeque<Vec<u8>>,
    /// Where she is herself, so that she does not move the film.
    her: Rect,
}

static NOW: Mutex<Option<Now>> = Mutex::new(None);
static CALL: AtomicBool = AtomicBool::new(false);
/// Whether he wants her there while it fills the screen.
static SITS: AtomicBool = AtomicBool::new(true);

fn with<T>(f: impl FnOnce(&mut Now) -> T) -> T {
    f(NOW.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_with(Now::default))
}

pub fn set_call(call: bool) {
    CALL.store(call, Ordering::Relaxed);
}

/// He wants her beside a film that fills the screen, or not.
pub fn set_sits(sits: bool) {
    SITS.store(sits, Ordering::Relaxed);
}

pub fn watching() -> Option<Watching> {
    with(|n| n.watching.clone())
}

/// What her body needs of it, every frame.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Scene {
    pub game: bool,
    pub rect: Rect,
    pub full: bool,
}

impl Scene {
    /// She has a place in it. Over a game that fills the screen nothing is ever drawn.
    pub fn sits(&self) -> bool {
        !self.full || !self.game && SITS.load(Ordering::Relaxed)
    }
}

pub fn scene() -> Option<Scene> {
    with(|n| n.watching.as_ref().map(|w| Scene { game: w.game, rect: w.rect, full: w.full }))
}

/// For the captures.
pub fn pretend(scene: Scene) {
    with(|n| n.watching = Some(Watching { game: scene.game, title: String::new(), rect: scene.rect, full: scene.full, hidden: false }));
}

/// The last seconds, the oldest first.
pub fn shots() -> Vec<Vec<u8>> {
    with(|n| n.shots.iter().cloned().collect())
}

// ------------------------------------------------------------------------------ whether they do

/// From what the eyes know already: the window in front and what plays.
#[derive(Default)]
pub struct Judge {
    since: Option<f64>,
    last: f64,
    front: String,
}

/// Work, a lesson or a meeting is not a film, whatever plays it.
fn work(title: &str) -> bool {
    const WORDS: [&str; 20] = ["reunião", "reuniao", "meeting", "google meet", "meet.google", "zoom", "webinar", "webinário", "daily", "stand-up", "standup", "loom", "videochamada", "call com", "gravação da", "treinamento", "training", "aula ", "curso", "tutorial"];
    let title = title.to_lowercase();
    WORDS.iter().any(|w| title.contains(w))
}

/// What he watches in that window, when he does.
fn film_in(front: &win32::FrontWindow, playing: Option<&Playing>, full: bool) -> Option<(bool, String)> {
    const PLAYERS: [&str; 8] = ["vlc", "mpv", "mpc-hc", "mpc-be", "potplayer", "kodi", "plex", "stremio"];
    if front.game {
        return Some((true, front.title.clone()));
    }
    if work(&front.title) || eyes::people(&front.title, &front.program) {
        return None;
    }
    let window = front.title.to_lowercase();
    if let Some(p) = playing.filter(|p| !p.is_music() && !work(&p.title)) {
        // The tab that plays may not be the one he looks at.
        let head: String = p.title.to_lowercase().chars().take(16).collect();
        return (full || window.contains(head.trim())).then(|| (false, p.title.clone()));
    }
    (full && PLAYERS.iter().any(|p| front.program.to_lowercase().contains(p))).then(|| (false, front.title.clone()))
}

impl Judge {
    pub fn looks(&mut self, now: f64, front: Option<&win32::FrontWindow>, playing: Option<&Playing>) {
        let full = front.is_some_and(|w| win32::point_monitor(w.rect.x + w.rect.width / 2, w.rect.y + w.rect.height / 2).is_some_and(|m| m.1 == w.rect));
        let found = front.filter(|_| !CALL.load(Ordering::Relaxed)).and_then(|w| film_in(w, playing, full).map(|f| (w, f)));
        let Some((w, (game, title))) = found else {
            let same = front.is_some_and(|w| w.title == self.front);
            if CALL.load(Ordering::Relaxed) || now - self.last > if same { PAUSED } else { LEFT } {
                self.ends();
            }
            with(|n| n.runs = false);
            return;
        };
        self.front.clone_from(&w.title);
        self.last = now;
        if now - *self.since.get_or_insert(now) < SETTLES {
            return;
        }
        let title = reflex::scrub(&title).chars().take(100).collect();
        let turn = with(|n| {
            let hidden = n.watching.as_ref().is_some_and(|w| w.hidden && w.title == title);
            n.watching = Some(Watching { game, title, rect: w.rect, full, hidden });
            (!std::mem::replace(&mut n.runs, true)).then(|| {
                n.turn += 1;
                n.shots.clear();
                n.turn
            })
        });
        if let Some(turn) = turn {
            let _ = std::thread::Builder::new().name("sofa".into()).spawn(move || follow(turn, game));
        }
    }

    pub fn ends(&mut self) {
        if self.since.take().is_some() {
            with(|n| (n.watching, n.runs) = (None, false));
            with(|n| n.shots.clear());
        }
    }
}

// ------------------------------------------------------------------------------ what happens in it

/// Feels it for as long as it goes on.
fn follow(turn: u32, game: bool) {
    let (began, mut film, mut ear, mut opened) = (Instant::now(), Film::default(), None::<Ear>, None::<Instant>);
    let (mut shot_at, mut waits, mut quiet_since) = (0.0, None::<f64>, None::<f64>);
    loop {
        std::thread::sleep(Duration::from_secs_f64(if game { EVERY_IN_GAME } else { film::EVERY }));
        let Some((rect, her)) = with(|n| (n.turn == turn && n.runs).then(|| n.watching.as_ref().map(|w| (w.rect, n.her))).flatten()) else { return };
        let now = began.elapsed().as_secs_f64();
        if ear.as_ref().is_none_or(Ear::broken) && opened.is_none_or(|t| t.elapsed() > Duration::from_secs(10)) {
            (ear, opened) = (Ear::open(), Some(Instant::now()));
        }
        let levels = ear.as_ref().map(Ear::levels).unwrap_or_default();
        // Her own voice is in the same sound.
        let hers = audio::mouth().is_some();
        if !hers {
            film.hears(now, &levels);
        }
        if let Some(shot) = win32::glimpse(rect, GLIMPSE).map(|rgb| shrink(&rgb, GLIMPSE)) {
            film.sees(now, &without(shrink(&shot, SHOT), her, rect));
            if now - shot_at >= 1.0 {
                shot_at = now;
                with(|n| {
                    n.shots.push_back(shot);
                    if n.shots.len() > SHOTS {
                        n.shots.pop_front();
                    }
                });
            }
        }
        let hidden = film.hidden(now);
        with(|n| n.watching.iter_mut().for_each(|w| w.hidden = hidden));
        let his_hand = !game && win32::local_idle_and_hour().is_some_and(|(idle, _)| idle < HIS_HAND);
        if !hers && let Some(m) = film.moment(now).filter(|_| !his_hand) {
            for line in flinch(&m, turn.wrapping_add(now as u32)) {
                if let Some(msg) = protocol::parse_line(&line) {
                    companion::receive(msg);
                }
            }
            companion::send(protocol::moment_line(m.kind.name(), m.strength, film.talks()));
            waits = Some(now + WAITS);
        }
        // Nobody talks in it for a moment: her words fit here.
        quiet_since = if film.talks() || hers { None } else { quiet_since.or(Some(now)) };
        if waits.is_some_and(|until| now > until) {
            waits = None;
        }
        if waits.is_some() && quiet_since.is_some_and(|t| now - t >= PAUSE) {
            waits = None;
            companion::send(protocol::lull_line());
        }
    }
}

/// Four by four points into one.
fn shrink(rgb: &[u8], size: (i32, i32)) -> Vec<u8> {
    let (w, h) = (size.0 as usize / 4, size.1 as usize / 4);
    let mut sums = vec![0u16; w * h * 3];
    for (y, row) in rgb.chunks_exact(w * 12).enumerate().take(h * 4) {
        for (sum, block) in sums[y / 4 * w * 3..].chunks_exact_mut(3).zip(row.chunks_exact(12)) {
            for (i, v) in block.iter().enumerate() {
                sum[i % 3] += u16::from(*v);
            }
        }
    }
    sums.into_iter().map(|s| (s / 16) as u8).collect()
}

/// Where she is in the picture is always the same grey.
fn without(mut small: Vec<u8>, her: Rect, film: Rect) -> Vec<u8> {
    let (w, h) = film::SMALL;
    let cell = |v: i32, from: i32, size: i32, n: i32| (i64::from(v - from) * i64::from(n)).div_euclid(i64::from(size.max(1))) as i32;
    let (left, right) = (cell(her.x, film.x, film.width, w), cell(her.right(), film.x, film.width, w));
    let (top, bottom) = (cell(her.y, film.y, film.height, h), cell(her.bottom(), film.y, film.height, h));
    for y in top.max(0)..=bottom.min(h - 1) {
        for x in left.max(0)..=right.min(w - 1) {
            let i = ((y * w + x) * 3) as usize;
            small[i..i + 3].fill(96);
        }
    }
    small
}

/// What her body does before she knows what it was.
fn flinch(m: &Moment, dice: u32) -> Vec<String> {
    let strong = m.strength > 0.45;
    let gestures: &[&str] = match (m.kind, strong) {
        (Kind::Bang, _) if m.strength > 0.7 => &["cover_ears", "gasp", "hide_face"],
        (Kind::Bang | Kind::Flash, true) => &["surprised", "gasp"],
        (Kind::Burst, true) => &["nervous", "gasp", "lean_in"],
        (Kind::Dark | Kind::Hush, true) => &["gasp", "nervous"],
        _ => &[],
    };
    let mut out = vec![format!(r#"{{"t":"emotion","name":"surprised","intensity":{:.2}}}"#, 0.35 + 0.6 * m.strength)];
    if let Some(name) = gestures.get(dice as usize % gestures.len().max(1)) {
        out.push(format!(r#"{{"t":"gesture","name":"{name}"}}"#));
    }
    out
}

/// A film from two files, felt as if it played here: raw pictures as large as a shot, five a second, and sound of two
/// channels, 48 000 a second, in 32 bit numbers. Says when each moment was, and how long all of it took.
pub fn time(pictures: &str, sound: &str) {
    let (Ok(rgb), Ok(raw)) = (std::fs::read(pictures), std::fs::read(sound)) else { return eprintln!("não li os arquivos") };
    let sound: Vec<f32> = raw.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect();
    let (mut film, mut meter, began) = (Film::default(), Meter::new(48_000, 2), Instant::now());
    let mut out = String::new();
    let each = (48_000.0 * film::EVERY) as usize * 2;
    for (i, shot) in rgb.chunks_exact((SHOT.0 * SHOT.1 * 3) as usize).enumerate() {
        let now = (i + 1) as f64 * film::EVERY;
        let mut levels = Vec::new();
        meter.push(sound.get(i * each..((i + 1) * each).min(sound.len())).unwrap_or_default(), |_, level| levels.push(level));
        film.hears(now, &levels);
        film.sees(now, &shrink(shot, SHOT));
        if let Some(m) = film.moment(now) {
            out += &format!("{now:.1} {} {:.2} {}\n", m.kind.name(), m.strength, u8::from(film.talks()));
        }
    }
    out += &format!("# {:.2} ms de conta por segundo de filme\n", began.elapsed().as_secs_f64() * 1000.0 / (rgb.len() as f64 / f64::from(SHOT.0 * SHOT.1 * 3) * film::EVERY));
    let _ = std::fs::write(std::env::temp_dir().join("rika-filme.txt"), out);
}

// ------------------------------------------------------------------------------ how she sits there

/// How she is turned to it.
#[derive(Clone, Copy, Debug, Default)]
pub struct Pose {
    pub turn: f32,
    pub head: [f32; 2],
    pub neck: [f32; 2],
    pub eyes: [f32; 2],
}

/// Her body while they watch: which side she sits on and where she looks.
#[derive(Default)]
pub struct Couch {
    right: Option<bool>,
    clock: f32,
    /// Where on the picture her eyes are, from its middle; and until when.
    spot: [f32; 2],
    next: f32,
    /// Seconds left of a look at him, and until the next one.
    at_him: f32,
    next_him: f32,
    pose: Pose,
    /// How much of it there is, from 0 to 1.
    amount: f32,
    seed: u32,
}

impl Couch {
    fn rand(&mut self) -> f32 {
        self.seed = self.seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        (self.seed >> 8) as f32 / (1u32 << 24) as f32
    }

    /// The middle of her seat on her floor, on the side she is nearer to; not where he has the pointer.
    pub fn seat(&mut self, scene: Option<Scene>, screen: &Screen, x: f32, cursor: Option<(i32, i32)>) -> Option<f32> {
        let Some(_) = scene.filter(Scene::sits) else {
            self.right = None;
            return None;
        };
        let (work, aside) = (screen.work, ASIDE * screen.scale as f32);
        let ends = [work.x as f32 + aside, work.right() as f32 - aside];
        let right = *self.right.get_or_insert_with(|| {
            let near = (ends[1] - x).abs() < (ends[0] - x).abs();
            let taken = cursor.is_some_and(|c| (c.0 as f32 - ends[usize::from(near)]).abs() < 1.6 * aside && c.1 > work.bottom() - (2.6 * aside) as i32);
            near != taken
        });
        Some(ends[usize::from(right)])
    }

    /// For the captures: on the right end of the screen.
    pub fn pretend_right(&mut self) {
        self.right = Some(true);
    }

    /// Turned to the picture, her eyes going about in it, and now and then to him. `head` is where hers is on the desktop;
    /// `with_him`: they talk; `seated`: on her own seat, which is turned already.
    pub fn step(&mut self, dt: f32, scene: Option<Scene>, head: (f32, f32), scale: f32, with_him: bool, seated: bool) -> Option<Pose> {
        self.clock += dt;
        self.amount = (self.amount + if scene.is_some() { dt } else { -dt } / 0.7).clamp(0.0, 1.0);
        if self.amount == 0.0 {
            self.pose = Pose::default();
            return None;
        }
        self.next -= dt;
        if self.next <= 0.0 {
            self.next = 0.7 + 2.6 * self.rand();
            self.spot = [0.5 * (self.rand() - 0.5), 0.4 * (self.rand() - 0.5)];
        }
        self.at_him = (self.at_him - dt).max(0.0);
        self.next_him -= dt;
        if self.next_him <= 0.0 {
            self.next_him = 22.0 + 30.0 * self.rand();
            self.at_him = if self.clock > 4.0 { 1.4 } else { 0.0 };
        }
        let mut goal = Pose::default();
        if let Some(scene) = scene {
            let r = scene.rect;
            let to = (r.x as f32 + (0.5 + self.spot[0]) * r.width as f32 - head.0, r.y as f32 + (0.45 + self.spot[1]) * r.height as f32 - head.1);
            // It is as far from her as the sofa from a television: near the middle of the screen she sees it over her shoulder.
            let (side, up) = ((to.0 / (420.0 * scale)).clamp(-1.0, 1.0), (to.1 / (620.0 * scale)).clamp(-1.0, 0.6));
            let him = with_him || self.at_him > 0.0;
            let look = if him { 0.12 } else { 1.0 };
            goal.turn = if seated { ice::SEAT_TURN.copysign(side) } else { 0.42 * side * if him { 0.5 } else { 1.0 } };
            goal.head = [0.24 * up * look, 0.28 * side * look - if him && seated { 0.55 * goal.turn } else { 0.0 }];
            goal.neck = [0.10 * up * look, 0.14 * side * look - if him && seated { 0.35 * goal.turn } else { 0.0 }];
            goal.eyes = [0.07 * up * look + 0.05 * self.spot[1], 0.10 * side * look + 0.10 * self.spot[0]];
        }
        let ease = |rate: f32| 1.0 - (-dt * rate).exp();
        let toward = |v: &mut f32, goal: f32, k: f32| *v += (goal - *v) * k;
        toward(&mut self.pose.turn, goal.turn, ease(3.0));
        for i in 0..2 {
            toward(&mut self.pose.head[i], goal.head[i], ease(3.6));
            toward(&mut self.pose.neck[i], goal.neck[i], ease(3.0));
            toward(&mut self.pose.eyes[i], goal.eyes[i], ease(16.0));
        }
        Some(self.pose)
    }
}

/// Where she is on the desktop, for the film to be felt without her.
pub fn stands(her: Rect) {
    with(|n| n.her = her);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn work_people_and_another_tab_are_not_a_film() {
        let window = |title: &str, program: &str| win32::FrontWindow { id: 1, rect: Rect::default(), title: title.into(), program: program.into(), game: false, secret: false };
        let plays = |title: &str| Playing { title: title.into(), artist: "Canal".into(), from: "brave".into() };
        let is = |w: &str, p: &str, full: bool| film_in(&window(w, "brave"), Some(&plays(p)), full).is_some();
        assert!(is("O dragão e a menina - YouTube - Brave", "O dragão e a menina", false));
        assert!(!is("cart.ts - loja - GitHub - Brave", "O dragão e a menina", false), "it plays in another tab");
        assert!(!is("Gravação da reunião de vendas - Brave", "Gravação da reunião de vendas", true));
        assert!(!is("(2) WhatsApp - Brave", "Vídeo", true));
        assert!(!is("Aula 3 - Curso de Rust", "Aula 3 - Curso de Rust", false));
    }
}
