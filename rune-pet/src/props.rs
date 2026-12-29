//! What she holds and the little signs around her, drawn as light: `models/anim/props.json`.
//!
//! A shape is a list of flat strokes, `["fill", colour, alpha, points]` or `["line", colour, alpha,
//! width, closed, points]`. A clip says which shapes it brings, on which bone and when.

use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use glam::{EulerRot, Quat, Vec3};
use serde::Deserialize;
use serde_json::Value;

/// The glow around a line reaches this many half widths.
const HALO: f32 = 2.4;

#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, Pod, Zeroable)]
pub struct PropVertex {
    pub position: [f32; 3],
    /// Linear, not multiplied by its alpha.
    pub color: [f32; 4],
    /// 0 is light, drawn as it is; 1 is ice and 2 is snow, which `props.wgsl` shades.
    pub matter: f32,
}

#[derive(Default)]
pub struct Shapes(HashMap<String, Vec<PropVertex>>);

/// `[time, ...values]`, eased from one to the next.
pub type Keys<const N: usize> = Vec<[f32; N]>;

pub fn at_time<const N: usize>(keys: &Keys<N>, t: f32) -> [f32; N] {
    let Some(first) = keys.first() else { return [0.0; N] };
    let i = keys.iter().rposition(|k| k[0] <= t).unwrap_or(0);
    let (a, b) = (keys[i], keys.get(i + 1).copied().unwrap_or(keys[i]));
    if t <= first[0] || a[0] == b[0] {
        return a;
    }
    let k = ((t - a[0]) / (b[0] - a[0])).clamp(0.0, 1.0);
    let k = k * k * (3.0 - 2.0 * k);
    std::array::from_fn(|n| a[n] + (b[n] - a[n]) * k)
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct Prop {
    pub shape: String,
    pub bone: String,
    /// `[time, x, y, z, size, strength]`, in metres on the bone's own axes.
    pub keys: Keys<6>,
    #[serde(default)]
    turn: Value,
    /// Degrees a second, about its own axis.
    #[serde(default)]
    spin: f32,
    /// Drawn over her even when it is behind.
    #[serde(default)]
    pub over: bool,
}

/// A cloud of light that a clip brings: ice dust, snow, breath.
#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct Cloud {
    pub kind: String,
    pub bone: String,
    pub at: [f32; 3],
    pub from: f32,
    pub until: f32,
    pub count: u32,
    pub size: f32,
}

/// One prop this frame.
#[derive(Clone, Debug)]
pub struct Shown {
    pub prop: Arc<Prop>,
    pub t: f32,
    pub weight: f32,
}

impl Shapes {
    pub fn load(dir: &Path) -> Self {
        let Ok(text) = std::fs::read(dir.join("props.json")) else { return Self::default() };
        match serde_json::from_slice::<HashMap<String, Vec<Value>>>(&text) {
            Ok(shapes) => Self(shapes.into_iter().map(|(name, strokes)| (name, mesh(&strokes))).collect()),
            Err(e) => {
                eprintln!("props.json: {e}");
                Self::default()
            }
        }
    }

    /// Adds the triangles of one prop, in the world. `bone`: place, turn and size of its bone.
    pub fn draw(&self, shown: &Shown, bone: (Vec3, Quat, f32), out: &mut Vec<PropVertex>) {
        let [_, x, y, z, size, strength] = at_time(&shown.prop.keys, shown.t);
        let strength = strength * shown.weight;
        let Some(mesh) = self.0.get(&shown.prop.shape).filter(|_| strength > 0.01 && size > 0.01) else { return };
        let (place, turn, scale) = bone;
        let middle = place + turn * Vec3::new(x, y, z) * scale;
        let turn = match shown.prop.turn.as_array().map(Vec::as_slice) {
            Some([x, y, z]) => {
                let [x, y, z] = [x, y, z].map(|v| (v.as_f64().unwrap_or(0.0) as f32).to_radians());
                turn * Quat::from_euler(EulerRot::XYZ, x, y, z)
            }
            // The camera looks straight ahead: flat to it is flat to the world.
            _ => Quat::IDENTITY,
        } * Quat::from_rotation_z((shown.prop.spin * shown.t).to_radians());
        out.extend(mesh.iter().map(|v| {
            let [r, g, b, a] = v.color;
            PropVertex { position: (middle + turn * Vec3::from(v.position) * size * scale).to_array(), color: [r, g, b, a * strength], matter: v.matter }
        }));
    }
}

pub(crate) fn linear(hex: &str) -> [f32; 3] {
    let n = u32::from_str_radix(hex.trim_start_matches('#'), 16).unwrap_or(0xFF_FFFF);
    [16, 8, 0].map(|shift| {
        let c = ((n >> shift) & 0xFF) as f32 / 255.0;
        if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) }
    })
}

fn mesh(strokes: &[Value]) -> Vec<PropVertex> {
    let mut out = Vec::new();
    for (order, stroke) in strokes.iter().enumerate() {
        let number = |i: usize| stroke[i].as_f64().unwrap_or(0.0) as f32;
        let points: Vec<[f32; 2]> = stroke.as_array().and_then(|s| s.last()).and_then(|p| serde_json::from_value(p.clone()).ok()).unwrap_or_default();
        let n = points.len();
        if n < 2 {
            continue;
        }
        let ([r, g, b], alpha, z) = (linear(stroke[1].as_str().unwrap_or("")), number(2), order as f32 * 0.0006);
        let mut push = |[x, y]: [f32; 2], fade: f32| out.push(PropVertex { position: [x, y, z], color: [r, g, b, alpha * fade], matter: 0.0 });
        if stroke[0] == "fill" {
            let middle = [0, 1].map(|c| points.iter().map(|p| p[c]).sum::<f32>() / n as f32);
            for i in 0..n {
                push(middle, 1.0);
                push(points[i], 1.0);
                push(points[(i + 1) % n], 1.0);
            }
            continue;
        }
        let (half, closed) = (number(3) * 0.5, stroke[4].as_bool().unwrap_or(false));
        let side = |i: usize, k: f32| {
            let (a, b) = if closed { (points[(i + n - 1) % n], points[(i + 1) % n]) } else { (points[i.saturating_sub(1)], points[(i + 1).min(n - 1)]) };
            let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
            let d = dx.hypot(dy).max(1e-6);
            [points[i][0] - dy / d * k * half, points[i][1] + dx / d * k * half]
        };
        for i in 0..if closed { n } else { n - 1 } {
            let j = (i + 1) % n;
            for (from, to, a, b) in [(-HALO, -1.0, 0.0, 0.3), (-1.0, 1.0, 1.0, 1.0), (1.0, HALO, 0.3, 0.0)] {
                for (at, k, fade) in [(i, from, a), (i, to, b), (j, from, a), (i, to, b), (j, to, b), (j, from, a)] {
                    push(side(at, k), fade);
                }
            }
        }
    }
    out
}
