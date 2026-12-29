//! The snowball in the air: gravity, bounces and what breaks it. All of it in desktop pixels, in steps that are always as
//! long, so that a throw is the same on a slow screen and on a fast one.

use crate::pet_state::{GRAVITY_DIP, Rect, WindowCandidate};

pub const STEP: f32 = 1.0 / 240.0;
/// In points, as every other length and speed here until the scale of the screen turns it into pixels.
pub const RADIUS: f32 = 13.0;
/// Snow gives most of a hit away.
const BOUNCE: f32 = 0.44;
/// Along what it hits.
const SLIDE: f32 = 0.84;
/// Slower than this it stays where it lands.
const SETTLE: f32 = 70.0;
const BREAK: f32 = 1480.0;
const ROLL: f32 = 380.0;
/// Of a throw of his.
pub const FASTEST: f32 = 3000.0;

pub type Spot = (f32, f32);

/// What it can hit: the floor and the sides of her screen, and the edges of windows that are in sight.
#[derive(Clone, Debug, Default)]
pub struct Walls {
    pub floor: f32,
    pub left: f32,
    pub right: f32,
    pub windows: Vec<(Rect, [bool; 2])>,
}

impl Walls {
    pub fn new(bounds: Rect, work: Rect, windows: &[WindowCandidate]) -> Self {
        Self {
            floor: work.bottom() as f32,
            left: bounds.x as f32,
            right: bounds.right() as f32,
            windows: windows.iter().map(|w| (w.rect, w.sides)).collect(),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Hit {
    /// `out`: away from what it hit. `hard`: from 0 to 1, where it breaks.
    Bounce { out: Spot, hard: f32 },
    Broke { out: Spot },
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Ball {
    pub at: Spot,
    /// Where it was one step ago: a frame falls between the two.
    pub was: Spot,
    pub v: Spot,
    /// How it is turned, in radians, and how fast it turns.
    pub turn: f32,
    pub spin: f32,
    /// How flat it is along `squash_way`: below 0 it is drawn out.
    pub squash: f32,
    pub squash_way: Spot,
    squash_speed: f32,
    pub rests: bool,
}

impl Ball {
    pub fn speed(&self) -> f32 {
        self.v.0.hypot(self.v.1)
    }

    /// Something pressed it from this side.
    pub fn press(&mut self, way: Spot, hard: f32) {
        self.squash_way = way;
        self.squash_speed = self.squash_speed.max(7.0 * hard.clamp(0.0, 1.0));
    }

    /// It gives way and comes back, a little past what it was.
    pub fn settle(&mut self) {
        self.squash_speed += (-900.0 * self.squash - 34.0 * self.squash_speed) * STEP;
        self.squash += self.squash_speed * STEP;
    }

    /// One step of `STEP` seconds. `scale`: pixels in a point.
    pub fn step(&mut self, walls: &Walls, scale: f32) -> Option<Hit> {
        self.was = self.at;
        self.settle();
        if self.rests {
            return None;
        }
        let (g, r) = (GRAVITY_DIP * scale, RADIUS * scale);
        self.at.0 += self.v.0 * STEP;
        self.at.1 += self.v.1 * STEP + 0.5 * g * STEP * STEP;
        self.v.1 += g * STEP;
        self.turn += self.spin * STEP;

        let (was, at, v) = (self.was, self.at, self.v);
        let mut ground = Some(walls.floor).filter(|y| at.1 + r >= *y && v.1 > 0.0);
        let mut side = None;
        if at.0 - r <= walls.left && v.0 < 0.0 {
            side = Some((walls.left + r, 1.0));
        } else if at.0 + r >= walls.right && v.0 > 0.0 {
            side = Some((walls.right - r, -1.0));
        }
        // An edge is only there for what comes from outside: over a window it flies in front of it.
        for (w, sides) in &walls.windows {
            let (left, right, top, bottom) = (w.x as f32, w.right() as f32, w.y as f32, w.bottom() as f32);
            if v.1 > 0.0 && was.1 + r <= top + 0.6 && at.1 + r >= top && at.0 > left && at.0 < right {
                ground = Some(ground.map_or(top, |y| y.min(top)));
            } else if at.1 > top && at.1 < bottom {
                if sides[0] && v.0 > 0.0 && was.0 + r <= left + 0.6 && at.0 + r >= left {
                    side = Some((left - r, -1.0));
                } else if sides[1] && v.0 < 0.0 && was.0 - r >= right - 0.6 && at.0 - r <= right {
                    side = Some((right + r, 1.0));
                }
            }
        }

        let mut hit = None;
        if let Some((x, out)) = side {
            self.at.0 = x;
            let speed = self.v.0.abs();
            self.v = (out * speed * BOUNCE, self.v.1 * SLIDE);
            self.spin = -out * self.v.1 / r * 0.6;
            hit = Some(((out, 0.0), speed));
        }
        if let Some(y) = ground {
            self.at.1 = y - r;
            let speed = self.v.1;
            if speed < SETTLE * scale {
                // It rolls, and comes to rest.
                let slower = ROLL * scale * STEP;
                self.v = (self.v.0 - self.v.0.clamp(-slower, slower), 0.0);
                self.spin = self.v.0 / r;
                self.rests = self.v.0 == 0.0;
            } else {
                self.v = (self.v.0 * SLIDE, -speed * BOUNCE);
                self.spin = self.v.0 / r;
                hit = Some(((0.0, -1.0), speed));
            }
        }
        let (out, speed) = hit?;
        let hard = speed / (BREAK * scale);
        self.press(out, 0.25 + hard);
        Some(if hard >= 1.0 { Hit::Broke { out } } else { Hit::Bounce { out, hard } })
    }

    /// Where it is between two steps.
    pub fn seen(&self, part: f32) -> Spot {
        (self.was.0 + (self.at.0 - self.was.0) * part, self.was.1 + (self.at.1 - self.was.1) * part)
    }

    /// Held still.
    pub fn hold(&mut self, at: Spot) {
        (self.at, self.was, self.v, self.rests) = (at, at, (0.0, 0.0), false);
    }
}

/// Where it goes from here: when, where and how fast, until it breaks, rests or `seconds` have gone by.
pub fn way(mut ball: Ball, walls: &Walls, scale: f32, seconds: f32) -> Vec<(f32, Spot, Spot)> {
    let mut out = vec![(0.0, ball.at, ball.v)];
    for i in 1..=(seconds / STEP) as usize {
        if let Some(Hit::Broke { .. }) = ball.step(walls, scale) {
            break;
        }
        if i % 4 == 0 {
            out.push((i as f32 * STEP, ball.at, ball.v));
        }
        if ball.rests {
            break;
        }
    }
    out
}

/// The speed that takes it from one place to another in so many seconds.
pub fn aimed(from: Spot, to: Spot, seconds: f32, scale: f32) -> Spot {
    ((to.0 - from.0) / seconds, (to.1 - from.1) / seconds - 0.5 * GRAVITY_DIP * scale * seconds)
}
