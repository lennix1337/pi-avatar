//! Movements that are written while she lives, not recorded: the `move` of `companion/PROTOCOL.md`, "Corpo livre".
//!
//! The numbers come ready from the brain, on the axes of `scripts/anim/act.mjs`, whose solver this follows: hands are
//! put where they are told, the elbow finds its way, the feet stay on the floor, and each joint arrives a little later
//! than the one before it. All of it goes over whatever she is doing, so she breathes, looks and talks under it.

use std::cell::RefCell;
use std::sync::Arc;

use glam::{EulerRot, Mat3, Quat, Vec3};
use serde::Deserialize;
use serde_json::Value;

use crate::motion::{Acting, BONES, ClipPose, Rest, turn_vector};
use crate::props::{Cloud, Keys, Prop, Shown, at_time};
use crate::protocol::EmotionKind;
use crate::target::Target;

const N: usize = BONES.len();
/// The joints the solver needs come first in `BONES`: legs, trunk and arms. And the one each hangs from.
const BODY: usize = 22;
const FROM: [usize; BODY] = [0, 0, 1, 2, 3, 0, 5, 6, 7, 0, 9, 10, 11, 12, 11, 14, 15, 16, 11, 18, 19, 20];
const HIPS: usize = 0;
const SPINE: usize = 9;
const CHEST: usize = 10;
const UPPER_CHEST: usize = 11;
const NECK: usize = 12;
const HEAD: usize = 13;
/// Shoulder of each arm, then upper arm, forearm and hand; first finger bone; thigh, shin and foot, then toes.
const SHOULDER: [usize; 2] = [14, 18];
const FINGER: [usize; 2] = [22, 37];
const THIGH: [usize; 2] = [1, 5];
/// To the left of her body x grows.
const SIDE: [f32; 2] = [1.0, -1.0];

/// Height of the head joint of the body the metres of the protocol are measured on.
const HEAD_HEIGHT: f32 = 1.318;
const MOST_KEYS: usize = 12;
const MOST_SECONDS: f32 = 12.0;
/// A loop that nobody ends does not hold her for ever.
const LOOP_SEC: f32 = 60.0;
const MOST_BEND: f32 = 80.0;
const MOST_TWIST: f32 = 90.0;
/// From the wrist to the tip of the index finger, on the reference body.
const TO_TIP: f32 = 0.165;
/// Fingers at rest and pointing: index, middle, ring, little, thumb, spread. The thumb's fourth is how far it crosses the palm.
const RELAXED: [f32; 17] = [14.0, 18.0, 10.0, 20.0, 24.0, 14.0, 25.0, 28.0, 16.0, 28.0, 30.0, 18.0, 14.0, 10.0, 8.0, 4.9, 2.0];
const POINTING: [f32; 17] = [2.0, 4.0, 2.0, 64.0, 88.0, 52.0, 70.0, 90.0, 55.0, 72.0, 88.0, 54.0, 32.0, 28.0, 30.0, 11.2, 0.0];

/// Her joints at rest, in the model's own metres and facing us, and how the model was made to fit her window.
#[derive(Clone, Copy, Debug, Default)]
pub struct Rig {
    /// Each from the one it hangs from; one she lacks is where that one is.
    joints: [Vec3; BODY],
    fit: (f32, f32),
}

impl Rig {
    pub fn new(at: impl Fn(&str) -> Option<Vec3>, fit: (f32, f32)) -> Self {
        let mut world = [Vec3::ZERO; BODY];
        for i in 0..BODY {
            world[i] = at(BONES[i]).unwrap_or(world[FROM[i]]);
        }
        Self { joints: std::array::from_fn(|i| if i == 0 { world[0] } else { world[i] - world[FROM[i]] }), fit }
    }

    fn head(&self) -> f32 {
        [HIPS, SPINE, CHEST, UPPER_CHEST, NECK, HEAD].iter().map(|i| self.joints[*i].y).sum()
    }

    /// From the metres of the protocol to hers.
    fn size(&self) -> f32 {
        self.head() / HEAD_HEIGHT
    }
}

// ------------------------------------------------------------------------------ what was asked

/// Values over time, on a monotone cubic: it holds on equal keys and never goes past one.
#[derive(Clone, Debug, Default, PartialEq)]
struct Track<const W: usize> {
    keys: Vec<(f32, [f32; W])>,
    /// Seconds of a round.
    round: Option<f32>,
}

impl<const W: usize> Track<W> {
    /// Key `i`, that may be before the first or after the last one when it goes round.
    fn key(&self, i: isize) -> Option<(f32, [f32; W])> {
        let n = self.keys.len() as isize;
        match self.round {
            Some(round) => {
                let (t, v) = self.keys[i.rem_euclid(n) as usize];
                Some((t + i.div_euclid(n) as f32 * round, v))
            }
            None => usize::try_from(i).ok().and_then(|i| self.keys.get(i)).copied(),
        }
    }

