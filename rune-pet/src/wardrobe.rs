//! Her clothes. `models/roupas/index.json` says which there are and her brain which one she wears (`outfit`). The new ones
//! are read and sent to the GPU on other threads, and go on when she is free: a frost climbs from her feet while she
//! turns, and what it leaves behind is the new outfit.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use glam::{Quat, Vec3};
use serde::Deserialize;

use crate::props::{Cloud, PropVertex};
use crate::protocol::GestureKind;
use crate::renderer::NextModel;

/// What a character wears in her own file.
pub const BASE: &str = "padrao";
/// When the frost starts to climb after she begins to turn, and how long it takes: the turn of the clip.
const TURN_SEC: f32 = 0.55;
const CLIMB_SEC: f32 = 1.15;
/// How tall every character is here, hat and all, in metres.
const TALL: f32 = 1.75;
/// The light that stays in the air after it.
const AFTER_SEC: f32 = 0.9;

#[derive(Deserialize)]
struct Outfit {
    file: String,
    /// Whose it is.
    #[serde(default = "neve")]
    of: String,
}

fn neve() -> String {
    "neve".into()
}

/// The file of an outfit of this character, or nothing: then she wears her own.
pub fn file(root: &Path, character: &str, name: &str) -> Option<PathBuf> {
    let dir = root.join("models/roupas");
    let text = std::fs::read(dir.join("index.json")).ok()?;
    let mut all: HashMap<String, Outfit> = serde_json::from_slice(&text).inspect_err(|e| eprintln!("roupas/index.json: {e}")).ok()?;
    all.remove(name).filter(|o| o.of == character && Path::new(&o.file).file_name().is_some_and(|f| f == o.file.as_str())).map(|o| dir.join(o.file)).filter(|p| p.is_file())
}

/// The outfit a file has.
pub fn name_of(file: &Path) -> String {
    let ours = file.parent().is_some_and(|dir| dir.ends_with("roupas"));
    file.file_stem().filter(|_| ours).map_or(BASE.into(), |s| s.to_string_lossy().into_owned())
}

type Read = (String, Result<NextModel, String>);

pub struct Wardrobe {
    pub wears: String,
    /// What her brain asked for last, whoever is here.
    asked: String,
    /// What this one has of it, and its file.
    wants: (String, PathBuf),
    /// The outfit on its way: being read, on its way to the GPU, or waiting for her.
    coming: Option<String>,
    read: Arc<Mutex<Option<Read>>>,
    /// For the renderer to take.
    next: Option<(String, NextModel)>,
    ready: bool,
    /// The pictures of her body that are on the GPU: see `VrmModel::shared`.
    pub there: Arc<HashSet<usize>>,
    /// Seconds since she began to change.
    change: Option<f32>,
    /// The flakes that go up with it, low and high, and the dust they leave.
    flakes: [Cloud; 3],
}

impl Wardrobe {
    pub fn new(wears: String) -> Self {
        let cloud = |kind: &str, count, size, until| Cloud { kind: kind.into(), bone: String::new(), at: [0.0; 3], from: 0.0, until, count, size };
        let flakes = [cloud("swirl", 90, 0.42, CLIMB_SEC + 0.35), cloud("swirl", 60, 0.30, CLIMB_SEC + 0.2), cloud("dust", 120, 0.75, CLIMB_SEC + AFTER_SEC)];
        Self { asked: wears.clone(), wants: (wears.clone(), PathBuf::new()), wears, coming: None, read: Arc::default(), next: None, ready: false, there: Arc::default(), change: None, flakes }
    }

    pub fn asked(&self) -> &str {
        &self.asked
    }

    /// Her brain says what to wear. `file`: of that outfit, when it is there and is hers; `own`: her own. Another name changes nothing.
    pub fn want(&mut self, name: &str, file: Option<PathBuf>, own: Option<PathBuf>) {
        self.asked = name.to_string();
        if let Some(path) = if name == BASE { own } else { file } {
            self.wants = (name.to_string(), path);
        }
    }

