#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

//! Native Rust desktop pet v2 built with the Rune GPU UI framework and a VRM 1.0 `Compositor`.
//!
//! Live desktop run:
//!   `pi-avatar.exe`
//!   `pi-avatar.exe --state-file path/to/harness-state.json`
//!   `pi-avatar.exe --measure-secs 25` (or `--force-idle` / `--force-walk`)
//! Headless PNG snapshots (via Rune's built-in tooling):
//!   `pi-avatar.exe --snap docs/rune-shot-idle.png --scene idle --scale 2`

mod animation;
mod audio;
mod card;
mod companion;
mod config;
mod conversation;
mod delight;
mod harness;
mod hit_mask;
mod keys;
mod pacing;
mod pet_state;
mod poses;
mod protocol;
mod renderer;
mod springs;
mod stream;
mod vrm;
mod win32;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use rune::tok::type_;
use rune::{
    App, AppSpec, Color, Cx, El, Phase, Tray, TrayEvent, TrayIcon, TrayItem, TraySpec, Tx, Waker,
    DisplayTarget, NativeDisplayId, OverlayHandle, OverlayPlacement, TextStyle, WindowHandle,
    WindowOptions, col, el, icon, row, text,
};

use crate::card::{CARD_HEIGHT, CARD_OPEN, CARD_WIDTH, CardData, CardState};
use crate::config::Stage;
use crate::stream::Stream;
use crate::conversation::{Conversation, SubtitleView};
use crate::delight::DelightController;
use crate::harness::{HarnessMood, HarnessWatcher, MoodPresentation, board_mood, mood_preset};
use crate::hit_mask::{AvatarHitMask, ClickThroughController, ClickZone};
use crate::pacing::{FramePacer, PaceDecision, TARGET_FPS};
use crate::pet_state::{
    DRAG_THRESHOLD_DIP, ForcedBehavior, PET_WINDOW_HEIGHT, PET_WINDOW_WIDTH, PetMode,
    PetStateMachine, Rect, WindowCandidate, floor_window_y, scaled_avatar_size, scaled_px,
};
pub use crate::poses::EvaluatedPose;
use crate::poses::{BlenderInput, PoseBlender, PoseLibrary, load_pose_library};
use crate::protocol::{Board, Hands, Incoming, PokeKind};
use crate::renderer::{RenderMetrics, VrmCompositor};
use crate::vrm::VrmModel;

const MEASURE_WARMUP_SEC: f64 = 1.0;
/// How long she holds the pose of a new board mood before she goes back to living.
const BOARD_POSE_SEC: f32 = 15.0;
/// A click waits this long for its second half before it opens the card.
const DOUBLE_CLICK: Duration = Duration::from_millis(250);
const NOTE_SEC: f32 = 8.0;
/// Standing still in the big mode; she goes back to 60 when she talks or moves.
const BIG_IDLE_FPS: f64 = 30.0;
/// Her head in the small window, where the gaze and the sparkles were tuned, in points.
const SMALL_HEAD: (f32, f32) = (110.0, 82.0);

#[derive(Clone, Debug)]
struct CliConfig {
    forced_behavior: ForcedBehavior,
    sit_first: bool,
    state_file: Option<PathBuf>,
    measure_secs: Option<u64>,
    stay_open_ms: Option<u64>,
    stats_file: Option<PathBuf>,
    /// Companion address to connect to (`None` with `--no-companion`).
    companion_addr: Option<String>,
    /// Timestamped JSON lines to play instead of connecting (`--companion-replay`).
    companion_replay: Option<PathBuf>,
    rune_args: Vec<String>,
}

static CLI: OnceLock<CliConfig> = OnceLock::new();
static WINDOW_SLOT: OnceLock<Arc<Mutex<Option<WindowHandle>>>> = OnceLock::new();
static CARD: OnceLock<OverlayHandle<CardState>> = OnceLock::new();
static TRAY_QUEUE: OnceLock<Arc<Mutex<Vec<TrayEvent>>>> = OnceLock::new();
/// True while the conversation is animating (the pacer already runs every frame).
/// Companion messages only need to wake the loop when this is false: Rune re-renders on every
/// wake, so waking per `mouth` message would add frames on top of the paced ones.
static CONV_ACTIVE: AtomicBool = AtomicBool::new(false);
static RENDER_METRICS: OnceLock<Arc<Mutex<RenderMetrics>>> = OnceLock::new();
static HIT_MASK_SLOT: OnceLock<Arc<Mutex<AvatarHitMask>>> = OnceLock::new();

pub struct PetAppState {
    blender: PoseBlender,
    pet: PetStateMachine,
    pacer: FramePacer,
    harness: HarnessWatcher,
    preview_mood: Option<MoodPresentation>,
    delight: DelightController,
    click_through: ClickThroughController,

    scale: f64,
    my_pid: u32,
    last_window_pos: Option<(i32, i32)>,
    last_harness_poll_t: f64,
    last_env_poll_t: f64,
    sense_desktop: bool,
    next_sense_t: f64,
    ambient_drowsiness: f32,
    cached_candidates: Vec<WindowCandidate>,

    forced_preview: bool,
    preview_motion: bool,
    press_origin_px: Option<(f32, f32)>,
    press_window_pt: Option<(f32, f32)>,
    drag_active: bool,
    tray: Option<Tray>,
    tray_state: TrayState,
    board_mood: Option<MoodPresentation>,
    board_pose_sec: f32,
    stream: Stream,
    /// The big frame on the screen, in pixels, while it shows.
    frame: Option<Rect>,
    /// Her head in the window, in points.
    head: (f32, f32),
    /// A link the companion asked to open, already checked.
    open_url: Option<String>,
    /// Seconds left of the note that more things wait for him (big mode).
    note_sec: f32,
    card: CardData,
    card_sent: CardData,
    card_shown: bool,
    card_at: Option<(isize, i32, i32)>,
    card_click: Option<Instant>,
    card_toggled: Option<Instant>,
    /// Talking/listening/thinking layer fed by the companion process.
    conv: Conversation,
}

impl PetAppState {
    fn new(
        library: PoseLibrary,
        work_area: Rect,
        scale: f64,
        forced: ForcedBehavior,
        sit_first: bool,
        state_file: Option<PathBuf>,
    ) -> Self {
        let mut pet = PetStateMachine::new(work_area, scale, 0x2026_1123);
        pet.set_forced_behavior(forced);
        pet.set_prefer_sit_first(sit_first);
        let snap = pet.snapshot();
        let conv = Conversation::new(&library.poses, library.emotions);
        let blender = PoseBlender::new(library.poses, snap.pose, snap.expression, snap.facing);

        let mut harness = HarnessWatcher::new(state_file);
        let _ = harness.poll();

        Self {
            blender,
            pet,
            pacer: FramePacer::new(TARGET_FPS),
            harness,
            preview_mood: None,
            delight: DelightController::new(),
            click_through: ClickThroughController::new(),
            scale,
            my_pid: std::process::id(),
            last_window_pos: None,
            last_harness_poll_t: -10.0,
            last_env_poll_t: -10.0,
            sense_desktop: forced == ForcedBehavior::Auto,
            next_sense_t: 0.0,
            ambient_drowsiness: 0.0,
            cached_candidates: Vec::new(),
            forced_preview: false,
            preview_motion: false,
            press_origin_px: None,
            press_window_pt: None,
            drag_active: false,
            tray: None,
            tray_state: TrayState::default(),
            board_mood: None,
            board_pose_sec: 0.0,
            stream: Stream::new(if rune::is_headless() { Stage::default() } else { Stage::load() }),
            frame: None,
            head: SMALL_HEAD,
            open_url: None,
            note_sec: 0.0,
            card: CardData::default(),
            card_sent: CardData::default(),
            card_shown: false,
            card_at: None,
            card_click: None,
            card_toggled: None,
            conv,
        }
    }

    pub fn active_mood(&self) -> Option<&MoodPresentation> {
        self.preview_mood.as_ref().or(self.board_mood.as_ref()).or_else(|| self.harness.current())
    }