    fn at(&self, t: f32) -> [f32; W] {
        let Some(first) = self.keys.first() else { return [0.0; W] };
        let t = self.round.map_or(t.max(first.0), |round| (t - first.0).rem_euclid(round) + first.0);
        let i = self.keys.iter().rposition(|k| k.0 <= t).unwrap_or(0) as isize;
        let (Some(a), Some(b)) = (self.key(i), self.key(i + 1)) else { return self.keys[i as usize].1 };
        let (before, after) = (self.key(i - 1), self.key(i + 2));
        let h = (b.0 - a.0).max(1e-3);
        let k = ((t - a.0) / h).clamp(0.0, 1.0);
        std::array::from_fn(|c| {
            let slope = |l: (f32, [f32; W]), m: (f32, [f32; W]), r: (f32, [f32; W])| {
                let (l, r) = ((m.1[c] - l.1[c]) / (m.0 - l.0).max(1e-3), (r.1[c] - m.1[c]) / (r.0 - m.0).max(1e-3));
                if l * r <= 0.0 { 0.0 } else { 2.0 * l * r / (l + r) }
            };
            let (from, to) = (before.map_or(0.0, |x| slope(x, a, b)), after.map_or(0.0, |x| slope(a, b, x)));
            let (k2, k3) = (k * k, k * k * k);
            (2.0 * k3 - 3.0 * k2 + 1.0) * a.1[c] + (k3 - 2.0 * k2 + k) * h * from + (3.0 * k2 - 2.0 * k3) * b.1[c] + (k3 - k2) * h * to
        })
    }
}

/// Where one hand goes.
#[derive(Clone, Debug, PartialEq)]
struct Arm {
    /// How much of it is hers to say, from 0 to 1.
    on: Track<1>,
    /// Wrist, elbow's way and turn, on the axes of the bone it goes by.
    hand: Track<10>,
    fingers: Track<17>,
    /// The bone each key goes by, and since when.
    by: Vec<(f32, usize)>,
    round: Option<f32>,
}

impl Arm {
    /// The bones it goes by at `t`, and how far it is from the first to the second.
    fn frames(&self, t: f32) -> (usize, usize, f32) {
        let t = self.round.map_or(t, |round| t.rem_euclid(round));
        let last = self.by.len() - 1;
        let i = self.by.iter().rposition(|k| k.0 <= t).unwrap_or(if self.round.is_some() { last } else { 0 });
        let next = if i < last { Some(i + 1) } else { self.round.map(|_| 0) };
        let Some(j) = next else { return (self.by[i].1, self.by[i].1, 0.0) };
        let (a, b) = (self.by[i].0, self.by[j].0);
        let round = self.round.unwrap_or(0.0);
        let (from, to) = (if t < a { a - round } else { a }, if t < b { b } else { b + round });
        (self.by[i].1, self.by[j].1, ease((t - from) / (to - from).max(1e-3)))
    }
}

