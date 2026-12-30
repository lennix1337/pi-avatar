//! Her ice: what grows on the desktop while she climbs, falls and skates, and breaks into light when it has served.
//!
//! Every piece stands at a place of the desktop, in pixels, and is drawn from its own age. Nothing of this is
//! kept, stepped or drawn while there is no piece. The pieces join the triangles of `props.rs`, in one draw.

use glam::{Quat, Vec3};

use crate::motion::Library;
use crate::props::{Cloud, PropVertex};

pub mod toys;

/// What `props.wgsl` makes of a triangle.
const ICE: f32 = 1.0;
const SNOW: f32 = 2.0;
/// How long a piece takes to grow and to fall apart.
const GROW: f32 = 0.3;
const BREAK: f32 = 0.85;
/// The soldiers leap and fall at this, in metres a second a second: ice is light.
const FLOAT: f32 = 6.0;
/// How far her seat looks aside, to what they watch.
pub const SEAT_TURN: f32 = 0.42;
/// The ramp is there so long before her skates are.
pub const LEAD: f32 = 0.42;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Act {
    /// On the floor, bent over: his back is a step.
    Step,
    /// Leaping up beside her, his back under her foot at `met`, and falling away with a thumb up.
    Leap,
    /// On the floor with his arms out, and then proud of it.
    Catch,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Shape {
    /// From the floor to under her feet.
    Pillar,
    /// A flat crystal under one foot.
    Step,
    /// A soldier of ice; `met` is when, in his own time, she touches him.
    Soldier { act: Act, met: f32 },
    /// One place of the ramp, `slope` in radians and `tall` over the floor. The ribbon runs from each to the next one,
    /// whose seed is one more.
    Slab { slope: f32 },
    /// Where she lands softly.
    Snow,
    /// A flower of ice under a hard landing.
    Shield,
    /// Along the edge she sits on.
    Frost,
    /// A little sofa on the floor, `tall` pixels to where she sits; `mirror` when it looks to the left.
    Seat,
    /// Her bed, its head at the left end, or at the right one with `mirror`. `cover`: how far the blanket is over her, 0 to 1.
    Bed { cover: f32 },
    /// Small lights that keep her company.
    Spirits,
    /// Snow that winds up around her when she leaves the desktop; `mirror` when she comes back out of it.
    Flurry,
    /// What her skates leave on the floor: from `at` so many pixels back, where she was `older` seconds before. `spray`:
    /// how much of it they throw up, 1 when she brakes.
    Trail { back: f32, older: f32, spray: f32 },
}

impl Shape {
    /// She sits or lies on it.
    pub fn holds_her(&self) -> bool {
        matches!(self, Self::Seat | Self::Bed { .. })
    }
}

/// What a piece keeps up with while it lasts.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Follow {
    Nothing,
    /// Its top stays under her feet.
    Rise,
    /// It goes where she goes.
    Her,
}

#[derive(Clone, Copy, Debug)]
pub struct Piece {
    pub shape: Shape,
    /// On the desktop, in pixels.
    pub at: (f32, f32),
    /// Pixels from `at` up, for the pillar and the frost; down to the floor for the ramp.
    pub tall: f32,
    /// Its age; before 0 it is not there yet.
    pub t: f32,
    /// When it starts to break.
    pub until: f32,
    pub mirror: bool,
    pub follow: Follow,
    /// Where the edge begins and ends on the desktop, for the frost, and whether its corners are there.
    pub span: (f32, f32),
    pub ends: [bool; 2],
    pub seed: u32,
}

impl Piece {
    pub fn new(shape: Shape, at: (f32, f32), after: f32, lasts: f32) -> Self {
        Self { shape, at, tall: 0.0, t: -after, until: lasts, mirror: false, follow: Follow::Nothing, span: (at.0 - 90.0, at.0 + 90.0), ends: [false; 2], seed: (at.0 as i32 as u32).wrapping_mul(2_654_435_761) ^ (at.1 as i32 as u32) }
    }

    pub fn mirrored(self, mirror: bool) -> Self {
        Self { mirror, ..self }
    }

    pub fn follows(self, follow: Follow) -> Self {
        Self { follow, ..self }
    }
}

#[derive(Clone, Debug, Default)]
pub struct Ice {
    pieces: Vec<Piece>,
    /// Seconds of its own, for what glitters.
    pub clock: f32,
}

/// How the desktop becomes the world she is drawn in.
#[derive(Clone, Copy, Debug)]
pub struct Place {
    /// Where she stands, in pixels, and the height of that in metres.
    pub stand: (f32, f32),
    pub floor: f32,
    /// Pixels in a metre.
    pub k: f32,
}

impl Place {
    fn local(&self, at: (f32, f32)) -> Vec3 {
        Vec3::new((at.0 - self.stand.0) / self.k, (self.stand.1 - at.1) / self.k + self.floor, 0.0)
    }
}

impl Ice {
    pub fn is_empty(&self) -> bool {
        self.pieces.is_empty()
    }

    pub fn add(&mut self, piece: Piece) {
        self.pieces.push(piece);
    }

    pub fn has(&self, which: impl Fn(&Piece) -> bool) -> bool {
        self.pieces.iter().any(which)
    }

    /// Something of it is on its way. What she sits on has grown and only glitters, for as long as she sits there.
    pub fn moves(&self) -> bool {
        self.has(|p| !(p.shape == Shape::Frost || p.shape.holds_her()) || p.t < 6.0 || p.t > p.until)
    }

    /// The blanket comes up over her when she sleeps, and goes back when she sits up.
    pub fn tuck(&mut self, dt: f32, asleep: bool) {
        for p in &mut self.pieces {
            if let Shape::Bed { cover } = &mut p.shape {
                *cover = (*cover + if asleep { dt / 1.6 } else { -dt / 0.7 }).clamp(0.0, 1.0);
            }
        }
    }

    /// How old her last mark on the floor is.
    pub fn last_trail(&self) -> Option<f32> {
        self.pieces.iter().rev().find(|p| matches!(p.shape, Shape::Trail { .. })).map(|p| p.t)
    }

    /// The frost keeps to this edge.
    pub fn along(&mut self, span: (f32, f32), ends: [bool; 2]) {
        for p in self.pieces.iter_mut().filter(|p| p.shape == Shape::Frost) {
            (p.span, p.ends) = (span, ends);
        }
    }

    pub fn step(&mut self, dt: f32, her: (f32, f32)) {
        // Back to 0 long before the glitter would lose its precision.
        self.clock = (self.clock + dt) % 600.0;
        for p in &mut self.pieces {
            p.t += dt;
            if p.t < p.until {
                match p.follow {
                    Follow::Rise => p.tall = (p.at.1 - her.1).max(0.0),
                    Follow::Her => p.at = her,
                    Follow::Nothing => {}
                }
            }
        }
        self.pieces.retain(|p| p.t < p.until + BREAK);
    }

    /// It has served: whatever `which` picks breaks now, and what had not grown yet never does.
    pub fn shatter(&mut self, which: impl Fn(&Piece) -> bool) {
        self.pieces.retain(|p| p.t > 0.0 || !which(p));
        for p in self.pieces.iter_mut().filter(|p| which(p)) {
            p.until = p.until.min(p.t);
        }
    }

    pub fn clear(&mut self) {
        self.pieces.clear();
    }

    /// Metres it takes beyond her: left, right, up and down of where she stands. `half` and `top` are her own.
    pub fn beyond(&self, place: &Place, half: f32, top: f32) -> [f32; 4] {
        let mut out = [0.0f32; 4];
        // The frost has a strip of its own.
        for p in self.pieces.iter().filter(|p| p.t >= 0.0 && p.shape != Shape::Frost) {
            let (at, (aside, up, down)) = (place.local(p.at), match p.shape {
                Shape::Pillar => (1.75, p.tall / place.k + 0.4, 0.5),
                Shape::Soldier { act: Act::Leap, met } => (1.7, 1.3, 1.9 + fallen(p.t - met)),
                Shape::Soldier { .. } => (1.6, 2.0, 0.45),
                Shape::Spirits => (1.15, 1.95, 0.2),
                Shape::Slab { .. } => {
                    // Long way off, what flies towards him is drawn further out still.
                    let far = place.local(p.at).abs() * 0.1;
                    (1.0 + far.x, 0.9 + far.y, (p.tall / place.k).min(0.8) + 0.15)
                }
                Shape::Snow | Shape::Shield => (2.1, 1.4, 0.7),
                Shape::Trail { .. } => (0.95, 0.8, 0.2),
                Shape::Flurry => (1.05, 2.0, 0.3),
                _ => (0.8, 0.8, 0.5),
            });
            for (o, v) in out.iter_mut().zip([aside - at.x - half, at.x + aside - half, at.y + up - top, down - at.y + place.floor]) {
                *o = o.max(v);
            }
        }
        out
    }

    /// Where the frost is, in metres of her world: left, right, bottom and top. It can be as long as a window is wide, so
    /// it is drawn apart, on a strip no taller than it is.
    pub fn strip(&self, place: &Place) -> Option<[f32; 4]> {
        self.pieces.iter().filter(|p| p.t >= 0.0 && p.shape == Shape::Frost).map(|p| {
            let (at, edge) = (place.local(p.at), p.tall / place.k);
            // In pieces it flies about.
            let [aside, up, down] = if p.t > p.until { [0.5, 0.5, 1.4] } else { [0.12, 0.14, 0.6] };
            [at.x + (p.span.0 - p.at.0) / place.k - aside, at.x + (p.span.1 - p.at.0) / place.k + aside, at.y + edge - down, at.y + edge + up]
        }).reduce(|a, b| [a[0].min(b[0]), a[1].max(b[1]), a[2].min(b[2]), a[3].max(b[3])])
    }

    /// Everything but the frost, or only the frost.
    pub fn draw(&self, frost: bool, place: &Place, library: &Library, out: &mut Vec<PropVertex>) {
        let mut work = Work::default();
        for (i, p) in self.pieces.iter().enumerate().filter(|(_, p)| p.t >= 0.0 && (p.shape == Shape::Frost) == frost) {
            work.piece(p, self.pieces.get(i + 1), place, library);
        }
        // Far ones first: they all let light through.
        work.tris.sort_by(|a, b| a.0.total_cmp(&b.0));
        out.extend(work.tris.iter().flat_map(|t| t.1));
    }
}

/// The blades under her boots: ice that holds the sole, curls up before the toes and ends in a spur at the heel.
pub fn skates(feet: [(Vec3, Quat, f32); 2], strength: f32, out: &mut Vec<PropVertex>) {
    // Heel to toe, and how far down it reaches from the sole there.
    const SOLE: f32 = -0.104;
    const BLADE: [(f32, f32, f32); 7] = [(-0.125, -0.092, -0.108), (-0.095, SOLE, -0.139), (-0.02, SOLE, -0.145), (0.09, SOLE, -0.145), (0.165, -0.1, -0.134), (0.205, -0.078, -0.105), (0.213, -0.045, -0.058)];
    let mut work = Work { alpha: strength, ..Work::default() };
    for (at, turn, scale) in feet {
        let p = |x: f32, y: f32, z: f32| at + turn * Vec3::new(x, y, z) * scale;
        for w in BLADE.windows(2) {
            let [(z0, top0, low0), (z1, top1, low1)] = [w[0], w[1]];
            // Thick at the sole and sharp below, where it shines.
            for s in [-1.0f32, 1.0] {
                let v = [p(0.015 * s, top0, z0), p(0.004 * s, low0, z0), p(0.004 * s, low1, z1), p(0.015 * s, top1, z1)];
                work.quad(if s > 0.0 { [v[0], v[1], v[2], v[3]] } else { [v[3], v[2], v[1], v[0]] }, 1.15);
                let edge = [p(0.005 * s, low0 + 0.007, z0), p(0.005 * s, low0, z0), p(0.005 * s, low1, z1), p(0.005 * s, low1 + 0.007, z1)];
                work.raw([edge[0], edge[1], edge[2]], LIGHT, [0.95; 3]);
                work.raw([edge[0], edge[2], edge[3]], LIGHT, [0.95; 3]);
            }
        }
        // It grew there: points of it hold the boot at the heel and along both sides.
        for (x, z, dx, dy, dz, r) in [
            (0.0, -0.09, 0.0, 0.075, -0.045, 0.017), (0.03, -0.07, 0.016, 0.05, -0.03, 0.013), (-0.03, -0.07, -0.016, 0.05, -0.03, 0.013),
            (0.046, 0.02, 0.012, 0.036, -0.012, 0.012), (-0.046, 0.02, -0.012, 0.036, -0.012, 0.012),
            (0.044, 0.1, 0.012, 0.034, 0.014, 0.012), (-0.044, 0.1, -0.012, 0.034, 0.014, 0.012),
        ] {
            work.prism(p(x, SOLE - 0.012, z), p(x + dx, SOLE + dy, z + dz), r * scale, 0.0, 4, turn * Vec3::X, 1.0, 1.0);
        }
    }
    work.tris.sort_by(|a, b| a.0.total_cmp(&b.0));
    out.extend(work.tris.iter().flat_map(|t| t.1));
}

