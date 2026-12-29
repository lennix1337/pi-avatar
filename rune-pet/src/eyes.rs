//! Her eyes on his PC: the window he works in, looked at when it changes, and only when the brain asks. A picture lives in
//! memory until it is sent. Money, passwords and private browsing are never looked at, and that is decided here.

use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::time::{Duration, Instant};

use crate::reflex::{self, Reflexes};
use crate::{companion, config, protocol, reading, sofa, win32};

/// Between two small looks that only tell whether something changed.
const EVERY: Duration = Duration::from_millis(1500);
/// Of the small look, and the longest side of the one she is shown.
const SMALL: (i32, i32) = (40, 24);
const LONGEST: i32 = 1400;
/// Mean difference of a pixel, out of 255: what is still the same picture, and what is a new one.
const SAME: f32 = 2.0;
const NEW: f32 = 6.0;
/// In a game she looks less often and at a smaller picture: his frames come first.
const EVERY_IN_GAME: u32 = 3;
const GAME_WIDTH: i32 = 1280;
/// A picture this dark is one that Windows would not give.
const BLACK: u64 = 2;
/// So many looks without rest are a film or a game: it counts as something new now and then.
const RESTLESS: u32 = 16;
/// A tree with fewer letters than this says nothing (a game, a film): then what is written on the picture counts.
const FEW_LETTERS: usize = 200;
/// Letters she is told at most, and how long she waits for them.
const LETTERS: usize = 3500;
const TREE_WAIT: Duration = Duration::from_millis(1500);

static OPEN: AtomicBool = AtomicBool::new(true);
static ALONE: AtomicBool = AtomicBool::new(false);
static ASK: OnceLock<Sender<(u64, bool)>> = OnceLock::new();

pub fn open() -> bool {
    OPEN.load(Ordering::Relaxed)
}

pub fn set_open(open: bool) {
    OPEN.store(open, Ordering::Relaxed);
    config::save_eyes(open);
}

/// The window he works in, when she may look at it.
pub fn front() -> Option<win32::FrontWindow> {
    win32::front_window().filter(|w| open() && !w.secret && !private(&w.title, &w.program))
}

/// Nobody is there: what changes on the screen is news to no one.
pub fn set_alone(alone: bool) {
    ALONE.store(alone, Ordering::Relaxed);
}

/// The brain wants to see. `film`: what just happened in what they watch, and nothing else of the window.
pub fn ask(id: u64, film: bool) {
    if let Some(ask) = ASK.get() {
        let _ = ask.send((id, film));
    }
}

pub fn start() {
    let (tx, rx) = channel();
    if ASK.set(tx).is_err() {
        return;
    }
    OPEN.store(config::eyes_open(), Ordering::Relaxed);
    let _ = std::thread::Builder::new().name("eyes".into()).spawn(move || run(&rx));
}