/// What she points at, and with what.
#[derive(Clone, Debug, PartialEq)]
pub struct Aim {
    hand: Option<usize>,
    pub to: Option<Target>,
    /// Her body and her eyes go to it as well, not only the hand.
    whole: bool,
    /// Her finger goes all the way to it.
    touch: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Move {
    seconds: f32,
    fade_in: f32,
    fade_out: f32,
    looped: bool,
    leads: bool,
    face: Option<EmotionKind>,
    torso: Track<3>,
    look: Track<3>,
    hips: Track<3>,
    /// How far each shoulder rises, left and right, in degrees.
    shoulders: Track<2>,
    arms: [Option<Arm>; 2],
    pub aim: Option<Aim>,
    /// `[time, left, right]` lids.
    eyes: Keys<3>,
    props: Vec<Arc<Prop>>,
    fx: Vec<Arc<Cloud>>,
}

#[derive(Deserialize)]
struct WireMove {
    seconds: f32,
    #[serde(default, rename = "in")]
    fade_in: Option<f32>,
    #[serde(default, rename = "out")]
    fade_out: Option<f32>,
    #[serde(default, rename = "loop")]
    looped: Option<bool>,
    #[serde(default)]
    face: Option<String>,
    keys: Vec<WireKey>,
    #[serde(default)]
    aim: Option<WireAim>,
    #[serde(default)]
    eyes: Option<Keys<3>>,
    #[serde(default)]
    props: Option<Vec<Prop>>,
    #[serde(default)]
    fx: Option<Vec<Cloud>>,
}

#[derive(Deserialize)]
struct WireAim {
    hand: String,
    to: Value,
}

#[derive(Deserialize)]
struct WireKey {
    at: f32,
    #[serde(default)]
    torso: Option<[f32; 3]>,
    #[serde(default)]
    look: Option<[f32; 3]>,
    #[serde(default)]
    hips: Option<[f32; 3]>,
    #[serde(default)]
    shoulders: Option<[f32; 2]>,
    /// Absent, it stays as it was; null, it is given back.
    #[serde(default, deserialize_with = "given")]
    left: Option<Value>,
    #[serde(default, deserialize_with = "given")]
    right: Option<Value>,
}

fn given<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<Value>, D::Error> {
    Value::deserialize(d).map(Some)
}

#[derive(Deserialize)]
struct WireHand {
    frame: String,
    wrist: [f32; 3],
    points: [f32; 3],
    palm: [f32; 3],
    #[serde(default)]
    pole: Option<[f32; 3]>,
    #[serde(default)]
    fingers: Option<WireFingers>,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct WireFingers {
    index: [f32; 3],
    middle: [f32; 3],
    ring: [f32; 3],
    little: [f32; 3],
    thumb: Vec<f32>,
    #[serde(default, rename = "spread")]
    spread: f32,
}

impl WireFingers {
    fn all(&self) -> Option<[f32; 17]> {
        let [a, b, c] = *self.thumb.get(..3)? else { return None };
        let mut out = [0.0; 17];
        for (i, finger) in [self.index, self.middle, self.ring, self.little, [a, b, c]].iter().enumerate() {
            out[i * 3..i * 3 + 3].copy_from_slice(finger);
        }
        (out[15], out[16]) = (self.thumb.get(3).copied().unwrap_or(a * 0.35), self.spread.clamp(-5.0, 25.0));
        out[..16].iter_mut().for_each(|v| *v = v.clamp(-100.0, 110.0));
        Some(out)
    }
}

/// How a hand is turned, by where its fingers and its palm look.
fn palm_turn(side: usize, points: Vec3, palm: Vec3) -> Quat {
    let along = points.normalize_or(Vec3::NEG_Y) * SIDE[side];
    let up = -palm;
    let up = (up - along * up.dot(along)).try_normalize().unwrap_or_else(|| along.any_orthonormal_vector());
    Quat::from_mat3(&Mat3::from_cols(along, up, along.cross(up)))
}

fn read_arm(side: usize, keys: &[WireKey], round: Option<f32>) -> Result<Option<Arm>, &'static str> {
    let (mut now, mut holds): (Option<Value>, bool) = (None, false);
    let mut all: Vec<(f32, bool, Option<WireHand>)> = Vec::new();
    for key in keys {
        match if side == 0 { &key.left } else { &key.right } {
            Some(Value::Null) => holds = false,
            Some(Value::Object(new)) => {
                holds = true;
                match &mut now {
                    Some(Value::Object(old)) => old.extend(new.clone()),
                    _ => now = Some(Value::Object(new.clone())),
                }
            }
            Some(_) => return Err("mão"),
            None => {}
        }
        let hand = now.clone().map(serde_json::from_value::<WireHand>).transpose().map_err(|_| "mão")?;
        all.push((key.at, holds, hand));
    }
    if now.is_none() {
        return Ok(None);
    }
    let first = all.iter().position(|k| k.2.is_some()).unwrap_or(0);
    let mut arm = Arm { on: Track { round, ..Track::default() }, hand: Track { round, ..Track::default() }, fingers: Track { round, ..Track::default() }, by: Vec::new(), round };
    // She takes it up from where it is to the first key that speaks of it.
    if first == 0 && round.is_none() && all[0].0 > 0.02 {
        arm.on.keys.push((0.0, [0.0]));
    }
    let mut last = Quat::IDENTITY;
    for (i, (at, holds, _)) in all.iter().enumerate() {
        arm.on.keys.push((*at, [f32::from(*holds)]));
        if i < first {
            continue;
        }
        let hand = all[i].2.as_ref().ok_or("mão")?;
        let bone = match hand.frame.as_str() {
            "chest" => UPPER_CHEST,
            "head" => HEAD,
            "hips" => HIPS,
            _ => return Err("frame"),
        };
        let mine = |[x, y, z]: [f32; 3]| Vec3::new(x * SIDE[side], y, z).clamp_length_max(3.0);
        let (points, palm) = (mine(hand.points), mine(hand.palm));
        if points.length_squared() < 1e-6 || palm.length_squared() < 1e-6 {
            return Err("points ou palm");
        }
        let mut turn = palm_turn(side, points, palm);
        if i > first && turn.dot(last) < 0.0 {
            turn = -turn;
        }
        last = turn;
        let (wrist, pole) = (mine(hand.wrist), mine(hand.pole.unwrap_or([0.5, -1.0, -0.35])));
        arm.hand.keys.push((*at, [wrist.x, wrist.y, wrist.z, pole.x, pole.y, pole.z, turn.x, turn.y, turn.z, turn.w]));
        arm.fingers.keys.push((*at, hand.fingers.as_ref().map_or(Some(RELAXED), WireFingers::all).ok_or("fingers")?));
        arm.by.push((*at, bone));
    }
    Ok(Some(arm))
}

/// One line of the keys, from rest to the first that speaks of it.
fn track<const W: usize>(keys: &[WireKey], round: Option<f32>, pick: fn(&WireKey) -> Option<[f32; W]>, most: [[f32; 2]; W]) -> Track<W> {
    if keys.iter().all(|k| pick(k).is_none()) {
        return Track::default();
    }
    let mut now = if round.is_some() { keys.iter().find_map(pick) } else { None }.unwrap_or([0.0; W]);
    let mut out = if round.is_some() || keys[0].at <= 0.02 { Vec::new() } else { vec![(0.0, now)] };
    for key in keys {
        now = pick(key).unwrap_or(now);
        out.push((key.at, std::array::from_fn(|c| now[c].clamp(most[c][0], most[c][1]))));
    }
    Track { keys: out, round }
}

impl Move {
    /// What was wrong with it, for the log; never what it says.
    pub fn read(v: &Value) -> Result<Self, &'static str> {
        let wire = WireMove::deserialize(v).map_err(|_| "campo ausente ou de outro tipo")?;
        if wire.keys.is_empty() || wire.keys.len() > MOST_KEYS {
            return Err("número de chaves");
        }
        if !(0.2..=MOST_SECONDS).contains(&wire.seconds) {
            return Err("duração");
        }
        if wire.keys[0].at < 0.0 || wire.keys.windows(2).any(|k| k[1].at < k[0].at) {
            return Err("chaves fora de ordem");
        }
        let looped = wire.looped.unwrap_or(false);
        let round = looped.then_some(wire.seconds);
        if looped && wire.keys.iter().any(|k| k.at >= wire.seconds + 1e-3) {
            return Err("chave depois do fim");
        }
        let both = |most: f32| [-most, most];
        let half = wire.seconds * 0.5;
        let fade_in = wire.fade_in.unwrap_or(0.35).clamp(0.1, half.max(0.1));
        Ok(Self {
            seconds: wire.seconds,
            fade_in,
            leads: !looped && wire.keys[0].at >= fade_in,
            // Arms that hang again in less than this drop like stones.
            fade_out: wire.fade_out.unwrap_or(0.45).max((wire.seconds * 0.25).min(0.65)).clamp(0.1, half.max(0.1)),
            looped,
            face: wire.face.as_deref().and_then(EmotionKind::from_name),
            torso: track(&wire.keys, round, |k| k.torso, [[-35.0, 60.0], both(60.0), both(35.0)]),
            look: track(&wire.keys, round, |k| k.look, [[-45.0, 45.0], both(75.0), both(35.0)]),
            hips: track(&wire.keys, round, |k| k.hips, [both(15.0), [-42.0, 8.0], both(15.0)]),
            shoulders: track(&wire.keys, round, |k| k.shoulders, [[-10.0, 25.0]; 2]),
            arms: [read_arm(0, &wire.keys, round)?, read_arm(1, &wire.keys, round)?],
            aim: wire.aim.and_then(|a| {
                let hand = match a.hand.as_str() {
                    "left" => 0,
                    "right" => 1,
                    _ => return None,
                };
                Some(Aim { hand: Some(hand), to: Some(Target::read(&a.to)?), whole: false, touch: false })
            }),
            eyes: wire.eyes.unwrap_or_default(),
            props: wire.props.unwrap_or_default().into_iter().map(Arc::new).collect(),
            fx: wire.fx.unwrap_or_default().into_iter().map(Arc::new).collect(),
        })
    }

