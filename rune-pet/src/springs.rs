//! `VRMC_springBone` for her hair, skirt, sleeves and whatever else hangs: each bone's tip lags behind
//! the head and is pushed out of the body's spheres and capsules. A light breeze keeps it alive.

use std::ops::Range;

use glam::{Mat4, Quat, Vec3};
use serde::Deserialize;

use crate::vrm::VrmNode;

/// The simulation always advances in these steps, so 30 and 60 FPS look the same.
const STEP: f32 = 1.0 / 60.0;
/// Steps run at once when the hair appears, so it starts hanging instead of falling.
const SETTLE_STEPS: usize = 90;

/// Least gravity of hair and skirts: without it a strand that an arm lifted would stay in the air.
const FALL: f32 = 0.28;
/// The most a long strand bends at her head and at each joint after it, in radians, and how much heavier than its
/// model says it is: she falls and leaps, which the model never had to.
const ROOT_BEND: f32 = 1.92;
const BEND: f32 = 0.61;
const LONG_WEIGHT: f32 = 1.5;
/// A light breeze, in the units of the springs' gravity, and what a gust adds to it.
const HAIR_AIR: (f32, f32) = (0.07, 0.15);
const CLOTH_AIR: (f32, f32) = (0.05, 0.03);
/// Air that something passing by her pushed: how far it reaches, in metres, and how long it lasts.
const PUFF_REACH: f32 = 0.16;
const PUFF_SEC: f32 = 1.1;
const MAX_PUFFS: usize = 12;

#[derive(Clone, Debug)]
struct Joint {
    node: usize,
    /// Offset to the next joint, in this joint's space.
    tail: Vec3,
    stiffness: f32,
    drag: f32,
    /// How much more the air holds it the faster it goes, so that a whip of the head does not crack it.
    rush: f32,
    /// The most it bends from the joint before it: hair curves, it does not fold.
    bend: f32,
    gravity: Vec3,
    radius: f32,
    colliders: Range<usize>,
    /// Along its strand, so that the breeze runs from root to tip.
    phase: f32,
    /// How much of the air it takes: a tip more than a root.
    loose: f32,
    /// How much of her own way it is left behind by: a skirt goes with her, or a fall would turn it over her head.
    left: f32,
    air: (f32, f32),
}

#[derive(Clone, Copy, Debug)]
struct Puff {
    /// From the middle of her head.
    at: Vec3,
    push: Vec3,
    age: f32,
}

/// Calm most of the time, with a gust every ten or twenty seconds.
fn gust(t: f32) -> f32 {
    ((t * 0.41).sin() * (t * 0.173 + 2.0).sin() * 0.9 + 0.3 * (t * 0.97).sin() - 0.2).max(0.0).powf(1.3)
}

#[derive(Clone, Copy, Debug)]
struct Collider {
    node: usize,
    from: Vec3,
    to: Vec3,
    radius: f32,
}

/// Everything on a model that hangs and swings.
#[derive(Clone, Debug, Default)]
pub struct Springs {
    joints: Vec<Joint>,
    colliders: Vec<Collider>,
}

#[derive(Default, Debug)]
pub struct SpringState {
    /// Previous and current tip of each joint.
    tips: Vec<(Vec3, Vec3)>,
    pending: f32,
    clock: f32,
    /// The colliders in the world, this frame: start, line, one over its length squared.
    walls: Vec<(Vec3, Vec3, f32)>,
    puffs: Vec<Puff>,
    /// The middle of her head in the world, this frame.
    pub head: Vec3,
}

impl SpringState {
    /// Something passed at `at`, from the middle of her head, pushing the air with `push`.
    pub fn blow(&mut self, at: Vec3, push: Vec3) {
        if self.puffs.len() == MAX_PUFFS {
            self.puffs.remove(0);
        }
        self.puffs.push(Puff { at, push, age: 0.0 });
    }

    fn pushed(&self, at: Vec3) -> Vec3 {
        self.puffs.iter().map(|p| {
            let away = (at - self.head - p.at).truncate().length_squared() / (PUFF_REACH * PUFF_REACH);
            p.push * (-away - p.age * 3.2).exp()
        }).sum()
    }
}

impl Springs {
    /// Takes over the strands that `was` also has, as they were: they are the first ones of both. `state` has settled.
    pub fn follow(&self, state: &mut SpringState, was: &Springs, before: &SpringState) {
        let same = self.joints.iter().zip(&was.joints).take_while(|(a, b)| a.node == b.node && a.tail == b.tail).count();
        let same = same.min(state.tips.len()).min(before.tips.len());
        state.tips[..same].copy_from_slice(&before.tips[..same]);
        (state.pending, state.clock, state.puffs) = (before.pending, before.clock, before.puffs.clone());
    }