/// The clouds of light of her gestures with ice, as the panel draws them.
pub fn cloud(c: &Cloud, t: f32, weight: f32, bone: (Vec3, Quat, f32), out: &mut Vec<PropVertex>) {
    let (t, lasts) = (t - c.from, c.until - c.from);
    let ends = smooth(t / 0.4) * smooth((lasts - t) / 0.5) * weight;
    let middle = bone.0 + bone.1 * Vec3::from(c.at) * bone.2;
    let ahead = bone.1 * Vec3::Z;
    let mut work = Work::default();
    for i in 0..c.count.min(140) {
        let [x, y, z, w] = [0, 1, 2, 3].map(|n| hash(0x1CE, i * 4 + n));
        let life = (t / lasts).clamp(0.0, 1.0);
        let turn = x * std::f32::consts::TAU;
        match c.kind.as_str() {
            "swirl" => {
                let (s, co) = (turn + t * (1.1 + y * 1.4)).sin_cos();
                let r = c.size * (0.35 + 0.65 * z);
                let at = middle + Vec3::new(co * r, c.size * (w - 0.5) * 1.5, s * r);
                work.star(at, 0.012 + 0.016 * w, x, ends * (0.6 + 0.4 * (t * 5.0 + y * 40.0).sin()));
            }
            "dust" => {
                let (s, co) = turn.sin_cos();
                let (up, r) = (y * 2.0 - 1.0, c.size * (0.25 + 0.75 * z) * (1.0 - (-t * 3.4).exp()));
                let flat = (1.0 - up * up).sqrt();
                let at = middle + Vec3::new(co * flat, up * 0.8 + 0.2, s * flat * 0.6) * r - Vec3::Y * 0.1 * t * t * (0.5 + w);
                let light = 1.3 * (1.0 - life).powf(1.2) * smooth(t / 0.06) * (0.55 + 0.45 * (t * 14.0 + x * 60.0).sin()) * weight;
                work.star(at, (0.014 + 0.028 * w * w) * (1.0 - 0.5 * life), y, light);
            }
            "snow" => {
                let falls = (y + t * (0.13 + 0.1 * w)).fract();
                let at = middle + Vec3::new((x * 2.0 - 1.0) * c.size + 0.035 * (t * 1.3 + z * 20.0).sin(), 0.55 - 1.15 * falls, (z - 0.45) * 0.75);
                work.star(at, 0.014 + 0.026 * w * w, x, ends * smooth(falls / 0.1) * smooth((1.0 - falls) / 0.2) * 0.95);
            }
            "breath" => {
                let v = (t - x * (lasts - 1.3).max(0.3)) / 1.25;
                if (0.0..1.0).contains(&v) {
                    let (s, co) = (z * 6.28).sin_cos();
                    let at = middle + ahead * c.size * v * (0.6 + 0.4 * y) + Vec3::new(co, s * 0.7 + 0.25 * v, 0.0) * c.size * 0.3 * v * w;
                    work.glow(at, 0.03 + 0.085 * v, LIGHT, (std::f32::consts::PI * v.sqrt()).sin() * 0.3 * weight);
                }
            }
            "spirits" => {
                let place = |t: f32| {
                    let (s, co) = (turn + dart(t * (0.55 + 0.3 * y), x) * if z > 0.5 { 1.0 } else { -1.0 }).sin_cos();
                    let r = c.size * (0.85 + 0.45 * w);
                    // Lower on this side of her: never over her face.
                    middle + Vec3::new(co * r, c.size * (0.6 * (t * (0.4 + 0.3 * z) + y * 20.0).sin() - 0.45 * s.max(0.0)), s * r * 0.55)
                };
                // A few of them have a face; the rest are their dust.
                if i < 4 {
                    work.spirit(place, t, &Soul::hers(i), 0.040 + 0.008 * w, 0.3, middle + Vec3::Y * 0.35, ends);
                } else {
                    work.star(place(t), 0.018 + 0.014 * w, x + t * 0.4, ends * (0.6 + 0.4 * (t * 3.1 + x * 30.0).sin()));
                }
            }
            _ => {}
        }
    }
    work.tris.sort_by(|a, b| a.0.total_cmp(&b.0));
    out.extend(work.tris.iter().flat_map(|t| t.1));
}

// -------------------------------------------------------------------------------- building

const DEEP: Vec3 = Vec3::new(0.035, 0.17, 0.52);
const BODY: Vec3 = Vec3::new(0.17, 0.51, 0.90);
pub(crate) const LIGHT: Vec3 = Vec3::new(0.82, 0.95, 1.0);
const MIST: Vec3 = Vec3::new(0.70, 0.88, 1.0);

pub(crate) struct Work {
    pub(crate) tris: Vec<(f32, [PropVertex; 3])>,
    alpha: f32,
    grown: f32,
    broken: f32,
    /// Of the piece being built: bottom, height and middle, for the way it grows and breaks.
    low: f32,
    high: f32,
    middle: Vec3,
    seed: u32,
    matter: f32,
    /// Nothing that breaks falls through this.
    ground: f32,
}

impl Default for Work {
    fn default() -> Self {
        Self { tris: Vec::new(), alpha: 1.0, grown: 1.0, broken: 0.0, low: 0.0, high: 1.0, middle: Vec3::ZERO, seed: 1, matter: 0.0, ground: f32::MIN }
    }
}

pub(crate) fn smooth(x: f32) -> f32 {
    let x = x.clamp(0.0, 1.0);
    x * x * (3.0 - 2.0 * x)
}

/// How far a soldier is under the place where she steps on him, so long before or after it.
fn fallen(t: f32) -> f32 {
    0.5 * FLOAT * t * t + 0.7 * t.max(0.0)
}

/// A number in 0..1 that is always the same for the same two.
pub(crate) fn hash(seed: u32, i: u32) -> f32 {
    let mut h = seed ^ i.wrapping_mul(0x9E37_79B9);
    h = (h ^ (h >> 16)).wrapping_mul(0x45D9_F3B);
    h = (h ^ (h >> 16)).wrapping_mul(0x45D9_F3B);
    ((h ^ (h >> 16)) >> 8) as f32 / (1u32 << 24) as f32
}

/// The same, running from one to the next.
fn wave(seed: u32, x: f32) -> f32 {
    let (i, k) = (x.floor(), smooth(x - x.floor()));
    let at = |n: f32| hash(seed, n as i32 as u32);
    at(i) + (at(i + 1.0) - at(i)) * k
}

/// Time as small living things spend it: a dash, then still in the air.
pub(crate) fn dart(t: f32, own: f32) -> f32 {
    let t = t + own * 9.0;
    t - 0.46 * (t * 2.0).sin()
}

/// What shoots up past its height and settles.
fn sprout(t: f32) -> f32 {
    let t = t.max(0.0);
    1.0 - (-t * 9.0).exp() * (t * 11.0).cos()
}

/// Who a small spirit is.
pub(crate) struct Soul {
    pub color: Vec3,
    /// How much of its colour there is inside it, too.
    pub deep: f32,
    /// A number in 0..1, for a rhythm of its own.
    pub own: f32,
    /// The two points of its head; without them it is round, for something else to stand there.
    pub ears: bool,
    pub happy: bool,
    pub asleep: bool,
}

impl Soul {
    /// Of those that come with her magic.
    fn hers(who: u32) -> Self {
        const COLOR: [Vec3; 3] = [Vec3::new(0.10, 0.50, 1.0), Vec3::new(0.38, 0.28, 1.0), Vec3::new(0.06, 0.72, 0.80)];
        Self { color: COLOR[who as usize % 3], deep: 0.10, own: hash(who, 0x5E1F), ears: true, happy: false, asleep: false }
    }
}

/// Where the body of a spirit was drawn, for what goes on it: 1 is its side and its top.
#[derive(Clone, Copy, Default)]
pub(crate) struct Drop {
    at: Vec3,
    lean: (f32, f32),
    wide: f32,
    tall: f32,
}

impl Drop {
    pub fn put(&self, x: f32, y: f32, z: f32) -> Vec3 {
        let (sin, cos) = self.lean;
        self.at + Vec3::new(x * self.wide * cos + y * self.tall * sin, y * self.tall * cos - x * self.wide * sin, z)
    }
}

pub(crate) fn around(i: usize, sides: usize, turn: f32) -> (f32, f32) {
    (std::f32::consts::TAU * (i as f32 + turn) / sides as f32).sin_cos()
}

/// Smoothly from each of the points to the next one.
fn along(points: &[(f32, f32)]) -> impl Fn(f32) -> f32 + '_ {
    move |x| {
        let i = points.iter().rposition(|p| p.0 <= x).unwrap_or(0).min(points.len() - 2);
        let (a, b) = (points[i], points[i + 1]);
        a.1 + (b.1 - a.1) * smooth((x - a.0) / (b.0 - a.0))
    }
}

impl Work {
    fn random(&mut self) -> f32 {
        self.seed = self.seed.wrapping_add(1);
        hash(self.seed, 77)
    }

    /// One face of a crystal: its colour comes from where it looks. `clear`: how solid it is.
    fn tri(&mut self, v: [Vec3; 3], clear: f32) {
        let normal = (v[1] - v[0]).cross(v[2] - v[0]).normalize_or_zero();
        let light = 0.5 + 0.5 * normal.dot(Vec3::new(-0.42, 0.74, 0.52));
        // Seen edge on it shines, and the far side shows through the near one.
        let rim = (1.0 - normal.z.abs()).powi(3);
        let color = DEEP.lerp(BODY, smooth(light * 1.35)).lerp(LIGHT, (smooth(light * 2.6 - 1.65) * 0.9 + rim * 0.22).min(1.0));
        self.matter = ICE;
        self.put(v, color, clear * if normal.z < 0.0 { 0.42 } else { 0.72 + 0.22 * light });
        self.matter = 0.0;
    }

    fn put(&mut self, mut v: [Vec3; 3], color: Vec3, mut alpha: f32) {
        let middle = (v[0] + v[1] + v[2]) / 3.0;
        if self.grown < 1.0 {
            let up = ((middle.y - self.low) / self.high.max(0.01)).clamp(0.0, 1.0);
            let there = smooth((self.grown * 1.5 - up) * 2.0);
            v = v.map(|p| middle + (p - middle) * there);
            alpha *= there;
        }
        if self.broken > 0.0 {
            let (b, i) = (self.broken, self.tris.len() as u32);
            let [r, s, q] = [0, 1, 2].map(|c| hash(self.seed, i * 3 + c));
            let away = (middle - self.middle).normalize_or(Vec3::Y) * 0.32 + Vec3::new(r - 0.5, s * 0.5, q - 0.5) * 0.7;
            let turn = Quat::from_axis_angle(Vec3::new(s - 0.5, r - 0.5, 0.3).normalize_or(Vec3::Z), b * (4.0 + 6.0 * q));
            let mut shift = away * (1.0 - (-b * 2.6).exp()) - Vec3::Y * 0.75 * b * b;
            shift.y = shift.y.max((self.ground - middle.y).min(0.0));
            v = v.map(|p| middle + shift + turn * (p - middle) * (1.0 - b).max(0.0).powf(0.7) * (0.6 + 0.4 * (1.0 - b)));
            alpha *= (1.0 - b).powf(0.8);
        }
        self.raw(v, color, [alpha; 3]);
    }

    pub(crate) fn raw(&mut self, v: [Vec3; 3], color: Vec3, alpha: [f32; 3]) {
        if alpha.iter().all(|a| *a * self.alpha < 0.01) {
            return;
        }
        self.blend(v, [color; 3], alpha);
    }

    /// From one colour to another.
    pub(crate) fn blend(&mut self, v: [Vec3; 3], color: [Vec3; 3], alpha: [f32; 3]) {
        let depth = v[0].z + v[1].z + v[2].z;
        let vertex = |i: usize| PropVertex { position: v[i].to_array(), color: color[i].extend((alpha[i] * self.alpha).min(1.0)).to_array(), matter: self.matter };
        self.tris.push((depth, [vertex(0), vertex(1), vertex(2)]));
    }

