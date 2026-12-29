//! Companion protocol (`companion/PROTOCOL.md`): one JSON object per line.
//!
//! Parsing is lenient on purpose: unknown fields are ignored and an invalid line yields `None`,
//! so one bad message never drops the connection or the frames around it.

use base64::{Engine, prelude::BASE64_STANDARD};
use serde_json::Value;
use std::sync::Arc;

use crate::free::Move;
use crate::show::How;
use crate::target::Target;

/// Longest line the pet will look at; anything larger is dropped unparsed.
pub const MAX_LINE_BYTES: usize = 4 * 1024 * 1024;
/// Only `audio` needs a long line; the rest waits in the UI inbox, so it stays small.
const MAX_MESSAGE_BYTES: usize = 64 * 1024;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Visemes {
    pub aa: f32,
    pub ih: f32,
    pub ou: f32,
    pub ee: f32,
    pub oh: f32,
}

impl Visemes {
    pub fn to_array(self) -> [f32; 5] {
        [self.aa, self.ih, self.ou, self.ee, self.oh]
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EmotionKind {
    #[default]
    Neutral,
    Happy,
    Angry,
    Sad,
    Relaxed,
    Surprised,
    Smug,
    Teasing,
    Embarrassed,
    Bored,
    Excited,
    Confused,
    /// Firm and caring: something broke or cannot wait.
    Serious,
}

impl EmotionKind {
    pub fn from_name(name: &str) -> Option<Self> {
        Some(match name.trim().to_ascii_lowercase().as_str() {
            "neutral" => Self::Neutral,
            "happy" => Self::Happy,
            "angry" => Self::Angry,
            "sad" => Self::Sad,
            "relaxed" => Self::Relaxed,
            "surprised" => Self::Surprised,
            "smug" => Self::Smug,
            "teasing" => Self::Teasing,
            "embarrassed" => Self::Embarrassed,
            "bored" => Self::Bored,
            "excited" => Self::Excited,
            "confused" => Self::Confused,
            "serious" => Self::Serious,
            _ => return None,
        })
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GestureKind {
    Wave,
    Cheer,
    Nod,
    Shake,
    Tilt,
    Laugh,
    Shrug,
    LeanIn,
    LookAway,
    /// Any other that has a clip, by its place in the library.
    Clip(usize),
}

impl GestureKind {
    pub fn from_name(name: &str) -> Option<Self> {
        Some(match name.trim().to_ascii_lowercase().as_str() {
            "wave" => Self::Wave,
            "cheer" => Self::Cheer,
            "nod" => Self::Nod,
            "shake" => Self::Shake,
            "tilt" => Self::Tilt,
            "laugh" => Self::Laugh,
            "shrug" => Self::Shrug,
            "lean_in" => Self::LeanIn,
            "look_away" => Self::LookAway,
            other => Self::Clip(crate::motion::library().gesture(other)?),
        })
    }
}

/// The emotion a lasting mood rests in.
fn resting(mood: &str) -> Option<EmotionKind> {
    Some(match mood {
        "calma" => EmotionKind::Neutral,
        "alegre" => EmotionKind::Happy,
        "empolgada" => EmotionKind::Excited,
        "carinhosa" | "sonolenta" => EmotionKind::Relaxed,
        "manhosa" => EmotionKind::Embarrassed,
        "chateada" => EmotionKind::Sad,
        "brava" => EmotionKind::Angry,
        _ => return None,
    })
}

/// One sentence of her voice. Empty `pcm`: another body is talking and only the mouth moves.
#[derive(Clone, Debug, PartialEq)]
pub struct Sentence {
    pub rate: u32,
    pub pcm: Vec<i16>,
    pub fps: f32,
    pub mouth: Vec<[f32; 5]>,
    pub seconds: f32,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BoardState {
    Trabalhando,
    Esperando,
    #[default]
    Livre,
    SemSinal,
}

#[derive(Clone, Debug, Default, PartialEq, serde::Deserialize)]
#[serde(default)]
pub struct Agent {
    pub name: String,
    pub task: String,
    pub step: String,
}

/// What she is doing right now.
#[derive(Clone, Debug, Default, PartialEq, serde::Deserialize)]
#[serde(default)]
pub struct Board {
    pub state: BoardState,
    pub title: String,
    pub step: String,
    /// The job in two to four words, when the brain has them.
    pub brief: String,
    pub agents: Vec<Agent>,
    pub pending: u32,
    pub said: String,
    pub panel: String,
    #[serde(deserialize_with = "lenient")]
    pub todo: Vec<Todo>,
    #[serde(deserialize_with = "lenient")]
    pub today: Today,
    #[serde(deserialize_with = "lenient")]
    pub quota: Vec<Quota>,
    #[serde(deserialize_with = "lenient")]
    pub links: Vec<Link>,
    /// Present while she operates his PC.
    #[serde(deserialize_with = "lenient")]
    pub hands: Option<Hands>,
    /// What does not work now, and what was finished in the last day. Absent from an older companion.
    #[serde(deserialize_with = "lenient")]
    pub down: Option<Vec<String>>,
    #[serde(deserialize_with = "lenient")]
    pub finished: Option<Vec<Value>>,
}

#[derive(Clone, Debug, Default, PartialEq, serde::Deserialize)]
#[serde(default)]
pub struct Hands {
    pub task: String,
    pub step: String,
}

/// Something that waits for him. `id` and `key` go back as they came.
#[derive(Clone, Debug, Default, PartialEq, serde::Deserialize)]
#[serde(default)]
pub struct Todo {
    pub id: Value,
    pub key: Value,
    pub what: String,
    #[serde(deserialize_with = "lenient")]
    pub next: String,
    #[serde(deserialize_with = "lenient")]
    pub choices: Vec<String>,
}

#[derive(Clone, Debug, Default, PartialEq, serde::Deserialize)]
#[serde(default)]
pub struct Today {
    pub figures: Vec<Figure>,
    #[serde(deserialize_with = "lenient")]
    pub note: String,
}

#[derive(Clone, Debug, Default, PartialEq, serde::Deserialize)]
#[serde(default)]
pub struct Figure {
    pub label: String,
    /// A number or a text ready to show.
    pub value: Value,
    #[serde(deserialize_with = "lenient")]
    pub tone: String,
}

#[derive(Clone, Debug, Default, PartialEq, serde::Deserialize)]
#[serde(default)]
pub struct Quota {
    pub name: String,
    pub used: f32,
}

#[derive(Clone, Debug, Default, PartialEq, serde::Deserialize)]
#[serde(default)]
pub struct Link {
    pub name: String,
    pub url: String,
}

/// An optional field that came null or malformed is as if it had not come.
fn lenient<'de, D, T>(d: D) -> Result<T, D::Error>
where
    D: serde::Deserializer<'de>,
    T: serde::de::DeserializeOwned + Default,
{
    let value = <Value as serde::Deserialize>::deserialize(d)?;
    Ok(serde_json::from_value(value).unwrap_or_default())
}

#[derive(Clone, Debug, PartialEq)]
pub enum Incoming {
    State { listening: bool, thinking: bool, speaking: bool },
    Say { id: String, text: String, emotion: Option<EmotionKind> },
    Mouth(Visemes),
    Emotion { kind: EmotionKind, intensity: f32 },
    Gesture(GestureKind),
    /// A movement she made up.
    Move(Arc<Move>),
    /// She goes to something on his screen and shows it.
    Show { id: u64, to: Target, how: How },
    End { id: String },
    Audio(Sentence),
    Stop,
    Board(Board),
    /// Who works for him now, as the spirits around her.
    Crew(Vec<crate::crew::Member>),
    Heard(String),
    Open(String),
    /// The brain asks to see what is in front of him.
    Glance(u64, bool),
    /// Whether he wants her beside a film that fills the screen.
    Watch { sit: bool },
    /// He asked for something of the sound of this PC.
    Sound(u64, crate::sound::Order),
    /// He asked for a program or a site.
    Launch(u64, crate::launch::Launch),
    /// What she feels for hours, and how much: her face at rest, her way of walking and what she does when idle.
    Mood(EmotionKind, f32),
    /// He asked for one of her tricks.
    Trick(u64, crate::pet_state::Trick),
    /// What he wants done with the file in her arms.
    File(u64, crate::play::parcel::Errand),
    /// For so many seconds he wants quiet: no games.
    Hush(f32),
    /// She is in this body, or in another one: never in two places.
    Home { here: bool },
    /// For so many seconds he can speak without calling her; below zero, always.
    Attend(f32),
    /// Take the shape of this character, if it is here.
    Look(String),
    /// What she wears, by its name in `models/roupas/index.json`.
    Outfit(String),
    Acted { id: Value, ok: bool, text: String },
    /// The connection dropped (never on the wire).
    Lost,
}

fn flag(v: &Value, key: &str) -> Option<bool> {
    match v.get(key) {
        None | Some(Value::Null) => Some(false),
        Some(Value::Bool(b)) => Some(*b),
        _ => None,
    }
}

fn unit(v: &Value, key: &str, default: f32) -> Option<f32> {
    match v.get(key) {
        None | Some(Value::Null) => Some(default),
        Some(n) => n.as_f64().map(|x| (x as f32).clamp(0.0, 1.0)),
    }
}

fn string<'a>(v: &'a Value, key: &str) -> Option<&'a str> {
    v.get(key).and_then(Value::as_str)
}

fn sentence(v: &Value) -> Option<Sentence> {
    let bytes = BASE64_STANDARD.decode(string(v, "pcm")?).ok()?;
    let mouth = match v.get("mouth") {
        None | Some(Value::Null) => Vec::new(),
        Some(m) => serde_json::from_value(m.clone()).ok()?,
    };
    let rate = v.get("rate")?.as_u64().filter(|r| (8_000..=192_000).contains(r))? as u32;
    let pcm: Vec<i16> = bytes.chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]])).collect();
    let seconds = if pcm.is_empty() {
        v.get("seconds")?.as_f64().filter(|s| (0.0..=600.0).contains(s))? as f32
    } else {
        pcm.len() as f32 / rate as f32
    };
    let fps = v.get("fps").and_then(Value::as_f64).filter(|f| *f > 0.0).unwrap_or(30.0) as f32;
    Some(Sentence { rate, pcm, fps, mouth, seconds })
}

