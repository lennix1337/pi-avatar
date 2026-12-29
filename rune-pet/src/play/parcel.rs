//! A file he leaves in her arms. She holds only where it is: nothing of it is read, copied, moved or told, but its kind.
//! He drags it out of her arms again, or asks: to open it, to show it in its folder, to have it back.

use std::cell::Cell;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use glam::Vec3;
use rune::{DragItem, DragOutcome, drag_out::DragImage};
use windows::Win32::System::Com::{COINIT_APARTMENTTHREADED, CoInitializeEx};
use windows::Win32::UI::Shell::{AssocIsDangerous, ILCreateFromPathW, ILFree, SHOpenFolderAndSelectItems, ShellExecuteW};
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
use windows::core::{HSTRING, PCWSTR, w};

use super::ball::Spot;
use super::moves;
use crate::free::Move;
use crate::ice::toys::{self, Bit};
use crate::props::PropVertex;
use crate::protocol::{EmotionKind, GestureKind, Incoming};
use crate::{CLI, PetAppState, companion, protocol};

/// Her hands let go of it this long after she holds it out, and it is gone so much later.
const LET_GO_SEC: f32 = 0.62;
const FLY_SEC: f32 = 0.75;
/// She takes it up again this long after her hands were needed.
const AGAIN_SEC: f32 = 0.35;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Picture,
    Document,
    Video,
    Audio,
    Archive,
    Program,
    Folder,
    Several,
    Other,
}

impl Kind {
    fn of(paths: &[PathBuf]) -> Self {
        let [one] = paths else { return Self::Several };
        if one.is_dir() {
            return Self::Folder;
        }
        if is_program(one) {
            return Self::Program;
        }
        match ending(one).as_str() {
            "png" | "jpg" | "jpeg" | "gif" | "webp" | "bmp" | "svg" | "heic" | "avif" | "tif" | "tiff" | "psd" | "ai" => Self::Picture,
            "pdf" | "doc" | "docx" | "odt" | "rtf" | "txt" | "md" | "xls" | "xlsx" | "csv" | "ods" | "ppt" | "pptx" | "odp" | "epub" | "html" | "htm" | "json" | "xml" => Self::Document,
            "mp4" | "mov" | "mkv" | "webm" | "avi" | "m4v" | "wmv" => Self::Video,
            "mp3" | "wav" | "flac" | "ogg" | "m4a" | "aac" | "opus" | "wma" => Self::Audio,
            "zip" | "rar" | "7z" | "tar" | "gz" | "xz" | "iso" => Self::Archive,
            _ => Self::Other,
        }
    }

    /// All that her brain hears of it.
    pub fn name(self) -> &'static str {
        match self {
            Self::Picture => "picture",
            Self::Document => "document",
            Self::Video => "video",
            Self::Audio => "audio",
            Self::Archive => "archive",
            Self::Program => "program",
            Self::Folder => "folder",
            Self::Several => "several",
            Self::Other => "other",
        }
    }
}

/// How the name ends, as Windows reads it: what comes after the last dot, without the dots and blanks it drops.
fn ending(path: &Path) -> String {
    let name = path.file_name().map(|n| n.to_string_lossy().trim_end_matches(['.', ' ']).to_lowercase()).unwrap_or_default();
    name.rsplit_once('.').map(|n| n.1.to_string()).unwrap_or_default()
}

/// It would run instead of being shown: those Windows itself warns about, scripts of what he has installed, and what only
/// points at another file.
fn is_program(path: &Path) -> bool {
    const MORE: [&str; 44] = [
        "exe", "com", "scr", "pif", "bat", "cmd", "ps1", "psm1", "psd1", "ps1xml", "vbs", "vbe", "js", "jse", "mjs", "cjs", "wsf", "wsh", "wsc", "hta", "msi", "msp", "msix", "appx", "appinstaller",
        "jar", "py", "pyw", "pyz", "rb", "pl", "sh", "ahk", "au3", "reg", "inf", "cpl", "msc", "lnk", "url", "scf", "library-ms", "application", "chm",
    ];
    let end = ending(path);
    // SAFETY: a string that lives through the call.
    MORE.contains(&end.as_str()) || (!end.is_empty() && unsafe { AssocIsDangerous(&HSTRING::from(format!(".{end}"))) }.as_bool())
}

