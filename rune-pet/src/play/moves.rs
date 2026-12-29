//! What her body does in a game, in the words of `move`: `companion/PROTOCOL.md`, "Corpo livre". `side` is the hand, left 0.

use std::sync::Arc;

use glam::Vec3;
use serde_json::{Value, json};

use crate::free::Move;

const SIDE: [&str; 2] = ["left", "right"];

/// Fingers of a hand that has something round in it, that waits for it, and that plays the cat.
fn cup() -> Value {
    json!({ "Index": [24, 26, 14], "Middle": [26, 28, 16], "Ring": [28, 30, 18], "Little": [30, 32, 18], "Thumb": [6, 14, 12, 26], "spread": 9 })
}

fn open() -> Value {
    json!({ "Index": [4, 10, 6], "Middle": [6, 12, 8], "Ring": [8, 14, 8], "Little": [10, 14, 8], "Thumb": [-6, 2, 4, 6], "spread": 15 })
}

fn claw() -> Value {
    json!({ "Index": [8, 58, 40], "Middle": [10, 60, 42], "Ring": [12, 60, 42], "Little": [14, 58, 40], "Thumb": [10, 24, 20, 20], "spread": 10 })
}

fn fist() -> Value {
    json!({ "Index": [70, 85, 50], "Middle": [74, 88, 52], "Ring": [76, 88, 52], "Little": [78, 86, 50], "Thumb": [26, 30, 28, 14], "spread": 0 })
}

fn hand(frame: &str, wrist: [f32; 3], points: [f32; 3], palm: [f32; 3], fingers: Value) -> Value {
    json!({ "frame": frame, "wrist": wrist, "points": points, "palm": palm, "fingers": fingers })
}

fn act(seconds: f32, fades: (f32, f32), looped: bool, face: Option<&str>, eyes: Option<Value>, keys: Vec<Value>) -> Move {
    let mut all = json!({ "seconds": seconds, "in": fades.0, "out": fades.1, "loop": looped, "keys": keys });
    if let Some(face) = face {
        all["face"] = face.into();
    }
    if let Some(eyes) = eyes {
        all["eyes"] = eyes;
    }
    Move::read(&all).expect("her own movement")
}

/// All of her goes with what she looks at.
fn watching(way: Move) -> Arc<Move> {
    Arc::new(way.shows(None, false))
}

/// Where her hands already are, for the next movement to go on from there: with the ball before her, and up for it.
fn with_it() -> Value {
    hand("chest", [0.1, -0.06, 0.24], [-0.35, 0.5, 0.8], [-0.7, 0.25, 0.2], cup())
}

fn up_for_it() -> Value {
    hand("chest", [0.19, -0.08, 0.25], [0.12, 0.85, 0.5], [-0.2, 0.05, 1.0], open())
}

/// Snow gathers between her hands and she presses it round.
pub fn make() -> Arc<Move> {
    let over = |up: f32, x: f32| hand("chest", [x, -0.13 + up, 0.27], [-0.75, 0.0, 0.65], [-0.15, -1.0, -0.1], cup());
    let under = |down: f32, x: f32| hand("chest", [x, -0.16 - down, 0.25], [-0.6, -0.05, 0.8], [-0.1, 1.0, 0.0], cup());
    let look = [17, 0, 0];
    Arc::new(act(super::MAKE_SEC, (0.22, 0.3), false, Some("happy"), None, vec![
        json!({ "at": 0.32, "torso": [9, 0, 0], "look": look, "hips": [0, -3, 0], "left": under(0.05, 0.2), "right": under(0.05, 0.2) }),
        json!({ "at": 0.6, "torso": [12, -5, 0], "left": over(0.12, 0.09), "right": under(0.05, 0.09) }),
        json!({ "at": 0.82, "torso": [12, 5, 0], "hips": [0, -4, 0], "left": under(0.05, 0.09), "right": over(0.12, 0.09) }),
        json!({ "at": 1.04, "torso": [12, -5, 0], "hips": [0, -3, 0], "left": over(0.11, 0.09), "right": under(0.05, 0.09) }),
        json!({ "at": 1.26, "torso": [11, 4, 0], "hips": [0, -4, 0], "left": under(0.05, 0.09), "right": over(0.12, 0.09) }),
        json!({ "at": 1.52, "torso": [2, 0, 0], "look": [2, 0, 6], "hips": [0, 0, 0], "left": under(-0.03, 0.12), "right": under(-0.03, 0.12) }),
    ]))
}

