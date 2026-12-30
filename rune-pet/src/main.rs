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
mod bc7;
mod beat;
mod card;
mod characters;
mod companion;
mod config;
mod conversation;
mod crew;
mod delight;
mod ear;
mod eyes;
mod film;
mod free;
mod gait;
mod harness;
mod heap;
mod ice;
mod hit_mask;
mod keys;
mod launch;
mod moments;
mod motion;
mod pacing;
mod pet_state;
mod play;
mod poses;
mod props;
mod reading;
mod reflex;
mod protocol;
mod renderer;
mod sense;
mod show;
mod sofa;
mod sound;
mod springs;
mod stream;
mod stunt;
mod target;
mod vrm;
mod vrm0;
mod wardrobe;
mod win32;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use rune::{
    App, AppSpec, Color, Cx, El, Phase, Tray, TrayEvent, TrayIcon, TrayItem, TraySpec, Tx, Waker,
    DisplayTarget, FileDialogOptions, NativeDisplayId, OverlayHandle, OverlayPlacement, TextStyle, WindowHandle,
    WindowOptions, col, el, row, text,
};

use crate::card::{CARD_HEIGHT, CARD_OPEN, CARD_WIDTH, CardData, CardState};
use crate::config::Stage;
use crate::characters::{Character, Loaded};
use crate::stream::{Figure, Screen, Stream, View};
use crate::conversation::{Conversation, SubtitleView};
use crate::delight::DelightController;
use crate::harness::{HarnessMood, HarnessWatcher, MoodPresentation, board_mood, mood_preset};
use crate::hit_mask::{AvatarHitMask, ClickThroughController, ClickZone};
use crate::pacing::{FramePacer, PaceDecision, Refresh, TARGET_FPS};
use crate::pet_state::{
    DRAG_THRESHOLD_DIP, Feeling, ForcedBehavior, PET_WINDOW_HEIGHT, PET_WINDOW_WIDTH, PetMode,
    PetStateMachine, Rect, WindowCandidate, scaled_px,
};
pub use crate::poses::EvaluatedPose;
use crate::poses::{BlenderInput, PoseBlender, PoseLibrary, load_pose_library};
use crate::protocol::{Board, Hands, Incoming, PokeKind};
use crate::renderer::{NextModel, RenderMetrics, VrmCompositor};

/// How long her skates take to form and to melt.
const SKATES_SEC: f32 = 0.25;
const MEASURE_WARMUP_SEC: f64 = 1.0;
/// How long she holds the pose of a new board mood before she goes back to living.
const BOARD_POSE_SEC: f32 = 15.0;
/// A click waits this long for its second half before it opens the card.
/// Falling she crosses many pixels in each frame.
const FAST_FPS: f64 = 120.0;
const LIVELY_SEC: f32 = 1.5;
/// What is left of her while he reaches for something behind.
const GLASS: f32 = 0.3;

/// Nothing touched for this long is an empty chair; a film or a song is watched for longer without a hand on anything.
const AWAY_SEC: u32 = 600;
const WATCHING_SEC: u32 = 2700;
/// Twenty minutes of one look every five seconds: a headset with a noise gate is silent for less than that.
const DEAF_LOOKS: u32 = 240;

/// His PC, looked at every few seconds from another thread.
#[derive(Default)]
struct Pc {
    call: bool,
    app: String,
    /// The song that plays, when she may see his screen.
    music: String,
    game: bool,
    /// Nobody is at the PC: nothing was touched for a while and nothing plays for him to watch.
    away: bool,
    /// Not a hand on anything for so long that even a film or a game plays to an empty chair.
    gone: bool,
    full_for: u32,
    told_memory: Option<Instant>,
    told_disk: Option<Instant>,
    /// Looks in a row, with him here, in which the open microphone gave nothing.
    deaf_for: u32,
    told_deaf: Option<Instant>,
    lines: Vec<String>,
}

impl Pc {
    fn look(&mut self) {
        const MEMORY: u32 = 92;
        const DISK_GB: u64 = 6;
        let due = |at: Option<Instant>, hours: u64| at.is_none_or(|t| t.elapsed().as_secs() > hours * 3600);
        self.call = win32::in_call();
        (self.app, self.game) = win32::front_program();
        self.music = eyes::music().unwrap_or_default();
        let still = win32::local_idle_and_hour().map_or(0, |(idle, _)| idle);
        self.gone = still > WATCHING_SEC;
        self.away = still > AWAY_SEC && (self.gone || reading::playing().is_none());
        sofa::set_call(self.call);
        eyes::set_alone(self.away && !self.call && (self.gone || !self.game));
        self.deaf_for = if self.away { 0 } else if audio::deaf() { self.deaf_for + 1 } else { 0 };
        if self.deaf_for >= DEAF_LOOKS && due(self.told_deaf, 24) {
            self.told_deaf = Some(Instant::now());
            self.lines.push(protocol::notice_line("deaf", 0, ""));
        }
        let (memory, disk) = win32::health();
        self.full_for = if memory >= MEMORY { self.full_for + 1 } else { 0 };
        // For half a minute, not for a moment.
        if self.full_for >= 6 && due(self.told_memory, 2) {
            self.told_memory = Some(Instant::now());
            let who = win32::hungriest().map_or(String::new(), |(name, gb)| format!("; quem mais usa é {name}, com {gb:.1} GB"));
            self.lines.push(protocol::notice_line("memory", 0, &format!("{memory}% da memória em uso{who}")));
        }
        if disk < DISK_GB && due(self.told_disk, 12) {
            self.told_disk = Some(Instant::now());
            self.lines.push(protocol::notice_line("disk", 0, &format!("{disk} GB livres no disco C")));
        }
    }
}
const DOUBLE_CLICK: Duration = Duration::from_millis(250);
const NOTE_SEC: f32 = 8.0;
/// Standing still in the big mode; she goes back to 60 when she talks or moves.
const BIG_IDLE_FPS: f64 = 30.0;
/// The cursor moves her hair from this far of her head, in metres.
const PUFF_NEAR: f32 = 0.7;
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
    /// Every frame of a measurement: when, how far apart, what she was doing and what it cost.
    frames_file: Option<PathBuf>,
    /// `climb side 600`, `fall gone air_flail land_sit 700`: again and again, on no real window.
    act: Option<String>,
    /// Companion address to connect to (`None` with `--no-companion`).
    companion_addr: Option<String>,
    /// Timestamped JSON lines to play instead of connecting (`--companion-replay`).
    companion_replay: Option<PathBuf>,
    /// Runs beside his own pet: another name, so the two do not take each other's place.
    test_instance: bool,
    rune_args: Vec<String>,
}

