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
/// A light breeze, in the units of the springs' gravity: it leans her hair a little and comes and goes.
const WIND: f32 = 0.05;

#[derive(Clone, Debug)]
struct Joint {
    node: usize,
    /// Offset to the next joint, in this joint's space.
    tail: Vec3,
    stiffness: f32,
    drag: f32,
    gravity: Vec3,
    radius: f32,
    colliders: Range<usize>,
    /// Along its strand, so that the breeze runs through her hair.
    phase: f32,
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
}

impl Springs {
    /// Moves the loose bones of an already posed skeleton. `drift` is how far the whole window moved, and with a
    /// `floor` nothing hangs lower than the ground.
    /// `turned`: bones whose resting pose is turned this frame, and by how much.
    pub fn step(&self, nodes: &[VrmNode], turned: &[(usize, Quat)], state: &mut SpringState, world: &mut [Mat4], world_rotations: &mut [Quat], dt: f32, drift: Vec3, floor: bool) {
        let fresh = state.tips.len() != self.joints.len();
        if fresh {
            state.tips = vec![(Vec3::ZERO, Vec3::ZERO); self.joints.len()];
        }
        for (a, b) in &mut state.tips {
            *a -= drift;
            *b -= drift;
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
            let gust = 0.6 + 0.4 * (t * 0.37).sin() * (t * 0.23 + 1.0).sin();
            for (joint, (previous, current)) in self.joints.iter().zip(&mut state.tips) {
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
                    let breeze = WIND * gust * (t * 1.9 - joint.phase).sin();
                    let wind = Vec3::new(0.4 * WIND + breeze, 0.0, 0.5 * breeze);
                    tip += (*current - *previous) * (1.0 - joint.drag) + (axis * joint.stiffness + joint.gravity + wind) * STEP;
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
                    let down = joint.radius * scale - head.y;
                    if floor && tip.y - head.y < down && down.abs() < length {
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
            let least = if name.contains("hair") || name.contains("skirt") { FALL } else { 0.0 };
            for (link, pair) in spring.joints.windows(2).enumerate() {
                let (j, next) = (&pair[0], &pair[1]);
                let (Some(_), Some(tail)) = (offset(j.node), offset(next.node)) else { continue };
                out.joints.push(Joint {
                    node: j.node,
                    tail,
                    stiffness: j.stiffness,
                    // Without any drag it would ring for ever.
                    drag: j.drag_force.clamp(0.12, 1.0),
                    gravity: if j.gravity_power < least { Vec3::NEG_Y * least } else { Vec3::from(j.gravity_dir) * j.gravity_power },
                    radius: j.hit_radius,
                    colliders: colliders.clone(),
                    phase: strand as f32 * 0.7 + link as f32 * 0.5,
                });
            }
        }
        out
    }
}