    fn quad(&mut self, v: [Vec3; 4], clear: f32) {
        self.tri([v[0], v[1], v[2]], clear);
        self.tri([v[0], v[2], v[3]], clear);
    }

    /// A cut crystal from `a` to `b`; a radius of 0 is a point. `flat` presses it along the third axis.
    fn prism(&mut self, a: Vec3, b: Vec3, ra: f32, rb: f32, sides: usize, side: Vec3, flat: f32, clear: f32) {
        let axis = (b - a).normalize_or(Vec3::Y);
        let u = (side - axis * side.dot(axis)).normalize_or(axis.any_orthonormal_vector());
        let w = u.cross(axis) * flat;
        let ring = |at: Vec3, r: f32, i: usize| {
            let (s, c) = around(i, sides, 0.5);
            at + (u * c + w * s) * r
        };
        for i in 0..sides {
            let (p, q) = (ring(a, ra, i), ring(a, ra, i + 1));
            let (r, s) = (ring(b, rb, i), ring(b, rb, i + 1));
            if ra > 0.0 {
                self.tri([p, s, q], clear);
                self.tri([a, p, q], clear);
            }
            if rb > 0.0 {
                self.tri([p, r, s], clear);
                self.tri([b, s, r], clear);
            } else if ra > 0.0 {
                continue;
            } else {
                self.tri([p, r, s], clear);
            }
        }
    }

    fn spike(&mut self, base: Vec3, tip: Vec3, r: f32, sides: usize) {
        self.prism(base, tip, r, 0.0, sides, Vec3::X, 1.0, 1.0);
    }

    /// A point of light, always facing him.
    pub(crate) fn glow(&mut self, at: Vec3, r: f32, color: Vec3, alpha: f32) {
        for i in 0..10 {
            let [(s, c), (s2, c2)] = [around(i, 10, 0.0), around(i + 1, 10, 0.0)];
            self.raw([at, at + Vec3::new(c, s, 0.0) * r, at + Vec3::new(c2, s2, 0.0) * r], color, [alpha, 0.0, 0.0]);
        }
    }

    /// A grain of ice in flight, drawn out along `way`.
    fn speck(&mut self, at: Vec3, way: Vec3, r: f32, alpha: f32) {
        let long = (way.with_z(0.0) + Vec3::X * 1e-4).normalize() * (r + way.length());
        let thin = Vec3::new(-long.y, long.x, 0.0).normalize() * r;
        for (a, b) in [(long, thin), (thin, -long), (-long, -thin), (-thin, long)] {
            self.raw([at, at + a, at + b], LIGHT.lerp(Vec3::ONE, 0.5), [alpha, 0.0, 0.0]);
        }
    }

    /// A soft patch of cold air.
    fn puff(&mut self, at: Vec3, r: Vec3, alpha: f32) {
        for i in 0..14 {
            let [(s, c), (s2, c2)] = [around(i, 14, 0.0), around(i + 1, 14, 0.0)];
            self.raw([at, at + Vec3::new(c, s, 0.0) * r, at + Vec3::new(c2, s2, 0.0) * r], MIST, [alpha, 0.0, 0.0]);
        }
    }

    pub(crate) fn star(&mut self, at: Vec3, r: f32, turn: f32, alpha: f32) {
        for i in 0..6 {
            let ((s, c), reach) = (around(i, 6, turn), if i % 2 == 0 { r } else { r * 0.62 });
            let (long, thin) = (Vec3::new(c, s, 0.0) * reach, Vec3::new(-s, c, 0.0) * r * 0.09);
            self.raw([at + thin, at - thin, at + long], LIGHT, [alpha, alpha, 0.0]);
        }
        self.glow(at, r * 0.42, LIGHT, alpha * 0.8);
    }

    /// The dust of light where something grows or breaks.
    fn dust(&mut self, p: &Piece, middle: Vec3, wide: f32, tall: f32, count: u32) {
        let (scale, broken) = (self.alpha, (p.t - p.until) / BREAK);
        for i in 0..count {
            let [a, b, c, d] = [0, 1, 2, 3].map(|n| hash(p.seed ^ 0xA5, i * 4 + n));
            let from = middle + Vec3::new((a - 0.5) * wide, (b - 0.5) * tall, (c - 0.5) * wide * 0.5 + 0.12);
            let (life, drift) = if broken > 0.0 {
                (broken * (1.0 + 0.25 * d), Vec3::new(a - 0.5, 0.2 + 0.4 * b, 0.0) * broken * 0.8 - Vec3::Y * 0.5 * broken * broken)
            } else {
                ((p.t - 0.15 * d) / 0.75, Vec3::new(a - 0.5, 0.35 * c, 0.0) * p.t * 0.5)
            };
            if (0.0..1.0).contains(&life) {
                let twinkle = 0.55 + 0.45 * (p.t * 17.0 + d * 40.0).sin();
                self.star(from + drift, 0.02 + 0.045 * d * d, a, scale * twinkle * (std::f32::consts::PI * life.sqrt()).sin());
            }
        }
    }

    fn piece(&mut self, p: &Piece, next: Option<&Piece>, place: &Place, library: &Library) {
        let at = place.local(p.at);
        self.grown = (p.t / GROW).min(1.0);
        self.broken = ((p.t - p.until) / BREAK).max(0.0);
        self.seed = p.seed;
        (self.low, self.high, self.middle) = (at.y, 0.5, at);
        self.alpha = 1.0;
        match p.shape {
            Shape::Pillar => self.pillar(p, at, p.tall / place.k),
            Shape::Step => self.step_(p, at),
            Shape::Soldier { act, met } => self.soldier(p, at, act, met, library),
            Shape::Slab { slope } => {
                if let Some(next) = next.filter(|n| matches!(n.shape, Shape::Slab { .. }) && n.seed == p.seed + 1) {
                    self.slab(p, next, slope, place);
                }
            }
            Shape::Snow => self.snow(p, at),
            Shape::Shield => self.shield(p, at),
            Shape::Frost => self.frost(p, at, place.k),
            Shape::Seat => self.seat(p, at, p.tall / place.k),
            Shape::Bed { cover } => self.bed(p, at, p.tall / place.k, cover),
            Shape::Spirits => self.spirits(p, at),
            Shape::Flurry => self.flurry(p, at),
            Shape::Trail { back, older, spray } => self.trail(p, at, back / place.k, older, spray, p.at.0 / place.k),
        }
    }

    fn pillar(&mut self, p: &Piece, at: Vec3, tall: f32) {
        const LENGTH: f32 = 0.34;
        const SIDES: usize = 8;
        self.cast(p, at, 0.95);
        self.grown = 1.0;
        (self.high, self.middle) = (tall, at + Vec3::Y * tall * 0.5);
        let far = Vec3::new(0.0, 0.0, -0.06);
        let top = at + Vec3::Y * tall;
        // One crystal, cut unevenly all the way: rings of corners, counted from the top, so that what is under her feet
        // stays as it is while the foot of it grows.
        let rings = (tall / LENGTH).ceil().max(1.0) as usize;
        let corner = |ring: usize, i: usize| {
            let i = i % SIDES;
            let down = (ring as f32 * LENGTH).min(tall);
            let foot = (1.0 - (tall - down) / 0.55).clamp(0.0, 1.0);
            let r = match ring { 0 => 0.275, 1 => 0.215, _ => 0.195 + 0.05 * hash(p.seed, (ring * 13 + i) as u32) } + 0.17 * foot * foot;
            let (s, c) = around(i, SIDES, 0.18 * ring as f32 + 0.5 * hash(p.seed, (ring * 7 + i * 3) as u32));
            let lift = if ring == 0 || ring == rings { 0.0 } else { 0.12 * (hash(p.seed, (ring * 5 + i * 11) as u32) - 0.5) };
            top + far + Vec3::new(c * r, lift - down, s * r * 0.72)
        };
        for i in 0..SIDES {
            self.tri([top + far + Vec3::Y * 0.004, corner(0, i + 1), corner(0, i)], 1.0);
            for ring in 0..rings {
                let [a, b, c, d] = [corner(ring, i), corner(ring, i + 1), corner(ring + 1, i + 1), corner(ring + 1, i)];
                self.tri([a, b, d], 1.0);
                self.tri([b, c, d], 1.0);
            }
        }
        // Smaller ones lean on it and come up behind it, each in its own time.
        for i in 0..7u32 {
            let [r, s, q] = [0, 1, 2].map(|c| hash(p.seed, 90 + i * 3 + c));
            let (sin, cos) = ((i as f32 + 0.6 * r) / 7.0 * std::f32::consts::TAU).sin_cos();
            let out = Vec3::new(cos, 0.0, sin * 0.45);
            let long = ((0.32 + 0.5 * q) + 0.42 * tall * s * s).min(tall * 0.9 + 0.3) * smooth(p.t * (2.6 - 1.2 * s) - 0.05 * i as f32);
            let (base, wide) = (at + out * (0.27 + 0.1 * s), 0.055 + 0.045 * q);
            let way = (out * (0.10 + 0.22 * r) + Vec3::Y).normalize();
            self.prism(base, base + way * long * 0.76, wide * 1.15, wide, 6, Vec3::X, 0.9, 0.95);
            self.prism(base + way * long * 0.76, base + way * long, wide, 0.0, 6, Vec3::X, 0.9, 0.95);
        }
        // And points along it.
        for i in 0..(rings / 2) as u32 {
            let [r, s, q] = [0, 1, 2].map(|c| hash(p.seed, 140 + i * 3 + c));
            let down = 0.45 + (i as f32 + r) * LENGTH * 2.0;
            if down < tall - 0.3 {
                let side = if i % 2 == 0 { 1.0 } else { -1.0 };
                let base = top - Vec3::Y * down + Vec3::new(side * 0.17, 0.0, 0.06 * (s - 0.3));
                self.spike(base, base + Vec3::new(side * (0.35 + 0.4 * r), 1.0, 0.1).normalize() * (0.17 + 0.2 * q), 0.05 + 0.03 * s, 6);
            }
        }
        self.mist(p, at, 1.1, 16);
        self.dust(p, if p.t < p.until { top } else { self.middle }, 0.9, if p.t < p.until { 0.3 } else { tall + 0.4 }, 18 + (tall * 6.0).min(30.0) as u32);
    }

    /// A flake of light that opens on the floor where she calls the ice, and a ring that runs out of it.
    fn cast(&mut self, p: &Piece, at: Vec3, r: f32) {
        let open = 1.0 - (-p.t * 6.0).exp();
        let light = smooth(p.t / 0.12) * (1.0 - smooth((p.t - 0.55) / 0.9));
        if light <= 0.01 {
            return;
        }
        let flat = |s: f32, c: f32, r: f32| at + Vec3::new(c * r, 0.012, s * r * 0.36);
        for i in 0..6 {
            let turn = i as f32 / 6.0 * std::f32::consts::TAU + 0.26;
            let mut line = |from: (f32, f32), to: (f32, f32), wide: f32| {
                // Along the arm and across it, turned onto the floor.
                let put = |(x, y): (f32, f32)| { let (s, c) = turn.sin_cos(); let (u, v) = (x * c - y * s, x * s + y * c); flat(v, u, r * open) };
                let (dx, dy) = (to.0 - from.0, to.1 - from.1);
                let n = (dx * dx + dy * dy).sqrt().max(1e-4);
                let (wx, wy) = (-dy / n * wide, dx / n * wide);
                let v = [put((from.0 + wx, from.1 + wy)), put((from.0 - wx, from.1 - wy)), put(to)];
                self.raw(v, LIGHT, [0.9 * light, 0.9 * light, 0.35 * light]);
            };
            line((0.0, 0.0), (1.0, 0.0), 0.028);
            for (x, long) in [(0.34, 0.2), (0.56, 0.24), (0.77, 0.15)] {
                for side in [-1.0, 1.0] {
                    line((x, 0.0), (x + long * 0.62, side * long), 0.019);
                }
            }
        }
        for i in 0..30 {
            let [(s, c), (s2, c2)] = [around(i, 30, 0.0), around(i + 1, 30, 0.0)];
            let (out, soft) = (r * (0.3 + 1.05 * open), light * (1.0 - open * 0.75));
            let v = [flat(s, c, out), flat(s2, c2, out), flat(s2, c2, out - 0.11), flat(s, c, out - 0.11)];
            self.raw([v[0], v[1], v[2]], LIGHT, [0.8 * soft, 0.8 * soft, 0.0]);
            self.raw([v[0], v[2], v[3]], LIGHT, [0.8 * soft, 0.0, 0.0]);
            self.raw([at + Vec3::Y * 0.01, flat(s, c, r * open), flat(s2, c2, r * open)], BODY, [0.42 * light, 0.0, 0.0]);
        }
    }

