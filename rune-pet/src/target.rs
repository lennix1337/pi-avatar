//! What she points at: something written on the screen, the pointer, the window he works in, a place.
//!
//! Words are looked for here, by what Windows itself knows, in the window he works in and only when she may look at it.
//! Nothing that is read is kept, sent or written down: what comes out is a place.

use std::sync::mpsc::{Receiver, TryRecvError, channel};

use serde_json::Value;
use windows::Win32::Foundation::HWND;
use windows::Win32::System::Com::{CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx};
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::UI::Accessibility::{
    CUIAutomation8, IUIAutomation2, PropertyConditionFlags, PropertyConditionFlags_IgnoreCase, PropertyConditionFlags_MatchSubstring, TreeScope_Descendants,
    UIA_BoundingRectanglePropertyId, UIA_IsOffscreenPropertyId, UIA_NamePropertyId,
};
use windows::core::Result;

use crate::pet_state::Rect;
use crate::{eyes, reading, win32};

/// A program that does not answer in this time is read from its picture.
const TREE_MS: u32 = 900;
/// The pointer and a window have no size of their own to show.
const DOT: i32 = 24;

#[derive(Clone, Debug, PartialEq)]
pub enum Target {
    Text(String),
    Cursor,
    Window,
    /// Parts of the screen she is on.
    At(f32, f32),
}

impl Target {
    pub fn read(v: &Value) -> Option<Self> {
        if let Some(text) = v.get("text").and_then(Value::as_str) {
            let some = (1..=80).contains(&plain(text).chars().count());
            return some.then(|| Self::Text(text.trim().to_string()));
        }
        if v.get("cursor") == Some(&Value::Bool(true)) {
            return Some(Self::Cursor);
        }
        if v.get("window") == Some(&Value::Bool(true)) {
            return Some(Self::Window);
        }
        let [x, y]: [f32; 2] = serde_json::from_value(v.get("at")?.clone()).ok()?;
        Some(Self::At(x.clamp(0.0, 1.0), y.clamp(0.0, 1.0)))
    }
}

/// Looking for a target, off the thread that draws her.
pub struct Hunt {
    to: Target,
    answer: Option<Receiver<Option<Rect>>>,
    found: Option<Rect>,
}

pub enum Sight {
    Looking,
    At(Rect),
    Nowhere,
}

impl Hunt {
    pub fn new(to: Target) -> Self {
        let mut hunt = Self { answer: None, found: None, to };
        let job: Option<Box<dyn FnOnce() -> Option<Rect> + Send>> = match &hunt.to {
            Target::Text(text) => {
                let text = text.clone();
                Some(Box::new(move || find(&eyes::front()?, &text)))
            }
            Target::Window => Some(Box::new(|| {
                // By its title: that is where one takes a window.
                let w = win32::front_window()?.rect;
                Some(Rect { x: w.x + w.width / 2 - DOT, y: w.y + DOT / 2, width: 2 * DOT, height: DOT })
            })),
            _ => None,
        };
        if let Some(job) = job {
            let (tx, rx) = channel();
            hunt.answer = Some(rx);
            let _ = std::thread::Builder::new().name("target".into()).spawn(move || tx.send(job()));
        }
        hunt
    }

    /// `screen`: the one she is on.
    pub fn look(&mut self, screen: Rect) -> Sight {
        let dot = |x: i32, y: i32| Sight::At(Rect { x: x - DOT / 2, y: y - DOT / 2, width: DOT, height: DOT });
        match self.to {
            Target::At(x, y) => return dot(screen.x + (x * screen.width as f32) as i32, screen.y + (y * screen.height as f32) as i32),
            Target::Cursor => return win32::cursor_position_px().map_or(Sight::Nowhere, |(x, y)| dot(x, y)),
            _ => {}
        }
        if let Some(rx) = &self.answer {
            match rx.try_recv() {
                Err(TryRecvError::Empty) => return Sight::Looking,
                got => (self.found, self.answer) = (got.ok().flatten(), None),
            }
        }
        self.found.map_or(Sight::Nowhere, Sight::At)
    }
}

/// Where these words are in a window: by the names the program gives its parts, else by its picture.
fn find(w: &win32::FrontWindow, text: &str) -> Option<Rect> {
    // Nothing asks a game itself.
    if !w.game && let Some(at) = by_name(w, text).ok().flatten() {
        return Some(at);
    }
    by_picture(w, text)
}