    /// The same, with all of her turned to something: `hand` points at it, or touches it.
    pub fn shows(mut self, hand: Option<usize>, touch: bool) -> Self {
        self.aim = Some(Aim { hand, to: None, whole: true, touch });
        self
    }

    pub fn seconds(&self) -> f32 {
        self.seconds
    }
}

// -------------------------------------------------------------------------------- playing it

#[derive(Clone, Debug)]
struct Playing {
    way: Arc<Move>,
    t: f32,
}

/// What was done to each bone the last time she was drawn, to leave from there.
#[derive(Clone, Debug)]
struct Seen {
    clock: f32,
    away: [Vec3; N],
    speed: [Vec3; N],
    hips: (Vec3, Vec3),
    /// Turn of each forearm, so that it never jumps to the other way round.
    roll: [f32; 2],
}

pub struct Free {
    rig: Rig,
    now: Option<Playing>,
    clock: f32,
    left: [Rest; N],
    hips_left: Rest,
    /// What is left of the movement before, this frame.
    rest: Option<([Quat; N], Vec3)>,
    /// What she held then, while it fades.
    leaving: Option<(Playing, f32)>,
    /// What she points at, in the world of her body, and how much she does.
    at: Option<Vec3>,
    aimed: f32,
    /// Her feet are on the floor.
    ground: f32,
    seen: RefCell<Seen>,
}

/// What she held fades in this time.
const FADE_SEC: f32 = 0.22;

fn ease(t: f32) -> f32 {
    let x = t.clamp(0.0, 1.0);
    x * x * x * (x * (x * 6.0 - 15.0) + 10.0)
}

fn degrees(v: [f32; 3], share: f32) -> Quat {
    let [x, y, z] = v.map(|a| (a * share).to_radians());
    Quat::from_euler(EulerRot::XYZ, x, y, z)
}

/// Two bones from `root` to `target`, the joint between them toward `pole`. `rest`: the bones at rest, and `hinge` what
/// their joint turns about. Gives how each one turns in the world.
fn reach(root: Vec3, rest: [Vec3; 2], target: Vec3, pole: Vec3, hinge: Vec3, bends: f32) -> [Quat; 2] {
    const SOFT: f32 = 0.97;
    let (a, b) = (rest[0].length().max(1e-3), rest[1].length().max(1e-3));
    let to = target - root;
    let full = (a + b) * 0.999;
    let far = to.length();
    // The last stretch of an arm is slow: it never snaps straight.
    let d = if far > full * SOFT { full * (SOFT + (1.0 - SOFT) * (1.0 - (-(far / full - SOFT) / (1.0 - SOFT)).exp())) } else { far.max((a - b).abs() + 0.25 * a.min(b)) };
    let dir = to.normalize_or(Vec3::NEG_Y);
    let side = (pole - dir * pole.dot(dir)).try_normalize().unwrap_or_else(|| dir.any_orthonormal_vector());
    let cos = ((a * a + d * d - b * b) / (2.0 * a * d)).clamp(-1.0, 1.0);
    let joint = root + dir * a * cos + side * a * (1.0 - cos * cos).sqrt();
    let axis = side.cross(dir) * bends;
    let turn = |along: Vec3, rest: Vec3| {
        let rest = (rest - hinge * rest.dot(hinge)).normalize_or(Vec3::X);
        let from = Mat3::from_cols(rest, hinge, rest.cross(hinge));
        let to = Mat3::from_cols(along, axis, along.cross(axis));
        Quat::from_mat3(&(to * from.transpose())).normalize()
    };
    [turn((joint - root).normalize_or(dir), rest[0]), turn((root + dir * d - joint).normalize_or(dir), rest[1])]
}

/// How far a place is from the middle of her trunk, 1 at its skin, and where it is on the axes of her chest.
fn in_trunk((chest, turn): (Vec3, Quat), at: Vec3, size: f32) -> (f32, Vec3) {
    let p = turn.inverse() * (at - chest) / size;
    let along = (-0.38 - p.y).max(p.y - 0.1).max(0.0) / 0.08;
    (Vec3::new(p.x / 0.13, along, p.z / 0.12).length(), p)
}

