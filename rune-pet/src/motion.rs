//! Recorded motion: `models/anim/index.json` and its `.vrma` files (`VRMC_vrm_animation` 1.0).
//!
//! Every frame each bone has one source: the still pose, the body clip, the talking clip or the
//! gesture. When a bone's source changes, what it was doing (angle and speed) fades into the new
//! one with a soft start and a soft end, so any change can be interrupted at any moment without a jump.

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, OnceLock};

use glam::{EulerRot, Quat, Vec3};
use serde::Deserialize;
use serde_json::Value;

use crate::gait::{Cue, Move, Moves};
use crate::harness::HarnessMood;
use crate::poses::Pose;
use crate::props::{Cloud, Keys, Prop, Shown, at_time};
use crate::protocol::{EmotionKind, GestureKind};

/// Legs first, so that the upper body is one range.
pub const BONES: [&str; 54] = [
    "hips", "leftUpperLeg", "leftLowerLeg", "leftFoot", "leftToes", "rightUpperLeg", "rightLowerLeg", "rightFoot", "rightToes",
    "spine", "chest", "upperChest", "neck", "head",
    "leftShoulder", "leftUpperArm", "leftLowerArm", "leftHand",
    "rightShoulder", "rightUpperArm", "rightLowerArm", "rightHand",
    "leftThumbMetacarpal", "leftThumbProximal", "leftThumbDistal",
    "leftIndexProximal", "leftIndexIntermediate", "leftIndexDistal",
    "leftMiddleProximal", "leftMiddleIntermediate", "leftMiddleDistal",
    "leftRingProximal", "leftRingIntermediate", "leftRingDistal",
    "leftLittleProximal", "leftLittleIntermediate", "leftLittleDistal",
    "rightThumbMetacarpal", "rightThumbProximal", "rightThumbDistal",
    "rightIndexProximal", "rightIndexIntermediate", "rightIndexDistal",
    "rightMiddleProximal", "rightMiddleIntermediate", "rightMiddleDistal",
    "rightRingProximal", "rightRingIntermediate", "rightRingDistal",
    "rightLittleProximal", "rightLittleIntermediate", "rightLittleDistal",
    "leftEye", "rightEye",
];
const N: usize = BONES.len();
const UPPER: usize = 9;
const FPS: f32 = 30.0;
/// What she held fades in this time when a gesture ends or is cut short.
const FADE_SEC: f32 = 0.22;
/// Between two idle variations, in seconds.
const VARIATION: (f32, f32) = (8.0, 20.0);

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Idle,
    Talk,
    Gesture,
    Move,
    Rest,
    /// With the orb that only the panel draws.
    Orb,
}

#[derive(Deserialize)]
struct Entry {
    kind: Kind,
    #[serde(default)]
    body: String,
    #[serde(default, rename = "loop")]
    looped: bool,
    #[serde(default = "quarter", rename = "in")]
    fade_in: f32,
    #[serde(default = "quarter", rename = "out")]
    fade_out: f32,
    #[serde(default)]
    emotions: Vec<String>,
    #[serde(default = "one")]
    weight: f32,
    /// Her face turns on purpose: the eyes go with it instead of staying on him.
    #[serde(default)]
    turns: bool,
    #[serde(default)]
    face: String,
    #[serde(default)]
    mouth: Keys<3>,
    #[serde(default)]
    eyes: Keys<3>,
    #[serde(default)]
    props: Vec<Prop>,
    #[serde(default)]
    fx: Vec<Cloud>,
    /// How far the hands and the props go: above the head joint and sideways.
    #[serde(default)]
    reach: [f32; 2],
    /// Needs room on both sides and behind: the edge of a window has it, her seat of ice does not.
    #[serde(default)]
    wide: bool,
}

fn quarter() -> f32 {
    0.25
}

fn one() -> f32 {
    1.0
}

#[derive(Clone, Copy, Debug)]
struct Frame {
    turns: [Quat; N],
    /// Hips away from their rest place, in hip heights.
    hips: Vec3,
}

const STILL: Frame = Frame { turns: [Quat::IDENTITY; N], hips: Vec3::ZERO };

struct Clip {
    kind: Kind,
    upper: bool,
    looks_elsewhere: bool,
    looped: bool,
    fade_in: f32,
    fade_out: f32,
    emotions: Vec<EmotionKind>,
    weight: f32,
    /// The face it is made with.
    face: Option<EmotionKind>,
    /// `[time, open, round]` and `[time, left, right]` lids.
    mouth: Keys<3>,
    eyes: Keys<3>,
    props: Vec<Arc<Prop>>,
    fx: Vec<Arc<Cloud>>,
    reach: [f32; 2],
    wide: bool,
    seconds: f32,
    /// Its index says where it takes her.
    goes: bool,
    /// Bones the file moves.
    has: [bool; N],
    frames: Vec<Frame>,
}

