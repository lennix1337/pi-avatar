//! He teases her with his pointer: she sees it, stalks it and strikes. When she has it she only looks as if she had: his
//! pointer is never moved, held or covered. Circles make her dizzy, and she tires of it.

use std::collections::VecDeque;

use glam::Vec3;

use super::moves;
use crate::PetAppState;
use crate::ice::toys::Bit;
use crate::pet_state::sport::rise_sec;
use crate::protocol::{EmotionKind, GestureKind, Incoming};

/// To and fro this many times in so many seconds, each this long: nobody works like that.
const TURNS: usize = 4;
const TURNS_SEC: f32 = 1.25;
const SWING: f32 = 42.0;
/// How near her, in points.
const NEAR: (f32, f32) = (60.0, 330.0);
const TYPED_SEC: f64 = 8.0;
const REST_SEC: f32 = 170.0;
const LONGEST_SEC: f32 = 24.0;
/// Rounds about her head before it goes on without her, and how many she forgets in a second.
const ROUNDS: f32 = 2.3;
const FORGETS: f32 = 0.35;
const KEPT_SEC: f32 = 1.5;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
enum Stage {
    #[default]
    Off,
    /// Her eyes first, then her head.
    Notice,
    Stalk,
    Strike,
    Kept,
    Gone,
    Reel,
    Sit,
    Pant,
}

#[derive(Default)]
pub struct Chase {
    stage: Stage,
    t: f32,
    age: f32,
    /// When she strikes, and how many more times she will.
    wait: f32,
    breath: u32,
    grabs: u32,
    side: usize,
    kept_at: (f32, f32),
    /// Until she feels like it again.
    rest: f32,
    turns: VecDeque<f32>,
    going: [f32; 2],
    swing: [f32; 2],
    last: Option<(f32, f32)>,
    angle: Option<f32>,
    rounds: f32,
    clock: f32,
}

impl Chase {
    pub fn is_on(&self) -> bool {
        self.stage != Stage::Off
    }

    pub fn name(&self) -> String {
        format!("{:?}", self.stage)
    }

    fn go(&mut self, stage: Stage) {
        (self.stage, self.t) = (stage, 0.0);
    }

    /// Counts the times his pointer turned back, in points.
    fn feel(&mut self, dt: f32, at: (f32, f32)) {
        self.clock = (self.clock + dt) % 36_000.0;
        let last = self.last.replace(at).unwrap_or(at);
        for (axis, by) in [at.0 - last.0, at.1 - last.1].into_iter().enumerate() {
            if by * self.going[axis] < 0.0 {
                if self.swing[axis] > SWING {
                    self.turns.push_back(self.clock);
                }
                self.swing[axis] = 0.0;
            }
            if by != 0.0 {
                self.going[axis] = by;
                self.swing[axis] += by.abs();
            }
        }
        let now = self.clock;
        self.turns.retain(|t| *t <= now && now - t < TURNS_SEC);
    }

    /// How far round her head he has gone.
    fn circle(&mut self, dt: f32, from_head: (f32, f32)) {
        self.rounds -= self.rounds.clamp(-FORGETS * dt, FORGETS * dt);
        let far = from_head.0.hypot(from_head.1);
        if !(18.0..240.0).contains(&far) {
            self.angle = None;
            return;
        }
        let now = from_head.1.atan2(from_head.0);
        if let Some(before) = self.angle.replace(now) {
            let by = (now - before + std::f32::consts::PI).rem_euclid(std::f32::consts::TAU) - std::f32::consts::PI;
            if by.abs() < 1.6 {
                self.rounds += by / std::f32::consts::TAU;
            }
        }
    }
}

impl PetAppState {
    pub(super) fn end_chase(&mut self) {
        if self.play.chase.is_on() {
            self.play.chase.rest = REST_SEC;
            self.play.chase.go(Stage::Off);
            if self.acts() {
                self.blender.free.end();
            }
        }
    }

    fn chase_is_over(&mut self) {
        let grabs = self.play.chase.grabs;
        self.tell("chase", if grabs > 0 { "caught" } else { "missed" }, grabs);
        self.end_chase();
    }

