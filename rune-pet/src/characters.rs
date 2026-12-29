//! The characters he can choose: every `.vrm` that came with the program and every one in his own
//! folder, `%APPDATA%/pi-avatar/models`.

use std::collections::HashSet;
use std::io::{Read, Seek};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use crate::poses::PoseMap;
use crate::renderer::{NextModel, window_view_proj};
use crate::stream::Figure;
use crate::vrm::VrmModel;

#[derive(Clone, Debug, PartialEq)]
pub struct Character {
    /// The file name without `.vrm`: how `pet.json` and the companion call it.
    pub stem: String,
    pub name: String,
    pub path: PathBuf,
}

pub struct Loaded {
    pub stem: String,
    pub next: NextModel,
    pub figure: Figure,
}

/// The answer of the last [`load`], for the pet to pick up.
static READY: Mutex<Option<Result<Loaded, String>>> = Mutex::new(None);

pub fn folder() -> Option<PathBuf> {
    let dir = PathBuf::from(std::env::var_os("APPDATA")?).join("pi-avatar/models");
    std::fs::create_dir_all(&dir).ok()?;
    Some(dir)
}

fn is_vrm(path: &Path) -> bool {
    path.extension().is_some_and(|e| e.eq_ignore_ascii_case("vrm"))
}

/// The name its author gave it, from the header alone.
fn title(path: &Path) -> Option<String> {
    let mut file = std::fs::File::open(path).ok()?;
    let mut head = [0u8; 20];
    file.read_exact(&mut head).ok()?;
    file.seek(std::io::SeekFrom::Start(20)).ok()?;
    let mut json = Vec::new();
    file.take(u64::from(u32::from_le_bytes(head[12..16].try_into().ok()?))).read_to_end(&mut json).ok()?;
    let doc: serde_json::Value = serde_json::from_slice(&json).ok()?;
    let name = doc.pointer("/extensions/VRMC_vrm/meta/name").or_else(|| doc.pointer("/extensions/VRM/meta/title"))?;
    name.as_str().map(str::trim).filter(|n| !n.is_empty()).map(str::to_string)
}

pub fn list(root: &Path) -> Vec<Character> {
    let mut all: Vec<Character> = Vec::new();
    for dir in [Some(root.join("models")), folder()].into_iter().flatten() {
        let mut found: Vec<PathBuf> = std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| is_vrm(p)).collect();
        found.sort();
        for path in found {
            let Some(stem) = path.file_stem().map(|s| s.to_string_lossy().into_owned()) else { continue };
            // His own file wins over a bundled one of the same name.
            all.retain(|c| c.stem != stem);
            all.push(Character { name: title(&path).unwrap_or_else(|| stem.clone()), stem, path });
        }
    }
    all
}

/// Copies a file he picked or dropped into his folder.
pub fn import(file: &Path) -> Result<String, String> {
    let stem = file.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    if !is_vrm(file) {
        return Err(format!("\"{stem}\" não é um arquivo .vrm."));
    }
    let target = folder().ok_or("Não achei a pasta de personagens.")?.join(format!("{stem}.vrm"));
    if file != target {
        std::fs::copy(file, &target).map_err(|e| format!("Não consegui copiar \"{stem}\": {e}."))?;
    }
    Ok(stem)
}

pub fn read(path: &Path, poses: &PoseMap) -> Result<(VrmModel, Figure), String> {
    let mut model = body(path, &HashSet::new())?;
    let figure = model.figure(poses);
    model.pack();
    Ok((model, figure))
}

/// Another outfit of someone who is already here: the room she takes stays, and so do the pictures that are `there`.
pub fn clothes(path: &Path, there: &HashSet<usize>) -> Result<VrmModel, String> {
    let mut model = body(path, there)?;
    model.pack();
    Ok(model)
}

fn body(path: &Path, there: &HashSet<usize>) -> Result<VrmModel, String> {
    // A malformed file can point anywhere; the reader must not take her down with it.
    let mut model = std::panic::catch_unwind(|| VrmModel::load_beside(path, there)).unwrap_or_else(|_| Err("o arquivo está quebrado".into()))?;
    if model.meshes.iter().all(|m| m.primitives.is_empty()) || !model.humanoid_bones.contains_key("head") {
        return Err("o arquivo não tem um corpo humano".into());
    }
    model.fit_to_window(window_view_proj());
    Ok(model)
}

/// Reads a character on its own thread; [`take`] has the answer.
pub fn load(who: Character, poses: PoseMap) {
    let _ = std::thread::Builder::new().name("character".into()).spawn(move || {
        let answer = read(&who.path, &poses)
            .map(|(model, figure)| Loaded { stem: who.stem, next: NextModel { path: who.path, model: Box::new(model) }, figure })
            .map_err(|why| format!("Não consegui usar \"{}\": {why}.", who.name));
        *READY.lock().unwrap_or_else(|e| e.into_inner()) = Some(answer);
    });
}

pub fn take() -> Option<Result<Loaded, String>> {
    READY.lock().unwrap_or_else(|e| e.into_inner()).take()
}
