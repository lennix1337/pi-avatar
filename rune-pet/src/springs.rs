//! `VRMC_springBone` for her hair and loose clothes, in the big mode: each bone's tip lags behind the head and is
//! pushed out of the body's spheres and capsules.

use glam::{Mat4, Quat, Vec3};
use serde::Deserialize;

use crate::vrm::VrmNode;

/// The simulation always advances in these steps, so 30 and 60 FPS look the same.
const STEP: f32 = 1.0 / 60.0;
/// Steps run at once when the hair appears, so it starts hanging instead of falling.
const SETTLE_STEPS: usize = 90;

#[derive(Clone, Debug)]
pub struct SpringJoint {
    pub node: usize,
    /// Offset to the next joint, in this joint's space.
    pub tail: Vec3,
    stiffness: f32,
    drag: f32,
    gravity: Vec3,
    radius: f32,
    colliders: Vec<Collider>,
}

#[derive(Clone, Copy, Debug)]
struct Collider {
    node: usize,
    from: Vec3,
    to: Vec3,
    radius: f32,
}

#[derive(Default, Debug)]
pub struct SpringState {
    /// Previous and current tip of each joint.
    tips: Vec<(Vec3, Vec3)>,
    pending: f32,
}

impl SpringState {
    pub fn clear(&mut self) {
        self.tips.clear();
    }
}

/// Moves the hair bones of an already posed skeleton. `drift` is how far the whole window moved.
pub fn step(
    joints: &[SpringJoint],
    nodes: &[VrmNode],
    state: &mut SpringState,
    world: &mut [Mat4],
    world_rotations: &mut [Quat],
    swing: f32,
    dt: f32,
    drift: Vec3,
) {
    let fresh = state.tips.len() != joints.len();
    if fresh {
        state.tips = joints.iter().map(|_| (Vec3::ZERO, Vec3::ZERO)).collect();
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
    // With no step due, the pose still moved: the bones are aimed at the tips again.
    for pass in 0..steps.max(1) {
        for (joint, (previous, current)) in joints.iter().zip(&mut state.tips) {
            let r = &nodes[joint.node];
            let Some(parent) = r.parent else { continue };
            let (parent_world, parent_rotation) = (world[parent], world_rotations[parent]);
            let head = parent_world.transform_point3(r.rest_translation);
            let straight = parent_rotation * r.rest_rotation;
            let scale = parent_world.x_axis.truncate().length();
            let length = (joint.tail * r.rest_scale).length() * scale;
            let axis = straight * joint.tail.normalize_or_zero();
            if fresh && pass == 0 {
                *current = head + axis * length;
                *previous = *current;
            }
            let mut tip = *current;
            if steps > 0 {
                tip += (*current - *previous) * (1.0 - joint.drag) + (axis * joint.stiffness + joint.gravity) * STEP;
                tip = head + (tip - head).normalize_or(axis) * length;
                for c in &joint.colliders {
                    let (from, to) = (world[c.node].transform_point3(c.from), world[c.node].transform_point3(c.to));
                    let line = to - from;
                    let along = ((tip - from).dot(line) / line.length_squared().max(1e-9)).clamp(0.0, 1.0);
                    let away = tip - (from + line * along);
                    let reach = (c.radius + joint.radius) * scale;
                    if away.length_squared() < reach * reach {
                        tip += away.normalize_or(axis) * (reach - away.length());
                        tip = head + (tip - head).normalize_or(axis) * length;
                    }
                }
                *previous = *current;
                *current = tip;
            }
            let bent = Quat::from_rotation_arc(axis, (tip - head).normalize_or(axis)) * straight;
            let rotation = straight.slerp(bent, swing);
            world_rotations[joint.node] = rotation;
            world[joint.node] = Mat4::from_scale_rotation_translation(r.rest_scale * scale, rotation, head);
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
    joints: Vec<Joint>,
    #[serde(default)]
    collider_groups: Vec<usize>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Joint {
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
    /// Everything that hangs, but the skirt, which the legs carry. `offset` is a node's rest
    /// translation; joints on nodes that do not exist are left out.
    pub fn hanging(&self, offset: impl Fn(usize) -> Option<Vec3>) -> Vec<SpringJoint> {
        let mut out = Vec::new();
        for spring in self.springs.iter().filter(|s| !s.name.as_deref().is_some_and(|n| n.contains("Skirt"))) {
            let colliders: Vec<Collider> = spring.collider_groups.iter()
                .filter_map(|g| self.collider_groups.get(*g))
                .flat_map(|g| &g.colliders)
                .filter_map(|c| self.colliders.get(*c))
                .filter(|c| offset(c.node).is_some())
                .filter_map(|c| {
                    let s = c.shape.sphere.as_ref().or(c.shape.capsule.as_ref())?;
                    let from = Vec3::from(s.offset);
                    Some(Collider { node: c.node, from, to: s.tail.map_or(from, Vec3::from), radius: s.radius })
                })
                .collect();
            for pair in spring.joints.windows(2) {
                let (j, next) = (&pair[0], &pair[1]);
                let (Some(_), Some(tail)) = (offset(j.node), offset(next.node)) else { continue };
                out.push(SpringJoint {
                    node: j.node,
                    tail,
                    stiffness: j.stiffness,
                    drag: j.drag_force.clamp(0.0, 1.0),
                    gravity: Vec3::from(j.gravity_dir) * j.gravity_power,
                    radius: j.hit_radius,
                    colliders: colliders.clone(),
                });
            }
        }
        out
    }
}
