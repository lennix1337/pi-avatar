//! Where she is on the screen and through which lens, in the small mode, the big one (from the
//! waist up, like a streamer's avatar) and anywhere between them, plus the body language that only
//! the big mode has.
//!
//! The window never changes size when she does: it is a clear canvas with room for the largest
//! size and the widest pose. Only the lens moves inside it, so nothing is ever cut and the two modes are one
//! drawing. In the small mode the canvas also stays where it is while she walks, climbs and falls on it: a window
//! only stands on whole pixels, and it never moves in the same instant as what is drawn in it.

use glam::{Mat4, Vec3};

use crate::config::{SIZES, Stage};
use crate::free::Rig;
use crate::conversation::{CHEST, HEAD, HIPS, NECK, Offsets, SPINE};
use crate::pet_state::{PET_WINDOW_HEIGHT, PET_WINDOW_WIDTH, Rect};

/// Frame width over height in the big mode; the frame only places texts and the card.
const ASPECT: f32 = 1.16;
/// The small window in metres of the model, seen by its 32 degree lens.
const SMALL_HEIGHT: f32 = 2.207_9;
const SMALL_EYE: (f32, f32) = (1.02, 3.85);
/// Narrower than the small lens, so the face is not distorted up close.
const BIG_FOV_DEG: f32 = 16.0;
const SWITCH_SEC: f32 = 0.6;
const FADE_SEC: f32 = 0.18;
const SAVE_DELAY_SEC: f32 = 0.8;
/// The cursor holds her gaze this long after it stops.
const CURSOR_HOLD_SEC: f32 = 3.0;

/// The room one character takes, in metres: half width and top over every pose, and where the
/// big mode cuts her.
#[derive(Clone, Copy, Debug)]
pub struct Figure {
    pub half: f32,
    pub top: f32,
    /// Height of her hips at rest: the unit her clips measure ground in.
    pub hips: f32,
    pub rig: Rig,
    waist: f32,
    crown: f32,
}

impl Figure {
    /// For what the poses do not show: sway, swinging hair, a bob.
    pub const MARGIN: f32 = 0.14;

    pub fn of(hips: f32, crown: f32) -> Self {
        let torso = crown - hips;
        Self { half: 1.0, top: crown + 0.4, hips, rig: Rig::default(), waist: hips + 0.08 * torso, crown: crown + 0.08 * torso }
    }
}

/// How the model meets the screen: the height at the bottom line, and the eye.
#[derive(Clone, Copy, Debug)]
pub struct Lens {
    pub floor: f32,
    /// Metres from the bottom line to the top of the frame.
    pub height: f32,
    pub eye_y: f32,
    pub eye_z: f32,
}

impl Lens {
    pub fn small() -> Self {
        Self { floor: SMALL_EYE.0 - SMALL_HEIGHT * 0.5, height: SMALL_HEIGHT, eye_y: SMALL_EYE.0, eye_z: SMALL_EYE.1 }
    }

    pub fn big(figure: &Figure) -> Self {
        let height = figure.crown - figure.waist;
        Self {
            floor: figure.waist,
            height,
            eye_y: figure.waist + height * 0.5,
            eye_z: height * 0.5 / (BIG_FOV_DEG.to_radians() * 0.5).tan(),
        }
    }

    fn mix(self, to: Self, t: f32) -> Self {
        let m = |a: f32, b: f32| a + (b - a) * t;
        Self { floor: m(self.floor, to.floor), height: m(self.height, to.height), eye_y: m(self.eye_y, to.eye_y), eye_z: m(self.eye_z, to.eye_z) }
    }