fn run(asked: &Receiver<(u64, bool)>) {
    let (mut watch, mut reflexes, began) = (Watch::default(), Reflexes::default(), Instant::now());
    let (mut turn, mut judge, mut plays) = (0u32, sofa::Judge::default(), None);
    loop {
        let ask = match asked.recv_timeout(EVERY) {
            Ok(ask) => Some(ask),
            Err(RecvTimeoutError::Timeout) => None,
            Err(RecvTimeoutError::Disconnected) => return,
        };
        if !open() || !companion::connected() {
            if let Some((id, _)) = ask {
                companion::send(protocol::glance_line(id, &Glance::default()));
            }
            judge.ends();
            continue;
        }
        let front = front();
        if let Some((id, film)) = ask {
            companion::send(protocol::glance_line(id, &front.map(|w| if film { strip(&w) } else { glance(&w) }).unwrap_or_default()));
            continue;
        }
        if ALONE.load(Ordering::Relaxed) {
            judge.ends();
            continue;
        }
        let now = began.elapsed().as_secs_f64();
        turn += 1;
        let heard = if turn % 2 == 0 {
            plays = reading::playing().filter(|p| !private(&p.title, ""));
            reflexes.hears(now, plays.clone())
        } else { None };
        judge.looks(now, front.as_ref(), plays.as_ref());
        if let Some(w) = front.as_ref().filter(|w| w.game) {
            if turn % EVERY_IN_GAME == 0 && let Some((rgb, size)) = picture(w) {
                // A game never comes to rest: what is worth a look is for the brain to space out.
                companion::send(protocol::scene_line());
                if let Some(reflex) = reflexes.reads(now, &w.program, &reading::words(&rgb, size)) {
                    companion::send(protocol::reflex_line(&reflex));
                }
            }
            continue;
        }
        // A film never comes to rest and has nothing to read: `sofa` feels it.
        let film = sofa::scene().is_some();
        let seen = front.filter(|w| !film && !people(&w.title, &w.program)).filter(|w| win32::grab(w.rect, SMALL).is_some_and(|small| watch.sees(small))).and_then(|w| {
            companion::send(protocol::scene_line());
            let size = (w.rect.width, w.rect.height);
            win32::grab(w.rect, size).and_then(|rgb| reflexes.reads(now, &w.program, &reading::words(&rgb, size)))
        });
        if let Some(reflex) = heard.or(seen) {
            if let Some(line) = protocol::parse_line(&format!(r#"{{"t":"gesture","name":"{}"}}"#, reflex.gesture)) {
                companion::receive(line);
            }
            companion::send(protocol::reflex_line(&reflex));
        }
    }
}

/// All there is to tell about a window: its picture, and its words as the program itself says them.
#[derive(Default)]
pub struct Glance {
    pub app: String,
    pub title: String,
    pub text: String,
    pub jpeg: Option<Vec<u8>>,
    pub game: bool,
    /// He talks with somebody there: only for when he shows it himself.
    pub people: bool,
    /// Windows gives no picture of the film.
    pub hidden: bool,
}

/// What they watch now, and over it the last seconds in small, the oldest first.
fn strip(w: &win32::FrontWindow) -> Glance {
    const WIDE: i32 = sofa::SHOT.0 * sofa::SHOTS as i32;
    let Some(watching) = sofa::watching() else { return Glance::default() };
    let about = Glance { app: w.program.clone(), title: watching.title, game: w.game, hidden: watching.hidden, ..Default::default() };
    let size = (WIDE, (WIDE as f32 * w.rect.height as f32 / w.rect.width as f32) as i32);
    let Some(now) = win32::grab(w.rect, size).filter(|_| !watching.hidden) else { return about };
    let shots = sofa::shots();
    let row = (sofa::SHOT.0 * 3) as usize;
    let mut rgb = Vec::with_capacity(now.len() + row * sofa::SHOTS * sofa::SHOT.1 as usize);
    for y in 0..sofa::SHOT.1 as usize {
        for i in 0..sofa::SHOTS {
            let line = shots.get(i).and_then(|s| s.get(y * row..(y + 1) * row));
            rgb.extend_from_slice(line.unwrap_or(&[0; (sofa::SHOT.0 * 3) as usize]));
        }
    }
    rgb.extend_from_slice(&now);
    Glance { jpeg: jpeg(&rgb, (WIDE, size.1 + sofa::SHOT.1)), ..about }
}

/// The whole of a game, small; nothing when the screen comes back black.
fn picture(w: &win32::FrontWindow) -> Option<(Vec<u8>, (i32, i32))> {
    let k = (GAME_WIDTH as f32 / w.rect.width as f32).min(1.0);
    let size = ((w.rect.width as f32 * k) as i32, (w.rect.height as f32 * k) as i32);
    let rgb = win32::grab(w.rect, size)?;
    (rgb.iter().map(|v| u64::from(*v)).sum::<u64>() / rgb.len().max(1) as u64 > BLACK).then_some((rgb, size))
}

fn glance(w: &win32::FrontWindow) -> Glance {
    let about = Glance { app: w.program.clone(), title: reflex::scrub(&w.title), game: w.game, ..Default::default() };
    if w.game {
        // Only the picture on the screen: nothing asks the game itself.
        return picture(w).map(|(rgb, size)| Glance { jpeg: jpeg(&rgb, size), ..about }).unwrap_or_default();
    }
    let k = (LONGEST as f32 / w.rect.width.max(w.rect.height) as f32).min(1.0);
    let size = ((w.rect.width as f32 * k) as i32, (w.rect.height as f32 * k) as i32);
    let jpeg = win32::grab(w.rect, size).and_then(|rgb| jpeg(&rgb, size));
    let mut text = outline(&w.title).unwrap_or_default();
    if text.len() < FEW_LETTERS {
        let size = (w.rect.width, w.rect.height);
        text = win32::grab(w.rect, size).map(|rgb| reading::words(&rgb, size).join("\n")).unwrap_or_default();
    }
    Glance { text: reflex::scrub(&text).chars().take(LETTERS).collect(), jpeg, people: people(&w.title, &w.program), ..about }
}

/// The names in the window's own tree, from the `agent-desktop` her hands use, when it is on this PC.
///
/// He may have changed windows meanwhile: only the one that was judged fit for her eyes is read.
fn outline(title: &str) -> Option<String> {
    use std::os::windows::process::CommandExt;
    const NO_WINDOW: u32 = 0x0800_0000;
    let home = std::path::PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join("pi-agent-desktop");
    let newest = std::fs::read_dir(&home).ok()?.flatten().map(|d| d.path().join("agent-desktop.exe")).filter(|p| p.exists())
        .max_by_key(|p| p.metadata().and_then(|m| m.modified()).ok())?;
    let run = |args: &[&str]| -> Option<serde_json::Value> {
        let mut child = std::process::Command::new(&newest).args(args).env("AGENT_DESKTOP_HOME", home.join("state")).creation_flags(NO_WINDOW)
            .stdin(std::process::Stdio::null()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::null()).spawn().ok()?;
        let mut out = child.stdout.take()?;
        let reader = std::thread::spawn(move || {
            let mut text = String::new();
            std::io::Read::read_to_string(&mut out, &mut text).map(|_| text)
        });
        let began = Instant::now();
        while !matches!(child.try_wait(), Ok(Some(_))) {
            if began.elapsed() > TREE_WAIT {
                let _ = child.kill();
                return None;
            }
            std::thread::sleep(Duration::from_millis(15));
        }
        serde_json::from_str(&reader.join().ok()?.ok()?).ok()
    };
    let windows = run(&["list-windows"])?;
    // Not in front when he types to her: then the title alone tells which.
    let named: Vec<_> = windows["data"].as_array()?.iter().filter(|w| w["title"].as_str() == Some(title)).collect();
    let id = named.iter().find(|w| w["is_focused"] == true).or(named.first())?["id"].as_str()?.to_string();
    let tree = run(&["snapshot", "--window-id", &id, "--max-depth", "10"])?;
    let mut lines = Vec::<String>::new();
    gather(&tree["data"], &mut lines);
    Some(lines.join("\n"))
}

/// Every name and value of a tree, each once in a row.
fn gather(node: &serde_json::Value, out: &mut Vec<String>) {
    match node {
        serde_json::Value::Array(all) => all.iter().for_each(|n| gather(n, out)),
        serde_json::Value::Object(map) => {
            for key in ["name", "value", "text"] {
                if let Some(t) = map.get(key).and_then(|v| v.as_str()).map(str::trim).filter(|t| t.len() > 2)
                    && out.last().is_none_or(|l| l != t)
                {
                    out.push(t.to_string());
                }
            }
            map.values().filter(|v| v.is_array() || v.is_object()).for_each(|v| gather(v, out));
        }
        _ => {}
    }
}

fn jpeg(rgb: &[u8], size: (i32, i32)) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 72).encode(rgb, size.0 as u32, size.1 as u32, image::ExtendedColorType::Rgb8).ok()?;
    Some(out)
}