impl Clip {
    fn at(&self, t: f32) -> Frame {
        let last = self.frames.len() - 1;
        let f = (if self.looped { t.rem_euclid(self.seconds) } else { t.clamp(0.0, self.seconds) } * FPS).min(last as f32);
        let (i, k) = (f as usize, f.fract());
        let (a, b) = (&self.frames[i], &self.frames[(i + 1).min(last)]);
        Frame { turns: std::array::from_fn(|n| a.turns[n].lerp(b.turns[n], k)), hips: a.hips.lerp(b.hips, k) }
    }
}

/// Seen in a mirror: left and right change places.
fn mirrored(f: &Frame) -> Frame {
    static OTHER: OnceLock<[usize; N]> = OnceLock::new();
    let other = OTHER.get_or_init(|| std::array::from_fn(|i| {
        let name = BONES[i];
        let twin = name.strip_prefix("left").map(|b| format!("right{b}")).or_else(|| name.strip_prefix("right").map(|b| format!("left{b}")));
        twin.and_then(|t| BONES.iter().position(|b| *b == t)).unwrap_or(i)
    }));
    Frame {
        turns: std::array::from_fn(|i| {
            let q = f.turns[other[i]];
            Quat::from_xyzw(q.x, -q.y, -q.z, q.w)
        }),
        hips: Vec3::new(-f.hips.x, f.hips.y, f.hips.z),
    }
}

/// See `Motion::acting`.
#[derive(Clone, Debug, Default)]
pub struct Acting {
    pub face: Option<EmotionKind>,
    pub features: [f32; 4],
    pub props: Vec<Shown>,
    /// Each with its moment and its strength.
    pub clouds: Vec<(Arc<Cloud>, f32, f32)>,
}

/// All the clips, by name.
#[derive(Default)]
pub struct Library {
    clips: Vec<Clip>,
    names: HashMap<String, usize>,
    /// The ones that take her somewhere: walks, for now.
    moves: Moves,
    /// How far the hands go in those, above the head joint and sideways.
    moves_reach: (f32, f32),
}

static LIBRARY: OnceLock<Library> = OnceLock::new();

pub fn library() -> &'static Library {
    LIBRARY.get_or_init(Library::default)
}

/// Reads the clips once, at the start. A file that cannot be read is left out: its still pose stays.
pub fn load(root: &Path) {
    let _ = LIBRARY.set(Library::load(&root.join("models/anim")));
}

impl Library {
    fn load(dir: &Path) -> Self {
        let mut out = Self::default();
        let Ok(text) = std::fs::read(dir.join("index.json")) else { return out };
        let index: std::collections::BTreeMap<String, Value> = serde_json::from_slice(&text).unwrap_or_else(|e| {
            eprintln!("index.json: {e}");
            Default::default()
        });
        for (name, entry) in index {
            if entry["kind"] == "orb" {
                continue;
            }
            let file = dir.join(format!("{name}.vrma"));
            let clip = serde_json::from_value::<Entry>(entry).map_err(|e| e.to_string())
                .and_then(|entry| read_clip(&std::fs::read(&file).map_err(|e| e.to_string())?, entry, false));
            match clip {
                Ok(clip) => {
                    out.names.insert(name, out.clips.len());
                    out.clips.push(clip);
                }
                Err(why) => eprintln!("{}: {why}", file.display()),
            }
        }
        out.load_moves(&dir.join("pet"));
        out
    }

    fn load_moves(&mut self, dir: &Path) {
        let Ok(text) = std::fs::read(dir.join("index.json")) else { return };
        let index: std::collections::BTreeMap<String, Value> = serde_json::from_slice(&text).unwrap_or_else(|e| {
            eprintln!("pet/index.json: {e}");
            Default::default()
        });
        for (name, mut entry) in index {
            let file = dir.join(format!("{name}.vrma"));
            let read = serde_json::from_value::<Move>(entry.clone()).map_err(|e| e.to_string()).and_then(|way| {
                entry["kind"] = "move".into();
                let entry: Entry = serde_json::from_value(entry).map_err(|e| e.to_string())?;
                Ok((way, read_clip(&std::fs::read(&file).map_err(|e| e.to_string())?, entry, true)?))
            });
            match read {
                Ok((way, clip)) => {
                    self.moves_reach = (self.moves_reach.0.max(clip.reach[0]), self.moves_reach.1.max(clip.reach[1]));
                    self.names.insert(name.clone(), self.clips.len());
                    self.clips.push(clip);
                    self.moves.insert(name, way);
                }
                Err(why) => eprintln!("{}: {why}", file.display()),
            }
        }
    }

    pub fn moves(&self) -> &Moves {
        &self.moves
    }

    /// The first frame of a clip: its turns, in the order of `BONES`, and its hips.
    pub fn turns(&self, name: &str) -> Option<([Quat; N], Vec3)> {
        self.names.get(name).map(|i| self.clips[*i].at(0.0)).map(|f| (f.turns, f.hips))
    }

    pub fn is_empty(&self) -> bool {
        self.clips.is_empty()
    }