    pub fn bubble_text(&self) -> Option<(&str, [u8; 3])> {
        if self.conv.is_active() || self.card_shown || self.is_big() {
            // The conversation owns the bubble (subtitles), and the open card says it all.
            return None;
        }
        if let Some(m) = self.active_mood() {
            return Some((m.bubble_text.as_str(), m.accent_rgb));
        }
        if self.pet.snapshot().sleeping_local {
            return Some(("Zzz...", [139, 92, 246]));
        }
        None
    }

    /// Subtitle of the current utterance, if the companion is talking.
    pub fn subtitle(&self) -> Option<SubtitleView> {
        if self.card_shown && !self.is_big() { None } else { self.conv.subtitle_view() }
    }

    /// Whether any speech bubble (subtitle or harness) is on screen.
    pub fn has_bubble(&self) -> bool {
        !self.is_big() && (self.subtitle().is_some() || self.bubble_text().is_some())
    }

    /// What she is doing on his PC, while she does it.
    fn hands(&self) -> Option<&Hands> {
        self.card.board.as_ref()?.hands.as_ref()
    }

    pub fn is_big(&self) -> bool {
        self.stream.stage.big
    }

    pub fn take_drift(&mut self) -> glam::Vec3 {
        std::mem::take(&mut self.stream.drift)
    }

    /// The window, in points.
    fn window_size(&self) -> (f32, f32) {
        match self.frame {
            Some(f) => ((f64::from(f.width) / self.scale) as f32, (f64::from(f.height) / self.scale) as f32),
            None => (PET_WINDOW_WIDTH, PET_WINDOW_HEIGHT),
        }
    }

    /// How much larger she is than in the small window.
    fn magnification(&self) -> f32 {
        if self.is_big() { self.window_size().1 / PET_WINDOW_HEIGHT * stream::ZOOM } else { 1.0 }
    }

    /// A point of the window as the small window would have it, relative to her head.
    fn as_small(&self, x: f32, y: f32) -> (f32, f32) {
        if !self.is_big() {
            return (x, y);
        }
        let k = self.magnification();
        ((x - self.head.0) / k + SMALL_HEAD.0, (y - self.head.1) / k + SMALL_HEAD.1)
    }

    fn set_big(&mut self) {
        self.stream.toggle();
        self.pet.stand();
        self.last_window_pos = None;
        self.card_at = None;
        self.pacer.reset();
    }

    /// Keeps the window at the size and place of the current mode.
    fn place_big(&mut self) {
        let Some(win) = WINDOW_SLOT.get().and_then(|s| s.lock().ok()).and_then(|g| g.clone()) else { return };
        if !self.is_big() {
            if self.frame.take().is_some() {
                let (width, height) = scaled_avatar_size(self.scale);
                let snap = self.pet.snapshot();
                win32::place_window(&win, Rect { x: snap.x, y: snap.y, width, height });
                self.conv.set_subtitle_room(conversation::SUBTITLE_WIDTH_PT, conversation::SUBTITLE_MAX_LINES);
            }
            return;
        }
        let monitor = match self.stream.stage.at {
            Some((x, y)) => win32::point_monitor(x, y - 1),
            None => win32::window_monitor(&win),
        };
        let Some((_, screen, work, scale)) = monitor else { return };
        self.scale = scale;
        let wheel = win32::take_ctrl_wheel();
        if wheel != 0.0 {
            let now = self.stream.frame(screen, work);
            self.stream.resize(wheel, now);
        }
        let frame = self.stream.frame(screen, work);
        if self.frame != Some(frame) {
            if self.frame.is_none() {
                self.conv.set_subtitle_room(BIG_SUBTITLE_ROOM, 2);
            }
            self.frame = Some(frame);
            win32::place_window(&win, frame);
        }
    }

    /// Bottom edge of the bubble as a fraction of the window height, for the click-through mask.
    pub fn bubble_bottom_frac(&self) -> f32 {
        match self.subtitle() {
            Some(v) => subtitle_bubble_height(v.lines.len()) / PET_WINDOW_HEIGHT,
            None => 0.15,
        }
    }

    pub fn should_render(&self) -> bool {
        if self.forced_preview {
            return false;
        }
        self.pet.snapshot().should_render
    }

    fn apply_scene_preview(
        &mut self,
        pose_name: &'static str,
        expr_name: &'static str,
        walking: bool,
        facing: i8,
        walk_phase: f32,
        mood: Option<MoodPresentation>,
    ) {
        self.forced_preview = true;
        let eyes_closed = mood.as_ref().is_some_and(|m| m.eyes_closed);
        self.preview_mood = mood;
        self.pet.set_forced_behavior(if walking {
            ForcedBehavior::ForceWalk
        } else if pose_name == "cheer" {
            ForcedBehavior::ForceArmsUp
        } else {
            ForcedBehavior::ForceIdle
        });
        self.blender.apply_preview(
            pose_name,
            expr_name,
            walking,
            facing,
            walk_phase,
            eyes_closed,
        );
    }

    fn refresh_live_desktop_environment(&mut self, now_sec: f64) {
        if rune::is_headless() || self.is_big() {
            return;
        }
        // Periodically refresh per-monitor work area / DPI and sit candidates (4 Hz).
        if !self.drag_active && now_sec - self.last_env_poll_t >= 0.25 {
            self.last_env_poll_t = now_sec;
            let win_opt = WINDOW_SLOT
                .get()
                .and_then(|s| s.lock().ok())
                .and_then(|g| g.clone());
            let (wa, scale) = win32::window_work_area_and_scale(win_opt.as_ref());
            let env_changed = wa != self.pet.work_area() || (scale - self.pet.scale()).abs() > 1e-4;
            self.scale = scale;
            self.pet.set_environment(wa, scale);
            if env_changed {
                // Force immediate window reposition on DPI or monitor change.
                self.last_window_pos = None;
            }
            if self.pet.tracked_window_id().is_none() {
                self.cached_candidates = win32::find_sit_candidates(self.my_pid, wa, scale);
                self.pet.sync_window_candidates(&self.cached_candidates);
            }
        }

        // Verify the active sit/climb target window on EVERY frame (exists, visible, not minimized,
        // not cloaked, not occluded, current rect) so closed/minimized windows never hold the pet.
        let tracked = self.pet.tracked_window_id().and_then(|id| {
            win32::query_window_candidate(id, self.my_pid, Some(self.pet.sit_anchor_center_x()))
        });
        self.pet
            .sync_window_targets(tracked, self.cached_candidates.first().copied());
    }

