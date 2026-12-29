//! Her ice: what grows on the desktop while she climbs, falls and skates, and breaks into light when it has served.
//!
//! Every piece stands at a place of the desktop, in pixels, and is drawn from its own age. Nothing of this is
//! kept, stepped or drawn while there is no piece. The pieces join the triangles of `props.rs`, in one draw.

use glam::{Quat, Vec3};

use crate::motion::Library;
use crate::props::{Cloud, PropVertex};

/// What `props.wgsl` makes of a triangle.
const ICE: f32 = 1.0;
const SNOW: f32 = 2.0;
/// How long a piece takes to grow and to fall apart.
const GROW: f32 = 0.3;
const BREAK: f32 = 0.85;
/// The soldiers leap and fall at this, in metres a second a second: ice is light.
const FLOAT: f32 = 6.0;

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
    /// A piece of the ramp, `slope` in radians.
    Slab { slope: f32 },
    /// Where she lands softly.
    Snow,
    /// A flower of ice under a hard landing.
    Shield,
    /// Along the edge she sits on.
    Frost,
    /// Small lights that keep her company.
    Spirits,
    /// What her skates leave on the floor.
    Trail,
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
    /// Pixels from `at` up, for the pillar and the frost.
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

    /// Something of it is on its way. Frost that has grown only glitters, for as long as she sits there.
    pub fn moves(&self) -> bool {
        self.has(|p| p.shape != Shape::Frost || p.t < 6.0 || p.t > p.until)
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
                Shape::Spirits => (1.0, 1.9, 0.2),
                Shape::Snow | Shape::Shield => (2.1, 1.4, 0.7),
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
        for p in self.pieces.iter().filter(|p| p.t >= 0.0 && (p.shape == Shape::Frost) == frost) {
            work.piece(p, place, library);
        }
        // Far ones first: they all let light through.
        work.tris.sort_by(|a, b| a.0.total_cmp(&b.0));
        out.extend(work.tris.iter().flat_map(|t| t.1));
    }
}

/// The blades under her boots.
pub fn skates(feet: [(Vec3, Quat, f32); 2], strength: f32, out: &mut Vec<PropVertex>) {
    let mut work = Work { alpha: strength, ..Work::default() };
    for (at, turn, scale) in feet {
        let p = |x: f32, y: f32, z: f32| at + turn * Vec3::new(x, y, z) * scale;
        let profile = [(-0.09, -0.075), (-0.1, -0.108), (0.13, -0.108), (0.165, -0.085), (0.15, -0.065)];
        for x in [-0.008f32, 0.008] {
            for i in 1..profile.len() - 1 {
                let v = [profile[0], profile[i], profile[i + 1]].map(|(z, y)| p(x, y, z));
                work.tri(if x > 0.0 { v } else { [v[0], v[2], v[1]] }, 0.9);
            }
        }
        for w in profile.windows(2) {
            let [a, b] = [w[0], w[1]];
            work.quad([p(-0.008, a.1, a.0), p(0.008, a.1, a.0), p(0.008, b.1, b.0), p(-0.008, b.1, b.0)], 1.0);
        }
    }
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
                let (s, co) = (turn + t * (0.25 + 0.3 * y) * if z > 0.5 { 1.0 } else { -1.0 }).sin_cos();
                let r = c.size * (0.55 + 0.45 * w);
                let at = middle + Vec3::new(co * r, c.size * 0.55 * (t * (0.4 + 0.3 * z) + y * 20.0).sin(), s * r * 0.55);
                let light = ends * (0.75 + 0.25 * (t * 2.2 + x * 30.0).sin());
                work.glow(at, 0.06 + 0.03 * y, BODY.lerp(LIGHT, 0.4), light * 0.55);
                work.glow(at, 0.022, Vec3::ONE, light);
            }
            _ => {}
        }
    }
    out.extend(work.tris.iter().flat_map(|t| t.1));
}

// -------------------------------------------------------------------------------- building

const DEEP: Vec3 = Vec3::new(0.035, 0.17, 0.52);
const BODY: Vec3 = Vec3::new(0.17, 0.51, 0.90);
const LIGHT: Vec3 = Vec3::new(0.82, 0.95, 1.0);
const MIST: Vec3 = Vec3::new(0.70, 0.88, 1.0);

struct Work {
    tris: Vec<(f32, [PropVertex; 3])>,
    alpha: f32,
    grown: f32,
    broken: f32,
    /// Of the piece being built: bottom, height and middle, for the way it grows and breaks.
    low: f32,
    high: f32,
    middle: Vec3,
    seed: u32,
    matter: f32,
}

