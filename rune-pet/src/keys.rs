//! The two keys she hears from anywhere: hold to talk, and Esc twice to stop her. No keyboard
//! hook: the first is a registered hotkey, and Esc is only looked at while there is something to stop.

use std::sync::atomic::{AtomicBool, Ordering};

/// She speaks or is using the PC, so Esc twice means "stop".
pub static ARMED: AtomicBool = AtomicBool::new(false);
/// Another program already owns the talk key.
pub static TAKEN: AtomicBool = AtomicBool::new(false);

#[cfg(target_os = "windows")]
#[allow(unsafe_code)]
mod imp {
    use super::{ARMED, TAKEN};
    use crate::{audio, companion};
    use std::sync::atomic::Ordering;
    use std::time::{Duration, Instant};
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, MOD_ALT, MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT, MOD_WIN, RegisterHotKey, VK_ESCAPE, VK_F1, VK_SPACE,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        MSG, MsgWaitForMultipleObjectsEx, PM_REMOVE, PeekMessageW, QS_ALLINPUT, WM_HOTKEY,
    };

    const TWICE: Duration = Duration::from_millis(480);

    /// `"Ctrl+Alt+R"` to its modifiers and key code.
    fn parse(combo: &str) -> Option<(u32, u16)> {
        let (mut mods, mut key) = (0, None);
        for part in combo.split('+').map(|p| p.trim().to_ascii_uppercase()) {
            match part.as_str() {
                "CTRL" => mods |= MOD_CONTROL,
                "ALT" => mods |= MOD_ALT,
                "SHIFT" => mods |= MOD_SHIFT,
                "WIN" => mods |= MOD_WIN,
                "SPACE" | "ESPAÇO" => key = Some(VK_SPACE),
                p if p.len() == 1 && p.as_bytes()[0].is_ascii_alphanumeric() => key = Some(u16::from(p.as_bytes()[0])),
                p => {
                    let n: u16 = p.strip_prefix('F')?.parse().ok().filter(|n| (1..=24).contains(n))?;
                    key = Some(VK_F1 + n - 1);
                }
            }
        }
        Some((mods, key?))
    }

    fn down(key: u16) -> bool {
        // SAFETY: reads the state of one key.
        unsafe { GetAsyncKeyState(i32::from(key)) < 0 }
    }

    pub fn start(combo: &str) {
        let combo = parse(combo);
        let _ = std::thread::Builder::new().name("keys".into()).spawn(move || run(combo));
    }

    fn run(combo: Option<(u32, u16)>) {
        // SAFETY: a hotkey of this thread, whose messages arrive in the loop below.
        let mine = combo.is_some_and(|(mods, key)| unsafe {
            RegisterHotKey(std::ptr::null_mut(), 1, mods | MOD_NOREPEAT, u32::from(key)) != 0
        });
        TAKEN.store(!mine, Ordering::Relaxed);
        let key = combo.map_or(0, |(_, key)| key);
        let mut held = false;
        let mut escape_down = true;
        let mut last_escape: Option<Instant> = None;
        loop {
            let armed = ARMED.load(Ordering::Relaxed);
            // SAFETY: waits for this thread's messages, then takes them.
            unsafe {
                MsgWaitForMultipleObjectsEx(0, std::ptr::null(), if held || armed { 10 } else { 100 }, QS_ALLINPUT, 0);
                let mut msg: MSG = std::mem::zeroed();
                while PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_REMOVE) != 0 {
                    if msg.message == WM_HOTKEY && !held {
                        held = true;
                        audio::talk_down();
                    }
                }
            }
            if held && !down(key) {
                held = false;
                audio::talk_up();
            }
            if !armed {
                (escape_down, last_escape) = (true, None);
                continue;
            }
            let now = down(VK_ESCAPE);
            if now && !escape_down {
                if last_escape.take().is_some_and(|t| t.elapsed() <= TWICE) {
                    companion::halt();
                } else {
                    last_escape = Some(Instant::now());
                }
            }
            escape_down = now;
        }
    }
}

#[cfg(not(target_os = "windows"))]
mod imp {
    pub fn start(_combo: &str) {}
}

pub use imp::start;

pub fn taken() -> bool {
    TAKEN.load(Ordering::Relaxed)
}