    /// Gestures the clips take over, with how long each lasts.
    pub fn gestures(&self) -> Vec<(GestureKind, f32)> {
        self.names.iter()
            .filter(|(_, i)| self.clips[**i].kind == Kind::Gesture)
            .filter_map(|(name, i)| Some((GestureKind::from_name(name)?, self.clips[*i].seconds)))
            .collect()
    }

    pub fn gesture(&self, name: &str) -> Option<usize> {
        self.names.get(name).copied().filter(|i| self.clips[*i].kind == Kind::Gesture)
    }

    /// How far the props go, and the hands of the moves, above the head joint and sideways: the rest is measured with the body.
    pub fn props_reach(&self) -> (f32, f32) {
        self.clips.iter().filter(|c| !c.props.is_empty()).fold(self.moves_reach, |(up, aside), c| (up.max(c.reach[0]), aside.max(c.reach[1])))
    }

    /// The clip for a pose of the pet.
    fn pose(&self, name: &str) -> Option<usize> {
        let name = match name {
            "sit" => "sit_idle",
            "sleep_sit" => "sleep",
            "stretch" => "idle_stretch",
            "react" => "shy",
            other => other,
        };
        self.names.get(name).copied()
    }

    /// The widest and highest moments of every clip, to know how much room she needs.
    pub fn extremes(&self) -> Vec<ClipPose> {
        let mut out = Vec::new();
        for clip in self.clips.iter().filter(|c| !c.goes) {
            // Reach of the hands on a body of unit proportions is enough to pick the moments.
            let reach = |f: &Frame| {
                let trunk = f.turns[0] * f.turns[9] * f.turns[10] * f.turns[11];
                [(1.0, 15), (-1.0, 19)].map(|(side, arm)| {
                    let shoulder = trunk * f.turns[arm - 1];
                    let upper = shoulder * f.turns[arm];
                    let lower = upper * f.turns[arm + 1];
                    let x = Vec3::X * side;
                    f.hips + trunk * (x * 0.12 + Vec3::Y * 0.5) + upper * (x * 0.27) + lower * (x * 0.45)
                })
            };
            let steps: Vec<_> = clip.frames.iter().step_by(3).map(|f| (f, reach(f))).collect();
            let mut keep = |key: &dyn Fn(&[Vec3; 2]) -> f32| {
                if let Some((frame, _)) = steps.iter().max_by(|a, b| key(&a.1).total_cmp(&key(&b.1))) {
                    out.push(ClipPose { turns: named(frame, &clip.has), hips: frame.hips, ..ClipPose::default() });
                }
            };
            keep(&|h| h[0].x);
            keep(&|h| -h[1].x);
            keep(&|h| h[0].y.max(h[1].y));
        }
        out
    }
}

fn named(frame: &Frame, has: &[bool; N]) -> Vec<(&'static str, Quat)> {
    (0..N).filter(|i| has[*i]).map(|i| (BONES[i], frame.turns[i])).collect()
}