    fn step_animation(&mut self, dt_sec: f32, now_sec: f64) -> bool {
        if self.forced_preview {
            return false;
        }

        self.refresh_live_desktop_environment(now_sec);
        if self.sense_desktop && !rune::is_headless() && now_sec >= self.next_sense_t {
            self.next_sense_t = now_sec + 1.0;
            self.ambient_drowsiness = win32::local_idle_and_hour()
                .map_or(0.0, |(idle, hour)| idle_drowsiness(idle, hour));
        }

        // Poll local JSON harness state file every 500 ms (skips disk read when unchanged).
        if now_sec - self.last_harness_poll_t >= 0.5 {
            self.last_harness_poll_t = now_sec;
            let _ = self.harness.poll();
        }

        if let Some(mouth) = audio::mouth() {
            self.conv.handle(Incoming::Mouth(mouth));
        }
        self.conv.step(dt_sec);
        let talking = self.conv.is_active();
        CONV_ACTIVE.store(talking, Ordering::Relaxed);
        self.blender.set_conversation(self.conv.frame());

        // A live conversation has priority over harness moods.
        let mood_override = if talking {
            None
        } else {
            self.board_pose_sec -= dt_sec;
            self.active_mood()
                .filter(|_| self.board_mood.is_none() || self.board_pose_sec > 0.0)
                .map(|m| (m.mood, m.pose, m.expression, m.eyes_closed))
        };
        let big = self.is_big();
        let mood_override = mood_override.map(|(mood, pose, expr, closed)| {
            // The pointing arm would leave the big frame.
            (mood, if big && pose == "point" { "idle" } else { pose }, expr, closed)
        });
        self.pet.set_hold(mood_override.is_some() || talking || self.card_shown || big);
        let mut snap = self.pet.step(dt_sec);

        self.note_sec = (self.note_sec - dt_sec).max(0.0);
        self.place_big();
        if big {
            self.stream.step(dt_sec, win32::cursor_position_px(), self.conv.speaking(), self.conv.loudness());
            let lively = talking || self.drag_active || snap.mode != PetMode::Idle || mood_override.is_some()
                || self.delight.petting_intensity > 0.01 || !self.delight.sparkles.is_empty();
            self.pacer.set_fps(if lively { TARGET_FPS } else { BIG_IDLE_FPS });
        } else {
            self.sync_window_position(snap.x, snap.y);
            self.pacer.set_fps(TARGET_FPS);
        }
        self.blender.set_stream(big.then(|| self.stream.offsets()));
        if self.card_shown {
            self.place_card();
        }
        let pat_triggered = self.update_cursor_interactions(dt_sec, snap);
        if pat_triggered {
            self.pet.on_petting();
            snap = self.pet.snapshot();
            companion::send_poke(PokeKind::Pat);
        }

        let target_pose = mood_override.map_or(snap.pose, |(_, pose, _, _)| pose);
        let target_expr = if self.delight.happy_boost_sec > 0.0 || self.delight.petting_intensity > 0.35 {
            "happy"
        } else {
            mood_override.map_or(snap.expression, |(_, _, expr, _)| expr)
        };
        let eyes_closed = mood_override.map_or(snap.eyes_closed, |(_, _, _, closed)| closed);
        let gaze_active = !snap.walking
            && !eyes_closed
            && !self.drag_active
            && snap.mode != PetMode::Fall;

        self.blender.step(BlenderInput {
            dt_sec,
            target_pose,
            target_expression: target_expr,
            walking: snap.walking && mood_override.is_none() && !talking,
            walk_dx_px: snap.dx_px,
            walk_speed_factor: snap.walk_speed_factor,
            scale: self.scale,
            facing: snap.facing,
            eyes_closed,
            carry_sway: snap.carry_sway,
            head_yaw: if gaze_active { self.delight.head_yaw } else { 0.0 },
            head_pitch: if gaze_active { self.delight.head_pitch } else { 0.0 },
            neck_yaw: if gaze_active { self.delight.neck_yaw } else { 0.0 },
            neck_pitch: if gaze_active { self.delight.neck_pitch } else { 0.0 },
            chest_yaw: if gaze_active { self.delight.chest_yaw } else { 0.0 },
            eyes: if gaze_active { self.delight.eyes } else { [0.0; 2] },
            cursor_attention: gaze_active && self.delight.cursor_proximity > 0.1,
            harness_mood: mood_override.map(|(mood, _, _, _)| mood),
            ambient_drowsiness: self.ambient_drowsiness,
            petting_intensity: if !self.drag_active && snap.mode != PetMode::Fall {
                self.delight.petting_intensity
            } else {
                0.0
            },
        });

        snap.should_render
    }

    fn update_cursor_interactions(
        &mut self,
        dt_sec: f32,
        snap: crate::pet_state::PetSnapshot,
    ) -> bool {
        if rune::is_headless() {
            return false;
        }
        let win_opt = WINDOW_SLOT
            .get()
            .and_then(|s| s.lock().ok())
            .and_then(|g| g.clone());
        let Some(win) = win_opt else { return false };

        let cursor_px = win32::cursor_position_px();
        let rect_px = win32::window_rect_px(&win);

        let mut cursor_norm = None;
        let mut cursor_rel_logical = None;
        if let (Some((cx, cy)), Some((wx, wy, ww, wh))) = (cursor_px, rect_px) {
            let ww_f = ww.max(1) as f32;
            let wh_f = wh.max(1) as f32;
            let nx = (cx - wx) as f32 / ww_f;
            let ny = (cy - wy) as f32 / wh_f;
            let (w, h) = self.window_size();
            cursor_rel_logical = Some((nx * w, ny * h));
            if (0.0..=1.0).contains(&nx) && (0.0..=1.0).contains(&ny) {
                cursor_norm = Some((nx, ny));
            }
        }

        let mask = HIT_MASK_SLOT
            .get()
            .and_then(|m| m.lock().ok())
            .map(|g| g.clone())
            .unwrap_or_default();

        // A failed platform update leaves the applied state unchanged and is retried next frame.
        let keep_capture = self.drag_active || self.press_origin_px.is_some();
        let _ = self
            .click_through
            .apply(cursor_norm, keep_capture, &mask, |desired| {
                win.set_click_through(desired)
            });

        let head_norm = mask
            .head_center()
            .unwrap_or(glam::Vec2::new(0.5, 0.30));
        let (w, h) = self.window_size();
        self.head = (head_norm.x * w, head_norm.y * h);
        let head_center_px = if self.is_big() { SMALL_HEAD } else { self.head };
        let cursor_rel_logical = cursor_rel_logical
            .filter(|_| !self.is_big() || self.stream.watches())
            .map(|(x, y)| self.as_small(x, y));
        let harness_sleeping = self
            .active_mood()
            .is_some_and(|m| m.mood == HarnessMood::Sleep);
        // Allow cursor gaze & slow-stroke petting (including waking local idle sleep).
        let allow_interact =
            !snap.walking && !harness_sleeping && !self.drag_active && snap.mode != PetMode::Fall;
        self.delight
            .update(dt_sec, cursor_rel_logical, head_center_px, allow_interact)
    }

    fn sync_window_position(&mut self, phys_x: i32, phys_y: i32) {
        if self.last_window_pos == Some((phys_x, phys_y)) {
            return;
        }
        self.last_window_pos = Some((phys_x, phys_y));
        if let Some(slot) = WINDOW_SLOT.get()
            && let Ok(guard) = slot.lock()
            && let Some(win) = guard.as_ref()
        {
            win.set_position((phys_x, phys_y));
        }
    }

    fn take_messages(&mut self) {
        for msg in companion::drain() {
            match &msg {
                Incoming::Say { text, .. } => {
                    self.card.said = text.clone();
                    self.card.heard = None;
                }
                Incoming::Heard(text) => self.card.heard = Some(text.clone()),
                Incoming::Board(board) => {
                    if waiting(board) > self.card.board.as_ref().map_or(0, waiting) {
                        self.note_sec = NOTE_SEC;
                    }
                    if !board.said.is_empty() && self.card.board.as_ref().is_none_or(|b| b.said != board.said) {
                        self.card.said = board.said.clone();
                    }
                    self.set_board_mood(board_mood(board));
                    self.card.board = Some(board.clone());
                }
                Incoming::Acted { id, ok, text } => {
                    if let Some(card) = CARD.get() {
                        let (id, ok, text) = (id.clone(), *ok, text.clone());
                        card.update(move |c, _| c.acted(&id, ok, text));
                    }
                }
                Incoming::Open(url) => {
                    // Only what the board itself offers, and only the web.
                    let known = self.card.board.as_ref().is_some_and(|b| b.panel == *url || b.links.iter().any(|l| l.url == *url));
                    if known && (url.starts_with("https://") || url.starts_with("http://")) {
                        self.open_url = Some(url.clone());
                    }
                }
                Incoming::Lost => {
                    self.set_board_mood(None);
                    self.card.board = None;
                }
                _ => {}
            }
            if !self.pet.is_paused() {
                self.conv.handle(msg);
            }
        }
    }

    fn set_board_mood(&mut self, mood: Option<MoodPresentation>) {
        if mood.as_ref().map(|m| m.mood) != self.board_mood.as_ref().map(|m| m.mood) {
            self.board_pose_sec = BOARD_POSE_SEC;
        }
        self.board_mood = mood;
    }

    fn toggle_card(&mut self) {
        CARD_OPEN.fetch_xor(true, Ordering::Relaxed);
        self.card_click = None;
        self.card_toggled = Some(Instant::now());
    }