    /// Sees the rectangle `left..right`, `bottom..top` (metres, on the plane she stands in).
    pub fn view_proj(&self, left: f32, right: f32, bottom: f32, top: f32) -> Mat4 {
        let (near, far) = (0.1f32, 30.0f32);
        let k = near / self.eye_z;
        let (l, r, b, t) = (left * k, right * k, (bottom - self.eye_y) * k, (top - self.eye_y) * k);
        let depth = far / (near - far);
        let frustum = Mat4::from_cols_array(&[
            2.0 * near / (r - l), 0.0, 0.0, 0.0,
            0.0, 2.0 * near / (t - b), 0.0, 0.0,
            (r + l) / (r - l), (t + b) / (t - b), depth, -1.0,
            0.0, 0.0, near * depth, 0.0,
        ]);
        frustum * Mat4::look_at_rh(Vec3::new(0.0, self.eye_y, self.eye_z), Vec3::new(0.0, self.eye_y, 0.0), Vec3::Y)
    }
}

/// Metres below her floor that can still be hers.
const UNDER: f32 = 0.32;

/// The screen she is on.
#[derive(Clone, Copy, Debug)]
pub struct Screen {
    pub bounds: Rect,
    pub work: Rect,
    pub scale: f64,
}

/// Everything the drawing needs to know about one frame, in desktop pixels.
#[derive(Clone, Copy, Debug)]
pub struct View {
    /// The window.
    pub canvas: Rect,
    /// The mode's frame around her: 220x280 points when small. Texts and the card go by it.
    pub frame: Rect,
    pub lens: Lens,
    /// Where she stands (bottom centre of the frame) in the canvas, to a fraction of a pixel: the lens takes it, so
    /// she glides while the window stays where it is.
    pub stand: (f32, f32),
    /// Pixels per metre.
    pub k: f32,
    /// Size of the drawing at its largest until this movement ends.
    pub reserve: (f32, f32),
    pub half: f32,
    pub top: f32,
    /// Metres drawn beyond her own reach in the small mode: left, right, up and down.
    pub beyond: [f32; 4],
    /// 0 small, 1 big.
    pub mix: f32,
    /// 0 while one character gives way to another.
    pub presence: f32,
}

impl View {
    /// The small window on its own, for the headless captures.
    pub fn small(figure: &Figure) -> Self {
        let frame = Rect { x: 0, y: 0, width: PET_WINDOW_WIDTH as i32, height: PET_WINDOW_HEIGHT as i32 };
        let k = PET_WINDOW_HEIGHT / SMALL_HEIGHT;
        let stand = (PET_WINDOW_WIDTH * 0.5, PET_WINDOW_HEIGHT);
        Self { canvas: frame, frame, lens: Lens::small(), stand, k, reserve: (0.0, 0.0), half: figure.half, top: figure.top, beyond: [0.0; 4], mix: 0.0, presence: 1.0 }
    }

    /// The part of the canvas she can draw on, as `x, y, width, height`: whole pixels.
    pub fn region(&self) -> (f32, f32, f32, f32) {
        let [wide_left, wide_right, up, down] = self.beyond;
        let (left, top) = ((self.stand.0 - (self.half + wide_left) * self.k).round(), (self.stand.1 - (self.top - self.lens.floor + up) * self.k).round());
        let width = ((2.0 * self.half + wide_left + wide_right) * self.k).ceil();
        let height = ((self.top - self.lens.floor + up + down) * self.k).ceil();
        let (right, bottom) = ((left + width).min(self.canvas.width as f32), (top + height).min(self.canvas.height as f32));
        let (left, top) = (left.max(0.0), top.max(0.0));
        (left, top, (right - left).max(1.0), (bottom - top).max(1.0))
    }

    /// The camera for that region.
    pub fn view_proj(&self) -> Mat4 {
        self.view_proj_of(self.region())
    }

    /// The camera for any part of the canvas, in its pixels.
    pub fn view_proj_of(&self, (x, y, width, height): (f32, f32, f32, f32)) -> Mat4 {
        let (left, bottom) = ((x - self.stand.0) / self.k, self.lens.floor + (self.stand.1 - y - height) / self.k);
        self.lens.view_proj(left, left + width / self.k, bottom, bottom + height / self.k)
    }