/// How long each part takes on this PC, and how much it finds; never what it finds.
pub fn time() {
    let clock = |what: &str, from: std::time::Instant, found: String| format!("{what}: {:.0} ms, {found}\n", from.elapsed().as_secs_f32() * 1000.0);
    let now = std::time::Instant::now;
    let (mut out, t) = (String::new(), now());
    let Some(w) = win32::front_window() else { return };
    out += &clock("janela", t, format!("{} {}x{}, reservada: {}", w.program, w.rect.width, w.rect.height, w.secret || private(&w.title, &w.program)));
    let t = now();
    let small = win32::grab(w.rect, SMALL);
    out += &clock("miniatura", t, format!("{}", small.is_some()));
    let k = (LONGEST as f32 / w.rect.width.max(w.rect.height) as f32).min(1.0);
    let size = ((w.rect.width as f32 * k) as i32, (w.rect.height as f32 * k) as i32);
    let t = now();
    let rgb = win32::grab(w.rect, size).unwrap_or_default();
    out += &clock("captura", t, format!("{size:?}, brilho {}", rgb.iter().map(|v| u64::from(*v)).sum::<u64>() / rgb.len().max(1) as u64));
    let t = now();
    out += &clock("jpeg", t, format!("{} KB", jpeg(&rgb, size).map_or(0, |j| j.len() / 1024)));
    for (name, size) in [("texto reduzido", size), ("texto inteiro", (w.rect.width, w.rect.height))] {
        let rgb = win32::grab(w.rect, size).unwrap_or_default();
        let t = now();
        let lines = reading::words(&rgb, size);
        out += &clock(name, t, format!("{} linhas, {} letras, título achado: {}", lines.len(), lines.iter().map(String::len).sum::<usize>(), lines.iter().any(|l| l.split(' ').filter(|p| p.len() > 4 && w.title.contains(*p)).count() > 1)));
    }
    let t = now();
    let playing = reading::playing();
    out += &clock("tocando", t, playing.map_or("nada".into(), |p| format!("{} (título de {} letras)", p.from, p.title.len())));
    let _ = std::fs::write(std::env::temp_dir().join("rika-olhos.txt"), out);
}