    fn sync_card(&mut self) {
        let Some(handle) = CARD.get() else { return };
        if self.card_click.is_some_and(|t| t.elapsed() >= DOUBLE_CLICK) {
            self.toggle_card();
        }
        self.card.connected = companion::connected();
        self.card.mic = audio::mic();
        if card::BIG_ASKED.swap(false, Ordering::Relaxed) {
            self.set_big();
        }
        self.card.big = self.is_big();
        self.card.key_taken = keys::taken();
        keys::ARMED.store(self.conv.speaking() || audio::mouth().is_some() || self.hands().is_some(), Ordering::Relaxed);
        if self.card != self.card_sent {
            self.card_sent = self.card.clone();
            let data = self.card.clone();
            handle.update(move |c, _| c.show(data));
        }
        let open = CARD_OPEN.load(Ordering::Relaxed);
        if open == self.card_shown {
            return;
        }
        self.card_shown = open;
        if open {
            self.card_at = None;
            self.place_card();
            handle.show();
            // It opens on his click on her, so the keys go to the field he will type in.
            handle.request_keys();
            handle.update(|_, tx| tx.focus_when_shown(card::FIELD, false));
        } else {
            handle.hide();
        }
    }

    /// Beside her, on the side with room, always inside the work area.
    fn place_card(&mut self) {
        let win = WINDOW_SLOT.get().and_then(|s| s.lock().ok()).and_then(|g| g.clone());
        let Some((monitor, bounds, work, scale)) = win.as_ref().and_then(win32::window_monitor) else { return };
        let height = CARD_HEIGHT.min((f64::from(work.height) / scale) as f32);
        let (w, h) = (scaled_px(CARD_WIDTH, scale), scaled_px(height, scale));
        let snap = self.pet.snapshot();
        let (small_w, small_h) = scaled_avatar_size(scale);
        let her = self.frame.unwrap_or(Rect { x: snap.x, y: snap.y, width: small_w, height: small_h });
        // Over the empty margin of her window.
        let margin = her.width * if self.frame.is_some() { 14 } else { 26 } / 100;
        let left = her.x + margin - w;
        let x = if left >= work.x { left } else { her.right() - margin };
        let x = x.min(work.right() - w).max(work.x);
        let y = (her.bottom() - h).min(work.bottom() - h).max(work.y);
        if self.card_at == Some((monitor, x, y)) {
            return;
        }
        self.card_at = Some((monitor, x, y));
        if let Some(handle) = CARD.get() {
            let points = |px: i32| (f64::from(px) / scale) as f32;
            handle.set_display(DisplayTarget::Native(NativeDisplayId::Windows(monitor)));
            handle.set_placement(Some(OverlayPlacement::Rect {
                x: points(x - bounds.x),
                y: points(y - bounds.y),
                width: CARD_WIDTH,
                height,
            }));
        }
    }

    pub fn evaluate_frame_pose(&self) -> EvaluatedPose {
        self.blender.evaluate(self.forced_preview && !self.preview_motion)
    }
}

fn waiting(board: &Board) -> u32 {
    board.pending.max(board.todo.len() as u32)
}

const APP_NAME: &str = "Rika";

fn make_tray_icon() -> TrayIcon {
    let image = image::load_from_memory_with_format(
        include_bytes!("../assets/pi-avatar-32.png"),
        image::ImageFormat::Png,
    )
    .expect("embedded tray icon is a valid PNG")
    .into_rgba8();
    TrayIcon::rgba(image.width(), image.height(), image.into_raw())
}

#[derive(Clone, Copy, Default, PartialEq)]
struct TrayState {
    paused: bool,
    mic: bool,
    muted: bool,
    panel: bool,
    big: bool,
}

fn tray_menu(s: TrayState) -> Vec<TrayItem> {
    vec![
        TrayItem::action("mic", if s.mic { "Fechar o microfone" } else { "Falar com a Rika" }),
        TrayItem::action("panel", "Abrir painel").enabled(s.panel),
        TrayItem::action("mute", if s.muted { "Ligar voz" } else { "Silenciar voz" }),
        TrayItem::action("mode", if s.big { "Modo pequeno" } else { "Modo grande" }),
        TrayItem::action("pause", if s.paused { "Retomar" } else { "Pausar" }),
        TrayItem::Separator,
        TrayItem::action("quit", "Sair"),
    ]
}

fn find_avatar_root() -> PathBuf {
    if let Ok(env_root) = std::env::var("AVATAR_ROOT") {
        let p = PathBuf::from(env_root);
        if p.join("poses.json").exists() {
            return p;
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        for anc in exe.ancestors() {
            if anc.join("poses.json").exists() && anc.join("models/avatar.vrm").exists() {
                return anc.to_path_buf();
            }
            let labs = anc.join("labs/avatar");
            if labs.join("poses.json").exists() && labs.join("models/avatar.vrm").exists() {
                return labs;
            }
        }
    }
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    manifest
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or(manifest)
}

/// Her model when it is there, else the sample one.
fn find_model(root: &Path) -> PathBuf {
    let rika = root.join("models/rika.vrm");
    if rika.exists() { rika } else { root.join("models/avatar.vrm") }
}

fn parse_cli() -> CliConfig {
    let mut forced_behavior = ForcedBehavior::Auto;
    let mut sit_first = false;
    let mut state_file = None;
    let mut measure_secs = None;
    let mut stay_open_ms = None;
    let mut stats_file = None;
    let mut companion_addr = Some(config::companion().unwrap_or_else(|| companion::DEFAULT_ADDR.to_string()));
    let mut companion_replay = None;
    let mut rune_args = Vec::new();

    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--force-idle" => forced_behavior = ForcedBehavior::ForceIdle,
            "--force-walk" => forced_behavior = ForcedBehavior::ForceWalk,
            "--force-arms-up" => forced_behavior = ForcedBehavior::ForceArmsUp,
            "--sit-first" => sit_first = true,
            "--state-file" => {
                if let Some(v) = args.next() {
                    state_file = Some(PathBuf::from(v));
                }
            }
            "--measure-secs" => {
                if let Some(v) = args.next() {
                    measure_secs = v.parse::<u64>().ok().filter(|&n| n > 0);
                }
            }
            "--stay-open-ms" => {
                if let Some(v) = args.next() {
                    stay_open_ms = v.parse::<u64>().ok();
                }
            }
            "--companion" => {
                if let Some(v) = args.next() {
                    companion_addr = Some(v);
                }
            }
            "--no-companion" => companion_addr = None,
            "--companion-replay" => {
                if let Some(v) = args.next() {
                    companion_replay = Some(PathBuf::from(v));
                }
            }
            "--stats-file" => {
                if let Some(v) = args.next() {
                    stats_file = Some(PathBuf::from(v));
                }
            }
            _ => rune_args.push(arg),
        }
    }

    CliConfig {
        forced_behavior,
        sit_first,
        state_file,
        measure_secs,
        stay_open_ms,
        stats_file,
        companion_addr,
        companion_replay,
        rune_args,
    }
}

fn emit_measurement_report(print_stdout: bool) {
    let Some(metrics) = RENDER_METRICS.get().and_then(|m| m.lock().ok()) else {
        return;
    };
    let s = metrics.summary();
    let ws_mb = win32::process_working_set_mb();
    let mode = CLI
        .get()
        .map(|c| match c.forced_behavior {
            ForcedBehavior::Auto => "auto",
            ForcedBehavior::ForceIdle => "idle",
            ForcedBehavior::ForceWalk => "walk",
            ForcedBehavior::ForceArmsUp => "arms-up",
        })
        .unwrap_or("auto");

    let payload = serde_json::json!({
        "mode": mode,
        "frames": s.frames,
        "total_frames": metrics.total_frames,
        "duration_sec": (s.duration_sec * 100.0).round() / 100.0,
        "avg_fps": (s.avg_fps * 100.0).round() / 100.0,
        "min_fps": (s.min_fps * 100.0).round() / 100.0,
        "p5_fps": (s.p5_fps * 100.0).round() / 100.0,
        "working_set_mb": (ws_mb * 100.0).round() / 100.0,
    });
    let text = serde_json::to_string_pretty(&payload).unwrap_or_default();
    if print_stdout {
        println!("{text}");
    }
    if let Some(path) = CLI.get().and_then(|c| c.stats_file.as_ref()) {
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let _ = std::fs::write(path, &text);
    }
}

