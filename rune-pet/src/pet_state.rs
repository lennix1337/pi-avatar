//! Pure desktop pet state machine, DPI-aware floor height math, and verified window-sit logic.
//!
//! Desktop coordinates (`Rect`, `PetSnapshot::x/y`, drag positions) are in **physical desktop
//! pixels** matching Win32 `MONITORINFO::rcWork`, `DWMWA_EXTENDED_FRAME_BOUNDS`, and Rune
//! `WindowHandle::set_position`. Logical DIP constants are scaled by `scale` (`dpi / 96.0`).

use crate::gait::{Cue, Moves, Walk};
use crate::hit_mask::ClickZone;
use crate::protocol::EmotionKind;
use crate::ice::{Follow, Ice, Piece, Shape, Act};
use crate::stunt::{self, Cause, Help, Stunt};

pub mod sport;

pub const PET_WINDOW_WIDTH: f32 = 220.0;
pub const PET_WINDOW_HEIGHT: f32 = 280.0;
/// Logical DIP distance from the bottom of the 220x280 window up to the standing shoe soles
/// under the `CAMERA_Y = 1.02, CAMERA_Z = 3.85, FOV = 32 deg` projection.
pub const FOOT_BOTTOM_MARGIN_DIP: f32 = 5.8;
/// Logical DIP distance from the bottom of the 220x280 window up to the seated hips/thighs
/// in `sit` pose so the avatar rests flush on a window's top edge with calves dangling naturally.
pub const SEAT_BOTTOM_MARGIN_DIP: f32 = 107.0;
pub const GRAVITY_DIP: f32 = 1500.0;
pub const MAX_FALL_SPEED_DIP: f32 = 960.0;
/// With her skirt for a parasol.
const GLIDE_SPEED_DIP: f32 = 210.0;
/// The leap itself makes up for steps that ended this short of the window.
const LEAP_ASIDE_DIP: f32 = 60.0;
/// Close enough to a side to jump to it.
const NEAR_HOLD_DIP: f32 = 34.0;
/// A window that moves further than this in a frame has slipped out of her hands.
const WHISKED_DIP: f32 = 90.0;
/// Her soles over the bottom of her window.
const SOLE_DIP: f32 = 10.6;
/// Her shoulders, too, whether she stands or sits.
const SHOULDER_DIP: f32 = 172.0;
/// From her middle to the end of her skirt when she sits.
const SEAT_HALF_DIP: f32 = 50.0;
/// From his hand to where her weight hangs: how slowly she swings.
const PENDULUM_DIP: f32 = 105.0;
const MAX_SWING: f32 = 0.62;
pub const DRAG_THRESHOLD_DIP: f32 = 5.0;
/// Her seat of ice among the windows, how high it is, and how long she leaves it alone after she had to make room.
const SEAT: u64 = u64::MAX;
const SEAT_DIP: f32 = 72.0;
const SEAT_WAIT_SEC: f32 = 20.0;
/// Her bed of ice, in a corner of the screen: as high as the seat, and as wide as her window needs.
const BED: u64 = u64::MAX - 1;
pub const IDLE_STRETCH_SEC: f32 = 45.0;
pub const LONG_IDLE_SLEEP_SEC: f32 = 120.0;
/// Height of her hips in the small window until her model says its own.
const HIPS_DIP: f32 = 113.0;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

impl Rect {
    pub const fn right(self) -> i32 {
        self.x.saturating_add(self.width)
    }

    pub const fn bottom(self) -> i32 {
        self.y.saturating_add(self.height)
    }
}

/// Verified snapshot of a real OS window candidate in physical desktop pixels.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct WindowCandidate {
    pub id: u64,
    pub rect: Rect,
    pub exists: bool,
    pub visible: bool,
    pub minimized: bool,
    pub cloaked: bool,
    pub occluded: bool,
    /// Its left and its right side are in sight from top to bottom.
    pub sides: [bool; 2],
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PetMode {
    Idle,
    Walk,
    Sit,
    Wave,
    Climb,
    Cheer,
    React,
    Carried,
    Fall,
    Land,
    Stretch,
    Sleep,
}

/// Something of hers that he asks for by name.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Trick {
    /// Onto a window, any way.
    Up,
    Down,
    /// Her soldiers of ice: they take her up, catch her on the way down, or just come.
    Soldiers,
    Pillar,
    Steps,
    Skate,
    /// Down from a window on her skates; up first when she is on the floor.
    Ramp,
    Spirits,
    /// A game with a snowball: `play.rs` begins it.
    Snowball,
}

impl Trick {
    pub fn read(name: &str) -> Option<Self> {
        Some(match name {
            "up" => Self::Up,
            "down" => Self::Down,
            "soldiers" => Self::Soldiers,
            "pillar" => Self::Pillar,
            "steps" => Self::Steps,
            "skate" => Self::Skate,
            "ramp" => Self::Ramp,
            "spirits" => Self::Spirits,
            "snowball" => Self::Snowball,
            _ => return None,
        })
    }

    /// The ice that takes her up.
    fn climb(self) -> Option<&'static str> {
        match self {
            Self::Soldiers => Some("soldiers"),
            Self::Pillar => Some("pillar"),
            Self::Steps => Some("steps"),
            _ => None,
        }
    }
}

/// She has this long to get to what he asked for: a walk to the window may come first.
const WISH_SEC: f32 = 30.0;
/// A breath between two things she does.
const BREATH_SEC: f32 = 0.7;

/// How she stands with something she goes to.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Way {
    There,
    /// On her way; true when she has just set off.
    Going(bool),
    /// There is no place by it for her.
    Nowhere,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Surface {
    Taskbar,
    Window,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ForcedBehavior {
    Auto,
    ForceIdle,
    ForceWalk,
    ForceArmsUp,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PetSnapshot {
    pub mode: PetMode,
    pub surface: Surface,
    pub x: i32,
    pub y: i32,
    pub facing: i8,
    pub pose: &'static str,
    pub expression: &'static str,
    /// The clip and moment of it that go with where she is; it wins over `pose`.
    pub cue: Option<Cue>,
    pub walking: bool,
    pub dragging: bool,
    pub paused: bool,
    pub eyes_closed: bool,
    pub sleeping_local: bool,
    /// She hangs from his hand: how far her feet are to the right, in radians, and where he has her, in pixels from
    /// the bottom centre of her window.
    pub swing: f32,
    pub hand: (f32, f32),
    /// The slope under her skates, in radians: she leans with it about her feet.
    pub slope: f32,
    pub should_render: bool,
}

pub fn sanitized_scale(scale: f64) -> f64 {
    if scale.is_finite() && scale > 0.25 {
        scale
    } else {
        1.0
    }
}

pub fn scaled_px(dip: f32, scale: f64) -> i32 {
    (dip as f64 * sanitized_scale(scale)).round() as i32
}

pub fn scaled_avatar_size(scale: f64) -> (i32, i32) {
    (
        scaled_px(PET_WINDOW_WIDTH, scale),
        scaled_px(PET_WINDOW_HEIGHT, scale),
    )
}

/// Real floor Y coordinate (top of the taskbar = bottom of the monitor work area) in physical px.
pub const fn work_area_floor_y(work_area: Rect) -> i32 {
    work_area.bottom()
}

/// Top-left window Y (in physical pixels) that places the standing avatar's shoe soles flush on
/// the real taskbar top (`work_area.bottom()`) at the given DPI `scale`.
pub fn floor_window_y(work_area: Rect, scale: f64) -> i32 {
    let (_, avatar_h) = scaled_avatar_size(scale);
    let foot_margin = scaled_px(FOOT_BOTTOM_MARGIN_DIP, scale);
    (work_area_floor_y(work_area) - avatar_h + foot_margin).max(work_area.y)
}

/// Top-left window Y (in physical pixels) that seats the avatar's hips/thighs flush on a real
/// window's top edge (`target_rect.y`) with calves dangling over the title bar.
pub fn sit_window_y(target_rect: Rect, scale: f64) -> i32 {
    let (_, avatar_h) = scaled_avatar_size(scale);
    let seat_margin = scaled_px(SEAT_BOTTOM_MARGIN_DIP, scale);
    target_rect.y - avatar_h + seat_margin
}

/// Pure validation of a window sit target: must exist, be visible, not minimized, not cloaked,
/// not occluded on its top edge, wide/tall enough, horizontally overlapping the work area, and
/// positioned vertically with headroom above it and clear separation above the taskbar.
pub fn is_valid_sit_target(candidate: Option<WindowCandidate>, work_area: Rect, scale: f64) -> bool {
    let Some(c) = candidate else { return false };
    if !c.exists || !c.visible || c.minimized || c.cloaked || c.occluded {
        return false;
    }
    let (avatar_w, _) = scaled_avatar_size(scale);
    let min_pad = scaled_px(16.0, scale);
    let min_win_h = scaled_px(60.0, scale);
    if c.rect.width < avatar_w + min_pad || c.rect.height < min_win_h {
        return false;
    }
    let overlap_left = c.rect.x.max(work_area.x);
    let overlap_right = c.rect.right().min(work_area.right());
    if overlap_right - overlap_left < avatar_w {
        return false;
    }
    let target_y = sit_window_y(c.rect, scale);
    if target_y < work_area.y + scaled_px(4.0, scale) {
        return false;
    }
    let min_above_floor = scaled_px(60.0, scale);
    if c.rect.y > work_area.bottom() - min_above_floor {
        return false;
    }
    if c.rect.y >= work_area.bottom() || c.rect.bottom() <= work_area.y {
        return false;
    }
    true
}

/// Pure selection of a real visible window directly matching a drag-drop position.
pub fn select_drop_window(
    candidates: &[WindowCandidate],
    x: f32,
    y: f32,
    work_area: Rect,
    scale: f64,
) -> Option<WindowCandidate> {
    let (avatar_w, _) = scaled_avatar_size(scale);
    let snap_pad_x = scaled_px(20.0, scale) as f32;
    let snap_tol_y = scaled_px(44.0, scale) as f32;
    candidates.iter().copied().find(|&win| {
        is_valid_sit_target(Some(win), work_area, scale)
            && x >= win.rect.x as f32 - snap_pad_x
            && x <= win.rect.right() as f32 - avatar_w as f32 + snap_pad_x
            && (y - sit_window_y(win.rect, scale) as f32).abs() <= snap_tol_y
    })
}

pub fn facing_to_yaw_rad(facing: i8) -> f32 {
    if facing == 0 {
        0.0
    } else if facing > 0 {
        0.42 * std::f32::consts::PI
    } else {
        -0.42 * std::f32::consts::PI
    }
}

#[derive(Clone, Debug)]
pub struct SimpleRng {
    state: u64,
}

impl SimpleRng {
    pub fn new(seed: u64) -> Self {
        Self {
            state: if seed == 0 {
                0x9e37_79b9_7f4a_7c15
            } else {
                seed
            },
        }
    }

    pub fn next_f32(&mut self) -> f32 {
        let mut x = self.state;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.state = x;
        let v = x.wrapping_mul(0x2545_F491_4F6C_DD1D) >> 40;
        (v as f32) / ((1u32 << 24) as f32)
    }
}

/// What sets the way she walks.
#[derive(Clone, Copy, Debug, Default)]
pub struct Feeling {
    pub mood: EmotionKind,
    pub working: bool,
    pub drowsy: bool,
    pub night: bool,
}

/// How often each walk comes, by what she feels.
fn walks(f: Feeling) -> &'static [(&'static str, f32)] {
    use EmotionKind::*;
    match f.mood {
        _ if f.night => &[("tiptoe", 6.0), ("stroll", 2.0), ("drag", 1.0)],
        _ if f.drowsy => &[("drag", 5.0), ("stroll", 3.0)],
        Happy | Excited | Teasing => &[("happy", 5.0), ("skip", 3.0), ("stroll", 1.0), ("run", 1.0)],
        Sad | Bored => &[("drag", 5.0), ("stroll", 2.0)],
        Angry | Serious => &[("firm", 6.0), ("stroll", 1.0)],
        Embarrassed => &[("tiptoe", 2.0), ("stroll", 3.0)],
        _ if f.working => &[("firm", 3.0), ("stroll", 4.0), ("happy", 1.0)],
        _ => &[("stroll", 6.0), ("happy", 3.0), ("firm", 1.0), ("skip", 1.0), ("tiptoe", 0.6), ("run", 0.4)],
    }
}

/// On her way down.
#[derive(Clone, Copy, Debug)]
struct Air {
    clip: &'static str,
    land: &'static str,
    cause: Cause,
    /// The side she falls on: the same from the first moment to the last.
    mirror: bool,
    t: f32,
    /// How far into the landing she is already, before she touches.
    landing: Option<f32>,
    help: Option<Help>,
    /// The ice that waits for her on the floor is there.
    helped: bool,
}

