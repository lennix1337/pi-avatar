//! What she plays with, in the triangles of her ice: the snowball, the snow that flies off it, what sticks to her face, and
//! the sheet of a file he gave her.

use glam::{Quat, Vec3};

use super::{LIGHT, Work, around, hash, smooth};
use crate::play::parcel::Kind;
use crate::props::PropVertex;

const SHADE: Vec3 = Vec3::new(0.27, 0.45, 0.84);
const LIT: Vec3 = Vec3::new(0.80, 0.90, 1.0);
/// Around it, for it to be seen on a white page.
const RIM: Vec3 = Vec3::new(0.16, 0.34, 0.72);
const SUN: Vec3 = Vec3::new(-0.42, 0.74, 0.52);

/// A snowball this frame, in metres.
#[derive(Clone, Copy, Debug)]
pub struct Snowball {
    pub at: Vec3,
    pub r: f32,
    pub turn: f32,
    /// Pressed along `way`; below 0, drawn out along it.
    pub squash: f32,
    pub way: Vec3,
    /// How long the game has gone on without a slip: it takes on light.
    pub glow: f32,
    /// One pixel, for a soft border.
    pub pixel: f32,
    /// Round toward him, or flat on the glass.
    pub round: bool,
}

pub fn ball(b: &Snowball, clock: f32, out: &mut Vec<PropVertex>) {
    const RINGS: usize = 6;
    const SIDES: usize = 22;
    if b.r < 0.002 {
        return;
    }
    let mut w = Work::default();
    if b.glow > 0.01 {
        w.glow(b.at - Vec3::Z * 0.004, b.r * (2.1 + 0.25 * (clock * 7.0).sin()), Vec3::new(0.16, 0.55, 1.0), 0.55 * b.glow);
    }
    let across = Vec3::new(-b.way.y, b.way.x, 0.0);
    let (thin, wide) = (1.0 - b.squash, 1.0 / (1.0 - b.squash).max(0.4).sqrt());
    // A place on it, as it is turned, with the light it gets.
    let point = |ring: usize, i: usize| {
        let f = (ring as f32 / RINGS as f32 * std::f32::consts::FRAC_PI_2).sin();
        let own = (i % SIDES) as f32 / SIDES as f32 * std::f32::consts::TAU;
        // Pressed by hand: never quite round.
        let lump = 1.0 + (0.016 * (own * 3.0 + 1.0).sin() + 0.013 * (own * 5.0 + 4.0).sin() + 0.010 * (own * 8.0).sin()) * f;
        let (s, c) = (own + b.turn).sin_cos();
        let (x, y, z) = (c * f * lump, s * f * lump, (1.0 - f * f).max(0.0).sqrt());
        let dent = 0.30 * (hash(0x5B, (ring * 31 + i % SIDES) as u32) - 0.5);
        let light = Vec3::new(x, y, z).dot(SUN) + dent;
        let flat = b.way * (Vec3::new(x, y, 0.0).dot(b.way) * thin) + across * (Vec3::new(x, y, 0.0).dot(across) * wide);
        let color = SHADE.lerp(LIT, smooth(light * 1.1 + 0.42)).lerp(Vec3::ONE, smooth(light * 1.7 - 0.55));
        (b.at + (flat + Vec3::Z * if b.round { z * 0.8 } else { 0.0 }) * b.r, color.lerp(RIM, 0.55 * smooth((f - 0.86) / 0.14)))
    };
    for ring in 0..RINGS {
        for i in 0..SIDES {
            let v = [point(ring, i), point(ring + 1, i), point(ring + 1, i + 1), point(ring, i + 1)];
            w.blend([v[0].0, v[1].0, v[2].0], [v[0].1, v[1].1, v[2].1], [1.0; 3]);
            if ring > 0 {
                w.blend([v[0].0, v[2].0, v[3].0], [v[0].1, v[2].1, v[3].1], [1.0; 3]);
            }
        }
    }
    for i in 0..SIDES {
        let [p, q] = [i, i + 1].map(|i| point(RINGS, i).0);
        let [p2, q2] = [p, q].map(|v| v + (v - b.at).with_z(0.0).normalize_or_zero() * b.pixel * 1.3);
        w.raw([p, p2, q], RIM, [0.85, 0.0, 0.85]);
        w.raw([q, p2, q2], RIM, [0.85, 0.0, 0.0]);
    }
    // Grains that catch the light as it turns.
    for i in 0..5u32 {
        let [a, c, d] = [0, 1, 2].map(|n| hash(0x6A1, i * 3 + n));
        let (s, co) = (a * std::f32::consts::TAU + b.turn).sin_cos();
        let shine = ((clock * (1.0 + c) + d * 9.0 + b.turn).sin()).max(0.0).powi(8);
        if shine > 0.05 {
            w.star(b.at + Vec3::new(co, s, 0.0) * b.r * 0.75 * c.sqrt() + Vec3::Z * if b.round { b.r } else { 0.0 }, b.r * 0.34, d, shine);
        }
    }
    out.extend(w.tris.iter().flat_map(|t| t.1));
}