fn setup(s: &mut PetAppState, waker: Waker) {
    if rune::is_headless() {
        return;
    }

    let tray_queue = TRAY_QUEUE.get().unwrap().clone();
    let tray_waker = waker.clone();
    let spec = TraySpec::new("pi-avatar", APP_NAME, make_tray_icon())
        .tooltip(APP_NAME)
        .menu(tray_menu(s.tray_state));
    if let Ok(tray) = Tray::new(spec, move |ev| {
        if let Ok(mut q) = tray_queue.lock() {
            q.push(ev);
        }
        tray_waker();
    }) {
        s.tray = Some(tray);
    }

    let companion_waker: Waker = {
        let waker = waker.clone();
        Arc::new(move || {
            if !CONV_ACTIVE.load(Ordering::Relaxed) {
                waker();
            }
        })
    };
    if let Some(cli) = CLI.get() {
        if let Some(path) = &cli.companion_replay {
            if let Err(e) = companion::start_replay(path, companion_waker) {
                eprintln!("companion replay: {e}");
            }
        } else if let Some(addr) = &cli.companion_addr {
            companion::start(addr.clone(), companion_waker);
            keys::start(&config::talk_key());
        }
    }

    let measure_secs = CLI.get().and_then(|c| c.measure_secs);
    let stay_ms = measure_secs
        .map(|n| ((n as f64 + MEASURE_WARMUP_SEC) * 1000.0).round() as u64)
        .or_else(|| CLI.get().and_then(|c| c.stay_open_ms));

    if let Some(ms) = stay_ms {
        let win_slot = WINDOW_SLOT.get().unwrap().clone();
        let print_report = measure_secs.is_some();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(ms));
            emit_measurement_report(print_report);
            if let Ok(g) = win_slot.lock()
                && let Some(win) = g.as_ref()
            {
                win.close();
            }
            std::thread::sleep(Duration::from_millis(250));
            std::process::exit(0);
        });
    }
}

fn poll(s: &mut PetAppState, t: f64, tx: &mut Tx) -> bool {
    let mut changed = false;

    // Drain tray events
    if let Some(q) = TRAY_QUEUE.get()
        && let Ok(mut guard) = q.lock()
    {
        for ev in guard.drain(..) {
            match ev {
                TrayEvent::Menu(id) if id == "pause" => {
                    let next = !s.pet.is_paused();
                    s.pet.set_paused(next);
                    if !next {
                        s.pacer.reset();
                    }
                    changed = true;
                }
                TrayEvent::Menu(id) if id == "mic" => audio::toggle_mic(),
                TrayEvent::Menu(id) if id == "mode" => s.set_big(),
                TrayEvent::Menu(id) if id == "mute" => audio::set_muted(!audio::muted()),
                TrayEvent::Menu(id) if id == "panel" => {
                    if let Some(board) = &s.card.board {
                        let _ = tx.open_url(&board.panel);
                    }
                }
                TrayEvent::Menu(id) if id == "quit" => {
                    emit_measurement_report(CLI.get().and_then(|c| c.measure_secs).is_some());
                    tx.close_window();
                    return true;
                }
                _ => {}
            }
        }
    }

    if s.forced_preview {
        return changed;
    }

    s.take_messages();
    s.sync_card();
    if let Some(url) = s.open_url.take() {
        let _ = tx.open_url(&url);
    }
    let tray_state = TrayState {
        paused: s.pet.is_paused(),
        mic: audio::mic() == audio::Mic::On,
        muted: audio::muted(),
        big: s.is_big(),
        panel: s.card.board.as_ref().is_some_and(|b| !b.panel.is_empty()),
    };
    if tray_state != s.tray_state {
        s.tray_state = tray_state;
        if let Some(tray) = &s.tray {
            tray.set_menu(tray_menu(tray_state));
        }
    }

    if s.pet.is_paused() {
        // Still keep click-through responsive while paused at 10 Hz
        let snap = s.pet.snapshot();
        let _ = s.update_cursor_interactions(0.1, snap);
        tx.wake_after(Duration::from_millis(100));
        return changed;
    }

    match s.pacer.tick(t) {
        PaceDecision::Wait { next_wake } => {
            tx.wake_after(next_wake);
            changed
        }
        PaceDecision::Render { dt_sec, next_wake } => {
            if s.step_animation(dt_sec, t) {
                changed = true;
            }
            tx.wake_after(next_wake);
            changed
        }
    }
}

const SUBTITLE_ACCENT: [u8; 3] = [139, 92, 246];
const HIS_ACCENT: [u8; 3] = [14, 165, 201];
const SUBTITLE_STYLE: TextStyle = TextStyle::new(conversation::SUBTITLE_FONT_PT, 500.0);
const SUBTITLE_LINE_PT: f32 = conversation::SUBTITLE_FONT_PT * 1.25;
const SUBTITLE_PAD_Y: f32 = 6.0;
const SUBTITLE_TOP_PAD: f32 = 4.0;
const SUBTITLE_TAIL_PT: f32 = 5.0;
const SUBTITLE_TAIL_GAP: f32 = 2.0;

/// Height in points of the subtitle bubble (pad + lines + tail), for the click-through mask.
fn subtitle_bubble_height(lines: usize) -> f32 {
    SUBTITLE_TOP_PAD
        + 2.0 * SUBTITLE_PAD_Y
        + lines as f32 * SUBTITLE_LINE_PT
        + SUBTITLE_TAIL_GAP
        + SUBTITLE_TAIL_PT
}

/// A small dark label near her; amber all over when she is on his PC.
fn chip(key: &'static str, words: String, font: f32, max_width: f32, solid: bool) -> El {
    let (fill, ink) = if solid { (card::AMBER, card::BACK) } else { (card::BACK, card::AMBER) };
    row().key(key).px(font * 0.8).py(font * 0.35).max_w(max_width).radius(font).fill(fill)
        .border(1.0, card::AMBER)
        .child(text(words).font(TextStyle::new(font, 600.0)).color(ink).min_w(0.0).truncate())
}

/// Width of a big subtitle line, in the units the text is wrapped with.
const BIG_SUBTITLE_ROOM: f32 = 232.0;

/// Streamer subtitles: white with a dark outline, over the bottom of the frame.
fn big_subtitle(view: &SubtitleView, width: f32, height: f32) -> El {
    let size = height * 0.050;
    let line = size * 1.22;
    let style = TextStyle::new(size, 800.0);
    let ink = if view.his { Color { r: 0.45, g: 0.87, b: 1.0, a: 1.0 } } else { Color::WHITE };
    let edge = Color { r: 0.012, g: 0.010, b: 0.035, a: 1.0 };
    let reach = size * 0.085;
    let mut lines = col().key("big-subtitle").absolute(0.0, height * 0.965 - line * view.lines.len() as f32).w(width).opacity(view.opacity);
    for (i, words) in view.lines.iter().enumerate() {
        let copy = |k: String, dx: f32, dy: f32, color: Color| {
            row().key(k).absolute(dx, dy).w(width).h(line).center().child(text(words.as_str()).font(style).color(color))
        };
        let mut row_of = el().key(format!("big-line-{i}")).w(width).h(line);
        for step in 0..12 {
            let (sin, cos) = (step as f32 / 12.0 * std::f32::consts::TAU).sin_cos();
            row_of = row_of.child(copy(format!("edge-{step}"), cos * reach, sin * reach, edge));
        }
        lines = lines.child(row_of.child(copy("ink".into(), 0.0, 0.0, ink)));
    }
    lines
}