    fn flurry(&mut self, p: &Piece, at: Vec3) {
        const FLAKES: u32 = 54;
        (self.broken, self.grown) = (0.0, 1.0);
        let k = (p.t / p.until).clamp(0.0, 1.0);
        let wound = if p.mirror { 1.0 - k } else { k };
        for i in 0..FLAKES {
            let [a, b, c, d] = [0, 1, 2, 3].map(|n| hash(p.seed ^ 0xF1A, i * 4 + n));
            // Wide and low, then closer and up, and out over her head.
            let place = |w: f32| {
                let (s, co) = (a * 6.28 + w * (5.5 + 2.5 * b)).sin_cos();
                let r = 0.85 - 0.5 * smooth(w * 1.4) + 0.4 * smooth((w - 0.7) / 0.3) + 0.16 * (c - 0.5);
                at + Vec3::new(co * r, 1.7 * d * smooth(0.25 + w) + 0.35 * w * w, s * r * 0.55)
            };
            let light = smooth((k - 0.25 * c) / 0.22) * (1.0 - smooth((k - 0.6 - 0.2 * b) / 0.2));
            if light <= 0.02 {
                continue;
            }
            let now = place(wound);
            // Where it was a moment ago.
            let mut from = now;
            for n in 1..=5 {
                let was = place(wound + if p.mirror { 0.02 } else { -0.02 } * n as f32);
                let side = (from - was).with_z(0.0).normalize_or_zero();
                let side = Vec3::new(-side.y, side.x, 0.0) * 0.008 * (1.0 - n as f32 / 6.0);
                let [bright, dim] = [n - 1, n].map(|n| 0.55 * light * (1.0 - n as f32 / 5.0));
                self.raw([from + side, from - side, was], LIGHT, [bright, bright, dim]);
                from = was;
            }
            self.star(now, 0.028 + 0.05 * b * b, a * 6.0 + p.t * 2.0, light * (0.7 + 0.3 * (p.t * 15.0 + c * 40.0).sin()));
        }
        let cold = (std::f32::consts::PI * k).sin();
        for i in 0..5 {
            let up = 0.2 + 0.3 * i as f32;
            self.puff(at + Vec3::new(0.05 * (p.t * 4.0 + up * 5.0).sin(), up, -0.2), Vec3::new(0.42, 0.34, 1.0), 0.12 * cold);
        }
    }

    /// Cold air that rolls away along the floor.
    fn mist(&mut self, p: &Piece, at: Vec3, wide: f32, count: u32) {
        let light = smooth(p.t / 0.5) * (1.0 - (p.t - p.until).max(0.0) / BREAK).max(0.0);
        for i in 0..count {
            let [a, b, c, d] = [0, 1, 2, 3].map(|n| hash(p.seed ^ 0xC01D, i * 4 + n));
            let life = (p.t * (0.22 + 0.16 * d) + c).fract();
            let side = if a > 0.5 { 1.0 } else { -1.0 };
            let q = at + Vec3::new(side * wide * (0.05 + 0.8 * life * (0.6 + 0.4 * b)), 0.03 + 0.07 * b * life, 0.12 - 0.3 * c);
            // Low and long, one into the other.
            let (r, soft) = (Vec3::new(0.30 + 0.30 * life, 0.085 + 0.07 * life, 1.0), 0.15 * light * (std::f32::consts::PI * life).sin());
            self.puff(q, r, soft);
        }
    }

    fn step_(&mut self, p: &Piece, at: Vec3) {
        (self.low, self.high) = (at.y - 0.3, 0.3);
        let sink = Vec3::Y * 0.035 * (-(p.t - 0.35).max(0.0) * 7.0).exp() * ((p.t - 0.35).max(0.0) * 16.0).sin();
        let top = at - sink;
        self.prism(top - Vec3::Y * 0.05, top, 0.2, 0.235, 6, Vec3::X, 0.62, 1.0);
        self.prism(top - Vec3::Y * 0.3, top - Vec3::Y * 0.05, 0.0, 0.17, 6, Vec3::X, 0.62, 0.9);
        for i in 0..3 {
            let x = (i as f32 - 1.0) * 0.13 + 0.03 * self.random();
            let long = 0.1 + 0.1 * self.random();
            self.prism(top + Vec3::new(x, -0.05 - long, 0.05), top + Vec3::new(x, -0.04, 0.05), 0.0, 0.05, 5, Vec3::X, 1.0, 0.9);
        }
        // Her foot comes down on it: it rings.
        let rings = p.t - 0.34;
        if rings > 0.0 && self.broken == 0.0 {
            self.cast(&Piece { t: rings * 1.6, ..*p }, at - sink, 0.36);
        }
        self.dust(p, at - Vec3::Y * 0.08, 0.6, 0.35, 12);
    }

    /// The ribbon from this place to the next: a frozen wave, with its crest behind her and points hanging in front.
    fn slab(&mut self, p: &Piece, next: &Piece, slope: f32, place: &Place) {
        let Shape::Slab { slope: slope2 } = next.shape else { return };
        const LOOP: usize = 12;
        let ahead = if p.mirror { -1.0 } else { 1.0 };
        self.grown = 1.0;
        // The place itself, the way on and the way up there, and its section: over the top from the front to the crest,
        // and back underneath.
        let joint = |p: &Piece, slope: f32| {
            let (n, over) = (p.seed as f32, p.tall / place.k);
            let at = place.local(p.at);
            let way = Vec3::new(slope.cos() * ahead, slope.sin(), 0.0);
            let up = (Vec3::new(-slope.sin() * ahead, slope.cos(), 0.0) + Vec3::Y * 0.5 - way * 0.35).normalize();
            // A point that runs ahead, and all of it where she is.
            let low = smooth(over / 0.3);
            let size = smooth(p.t / 0.36) * (0.45 + 0.55 * smooth(n / 5.0)) * (0.35 + 0.65 * low);
            let crest = size * low * (0.05 + (0.05 + 0.24 * wave(3, n * 0.31) * wave(4, n * 0.83) + 0.03 * hash(5, p.seed)) * sprout(p.t - LEAD + 0.12));
            let deep = (size * (0.05 + 0.06 * wave(6, n * 0.4) + 0.03 * hash(7, p.seed))).min(over + 0.004);
            let lip = 0.03 * hash(8, p.seed);
            let section: [(f32, f32); LOOP] = [
                (0.25 + lip, -0.2 * deep), (0.235 + lip, 0.03 * low), (0.18, 0.002), (0.0, 0.0), (-0.17, 0.002), (-0.255, 0.035 * low + 0.1 * crest), (-0.315, 0.7 * crest), (-0.285, crest),
                (-0.36, 0.55 * crest), (-0.35, -0.3 * deep), (-0.13, -deep), (0.14, -0.9 * deep),
            ];
            (at, way, up, size, section.map(|(z, y)| at + Vec3::Z * z * size + if y > 0.0 { up * y * size.min(1.0) } else { Vec3::Y * y }))
        };
        let (a, b) = (joint(p, slope), joint(next, slope2));
        self.middle = (a.0 + b.0) * 0.5 - Vec3::Y * 0.05;
        self.ground = a.0.y - p.tall / place.k;
        for i in 0..LOOP {
            let j = (i + 1) % LOOP;
            let v = [a.4[i], b.4[i], b.4[j], a.4[j]];
            self.quad(if p.mirror { [v[1], v[0], v[3], v[2]] } else { v }, 0.95);
        }
        let [r, s, q, c] = [0, 1, 2, 3].map(|i| hash(p.seed ^ 0x51AB, i));
        let (over, size) = (p.tall / place.k, a.3);
        // Points under its front edge, long ones here and there, never into the floor.
        for (i, x, z, long) in [(0, r, 0.2, 0.05 + 0.07 * s), (1, q, 0.13, if c > 0.62 { 0.16 + 0.2 * q } else { 0.07 * r }), (2, s, -0.2, 0.06 + 0.12 * r)] {
            let long = (long * smooth((p.t - 0.12 - 0.05 * i as f32) / 0.4)).min(over - 0.05);
            if long > 0.02 {
                let base = a.0.lerp(b.0, x) + Vec3::new(0.0, -0.03, z * size);
                self.prism(base - Vec3::Y * long - a.1 * 0.12 * long, base, 0.0, 0.016 + 0.09 * long, 5, Vec3::X, 1.0, 0.95);
            }
        }
        // Behind her, what her skates threw up has frozen on the crest.
        if p.seed % 2 == 0 && size > 0.6 && over > 0.12 {
            let grow = sprout(p.t - LEAD - 0.05 * q);
            let long = grow * if c > 0.55 { 0.18 + 0.2 * r } else { 0.09 + 0.06 * r };
            if long > 0.02 {
                let base = a.4[6].lerp(b.4[6], s) - a.2 * 0.02;
                let tip = (a.2 - a.1 * (0.5 + 0.5 * q) - Vec3::Z * 0.25 * s).normalize() * long;
                self.prism(base, base + tip * 0.6, 0.024, 0.030, 5, Vec3::X, 1.0, 1.0);
                self.prism(base + tip * 0.6, base + tip, 0.030, 0.0, 5, Vec3::X, 1.0, 1.0);
            }
        }
        // Two cuts, from where she has passed.
        let cut = [p, next].map(|p| smooth((p.t - LEAD) / 0.06) * (1.0 - self.broken * 3.0).max(0.0) * 0.8);
        for z in [-0.075f32, 0.06] {
            let [c, d] = [a.0, b.0].map(|at| at + Vec3::new(0.0, 0.005, z));
            let w = Vec3::Z * 0.011;
            self.raw([c - w, d + w, d - w], LIGHT, [cut[0], cut[1], cut[1]]);
            self.raw([c - w, c + w, d + w], LIGHT, [cut[0], cut[0], cut[1]]);
        }
        // The spray of her skates, thrown up and left behind.
        let since = p.t - LEAD;
        for i in 0..15 {
            let [r, s, q, c] = [0, 1, 2, 3].map(|n| hash(p.seed ^ 0x5F, i * 4 + n));
            let t = since - 0.04 * r;
            let life = t / (0.35 + 0.4 * q);
            if (0.0..1.0).contains(&life) {
                let v = a.2 * (0.4 + 1.5 * s * s) + a.1 * (0.5 - 0.9 * c) + Vec3::Z * 0.5 * (r - 0.4);
                let at = a.0.lerp(b.0, r) + Vec3::new(0.0, 0.01, 0.14 * (q - 0.4)) + v * t - Vec3::Y * 1.9 * t * t;
                if at.y > self.ground {
                    self.speck(at, (v - Vec3::Y * 3.8 * t) * 0.026, 0.008 + 0.016 * c * c, (1.5 * (1.0 - life)).min(1.0));
                }
            }
        }
        if p.seed % 2 == 0 && (0.0..0.7).contains(&since) {
            let k = since / 0.7;
            self.puff(a.0 + a.2 * (0.05 + 0.16 * k) + Vec3::Z * 0.05, Vec3::new(0.12 + 0.2 * k, 0.05 + 0.12 * k, 1.0), 0.20 * (1.0 - k) * smooth(k * 6.0) * smooth(p.seed as f32 / 8.0));
        }
        self.dust(p, a.0, 0.4, 0.2, 1);
    }