    /// The pixels of the canvas that show this much of her world: left, right, bottom and top in metres.
    pub fn pixels(&self, [left, right, bottom, top]: [f32; 4]) -> Option<(f32, f32, f32, f32)> {
        let (w, h) = (self.canvas.width as f32, self.canvas.height as f32);
        let x = [left, right].map(|v| (self.stand.0 + v * self.k).round().clamp(0.0, w));
        let y = [top, bottom].map(|v| (self.stand.1 - (v - self.lens.floor) * self.k).round().clamp(0.0, h));
        (x[1] - x[0] >= 1.0 && y[1] - y[0] >= 1.0).then_some((x[0], y[0], x[1] - x[0], y[1] - y[0]))
    }

    /// The same view drawn `ratio` times larger on a canvas of `size` pixels.
    pub fn scaled(mut self, ratio: f32, size: (u32, u32)) -> Self {
        self.k *= ratio;
        self.stand = (self.stand.0 * ratio, self.stand.1 * ratio);
        self.canvas = Rect { x: 0, y: 0, width: size.0 as i32, height: size.1 as i32 };
        self
    }
}

pub struct Stream {
    pub stage: Stage,
    pub figure: Figure,
    /// Where he holds her: cursor minus the frame's bottom centre.
    grab: Option<(i32, i32)>,
    save_in: Option<f32>,
    /// 0 small, 1 big; the drawing eases over it.
    blend: f32,
    size: f32,
    pub leaving: bool,
    /// Not on this desktop now: at the panel, or he fills the screen with something.
    pub away: bool,
    presence: f32,
    /// Moved aside and shrunk so that raised arms stay on the screen.
    aside: f32,
    shrink: f32,
    /// Leftmost, rightmost and highest reach of her hands, in metres.
    pub reach: [f32; 3],
    last_anchor: Option<(f32, f32)>,
    /// Left top corner of the canvas in the small mode.
    corner: Option<(i32, i32)>,
    beyond: [f32; 4],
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
    /// Movement on the screen still to be felt by the hair, in metres.
    pub drift: Vec3,
}

fn eased(t: f32) -> f32 {
    if t < 0.5 { 4.0 * t * t * t } else { 1.0 - (2.0 - 2.0 * t).powi(3) * 0.5 }
}

impl Stream {
    pub fn new(stage: Stage, figure: Figure) -> Self {
        Self {
            stage,
            figure,
            blend: f32::from(stage.big),
            size: stage.size,
            presence: 0.0,
            leaving: false,
            away: false,
            shrink: 1.0,
            grab: None,
            save_in: None,
            aside: 0.0,
            reach: [0.0; 3],
            last_anchor: None,
            corner: None,
            beyond: [0.0, 0.0, 0.0, UNDER],
            clock: 0.0,
            cursor: (0, 0),
            cursor_still: 0.0,
            glance: [0.0; 2],
            gaze: [0.0; 2],
            head: [0.0; 2],
            next_glance: 0.0,
            seed: 0,
            level: 0.0,
            lean: 0.0,
            drift: Vec3::ZERO,
        }
    }

    pub fn mix(&self) -> f32 {
        eased(self.blend)
    }

    /// For the captures of the transition.
    pub fn halfway(&mut self, blend: f32) {
        self.blend = blend;
    }

    /// Between the two modes.
    pub fn switching(&self) -> bool {
        self.blend > 0.0 && self.blend < 1.0
    }

    pub fn moving(&self) -> bool {
        self.switching() || (self.size - self.stage.size).abs() > 1e-3 || self.presence < 1.0 || (self.shrink - 1.0).abs() > 0.01
    }

    /// The other character is ready: true once this one is gone from the screen.
    /// Nothing of her is left to draw.
    pub fn absent(&self) -> bool {
        self.away && self.presence <= 0.0
    }

    pub fn gone(&self) -> bool {
        self.leaving && self.presence <= 0.0
    }

    pub fn toggle(&mut self) {
        self.stage.big = !self.stage.big;
        self.stage.save();
    }

    /// Bottom centre of the big frame. Without a chosen place, the bottom right corner.
    fn big_anchor(&self, screen: &Screen) -> (f32, f32) {
        let (b, w) = (screen.bounds, screen.work);
        let height = (self.size * b.height as f32) as i32;
        let half = (height as f32 * ASPECT * 0.5) as i32;
        let (x, y) = self.stage.at.unwrap_or((w.right() - half, w.bottom()));
        // Half of her stays on the screen, and never the top half above it.
        let x = x.clamp(b.x, b.right().max(b.x));
        let y = y.clamp((b.y + height).min(b.bottom()), b.bottom());
        (x as f32, y as f32)
    }