/// Word-wrapped subtitle pill with its tail; the whole thing fades with `view.opacity`.
fn subtitle_bubble(view: &SubtitleView) -> El {
    let ink = Color { r: 0.09, g: 0.11, b: 0.15, a: 1.0 };
    let paper = Color { r: 0.99, g: 0.99, b: 1.0, a: 0.96 };
    let accent = if view.his { HIS_ACCENT } else { SUBTITLE_ACCENT };
    let mut lines = col().key("subtitle-lines").items_center();
    for (i, line) in view.lines.iter().enumerate() {
        let mut shown = line.clone();
        if i == 0 && view.more_above {
            shown.insert(0, '…');
        }
        lines = lines.child(text(shown).key(format!("subtitle-line-{i}")).font(SUBTITLE_STYLE).color(ink));
    }
    let pill = row()
        .key("subtitle-pill")
        .center()
        .px(10.0)
        .py(SUBTITLE_PAD_Y)
        .max_w(PET_WINDOW_WIDTH - 20.0)
        .radius(12.0)
        .fill(paper)
        .border(1.2, rgb_u8(accent, 0.75))
        .shadow(2.0, 8.0, Color { r: 0.0, g: 0.0, b: 0.0, a: 0.16 })
        .child(lines);
    let tail = el()
        .key("subtitle-tail")
        .size(8.0, SUBTITLE_TAIL_PT)
        .radius(2.5)
        .fill(paper)
        .border(1.0, rgb_u8(accent, 0.6));
    col()
        .key("subtitle-wrap")
        .w_full()
        .items_center()
        .pt(SUBTITLE_TOP_PAD)
        .gap(SUBTITLE_TAIL_GAP)
        .opacity(view.opacity)
        .child(pill)
        .child(tail)
}

fn rgb_u8(c: [u8; 3], a: f32) -> Color {
    Color {
        r: c[0] as f32 / 255.0,
        g: c[1] as f32 / 255.0,
        b: c[2] as f32 / 255.0,
        a,
    }
}

fn view(s: &PetAppState, _cx: &mut Cx<PetAppState>) -> El {
    let mut root = el()
        .key("pet-surface")
        .w_full()
        .h_full()
        .on_drag(|s: &mut PetAppState, d, tx| {
            let [wx, wy] = d.window_point();
            match d.phase {
                Phase::Down => {
                    let Some((sx, sy)) = d.screen_point() else {
                        return;
                    };
                    s.press_origin_px = Some((sx as f32, sy as f32));
                    s.press_window_pt = Some((wx, wy));
                    s.drag_active = false;
                }
                Phase::Move => {
                    let Some((sx, sy)) = d.screen_point() else {
                        return;
                    };
                    let px = sx as f32;
                    let py = sy as f32;
                    if !s.drag_active
                        && let Some((ox, oy)) = s.press_origin_px
                    {
                        let thresh = scaled_px(DRAG_THRESHOLD_DIP, s.scale).max(4) as f32;
                        if (px - ox).hypot(py - oy) >= thresh {
                            s.drag_active = true;
                            match s.frame {
                                Some(frame) => s.stream.grab(ox as i32, oy as i32, frame),
                                None => s.pet.start_drag(ox, oy),
                            }
                            companion::send_poke(PokeKind::Drag);
                        }
                    }
                    if s.drag_active && let Some(frame) = s.frame {
                        s.stream.drag(sx, sy, frame);
                        s.place_big();
                    } else if s.drag_active {
                        let (wa, scale) = win32::monitor_work_area_and_scale_at(
                            px.round() as i32,
                            py.round() as i32,
                        );
                        if wa != s.pet.work_area() || (scale - s.scale).abs() > 1e-4 {
                            s.scale = scale;
                            s.pet.set_environment(wa, scale);
                            s.last_window_pos = None;
                        }
                        s.pet.move_drag(px, py);
                    }
                }
                Phase::Up => {
                    let was_drag = s.drag_active;
                    let press_pt = s.press_window_pt.take();
                    s.press_origin_px = None;
                    s.drag_active = false;
                    if was_drag && s.is_big() {
                        s.stream.drop();
                        companion::send_poke(PokeKind::Drop);
                    } else if was_drag {
                        if let Some((sx, sy)) = d.screen_point() {
                            let (wa, scale) = win32::monitor_work_area_and_scale_at(sx, sy);
                            s.scale = scale;
                            s.pet.set_environment(wa, scale);
                        }
                        let cands = win32::find_sit_candidates(
                            s.my_pid,
                            s.pet.work_area(),
                            s.pet.scale(),
                        );
                        s.cached_candidates = cands.clone();
                        s.pet.sync_window_candidates(&cands);
                        s.pet.end_drag_with_candidates(&cands);
                        companion::send_poke(PokeKind::Drop);
                        tx.wake_after(Duration::from_millis(16));
                    } else if !d.cancelled() && d.clicks == 1 {
                        let (lx, ly) = press_pt.unwrap_or((wx, wy));
                        let (w, h) = s.window_size();
                        let nx = (lx / w).clamp(0.0, 1.0);
                        let ny = (ly / h).clamp(0.0, 1.0);
                        let zone = HIT_MASK_SLOT
                            .get()
                            .and_then(|m| m.lock().ok())
                            .and_then(|mask| mask.hit_zone(nx, ny));
                        if let Some(zone) = zone {
                            s.pet.on_click(zone);
                            s.card_click = Some(Instant::now());
                            let (lx, ly) = s.as_small(lx, ly);
                            s.delight.trigger_click_sparkles(lx, (ly - 12.0).max(16.0), zone);
                            tx.wake_after(Duration::from_millis(16));
                        }
                    }
                }
            }
            if !s.is_big() {
                let snap = s.pet.snapshot();
                s.sync_window_position(snap.x, snap.y);
            }
        })
        .on_double_press_tx(|s: &mut PetAppState, tx| {
            // A slow second click may have opened the card already: undo it.
            if s.card_click.take().is_none() && s.card_toggled.is_some_and(|t| t.elapsed() < DOUBLE_CLICK * 2) {
                s.toggle_card();
            }
            s.pet.on_double_click();
            companion::send_poke(PokeKind::Double);
            s.delight.trigger_pat_burst(PET_WINDOW_WIDTH * 0.5, 62.0);
            tx.wake_after(Duration::from_millis(16));
        });

    // Live subtitles of the companion, then (only when it is silent) the harness mood bubble,
    // both rendered natively by Rune's SDF + Parley engine above the head.
    let (width, height) = s.window_size();
    if s.is_big() {
        root = root.children(s.subtitle().map(|sub| big_subtitle(&sub, width, height)));
    } else if let Some(sub) = s.subtitle() {
        root = root.child(subtitle_bubble(&sub));
    } else if let Some((msg, accent)) = s.bubble_text() {
        let dot = el()
            .key("bubble-dot")
            .size(7.0, 7.0)
            .radius(3.5)
            .fill(rgb_u8(accent, 1.0));
        let label = text(msg)
            .key("bubble-text")
            .font(type_::LABEL)
            .color(Color {
                r: 0.09,
                g: 0.11,
                b: 0.15,
                a: 1.0,
            });
        let pill = row()
            .key("speech-bubble")
            .center()
            .gap(6.0)
            .px(10.0)
            .py(5.0)
            .radius(12.0)
            .fill(Color {
                r: 0.99,
                g: 0.99,
                b: 1.0,
                a: 0.95,
            })
            .border(1.2, rgb_u8(accent, 0.75))
            .child(dot)
            .child(label);
        let tail = el()
            .key("bubble-tail")
            .size(8.0, 5.0)
            .radius(2.5)
            .fill(Color {
                r: 0.99,
                g: 0.99,
                b: 1.0,
                a: 0.95,
            })
            .border(1.0, rgb_u8(accent, 0.6));
        let bubble_box = col()
            .key("bubble-wrap")
            .w_full()
            .items_center()
            .pt(4.0)
            .gap(2.0)
            .child(pill)
            .child(tail);
        root = root.child(bubble_box);
    }

    // Over the headroom of the big frame, under her feet in the small one.
    let mut chips = col().key("chips").w(width).items_center().gap(4.0);
    let font = if s.is_big() { (height * 0.023).max(12.0) } else { 11.0 };
    if let Some(hands) = s.hands() {
        let step = if hands.step.is_empty() { &hands.task } else { &hands.step };
        chips = chips.child(chip("hands", format!("mexendo no PC: {step}"), font, width - 12.0, true));
    }
    if s.is_big() && s.note_sec > 0.0 && let Some(board) = &s.card.board {
        let n = waiting(board);
        let words = if n == 1 { "1 coisa espera você".to_string() } else { format!("{n} coisas esperam você") };
        chips = chips.child(chip("waiting", words, font, width - 12.0, false).opacity(s.note_sec.min(1.0)));
    }
    root = root.child(chips.absolute(0.0, if s.is_big() { height * 0.012 } else { height - 26.0 }));

    if s.card.mic == audio::Mic::On {
        root = root.child(
            row().key("mic-open")
                .absolute(if s.is_big() { width * 0.76 } else { width - 62.0 }, if s.is_big() { height * 0.36 } else { 70.0 })
                .size(24.0, 24.0)
                .center()
                .radius(12.0)
                .fill(card::AMBER)
                .child(icon(&card::MIC_ICON, 15.0).color(card::BACK)),
        );
    }

    // Delightful touch: floating pastel sparkles on head-pat / joyful double-click.
    for (i, sp) in s.delight.sparkles.iter().enumerate() {
        let progress = (sp.age / sp.lifetime).clamp(0.0, 1.0);
        let alpha = (1.0 - progress).powf(1.4);
        let color = if sp.warm {
            Color {
                r: 1.0,
                g: 0.45,
                b: 0.68,
                a: alpha,
            }
        } else {
            Color {
                r: 1.0,
                g: 0.82,
                b: 0.32,
                a: alpha,
            }
        };
        let sz = sp.size * (0.75 + 0.35 * (1.0 - progress)) * s.magnification().sqrt();
        let (x, y) = if s.is_big() {
            let k = s.magnification();
            (s.head.0 + (sp.x - SMALL_HEAD.0) * k, s.head.1 + (sp.y - SMALL_HEAD.1) * k)
        } else {
            (sp.x, sp.y)
        };
        root = root.child(
            el().key(format!("sparkle-{i}"))
                .absolute(x - sz * 0.5, y - sz * 0.5)
                .size(sz, sz)
                .radius(sz * 0.5)
                .fill(color),
        );
    }

    root
}