/// In his hand.
#[derive(Clone, Copy, Debug, Default)]
struct Carry {
    clip: &'static str,
    t: f32,
    /// How long this way of hanging has lasted, and how long nothing shook her.
    held: f32,
    still: f32,
    /// How much he shakes her, 0 to 1.
    shaken: f32,
    last_x: f32,
    last_v: f32,
}

pub struct PetStateMachine {
    work_area: Rect,
    scale: f64,
    rng: SimpleRng,
    behavior: ForcedBehavior,
    prefer_sit_first: bool,

    mode: PetMode,
    surface: Surface,
    x: f32,
    y: f32,
    moves: &'static Moves,
    /// Height of her hips, in points: the unit of the clips.
    hips: f32,
    walk: Option<Walk>,
    /// She is on her way because he called: nothing holds her back.
    called: bool,
    last_walk: &'static str,
    feeling: Feeling,
    facing: i8,
    pose: &'static str,
    expression: &'static str,
    state_elapsed: f32,
    state_duration: f32,
    paused: bool,
    dragging: bool,
    drag_offset: (f32, f32),
    last_drag_x: Option<f32>,
    carry: Carry,
    swing: f32,
    swing_speed: f32,
    fall_vx: f32,
    fall_vy: f32,
    skip_catch_window_id: Option<u64>,
    stunt: Option<Stunt>,
    air: Option<Air>,
    /// She plays: this wins over any other step of hers.
    sport: Option<sport::Sport>,
    /// The window she is walking to, to climb it.
    heading: Option<u64>,
    /// Where she goes as soon as she is on the floor.
    aside: Option<f32>,
    calm: bool,
    last_climb: &'static str,
    last_air: &'static str,
    last_land: &'static str,
    ice: Ice,
    last_ice: Option<&'static str>,
    last_help: Option<Help>,
    /// Ground since the last mark of her skates.
    skated: f32,
    slope: f32,
    /// Until a few small spirits come by.
    visit: f32,
    /// The window she sits on and how much of its edge is in sight.
    edge: Option<(u64, i32, i32)>,
    sit_window: Option<WindowCandidate>,
    /// Hers, made of ice, to watch with him; and how long until she goes back to it after she was sent off.
    seat: Option<WindowCandidate>,
    seat_wait: f32,
    /// Where her bed is or was: in the right corner?
    bed: bool,
    candidate_window: Option<WindowCandidate>,
    /// What he asked for, and how much longer she may take.
    wish: Option<(Trick, f32)>,
    window_candidates: Vec<WindowCandidate>,
    idle_since_interaction_sec: f32,
    did_idle_stretch: bool,
    click_count: u32,
    /// Stay in place (talking, reacting to a mood, card open): no walks, climbs or naps.
    hold: bool,
}

impl PetStateMachine {
    pub fn new(work_area: Rect, scale: f64, seed: u64, moves: &'static Moves) -> Self {
        let scale = sanitized_scale(scale);
        let (avatar_w, _) = scaled_avatar_size(scale);
        let min_x = work_area.x as f32;
        let max_x = (work_area.right() - avatar_w).max(work_area.x) as f32;
        let right_pad = scaled_px(80.0, scale) as f32;
        let init_x = ((work_area.right() - avatar_w) as f32 - right_pad).clamp(min_x, max_x);
        let init_y = floor_window_y(work_area, scale) as f32;

        Self {
            work_area,
            scale,
            rng: SimpleRng::new(seed),
            behavior: ForcedBehavior::Auto,
            prefer_sit_first: false,
            mode: PetMode::Idle,
            surface: Surface::Taskbar,
            x: init_x,
            y: init_y,
            moves,
            hips: HIPS_DIP,
            walk: None,
            called: false,
            last_walk: "",
            feeling: Feeling::default(),
            facing: 0,
            pose: "idle",
            expression: "neutral",
            state_elapsed: 0.0,
            state_duration: 1.8,
            paused: false,
            dragging: false,
            drag_offset: (0.0, 0.0),
            last_drag_x: None,
            carry: Carry::default(),
            swing: 0.0,
            swing_speed: 0.0,
            fall_vx: 0.0,
            fall_vy: 0.0,
            skip_catch_window_id: None,
            stunt: None,
            air: None,
            sport: None,
            heading: None,
            aside: None,
            calm: false,
            last_climb: "",
            last_air: "",
            last_land: "",
            ice: Ice::default(),
            last_ice: None,
            last_help: None,
            skated: 0.0,
            slope: 0.0,
            visit: 150.0,
            edge: None,
            sit_window: None,
            seat: None,
            seat_wait: 0.0,
            bed: true,
            candidate_window: None,
            wish: None,
            window_candidates: Vec::new(),
            idle_since_interaction_sec: 0.0,
            did_idle_stretch: false,
            click_count: 0,
            hold: false,
        }
    }

    /// Free to be asked to stand somewhere else.
    pub fn can_move(&self) -> bool {
        !self.paused && !self.dragging && !self.airborne() && self.aside.is_none() && self.mode != PetMode::Land && self.behavior == ForcedBehavior::Auto
    }