/// Parses one protocol line. `None` means "drop it": malformed JSON, an unknown `t`, or a
/// field of the wrong type.
pub fn parse_line(line: &str) -> Option<Incoming> {
    if line.len() > MAX_LINE_BYTES {
        return None;
    }
    let v: Value = serde_json::from_str(line.trim()).ok()?;
    let kind = string(&v, "t")?;
    if line.len() > MAX_MESSAGE_BYTES && kind != "audio" {
        return None;
    }
    match kind {
        "state" => Some(Incoming::State {
            listening: flag(&v, "listening")?,
            thinking: flag(&v, "thinking")?,
            speaking: flag(&v, "speaking")?,
        }),
        "say" => Some(Incoming::Say {
            id: string(&v, "id").unwrap_or_default().to_string(),
            text: string(&v, "text")?.to_string(),
            emotion: string(&v, "emotion").and_then(EmotionKind::from_name),
        }),
        "mouth" => Some(Incoming::Mouth(Visemes {
            aa: unit(&v, "aa", 0.0)?,
            ih: unit(&v, "ih", 0.0)?,
            ou: unit(&v, "ou", 0.0)?,
            ee: unit(&v, "ee", 0.0)?,
            oh: unit(&v, "oh", 0.0)?,
        })),
        "emotion" => Some(Incoming::Emotion {
            kind: EmotionKind::from_name(string(&v, "name")?)?,
            intensity: unit(&v, "intensity", 1.0)?,
        }),
        "gesture" => Some(Incoming::Gesture(GestureKind::from_name(string(&v, "name")?)?)),
        "move" => Move::read(&v).map(|way| Incoming::Move(Arc::new(way))).inspect_err(|why| eprintln!("move ignorado: {why}")).ok(),
        "show" => {
            let read = || Some(Incoming::Show { id: v.get("id")?.as_u64()?, to: Target::read(v.get("to")?)?, how: How::read(string(&v, "how").unwrap_or("point"))? });
            read().or_else(|| { eprintln!("show ignorado: fora do formato"); None })
        }
        "end" => Some(Incoming::End { id: string(&v, "id").unwrap_or_default().to_string() }),
        "audio" => sentence(&v).map(Incoming::Audio),
        "stop" => Some(Incoming::Stop),
        "board" => serde_json::from_value(v).ok().map(Incoming::Board),
        "crew" => Some(Incoming::Crew(v.get("spirits")?.as_array()?.iter().take(64).filter_map(crate::crew::Member::read).collect())),
        "look" => Some(Incoming::Look(string(&v, "name")?.to_string())),
        "outfit" => Some(Incoming::Outfit(string(&v, "name")?.to_string())),
        "open" => Some(Incoming::Open(string(&v, "url")?.to_string())),
        "acted" => Some(Incoming::Acted {
            id: v.get("id")?.clone(),
            ok: flag(&v, "ok")?,
            text: string(&v, "text").unwrap_or_default().to_string(),
        }),
        "glance" => Some(Incoming::Glance(v.get("id")?.as_u64()?, flag(&v, "film")?)),
        "watch" => Some(Incoming::Watch { sit: flag(&v, "sit")? }),
        "sound" => {
            use crate::sound::Order;
            let value = v.get("value").and_then(Value::as_i64).map(|n| n.clamp(-100, 100) as i32);
            let order = match string(&v, "do")? {
                "pause" => Order::Pause,
                "play" => Order::Play,
                "next" => Order::Next,
                "previous" => Order::Previous,
                "mute" => Order::Mute(value? != 0),
                "by" => Order::By(value?),
                "to" => Order::To(value?),
                _ => return None,
            };
            Some(Incoming::Sound(v.get("id")?.as_u64()?, order))
        }
        "launch" => {
            use crate::launch::Launch;
            let what = string(&v, "site").map(|s| Launch::Site(s.into())).or_else(|| string(&v, "program").map(|s| Launch::Program(s.into())))?;
            Some(Incoming::Launch(v.get("id")?.as_u64()?, what))
        }
        "mood" => Some(Incoming::Mood(resting(string(&v, "name")?)?, unit(&v, "level", 0.5)?)),
        "trick" => Some(Incoming::Trick(v.get("id")?.as_u64()?, crate::pet_state::Trick::read(string(&v, "name")?)?)),
        "file" => Some(Incoming::File(v.get("id")?.as_u64()?, crate::play::parcel::Errand::read(string(&v, "do")?)?)),
        "hush" => Some(Incoming::Hush(v.get("for")?.as_f64()?.clamp(0.0, 90_000.0) as f32)),
        "attend" => Some(Incoming::Attend(v.get("for")?.as_f64()? as f32)),
        "home" => Some(Incoming::Home { here: flag(&v, "you")? }),
        "heard" => Some(Incoming::Heard(string(&v, "text")?.to_string())),
        _ => None,
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PokeKind {
    Pat,
    Double,
    Drag,
    Drop,
}

impl PokeKind {
    fn name(self) -> &'static str {
        match self {
            Self::Pat => "pat",
            Self::Double => "double",
            Self::Drag => "drag",
            Self::Drop => "drop",
        }
    }
}

/// What he is busy with, in which program, the song that plays and what they watch.
pub fn sense_line(busy: &str, app: &str, music: &str, watch: Option<&crate::sofa::Watching>) -> String {
    let mut line = serde_json::json!({ "t": "sense", "busy": busy, "app": app, "music": music });
    if let Some(w) = watch {
        line["watch"] = serde_json::json!({ "kind": if w.game { "game" } else { "video" }, "title": w.title, "full": w.full, "hidden": w.hidden });
    }
    format!("{line}\n")
}

/// Something happened in what they watch. `talk`: somebody seems to be talking in it.
pub fn moment_line(kind: &str, strength: f32, talk: bool) -> String {
    format!("{}\n", serde_json::json!({ "t": "sense", "event": "moment", "kind": kind, "strength": (strength * 100.0).round() / 100.0, "talk": talk }))
}

/// Nobody talks in it now: what she has to say of the last moment fits here.
pub fn lull_line() -> String {
    "{\"t\":\"sense\",\"event\":\"lull\"}\n".into()
}

/// The window in front of him changed.
pub fn scene_line() -> String {
    format!("{}\n", serde_json::json!({ "t": "sense", "event": "scene" }))
}

/// What she was asked to look at; empty when it was not for her eyes.
pub fn glance_line(id: u64, g: &crate::eyes::Glance) -> String {
    let mut line = serde_json::json!({ "t": "glance", "id": id, "app": g.app, "title": g.title, "text": g.text, "people": g.people, "game": g.game, "hidden": g.hidden });
    if let Some(jpeg) = &g.jpeg {
        line["jpeg"] = BASE64_STANDARD.encode(jpeg).into();
    }
    format!("{line}\n")
}

/// Whether what he asked of this PC was done.
pub fn did_line(id: u64, ok: bool) -> String {
    format!("{}\n", serde_json::json!({ "t": "did", "id": id, "ok": ok }))
}

/// Why it was not, in a word or two.
pub fn did_not_line(id: u64, why: &str) -> String {
    format!("{}\n", serde_json::json!({ "t": "did", "id": id, "ok": false, "why": why }))
}

/// The beat of what plays here, for her other body to dance to; no period when the music is over.
pub fn beat_line(period: f32, ago: f32) -> String {
    format!("{}\n", serde_json::json!({ "t": "beat", "period": period, "ago": ago }))
}

/// She already reacted on her own: words for it, if she feels like it.
pub fn reflex_line(r: &crate::reflex::Reflex) -> String {
    format!("{}\n", serde_json::json!({ "t": "sense", "event": "reflex", "kind": r.kind, "title": r.title, "artist": r.artist }))
}

/// A game is over, or a file changed hands. `kind`: what sort of file, and never more of it than that.
pub fn played_line(what: &str, result: &str, count: u32, kind: Option<&str>) -> String {
    let mut line = serde_json::json!({ "t": "played", "what": what, "result": result, "count": count });
    if let Some(kind) = kind {
        line["kind"] = kind.into();
    }
    format!("{line}\n")
}

/// Something about his day or his PC that she may speak of.
pub fn notice_line(event: &str, minutes: u32, detail: &str) -> String {
    format!("{}\n", serde_json::json!({ "t": "sense", "event": event, "minutes": minutes, "detail": detail }))
}

pub fn hello_line(audio: bool) -> String {
    format!("{}\n", serde_json::json!({ "t": "hello", "version": env!("CARGO_PKG_VERSION"), "body": "pet", "audio": audio }))
}

/// `to_her`: he holds the talk key, so it is for her even without her name.
pub fn mic_line(rate: u32, pcm: &[i16], to_her: bool) -> String {
    let bytes: Vec<u8> = pcm.iter().flat_map(|s| s.to_le_bytes()).collect();
    let mut mic = serde_json::json!({ "t": "mic", "rate": rate, "pcm": BASE64_STANDARD.encode(bytes) });
    if to_her {
        mic["to_her"] = true.into();
    }
    format!("{mic}\n")
}

pub fn halt_line() -> String {
    "{\"t\":\"halt\"}\n".into()
}

pub fn mic_off_line() -> String {
    "{\"t\":\"mic_off\"}\n".into()
}

/// He decided something from `board.todo`. `text` only goes with `responder`.
pub fn act_line(todo: &Todo, action: &str, text: Option<&str>) -> String {
    let mut act = serde_json::json!({ "t": "act", "id": todo.id, "key": todo.key, "action": action });
    if let Some(text) = text {
        act["text"] = text.into();
    }
    format!("{act}\n")
}

/// He chose a character here.
pub fn look_line(name: &str) -> String {
    format!("{}\n", serde_json::json!({ "t": "look", "name": name }))
}

pub fn text_line(text: &str) -> String {
    format!("{}\n", serde_json::json!({ "t": "text", "text": text }))
}

/// He touched one of the crew.
pub fn crewtap_line(id: &str) -> String {
    format!("{}\n", serde_json::json!({ "t": "crewtap", "id": id }))
}

pub fn poke_line(kind: PokeKind) -> String {
    format!("{}\n", serde_json::json!({ "t": "poke", "kind": kind.name() }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_every_incoming_message_of_the_contract() {
        assert_eq!(
            parse_line(r#"{"t":"state","listening":false,"thinking":true,"speaking":false}"#),
            Some(Incoming::State { listening: false, thinking: true, speaking: false })
        );
        assert_eq!(
            parse_line(r#"{"t":"say","id":"u7","text":"Você de novo?","emotion":"smug"}"#),
            Some(Incoming::Say {
                id: "u7".into(),
                text: "Você de novo?".into(),
                emotion: Some(EmotionKind::Smug)
            })
        );
        assert_eq!(
            parse_line(r#"{"t":"mouth","aa":0.62,"ih":0.0,"ou":0.08,"ee":0.0,"oh":0.12}"#),
            Some(Incoming::Mouth(Visemes { aa: 0.62, ih: 0.0, ou: 0.08, ee: 0.0, oh: 0.12 }))
        );
        assert_eq!(
            parse_line(r#"{"t":"emotion","name":"embarrassed","intensity":0.4}"#),
            Some(Incoming::Emotion { kind: EmotionKind::Embarrassed, intensity: 0.4 })
        );
        assert_eq!(
            parse_line(r#"{"t":"gesture","name":"lean_in"}"#),
            Some(Incoming::Gesture(GestureKind::LeanIn))
        );
        assert_eq!(parse_line(r#"{"t":"end","id":"u7"}"#), Some(Incoming::End { id: "u7".into() }));
    }

    #[test]
    fn unknown_fields_are_ignored() {
        let m = parse_line(r#"{"t":"mouth","aa":0.5,"future":[1,2],"at":3.2}"#);
        assert_eq!(m, Some(Incoming::Mouth(Visemes { aa: 0.5, ..Visemes::default() })));
        let e = parse_line(r#"{"t":"emotion","name":"happy","extra":{"x":1}}"#);
        assert_eq!(e, Some(Incoming::Emotion { kind: EmotionKind::Happy, intensity: 1.0 }));
    }

    #[test]
    fn malformed_or_invalid_lines_are_dropped() {
        for bad in [
            "",
            "not json",
            "{",
            "[1,2]",
            r#"{"t":42}"#,
            r#"{"x":1}"#,
            r#"{"t":"teleport"}"#,
            r#"{"t":"say","id":"1"}"#,
            r#"{"t":"say","id":"1","text":7}"#,
            r#"{"t":"mouth","aa":"wide"}"#,
            r#"{"t":"emotion","name":"grumpy"}"#,
            r#"{"t":"gesture","name":"moonwalk"}"#,
            r#"{"t":"state","speaking":"yes"}"#,
        ] {
            assert_eq!(parse_line(bad), None, "should drop {bad:?}");
        }
    }

    #[test]
    fn oversized_lines_are_dropped() {
        let big = format!(r#"{{"t":"say","id":"1","text":"{}"}}"#, "a".repeat(MAX_LINE_BYTES));
        assert_eq!(parse_line(&big), None);
    }

    #[test]
    fn viseme_and_intensity_values_are_clamped() {
        assert_eq!(
            parse_line(r#"{"t":"mouth","aa":3.0,"oh":-1.0}"#),
            Some(Incoming::Mouth(Visemes { aa: 1.0, oh: 0.0, ..Visemes::default() }))
        );
        assert_eq!(
            parse_line(r#"{"t":"emotion","name":"sad","intensity":9}"#),
            Some(Incoming::Emotion { kind: EmotionKind::Sad, intensity: 1.0 })
        );
    }

    #[test]
    fn missing_state_flags_default_to_false_and_say_tolerates_unknown_emotion() {
        assert_eq!(
            parse_line(r#"{"t":"state","speaking":true}"#),
            Some(Incoming::State { listening: false, thinking: false, speaking: true })
        );
        assert_eq!(
            parse_line(r#"{"t":"say","id":"a","text":"oi","emotion":"gleeful"}"#),
            Some(Incoming::Say { id: "a".into(), text: "oi".into(), emotion: None })
        );
    }

    #[test]
    fn outgoing_lines_are_single_json_objects() {
        let hello: Value = serde_json::from_str(hello_line(true).trim_end()).unwrap();
        assert_eq!(hello["t"], "hello");
        assert!(hello["version"].is_string());
        assert!(hello_line(true).ends_with('\n') && !hello_line(true).trim_end().contains('\n'));
        for (kind, name) in [
            (PokeKind::Pat, "pat"),
            (PokeKind::Double, "double"),
            (PokeKind::Drag, "drag"),
            (PokeKind::Drop, "drop"),
        ] {
            let v: Value = serde_json::from_str(poke_line(kind).trim_end()).unwrap();
            assert_eq!((v["t"].as_str(), v["kind"].as_str()), (Some("poke"), Some(name)));
        }
    }
}