    pub(super) fn mind_pointer(&mut self, dt: f32, now: f64) {
        let scale = self.scale as f32;
        let at = self.play.pointer();
        let body = self.play.body.get();
        let head = if body.seen { self.to_screen(body.head.0 + body.head.1 * Vec3::Y * 0.1 * body.head.2) } else { (self.her_middle(), self.stand().1 - super::HEAD * scale) };
        let c = &mut self.play.chase;
        c.rest = (c.rest - dt).max(0.0);
        c.feel(dt, (at.0 / scale, at.1 / scale));
        c.circle(dt, ((at.0 - head.0) / scale, (at.1 - head.1) / scale));
        let teased = c.turns.len() >= TURNS || c.rounds.abs() > ROUNDS - 0.6;
        if c.is_on() {
            return self.chase(dt, head);
        }
        if !teased {
            return;
        }
        let far = (at.0 - self.her_middle()).hypot(at.1 - (self.stand().1 - 115.0 * scale)) / scale;
        let here = (NEAR.0..NEAR.1).contains(&far) && !self.play.look.pressed && now - self.typed_at > TYPED_SEC && self.told.0.is_empty();
        let free = self.play.game.is_none() && !self.play.over && self.play.parcel.is_none() && (self.pet.is_ready() || self.pet.is_seated()) && !self.conv.is_active() && !self.card_shown;
        if !here || !free || self.must_stop(now) || self.show.is_some() {
            return;
        }
        self.play.chase.turns.clear();
        if self.play.chase.rest > 0.0 {
            // Again so soon? Only a look.
            if self.play.chase.rest < REST_SEC - 20.0 && self.blender.at_ease() {
                self.play.chase.rest += 20.0;
                self.conv.handle(Incoming::Gesture(GestureKind::LookAway));
            }
            return;
        }
        let dice = self.play.rand();
        let c = &mut self.play.chase;
        (c.age, c.grabs, c.breath) = (0.0, 0, 4 + (dice * 3.0) as u32);
        c.go(Stage::Notice);
        self.pet.notify_user_activity();
        self.pet.stand_still();
        self.feel(EmotionKind::Surprised);
        self.act_play(moves::ready(0.45));
    }