/// It lies in her hand, held out to him, and bobs.
pub fn offer(side: usize) -> Arc<Move> {
    let out = |up: f32| hand("chest", [0.24, -0.10 + up, 0.27], [0.1, 0.12, 1.0], [-0.1, 1.0, -0.12], cup());
    let rest = hand("hips", [0.19, 0.075, 0.05], [-0.45, -0.5, 0.7], [-0.9, -0.1, -0.3], fist());
    let (near, far) = (SIDE[side], SIDE[1 - side]);
    watching(act(2.6, (0.3, 0.35), true, Some("happy"), None, vec![
        json!({ "at": 0.0, "torso": [3, 0, 0], "look": [0, 0, 5], near: out(0.0), far: rest.clone() }),
        json!({ "at": 0.55, "torso": [4, 0, 0], "look": [-2, 0, 7], near: out(-0.03) }),
        json!({ "at": 0.75, "torso": [2, 0, 0], near: out(0.05) }),
        json!({ "at": 1.1, "torso": [4, 0, 0], near: out(-0.02) }),
        json!({ "at": 1.8, "torso": [3, 0, 0], "look": [0, 0, -4], near: out(0.01) }),
    ]))
}

/// Knees bent, hands up, on her toes.
pub fn ready(fade: f32) -> Arc<Move> {
    let up = |y: f32| hand("chest", [0.19, -0.09 + y, 0.25], [0.12, 0.85, 0.5], [-0.2, 0.05, 1.0], open());
    watching(act(0.9, (fade, 0.3), true, None, None, vec![
        json!({ "at": 0.0, "torso": [9, 0, 0], "hips": [-1.2, -4, 0], "left": up(0.02), "right": up(-0.01) }),
        json!({ "at": 0.45, "torso": [11, 0, 0], "hips": [1.2, -6, 0], "left": up(-0.01), "right": up(0.02) }),
    ]))
}

/// Both hands to where it will be, `to` in the metres of her chest, in `soon` seconds; then it is pulled in. `late`: they
/// close on nothing.
pub fn catch(to: Vec3, r: f32, soon: f32, late: bool) -> Arc<Move> {
    let to = Vec3::new(to.x.clamp(-0.5, 0.5), to.y.clamp(-0.75, 0.62), to.z.clamp(0.1, 0.42));
    let way = Vec3::new(to.x, to.y + 0.05, to.z + 0.12).normalize_or(Vec3::Z);
    let hands = |to: Vec3, r: f32| [1.0f32, -1.0].map(|s| {
        // On both sides of it, a little behind.
        let wrist = to + Vec3::new(s * (r + 0.035), 0.0, 0.0) - way * 0.085;
        hand("chest", [wrist.x * s, wrist.y, wrist.z], [way.x * s + 0.05, way.y, way.z], [-0.8, -0.1 * way.y, 0.45], cup())
    });
    let ([l, r1], [l2, r2]) = (hands(to, if late { r * 0.3 } else { r }), hands(if late { to - way * 0.05 } else { Vec3::new(to.x * 0.12, -0.07, 0.25) }, if late { 0.0 } else { r }));
    let (low, side) = ((-to.y - 0.15).clamp(0.0, 0.5), to.x * 40.0);
    watching(act(soon + 0.85, (0.1f32.min(soon * 0.5), 0.3), false, if late { Some("surprised") } else { None }, None, vec![
        json!({ "at": 0.0, "torso": [9, 0, 0], "hips": [0, -5, 0], "left": up_for_it(), "right": up_for_it() }),
        json!({ "at": soon, "torso": [6.0 + 42.0 * low, 0, -side * 0.4], "look": [0, 0, 0], "hips": [side * 0.15, -4.0 - 30.0 * low, 0], "left": l, "right": r1 }),
        json!({ "at": soon + 0.16, "torso": [if late { 14.0 } else { 14.0 }, 0, 0], "hips": [0, -7, -2], "left": l2.clone(), "right": r2.clone() }),
        json!({ "at": soon + 0.5, "torso": [2, 0, 0], "hips": [0, -1, 0], "left": l2, "right": r2 }),
    ]))
}