/// The same place, brought out of her trunk or her head when it is in there.
fn clear_of(chest: (Vec3, Quat), head: (Vec3, Quat), at: Vec3, size: f32) -> Vec3 {
    let (deep, mut p) = in_trunk(chest, at, size);
    if deep < 1.0 {
        // Out by the nearer face, and in doubt by the front.
        let way = if p.z > -0.05 { Vec3::new(p.x, 0.0, p.z + 0.06) } else { Vec3::new(p.x, 0.0, p.z) };
        p += way.normalize_or(Vec3::Z) * (1.0 - deep) * 0.12;
        return chest.0 + chest.1 * p * size;
    }
    let middle = head.0 + head.1 * Vec3::new(0.0, 0.06, 0.01) * size;
    let away = at - middle;
    if away.length() < 0.105 * size { middle + away.normalize_or(head.1 * Vec3::Z) * 0.105 * size } else { at }
}

impl Free {
    pub fn new() -> Self {
        Self {
            rig: Rig::default(),
            now: None,
            clock: 0.0,
            left: [Rest::default(); N],
            hips_left: Rest::default(),
            rest: None,
            leaving: None,
            at: None,
            aimed: 0.0,
            ground: 1.0,
            seen: RefCell::new(Seen { clock: 0.0, away: [Vec3::ZERO; N], speed: [Vec3::ZERO; N], hips: (Vec3::ZERO, Vec3::ZERO), roll: [0.0; 2] }),
        }
    }

    pub fn set_rig(&mut self, rig: Rig) {
        self.rig = rig;
    }

    pub fn is_playing(&self) -> bool {
        self.now.is_some()
    }

    /// From the metres of the protocol to hers.
    pub fn size(&self) -> f32 {
        self.rig.size()
    }

    /// Something of it is still to be seen.
    pub fn is_moving(&self) -> bool {
        self.now.is_some() || self.rest.is_some()
    }

    pub fn play(&mut self, way: Arc<Move>) {
        self.end();
        self.seen.get_mut().roll = [0.0; 2];
        (self.at, self.aimed) = (None, 0.0);
        self.now = Some(Playing { way, t: 0.0 });
    }

    /// The same, still looking at what she looked at.
    pub fn play_on(&mut self, way: Arc<Move>) {
        let (at, aimed) = (self.at, self.aimed);
        self.play(way);
        (self.at, self.aimed) = (at, aimed);
    }

    /// This very movement is the one in scene.
    pub fn plays(&self, way: &Arc<Move>) -> bool {
        self.now.as_ref().is_some_and(|p| Arc::ptr_eq(&p.way, way))
    }

    /// What she does now gives way: from the angle and speed each bone has.
    pub fn end(&mut self) {
        let Some(was) = self.now.take() else { return };
        self.leaving = Some((was, FADE_SEC));
        let seen = self.seen.get_mut();
        let far = seen.away.iter().map(|v| v.length()).fold(seen.hips.0.length() * 4.0, f32::max);
        let lasts = (far * 0.2).max(0.3);
        for (left, (from, speed)) in self.left.iter_mut().zip(seen.away.iter().zip(&seen.speed)) {
            *left = Rest { from: *from, speed: speed.clamp_length_max(8.0), age: 0.0, lasts };
        }
        self.hips_left = Rest { from: seen.hips.0, speed: seen.hips.1.clamp_length_max(1.0), age: 0.0, lasts };
        self.rest = Some(([Quat::IDENTITY; N], Vec3::ZERO));
    }

    /// Where the thing is now, in the world of her body.
    pub fn aim_at(&mut self, at: Option<Vec3>, dt: f32) {
        if let Some(at) = at {
            self.at = Some(self.at.map_or(at, |was| was + (at - was) * (1.0 - (-dt * 12.0).exp())));
        } else {
            self.at = None;
        }
    }

    /// `grounded`: she stands, so that her hips may move over her feet.
    pub fn step(&mut self, dt: f32, grounded: bool) {
        if !self.is_moving() && self.leaving.is_none() {
            self.ground = f32::from(grounded);
            return;
        }
        self.clock += dt;
        self.ground += (f32::from(grounded) - self.ground) * (1.0 - (-dt * 8.0).exp());
        let toward = if self.at.is_some() { dt } else { -dt };
        self.aimed = (self.aimed + toward / 0.55).clamp(0.0, 1.0);
        if let Some(now) = &mut self.now {
            now.t += dt;
            if now.way.looped && now.t > LOOP_SEC {
                self.end();
            } else if !now.way.looped && now.t >= now.way.seconds {
                self.now = None;
            }
        }
        self.leaving = self.leaving.take().map(|(p, left)| (Playing { t: p.t + dt, ..p }, left - dt)).filter(|l| l.1 > 0.0);
        if self.rest.is_some() {
            let hips = self.hips_left.step(dt);
            let turns = std::array::from_fn(|i| Quat::from_scaled_axis(self.left[i].step(dt)));
            self.rest = (self.hips_left.age < self.hips_left.lasts).then_some((turns, hips));
        }
    }

    /// How much of the movement is there at `t`: she goes into it and out of it. A first key that leaves her the time is
    /// itself the way in.
    fn weight(way: &Move, t: f32) -> f32 {
        let into = if way.leads { 1.0 } else { ease(t / way.fade_in) };
        into * if way.looped { 1.0 } else { ease((way.seconds - t) / way.fade_out) }
    }

    /// Her eyes, when all of her is turned to something: up or down and to the side.
    pub fn eyes(&self) -> Option<[f32; 2]> {
        let now = self.now.as_ref().filter(|p| p.way.aim.as_ref().is_some_and(|a| a.whole))?;
        let v = self.toward(self.at?, self.rig.head())?;
        Some([-0.10 * v.y, 0.14 * v.x].map(|a| a * Self::weight(&now.way, now.t)))
    }