/// Turns that take the place of the still pose's, in the normalised rig.
#[derive(Clone, Debug, Default)]
pub struct ClipPose {
    pub turns: Vec<(&'static str, Quat)>,
    pub hips: Vec3,
    /// How much each hand, left and right, is where something put it: that arm stays as it is told.
    pub placed: [f32; 2],
}

// -------------------------------------------------------------------------------- the file

fn read_clip(bytes: &[u8], entry: Entry, goes: bool) -> Result<Clip, String> {
    let bad = || "arquivo fora do formato".to_string();
    if bytes.len() < 28 || &bytes[..4] != b"glTF" {
        return Err(bad());
    }
    let length = u32::from_le_bytes(bytes[12..16].try_into().unwrap()) as usize;
    let doc: Value = serde_json::from_slice(bytes.get(20..20 + length).ok_or_else(bad)?).map_err(|e| e.to_string())?;
    let bin = bytes.get(28 + length..).ok_or_else(bad)?;
    let number = |v: &Value, path: &str| v.pointer(path).and_then(Value::as_u64).map(|x| x as usize);

    let floats = |index: usize, width: usize| -> Option<Vec<f32>> {
        let a = doc.pointer(&format!("/accessors/{index}"))?;
        let view = doc.pointer(&format!("/bufferViews/{}", number(a, "/bufferView")?))?;
        let short = match number(a, "/componentType")? {
            5126 => false,
            5122 => true,
            _ => return None,
        };
        let size = if short { 2 } else { 4 };
        let stride = number(view, "/byteStride").unwrap_or(width * size);
        let start = number(view, "/byteOffset").unwrap_or(0) + number(a, "/byteOffset").unwrap_or(0);
        let mut out = Vec::new();
        for i in 0..number(a, "/count")? {
            for c in 0..width {
                let b = bin.get(start + i * stride + c * size..)?.get(..size)?;
                out.push(if short {
                    (f32::from(i16::from_le_bytes([b[0], b[1]])) / 32767.0).max(-1.0)
                } else {
                    f32::from_le_bytes([b[0], b[1], b[2], b[3]])
                });
            }
        }
        Some(out)
    };

    // Rest pose of the file's own skeleton.
    let nodes = doc["nodes"].as_array().ok_or_else(bad)?;
    let mut parent = vec![None; nodes.len()];
    for (i, n) in nodes.iter().enumerate() {
        for c in n["children"].as_array().into_iter().flatten().filter_map(Value::as_u64) {
            *parent.get_mut(c as usize).ok_or_else(bad)? = Some(i);
        }
    }
    let list = |v: &Value| -> Vec<f32> { v.as_array().into_iter().flatten().filter_map(Value::as_f64).map(|x| x as f32).collect() };
    let turn_of = |i: usize| match list(&nodes[i]["rotation"])[..] {
        [x, y, z, w] => Quat::from_xyzw(x, y, z, w).normalize(),
        _ => Quat::IDENTITY,
    };
    let place_of = |i: usize| match list(&nodes[i]["translation"])[..] {
        [x, y, z] => Vec3::new(x, y, z),
        _ => Vec3::ZERO,
    };
    let scale_of = |i: usize| match list(&nodes[i]["scale"])[..] {
        [x, y, z] => Vec3::new(x, y, z),
        _ => Vec3::ONE,
    };
    // Of the parent: what carries a node's own values into the world.
    let above = |i: usize| {
        let (mut turn, mut move_, mut at) = (Quat::IDENTITY, glam::Mat4::IDENTITY, parent[i]);
        let mut guard = 0;
        while let Some(p) = at.filter(|_| guard < 200) {
            turn = turn_of(p) * turn;
            move_ = glam::Mat4::from_scale_rotation_translation(scale_of(p), turn_of(p), place_of(p)) * move_;
            at = parent[p];
            guard += 1;
        }
        (turn, move_)
    };

    let bones = doc.pointer("/extensions/VRMC_vrm_animation/humanoid/humanBones").and_then(Value::as_object).ok_or_else(bad)?;
    let bone_of: HashMap<usize, usize> = bones.iter()
        .filter_map(|(name, b)| Some((number(b, "/node").filter(|n| *n < nodes.len())?, BONES.iter().position(|x| x == name)?)))
        .collect();

    let animation = doc.pointer("/animations/0").ok_or_else(bad)?;
    let mut tracks = Vec::new();
    let mut seconds = 0.0f32;
    for channel in animation["channels"].as_array().into_iter().flatten() {
        let Some((node, bone)) = number(channel, "/target/node").and_then(|n| Some((n, *bone_of.get(&n)?))) else { continue };
        let turning = match channel.pointer("/target/path").and_then(Value::as_str) {
            Some("rotation") => true,
            Some("translation") if bone == 0 => false,
            _ => continue,
        };
        let sampler = animation.pointer(&format!("/samplers/{}", number(channel, "/sampler").ok_or_else(bad)?)).ok_or_else(bad)?;
        let how = sampler["interpolation"].as_str().unwrap_or("LINEAR");
        if how == "CUBICSPLINE" {
            return Err("interpolação CUBICSPLINE".into());
        }
        let width = if turning { 4 } else { 3 };
        let times = number(sampler, "/input").and_then(|i| floats(i, 1)).ok_or_else(bad)?;
        let values = number(sampler, "/output").and_then(|i| floats(i, width)).ok_or_else(bad)?;
        if times.is_empty() || values.len() != times.len() * width {
            return Err(bad());
        }
        seconds = seconds.max(times[times.len() - 1]);
        tracks.push((node, bone, turning, how == "STEP", times, values));
    }
    if tracks.is_empty() || seconds <= 0.0 {
        return Err("sem movimento".into());
    }

    let count = (seconds * FPS).round() as usize + 1;
    let mut frames = vec![STILL; count];
    let mut has = [false; N];
    for (node, bone, turning, step, times, values) in tracks {
        let (over, to_world) = above(node);
        let rest = over * turn_of(node);
        let height = to_world.transform_point3(place_of(node)).y.max(1e-4);
        let origin = to_world.transform_point3(place_of(node));
        has[bone] = true;
        let mut i = 0;
        for (f, frame) in frames.iter_mut().enumerate() {
            let t = f as f32 / FPS;
            while i + 2 < times.len() && times[i + 1] <= t {
                i += 1;
            }
            let j = (i + 1).min(times.len() - 1);
            let k = if i == j { 0.0 } else { ((t - times[i]) / (times[j] - times[i]).max(1e-6)).clamp(0.0, 1.0) };
            let k = if step { k.floor() } else { k };
            if turning {
                let q = |i: usize| Quat::from_slice(&values[i * 4..i * 4 + 4]).normalize();
                frame.turns[bone] = (over * q(i).slerp(q(j), k) * rest.inverse()).normalize();
            } else {
                let p = Vec3::from_slice(&values[i * 3..]).lerp(Vec3::from_slice(&values[j * 3..]), k);
                frame.hips = (to_world.transform_point3(p) - origin) / height;
            }
        }
    }
    // She stays where the pet puts her: only the sway around the clip's own middle is kept. A clip that goes
    // somewhere already has its way taken out.
    let middle = if goes { Vec3::ZERO } else { frames.iter().map(|f| f.hips).sum::<Vec3>() / count as f32 };
    for f in &mut frames {
        f.hips -= Vec3::new(middle.x, 0.0, middle.z);
    }
    for i in 1..count {
        let before = frames[i - 1].turns;
        for (q, b) in frames[i].turns.iter_mut().zip(before) {
            if q.dot(b) < 0.0 {
                *q = -*q;
            }
        }
    }
    Ok(Clip {
        goes,
        kind: entry.kind,
        upper: entry.body == "upper",
        looks_elsewhere: entry.turns,
        face: EmotionKind::from_name(&entry.face),
        mouth: entry.mouth,
        eyes: entry.eyes,
        props: entry.props.into_iter().map(Arc::new).collect(),
        fx: entry.fx.into_iter().map(Arc::new).collect(),
        reach: entry.reach,
        wide: entry.wide,
        looped: entry.looped,
        fade_in: entry.fade_in,
        fade_out: entry.fade_out,
        emotions: entry.emotions.iter().filter_map(|e| EmotionKind::from_name(e)).collect(),
        weight: entry.weight.max(0.0),
        seconds: (count - 1) as f32 / FPS,
        has,
        frames,
    })
}

// ------------------------------------------------------------------------------ the player

/// What she should be doing this frame.
#[derive(Clone, Copy, Debug, Default)]
pub struct Wish<'a> {
    pub pose: &'a str,
    /// She sits between two arms of ice.
    pub narrow: bool,
    /// The clip, and the moment of it, that go with where she is.
    pub cue: Option<Cue>,
    pub mood: EmotionKind,
    pub talking: bool,
    pub listening: bool,
    pub thinking: bool,
    /// What the work is like: a gesture when it changes, then a way of standing.
    pub work: Option<HarnessMood>,
    /// The newest gesture, and how many there have been.
    pub gesture: Option<(GestureKind, u32)>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Playing {
    clip: usize,
    t: f32,
    /// When it gives way.
    until: f32,
    /// Tells two runs of one clip apart.
    run: u32,
    mirror: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Plan {
    Nothing,
    Named(usize),
    /// Led by the pet: the clip, and whether it is mirrored.
    Led(usize, bool),
    /// Standing, with this as what she comes back to.
    Idle(Option<usize>),
}

pub struct Motion {
    library: &'static Library,
    plan: Plan,
    body: Option<Playing>,
    talk: Option<(EmotionKind, Playing)>,
    gesture: Option<Playing>,
    /// The gesture that just gave way, while what she held fades.
    leaving: Option<(Playing, f32)>,
    gestures_seen: u32,
    next_variation: f32,
    work: Option<HarnessMood>,
    runs: u32,
    seed: u32,

    out: Frame,
    /// Speed of each bone as shown, in radians a second.
    speed: [Vec3; N],
    hips_speed: Vec3,
    left: [Rest; N],
    hips_left: Rest,
    source: [u32; N],
    started: bool,
    /// How much of her is a clip, for the made-up sway to step back.
    pub amount: f32,
    /// How much her face follows a clip and not him.
    pub elsewhere: f32,
}

pub(crate) fn turn_vector(q: Quat) -> Vec3 {
    let q = if q.w < 0.0 { -q } else { q };
    q.to_scaled_axis()
}

/// What is left of a bone's previous source: how far and how fast it was from the new one.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Rest {
    pub from: Vec3,
    pub speed: Vec3,
    pub age: f32,
    pub lasts: f32,
}

impl Rest {
    pub fn step(&mut self, dt: f32) -> Vec3 {
        self.age += dt;
        if self.age >= self.lasts {
            return Vec3::ZERO;
        }
        let u = self.age / self.lasts;
        let done = u * u * u * (u * (u * 6.0 - 15.0) + 10.0);
        self.from * (1.0 - done) + self.speed * (self.age * (1.0 - u).powi(3))
    }
}

impl Motion {
    pub fn new(library: &'static Library) -> Self {
        Self {
            library,
            plan: Plan::Nothing,
            body: None,
            talk: None,
            gesture: None,
            leaving: None,
            gestures_seen: 0,
            next_variation: 3.0,
            work: None,
            runs: 0,
            // Another order each time she comes up; the captures stay the same.
            seed: if cfg!(test) || rune::is_headless() {
                0x5EED
            } else {
                std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(1, |t| t.subsec_nanos())
            },
            out: STILL,
            speed: [Vec3::ZERO; N],
            hips_speed: Vec3::ZERO,
            left: [Rest::default(); N],
            hips_left: Rest::default(),
            source: [0; N],
            started: false,
            amount: 0.0,
            elsewhere: 0.0,
        }
    }

