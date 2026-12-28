//! The two keys she hears from anywhere: hold to talk, and Esc twice to stop her. No keyboard
//! hook: the first is a registered hotkey, and Esc is only looked at while there is something to stop.

use std::sync::atomic::{AtomicBool, Ordering};

/// She speaks or is using the PC, so Esc twice means "stop".
pub static ARMED: AtomicBool = AtomicBool::new(false);
/// She is using the PC: Esc has to reach her whatever is in front.
pub static HANDS: AtomicBool = AtomicBool::new(false);
/// Another program already owns the talk key.
pub static TAKEN: AtomicBool = AtomicBool::new(false);

#[cfg(target_os = "windows")]
#[allow(unsafe_code)]
mod imp {
    use super::{ARMED, HANDS, TAKEN};
    use crate::{audio, companion};
    use std::sync::atomic::Ordering;
    use std::time::{Duration, Instant};
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, MOD_ALT, MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT, MOD_WIN, RegisterHotKey, UnregisterHotKey, VK_ESCAPE,
        VK_F1, VK_SPACE,
    };
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::Security::TOKEN_QUERY;
    use windows_sys::Win32::System::Threading::{OpenProcess, OpenProcessToken, PROCESS_QUERY_LIMITED_INFORMATION};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowThreadProcessId, MSG, MsgWaitForMultipleObjectsEx, PM_REMOVE, PeekMessageW, QS_ALLINPUT, WM_HOTKEY,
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

    /// Windows hides the keys from her while a program run as administrator is in front, or a
    /// frozen one (the system draws that window itself). Both keep their token from her.
    pub fn out_of_reach(pid: u32) -> bool {
        // SAFETY: opens and closes the process for reading; no handle outlives the call.
        unsafe {
            let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if process.is_null() {
                return true;
            }
            let mut token = std::ptr::null_mut();
            let read = OpenProcessToken(process, TOKEN_QUERY, &mut token) != 0;
            if read {
                CloseHandle(token);
            }
            CloseHandle(process);
            !read
        }
    }

    /// The program in front, and whether it is out of reach; asked again only when it changes.
    fn front(last: &mut (usize, bool)) -> bool {
        // SAFETY: reads which window is in front.
        unsafe {
            let window = GetForegroundWindow();
            if window as usize != last.0 {
                let mut pid = 0;
                GetWindowThreadProcessId(window, &mut pid);
                *last = (window as usize, pid != 0 && out_of_reach(pid));
            }
        }
        last.1
    }

    const TALK: usize = 1;
    const STOP: usize = 2;

    pub fn start(combo: &str) {
        let combo = parse(combo);
        let _ = std::thread::Builder::new().name("keys".into()).spawn(move || run(combo));
    }

    fn run(combo: Option<(u32, u16)>) {
        // SAFETY: a hotkey of this thread, whose messages arrive in the loop below.
        let mine = combo.is_some_and(|(mods, key)| unsafe {
            RegisterHotKey(std::ptr::null_mut(), TALK as i32, mods | MOD_NOREPEAT, u32::from(key)) != 0
        });
        TAKEN.store(!mine, Ordering::Relaxed);
        let key = combo.map_or(0, |(_, key)| key);
        let mut held = false;
        let mut escape_down = true;
        let mut last_escape: Option<Instant> = None;
        let mut in_front = (0, false);
        // Esc as a hotkey: the one way it arrives when the program in front is out of reach. That
        // program does not get it meanwhile, so only then and only while she uses the PC.
        let mut own_escape = false;
        loop {
            let armed = ARMED.load(Ordering::Relaxed);
            let wanted = armed && HANDS.load(Ordering::Relaxed) && front(&mut in_front);
            if wanted != own_escape {
                // SAFETY: a hotkey of this thread.
                own_escape = unsafe {
                    if wanted {
                        RegisterHotKey(std::ptr::null_mut(), STOP as i32, MOD_NOREPEAT, u32::from(VK_ESCAPE)) != 0
                    } else {
                        UnregisterHotKey(std::ptr::null_mut(), STOP as i32);
                        false
                    }
                };
            }
            let mut escapes = 0;
            // SAFETY: waits for this thread's messages, then takes them.
            unsafe {
                MsgWaitForMultipleObjectsEx(0, std::ptr::null(), if held || armed { 10 } else { 100 }, QS_ALLINPUT, 0);
                let mut msg: MSG = std::mem::zeroed();
                while PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_REMOVE) != 0 {
                    if msg.message == WM_HOTKEY && msg.wParam == STOP {
                        escapes += 1;
                    } else if msg.message == WM_HOTKEY && !held {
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
            if now && !escape_down && !own_escape {
                escapes += 1;
            }
            for _ in 0..escapes {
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