    /// The way to a place of the screen from this height of her, across and up; what is near counts for less.
    fn toward(&self, at: Vec3, height: f32) -> Option<Vec3> {
        let (fit, lift) = self.rig.fit;
        let v = (at - Vec3::Y * lift) / fit.max(1e-3) - Vec3::Y * height;
        let far = v.truncate().length();
        (far > 1e-3).then(|| Vec3::new(v.x, v.y, 0.0) / far.max(0.55 * self.rig.size()))
    }

    /// Her face and what she holds, over what the clips say.
    pub fn acting(&self, out: &mut Acting) {
        if let Some(p) = self.now.as_ref().filter(|p| p.way.looped || p.t < p.way.seconds - p.way.fade_out) {
            out.face = p.way.face.or(out.face);
        }
        let now = self.now.iter().map(|p| (p, Self::weight(&p.way, p.t) * (p.t / 0.2).min(1.0)));
        for (p, weight) in now.chain(self.leaving.iter().map(|(p, left)| (p, left / FADE_SEC))) {
            let t = if p.way.looped { p.t.rem_euclid(p.way.seconds) } else { p.t };
            let [_, left, right] = at_time(&p.way.eyes, t);
            out.features[2] = out.features[2].max(left.clamp(0.0, 1.0) * weight);
            out.features[3] = out.features[3].max(right.clamp(0.0, 1.0) * weight);
            out.clouds.extend(p.way.fx.iter().filter(|c| (c.from..c.until).contains(&t)).map(|c| (c.clone(), t, weight)));
            out.props.extend(p.way.props.iter().map(|prop| Shown { prop: prop.clone(), t, weight }));
        }
    }

    /// Where each joint is and how it is turned.
    fn world(&self, q: &[Quat; N], hips: Vec3) -> [(Vec3, Quat); BODY] {
        let mut out = [(Vec3::ZERO, Quat::IDENTITY); BODY];
        out[0] = (self.rig.joints[0] + hips, q[0]);
        for i in 1..BODY {
            let (place, turn) = out[FROM[i]];
            out[i] = (place + turn * self.rig.joints[i], turn * q[i]);
        }
        out
    }

    /// Puts the movement over what she is doing.
    pub fn apply(&self, pose: &mut ClipPose) {
        let tall = self.rig.joints[0].y;
        if !self.is_moving() || pose.turns.len() != N || tall <= 0.0 {
            return;
        }
        let base: [Quat; N] = std::array::from_fn(|i| pose.turns[i].1);
        let (mut q, mut hips) = (base, pose.hips * tall);
        if let Some((turns, by)) = &self.rest {
            for (q, left) in q.iter_mut().zip(turns) {
                *q = *left * *q;
            }
            hips += *by * tall;
        }
        if let Some(now) = &self.now {
            self.act(&now.way, now.t, &mut q, &mut hips, &mut pose.placed);
        }
        let seen = &mut *self.seen.borrow_mut();
        let dt = self.clock - seen.clock;
        let fresh = dt > 1e-4;
        for i in 0..N {
            q[i] = q[i].normalize();
            let away = turn_vector(q[i] * base[i].inverse());
            if fresh {
                seen.speed[i] = if dt < 0.1 { (away - seen.away[i]) / dt } else { Vec3::ZERO };
            }
            seen.away[i] = away;
            pose.turns[i].1 = q[i];
        }
        let by = hips / tall - pose.hips;
        if fresh {
            seen.hips.1 = if dt < 0.1 { (by - seen.hips.0) / dt } else { Vec3::ZERO };
        }
        seen.hips.0 = by;
        seen.clock = self.clock;
        pose.hips = hips / tall;
    }

    fn act(&self, way: &Move, t: f32, q: &mut [Quat; N], hips: &mut Vec3, placed: &mut [f32; 2]) {
        let (size, weight) = (self.rig.size(), Self::weight(way, t));
        let feet = self.world(q, *hips);
        let aim = way.aim.as_ref().and_then(|a| Some((a, self.at?)));
        let aimed = ease(self.aimed) * weight;

        // The trunk: what was asked, and toward what she shows.
        let [x, y, z] = way.hips.at(t).map(|v| v / 100.0 * size * weight * self.ground);
        *hips += Vec3::new(x, y, z);
        let mut heading = 0.0;
        // Told where to look, she keeps to it: only her hand points.
        let share = |a: &Aim| if a.whole { 1.0 } else if way.look.keys.is_empty() { 0.6 } else { 0.0 };
        if let Some((share, at)) = aim.map(|(a, at)| (share(a), at)).filter(|a| a.0 > 0.0)
            && let Some(v) = self.toward(at, self.rig.head())
        {
            let aimed = aimed * share;
            heading = 9.0 * v.x * aimed * self.ground;
            // To touch it she leans over to it.
            let over = if aim.is_some_and(|a| a.0.touch) { -14.0 * v.x } else { 0.0 };
            let torso = [-5.0 * v.y, 15.0 * v.x, over];
            let look = [-28.0 * v.y, 31.0 * v.x, -4.0 * v.x];
            self.bend(q, |_| torso, |_| look, aimed);
        }
        q[HIPS] = Quat::from_rotation_y(heading.to_radians()) * q[HIPS];
        self.bend(q, |late| way.torso.at(t - late), |late| way.look.at(t - late), weight);
        for (side, up) in way.shoulders.at(t - 0.05).into_iter().enumerate() {
            q[SHOULDER[side]] = Quat::from_rotation_z((SIDE[side] * up * weight).to_radians()) * q[SHOULDER[side]];
        }

        // A hand that goes up takes its shoulder and a little of the trunk with it.
        let w = self.world(q, *hips);
        let goals = [0, 1].map(|side| self.goal(way, side, t, &w, aim, aimed));
        for (side, goal) in goals.iter().enumerate() {
            if let Some(g) = goal {
                let up = (w[UPPER_CHEST].1.inverse() * (g.wrist - w[UPPER_CHEST].0)).y / size;
                let up = (up / 0.55).clamp(0.0, 1.0) * g.on(0);
                q[SHOULDER[side]] = Quat::from_rotation_z((SIDE[side] * up * 13.0).to_radians()) * q[SHOULDER[side]];
                q[SPINE] = Quat::from_rotation_z((SIDE[side] * up * 1.6).to_radians()) * q[SPINE];
                hips.x -= SIDE[side] * up * 0.006 * size * self.ground;
            }
        }
        // Its bone went with that: the goal is taken again.
        let w = self.world(q, *hips);
        for side in 0..2 {
            if let Some(goal) = self.goal(way, side, t, &w, aim, aimed) {
                placed[side] = goal.on(1);
                self.arm(side, &goal, &w, q);
                self.fingers(side, &goal, q);
            }
        }
        if self.ground > 0.01 && (x.abs() + y.abs() + z.abs() > 1e-5 || heading != 0.0) {
            self.stand(q, *hips, &feet, y.max(0.0));
        }
    }