    /// Moves the loose bones of an already posed skeleton. `drift` is how far the whole window moved, and with a
    /// `floor` nothing hangs lower than that height.
    /// `turned`: bones whose resting pose is turned this frame, and by how much.
    pub fn step(&self, nodes: &[VrmNode], turned: &[(usize, Quat)], state: &mut SpringState, world: &mut [Mat4], world_rotations: &mut [Quat], dt: f32, drift: Vec3, floor: Option<f32>) {
        let fresh = state.tips.len() != self.joints.len();
        if fresh {
            state.tips = vec![(Vec3::ZERO, Vec3::ZERO); self.joints.len()];
        }
        for (joint, (a, b)) in self.joints.iter().zip(&mut state.tips) {
            *a -= drift * joint.left;
            *b -= drift * joint.left;
        }
        state.pending = (state.pending + dt).min(0.1);
        let steps = if fresh { SETTLE_STEPS } else { (state.pending / STEP + 0.01) as usize };
        if !fresh {
            state.pending -= steps as f32 * STEP;
        }
        state.walls.clear();
        state.walls.extend(self.colliders.iter().map(|c| {
            let from = world[c.node].transform_point3(c.from);
            let line = world[c.node].transform_point3(c.to) - from;
            (from, line, 1.0 / line.length_squared().max(1e-9))
        }));
        // With no step due, the pose still moved: the bones are aimed at the tips again.
        for pass in 0..steps.max(1) {
            state.clock += if steps > 0 { STEP } else { 0.0 };
            let t = state.clock;
            let gust = gust(t);
            if steps > 0 {
                state.puffs.iter_mut().for_each(|p| p.age += STEP);
                state.puffs.retain(|p| p.age < PUFF_SEC);
            }
            let mut tips = std::mem::take(&mut state.tips);
            for (joint, (previous, current)) in self.joints.iter().zip(&mut tips) {
                let r = &nodes[joint.node];
                let Some(parent) = r.parent else { continue };
                let (parent_world, parent_rotation) = (world[parent], world_rotations[parent]);
                let head = parent_world.transform_point3(r.rest_translation);
                let straight = parent_rotation * r.rest_rotation * turned.iter().find(|t| t.0 == joint.node).map_or(Quat::IDENTITY, |t| t.1);
                let scale = parent_world.x_axis.truncate().length();
                let length = (joint.tail * r.rest_scale).length() * scale;
                let axis = straight * joint.tail.normalize_or_zero();
                if fresh && pass == 0 {
                    *current = head + axis * length;
                    *previous = *current;
                }
                let mut tip = *current;
                if steps > 0 {
                    let wave = t * 1.55 - joint.phase - head.x * 4.0;
                    let breeze = joint.air.0 + joint.air.1 * gust;
                    let wind = (breeze * Vec3::new(0.45 + 0.8 * wave.sin() + 0.35 * (wave * 2.3 + 1.0).sin(), 0.35 * (wave * 1.4 + 2.0).sin(), 0.8 * (wave * 0.73 + 2.0).sin())
                        + state.pushed(head)) * joint.loose;
                    let going = *current - *previous;
                    tip += going * (1.0 - joint.drag) / (1.0 + joint.rush * going.length() / length.max(1e-4)) + (axis * joint.stiffness + joint.gravity + wind) * STEP;
                    tip = head + (tip - head).normalize_or(axis) * length;
                    for i in joint.colliders.clone() {
                        let (from, line, inverse) = state.walls[i];
                        let along = ((tip - from).dot(line) * inverse).clamp(0.0, 1.0);
                        let away = tip - (from + line * along);
                        let reach = (self.colliders[i].radius + joint.radius) * scale;
                        if away.length_squared() < reach * reach {
                            tip += away.normalize_or(axis) * (reach - away.length());
                            tip = head + (tip - head).normalize_or(axis) * length;
                        }
                    }
                    let way = (tip - head).normalize_or(axis);
                    let angle = axis.angle_between(way);
                    if angle > joint.bend {
                        let turn = Quat::from_axis_angle(axis.cross(way).normalize_or(axis.any_orthonormal_vector()), joint.bend);
                        tip = head + turn * axis * length;
                    }
                    let down = floor.map_or(f32::NEG_INFINITY, |y| y + joint.radius * scale - head.y);
                    if tip.y - head.y < down && down.abs() < length {
                        // It lies down on it, the way it was going.
                        let flat = Vec3::new(tip.x - head.x, 0.0, tip.z - head.z).normalize_or(Vec3::NEG_Z);
                        tip = head + flat * (length * length - down * down).sqrt() + Vec3::Y * down;
                    }
                    *previous = *current;
                    *current = tip;
                }
                let rotation = Quat::from_rotation_arc(axis, (tip - head).normalize_or(axis)) * straight;
                world_rotations[joint.node] = rotation;
                world[joint.node] = Mat4::from_scale_rotation_translation(r.rest_scale * scale, rotation, head);
            }
            state.tips = tips;
        }
    }
}