fn by_name(w: &win32::FrontWindow, text: &str) -> Result<Option<Rect>> {
    let wanted = plain(text);
    let mut best: Option<(usize, Rect)> = None;
    // SAFETY: plain COM calls on a thread of its own; the interfaces release themselves.
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let ui: IUIAutomation2 = CoCreateInstance(&CUIAutomation8, None, CLSCTX_INPROC_SERVER)?;
        ui.SetAutoSetFocus(false)?;
        ui.SetConnectionTimeout(TREE_MS)?;
        ui.SetTransactionTimeout(TREE_MS)?;
        let part = PropertyConditionFlags(PropertyConditionFlags_IgnoreCase.0 | PropertyConditionFlags_MatchSubstring.0);
        let named = ui.CreatePropertyConditionEx(UIA_NamePropertyId, &VARIANT::from(text), part)?;
        let seen = ui.CreatePropertyCondition(UIA_IsOffscreenPropertyId, &VARIANT::from(false))?;
        let keep = ui.CreateCacheRequest()?;
        keep.AddProperty(UIA_NamePropertyId)?;
        keep.AddProperty(UIA_BoundingRectanglePropertyId)?;
        let all = ui.ElementFromHandle(HWND(w.id as usize as *mut _))?.FindAllBuildCache(TreeScope_Descendants, &ui.CreateAndCondition(&named, &seen)?, &keep)?;
        for i in 0..all.Length()?.min(400) {
            let one = all.GetElement(i)?;
            let (name, r) = (plain(&one.CachedName()?.to_string()), one.CachedBoundingRectangle()?);
            let at = Rect { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top };
            let more = name.chars().count().saturating_sub(wanted.chars().count());
            // A whole page or a paragraph that has the words in it says nothing of where they are.
            let fits = at.width > 2 && (3..160).contains(&at.height) && at.x >= w.rect.x - 4 && at.right() <= w.rect.right() + 4 && at.y >= w.rect.y - 4 && at.bottom() <= w.rect.bottom() + 4;
            if fits && more <= wanted.chars().count().max(6) && best.is_none_or(|b| more < b.0) {
                best = Some((more, at));
            }
        }
    }
    Ok(best.map(|b| b.1))
}

fn by_picture(w: &win32::FrontWindow, text: &str) -> Option<Rect> {
    let size = (w.rect.width, w.rect.height);
    let lines = reading::places(&win32::grab(w.rect, size)?, size);
    let at = among(&lines, text)?;
    Some(Rect { x: at.x + w.rect.x, y: at.y + w.rect.y, ..at })
}

/// Letters and digits alone, without accents.
fn plain(text: &str) -> String {
    text.to_lowercase().chars().filter(|c| c.is_alphanumeric()).map(|c| match c {
        'á' | 'à' | 'â' | 'ã' | 'ä' => 'a',
        'é' | 'ê' | 'è' | 'ë' => 'e',
        'í' | 'ì' | 'î' | 'ï' => 'i',
        'ó' | 'ô' | 'õ' | 'ò' | 'ö' => 'o',
        'ú' | 'ù' | 'û' | 'ü' => 'u',
        'ç' => 'c',
        c => c,
    }).collect()
}

/// The words of a line that are the most like the wanted ones; a line that says little else wins.
fn among(lines: &[Vec<(String, Rect)>], text: &str) -> Option<Rect> {
    let wanted: Vec<char> = plain(text).chars().collect();
    let slips = wanted.len() / 5;
    let mut best: Option<(f32, Rect)> = None;
    for line in lines {
        let words: Vec<(Vec<char>, Rect)> = line.iter().map(|(t, r)| (plain(t).chars().collect(), *r)).collect();
        let whole: usize = words.iter().map(|w| w.0.len()).sum();
        for from in 0..words.len() {
            let mut run: Vec<char> = Vec::new();
            for to in from..words.len() {
                run.extend(&words[to].0);
                if run.len() > wanted.len() + slips {
                    break;
                }
                let wrong = apart(&run, &wanted);
                if run.is_empty() || wrong > slips {
                    continue;
                }
                let cost = wrong as f32 * 0.5 + 1.0 - run.len() as f32 / whole as f32;
                if best.is_none_or(|b| cost < b.0) {
                    let (a, b) = (words[from].1, words[to].1);
                    let (top, bottom) = (a.y.min(b.y), a.bottom().max(b.bottom()));
                    best = Some((cost, Rect { x: a.x, y: top, width: b.right() - a.x, height: bottom - top }));
                }
            }
        }
    }
    best.map(|b| b.1)
}

/// How many letters differ.
fn apart(a: &[char], b: &[char]) -> usize {
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for (i, x) in a.iter().enumerate() {
        let mut corner = std::mem::replace(&mut row[0], i + 1);
        for (j, y) in b.iter().enumerate() {
            let here = (corner + usize::from(x != y)).min(row[j] + 1).min(row[j + 1] + 1);
            corner = std::mem::replace(&mut row[j + 1], here);
        }
    }
    row[b.len()]
}

/// `--time-find title words`: how long each way takes in the window of that title, and where; never what it reads.
pub fn time(title: &str, text: &str) {
    let Some(w) = win32::window_named(title) else { return println!("sem janela") };
    for (what, look) in [("nomes", (|w, t| by_name(w, t).unwrap_or_else(|e| { println!("{e}"); None })) as fn(&win32::FrontWindow, &str) -> Option<Rect>), ("imagem", by_picture)] {
        let from = std::time::Instant::now();
        let at = look(&w, text).map(|r| Rect { x: r.x - w.rect.x, y: r.y - w.rect.y, ..r });
        println!("{what}: {:.0} ms, {at:?}", from.elapsed().as_secs_f32() * 1000.0);
    }
}