/// She shows it off before she sends it back.
pub fn proud(rally: u32) -> Arc<Move> {
    let near = |x: f32, y: f32| hand("chest", [x, y, 0.24], [-0.35, 0.5, 0.8], [-0.7, 0.25, 0.2], cup());
    let tilt = if rally % 2 == 0 { 8 } else { -8 };
    watching(act(1.8, (0.12, 0.3), false, None, None, vec![
        json!({ "at": 0.0, "left": with_it(), "right": with_it() }),
        json!({ "at": 0.25, "torso": [-2, 0, 0], "look": [-3, 0, tilt], "hips": [0, 0.8, 0], "left": near(0.1, -0.03), "right": near(0.1, -0.03) }),
        json!({ "at": 0.7, "torso": [1, 0, 0], "look": [0, 0, -tilt / 2], "hips": [0, 0, 0], "left": near(0.1, -0.06), "right": near(0.1, -0.06) }),
    ]))
}

/// Over her head, with both hands.
pub fn on_high() -> Arc<Move> {
    let up = |y: f32| hand("head", [0.12, 0.30 + y, 0.09], [-0.2, 1.0, 0.15], [-0.85, 0.1, 0.35], cup());
    Arc::new(act(1.5, (0.14, 0.35), false, Some("excited"), None, vec![
        json!({ "at": 0.0, "left": with_it(), "right": with_it() }),
        json!({ "at": 0.16, "torso": [-5, 0, 0], "look": [-9, 0, 0], "left": up(0.0), "right": up(0.0) }),
        json!({ "at": 0.55, "torso": [-3, 0, 5], "look": [-6, 0, 6], "left": up(-0.03), "right": up(0.03) }),
        json!({ "at": 0.85, "torso": [-3, 0, -5], "look": [-6, 0, -6], "left": up(0.03), "right": up(-0.03) }),
    ]))
}

/// Back, over her head and across: the ball leaves at `RELEASE_SEC`.
pub fn throw(side: usize) -> Arc<Move> {
    let (near, far) = (SIDE[side], SIDE[1 - side]);
    // Her left is where yaw and roll turn below 0 for a tilt; the right arm swings to her left.
    let s = if side == 1 { 1.0 } else { -1.0 };
    let ahead = |x: f32, y: f32| hand("chest", [x, y, 0.27], [0.1, 0.35, 0.9], [-0.5, -0.8, 0.1], open());
    let arm = |wrist: [f32; 3], points: [f32; 3], palm: [f32; 3]| hand("chest", wrist, points, palm, cup());
    Arc::new(act(super::THROW_SEC, (0.12, 0.4), false, None, None, vec![
        json!({ "at": 0.0, near: with_it(), far: with_it() }),
        json!({ "at": 0.17, "torso": [3, -12.0 * s, 4.0 * s], "look": [0, 14.0 * s, 0], "hips": [-1.5 * s, -3, 0], near: arm([0.27, -0.06, 0.12], [0.3, 0.6, 0.6], [-0.2, 0.9, 0.3]), far: ahead(0.2, -0.05) }),
        json!({ "at": 0.33, "torso": [-7, -27.0 * s, 9.0 * s], "look": [-4, 26.0 * s, -3.0 * s], "hips": [-4.0 * s, -5, -1], near: arm([0.31, 0.19, -0.07], [0.25, 0.9, -0.25], [0.05, 0.3, 0.95]), far: ahead(0.17, 0.1) }),
        json!({ "at": super::RELEASE_SEC, "torso": [8, 16.0 * s, -5.0 * s], "look": [-2, 6.0 * s, 0], "hips": [3.0 * s, -2, 1], near: arm([0.06, 0.40, 0.25], [-0.35, 0.75, 0.55], [-0.45, -0.25, 0.85]), far: ahead(0.24, -0.12) }),
        json!({ "at": 0.62, "torso": [21, 30.0 * s, -9.0 * s], "look": [-13, 0, 3.0 * s], "hips": [5.0 * s, -4, 1], near: arm([-0.16, -0.02, 0.30], [-0.75, -0.55, 0.35], [-0.3, -0.75, -0.5]), far: hand("hips", [0.27, 0.06, -0.08], [0.45, -0.75, -0.3], [-0.4, 0.1, -0.9], open()) }),
        json!({ "at": 0.8, "torso": [12, 17.0 * s, -4.0 * s], "look": [-8, 0, 0], "hips": [2.0 * s, -2, 0] }),
    ]))
}