    fn bend(&self, q: &mut [Quat; N], torso: impl Fn(f32) -> [f32; 3], look: impl Fn(f32) -> [f32; 3], weight: f32) {
        for (bone, share, late) in [(SPINE, 0.3, 0.0), (CHEST, 0.35, 0.04), (UPPER_CHEST, 0.35, 0.08)] {
            q[bone] = degrees(torso(late), share * weight) * q[bone];
        }
        for (bone, share, late) in [(NECK, 0.4, 0.02), (HEAD, 0.6, 0.06)] {
            q[bone] = degrees(look(late), share * weight) * q[bone];
        }
    }

    fn goal(&self, way: &Move, side: usize, t: f32, w: &[(Vec3, Quat); BODY], aim: Option<(&Aim, Vec3)>, aimed: f32) -> Option<Goal> {
        let size = self.rig.size();
        // Shoulder first, then elbow, then wrist.
        let late = |f: &dyn Fn(f32) -> f32| std::array::from_fn(|j| f(t - j as f32 * 0.035).clamp(0.0, 1.0));
        let told = way.arms[side].as_ref().map(|arm| {
            let (one, two, k) = arm.frames(t);
            let place = w[one].0.lerp(w[two].0, k);
            let turn = w[one].1.slerp(w[two].1, k);
            let [x, y, z, px, py, pz, ..] = arm.hand.at(t);
            let [.., a, b, c, d] = arm.hand.at(t - 0.05);
            Goal {
                on: late(&|t| arm.on.at(t)[0] * Self::weight(way, t)),
                wrist: place + turn * Vec3::new(x, y, z) * size,
                pole: turn * Vec3::new(px, py, pz),
                turn: turn * Quat::from_xyzw(a, b, c, d).normalize(),
                fingers: [0.0, 0.02, 0.04, 0.05, 0.06].map(|late| arm.fingers.at(t - late)),
            }
        });
        let Some((aim, at)) = aim.filter(|a| a.0.hand == Some(side)) else { return told };
        let points = self.pointing(side, at, w, aim, t);
        let Some(mut goal) = told else { return Some(Goal { on: [aimed; 3], ..points }) };
        // Told as well: it goes from there to the pointing.
        goal.wrist = goal.wrist.lerp(points.wrist, aimed);
        goal.pole = goal.pole.lerp(points.pole, aimed);
        goal.turn = goal.turn.slerp(points.turn, aimed);
        goal.on = goal.on.map(|on| 1.0 - (1.0 - on) * (1.0 - aimed));
        Some(goal)
    }

    /// An arm held out to a place of the screen.
    fn pointing(&self, side: usize, at: Vec3, w: &[(Vec3, Quat); BODY], aim: &Aim, t: f32) -> Goal {
        let (fit, lift) = self.rig.fit;
        let (s, size, arm) = (SIDE[side], self.rig.size(), SHOULDER[side] + 1);
        let root = w[arm].0;
        let long = self.rig.joints[arm + 1].length() + self.rig.joints[arm + 2].length();
        let mut to = (at - Vec3::Y * lift) / fit.max(1e-3) - root;
        // The thing is on the glass and so is she: her arm comes a little out of it, and more when it goes across her,
        // for it not to hide her face.
        let flat = to.truncate().length();
        let across = (-to.x * s / flat.max(1e-3)).max(0.0);
        to.z = flat * (0.2 + 0.9 * across);
        let dir = to.normalize_or(Vec3::X * s);
        // Twice, as one does: there, that one.
        let beat = if aim.whole && !aim.touch { 0.045 * ((t - 0.75) * 7.0).sin().max(0.0) * f32::from((0.75..1.65).contains(&t)) } else { 0.0 };
        let near = to.length() - TO_TIP * size - if aim.touch { 0.0 } else { 0.06 * size };
        let far = near.clamp(0.45 * long, long * (if aim.touch { 0.98 } else { 0.92 } + beat));
        let (up, down) = (dir.y.max(0.0), (-dir.y).max(0.0));
        let palm = Vec3::new(-s * 0.35, -(1.0 - dir.y * dir.y), 0.6 * dir.y);
        let pole = Vec3::new(s * (0.3 + 0.7 * up + 0.3 * down), -1.0 + 0.75 * up + 0.9 * down, -0.35 + 0.35 * up - 0.4 * down + 0.5 * across);
        Goal { on: [0.0; 3], wrist: root + dir * far, pole, turn: palm_turn(side, dir, palm), fingers: [POINTING; 5] }
    }