static CLI: OnceLock<CliConfig> = OnceLock::new();
static WINDOW_SLOT: OnceLock<Arc<Mutex<Option<WindowHandle>>>> = OnceLock::new();
static FIRST: OnceLock<Character> = OnceLock::new();
/// Of the character the program starts with.
static FIGURE: OnceLock<Figure> = OnceLock::new();
static SHOW_ASKED: AtomicBool = AtomicBool::new(false);
static SHOW_WAKER: OnceLock<Waker> = OnceLock::new();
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
    last_canvas: Option<Rect>,
    /// How much of her skates is there, from 0 to 1.
    skates: f32,
    ear: ear::Ear,
    /// A microphone made up for the captures: how it is, how loud, and whether it gives nothing.
    pretend_mic: Option<(audio::Mic, f32, bool)>,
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
    view: View,
    screen: Screen,
    root: PathBuf,
    /// The character on its way in, while this one leaves.
    next: Option<Loaded>,
    chosen_here: bool,
    notice_until: Option<Instant>,
    /// For the renderer to take.
    next_model: Option<NextModel>,
    pub wardrobe: wardrobe::Wardrobe,
    /// Her head in the window, in points.
    head: (f32, f32),
    /// Where the cursor was, from her head, in metres.
    passing: Option<glam::Vec2>,
    puff: Option<(glam::Vec3, glam::Vec3)>,
    next_act: f64,
    sense: sense::Sense,
    /// For the captures: what he would be doing.
    pretend: Option<sense::Look>,
    manners: sense::Manners,
    /// How solid she is.
    veil: f32,
    /// The panel has her now.
    elsewhere: bool,
    /// Seconds until she is out of sight, on her way there.
    going: Option<f32>,
    /// Since the bubble began to say what it says now.
    bubble_sec: f32,
    next_move: f64,
    making_room: bool,
    typed_at: f64,
    /// What her brain knows of him: busy with what, in which program, with which music, and what they watch.
    told: (&'static str, String, String, Option<sofa::Watching>),
    /// How she sits and looks when they watch something.
    couch: sofa::Couch,
    watches: Option<sofa::Pose>,
    pc: Arc<Mutex<Pc>>,
    next_pc: f64,
    drawn_away: bool,
    /// Until her frames may come slower.
    lively_sec: f32,
    /// What the last step cost.
    step_ms: f32,
    /// What went before the frame of a capture, for her hair and skirt to hang as they would.
    film: Vec<(EvaluatedPose, glam::Vec3)>,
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
    /// What she does of her own accord.
    moments: moments::Moments,
    crew: crew::Crew,
    dancer: beat::Dancer,
    dancing: bool,
    dance: Option<gait::Cue>,
    /// A steady beat to show her dancing without music.
    pretend_beat: Option<beat::Beat>,
    /// Seconds without input on this PC, and the hour.
    idle_and_hour: Option<(u32, u16)>,
    /// What she goes to show him.
    show: Option<show::Show>,
    /// What the movement in scene points at.
    aim: Option<target::Hunt>,
    play: play::Play,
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
        let mut pet = PetStateMachine::new(work_area, scale, 0x2026_1123, motion::library().moves());
        let figure = *FIGURE.get().expect("the character is loaded first");
        pet.set_hips(hips_in_points(&figure));
        pet.set_forced_behavior(forced);
        pet.set_prefer_sit_first(sit_first);
        let snap = pet.snapshot();
        let mut conv = Conversation::new(&library.poses, library.emotions);
        conv.set_clips(motion::library().gestures());
        let mut blender = PoseBlender::new(library.poses, snap.pose, snap.expression, snap.facing);
        blender.set_faces(conv.emotions().clone());
        blender.free.set_rig(figure.rig);
        let root = find_avatar_root();
        let seed = if rune::is_headless() { 7 } else { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(7, |t| t.subsec_nanos()) };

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
            last_canvas: None,
            skates: 0.0,
            ear: ear::Ear::new(),
            pretend_mic: None,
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
            stream: Stream::new(if rune::is_headless() { Stage::default() } else { Stage::load() }, figure),
            view: View::small(&figure),
            screen: Screen { bounds: work_area, work: work_area, scale },
            moments: moments::Moments::load(&root.join("models/anim"), seed),
            crew: crew::Crew::default(),
            dancer: beat::Dancer::default(),
            couch: sofa::Couch::default(),
            watches: None,
            dancing: false,
            dance: None,
            pretend_beat: None,
            idle_and_hour: None,
            show: None,
            aim: None,
            play: play::Play::new(seed),
            root,
            next: None,
            chosen_here: false,
            notice_until: None,
            next_model: None,
            wardrobe: wardrobe::Wardrobe::new(FIRST.get().map_or(wardrobe::BASE.into(), |c| wardrobe::name_of(&c.path))),
            head: SMALL_HEAD,
            passing: None,
            puff: None,
            next_act: 1.0,
            sense: sense::Sense::default(),
            pretend: None,
            manners: sense::Manners::default(),
            veil: 1.0,
            elsewhere: false,
            going: None,
            bubble_sec: 0.0,
            next_move: 0.0,
            making_room: false,
            typed_at: f64::NEG_INFINITY,
            told: ("", String::new(), String::new(), None),
            pc: Arc::default(),
            next_pc: 5.0,
            drawn_away: false,
            step_ms: 0.0,
            lively_sec: 0.0,
            film: Vec::new(),
            open_url: None,
            note_sec: 0.0,
            card: CardData { character: FIRST.get().map(|c| c.stem.clone()).unwrap_or_default(), ..CardData::default() },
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

    /// What is going on, in words, with what is being done for it now.
    pub fn bubble_text(&self) -> Option<(&str, &str, [u8; 3])> {
        if self.conv.is_active() || self.card_shown || self.is_big() {
            // The conversation owns the bubble (subtitles), and the open card says it all.
            return None;
        }
        if let Some(m) = self.active_mood() {
            return Some((m.bubble_text.as_str(), m.detail.as_str(), m.accent_rgb));
        }
        if self.pet.snapshot().sleeping_local {
            return Some(("Zzz...", "", [139, 92, 246]));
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

    /// Neither mode's texts fit while she is between the two.
    fn is_switching(&self) -> bool {
        self.stream.switching()
    }

    /// Her ice and her skates, with the places of the desktop turned into hers. `bone`: where one of hers is.
    pub fn draw_ice(&self, bone: impl Fn(&str) -> Option<(glam::Vec3, glam::Quat, f32)>, out: &mut Vec<props::PropVertex>) {
        self.draw_with_her(&bone, out);
        if self.view.mix > 0.0 {
            return;
        }
        if self.skates > 0.0 && let (Some(left), Some(right)) = (bone("leftFoot"), bone("rightFoot")) {
            ice::skates([left, right], self.skates, out);
        }
        if !self.pet.ice().is_empty() {
            self.pet.ice().draw(false, &self.ice_place(), motion::library(), out);
        }
    }

    /// The spirits of the crew. `bone`: where one of hers is, for the ones that go to her hands or sleep on her.
    pub fn draw_crew(&mut self, bone: impl Fn(&str) -> Option<(glam::Vec3, glam::Quat, f32)>, out: &mut Vec<props::PropVertex>) {
        if !self.crew.is_empty() {
            self.crew.feel(bone);
            self.crew.draw(&self.view, out);
        }
    }

    /// How high the edge is that she sits or lies on, in metres of her world.
    fn edge(&self) -> Option<f32> {
        self.pet.edge_height().map(|px| px / self.view.k + self.view.lens.floor)
    }

    fn step_crew(&mut self, dt: f32, free: bool) {
        let edge = self.edge();
        let around = crew::Around { view: self.view, edge, close: self.manners.calm || self.manners.in_the_way, free, idle: !self.blender.busy() };
        if let Some(kind) = self.crew.step(dt, &around).and_then(protocol::GestureKind::from_name) {
            self.conv.handle(Incoming::Gesture(kind));
        }
    }

    /// The one of the crew that she looks at, in points of the frame: never so near her head that it would seem a caress.
    fn crew_catches(&self) -> Option<(f32, f32)> {
        const FAR: f32 = 74.0;
        let at = self.crew.catches_her_eye(&self.view).filter(|_| !self.play.is_on())?;
        let k = self.view.k / self.scale as f32;
        let (width, height) = self.window_size();
        let (x, y) = self.as_small(width * 0.5 + at.x * k, height - (at.y - self.view.lens.floor) * k);
        let head = if self.is_big() { SMALL_HEAD } else { self.head };
        let off = glam::Vec2::new(x - head.0, y - head.1);
        let off = off.normalize_or(glam::Vec2::X) * off.length().max(FAR);
        Some((head.0 + off.x, head.1 + off.y))
    }

    /// The frost on the edge she sits on, and the part of her world it takes.
    pub fn draw_frost(&self, out: &mut Vec<props::PropVertex>) -> Option<[f32; 4]> {
        let strip = self.pet.ice().strip(&self.ice_place()).filter(|_| self.view.mix == 0.0)?;
        self.pet.ice().draw(true, &self.ice_place(), motion::library(), out);
        Some(strip)
    }

    fn ice_place(&self) -> ice::Place {
        ice::Place { stand: self.pet.anchor(), floor: stream::Lens::small().floor, k: self.view.k }
    }

    /// Where she stands on the desktop in metres, right and up, and the time of the ice.
    pub fn ice_grain(&self) -> [f32; 3] {
        let (x, y) = self.pet.anchor();
        [x / self.view.k, -y / self.view.k, self.pet.ice().clock]
    }

    pub fn ice_moves(&self) -> bool {
        self.pet.ice().moves() || self.crew.roams()
    }

    pub fn has_ice(&self) -> bool {
        !self.pet.ice().is_empty()
    }

    pub fn is_gliding(&self) -> bool {
        self.stream.moving()
    }

    pub fn view(&self) -> View {
        self.view
    }

    pub fn take_model(&mut self) -> Option<NextModel> {
        self.next_model.take()
    }

    /// Where the cursor pushed the air by her head and how hard, in metres.
    pub fn take_puff(&mut self) -> Option<(glam::Vec3, glam::Vec3)> {
        self.puff.take()
    }

    pub fn logs_frames(&self) -> bool {
        CLI.get().is_some_and(|c| c.frames_file.is_some())
    }

    /// `at,ms since the last one,mode,clip,step ms,drawing ms,manners/busy/program/x`
    pub fn frame_line(&self, at: f64, dt: f32, cost: f32) -> String {
        let snap = self.pet.snapshot();
        let m = self.manners;
        let flags: String = [(m.glass, 'g'), (m.in_the_way, 'w'), (m.calm, 'c'), (m.hide, 'h'), (m.wanted, 'q')].iter().filter(|f| f.0).map(|f| f.1).collect();
        format!("{at:.4},{:.2},{:?},{},{:.2},{cost:.2},{flags}/{}/{}/{}\n", dt * 1000.0, snap.mode, snap.cue.or(self.dance).map_or("", |c| c.clip), self.step_ms, self.told.0, self.told.1, snap.x)
    }

    pub fn take_film(&mut self) -> Vec<(EvaluatedPose, glam::Vec3)> {
        std::mem::take(&mut self.film)
    }

    pub fn take_drift(&mut self) -> glam::Vec3 {
        std::mem::take(&mut self.stream.drift).clamp_length_max(0.12)
    }

    /// Desktop pixels to points of the frame.
    fn in_frame(&self, x: f64, y: f64) -> (f32, f32) {
        let f = self.view.frame;
        (((x - f64::from(f.x)) / self.scale) as f32, ((y - f64::from(f.y)) / self.scale) as f32)
    }

    /// The mode's frame, in points.
    fn window_size(&self) -> (f32, f32) {
        let f = self.view.frame;
        ((f64::from(f.width) / self.scale) as f32, (f64::from(f.height) / self.scale) as f32)
    }

    /// How much larger she is than in the small window.
    fn magnification(&self) -> f32 {
        self.view.k / self.scale as f32 / (PET_WINDOW_HEIGHT / stream::Lens::small().height)
    }

    /// A point of the frame as the small one would have it, relative to her head.
    fn as_small(&self, x: f32, y: f32) -> (f32, f32) {
        if !self.is_big() {
            return (x, y);
        }
        let k = self.magnification();
        ((x - self.head.0) / k + SMALL_HEAD.0, (y - self.head.1) / k + SMALL_HEAD.1)
    }

    fn set_big(&mut self) {
        self.stream.toggle();
        self.card_at = None;
        let (width, lines) = if self.is_big() {
            (BIG_SUBTITLE_ROOM, 2)
        } else {
            self.pet.stand();
            (conversation::SUBTITLE_WIDTH_PT, conversation::SUBTITLE_MAX_LINES)
        };
        self.conv.set_subtitle_room(width, lines);
    }

    /// One step of what moves her on the screen, then the window goes where she is.
    fn glide(&mut self, dt: f32) {
        let at = match self.stream.stage.at {
            Some(at) if self.is_big() => at,
            _ => {
                let (x, y) = self.pet.anchor();
                (x as i32, y as i32)
            }
        };
        if !rune::is_headless() && let Some((_, bounds, work, scale)) = win32::point_monitor(at.0, at.1 - 8) {
            self.screen = Screen { bounds, work, scale };
        }
        let wheel = win32::take_ctrl_wheel();
        if wheel != 0.0 && self.is_big() {
            self.stream.resize(wheel);
        }
        if let Some(mask) = HIT_MASK_SLOT.get().and_then(|m| m.lock().ok()) {
            self.stream.reach = mask.reach;
        }
        let switching = self.is_switching();
        let change = dt / SKATES_SEC;
        self.skates = (self.skates + if self.pet.skates() { change } else { -change }).clamp(0.0, 1.0);
        self.stream.glide(dt, &self.screen);
        if switching && !self.is_switching() && self.is_big() {
            // Off her perch only now: it is where she grew from.
            self.pet.stand();
        }
        if self.stream.gone()
            && let Some(next) = self.next.take()
        {
            self.stream.figure = next.figure;
            self.pet.set_hips(hips_in_points(&next.figure));
            self.blender.free.set_rig(next.figure.rig);
            self.stream.leaving = false;
            self.wardrobe.dressed(&wardrobe::name_of(&next.next.path));
            self.next_model = Some(next.next);
        }
        self.place();
    }

    fn place(&mut self) {
        let (ice, crew) = (if self.has_ice() { self.pet.ice().beyond(&self.ice_place(), self.view.half, self.view.top) } else { [0.0; 4] }, self.crew.beyond());
        self.stream.reach_beyond(std::array::from_fn(|i| ice[i].max(crew[i])));
        self.view = self.stream.view(&self.screen, self.pet.anchor());
        self.scale = self.screen.scale;
        if self.last_canvas != Some(self.view.canvas)
            && let Some(win) = WINDOW_SLOT.get().and_then(|s| s.lock().ok()).and_then(|g| g.clone())
        {
            // Alone among the frames that move the window, the one that brings it back under her has to be shown whole.
            let hop = self.last_canvas.is_some() && !self.is_big() && !self.is_switching();
            self.last_canvas = Some(self.view.canvas);
            win32::place_window(&win, self.view.canvas, hop);
        }
    }

    // ---------------------------------------------------------------------------- characters

    fn refresh_characters(&mut self) {
        self.card.characters = characters::list(&self.root);
    }

    /// `ours`: he chose it here, so the companion hears about it once it is on. `again`: the file changed.
    fn choose(&mut self, stem: &str, ours: bool, again: bool) {
        self.refresh_characters();
        let Some(mut who) = self.card.characters.iter().find(|c| c.stem == stem).cloned() else { return };
        who.path = wardrobe::file(&self.root, stem, self.wardrobe.asked()).unwrap_or(who.path);
        if again || self.card.character != stem {
            self.chosen_here = ours;
            characters::load(who, self.blender.poses().clone());
        }
    }

    /// The next step of a change of clothes, if there is one.
    fn dress(&mut self, dt: f32, free: bool) {
        let seated = self.pet.snapshot().mode == PetMode::Sit;
        if let Some(kind) = self.wardrobe.step(dt, free, seated) {
            self.conv.handle(Incoming::Gesture(kind));
        }
    }

    fn add_character(&mut self, file: &Path) {
        match characters::import(file) {
            Ok(stem) => self.choose(&stem, true, true),
            Err(why) => self.notice(why),
        }
    }

    fn notice(&mut self, words: String) {
        self.card.notice = Some(words);
        self.notice_until = Some(Instant::now() + Duration::from_secs(12));
    }

    fn sync_characters(&mut self, tx: &mut Tx) {
        match characters::take() {
            Some(Ok(loaded)) => {
                self.card.character = loaded.stem.clone();
                config::save_character(&loaded.stem);
                if self.chosen_here {
                    companion::send(protocol::look_line(&loaded.stem));
                }
                self.next = Some(loaded);
                self.stream.leaving = true;
            }
            Some(Err(why)) => self.notice(why),
            None => {}
        }
        if self.notice_until.is_some_and(|t| Instant::now() >= t) {
            (self.card.notice, self.notice_until) = (None, None);
        }
        match card::ASKED.lock().unwrap_or_else(|e| e.into_inner()).take() {
            Some(card::Ask::Character(stem)) => self.choose(&stem, true, false),
            Some(card::Ask::Add) => {
                let options = FileDialogOptions { title: "Escolha um personagem".into(), ..Default::default() }.filter("Personagem VRM", &["vrm"]);
                tx.open_file(options, |s: &mut PetAppState, picked, _| match picked {
                    Ok(Some(file)) => s.add_character(&file),
                    Ok(None) => {}
                    Err(e) => s.notice(format!("Não consegui abrir a janela de arquivos: {e:?}.")),
                });
            }
            Some(card::Ask::Folder) => {
                if let Some(dir) = characters::folder() {
                    let _ = std::process::Command::new("explorer").arg(dir).spawn();
                }
            }
            None => {}
        }
    }

    /// The bubble as a part of the area she is drawn in, for the click-through mask.
    pub fn bubble_rect(&self) -> Option<[f32; 4]> {
        if !self.has_bubble() {
            return None;
        }
        let bottom = self.subtitle().map_or(0.15, |v| subtitle_bubble_height(v.lines.len()) / PET_WINDOW_HEIGHT);
        let (frame, canvas) = (self.view.frame, self.view.canvas);
        let (x, y, w, h) = self.view.region();
        let (left, top) = ((frame.x - canvas.x) as f32 - x, (frame.y - canvas.y) as f32 - y);
        let (fw, fh) = (frame.width as f32, frame.height as f32);
        Some([(left + 0.08 * fw) / w, (top + 0.01 * fh) / h, (left + 0.92 * fw) / w, (top + bottom * fh) / h])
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
        mood: Option<MoodPresentation>,
    ) {
        self.forced_preview = true;
        let eyes_closed = mood.as_ref().is_some_and(|m| m.eyes_closed);
        self.preview_mood = mood;
        self.pet.set_forced_behavior(if pose_name == "cheer" {
            ForcedBehavior::ForceArmsUp
        } else {
            ForcedBehavior::ForceIdle
        });
        self.blender.apply_preview(
            pose_name,
            expr_name,
            eyes_closed,
        );
    }

    fn refresh_live_desktop_environment(&mut self, now_sec: f64) {
        if rune::is_headless() || self.is_big() {
            return;
        }
        if let Some(act) = CLI.get().and_then(|c| c.act.as_deref()) {
            self.pet.set_environment(self.screen.work, self.screen.scale);
            if self.pet.snapshot().mode == PetMode::Idle && now_sec > self.next_act {
                self.next_act = now_sec + 1.0;
                self.act(act);
            }
            return;
        }
        // Periodically refresh per-monitor work area / DPI and sit candidates (4 Hz).
        if !self.drag_active && now_sec - self.last_env_poll_t >= 0.25 {
            self.last_env_poll_t = now_sec;
            let (wa, scale) = (self.floor_of(self.screen), self.screen.scale);
            self.pet.set_environment(wa, scale);
            if let Some(id) = self.pet.tracked_window_id().filter(|_| self.pet.has_frost())
                && let Some((from, to)) = win32::edge_in_sight(id, self.my_pid, self.pet.sit_anchor_center_x())
            {
                // Nor beyond where she can be drawn.
                let c = self.view.canvas;
                self.pet.see_edge(id, from.max(c.x), to.min(c.right()));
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

    /// Looks at what he does and keeps out of the way of it.
    fn mind_him(&mut self, now: f64, dt: f32) {
        let look = match self.pretend {
            Some(look) => look,
            None if rune::is_headless() || CLI.get().is_some_and(|c| c.act.is_some()) => return,
            None => win32::look_at_desktop(),
        };
        self.play.sees(look);
        let (snap, scale) = (self.pet.snapshot(), self.scale as f32);
        let first = self.pet.body_at(0.0);
        let body = move |x: f32| Rect { x: first.x + x as i32, ..first };
        let her = sense::Her {
            body: body(self.pet.floor().0),
            head: (self.view.frame.x as f32 + self.head.0 * scale, self.view.frame.y as f32 + self.head.1 * scale),
            scale,
            free: self.pet.can_move() && !self.is_big() && !self.card_shown && !self.drag_active && self.press_origin_px.is_none() && !self.stream.away && !self.play.is_on(),
            toy: self.play.takes(look.cursor.0, look.cursor.1, scale),
        };
        let before = self.manners;
        self.manners = self.sense.look(now, look, her);
        let m = self.manners;
        if m.wanted && !before.wanted {
            self.conv.handle(Incoming::Gesture(protocol::GestureKind::LeanIn));
        }
        self.pet.set_calm(m.calm);
        if self.making_room {
            self.sense.made_room(now);
            self.making_room = self.pet.is_stepping_aside();
        }
        if m.in_the_way && now >= self.next_move {
            let (here, from, to) = self.pet.floor();
            if let Some(x) = self.sense.room(here, from, to, scale, body) {
                self.pet.step_aside(x);
                self.making_room = true;
            }
            self.next_move = now + 2.5;
        }
        let solid = if m.glass { GLASS } else { 1.0 };
        self.veil += (solid - self.veil) * (1.0 - (-dt * if m.glass { 26.0 } else { 7.0 }).exp());
        if self.elsewhere && !self.stream.away && self.going.is_none() {
            self.going = Some(if self.is_big() { None } else { self.pet.depart() }.unwrap_or(0.0));
        } else if !self.elsewhere && self.going.take().is_some() && !self.stream.away {
            self.pet.stay();
        }
        self.going = self.going.map(|left| left - dt);
        let away = m.hide && !self.beside_film() || self.going.is_some_and(|left| left <= 0.0);
        if away != self.stream.away {
            self.stream.away = away;
            if !away && snap.mode != PetMode::Carried && !self.is_big() {
                self.pet.arrive();
            }
        }
        self.tell_brain(now);
    }

    fn tell_brain(&mut self, now: f64) {
        if self.sense.is_typing(now) {
            self.typed_at = now;
        }
        for notice in self.sense.notices() {
            companion::send(match notice {
                sense::Notice::Back { minutes } => protocol::notice_line("back", minutes, ""),
                sense::Notice::LongWork { minutes } => protocol::notice_line("long_work", minutes, ""),
            });
        }
        if now < self.next_pc || rune::is_headless() {
            return;
        }
        self.next_pc = now + 5.0;
        // Asking Windows may take a while: never on the thread that draws her.
        let slot = self.pc.clone();
        std::thread::spawn(move || {
            let Ok(mut pc) = slot.lock() else { return };
            pc.look();
        });
        let Ok(mut pc) = self.pc.try_lock() else { return };
        for line in pc.lines.drain(..) {
            companion::send(line);
        }
        let busy = if pc.call { "call" } else if pc.game && !pc.gone { "game" } else if self.manners.hide && !pc.gone { "full" } else if pc.away { "away" } else if now - self.typed_at < 12.0 { "typing" } else { "" };
        let told = (busy, pc.app.clone(), pc.music.clone(), sofa::watching());
        drop(pc);
        if told != self.told {
            companion::stand(protocol::sense_line(told.0, &told.1, &told.2, told.3.as_ref()));
            self.told = told;
        }
    }

    /// He watches a film that fills this screen, and she is with him.
    fn beside_film(&self) -> bool {
        sofa::scene().is_some_and(|s| s.full && s.sits() && s.rect == self.screen.bounds)
    }

    /// Her seat by the film, and where she looks from it.
    fn watch_with_him(&mut self, dt: f32) {
        let scene = sofa::scene().filter(|_| !self.stream.away && self.going.is_none() && !self.pet.is_paused());
        if scene.is_none() && self.watches.is_none() && !self.pet.on_seat() {
            return;
        }
        let (big, scale) = (self.is_big() || self.is_switching(), self.scale as f32);
        let screen = Screen { work: self.floor_of(self.screen), ..self.screen };
        // On the edge of a window she already has a good place.
        let perched = self.pet.tracked_window_id().is_some() && !self.pet.on_seat();
        let seat = scene.filter(|_| !big && !perched && !self.drag_active);
        let seat = self.couch.seat(seat, &screen, self.pet.anchor().0, win32::cursor_position_px().filter(|_| !rune::is_headless()));
        self.pet.set_seat(seat);
        let head = (self.view.frame.x as f32 + self.head.0 * scale, self.view.frame.y as f32 + self.head.1 * scale);
        self.watches = self.couch.step(dt, scene, head, scale, self.conv.speaking() || self.conv.listening(), self.pet.on_seat());
        sofa::stands(if scene.is_some() { self.pet.body_at(self.pet.floor().0) } else { Rect::default() });
    }

    /// The lowest she can stand: under a film that fills the screen there is no taskbar.
    fn floor_of(&self, screen: Screen) -> Rect {
        if self.beside_film() { screen.bounds } else { screen.work }
    }

    pub fn veil(&self) -> f32 {
        self.veil
    }

    fn act(&mut self, what: &'static str) {
        let part: Vec<&'static str> = what.split(' ').collect();
        let edge = |i: usize| part.get(i).and_then(|v| v.parse().ok()).unwrap_or(600);
        let middle = (self.screen.work.x + self.screen.work.width / 2) as f32;
        match part[0] {
            "climb" => self.pet.show_climb(part.get(1).copied().unwrap_or("side"), middle, edge(2), part.get(3).and_then(|v| v.parse().ok()).unwrap_or(-200)),
            "dance" if self.pretend_beat.is_none() => {
                let period = 60.0 / part.get(1).and_then(|v| v.parse::<f32>().ok()).unwrap_or(120.0);
                self.pretend_beat = Some(beat::Beat { at: Instant::now(), period });
            }
            "fall" => {
                let why = match part.get(1) { Some(&"hop") => stunt::Cause::Hop, Some(&"gone") => stunt::Cause::Gone, _ => stunt::Cause::Dropped };
                self.pet.show_fall(why, part.get(2).copied().unwrap_or("air_flail"), part.get(3).copied().unwrap_or("land_sit"), middle, edge(4));
            }
            _ => {}
        }
    }

    fn step_animation(&mut self, dt_sec: f32, now_sec: f64) -> bool {
        if self.forced_preview {
            return false;
        }

        // While she is not here nothing of her moves: she would drag her window about, with what is drawn on it.
        if !self.stream.away && self.going.is_none() {
            self.refresh_live_desktop_environment(now_sec);
        }
        self.mind_him(now_sec, dt_sec);
        self.watch_with_him(dt_sec);
        self.step_show(dt_sec);
        self.step_aim(dt_sec);
        self.step_play(dt_sec, now_sec);
        if self.sense_desktop && !rune::is_headless() && now_sec >= self.next_sense_t {
            self.next_sense_t = now_sec + 1.0;
            self.idle_and_hour = win32::local_idle_and_hour();
            self.ambient_drowsiness = self.idle_and_hour
                .filter(|_| self.watches.is_none())
                .map_or(0.0, |(idle, hour)| idle_drowsiness(idle, hour));
        }

        // Poll local JSON harness state file every 500 ms (skips disk read when unchanged).
        if now_sec - self.last_harness_poll_t >= 0.5 {
            self.last_harness_poll_t = now_sec;
            if !rune::is_headless() {
                self.pacer.set_refresh(win32::refresh().map(|(period, ago)| Refresh { period, at: now_sec - ago }));
            }
            let _ = self.harness.poll();
        }
        if self.stream.absent() {
            self.conv.leave();
            CONV_ACTIVE.store(false, Ordering::Relaxed);
            self.glide(dt_sec);
            // His clicks go through where she was.
            let snap = self.pet.snapshot();
            self.update_cursor_interactions(dt_sec, snap);
            return false;
        }

        if let Some(mouth) = audio::mouth() {
            self.conv.handle(Incoming::Mouth(mouth));
        }
        let free = matches!(self.pet.snapshot().mode, PetMode::Idle | PetMode::Sit) && (self.blender.at_ease() || self.hugs()) && !self.play.is_on() && !self.conv.is_active() && !self.card_shown && !self.drag_active && !self.pet.is_paused() && !self.manners.calm && !self.stream.away && self.watches.is_none();
        let present = self.idle_and_hour.is_none_or(|(idle, _)| idle < 60);
        if let Some(kind) = self.moments.step(dt_sec, free, present, self.idle_and_hour.map(|x| x.1)) {
            self.conv.handle(Incoming::Gesture(kind));
        }
        self.dress(dt_sec, free);
        let (mic, level, silent) = self.pretend_mic.unwrap_or_else(|| (audio::mic(), audio::level(), audio::silent()));
        self.ear.step(dt_sec, &ear::Now { mic, level, silent, listening: self.conv.listening(), thinking: self.conv.thinking(), speaking: self.conv.speaking() || audio::mouth().is_some() });
        self.conv.hears = self.ear.hears();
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
        if mood_override.is_some_and(|m| m.0 == HarnessMood::Sleep) {
            self.pet.tire();
        }
        // In his hand or in the air she is not at work.
        let mood_override = mood_override.filter(|m| {
            m.0 != HarnessMood::Sleep && !self.pet.in_bed() && !matches!(self.pet.snapshot().mode, PetMode::Carried | PetMode::Fall | PetMode::Land | PetMode::Climb)
        });
        let big = self.is_big();
        let feeling = Feeling {
            mood: self.conv.frame().emotion,
            working: self.board_mood.as_ref().is_some_and(|m| m.mood == HarnessMood::Working),
            drowsy: self.ambient_drowsiness > 0.4,
            night: self.idle_and_hour.is_some_and(|(_, hour)| !(6..23).contains(&hour)),
        };
        self.pet.set_feeling(feeling);
        self.pet.set_hold(mood_override.is_some() || talking || self.card_shown || big || self.moments.eager() || self.crew.wants_her() || self.dancing || self.show.is_some() || self.play.is_on() || (self.blender.free.is_playing() && !self.hugs()));
        let mut snap = self.pet.step(dt_sec);
        let at_ease = matches!(snap.mode, PetMode::Idle | PetMode::Sit) && snap.cue.is_none() && mood_override.is_none() && !talking && !big && !self.card_shown && !self.drag_active && !self.manners.calm && !self.stream.away && self.show.is_none() && !self.blender.free.is_playing();
        let dance = self.dancer.step(dt_sec, self.pretend_beat.or_else(beat::now), at_ease, snap.mode == PetMode::Sit);
        self.dancing = dance.is_some() && snap.mode == PetMode::Idle;
        self.dance = dance;
        snap.cue = snap.cue.or(dance);

        self.note_sec = (self.note_sec - dt_sec).max(0.0);
        self.bubble_sec = (self.bubble_sec + dt_sec) % 11_000.0;
        self.glide(dt_sec);
        self.step_crew(dt_sec, free);
        if big || self.is_switching() {
            self.stream.step(dt_sec, win32::cursor_position_px(), self.conv.speaking(), self.conv.loudness());
            let lively = talking || self.blender.busy() || self.is_gliding() || self.ear.moves() || self.drag_active || snap.mode != PetMode::Idle || mood_override.is_some()
                || self.delight.petting_intensity > 0.01 || !self.delight.sparkles.is_empty();
            self.pacer.set_pace(if lively { TARGET_FPS } else { BIG_IDLE_FPS }, self.is_gliding());
        } else {
            // The same pace until all of her is still, her hair too: a slower one while she moves is seen as a stutter.
            let moving = !matches!(snap.mode, PetMode::Idle | PetMode::Sit | PetMode::Sleep) || self.blender.busy() || talking || self.dance.is_some() || self.ice_moves() || self.skates % 1.0 != 0.0 || self.ear.moves() || self.play.moves();
            self.lively_sec = if moving { LIVELY_SEC } else { self.lively_sec - dt_sec };
            self.pacer.set_pace(if snap.mode == PetMode::Fall || self.play.is_fast() { FAST_FPS } else { TARGET_FPS }, self.lively_sec > 0.0);
        }
        let mix = self.stream.mix();
        self.blender.set_stream((mix > 0.0).then(|| self.stream.offsets().scaled(mix)));
        if self.card_shown {
            self.place_card();
        }
        let pat_triggered = self.update_cursor_interactions(dt_sec, snap);
        if pat_triggered {
            self.pet.on_petting();
            snap = self.pet.snapshot();
            companion::send_poke(PokeKind::Pat);
            if !self.conv.is_active()
                && let Some(kind) = self.moments.poke()
            {
                self.conv.handle(Incoming::Gesture(kind));
            }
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
            && !matches!(snap.mode, PetMode::Fall | PetMode::Climb)
            && self.blender.free.eyes().is_none();
        let film = self.watches.filter(|_| !eyes_closed && !matches!(snap.mode, PetMode::Walk | PetMode::Climb | PetMode::Fall | PetMode::Carried) && self.delight.cursor_proximity < 0.25);

        self.blender.step(BlenderInput {
            dt_sec,
            target_pose,
            target_expression: target_expr,
            walking: snap.walking,
            cue: snap.cue,
            facing: snap.facing,
            narrow: self.pet.on_seat(),
            turn: film.map_or(0.0, |f| f.turn),
            eyes_closed,
            carry_sway: snap.swing,
            head_yaw: film.map_or(if gaze_active { self.delight.head_yaw } else { 0.0 }, |f| f.head[1]),
            head_pitch: film.map_or(if gaze_active { self.delight.head_pitch } else { 0.0 }, |f| f.head[0]),
            neck_yaw: film.map_or(if gaze_active { self.delight.neck_yaw } else { 0.0 }, |f| f.neck[1]),
            neck_pitch: film.map_or(if gaze_active { self.delight.neck_pitch } else { 0.0 }, |f| f.neck[0]),
            chest_yaw: if gaze_active { self.delight.chest_yaw } else { 0.0 },
            eyes: if let Some(f) = film { f.eyes } else if gaze_active { self.delight.eyes } else { self.blender.free.eyes().unwrap_or_default() },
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
            if let Some(at) = self.crew_catches() {
                self.delight.update(dt_sec, Some(at), self.head, true);
            }
            return false;
        }
        let win_opt = WINDOW_SLOT
            .get()
            .and_then(|s| s.lock().ok())
            .and_then(|g| g.clone());
        let Some(win) = win_opt else { return false };

        // Through her, as if she were not there.
        let cursor_px = win32::cursor_position_px().filter(|_| !self.manners.glass && !self.stream.away);
        let (rx, ry, rw, rh) = self.view.region();
        let canvas = self.view.canvas;

        let mut cursor_norm = None;
        let mut cursor_rel_logical = None;
        if let Some((cx, cy)) = cursor_px {
            let nx = (cx - canvas.x) as f32 - rx;
            let ny = (cy - canvas.y) as f32 - ry;
            let (nx, ny) = (nx / rw, ny / rh);
            cursor_rel_logical = Some(self.in_frame(f64::from(cx), f64::from(cy)));
            if (0.0..=1.0).contains(&nx) && (0.0..=1.0).contains(&ny) {
                cursor_norm = Some((nx, ny));
            }
        }

        let mask = HIT_MASK_SLOT
            .get()
            .and_then(|m| m.lock().ok())
            .map(|g| g.clone())
            .unwrap_or_default();

        let (left, top) = (f64::from(canvas.x) + f64::from(self.view.stand.0), f64::from(canvas.y) + f64::from(self.view.stand.1));
        let on_her_plane = cursor_px.map(|(x, y)| glam::Vec2::new((f64::from(x) - left) as f32, (top - f64::from(y)) as f32) / self.view.k + glam::Vec2::Y * self.view.lens.floor);
        self.crew.point(on_her_plane, &self.view);

        // A failed platform update leaves the applied state unchanged and is retried next frame.
        let keep_capture = self.drag_active || self.press_origin_px.is_some() || self.crew.is_pointed() || cursor_px.is_some_and(|(x, y)| self.play.takes(x, y, self.scale as f32));
        let _ = self
            .click_through
            .apply(cursor_norm, keep_capture, &mask, |desired| {
                win.set_click_through(desired)
            });

        let head_norm = mask
            .head_center()
            .unwrap_or(glam::Vec2::new(0.5, 0.30));
        self.head = self.in_frame(
            f64::from(canvas.x) + f64::from(rx + head_norm.x * rw),
            f64::from(canvas.y) + f64::from(ry + head_norm.y * rh),
        );
        let passing = cursor_rel_logical.map(|(x, y)| glam::Vec2::new(x - self.head.0, self.head.1 - y) * self.scale as f32 / self.view.k);
        if let (Some(now), Some(before)) = (passing, self.passing)
            && now.length() < PUFF_NEAR
            && dt_sec > 0.0
            && now.distance_squared(before) > 1e-6
        {
            let speed = ((now - before) / dt_sec * 0.13).clamp_length_max(0.55);
            self.puff = Some((now.extend(0.0), speed.extend(-0.3 * speed.length())));
        }
        self.passing = passing;
        let head_center_px = if self.is_big() { SMALL_HEAD } else { self.head };
        let cursor_rel_logical = cursor_rel_logical
            .filter(|_| !self.is_big() || self.stream.watches())
            .map(|(x, y)| self.as_small(x, y));
        let cursor_rel_logical = self.crew_catches().or(cursor_rel_logical);
        let harness_sleeping = self
            .active_mood()
            .is_some_and(|m| m.mood == HarnessMood::Sleep);
        // Allow cursor gaze & slow-stroke petting (including waking local idle sleep).
        let allow_interact =
            !snap.walking && !harness_sleeping && !self.drag_active && snap.mode != PetMode::Fall && !self.play.is_on();
        self.delight
            .update(dt_sec, cursor_rel_logical, head_center_px, allow_interact)
    }

    fn take_messages(&mut self) {
        for msg in companion::drain() {
            self.take_message(msg);
        }
    }

    fn take_message(&mut self, msg: Incoming) {
        match &msg {
            Incoming::Say { text, .. } => {
                self.card.said = text.clone();
                self.card.heard = None;
            }
            Incoming::Heard(text) => {
                self.card.heard = Some(text.clone());
                // Called by her name, she comes.
                if text.to_lowercase().contains("rika") {
                    self.come_to_cursor();
                }
            }
            Incoming::Board(board) => {
                if waiting(board) > self.card.board.as_ref().map_or(0, waiting) {
                    self.note_sec = NOTE_SEC;
                }
                if !board.said.is_empty() && self.card.board.as_ref().is_none_or(|b| b.said != board.said) {
                    self.card.said = board.said.clone();
                }
                self.set_board_mood(board_mood(board));
                self.moments.board(board);
                self.card.board = Some(board.clone());
            }
            Incoming::Crew(all) => if self.crew.tell(all.clone()) {
                self.moments.leave_to_crew();
            },
            Incoming::Acted { id, ok, text } => {
                if let Some(card) = CARD.get() {
                    let (id, ok, text) = (id.clone(), *ok, text.clone());
                    card.update(move |c, _| c.acted(&id, ok, text));
                }
            }
            Incoming::Look(stem) => self.choose(stem, false, false),
            Incoming::Outfit(name) => {
                let who = self.card.character.clone();
                let own = characters::list(&self.root).into_iter().find(|c| c.stem == who).map(|c| c.path);
                self.wardrobe.want(name, wardrobe::file(&self.root, &who, name), own);
            }
            Incoming::Open(url) => {
                // Only what the board itself offers, and only the web.
                let known = self.card.board.as_ref().is_some_and(|b| b.panel == *url || b.links.iter().any(|l| l.url == *url));
                if known && (url.starts_with("https://") || url.starts_with("http://")) {
                    self.open_url = Some(url.clone());
                }
            }
            Incoming::Move(way) if !self.stream.away && !self.pet.is_paused() && !self.play.is_on() => self.play(way.clone()),
            Incoming::Show { id, to, how } => {
                self.end_play();
                self.show(*id, to.clone(), *how);
                if self.elsewhere || self.stream.away || self.pet.is_paused() {
                    self.end_show("não estou na tela");
                }
            }
            Incoming::Stop => {
                self.end_show("parada");
                self.blender.free.end();
            }
            Incoming::Glance(id, film) => eyes::ask(*id, *film),
            Incoming::Watch { sit } => sofa::set_sits(*sit),
            Incoming::Sound(id, order) => sound::obey(*id, *order),
            Incoming::Launch(id, what) => launch::obey(*id, what.clone()),
            Incoming::Trick(id, what) => {
                self.end_show("outro pedido");
                if *what != pet_state::Trick::Snowball {
                    self.end_play();
                }
                let done = match () {
                    _ if self.elsewhere || self.stream.away => Err("fora da tela"),
                    _ if self.is_big() || self.is_switching() => Err("no modo grande"),
                    _ if *what == pet_state::Trick::Snowball => self.play_ball(),
                    _ => self.pet.trick(*what),
                };
                companion::send(done.map_or_else(|why| protocol::did_not_line(*id, why), |()| protocol::did_line(*id, true)));
            }
            Incoming::File(id, what) => self.run_errand(*id, *what),
            Incoming::Hush(seconds) => self.play.hushed = *seconds,
            Incoming::Attend(seconds) => self.ear.attend(*seconds),
            Incoming::Home { here } => {
                self.elsewhere = !here;
                // Her card goes with her.
                if !here && CARD_OPEN.load(Ordering::Relaxed) {
                    self.toggle_card();
                }
            }
            Incoming::Lost => {
                self.end_show("");
                self.blender.free.end();
                self.elsewhere = false;
                self.told = ("", String::new(), String::new(), None);
                self.set_board_mood(None);
                self.crew.lost();
                self.card.board = None;
            }
            _ => {}
        }
        // What she says and does in the panel is not done again here.
        if !self.pet.is_paused() && (!self.stream.away || matches!(msg, Incoming::State { .. })) {
            self.conv.handle(msg);
        }
    }

    /// Running, to where he is on this screen.
    fn come_to_cursor(&mut self) {
        if !self.is_big()
            && !self.stream.away
            && let Some((x, y)) = win32::cursor_position_px()
            && win32::point_monitor(x, y).is_some_and(|m| m.2 == self.pet.work_area())
        {
            self.pet.come_to(x as f32);
        }
    }

    fn set_board_mood(&mut self, mood: Option<MoodPresentation>) {
        if mood.as_ref().map(|m| &m.bubble_text) != self.board_mood.as_ref().map(|m| &m.bubble_text) {
            self.bubble_sec = 0.0;
        }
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
        keys::HANDS.store(self.hands().is_some(), Ordering::Relaxed);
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
        let her = self.view.frame;
        let Some((monitor, bounds, work, scale)) = win32::point_monitor(her.x + her.width / 2, her.bottom() - 8) else { return };
        let height = CARD_HEIGHT.min((f64::from(work.height) / scale) as f32);
        let (w, h) = (scaled_px(CARD_WIDTH, scale), scaled_px(height, scale));
        // Over the empty margin of her frame.
        let margin = her.width * if self.is_big() { 14 } else { 26 } / 100;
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
        let mut pose = self.blender.evaluate(self.forced_preview && !self.preview_motion);
        let snap = self.pet.snapshot();
        pose.tilt = snap.swing * (1.0 - self.view.mix);
        pose.floor = if self.pet.in_bed() {
            self.edge()
        } else {
            (snap.mode == PetMode::Land && snap.surface == pet_state::Surface::Taskbar).then_some(0.0)
        };
        pose.pivot = glam::Vec2::new(snap.hand.0, snap.hand.1) / self.view.k + glam::Vec2::new(0.0, self.view.lens.floor);
        if snap.slope != 0.0 {
            (pose.tilt, pose.pivot) = (snap.slope * 0.85 * (1.0 - self.view.mix), glam::Vec2::ZERO);
        }
        pose
    }
}

fn waiting(board: &Board) -> u32 {
    board.pending.max(board.todo.len() as u32)
}

fn hips_in_points(figure: &Figure) -> f32 {
    figure.hips * PET_WINDOW_HEIGHT / stream::Lens::small().height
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
    eyes: bool,
}

fn tray_menu(s: TrayState) -> Vec<TrayItem> {
    vec![
        TrayItem::action("mic", if s.mic { "Fechar o microfone" } else { "Falar com a Rika" }),
        TrayItem::action("panel", "Abrir painel").enabled(s.panel),
        TrayItem::action("mute", if s.muted { "Ligar voz" } else { "Silenciar voz" }),
        TrayItem::action("eyes", if s.eyes { "Não olhar a tela" } else { "Deixar olhar a tela" }),
        TrayItem::action("character", "Trocar personagem"),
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

/// The one he chose, else Neve, else whatever loads.
fn first_character(root: &Path, poses: &poses::PoseMap) -> (Character, vrm::VrmModel, Figure) {
    let mut all = characters::list(root);
    let outfit = std::env::var("RIKA_OUTFIT").ok().or_else(config::outfit).unwrap_or_default();
    let wanted = [std::env::var("RIKA_CHARACTER").ok(), config::character(), Some("neve".into())];
    all.sort_by_key(|c| wanted.iter().position(|w| w.as_deref() == Some(c.stem.as_str())).unwrap_or(wanted.len()));
    all.into_iter()
        .flat_map(|c| [wardrobe::file(root, &c.stem, &outfit), Some(c.path.clone())].into_iter().flatten().map(move |path| Character { path, ..c.clone() }))
        .find_map(|c| {
            let read = characters::read(&c.path, poses).inspect_err(|why| eprintln!("{}: {why}", c.path.display())).ok()?;
            Some((c, read.0, read.1))
        })
        .expect("no character to show in models/")
}

fn parse_cli() -> CliConfig {
    let mut forced_behavior = ForcedBehavior::Auto;
    let mut sit_first = false;
    let mut state_file = None;
    let mut measure_secs = None;
    let mut stay_open_ms = None;
    let mut stats_file = None;
    let mut frames_file = None;
    let mut act = None;
    let mut companion_addr = Some(config::companion().unwrap_or_else(|| companion::DEFAULT_ADDR.to_string()));
    let mut companion_replay = None;
    let mut rune_args = Vec::new();
    let mut test_instance = false;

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
            "--test-instance" => test_instance = true,
            "--frames-file" => frames_file = args.next().map(PathBuf::from),
            "--act" => act = args.next(),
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
        frames_file,
        act,
        companion_addr,
        companion_replay,
        test_instance,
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
    if let Some(path) = CLI.get().and_then(|c| c.frames_file.as_ref()) {
        let _ = std::fs::write(path, metrics.frames.concat());
    }
}

fn setup(s: &mut PetAppState, waker: Waker) {
    if rune::is_headless() {
        return;
    }

    let _ = SHOW_WAKER.set(waker.clone());
    s.refresh_characters();
    if s.is_big() {
        s.conv.set_subtitle_room(BIG_SUBTITLE_ROOM, 2);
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
            eyes::start();
            beat::start();
            if config::mic_open() {
                audio::open_mic(true);
            }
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
                TrayEvent::Menu(id) if id == "eyes" => eyes::set_open(!eyes::open()),
                TrayEvent::Menu(id) if id == "mode" => s.set_big(),
                TrayEvent::Menu(id) if id == "character" => {
                    let all = &s.card.characters;
                    let next = all.iter().position(|c| c.stem == s.card.character).map_or(0, |i| (i + 1) % all.len());
                    if let Some(stem) = all.get(next).map(|c| c.stem.clone()) {
                        s.choose(&stem, true, false);
                    }
                }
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
    s.sync_characters(tx);
    s.sync_card();
    if SHOW_ASKED.swap(false, Ordering::Relaxed) {
        // He started the program again: here she is.
        s.pet.set_paused(false);
        s.pacer.reset();
        s.pet.on_double_click();
    }
    if let Some(url) = s.open_url.take() {
        if CLI.get().is_some_and(|c| c.test_instance) {
            // A test never opens a page in his browser.
            eprintln!("open {url}");
        } else {
            let _ = tx.open_url(&url);
        }
    }
    let tray_state = TrayState {
        paused: s.pet.is_paused(),
        mic: audio::mic() == audio::Mic::On,
        muted: audio::muted(),
        eyes: eyes::open(),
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
            let began = std::time::Instant::now();
            if s.step_animation(dt_sec, t) {
                changed = true;
            }
            if s.stream.absent() {
                // The last frame already took her off the screen.
                let drawn = std::mem::replace(&mut s.drawn_away, true);
                tx.wake_after(Duration::from_millis(120));
                return !drawn;
            }
            s.drawn_away = false;
            s.step_ms = began.elapsed().as_secs_f32() * 1000.0;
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
    // It fades by its colours: this window does not draw a see-through group.
    let fade = view.opacity;
    let ink = Color { r: 0.09, g: 0.11, b: 0.15, a: fade };
    let paper = Color { r: 0.99, g: 0.99, b: 1.0, a: 0.96 * fade };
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
        .border(1.2, rgb_u8(accent, 0.75 * fade))
        .shadow(2.0, 8.0, Color { r: 0.0, g: 0.0, b: 0.0, a: 0.16 * fade })
        .child(lines);
    let tail = el()
        .key("subtitle-tail")
        .size(8.0, SUBTITLE_TAIL_PT)
        .radius(2.5)
        .fill(paper)
        .border(1.0, rgb_u8(accent, 0.6 * fade));
    col()
        .key("subtitle-wrap")
        .w_full()
        .items_center()
        .pt(SUBTITLE_TOP_PAD)
        .gap(SUBTITLE_TAIL_GAP)
        .child(pill)
        .child(tail)
}

/// One short line, whatever happens: what she works on, or what waits for him, in turns with what is being done for it at
/// this moment. `clock` turns them; `lively` makes the dot breathe.
fn work_bubble(words: &str, detail: &str, accent: [u8; 3], clock: f32, lively: bool) -> El {
    const WORDS_SEC: f32 = 7.0;
    const DETAIL_SEC: f32 = 4.0;
    let t = clock % (WORDS_SEC + DETAIL_SEC);
    let (says, age, left) = if detail.is_empty() { (words, 1.0, 1.0) } else if t < WORDS_SEC { (words, t, WORDS_SEC - t) } else { (detail, t - WORDS_SEC, WORDS_SEC + DETAIL_SEC - t) };
    let seen = (age.min(left) / 0.22).clamp(0.0, 1.0);
    let breath = if lively { 0.55 + 0.45 * (clock * 3.2).sin() } else { 1.0 };
    let paper = Color { r: 0.99, g: 0.99, b: 1.0, a: 0.95 };
    let label = text(says.to_string()).key("bubble-text").font(TextStyle::new(11.0, 600.0)).color(Color { r: 0.09, g: 0.11, b: 0.15, a: seen }).max_w(BUBBLE_ROOM).truncate();
    let dot = el().key("bubble-dot").size(6.0, 6.0).radius(3.0).fill(rgb_u8(accent, breath));
    let pill = row().key("speech-bubble").center().gap(6.0).px(9.0).py(4.0).radius(11.0).fill(paper).border(1.2, rgb_u8(accent, 0.75)).child(dot).child(label);
    let tail = el().key("bubble-tail").size(8.0, 5.0).radius(2.5).fill(paper).border(1.0, rgb_u8(accent, 0.6));
    col().key("bubble-wrap").w_full().items_center().pt(4.0).gap(2.0).child(pill).child(tail)
}

/// The same for the big mode, where her words go.
fn big_label(words: &str, accent: [u8; 3], width: f32, height: f32) -> El {
    let font = (height * 0.026).max(12.0);
    let paper = Color { r: 0.99, g: 0.99, b: 1.0, a: 0.95 };
    let label = text(words.to_string()).font(TextStyle::new(font, 600.0)).color(Color { r: 0.09, g: 0.11, b: 0.15, a: 1.0 }).max_w(width * 0.8).truncate();
    let dot = el().key("crew-dot").size(font * 0.55, font * 0.55).radius(font * 0.3).fill(rgb_u8(accent, 1.0));
    let pill = row().key("crew-pill").center().gap(font * 0.5).px(font * 0.8).py(font * 0.35).radius(font).fill(paper).border(1.5, rgb_u8(accent, 0.75)).child(dot).child(label);
    col().key("crew-wrap").absolute(0.0, height * 0.88).w(width).items_center().child(pill)
}

/// As wide as the words of the bubble get.
const BUBBLE_ROOM: f32 = 178.0;

fn rgb_u8(c: [u8; 3], a: f32) -> Color {
    Color {
        r: c[0] as f32 / 255.0,
        g: c[1] as f32 / 255.0,
        b: c[2] as f32 / 255.0,
        a,
    }
}

fn view(s: &PetAppState, _cx: &mut Cx<PetAppState>) -> El {
    let mut root = el();
    let mut window = el()
        .key("pet-surface")
        .w_full()
        .h_full()
        .on_drop_files(|s: &mut PetAppState, files, _| match files {
            [one] if one.extension().is_some_and(|e| e.eq_ignore_ascii_case("vrm")) => {
                s.sees_file(false);
                s.add_character(one);
            }
            _ => s.give_file(files),
        })
        .on_drop_hover(|s: &mut PetAppState, over, _| s.sees_file(over))
        .on_drag(|s: &mut PetAppState, d, tx| {
            let [wx, wy] = d.window_point();
            match d.phase {
                Phase::Down => {
                    let Some((sx, sy)) = d.screen_point() else {
                        return;
                    };
                    if s.take_ball(sx as f32, sy as f32) {
                        return;
                    }
                    s.press_origin_px = Some((sx as f32, sy as f32));
                    s.press_window_pt = Some((wx, wy));
                    s.drag_active = false;
                }
                Phase::Move if s.play.has_him() => return,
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
                            if s.is_big() {
                                s.stream.grab(ox as i32, oy as i32, s.view.frame);
                            } else {
                                s.pet.start_drag(ox, oy);
                            }
                            companion::send_poke(PokeKind::Drag);
                        }
                    }
                    if s.drag_active && s.is_big() {
                        s.stream.drag(sx, sy);
                    } else if s.drag_active {
                        let (wa, scale) = win32::monitor_work_area_and_scale_at(
                            px.round() as i32,
                            py.round() as i32,
                        );
                        if wa != s.pet.work_area() || (scale - s.scale).abs() > 1e-4 {
                            s.scale = scale;
                            s.pet.set_environment(wa, scale);
                        }
                        s.pet.move_drag(px, py);
                    }
                }
                Phase::Up if s.throw_ball() => return,
                Phase::Up => {
                    let was_drag = s.drag_active;
                    let press_pt = s.press_window_pt.take();
                    s.press_origin_px = None;
                    s.drag_active = false;
                    if was_drag && s.is_big() {
                        s.stream.drop();
                        companion::send_poke(PokeKind::Drop);
                        s.moments.dropped();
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
                        s.moments.dropped();
                        tx.wake_after(Duration::from_millis(16));
                    } else if !d.cancelled() && let Some(id) = s.crew.tap() {
                        companion::send(protocol::crewtap_line(&id));
                    } else if !d.cancelled() && d.clicks == 1 {
                        let (lx, ly) = press_pt.unwrap_or((wx, wy));
                        // Points of the window to the drawing's area and to the frame.
                        let (px, py) = (lx * s.scale as f32, ly * s.scale as f32);
                        let (rx, ry, rw, rh) = s.view.region();
                        let nx = ((px - rx) / rw).clamp(0.0, 1.0);
                        let ny = ((py - ry) / rh).clamp(0.0, 1.0);
                        let canvas = s.view.canvas;
                        let (lx, ly) = s.in_frame(f64::from(canvas.x) + f64::from(px), f64::from(canvas.y) + f64::from(py));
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
            s.place();
        })
        .on_double_press_tx(|s: &mut PetAppState, tx| {
            if s.play.is_on() {
                return;
            }
            // A slow second click may have opened the card already: undo it.
            if s.card_click.take().is_none() && s.card_toggled.is_some_and(|t| t.elapsed() < DOUBLE_CLICK * 2) {
                s.toggle_card();
            }
            s.pet.on_double_click();
            companion::send_poke(PokeKind::Double);
            s.delight.trigger_pat_burst(PET_WINDOW_WIDTH * 0.5, 62.0);
            tx.wake_after(Duration::from_millis(16));
        });

    // What is drawn around her comes and goes with her.
    if s.view.presence <= 0.0 {
        return window;
    }
    // Live subtitles of the companion, then (only when it is silent) the harness mood bubble,
    // both rendered natively by Rune's SDF + Parley engine above the head.
    let (width, height) = s.window_size();
    if s.is_switching() {
        // Between the two modes she goes alone.
    } else if s.is_big() {
        // In the place of her words, until there are some.
        root = match (s.subtitle(), s.ear.bubble((height * 0.027 / 11.5).max(1.4))) {
            (Some(sub), _) => root.child(big_subtitle(&sub, width, height)),
            (None, _) if let Some((words, color)) = s.crew.label() => root.child(big_label(&words, color, width, height)),
            (None, Some(ear)) => root.child(col().key("ear-wrap").absolute(0.0, height * 0.87).w(width).items_center().child(ear)),
            _ => root,
        };
    } else if let Some(sub) = s.subtitle() {
        root = root.child(subtitle_bubble(&sub));
    } else if let Some(ear) = s.ear.bubble(1.0) {
        root = root.child(col().key("ear-wrap").w_full().items_center().pt(8.0).child(ear));
    } else if let Some((words, color)) = s.crew.label() {
        root = root.child(work_bubble(&words, "", color, 1.0, false));
    } else if let Some((msg, detail, accent)) = s.bubble_text() {
        root = root.child(work_bubble(msg, detail, accent, s.bubble_sec, s.active_mood().is_some_and(|m| m.mood == HarnessMood::Working)));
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
    if let Some(notice) = &s.card.notice {
        chips = chips.child(chip("notice", notice.clone(), font, width - 12.0, false));
    }
    root = root.child(chips.absolute(0.0, if s.is_big() { height * 0.012 } else { height - 26.0 }));

    // Whether she hears him, always in the same place by her head.
    let k = if s.is_big() { (height / 300.0).clamp(1.8, 3.2) } else { 1.0 };
    if let Some(mark) = s.ear.mark(k).filter(|_| !s.is_switching()) {
        let (x, y) = if s.is_big() { (width * 0.74, height * 0.32) } else { (width - 72.0, 60.0) };
        root = root.child(mark.absolute(x, y));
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

    // How many times the ball went from hand to hand, and the file she holds, which he can take out of her arms.
    let place = |x: f32, y: f32| ((x - s.view.canvas.x as f32) / s.scale as f32, (y - s.view.canvas.y as f32) / s.scale as f32);
    if let Some((n, at, light)) = s.rally_mark() {
        let ((x, y), size) = (place(at.0, at.1), 19.0 + 1.2 * n.min(10) as f32);
        for (dx, dy, color) in [(1.2, 1.4, Color { r: 0.03, g: 0.10, b: 0.30, a: 0.75 * light }), (-0.8, -0.8, Color { r: 0.03, g: 0.10, b: 0.30, a: 0.5 * light }), (0.0, 0.0, Color { r: 0.72, g: 0.93, b: 1.0, a: light })] {
            window = window.child(row().key(format!("rally-{dx}")).absolute(x - 40.0 + dx, y - 14.0 + dy).size(80.0, 28.0).center().child(text(format!("x{n}")).font(TextStyle::new(size, 800.0)).color(color)));
        }
    }

    // With her to the fraction of a pixel: `stand` is the frame's bottom centre.
    let stand = s.view.stand;
    let at = (stand.0 / s.scale as f32 - width * 0.5, stand.1 / s.scale as f32 - height);
    window = window.child(root.key("frame").absolute(at.0, at.1).size(width, height).opacity(s.view.presence));
    if let Some((from, to)) = s.play.sheet.get().filter(|_| s.play.parcel.is_some()) {
        let ((x, y), (x2, y2)) = (place(from.0, from.1), place(to.0, to.1));
        window = window.child(el().key("parcel").absolute(x, y).size(x2 - x, y2 - y).drag_out(PetAppState::carries)
            .on_drag_start(|s: &mut PetAppState, _| s.takes_file()).on_drag_end(|s: &mut PetAppState, how, _| s.took_file(how)));
    }
    window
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
    s.apply_scene_preview("idle", "neutral", None);
}

fn scene_walk(s: &mut PetAppState) {
    s.pet.set_forced_behavior(ForcedBehavior::ForceWalk);
    s.forced_preview = true;
    s.preview_motion = true;
    for _ in 0..90 {
        let snap = s.pet.step(1.0 / 60.0);
        s.blender.step(BlenderInput { dt_sec: 1.0 / 60.0, target_pose: snap.pose, target_expression: snap.expression, walking: true, cue: snap.cue, ..Default::default() });
    }
}

fn scene_landing(s: &mut PetAppState) {
    s.apply_scene_preview("fall", "surprised", None);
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
    s.apply_scene_preview("cheer", "happy", None);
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
    s.apply_scene_preview(m.pose, m.expression, Some(m));
    s.preview_motion = true;
    for _ in 0..240 {
        s.blender.step(input);
    }
}

fn scene_mood_celebrate(s: &mut PetAppState) {
    let m = mood_preset(HarnessMood::Celebrate, 0);
    s.apply_scene_preview(m.pose, m.expression, Some(m));
}

fn scene_mood_working(s: &mut PetAppState) {
    let m = mood_preset(HarnessMood::Working, 2);
    s.apply_scene_preview(m.pose, m.expression, Some(m));
}

fn scene_mood_wave(s: &mut PetAppState) {
    let m = mood_preset(HarnessMood::Wave, 0);
    s.apply_scene_preview(m.pose, m.expression, Some(m));
}

fn scene_mood_sleep(s: &mut PetAppState) {
    let m = mood_preset(HarnessMood::Sleep, 0);
    s.apply_scene_preview(m.pose, m.expression, Some(m));
}

/// Plays protocol lines into the conversation and steps the rig, so the snapshot shows the
/// settled look. `mouth` is re-sent every frame because a live companion streams it.
fn conversation_scene(s: &mut PetAppState, lines: &[&str], mouth: Option<&str>, frames: usize) {
    s.apply_scene_preview("idle", "neutral", None);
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

/// The monitor of the big captures.
const SCENE_SCREEN: Rect = Rect { x: 0, y: 0, width: 2560, height: 1440 };
const SCENE_WORK: Rect = Rect { height: 1392, ..SCENE_SCREEN };

fn stage_scene(s: &mut PetAppState, big: bool, size: f32) {
    let scale = std::env::var("RIKA_SCALE").ok().and_then(|v| v.parse().ok()).unwrap_or(1.0);
    s.scale = scale;
    s.screen = Screen { bounds: SCENE_SCREEN, work: SCENE_WORK, scale };
    s.pet.set_environment(SCENE_WORK, scale);
    s.stream = Stream::new(Stage { big, size, at: None }, s.stream.figure);
    s.stream.glide(10.0, &s.screen);
    s.view = s.stream.view(&s.screen, (1280.0, 1440.0));
}

fn big_scene(s: &mut PetAppState, lines: &[&str], mouth: Option<&str>, frames: usize) {
    stage_scene(s, true, 0.45);
    // Only the frame, so that the texts can be read.
    s.view.canvas = s.view.frame;
    s.view.stand = (s.view.frame.width as f32 * 0.5, s.view.frame.height as f32);
    s.conv.set_subtitle_room(BIG_SUBTITLE_ROOM, 2);
    conversation_scene(s, lines, mouth, frames);
    for _ in 0..frames {
        s.stream.step(1.0 / 60.0, None, mouth.is_some(), s.conv.loudness());
    }
    s.blender.set_stream(Some(s.stream.offsets()));
}

/// The whole window, to check that nothing is cut. `RIKA_FIT` is `mode size kind name seconds`,
/// as in `big 0.45 gesture wave 0.8`. Prints the area she may draw on.
fn scene_fit(s: &mut PetAppState) {
    let what = std::env::var("RIKA_FIT").unwrap_or_else(|_| "big 0.45 pose idle 1".into());
    let part: Vec<&str> = what.split(' ').collect();
    let &[mode, size, kind, name, seconds] = part.as_slice() else { return };
    let (size, seconds) = (size.parse().unwrap_or(0.45), seconds.parse::<f32>().unwrap_or(1.0));
    stage_scene(s, mode == "big", size);
    if let Ok(mix) = mode.parse::<f32>() {
        s.stream.halfway(mix);
        s.view = s.stream.view(&s.screen, (1280.0, 1440.0));
    }
    if kind == "film" {
        return scene_film(s, name, seconds);
    }
    let pose: &'static str = Box::leak(name.to_string().into_boxed_str());
    s.apply_scene_preview("idle", "neutral", None);
    s.preview_motion = true;
    if kind == "walk" {
        s.pet.set_forced_behavior(ForcedBehavior::ForceWalk);
    }
    if kind == "gesture"
        && let Some(gesture) = protocol::parse_line(&format!(r#"{{"t":"gesture","name":"{name}"}}"#))
    {
        s.conv.handle(gesture);
    }
    if matches!(kind, "lip" | "talk" | "listen" | "think") {
        if let Some(kind) = protocol::EmotionKind::from_name(name) {
            s.conv.handle(Incoming::Emotion { kind, intensity: 1.0 });
        }
        s.conv.handle(Incoming::State { listening: kind == "listen", thinking: kind == "think", speaking: matches!(kind, "lip" | "talk") });
    }
    for i in 0..(seconds * 60.0).round() as usize {
        if kind == "lip" {
            s.conv.handle(Incoming::Mouth(audio::shape(&lip_track(), 60.0, i as f32 / 60.0)));
        }
        s.conv.step(1.0 / 60.0);
        s.stream.step(1.0 / 60.0, None, kind == "lip", s.conv.loudness());
        s.blender.set_conversation(s.conv.frame());
        // `dance` holds the clip by its name to a beat of 120 in a minute.
        let cue = s.pet.step(1.0 / 60.0).cue.or_else(|| (kind == "dance").then(|| beat::on_beat(name, i as f32 / 30.0)).flatten());
        s.blender.step(BlenderInput {
            dt_sec: 1.0 / 60.0,
            target_pose: if kind == "pose" { pose } else { "idle" },
            target_expression: "neutral",
            walking: kind == "walk",
            cue,
            ..Default::default()
        });
    }
    let mix = s.stream.mix();
    s.blender.set_stream((mix > 0.0).then(|| s.stream.offsets().scaled(mix)));
    let (x, y, w, h) = s.view.region();
    eprintln!("region {x} {y} {w} {h} mouth {:.2?}", s.conv.frame().mouth);
}

/// Where her feet, hips and hands are drawn on the desktop, frame by frame, in pixels: `RIKA_TRACE=file.jsonl`
/// with `film`. A foot that carries her must not move.
struct Trace {
    model: vrm::VrmModel,
    rig: vrm::RigFrame,
    path: String,
    lines: String,
}

impl Trace {
    fn new(s: &PetAppState, path: String) -> Self {
        let model = first_character(&s.root, s.blender.poses()).1;
        Self { model, rig: vrm::RigFrame::default(), path, lines: String::new() }
    }

    fn frame(&mut self, s: &mut PetAppState, i: usize) -> (EvaluatedPose, glam::Vec3) {
        let pose = s.evaluate_frame_pose();
        let drift = s.take_drift();
        self.model.evaluate_live_frame(&pose, 1.0 / 60.0, drift, &mut self.rig);
        s.draw_with_her(&|bone| self.model.bone_frame(&self.rig, bone), &mut Vec::new());
        s.crew.feel(|bone| self.model.bone_frame(&self.rig, bone));
        let view = s.view;
        let (rx, ry, rw, rh) = view.region();
        let lens = view.view_proj();
        let on_screen = |bone: &str| {
            let at = self.model.bone_frame(&self.rig, bone).map_or(glam::Vec3::ZERO, |b| b.0);
            let clip = lens * at.extend(1.0);
            [
                view.canvas.x as f32 + rx + (clip.x / clip.w * 0.5 + 0.5) * rw,
                view.canvas.y as f32 + ry + (0.5 - clip.y / clip.w * 0.5) * rh,
                at.y,
            ]
        };
        let bones: serde_json::Map<_, _> = ["leftFoot", "leftToes", "rightFoot", "rightToes", "hips", "head", "leftHand", "rightHand"]
            .iter()
            .map(|b| (b.to_string(), serde_json::json!(on_screen(b))))
            .collect();
        let snap = s.pet.snapshot();
        let line = serde_json::json!({ "i": i, "mode": format!("{:?}", snap.mode), "pose": snap.pose, "veil": s.veil, "bones": bones, "play": s.play_trace() });
        self.lines += &format!("{line}\n");
        (pose, drift)
    }

    fn save(self) {
        if self.path.is_empty() {
            return;
        }
        if let Err(e) = std::fs::write(&self.path, self.lines) {
            eprintln!("{}: {e}", self.path);
        }
    }
}

/// `RIKA_STUNT` is `how pixels from`, as in `pillar 700 60`: the way up to an edge that high over her floor, on a window
/// that begins so many pixels right of her.
fn stunt_of(default: &str) -> (&'static str, i32, i32) {
    let what: &'static str = Box::leak(std::env::var("RIKA_STUNT").unwrap_or_else(|_| default.into()).into_boxed_str());
    let part: Vec<&'static str> = what.split(' ').collect();
    let number = |i: usize, or: i32| part.get(i).and_then(|v| v.parse().ok()).unwrap_or(or);
    (part[0], number(1, 600), number(2, -200))
}

/// The pet as it runs, from its first frame, with something happening at 0.5 s.
fn scene_film(s: &mut PetAppState, story: &str, seconds: f32) {
    let line = |s: &mut PetAppState, text: &str| {
        if let Some(msg) = protocol::parse_line(text) {
            s.take_message(msg);
        }
    };
    let board = |state: &str, pending: u32| format!(r#"{{"t":"board","state":"{state}","title":"","step":"","agents":[],"pending":{pending},"said":"","panel":""}}"#);
    let (x, y) = s.pet.anchor();
    let mut self_at = (0, 0);
    // `lines`: what a file says, `seconds json` in each line; `RIKA_STUNT` seats her first, `RIKA_WINDOW` puts a window there.
    let said: Vec<(usize, String)> = std::env::var("RIKA_LINES").ok().and_then(|f| std::fs::read_to_string(f).ok()).unwrap_or_default().lines()
        .filter_map(|l| l.split_once(' ').and_then(|(at, l)| Some(((at.parse::<f32>().ok()? * 60.0) as usize, l.to_string())))).collect();
    // What she plays with is held by her bones, and the crew goes to them: the film has to know where they are.
    let mut trace = std::env::var("RIKA_TRACE").ok().or_else(|| (story == "lines" && said.iter().any(|l| l.1.starts_with("hand") || l.1.contains("\"crew\""))).then(String::new)).map(|path| Trace::new(s, path));
    // `hand x y [down|up]` among the lines moves a pointer that is not his: straight from one to the next.
    let hands: Vec<(f32, f32, f32, String)> = said.iter().filter_map(|(at, l)| {
        let part: Vec<&str> = l.strip_prefix("hand ")?.split(' ').collect();
        Some((*at as f32 / 60.0, part.first()?.parse().ok()?, part.get(1)?.parse().ok()?, part.get(2).copied().unwrap_or("").to_string()))
    }).collect();
    let hz = std::env::var("RIKA_HZ").ok().and_then(|v| v.parse().ok()).unwrap_or(60.0f32);
    let mut done = -1.0f32;
    let mut pressed = false;
    for frame in 0..(seconds * hz).round() as usize {
        let now = frame as f32 / hz;
        // The stories count in sixtieths of a second.
        let i = (now * 60.0 + 0.01) as usize;
        match (story, i) {
            // `RIKA_FILM` is where the film is, `x y w h`, then `full` when it fills the screen and `right` to seat her on that end.
            ("lines", 6) if std::env::var("RIKA_FILM").is_ok() => {
                let what = std::env::var("RIKA_FILM").unwrap_or_default();
                let n: Vec<i32> = what.split(' ').filter_map(|v| v.parse().ok()).collect();
                let &[x, y, width, height] = n.as_slice() else { return };
                sofa::pretend(sofa::Scene { game: false, rect: Rect { x, y, width, height }, full: what.contains("full") });
                if what.contains("right") {
                    s.couch.pretend_right();
                }
                s.pet.set_environment(s.floor_of(s.screen), 1.0);
            }
            ("walk", 0) => s.pet.set_forced_behavior(ForcedBehavior::ForceWalk),
            ("go-right" | "go-left" | "go-edge", 6) => {
                let gait = std::env::var("RIKA_WALK").unwrap_or_else(|_| "stroll".into());
                let (at, facing) = match story { "go-right" => (900.0, 1), "go-left" => (1300.0, -1), _ => (1900.0, 1) };
                s.pet.show_walk(at, &gait, facing, if story == "go-edge" { 3000.0 } else { 260.0 });
            }
            ("lines", _) => {
                if i == 0 && let Ok(what) = std::env::var("RIKA_WINDOW") {
                    let n: Vec<i32> = what.split(' ').filter_map(|v| v.parse().ok()).collect();
                    let &[x, y, width, height] = n.as_slice() else { return };
                    s.cached_candidates = vec![WindowCandidate { id: 9, rect: Rect { x, y, width, height }, exists: true, visible: true, minimized: false, cloaked: false, occluded: false, sides: [true; 2] }];
                    s.pet.sync_window_candidates(&s.cached_candidates);
                }
                if i == 0 && std::env::var("RIKA_STUNT").is_ok() {
                    let (how, edge, from) = stunt_of("hop 300");
                    s.pet.show_climb(how, 1000.0, edge, from);
                }
                let due = |at: f32| at <= now + 1e-4 && at > done;
                for (at, what) in said.iter().filter(|l| due(l.0 as f32 / 60.0)) {
                    let _ = at;
                    match what.split_once(' ') {
                        Some(("file", path)) => s.give_file(&[path.into()]),
                        Some(("quiet", _)) => s.pet.tire(),
                        Some(("over", on)) => s.sees_file(on == "1"),
                        Some(("hand", _)) => {}
                        Some(("busy", "typing")) => s.typed_at = f64::from(now),
                        Some(("busy", why)) => s.told.0 = if why == "call" { "call" } else { "full" },
                        _ => line(s, what),
                    }
                }
                if let Some(next) = hands.iter().position(|h| h.0 > now + 1e-4).or((!hands.is_empty()).then_some(hands.len())) {
                    let (a, b) = (&hands[next.saturating_sub(1)], &hands[next.min(hands.len() - 1)]);
                    let k = if b.0 > a.0 { ((now - a.0) / (b.0 - a.0)).clamp(0.0, 1.0) } else { 0.0 };
                    let (x, y) = (a.1 + (b.1 - a.1) * k, a.2 + (b.2 - a.2) * k);
                    s.pretend = Some(sense::Look { cursor: (x.round() as i32, y.round() as i32), pressed, input: 1, front: Some(SCENE_WORK), ..Default::default() });
                    for h in hands.iter().filter(|h| due(h.0)) {
                        match h.3.as_str() {
                            "down" => {
                                pressed = true;
                                eprintln!("down {}", s.take_ball(h.1, h.2));
                            }
                            "up" => {
                                pressed = false;
                                s.throw_ball();
                            }
                            _ => {}
                        }
                    }
                    if let Some(look) = &mut s.pretend {
                        look.pressed = pressed;
                    }
                }
                done = now;
            }
            ("climb", 12) => {
                let (how, edge, from) = stunt_of("side 620");
                s.pet.show_climb(how, 1000.0, edge, from);
            }
            ("fall", 12) => {
                let what = std::env::var("RIKA_STUNT").unwrap_or_default();
                let part: Vec<&'static str> = Box::leak(what.into_boxed_str()).split(' ').collect();
                let &[why, clip, land, edge] = part.as_slice() else { return };
                let why = match why { "hop" => stunt::Cause::Hop, "gone" => stunt::Cause::Gone, _ => stunt::Cause::Dropped };
                s.pet.show_fall(why, clip, land, 1000.0, edge.parse().unwrap_or(600));
            }
            ("carry", 12..) => {
                // Still, a slow way to the right, shaken, still again.
                let t = (i - 12) as f32 / 60.0;
                let along = match t {
                    _ if t < 1.0 => 0.0,
                    _ if t < 2.0 => 300.0 * (t - 1.0),
                    _ => 300.0 + 170.0 * ((t.min(4.5) - 2.0) * 7.0).sin(),
                };
                if i == 12 {
                    s.pet.start_drag(x, y - 200.0);
                }
                s.pet.move_drag(x + along, y - 500.0);
            }
            // He types where she stands; or he works elsewhere and then reaches for something behind her.
            ("type" | "reach", _) => {
                let (x, y) = if i == 0 { (x as i32, y as i32) } else { self_at };
                self_at = (x, y);
                let typing = i % 6 == 0 && (story == "type" && i >= 60 || i < 90 && story == "reach");
                let cursor = if story == "reach" && i >= 120 { (x, y - 90) } else { (200, 300) };
                let caret = (story == "type").then_some(Rect { x, y: y - 60, width: 2, height: 18 });
                let before = s.pretend.map_or(0, |l| l.input);
                s.pretend = Some(sense::Look { cursor, input: before + u32::from(typing), front: Some(SCENE_WORK), caret, ..Default::default() });
            }
            // The microphone, from closed to answered.
            ("ear", _) => {
                let voice = |i: usize| 0.35 + 0.4 * ((i as f32 * 0.31).sin() * (i as f32 * 0.093).cos()).abs();
                let mic = if i < 20 { audio::Mic::Off } else { audio::Mic::On };
                let loud = (60..200).contains(&i) || (300..400).contains(&i);
                s.pretend_mic = Some((mic, if loud { voice(i) } else { 0.0 }, i >= 620));
                match i {
                    0 => line(s, r#"{"t":"board","state":"trabalhando","title":"Corrigir a fila de e-mails do painel de vendas","brief":"Arrumando os e-mails","step":"Rodando os testes","agents":[],"pending":0,"said":"","panel":""}"#),
                    240 => line(s, r#"{"t":"attend","for":8}"#),
                    310 => line(s, r#"{"t":"state","listening":true}"#),
                    405 => line(s, r#"{"t":"state","thinking":true}"#),
                    520 => line(s, r#"{"t":"state"}"#),
                    _ => {}
                }
            }
            // Off to the panel in the middle of a sentence, and back.
            ("panel", 0) => s.pretend = Some(sense::Look { cursor: (200, 300), front: Some(SCENE_WORK), ..Default::default() }),
            ("panel", 30) => {
                line(s, &board("trabalhando", 0));
                line(s, r#"{"t":"say","id":"g","text":"Vou ali no painel.","emotion":"happy"}"#);
            }
            ("panel", 90) => line(s, r#"{"t":"home","you":false}"#),
            ("panel", 240) => line(s, r#"{"t":"home","you":true}"#),
            ("working", 30) => line(s, &board("trabalhando", 0)),
            ("working-start", 0) => line(s, &board("trabalhando", 0)),
            ("waiting", 30) => line(s, &board("esperando", 1)),
            ("worried", 30) => line(s, &board("sem-sinal", 0)),
            ("celebrate", 30) => s.set_board_mood(Some(mood_preset(HarnessMood::Celebrate, 1))),
            ("asleep", 30) => s.set_board_mood(Some(mood_preset(HarnessMood::Sleep, 1))),
            ("greeting", 30) => {
                line(s, r#"{"t":"say","id":"g","text":"Oi! Cheguei.","emotion":"happy"}"#);
                line(s, r#"{"t":"gesture","name":"wave"}"#);
            }
            ("greeting", 200) => line(s, r#"{"t":"end","id":"g"}"#),
            ("talk", 30) => line(s, r#"{"t":"say","id":"g","text":"Os testes passaram e o banco não muda.","emotion":"neutral"}"#),
            ("talk", 270) => line(s, r#"{"t":"end","id":"g"}"#),
            ("listen", 30) => line(s, r#"{"t":"state","listening":true}"#),
            ("think", 30) => line(s, r#"{"t":"state","thinking":true}"#),
            ("reconnect", 0) | ("reconnect", 200) => line(s, &board("trabalhando", 0)),
            ("reconnect", 90) => s.take_message(Incoming::Lost),
            ("poke", 30) => s.pet.on_click(ClickZone::Head),
            ("double", 30) => s.pet.on_double_click(),
            ("drag", 30) => s.pet.start_drag(x, y - 100.0),
            ("drag", 31..=150) => s.pet.move_drag(x - (i - 30) as f32, y - 100.0 - (i - 30) as f32 * 1.5),
            ("drag", 151) => s.pet.end_drag_with_candidates(&[]),
            _ => {}
        }
        s.step_animation(1.0 / hz, f64::from(now));
        let shot = match &mut trace {
            Some(trace) => trace.frame(s, i),
            None => (s.evaluate_frame_pose(), s.take_drift()),
        };
        if frame + 1 < (seconds * hz).round() as usize {
            s.film.push(shot);
        }
    }
    if let Some(trace) = trace {
        trace.save();
    }
    if let Ok(name) = std::env::var("RIKA_POINT") {
        s.crew.pretend_point(&name);
    }
    s.preview_motion = true;
    let snap = s.pet.snapshot();
    let (x, y, w, h) = s.view.region();
    eprintln!("region {x} {y} {w} {h} mouth {:?} {} canvas {} {}", snap.mode, snap.pose, s.view.canvas.x, s.view.canvas.y);
}

/// "a", lips shut, "o", "i": 60 frames a second, as the companion sends.
fn lip_track() -> Vec<[f32; 5]> {
    let mut track = Vec::new();
    for (frames, shape) in [(6, [0.0; 5]), (12, [0.9, 0.0, 0.0, 0.0, 0.0]), (3, [0.0; 5]), (12, [0.0, 0.0, 0.0, 0.0, 0.9]), (3, [0.0; 5]), (12, [0.0, 0.9, 0.0, 0.0, 0.0])] {
        track.extend(std::iter::repeat_n(shape, frames));
    }
    track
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
    s.apply_scene_preview("react", "surprised", None);
    s.delight.trigger_click_sparkles(110.0, 226.0, ClickZone::Feet);
    s.delight.update(0.10, None, (0.0, 0.0), false);
}

fn scene_delight_pat(s: &mut PetAppState) {
    s.apply_scene_preview("cheer", "happy", None);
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
    // She is drawn whole every time, so the copy Rune keeps of the last frame, as large as the window, would serve nothing.
    // SAFETY: the first line of the program: no other thread reads the environment yet.
    unsafe { std::env::set_var("RUNE_WHOLE_FRAMES", "1") };
    win32::ensure_dpi_awareness();
    if std::env::args().any(|a| a == "--time-eyes") {
        return eyes::time();
    }
    if std::env::args().any(|a| a == "--time-mic") {
        return audio::time_mic();
    }
    if std::env::args().any(|a| a == "--time-sound") {
        return sound::time();
    }
    if std::env::args().any(|a| a == "--time-launch") {
        return launch::time();
    }
    let args: Vec<String> = std::env::args().collect();
    if let [_, what, title, text] = args.as_slice() && what == "--time-find" {
        return target::time(title, text);
    }
    if std::env::args().any(|a| a == "--time-beat") {
        return beat::time();
    }
    if let [_, what, pictures, sound] = args.as_slice() && what == "--time-film" {
        return sofa::time(pictures, sound);
    }

    let cli = parse_cli();
    let rune_args = cli.rune_args.clone();
    let mut rune_args = rune_args;
    let scene = rune_args.iter().position(|a| a == "--scene").and_then(|i| rune_args.get(i + 1)).cloned().unwrap_or_default();
    if scene.starts_with("card") {
        card::run_scene(rune_args);
        return;
    }
    let is_headless_cli = rune_args
        .iter()
        .any(|a| matches!(a.as_str(), "--snap" | "--tree" | "--trace" | "--list-scenes"));
    let name = if cli.test_instance { "rika-pet-teste" } else { "rika-pet" };
    let asked = || {
        SHOW_ASKED.store(true, Ordering::Relaxed);
        if let Some(wake) = SHOW_WAKER.get() {
            wake();
        }
    };
    if !is_headless_cli && !win32::only_one(name, asked) {
        return;
    }
    if !is_headless_cli {
        win32::keep_errors();
    }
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
    let library = load_pose_library(&avatar_root.join("poses.json")).expect("failed to load avatar poses.json");
    motion::load(&avatar_root);
    let (character, vrm_model, figure) = first_character(&avatar_root, &library.poses);
    let _ = FIGURE.set(figure);
    let _ = FIRST.set(character.clone());

    let (work_area, scale) = win32::primary_work_area();
    // Where the first frame will put it: she must not appear elsewhere first.
    let (window_size, window_at) = if is_headless_cli {
        let mut stream = Stream::new(Stage { big: true, ..Stage::default() }, figure);
        let size = if scene == "fit" {
            stream.canvas_size(SCENE_SCREEN.height as f32, 1.0)
        } else if scene.starts_with("big-") {
            let screen = Screen { bounds: SCENE_SCREEN, work: SCENE_SCREEN, scale: 1.0 };
            stream.glide(10.0, &screen);
            let frame = stream.view(&screen, (0.0, 0.0)).frame;
            (frame.width, frame.height)
        } else {
            (PET_WINDOW_WIDTH as i32, PET_WINDOW_HEIGHT as i32)
        };
        if !rune_args.iter().any(|a| a == "--size") {
            rune_args.extend(["--size".into(), format!("{}x{}", size.0, size.1)]);
        }
        ((size.0 as f32, size.1 as f32), (0, 0))
    } else {
        let pet = PetStateMachine::new(work_area, scale, 1, motion::library().moves());
        let bounds = win32::point_monitor(work_area.x + work_area.width / 2, work_area.bottom() - 8).map_or(work_area, |m| m.1);
        let mut stream = Stream::new(Stage::load(), figure);
        let view = stream.view(&Screen { bounds, work: work_area, scale }, pet.anchor());
        let points = |px: i32| (f64::from(px) / scale) as f32;
        ((points(view.canvas.width), points(view.canvas.height)), (view.canvas.x, view.canvas.y))
    };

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
            ("fit", scene_fit),
            ("big-idle", scene_big_idle),
            ("big-talk", scene_big_talk),
            ("hands", scene_hands),
            ("big-hands", scene_big_hands),
        ],
        setup: Some(setup),
        poll: Some(poll),
        ..AppSpec::new(
            APP_NAME,
            window_size,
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
        position: Some(window_at),
        physical_size: None,
        min_size: Some((0.0, 0.0)),
        // The canvas can be larger than the screen; only the pet itself sizes this window.
        max_size: None,
        resizable: false,
    };

    let win_slot_hook = win_slot.clone();
    let mut app = App::new(spec)
        .args(rune_args)
        .window_options(options)
        .open_inactive()
        .srgb_blend(false)
        .compositor(VrmCompositor::new(character.path, vrm_model, props::Shapes::load(&avatar_root.join("models/anim")), metrics, hit_mask))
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