    /// He asks for one of her tricks. Says why when she cannot.
    pub fn trick(&mut self, what: Trick) -> Result<(), &'static str> {
        if self.paused || self.dragging || self.behavior != ForcedBehavior::Auto {
            return Err("agora não");
        }
        let up = self.surface == Surface::Window;
        match what {
            Trick::Up if up => return Err("já em cima"),
            Trick::Down if !up => return Err("já no chão"),
            Trick::Up | Trick::Pillar | Trick::Steps | Trick::Ramp if !up && self.perch(what).is_none() => return Err("sem janela"),
            _ => {}
        }
        self.notify_user_activity();
        self.wish = Some((what, WISH_SEC));
        self.pursue();
        Ok(())
    }

    /// The nearest window this can take her to; any of them when none is high enough for it.
    fn perch(&self, what: Trick) -> Option<WindowCandidate> {
        let rise = |w: &WindowCandidate| (self.taskbar_y() - sit_window_y(w.rect, self.scale) as f32) / self.hips_px();
        let suits = |w: &&WindowCandidate| what.climb().is_none_or(|how| stunt::ice_climbs(rise(w)).iter().any(|c| c.0 == how));
        let near = |a: &&WindowCandidate, b: &&WindowCandidate| self.beside(**a).total_cmp(&self.beside(**b));
        let all = &self.window_candidates;
        all.iter().filter(suits).min_by(near).or_else(|| all.iter().filter(|_| what != Trick::Soldiers).min_by(near)).copied()
    }

    /// The next step toward what he asked for.
    fn pursue(&mut self) {
        let Some((what, _)) = self.wish.filter(|_| self.can_move()) else { return };
        let up = self.surface == Surface::Window;
        match what {
            Trick::Spirits => {
                self.wish = None;
                self.ice.add(Piece::new(Shape::Spirits, self.anchor(), 0.0, 14.0).mirrored(true).follows(Follow::Her));
            }
            Trick::Soldiers if up => self.begin_fall(Cause::Dropped),
            _ if up => self.begin_fall(Cause::Hop),
            Trick::Skate => {
                self.wish = None;
                let right = self.max_x() - self.x > self.x - self.min_x();
                self.called = self.begin_walk("skate", if right { 1 } else { -1 }, 1300.0 * self.scale as f32);
            }
            _ => match self.perch(what) {
                Some(win) => self.begin_climb_to_window(win),
                None if what == Trick::Soldiers => self.muster(),
                None => self.wish = None,
            },
        }
    }

    /// Her soldiers come out of the floor around her, for no more than to be there.
    fn muster(&mut self) {
        self.wish = None;
        let stunt = Stunt::new(self.facing_dice()).then(self.moves, "ice_call");
        let called = stunt.lasts();
        self.enter_mode(PetMode::Climb, 99_999.0);
        self.stunt = Some(stunt);
        self.expression = "happy";
        let man = |x: f32, after: f32| Piece::new(Shape::Soldier { act: Act::Catch, met: 0.0 }, (x, 0.0), called + after - 0.15, 6.5 - after).mirrored(x > 0.0);
        self.place_ice(vec![man(-1.15, 0.0), man(1.15, 0.12), man(-2.2, 0.3), man(2.2, 0.42)]);
    }

    /// Her room on the floor, and where she is on it.
    pub fn floor(&self) -> (f32, f32, f32) {
        (self.x, self.min_x(), self.max_x())
    }

    /// What she covers of the desktop with her left side there.
    pub fn body_at(&self, x: f32) -> Rect {
        self.body_on(x, self.anchor().1, self.surface == Surface::Window && !self.airborne())
    }

    fn body_on(&self, x: f32, foot: f32, seated: bool) -> Rect {
        let (k, middle) = (self.scale as f32, x + self.avatar_w() * 0.5);
        let (top, bottom, half) = if seated { (244.0, 72.0, 50.0) } else { (240.0, 26.0, 50.0) };
        Rect { x: (middle - half * k) as i32, y: (foot - top * k) as i32, width: (2.0 * half * k) as i32, height: ((top - bottom) * k) as i32 }
    }

    pub fn is_stepping_aside(&self) -> bool {
        self.aside.is_some() || (self.mode == PetMode::Walk && self.called) || self.airborne()
    }

    /// Out of his way, to there; from a window she first jumps off it.
    pub fn step_aside(&mut self, to: f32) {
        self.notify_user_activity();
        self.seat_wait = SEAT_WAIT_SEC;
        if self.surface == Surface::Window {
            self.aside = Some(to);
            self.begin_fall(Cause::Hop);
            return;
        }
        let far = (to - self.x).abs();
        let gait = if far > 200.0 * self.scale as f32 { "run" } else { "happy" };
        if self.begin_walk(gait, if to > self.x { 1 } else { -1 }, far) {
            self.called = true;
        }
    }

    /// Off to the panel, with a leap into the snow. Says in how many seconds she is far enough up to go out of sight.
    pub fn depart(&mut self) -> Option<f32> {
        if self.paused || self.dragging || !matches!(self.mode, PetMode::Idle | PetMode::Walk | PetMode::Sit | PetMode::Sleep) {
            return None;
        }
        let mirror = self.facing_dice();
        let (stunt, up) = stunt::depart(self.moves, self.mode == PetMode::Sit, mirror);
        self.enter_mode(PetMode::Climb, 99_999.0);
        self.sit_window = None;
        self.surface = Surface::Taskbar;
        self.ice.shatter(|_| true);
        self.stunt = Some(stunt);
        self.ice.add(Piece::new(Shape::Flurry, self.anchor(), (up - 0.25).max(0.0), 0.95).follows(Follow::Her));
        Some(up + 0.3)
    }

    /// He looked back before she was gone.
    pub fn stay(&mut self) {
        self.begin_fall(Cause::Dropped);
    }

    /// Back on his desktop: down from above, slowly.
    pub fn arrive(&mut self) {
        if self.dragging {
            return;
        }
        self.stand();
        self.y = self.taskbar_y() - 420.0 * self.scale as f32;
        self.begin_fall(Cause::Dropped);
        if let Some(air) = &mut self.air {
            (air.clip, air.land, air.help) = ("air_glide", "land_soft", None);
        }
        self.ice.add(Piece::new(Shape::Flurry, self.anchor(), 0.0, 1.1).mirrored(true).follows(Follow::Her));
    }

    /// He works: she keeps still where she is, without waves or climbs.
    pub fn set_calm(&mut self, calm: bool) {
        self.calm = calm;
    }

    pub fn set_hold(&mut self, hold: bool) {
        self.hold = hold;
        if !hold || self.behavior != ForcedBehavior::Auto {
            return;
        }
        self.notify_user_activity();
        if let Some(walk) = &mut self.walk {
            if !self.called {
                walk.stop();
            }
        } else if self.mode == PetMode::Sleep {
            self.rest();
        }
    }

    /// A seat of ice on the floor, its middle at `x`, for as long as there is something to watch.
    pub fn set_seat(&mut self, x: Option<f32>) {
        let seat = x.map(|x| self.of_ice(SEAT, x as i32 - self.ice_width() / 2));
        let was = std::mem::replace(&mut self.seat, seat);
        if self.seat.is_none() && was.is_some() && self.on_seat() && !self.airborne() {
            self.begin_fall(Cause::Hop);
        }
    }

    pub fn on_seat(&self) -> bool {
        self.surface == Surface::Window && self.sit_window.is_some_and(|w| w.id == SEAT)
    }

    fn ice_width(&self) -> i32 {
        scaled_avatar_size(self.scale).0 + scaled_px(17.0, self.scale)
    }

    /// Something of hers to sit on, that stands on the floor like a window would.
    fn of_ice(&self, id: u64, x: i32) -> WindowCandidate {
        let (width, height) = (self.ice_width(), scaled_px(SEAT_DIP, self.scale));
        let rect = Rect { x, y: self.work_area.bottom() - height, width, height };
        WindowCandidate { id, rect, exists: true, visible: true, minimized: false, cloaked: false, occluded: false, sides: [false; 2] }
    }

    fn bed(&self) -> WindowCandidate {
        self.of_ice(BED, if self.bed { self.work_area.right() - self.ice_width() } else { self.work_area.x })
    }

    pub fn on_bed(&self) -> bool {
        self.surface == Surface::Window && self.sit_window.is_some_and(|w| w.id == BED)
    }

    /// In her bed, eyes closed: what goes on at work does not wake her.
    pub fn in_bed(&self) -> bool {
        self.mode == PetMode::Sleep && self.on_bed()
    }

    /// Nothing for her to do: to bed as soon as she is free.
    pub fn tire(&mut self) {
        self.idle_since_interaction_sec = self.idle_since_interaction_sec.max(LONG_IDLE_SLEEP_SEC);
    }

    /// The next step to her bed, in the nearer corner; from a window she comes down first.
    fn go_to_bed(&mut self) {
        if self.on_bed() {
            self.enter_mode(PetMode::Sleep, 99_999.0);
        } else if self.surface == Surface::Window {
            self.begin_fall(Cause::Hop);
        } else {
            self.bed = self.max_x() - self.x <= self.x - self.min_x();
            self.begin_climb_to_window(self.bed());
        }
    }

    pub fn set_hips(&mut self, points: f32) {
        self.hips = points;
    }

    pub fn set_feeling(&mut self, feeling: Feeling) {
        self.feeling = feeling;
    }

    /// Where the middle of her window's bottom is, to a fraction of a pixel.
    pub fn anchor(&self) -> (f32, f32) {
        let (width, height) = scaled_avatar_size(self.scale);
        (self.x + width as f32 * 0.5, self.y + height as f32)
    }

    fn hips_px(&self) -> f32 {
        self.hips * self.scale as f32
    }

    /// Sets off, one way or the other. False when there is no room or no clip for it.
    fn begin_walk(&mut self, name: &str, facing: i8, far_px: f32) -> bool {
        let hips = self.hips_px();
        let room = [self.x - self.min_x(), self.max_x() - self.x].map(|px| px / hips);
        let (ahead, behind) = if facing > 0 { (room[1], room[0]) } else { (room[0], room[1]) };
        let Some(walk) = Walk::new(self.moves, name, facing, far_px / hips, ahead, behind) else { return false };
        self.last_walk = walk.name();
        self.facing = walk.facing;
        self.enter_mode(PetMode::Walk, 99_999.0);
        self.walk = Some(walk);
        if matches!(name, "happy" | "skip" | "run") {
            self.expression = "happy";
        }
        true
    }

    /// For the captures: from `x`, this way, this far.
    pub fn show_walk(&mut self, x: f32, name: &str, facing: i8, far_px: f32) {
        self.x = x;
        self.begin_walk(name, facing, far_px);
    }

    /// A stroll of her own, the way she feels like.
    fn wander(&mut self) {
        let facing = if self.rng.next_f32() < 0.5 { -1 } else { 1 };
        let far = (160.0 + 420.0 * self.rng.next_f32().powi(2)) * self.scale as f32;
        let all = walks(self.feeling);
        let weight = |w: &(&str, f32)| if self.last_walk.ends_with(w.0) { w.1 * 0.25 } else { w.1 };
        let mut at = self.rng.next_f32() * all.iter().map(weight).sum::<f32>();
        let name = all.iter().find(|w| { at -= weight(w); at <= 0.0 }).unwrap_or(&all[0]).0;
        let name = if self.last_walk != "walk_skate" && self.rng.next_f32() < 0.12 { "skate" } else { name };
        // Quick feet want somewhere to go.
        let far = if matches!(name, "run" | "skip" | "skate") { far * 1.8 } else { far };
        if !self.begin_walk(name, facing, far) {
            self.enter_mode(PetMode::Idle, 3.0);
        }
    }

    /// Where a walk of that kind would leave her.
    fn lands(&self, name: &str, facing: i8, far_px: f32) -> Option<f32> {
        let hips = self.hips_px();
        let room = [self.x - self.min_x(), self.max_x() - self.x].map(|px| px / hips);
        let (ahead, behind) = if facing > 0 { (room[1], room[0]) } else { (room[0], room[1]) };
        let (ground, _) = Walk::new(self.moves, name, facing, far_px / hips, ahead, behind)?.step(600.0, room);
        Some((self.x + ground * hips).clamp(self.min_x(), self.max_x()))
    }

    /// Toward something of the desktop, to show it: beside it, or a little aside under it; on the edge of a window when
    /// that is much nearer. `touch`: within her arm's reach. `clear`: her body may be there. `again`: she may still set off for a better place.
    pub fn approach(&mut self, thing: Rect, touch: bool, clear: impl Fn(Rect) -> bool, again: bool) -> Way {
        const COVERS: f32 = 5000.0;
        let (k, half) = (self.scale as f32, self.avatar_w() * 0.5);
        let (cx, cy) = (thing.x as f32 + thing.width as f32 * 0.5, thing.y as f32 + thing.height as f32 * 0.5);
        // Of something wide she shows the middle.
        let wide = (thing.width as f32 * 0.5).min(150.0 * k);
        let pad = 12.0 * k;
        let kept = Rect { x: (cx - wide - pad) as i32, y: thing.y - pad as i32, width: (2.0 * (wide + pad)) as i32, height: thing.height + 2 * pad as i32 };
        let level = |foot: f32, seated: bool| { let b = self.body_on(0.0, foot, seated); b.y < kept.bottom() && kept.y < b.bottom() };
        let aside = |foot: f32, seated: bool| if level(foot, seated) { wide + if touch { 66.0 } else { 78.0 } * k } else { 70.0 * k };
        // How bad a place is, in points off the best one.
        let cost = |x: f32, foot: f32, seated: bool| {
            let body = self.body_on(x, foot, seated);
            let over = level(foot, seated) && body.x < kept.right() && kept.x < body.right();
            ((cx - x - half).abs() - aside(foot, seated)).abs() / k + if over || !clear(body) { COVERS } else { 0.0 }
        };
        let places = |foot: f32, seated: bool, from: f32, to: f32| [-1.0, 1.0].map(|s| (cx - half + s * aside(foot, seated)).clamp(from, to));
        let far = |x: f32, foot: f32| (cx - x - half).hypot(cy - foot + SHOULDER_DIP * k);

        let tall = scaled_avatar_size(self.scale).1 as f32;
        let floor = self.taskbar_y() + tall;
        let on_window = self.sit_window.filter(|_| self.surface == Surface::Window);
        let from_floor = places(floor, false, self.min_x(), self.max_x()).map(|x| far(x, floor)).into_iter().fold(f32::MAX, f32::min);
        // With her arm up she shows from the floor what is just over her head.
        let perch = self.window_candidates.iter().copied().chain(on_window)
            .filter(|_| from_floor > 280.0 * k)
            .filter_map(|w| {
                let (foot, (from, to)) = (sit_window_y(w.rect, self.scale) as f32 + tall, self.window_x_bounds(w.rect));
                let x = places(foot, true, from, to).into_iter().min_by(|a, b| cost(*a, foot, true).total_cmp(&cost(*b, foot, true)))?;
                (cost(x, foot, true) < COVERS && far(x, foot) < 0.6 * from_floor).then_some((w, x, far(x, foot)))
            })
            .min_by(|a, b| a.2.total_cmp(&b.2));

        let here = cost(self.x, self.anchor().1, on_window.is_some());
        let stay = if here < COVERS { Way::There } else { Way::Nowhere };
        if !again {
            return stay;
        }
        if let Some(on) = on_window {
            if here < COVERS && perch.is_some_and(|p| p.0.id == on.id || far(self.x, self.anchor().1) < 1.3 * p.2) {
                return Way::There;
            }
        }
        let goal = perch.map(|p| p.1).or_else(|| places(floor, false, self.min_x(), self.max_x()).into_iter()
            .min_by(|a, b| (cost(*a, floor, false) + (a - self.x).abs() / k * 0.02).total_cmp(&(cost(*b, floor, false) + (b - self.x).abs() / k * 0.02))));
        let Some(goal) = goal else { return stay };
        if on_window.is_some() {
            self.step_aside(goal);
            return Way::Going(true);
        }
        let off = |x: f32| if perch.is_some() { (x - goal).abs() / k } else { cost(x, floor, false) };
        // Of the ways she walks, the one whose steps end nearest to there.
        let long = (goal - self.x).abs() / k;
        // The slow ones only when there is little to walk.
        let gaits: &[(&'static str, f32)] = match long {
            f if f > 700.0 => &[("run", 0.0), ("skip", 0.0), ("happy", 20.0)],
            f if f > 250.0 => &[("happy", 0.0), ("skip", 0.0), ("firm", 5.0)],
            _ => &[("happy", 0.0), ("stroll", 0.0), ("firm", 0.0), ("tiptoe", 5.0)],
        };
        let best = [goal, goal - 45.0 * k, goal + 45.0 * k].into_iter()
            .flat_map(|to| gaits.iter().map(move |g| (g.0, g.1, to)))
            .filter_map(|(gait, slow, to)| {
                let (facing, px) = (if to > self.x { 1 } else { -1 }, (to - self.x).abs());
                let lands = self.lands(gait, facing, px)?;
                let stretch = if (lands - self.x).abs() > 1.0 { ((goal - self.x) / (lands - self.x)).clamp(0.9, 1.1) } else { 1.0 };
                let ends = self.x + (lands - self.x) * stretch;
                Some((gait, facing, px, off(ends) + slow, stretch))
            })
            .min_by(|a, b| a.3.total_cmp(&b.3));
        let now = off(self.x);
        self.notify_user_activity();
        if let Some((gait, facing, px, left, stretch)) = best.filter(|b| now > if touch { 14.0 } else { 45.0 } && b.3 + 12.0 < now)
            && left < COVERS
            && self.begin_walk(gait, facing, px)
        {
            self.called = true;
            if let Some(walk) = &mut self.walk {
                walk.stretch = stretch;
            }
            return Way::Going(true);
        }
        match perch {
            Some((win, ..)) if self.beside(win) <= LEAP_ASIDE_DIP * k => {
                self.climb_under(win, (self.y - sit_window_y(win.rect, self.scale) as f32) / self.hips_px());
                Way::Going(true)
            }
            _ => stay,
        }
    }

    /// He calls: she comes running along the floor, and stops short of `x`.
    pub fn come_to(&mut self, x: f32) {
        if self.behavior != ForcedBehavior::Auto || self.surface != Surface::Taskbar || self.dragging || self.paused || !matches!(self.mode, PetMode::Idle | PetMode::Walk | PetMode::Wave | PetMode::Stretch | PetMode::Sleep) {
            return;
        }
        let away = x - self.anchor().0;
        let far = away.abs() - 150.0 * self.scale as f32;
        if far > 260.0 * self.scale as f32 {
            self.notify_user_activity();
            self.called = self.begin_walk("run", if away > 0.0 { 1 } else { -1 }, far);
        }
    }

    /// Back on her feet on the taskbar, wherever she was perched or falling.
    pub fn stand(&mut self) {
        self.ice.clear();
        self.surface = Surface::Taskbar;
        self.sit_window = None;
        self.dragging = false;
        self.y = self.taskbar_y();
        self.enter_mode(PetMode::Idle, 2.5);
    }

    fn rest(&mut self) {
        if self.surface == Surface::Window {
            self.enter_mode(PetMode::Sit, 4.0);
        } else {
            self.enter_mode(PetMode::Idle, 2.5);
        }
    }

    pub fn set_prefer_sit_first(&mut self, prefer: bool) {
        self.prefer_sit_first = prefer;
        if prefer && self.mode == PetMode::Idle {
            self.state_duration = self.state_duration.min(0.4);
        }
    }

    pub fn set_forced_behavior(&mut self, behavior: ForcedBehavior) {
        self.behavior = behavior;
        match behavior {
            ForcedBehavior::Auto => {}
            ForcedBehavior::ForceIdle => {
                self.surface = Surface::Taskbar;
                self.sit_window = None;
                self.y = self.taskbar_y();
                        self.enter_mode(PetMode::Idle, 99_999.0);
            }
            ForcedBehavior::ForceWalk => {
                self.surface = Surface::Taskbar;
                self.sit_window = None;
                self.y = self.taskbar_y();
                        let name = std::env::var("RIKA_WALK").unwrap_or_else(|_| "stroll".into());
                self.begin_walk(&name, -1, f32::MAX);
            }
            ForcedBehavior::ForceArmsUp => {
                self.surface = Surface::Taskbar;
                self.sit_window = None;
                self.y = self.taskbar_y();
                        self.enter_mode(PetMode::Cheer, 99_999.0);
            }
        }
    }

    pub fn scale(&self) -> f64 {
        self.scale
    }

    pub fn work_area(&self) -> Rect {
        self.work_area
    }

    pub fn tracked_window_id(&self) -> Option<u64> {
        if self.surface == Surface::Window {
            self.sit_window.map(|w| w.id)
        } else {
            None
        }
    }

    pub fn sit_anchor_center_x(&self) -> i32 {
        self.anchor().0.round() as i32
    }

    fn avatar_w(&self) -> f32 {
        scaled_avatar_size(self.scale).0 as f32
    }

    fn taskbar_y(&self) -> f32 {
        floor_window_y(self.work_area, self.scale) as f32
    }

    fn min_x(&self) -> f32 {
        self.work_area.x as f32
    }

    fn max_x(&self) -> f32 {
        (self.work_area.right() as f32 - self.avatar_w()).max(self.min_x())
    }

    fn window_x_bounds(&self, rect: Rect) -> (f32, f32) {
        if self.seat.is_some_and(|s| s.rect == rect) || self.bed().rect == rect {
            let middle = (rect.x as f32 + (rect.width as f32 - self.avatar_w()) * 0.5).clamp(self.min_x(), self.max_x());
            return (middle, middle);
        }
        // Her skirt stays on it.
        let pad = scaled_px(SEAT_HALF_DIP, self.scale) as f32 - self.avatar_w() * 0.5;
        let left = (rect.x as f32 + pad).clamp(self.min_x(), self.max_x());
        let right = ((rect.right() as f32) - self.avatar_w() - pad)
            .clamp(self.min_x(), self.max_x())
            .max(left);
        (left, right)
    }

    fn enter_mode(&mut self, next: PetMode, duration: f32) {
        self.mode = next;
        self.state_elapsed = 0.0;
        self.state_duration = duration;
        self.walk = None;
        self.called = false;
        self.heading = None;
        self.stunt = None;
        self.air = None;
        self.sport = None;

        match next {
            PetMode::Idle => {
                self.pose = "idle";
                self.expression = "neutral";
                self.facing = 0;
            }
            PetMode::Sit => {
                self.pose = "sit";
                self.expression = "relaxed";
                self.facing = 0;
            }
            PetMode::Wave => {
                self.pose = "wave";
                self.expression = "happy";
                self.facing = 0;
            }
            PetMode::Cheer => {
                self.pose = "cheer";
                self.expression = "happy";
                self.facing = 0;
            }
            PetMode::Walk => {
                self.pose = "idle";
                self.expression = "neutral";
            }
            PetMode::Climb => {
                self.pose = "jump";
                self.expression = "happy";
            }
            PetMode::React => {
                self.pose = if self.surface == Surface::Window {
                    "sit"
                } else {
                    "react"
                };
                self.expression = "happy";
                self.facing = 0;
            }
            PetMode::Carried => {
                self.pose = "carry";
                self.expression = "surprised";
                self.facing = 0;
            }
            PetMode::Fall => {
                self.pose = "fall";
                self.expression = "surprised";
                self.facing = 0;
            }
            PetMode::Land => {
                self.pose = "land";
                self.expression = "relaxed";
                self.facing = 0;
            }
            PetMode::Stretch => {
                self.pose = "stretch";
                self.expression = "relaxed";
                self.facing = 0;
            }
            PetMode::Sleep => {
                self.pose = if self.on_bed() {
                    "sleep_bed"
                } else if self.surface == Surface::Window {
                    "sleep_sit"
                } else {
                    "sleep"
                };
                self.expression = "relaxed";
                self.facing = 0;
            }
        }
    }

    /// Down from where she is. A step of a few pixels is only a step.
    fn begin_fall(&mut self, cause: Cause) {
        let left = self.sit_window.take().map(|w| w.id);
        self.surface = Surface::Taskbar;
        self.x = self.x.clamp(self.min_x(), self.max_x());
        self.skip_catch_window_id = left.filter(|_| cause == Cause::Hop);
        let floor = self.taskbar_y();
        if floor - self.y <= scaled_px(8.0, self.scale) as f32 {
            self.y = floor;
            self.ice.shatter(|p| p.shape.holds_her());
            self.enter_mode(PetMode::Idle, 2.5);
            return;
        }
        let drop = (floor - self.y) / self.hips_px();
        let dice = [self.rng.next_f32(), self.rng.next_f32()];
        self.ice.shatter(|_| true);
        let wished = self.wish.map(|w| w.0);
        // Asked for, she takes the side with the most room.
        let mirror = if wished.is_some() { self.x - self.min_x() > self.max_x() - self.x } else { self.facing_dice() };
        let room = (if mirror { self.x - self.min_x() } else { self.max_x() - self.x }) / self.hips_px();
        let hard = self.fall_vx.abs() > 150.0 * self.scale as f32;
        let ice = stunt::ice_falls(drop, cause, hard, room);
        let help = match wished {
            None => self.with_ice(&ice, self.last_help),
            Some(Trick::Soldiers) => ice.iter().map(|i| i.0).find(|h| *h == Help::Caught),
            Some(Trick::Ramp | Trick::Skate) => ice.iter().map(|i| i.0).find(|h| *h == Help::Ramp),
            Some(_) => None,
        };
        self.last_help = help;
        match wished {
            Some(Trick::Down | Trick::Soldiers) => self.wish = None,
            // Without room for the ramp she skates on the floor.
            Some(Trick::Ramp | Trick::Skate) => self.wish = self.wish.filter(|_| help.is_none()).map(|w| (Trick::Skate, w.1)),
            _ => {}
        }
        let clip = match help {
            Some(Help::Spirits) => "air_glide",
            Some(Help::Caught) => "air_back",
            _ => stunt::choose(stunt::falls(drop, cause), self.last_air, dice[0]),
        };
        let land = match help {
            Some(Help::Caught) => "land_caught",
            Some(Help::Snow) => "land_sit",
            Some(Help::Shield) => "land_crouch",
            _ => stunt::choose(stunt::landings(clip, drop), self.last_land, dice[1]),
        };
        self.enter_mode(PetMode::Fall, 99_999.0);
        (self.last_air, self.last_land) = (clip, land);
        self.air = Some(Air { clip, land, cause, mirror, t: 0.0, landing: None, help, helped: false });
        if help == Some(Help::Spirits) {
            self.ice.add(Piece::new(Shape::Spirits, self.anchor(), 0.3, 99.0).follows(Follow::Her));
        }
        match cause {
            Cause::Hop if help == Some(Help::Ramp) => {
                let (stunt, ice) = stunt::ramp(self.moves, drop, mirror);
                self.stunt = Some(stunt);
                self.place_ice(ice);
                self.expression = "happy";
            }
            Cause::Hop => {
                self.stunt = Some(Stunt::new(mirror).then(self.moves, "off_hop"));
                self.fall_vy = -70.0 * self.scale as f32;
                self.expression = "happy";
            }
            Cause::Gone => {
                self.stunt = Some(Stunt::new(mirror).then(self.moves, "off_gone"));
                self.fall_vy = 0.0;
            }
            Cause::Dropped => self.fall_vy = 0.0,
        }
    }

    /// Neither standing nor sitting anywhere yet.
    fn airborne(&self) -> bool {
        matches!(self.mode, PetMode::Fall | PetMode::Climb)
    }

    /// About one time in three, and never the same help twice in a row.
    fn with_ice<T: Copy + PartialEq + std::fmt::Debug>(&mut self, all: &[(T, f32)], last: Option<T>) -> Option<T> {
        // For the captures: this one, or `no`.
        if let Ok(name) = std::env::var("RIKA_ICE") {
            return all.iter().find(|w| format!("{:?}", w.0).trim_matches('"') == name).map(|w| w.0);
        }
        if all.is_empty() || self.rng.next_f32() > 0.34 {
            return None;
        }
        let weight = |w: &(T, f32)| if Some(w.0) == last && all.len() > 1 { 0.0 } else { w.1 };
        let mut at = self.rng.next_f32() * all.iter().map(weight).sum::<f32>();
        all.iter().find(|w| { at -= weight(w); weight(w) > 0.0 && at <= 0.0 }).map(|w| w.0)
    }

    /// Ice told in hip heights from where she is now.
    fn place_ice(&mut self, ice: Vec<Piece>) {
        let ((x, y), hips) = (self.anchor(), self.hips_px());
        for p in ice {
            self.ice.add(Piece { at: (x + p.at.0 * hips, y - SOLE_DIP * self.scale as f32 - p.at.1 * hips), tall: p.tall * hips, ..p });
        }
    }

    /// What waits for her on the floor.
    fn wait_below(&mut self, help: Help, soon: f32) {
        let (floor, hips) = (self.taskbar_y() - self.y, self.hips_px());
        // She still drifts on her way there.
        let drift = self.fall_vx * (1.0 - (-3.5 * soon).exp()) / 3.5 / hips;
        let on_floor = |shape, x: f32, after: f32, lasts: f32| Piece::new(shape, (x + drift, -floor / hips), after, lasts);
        let ice = match help {
            Help::Caught => {
                let catch = Shape::Soldier { act: Act::Catch, met: soon };
                vec![on_floor(catch, -0.5, 0.0, soon + 2.9), on_floor(catch, 0.54, 0.06, soon + 2.8).mirrored(true)]
            }
            Help::Snow => vec![on_floor(Shape::Snow, 0.0, soon - 0.5, 3.6)],
            Help::Shield => vec![on_floor(Shape::Shield, 0.0, soon - 0.05, 0.95)],
            Help::Spirits | Help::Ramp => Vec::new(),
        };
        self.place_ice(ice);
    }

    /// How high the edge she sits on is over the bottom of her window, in pixels.
    pub fn edge_height(&self) -> Option<f32> {
        (self.surface == Surface::Window && !self.airborne()).then(|| scaled_px(SEAT_BOTTOM_MARGIN_DIP, self.scale) as f32)
    }

    pub fn ice(&self) -> &Ice {
        &self.ice
    }

    /// Her skates are on.
    pub fn skates(&self) -> bool {
        self.walk.as_ref().is_some_and(Walk::skates) || self.stunt.as_ref().and_then(Stunt::cue).is_some_and(|c| matches!(c.clip, "ice_slide" | "ice_brake"))
    }

    fn step_ice(&mut self, dt: f32, was: (f32, f32)) {
        let (her, sole) = (self.anchor(), SOLE_DIP * self.scale as f32);
        let gone = (her.0 - was.0).abs();
        let sliding = self.stunt.as_ref().and_then(Stunt::cue).is_some_and(|c| c.clip == "ice_slide");
        let slope = if sliding && gone > 0.01 { ((was.1 - her.1) / (her.0 - was.0)).atan() } else { 0.0 };
        self.slope += (slope - self.slope) * (1.0 - (-dt * 14.0).exp());
        if self.slope.abs() < 1e-3 {
            self.slope = 0.0;
        }
        if self.skates() && self.surface == Surface::Taskbar && (her.1 - self.taskbar_y() - scaled_avatar_size(self.scale).1 as f32).abs() < 2.0 {
            self.skated += gone;
            if self.skated > 0.12 * self.hips_px() {
                let brakes = self.stunt.as_ref().and_then(Stunt::cue).is_some_and(|c| c.clip == "ice_brake");
                // It goes on where the last one ended; the first one begins out of nothing.
                let older = self.ice.last_trail().filter(|t| *t < 0.5).unwrap_or(99.0);
                let fast = gone / dt.max(1e-3) / self.hips_px();
                let trail = Shape::Trail { back: self.skated, older, spray: if brakes { (fast / 2.5).min(1.0) } else { 0.0 } };
                self.ice.add(Piece::new(trail, (her.0, her.1 - sole), 0.0, 0.9).mirrored(her.0 < was.0));
                self.skated = 0.0;
            }
        } else {
            self.skated = 0.0;
        }
        self.visit -= dt;
        if self.visit < 0.0 && matches!(self.mode, PetMode::Idle | PetMode::Sit) {
            self.visit = 240.0 + 240.0 * self.rng.next_f32();
            self.ice.add(Piece::new(Shape::Spirits, self.anchor(), 0.0, 14.0).mirrored(true).follows(Follow::Her));
        }
        if self.ice.is_empty() {
            return;
        }
        if self.mode != PetMode::Fall {
            self.ice.shatter(|p| p.shape == Shape::Spirits && p.until > 50.0);
        }
        if self.surface != Surface::Window || self.dragging {
            self.ice.shatter(|p| p.shape == Shape::Frost || p.shape.holds_her());
        } else if let Some(win) = self.sit_window {
            let (left, right) = (win.rect.x, win.rect.right());
            let (from, to) = self.edge.filter(|e| e.0 == win.id).map_or((left, right), |e| (e.1.max(left), e.2.min(right)));
            self.ice.along((from as f32, to as f32), [from == left, to == right]);
        }
        self.ice.tuck(dt, self.in_bed());
        self.ice.step(dt, (her.0, her.1 - sole));
    }

    fn facing_dice(&mut self) -> bool {
        self.rng.next_f32() < 0.5
    }

    /// Where a fall from here ends: the nearest window under her, or her floor.
    fn below(&self) -> (f32, Option<WindowCandidate>) {
        let pad = scaled_px(12.0, self.scale) as f32;
        let under = |w: &&WindowCandidate| {
            self.skip_catch_window_id != Some(w.id)
                && self.x >= w.rect.x as f32 - pad
                && self.x <= w.rect.right() as f32 - self.avatar_w() + pad
                && sit_window_y(w.rect, self.scale) as f32 >= self.y - 2.0
        };
        let nearest = self.window_candidates.iter().filter(under).min_by_key(|w| sit_window_y(w.rect, self.scale)).copied();
        nearest.map_or((self.taskbar_y(), None), |w| (sit_window_y(w.rect, self.scale) as f32, Some(w)))
    }

    fn step_fall(&mut self, dt: f32) {
        let Some(mut air) = self.air else { return self.begin_fall(Cause::Dropped) };
        if let Some(stunt) = &mut self.stunt {
            let (by, going) = stunt.step(dt);
            self.move_by(by);
            if !going {
                self.stunt = None;
                if air.help == Some(Help::Ramp) {
                    self.y = self.taskbar_y();
                    self.enter_mode(PetMode::Idle, 2.6);
                }
            }
            return;
        }
        let scale = self.scale as f32;
        let (gravity, fastest) = if air.clip == "air_glide" { (GRAVITY_DIP * 0.5, GLIDE_SPEED_DIP) } else { (GRAVITY_DIP, MAX_FALL_SPEED_DIP) };
        let (gravity, fastest) = (gravity * scale, fastest * scale);
        self.fall_vy = (self.fall_vy + gravity * dt).min(fastest);
        self.fall_vx *= (1.0 - 3.5 * dt).max(0.0);
        air.t += dt;
        if air.clip == "air_glide" {
            // Like a leaf, from side to side.
            self.x += (air.t * 2.3).sin() * 34.0 * scale * dt;
        }
        self.x = (self.x + self.fall_vx * dt).clamp(self.min_x(), self.max_x());
        let (floor, window) = self.below();
        let left = floor - self.y;
        let land = if window.is_some() { "perch_land" } else { air.land };
        let lead = self.moves.get(land).map_or(0.0, |m| m.lead);
        let speed = self.fall_vy.max(1.0);
        let soon = if speed >= fastest { left / speed } else { ((speed * speed + 2.0 * gravity * left.max(0.0)).sqrt() - speed) / gravity };
        if self.fall_vy > 0.0 && soon <= lead {
            air.landing = Some(air.landing.map_or(lead - soon, |t| (t + dt).min(lead)));
        }
        if let Some(help) = air.help.filter(|_| !air.helped && window.is_none() && self.fall_vy > 0.0 && soon < 0.62) {
            air.helped = true;
            self.wait_below(help, soon);
        }
        self.y += self.fall_vy * dt;
        self.air = Some(air);
        if self.fall_vy <= 0.0 || self.y < floor {
            return;
        }
        self.y = floor;
        (self.fall_vx, self.fall_vy) = (0.0, 0.0);
        self.skip_catch_window_id = None;
        let mirror = air.mirror;
        let dice = self.rng.next_f32();
        self.enter_mode(PetMode::Land, 99_999.0);
        self.stunt = Some(match window {
            Some(_) => Stunt::new(mirror).then(self.moves, land).from(lead),
            None => stunt::land(self.moves, land, air.cause, mirror, dice),
        });
        if let Some(window) = window {
            let (left, right) = self.window_x_bounds(window.rect);
            (self.surface, self.sit_window) = (Surface::Window, Some(window));
            self.x = self.x.clamp(left, right);
        }
    }

    fn move_by(&mut self, by: [f32; 2]) {
        let hips = self.hips_px();
        self.x = (self.x + by[0] * hips).clamp(self.min_x(), self.max_x());
        self.y -= by[1] * hips;
    }

    /// Up onto a window: from where she is when it is over her, else she walks there first.
    fn begin_climb_to_window(&mut self, win: WindowCandidate) {
        let rise = (self.y - sit_window_y(win.rect, self.scale) as f32) / self.hips_px();
        let low = !stunt::climbs(rise).is_empty();
        let hold = self.hold_of(win, rise).filter(|_| self.asked_ice(rise).is_none() && (!low || self.rng.next_f32() < 0.6));
        if let Some((x, right)) = hold {
            // The leap takes her over what the walk left.
            if (x - self.x).abs() > 1.6 * NEAR_HOLD_DIP * self.scale as f32 {
                self.walk_to_window(win, x);
                return;
            }
            let slips = rise > 4.0 && self.last_climb != "slip" && self.rng.next_f32() < 0.35;
            let magic = self.with_ice(&stunt::ice_climbs(rise), self.last_ice).filter(|_| self.beside(win) <= LEAP_ASIDE_DIP * self.scale as f32);
            self.climb(win, magic.unwrap_or(if slips { "slip" } else { "side" }), right);
            return;
        }
        if self.beside(win) > LEAP_ASIDE_DIP * self.scale as f32 {
            let (left, right) = self.window_x_bounds(win.rect);
            let inside = (right - left).min(260.0 * self.scale as f32) * (0.2 + 0.8 * self.rng.next_f32());
            let to = if self.x < left { left + inside } else { right - inside };
            self.walk_to_window(win, to);
            return;
        }
        self.climb_under(win, rise);
    }

    /// The ice he asked her to climb with, if it reaches that high.
    fn asked_ice(&self, rise: f32) -> Option<&'static str> {
        self.wish.and_then(|w| w.0.climb()).filter(|how| stunt::ice_climbs(rise).iter().any(|c| c.0 == *how))
    }

    /// Up from right under it.
    fn climb_under(&mut self, win: WindowCandidate, rise: f32) {
        let low = !stunt::climbs(rise).is_empty();
        let mirror = self.facing_dice();
        if let Some(how) = self.asked_ice(rise) {
            self.climb(win, how, mirror);
        } else if low && let Some(how) = self.with_ice(&stunt::ice_climbs(rise), self.last_ice) {
            self.climb(win, how, mirror);
        } else if low {
            let how = stunt::choose(&stunt::climbs(rise), self.last_climb, self.rng.next_f32());
            self.climb(win, how, mirror);
        } else {
            // Nothing to hold on to and too high to jump: only the ice takes her there.
            let how = stunt::choose(&stunt::ice_climbs(rise), self.last_ice.unwrap_or(""), self.rng.next_f32());
            self.climb(win, how, mirror);
        }
    }

    fn walk_to_window(&mut self, win: WindowCandidate, to: f32) {
        let far = (to - self.x).abs();
        if matches!(win.id, SEAT | BED) {
            // Narrow, and with the end of the screen behind it: the quickest of her ways that ends under it.
            let (facing, k) = (if to > self.x { 1 } else { -1 }, self.scale as f32);
            let ways: Vec<_> = ["run", "happy", "firm", "stroll", "tiptoe"].into_iter().filter(|g| *g != "run" || far > 500.0 * k)
                .flat_map(|gait| [0.0, -60.0, 60.0].map(|more| (gait, (far + more * k).max(1.0))))
                .filter_map(|(gait, px)| self.lands(gait, facing, px).map(|x| (gait, px, (x - to).abs())))
                .collect();
            let near = ways.iter().find(|w| w.2 < 0.8 * LEAP_ASIDE_DIP * k).or_else(|| ways.iter().min_by(|a, b| a.2.total_cmp(&b.2)));
            if near.is_some_and(|n| n.2 < far && self.begin_walk(n.0, facing, n.1)) {
                self.called = true;
                self.heading = Some(win.id);
            } else {
                self.enter_mode(PetMode::Idle, 3.0);
            }
            return;
        }
        let gait = match far / self.scale as f32 {
            f if f > 700.0 => "run",
            f if f > 300.0 => "happy",
            _ => "stroll",
        };
        if self.begin_walk(gait, if to > self.x { 1 } else { -1 }, far) {
            self.heading = Some(win.id);
        } else {
            self.enter_mode(PetMode::Idle, 3.0);
        }
    }

    /// Where she stands to climb the nearer side of a window, and whether that is its right one: a side she can see, that
    /// begins within a leap of her floor and has room for her beside it.
    fn hold_of(&self, win: WindowCandidate, rise: f32) -> Option<(f32, bool)> {
        let hips = self.hips_px();
        if !stunt::has_side(self.moves, rise) || self.surface != Surface::Taskbar || (self.work_area.bottom() - win.rect.bottom()) as f32 > stunt::GAP * hips {
            return None;
        }
        let half = self.avatar_w() * 0.5;
        [(win.rect.x as f32 - stunt::HOLD * hips, false), (win.rect.right() as f32 + stunt::HOLD * hips, true)].into_iter()
            .filter(|(_, right)| win.sides[usize::from(*right)])
            .map(|(at, right)| (at - half, right))
            .filter(|(x, _)| (self.min_x()..=self.max_x()).contains(x))
            .min_by(|a, b| (a.0 - self.x).abs().total_cmp(&(b.0 - self.x).abs()))
    }

    /// How far she is from being right under the window.
    fn beside(&self, win: WindowCandidate) -> f32 {
        let (left, right) = self.window_x_bounds(win.rect);
        (self.x.clamp(left, right) - self.x).abs()
    }

    /// `mirror`: up its right side, or the other way round.
    fn climb(&mut self, win: WindowCandidate, how: &'static str, mirror: bool) {
        let (left, right) = self.window_x_bounds(win.rect);
        let ahead = (self.x.clamp(left, right) - self.x) / self.hips_px();
        let rise = (self.y - sit_window_y(win.rect, self.scale) as f32) / self.hips_px();
        let gap = (self.work_area.bottom() - win.rect.bottom()) as f32 / self.hips_px();
        let ahead = match how {
            "side" | "slip" => {
                let edge = if mirror { win.rect.right() as f32 + stunt::HOLD * self.hips_px() } else { win.rect.x as f32 - stunt::HOLD * self.hips_px() };
                (edge - self.anchor().0) / self.hips_px()
            }
            _ => ahead,
        };
        self.enter_mode(PetMode::Climb, 99_999.0);
        // To come down the ramp she had to get up here first.
        self.wish = self.wish.filter(|w| w.0 == Trick::Ramp);
        self.last_climb = how;
        (self.surface, self.sit_window) = (Surface::Window, Some(win));
        self.ice.shatter(|_| true);
        if matches!(win.id, SEAT | BED) {
            let shape = if win.id == BED { Shape::Bed { cover: 0.0 } } else { Shape::Seat };
            let (middle, half) = (win.rect.x as f32 + win.rect.width as f32 * 0.5, self.work_area.x as f32 + self.work_area.width as f32 * 0.5);
            let seat = Piece::new(shape, (middle, self.work_area.bottom() as f32), 0.0, 99_999.0).mirrored(middle > half);
            self.ice.add(Piece { tall: win.rect.height as f32, ..seat });
        }
        if matches!(how, "pillar" | "steps" | "soldiers") {
            let (stunt, ice) = stunt::ice_climb(self.moves, how, ahead, rise, mirror);
            self.stunt = Some(stunt);
            self.last_ice = Some(how);
            self.place_ice(ice);
        } else {
            self.stunt = Some(stunt::climb(self.moves, how, ahead, rise, gap, mirror));
        }
    }

    /// The stretch of the edge under her that is in sight, for what grows on it.
    pub fn see_edge(&mut self, window: u64, from: i32, to: i32) {
        self.edge = Some((window, from, to));
    }

    pub fn has_frost(&self) -> bool {
        self.ice.has(|p| p.shape == Shape::Frost)
    }

    /// For the captures: up onto a window whose edge is this many pixels over her floor, `from` pixels right of her.
    pub fn show_climb(&mut self, how: &'static str, x: f32, edge: i32, from: i32) {
        self.x = x;
        let side = matches!(how, "side" | "slip");
        let left = if side { (self.anchor().0 + stunt::HOLD * self.hips_px()) as i32 } else { self.anchor().0 as i32 + from };
        let rect = Rect { x: left, y: self.work_area.bottom() - edge, width: 700, height: edge };
        self.climb(WindowCandidate { id: 1, rect, exists: true, visible: true, minimized: false, cloaked: false, occluded: false, sides: [true; 2] }, how, false);
    }

    /// For the captures: down from there, in this way.
    pub fn show_fall(&mut self, cause: Cause, clip: &'static str, land: &'static str, x: f32, edge: i32) {
        self.x = x;
        self.y = (self.work_area.bottom() - edge) as f32 - scaled_avatar_size(self.scale).1 as f32 + scaled_px(SEAT_BOTTOM_MARGIN_DIP, self.scale) as f32;
        self.fall_vx = if clip == "hard" { 200.0 } else { 0.0 };
        self.begin_fall(cause);
        if let Some(air) = self.air.as_mut().filter(|a| a.help.is_none()) {
            (air.clip, air.land) = (clip, land);
        }
    }

    fn pick_next_mode(&mut self) {
        if self.behavior != ForcedBehavior::Auto {
            return;
        }
        if let Some(to) = self.aside.take().filter(|_| self.surface == Surface::Taskbar) {
            self.step_aside(to);
            if self.mode == PetMode::Walk {
                return;
            }
        }
        if let Some(seat) = self.seat {
            self.notify_user_activity();
            match self.surface {
                Surface::Taskbar if self.seat_wait <= 0.0 => self.begin_climb_to_window(seat),
                _ => self.rest(),
            }
            return;
        }
        // Also while he works: in her corner she is less in his way than in the middle of the screen.
        if self.idle_since_interaction_sec >= LONG_IDLE_SLEEP_SEC && !self.hold {
            self.go_to_bed();
            return;
        }
        if self.hold || self.calm {
            self.rest();
            return;
        }
        if self.surface == Surface::Window {
            // While perched on a verified real window, stay seated or hop back down to the taskbar.
            if !is_valid_sit_target(self.sit_window, self.work_area, self.scale) {
                self.begin_fall(Cause::Gone);
                return;
            }
            let r = self.rng.next_f32();
            if r < 0.65 {
                let dur = 4.0 + self.rng.next_f32() * 3.0;
                self.enter_mode(PetMode::Sit, dur);
            } else {
                self.begin_fall(Cause::Hop);
            }
            return;
        }

        // Prolonged idle stretch before eventually falling asleep
        if self.idle_since_interaction_sec >= IDLE_STRETCH_SEC && !self.did_idle_stretch {
            self.did_idle_stretch = true;
            self.enter_mode(PetMode::Stretch, 3.4);
            return;
        }

        // On the taskbar: never enter mid-air `Sit`; prefer calm idle, natural strolls,
        // brief gestures, and climbing only onto verified real visible windows.
        if self.prefer_sit_first
            && let Some(win) = self.candidate_window
            && is_valid_sit_target(Some(win), self.work_area, self.scale)
        {
            self.prefer_sit_first = false;
            self.begin_climb_to_window(win);
            return;
        }

        let r = self.rng.next_f32();
        if r < 0.36 {
            let dur = 3.0 + self.rng.next_f32() * 3.0;
            self.enter_mode(PetMode::Idle, dur);
        } else if r < 0.68 {
            self.wander();
        } else if r < 0.76 {
            let dur = 2.0 + self.rng.next_f32() * 1.4;
            self.enter_mode(PetMode::Wave, dur);
        } else if r < 0.82 {
            let dur = 2.0 + self.rng.next_f32() * 1.4;
            self.enter_mode(PetMode::Cheer, dur);
        } else if let Some(win) = self.candidate_window
            && is_valid_sit_target(Some(win), self.work_area, self.scale)
        {
            self.begin_climb_to_window(win);
        } else {
            let dur = 2.5 + self.rng.next_f32() * 2.5;
            self.enter_mode(PetMode::Idle, dur);
        }
    }

    pub fn set_environment(&mut self, next_work_area: Rect, next_scale: f64) {
        let prev_scale = self.scale;
        let next_scale = sanitized_scale(next_scale);
        self.work_area = next_work_area;
        self.scale = next_scale;

        if self.dragging {
            let ratio = (next_scale / prev_scale.max(0.25)) as f32;
            self.drag_offset.0 *= ratio;
            self.drag_offset.1 *= ratio;
            return;
        }

        if self.surface == Surface::Window {
            if let Some(win) = self.sit_window
                && is_valid_sit_target(Some(win), self.work_area, self.scale)
            {
                let (win_min_x, win_max_x) = self.window_x_bounds(win.rect);
                let target_y = sit_window_y(win.rect, self.scale) as f32;
                if self.mode != PetMode::Climb {
                    self.x = self.x.clamp(win_min_x, win_max_x);
                    self.y = target_y;
                }
            } else {
                self.begin_fall(Cause::Gone);
            }
            return;
        }

        self.x = self.x.clamp(self.min_x(), self.max_x());
        if self.mode != PetMode::Fall || self.y >= self.taskbar_y() {
            self.y = self.taskbar_y();
        }
    }

    pub fn sync_window_candidates(&mut self, candidates: &[WindowCandidate]) {
        self.window_candidates.clear();
        self.window_candidates.extend(
            candidates
                .iter()
                .copied()
                .filter(|c| is_valid_sit_target(Some(*c), self.work_area, self.scale)),
        );
        self.candidate_window = self.window_candidates.first().copied();
    }

    /// Reconciles live per-frame OS window state for both the currently tracked sit/climb target
    /// and the best available climb candidate. Any closed, hidden, minimized, cloaked, occluded,
    /// or off-screen tracked window immediately aborts sitting or climbing back to the taskbar.
    pub fn sync_window_targets(
        &mut self,
        tracked: Option<WindowCandidate>,
        best_candidate: Option<WindowCandidate>,
    ) {
        self.candidate_window =
            best_candidate.filter(|c| is_valid_sit_target(Some(*c), self.work_area, self.scale));

        if self.surface != Surface::Window || self.dragging {
            return;
        }

        let expected_id = self.sit_window.map(|w| w.id);
        let tracked = match expected_id {
            Some(SEAT) => self.seat,
            // It does not go along when the floor moves: she makes another one there.
            Some(BED) => Some(self.bed()).filter(|b| self.sit_window == Some(*b)),
            _ => tracked,
        };
        let valid_tracked = tracked.filter(|live| {
            expected_id == Some(live.id)
                && is_valid_sit_target(Some(*live), self.work_area, self.scale)
        });

        let Some(live) = valid_tracked else {
            self.begin_fall(Cause::Gone);
            return;
        };

        let (win_min_x, win_max_x) = self.window_x_bounds(live.rect);
        let target_y = sit_window_y(live.rect, self.scale) as f32;
        let moved = self.sit_window.map_or((0, 0), |before| (live.rect.x - before.rect.x, live.rect.y - before.rect.y));
        if self.mode != PetMode::Climb {
            self.x = (self.x + moved.0 as f32).clamp(win_min_x, win_max_x);
            self.y = target_y;
        } else if moved.0.abs().max(moved.1.abs()) > scaled_px(WHISKED_DIP, self.scale) || self.y > self.taskbar_y() + scaled_px(WHISKED_DIP, self.scale) as f32 {
            self.begin_fall(Cause::Gone);
            return;
        } else if moved != (0, 0) {
            let hips = self.hips_px();
            if !self.stunt.as_mut().is_some_and(|s| s.aim([moved.0 as f32 / hips, -moved.1 as f32 / hips])) {
                self.x += moved.0 as f32;
                self.y += moved.1 as f32;
            }
        }
        self.sit_window = Some(live);
    }

    pub fn notify_user_activity(&mut self) {
        self.idle_since_interaction_sec = 0.0;
        self.did_idle_stretch = false;
    }

    pub fn set_paused(&mut self, paused: bool) {
        self.paused = paused;
    }

    pub fn is_paused(&self) -> bool {
        self.paused
    }

    pub fn on_click(&mut self, zone: ClickZone) {
        if self.paused || self.dragging || self.behavior != ForcedBehavior::Auto {
            return;
        }
        self.notify_user_activity();
        if self.airborne() {
            return;
        }
        self.click_count = self.click_count.wrapping_add(1);

        if self.surface == Surface::Window {
            // Stay seated on the real window and play a happy seated reaction.
            self.enter_mode(PetMode::React, 1.4);
            self.pose = "sit";
            self.expression = "happy";
            return;
        }

        match zone {
            ClickZone::Head => {
                self.enter_mode(PetMode::React, 1.5);
                self.pose = "react";
                self.expression = "happy";
            }
            ClickZone::Feet => {
                self.enter_mode(PetMode::React, 1.2);
                self.pose = "react";
                self.expression = "surprised";
            }
            ClickZone::Body => match self.click_count % 4 {
                0 => {
                    self.enter_mode(PetMode::Wave, 1.9);
                }
                1 => {
                    self.enter_mode(PetMode::React, 1.5);
                    self.pose = "react";
                    self.expression = "happy";
                }
                2 => {
                    self.enter_mode(PetMode::Cheer, 1.8);
                }
                _ => {
                    self.enter_mode(PetMode::React, 1.6);
                    self.pose = "bow";
                    self.expression = "happy";
                }
            },
        }
    }

    pub fn on_petting(&mut self) {
        if self.paused || self.dragging || self.behavior != ForcedBehavior::Auto {
            return;
        }
        self.notify_user_activity();
        if self.mode == PetMode::Sleep {
            if self.surface == Surface::Window {
                self.enter_mode(PetMode::Sit, 4.5);
                self.expression = "happy";
            } else {
                self.enter_mode(PetMode::Idle, 3.0);
                self.expression = "happy";
            }
        } else if let Some(walk) = &mut self.walk {
            walk.stop();
            self.expression = "happy";
        }
    }

    pub fn on_double_click(&mut self) {
        if self.paused || self.dragging || self.behavior != ForcedBehavior::Auto {
            return;
        }
        self.notify_user_activity();
        if self.airborne() {
            return;
        }
        if self.surface == Surface::Window {
            self.enter_mode(PetMode::React, 1.6);
            self.pose = "sit";
            self.expression = "happy";
            return;
        }
        if self.mode == PetMode::Cheer {
            self.enter_mode(PetMode::Wave, 2.2);
        } else {
            self.enter_mode(PetMode::Cheer, 2.6);
        }
    }

    pub fn start_drag(&mut self, screen_x: f32, screen_y: f32) {
        self.notify_user_activity();
        self.dragging = true;
        self.drag_offset = (screen_x - self.x, screen_y - self.y);
        self.last_drag_x = Some(screen_x);
        self.fall_vx = 0.0;
        self.fall_vy = 0.0;
        self.skip_catch_window_id = None;
        self.surface = Surface::Taskbar;
        self.sit_window = None;
        self.ice.shatter(|_| true);
        self.enter_mode(PetMode::Carried, 9999.0);
        self.carry = Carry { clip: "carry_hang", last_x: self.x, ..Carry::default() };
    }

    pub fn move_drag(&mut self, screen_x: f32, screen_y: f32) {
        if !self.dragging {
            return;
        }
        if let Some(prev_x) = self.last_drag_x {
            let dx = screen_x - prev_x;
            let max_throw = 240.0 * self.scale as f32;
            self.fall_vx = (dx * 16.0).clamp(-max_throw, max_throw);
        }
        self.last_drag_x = Some(screen_x);
        self.x = (screen_x - self.drag_offset.0).clamp(self.min_x(), self.max_x());
        self.y = (screen_y - self.drag_offset.1).clamp(self.work_area.y as f32, self.taskbar_y());
    }

    #[cfg(test)]
    pub fn end_drag(&mut self, drop_candidate: Option<WindowCandidate>) {
        if let Some(c) = drop_candidate {
            self.end_drag_with_candidates(&[c]);
        } else {
            self.end_drag_with_candidates(&[]);
        }
    }

    pub fn end_drag_with_candidates(&mut self, candidates: &[WindowCandidate]) {
        if !self.dragging {
            return;
        }
        self.dragging = false;
        self.last_drag_x = None;
        if let Some(win) = select_drop_window(candidates, self.x, self.y, self.work_area, self.scale) {
            let (win_min_x, win_max_x) = self.window_x_bounds(win.rect);
            self.surface = Surface::Window;
            self.sit_window = Some(win);
            self.x = self.x.clamp(win_min_x, win_max_x);
            self.y = sit_window_y(win.rect, self.scale) as f32;
            self.fall_vx = 0.0;
            self.fall_vy = 0.0;
            self.enter_mode(PetMode::Land, 99_999.0);
            self.stunt = Some(Stunt::new(false).then(self.moves, "perch_land").from(0.1));
        } else {
            self.begin_fall(Cause::Dropped);
        }
    }

    /// She hangs from his hand like a pendulum, and minds how he moves it.
    fn step_carry(&mut self, dt: f32) {
        let scale = self.scale as f32;
        let mut c = self.carry;
        let v = (self.x - c.last_x) / dt.max(1e-3);
        let push = ((v - c.last_v) / dt.max(1e-3)).clamp(-9000.0 * scale, 9000.0 * scale);
        c.last_v += (v - c.last_v) * (1.0 - (-dt * 30.0).exp());
        c.last_x = self.x;
        self.swing_speed -= (GRAVITY_DIP * self.swing.sin() + push / scale * self.swing.cos()) / PENDULUM_DIP * dt;

        let shake = (v.abs() / (900.0 * scale)).min(1.0).max(self.swing_speed.abs() / 5.0).min(1.0);
        c.shaken += (shake - c.shaken) * (1.0 - (-dt * if shake > c.shaken { 9.0 } else { 1.6 }).exp());
        c.still = if c.shaken < 0.16 { c.still + dt } else { 0.0 };
        c.held += dt;
        let next = match c.clip {
            _ if c.held < 1.1 => c.clip,
            "carry_hang" | "carry_calm" if c.shaken > 0.5 => if self.rng.next_f32() < 0.5 { "carry_kick" } else { "carry_cling" },
            "carry_kick" | "carry_cling" if c.shaken < 0.2 => "carry_hang",
            // Shaken for long, she changes her mind about what helps.
            "carry_kick" if c.held > 3.5 => "carry_cling",
            "carry_hang" if c.still > 3.5 => "carry_calm",
            same => same,
        };
        if next != c.clip {
            (c.clip, c.t, c.held) = (next, 0.0, 0.0);
            self.expression = match next {
                "carry_kick" => "angry",
                "carry_cling" => "surprised",
                "carry_calm" => "relaxed",
                _ => "neutral",
            };
        }
        c.t += dt;
        self.carry = c;
    }

    /// The swing itself: it goes on for a moment after he lets go.
    fn step_swing(&mut self, dt: f32) {
        if !self.dragging {
            self.swing_speed -= self.swing * 60.0 * dt;
        }
        self.swing_speed *= (-dt * if self.dragging { 1.7 } else { 12.0 }).exp();
        self.swing += self.swing_speed * dt;
        if self.swing.abs() > MAX_SWING {
            self.swing = self.swing.clamp(-MAX_SWING, MAX_SWING);
            self.swing_speed *= -0.2;
        }
    }

    pub fn step(&mut self, dt_sec: f32) -> PetSnapshot {
        let was = self.anchor();
        self.advance(dt_sec);
        self.step_ice(dt_sec.max(0.0), was);
        self.snapshot()
    }

    fn advance(&mut self, dt_sec: f32) -> PetSnapshot {
        if self.paused {
            return self.snapshot();
        }
        let dt = dt_sec.max(0.0);
        if self.dragging {
            self.step_carry(dt);
        }
        self.step_swing(dt);
        if self.dragging {
            self.fall_vx *= (1.0 - 8.0 * dt).max(0.0);
            return self.snapshot();
        }

        if self.behavior == ForcedBehavior::Auto {
            self.idle_since_interaction_sec += dt;
        }

        self.state_elapsed += dt;
        self.seat_wait = (self.seat_wait - dt).max(0.0);
        self.wish = self.wish.map(|w| (w.0, w.1 - dt)).filter(|w| w.1 > 0.0);
        if self.wish.is_some() && self.state_elapsed > BREATH_SEC && !matches!(self.mode, PetMode::Walk | PetMode::Carried) {
            self.pursue();
        }

        if self.sport.is_some() {
            self.step_sport(dt);
            return self.snapshot();
        }
        if let Some(walk) = &mut self.walk {
            let hips = self.hips * self.scale as f32;
            let (left, right) = (self.work_area.x as f32, self.work_area.right() as f32 - scaled_avatar_size(self.scale).0 as f32);
            let (ground, going) = walk.step(dt, [(self.x - left) / hips, (right - self.x) / hips]);
            self.facing = walk.facing;
            self.x = (self.x + ground * hips).clamp(left, right.max(left));
            if !going {
                let to = self.heading.take().and_then(|id| self.window_candidates.iter().chain(&self.candidate_window).chain(&self.seat).copied().chain([self.bed()]).find(|w| w.id == id));
                self.enter_mode(PetMode::Idle, 2.5);
                if let Some(win) = to.filter(|w| !self.hold || w.id == SEAT) {
                    let near = 1.6 * NEAR_HOLD_DIP * self.scale as f32;
                    let rise = (self.y - sit_window_y(win.rect, self.scale) as f32) / self.hips_px();
                    if self.beside(win) <= LEAP_ASIDE_DIP * self.scale as f32 || self.hold_of(win, rise).is_some_and(|h| (h.0 - self.x).abs() < near) {
                        self.begin_climb_to_window(win);
                    }
                }
            }
        } else if self.mode == PetMode::Fall {
            self.step_fall(dt);
            return self.snapshot();
        } else if let Some(stunt) = &mut self.stunt {
            let (by, going) = stunt.step(dt);
            self.move_by(by);
            if !going {
                match self.sit_window.filter(|_| self.surface == Surface::Window) {
                    Some(win) if is_valid_sit_target(Some(win), self.work_area, self.scale) => {
                        self.y = sit_window_y(win.rect, self.scale) as f32;
                        self.enter_mode(PetMode::Sit, 4.5);
                        if !matches!(win.id, SEAT | BED) && self.rng.next_f32() < if self.last_ice == Some(self.last_climb) { 0.8 } else { 0.2 } {
                            // As high over her soles as the edge is.
                            let tall = scaled_px(SEAT_BOTTOM_MARGIN_DIP, self.scale) as f32 - SOLE_DIP * self.scale as f32;
                            self.ice.add(Piece { tall, ..Piece::new(Shape::Frost, self.anchor(), 0.2, 9_999.0).follows(Follow::Her) });
                        }
                    }
                    Some(_) => self.begin_fall(Cause::Gone),
                    None => self.enter_mode(PetMode::Idle, 2.6),
                }
            }
            return self.snapshot();
        } else if matches!(self.mode, PetMode::Climb | PetMode::Land) {
            // Without the clips she is simply there.
            self.enter_mode(if self.surface == Surface::Window { PetMode::Sit } else { PetMode::Idle }, 2.6);
        } else if self.mode == PetMode::React && self.state_elapsed >= self.state_duration {
            if self.surface == Surface::Window {
                self.enter_mode(PetMode::Sit, 4.0);
            } else {
                self.enter_mode(PetMode::Idle, 2.4);
            }
            return self.snapshot();
        } else if self.mode == PetMode::Sleep {
            // Stay peacefully sleeping until woken by user interaction or harness mood.
            return self.snapshot();
        }

        if self.behavior == ForcedBehavior::Auto && (self.state_elapsed >= self.state_duration || (self.aside.is_some() && self.mode == PetMode::Idle)) {
            self.pick_next_mode();
        }

        self.snapshot()
    }

    fn cue(&self) -> Option<Cue> {
        if self.dragging {
            return self.moves.get_key_value(self.carry.clip).map(|(clip, _)| Cue { clip, t: self.carry.t, mirror: false, whole: true });
        }
        if let Some(cue) = self.sport_cue().or_else(|| self.stunt.as_ref().and_then(Stunt::cue)) {
            return Some(cue);
        }
        if let Some(air) = self.air {
            let (clip, t) = match air.landing {
                Some(t) if self.below().1.is_some() => ("perch_land", t),
                Some(t) => (air.land, t),
                None => (air.clip, air.t),
            };
            return self.moves.get_key_value(clip).map(|(clip, _)| Cue { clip, t, mirror: air.mirror, whole: true });
        }
        if self.in_bed() {
            // Made for the right corner.
            return self.moves.get_key_value("sleep_bed").map(|(clip, _)| Cue { clip, t: self.state_elapsed, mirror: !self.bed, whole: false });
        }
        self.walk.as_ref().map(Walk::cue)
    }

    pub fn snapshot(&self) -> PetSnapshot {
        let should_render = !self.paused;
        let sleeping_local = self.mode == PetMode::Sleep;
        PetSnapshot {
            mode: self.mode,
            surface: self.surface,
            x: self.x.round() as i32,
            y: self.y.round() as i32,
            facing: self.facing,
            pose: self.pose,
            expression: self.expression,
            cue: self.cue(),
            walking: !self.paused && self.mode == PetMode::Walk,
            dragging: self.dragging,
            paused: self.paused,
            eyes_closed: sleeping_local,
            sleeping_local,
            swing: self.swing,
            slope: self.slope,
            hand: (self.drag_offset.0 - self.avatar_w() * 0.5, scaled_avatar_size(self.scale).1 as f32 - self.drag_offset.1),
            should_render,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const WORK_100: Rect = Rect {
        x: 0,
        y: 0,
        width: 1920,
        height: 1040,
    };

    /// With the clips of the repository.
    fn pet(work: Rect, scale: f64, seed: u64) -> PetStateMachine {
        static MOVES: std::sync::OnceLock<Moves> = std::sync::OnceLock::new();
        let index = || std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/../models/anim/pet/index.json")).unwrap();
        PetStateMachine::new(work, scale, seed, MOVES.get_or_init(|| serde_json::from_slice(&index()).unwrap()))
    }

    fn make_window(id: u64, rect: Rect) -> WindowCandidate {
        WindowCandidate {
            id,
            rect,
            exists: true,
            visible: true,
            minimized: false,
            cloaked: false,
            occluded: false, sides: [true; 2],
        }
    }

    #[test]
    fn floor_window_y_places_shoe_soles_flush_on_taskbar_top_across_dpis_and_monitors() {
        for (work, scale) in [
            (WORK_100, 1.0),
            (Rect { x: 0, y: 0, width: 3440, height: 1392 }, 1.0),
            (Rect { x: 0, y: 0, width: 2560, height: 1380 }, 1.25),
            (Rect { x: 0, y: 0, width: 3840, height: 2088 }, 1.5),
            (Rect { x: 0, y: 0, width: 3840, height: 2064 }, 2.0),
            (Rect { x: 3440, y: -240, width: 1920, height: 1032 }, 1.0),
        ] {
            let win_y = floor_window_y(work, scale);
            let (_, avatar_h) = scaled_avatar_size(scale);
            let foot_margin = scaled_px(FOOT_BOTTOM_MARGIN_DIP, scale);
            let sole_y = win_y + avatar_h - foot_margin;
            assert_eq!(
                sole_y,
                work_area_floor_y(work),
                "sole_y must equal exact taskbar top (work_area.bottom()) for {work:?} @ {scale}x"
            );
            assert!(
                foot_margin > 0,
                "foot_margin must offset transparent sole padding so feet do not float"
            );
        }
    }

    #[test]
    fn sit_window_y_places_seated_hips_flush_on_window_top_edge() {
        let win = Rect { x: 400, y: 500, width: 900, height: 500 };
        for scale in [1.0, 1.25, 1.5, 2.0] {
            let y = sit_window_y(win, scale);
            let (_, avatar_h) = scaled_avatar_size(scale);
            let seat_margin = scaled_px(SEAT_BOTTOM_MARGIN_DIP, scale);
            assert_eq!(y + avatar_h - seat_margin, win.y);
        }
    }

    #[test]
    fn sit_target_validity_accepts_real_visible_window_and_rejects_invalid_states() {
        let valid_rect = Rect { x: 300, y: 420, width: 800, height: 500 };
        let good = make_window(10, valid_rect);
        assert!(is_valid_sit_target(Some(good), WORK_100, 1.0));
        assert!(!is_valid_sit_target(None, WORK_100, 1.0));

        // Closed / non-existent
        assert!(!is_valid_sit_target(Some(WindowCandidate { exists: false, ..good }), WORK_100, 1.0));
        // Invisible
        assert!(!is_valid_sit_target(Some(WindowCandidate { visible: false, ..good }), WORK_100, 1.0));
        // Minimized
        assert!(!is_valid_sit_target(Some(WindowCandidate { minimized: true, ..good }), WORK_100, 1.0));
        // Cloaked (hidden UWP / other virtual desktop)
        assert!(!is_valid_sit_target(Some(WindowCandidate { cloaked: true, ..good }), WORK_100, 1.0));
        // Occluded by another window in Z-order
        assert!(!is_valid_sit_target(Some(WindowCandidate { occluded: true, ..good }), WORK_100, 1.0));
        // Maximized / no headroom above top edge
        let maximized = make_window(11, Rect { x: 0, y: 0, width: 1920, height: 1040 });
        assert!(!is_valid_sit_target(Some(maximized), WORK_100, 1.0));
        // Too narrow for avatar
        let narrow = make_window(12, Rect { x: 400, y: 420, width: 180, height: 400 });
        assert!(!is_valid_sit_target(Some(narrow), WORK_100, 1.0));
        // Too close to taskbar floor
        let too_low = make_window(13, Rect { x: 400, y: 1000, width: 800, height: 200 });
        assert!(!is_valid_sit_target(Some(too_low), WORK_100, 1.0));
        // Off-screen horizontally (e.g., on another monitor)
        let off_screen = make_window(14, Rect { x: 2500, y: 420, width: 800, height: 500 });
        assert!(!is_valid_sit_target(Some(off_screen), WORK_100, 1.0));
    }

    #[test]
    fn taskbar_never_enters_midair_sit_mode() {
        let mut sm = pet(WORK_100, 1.0, 0x2026_1123);
        for _ in 0..4000 {
            let snap = sm.step(0.1);
            assert!(
                !(snap.surface == Surface::Taskbar && snap.mode == PetMode::Sit),
                "pet must never sit in mid-air on the taskbar"
            );
        }
    }

    #[test]
    fn closing_or_minimizing_window_aborts_both_mid_climb_and_seated_immediately() {
        let win_rect = Rect { x: 300, y: 420, width: 800, height: 500 };
        let live = make_window(77, win_rect);

        // Case 1: window minimizes mid-climb
        let mut sm = pet(WORK_100, 1.0, 12345);
        sm.set_prefer_sit_first(true);
        sm.sync_window_targets(None, Some(live));
        let mut climbed = false;
        for _ in 0..400 {
            let s = sm.step(0.05);
            if s.surface == Surface::Window && s.mode == PetMode::Climb {
                climbed = true;
                break;
            }
        }
        assert!(climbed, "pet should start climbing toward valid window");
        assert_eq!(sm.tracked_window_id(), Some(77));

        let minimized = WindowCandidate { minimized: true, ..live };
        sm.sync_window_targets(Some(minimized), None);
        let after = sm.step(0.016);
        assert_eq!(after.surface, Surface::Taskbar, "minimizing mid-climb aborts immediately");
        assert_eq!(sm.tracked_window_id(), None);

        // Case 2: reaches sit, then window closes -> returns to taskbar on next frame
        let mut sm2 = pet(WORK_100, 1.0, 12345);
        sm2.set_prefer_sit_first(true);
        sm2.sync_window_targets(None, Some(live));
        for _ in 0..600 {
            sm2.sync_window_targets(Some(live), Some(live));
            let s = sm2.step(0.05);
            if s.surface == Surface::Window && s.mode == PetMode::Sit {
                break;
            }
        }
        assert_eq!(sm2.snapshot().mode, PetMode::Sit);
        assert_eq!(sm2.snapshot().y, sit_window_y(win_rect, 1.0));

        // Window moves: pet tracks exact new rect on the same frame
        let moved_rect = Rect { x: 420, y: 360, width: 800, height: 500 };
        let moved = make_window(77, moved_rect);
        let prev_x = sm2.snapshot().x;
        sm2.sync_window_targets(Some(moved), Some(moved));
        assert_eq!(sm2.snapshot().y, sit_window_y(moved_rect, 1.0));
        assert_eq!(sm2.snapshot().x, prev_x + 120);

        // Window closes: pet immediately leaves Surface::Window
        let closed = WindowCandidate { exists: false, visible: false, ..moved };
        sm2.sync_window_targets(Some(closed), None);
        assert_eq!(sm2.snapshot().surface, Surface::Taskbar);
        assert_eq!(sm2.tracked_window_id(), None);
        for _ in 0..200 {
            sm2.step(0.05);
        }
        assert_eq!(sm2.snapshot().y, floor_window_y(WORK_100, 1.0));
    }

    #[test]
    fn idle_stays_alive_for_60fps_breathing_and_pause_stops_rendering() {
        let mut sm = pet(WORK_100, 1.0, 42);
        sm.set_forced_behavior(ForcedBehavior::ForceIdle);
        let snap = sm.step(1.0);
        assert!(snap.should_render, "unpaused idle renders smooth 60fps breathing/gaze");
        assert_eq!(snap.pose, "idle");
        assert_eq!(snap.y, floor_window_y(WORK_100, 1.0));

        sm.set_paused(true);
        assert!(!sm.snapshot().should_render, "paused pet stops rendering");
    }

    #[test]
    fn walk_covers_the_ground_of_its_clip_stays_on_the_floor_and_turns_at_the_edges() {
        let mut sm = pet(WORK_100, 1.0, 7);
        sm.set_forced_behavior(ForcedBehavior::ForceWalk);
        let (mut turned, mut before) = (false, sm.anchor().0);
        for _ in 0..60 * 60 {
            let snap = sm.step(1.0 / 60.0);
            let now = sm.anchor().0;
            assert!((now - before).abs() < 3.0, "no jump: {before} -> {now}");
            assert_eq!(snap.y, floor_window_y(WORK_100, 1.0));
            assert!(snap.x >= WORK_100.x && snap.x + 220 <= WORK_100.right());
            turned |= snap.facing == 1;
            before = now;
        }
        assert!(turned && sm.snapshot().mode == PetMode::Walk);

        let (cycle, seconds) = (&sm.moves["walk_stroll"], sm.moves["walk_stroll"].seconds);
        let (from, facing) = (sm.anchor().0, sm.snapshot().facing);
        if sm.snapshot().cue.is_some_and(|c| c.clip == "walk_stroll" && c.t % seconds < seconds * 0.5) {
            sm.step(seconds * 0.25);
            let walked = (sm.anchor().0 - from) * f32::from(facing) / sm.hips;
            assert!((walked - cycle.reach() * 0.25).abs() < 1e-3);
        }
    }

    #[test]
    fn double_click_triggers_cheer_arms_up_pose() {
        let mut sm = pet(WORK_100, 1.0, 1);
        sm.on_double_click();
        let snap = sm.snapshot();
        assert_eq!(snap.pose, "cheer");
        assert_eq!(snap.expression, "happy");
    }

    #[test]
    fn drag_and_drop_returns_to_taskbar_or_snaps_only_to_valid_window() {
        let mut sm = pet(WORK_100, 1.0, 1);
        let init = sm.snapshot();
        sm.start_drag(init.x as f32 + 50.0, init.y as f32 + 50.0);
        sm.move_drag(400.0, 200.0);
        assert!(sm.snapshot().dragging);
        // Dropping on a minimized window refuses to sit and returns to taskbar
        let minimized = WindowCandidate {
            minimized: true,
            ..make_window(99, Rect { x: 200, y: 380, width: 800, height: 500 })
        };
        sm.end_drag(Some(minimized));
        assert_eq!(sm.snapshot().surface, Surface::Taskbar);
        assert_eq!(sm.snapshot().mode, PetMode::Fall);
        for _ in 0..80 {
            sm.step(0.05);
        }
        assert_eq!(sm.snapshot().y, floor_window_y(WORK_100, 1.0));
    }

    #[test]
    fn single_click_reacts_on_taskbar_and_preserves_seated_window() {
        // On taskbar: clicking head triggers playful reaction and stops walk
        let mut sm = pet(WORK_100, 1.0, 5);
        sm.on_click(crate::hit_mask::ClickZone::Head);
        let snap = sm.snapshot();
        assert_eq!(snap.mode, PetMode::React);
        assert_eq!(snap.pose, "react");
        assert_eq!(snap.expression, "happy");

        // On window: clicking stays seated on the window (never knocks pet off)
        let win = make_window(55, Rect { x: 300, y: 420, width: 800, height: 500 });
        let mut sm2 = pet(WORK_100, 1.0, 5);
        let init2 = sm2.snapshot();
        sm2.start_drag(init2.x as f32 + 50.0, init2.y as f32 + 50.0);
        sm2.move_drag(500.0 + 50.0, sit_window_y(win.rect, 1.0) as f32 + 50.0);
        sm2.end_drag(Some(win));
        assert_eq!(sm2.snapshot().surface, Surface::Window);
        sm2.on_click(crate::hit_mask::ClickZone::Body);
        assert_eq!(sm2.snapshot().surface, Surface::Window, "click must not knock pet off window");
        assert_eq!(sm2.tracked_window_id(), Some(55));
        assert_eq!(sm2.snapshot().expression, "happy");
    }

    #[test]
    fn drag_carries_with_sway_falls_with_gravity_and_lands_with_crouch_or_catches_window() {
        let mut sm = pet(WORK_100, 1.0, 11);
        let init = sm.snapshot();
        sm.start_drag(init.x as f32 + 80.0, init.y as f32 + 80.0);
        assert_eq!(sm.snapshot().mode, PetMode::Carried);
        assert_eq!(sm.snapshot().pose, "carry");

        sm.move_drag(600.0, 160.0);
        for i in 0..8 {
            sm.move_drag(660.0 + 20.0 * i as f32, 160.0);
            sm.step(1.0 / 60.0);
        }
        assert!(sm.snapshot().swing < -0.1, "her feet stay behind his hand: {}", sm.snapshot().swing);
        for _ in 0..400 {
            sm.step(1.0 / 60.0);
        }
        assert!(sm.snapshot().swing.abs() < 0.02, "held still, she hangs still");

        // Drop high in the air with no windows -> Fall with gravity -> Land crouch -> Idle
        sm.end_drag_with_candidates(&[]);
        assert_eq!(sm.snapshot().mode, PetMode::Fall);
        assert_eq!(sm.snapshot().pose, "fall");
        let y0 = sm.snapshot().y;
        sm.step(0.05);
        let y1 = sm.snapshot().y;
        sm.step(0.05);
        let y2 = sm.snapshot().y;
        assert!(y1 > y0 && (y2 - y1) > (y1 - y0), "fall must accelerate under gravity");

        let mut saw_land = false;
        for _ in 0..80 {
            let s = sm.step(0.03);
            if s.mode == PetMode::Land {
                saw_land = true;
                assert_eq!(s.pose, "land");
                assert_eq!(s.y, floor_window_y(WORK_100, 1.0));
                break;
            }
        }
        assert!(saw_land, "falling to taskbar must transition through Land crouch");
        for _ in 0..200 {
            sm.step(0.03);
            if sm.snapshot().mode != PetMode::Land {
                break;
            }
        }
        assert_eq!(sm.snapshot().mode, PetMode::Idle);

        // Drop above a valid visible window -> catches the window while falling and sits on it
        let lower_win = make_window(88, Rect { x: 400, y: 560, width: 700, height: 400 });
        let mut sm_catch = pet(WORK_100, 1.0, 11);
        let i2 = sm_catch.snapshot();
        sm_catch.start_drag(i2.x as f32 + 60.0, i2.y as f32 + 60.0);
        sm_catch.move_drag(650.0, 220.0);
        sm_catch.sync_window_candidates(&[lower_win]);
        sm_catch.end_drag_with_candidates(&[lower_win]);
        assert_eq!(sm_catch.snapshot().mode, PetMode::Fall);
        let mut caught = false;
        for _ in 0..160 {
            let s = sm_catch.step(0.02);
            if s.surface == Surface::Window && s.mode == PetMode::Sit {
                caught = true;
                assert_eq!(s.y, sit_window_y(lower_win.rect, 1.0));
                break;
            }
        }
        assert!(caught, "falling above a real visible window should land and sit on it");
    }

    #[test]
    fn dpi_and_monitor_change_updates_taskbar_floor_and_seated_window_height() {
        let mut sm = pet(WORK_100, 1.0, 19);
        let win = make_window(42, Rect { x: 300, y: 500, width: 900, height: 500 });
        let init = sm.snapshot();
        sm.start_drag(init.x as f32 + 40.0, init.y as f32 + 40.0);
        sm.move_drag(500.0 + 40.0, sit_window_y(win.rect, 1.0) as f32 + 40.0);
        sm.end_drag(Some(win));
        assert_eq!(sm.snapshot().y, sit_window_y(win.rect, 1.0));

        // DPI increases to 1.5x on same monitor -> seated window Y recalculates immediately
        let work_150 = Rect { x: 0, y: 0, width: 2880, height: 1560 };
        sm.set_environment(work_150, 1.5);
        assert_eq!(sm.snapshot().surface, Surface::Window);
        assert_eq!(sm.snapshot().y, sit_window_y(win.rect, 1.5));

        // Monitor switches completely away from seated window -> pet falls to new monitor taskbar
        let mon2 = Rect { x: 2880, y: 0, width: 1920, height: 1032 };
        sm.set_environment(mon2, 1.0);
        assert_eq!(sm.snapshot().surface, Surface::Taskbar);
        for _ in 0..200 {
            sm.step(0.03);
        }
        assert_eq!(sm.snapshot().y, floor_window_y(mon2, 1.0));
        assert!(sm.snapshot().x >= mon2.x && sm.snapshot().x <= mon2.right());
    }

    #[test]
    fn long_idle_stretches_then_sleeps_and_wakes_on_interaction() {
        let mut sm = pet(WORK_100, 1.0, 23);
        let mut saw_stretch = false;
        let mut saw_sleep = false;
        for _ in 0..1500 {
            let s = sm.step(0.1);
            if s.mode == PetMode::Stretch {
                saw_stretch = true;
                assert_eq!(s.pose, "stretch");
            }
            if s.mode == PetMode::Sleep {
                saw_sleep = true;
                assert!(sm.on_bed(), "she walks to her bed before sleeping");
                assert_eq!(s.pose, "sleep_bed");
                assert!(s.eyes_closed);
                assert!(s.sleeping_local);
                break;
            }
        }
        assert!(saw_stretch, "pet should stretch during prolonged idle");
        assert!(saw_sleep, "pet should fall asleep after long idle");

        // Clicking wakes pet cleanly
        sm.on_click(crate::hit_mask::ClickZone::Head);
        let awake = sm.snapshot();
        assert_ne!(awake.mode, PetMode::Sleep);
        assert!(!awake.eyes_closed);
        assert!(!awake.sleeping_local);

        // Petting also wakes a sleeping pet
        for _ in 0..1500 {
            if sm.step(0.1).mode == PetMode::Sleep {
                break;
            }
        }
        assert_eq!(sm.snapshot().mode, PetMode::Sleep);
        sm.on_petting();
        assert_ne!(sm.snapshot().mode, PetMode::Sleep);
        assert!(!sm.snapshot().eyes_closed);
    }
}
