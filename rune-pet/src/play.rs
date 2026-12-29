//! She plays with him: a snowball that goes from hand to hand, his pointer when he teases her with it, and a file he leaves
//! in her arms. Nothing here ever moves his pointer, and all of it ends when he goes back to work.

pub mod ball;
mod chase;
mod moves;
pub mod parcel;

use std::cell::Cell;
use std::collections::VecDeque;
use std::sync::Arc;

use glam::{Quat, Vec3};

use crate::free::Move;
use crate::ice::toys::{self, Bit};
use crate::pet_state::sport::{BEND_SEC, dash_sec, rise_sec};
use crate::props::PropVertex;
use crate::protocol::{EmotionKind, GestureKind, Incoming};
use crate::{PetAppState, companion, protocol, sense, win32};
use ball::{Ball, FASTEST, Hit, RADIUS, STEP, Spot, Walls};

/// He is here, near her and idle: now and then she asks for a game, this many seconds apart.
const OWN_EVERY: (f32, f32) = (1500.0, 3300.0);
const OWN_QUIET_SEC: f64 = 240.0;
/// Without his hand in it a game does not last.
const IGNORED_SEC: f32 = 24.0;
const LONGEST_SEC: f32 = 260.0;
const MOST_BALLS: u32 = 8;
const MOST_BITS: usize = 260;
/// How near his click has to be, in points: to take the ball, and to catch it in the air.
const GRAB: f32 = 27.0;
const CATCH: f32 = 54.0;
/// She needs this long to see where it goes.
const REACT_SEC: f32 = 0.17;
/// Her hands set out this long before the ball is there.
const REACH_SEC: f32 = 0.34;
const MAKE_SEC: f32 = 1.9;
/// It is done, before her arms come down again.
const MADE_SEC: f32 = 1.6;
/// Steps of its way that are still seen behind it.
const STREAK: usize = 26;
const RELEASE_SEC: f32 = 0.47;
const THROW_SEC: f32 = 1.05;
const PICK_SEC: f32 = 0.45;
/// Height of the middle of her head over the floor until it is seen, and how much higher her hands go.
const HEAD: f32 = 172.0;
const ARMS_UP: f32 = 34.0;
const MOST_LEAP: f32 = 105.0;

/// Where parts of her were drawn, in the world she stands in.
#[derive(Clone, Copy)]
struct Body {
    seen: bool,
    palms: [Vec3; 2],
    head: (Vec3, Quat, f32),
    chest: (Vec3, Quat, f32),
}

const UNSEEN: Body = Body { seen: false, palms: [Vec3::ZERO; 2], head: (Vec3::ZERO, Quat::IDENTITY, 1.0), chest: (Vec3::ZERO, Quat::IDENTITY, 1.0) };

