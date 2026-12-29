//! What she notices on her own, from words and music alone: a song begins, a test passes, a build breaks. No model takes part.

use std::collections::{HashMap, HashSet};

use crate::reading::Playing;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Reflex {
    pub kind: &'static str,
    pub gesture: &'static str,
    pub title: String,
    pub artist: String,
}

/// The same thing again this soon is nothing new, in seconds.
const AGAIN: f64 = 600.0;
const TOOLS: [&str; 16] = ["windowsterminal", "powershell", "pwsh", "cmd", "code", "code - insiders", "cursor", "zed", "idea64", "webstorm64", "pycharm64", "rider64", "devenv", "genexus", "godot", "robloxstudiobeta"];
const BROKE: [&str; 11] = ["error:", "erro:", "error[", "traceback (most", "panicked at", "fatal:", "build failed", "tests failed", "falhou", "unhandled exception", "command not found"];
const WORKED: [&str; 9] = ["test result: ok", "tests passed", "all checks passed", "build succeeded", "compiled successfully", "deploy complete", "deployed to production", "publicado com sucesso", "concluído com sucesso"];
const WON: [&str; 6] = ["victory", "vitória", "you win", "you won", "winner winner", "você venceu"];
const LOST: [&str; 6] = ["defeat", "derrota", "game over", "you died", "você morreu", "você perdeu"];
const OFFLINE: [&str; 5] = ["err_internet_disconnected", "err_name_not_resolved", "no internet", "sem internet", "não é possível acessar esse site"];

#[derive(Default)]
pub struct Reflexes {
    known: HashSet<String>,
    program: String,
    playing: Option<Playing>,
    listened: bool,
    told: HashMap<&'static str, f64>,
}

impl Reflexes {
    pub fn hears(&mut self, now: f64, playing: Option<Playing>) -> Option<Reflex> {
        let changed = playing != self.playing;
        // What was already playing when she arrived is not news.
        let first = !std::mem::replace(&mut self.listened, true);
        self.playing.clone_from(&playing);
        let song = playing.filter(|_| changed && !first)?;
        let (kind, gesture) = if song.is_music() { ("music", "headphones") } else { ("video", "lean_in") };
        self.once(now, kind)?;
        Some(Reflex { kind, gesture, title: clean(&song.title), artist: clean(song.artist.trim_end_matches("- Topic").trim_end_matches("VEVO")) })
    }

    pub fn reads(&mut self, now: f64, program: &str, lines: &[String]) -> Option<Reflex> {
        let lines: Vec<String> = lines.iter().map(|l| l.to_lowercase()).collect();
        // In another window everything is new to her and nothing just happened.
        let same = std::mem::replace(&mut self.program, program.to_string()) == program;
        let new: Vec<&String> = lines.iter().filter(|l| !self.known.contains(*l)).collect();
        let has = |words: &[&str]| new.iter().any(|l| words.iter().any(|w| l.contains(w)));
        // A big word alone on its line, not a sentence about it.
        let shouts = |words: &[&str]| new.iter().any(|l| l.len() < 24 && words.iter().any(|w| l.contains(w)));
        let tool = TOOLS.contains(&program);
        let found = if has(&OFFLINE) {
            Some(("offline", "shrug"))
        } else if !same {
            None
        } else if tool && has(&BROKE) {
            Some(("broke", "facepalm"))
        } else if tool && has(&WORKED) {
            Some(("worked", "fist_pump"))
        } else if !tool && shouts(&WON) {
            Some(("won", "cheer"))
        } else if !tool && shouts(&LOST) {
            Some(("lost", "gasp"))
        } else {
            None
        };
        self.known = lines.into_iter().collect();
        let (kind, gesture) = found?;
        // The next match may end soon after this one.
        if matches!(kind, "won" | "lost") && self.told.get(kind).is_some_and(|t| now - t > AGAIN / 5.0) {
            self.told.remove(kind);
        }
        self.once(now, kind)?;
        Some(Reflex { kind, gesture, title: String::new(), artist: String::new() })
    }

    fn once(&mut self, now: f64, kind: &'static str) -> Option<()> {
        (self.told.get(kind).is_none_or(|t| now - t > AGAIN)).then(|| {
            self.told.insert(kind, now);
        })
    }
}

/// A title as one would say it: without what is in brackets or after a bar.
fn clean(title: &str) -> String {
    let mut depth = 0;
    let plain: String = title.chars().filter(|c| {
        depth += i32::from("([{".contains(*c)) - i32::from(")]}".contains(*c));
        depth <= 0 && !")]}".contains(*c)
    }).collect();
    plain.split(['|', '•']).next().unwrap_or_default().split_whitespace().collect::<Vec<_>>().join(" ").chars().take(60).collect()
}

/// Without what says who somebody is or opens a door: addresses, long numbers and keys.
pub fn scrub(text: &str) -> String {
    text.split_inclusive(char::is_whitespace).map(|word| {
        let bare = word.trim();
        let digits = bare.chars().filter(char::is_ascii_digit).count();
        let mixed = bare.len() >= 20 && digits >= 3 && bare.chars().any(char::is_alphabetic) && bare.chars().all(|c| c.is_ascii_alphanumeric() || "-_.=+/".contains(c));
        let hidden = if bare.contains('@') && bare.contains('.') { "[e-mail]" } else if mixed { "[chave]" } else if digits >= 8 { "[número]" } else { return word.to_string() };
        word.replace(bare, hidden)
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn personal_data_is_scrubbed_and_words_stay() {
        assert_eq!(scrub("Fale com ana@loja.com ou 48999887766, senha sk-a1b2c3d4e5f6g7h8i9j0 ok"), "Fale com [e-mail] ou [número] senha [chave] ok");
        assert_eq!(scrub("CPF 123.456.789-09\nerro na linha 2026"), "CPF [número]\nerro na linha 2026");
    }

    #[test]
    fn only_what_just_happened_is_a_reflex() {
        let mut r = Reflexes::default();
        let lines = |l: &[&str]| l.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(r.reads(0.0, "code", &lines(&["error: velho"])), None, "it was there when she looked");
        assert_eq!(r.reads(2.0, "code", &lines(&["error: velho", "error: novo"])).unwrap().kind, "broke");
        assert_eq!(r.reads(4.0, "code", &lines(&["error: outro"])), None, "once is enough");
        assert_eq!(r.reads(6.0, "code", &lines(&["test result: ok. 98 passed"])).unwrap().kind, "worked");
        let song = |t: &str| Some(Playing { title: t.into(), artist: "Daft Punk".into(), from: "spotify.exe".into() });
        assert_eq!(r.hears(0.0, song("Harder")), None);
        assert_eq!(r.hears(9.0, song("One More Time (Official Video) | HD")).unwrap().title, "One More Time");
    }
}