/// What he asks to be done with it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Errand {
    Open,
    Show,
    Return,
}

impl Errand {
    pub fn read(name: &str) -> Option<Self> {
        Some(match name {
            "open" => Self::Open,
            "show" => Self::Show,
            "return" => Self::Return,
            _ => return None,
        })
    }
}

pub struct Parcel {
    paths: Vec<PathBuf>,
    kind: Kind,
    /// How much of it is there: it is put away while her hands do something else.
    there: f32,
    hug: Option<Arc<Move>>,
    idle: f32,
    /// He has it on his pointer.
    pub out: bool,
    /// On its way back to him: since when, and from where it flew.
    back: Option<f32>,
    from: Option<Spot>,
    /// Where it was drawn last, on the desktop.
    at: Cell<Spot>,
}

impl Parcel {
    pub fn moves(&self) -> bool {
        self.back.is_some() || (self.there > 0.0 && self.there < 1.0)
    }

    pub fn flies(&self) -> bool {
        self.from.is_some()
    }

}

impl PetAppState {
    /// Her arms are full of it and nothing else goes on: she may walk about.
    pub fn hugs(&self) -> bool {
        self.play.parcel.as_ref().and_then(|p| p.hug.as_ref()).is_some_and(|w| self.blender.free.plays(w))
    }

    /// He drags something over her.
    pub fn sees_file(&mut self, over: bool) {
        self.play.over = over && !self.pet.is_paused();
        if self.play.over {
            self.end_play();
            self.pet.stand_still();
            if self.pet.is_ready() || self.pet.is_seated() || self.is_big() {
                self.act_play(moves::receive());
            }
        } else if self.acts() {
            self.blender.free.end();
        }
    }

    pub fn give_file(&mut self, paths: &[PathBuf]) {
        self.sees_file(false);
        if paths.is_empty() {
            return;
        }
        let kind = Kind::of(paths);
        self.play.parcel = Some(Parcel { paths: paths.to_vec(), kind, there: 0.0, hug: None, idle: AGAIN_SEC, out: false, back: None, from: None, at: Cell::new(self.play.pointer()) });
        self.feel(EmotionKind::Happy);
        let at = self.play.pointer();
        for i in 0..10 {
            let (s, c) = (i as f32 / 10.0 * std::f32::consts::TAU).sin_cos();
            let fast = 110.0 * self.scale as f32;
            self.play.fleck(Bit::Flake, at, (c * fast, s * fast), 0.7, 0.015);
        }
        companion::send(protocol::played_line("file", "gave", paths.len() as u32, Some(kind.name())));
    }

    fn has_no_file(&mut self) {
        if self.play.parcel.take().is_some() {
            companion::send(protocol::played_line("file", "returned", 1, None));
        }
    }

    /// `did` for the brain, with why when it cannot be.
    pub fn run_errand(&mut self, id: u64, what: Errand) {
        let no = |why| companion::send(protocol::did_not_line(id, why));
        let Some(p) = self.play.parcel.as_mut().filter(|p| p.back.is_none()) else { return no("sem arquivo") };
        if what == Errand::Return {
            p.back = Some(0.0);
            companion::send(protocol::did_line(id, true));
            return self.act_play(moves::hand_back());
        }
        if what == Errand::Open && p.paths.iter().any(|f| is_program(f)) {
            return no("programa");
        }
        let paths = p.paths.clone();
        if CLI.get().is_some_and(|c| c.test_instance) || rune::is_headless() {
            // A test opens nothing of his.
            return companion::send(protocol::did_line(id, true));
        }
        // Windows may take its time: never on the thread that draws her.
        let _ = std::thread::Builder::new().name("file".into()).spawn(move || {
            // SAFETY: the first COM call of a thread of its own.
            let _ = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
            let done = match what {
                _ if paths.iter().any(|f| !f.exists()) => Err("sumiu"),
                Errand::Show => paths.first().is_some_and(|f| show(f)).then_some(()).ok_or("não abriu"),
                _ => paths.iter().take(5).all(|f| open(f)).then_some(()).ok_or("não abriu"),
            };
            companion::send(done.map_or_else(|why| protocol::did_not_line(id, why), |()| protocol::did_line(id, true)));
        });
    }

