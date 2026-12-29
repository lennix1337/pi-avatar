//! The others who work for him, as small spirits of light around her: `crew` in `companion/PROTOCOL.md`.
//!
//! Each keeps its colour, what it wears on its head and its way of moving, so that he learns who is who. They live in
//! metres of her world, but the air they fly in is the desktop's: when she goes, they come after her. With nobody at
//! work nothing here is stepped or drawn.

use glam::{Quat, Vec2, Vec3};
use serde_json::Value;

use crate::ice::{Drop, LIGHT, Soul, Work, around, dart, hash, smooth};
use crate::props::{PropVertex, linear};
use crate::stream::View;

/// The rest are told by a number.
const SHOWN: usize = 6;
/// Their size, in metres.
const BODY: f32 = 0.05;
/// How much of it is left in the big mode, where a metre is much larger.
const IN_BIG: f32 = 0.36;
/// When, in `crew_hand`, the light leaves her hands, and how much later the next one does.
const GIVEN: f32 = 1.3;
const NEXT: f32 = 0.25;
/// She has so long to be free to hand the work over, or to be there for a farewell; after that they go on without her.
const PATIENCE: f32 = 3.5;
/// Its farewell, in step with `crew_light`: a loop, to her hands, the light to her heart, and off.
const LOOPS: f32 = 1.5;
const GIVES: f32 = 3.0;
const OFF: f32 = 4.1;
const LEAVES: f32 = 0.9;
/// While she strokes one: `crew_pat`.
const PAT: f32 = 3.0;
/// They are never further behind than this.
const LAG: f32 = 0.55;
/// How long the wake of one is, in seconds.
const WAKE: f32 = 0.34;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum State {
    Working,
    /// It waits for him.
    Waiting,
    /// It has just finished.
    Done,
    Sleeping,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Member {
    pub id: String,
    pub name: String,
    pub color: [f32; 3],
    /// What it wears and how it moves.
    pub look: u8,
    pub state: State,
    pub task: String,
}

impl Member {
    pub fn read(v: &Value) -> Option<Self> {
        let text = |key: &str| v[key].as_str().map(str::to_string);
        let state = match v["state"].as_str()? {
            "working" => State::Working,
            "waiting" => State::Waiting,
            "done" => State::Done,
            "sleeping" => State::Sleeping,
            _ => return None,
        };
        let id = text("id")?;
        let look = v["look"].as_u64().unwrap_or_else(|| id.bytes().map(u64::from).sum()) % 10;
        Some(Self { name: text("name")?, color: linear(v["color"].as_str()?), look: look as u8, state, task: text("task").unwrap_or_default(), id })
    }

    /// In the screen's own numbers, for the words about it.
    fn accent(&self) -> [u8; 3] {
        self.color.map(|c| ((if c <= 0.003_130_8 { c * 12.92 } else { 1.055 * c.powf(1.0 / 2.4) - 0.055 }) * 255.0).round() as u8)
    }

    fn words(&self) -> String {
        match self.state {
            State::Sleeping => format!("{}: descansando", self.name),
            State::Done => format!("{}: terminou", self.name),
            State::Waiting => format!("{} espera você: {}", self.name, self.task),
            State::Working => format!("{}: {}", self.name, self.task),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Coming {
    /// She should hand it over; so long is left for that.
    Asked(f32),
    /// Out of her hands.
    Handed,
    /// Out of a spark, by itself.
    Alone,
}

struct Spirit {
    who: Member,
    coming: Coming,
    seat: usize,
    own: f32,
    /// Its age; before 0 it is still in her hands.
    t: f32,
    /// In this state.
    since: f32,
    /// On its way out.
    gone: Option<f32>,
    at: Vec3,
    speed: Vec3,
    wake: [Vec3; 2],
    /// He touched it: it is glad.
    glad: f32,
    /// Done, it circles so long still for her to look.
    calls: f32,
    /// How long it has had its light for her.
    lit: f32,
}

/// Where hers are that a spirit goes to.
#[derive(Clone, Copy)]
struct Bones {
    head: (Vec3, Quat),
    heart: Vec3,
    shoulders: [Vec3; 2],
    hands: Vec3,
    palm: Vec3,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Pointed {
    One(usize),
    Rest,
}

/// What the crew needs to know of a frame.
pub struct Around {
    pub view: View,
    /// How high the edge she sits on is over her floor, in metres.
    pub edge: Option<f32>,
    /// He works right there: they keep close to her.
    pub close: bool,
    /// Her hands are free.
    pub free: bool,
    /// She only stands or sits there, with nothing of ice to lean on.
    pub idle: bool,
}

#[derive(Default)]
pub struct Crew {
    spirits: Vec<Spirit>,
    /// How many are not shown.
    more: usize,
    /// Somebody told who is at work: from now on, who comes has just begun.
    known: bool,
    bones: Option<Bones>,
    stand: Option<(Vec2, f32)>,
    pointed: Option<Pointed>,
    /// Until she strokes one of them; and which, and since when.
    until_pat: f32,
    patted: Option<(usize, f32)>,
    /// They need more room than she does, for so long still.
    roams: f32,
    clock: f32,
}

impl Crew {
    pub fn is_empty(&self) -> bool {
        self.spirits.is_empty()
    }

    /// Who is at work now. True when she has something to do about it.
    pub fn tell(&mut self, all: Vec<Member>) -> bool {
        let first = !std::mem::replace(&mut self.known, true);
        let here = |s: &[Spirit], m: &Member| s.iter().any(|s| s.who.id == m.id && s.gone.is_none());
        let mut chosen: Vec<&Member> = all.iter().filter(|m| m.state != State::Done || here(&self.spirits, m)).collect();
        let total = chosen.len();
        chosen.sort_by_key(|m| (match m.state { State::Waiting => 0, State::Done => 1, State::Working => 2, State::Sleeping => 3 }, !here(&self.spirits, m)));
        chosen.truncate(SHOWN);
        self.more = total - chosen.len();
        let mut news = false;
        if self.spirits.is_empty() {
            self.until_pat = 40.0;
        }
        for s in self.spirits.iter_mut().filter(|s| s.gone.is_none() && !chosen.iter().any(|m| m.id == s.who.id)) {
            s.gone = Some(0.0);
        }
        for m in chosen {
            if let Some(s) = self.spirits.iter_mut().find(|s| s.who.id == m.id && s.gone.is_none()) {
                if s.who.state != m.state {
                    (s.since, s.calls) = (0.0, if m.state == State::Done { PATIENCE } else { 0.0 });
                    s.lit = 0.0;
                    news |= m.state == State::Done;
                }
                s.who = m.clone();
                continue;
            }
            let begins = !first && m.state == State::Working;
            news |= begins;
            let seat = (0..).find(|i| !self.spirits.iter().any(|s| s.seat == *i && s.gone.is_none())).unwrap_or(0);
            let own = hash(m.id.bytes().fold(7u32, |h, b| h.wrapping_mul(31).wrapping_add(u32::from(b))), 5);
            // The ones already at work when she hears of them come in turns.
            let t = -0.2 * self.spirits.len() as f32;
            let nowhere = Vec3::splat(f32::NAN);
            self.spirits.push(Spirit { who: m.clone(), coming: if begins { Coming::Asked(PATIENCE) } else { Coming::Alone }, seat, own, t, since: 0.0, gone: None, at: nowhere, speed: Vec3::ZERO, wake: [nowhere; 2], glad: 0.0, calls: 0.0, lit: 0.0 });
        }
        news
    }

    /// Nobody tells any more.
    pub fn lost(&mut self) {
        self.spirits.iter_mut().filter(|s| s.gone.is_none()).for_each(|s| s.gone = Some(0.0));
        (self.known, self.more) = (false, 0);
    }

    /// Where she has her head, her shoulders and her hands in this frame.
    pub fn feel(&mut self, bone: impl Fn(&str) -> Option<(Vec3, Quat, f32)>) {
        let at = |name: &str| bone(name).map(|b| b.0);
        let (Some(head), Some(chest), Some(right)) = (bone("head"), bone("upperChest"), bone("rightHand")) else { return };
        let (Some(left), Some(l), Some(r)) = (at("leftHand"), at("leftUpperArm"), at("rightUpperArm")) else { return };
        self.bones = Some(Bones {
            head: (head.0, head.1),
            heart: chest.0 + chest.1 * Vec3::new(0.0, 0.02, 0.15),
            // Out from under her hair.
            shoulders: [l + chest.1 * Vec3::new(0.035, 0.02, 0.085), r + chest.1 * Vec3::new(-0.035, 0.02, 0.085)],
            hands: (left + right.0) * 0.5 + Vec3::new(0.0, 0.03, 0.03),
            palm: right.0 + right.1 * Vec3::new(-0.06, -0.035, 0.0) * right.2,
        });
    }

    /// One frame of them. Says which gesture she should make for it.
    pub fn step(&mut self, dt: f32, a: &Around) -> Option<&'static str> {
        if self.is_empty() {
            (self.pointed, self.stand, self.roams) = (None, None, 0.0);
            return None;
        }
        let dt = dt.min(0.05);
        self.clock = (self.clock + dt) % 3600.0;
        self.roams = (self.roams - dt).max(0.0);
        // The air stays where it is while she goes.
        let (stand, k) = (Vec2::new(a.view.canvas.x as f32 + a.view.stand.0, a.view.canvas.y as f32 + a.view.stand.1), a.view.k);
        let went = self.stand.replace((stand, k)).filter(|b| b.1 == k).map_or(Vec2::ZERO, |b| (stand - b.0) / k);
        let went = Vec3::new(went.x, -went.y, 0.0);
        let mut gesture = None;
        if a.free && self.spirits.iter().any(|s| matches!(s.coming, Coming::Asked(_))) {
            gesture = Some("crew_hand");
            let mut turn = 0.0;
            for s in self.spirits.iter_mut().filter(|s| matches!(s.coming, Coming::Asked(_))) {
                (s.coming, s.t) = (Coming::Handed, -GIVEN - turn);
                turn += NEXT;
            }
        } else if a.free && self.spirits.iter().any(|s| s.calls > 0.0 && s.gone.is_none()) {
            gesture = Some("crew_light");
            self.spirits.iter_mut().filter(|s| s.calls > 0.0).for_each(|s| (s.since, s.calls) = (0.0, 0.0));
        } else if self.patted.is_none() {
            self.until_pat -= dt;
            if self.until_pat < 0.0 {
                let near = self.spirits.iter().position(|s| s.who.state == State::Working && s.gone.is_none() && s.t > 8.0 && s.at.x < 0.0);
                if let Some(i) = near.filter(|_| a.free && a.idle) {
                    gesture = Some("crew_pat");
                    self.patted = Some((i, 0.0));
                    self.until_pat = 90.0 + 120.0 * hash(self.clock as u32, 3);
                }
            }
        }
        self.patted = self.patted.map(|p| (p.0, p.1 + dt)).filter(|p| p.1 < PAT && self.spirits.get(p.0).is_some_and(|s| s.gone.is_none()));
        let mut asleep = 0;
        for i in 0..self.spirits.len() {
            let s = &self.spirits[i];
            let rank = asleep;
            asleep += usize::from(s.who.state == State::Sleeping);
            let (goal, pull) = self.goal(i, rank, a);
            let pointed = self.pointed == Some(Pointed::One(i)) && s.who.state != State::Done;
            let bones = self.bones;
            let s = &mut self.spirits[i];
            if let Coming::Asked(left) = s.coming {
                let left = left - dt;
                (s.coming, s.t) = if left > 0.0 { (Coming::Asked(left), s.t) } else { (Coming::Alone, 0.0) };
                continue;
            }
            s.t += dt;
            s.since += dt;
            s.lit += dt;
            if s.calls > 0.0 {
                s.calls -= dt;
                s.since = s.since % LOOPS;
            }
            s.glad = (s.glad - dt).max(0.0);
            if s.who.state == State::Done && s.since > OFF && s.gone.is_none() {
                s.gone = Some(0.0);
            }
            s.gone = s.gone.map(|g| g + dt);
            if s.t < 0.0 || s.at.is_nan() {
                let from = bones.filter(|_| s.coming == Coming::Handed).map_or(goal, |b| b.hands + Vec3::Y * 0.03);
                (s.at, s.speed, s.wake) = (from, Vec3::new(0.0, 0.5, 0.2), [from; 2]);
                if s.t < 0.0 {
                    continue;
                }
            }
            s.at -= went;
            for w in &mut s.wake {
                *w -= went;
            }
            if pull <= 0.0 {
                // It sleeps on her: where she is, it is.
                let near = 1.0 - (-dt * (3.0 + 9.0 * smooth(s.since / 2.0))).exp();
                s.at = if s.at.distance(goal) < 0.03 && s.since > 2.0 { goal } else { s.at.lerp(goal, near) };
                s.speed = Vec3::ZERO;
            } else if pointed {
                // It waits for his hand.
                s.speed *= (-dt * 9.0).exp();
            } else {
                s.speed += ((goal - s.at) * pull * pull - s.speed * 1.55 * pull) * dt;
            }
            s.at += s.speed * dt;
            let behind = s.at - goal;
            if behind.length() > LAG {
                s.at = goal + behind.normalize() * LAG;
            }
            // Never over her face.
            if let Some(b) = bones.filter(|_| pull > 0.0) {
                let face = b.head.0 + b.head.1 * Vec3::new(0.0, 0.07, 0.0);
                let off = (s.at - face).truncate() / Vec2::new(0.23, 0.27);
                if off.length() < 1.0 && s.at.z > -0.05 {
                    let out = off.normalize_or(Vec2::X) * Vec2::new(0.23, 0.27);
                    (s.at.x, s.at.y) = (face.x + out.x, face.y + out.y);
                }
            }
            let follow = 1.0 - (-dt * 2.0 / WAKE).exp();
            s.wake[0] = s.wake[0].lerp(s.at, follow);
            s.wake[1] = s.wake[1].lerp(s.wake[0], follow);
            if s.at.x.abs() + 0.15 > a.view.half || s.at.y < a.view.lens.floor - 0.15 {
                self.roams = 1.5;
            }
        }
        if let Some(i) = self.spirits.iter().position(|s| s.gone.is_some_and(|g| g > LEAVES)) {
            self.spirits.remove(i);
            // The places in the list moved.
            (self.pointed, self.patted) = (None, None);
        }
        gesture
    }

    /// Where that one wants to be, and how much it does; no pull at all is to rest on her.
    fn goal(&self, i: usize, rank: usize, a: &Around) -> (Vec3, f32) {
        let s = &self.spirits[i];
        let big = a.view.mix;
        let seat = self.seat(s.seat, a);
        let side = if seat.x < 0.0 { -1.0 } else { 1.0 };
        let eager = 4.0 + 2.5 * s.own;
        if s.gone.is_some() {
            return (seat + Vec3::new(side * 0.12, 0.42, -0.1), 3.4);
        }
        if let Some((_, t)) = self.patted.filter(|p| p.0 == i)
            && let Some(b) = self.bones
        {
            let under = smooth((t - 0.3) / 0.5) * smooth((PAT - 0.3 - t) / 0.4);
            return (seat.lerp(b.palm - Vec3::Y * BODY * 1.25, under), 4.0 + 8.0 * under);
        }
        match s.who.state {
            State::Done => {
                let Some(b) = self.bones else { return (seat, eager) };
                if s.since < LOOPS {
                    let (sin, cos) = (std::f32::consts::TAU * 2.0 * s.since / LOOPS).sin_cos();
                    (seat + Vec3::new(side * 0.13 * sin, 0.13 - 0.13 * cos, 0.08), 15.0)
                } else if s.since < GIVES {
                    // Over her hands when they are up, else before her heart.
                    let to = if b.hands.y > b.heart.y - 0.25 { b.hands + Vec3::Y * 0.07 } else { b.heart + Vec3::Z * 0.06 };
                    (to + Vec3::new(side * 0.03, 0.0, 0.03), 5.5)
                } else {
                    (b.heart + Vec3::new(side * 0.13, 0.0, 0.08), 6.0)
                }
            }
            State::Waiting => {
                let up = 0.025 * (self.clock * 1.7 + s.own * 9.0).sin();
                let to = if big > 0.5 { Vec3::new(side * 0.34, 1.16, 0.3) } else { Vec3::new(side * (0.33 + 0.02 * s.seat as f32), 0.98 + 0.05 * (s.seat / 2) as f32, 0.42) };
                (to + Vec3::Y * up, eager)
            }
            State::Sleeping => {
                let breath = Vec3::Y * 0.004 * (self.clock * 1.3 + s.own * 9.0).sin();
                let Some(b) = self.bones else { return (seat, eager) };
                let size = self.size(a.view.mix);
                let on = match rank {
                    0 => b.shoulders[0] + Vec3::Y * size,
                    1 => b.shoulders[1] + Vec3::Y * size,
                    2 => b.head.0 + b.head.1 * Vec3::new(0.045, 0.19 + size, 0.02),
                    _ => {
                        // By her side, on what she sits or stands on.
                        let along = (0.34 + 0.13 * ((rank - 3) / 2) as f32) * if rank % 2 == 0 { 1.0 } else { -1.0 };
                        Vec3::new(along, a.edge.map_or(a.view.lens.floor + 0.1, |e| e) + size * 1.1, 0.12)
                    }
                };
                (on + breath, if rank < 3 { 0.0 } else { 3.5 })
            }
            State::Working => (seat + way(s, big) * (1.0 - 0.45 * big), eager),
        }
    }

    /// Places around her that leave her face, her hands and what is over her head alone.
    fn seat(&self, i: usize, a: &Around) -> Vec3 {
        const SMALL: [[f32; 3]; SHOWN] = [[-0.50, 1.10, 0.12], [0.52, 0.98, 0.14], [0.60, 0.62, 0.10], [-0.60, 0.70, 0.08], [-0.44, 0.36, 0.18], [0.45, 0.30, 0.2]];
        const BIG: [[f32; 3]; SHOWN] = [[-0.36, 1.43, 0.05], [0.37, 1.36, 0.05], [0.41, 1.22, 0.1], [-0.41, 1.28, 0.1], [-0.37, 1.13, 0.14], [0.36, 1.09, 0.14]];
        let i = i % SHOWN;
        let mut at = Vec3::from(SMALL[i]);
        if let Some(edge) = a.edge {
            // Sitting, she is lower, and below the edge is his window.
            at.y = edge + 0.14 + (at.y - 0.3) * 0.72;
        }
        if a.close {
            at.x *= 0.8;
        }
        at.lerp(Vec3::from(BIG[i]), a.view.mix)
    }

    fn size(&self, mix: f32) -> f32 {
        BODY * (1.0 + (IN_BIG - 1.0) * mix)
    }

    /// The cursor, in metres of the plane she stands in.
    pub fn point(&mut self, cursor: Option<Vec2>, view: &View) {
        let size = self.size(view.mix);
        let near = |at: Vec3, r: f32| cursor.map(|c| c.distance(flat(at, view)) / r).filter(|d| *d < 1.0);
        let one = self.spirits.iter().enumerate().filter(|(_, s)| s.t > 0.0 && s.gone.is_none()).filter_map(|(i, s)| Some((i, near(s.at, size * 1.7)?))).min_by(|a, b| a.1.total_cmp(&b.1));
        self.pointed = one.map(|o| Pointed::One(o.0)).or_else(|| (self.more > 0 && near(self.rest(view), size * 1.7).is_some()).then_some(Pointed::Rest));
    }

    /// She should stop for one of them.
    pub fn wants_her(&self) -> bool {
        self.spirits.iter().any(|s| matches!(s.coming, Coming::Asked(_)) || s.calls > 0.0)
    }

    pub fn is_pointed(&self) -> bool {
        self.pointed.is_some()
    }

    /// For the captures, where nobody points.
    pub fn pretend_point(&mut self, name: &str) {
        self.pointed = self.spirits.iter().position(|s| s.who.name == name).map(Pointed::One);
    }

    /// He touched the one he points at: its id.
    pub fn tap(&mut self) -> Option<String> {
        let Some(Pointed::One(i)) = self.pointed else { return None };
        let s = self.spirits.get_mut(i)?;
        s.glad = 1.2;
        Some(s.who.id.clone())
    }

    /// The one he points at, in one line, with its colour.
    pub fn label(&self) -> Option<(String, [u8; 3])> {
        match self.pointed? {
            Pointed::One(i) => self.spirits.get(i).map(|s| (s.who.words(), s.who.accent())),
            Pointed::Rest => Some((format!("e mais {}", self.more), [130, 170, 215])),
        }
    }

    /// The one she looks at now: who comes out of her hands, says goodbye or is stroked.
    pub fn catches_her_eye(&self, view: &View) -> Option<Vec2> {
        let one = self.patted.and_then(|p| self.spirits.get(p.0)).or_else(|| {
            self.spirits.iter().find(|s| (s.who.state == State::Done && s.since < OFF + 0.4) || (s.coming == Coming::Handed && (0.0..1.8).contains(&s.t)))
        })?;
        Some(flat(one.at, view)).filter(|p| p.is_finite())
    }

    /// They fly where she would not be drawn.
    pub fn roams(&self) -> bool {
        self.roams > 0.0
    }

    /// Metres they take beyond her: left, right, up and down.
    pub fn beyond(&self) -> [f32; 4] {
        if self.roams() { [0.45, 0.45, 0.0, 0.45] } else { [0.0; 4] }
    }

    fn rest(&self, view: &View) -> Vec3 {
        Vec3::new(-0.66, 0.42, 0.0).lerp(Vec3::new(-0.44, 1.0, 0.0), view.mix)
    }

    pub fn draw(&self, view: &View, out: &mut Vec<PropVertex>) {
        let mut work = Work::default();
        let mut order: Vec<usize> = (0..self.spirits.len()).filter(|i| !self.spirits[*i].at.is_nan()).collect();
        order.sort_by(|a, b| self.spirits[*a].at.z.total_cmp(&self.spirits[*b].at.z));
        for i in order {
            self.one(i, view, &mut work);
        }
        if self.more > 0 {
            for i in 0..self.more.min(4) {
                let (s, c) = (self.clock * (0.5 + 0.12 * i as f32) + i as f32 * 1.7).sin_cos();
                let size = self.size(view.mix);
                let at = self.rest(view) + Vec3::new(c * size * 0.9, s * size * 0.7, 0.0);
                work.glow(at, size * 0.8, LIGHT, 0.6);
                work.glow(at, size * 0.3, Vec3::ONE, 0.95);
            }
        }
        // Each is built from its back to its front, and they are in order among themselves.
        out.extend(work.tris.iter().flat_map(|t| t.1));
    }

    fn one(&self, i: usize, view: &View, work: &mut Work) {
        let s = &self.spirits[i];
        let (color, size, state) = (Vec3::from(s.who.color), self.size(view.mix), s.who.state);
        let t = s.t;
        if t < 0.0 {
            // The light that she makes for it.
            if s.coming == Coming::Handed {
                let k = smooth((t + 0.85) / 0.7);
                work.glow(s.at, size * 2.4 * k, color.lerp(LIGHT, 0.3), 0.75 * k);
                work.glow(s.at, size * 0.8 * k, Vec3::ONE, k);
                work.star(s.at, size * 1.7 * k, t, k);
            }
            return;
        }
        let away = s.gone.unwrap_or(0.0);
        let here = smooth(t / 0.35) * (1.0 - smooth((away - 0.45) / 0.3));
        let asleep = state == State::Sleeping && s.since > 1.2;
        let pointed = self.pointed == Some(Pointed::One(i));
        let stroked = self.patted.filter(|p| p.0 == i).map_or(0.0, |p| smooth((p.1 - 0.7) / 0.3) * smooth((PAT - 0.5 - p.1) / 0.3));
        let pulse = if state == State::Waiting { 1.18 + 0.09 * (self.clock * 2.6).sin() } else if asleep { 0.88 + 0.03 * (self.clock * 1.3 + s.own * 9.0).sin() } else { 1.0 };
        let r = size * here * (pulse + if pointed { 0.18 } else { 0.0 });
        let light = here.sqrt() * if asleep { 0.8 } else { 1.0 };
        // Darker at its rim: it has to be seen over a white page, too.
        let soul = Soul { color: color * 0.72, deep: 0.42, own: s.own, ears: s.who.look == 8, happy: s.glad > 0.0 || stroked > 0.3 || state == State::Done, asleep };
        // It looks at what it does, at him when it wants him, and at her else.
        let tool = self.tool(s, size);
        let look = if pointed || state == State::Waiting { s.at } else if state == State::Working && self.busy(s) > 0.5 { tool } else { self.bones.map_or(s.at, |b| b.head.0) };
        if state == State::Waiting {
            let ring = (self.clock * 0.42 + s.own).fract();
            circle(work, s.at - Vec3::Z * 0.004, size * (1.6 + 2.2 * ring), size * 0.12, color, 0.75 * (1.0 - ring) * smooth(ring / 0.15) * here);
        }
        let [a, b, c] = [s.at, s.wake[0], s.wake[1]];
        let place = |then: f32| {
            let u = ((t - then) / WAKE).clamp(0.0, 1.0);
            a.lerp(b, u).lerp(b.lerp(c, u), u)
        };
        let drop = work.spirit(place, t, &soul, r, if asleep { 0.05 } else { WAKE * here }, look, light);
        wears(work, &drop, s, asleep, light);
        if state == State::Working && s.gone.is_none() && stroked == 0.0 {
            self.works(work, s, tool, size, here * self.busy(s) * smooth((t - 0.8) / 0.5));
        }
        if state == State::Done && s.gone.is_none() {
            self.gives(work, s, size);
        }
        let spark = (1.0 - (t - 0.12).abs() / 0.28).max(1.0 - (away - 0.55).abs() / 0.3).max(0.0);
        if spark > 0.0 {
            work.star(s.at + Vec3::Z * 0.01, size * 3.2 * spark, s.own, spark);
            work.glow(s.at, size * 2.6 * spark, color.lerp(LIGHT, 0.4), 0.6 * spark);
        }
    }

    /// The small light it brings, and that goes into her heart.
    fn gives(&self, work: &mut Work, s: &Spirit, size: f32) {
        let Some(b) = self.bones else { return };
        let into = smooth((s.since - GIVES) / 0.55);
        let at = (s.at + Vec3::new(0.0, size * 1.5, 0.02)).lerp(b.heart, into);
        let k = smooth(s.lit / 0.4) * (1.0 - smooth((s.since - GIVES - 0.5) / 0.3));
        work.glow(at, size * 1.5 * k, Vec3::new(1.0, 0.72, 0.28), 0.8 * k);
        work.star(at, size * 1.25 * k, s.since * 0.8, k);
        let warm = 1.0 - ((s.since - GIVES - 0.65) / 0.45).abs();
        if warm > 0.0 {
            work.glow(b.heart, 0.15 * warm.sqrt(), Vec3::new(1.0, 0.78, 0.42), 0.5 * warm);
        }
    }

    /// Whether it is at its work now, or takes a breath from it.
    fn busy(&self, s: &Spirit) -> f32 {
        let turn = (self.clock / (9.0 + 4.0 * s.own) + s.own * 7.0).fract();
        smooth(turn / 0.05) * smooth((0.78 - turn) / 0.05)
    }

    /// Where the thing it works on floats.
    fn tool(&self, s: &Spirit, size: f32) -> Vec3 {
        let side = if s.at.x < 0.0 { -1.0 } else { 1.0 };
        // Outside, so that nothing comes nearer to her than itself.
        s.at + Vec3::new(side * size * 1.95, -size * 0.35, 0.01)
    }

    fn works(&self, work: &mut Work, s: &Spirit, at: Vec3, size: f32, k: f32) {
        if k <= 0.01 {
            return;
        }
        let (color, t) = (Vec3::from(s.who.color), self.clock + s.own * 20.0);
        let dark = color * 0.35;
        match s.who.look % 3 {
            0 => {
                // A page of light, written line by line.
                let (sin, cos) = (0.12 * (t * 0.9).sin() - 0.1).sin_cos();
                let put = |x: f32, y: f32| at + Vec3::new(x * cos - y * sin, x * sin + y * cos, 0.0) * size;
                let sheet = [put(-0.7, -0.9), put(0.7, -0.9), put(0.7, 0.9), put(-0.7, 0.9)];
                work.glow(at - Vec3::Z * 0.002, size * 1.7, color.lerp(LIGHT, 0.4), 0.35 * k);
                work.raw([sheet[0], sheet[1], sheet[2]], Vec3::ONE, [0.95 * k; 3]);
                work.raw([sheet[0], sheet[2], sheet[3]], Vec3::ONE, [0.95 * k; 3]);
                let written = (t * 0.55).fract() * 4.6;
                for line in 0..4 {
                    let far = (written - line as f32).clamp(0.0, 1.0) * if line == 3 { 0.6 } else { 1.0 };
                    let y = 0.58 - 0.38 * line as f32;
                    let v = [put(-0.5, y - 0.07), put(-0.5 + far, y - 0.07), put(-0.5 + far, y + 0.07), put(-0.5, y + 0.07)].map(|p| p + Vec3::Z * 0.001);
                    if far > 0.02 {
                        work.raw([v[0], v[1], v[2]], dark, [0.85 * k; 3]);
                        work.raw([v[0], v[2], v[3]], dark, [0.85 * k; 3]);
                    }
                }
            }
            1 => {
                // Something it forges: a crystal, and sparks at every blow.
                let blow = (t * 1.5).fract();
                let hit = (1.0 - blow / 0.35).max(0.0);
                let gem = [(0.0, 0.62), (0.42, 0.1), (0.26, -0.5), (-0.26, -0.5), (-0.42, 0.1)].map(|(x, y)| at + Vec3::new(x, y - 0.3 - 0.1 * hit, 0.0) * size * 1.1);
                work.glow(at - Vec3::new(0.0, size * 0.3, 0.002), size * (1.3 + 0.7 * hit), color.lerp(LIGHT, 0.3), (0.35 + 0.35 * hit) * k);
                for i in 0..5 {
                    let shade = [0.75, 0.4, 0.15, 0.3, 0.6][i];
                    work.raw([at - Vec3::Y * size * 0.38, gem[i], gem[(i + 1) % 5]], color.lerp(Vec3::ONE, shade), [0.95 * k; 3]);
                }
                for i in 0..4 {
                    let (sin, cos) = (0.5 + 0.75 * i as f32 + 0.3 * hash((t * 1.5) as u32, i)).sin_cos();
                    let far = size * (0.5 + 1.8 * blow.sqrt());
                    work.star(at + Vec3::new(cos * far, sin * far - 0.6 * size * blow * blow, 0.002), size * 0.42 * (1.0 - blow), t, (1.0 - blow) * k);
                }
            }
            _ => {
                // A rune that turns, and lights up mark by mark.
                circle(work, at, size * 0.86, size * 0.13, color, 0.95 * k);
                work.glow(at - Vec3::Z * 0.002, size * 1.6, color.lerp(LIGHT, 0.4), 0.4 * k);
                for i in 0..3 {
                    let [(s0, c0), (s1, c1)] = [around(i, 3, t * 0.12), around(i + 1, 3, t * 0.12)];
                    bar(work, at + Vec3::new(c0, s0, 0.0) * size * 0.8, at + Vec3::new(c1, s1, 0.0) * size * 0.8, size * 0.07, color.lerp(Vec3::ONE, 0.35), 0.95 * k);
                    let lit = 1.0 - ((t * 0.9).rem_euclid(3.0) - i as f32 - 0.5).abs() * 1.4;
                    work.star(at + Vec3::new(c0, s0, 0.002) * size * 0.86, size * 0.5 * lit.max(0.0), 0.0, lit.max(0.0) * k);
                }
            }
        }
    }
}

/// What he sees of a point that is nearer to him than she is: where it falls on the plane she stands in.
fn flat(at: Vec3, view: &View) -> Vec2 {
    let nearer = view.lens.eye_z / (view.lens.eye_z - at.z);
    Vec2::new(at.x * nearer, view.lens.eye_y + (at.y - view.lens.eye_y) * nearer)
}

/// How each of them passes the time in the air, in metres from its place.
fn way(s: &Spirit, mix: f32) -> Vec3 {
    let (t, own) = (s.t + s.own * 40.0, s.own * 6.28);
    let (x, y) = match s.who.look {
        // Hops like a rabbit.
        0 => { let hop = (t * 0.8).fract(); (0.045 * (t * 0.8 * std::f32::consts::PI).sin(), 0.075 * (4.0 * hop * (1.0 - hop)) - 0.03) }
        // Heavy and content: it bobs.
        1 => (0.015 * (t * 0.6).sin(), 0.04 * (t * 1.15).sin()),
        // Twinkles from here to there and stops.
        2 => { let (s, c) = (dart(t * 0.9, own) * 1.2).sin_cos(); (0.075 * c, 0.05 * s) }
        // Swings like a bell.
        3 => { let (s, c) = (0.75 * (t * 1.25).sin()).sin_cos(); (0.095 * s, 0.09 * (1.0 - c) - 0.02) }
        // Charges, and backs off slowly.
        4 => { let u = (t * 0.33).fract(); (0.1 * (smooth(u / 0.14) - smooth((u - 0.3) / 0.6)) - 0.04, 0.02 * (t * 5.0).sin()) }
        // A leaf on the wind.
        5 => (0.085 * (t * 0.7).sin(), 0.03 * (t * 1.4).sin() + 0.022 * (t * 0.47).sin()),
        // Around and around, evenly.
        6 => { let (s, c) = (t * 0.75).sin_cos(); (0.06 * c, 0.06 * s) }
        // Flickers like a flame.
        7 => (0.02 * (t * 3.1).sin() + 0.016 * (t * 7.3).sin(), 0.045 * (t * 1.9).sin() + 0.014 * (t * 6.1).sin()),
        // Struts to one side and the other.
        8 => { let u = (t * 0.22).fract(); (0.075 * (smooth(u / 0.25) - smooth((u - 0.5) / 0.25)) - 0.037, 0.016 * (t * 6.0).sin().abs()) }
        // In eights, all the time.
        _ => { let a = t * 1.1; (0.09 * a.sin(), 0.05 * (2.0 * a).sin()) }
    };
    let deep = 0.04 * (t * 0.5 + own).sin();
    Vec3::new(x, y, deep) * (1.0 - 0.3 * mix)
}

fn circle(work: &mut Work, at: Vec3, r: f32, w: f32, color: Vec3, alpha: f32) {
    const SIDES: usize = 18;
    for i in 0..SIDES {
        let [(s, c), (s2, c2)] = [around(i, SIDES, 0.0), around(i + 1, SIDES, 0.0)];
        let ring = |r: f32| [at + Vec3::new(c, s, 0.0) * r, at + Vec3::new(c2, s2, 0.0) * r];
        let ([a, b], [p, q]) = (ring(r - w * 0.5), ring(r + w * 0.5));
        work.raw([a, p, q], color, [alpha; 3]);
        work.raw([a, q, b], color, [alpha; 3]);
    }
}

fn bar(work: &mut Work, a: Vec3, b: Vec3, half: f32, color: Vec3, alpha: f32) {
    let along = (b - a).with_z(0.0).normalize_or_zero();
    let side = Vec3::new(-along.y, along.x, 0.0) * half;
    work.raw([a - side, b - side, b + side], color, [alpha; 3]);
    work.raw([a - side, b + side, a + side], color, [alpha; 3]);
}

/// What tells it from the others from afar: on its head.
fn wears(work: &mut Work, drop: &Drop, s: &Spirit, asleep: bool, light: f32) {
    if light <= 0.01 {
        return;
    }
    let (color, t) = (Vec3::from(s.who.color) * 0.8, s.t + s.own * 20.0);
    let (pale, deep) = (color.lerp(LIGHT, 0.6), color * 0.8);
    let alpha = 0.95 * light;
    // Its ears and its leaves fall a little when it sleeps.
    let droop = if asleep { 0.55 } else { 0.0 };
    let put = |x: f32, y: f32| drop.put(x, y, 0.001);
    // From a to b, `w` wide in its middle, pale inside.
    let petal = |work: &mut Work, a: (f32, f32), b: (f32, f32), w: f32, inside: bool| {
        let (dx, dy) = (b.0 - a.0, b.1 - a.1);
        let d = dx.hypot(dy).max(1e-3);
        let (nx, ny) = (-dy / d, dx / d);
        let on = |u: f32, v: f32| put(a.0 + dx * u + nx * v, a.1 + dy * u + ny * v);
        let rim = [on(0.0, w * 0.35), on(0.35, w), on(0.75, w * 0.8), on(1.0, 0.0), on(0.75, -w * 0.8), on(0.35, -w), on(0.0, -w * 0.35)];
        let middle = on(0.45, 0.0);
        for i in 0..7 {
            work.blend([middle, rim[i], rim[(i + 1) % 7]], [if inside { pale } else { color }, color, color], [alpha; 3]);
        }
    };
    match s.who.look {
        0 => for x in [-1.0f32, 1.0] {
            let sway = 0.12 * (t * 2.3 + x).sin();
            petal(work, (x * 0.3, 0.75), (x * (0.55 + droop) + sway, 2.15 - droop * 0.9), 0.24, true);
        },
        1 => for x in [-1.0f32, 1.0] {
            for i in 0..10 {
                let [(s, c), (s2, c2)] = [around(i, 10, 0.0), around(i + 1, 10, 0.0)];
                let at = |c: f32, s: f32| put(x * 0.7 + 0.4 * c, 0.85 + 0.4 * s);
                work.blend([at(0.0, 0.0), at(c, s), at(c2, s2)], [pale, color, color], [alpha; 3]);
            }
        },
        2 => {
            let (cx, cy, turn) = (0.0, 1.55, t * 0.35);
            for i in 0..5 {
                let [(s, c), (s2, c2), (s3, c3)] = [around(i, 5, turn), around(i, 5, turn + 0.5), around(i, 5, turn - 0.5)];
                let tip = put(cx + 0.62 * c, cy + 0.62 * s);
                let (l, r) = (put(cx + 0.27 * c2, cy + 0.27 * s2), put(cx + 0.27 * c3, cy + 0.27 * s3));
                work.blend([put(cx, cy), l, tip], [pale, color, color], [alpha; 3]);
                work.blend([put(cx, cy), tip, r], [pale, color, color], [alpha; 3]);
            }
        }
        3 => {
            // A pointed cap that hangs to one side, with a ball at its end.
            let end = (0.95 + 0.1 * (t * 1.9).sin(), 1.45 - 0.3 * droop);
            let v = [put(-0.8, 0.62), put(0.8, 0.62), put(0.35, 1.6), put(end.0, end.1)];
            work.blend([v[0], v[1], v[2]], [deep, deep, color], [alpha; 3]);
            work.blend([v[1], v[3], v[2]], [deep, color, color], [alpha; 3]);
            let hem = [put(-0.88, 0.5), put(0.88, 0.5), put(0.8, 0.8), put(-0.8, 0.8)];
            work.raw([hem[0], hem[1], hem[2]], LIGHT, [alpha; 3]);
            work.raw([hem[0], hem[2], hem[3]], LIGHT, [alpha; 3]);
            for i in 0..8 {
                let [(s, c), (s2, c2)] = [around(i, 8, 0.0), around(i + 1, 8, 0.0)];
                work.raw([put(end.0, end.1), put(end.0 + 0.24 * c, end.1 + 0.24 * s), put(end.0 + 0.24 * c2, end.1 + 0.24 * s2)], LIGHT, [alpha; 3]);
            }
        }
        4 => for x in [-1.0f32, 1.0] {
            petal(work, (x * 0.45, 0.7), (x * 1.05, 1.15), 0.2, false);
            petal(work, (x * 0.95, 1.05), (x * 0.8, 1.85), 0.17, true);
        },
        5 => {
            let sway = 0.1 * (t * 1.7).sin();
            petal(work, (0.0, 0.9), (sway, 1.5), 0.08, false);
            petal(work, (sway * 0.9, 1.4), (-0.85 + sway, 1.95 - droop), 0.27, true);
            petal(work, (sway * 0.9, 1.4), (0.75 + sway, 2.05 - droop), 0.23, true);
        }
        6 => {
            let (y, w) = (1.5 + 0.06 * (t * 1.6).sin(), 0.13);
            for i in 0..16 {
                let [(s, c), (s2, c2)] = [around(i, 16, 0.0), around(i + 1, 16, 0.0)];
                let on = |c: f32, s: f32, k: f32| put(c * (0.72 + w * k), y + s * (0.24 + w * 0.7 * k));
                let v = [on(c, s, -1.0), on(c, s, 1.0), on(c2, s2, 1.0), on(c2, s2, -1.0)];
                work.blend([v[0], v[1], v[2]], [pale, color, color], [alpha; 3]);
                work.blend([v[0], v[2], v[3]], [pale, color, pale], [alpha; 3]);
            }
        }
        7 => {
            let lick = |n: f32| 0.16 * (t * (5.0 + n) + n * 2.0).sin();
            petal(work, (-0.42, 0.7), (-0.6 + 0.3 * lick(1.0), 1.5 + lick(2.0) - droop * 0.5), 0.26, false);
            petal(work, (0.42, 0.7), (0.62 + 0.3 * lick(3.0), 1.45 + lick(0.5) - droop * 0.5), 0.26, false);
            petal(work, (0.0, 0.7), (0.4 * lick(1.5), 2.05 + lick(2.5) - droop), 0.36, true);
        }
        8 => {
            // Its own ears, and a bow by one of them.
            for x in [-1.0f32, 1.0] {
                petal(work, (0.62, 1.0), (0.62 + x * 0.62, 1.22), 0.27, true);
            }
        }
        _ => for x in [-1.0f32, 1.0] {
            let end = (x * 0.75 + 0.1 * (t * 3.0 + x * 2.0).sin(), 1.75 - droop * 0.7);
            petal(work, (x * 0.3, 0.85), end, 0.07, false);
            for i in 0..8 {
                let [(s, c), (s2, c2)] = [around(i, 8, 0.0), around(i + 1, 8, 0.0)];
                work.blend([put(end.0, end.1), put(end.0 + 0.23 * c, end.1 + 0.23 * s), put(end.0 + 0.23 * c2, end.1 + 0.23 * s2)], [Vec3::ONE, color, color], [alpha; 3]);
            }
        },
    }
}