    fn snow(&mut self, p: &Piece, at: Vec3) {
        // It melts instead of breaking.
        let gone = self.broken;
        self.broken = 0.0;
        let up = smooth(p.t / 0.35) * (1.0 - 0.38 * smooth((p.t - 0.55) * 7.0)) * (1.0 - gone);
        self.grown = 1.0;
        self.alpha = 1.0 - gone * gone;
        const RINGS: usize = 9;
        const SIDES: usize = 30;
        let point = |ring: usize, i: usize| {
            let r = ring as f32 / RINGS as f32;
            let (s, c) = around(i % SIDES, SIDES, 0.5 * (ring % 2) as f32);
            // Drifts, not corners: the same for neighbours.
            let turn = i as f32 / SIDES as f32 * std::f32::consts::TAU;
            let lump = 1.0 + 0.09 * (turn * 3.0 + p.seed as f32 % 6.0).sin() + 0.05 * (turn * 7.0 + r * 5.0).sin() + 0.03 * (hash(p.seed, (ring * 31 + i % SIDES) as u32) - 0.5);
            // Behind her: she sits on it, not in it.
            at + Vec3::new(c * 0.8 * r * lump, 0.40 * up * (0.5 + 0.5 * (r * std::f32::consts::PI).cos()) * lump, s * 0.36 * r * lump - 0.3)
        };
        self.matter = SNOW;
        for ring in 0..RINGS {
            for i in 0..SIDES {
                let v = [point(ring, i), point(ring + 1, i), point(ring + 1, i + 1), point(ring, i + 1)];
                for t in [[v[0], v[2], v[1]], [v[0], v[3], v[2]]] {
                    self.put(t, Vec3::ONE, 0.98);
                }
            }
        }
        self.matter = 0.0;
        self.mist(p, at, 1.3, 14);
        // What her fall throws up.
        let hit = p.t - 0.5;
        if (0.0..1.3).contains(&hit) {
            for i in 0..64 {
                let [a, b, c, d] = [0, 1, 2, 3].map(|n| hash(p.seed ^ 0x33, i * 4 + n));
                let v = Vec3::new((a - 0.5) * 2.6, 1.2 + 1.9 * b, 0.4 * c);
                let q = at + Vec3::new((a - 0.5) * 0.9, 0.12, 0.15) + v * hit - Vec3::Y * 2.4 * hit * hit;
                if q.y > at.y {
                    if i % 4 == 0 {
                        self.star(q, 0.03 + 0.04 * d, a + hit, 0.9 * (1.0 - hit / 1.3));
                    } else {
                        self.speck(q, (v - Vec3::Y * 4.8 * hit) * 0.007, 0.010 + 0.013 * d * d, (1.6 * (1.0 - hit / 1.3)).min(1.0));
                    }
                }
            }
        }
    }

    fn shield(&mut self, p: &Piece, at: Vec3) {
        self.cast(p, at, 1.25);
        self.grown = 1.0;
        self.middle = at + Vec3::Y * 0.1;
        // A flower that opens around her: tall behind, low in front, so that she is always seen.
        for (count, wide, tall, turn, late) in [(9usize, 0.52, 0.40, 0.0, 0.0), (11, 0.80, 0.62, 0.45, 0.05)] {
            for i in 0..count {
                let (s, c) = around(i, count, turn);
                let [a, b] = [0, 1].map(|n| hash(p.seed, (i * 2 + n) as u32 + count as u32 * 40));
                let up = (p.t - late - 0.02 * a).max(0.0);
                // Past its height and back, like something that shoots up.
                let grow = 1.0 - (-up * 11.0).exp() * (up * 13.0).cos();
                let low = if s > 0.15 { 0.36 } else { 1.0 };
                let base = at + Vec3::new(c * wide, -0.02, s * wide * 0.4);
                let way = Vec3::new(c * (0.55 + 0.3 * b), 1.0, s * 0.28).normalize();
                let (long, r) = (tall * low * (0.65 + 0.6 * a) * grow, 0.05 + 0.035 * b);
                if long > 0.01 {
                    self.prism(base, base + way * long * 0.45, r * 0.75, r, 6, Vec3::X, 0.8, 1.0);
                    self.prism(base + way * long * 0.45, base + way * long, r, 0.0, 6, Vec3::X, 0.8, 1.0);
                }
            }
        }
        self.mist(p, at, 1.5, 18);
        self.dust(p, at + Vec3::Y * 0.25, 1.7, 0.7, 34);
    }

    /// Along the whole edge, from her to both corners, and a little way down the sides.
    fn frost(&mut self, p: &Piece, at: Vec3, k: f32) {
        // It grows behind her skirt, and the lens draws what is further away smaller: so much larger, it lands on the edge.
        const BEHIND: f32 = 0.26;
        let lens = crate::stream::Lens::small();
        let far = 1.0 + BEHIND / lens.eye_z;
        const ROUND: f32 = 0.055;
        const DOWN: f32 = 0.42;
        let y = lens.eye_y + (at.y + p.tall / k - lens.eye_y) * far;
        // Each side on its own: from under her outwards, `s` along the edge and then around its corner.
        for (side, end, corner) in [(-1.0f32, p.at.0 - p.span.0, p.ends[0]), (1.0, p.span.1 - p.at.0, p.ends[1])] {
            let end = (end / k * far).max(0.0);
            let bend = end - ROUND;
            let arc = ROUND * std::f32::consts::FRAC_PI_2;
            let last = if corner { bend + arc + DOWN } else { end };
            let on = |s: f32| {
                let a = ((s - bend) / ROUND).clamp(0.0, std::f32::consts::FRAC_PI_2);
                let straight = if corner { s.min(bend) } else { s };
                let (sin, cos) = if corner { a.sin_cos() } else { (0.0, 1.0) };
                let down = if corner { ROUND * (1.0 - cos) + (s - bend - arc).max(0.0) } else { 0.0 };
                (Vec3::new(at.x + side * (straight + ROUND * sin * f32::from(corner)), y - down, -BEHIND), Vec3::new(side * sin, cos, 0.0))
            };
            let spread = last * smooth(p.t / (0.9 + 0.16 * last)) + 0.1;
            let (mut s, mut i) = (0.0f32, if side > 0.0 { 0u32 } else { 5000 });
            while s < last.min(spread) {
                let [a, b, c] = [0, 1, 2].map(|n| hash(p.seed, i * 3 + n));
                // Close together near her and at the corner, further apart on a long way.
                let near = (1.0 - s / 1.2).max(1.0 - (s - bend).abs() / 0.5).clamp(0.0, 1.0);
                let step = 0.105 - 0.045 * near;
                let there = smooth((spread - s) * 7.0) * if corner { smooth((last - s) * 4.0) } else { smooth((last - s) * 2.5) };
                let ((base, out), (from, _), (to, _)) = (on(s + 0.02 * (a - 0.5)), on(s - step * 0.55), on((s + step * 0.55).min(last)));
                // In clumps: an even row would look like a comb.
                let clump = 0.45 + 0.55 * (s * 2.3 + p.seed as f32 % 7.0).sin().abs().max(near);
                let long = (0.03 + 0.085 * b) * clump * there;
                let tip = if c > 0.72 { out * long * 0.8 + Vec3::X * 0.02 * (a - 0.5) } else { Vec3::NEG_Y * long + out.with_y(0.0) * long * 0.35 };
                self.prism(base + tip, base, 0.0, 0.018 + 0.01 * b, 4, Vec3::X, 1.0, 1.0);
                let w = out * (0.006 + 0.004 * a);
                self.put([from - w, to - w, to + w], LIGHT, 0.75 * there);
                self.put([from - w, to + w, from + w], LIGHT, 0.75 * there);
                let shine = ((p.t * (0.5 + a) + b * 9.0).sin()).max(0.0).powi(12);
                if shine > 0.05 && self.broken == 0.0 {
                    self.star(base + Vec3::new(0.0, 0.01, 0.05), 0.035, a, shine * there);
                }
                (s, i) = (s + step, i + 1);
            }
        }
    }

    /// A love seat cut out of one block: a cushion of snow, two low arms and a back that rises in points, turned to what
    /// they watch.
    fn seat(&mut self, p: &Piece, at: Vec3, tall: f32) {
        (self.low, self.high, self.middle, self.ground) = (at.y, tall + 0.35, at + Vec3::Y * tall * 0.6, at.y);
        self.grown = (p.t / 0.55).min(1.0);
        let turn = Quat::from_rotation_y(if p.mirror { -SEAT_TURN } else { SEAT_TURN });
        let q = |x: f32, y: f32, z: f32| at + turn * Vec3::new(x, y, z);
        let mut block = |x: f32, half: f32, tall: (f32, f32), deep: (f32, f32), clear: f32| self.block(&q, x, half, tall, deep, clear);
        block(0.0, 0.37, (0.03, tall - 0.05), (-0.40, 0.05), 1.0);
        for s in [-1.0f32, 1.0] {
            block(0.42 * s, 0.06, (0.0, tall + 0.12), (-0.43, 0.09), 0.95);
        }
        // The cushion: packed snow, soft and bright.
        self.matter = SNOW;
        for (y, k, light) in [(tall - 0.05, 0.0, 0.86), (tall - 0.015, 0.02, 1.0)] {
            let r = [(-0.35 + k, 0.055 - k), (0.35 - k, 0.055 - k), (0.35 - k, -0.36 + k), (-0.35 + k, -0.36 + k)].map(|(x, z)| q(x, y, z));
            self.put([r[0], r[1], r[2]], LIGHT * light, 0.95);
            self.put([r[0], r[2], r[3]], LIGHT * light, 0.95);
        }
        self.matter = 0.0;
        // The back, taller in the middle, each point in its own time.
        for i in 0..7 {
            let (x, c) = ((i as f32 - 3.0) / 3.0, hash(p.seed, 40 + i as u32));
            let long = (0.74 - 0.30 * x * x + 0.10 * (c - 0.5)) * smooth((p.t - 0.18 - 0.05 * x.abs()) / 0.4);
            let base = q(0.38 * x, tall - 0.12, -0.36 - 0.04 * (i % 2) as f32);
            let way = turn * Vec3::new(0.16 * x, 1.0, -0.14).normalize();
            self.prism(base, base + way * long * 0.78, 0.08, 0.088, 6, turn * Vec3::X, 0.75, 0.95);
            self.prism(base + way * long * 0.78, base + way * long, 0.088, 0.0, 6, turn * Vec3::X, 0.75, 0.95);
        }
        self.mist(p, at, 0.8, 9);
        self.dust(p, at + Vec3::Y * tall * 0.7, 1.0, tall + 0.3, 26);
        // Now and then a corner of it catches the light.
        if self.broken == 0.0 {
            for i in 0..4u32 {
                let [a, b] = [0, 1].map(|n| hash(p.seed, 70 + i * 2 + n));
                let shine = (p.t * (0.35 + 0.4 * a) + b * 9.0).sin().max(0.0).powi(14);
                self.star(q(0.5 * (2.0 * a - 1.0), tall * (0.35 + 0.8 * b), 0.1), 0.045, a, shine);
            }
        }
    }

    /// A box with its edges cut off, set down by `q`: half its width, from and to in height, back and front.
    fn block(&mut self, q: &impl Fn(f32, f32, f32) -> Vec3, x: f32, half: f32, (low, high): (f32, f32), (back, front): (f32, f32), clear: f32) {
        const CUT: f32 = 0.03;
        let ring = |y: f32, k: f32| [(-half + k, front), (half - k, front), (half, front - k), (half, back + k), (half - k, back), (-half + k, back), (-half, back + k), (-half, front - k)].map(|(dx, z)| q(x + dx, y, z));
        let (foot, waist, top) = (ring(low, 0.012), ring(high - CUT, 0.012), ring(high, CUT));
        // The upper face is smaller: its edge is the cut.
        let middle = top.iter().sum::<Vec3>() / 8.0;
        let top = top.map(|v| middle + (v - middle) * 0.93);
        for i in 0..8 {
            let j = (i + 1) % 8;
            self.quad([foot[i], foot[j], waist[j], waist[i]], clear);
            self.quad([waist[i], waist[j], top[j], top[i]], clear);
            self.tri([top[i], top[j], (top[0] + top[2] + top[4] + top[6]) * 0.25], clear);
        }
    }

    /// Something soft over a grid of points, lit from one point to the next so that it has no edges.
    fn cloth<const W: usize>(&mut self, rows: &[[Vec3; W]], color: impl Fn(usize, usize) -> Vec3) {
        let n = rows.len();
        let light = |i: usize, j: usize| {
            let (a, b) = (rows[(i + 1).min(n - 1)][j] - rows[i.saturating_sub(1)][j], rows[i][(j + 1).min(W - 1)] - rows[i][j.saturating_sub(1)]);
            let normal = a.cross(b).normalize_or(Vec3::Y);
            let normal = if normal.z + normal.y < 0.0 { -normal } else { normal };
            0.42 + 0.62 * normal.dot(Vec3::new(-0.42, 0.74, 0.52)).max(0.0)
        };
        for i in 0..n - 1 {
            for j in 0..W - 1 {
                let corner = |i: usize, j: usize| (rows[i][j], (color(i, j) * light(i, j)).min(Vec3::ONE));
                let [a, b, c, d] = [corner(i, j), corner(i + 1, j), corner(i + 1, j + 1), corner(i, j + 1)];
                for v in [[a, b, c], [a, c, d]] {
                    self.blend(v.map(|p| p.0), v.map(|p| p.1), [smooth((self.grown - 0.55) * 2.4) * (1.0 - self.broken * 2.5).max(0.0); 3]);
                }
            }
        }
    }