    fn arm(&self, side: usize, goal: &Goal, w: &[(Vec3, Quat); BODY], q: &mut [Quat; N]) {
        let (s, shoulder) = (SIDE[side], SHOULDER[side]);
        let [upper, lower, hand] = [1, 2, 3].map(|i| shoulder + i);
        let size = self.rig.size();
        let wrist = clear_of(w[UPPER_CHEST], w[HEAD], goal.wrist, size);
        let bones = [self.rig.joints[lower], self.rig.joints[hand]];
        let [mut a, mut b] = reach(w[upper].0, bones, wrist, goal.pole, Vec3::Y, -s);
        // An elbow that would be inside her goes round, the more the deeper it is.
        let deep = 1.0 - in_trunk(w[UPPER_CHEST], w[upper].0 + a * bones[0], size).0;
        if deep > 0.0 {
            let out = w[UPPER_CHEST].1 * Vec3::new(s, -0.4, 0.0);
            [a, b] = reach(w[upper].0, bones, wrist, goal.pole.normalize_or(out) + out * deep * 4.0, Vec3::Y, -s);
        }
        // The turn of the hand is shared with the forearm, or the wrist would collapse.
        let local = b.inverse() * goal.turn;
        let twist = 2.0 * local.x.atan2(local.w);
        let mut seen = self.seen.borrow_mut();
        let twist = twist - std::f32::consts::TAU * ((twist - seen.roll[side]) / std::f32::consts::TAU).round();
        seen.roll[side] = twist;
        let bend = turn_vector(local * Quat::from_rotation_x(twist).inverse()).clamp_length_max(MOST_BEND.to_radians());
        let most = MOST_TWIST.to_radians();
        let fore = (twist * 0.6).clamp(-most, most);
        let rest = (twist - fore).clamp(-0.6 * most, 0.6 * most);
        let goals = [
            w[shoulder].1.inverse() * a,
            a.inverse() * b * Quat::from_rotation_x(fore),
            Quat::from_rotation_x(-fore) * Quat::from_scaled_axis(bend) * Quat::from_rotation_x(fore + rest),
        ];
        for (j, (bone, to)) in [upper, lower, hand].into_iter().zip(goals).enumerate() {
            q[bone] = q[bone].slerp(to, goal.on(j));
        }
    }

    fn fingers(&self, side: usize, goal: &Goal, q: &mut [Quat; N]) {
        const SPREAD: [f32; 4] = [1.0, 0.2, -0.6, -1.4];
        let s = SIDE[side];
        for bone in 0..15 {
            // Thumb first in the skeleton, last in the values. The little finger leads.
            let (finger, joint) = ((bone / 3 + 4) % 5, bone % 3);
            let shape = &goal.fingers[[4, 2, 1, 0, 3][finger]];
            let v = shape[finger * 3 + joint];
            let turn = match (finger, joint) {
                (4, 0) => degrees([shape[15], s * v * 0.6, -s * v.max(0.0) * 0.4], 1.0),
                (4, _) => degrees([0.0, s * v, -s * v * 0.25], 1.0),
                (_, 0) => degrees([0.0, -s * SPREAD[finger] * shape[16], -s * v], 1.0),
                _ => degrees([0.0, 0.0, -s * v], 1.0),
            };
            let bone = FINGER[side] + bone;
            q[bone] = q[bone].slerp(turn, goal.on(2));
        }
    }

    /// Both feet where they were, whatever the hips do; `rise`: up on her toes.
    fn stand(&self, q: &mut [Quat; N], hips: Vec3, feet: &[(Vec3, Quat); BODY], rise: f32) {
        let w = self.world(q, hips);
        let size = self.rig.size();
        let up = rise.min(0.09 * size);
        let tilt = (up / (0.115 * size)).clamp(0.0, 1.0).asin();
        for side in 0..2 {
            let [thigh, shin, foot, toes] = [0, 1, 2, 3].map(|i| THIGH[side] + i);
            let (place, turn) = feet[foot];
            // Her knees go where her feet look.
            let ahead = turn * Vec3::new(SIDE[side] * 0.12, 0.0, 1.0);
            let [a, b] = reach(w[thigh].0, [self.rig.joints[shin], self.rig.joints[foot]], place + Vec3::new(0.0, up, up * 0.35), ahead, Vec3::X, 1.0);
            let turn = turn * Quat::from_rotation_x(tilt);
            for (bone, to) in [(thigh, w[HIPS].1.inverse() * a), (shin, a.inverse() * b), (foot, b.inverse() * turn), (toes, Quat::from_rotation_x(-tilt) * q[toes])] {
                q[bone] = q[bone].slerp(to, self.ground);
            }
        }
    }
}

/// Where a hand has to be this frame.
struct Goal {
    /// For the upper arm, the forearm and the hand.
    on: [f32; 3],
    wrist: Vec3,
    pole: Vec3,
    turn: Quat,
    /// The shape at five moments: the fingers close one after the other.
    fingers: [[f32; 17]; 5],
}

impl Goal {
    fn on(&self, joint: usize) -> f32 {
        self.on[joint]
    }
}