    fn chase(&mut self, dt: f32, head: (f32, f32)) {
        let scale = self.scale as f32;
        let at = self.play.pointer();
        let middle = self.her_middle();
        let (dx, over_head) = ((at.0 - middle) / scale, (head.1 - at.1) / scale);
        let seated = self.pet.is_seated();
        let hand = |s: &Self, side: usize| s.to_screen(s.play.body.get().palms[side]);
        // Her palm goes to it, not the tip of her finger.
        let (way, far) = ((at.0 - middle, at.1 - head.1 - 50.0 * scale), (at.0 - middle).hypot(at.1 - head.1 - 50.0 * scale).max(1.0));
        let past = if matches!(self.play.chase.stage, Stage::Strike | Stage::Kept) { 10.0 * scale / far } else { 0.0 };
        let world = self.to_world((at.0 + way.0 * past, at.1 + way.1 * past));
        self.blender.free.aim_at(Some(world), dt);
        let c = &mut self.play.chase;
        c.t += dt;
        c.age += dt;
        let (stage, t) = (c.stage, c.t);
        // He went elsewhere with it.
        if dx.abs() > 900.0 || (c.age > LONGEST_SEC && matches!(stage, Stage::Stalk)) {
            if dx.abs() > 900.0 || seated {
                return self.chase_is_over();
            }
            c.breath = 0;
        }
        if c.rounds.abs() > ROUNDS && matches!(stage, Stage::Notice | Stage::Stalk | Stage::Strike | Stage::Gone) {
            let way = c.rounds.signum();
            c.rounds = 0.0;
            c.go(Stage::Reel);
            self.play.stars = if seated { 2.4 } else { 4.4 };
            self.feel(EmotionKind::Confused);
            return self.act_play(moves::reel(way));
        }
        match stage {
            Stage::Off => {}
            Stage::Notice => {
                if t > 0.75 {
                    self.feel(EmotionKind::Excited);
                    self.stalk();
                }
            }
            Stage::Stalk => {
                if !self.acts() {
                    self.act_play(moves::stalk());
                }
                if self.play.chase.breath == 0 {
                    self.play.chase.go(Stage::Pant);
                    self.feel(EmotionKind::Happy);
                    return self.act_play(moves::pant());
                }
                let reach = 74.0;
                if !seated && dx.abs() > reach && t > 0.15 {
                    self.pet.dash(at.0 - dx.signum() * 44.0 * scale);
                }
                let near = dx.abs() < reach + 12.0 && over_head < 150.0;
                if t > self.play.chase.wait && near && (seated || self.pet.is_ready()) {
                    let side = usize::from(dx < 0.0);
                    let c = &mut self.play.chase;
                    c.side = side;
                    c.breath -= 1;
                    c.go(Stage::Strike);
                    if !seated && over_head > 34.0 {
                        self.pet.leap(((over_head - 22.0) * scale).clamp(18.0 * scale, 118.0 * scale), dx.clamp(-46.0, 46.0) * scale * 0.6);
                    }
                    self.act_play(moves::swat(side));
                }
            }
            Stage::Strike => {
                let side = self.play.chase.side;
                let hand = hand(self, side);
                let far = (hand.0 - at.0).hypot(hand.1 - at.1) / scale;
                let speed = self.play.hand_speed();
                let there = 0.2 + if over_head > 34.0 && !seated { rise_sec(over_head - 22.0) * 0.6 } else { 0.0 };
                if t > there && far < 40.0 && speed.0.hypot(speed.1) < 520.0 * scale {
                    let c = &mut self.play.chase;
                    c.grabs += 1;
                    c.kept_at = at;
                    c.go(Stage::Kept);
                    self.feel(EmotionKind::Excited);
                    self.act_play(moves::keep(side));
                    for i in 0..9 {
                        let (s, c) = (i as f32 / 9.0 * std::f32::consts::TAU).sin_cos();
                        self.play.fleck(Bit::Flake, at, (c * 130.0 * scale, s * 130.0 * scale), 0.6, 0.014);
                    }
                } else if t > 0.62 {
                    self.stalk();
                }
            }
            Stage::Kept => {
                let from = self.play.chase.kept_at;
                let left = (from.0 - at.0).hypot(from.1 - at.1) / scale;
                if left > 58.0 || t > KEPT_SEC {
                    self.play.chase.go(Stage::Gone);
                    self.feel(EmotionKind::Surprised);
                    self.act_play(moves::gone());
                }
            }
            Stage::Gone => {
                if t > 0.8 && (seated || self.pet.is_ready()) {
                    self.stalk();
                }
            }
            Stage::Reel => {
                if t > 1.75 {
                    if seated || !self.pet.is_ready() {
                        return self.chase_is_over();
                    }
                    self.play.chase.go(Stage::Sit);
                    let mirror = self.play.rand() < 0.5;
                    self.pet.act_out(&["land_sit", "rise_sit"], mirror);
                }
            }
            Stage::Sit => {
                if t > 0.5 && self.pet.is_ready() {
                    self.conv.handle(Incoming::Gesture(GestureKind::Shake));
                    self.chase_is_over();
                }
            }
            Stage::Pant => {
                if (0.7..2.2).contains(&t) && self.play.rand() < dt * 5.0 && self.play.body.get().seen {
                    let head = self.play.body.get().head;
                    let mouth = self.to_screen(head.0 + head.1 * Vec3::new(0.0, 0.03, 0.14) * head.2);
                    self.play.fleck(Bit::Mist, mouth, (0.0, 26.0 * scale), 0.7, 0.045);
                }
                if t > 2.95 {
                    self.chase_is_over();
                }
            }
        }
    }

    fn stalk(&mut self) {
        let wait = 0.45 + 0.9 * self.play.rand();
        let c = &mut self.play.chase;
        c.wait = wait;
        c.go(Stage::Stalk);
        self.act_play(moves::stalk());
    }
}