/// The air it leaves behind, from where it is now back to where it was.
pub fn streak(way: &[Vec3], r: f32, glow: f32, out: &mut Vec<PropVertex>) {
    let mut w = Work::default();
    let n = way.len();
    let color = Vec3::new(0.62, 0.82, 1.0).lerp(Vec3::new(0.20, 0.62, 1.0), glow);
    for i in 0..n.saturating_sub(1) {
        let along = (way[i] - way[i + 1]).normalize_or_zero();
        let side = Vec3::new(-along.y, along.x, 0.0) * r;
        let [(a, k), (b, k2)] = [i, i + 1].map(|i| { let k = 1.0 - i as f32 / (n - 1) as f32; (0.55 * k * k, 0.25 + 0.65 * k) });
        for s in [-1.0, 1.0] {
            w.raw([way[i], way[i] + side * k * s, way[i + 1]], color, [a, 0.0, b]);
            w.raw([way[i] + side * k * s, way[i + 1] + side * k2 * s, way[i + 1]], color, [0.0, 0.0, b]);
        }
    }
    out.extend(w.tris.iter().flat_map(|t| t.1));
}

/// What it throws on the floor under it: small and dark when it is near.
pub fn shadow(at: Vec3, r: f32, dark: f32, out: &mut Vec<PropVertex>) {
    let mut w = Work::default();
    for i in 0..16 {
        let [(s, c), (s2, c2)] = [around(i, 16, 0.0), around(i + 1, 16, 0.0)];
        w.raw([at, at + Vec3::new(c * r, s * r * 0.24, 0.0), at + Vec3::new(c2 * r, s2 * r * 0.24, 0.0)], Vec3::new(0.01, 0.03, 0.10), [dark, 0.0, 0.0]);
    }
    out.extend(w.tris.iter().flat_map(|t| t.1));
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Bit {
    /// A crumb of snow.
    Crumb,
    /// Fine snow, drawn out along its way.
    Powder,
    /// A flake that glitters.
    Flake,
    /// A breath of cold air.
    Mist,
}

/// `way`: metres a second. `life` from 0 to 1.
pub fn bit(kind: Bit, at: Vec3, way: Vec3, r: f32, life: f32, seed: u32, out: &mut Vec<PropVertex>) {
    let mut w = Work::default();
    let own = hash(seed, 5);
    let light = (1.0 - life).powf(0.7);
    match kind {
        Bit::Crumb => {
            let r = r * (1.0 - 0.5 * life);
            let corner = |i: usize| {
                let (s, c) = around(i % 7, 7, own + life * 3.0 * (own - 0.5));
                let far = 0.75 + 0.5 * hash(seed, i as u32 % 7);
                (Vec3::new(c, s, 0.0) * r * far, SHADE.lerp(Vec3::ONE, smooth(0.55 + 0.6 * (s * 0.8 - c * 0.5))))
            };
            for i in 0..7 {
                let [(p, a), (q, b)] = [corner(i), corner(i + 1)];
                w.blend([at, at + p, at + q], [LIT, a, b], [light; 3]);
                w.raw([at + p, at + p * 1.35, at + q], RIM, [0.5 * light, 0.0, 0.5 * light]);
                w.raw([at + q, at + p * 1.35, at + q * 1.35], RIM, [0.5 * light, 0.0, 0.0]);
            }
        }
        Bit::Powder => w.speck(at, way * 0.022, r, light * 0.95),
        Bit::Flake => w.star(at, r * 2.4, own + life * 2.0 * (own - 0.5), light * (0.65 + 0.35 * (life * 22.0 + own * 9.0).sin())),
        Bit::Mist => w.puff(at, Vec3::new(r, r * 0.8, 1.0) * (0.6 + 1.6 * life), 0.34 * (1.0 - life) * smooth(life * 8.0)),
    }
    out.extend(w.tris.iter().flat_map(|t| t.1));
}

/// Snow on her face; `left` of it, from 1 to 0.
pub fn on_face(head: (Vec3, Quat, f32), left: f32, out: &mut Vec<PropVertex>) {
    const WHERE: [(f32, f32, f32); 9] = [(0.0, 0.085, 0.040), (0.038, 0.105, 0.032), (-0.042, 0.10, 0.034), (0.055, 0.065, 0.026), (-0.055, 0.06, 0.028), (0.012, 0.045, 0.026), (-0.02, 0.135, 0.034), (0.03, 0.15, 0.028), (-0.012, 0.02, 0.018)];
    let mut w = Work::default();
    for (i, (x, y, r)) in WHERE.into_iter().enumerate() {
        // The small ones go first.
        let there = smooth((left - 0.75 * hash(0xFACE, i as u32)) * 5.0);
        if there <= 0.02 {
            continue;
        }
        let r = r * there;
        let place = |x: f32, y: f32, up: f32| head.0 + head.1 * Vec3::new(x, y, 0.118 - 6.5 * x * x - 2.2 * (y - 0.07) * (y - 0.07) + up) * head.2;
        const SIDES: usize = 12;
        let edge = |i: usize, k: f32| {
            let (s, c) = around(i % SIDES, SIDES, 0.3);
            let far = r * k * (0.8 + 0.35 * hash(0xFACE ^ (y * 900.0) as u32, (i % SIDES) as u32));
            place(x + c * far, y + s * far, if k < 1.0 { 0.016 } else { 0.0 })
        };
        let tone = |i: usize| SHADE.lerp(Vec3::ONE, smooth(0.62 + 0.5 * around(i % SIDES, SIDES, 0.3).0));
        for i in 0..SIDES {
            let v = [place(x, y, 0.022), edge(i, 0.6), edge(i + 1, 0.6), edge(i, 1.0), edge(i + 1, 1.0)];
            w.blend([v[0], v[1], v[2]], [Vec3::ONE, tone(i).lerp(Vec3::ONE, 0.5), tone(i + 1).lerp(Vec3::ONE, 0.5)], [1.0; 3]);
            w.blend([v[1], v[3], v[2]], [tone(i).lerp(Vec3::ONE, 0.5), tone(i), tone(i + 1).lerp(Vec3::ONE, 0.5)], [1.0; 3]);
            w.blend([v[2], v[3], v[4]], [tone(i + 1).lerp(Vec3::ONE, 0.5), tone(i), tone(i + 1)], [1.0; 3]);
        }
    }
    out.extend(w.tris.iter().flat_map(|t| t.1));
}

/// Flakes that go round her head when he made her dizzy.
pub fn dizzy(head: (Vec3, Quat, f32), t: f32, light: f32, out: &mut Vec<PropVertex>) {
    let mut w = Work::default();
    for i in 0..5 {
        let place = |t: f32| {
            let (s, c) = (t * 4.6 + i as f32 / 5.0 * std::f32::consts::TAU).sin_cos();
            head.0 + (head.1 * Vec3::new(0.0, 0.235, 0.0) + Vec3::new(c * 0.19, 0.018 * (t * 3.0 + i as f32).sin() - 0.035 * s, s * 0.17)) * head.2
        };
        let now = place(t);
        for n in 1..4 {
            w.glow(place(t - 0.045 * n as f32), 0.016, LIGHT, light * 0.35 * (1.0 - n as f32 / 4.0));
        }
        w.star(now, 0.05, t * 1.5 + i as f32, light);
        w.star(now, 0.032, -t * 1.5, light);
    }
    w.tris.sort_by(|a, b| a.0.total_cmp(&b.0));
    out.extend(w.tris.iter().flat_map(|t| t.1));
}

/// The sheet in her arms: `right` and `up` along it, `size` from 0 to 1.
pub fn sheet(kind: Kind, at: Vec3, right: Vec3, up: Vec3, size: f32, out: &mut Vec<PropVertex>) {
    if size < 0.02 {
        return;
    }
    const PAPER: Vec3 = Vec3::new(0.86, 0.94, 1.0);
    const LOW: Vec3 = Vec3::new(0.52, 0.70, 0.95);
    const INK: Vec3 = Vec3::new(0.06, 0.24, 0.62);
    const ICE: Vec3 = Vec3::new(0.18, 0.60, 0.98);
    const GOLD: Vec3 = Vec3::new(1.0, 0.62, 0.16);
    const LEAF: Vec3 = Vec3::new(0.16, 0.62, 0.55);
    let mut w = Work::default();
    let out_of = right.cross(up);
    let mut layer = 0.0;
    let mut fill = |points: &[(f32, f32)], colors: [Vec3; 2], alpha: f32| {
        layer += 0.0016;
        let high = points.iter().map(|p| p.1).fold(f32::MIN, f32::max);
        let low = points.iter().map(|p| p.1).fold(f32::MAX, f32::min);
        let put = |(x, y): (f32, f32)| at + (right * x + up * y) * size + out_of * layer;
        let tone = |(_, y): (f32, f32)| colors[1].lerp(colors[0], (y - low) / (high - low).max(1e-4));
        for i in 1..points.len() - 1 {
            let v = [points[0], points[i], points[i + 1]];
            w.blend(v.map(put), v.map(tone), [alpha; 3]);
        }
    };
    let bar = |x: f32, y: f32, wide: f32, tall: f32| [(x, y), (x + wide, y), (x + wide, y - tall), (x, y - tall)];
    let round = |x: f32, y: f32, r: f32| std::array::from_fn::<_, 12, _>(|i| { let (s, c) = around(i, 12, 0.0); (x + c * r, y + s * r) });
    const W: f32 = 0.125;
    const H: f32 = 0.165;
    if matches!(kind, Kind::Folder | Kind::Several) {
        let back = [(-0.165, 0.105), (-0.155, 0.125), (-0.06, 0.125), (-0.04, 0.10), (0.155, 0.10), (0.165, 0.09), (0.165, -0.11), (-0.165, -0.11)];
        fill(&back.map(|(x, y)| (x * 1.05, y * 1.06)), [INK, INK], 0.9);
        fill(&back, [ICE.lerp(INK, 0.35), ICE.lerp(INK, 0.5)], 1.0);
        fill(&bar(-0.135, 0.115, 0.27, 0.18), [Vec3::ONE, PAPER], 1.0);
        if kind == Kind::Several {
            fill(&[(-0.12, 0.135), (0.13, 0.15), (0.14, -0.02), (-0.11, -0.03)], [PAPER, LOW], 1.0);
        }
        fill(&[(-0.175, 0.065), (0.175, 0.065), (0.163, -0.112), (-0.163, -0.112)], [ICE.lerp(LIGHT, 0.45), ICE], 1.0);
        for turn in 0..3 {
            let (s, c) = (turn as f32 * std::f32::consts::FRAC_PI_3).sin_cos();
            let put = |x: f32, y: f32| (x * c - y * s, -0.022 + x * s + y * c);
            fill(&[put(-0.042, 0.005), put(0.042, 0.005), put(0.042, -0.005), put(-0.042, -0.005)], [Vec3::ONE; 2], 0.95);
        }
    } else {
        const FOLD: f32 = 0.05;
        let page = [(-W, H), (W - FOLD, H), (W, H - FOLD), (W, -H), (-W, -H)];
        fill(&page.map(|(x, y)| (x * 1.055, y * 1.04)), [INK, INK], 0.9);
        fill(&page, [Vec3::ONE, PAPER], 1.0);
        match kind {
            Kind::Picture => {
                fill(&bar(-0.1, 0.095, 0.2, 0.17), [Vec3::new(0.30, 0.68, 1.0), Vec3::new(0.72, 0.90, 1.0)], 1.0);
                fill(&round(0.052, 0.052, 0.022), [GOLD; 2], 1.0);
                fill(&[(-0.1, -0.075), (-0.045, 0.045), (0.02, -0.075)], [Vec3::ONE, LEAF], 1.0);
                fill(&[(-0.03, -0.075), (0.045, 0.015), (0.1, -0.05), (0.1, -0.075)], [Vec3::ONE, INK], 1.0);
            }
            Kind::Video => {
                fill(&bar(-0.1, 0.075, 0.2, 0.15), [INK, INK * 0.5], 1.0);
                fill(&[(-0.028, 0.042), (0.048, 0.0), (-0.028, -0.042)], [Vec3::ONE, LIGHT], 1.0);
                for i in 0..5 {
                    for y in [0.071, -0.061] {
                        fill(&bar(-0.09 + 0.04 * i as f32, y, 0.02, 0.01), [LIGHT; 2], 0.9);
                    }
                }
            }
            Kind::Audio => {
                fill(&round(-0.035, -0.055, 0.03), [ICE, INK], 1.0);
                fill(&round(0.052, -0.035, 0.03), [ICE, INK], 1.0);
                fill(&bar(-0.017, 0.07, 0.013, 0.125), [ICE, INK], 1.0);
                fill(&bar(0.069, 0.09, 0.013, 0.125), [ICE, INK], 1.0);
                fill(&[(-0.017, 0.082), (0.082, 0.105), (0.082, 0.072), (-0.017, 0.049)], [ICE; 2], 1.0);
            }
            Kind::Program => {
                for i in 0..8 {
                    let (s, c) = around(i, 8, 0.0);
                    let put = |x: f32, y: f32| (x * c - y * s, x * s + y * c);
                    fill(&[put(0.03, 0.015), put(0.078, 0.011), put(0.078, -0.011), put(0.03, -0.015)], [INK, ICE], 1.0);
                }
                fill(&round(0.0, 0.0, 0.056), [ICE, INK], 1.0);
                fill(&round(0.0, 0.0, 0.024), [PAPER; 2], 1.0);
            }
            Kind::Archive => {
                for i in 0..9 {
                    fill(&bar(if i % 2 == 0 { -0.022 } else { 0.0 }, 0.16 - 0.022 * i as f32, 0.022, 0.014), [INK, INK], 1.0);
                }
                fill(&bar(-0.03, -0.04, 0.06, 0.065), [ICE, INK], 1.0);
                fill(&bar(-0.012, -0.065, 0.024, 0.026), [PAPER; 2], 1.0);
            }
            _ => {
                fill(&bar(-0.09, 0.105, 0.09, 0.02), [ICE, INK], 1.0);
                for (i, long) in [0.18, 0.165, 0.18, 0.14, 0.175, 0.09].into_iter().enumerate() {
                    fill(&bar(-0.09, 0.055 - 0.032 * i as f32, long, 0.011), [LOW * 0.8; 2], 1.0);
                }
            }
        }
        fill(&[(W - FOLD, H), (W - FOLD, H - FOLD), (W, H - FOLD)], [LOW, LOW * 0.7], 1.0);
    }
    out.extend(w.tris.iter().flat_map(|t| t.1));
}