/// Will he catch it?
pub fn hope() -> Arc<Move> {
    let up = |y: f32| hand("chest", [0.055, -0.02 + y, 0.23], [-0.25, 0.95, 0.15], [-0.95, 0.0, -0.1], cup());
    watching(act(1.1, (0.28, 0.3), true, None, None, vec![
        json!({ "at": 0.0, "torso": [2, 0, 0], "hips": [0, 2.5, 0], "left": up(0.0), "right": up(0.0) }),
        json!({ "at": 0.55, "torso": [5, 0, 0], "hips": [0, 0.5, 0], "left": up(0.03), "right": up(0.03) }),
    ]))
}

/// Snow in her face; `from`: the way the ball was going. She freezes, shakes it off and wipes the rest.
pub fn struck(from: f32) -> Arc<Move> {
    let out = |y: f32| hand("chest", [0.36, -0.12 + y, 0.10], [0.75, -0.25, 0.4], [0.1, -0.9, 0.35], open());
    let stiff = hand("hips", [0.25, 0.02, 0.05], [0.35, -0.85, 0.3], [-0.2, -0.45, -0.85], open());
    let wipe = |x: f32, y: f32| hand("head", [0.085 + x, 0.0 + y, 0.17], [-0.45, 0.85, -0.1], [-0.35, 0.0, -0.95], cup());
    let shake = |at: f32, s: f32| json!({ "at": at, "look": [9, 34.0 * s, 5.0 * s], "torso": [9, 8.0 * s, 0] });
    let lids = json!([[0, 0, 0], [0.05, 1, 1], [0.34, 1, 1], [0.42, 0.35, 0.35], [0.6, 0.35, 0.35], [0.7, 1, 1], [2.0, 1, 1], [2.15, 0, 0]]);
    Arc::new(act(2.75, (0.1, 0.4), false, Some("surprised"), Some(lids), vec![
        json!({ "at": 0.09, "torso": [-15, 10.0 * from, -8.0 * from], "look": [-24, 12.0 * from, -10.0 * from], "hips": [2.5 * from, -3, -4], "left": out(0.12), "right": out(0.12) }),
        json!({ "at": 0.36, "torso": [-3, 0, 0], "look": [2, 0, 0], "hips": [0, -2, -1], "left": stiff.clone(), "right": stiff.clone() }),
        json!({ "at": 0.66, "torso": [4, 0, 0], "look": [5, 0, 0], "hips": [0, -4, 0] }),
        shake(0.79, 1.0), shake(0.92, -1.0), shake(1.05, 1.0), shake(1.18, -1.0), shake(1.32, 0.7),
        json!({ "at": 1.62, "torso": [7, 0, 0], "look": [9, 0, 4], "hips": [0, -2, 0], "left": wipe(0.0, 0.0), "right": wipe(0.0, 0.0) }),
        json!({ "at": 1.84, "look": [9, 0, -4], "left": wipe(0.045, -0.05), "right": wipe(0.045, -0.05) }),
        json!({ "at": 2.04, "look": [6, 0, 3], "left": wipe(0.0, 0.01), "right": wipe(0.0, 0.01) }),
        json!({ "at": 2.35, "torso": [0, 0, 0], "look": [-3, 0, 0], "hips": [0, 0, 0], "left": null, "right": null }),
    ]))
}