    fn rand(&mut self) -> f32 {
        self.seed = self.seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        (self.seed >> 8) as f32 / (1u32 << 24) as f32
    }

    fn play(&mut self, clip: usize) -> Playing {
        self.runs += 1;
        let c = &self.library.clips[clip];
        let until = if c.looped { c.seconds } else { (c.seconds - c.fade_out).max(c.seconds * 0.5) };
        Playing { clip, t: 0.0, until, run: self.runs, mirror: false }
    }

    /// By weight, and not the one that just played when there is another.
    fn pick(&mut self, last: Option<usize>, fits: impl Fn(&Clip) -> bool) -> Option<usize> {
        let all: Vec<usize> = (0..self.library.clips.len())
            .filter(|i| self.library.clips[*i].weight > 0.0 && fits(&self.library.clips[*i]))
            .collect();
        let fresh: Vec<usize> = all.iter().copied().filter(|i| Some(*i) != last).collect();
        let from = if fresh.is_empty() { all } else { fresh };
        let total: f32 = from.iter().map(|i| self.library.clips[*i].weight).sum();
        let mut at = self.rand() * total;
        for i in &from {
            at -= self.library.clips[*i].weight;
            if at <= 0.0 {
                return Some(*i);
            }
        }
        from.last().copied()
    }

