//! The big mode: she fills the frame from the waist up, like a streamer's avatar. This holds
//! where the frame goes, the camera, and the body language the small pet does not have.

use glam::{Mat4, Vec3};

use crate::config::{SIZES, Stage};
use crate::conversation::{CHEST, HEAD, HIPS, NECK, Offsets, SPINE};
use crate::pet_state::Rect;

/// Frame width over height: room for a waving arm.
pub const ASPECT: f32 = 1.16;
/// What the frame shows, in metres of the fitted model.
const VIEW_BOTTOM: f32 = 0.945;
const VIEW_HEIGHT: f32 = 0.765;
/// Narrower than the small pet's lens, so the face is not distorted up close.
const FOV_DEG: f32 = 16.0;
/// How much larger one metre is here than in the small window, both measured by frame height.
pub const ZOOM: f32 = 2.208 / VIEW_HEIGHT;
const SAVE_DELAY_SEC: f32 = 0.8;
/// The cursor holds her gaze this long after it stops.
const CURSOR_HOLD_SEC: f32 = 3.0;

pub fn view_proj(aspect: f32) -> Mat4 {
    let half = FOV_DEG.to_radians() * 0.5;
    let distance = VIEW_HEIGHT * 0.5 / half.tan();
    let middle = VIEW_BOTTOM + VIEW_HEIGHT * 0.5;
    Mat4::perspective_rh(half * 2.0, aspect, 0.1, 30.0)
        * Mat4::look_at_rh(Vec3::new(0.0, middle, distance), Vec3::new(0.0, middle, 0.0), Vec3::Y)
}

#[derive(Default)]
pub struct Stream {
    pub stage: Stage,
    /// Where he holds her: cursor minus the frame's bottom centre.
    grab: Option<(i32, i32)>,
    save_in: Option<f32>,
    clock: f32,
    cursor: (i32, i32),
    cursor_still: f32,
    glance: [f32; 2],
    gaze: [f32; 2],
    head: [f32; 2],
    next_glance: f32,
    seed: u32,
    level: f32,
    lean: f32,
    /// Frame movement still to be felt by the hair, in metres.
    pub drift: Vec3,
}

impl Stream {
    pub fn new(stage: Stage) -> Self {
        Self { stage, ..Self::default() }
    }

    /// The frame on the screen. Without a chosen place, the bottom right corner of the work area.
    pub fn frame(&self, screen: Rect, work: Rect) -> Rect {
        let height = (self.stage.size * screen.height as f32).round() as i32;
        let width = (height as f32 * ASPECT).round() as i32;
        let (x, y) = self.stage.at.unwrap_or((work.right() - width / 2, work.bottom()));
        // Half of her stays on the screen, and never the top half above it.
        let x = x.clamp(screen.x, screen.right().max(screen.x));
        let y = y.clamp((screen.y + height).min(screen.bottom()), screen.bottom());
        Rect { x: x - width / 2, y: y - height, width, height }
    }

    pub fn toggle(&mut self) {
        self.stage.big = !self.stage.big;
        self.stage.save();
    }

    pub fn resize(&mut self, notches: f32, frame: Rect) {
        self.stage.size = (self.stage.size + notches * 0.025).clamp(SIZES.0, SIZES.1);
        if self.stage.at.is_some() {
            self.stage.at = Some((frame.x + frame.width / 2, frame.bottom()));
        }
        self.save_in = Some(SAVE_DELAY_SEC);
    }

    pub fn grab(&mut self, x: i32, y: i32, frame: Rect) {
        self.grab = Some((x - frame.x - frame.width / 2, y - frame.bottom()));
    }

    pub fn drag(&mut self, x: i32, y: i32, frame: Rect) {
        let Some((dx, dy)) = self.grab else { return };
        self.stage.at = Some((x - dx, y - dy));
        let metres = VIEW_HEIGHT / frame.height.max(1) as f32;
        let (fx, fy) = (frame.x + frame.width / 2, frame.bottom());
        self.drift += Vec3::new((x - dx - fx) as f32, -((y - dy - fy) as f32), 0.0) * metres;
    }