impl Default for Work {
    fn default() -> Self {
        Self { tris: Vec::new(), alpha: 1.0, grown: 1.0, broken: 0.0, low: 0.0, high: 1.0, middle: Vec3::ZERO, seed: 1, matter: 0.0 }
    }
}

fn smooth(x: f32) -> f32 {
    let x = x.clamp(0.0, 1.0);
    x * x * (3.0 - 2.0 * x)
}

/// How far a soldier is under the place where she steps on him, so long before or after it.
fn fallen(t: f32) -> f32 {
    0.5 * FLOAT * t * t + 0.7 * t.max(0.0)
}

/// A number in 0..1 that is always the same for the same two.
fn hash(seed: u32, i: u32) -> f32 {
    let mut h = seed ^ i.wrapping_mul(0x9E37_79B9);
    h = (h ^ (h >> 16)).wrapping_mul(0x45D9_F3B);
    h = (h ^ (h >> 16)).wrapping_mul(0x45D9_F3B);
    ((h ^ (h >> 16)) >> 8) as f32 / (1u32 << 24) as f32
}

fn around(i: usize, sides: usize, turn: f32) -> (f32, f32) {
    (std::f32::consts::TAU * (i as f32 + turn) / sides as f32).sin_cos()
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
            let shift = away * (1.0 - (-b * 2.6).exp()) - Vec3::Y * 0.75 * b * b;
            v = v.map(|p| middle + shift + turn * (p - middle) * (1.0 - b).max(0.0).powf(0.7) * (0.6 + 0.4 * (1.0 - b)));
            alpha *= (1.0 - b).powf(0.8);
        }
        self.raw(v, color, [alpha; 3]);
    }

    fn raw(&mut self, v: [Vec3; 3], color: Vec3, alpha: [f32; 3]) {
        if alpha.iter().all(|a| *a * self.alpha < 0.01) {
            return;
        }
        let depth = v[0].z + v[1].z + v[2].z;
        let vertex = |i: usize| PropVertex { position: v[i].to_array(), color: [color.x, color.y, color.z, (alpha[i] * self.alpha).min(1.0)], matter: self.matter };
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
    fn glow(&mut self, at: Vec3, r: f32, color: Vec3, alpha: f32) {
        for i in 0..10 {
            let [(s, c), (s2, c2)] = [around(i, 10, 0.0), around(i + 1, 10, 0.0)];
            self.raw([at, at + Vec3::new(c, s, 0.0) * r, at + Vec3::new(c2, s2, 0.0) * r], color, [alpha, 0.0, 0.0]);
        }
    }

    fn star(&mut self, at: Vec3, r: f32, turn: f32, alpha: f32) {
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

    fn piece(&mut self, p: &Piece, place: &Place, library: &Library) {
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
            Shape::Slab { slope } => self.slab(p, at, slope),
            Shape::Snow => self.snow(p, at),
            Shape::Shield => self.shield(p, at),
            Shape::Frost => self.frost(p, at, place.k),
            Shape::Spirits => self.spirits(p, at),
            Shape::Trail => self.trail(p, at),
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
            for i in 0..14 {
                let [(s, c), (s2, c2)] = [around(i, 14, 0.0), around(i + 1, 14, 0.0)];
                self.raw([q, q + Vec3::new(c, s, 0.0) * r, q + Vec3::new(c2, s2, 0.0) * r], MIST, [soft, 0.0, 0.0]);
            }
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

    fn slab(&mut self, p: &Piece, at: Vec3, slope: f32) {
        (self.low, self.high) = (at.y - 0.2, 0.2);
        let along = Vec3::new(slope.cos(), slope.sin(), 0.0) * if p.mirror { Vec3::new(-1.0, 1.0, 1.0) } else { Vec3::ONE };
        let half = along * 0.2;
        let ring = |w: Vec3, y: f32, z: f32| at + w + Vec3::new(0.0, y, z);
        let deep = 0.07 + 0.07 * hash(p.seed, 5);
        for (z0, z1, y0, y1) in [(0.26, -0.3, 0.0, 0.0), (-0.3, -0.12, 0.0, -deep), (-0.12, 0.2, -deep, -deep * 0.8), (0.2, 0.26, -deep * 0.8, 0.0)] {
            let v = [ring(-half, y0, z0), ring(half, y0, z0), ring(half, y1, z1), ring(-half, y1, z1)];
            if p.mirror { self.quad([v[1], v[0], v[3], v[2]], 0.95) } else { self.quad(v, 0.95) }
        }
        if hash(p.seed, 9) > 0.45 {
            let x = (hash(p.seed, 10) - 0.5) * 0.3;
            let base = at + along * x - Vec3::Y * deep;
            self.prism(base - Vec3::Y * (0.12 + 0.2 * hash(p.seed, 11)), base + Vec3::Y * 0.03, 0.0, 0.05, 5, Vec3::X, 1.0, 0.9);
        }
        self.dust(p, at, 0.4, 0.2, 4);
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
                let v = Vec3::new((a - 0.5) * 3.0, 1.2 + 1.9 * b, 0.4 * c);
                let q = at + Vec3::new((a - 0.5) * 0.9, 0.12, 0.15) + v * hit - Vec3::Y * 2.4 * hit * hit;
                if q.y > at.y {
                    if i % 4 == 0 {
                        self.star(q, 0.03 + 0.04 * d, a + hit, 0.9 * (1.0 - hit / 1.3));
                    } else {
                        self.glow(q, 0.016 + 0.05 * d * d, Vec3::ONE, 0.95 * (1.0 - hit / 1.3));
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

    fn spirits(&mut self, p: &Piece, at: Vec3) {
        let here = smooth(p.t / 0.7) * (1.0 - self.broken);
        self.broken = 0.0;
        const COLOR: [Vec3; 3] = [Vec3::new(0.42, 0.80, 1.0), Vec3::new(0.72, 0.66, 1.0), Vec3::new(0.62, 1.0, 0.92)];
        let many = if p.mirror { 3 } else { 6 };
        for i in 0..many {
            let [a, b, c] = [0, 1, 2].map(|n| hash(p.seed ^ 0x51, i * 3 + n));
            // Each on its own ring around her, with a short tail.
            let place = |t: f32| {
                let (s, co) = (a * 6.28 + t * (0.9 + 0.7 * b) * if i % 2 == 0 { 1.0 } else { -1.0 }).sin_cos();
                let r = 0.42 + 0.22 * c;
                at + Vec3::new(co * r, 0.35 + 0.95 * b + 0.12 * (t * (1.1 + a) + c * 20.0).sin(), s * r * 0.6)
            };
            let beat = 0.78 + 0.22 * (p.t * 2.6 + a * 30.0).sin();
            let color = COLOR[i as usize % 3];
            for tail in 1..7 {
                self.glow(place(p.t - tail as f32 * 0.05), 0.034 * (1.0 - tail as f32 / 8.0), color, here * 0.32 * (1.0 - tail as f32 / 7.0));
            }
            let q = place(p.t);
            self.glow(q, 0.115 * beat, color, here * 0.5);
            self.glow(q, 0.04, Vec3::ONE, here);
        }
    }

    fn trail(&mut self, p: &Piece, at: Vec3) {
        let fade = (1.0 - self.broken) * smooth(p.t / 0.1);
        self.broken = 0.0;
        let lean = 0.05 * (hash(p.seed, 1) - 0.5);
        for z in [-0.04f32, 0.07] {
            let (a, b) = (Vec3::new(-0.13, 0.012 + lean * 0.1, z), Vec3::new(0.13, 0.012, z + lean));
            let w = Vec3::new(0.0, 0.009, 0.014);
            self.raw([at + a - w, at + b - w, at + b + w], LIGHT, [0.7 * fade, 0.7 * fade, 0.35 * fade]);
            self.raw([at + a - w, at + b + w, at + a + w], LIGHT, [0.7 * fade, 0.35 * fade, 0.35 * fade]);
        }
        let v = [Vec3::new(-0.15, 0.0, -0.12), Vec3::new(0.15, 0.0, -0.12), Vec3::new(0.15, 0.0, 0.16), Vec3::new(-0.15, 0.0, 0.16)].map(|q| at + q);
        self.raw([v[0], v[2], v[1]], BODY, [0.5 * fade; 3]);
        self.raw([v[0], v[3], v[2]], BODY, [0.5 * fade; 3]);
        let [a, b] = [hash(p.seed, 3), hash(p.seed, 4)];
        let shine = (std::f32::consts::PI * (p.t / p.until).clamp(0.0, 1.0)).sin() * (0.5 + 0.5 * (p.t * 15.0 + a * 20.0).sin());
        self.star(at + Vec3::new((a - 0.5) * 0.24, 0.03 + 0.12 * b * p.t, 0.1), 0.045, b, shine * 0.9);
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