fn idle_drowsiness(idle_secs: u32, hour: u16) -> f32 {
    let onset = if (7..22).contains(&hour) { 90 } else { 45 };
    animation::smooth_ramp(idle_secs.saturating_sub(onset) as f32 / 60.0)
}

#[test]
fn inactivity_is_not_inferred_from_hour_alone() {
    assert_eq!(idle_drowsiness(0, 23), 0.0);
    assert_eq!(idle_drowsiness(60, 12), 0.0);
    assert!(idle_drowsiness(60, 23) > 0.0);
    assert_eq!(idle_drowsiness(180, 12), 1.0);
}

fn scene_drowsy(s: &mut PetAppState) {
    scene_idle(s);
    s.preview_motion = true;
    for _ in 0..75 {
        s.blender.step(BlenderInput {
            dt_sec: 1.0 / 60.0,
            target_pose: "idle",
            target_expression: "neutral",
            ambient_drowsiness: idle_drowsiness(120, 23),
            ..Default::default()
        });
    }
}

fn scene_idle(s: &mut PetAppState) {
    s.apply_scene_preview("idle", "neutral", false, 0, 0.0, None);
}

fn scene_walk(s: &mut PetAppState) {
    s.apply_scene_preview("idle", "neutral", true, 1, 0.25, None);
}

fn scene_landing(s: &mut PetAppState) {
    s.apply_scene_preview("fall", "surprised", false, 0, 0.0, None);
    s.preview_motion = true;
    for _ in 0..8 {
        s.blender.step(BlenderInput {
            dt_sec: 1.0 / 60.0,
            target_pose: "land",
            target_expression: "relaxed",
            ..Default::default()
        });
    }
}

fn scene_arms_up(s: &mut PetAppState) {
    s.apply_scene_preview("cheer", "happy", false, 0, 0.0, None);
}

fn scene_mood_worried(s: &mut PetAppState) {
    let m = mood_preset(HarnessMood::Worried, 0);
    let input = BlenderInput {
        dt_sec: 1.0 / 60.0,
        target_pose: m.pose,
        target_expression: m.expression,
        harness_mood: Some(m.mood),
        ..Default::default()
    };
    s.apply_scene_preview(m.pose, m.expression, false, 0, 0.0, Some(m));
    s.preview_motion = true;
    for _ in 0..240 {
        s.blender.step(input);
    }
}

fn scene_mood_celebrate(s: &mut PetAppState) {
    let m = mood_preset(HarnessMood::Celebrate, 0);
    s.apply_scene_preview(m.pose, m.expression, false, 0, 0.0, Some(m));
}

fn scene_mood_working(s: &mut PetAppState) {
    let m = mood_preset(HarnessMood::Working, 2);
    s.apply_scene_preview(m.pose, m.expression, false, 0, 0.0, Some(m));
}

fn scene_mood_wave(s: &mut PetAppState) {
    let m = mood_preset(HarnessMood::Wave, 0);
    s.apply_scene_preview(m.pose, m.expression, false, 0, 0.0, Some(m));
}

fn scene_mood_sleep(s: &mut PetAppState) {
    let m = mood_preset(HarnessMood::Sleep, 0);
    s.apply_scene_preview(m.pose, m.expression, false, 0, 0.0, Some(m));
}

/// Plays protocol lines into the conversation and steps the rig, so the snapshot shows the
/// settled look. `mouth` is re-sent every frame because a live companion streams it.
fn conversation_scene(s: &mut PetAppState, lines: &[&str], mouth: Option<&str>, frames: usize) {
    s.apply_scene_preview("idle", "neutral", false, 0, 0.0, None);
    s.preview_motion = true;
    let parse = |l: &str| protocol::parse_line(l).expect("scene line parses");
    for l in lines {
        s.conv.handle(parse(l));
    }
    let mouth = mouth.map(parse);
    for _ in 0..frames {
        if let Some(m) = &mouth {
            s.conv.handle(m.clone());
        }
        s.conv.step(1.0 / 60.0);
        s.blender.set_conversation(s.conv.frame());
        s.blender.step(BlenderInput {
            dt_sec: 1.0 / 60.0,
            target_pose: "idle",
            target_expression: "neutral",
            ..Default::default()
        });
    }
}

const SCENE_SAY: &str = r#"{"t":"say","id":"s1","text":"Oi! Eu sou a Rika, e agora consigo falar com você."}"#;
const SCENE_SPEAKING: &str = r#"{"t":"state","speaking":true}"#;