// ------------------------------------------------------------------------------ the extension

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpringBone {
    #[serde(default)]
    colliders: Vec<GltfCollider>,
    #[serde(default)]
    collider_groups: Vec<Group>,
    #[serde(default)]
    springs: Vec<Spring>,
}

#[derive(Deserialize)]
struct GltfCollider {
    node: usize,
    shape: Shape,
}

#[derive(Deserialize)]
struct Shape {
    sphere: Option<Sphere>,
    capsule: Option<Sphere>,
}

#[derive(Deserialize)]
struct Sphere {
    #[serde(default)]
    offset: [f32; 3],
    radius: f32,
    tail: Option<[f32; 3]>,
}

#[derive(Deserialize)]
struct Group {
    colliders: Vec<usize>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Spring {
    name: Option<String>,
    joints: Vec<GltfJoint>,
    #[serde(default)]
    collider_groups: Vec<usize>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GltfJoint {
    node: usize,
    #[serde(default)]
    hit_radius: f32,
    #[serde(default = "one")]
    stiffness: f32,
    #[serde(default)]
    gravity_power: f32,
    #[serde(default = "down")]
    gravity_dir: [f32; 3],
    #[serde(default = "half")]
    drag_force: f32,
}

fn one() -> f32 {
    1.0
}

fn half() -> f32 {
    0.5
}

fn down() -> [f32; 3] {
    [0.0, -1.0, 0.0]
}

impl SpringBone {
    /// `offset` is a node's rest translation; joints on nodes that do not exist are left out.
    pub fn hanging(&self, offset: impl Fn(usize) -> Option<Vec3>) -> Springs {
        let mut out = Springs::default();
        for (strand, spring) in self.springs.iter().enumerate() {
            let first = out.colliders.len();
            out.colliders.extend(spring.collider_groups.iter()
                .filter_map(|g| self.collider_groups.get(*g))
                .flat_map(|g| &g.colliders)
                .filter_map(|c| self.colliders.get(*c))
                .filter(|c| offset(c.node).is_some())
                .filter_map(|c| {
                    let s = c.shape.sphere.as_ref().or(c.shape.capsule.as_ref())?;
                    let from = Vec3::from(s.offset);
                    Some(Collider { node: c.node, from, to: s.tail.map_or(from, Vec3::from), radius: s.radius })
                }));
            let colliders = first..out.colliders.len();
            let name = spring.name.as_deref().unwrap_or_default().to_ascii_lowercase();
            let hair = name.contains("hair");
            let least = if hair || name.contains("skirt") { FALL } else { 0.0 };
            let last = spring.joints.len().saturating_sub(2) as f32;
            // A short fringe stays firm, away from her face; a long strand gives at the tip and takes longer to stop.
            let long = ((last - 1.0) / 3.0).clamp(0.0, 1.0);
            let mix = |a: f32, b: f32, k: f32| a + (b - a) * k;
            for (link, pair) in spring.joints.windows(2).enumerate() {
                let (j, next) = (&pair[0], &pair[1]);
                let (Some(_), Some(tail)) = (offset(j.node), offset(next.node)) else { continue };
                let tip = if last > 0.0 { link as f32 / last } else { 0.0 };
                out.joints.push(Joint {
                    node: j.node,
                    tail,
                    stiffness: j.stiffness * if hair { mix(1.0, mix(0.85, 0.34, long), tip) } else { 1.0 },
                    // Without any drag it would ring for ever.
                    drag: if hair { mix(0.36, 0.17, long) } else { j.drag_force.clamp(0.12, 1.0) },
                    rush: if hair { 3.0 } else { 0.0 },
                    bend: if hair && long > 0.0 { if link == 0 { ROOT_BEND } else { BEND } } else { std::f32::consts::PI },
                    gravity: if hair && long > 0.0 { Vec3::NEG_Y * j.gravity_power.max(least) * LONG_WEIGHT } else if j.gravity_power < least { Vec3::NEG_Y * least } else { Vec3::from(j.gravity_dir) * j.gravity_power },
                    radius: j.hit_radius,
                    colliders: colliders.clone(),
                    phase: tip * 1.9 + if hair { 0.0 } else { strand as f32 * 0.7 },
                    left: if hair { 0.8 } else if name.contains("skirt") { 0.3 } else { 0.6 },
                    loose: if hair { 0.35 + 0.65 * tip } else { 0.7 },
                    air: if hair { HAIR_AIR } else { CLOTH_AIR },
                });
            }
        }
        out
    }
}