/// Down to the floor beside her for it, and up again.
pub fn pick_up(side: usize) -> Arc<Move> {
    let s = if side == 0 { 1.0 } else { -1.0 };
    let (near, far) = (SIDE[side], SIDE[1 - side]);
    let knee = hand("hips", [0.13, -0.22, 0.22], [-0.3, -0.7, 0.6], [-0.2, -0.6, -0.8], open());
    // Longer than she needs: with the ball in hand her arm stays up until the next movement takes it.
    Arc::new(act(1.7, (0.16, 0.35), false, None, None, vec![
        json!({ "at": super::PICK_SEC - 0.04, "torso": [44, 0, -9.0 * s], "look": [-8, 14.0 * s, 0], "hips": [6.0 * s, -36, -6], near: hand("chest", [0.13, -0.52, 0.30], [0.15, -0.9, 0.4], [-0.6, -0.1, 0.8], cup()), far: knee }),
        json!({ "at": super::PICK_SEC + 0.4, "torso": [4, 0, 0], "look": [2, 0, 0], "hips": [0, -2, 0], near: hand("chest", [0.2, -0.12, 0.26], [0.0, 0.2, 1.0], [-0.1, 1.0, 0.0], cup()), far: null }),
    ]))
}

// ----------------------------------------------------------------------------------- his pointer

/// Low, hands before her like a cat, her hips from side to side.
pub fn stalk() -> Arc<Move> {
    let paw = |y: f32| hand("chest", [0.12, 0.01 + y, 0.25], [-0.05, 0.55, 0.8], [-0.1, -0.55, 0.8], claw());
    watching(act(0.72, (0.3, 0.3), true, None, None, vec![
        json!({ "at": 0.0, "torso": [17, 0, 3], "hips": [-3.2, -10, -2], "left": paw(0.0), "right": paw(-0.03) }),
        json!({ "at": 0.36, "torso": [17, 0, -3], "hips": [3.2, -10, -2], "left": paw(-0.03), "right": paw(0.0) }),
    ]))
}

/// A quick hand to it.
pub fn swat(side: usize) -> Arc<Move> {
    let far = hand("chest", [0.15, -0.02, 0.22], [-0.05, 0.6, 0.75], [-0.1, -0.5, 0.8], claw());
    Arc::new(act(0.75, (0.11, 0.3), false, None, None, vec![
        json!({ "at": 0.12, "torso": [6, 0, 0], "hips": [0, 1.5, 1], SIDE[1 - side]: far, SIDE[side]: hand("chest", [0.2, 0.05, 0.3], [0.1, 0.4, 0.9], [-0.2, -0.6, 0.7], claw()) }),
        json!({ "at": 0.5, "torso": [9, 0, 0], "hips": [0, -4, 0] }),
    ]).shows(Some(side), true))
}

/// She has it, or so it looks: her hand stays closed on it, and she is very pleased.
pub fn keep(side: usize) -> Arc<Move> {
    let other = hand("chest", [0.07, 0.04, 0.24], [-0.4, 0.8, 0.3], [-0.6, -0.2, 0.7], fist());
    Arc::new(act(3.0, (0.12, 0.35), false, Some("excited"), None, vec![
        json!({ "at": 0.12, "torso": [4, 0, 0], "hips": [0, 1.5, 0], SIDE[1 - side]: other, SIDE[side]: hand("chest", [0.2, 0.05, 0.3], [0.1, 0.4, 0.9], [-0.2, -0.6, 0.7], fist()) }),
        json!({ "at": 0.5, "look": [0, 0, 8], "hips": [0, 0, 0] }),
        json!({ "at": 1.0, "look": [0, 0, -5], "hips": [0, 1.5, 0] }),
        json!({ "at": 1.6, "look": [0, 0, 6], "hips": [0, 0, 0] }),
    ]).shows(Some(side), true))
}

/// It got away.
pub fn gone() -> Arc<Move> {
    let empty = |x: f32| hand("chest", [x, -0.07, 0.27], [-0.3, 0.15, 0.95], [-0.3, 0.95, 0.0], open());
    watching(act(0.95, (0.14, 0.3), false, Some("surprised"), None, vec![
        json!({ "at": 0.18, "torso": [4, 0, 0], "look": [-4, 0, 7], "hips": [0, 0, 0], "left": empty(0.12), "right": empty(0.12) }),
        json!({ "at": 0.6, "torso": [6, 0, 0], "look": [3, 0, -5], "left": empty(0.14), "right": empty(0.14) }),
    ]))
}