    /// Her bed: a frame of ice with points along its back, highest at the head, a mattress of snow, a pillow and a blanket
    /// of night sky that she pulls up when she sleeps.
    fn bed(&mut self, p: &Piece, at: Vec3, tall: f32, cover: f32) {
        (self.low, self.high, self.middle, self.ground) = (at.y, tall + 0.4, at + Vec3::Y * tall * 0.6, at.y);
        self.grown = (p.t / 0.55).min(1.0);
        let side = if p.mirror { 1.0 } else { -1.0 };
        let q = |x: f32, y: f32, z: f32| at + Vec3::new(x * side, y, z);
        const BACK: f32 = -0.74;
        // Four feet, the frame, and the two ends.
        for x in [-0.66f32, 0.66] {
            for z in [BACK + 0.08, 0.0] {
                self.prism(q(x, 0.0, z), q(x, tall - 0.24, z), 0.035, 0.06, 6, Vec3::X, 1.0, 1.0);
            }
        }
        self.block(&q, 0.0, 0.73, (tall - 0.25, tall - 0.11), (BACK, 0.075), 1.0);
        self.block(&q, 0.755, 0.04, (tall - 0.33, tall + 0.2), (BACK - 0.02, 0.09), 0.95);
        self.block(&q, -0.755, 0.04, (tall - 0.33, tall + 0.03), (BACK - 0.02, 0.09), 0.95);
        const POINTS: usize = 13;
        for i in 0..POINTS {
            let (x, c) = (-0.70 + 1.40 * i as f32 / (POINTS - 1) as f32, hash(p.seed, 40 + i as u32));
            let up = 0.5 + 0.5 * x / 0.70;
            let long = (0.17 + 0.44 * up * up + 0.08 * (c - 0.5)) * smooth((p.t - 0.18 - 0.12 * (1.0 - up)) / 0.4);
            let base = q(x, tall - 0.13, BACK - 0.03 * (i % 2) as f32);
            let way = Vec3::new(0.10 * x * side, 1.0, -0.10).normalize();
            self.prism(base, base + way * long * 0.8, 0.062, 0.07, 6, Vec3::X, 0.7, 0.95);
            self.prism(base + way * long * 0.8, base + way * long, 0.07, 0.0, 6, Vec3::X, 0.7, 0.95);
        }
        // The mattress, rounded at its edges.
        let white = Vec3::new(0.80, 0.90, 1.0);
        let slab: Vec<[Vec3; 7]> = (0..=10).map(|i| {
            let x = -0.71 + 1.42 * i as f32 / 10.0;
            let round = 0.02 * f32::from(i == 0 || i == 10);
            [(BACK + 0.03, -0.12), (BACK + 0.03, -0.03), (BACK + 0.07, 0.0), (-0.35, 0.004), (0.02, 0.0), (0.066, -0.035), (0.07, -0.12)].map(|(z, y)| q(x, tall + y - round, z))
        }).collect();
        self.cloth(&slab, |_, _| white);
        // The pillow: full in the middle, thin at its corners, and pressed where her head is.
        let pillow: Vec<[Vec3; 9]> = (0..=8).map(|i| {
            let u = i as f32 / 4.0 - 1.0;
            std::array::from_fn(|j| {
                let v = j as f32 / 4.0 - 1.0;
                let full = ((1.0 - u.powi(4)) * (1.0 - v.powi(4))).max(0.0).sqrt();
                let pressed = 0.028 * cover * (-(u * u + v * v) * 2.6).exp();
                let ears = 1.0 + 0.06 * (u * v).abs();
                q(0.535 + 0.165 * u * ears, tall + 0.004 + 0.085 * full - pressed, -0.36 + 0.27 * v * ears)
            })
        }).collect();
        self.cloth(&pillow, |_, _| Vec3::new(0.90, 0.93, 1.0));
        self.blanket(p, tall, smooth(cover), &q);
        if cover > 0.6 && self.broken == 0.0 {
            self.dreams(p.t, q(0.60, tall + 0.30, 0.0), side, smooth((cover - 0.6) * 2.5));
        }
        self.mist(p, at, 1.1, 11);
        self.dust(p, at + Vec3::Y * tall * 0.7, 1.5, tall + 0.3, 30);
    }

    /// Folded at her feet, or up to her waist and down over the front of the bed.
    fn blanket(&mut self, p: &Piece, tall: f32, over: f32, q: &impl Fn(f32, f32, f32) -> Vec3) {
        const LONG: usize = 18;
        const DEEP: usize = 23;
        let from = -0.36 + 0.46 * over;
        let breath = 0.006 * (p.t * std::f32::consts::TAU / 4.5).sin();
        // How high she is under it, from her feet to her waist. Her boots lie at the back, so it stays high there too.
        let body = along(&[(-0.71, 0.24), (-0.66, 0.33), (-0.45, 0.37), (-0.28, 0.39), (-0.10, 0.39), (0.04, 0.34), (0.12, 0.30)]);
        let rows: Vec<[Vec3; DEEP]> = (0..=LONG).map(|i| {
            let x = -0.705 + (from + 0.705) * i as f32 / LONG as f32;
            let high = 0.045 + (body(x) + breath - 0.045) * over;
            // Its hem is turned back.
            let fold = if i >= LONG - 2 { 0.016 } else { 0.0 };
            std::array::from_fn(|j| {
                let v = j as f32 / (DEEP - 1) as f32;
                // Over her: from behind her, up, and down to the edge of the bed; then it hangs.
                let hang = ((v - 0.78) / 0.22).max(0.0);
                let z = -0.70 + (0.79 + 0.09 * over) * (v / 0.78).min(1.0);
                // Her knees come forward: it stays high almost to the edge, then goes down round.
                let edge = ((z + 0.10) / 0.28).clamp(0.0, 1.0);
                let hill = smooth((z + 0.70) / 0.10) * (1.0 - edge * edge).sqrt();
                let crease = 0.007 * ((x * 23.0 + z * 9.0).sin() + (x * 11.0 - z * 17.0).sin()) * over;
                let wave = 0.012 * (x * 21.0 + 1.3).sin() * hang;
                let y = 0.022 + (high - 0.022) * hill + crease + fold - hang * hang * 0.02 - hang * (0.17 + 0.02 * (x * 17.0).sin());
                q(x, tall + y, z + wave + 0.015 * hang + fold * 0.6)
            })
        }).collect();
        let (night, dusk, trim) = (Vec3::new(0.055, 0.13, 0.46), Vec3::new(0.22, 0.20, 0.72), Vec3::new(0.72, 0.86, 1.0));
        self.cloth(&rows, |i, j| if i >= LONG - 2 || j == DEEP - 1 { trim } else { night.lerp(dusk, i as f32 / LONG as f32) });
        // Snowflakes sewn on it.
        let shown = smooth((self.grown - 0.7) * 3.0) * (1.0 - self.broken * 2.5).max(0.0);
        for (n, (i, j)) in [(3, 12), (7, 17), (9, 10), (12, 14), (14, 18), (4, 19), (15, 9)].into_iter().enumerate() {
            self.star(rows[i][j] + Vec3::Z * 0.012, 0.024 + 0.010 * (n % 3) as f32, 0.2 * n as f32, 0.75 * shown);
        }
    }

    /// The letters of her sleep, one after the other.
    fn dreams(&mut self, t: f32, from: Vec3, side: f32, light: f32) {
        for n in 0..3 {
            let life = (t / 4.5 + n as f32 / 3.0).fract();
            let size = 0.030 + 0.040 * life;
            let at = from + Vec3::new(-side * (0.05 + 0.10 * life) + 0.025 * (life * 7.0 + n as f32).sin(), 0.05 + 0.36 * life, 0.05);
            let alpha = light * smooth(life * 5.0) * smooth((1.0 - life) * 3.0);
            let (s, c) = (0.22 * (life * 5.0 + n as f32 * 2.0).sin()).sin_cos();
            let put = |x: f32, y: f32, z: f32| at + Vec3::new((x * c - y * s) * size, (x * s + y * c) * size, z);
            // The dark one behind it is for a white window.
            for (thick, color, z) in [(0.34f32, Vec3::new(0.05, 0.10, 0.40), 0.0), (0.17, Vec3::new(0.80, 0.92, 1.0), 0.002)] {
                for (a, b) in [((-1.0f32, 1.0f32), (1.0f32, 1.0f32)), ((1.0, 1.0), (-1.0, -1.0)), ((-1.0, -1.0), (1.0, -1.0))] {
                    let way = Vec3::new(b.0 - a.0, b.1 - a.1, 0.0).normalize() * thick;
                    let [a, b] = [Vec3::new(a.0, a.1, 0.0) - way * 0.7, Vec3::new(b.0, b.1, 0.0) + way * 0.7];
                    let thin = Vec3::new(-way.y, way.x, 0.0);
                    let v = [a + thin, a - thin, b - thin, b + thin].map(|v| put(v.x, v.y, z));
                    self.raw([v[0], v[1], v[2]], color, [alpha; 3]);
                    self.raw([v[0], v[2], v[3]], color, [alpha; 3]);
                }
            }
        }
    }

    fn spirits(&mut self, p: &Piece, at: Vec3) {
        let gone = self.broken;
        self.broken = 0.0;
        // Those that visit her take their time; those that carry her down wind around her.
        let (many, pace, tail) = if p.mirror { (3, 0.75, 0.35) } else { (6, 1.9, 0.5) };
        for i in 0..many {
            let [a, b, c] = [0, 1, 2].map(|n| hash(p.seed ^ 0x51, i * 3 + n));
            let up = (i as f32 + 0.5 * b) / many as f32;
            let place = |t: f32| {
                let turn = if p.mirror { a * 6.28 + dart(t * pace * (0.8 + 0.4 * b), a) * if i % 2 == 0 { 1.0 } else { -1.0 } } else { up * 9.0 + t * pace * (1.0 + 0.25 * b) };
                let (s, co) = turn.sin_cos();
                let r = 0.44 + 0.18 * c + 0.3 * gone * gone;
                at + Vec3::new(co * r, 0.3 + (0.95 - 0.25 * s.max(0.0)) * up + 0.09 * (t * (1.5 + a) + c * 20.0).sin() + 0.35 * gone * gone, s * r * 0.6)
            };
            // They come out of a spark and go back into one.
            let here = smooth((p.t - 0.1) / 0.35) * (1.0 - smooth((gone - 0.15) / 0.4));
            self.spirit(place, p.t, &Soul::hers(i), (0.044 + 0.012 * c) * here, tail * here, at + Vec3::Y * 1.35, here.sqrt());
            let spark = (1.0 - (p.t - 0.2).abs() / 0.3).max(1.0 - (gone - 0.45).abs() / 0.4).max(0.0);
            self.star(place(p.t) + Vec3::Z * 0.02, 0.17 * spark, a, spark);
        }
    }