    pub(super) fn step_parcel(&mut self, dt: f32) {
        let scale = self.scale as f32;
        if self.play.over {
            let at = self.to_world(self.play.pointer());
            self.blender.free.aim_at(Some(at), dt);
        }
        let hugs = self.hugs();
        let (easy, pointer) = (self.blender.at_ease() && !self.play.is_on() && !matches!(self.pet.snapshot().mode, crate::PetMode::Fall | crate::PetMode::Climb | crate::PetMode::Carried), self.play.pointer());
        let Some(p) = &mut self.play.parcel else { return };
        if let Some(t) = &mut p.back {
            *t += dt;
            let t = *t;
            if t < LET_GO_SEC {
                p.there = (p.there + dt / 0.15).min(1.0);
                let world = self.to_world(pointer);
                return self.blender.free.aim_at(Some(world), dt);
            }
            if p.from.is_none() {
                p.from = Some(p.at.get());
                p.there = 0.0;
            }
            let at = flight(p.from.unwrap_or(pointer), pointer, (t - LET_GO_SEC) / FLY_SEC, scale);
            let gone = t > LET_GO_SEC + FLY_SEC;
            if self.play.rand() < dt * 34.0 {
                let (a, b) = (self.play.rand() - 0.5, self.play.rand() - 0.5);
                self.play.fleck(Bit::Flake, (at.0 + a * 26.0 * scale, at.1 + b * 26.0 * scale), (a * 40.0 * scale, 20.0 * scale), 0.6, 0.012);
            }
            if gone {
                self.has_no_file();
            }
            return;
        }
        // Her arms are there first.
        p.idle = if hugs { p.idle.min(0.0) - dt } else if easy { p.idle.max(0.0) + dt } else { 0.0 };
        p.there = (p.there + if p.idle < -0.16 && !p.out { dt / 0.24 } else { -dt / 0.16 }).clamp(0.0, 1.0);
        if p.idle > AGAIN_SEC {
            let hug = moves::hug();
            p.hug = Some(hug.clone());
            p.idle = 0.0;
            self.blender.play_on(hug);
        }
    }

    // --------------------------------------------------------------------------- out of her arms

    pub fn carries(&self) -> Option<DragItem> {
        let p = self.play.parcel.as_ref().filter(|p| p.back.is_none())?;
        let item = p.paths.iter().fold(DragItem::new(), |item, path| item.file(path));
        Some(match picture() {
            Some(image) => item.image(image),
            None => item,
        })
    }

    pub fn takes_file(&mut self) {
        if let Some(p) = &mut self.play.parcel {
            p.out = true;
        }
    }

    pub fn took_file(&mut self, how: DragOutcome) {
        if let Some(p) = &mut self.play.parcel {
            p.out = false;
            if how != DragOutcome::Cancelled {
                self.has_no_file();
                self.conv.handle(Incoming::Gesture(GestureKind::Wave));
            }
        }
    }

    // ------------------------------------------------------------------------------------ drawing

    pub(super) fn draw_sheet(&self, out: &mut Vec<PropVertex>) {
        self.play.sheet.set(None);
        let (Some(p), body) = (&self.play.parcel, self.play.body.get()) else { return };
        if p.there <= 0.0 || !body.seen {
            return;
        }
        let (place, turn, fit) = body.chest;
        let held = place + turn * Vec3::new(0.0, -0.045, 0.195) * fit;
        // Held out to him it lies in both hands.
        let k = p.back.map_or(0.0, |t| (t / 0.4).clamp(0.0, 1.0));
        let at = held.lerp((body.palms[0] + body.palms[1]) * 0.5 + Vec3::Y * 0.12, k * k * (3.0 - 2.0 * k));
        let size = p.there * (2.0 - p.there) * fit;
        let (right, up) = (turn * Vec3::X, turn * Vec3::new(0.05, 0.98, -0.10).normalize());
        toys::sheet(p.kind, at, right, up, size, out);
        p.at.set(self.to_screen(at));
        if p.there > 0.6 && p.back.is_none() {
            let r = Vec3::new(0.17, 0.17, 0.0) * fit;
            let (a, b) = (self.to_screen(at + Vec3::new(-r.x, r.y, 0.0)), self.to_screen(at + Vec3::new(r.x, -r.y, 0.0)));
            self.play.sheet.set(Some((a, b)));
        }
    }