    /// The idle she always comes back to.
    fn home(&self) -> Option<usize> {
        let idle = |i: &usize| self.library.clips[*i].kind == Kind::Idle && self.library.clips[*i].looped;
        self.library.names.get("idle").copied().filter(|i| idle(i)).or_else(|| {
            (0..self.library.clips.len()).filter(|i| idle(i))
                .max_by(|a, b| self.library.clips[*a].weight.total_cmp(&self.library.clips[*b].weight))
        })
    }

    fn choose(&mut self, dt: f32, wish: &Wish) {
        let named = |name: &str| self.library.names.get(name).copied();
        let home = if wish.listening { named("listen") } else if wish.thinking { named("think") } else { None }.or_else(|| self.home());
        let led = wish.cue.and_then(|cue| Some(Plan::Led(named(cue.clip)?, cue.mirror)));
        let plan = if let Some(led) = led {
            led
        } else if matches!(wish.pose, "idle" | "sleep") || wish.work.is_some() {
            // The clip that sleeps needs a seat; standing, she nods off where she is.
            Plan::Idle(home)
        } else {
            self.library.pose(wish.pose).map_or(Plan::Nothing, Plan::Named)
        };
        for p in [self.body.as_mut(), self.talk.as_mut().map(|t| &mut t.1), self.gesture.as_mut()].into_iter().flatten() {
            p.t += dt;
        }
        // A gesture the pet began is played to its end, unless she has to move.
        let unfinished = self.body.is_some_and(|b| b.t < b.until && self.library.clips[b.clip].kind == Kind::Gesture);
        if plan != self.plan && unfinished && matches!(plan, Plan::Idle(_)) && matches!(self.plan, Plan::Named(_)) {
            self.plan = plan;
        } else if plan != self.plan {
            self.plan = plan;
            self.body = match plan {
                Plan::Nothing => None,
                Plan::Named(i) => Some(self.play(i)),
                Plan::Led(i, mirror) => Some(Playing { until: f32::MAX, mirror, ..self.play(i) }),
                Plan::Idle(home) => home.map(|i| self.play(i)),
            };
        }
        if let (Plan::Led(..), Some(cue), Some(p)) = (plan, wish.cue, &mut self.body) {
            // Her body follows the ground, not the clock.
            p.t = cue.t;
        }
        let over = self.body.is_some_and(|b| b.t >= b.until);
        match plan {
            // Seated for a while, she changes how she sits.
            Plan::Named(i) if over && self.library.names.get("sit_idle") == Some(&i) => {
                let last = self.body.map(|b| b.clip);
                let clip = self.pick(last, |c| c.kind == Kind::Rest && c.looped && !(wish.narrow && c.wide) && (c.emotions.is_empty() || c.emotions.contains(&wish.mood))).unwrap_or(i);
                let rounds = 2.0 + 2.0 * self.rand();
                let playing = self.play(clip);
                self.body = Some(Playing { until: playing.until * rounds.floor(), ..playing });
            }
            // Held longer than the clip lasts: she goes back to standing.
            Plan::Named(i) if over && !self.library.clips[i].looped => self.body = home.map(|h| self.play(h)),
            Plan::Idle(_) => {
                let at_home = self.body.is_none_or(|b| Some(b.clip) == home);
                if !at_home && over {
                    self.body = home.map(|i| self.play(i));
                    self.next_variation = VARIATION.0 + self.rand() * (VARIATION.1 - VARIATION.0);
                } else if at_home && self.gesture.is_none() && !(wish.talking || wish.listening || wish.thinking) {
                    let asleep = wish.pose == "sleep" || wish.work == Some(HarnessMood::Sleep);
                    self.next_variation -= if asleep { 0.0 } else { dt };
                    if self.next_variation <= 0.0 {
                        self.next_variation = VARIATION.0;
                        let mood = match wish.work {
                            Some(HarnessMood::Celebrate) => EmotionKind::Happy,
                            Some(HarnessMood::Worried) => EmotionKind::Confused,
                            _ => wish.mood,
                        };
                        // At work she stops to think as often as not.
                        let ponder = matches!(wish.work, Some(HarnessMood::Working | HarnessMood::Worried)) && self.rand() < 0.5;
                        let clip = named("think").filter(|_| ponder)
                            .or_else(|| self.pick(home, |c| c.kind == Kind::Idle && (c.emotions.is_empty() || c.emotions.contains(&mood))));
                        if let Some(i) = clip.filter(|i| Some(*i) != home) {
                            self.body = Some(self.play(i));
                        }
                    }
                }
            }
            _ => {}
        }

        match wish.talking.then_some(wish.mood) {
            None => self.talk = None,
            Some(mood) => {
                let stale = self.talk.is_none_or(|(m, p)| m != mood || p.t >= p.until);
                if stale {
                    let last = self.talk.map(|(_, p)| p.clip);
                    let talk = |c: &Clip| c.kind == Kind::Talk;
                    let clip = if self.library.clips.iter().any(|c| talk(c) && c.emotions.contains(&mood)) {
                        self.pick(last, |c| talk(c) && c.emotions.contains(&mood))
                    } else {
                        self.pick(last, |c| talk(c) && (c.emotions.is_empty() || c.emotions.contains(&EmotionKind::Neutral)))
                    };
                    // One loop alone goes on as it is.
                    if clip != last || self.talk.is_none() {
                        // From anywhere in its loop, and for a while of its own.
                        self.talk = clip.map(|i| {
                            let t = self.rand() * self.library.clips[i].seconds;
                            (mood, Playing { t, until: t + 7.0 + 7.0 * self.rand(), ..self.play(i) })
                        });
                    } else if let Some((m, p)) = &mut self.talk {
                        *m = mood;
                        p.until += 7.0;
                    }
                }
            }
        }

        if self.gesture.is_some_and(|g| g.t >= g.until) {
            self.gesture = None;
        }
        if wish.work != self.work {
            self.work = wish.work;
            let gesture = match wish.work {
                Some(HarnessMood::Celebrate) => named("cheer"),
                Some(HarnessMood::Wave) => named("wave"),
                Some(HarnessMood::Worried) => named("look_away"),
                _ => None,
            };
            if let Some(i) = gesture {
                self.gesture = Some(self.play(i));
            }
        }
        if let Some((kind, count)) = wish.gesture.filter(|(_, count)| *count != self.gestures_seen) {
            self.gestures_seen = count;
            let clip = self.library.names.iter()
                .find(|(name, i)| self.library.clips[**i].kind == Kind::Gesture && GestureKind::from_name(name) == Some(kind))
                .map(|(_, i)| *i);
            self.gesture = clip.map(|i| self.play(i));
        }
    }