/// Round and round he went: her head goes on alone. `way`: -1 or 1.
pub fn reel(way: f32) -> Arc<Move> {
    let limp = |y: f32| hand("hips", [0.27, 0.05 + y, 0.08], [0.5, -0.7, 0.4], [-0.1, -0.7, -0.6], open());
    let ring = |at: f32, turn: f32, r: f32| {
        let (s, c) = (turn * way).sin_cos();
        json!({ "at": at, "look": [15.0 * r * s, 10.0 * r * c, 19.0 * r * c], "torso": [7.0 * r * s, 0, 8.0 * r * c], "hips": [4.0 * r * c, -3, 0], "left": limp(0.05 * s), "right": limp(-0.05 * s) })
    };
    let lids = json!([[0, 0, 0], [0.3, 0.45, 0.45], [1.7, 0.6, 0.6], [2.0, 0.2, 0.2]]);
    Arc::new(act(2.0, (0.25, 0.3), false, Some("confused"), Some(lids), (0..9).map(|i| ring(0.25 + 0.19 * i as f32, 1.45 * i as f32, 1.0)).collect()))
}

/// Out of breath, hands on her knees.
pub fn pant() -> Arc<Move> {
    let knee = |y: f32| hand("hips", [0.12, -0.24 + y, 0.21], [-0.15, -0.75, 0.6], [-0.1, -0.7, -0.7], open());
    let puff = |at: f32, up: f32| json!({ "at": at, "torso": [36.0 - up, 0, 0], "look": [-20.0 + up * 0.5, 0, 3], "hips": [0, -13, -7], "left": knee(0.0), "right": knee(0.0) });
    let lids = json!([[0, 0, 0], [0.4, 0.7, 0.7], [2.3, 0.7, 0.7], [2.6, 0, 0]]);
    Arc::new(act(3.0, (0.35, 0.5), false, Some("happy"), Some(lids), vec![
        puff(0.45, 0.0), puff(0.75, 6.0), puff(1.05, 0.0), puff(1.35, 6.0), puff(1.65, 0.0), puff(1.95, 5.0),
        json!({ "at": 2.45, "torso": [-3, 0, 0], "look": [-4, 0, 0], "hips": [0, 0, 0], "left": null, "right": null }),
    ]))
}

// ------------------------------------------------------------------------------------- his file

/// Both arms out for what he brings.
pub fn receive() -> Arc<Move> {
    let out = |y: f32| hand("chest", [0.15, -0.09 + y, 0.33], [-0.1, 0.2, 1.0], [-0.35, 0.9, -0.1], open());
    watching(act(0.9, (0.22, 0.3), true, Some("excited"), None, vec![
        json!({ "at": 0.0, "torso": [7, 0, 0], "hips": [0, 1.8, 0], "left": out(0.0), "right": out(0.0) }),
        json!({ "at": 0.45, "torso": [9, 0, 0], "hips": [0, 0, 0], "left": out(0.03), "right": out(0.03) }),
    ]))
}

/// A sheet against her chest, in both arms.
pub fn hug() -> Arc<Move> {
    let arm = |x: f32, y: f32| hand("chest", [x, y, 0.215], [-0.92, 0.12, 0.30], [-0.15, 0.25, -0.95], cup());
    Arc::new(act(6.0, (0.35, 0.35), true, None, None, vec![
        json!({ "at": 0.0, "torso": [-1, 0, 0], "left": arm(0.085, -0.20), "right": arm(0.085, -0.135) }),
        json!({ "at": 3.0, "torso": [0, 0, 1], "left": arm(0.085, -0.195), "right": arm(0.085, -0.13) }),
    ]))
}

/// Here it is: out to him, and let go at `parcel::LET_GO_SEC`.
pub fn hand_back() -> Arc<Move> {
    let out = |x: f32, z: f32| hand("chest", [x, -0.06, z], [-0.1, 0.25, 1.0], [-0.4, 0.85, -0.1], open());
    watching(act(1.5, (0.2, 0.4), false, Some("happy"), None, vec![
        json!({ "at": 0.22, "torso": [-2, 0, 0], "left": out(0.13, 0.22), "right": out(0.13, 0.22) }),
        json!({ "at": 0.5, "torso": [10, 0, 0], "look": [0, 0, 6], "hips": [0, 1.5, 0], "left": out(0.13, 0.38), "right": out(0.13, 0.38) }),
        json!({ "at": 0.85, "torso": [8, 0, 0], "look": [0, 0, 8], "left": out(0.18, 0.36), "right": out(0.18, 0.36) }),
    ]))
}