    pub(super) fn draw_flying_sheet(&self, out: &mut Vec<PropVertex>) {
        let Some((p, from, t)) = self.play.parcel.as_ref().and_then(|p| Some((p, p.from?, p.back?))) else { return };
        let (pointer, k) = (self.play.pointer(), ((t - LET_GO_SEC) / FLY_SEC).clamp(0.0, 1.0));
        let at = self.to_world(flight(from, pointer, k, self.scale as f32));
        let (sin, cos) = (0.5 * (k * 7.0).sin() * (1.0 - k)).sin_cos();
        toys::sheet(p.kind, at, Vec3::new(cos, sin, 0.0), Vec3::new(-sin, cos, 0.0), 1.0 - 0.9 * k * k, out);
    }
}

/// From her hands to his, in an arc.
fn flight(from: Spot, to: Spot, k: f32, scale: f32) -> Spot {
    let k = k.clamp(0.0, 1.0);
    let k = k * k * (3.0 - 2.0 * k);
    (from.0 + (to.0 - from.0) * k, from.1 + (to.1 - from.1) * k - 60.0 * scale * (k * std::f32::consts::PI).sin())
}

/// A small page, for his pointer to carry.
fn picture() -> Option<DragImage> {
    const W: u32 = 44;
    const H: u32 = 56;
    let mut pixels = Vec::with_capacity((W * H * 4) as usize);
    for y in 0..H {
        for x in 0..W {
            let corner = x + (H - y) > W + H - 14;
            let cut = x > W - 14 && y < 14 && (x - (W - 14)) > y;
            let edge = x == 0 || y == 0 || x == W - 1 || y == H - 1 || (x > W - 14 && y < 14 && x - (W - 14) == y);
            let line = (10..W - 10).contains(&x) && y > 18 && y < H - 8 && y % 8 < 2;
            pixels.extend(match () {
                _ if cut => [0, 0, 0, 0],
                _ if edge => [70, 120, 205, 255],
                _ if line => [120, 165, 230, 255],
                _ if corner && y < 14 => [190, 215, 245, 255],
                _ => [246, 250, 255, 255],
            });
        }
    }
    DragImage::rgba(W, H, &pixels)
}

fn open(file: &Path) -> bool {
    // SAFETY: both strings live through the call; above 32 is how this function says yes.
    unsafe { ShellExecuteW(None, w!("open"), &HSTRING::from(file), PCWSTR::null(), PCWSTR::null(), SW_SHOWNORMAL).0 as isize > 32 }
}

/// Its folder, with it selected.
fn show(file: &Path) -> bool {
    // SAFETY: the list of names is Windows' own, given back once it was used.
    unsafe {
        let item = ILCreateFromPathW(&HSTRING::from(file));
        if item.is_null() {
            return false;
        }
        let ok = SHOpenFolderAndSelectItems(item, None, 0).is_ok();
        ILFree(Some(item));
        ok
    }
}

/// Opening is by his voice, and what is written on a screen can put words in it: nothing that runs.
#[test]
fn nothing_that_runs_is_opened() {
    for bad in ["a.exe", "b.EXE", "c.exe. .", "d.pdf.lnk", "e.ps1", "f.Js", "g.py", "h.hta", "i.url", "j.msi", "k.bat ", "l.reg", "m.vbe", "n.jar"] {
        assert!(is_program(Path::new(bad)), "{bad}");
    }
    for good in ["a.pdf", "b.PNG", "c.docx", "d.mp4", "e.txt", "exe.jpg", "f"] {
        assert!(!is_program(Path::new(good)), "{good}");
    }
}