    pub fn step(&mut self, dt: f32, still: &Pose, wish: &Wish) {
        if self.library.is_empty() {
            return;
        }
        let before = self.gesture;
        self.choose(dt, wish);
        if let Some(gone) = before.filter(|b| self.gesture.is_none_or(|g| g.run != b.run)) {
            self.leaving = Some((gone, FADE_SEC));
        }
        self.leaving = self.leaving.map(|(p, left)| (Playing { t: p.t + dt, ..p }, left - dt)).filter(|l| l.1 > 0.0);

        let mut goal = STILL;
        for (turn, name) in goal.turns.iter_mut().zip(BONES) {
            if let Some([x, y, z]) = still.get(name) {
                *turn = Quat::from_euler(EulerRot::XYZ, *x, *y, *z);
            }
        }
        let mut next = goal;
        let mut source = [0u32; N];
        let mut fade = [0.3f32; N];
        let grounded = matches!(self.plan, Plan::Idle(_)) && self.body.is_some();
        // On the edge of a window the pet itself says how high she sits.
        let seated = matches!(wish.pose, "sit" | "sleep_sit");
        let free = !(matches!(self.plan, Plan::Led(..)) && wish.cue.is_some_and(|c| c.whole));
        let layers = [
            self.body.map(|p| (p, false)),
            self.talk.filter(|_| free).map(|(_, p)| (p, !grounded)),
            self.gesture.filter(|_| free).map(|p| (p, !grounded)),
        ];
        for (p, upper_only) in layers.into_iter().flatten() {
            let clip = &self.library.clips[p.clip];
            let (mut now, mut later) = (clip.at(p.t), clip.at(p.t + dt));
            if p.mirror {
                (now, later) = (mirrored(&now), mirrored(&later));
            }
            let from = if clip.upper || upper_only { UPPER } else { 0 };
            for i in (from..N).filter(|i| clip.has[*i]) {
                goal.turns[i] = now.turns[i];
                next.turns[i] = later.turns[i];
                source[i] = p.run;
                fade[i] = clip.fade_in;
            }
            if from == 0 {
                (goal.hips, next.hips) = if seated { (Vec3::ZERO, Vec3::ZERO) } else { (now.hips, later.hips) };
            }
        }

        if !self.started {
            self.started = true;
            self.source = source;
            self.out = goal;
        }
        let per_sec = 1.0 / dt.max(1e-3);
        let changed: [bool; N] = std::array::from_fn(|i| source[i] != self.source[i]);
        self.source = source;
        // One time for all the bones that change, longer when the arms have far to go.
        let mut lasts = 0.15f32;
        for i in (0..N).filter(|i| changed[*i]) {
            // The bone goes on from the angle and speed it has, whatever it was doing.
            // Both seen one frame ago, when it had not changed yet.
            let ahead = next.turns[i] * goal.turns[i].inverse();
            let speed = turn_vector(ahead) * per_sec;
            let from = turn_vector(self.out.turns[i] * (ahead.inverse() * goal.turns[i]).inverse());
            self.left[i] = Rest { from, speed: (self.speed[i] - speed).clamp_length_max(8.0), ..Rest::default() };
            lasts = lasts.max(fade[i]).max(from.length() * 0.2);
        }
        if changed[0] {
            let ahead = next.hips - goal.hips;
            let speed = (self.hips_speed - ahead * per_sec).clamp_length_max(1.0);
            self.hips_left = Rest { from: self.out.hips - (goal.hips - ahead), speed, age: 0.0, lasts };
        }
        for i in 0..N {
            if changed[i] {
                self.left[i].lasts = lasts;
            }
            let turn = (Quat::from_scaled_axis(self.left[i].step(dt)) * goal.turns[i]).normalize();
            self.speed[i] = turn_vector(turn * self.out.turns[i].inverse()) * per_sec;
            self.out.turns[i] = turn;
        }
        let hips = goal.hips + self.hips_left.step(dt);
        self.hips_speed = (hips - self.out.hips) * per_sec;
        self.out.hips = hips;
        let clip = f32::from(self.source[UPPER] != 0);
        let away = [self.body, self.gesture].into_iter().flatten().any(|p| self.library.clips[p.clip].looks_elsewhere);
        self.elsewhere += (f32::from(away) - self.elsewhere) * (1.0 - (-dt * 5.0).exp());
        self.amount += (clip - self.amount) * (1.0 - (-dt * 6.0).exp());
    }