    pub fn drop(&mut self) {
        self.grab = None;
        self.save_in = Some(SAVE_DELAY_SEC);
    }

    fn rand(&mut self) -> f32 {
        self.seed = self.seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        (self.seed >> 8) as f32 / (1u32 << 24) as f32
    }

    /// Whether her eyes should be on the cursor: only while it moves, then she looks around.
    pub fn watches(&self) -> bool {
        self.cursor_still < CURSOR_HOLD_SEC
    }

    pub fn step(&mut self, dt: f32, cursor: Option<(i32, i32)>, speaking: bool, level: f32) {
        self.clock += dt;
        if let Some(left) = &mut self.save_in {
            *left -= dt;
            if *left <= 0.0 {
                self.save_in = None;
                self.stage.save();
            }
        }
        let cursor = cursor.unwrap_or(self.cursor);
        self.cursor_still = if cursor == self.cursor { self.cursor_still + dt } else { 0.0 };
        self.cursor = cursor;

        self.next_glance -= dt;
        if self.next_glance <= 0.0 {
            self.next_glance = 1.2 + self.rand() * 3.0;
            // Mostly at him, sometimes away.
            self.glance = if self.rand() < 0.45 {
                [0.0, 0.0]
            } else {
                [(self.rand() - 0.55) * 0.16, (self.rand() - 0.5) * 0.44]
            };
        }
        let goal = if self.watches() { [0.0; 2] } else { self.glance };
        let ease = |rate: f32| 1.0 - (-dt * rate).exp();
        for i in 0..2 {
            // The eyes jump first; the head follows part of the way.
            self.head[i] += (goal[i] * 0.55 - self.head[i]) * ease(3.0);
            self.gaze[i] += ((goal[i] - self.head[i]).clamp(-0.14, 0.14) - self.gaze[i]) * ease(20.0);
        }
        self.level += (level - self.level) * ease(if level > self.level { 16.0 } else { 6.0 });
        self.lean += (f32::from(speaking) - self.lean) * ease(2.5);
    }

    /// Added on top of the pose: breathing and sway at rest, bobs and leans with the voice.
    pub fn offsets(&self) -> Offsets {
        let mut o = Offsets::default();
        let wave = |hz: f32, phase: f32| (std::f32::consts::TAU * hz * self.clock + phase).sin();
        let breath = wave(0.27, 0.0);
        let (loud, lean) = (self.level, self.lean);
        let sway = 0.7 * wave(0.11, 0.4) + 0.3 * wave(0.19, 1.9);
        let talk = 0.6 * wave(0.45, 0.0) + 0.4 * wave(0.73, 1.1);
        o.add(HIPS, [0.0, 0.020 * sway, 0.016 * sway]);
        o.add(SPINE, [0.010 * breath + 0.030 * lean, 0.030 * sway + 0.05 * lean * talk, 0.024 * sway + 0.035 * lean * talk]);
        o.add(CHEST, [-0.022 * breath + 0.05 * loud * lean, 0.0, 0.010 * sway + 0.02 * lean * talk]);
        o.add(NECK, [0.05 * loud * lean, self.head[1] * 0.35, -0.012 * sway]);
        o.add(HEAD, [
            0.012 * breath + self.head[0] + 0.11 * loud * lean - 0.03 * lean,
            self.head[1] * 0.65 + 0.03 * sway + 0.06 * lean * talk,
            -0.030 * sway + 0.018 * wave(0.07, 2.2) + 0.075 * lean * wave(0.31, 0.7),
        ]);
        o.shoulders(0.012 * breath + 0.03 * loud * lean);
        o.eyes(self.gaze[0], self.gaze[1]);
        o
    }
}