    pub fn resize(&mut self, notches: f32) {
        self.stage.size = (self.stage.size + notches * 0.025).clamp(SIZES.0, SIZES.1);
        self.save_in = Some(SAVE_DELAY_SEC);
    }

    pub fn grab(&mut self, x: i32, y: i32, frame: Rect) {
        self.grab = Some((x - frame.x - frame.width / 2, y - frame.bottom()));
    }

    pub fn drag(&mut self, x: i32, y: i32) {
        if let Some((dx, dy)) = self.grab {
            self.stage.at = Some((x - dx, y - dy));
        }
    }

    pub fn drop(&mut self) {
        self.grab = None;
        self.save_in = Some(SAVE_DELAY_SEC);
    }

    /// What the small mode draws beyond her: her feet hang below her floor when she sits, falls or jumps.
    pub fn reach_beyond(&mut self, beyond: [f32; 4]) {
        self.beyond = [beyond[0], beyond[1], beyond[2], beyond[3].max(UNDER)];
    }

    /// The canvas for a screen: the largest size with every arm open, less what would hang above the screen.
    pub fn canvas_size(&self, screen_height: f32, scale: f32) -> (i32, i32) {
        let big = Lens::big(&self.figure);
        let small = PET_WINDOW_HEIGHT * scale / SMALL_HEIGHT;
        let largest = (SIZES.1 * screen_height / big.height).max(small);
        let height = ((self.figure.top - big.floor) * largest).max((self.figure.top - Lens::small().floor) * small);
        let height = height.min(screen_height + PET_WINDOW_HEIGHT * scale * 0.03);
        (2 * (self.figure.half * largest).ceil() as i32, height.ceil() as i32)
    }

    /// Where the canvas stays while she moves about in the small mode. It only moves when she would leave it.
    fn rest_corner(&mut self, screen: &Screen, size: (i32, i32), at: (f32, f32), k: f32) -> (i32, i32) {
        let (half, tall) = (self.figure.half * k, (self.figure.top - Lens::small().floor) * k);
        let b = screen.bounds;
        // A row of the screen left free: a window over all of it would send the taskbar away.
        let holds = |(x, y): (i32, i32)| {
            let (left, top) = (at.0 - half, at.1 - tall);
            left.max(b.x as f32 + 1.0) >= x as f32 && (at.0 + half).min(b.right() as f32) <= (x + size.0) as f32
                && top.max(b.y as f32 + 1.0) >= y as f32 && (at.1 + UNDER * k).min(b.bottom() as f32) <= (y + size.1) as f32
        };
        if let Some(corner) = self.corner.filter(|c| holds(*c)) {
            return corner;
        }
        let x = if size.0 >= b.width {
            b.x + 1
        } else {
            (at.0 as i32 - size.0 / 2).clamp(b.x, b.right() - size.0)
        };
        let floor = (at.1 + UNDER * k).ceil() as i32;
        let y = (b.y + 1).max(floor - size.1).min(b.y + b.height);
        // Tall enough for the whole screen it hangs from the top, else it stands on her floor.
        let y = if y + size.1 >= floor { y } else { floor - size.1 };
        self.corner = Some((x, y));
        (x, y)
    }