    /// A small living light: a drop with ears, wings and a face, and where it has just been behind it. `look`: what it
    /// looks at when it stays in one place.
    pub(crate) fn spirit(&mut self, place: impl Fn(f32) -> Vec3, t: f32, who: &Soul, r: f32, tail: f32, look: Vec3, light: f32) -> Drop {
        const INK: Vec3 = Vec3::new(0.01, 0.03, 0.16);
        if light <= 0.01 {
            return Drop::default();
        }
        let (color, own) = (who.color, who.own);
        let at = place(t);
        let speed = ((at - place(t - 0.05)) / 0.05).with_z(0.0);
        let hurry = smooth(speed.length() / 0.9);
        // Where it has just been.
        const TAIL: usize = 9;
        let was: [Vec3; TAIL + 1] = std::array::from_fn(|i| place(t - tail * i as f32 / TAIL as f32) - Vec3::Z * 0.004);
        for i in 0..TAIL {
            let along = (was[i] - was[i + 1]).with_z(0.0).normalize_or_zero();
            let side = Vec3::new(-along.y, along.x, 0.0) * r;
            let [(a, w), (b, w2)] = [i, i + 1].map(|i| { let k = 1.0 - i as f32 / TAIL as f32; (0.8 * light * k, side * 0.7 * k) });
            for s in [-1.0, 1.0] {
                self.raw([was[i], was[i] + w * s, was[i + 1]], color.lerp(LIGHT, 0.45), [a, 0.0, b]);
                self.raw([was[i] + w * s, was[i + 1] + w2 * s, was[i + 1]], color.lerp(LIGHT, 0.45), [0.0, 0.0, b]);
            }
        }
        let beat = 1.0 + 0.05 * (t * 5.0 + own * 30.0).sin();
        self.glow(at - Vec3::Z * 0.003, r * 3.0 * beat, color.lerp(LIGHT, 0.25), 0.42 * light);
        // It leans into its way, and gets longer with its speed.
        let lean = (speed.x * 0.55).clamp(-0.7, 0.7) + 0.12 * (t * 2.1 + own * 20.0).sin();
        let shape = Drop { at, lean: lean.sin_cos(), wide: r * (1.0 - 0.10 * hurry) / beat, tall: r * (1.0 + 0.16 * hurry) * beat };
        let put = |x: f32, y: f32, z: f32| shape.put(x, y, z);
        // Wings of thin ice behind it.
        let flap = (t * (9.0 + 16.0 * hurry) + own * 9.0).sin();
        for s in [-1.0f32, 1.0].into_iter().filter(|_| !who.asleep) {
            for (up, long) in [(0.55 + 0.35 * flap, 1.75), (-0.35 + 0.22 * flap, 1.2)] {
                let (us, uc) = f32::sin_cos(up);
                let wing = |x: f32, y: f32| put(s * (0.55 + (x * uc - y * us) * long), 0.05 + (x * us + y * uc) * long, -0.002);
                let v = [wing(0.0, 0.0), wing(0.55, 0.26), wing(1.0, 0.05), wing(0.5, -0.17)];
                for v in [[v[0], v[1], v[2]], [v[0], v[2], v[3]]] {
                    self.blend(v, [color.lerp(LIGHT, 0.15), color.lerp(LIGHT, 0.6), LIGHT.lerp(color, who.deep - 0.10)], [0.9 * light, 0.6 * light, 0.95 * light]);
                }
            }
        }
        // The drop: its outline from the feet around, with two ears. Light inside, its own colour at the rim.
        const SIDES: usize = 20;
        let edge: [(f32, f32); SIDES] = std::array::from_fn(|i| {
            let (s, c) = around(i, SIDES, 0.0);
            let ear = match i { _ if !who.ears => 1.0, 8 | 12 => 1.62, 7 | 9 | 11 | 13 => 1.06, _ => 1.0 };
            // Down to a small point that trails.
            let point = if i == 0 { 1.45 } else { 1.0 };
            (s * ear * (0.94 + 0.06 * c.abs()) - f32::from(i == 0) * 0.25 * (t * 4.0 + own * 9.0).sin(), -c * ear * point)
        });
        for i in 0..SIDES {
            let [a, b] = [edge[i], edge[(i + 1) % SIDES]];
            let ring = |k: f32, z: f32| [put(a.0 * k, a.1 * k, z), put(b.0 * k, b.1 * k, z)];
            let (inner, outer, haze) = (ring(0.62, 0.0), ring(1.0, 0.0), ring(1.22, 0.0));
            let pale = LIGHT.lerp(color, who.deep);
            self.blend([put(0.0, 0.1, 0.0), inner[0], inner[1]], [Vec3::ONE, pale, pale], [light; 3]);
            self.blend([inner[0], outer[0], outer[1]], [pale, color, color], [light, 0.9 * light, 0.9 * light]);
            self.blend([inner[0], outer[1], inner[1]], [pale, color, pale], [light, 0.9 * light, light]);
            self.raw([outer[0], haze[0], outer[1]], color, [0.6 * light, 0.0, 0.6 * light]);
            self.raw([outer[1], haze[0], haze[1]], color, [0.6 * light, 0.0, 0.0]);
        }
        // Its face: ahead when it hurries, at her when it stays. It blinks, and now and then it is only happy.
        let to = ((look - at).with_z(0.0) * 3.0).clamp_length_max(1.0) * (1.0 - hurry) + (speed * 1.2).clamp_length_max(1.0) * hurry;
        let (fx, fy) = (0.24 * to.x, 0.05 + 0.16 * to.y);
        let clock = t + own * 7.0;
        let happy = who.happy || (clock * (0.31 + 0.1 * own)).fract() < 0.28;
        let open = if (clock * 0.43).fract() < 0.05 { 0.12 } else { 1.0 };
        for s in [-1.0f32, 1.0] {
            let (x, y) = (fx + 0.33 * s, fy);
            if who.asleep {
                let v = [put(x - 0.2, y + 0.03, 0.003), put(x, y - 0.14, 0.003), put(x + 0.2, y + 0.03, 0.003), put(x, y - 0.03, 0.003)];
                self.raw([v[0], v[1], v[3]], INK, [0.95 * light; 3]);
                self.raw([v[1], v[2], v[3]], INK, [0.95 * light; 3]);
            } else if happy {
                for k in [-1.0f32, 1.0] {
                    let v = [put(x + 0.2 * k, y - 0.10, 0.003), put(x, y + 0.17, 0.003), put(x, y + 0.02, 0.003)];
                    self.raw(v, INK, [0.95 * light; 3]);
                }
            } else {
                for i in 0..8 {
                    let [(s, c), (s2, c2)] = [around(i, 8, 0.0), around(i + 1, 8, 0.0)];
                    self.raw([put(x, y, 0.003), put(x + 0.15 * c, y + 0.25 * s * open, 0.003), put(x + 0.15 * c2, y + 0.25 * s2 * open, 0.003)], INK, [0.95 * light; 3]);
                }
                let shine = [(0.0, 0.17), (0.09, 0.09), (0.0, 0.01)].map(|(dx, dy)| put(x + dx, y + dy * open, 0.004));
                self.raw(shine, Vec3::ONE, [0.95 * light; 3]);
            }
            let cheek = [(-0.13, 0.0), (0.0, 0.07), (0.13, 0.0), (0.0, -0.07)].map(|(dx, dy)| put(x + 0.2 * s + dx, y - 0.32 + dy, 0.003));
            self.raw([cheek[0], cheek[2], cheek[1]], Vec3::new(1.0, 0.32, 0.55), [0.55 * light; 3]);
            self.raw([cheek[0], cheek[3], cheek[2]], Vec3::new(1.0, 0.32, 0.55), [0.55 * light; 3]);
        }
        shape
    }

    /// The floor freezes where she passed, `back` metres of it, and thaws again. `x`: where that is on the desktop, so
    /// that each piece goes on where the last one ended.
    fn trail(&mut self, p: &Piece, at: Vec3, back: f32, older: f32, spray: f32, x: f32) {
        self.broken = 0.0;
        let ahead = if p.mirror { -1.0 } else { 1.0 };
        let far = at - Vec3::X * back * ahead;
        let fade = |t: f32| smooth(t / 0.12) * (1.0 - smooth((t - p.until * 0.6) / (p.until * 0.4 + BREAK)));
        let (new, old) = (fade(p.t), fade(p.t + older));
        let (x, x2) = (x, x - back * ahead);
        // A thin film, thick where she went and nothing at its uneven border.
        let rows = |at: Vec3, x: f32| {
            let [a, b] = [0, 1].map(|n| 0.05 * wave(21 + n, x * 13.0) + 0.05 * wave(23 + n, x * 4.1));
            [(-0.13 - a, 0.0), (-0.07, 0.68), (0.05, 0.75), (0.10 + b, 0.0)].map(|(z, thick)| (at + Vec3::new(0.0, 0.003, z), thick))
        };
        let (n, o) = (rows(at, x), rows(far, x2));
        self.matter = ICE;
        for i in 0..3 {
            self.raw([n[i].0, n[i + 1].0, o[i].0], BODY.lerp(LIGHT, 0.4), [n[i].1 * new, n[i + 1].1 * new, o[i].1 * old]);
            self.raw([n[i + 1].0, o[i + 1].0, o[i].0], BODY.lerp(LIGHT, 0.4), [n[i + 1].1 * new, o[i + 1].1 * old, o[i].1 * old]);
        }
        self.matter = 0.0;
        // The cuts of the two blades: they come and go from one another as she pushes.
        for s in [-1.0f32, 1.0] {
            let line = |at: Vec3, x: f32| at + Vec3::new(0.0, 0.006, -0.01 + 0.03 * s + 0.045 * (x * 4.2 + 1.3 * s).sin());
            let (c, d, w) = (line(at, x), line(far, x2), Vec3::Z * 0.012);
            self.raw([c - w, c + w, d + w], LIGHT, [0.9 * new, 0.9 * new, 0.9 * old]);
            self.raw([c - w, d + w, d - w], LIGHT, [0.9 * new, 0.9 * old, 0.9 * old]);
        }
        // Frost stands up along the border once she is past, and sinks back.
        (self.low, self.high) = (at.y, 0.1);
        for front in [false, true] {
            let [a, b, c, d] = [0, 1, 2, 3].map(|n| hash(p.seed ^ 0xF05, u32::from(front) * 4 + n));
            if d < 0.35 {
                continue;
            }
            let grow = sprout(p.t - 0.05 - 0.12 * a) * (1.0 - smooth((p.t - p.until * 0.8 - 0.3 * b) / 0.55));
            let base = far.lerp(at, b) + Vec3::Z * if front { 0.08 + 0.03 * a } else { -0.12 - 0.05 * a };
            // A few needles out of one root, leaning after her.
            for i in 0..4 {
                let q = hash(p.seed ^ 0xF06, i + 4 * u32::from(front));
                let long = (0.025 + 0.02 * q + if d > 0.75 { 0.07 } else { 0.02 } * c) * grow * if front { 0.7 } else { 1.0 };
                if long > 0.008 {
                    let tip = Vec3::new((i as f32 - 1.5) * 0.5 + 0.3 * (q - 0.5) + 0.25 * ahead, 1.0, 0.0).normalize() * long;
                    self.prism(base, base + tip, 0.003 + 0.08 * long, 0.0, 4, Vec3::X, 1.0, 1.0);
                }
            }
        }
        // What her blades throw up: a little behind her, a wall of it ahead when she brakes.
        for i in 0..(5.0 + 24.0 * spray) as u32 {
            let [a, b, c, d] = [0, 1, 2, 3].map(|n| hash(p.seed ^ 0x77, i * 4 + n));
            let t = p.t - 0.05 * a;
            let life = t / (0.28 + 0.36 * b);
            if (0.0..1.0).contains(&life) {
                let v = Vec3::new(ahead * ((1.25 * c + 0.1) * spray - 0.45 * (1.0 - spray) * c), 0.45 + (0.35 + 1.4 * spray) * d, 0.5 * (a - 0.35));
                let q = at + Vec3::new(-ahead * back * a, 0.012, 0.16 * (b - 0.4)) + v * t - Vec3::Y * 2.3 * t * t;
                if q.y > at.y {
                    self.speck(q, (v - Vec3::Y * 4.6 * t) * 0.02, 0.006 + 0.013 * a * a, 0.95 * (1.0 - life));
                }
            }
        }
        let k = p.t / 0.75;
        if k < 1.0 {
            let soft = (0.10 + 0.14 * spray) * (1.0 - k) * smooth(k * 6.0);
            self.puff(at + Vec3::new(ahead * 0.35 * spray * k, 0.04 + (0.05 + 0.13 * spray) * k, 0.05), Vec3::new(0.12 + 0.2 * k, 0.04 + (0.05 + 0.12 * spray) * k, 1.0), soft);
        }
        let [a, b] = [hash(p.seed, 3), hash(p.seed, 4)];
        let shine = (std::f32::consts::PI * (p.t / p.until).clamp(0.0, 1.0)).sin() * (0.5 + 0.5 * (p.t * 15.0 + a * 20.0).sin());
        if a > 0.5 {
            self.star(at + Vec3::new((b - 0.5) * 0.24, 0.03 + 0.1 * b * p.t, 0.1), 0.04, b, shine * 0.9);
        }
    }

    // ---------------------------------------------------------------------------- the soldiers