#[derive(Default)]
struct Watch {
    last: Vec<u8>,
    known: Vec<u8>,
    restless: u32,
}

impl Watch {
    /// Something new is there and it has come to rest.
    fn sees(&mut self, now: Vec<u8>) -> bool {
        let apart = |a: &[u8], b: &[u8]| if a.len() == b.len() { a.iter().zip(b).map(|(a, b)| f32::from(a.abs_diff(*b))).sum::<f32>() / a.len() as f32 } else { 255.0 };
        let still = apart(&now, &self.last) < SAME;
        self.restless = if still { 0 } else { self.restless + 1 };
        let new = (still && apart(&now, &self.known) > NEW) || self.restless >= RESTLESS;
        if new {
            self.known.clone_from(&now);
            self.restless = 0;
        }
        self.last = now;
        new
    }
}

/// A program that a game shop installed, but for the ones that are no game.
pub fn is_game(path: &str) -> bool {
    const SHOPS: [&str; 5] = [r"\steamapps\common\", r"\xboxgames\", r"\epic games\", r"\riot games\", r"\gog galaxy\games\"];
    const OTHERS: [&str; 7] = ["wallpaper", "vtube studio", "steamworks", "steamvr", "launcher", "soundpad", "obs studio"];
    let path = path.to_lowercase();
    SHOPS.iter().any(|s| path.contains(s)) && !OTHERS.iter().any(|o| path.contains(o))
}

/// Where he talks with other people. What they write is theirs too.
pub fn people(title: &str, program: &str) -> bool {
    const PLACES: [&str; 14] = ["whatsapp", "telegram", "signal", "messenger", "discord", "slack", "teams", "outlook", "thunderbird", "gmail", "e-mail", "caixa de entrada", "inbox", "direct"];
    let (title, program) = (title.to_lowercase(), program.to_lowercase());
    PLACES.iter().any(|p| program.contains(p) || title.contains(p))
}

/// Not for her eyes, by what the window is called.
/// The song that plays, for "what song is this?". Nothing with her eyes closed.
pub fn music() -> Option<String> {
    let p = Some(()).filter(|()| open()).and_then(|()| reading::playing())?;
    (p.is_music() && !private(&p.title, "")).then(|| if p.artist.is_empty() { p.title } else { format!("{}, de {}", p.title, p.artist) })
}

fn private(title: &str, program: &str) -> bool {
    const PROGRAMS: [&str; 9] = ["1password", "bitwarden", "keepass", "lastpass", "dashlane", "protonpass", "authenticator", "consent", "credentialuibroker"];
    const WORDS: [&str; 44] = [
        "senha", "password", "passkey", "passphrase", "credencia", "credential", "secret", "token", "api key", ".env", "vault", "cofre", "2fa", "verificação em duas", "autenticador", "authenticator",
        "login", "sign in", "log in", "iniciar sessão", "fazer login",
        "banco", "bank", "itaú", "itau", "bradesco", "santander", "caixa econômica", "picpay", "mercado pago", "paypal", "fatura", "cartão", "carteira", "wallet", "metamask", "checkout", "imposto de renda",
        "anônim", "incognito", "inprivate", "private browsing", "navegação privada", "guia privada",
    ];
    let (title, program) = (title.to_lowercase().replace("banco de dados", ""), program.to_lowercase());
    PROGRAMS.iter().any(|p| program.contains(p)) || WORDS.iter().any(|w| title.contains(w))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn secrets_and_money_are_never_looked_at() {
        for (title, program) in [("Itaú - Internet Banking - Brave", "brave"), ("Vault", "Bitwarden"), ("Nova guia anônima - Google Chrome", "chrome"), (".env - loja - Visual Studio Code", "code"), ("Fazer login no GitHub", "brave"), ("Redefinir SENHA", "msedge")] {
            assert!(private(title, program), "{title}");
        }
        for (title, program) in [("main.rs - pi-avatar - Visual Studio Code", "code"), ("Banco de dados - DBeaver", "dbeaver"), ("Como fazer macarronada - YouTube - Brave", "brave")] {
            assert!(!private(title, program), "{title}");
        }
        assert!(is_game(r"E:\SteamLibrary\steamapps\common\Palworld\Pal\Binaries\Win64\Palworld-Win64-Shipping.exe") && !is_game(r"C:\Program Files\Brave\brave.exe"));
        assert!(people("(3) WhatsApp - Brave", "brave") && people("Caixa de entrada (2) - Gmail", "chrome") && !people("cart.ts - loja", "code"));
    }
}