#[derive(Clone, Copy)]
struct Fleck {
    kind: Bit,
    at: Spot,
    v: Spot,
    age: f32,
    life: f32,
    r: f32,
    seed: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Held {
    Both,
    One(usize),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Scene {
    /// Down from her window first.
    Down,
    Make,
    /// In her hand, for him to take.
    Offer,
    His,
    /// His throw.
    Flight,
    /// It hit her face.
    Struck,
    Caught,
    Throw,
    /// Her throw, on its way to his pointer.
    Return,
    /// On the floor after a miss, or in pieces.
    Loose,
    Fetch,
    Bye,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum How {
    Catch,
    Miss,
    Face,
}

/// What she means to do about a throw: where the ball will be, when, and where she stands then.
#[derive(Clone, Copy, Debug)]
struct Plan {
    how: How,
    t: f32,
    at: Spot,
    stand: f32,
    leap: f32,
    went: bool,
    leapt: bool,
    reached: bool,
}

struct Game {
    scene: Scene,
    t: f32,
    age: f32,
    ignored: f32,
    ball: Ball,
    whole: bool,
    /// 0 to 1 while she makes it, and back when it melts.
    grown: f32,
    /// She has it, and how.
    hers: bool,
    held: Held,
    /// From where it was to where her hands have it.
    slip: Spot,
    rally: u32,
    balls: u32,
    /// Since it left a hand, and the ground it covered since the last snow it lost.
    air: f32,
    shed: f32,
    /// Where it was in the last steps, the newest first.
    path: VecDeque<Spot>,
    plan: Option<Plan>,
    did: bool,
    /// The second part of what she does has begun: down on it, to pick it up.
    bent: bool,
    /// Which way it was going when it hit her.
    side: f32,
    /// She throws the next one as soon as she has it.
    keen: bool,
    lobs: u32,
}

impl Game {
    fn new(scene: Scene) -> Self {
        Self {
            scene, t: 0.0, age: 0.0, ignored: 0.0, ball: Ball::default(), whole: false, grown: 0.0, hers: false, held: Held::Both, slip: (0.0, 0.0), rally: 0, balls: 0, air: 0.0,
            shed: 0.0, path: VecDeque::new(), plan: None, did: false, bent: false, side: 1.0, keen: false, lobs: 0,
        }
    }

    fn go(&mut self, scene: Scene) {
        (self.scene, self.t, self.did, self.bent) = (scene, 0.0, false, false);
    }

    fn flies(&self) -> bool {
        self.whole && !self.hers && self.scene != Scene::His
    }

    fn glow(&self) -> f32 {
        ((self.rally as f32 - 2.0) / 6.0).clamp(0.0, 1.0)
    }
}

pub struct Play {
    game: Option<Game>,
    chase: chase::Chase,
    pub parcel: Option<parcel::Parcel>,
    pub over: bool,
    body: Cell<Body>,
    pub sheet: Cell<Option<(Spot, Spot)>>,
    bits: Vec<Fleck>,
    look: sense::Look,
    /// His button went down since the last frame.
    clicked: bool,
    /// Where his pointer was: seconds and place.
    trail: VecDeque<(f32, Spot)>,
    clock: f32,
    spare: f32,
    /// How far between two steps this frame is.
    part: f32,
    seed: u32,
    snow_on_face: f32,
    stars: f32,
    /// `x5`, where it goes up from, and since when.
    count: Option<(u32, Spot, f32)>,
    next_own: f32,
    /// Seconds in which he wants quiet.
    pub hushed: f32,
    way: Option<Arc<Move>>,
    walls: Walls,
    walls_at: f32,
}

impl Play {
    pub fn new(seed: u32) -> Self {
        Self {
            game: None, chase: chase::Chase::default(), parcel: None, over: false, body: Cell::new(UNSEEN), sheet: Cell::new(None), bits: Vec::new(), look: sense::Look::default(), clicked: false,
            trail: VecDeque::new(), clock: 0.0, spare: 0.0, part: 1.0, seed: seed | 1, snow_on_face: 0.0, stars: 0.0, count: None, next_own: OWN_EVERY.0, hushed: 0.0, way: None,
            walls: Walls::default(), walls_at: -10.0,
        }
    }

    fn rand(&mut self) -> f32 {
        self.seed = self.seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        (self.seed >> 8) as f32 / (1u32 << 24) as f32
    }

    /// She is at a game with him.
    pub fn is_on(&self) -> bool {
        self.game.is_some() || self.chase.is_on() || self.over
    }

    /// Something of it moves on the screen.
    pub fn moves(&self) -> bool {
        self.is_on() || !self.bits.is_empty() || self.count.is_some() || self.parcel.as_ref().is_some_and(parcel::Parcel::moves)
    }

    pub fn is_fast(&self) -> bool {
        self.game.as_ref().is_some_and(|g| g.flies() && !g.ball.rests || g.scene == Scene::His)
    }

    pub fn sees(&mut self, look: sense::Look) {
        self.clicked = look.pressed && !self.look.pressed;
        self.look = look;
    }

    pub fn has_him(&self) -> bool {
        self.game.as_ref().is_some_and(|g| g.scene == Scene::His)
    }

    fn pointer(&self) -> Spot {
        (self.look.cursor.0 as f32, self.look.cursor.1 as f32)
    }

    /// What of hers is under his pointer: the ball, on its own way too, or the sheet in her arms.
    pub fn takes(&self, x: i32, y: i32, scale: f32) -> bool {
        let at = (x as f32, y as f32);
        let on_sheet = self.sheet.get().is_some_and(|(a, b)| at.0 >= a.0 && at.0 <= b.0 && at.1 >= a.1 && at.1 <= b.1);
        on_sheet || self.has_him() || self.can_take(at, scale)
    }

    fn can_take(&self, at: Spot, scale: f32) -> bool {
        self.game.as_ref().is_some_and(|g| {
            let far = (g.ball.at.0 - at.0).hypot(g.ball.at.1 - at.1);
            let near = if g.scene == Scene::Return && !g.ball.rests { CATCH } else { GRAB };
            g.whole && far < near * scale && (g.flies() || g.scene == Scene::Offer)
        })
    }

    /// How fast his hand goes, over the last moments.
    fn hand_speed(&self) -> Spot {
        let from = self.clock - 0.075;
        let near: Vec<_> = self.trail.iter().filter(|p| p.0 >= from).collect();
        let n = near.len() as f32;
        if n < 2.0 {
            return (0.0, 0.0);
        }
        let middle = near.iter().fold((0.0, 0.0, 0.0), |m, p| (m.0 + p.0 / n, m.1 + p.1.0 / n, m.2 + p.1.1 / n));
        let (mut t2, mut tx, mut ty) = (0.0, 0.0, 0.0);
        for (t, at) in near {
            let t = t - middle.0;
            (t2, tx, ty) = (t2 + t * t, tx + t * (at.0 - middle.1), ty + t * (at.1 - middle.2));
        }
        if t2 <= 0.0 { (0.0, 0.0) } else { (tx / t2, ty / t2) }
    }

    fn fleck(&mut self, kind: Bit, at: Spot, v: Spot, life: f32, r: f32) {
        if self.bits.len() < MOST_BITS {
            let seed = self.seed;
            self.rand();
            self.bits.push(Fleck { kind, at, v, age: 0.0, life, r, seed });
        }
    }

    /// Snow that flies from here, `out` first and along with `v`.
    fn burst(&mut self, at: Spot, out: Spot, v: Spot, power: f32, scale: f32) {
        let r = |s: &mut Self, a: f32, b: f32| a + (b - a) * s.rand();
        let count = 5.0 + 26.0 * power;
        for i in 0..count as u32 {
            let turn = r(self, -1.35, 1.35);
            let (s, c) = turn.sin_cos();
            let fast = r(self, 60.0, 180.0 + 420.0 * power) * scale;
            let way = ((out.0 * c - out.1 * s) * fast + v.0 * 0.22, (out.1 * c + out.0 * s) * fast + v.1 * 0.12);
            let at = (at.0 + r(self, -6.0, 6.0) * scale, at.1 + r(self, -6.0, 6.0) * scale);
            match i % 5 {
                0 | 1 => { let (life, size) = (r(self, 0.35, 0.85), r(self, 0.012, 0.020 + 0.026 * power)); self.fleck(Bit::Crumb, at, way, life, size) }
                4 if power > 0.3 => { let life = r(self, 0.5, 1.1); self.fleck(Bit::Flake, at, (way.0 * 0.7, way.1 * 0.7), life, 0.016) }
                _ => { let (life, size) = (r(self, 0.25, 0.6), r(self, 0.008, 0.018)); self.fleck(Bit::Powder, at, (way.0 * 1.25, way.1 * 1.25), life, size) }
            }
        }
        for _ in 0..(1.0 + 5.0 * power) as u32 {
            let way = (out.0 * 60.0 * scale + r(self, -70.0, 70.0) * scale, out.1 * 60.0 * scale + r(self, -40.0, 40.0) * scale);
            let size = r(self, 0.05, 0.07 + 0.10 * power);
            self.fleck(Bit::Mist, at, way, 0.55, size);
        }
    }

    fn step_bits(&mut self, scale: f32) {
        let floor = self.walls.floor;
        for b in &mut self.bits {
            b.age += STEP;
            let (g, drag) = match b.kind { Bit::Crumb => (1300.0, 0.6), Bit::Powder => (700.0, 2.6), Bit::Flake => (120.0, 2.4), Bit::Mist => (-20.0, 3.0) };
            b.v.1 += g * scale * STEP;
            let slow = 1.0 - drag * STEP;
            b.v = (b.v.0 * slow, b.v.1 * slow);
            b.at = (b.at.0 + b.v.0 * STEP, b.at.1 + b.v.1 * STEP);
            if floor > 0.0 && b.at.1 > floor - 1.0 && b.kind != Bit::Mist {
                (b.at.1, b.v) = (floor - 1.0, (b.v.0 * 0.9, 0.0));
            }
        }
        self.bits.retain(|b| b.age < b.life);
    }
}

impl PetAppState {
    // ------------------------------------------------------------------------------ places

    /// Where she stands on the desktop, in pixels.
    fn stand(&self) -> Spot {
        let v = &self.view;
        (v.canvas.x as f32 + v.stand.0, v.canvas.y as f32 + v.stand.1)
    }

    fn to_world(&self, at: Spot) -> Vec3 {
        let (v, stand) = (&self.view, self.stand());
        Vec3::new((at.0 - stand.0) / v.k, v.lens.floor + (stand.1 - at.1) / v.k, 0.0)
    }

    /// Where a place of her world is seen on the desktop.
    fn to_screen(&self, at: Vec3) -> Spot {
        let (v, stand) = (&self.view, self.stand());
        let near = v.lens.eye_z / (v.lens.eye_z - at.z).max(0.5);
        let (x, y) = (at.x * near, v.lens.eye_y + (at.y - v.lens.eye_y) * near);
        (stand.0 + x * v.k, stand.1 - (y - v.lens.floor) * v.k)
    }

    fn in_hand(&self, held: Held) -> Vec3 {
        let palms = self.play.body.get().palms;
        match held {
            Held::Both => (palms[0] + palms[1]) * 0.5,
            Held::One(side) => palms[side],
        }
    }

    /// The middle of her head over the floor, in points.
    fn head_height(&self) -> f32 {
        let body = self.play.body.get();
        if !body.seen || !self.pet.is_ready() {
            return HEAD;
        }
        let at = self.to_screen(body.head.0 + body.head.1 * Vec3::Y * 0.09 * body.head.2);
        ((self.pet.work_area().bottom() as f32 - at.1) / self.scale as f32).clamp(120.0, 230.0)
    }

    /// A place of her world in the metres and on the axes of her chest that `move` speaks in.
    fn from_chest(&self, at: Vec3) -> Vec3 {
        let (place, turn, fit) = self.play.body.get().chest;
        turn.inverse() * (at - place) / (fit * self.blender.free.size()).max(1e-3)
    }

    fn her_middle(&self) -> f32 {
        self.pet.anchor().0
    }

    /// Whatever can be asked of her feet is only asked in the small mode.
    fn is_small(&self) -> bool {
        !self.is_big() && !self.is_switching()
    }

    // ------------------------------------------------------------------------------ her acting

    fn act_play(&mut self, way: Arc<Move>) {
        self.play.way = Some(way.clone());
        self.blender.play_on(way);
    }

    /// The movement this module gave her last still goes on.
    fn acts(&self) -> bool {
        self.play.way.as_ref().is_some_and(|w| self.blender.free.plays(w))
    }

    fn feel(&mut self, kind: EmotionKind) {
        self.conv.handle(Incoming::Emotion { kind, intensity: 0.9 });
    }

    // ------------------------------------------------------------------------------ the game

    /// He asked for it, or she did.
    pub fn play_ball(&mut self) -> Result<(), &'static str> {
        if !self.is_small() {
            return Err("no modo grande");
        }
        // Asked for, it wins over the quiet he wanted before.
        self.play.hushed = 0.0;
        if self.must_stop(f64::INFINITY) || self.play.has_him() {
            return Err("agora não");
        }
        if self.play.game.is_some() {
            return Ok(());
        }
        self.end_show("outro pedido");
        self.end_chase();
        self.pet.notify_user_activity();
        self.play.game = Some(Game::new(Scene::Down));
        Ok(())
    }

    /// He went back to something else: the ball falls apart where it is, and she lets it go.
    pub fn end_play(&mut self) {
        self.end_chase();
        if let Some(g) = self.play.game.take() {
            if g.whole {
                self.play.burst(g.ball.at, (0.0, -1.0), (0.0, 0.0), 0.3, self.scale as f32);
            }
            if self.acts() {
                self.blender.free.end();
            }
        }
    }

    fn tell(&self, what: &str, result: &str, count: u32) {
        companion::send(protocol::played_line(what, result, count, None));
    }

    /// He is busy, or she is not there.
    fn must_stop(&self, now: f64) -> bool {
        let busy = matches!(self.told.0, "call" | "full" | "game" | "away");
        busy || self.manners.hide || self.elsewhere || self.stream.away || self.going.is_some() || !self.is_small() || self.drag_active || self.pet.snapshot().dragging
            || self.pet.is_paused() || self.play.hushed > 0.0 || now - self.typed_at < 0.2
    }

    /// He clicked on something that is not hers, and not because he reached for the ball.
    fn works_again(&self) -> bool {
        let (at, scale) = (self.play.pointer(), self.scale as f32);
        if !self.play.clicked || self.play.has_him() || self.play.over {
            return false;
        }
        let body = self.pet.body_at(self.pet.floor().0);
        let on_her = at.0 >= body.x as f32 && at.0 <= body.right() as f32 && at.1 >= body.y as f32 && at.1 <= body.bottom() as f32;
        let for_it = self.play.game.as_ref().is_some_and(|g| g.whole && (g.ball.at.0 - at.0).hypot(g.ball.at.1 - at.1) < 240.0 * scale);
        !on_her && !for_it
    }

    pub fn step_play(&mut self, dt: f32, now: f64) {
        self.play.clock = (self.play.clock + dt) % 36_000.0;
        self.play.hushed = (self.play.hushed - dt).max(0.0);
        let (clock, pointer) = (self.play.clock, self.play.pointer());
        self.play.trail.retain(|p| p.0 <= clock && clock - p.0 < 0.3);
        self.play.trail.push_back((clock, pointer));

        if self.play.is_on() && (self.must_stop(now) || self.works_again()) {
            self.end_play();
        }
        if !self.play.moves() {
            self.ask_to_play(dt, now);
        }
        self.mind_pointer(dt, now);
        self.step_parcel(dt);
        if let Some((n, at, t)) = self.play.count {
            self.play.count = (t < 0.95).then_some((n, at, t + dt));
        }
        self.play.stars = (self.play.stars - dt).max(0.0);
        if self.play.game.is_none() && self.play.bits.is_empty() {
            self.play.spare = 0.0;
            return;
        }

        if clock - self.play.walls_at > 0.25 || clock < self.play.walls_at {
            self.play.walls_at = clock;
            // Looked for again only while the ball can meet them.
            if !rune::is_headless() && self.play.game.as_ref().is_some_and(Game::flies) {
                self.cached_candidates = win32::find_sit_candidates(self.my_pid, self.screen.work, self.screen.scale);
            }
            self.play.walls = Walls::new(self.screen.bounds, self.screen.work, &self.cached_candidates);
        }
        let mut game = self.play.game.take();
        self.play.spare += dt.min(0.1);
        while self.play.spare >= STEP {
            self.play.spare -= STEP;
            self.play.step_bits(self.scale as f32);
            if let Some(g) = &mut game {
                self.step_ball(g);
            }
        }
        self.play.part = self.play.spare / STEP;
        if let Some(mut g) = game
            && self.run_game(&mut g, dt)
        {
            self.play.game = Some(g);
        }
    }

    /// He is idle and near, and nothing goes on: once in a long while she would like to play.
    fn ask_to_play(&mut self, dt: f32, now: f64) {
        self.play.next_own -= dt;
        if self.play.next_own > 0.0 {
            return;
        }
        let near = (self.play.pointer().0 - self.her_middle()).abs() < 620.0 * self.scale as f32;
        let here = self.idle_and_hour.is_some_and(|(idle, hour)| idle < 12 && (8..23).contains(&hour));
        let free = self.told.0.is_empty() && !self.manners.calm && now - self.typed_at > OWN_QUIET_SEC && !self.conv.is_active() && !self.card_shown && self.play.parcel.is_none();
        if near && here && free && self.pet.is_ready() && self.blender.at_ease() && !self.must_stop(now) {
            let dice = self.play.rand();
            self.play.next_own = OWN_EVERY.0 + (OWN_EVERY.1 - OWN_EVERY.0) * dice;
            let _ = self.play_ball();
        } else {
            self.play.next_own = 5.0;
        }
    }

    fn step_ball(&mut self, g: &mut Game) {
        let scale = self.scale as f32;
        g.air += STEP;
        if g.hers || !g.whole {
            g.path.clear();
        } else {
            g.path.push_front(g.ball.at);
            g.path.truncate(STREAK);
        }
        if g.scene == Scene::His {
            // It hangs a little behind his hand: it has weight.
            let (to, ease) = (self.play.pointer(), 1.0 - (-STEP * 62.0).exp());
            let at = (g.ball.at.0 + (to.0 - g.ball.at.0) * ease, g.ball.at.1 + (to.1 - g.ball.at.1) * ease);
            g.ball.settle();
            g.ball.turn += (at.0 - g.ball.at.0) / (RADIUS * scale) * 0.35;
            (g.ball.was, g.ball.v) = (g.ball.at, ((at.0 - g.ball.at.0) / STEP, (at.1 - g.ball.at.1) / STEP));
            g.ball.at = at;
            return self.shed_snow(g, 0.35);
        }
        if g.hers {
            g.slip = (g.slip.0 * (1.0 - 20.0 * STEP), g.slip.1 * (1.0 - 20.0 * STEP));
            let at = self.to_screen(self.in_hand(g.held));
            let turn = (g.ball.turn, g.ball.spin * (1.0 - 9.0 * STEP));
            g.ball.settle();
            g.ball.hold((at.0 + g.slip.0, at.1 + g.slip.1));
            (g.ball.turn, g.ball.spin) = (turn.0 + turn.1 * STEP, turn.1);
            return;
        }
        if !g.flies() {
            return;
        }
        match g.ball.step(&self.play.walls, scale) {
            Some(Hit::Bounce { out, hard }) => self.play.burst(g.ball.at, out, (0.0, 0.0), hard * 0.45, scale),
            Some(Hit::Broke { out }) => return self.break_ball(g, out, 1.0),
            None => {}
        }
        self.shed_snow(g, 1.0);
        if g.scene != Scene::Flight {
            return;
        }
        // On her face, meant or not.
        let body = self.play.body.get();
        let catches = g.plan.is_some_and(|p| p.how == How::Catch);
        if body.seen && !catches && g.ball.speed() > 230.0 * scale {
            let face = self.to_screen(body.head.0 + body.head.1 * Vec3::new(0.0, 0.08, 0.1) * body.head.2);
            if (face.0 - g.ball.at.0).hypot(face.1 - g.ball.at.1) < (RADIUS + 15.0) * scale {
                let v = g.ball.v;
                let speed = g.ball.speed().max(1.0);
                self.break_ball(g, (-v.0 / speed, -v.1 / speed), 0.75);
                self.play.snow_on_face = 1.0;
                g.side = if v.0 < 0.0 { -1.0 } else { 1.0 };
                return g.go(Scene::Struck);
            }
        }
        if let Some(plan) = g.plan.filter(|p| p.how == How::Catch && g.air >= p.t) {
            let hands = self.to_screen(self.in_hand(Held::Both));
            if body.seen && (hands.0 - g.ball.at.0).hypot(hands.1 - g.ball.at.1) > 62.0 * scale {
                // She did not get there.
                g.plan = Some(Plan { how: How::Miss, ..plan });
                return;
            }
            let (at, speed) = (g.ball.at, g.ball.speed());
            g.slip = if body.seen { (at.0 - hands.0, at.1 - hands.1) } else { (0.0, 0.0) };
            (g.held, g.hers) = (Held::Both, true);
            g.ball.press((g.ball.v.0 / speed.max(1.0), g.ball.v.1 / speed.max(1.0)), 0.35 + speed / (2200.0 * scale));
            g.ball.spin *= 0.3;
            self.play.burst(at, (0.0, -1.0), g.ball.v, (speed / (5200.0 * scale)).min(0.4), scale);
            g.go(Scene::Caught);
        }
    }

    /// The snow it loses on its way.
    fn shed_snow(&mut self, g: &mut Game, much: f32) {
        let (scale, speed) = (self.scale as f32, g.ball.speed());
        if speed < 420.0 * scale {
            return;
        }
        g.shed += speed * STEP * much / scale;
        if g.shed < 0.0 {
            return;
        }
        // Never evenly.
        g.shed = -3.0 - 9.0 * self.play.rand();
        let (a, b, c) = (self.play.rand() - 0.5, self.play.rand() - 0.5, self.play.rand());
        let at = (g.ball.at.0 + a * RADIUS * 1.3 * scale, g.ball.at.1 + b * RADIUS * 1.3 * scale);
        let v = (g.ball.v.0 * 0.16 + b * 60.0 * scale, g.ball.v.1 * 0.16 + a * 60.0 * scale);
        let kind = if c < 0.10 { Bit::Mist } else if c < 0.17 + 0.4 * g.glow() { Bit::Flake } else if c < 0.72 { Bit::Powder } else { Bit::Crumb };
        let (life, r) = match kind { Bit::Mist => (0.45, 0.085), Bit::Flake => (0.75, 0.014), Bit::Powder => (0.24 + 0.3 * (a + 0.5), 0.011 + 0.006 * c), Bit::Crumb => (0.30 + 0.3 * (b + 0.5), 0.008 + 0.012 * (a + 0.5)) };
        self.play.fleck(kind, at, v, life, r);
    }

    fn break_ball(&mut self, g: &mut Game, out: Spot, power: f32) {
        self.play.burst(g.ball.at, out, g.ball.v, power, self.scale as f32);
        (g.whole, g.hers, g.grown) = (false, false, 0.0);
    }

    // ------------------------------------------------------------------------------ his hand

    /// His button went down here. True when it was on the ball.
    pub fn take_ball(&mut self, x: f32, y: f32) -> bool {
        let scale = self.scale as f32;
        if !self.play.can_take((x, y), scale) {
            return false;
        }
        let Some(mut g) = self.play.game.take() else { return false };
        g.ignored = 0.0;
        g.lobs = 0;
        if g.scene == Scene::Return && !g.ball.rests {
            // Out of the air: the rally goes on.
            g.rally += 1;
            self.play.count = Some((g.rally, g.ball.at, 0.0));
            let speed = g.ball.speed().max(1.0);
            g.ball.press((g.ball.v.0 / speed, g.ball.v.1 / speed), 0.5);
            self.play.burst(g.ball.at, (0.0, -1.0), g.ball.v, 0.12, scale);
        } else if g.scene != Scene::Offer {
            g.rally = 0;
        }
        (g.plan, g.hers, g.ball.rests) = (None, false, false);
        g.go(Scene::His);
        self.play.game = Some(g);
        true
    }

    /// He let go: it leaves with the speed of his hand.
    pub fn throw_ball(&mut self) -> bool {
        if !self.play.has_him() {
            return false;
        }
        let Some(mut g) = self.play.game.take() else { return false };
        let (scale, v) = (self.scale as f32, self.play.hand_speed());
        let speed = v.0.hypot(v.1);
        let share = (FASTEST * scale / speed.max(1.0)).min(1.0);
        g.ball.v = (v.0 * share, v.1 * share);
        g.ball.spin = (g.ball.v.0 / (RADIUS * scale) * 0.35).clamp(-24.0, 24.0);
        (g.air, g.ball.rests) = (0.0, false);
        g.go(Scene::Flight);
        g.plan = self.plan(&g);
        self.play.game = Some(g);
        true
    }

    /// Where on its way she can meet it, and whether she will.
    fn plan(&mut self, g: &Game) -> Option<Plan> {
        let scale = self.scale as f32;
        let head = self.head_height();
        let dice = (self.play.rand(), self.play.rand());
        // Now and then she would rather leap for it than run to where it comes down.
        let mut keen = self.play.rand();
        let how = match std::env::var("RIKA_PLAY").as_deref() {
            Ok("catch") => How::Catch,
            Ok("leap") => {
                keen = 1.0;
                How::Catch
            }
            Ok("miss") => How::Miss,
            Ok("hit") => How::Face,
            _ if dice.0 < 0.12 => How::Face,
            // The longer it goes on, the harder it gets.
            _ if dice.0 < 0.20 + 0.012 * g.rally.min(12) as f32 => How::Miss,
            _ => How::Catch,
        };
        let way = ball::way(g.ball, &self.play.walls, scale, 3.0);
        let (floor, middle) = (self.play.walls.floor, self.her_middle());
        let meet = |how: How| {
            let mut best: Option<(f32, Plan)> = None;
            for (t, at, v) in way.iter().filter(|p| p.0 > REACT_SEC + 0.1) {
                let (high, dx) = ((floor - at.1) / scale, (at.0 - middle) / scale);
                let leap = if how == How::Face { 0.0 } else { (high - head - ARMS_UP).max(0.0) };
                let ahead = if how == How::Face { dx.abs() } else { (dx.abs() - 24.0).max(0.0) };
                let ready = REACT_SEC + dash_sec(ahead) + if leap > 0.0 { rise_sec(leap) + BEND_SEC } else { 0.0 };
                if high < 34.0 || leap > MOST_LEAP || ready > *t {
                    continue;
                }
                let cost = if how == How::Face {
                    if (high - head).abs() > 9.0 || v.0.hypot(v.1) < 280.0 * scale {
                        continue;
                    }
                    ahead * 0.004 + t * 0.6
                } else {
                    (high - leap - 0.74 * head).abs() * (0.011 - 0.007 * keen) + ahead * 0.0045 + leap * (0.012 - 0.010 * keen) + t * 0.9
                };
                if best.as_ref().is_none_or(|b| cost < b.0) {
                    // When she misses she is a step off.
                    let off = if how == How::Miss { if dx < 0.0 { 46.0 } else { -46.0 } } else { 0.0 };
                    let stand = if ahead > 0.0 || off != 0.0 { at.0 - if how == How::Face { 0.0 } else { dx.signum() * 14.0 * scale } + off * scale } else { middle };
                    best = Some((cost, Plan { how, t: *t, at: *at, stand, leap: leap * scale, went: false, leapt: false, reached: false }));
                }
            }
            best.map(|b| b.1)
        };
        meet(how).or_else(|| meet(How::Catch))
    }

    // ------------------------------------------------------------------------------ her turn

    /// One frame of the game. False when it is over.
    fn run_game(&mut self, g: &mut Game, dt: f32) -> bool {
        g.t += dt;
        g.age += dt;
        g.ignored = if matches!(g.scene, Scene::His | Scene::Flight | Scene::Struck | Scene::Caught | Scene::Throw | Scene::Return) { g.ignored } else { g.ignored + dt };
        let scale = self.scale as f32;
        // Lost with the window: a button that is up holds nothing.
        if g.scene == Scene::His && g.t > 0.1 && !self.play.look.pressed {
            g.ball.v = (0.0, 0.0);
            g.go(Scene::Flight);
            g.air = 0.0;
        }
        if g.ignored > IGNORED_SEC && !matches!(g.scene, Scene::Bye | Scene::Down) {
            g.go(Scene::Bye);
        }
        let ball = self.to_world(g.ball.at);
        let watched = if matches!(g.scene, Scene::Offer | Scene::Caught | Scene::Throw | Scene::Make) { self.to_world(self.play.pointer()) } else { ball };
        self.blender.free.aim_at(Some(watched), dt);
        match g.scene {
            Scene::Down => {
                if self.pet.is_seated() {
                    self.pet.come_down();
                } else if self.pet.is_ready() {
                    self.pet.stand_still();
                    g.go(Scene::Make);
                } else if g.t > 9.0 {
                    return false;
                }
            }
            Scene::Make => {
                if !g.did {
                    g.did = true;
                    g.balls += 1;
                    (g.held, g.hers, g.slip) = (Held::Both, true, (0.0, 0.0));
                    self.act_play(moves::make());
                    self.feel(EmotionKind::Excited);
                }
                g.grown = ((g.t - 0.45) / 1.05).clamp(0.0, 1.0);
                g.whole = g.grown > 0.0;
                if g.t > 0.2 && g.t < 1.45 && self.play.rand() < dt * 70.0 {
                    // Snow comes to her hands from all around.
                    let turn = self.play.rand() * std::f32::consts::TAU;
                    let far = (46.0 + 40.0 * self.play.rand()) * scale;
                    let at = (g.ball.at.0 + turn.cos() * far, g.ball.at.1 + turn.sin() * far * 0.8);
                    let life = 0.42;
                    let kind = if self.play.rand() < 0.5 { Bit::Flake } else { Bit::Powder };
                    self.play.fleck(kind, at, (-turn.cos() * far / life * 1.6, -turn.sin() * far * 0.8 / life * 1.6 - 60.0 * scale), life, 0.013);
                }
                if g.t >= MADE_SEC {
                    g.go(if g.keen { Scene::Throw } else { Scene::Offer });
                }
            }
            Scene::Offer => {
                let side = usize::from(self.play.pointer().0 < self.her_middle());
                if !g.did || (!self.acts() && g.t > 0.5) {
                    if !g.did {
                        self.hand_over(g, Held::One(side));
                    }
                    g.did = true;
                    let Held::One(side) = g.held else { return true };
                    self.act_play(moves::offer(side));
                }
                // He does not come for it: she sends it to him.
                if g.t > 6.5 && g.lobs < 2 && self.pet.is_ready() {
                    g.lobs += 1;
                    g.go(Scene::Throw);
                }
            }
            Scene::His => {
                if !g.did || !self.acts() {
                    g.did = true;
                    self.act_play(moves::ready(0.3));
                }
                let away = self.play.pointer().0 - self.her_middle();
                // Not under his hand, nor so far that no throw reaches her.
                if g.t > 0.5 && away.abs() < 90.0 * scale && self.pet.is_ready() {
                    let to = self.her_middle() - away.signum() * 170.0 * scale;
                    let room = self.pet.work_area();
                    let inside = (room.x as f32 + 120.0 * scale..room.right() as f32 - 120.0 * scale).contains(&to);
                    self.pet.dash(if inside { to } else { self.her_middle() + away.signum() * 260.0 * scale });
                }
            }
            Scene::Flight => self.meet_ball(g),
            Scene::Struck => {
                if !g.did {
                    g.did = true;
                    self.act_play(moves::struck(g.side));
                    self.tell("snowball", "hit", g.rally);
                    g.rally = 0;
                }
                if (0.72..1.5).contains(&g.t) {
                    self.play.snow_on_face = (self.play.snow_on_face - dt / 0.85).max(0.0);
                    if self.play.rand() < dt * 46.0 {
                        let head = self.play.body.get().head;
                        let from = self.to_screen(head.0 + head.1 * Vec3::Y * 0.1 * head.2);
                        let side = (g.t * 26.0).sin().signum();
                        let v = (side * (170.0 + 220.0 * self.play.rand()) * scale, (-190.0 + 150.0 * self.play.rand()) * scale);
                        let kind = if self.play.rand() < 0.6 { Bit::Crumb } else { Bit::Powder };
                        self.play.fleck(kind, (from.0 + side * 12.0 * scale, from.1), v, 0.6, 0.017);
                    }
                } else if g.t > 1.5 {
                    self.play.snow_on_face = 0.0;
                }
                if g.t > 2.7 && self.pet.is_ready() {
                    // Hers now.
                    g.keen = true;
                    let teases = self.play.rand() < 0.6;
                    self.feel(if teases { EmotionKind::Teasing } else { EmotionKind::Happy });
                    g.go(if g.age > LONGEST_SEC || g.balls >= MOST_BALLS { Scene::Bye } else { Scene::Make });
                }
            }
            Scene::Caught => {
                if !g.did {
                    g.did = true;
                    g.rally += 1;
                    self.play.count = Some((g.rally, g.ball.at, 0.0));
                    self.rejoice(g.rally);
                }
                // The better it goes, the faster it goes.
                let wait = match g.rally { 5 | 10 | 15 => 1.5, n => 0.95 - 0.05 * n.min(9) as f32 };
                if g.t > wait && self.pet.is_ready() {
                    g.go(if g.age > LONGEST_SEC { Scene::Bye } else { Scene::Throw });
                } else if g.t > 0.42 && !g.bent && self.pet.is_ready() && !matches!(g.rally, 5 | 10 | 15 | 20) {
                    g.bent = true;
                    self.act_play(moves::proud(g.rally));
                }
            }
            Scene::Throw => {
                if !g.did {
                    g.did = true;
                    g.keen = false;
                    // The far hand: it goes over her head to the other side.
                    let side = usize::from(self.play.pointer().0 >= self.her_middle());
                    self.hand_over(g, Held::One(side));
                    self.pet.stand_still();
                    self.act_play(moves::throw(side));
                }
                if g.t >= RELEASE_SEC {
                    self.launch(g);
                }
            }
            Scene::Return => {
                if g.t > THROW_SEC - RELEASE_SEC && !self.acts() {
                    self.act_play(moves::hope());
                }
                let lost = !g.whole || g.ball.rests || g.t > 3.2 || (g.air > 0.5 && g.ball.at.1 + (RADIUS + 3.0) * scale > self.play.walls.floor);
                if lost {
                    if g.rally > 0 {
                        self.tell("snowball", "missed", g.rally);
                    }
                    self.feel(if g.rally > 4 { EmotionKind::Surprised } else { EmotionKind::Teasing });
                    g.rally = 0;
                    g.go(Scene::Loose);
                }
            }
            Scene::Loose => {
                if !g.did || !self.acts() {
                    g.did = true;
                    self.act_play(moves::ready(0.35));
                }
                let high = (self.play.walls.floor - g.ball.at.1) / scale;
                if !g.whole && g.t > 0.9 && self.pet.is_ready() {
                    g.go(if g.balls >= MOST_BALLS || g.age > LONGEST_SEC { Scene::Bye } else { Scene::Make });
                } else if g.whole && g.t > 1.4 && self.pet.is_ready() && (g.ball.rests || high < 60.0) {
                    if high < 70.0 {
                        g.go(Scene::Fetch);
                    } else if g.t > 5.0 {
                        // On top of a window, out of her reach.
                        self.break_ball(g, (0.0, -1.0), 0.3);
                        g.t = 0.0;
                    }
                }
            }
            Scene::Fetch => {
                let (dx, side) = (g.ball.at.0 - self.her_middle(), usize::from(g.ball.at.0 < self.her_middle()));
                if g.did {
                    if g.t > PICK_SEC + 0.3 && matches!(g.held, Held::One(_)) {
                        self.hand_over(g, Held::Both);
                    }
                    if g.t > PICK_SEC + 0.55 && self.pet.is_ready() {
                        g.go(if self.play.rand() < 0.7 { Scene::Throw } else { Scene::Offer });
                    }
                } else if self.pet.is_sporting() {
                    self.pet.dash(g.ball.at.0 - dx.signum() * 27.0 * scale);
                    g.t = 0.0;
                } else if dx.abs() > 60.0 * scale {
                    self.pet.dash(g.ball.at.0 - dx.signum() * 27.0 * scale);
                    if g.t > 1.0 {
                        g.go(Scene::Bye);
                    }
                } else if !g.bent {
                    (g.bent, g.held, g.t) = (true, Held::One(side), 0.0);
                    self.act_play(moves::pick_up(side));
                } else if g.t > PICK_SEC {
                    let at = self.to_screen(self.in_hand(g.held));
                    g.slip = (g.ball.at.0 - at.0, g.ball.at.1 - at.1);
                    (g.did, g.hers) = (true, true);
                }
            }
            Scene::Bye => {
                if !g.did {
                    g.did = true;
                    self.blender.free.end();
                    let kind = ["wave", "bow", "shrug", "side_stretch"][(self.play.rand() * 4.0) as usize % 4];
                    if let Some(kind) = GestureKind::from_name(kind) {
                        self.conv.handle(Incoming::Gesture(kind));
                    }
                }
                g.grown -= dt / 0.5;
                if self.play.rand() < dt * 40.0 && g.whole {
                    let (a, b) = (self.play.rand() - 0.5, self.play.rand() - 0.5);
                    self.play.fleck(Bit::Powder, (g.ball.at.0 + a * 16.0 * scale, g.ball.at.1 + b * 10.0 * scale), (a * 30.0 * scale, 0.0), 0.5, 0.012);
                }
                if g.grown <= 0.0 {
                    return false;
                }
            }
        }
        true
    }

    /// From one hand to the other, or from both to one, without a jump.
    fn hand_over(&mut self, g: &mut Game, to: Held) {
        let (a, b) = (self.to_screen(self.in_hand(g.held)), self.to_screen(self.in_hand(to)));
        g.slip = (g.slip.0 + a.0 - b.0, g.slip.1 + a.1 - b.1);
        g.held = to;
    }

    /// Out of her hand, on the arc that ends at his pointer.
    fn launch(&mut self, g: &mut Game) {
        let (scale, bounds) = (self.scale as f32, self.screen.bounds);
        let inside = |v: f32, from: i32, to: i32| v.clamp(from as f32 + 20.0 * scale, to as f32 - 20.0 * scale);
        let to = self.play.pointer();
        let to = (inside(to.0, bounds.x, bounds.right()), inside(to.1, bounds.y, self.screen.work.bottom()));
        let far = (to.0 - g.ball.at.0).hypot(to.1 - g.ball.at.1) / scale;
        // Slow enough for him to see it come.
        let seconds = (0.62 + far / 2300.0 - 0.012 * g.rally.min(10) as f32).clamp(0.5, 1.35);
        g.ball.v = ball::aimed(g.ball.at, to, seconds, scale);
        g.ball.spin = (g.ball.v.0 / (RADIUS * scale) * 0.4).clamp(-16.0, 16.0);
        g.ball.press((0.0, 1.0), 0.0);
        g.ball.squash = -0.12;
        g.hers = false;
        (g.air, g.ball.rests, g.slip) = (0.0, false, (0.0, 0.0));
        let speed = g.ball.speed().max(1.0);
        self.play.burst(g.ball.at, (-g.ball.v.0 / speed, -g.ball.v.1 / speed), (0.0, 0.0), 0.12, scale);
        g.go(Scene::Return);
    }

    /// She has it: more of it each time.
    fn rejoice(&mut self, rally: u32) {
        let scale = self.scale as f32;
        self.feel(match rally { 1 | 2 => EmotionKind::Happy, 3 | 4 => EmotionKind::Smug, 5..=9 => EmotionKind::Excited, _ => EmotionKind::Teasing });
        if matches!(rally, 5 | 10 | 15 | 20) {
            self.act_play(moves::on_high());
            self.pet.leap(26.0 * scale, 0.0);
            let at = self.to_screen(self.in_hand(Held::Both));
            for _ in 0..16 {
                let (turn, fast) = (self.play.rand() * std::f32::consts::TAU, 120.0 + 200.0 * self.play.rand());
                self.play.fleck(Bit::Flake, (at.0, at.1 - 20.0 * scale), (turn.cos() * fast * scale, turn.sin() * fast * scale), 1.1, 0.019);
            }
        }
    }

    /// His throw is in the air: she watches, runs, leaps and puts her hands where it will be.
    fn meet_ball(&mut self, g: &mut Game) {
        let scale = self.scale as f32;
        if !g.did {
            g.did = true;
            self.act_play(moves::ready(0.18));
        }
        let Some(mut p) = g.plan else {
            // Nowhere on its way can she be in time.
            if g.t > 0.9 || !g.whole {
                g.go(Scene::Loose);
            }
            return;
        };
        let left = p.t - g.air;
        if !p.went && g.air > REACT_SEC {
            p.went = true;
            if (p.stand - self.her_middle()).abs() > 9.0 * scale {
                self.pet.dash(p.stand);
            }
        }
        if p.leap > 0.0 && !p.leapt && left <= rise_sec(p.leap / scale) + BEND_SEC {
            p.leapt = true;
            // Up to where it is, and the rest of the way across.
            self.pet.leap(p.leap, (p.stand - self.her_middle()).clamp(-70.0 * scale, 70.0 * scale));
        }
        let late = if p.how == How::Miss { 0.10 } else { 0.0 };
        if p.how != How::Face && !p.reached && left <= REACH_SEC - late {
            p.reached = true;
            // Where the ball will be from where she will be.
            let stand = self.stand();
            let to = self.to_world((p.at.0 - (p.stand - stand.0), p.at.1 + p.leap));
            let r = RADIUS * scale / self.view.k;
            let to = self.from_chest(to + Vec3::Z * 0.24);
            let size = self.blender.free.size() * self.play.body.get().chest.2;
            self.act_play(moves::catch(to, r / size.max(0.1), left.max(0.12) + late, p.how == How::Miss));
        }
        let over = left < -0.45 || (!g.whole && left < 0.1);
        g.plan = Some(p);
        if over {
            // It went by.
            if g.rally > 0 || p.how == How::Miss {
                self.tell("snowball", "missed", g.rally);
            }
            self.feel(if g.rally > 4 { EmotionKind::Sad } else { EmotionKind::Embarrassed });
            g.rally = 0;
            g.go(Scene::Loose);
        }
    }

    // ------------------------------------------------------------------------------ drawing

    /// What of the game goes with her body: seen by the renderer, and by the captures that trace it.
    pub fn draw_with_her(&self, bone: &dyn Fn(&str) -> Option<(Vec3, Quat, f32)>, out: &mut Vec<PropVertex>) {
        if !self.play.is_on() && self.play.parcel.is_none() && self.play.stars <= 0.0 && self.play.snow_on_face <= 0.0 {
            self.play.sheet.set(None);
            return;
        }
        let r = RADIUS * self.scale as f32 / self.view.k;
        if let (Some(left), Some(right), Some(head), Some(chest)) = (bone("leftHand"), bone("rightHand"), bone("head"), bone("upperChest").or_else(|| bone("chest"))) {
            let palm = |(at, turn, fit): (Vec3, Quat, f32), side: f32| at + turn * (Vec3::new(0.075 * side, -0.022, 0.0) * fit - Vec3::Y * r * 0.9);
            self.play.body.set(Body { seen: true, palms: [palm(left, 1.0), palm(right, -1.0)], head, chest });
            if self.play.snow_on_face > 0.0 {
                toys::on_face(head, self.play.snow_on_face, out);
            }
            if self.play.stars > 0.0 {
                toys::dizzy(head, self.play.clock, (self.play.stars * 2.0).min(1.0), out);
            }
        }
        self.draw_sheet(out);
        if let Some(g) = self.play.game.as_ref().filter(|g| g.hers && g.whole) {
            let at = self.in_hand(g.held) + Vec3::new(g.slip.0, -g.slip.1, 0.0) / self.view.k;
            toys::ball(&self.snowball(g, at, true), self.play.clock, out);
        }
    }

    /// What of it flies about the desktop, wherever that is.
    pub fn draw_far(&self, out: &mut Vec<PropVertex>) {
        let (scale, k) = (self.scale as f32, self.view.k);
        if let Some(g) = self.play.game.as_ref().filter(|g| g.whole && !g.hers) {
            let at = g.ball.seen(self.play.part);
            let high = (self.play.walls.floor - at.1) / scale - RADIUS;
            if high < 150.0 {
                let near = 1.0 - high.max(0.0) / 150.0;
                toys::shadow(self.to_world((at.0, self.play.walls.floor - 1.0)), RADIUS * scale / k * (1.9 - 0.8 * near), 0.42 * near * near, out);
            }
            if g.ball.speed() > 420.0 * scale && g.path.len() > 2 {
                let way: Vec<Vec3> = std::iter::once(at).chain(g.path.iter().step_by(3).skip(1).copied()).map(|p| self.to_world(p)).collect();
                toys::streak(&way, RADIUS * scale / k, g.glow(), out);
            }
            toys::ball(&self.snowball(g, self.to_world(at), false), self.play.clock, out);
        }
        for b in &self.play.bits {
            toys::bit(b.kind, self.to_world(b.at), Vec3::new(b.v.0, -b.v.1, 0.0) / k, b.r, b.age / b.life, b.seed, out);
        }
        self.draw_flying_sheet(out);
    }

    fn snowball(&self, g: &Game, at: Vec3, round: bool) -> toys::Snowball {
        let (scale, k) = (self.scale as f32, self.view.k);
        let speed = g.ball.speed();
        // Drawn out by its speed, unless something just pressed it.
        let long = if g.ball.squash.abs() < 0.03 && speed > 500.0 * scale { -((speed / scale - 500.0) / 9000.0).min(0.2) } else { g.ball.squash };
        let way = if long < 0.0 && speed > 1.0 { Vec3::new(g.ball.v.0 / speed, -g.ball.v.1 / speed, 0.0) } else { Vec3::new(g.ball.squash_way.0, -g.ball.squash_way.1, 0.0) };
        let way = if way.length_squared() < 0.5 { Vec3::Y } else { way.normalize() };
        let grown = g.grown.clamp(0.0, 1.0);
        toys::Snowball { at, r: RADIUS * scale / k * grown * (2.0 - grown), turn: -g.ball.turn, squash: long.clamp(-0.3, 0.45), way, glow: g.glow(), pixel: 1.0 / k, round }
    }

    pub fn draws_far(&self) -> bool {
        !self.play.bits.is_empty() || self.play.game.as_ref().is_some_and(|g| g.whole && !g.hers) || self.play.parcel.as_ref().is_some_and(parcel::Parcel::flies)
    }

    /// `x5` and where, in desktop pixels, and how much of it is there.
    pub fn rally_mark(&self) -> Option<(u32, Spot, f32)> {
        let (n, at, t) = self.play.count.filter(|c| c.0 > 1)?;
        let light = (t / 0.12).min(1.0) * ((0.95 - t) / 0.35).clamp(0.0, 1.0);
        Some((n, (at.0, at.1 - (30.0 + 34.0 * (1.0 - (-t * 5.0).exp())) * self.scale as f32), light))
    }

    /// For the captures: where the ball is and what goes on.
    pub fn play_trace(&self) -> serde_json::Value {
        let Some(g) = &self.play.game else { return serde_json::json!({ "scene": self.play.chase.name(), "x": self.her_middle() }) };
        let at = g.ball.seen(self.play.part);
        let body = self.play.body.get();
        let hands = self.to_screen(self.in_hand(Held::Both));
        let head = self.to_screen(body.head.0);
        serde_json::json!({ "scene": format!("{:?}", g.scene), "ball": [at.0, at.1], "v": [g.ball.v.0, g.ball.v.1], "rally": g.rally, "hands": [hands.0, hands.1], "head": [head.0, head.1], "x": self.her_middle(),
            "plan": g.plan.map(|p| format!("{p:?}")) })
    }
}