    /// What the clips ask of her face and hands beyond the bones: the mood, `[open, round, left lid, right lid]` and what she holds.
    pub fn acting(&self) -> Acting {
        let mut out = Acting::default();
        let fade = |p: &Playing, clip: &Clip| (p.t / clip.fade_in.max(0.1)).clamp(0.0, 1.0);
        let now = [self.body, self.gesture].into_iter().flatten().map(|p| (p, fade(&p, &self.library.clips[p.clip]), false));
        for (p, weight, gone) in now.chain(self.leaving.map(|(p, left)| (p, left / FADE_SEC, true))) {
            let clip = &self.library.clips[p.clip];
            let t = if clip.looped { p.t.rem_euclid(clip.seconds) } else { p.t };
            if let Some(face) = clip.face.filter(|_| !gone) {
                out.face = Some(face);
            }
            for (keys, first) in [(&clip.mouth, 0), (&clip.eyes, 2)] {
                let [_, a, b] = at_time(keys, t);
                out.features[first] = out.features[first].max(a * weight);
                out.features[first + 1] = out.features[first + 1].max(b * weight);
            }
            out.clouds.extend(clip.fx.iter().filter(|c| (c.from..c.until).contains(&t)).map(|c| (c.clone(), t, weight)));
            out.props.extend(clip.props.iter().map(|prop| Shown { prop: prop.clone(), t, weight }));
        }
        out
    }

    /// Something else takes its place.
    pub fn drop_gesture(&mut self) {
        if let Some(gone) = self.gesture.take() {
            self.leaving = Some((gone, FADE_SEC));
        }
    }

    /// She does something of her own over the clips: they keep to the plain one until it is over, and a while after.
    pub fn keep_plain(&mut self) {
        self.next_variation = self.next_variation.max(4.0);
    }

    /// Clips are there and none of them is a gesture right now.
    pub fn at_ease(&self) -> bool {
        let gesture = |p: Option<Playing>| p.is_some_and(|p| self.library.clips[p.clip].kind == Kind::Gesture);
        !self.library.is_empty() && !gesture(self.gesture) && !gesture(self.body)
    }

    /// She is doing more than standing.
    pub fn busy(&self) -> bool {
        self.gesture.is_some() || self.talk.is_some() || self.body.is_some_and(|b| matches!(self.plan, Plan::Idle(home) if home != Some(b.clip)))
    }

    /// The rig this frame, with `added` (small turns of the live layers) on top.
    pub fn pose(&self, added: &Pose) -> Option<ClipPose> {
        if self.library.is_empty() {
            return None;
        }
        let turns = (0..N)
            .map(|i| {
                let extra = added.get(BONES[i]).map_or(Quat::IDENTITY, |[x, y, z]| Quat::from_euler(EulerRot::XYZ, *x, *y, *z));
                (BONES[i], extra * self.out.turns[i])
            })
            .collect();
        Some(ClipPose { turns, hips: self.out.hips, ..ClipPose::default() })
    }
}