    fn soldier(&mut self, p: &Piece, at: Vec3, act: Act, met: f32, library: &Library) {
        let (first, then, turns) = match act {
            Act::Step => ("s_step", "s_proud", met + 0.35),
            Act::Leap => ("s_leap", "s_thumb", met + 0.22),
            Act::Catch => ("s_catch", "s_proud", met + 1.75),
        };
        let (Some(a), Some(b)) = (library.turns(first), library.turns(then)) else { return };
        let k = smooth((p.t - turns) / 0.4);
        let mut turn = a.0;
        turn.iter_mut().zip(b.0).for_each(|(q, to)| *q = q.slerp(to, k));
        let hips = a.1.lerp(b.1, k);
        let facing = match act {
            Act::Step => 1.15,
            Act::Leap => 1.2 - 0.8 * k,
            Act::Catch => 1.25 - 0.75 * k,
        } * if p.mirror { -1.0 } else { 1.0 };
        let bones = skeleton(&turn, hips, Quat::from_rotation_y(facing));

        let base = if act == Act::Leap {
            // His back is what she steps on, wherever the rest of him is, and her kick sends him down. In pieces he floats.
            let over = (p.t - p.until).max(0.0);
            let t = p.t.min(p.until) + (1.0 - (-over * 5.0).exp()) * 0.1;
            let after = (t - met).max(0.0);
            let fall = fallen(t - met);
            let back = (bones[SPINE].0 + bones[UPPER].0) * 0.5 + Vec3::Y * 0.11;
            let side = if p.mirror { 1.0 } else { -1.0 };
            at - back - Vec3::Y * fall + Vec3::X * side * (0.16 * (met - p.t).max(0.0) + 0.3 * after)
        } else {
            // Her weight, for a moment.
            let after = (p.t - met).max(0.0);
            let dip = 0.05 * (-after * 6.0).exp() * (after * 14.0).sin();
            // Those who catch her stand behind her.
            let back = Vec3::NEG_Z * if act == Act::Catch { 0.3 } else { 0.0 };
            at + back - Vec3::Y * dip - Vec3::Y * bones[L_FOOT].0.y.min(bones[R_FOOT].0.y) + Vec3::Y * 0.09
        };
        let bones = bones.map(|(q, r)| (base + q, r));
        let low = bones.iter().map(|b| b.0.y).fold(f32::MAX, f32::min);
        let high = bones.iter().map(|b| b.0.y).fold(f32::MIN, f32::max);
        (self.low, self.high, self.middle) = (low, high - low + 0.2, bones[SPINE].0);
        self.figure(&bones, k);
        if act != Act::Leap {
            self.cast(p, Vec3::new(bones[SPINE].0.x, at.y, bones[SPINE].0.z), 0.6);
            self.mist(p, Vec3::new(bones[SPINE].0.x, at.y, 0.0), 0.8, 9);
        }
        self.dust(p, bones[SPINE].0, 0.8, (high - low).max(0.7), 26);
    }

    /// A young man in a track suit, cut out of ice: hair standing up, sharp eyes, a good smile.
    fn figure(&mut self, bones: &[(Vec3, Quat); 20], smile: f32) {
        let p = |b: usize, x: f32, y: f32, z: f32| bones[b].0 + bones[b].1 * Vec3::new(x, y, z);
        let x = |b: usize| bones[b].1 * Vec3::X;
        let clear = 1.0;
        // Trunk: hips, waist, chest, and the open collar.
        self.prism(p(HIPS, 0.0, -0.09, 0.0), p(HIPS, 0.0, 0.08, 0.0), 0.125, 0.14, 6, x(HIPS), 0.68, clear);
        self.prism(p(HIPS, 0.0, 0.05, 0.0), p(CHEST, 0.0, 0.04, 0.005), 0.15, 0.155, 6, x(SPINE), 0.68, clear);
        self.prism(p(CHEST, 0.0, 0.03, 0.005), p(UPPER, 0.0, 0.11, -0.005), 0.16, 0.17, 6, x(CHEST), 0.66, clear);
        self.prism(p(UPPER, 0.0, 0.1, -0.005), p(UPPER, 0.0, 0.17, -0.01), 0.16, 0.075, 6, x(UPPER), 0.7, clear);
        self.prism(p(NECK, 0.0, -0.05, 0.0), p(NECK, 0.0, 0.035, 0.005), 0.085, 0.07, 6, x(NECK), 0.9, clear);
        for (upper, lower, end, foot) in [(L_LEG, L_KNEE, L_FOOT, L_TOES), (R_LEG, R_KNEE, R_FOOT, R_TOES)] {
            self.prism(p(upper, 0.0, 0.02, 0.0), p(lower, 0.0, 0.0, 0.0), 0.093, 0.066, 6, x(upper), 0.95, clear);
            self.prism(p(lower, 0.0, 0.03, 0.0), p(end, 0.0, 0.0, 0.0), 0.07, 0.056, 6, x(lower), 0.95, clear);
            self.prism(p(end, 0.0, -0.035, -0.07), p(foot, 0.0, -0.005, 0.1), 0.058, 0.042, 6, x(end), 0.9, clear);
        }
        for (s, upper, lower, end) in [(1.0, L_ARM, L_ELBOW, L_HAND), (-1.0, R_ARM, R_ELBOW, R_HAND)] {
            self.prism(p(upper, -0.02 * s, 0.0, 0.0), p(lower, 0.0, 0.0, 0.0), 0.068, 0.05, 6, bones[upper].1 * Vec3::Z, 1.0, clear);
            self.prism(p(lower, -0.02 * s, 0.0, 0.0), p(end, -0.01 * s, 0.0, 0.0), 0.054, 0.042, 6, bones[lower].1 * Vec3::Z, 1.0, clear);
            self.prism(p(end, 0.0, 0.0, 0.0), p(end, 0.09 * s, -0.012, 0.0), 0.038, 0.042, 5, bones[end].1 * Vec3::Z, 0.75, clear);
            // The thumb: up when he is pleased.
            let up = 0.03 + 0.055 * smile * f32::from(s < 0.0);
            self.prism(p(end, 0.045 * s, -0.005, 0.02), p(end, 0.05 * s, 0.0, 0.03 + up), 0.02, 0.014, 5, x(end), 1.0, clear);
            // The stripe down his sleeve.
            for (a, b, r) in [(upper, lower, 0.062), (lower, end, 0.05)] {
                let up = Vec3::Y * r;
                let v = [(a, 0.012), (a, -0.012)].map(|(bone, z)| p(bone, 0.0, up.y, z));
                let w = [(b, -0.012), (b, 0.012)].map(|(bone, z)| bones[bone].0 + bones[a].1 * Vec3::new(0.0, up.y * 0.86, z));
                self.put([v[0], v[1], w[0]], LIGHT, 0.95);
                self.put([v[0], w[0], w[1]], LIGHT, 0.95);
            }
        }
        // The zip of the jacket.
        let zip = [p(UPPER, 0.0, 0.13, 0.115), p(CHEST, 0.0, 0.03, 0.118), p(HIPS, 0.0, 0.06, 0.112)];
        for w in zip.windows(2) {
            let side = x(CHEST) * 0.008;
            self.put([w[0] - side, w[1] - side, w[1] + side], LIGHT, 0.95);
            self.put([w[0] - side, w[1] + side, w[0] + side], LIGHT, 0.95);
        }
        self.head(&bones[HEAD], smile);
    }

    fn head(&mut self, bone: &(Vec3, Quat), smile: f32) {
        let p = |x: f32, y: f32, z: f32| bone.0 + bone.1 * Vec3::new(x, y, z);
        let side = bone.1 * Vec3::X;
        self.prism(p(0.0, -0.035, 0.03), p(0.0, 0.05, 0.015), 0.045, 0.098, 8, side, 1.0, 1.15);
        self.prism(p(0.0, 0.05, 0.015), p(0.0, 0.14, 0.005), 0.098, 0.104, 8, side, 1.0, 1.15);
        self.prism(p(0.0, 0.14, 0.005), p(0.0, 0.21, -0.01), 0.106, 0.055, 8, side, 1.0, 1.0);
        // Hair combed back and up, in points.
        for (x, y, z, dx, dy, dz, r) in [
            (0.0, 0.17, 0.07, 0.0, 0.11, 0.01, 0.04), (0.05, 0.165, 0.06, 0.035, 0.105, -0.01, 0.038), (-0.05, 0.165, 0.06, -0.035, 0.105, -0.01, 0.038),
            (0.025, 0.19, 0.01, 0.02, 0.11, -0.05, 0.04), (-0.03, 0.19, 0.01, -0.025, 0.115, -0.045, 0.04), (0.08, 0.14, 0.02, 0.07, 0.07, -0.03, 0.036),
            (-0.08, 0.14, 0.02, -0.07, 0.07, -0.03, 0.036), (0.05, 0.15, -0.06, 0.04, 0.07, -0.09, 0.042), (-0.05, 0.15, -0.06, -0.04, 0.07, -0.09, 0.042),
            (0.0, 0.1, -0.09, 0.0, 0.0, -0.08, 0.045), (0.085, 0.09, -0.03, 0.045, -0.02, -0.05, 0.034), (-0.085, 0.09, -0.03, -0.045, -0.02, -0.05, 0.034),
        ] {
            self.prism(p(x, y, z), p(x + dx, y + dy, z + dz), r, 0.0, 5, side, 1.0, 1.0);
        }
        // His face, only from the front.
        if (bone.1 * Vec3::Z).z < 0.1 {
            return;
        }
        let ink = Vec3::new(0.02, 0.12, 0.34);
        for s in [-1.0f32, 1.0] {
            let q = |x: f32, y: f32| p(x * s, y, 0.119 - 0.35 * x.abs());
            let happy = smile * 0.012;
            self.put([q(0.018, 0.066 + happy), q(0.06, 0.078), q(0.054, 0.056 + happy * 1.4)], ink, 0.95);
            self.put([q(0.018, 0.066 + happy), q(0.054, 0.056 + happy * 1.4), q(0.03, 0.052 + happy * 1.6)], ink, 0.95);
            self.put([q(0.014, 0.088), q(0.066, 0.104), q(0.064, 0.094)], ink, 0.9);
        }
        let mouth = |x: f32, y: f32| p(x, y, 0.103 - 0.3 * x.abs());
        let (wide, deep) = (0.018 + 0.016 * smile, 0.004 + 0.022 * smile);
        self.put([mouth(-wide, 0.016), mouth(0.0, 0.012 - deep), mouth(wide, 0.016)], Vec3::ONE.lerp(ink, 1.0 - smile), 0.95);
    }
}

const HIPS: usize = 0;
const SPINE: usize = 1;
const CHEST: usize = 2;
const UPPER: usize = 3;
const NECK: usize = 4;
const HEAD: usize = 5;
const L_ARM: usize = 7;
const L_ELBOW: usize = 8;
const L_HAND: usize = 9;
const R_ARM: usize = 11;
const R_ELBOW: usize = 12;
const R_HAND: usize = 13;
const L_LEG: usize = 14;
const L_KNEE: usize = 15;
const L_FOOT: usize = 16;
const R_LEG: usize = 17;
const R_KNEE: usize = 18;
const R_FOOT: usize = 19;
/// The toes are part of the foot here.
const L_TOES: usize = L_FOOT;
const R_TOES: usize = R_FOOT;

/// His bones: where they are in `motion::BONES`, whose child each is, and where on it, in metres.
const BUILD: [(usize, usize, [f32; 3]); 20] = [
    (0, 0, [0.0, 0.93, 0.0]), (9, HIPS, [0.0, 0.1, 0.0]), (10, SPINE, [0.0, 0.12, 0.0]), (11, CHEST, [0.0, 0.12, 0.0]), (12, UPPER, [0.0, 0.17, -0.01]), (13, NECK, [0.0, 0.08, 0.01]),
    (14, UPPER, [0.05, 0.1, 0.0]), (15, 6, [0.13, 0.0, 0.0]), (16, L_ARM, [0.27, 0.0, 0.0]), (17, L_ELBOW, [0.25, 0.0, 0.0]),
    (18, UPPER, [-0.05, 0.1, 0.0]), (19, 10, [-0.13, 0.0, 0.0]), (20, R_ARM, [-0.27, 0.0, 0.0]), (21, R_ELBOW, [-0.25, 0.0, 0.0]),
    (1, HIPS, [0.09, -0.04, 0.0]), (2, L_LEG, [0.0, -0.41, 0.0]), (3, L_KNEE, [0.0, -0.4, 0.0]),
    (5, HIPS, [-0.09, -0.04, 0.0]), (6, R_LEG, [0.0, -0.41, 0.0]), (7, R_KNEE, [0.0, -0.4, 0.0]),
];

fn skeleton(turns: &[Quat], hips: Vec3, facing: Quat) -> [(Vec3, Quat); 20] {
    let mut out = [(Vec3::ZERO, Quat::IDENTITY); 20];
    for (i, (bone, parent, offset)) in BUILD.into_iter().enumerate() {
        let offset = Vec3::from(offset);
        out[i] = if i == 0 {
            (facing * (offset + hips * offset.y), facing * turns[bone])
        } else {
            let (at, turn) = out[parent];
            (at + turn * offset, turn * turns[bone])
        };
    }
    out
}
