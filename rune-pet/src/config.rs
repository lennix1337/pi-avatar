//! `%APPDATA%/pi-avatar/pet.json`: where the companion is and how she shows. Fields this version
//! does not know stay in the file.

use std::path::PathBuf;

use serde_json::{Map, Value, json};

fn path() -> Option<PathBuf> {
    Some(PathBuf::from(std::env::var_os("APPDATA")?).join("pi-avatar/pet.json"))
}

/// `None` when the file is there but is not a JSON object: it must not be overwritten.
fn read() -> Option<Map<String, Value>> {
    match std::fs::read_to_string(path()?) {
        Ok(text) => serde_json::from_str(&text).ok(),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Some(Map::new()),
        Err(_) => None,
    }
}

pub fn companion() -> Option<String> {
    read()?.get("companion")?.as_str().map(str::to_string)
}

/// The key he holds to talk to her from anywhere.
pub fn talk_key() -> String {
    let set = read().and_then(|f| f.get("talk_key")?.as_str().map(str::to_string));
    set.unwrap_or_else(|| "Ctrl+Alt+R".into())
}

/// He left the microphone open: it opens again with her.
pub fn mic_open() -> bool {
    read().and_then(|f| f.get("mic")?.as_bool()).unwrap_or(false)
}

pub fn save_mic(open: bool) {
    change(|file| {
        file.insert("mic".into(), open.into());
    });
}

/// She may look at his screen.
pub fn eyes_open() -> bool {
    read().and_then(|f| f.get("eyes")?.as_bool()).unwrap_or(true)
}

pub fn save_eyes(open: bool) {
    change(|file| {
        file.insert("eyes".into(), open.into());
    });
}

/// Changes the file, keeping everything else in it.
fn change(edit: impl FnOnce(&mut Map<String, Value>)) {
    static ONE: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
    let (Some(path), Some(mut file)) = (path(), read()) else { return };
    edit(&mut file);
    let draft = path.with_extension("json.tmp");
    let _ = path.parent().map(std::fs::create_dir_all);
    let text = serde_json::to_string_pretty(&file).unwrap_or_default();
    if let Err(e) = std::fs::write(&draft, text).and_then(|()| std::fs::rename(&draft, &path)) {
        eprintln!("não gravei {}: {e}", path.display());
    }
}

/// The chosen character, by file name without `.vrm`.
pub fn character() -> Option<String> {
    read()?.get("character")?.as_str().map(str::to_string)
}

pub fn save_character(stem: &str) {
    change(|file| {
        file.insert("character".into(), stem.into());
    });
}

/// The outfit she wore last, so that she starts in it.
pub fn outfit() -> Option<String> {
    read()?.get("outfit")?.as_str().map(str::to_string)
}

/// Away from the thread that draws: a slow disk held her still for a third of a second.
pub fn save_outfit(name: &str) {
    if !rune::is_headless() {
        let name = name.to_string();
        let _ = std::thread::Builder::new().name("config".into()).spawn(move || {
            change(|file| {
                file.insert("outfit".into(), name.into());
            });
        });
    }
}

/// The big mode: on or off, height as a fraction of the screen, and where he left her feet line
/// (bottom centre of the frame, desktop pixels).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Stage {
    pub big: bool,
    pub size: f32,
    pub at: Option<(i32, i32)>,
}

pub const SIZES: (f32, f32) = (0.30, 0.80);

impl Default for Stage {
    fn default() -> Self {
        Self { big: false, size: 0.45, at: None }
    }
}

impl Stage {
    pub fn load() -> Self {
        let file = read().unwrap_or_default();
        let px = |key: &str| file.get(key).and_then(Value::as_i64).and_then(|v| i32::try_from(v).ok());
        let size = file.get("size").and_then(Value::as_f64).map_or(Self::default().size, |s| s as f32);
        Self {
            big: file.get("mode").and_then(Value::as_str) == Some("grande"),
            size: size.clamp(SIZES.0, SIZES.1),
            at: px("x").zip(px("y")),
        }
    }

    pub fn save(self) {
        change(|file| {
            file.insert("mode".into(), json!(if self.big { "grande" } else { "pequeno" }));
            file.insert("size".into(), json!((f64::from(self.size) * 1000.0).round() / 1000.0));
            if let Some((x, y)) = self.at {
                file.insert("x".into(), json!(x));
                file.insert("y".into(), json!(y));
            }
        });
    }
}