fn scene_talk_aa(s: &mut PetAppState) {
    conversation_scene(s, &[SCENE_SPEAKING, SCENE_SAY], Some(r#"{"t":"mouth","aa":0.9}"#), 90);
}

fn scene_talk_oh(s: &mut PetAppState) {
    conversation_scene(s, &[SCENE_SPEAKING, SCENE_SAY], Some(r#"{"t":"mouth","oh":0.85,"ou":0.2}"#), 90);
}

fn scene_emo_smug(s: &mut PetAppState) {
    conversation_scene(
        s,
        &[r#"{"t":"say","id":"s2","text":"Eu avisei que ia dar certo.","emotion":"smug"}"#],
        None,
        120,
    );
}

fn scene_emo_embarrassed(s: &mut PetAppState) {
    conversation_scene(
        s,
        &[r#"{"t":"say","id":"s3","text":"Ah... não precisa elogiar tanto.","emotion":"embarrassed"}"#],
        None,
        120,
    );
}

fn scene_emo_excited(s: &mut PetAppState) {
    conversation_scene(
        s,
        &[r#"{"t":"say","id":"s4","text":"Funcionou! Funcionou de primeira!","emotion":"excited"}"#],
        Some(r#"{"t":"mouth","ee":0.6,"aa":0.3}"#),
        90,
    );
}

fn scene_emo_confused(s: &mut PetAppState) {
    conversation_scene(
        s,
        &[r#"{"t":"say","id":"s5","text":"Hm? Não entendi essa parte.","emotion":"confused"}"#],
        None,
        120,
    );
}

fn scene_listening(s: &mut PetAppState) {
    conversation_scene(s, &[r#"{"t":"state","listening":true}"#], None, 90);
}

fn scene_thinking(s: &mut PetAppState) {
    conversation_scene(s, &[r#"{"t":"state","thinking":true}"#], None, 90);
}

fn scene_subtitle_long(s: &mut PetAppState) {
    conversation_scene(
        s,
        &[
            SCENE_SPEAKING,
            r#"{"t":"say","id":"s6","text":"Essa é uma fala bem comprida para testar a legenda: ela quebra em várias linhas, rola conforme eu vou falando e some sozinha logo depois que eu termino de falar.","emotion":"relaxed"}"#,
        ],
        Some(r#"{"t":"mouth","ih":0.5,"aa":0.4}"#),
        400,
    );
}

/// `--size 752x648` unless the command line says otherwise.
const BIG_SCENE: Rect = Rect { x: 0, y: 0, width: 752, height: 648 };

fn big_scene(s: &mut PetAppState, lines: &[&str], mouth: Option<&str>, frames: usize) {
    s.scale = 1.0;
    s.stream.stage.big = true;
    s.frame = Some(BIG_SCENE);
    s.conv.set_subtitle_room(BIG_SUBTITLE_ROOM, 2);
    conversation_scene(s, lines, mouth, frames);
    for _ in 0..frames {
        s.stream.step(1.0 / 60.0, None, mouth.is_some(), s.conv.loudness());
    }
    s.blender.set_stream(Some(s.stream.offsets()));
}

fn scene_big_idle(s: &mut PetAppState) {
    big_scene(s, &[], None, 90);
}

const SCENE_HANDS: &str = r#"{"t":"board","state":"trabalhando","title":"Baixar a nota","pending":2,"hands":{"task":"Baixar a nota do contador","step":"abrindo o site da prefeitura"}}"#;

fn hands_scene(s: &mut PetAppState) {
    if let Some(Incoming::Board(board)) = protocol::parse_line(SCENE_HANDS) {
        s.card.board = Some(board);
    }
    s.note_sec = NOTE_SEC;
}

fn scene_hands(s: &mut PetAppState) {
    conversation_scene(s, &[SCENE_SPEAKING, r#"{"t":"say","id":"h1","text":"Deixa comigo!","emotion":"happy"}"#], Some(r#"{"t":"mouth","aa":0.7}"#), 90);
    hands_scene(s);
}

fn scene_big_hands(s: &mut PetAppState) {
    big_scene(s, &[], None, 90);
    hands_scene(s);
}

fn scene_big_talk(s: &mut PetAppState) {
    let say = r#"{"t":"say","id":"b1","text":"Achei o erro da fila! Agora só falta você aprovar a versão nova.","emotion":"happy"}"#;
    big_scene(s, &[SCENE_SPEAKING, say], Some(r#"{"t":"mouth","aa":0.8}"#), 100);
}

fn scene_tap_feet(s: &mut PetAppState) {
    s.apply_scene_preview("react", "surprised", false, 0, 0.0, None);
    s.delight.trigger_click_sparkles(110.0, 226.0, ClickZone::Feet);
    s.delight.update(0.10, None, (0.0, 0.0), false);
}

fn scene_delight_pat(s: &mut PetAppState) {
    s.apply_scene_preview("cheer", "happy", false, 0, 0.0, None);
    s.delight.trigger_pat_burst(PET_WINDOW_WIDTH * 0.5, 62.0);
    for sp in &mut s.delight.sparkles {
        sp.age = 0.25;
        sp.x += sp.vx * 0.25;
        sp.y += sp.vy * 0.25;
    }
}

fn init_state() -> PetAppState {
    let avatar_root = find_avatar_root();
    let library = load_pose_library(&avatar_root.join("poses.json"))
        .expect("failed to load avatar poses.json");
    let (work_area, scale) = win32::primary_work_area();
    let cli = CLI.get();
    let forced = cli.map(|c| c.forced_behavior).unwrap_or(ForcedBehavior::Auto);
    let sit_first = cli.is_some_and(|c| c.sit_first);
    let state_file = cli.and_then(|c| c.state_file.clone());
    PetAppState::new(library, work_area, scale, forced, sit_first, state_file)
}

fn main() {
    win32::ensure_dpi_awareness();

    let cli = parse_cli();
    let rune_args = cli.rune_args.clone();
    let mut rune_args = rune_args;
    if let Some(i) = rune_args.iter().position(|a| a == "--scene") {
        let scene = rune_args.get(i + 1).cloned().unwrap_or_default();
        if scene.starts_with("card") {
            card::run_scene(rune_args);
            return;
        }
        if scene.starts_with("big-") && !rune_args.iter().any(|a| a == "--size") {
            rune_args.extend(["--size".into(), format!("{}x{}", BIG_SCENE.width, BIG_SCENE.height)]);
        }
    }
    let is_headless_cli = rune_args
        .iter()
        .any(|a| matches!(a.as_str(), "--snap" | "--tree" | "--trace" | "--list-scenes"));
    let _timer_guard = (!is_headless_cli).then(win32::TimerResolutionGuard::acquire_1ms);
    let _ = CLI.set(cli);

    let win_slot = WINDOW_SLOT
        .get_or_init(|| Arc::new(Mutex::new(None)))
        .clone();
    let _ = TRAY_QUEUE.get_or_init(|| Arc::new(Mutex::new(Vec::new())));
    let metrics = RENDER_METRICS
        .get_or_init(|| Arc::new(Mutex::new(RenderMetrics::new(MEASURE_WARMUP_SEC))))
        .clone();
    let hit_mask = HIT_MASK_SLOT
        .get_or_init(|| Arc::new(Mutex::new(AvatarHitMask::default())))
        .clone();

    let avatar_root = find_avatar_root();
    let vrm_path = find_model(&avatar_root);
    let vrm_model = VrmModel::load(&vrm_path).expect("failed to load the VRM model");

    let (work_area, scale) = win32::primary_work_area();
    let (avatar_w, _) = scaled_avatar_size(scale);
    let right_pad = scaled_px(80.0, scale);
    let init_x = (work_area.right() - avatar_w - right_pad).max(work_area.x);
    let init_y = floor_window_y(work_area, scale);

    let spec = AppSpec::<PetAppState> {
        min_size: Some((0.0, 0.0)),
        scenes: &[
            ("idle", scene_idle),
            ("walk", scene_walk),
            ("landing", scene_landing),
            ("drowsy", scene_drowsy),
            ("tap-feet", scene_tap_feet),
            ("arms-up", scene_arms_up),
            ("mood-worried", scene_mood_worried),
            ("mood-celebrate", scene_mood_celebrate),
            ("mood-working", scene_mood_working),
            ("mood-wave", scene_mood_wave),
            ("mood-sleep", scene_mood_sleep),
            ("delight-pat", scene_delight_pat),
            ("talk-aa", scene_talk_aa),
            ("talk-oh", scene_talk_oh),
            ("emo-smug", scene_emo_smug),
            ("emo-embarrassed", scene_emo_embarrassed),
            ("emo-excited", scene_emo_excited),
            ("emo-confused", scene_emo_confused),
            ("listening", scene_listening),
            ("thinking", scene_thinking),
            ("subtitle-long", scene_subtitle_long),
            ("big-idle", scene_big_idle),
            ("big-talk", scene_big_talk),
            ("hands", scene_hands),
            ("big-hands", scene_big_hands),
        ],
        setup: Some(setup),
        poll: Some(poll),
        ..AppSpec::new(
            APP_NAME,
            (PET_WINDOW_WIDTH, PET_WINDOW_HEIGHT),
            init_state,
            view,
        )
    };

    let options = WindowOptions {
        transparent: true,
        borderless: true,
        click_through: false,
        always_on_top: true,
        // Set the tool-window style before Explorer ever sees a visible pet.
        visible: !cfg!(windows),
        position: Some((init_x, init_y)),
        physical_size: None,
        min_size: Some((0.0, 0.0)),
        // The big mode is larger; only the pet itself sizes this window.
        max_size: None,
        resizable: false,
    };

    let win_slot_hook = win_slot.clone();
    let mut app = App::new(spec)
        .args(rune_args)
        .window_options(options)
        .open_inactive()
        .srgb_blend(false)
        .compositor(VrmCompositor::new(vrm_path, vrm_model, metrics, hit_mask))
        .on_window(move |win| {
            win32::apply_tool_window_style(win);
            if let Ok(mut guard) = win_slot_hook.lock() {
                *guard = Some(win.clone());
            }
            #[cfg(windows)]
            win.show();
        });
    let _ = CARD.set(app.overlay(card::overlay(), CardState::default()));
    app.run();

    emit_measurement_report(false);
}