    /// This frame. `small` is the bottom centre of the small mode's window.
    pub fn view(&mut self, screen: &Screen, small: (f32, f32)) -> View {
        let t = self.mix();
        let scale = screen.scale as f32;
        let lenses = (Lens::small(), Lens::big(&self.figure));
        let ks = PET_WINDOW_HEIGHT * scale / SMALL_HEIGHT;
        let kb = self.size * screen.bounds.height as f32 / lenses.1.height * self.shrink;
        let goal = self.stage.size.max(self.size) * screen.bounds.height as f32 / lenses.1.height;
        let lens = lenses.0.mix(lenses.1, t);
        let k = (ks.ln() + (kb.ln() - ks.ln()) * t).exp() * (0.86 + 0.14 * self.presence);
        let big = self.big_anchor(screen);
        let anchor = (small.0 + (big.0 + self.aside - small.0) * t, small.1 + (big.1 - small.1) * t);

        if let Some(last) = self.last_anchor.replace(anchor) {
            self.drift += Vec3::new(anchor.0 - last.0, last.1 - anchor.1, 0.0) / k;
        }
        let beyond = self.beyond.map(|m| m * (1.0 - t));
        let area = |k: f32, floor: f32| ((2.0 * self.figure.half + beyond[0] + beyond[1]) * k, (self.figure.top - floor + beyond[2] + beyond[3]) * k);
        let (now, a, b) = (area(k, lens.floor), area(ks, lenses.0.floor), area(goal, lenses.1.floor));
        let ends = if self.switching() { (a.0.max(b.0), a.1.max(b.1)) } else if self.stage.big { b } else { a };
        let (width, height) = self.canvas_size(screen.bounds.height as f32, scale);
        let (x, y) = (anchor.0.round() as i32, anchor.1.round() as i32);
        let mut corner = (x - width / 2, y - height);
        if t < 1.0 {
            let rest = self.rest_corner(screen, (width, height), small, ks);
            corner = (rest.0 + ((corner.0 - rest.0) as f32 * t) as i32, rest.1 + ((corner.1 - rest.1) as f32 * t) as i32);
        }
        let (fh, aspect) = (k * lens.height, PET_WINDOW_WIDTH / PET_WINDOW_HEIGHT);
        let fw = fh * (aspect + (ASPECT - aspect) * t);
        let (fw, fh) = (fw.round() as i32, fh.round() as i32);
        View {
            canvas: Rect { x: corner.0, y: corner.1, width, height },
            stand: (anchor.0 - corner.0 as f32, anchor.1 - corner.1 as f32),
            frame: Rect { x: x - fw / 2, y: y - fh, width: fw, height: fh },
            lens,
            k,
            reserve: (now.0.max(ends.0), now.1.max(ends.1)),
            half: self.figure.half,
            top: self.figure.top,
            beyond,
            mix: t,
            presence: self.presence,
        }
    }

    /// The movements of the drawing itself: mode, size, a new character, arms near the edge.
    pub fn glide(&mut self, dt: f32, screen: &Screen) {
        let ease = |rate: f32| 1.0 - (-dt * rate).exp();
        let toward = |v: f32, goal: f32, step: f32| if v < goal { (v + step).min(goal) } else { (v - step).max(goal) };
        self.blend = toward(self.blend, f32::from(self.stage.big), dt / SWITCH_SEC);
        self.presence = toward(self.presence, if self.leaving || self.away { 0.0 } else { 1.0 }, dt / FADE_SEC);
        self.size += (self.stage.size - self.size) * ease(14.0);
        if (self.size - self.stage.size).abs() < 1e-3 {
            self.size = self.stage.size;
        }

        let lens = Lens::big(&self.figure);
        let k = self.size * screen.bounds.height as f32 / lens.height;
        let (x, y) = self.big_anchor(screen);
        let [left, right, high] = self.reach;
        // Only what the gesture adds to the frame: where he put her is where she stays.
        let rest = lens.height * ASPECT * 0.5;
        let (b, edge) = (screen.bounds, |v: f32| v.max(0.0));
        let over_right = edge(x + right * k - b.right() as f32) - edge(x + rest * k - b.right() as f32);
        let over_left = edge(b.x as f32 - (x + left * k)) - edge(b.x as f32 - (x - rest * k));
        let aside = edge(over_left) - edge(over_right);
        let tall = (high - lens.floor) * k;
        let room = y - b.y as f32;
        let shrink = if tall > room { (room / tall).max(0.6) } else { 1.0 };
        self.aside += (aside - self.aside) * ease(9.0);
        self.shrink += (shrink - self.shrink) * ease(9.0);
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