    /// Another character came in, dressed for good.
    pub fn dressed(&mut self, wears: &str) {
        *self = Self { asked: self.asked.clone(), ..Self::new(wears.to_string()) };
    }

    /// `free`: she can turn now. Says what she does with it.
    pub fn step(&mut self, dt: f32, free: bool, seated: bool) -> Option<GestureKind> {
        if let Some(t) = &mut self.change {
            *t += dt;
            if *t > TURN_SEC + CLIMB_SEC + AFTER_SEC {
                self.wears = self.coming.take().unwrap_or_default();
                self.change = None;
                self.ready = false;
                crate::config::save_outfit(&self.wears);
            }
            return None;
        }
        if self.coming.is_none() {
            // Not read before she can turn: two outfits in memory only for the time it takes.
            if free && self.wants.0 != self.wears {
                self.coming = Some(self.wants.0.clone());
                let ((name, path), read, there) = (self.wants.clone(), self.read.clone(), self.there.clone());
                let fetch = move || {
                    let answer = crate::characters::clothes(&path, &there).map(|model| NextModel { path, model: Box::new(model) });
                    *read.lock().unwrap_or_else(|e| e.into_inner()) = Some((name, answer));
                };
                if rune::is_headless() {
                    fetch();
                } else {
                    let _ = std::thread::Builder::new().name("clothes".into()).spawn(fetch);
                }
            }
            return None;
        }
        let answer = self.read.lock().unwrap_or_else(|e| e.into_inner()).take();
        match answer {
            Some((name, Ok(next))) if name == self.wants.0 => {
                self.next = Some((name, next));
                // A capture has no frames in between: there the renderer makes it ready when it draws.
                self.ready = rune::is_headless();
            }
            Some((name, answer)) => {
                if let Err(why) = answer {
                    eprintln!("roupa {name}: {why}");
                    self.wants.0 = self.wears.clone();
                }
                self.coming = None;
                return None;
            }
            None => {}
        }
        if !self.ready {
            return None;
        }
        // He asked for another one while this one waited.
        if self.coming.as_deref() != Some(self.wants.0.as_str()) {
            (self.coming, self.ready) = (None, false);
            return None;
        }
        if free {
            self.change = Some(0.0);
            return GestureKind::from_name(if seated { "ta_da" } else { "twirl" });
        }
        None
    }

    pub fn take(&mut self) -> Option<(String, NextModel)> {
        self.next.take()
    }

    /// The renderer has it on the GPU.
    pub fn arrived(&mut self) {
        self.ready = true;
    }

    /// Still waiting to go on, or on already in a capture that skipped the change; what he no longer asks for is let go.
    pub fn expects(&self, name: &str) -> bool {
        self.coming.as_deref() == Some(name) || self.wears == name
    }

    /// What is on her now, or goes on now.
    pub fn on(&self) -> &str {
        self.change.and(self.coming.as_deref()).unwrap_or(&self.wears)
    }

    /// She is changing: how high the frost is.
    pub fn frost(&self) -> Option<f32> {
        let p = ((self.change? - TURN_SEC) / CLIMB_SEC).clamp(0.0, 1.0);
        let eased = p * p * (3.0 - 2.0 * p) * 0.6 + p * 0.4;
        Some(-0.12 + eased * (TALL + 0.55))
    }

    pub fn draw(&self, out: &mut Vec<PropVertex>) {
        let (Some(t), Some(line)) = (self.change, self.frost()) else { return };
        let [low, high, dust] = &self.flakes;
        let at = |y: f32, t: f32| (Vec3::new(0.0, y, 0.0), Quat::from_rotation_y(t * 5.0), 1.0);
        let t = t - TURN_SEC + 0.15;
        if t > 0.0 {
            // Flat rings: `swirl` scatters over half of its size, up and down.
            crate::ice::cloud(low, t, 1.0, at(line - 0.06, t), out);
            crate::ice::cloud(high, t, 1.0, at(line + 0.10, t), out);
        }
        if t > 0.25 {
            crate::ice::cloud(dust, t - 0.25, 0.8, at(line.min(TALL * 0.6), 0.0), out);
        }
    }
}
