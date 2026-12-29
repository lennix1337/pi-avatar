//! Minimal Windows platform helpers: Per-Monitor V2 DPI awareness, exact monitor work area in
//! physical pixels, live per-frame window verification (exists, visible, not minimized, not
//! cloaked, not occluded, current DWM bounds), cursor position, WS_EX_TOOLWINDOW, 1 ms timer
//! resolution, and process Working Set.

use crate::pet_state::{Rect, WindowCandidate};

#[cfg(target_os = "windows")]
#[allow(unsafe_code)]
mod imp {
    use super::{FrontWindow, Rect, WindowCandidate};
    use crate::pet_state::is_valid_sit_target;
    use std::ffi::c_void;
    use std::sync::atomic::{AtomicI32, Ordering};
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, SYSTEMTIME, WPARAM};
    use windows_sys::Win32::System::SystemInformation::{GetLocalTime, GetTickCount};
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
    use windows_sys::Win32::Graphics::Dwm::{
        DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS, DWM_TIMING_INFO, DwmFlush, DwmGetCompositionTimingInfo, DwmGetWindowAttribute,
    };
    use windows_sys::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MONITOR_DEFAULTTONEAREST, MONITOR_DEFAULTTOPRIMARY, MONITORINFO,
        MonitorFromPoint,
    };
    use windows_sys::Win32::UI::HiDpi::{
        DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, GetDpiForMonitor, GetDpiForSystem,
        MDT_EFFECTIVE_DPI, SetProcessDpiAwarenessContext,
    };
    use windows_sys::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GW_HWNDPREV, GWL_EXSTYLE, GWL_STYLE, GetClassNameW, GetCursorPos,
        GetForegroundWindow, GetWindow, GetWindowLongPtrW, GetWindowRect, GetWindowThreadProcessId,
        IsIconic, IsWindow, IsWindowVisible, SPI_GETWORKAREA, STYLESTRUCT, SWP_FRAMECHANGED, SWP_NOACTIVATE,
        SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SetWindowLongPtrW, SetWindowPos,
        SystemParametersInfoW, WM_MOUSEWHEEL, WM_NCDESTROY, WM_STYLECHANGING, WS_CHILD, WS_DISABLED, WS_EX_APPWINDOW, WS_EX_TOOLWINDOW,
        WS_EX_TRANSPARENT,
    };

    /// Started without a console, what she reports would be lost: it goes to `%APPDATA%/pi-avatar/pet.log`, one per run.
    pub fn keep_errors() {
        use std::os::windows::io::IntoRawHandle;
        use windows_sys::Win32::System::Console::{GetStdHandle, STD_ERROR_HANDLE, SetStdHandle};
        // SAFETY: plain calls; the file handle is given away and stays open while the process runs.
        unsafe {
            if !GetStdHandle(STD_ERROR_HANDLE).is_null() {
                return;
            }
            let Some(folder) = std::env::var_os("APPDATA") else { return };
            if let Ok(file) = std::fs::File::create(std::path::Path::new(&folder).join("pi-avatar/pet.log")) {
                SetStdHandle(STD_ERROR_HANDLE, file.into_raw_handle());
            }
        }
    }

    const EXCLUDED_CLASSES: &[&str] = &[
        "Progman",
        "WorkerW",
        "Shell_TrayWnd",
        "Shell_SecondaryTrayWnd",
        "NotifyIconOverflowWindow",
        "#32768",
        "tooltips_class32",
        "Windows.UI.Core.CoreWindow",
        "TaskListThumbnailWnd",
        "ForegroundStaging",
        "MultitaskingViewFrame",
        "Xaml_WindowedPopupClass",
        "TopLevelWindowForOverflowXamlIsland",
    ];

    #[repr(C)]
    #[derive(Default)]
    struct ProcessMemoryCounters {
        cb: u32,
        page_fault_count: u32,
        peak_working_set_size: usize,
        working_set_size: usize,
        quota_peak_paged_pool_usage: usize,
        quota_paged_pool_usage: usize,
        quota_peak_non_paged_pool_usage: usize,
        quota_non_paged_pool_usage: usize,
        pagefile_usage: usize,
        peak_pagefile_usage: usize,
    }

    #[link(name = "winmm")]
    unsafe extern "system" {
        fn timeBeginPeriod(u_period: u32) -> u32;
        fn timeEndPeriod(u_period: u32) -> u32;
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetCurrentProcess() -> *mut c_void;
        fn K32GetProcessMemoryInfo(
            process: *mut c_void,
            ppsmem_counters: *mut ProcessMemoryCounters,
            cb: u32,
        ) -> i32;
    }

    /// Requests Per-Monitor V2 DPI awareness early at startup so initial monitor work-area
    /// queries return real physical coordinates before winit creates any window.
    pub fn ensure_dpi_awareness() {
        // SAFETY: safe idempotent process-wide Win32 DPI awareness opt-in.
        unsafe {
            let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        }
    }

    /// Requests 1 ms Windows timer resolution while alive so 60 FPS waits fire accurately.
    pub struct TimerResolutionGuard {
        active: bool,
    }

    impl TimerResolutionGuard {
        pub fn acquire_1ms() -> Self {
            // SAFETY: winmm timeBeginPeriod(1) is thread-safe and paired with timeEndPeriod(1) in Drop.
            let ok = unsafe { timeBeginPeriod(1) == 0 };
            Self { active: ok }
        }
    }

    impl Drop for TimerResolutionGuard {
        fn drop(&mut self) {
            if self.active {
                // SAFETY: matches timeBeginPeriod(1) above.
                unsafe {
                    timeEndPeriod(1);
                }
            }
        }
    }

    pub fn process_working_set_mb() -> f64 {
        let mut pmc = ProcessMemoryCounters {
            cb: std::mem::size_of::<ProcessMemoryCounters>() as u32,
            ..Default::default()
        };
        // SAFETY: querying current process memory counters into a sized struct.
        let ok = unsafe { K32GetProcessMemoryInfo(GetCurrentProcess(), &mut pmc, pmc.cb) };
        if ok != 0 {
            pmc.working_set_size as f64 / (1024.0 * 1024.0)
        } else {
            0.0
        }
    }

    pub fn system_scale_factor() -> f64 {
        // SAFETY: GetDpiForSystem reads system DPI without pointer arguments.
        let dpi = unsafe { GetDpiForSystem() };
        if dpi > 0 { dpi as f64 / 96.0 } else { 1.0 }
    }

    unsafe fn monitor_scale_factor(
        mon: windows_sys::Win32::Graphics::Gdi::HMONITOR,
    ) -> f64 {
        let mut dpi_x: u32 = 0;
        let mut dpi_y: u32 = 0;
        // SAFETY: querying effective DPI for a valid HMONITOR.
        let hr = unsafe { GetDpiForMonitor(mon, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y) };
        if hr == 0 && dpi_x > 0 {
            dpi_x as f64 / 96.0
        } else {
            system_scale_factor()
        }
    }

    fn rect_from_win32(r: RECT) -> Rect {
        Rect {
            x: r.left,
            y: r.top,
            width: (r.right - r.left).max(0),
            height: (r.bottom - r.top).max(0),
        }
    }

    fn hwnd_of(win: &rune::WindowHandle) -> Option<HWND> {
        win.with_raw_handle(|handle| {
            if let rune::raw_window_handle::RawWindowHandle::Win32(h) = handle.as_raw() {
                Some(h.hwnd.get() as HWND)
            } else {
                None
            }
        })
        .ok()
        .flatten()
    }

    /// The same for the monitor nearest to a desktop point.
    pub fn point_monitor(x: i32, y: i32) -> Option<(isize, Rect, Rect, f64)> {
        // SAFETY: no pointers involved.
        monitor_info(unsafe { MonitorFromPoint(POINT { x, y }, MONITOR_DEFAULTTONEAREST) })
    }

    fn monitor_info(mon: windows_sys::Win32::Graphics::Gdi::HMONITOR) -> Option<(isize, Rect, Rect, f64)> {
        // SAFETY: a sized MONITORINFO for a monitor handle Windows just gave.
        unsafe {
            let mut info: MONITORINFO = std::mem::zeroed();
            info.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
            (GetMonitorInfoW(mon, &mut info) != 0).then(|| {
                (mon as isize, rect_from_win32(info.rcMonitor), rect_from_win32(info.rcWork), monitor_scale_factor(mon))
            })
        }
    }

    /// Returns `(work_area_physical_px, dpi_scale)` for the monitor containing `(screen_x, screen_y)`.
    pub fn monitor_work_area_and_scale_at(screen_x: i32, screen_y: i32) -> (Rect, f64) {
        // SAFETY: querying nearest monitor work area and effective DPI for a desktop point.
        unsafe {
            let mon = MonitorFromPoint(
                POINT {
                    x: screen_x,
                    y: screen_y,
                },
                MONITOR_DEFAULTTONEAREST,
            );
            if !mon.is_null() {
                let mut info: MONITORINFO = std::mem::zeroed();
                info.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
                if GetMonitorInfoW(mon, &mut info) != 0 {
                    let scale = monitor_scale_factor(mon);
                    return (rect_from_win32(info.rcWork), scale);
                }
            }
        }
        primary_work_area()
    }

    /// Returns `(primary_work_area_physical_px, primary_dpi_scale)`.
    pub fn primary_work_area() -> (Rect, f64) {
        // SAFETY: querying primary monitor work area and effective DPI.
        unsafe {
            let mon = MonitorFromPoint(POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY);
            if !mon.is_null() {
                let mut info: MONITORINFO = std::mem::zeroed();
                info.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
                if GetMonitorInfoW(mon, &mut info) != 0 {
                    let scale = monitor_scale_factor(mon);
                    return (rect_from_win32(info.rcWork), scale);
                }
            }
            let scale = system_scale_factor();
            let mut r = RECT {
                left: 0,
                top: 0,
                right: 1280,
                bottom: 720,
            };
            let ok = SystemParametersInfoW(
                SPI_GETWORKAREA,
                0,
                (&mut r as *mut RECT).cast::<c_void>(),
                0,
            );
            if ok != 0 {
                (rect_from_win32(r), scale)
            } else {
                (
                    Rect {
                        x: 0,
                        y: 0,
                        width: 1280,
                        height: 720,
                    },
                    scale,
                )
            }
        }
    }

    /// The screen's refresh: its period and how long ago one began, in seconds.
    pub fn refresh() -> Option<(f64, f64)> {
        use windows_sys::Win32::System::Performance::{QueryPerformanceCounter, QueryPerformanceFrequency};
        // SAFETY: sized out structures; the compositor's own clock is the performance counter.
        unsafe {
            let mut info: DWM_TIMING_INFO = std::mem::zeroed();
            info.cbSize = std::mem::size_of::<DWM_TIMING_INFO>() as u32;
            let (mut now, mut per_sec) = (0i64, 0i64);
            if DwmGetCompositionTimingInfo(std::ptr::null_mut(), &mut info) != 0 || QueryPerformanceFrequency(&mut per_sec) == 0 || QueryPerformanceCounter(&mut now) == 0 {
                return None;
            }
            let (period, vblank) = (info.qpcRefreshPeriod, info.qpcVBlank);
            Some((period as f64 / per_sec as f64, (now - vblank as i64) as f64 / per_sec as f64))
        }
    }

    /// Aggregate idle time on this session and local hour; never receives input events.
    pub fn local_idle_and_hour() -> Option<(u32, u16)> {
        let mut info = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
        let mut time = SYSTEMTIME::default();
        unsafe {
            if GetLastInputInfo(&mut info) == 0 {
                return None;
            }
            GetLocalTime(&mut time);
            let elapsed = GetTickCount().wrapping_sub(info.dwTime);
            Some((if elapsed <= i32::MAX as u32 { elapsed / 1000 } else { 0 }, time.wHour))
        }
    }

    pub fn cursor_position_px() -> Option<(i32, i32)> {
        let mut pt = POINT { x: 0, y: 0 };
        // SAFETY: GetCursorPos writes screen coordinates to `pt`.
        let ok = unsafe { GetCursorPos(&mut pt) };
        if ok != 0 { Some((pt.x, pt.y)) } else { None }
    }

    unsafe fn is_window_cloaked(hwnd: HWND) -> bool {
        let mut cloaked: u32 = 0;
        let hr = unsafe {
            DwmGetWindowAttribute(
                hwnd,
                DWMWA_CLOAKED as u32,
                (&mut cloaked as *mut u32).cast::<c_void>(),
                std::mem::size_of::<u32>() as u32,
            )
        };
        hr == 0 && cloaked != 0
    }

    unsafe fn window_extended_rect(hwnd: HWND) -> Option<Rect> {
        let mut r = RECT {
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
        };
        let hr = unsafe {
            DwmGetWindowAttribute(
                hwnd,
                DWMWA_EXTENDED_FRAME_BOUNDS as u32,
                (&mut r as *mut RECT).cast::<c_void>(),
                std::mem::size_of::<RECT>() as u32,
            )
        };
        if hr != 0 && unsafe { GetWindowRect(hwnd, &mut r) } == 0 {
            return None;
        }
        let rect = rect_from_win32(r);
        if rect.width > 0 && rect.height > 0 {
            Some(rect)
        } else {
            None
        }
    }

    unsafe fn is_excluded_window_class(hwnd: HWND) -> bool {
        let mut buf = [0u16; 128];
        let len = unsafe { GetClassNameW(hwnd, buf.as_mut_ptr(), buf.len() as i32) };
        if len <= 0 {
            return false;
        }
        let name = String::from_utf16_lossy(&buf[..len as usize]);
        EXCLUDED_CLASSES.iter().any(|&c| c == name)
    }

    unsafe fn is_occluded(hwnd: HWND, probe_x: i32, probe_y: i32, ignore_pid: u32) -> bool {
        let mut cur = unsafe { GetWindow(hwnd, GW_HWNDPREV) };
        let mut steps = 0usize;
        while !cur.is_null() && steps < 128 {
            steps += 1;
            let visible = unsafe { IsWindowVisible(cur) != 0 };
            let iconic = unsafe { IsIconic(cur) != 0 };
            if visible && !iconic {
                let mut pid: u32 = 0;
                unsafe { GetWindowThreadProcessId(cur, &mut pid) };
                if ignore_pid == 0 || pid != ignore_pid {
                    let ex = unsafe { GetWindowLongPtrW(cur, GWL_EXSTYLE) } as u32;
                    let is_overlay =
                        (ex & (WS_EX_TOOLWINDOW | WS_EX_TRANSPARENT)) != 0;
                    if !is_overlay
                        && !unsafe { is_window_cloaked(cur) }
                        && !unsafe { is_excluded_window_class(cur) }
                        && let Some(r) = unsafe { window_extended_rect(cur) }
                        && probe_x >= r.x
                        && probe_x <= r.right()
                        && probe_y >= r.y
                        && probe_y <= r.bottom()
                    {
                        return true;
                    }
                }
            }
            cur = unsafe { GetWindow(cur, GW_HWNDPREV) };
        }
        false
    }

    unsafe fn inspect_hwnd(
        hwnd: HWND,
        ignore_pid: u32,
        probe_x: Option<i32>,
    ) -> Option<WindowCandidate> {
        if hwnd.is_null() {
            return None;
        }
        let id = hwnd as usize as u64;
        if unsafe { IsWindow(hwnd) } == 0 {
            return Some(WindowCandidate {
                id,
                rect: Rect { x: 0, y: 0, width: 0, height: 0 },
                exists: false,
                visible: false,
                minimized: false,
                cloaked: false,
                occluded: false, sides: [true; 2],
            });
        }
        let mut pid: u32 = 0;
        unsafe { GetWindowThreadProcessId(hwnd, &mut pid) };
        if ignore_pid != 0 && pid == ignore_pid {
            return None;
        }
        let style = unsafe { GetWindowLongPtrW(hwnd, GWL_STYLE) } as u32;
        let ex_style = unsafe { GetWindowLongPtrW(hwnd, GWL_EXSTYLE) } as u32;
        if (style & (WS_CHILD | WS_DISABLED)) != 0 || (ex_style & WS_EX_TOOLWINDOW) != 0 {
            return None;
        }
        if unsafe { is_excluded_window_class(hwnd) } {
            return None;
        }
        let visible = unsafe { IsWindowVisible(hwnd) != 0 };
        let minimized = unsafe { IsIconic(hwnd) != 0 };
        let cloaked = unsafe { is_window_cloaked(hwnd) };
        if !visible || minimized || cloaked {
            return Some(WindowCandidate {
                id,
                rect: Rect { x: 0, y: 0, width: 0, height: 0 },
                exists: true,
                visible,
                minimized,
                cloaked,
                occluded: false, sides: [true; 2],
            });
        }
        let Some(rect) = (unsafe { window_extended_rect(hwnd) }) else {
            return None;
        };
        let px = probe_x
            .unwrap_or(rect.x + rect.width / 2)
            .clamp(rect.x + 2, (rect.right() - 2).max(rect.x + 2));
        let occluded = unsafe { is_occluded(hwnd, px, rect.y + 4, ignore_pid) };
        // Both ends of a side and its middle: what she would climb has to be in sight.
        let sides = [rect.x + 3, rect.right() - 3].map(|x| {
            [0.02, 0.35, 0.65, 0.95].iter().all(|k| !unsafe { is_occluded(hwnd, x, rect.y + (rect.height as f32 * k) as i32, ignore_pid) })
        });
        Some(WindowCandidate {
            id,
            rect,
            exists: true,
            visible: true,
            minimized: false,
            cloaked: false,
            occluded,
            sides,
        })
    }

    /// Fast per-frame verification of a single tracked HWND.
    pub fn query_window_candidate(
        id: u64,
        ignore_pid: u32,
        probe_x: Option<i32>,
    ) -> Option<WindowCandidate> {
        let hwnd = id as usize as HWND;
        // SAFETY: Win32 read-only queries guarded by IsWindow.
        unsafe { inspect_hwnd(hwnd, ignore_pid, probe_x) }
    }

    /// How much of the top edge of a window is in sight around `x`: from where to where.
    pub fn edge_in_sight(id: u64, ignore_pid: u32, x: i32) -> Option<(i32, i32)> {
        const EVERY: i32 = 24;
        let hwnd = id as usize as HWND;
        // SAFETY: read-only queries guarded by IsWindow.
        unsafe {
            if IsWindow(hwnd) == 0 {
                return None;
            }
            let rect = window_extended_rect(hwnd)?;
            let seen = |x: i32| !is_occluded(hwnd, x, rect.y + 4, ignore_pid);
            let x = x.clamp(rect.x + 2, (rect.right() - 2).max(rect.x + 2));
            let (mut from, mut to) = (x, x);
            while from > rect.x && seen((from - EVERY).max(rect.x + 2)) {
                from = (from - EVERY).max(rect.x);
            }
            while to < rect.right() && seen((to + EVERY).min(rect.right() - 2)) {
                to = (to + EVERY).min(rect.right());
            }
            Some((from, to))
        }
    }

    struct EnumCtx {
        ignore_pid: u32,
        work_area: Rect,
        scale: f64,
        found: Vec<WindowCandidate>,
        max_count: usize,
    }

    unsafe extern "system" fn enum_top_level_proc(hwnd: HWND, lparam: LPARAM) -> i32 {
        // SAFETY: `lparam` points to stack-owned `EnumCtx` for the duration of `EnumWindows`.
        let ctx = unsafe { &mut *(lparam as *mut EnumCtx) };
        if let Some(cand) = unsafe { inspect_hwnd(hwnd, ctx.ignore_pid, None) }
            && is_valid_sit_target(Some(cand), ctx.work_area, ctx.scale)
            && !ctx.found.iter().any(|existing| existing.id == cand.id)
        {
            ctx.found.push(cand);
            if ctx.found.len() >= ctx.max_count {
                return 0;
            }
        }
        1
    }

    /// What `sense` needs to know this frame. The keys themselves are never read.
    pub fn look_at_desktop() -> crate::sense::Look {
        use windows_sys::Win32::Graphics::Gdi::{ClientToScreen, MonitorFromWindow};
        use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
        use windows_sys::Win32::UI::WindowsAndMessaging::{GUITHREADINFO, GetGUIThreadInfo};
        let mut out = crate::sense::Look { cursor: cursor_position_px().unwrap_or_default(), ..Default::default() };
        // SAFETY: read-only queries into sized structures.
        unsafe {
            let mut last = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
            GetLastInputInfo(&mut last);
            out.input = last.dwTime;
            out.pressed = GetAsyncKeyState(i32::from(VK_LBUTTON)) < 0;
            let front = GetForegroundWindow();
            let mut pid = 0;
            let thread = GetWindowThreadProcessId(front, &mut pid);
            if front.is_null() || pid == std::process::id() || is_excluded_window_class(front) {
                return out;
            }
            out.front = window_extended_rect(front);
            let mut gui: GUITHREADINFO = std::mem::zeroed();
            gui.cbSize = std::mem::size_of::<GUITHREADINFO>() as u32;
            if GetGUIThreadInfo(thread, &mut gui) != 0 && !gui.hwndCaret.is_null() && gui.rcCaret.bottom > gui.rcCaret.top {
                let mut at = POINT { x: gui.rcCaret.left, y: gui.rcCaret.top };
                ClientToScreen(gui.hwndCaret, &mut at);
                out.caret = Some(Rect { x: at.x, y: at.y, width: gui.rcCaret.right - gui.rcCaret.left, height: gui.rcCaret.bottom - gui.rcCaret.top });
            }
            if let (Some(window), Some((_, bounds, work, _))) = (out.front, monitor_info(MonitorFromWindow(front, MONITOR_DEFAULTTONEAREST))) {
                // A maximised window leaves the taskbar; with a taskbar that hides itself only the missing frame tells.
                let framed = (GetWindowLongPtrW(front, GWL_STYLE) as u32) & windows_sys::Win32::UI::WindowsAndMessaging::WS_CAPTION == windows_sys::Win32::UI::WindowsAndMessaging::WS_CAPTION;
                out.full = window.x <= bounds.x && window.y <= bounds.y && window.right() >= bounds.right() && window.bottom() >= bounds.bottom() && (work != bounds || !framed);
            }
        }
        out
    }

    /// The window he works in. When it is hers that is in front, because he types to her, it is the one right behind.
    unsafe fn his_window() -> HWND {
        use windows_sys::Win32::UI::WindowsAndMessaging::{GW_HWNDNEXT, GetWindow, WS_EX_TOOLWINDOW};
        // SAFETY: read-only queries; every handle comes from Windows just before it is used.
        unsafe {
            let mut window = GetForegroundWindow();
            let (mut pid, me) = (0, std::process::id());
            GetWindowThreadProcessId(window, &mut pid);
            if window.is_null() || pid != me {
                return window;
            }
            for _ in 0..400 {
                window = GetWindow(window, GW_HWNDNEXT);
                if window.is_null() {
                    break;
                }
                GetWindowThreadProcessId(window, &mut pid);
                let tool = GetWindowLongPtrW(window, GWL_EXSTYLE) as u32 & WS_EX_TOOLWINDOW != 0;
                if pid != me && !tool && IsWindowVisible(window) != 0 && IsIconic(window) == 0 && !is_window_cloaked(window) && !is_excluded_window_class(window) {
                    break;
                }
            }
            window
        }
    }

    /// The window he works in, and what it says it is. None for the desktop itself.
    pub fn front_window() -> Option<FrontWindow> {
        use windows_sys::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
        use windows_sys::Win32::UI::WindowsAndMessaging::{GUITHREADINFO, GetGUIThreadInfo, GetWindowTextW};
        const ES_PASSWORD: u32 = 0x20;
        // SAFETY: read-only queries into sized buffers; `program_name` closes the handle.
        unsafe {
            let front = his_window();
            let mut pid = 0;
            let thread = GetWindowThreadProcessId(front, &mut pid);
            if front.is_null() || pid == std::process::id() || is_excluded_window_class(front) || IsIconic(front) != 0 {
                return None;
            }
            let mut title = [0u16; 512];
            let len = GetWindowTextW(front, title.as_mut_ptr(), title.len() as i32).max(0) as usize;
            let mut gui: GUITHREADINFO = std::mem::zeroed();
            gui.cbSize = std::mem::size_of::<GUITHREADINFO>() as u32;
            let mut class = [0u16; 32];
            let named = GetClassNameW(if GetGUIThreadInfo(thread, &mut gui) != 0 { gui.hwndFocus } else { std::ptr::null_mut() }, class.as_mut_ptr(), 32).max(0) as usize;
            let secret = !gui.hwndFocus.is_null()
                && (GetWindowLongPtrW(gui.hwndFocus, GWL_STYLE) as u32) & ES_PASSWORD != 0
                && String::from_utf16_lossy(&class[..named]).to_lowercase().contains("edit");
            // Only what is on the screen: a maximised window hangs a little over its edges.
            let window = window_extended_rect(front)?;
            let bounds = monitor_info(windows_sys::Win32::Graphics::Gdi::MonitorFromWindow(front, MONITOR_DEFAULTTONEAREST))?.1;
            let (x, y) = (window.x.max(bounds.x), window.y.max(bounds.y));
            let rect = Rect { x, y, width: window.right().min(bounds.right()) - x, height: window.bottom().min(bounds.bottom()) - y };
            let path = program_path(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid));
            (rect.width > 80 && rect.height > 80).then(|| FrontWindow {
                id: front as usize as u64,
                rect,
                title: String::from_utf16_lossy(&title[..len]),
                program: stem(&path),
                game: crate::eyes::is_game(&path),
                secret,
            })
        }
    }

    /// A window by its title, for the measurements.
    pub fn window_named(title: &str) -> Option<FrontWindow> {
        let title: Vec<u16> = title.encode_utf16().chain([0]).collect();
        // SAFETY: the text ends in zero and lives through the call; the rest is a read-only query.
        unsafe {
            let id = windows_sys::Win32::UI::WindowsAndMessaging::FindWindowW(std::ptr::null(), title.as_ptr());
            let rect = window_extended_rect(id).filter(|_| !id.is_null())?;
            Some(FrontWindow { id: id as usize as u64, rect, title: String::new(), program: String::new(), game: false, secret: false })
        }
    }

    /// What is on this piece of the desktop, made this small: red, green, blue.
    pub fn grab(from: Rect, size: (i32, i32)) -> Option<Vec<u8>> {
        copy(from, size, windows_sys::Win32::Graphics::Gdi::HALFTONE)
    }

    /// The same from single points of it, three hundred times cheaper: for what is looked at many times in a second.
    pub fn glimpse(from: Rect, size: (i32, i32)) -> Option<Vec<u8>> {
        copy(from, size, windows_sys::Win32::Graphics::Gdi::COLORONCOLOR)
    }

    fn copy(from: Rect, size: (i32, i32), mode: windows_sys::Win32::Graphics::Gdi::STRETCH_BLT_MODE) -> Option<Vec<u8>> {
        use windows_sys::Win32::Graphics::Gdi::{
            BI_RGB, BITMAPINFO, CreateCompatibleDC, CreateDIBSection, DIB_RGB_COLORS, DeleteDC, DeleteObject, GetDC, ReleaseDC, SRCCOPY, SelectObject, SetStretchBltMode, StretchBlt,
        };
        // SAFETY: every handle made here is released here; `bits` holds width * height pixels of four bytes while the bitmap lives.
        unsafe {
            let screen = GetDC(std::ptr::null_mut());
            if screen.is_null() {
                return None;
            }
            let memory = CreateCompatibleDC(screen);
            let mut info: BITMAPINFO = std::mem::zeroed();
            info.bmiHeader.biSize = std::mem::size_of_val(&info.bmiHeader) as u32;
            (info.bmiHeader.biWidth, info.bmiHeader.biHeight) = (size.0, -size.1);
            (info.bmiHeader.biPlanes, info.bmiHeader.biBitCount, info.bmiHeader.biCompression) = (1, 32, BI_RGB);
            let mut bits: *mut c_void = std::ptr::null_mut();
            let bitmap = CreateDIBSection(memory, &info, DIB_RGB_COLORS, &mut bits, std::ptr::null_mut(), 0);
            let mut out = None;
            if !bitmap.is_null() && !bits.is_null() {
                let before = SelectObject(memory, bitmap);
                SetStretchBltMode(memory, mode);
                if StretchBlt(memory, 0, 0, size.0, size.1, screen, from.x, from.y, from.width, from.height, SRCCOPY) != 0 {
                    windows_sys::Win32::Graphics::Gdi::GdiFlush();
                    let pixels = std::slice::from_raw_parts(bits.cast::<u8>(), (size.0 * size.1 * 4) as usize);
                    out = Some(pixels.chunks_exact(4).flat_map(|p| [p[2], p[1], p[0]]).collect());
                }
                SelectObject(memory, before);
                DeleteObject(bitmap);
            }
            DeleteDC(memory);
            ReleaseDC(std::ptr::null_mut(), screen);
            out
        }
    }

    /// The program of the window he works in, as `brave`, and whether it is a game.
    pub fn front_program() -> (String, bool) {
        use windows_sys::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
        let mut pid = 0;
        // SAFETY: the handle is closed by `program_name`.
        unsafe {
            GetWindowThreadProcessId(his_window(), &mut pid);
            let path = program_path(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid));
            (stem(&path), crate::eyes::is_game(&path))
        }
    }

    unsafe fn program_name(process: windows_sys::Win32::Foundation::HANDLE) -> String {
        stem(&unsafe { program_path(process) })
    }

    fn stem(path: &str) -> String {
        std::path::Path::new(path).file_stem().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default()
    }

    unsafe fn program_path(process: windows_sys::Win32::Foundation::HANDLE) -> String {
        use windows_sys::Win32::System::Threading::QueryFullProcessImageNameW;
        if process.is_null() {
            return String::new();
        }
        let (mut path, mut len) = ([0u16; 512], 512u32);
        let ok = unsafe { QueryFullProcessImageNameW(process, 0, path.as_mut_ptr(), &mut len) };
        unsafe { windows_sys::Win32::Foundation::CloseHandle(process) };
        if ok == 0 { String::new() } else { String::from_utf16_lossy(&path[..len as usize]) }
    }

    /// Another program listens to his microphone since less than some hours ago: he is in a call.
    pub fn in_call() -> bool {
        use windows_sys::Win32::System::Registry::{HKEY, HKEY_CURRENT_USER, KEY_READ, RRF_RT_REG_QWORD, RegCloseKey, RegEnumKeyExW, RegGetValueW, RegOpenKeyExW};
        const APPS: &str = r"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone";
        const LONGEST: u64 = 6 * 3600 * 10_000_000;
        let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
        let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |t| (t.as_secs() + 11_644_473_600) * 10_000_000);
        [APPS.to_string(), format!(r"{APPS}\NonPackaged")].iter().any(|path| {
            let mut key: HKEY = std::ptr::null_mut();
            // SAFETY: reads named values of his own registry into sized buffers and closes the key.
            unsafe {
                if RegOpenKeyExW(HKEY_CURRENT_USER, wide(path).as_ptr(), 0, KEY_READ, &mut key) != 0 {
                    return false;
                }
                let mut found = false;
                for i in 0.. {
                    let (mut name, mut len) = ([0u16; 512], 512u32);
                    if RegEnumKeyExW(key, i, name.as_mut_ptr(), &mut len, std::ptr::null(), std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut()) != 0 {
                        break;
                    }
                    let time = |value: &str| {
                        let (mut at, mut size) = (0u64, 8u32);
                        let ok = RegGetValueW(key, name.as_ptr(), wide(value).as_ptr(), RRF_RT_REG_QWORD, std::ptr::null_mut(), (&mut at as *mut u64).cast(), &mut size) == 0;
                        ok.then_some(at)
                    };
                    let hers = String::from_utf16_lossy(&name[..len as usize]).to_lowercase().contains("pi-avatar");
                    if !hers && time("LastUsedTimeStop") == Some(0) && time("LastUsedTimeStart").is_some_and(|t| t > 0 && now.saturating_sub(t) < LONGEST) {
                        found = true;
                        break;
                    }
                }
                RegCloseKey(key);
                found
            }
        })
    }

    /// Memory in use, in percent, and what is free where Windows lives, in gigabytes.
    pub fn health() -> (u32, u64) {
        use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
        use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
        // SAFETY: sized out structures.
        unsafe {
            let mut memory: MEMORYSTATUSEX = std::mem::zeroed();
            memory.dwLength = std::mem::size_of::<MEMORYSTATUSEX>() as u32;
            GlobalMemoryStatusEx(&mut memory);
            let mut free = u64::MAX;
            GetDiskFreeSpaceExW([u16::from(b'C'), u16::from(b':'), 0].as_ptr(), &mut free, std::ptr::null_mut(), std::ptr::null_mut());
            (memory.dwMemoryLoad, free >> 30)
        }
    }

    /// The program that holds the most memory, all its processes together, and how much, in gigabytes.
    pub fn hungriest() -> Option<(String, f32)> {
        use windows_sys::Win32::System::ProcessStatus::{K32EnumProcesses, K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
        use windows_sys::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
        let (mut ids, mut used) = (vec![0u32; 2048], 0u32);
        let mut all = std::collections::HashMap::<String, u64>::new();
        // SAFETY: sized buffers; `program_name` closes each handle.
        unsafe {
            K32EnumProcesses(ids.as_mut_ptr(), (ids.len() * 4) as u32, &mut used);
            for id in &ids[..used as usize / 4] {
                let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, *id);
                if process.is_null() {
                    continue;
                }
                let mut memory: PROCESS_MEMORY_COUNTERS = std::mem::zeroed();
                memory.cb = std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32;
                K32GetProcessMemoryInfo(process, &mut memory, memory.cb);
                *all.entry(program_name(process)).or_default() += memory.WorkingSetSize as u64;
            }
        }
        all.into_iter().filter(|p| !p.0.is_empty()).max_by_key(|p| p.1).map(|(name, bytes)| (name, bytes as f32 / (1u64 << 30) as f32))
    }

    /// Finds top Z-order real visible windows on `work_area` with unoccluded top edges suitable
    /// for sitting (foreground window first if valid).
    pub fn find_sit_candidates(
        ignore_pid: u32,
        work_area: Rect,
        scale: f64,
    ) -> Vec<WindowCandidate> {
        let mut found = Vec::with_capacity(8);
        // SAFETY: read-only Win32 foreground and top-level window enumeration.
        unsafe {
            let fg = GetForegroundWindow();
            if let Some(cand) = inspect_hwnd(fg, ignore_pid, None)
                && is_valid_sit_target(Some(cand), work_area, scale)
            {
                found.push(cand);
            }
            let mut ctx = EnumCtx {
                ignore_pid,
                work_area,
                scale,
                found,
                max_count: 12,
            };
            let _ = EnumWindows(Some(enum_top_level_proc), (&mut ctx as *mut EnumCtx) as LPARAM);
            ctx.found
        }
    }

    /// Finds the highest Z-order real visible window on `work_area` with an unoccluded top edge
    /// suitable for sitting (prefers the foreground window if valid).
    #[allow(dead_code)]
    pub fn find_sit_candidate(
        ignore_pid: u32,
        work_area: Rect,
        scale: f64,
    ) -> Option<WindowCandidate> {
        find_sit_candidates(ignore_pid, work_area, scale)
            .into_iter()
            .next()
    }

    /// True when this is the only process under `name`. A later one leaves after asking this one to
    /// show itself: `on_ask` runs on its own thread each time.
    pub fn only_one(name: &str, on_ask: impl Fn() + Send + 'static) -> bool {
        use windows_sys::Win32::Foundation::{ERROR_ALREADY_EXISTS, GetLastError};
        use windows_sys::Win32::System::Threading::{CreateEventW, CreateMutexW, INFINITE, SetEvent, WaitForSingleObject};
        let wide = |s: String| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
        // SAFETY: named kernel objects, kept open until the process ends.
        unsafe {
            let ask = CreateEventW(std::ptr::null(), 0, 0, wide(format!("Local\\{name}-show")).as_ptr());
            let mine = CreateMutexW(std::ptr::null(), 0, wide(format!("Local\\{name}")).as_ptr());
            if !mine.is_null() && GetLastError() == ERROR_ALREADY_EXISTS {
                SetEvent(ask);
                return false;
            }
            let ask = ask as usize;
            let _ = std::thread::Builder::new().name("instance".into()).spawn(move || {
                while WaitForSingleObject(ask as _, INFINITE) == 0 {
                    on_ask();
                }
            });
        }
        true
    }

    const MK_CONTROL: usize = 0x0008;
    static CTRL_WHEEL: AtomicI32 = AtomicI32::new(0);

    /// Notches of Ctrl+wheel over her since the last call.
    pub fn take_ctrl_wheel() -> f32 {
        CTRL_WHEEL.swap(0, Ordering::Relaxed) as f32 / 120.0
    }

    /// Moves and sizes the window in one step, in desktop pixels, without activating it. `with_frame`: right after a
    /// refresh, so that the drawing that goes with the new place is ready for the next one.
    pub fn place_window(win: &rune::WindowHandle, r: Rect, with_frame: bool) {
        if with_frame {
            // SAFETY: waits for the compositor; no arguments. If there is none, there is nothing to wait for.
            unsafe { DwmFlush() };
        }
        if let Some(hwnd) = hwnd_of(win) {
            // SAFETY: our own live window, on the UI thread.
            unsafe {
                SetWindowPos(hwnd, std::ptr::null_mut(), r.x, r.y, r.width, r.height, SWP_NOZORDER | SWP_NOACTIVATE);
            }
        }
    }

    fn tool_window_style(ex: u32) -> u32 {
        (ex | WS_EX_TOOLWINDOW) & !WS_EX_APPWINDOW
    }

    unsafe extern "system" fn tool_window_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        id: usize,
        _: usize,
    ) -> LRESULT {
        // SAFETY: Win32 supplies STYLESTRUCT during this notification and owns the subclass chain.
        unsafe {
            if msg == WM_STYLECHANGING && wparam as i32 == GWL_EXSTYLE {
                // winit rebuilds the extended styles when the transparent-area hit test changes.
                let styles = &mut *(lparam as *mut STYLESTRUCT);
                styles.styleNew = tool_window_style(styles.styleNew);
            } else if msg == WM_MOUSEWHEEL && wparam & MK_CONTROL != 0 {
                CTRL_WHEEL.fetch_add(i32::from((wparam >> 16) as i16), Ordering::Relaxed);
                return 0;
            } else if msg == WM_NCDESTROY {
                RemoveWindowSubclass(hwnd, Some(tool_window_proc), id);
            }
            DefSubclassProc(hwnd, msg, wparam, lparam)
        }
    }

    pub fn apply_tool_window_style(win: &rune::WindowHandle) {
        if let Some(hwnd) = hwnd_of(win) {
            // SAFETY: updating extended style bits on our own live window on the UI thread.
            unsafe {
                SetWindowSubclass(hwnd, Some(tool_window_proc), 0, 0);
                let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32;
                let next = tool_window_style(ex);
                if next != ex {
                    SetWindowLongPtrW(hwnd, GWL_EXSTYLE, next as isize);
                    SetWindowPos(
                        hwnd,
                        std::ptr::null_mut(),
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
                    );
                }
            }
        }
    }
}

#[cfg(not(target_os = "windows"))]
mod imp {
    use super::{FrontWindow, Rect, WindowCandidate};

    pub fn ensure_dpi_awareness() {}

    pub struct TimerResolutionGuard;
    impl TimerResolutionGuard {
        pub fn acquire_1ms() -> Self {
            Self
        }
    }

    pub fn process_working_set_mb() -> f64 {
        0.0
    }

    pub fn monitor_work_area_and_scale_at(_screen_x: i32, _screen_y: i32) -> (Rect, f64) {
        primary_work_area()
    }

    pub fn primary_work_area() -> (Rect, f64) {
        (
            Rect {
                x: 0,
                y: 0,
                width: 1280,
                height: 720,
            },
            1.0,
        )
    }

    pub fn local_idle_and_hour() -> Option<(u32, u16)> {
        None
    }

    pub fn refresh() -> Option<(f64, f64)> {
        None
    }

    pub fn cursor_position_px() -> Option<(i32, i32)> {
        None
    }

    pub fn look_at_desktop() -> crate::sense::Look {
        Default::default()
    }

    pub fn front_program() -> (String, bool) {
        (String::new(), false)
    }

    pub fn front_window() -> Option<FrontWindow> {
        None
    }

    pub fn window_named(_title: &str) -> Option<FrontWindow> {
        None
    }

    pub fn grab(_from: Rect, _size: (i32, i32)) -> Option<Vec<u8>> {
        None
    }

    pub fn glimpse(_from: Rect, _size: (i32, i32)) -> Option<Vec<u8>> {
        None
    }

    pub fn in_call() -> bool {
        false
    }

    pub fn health() -> (u32, u64) {
        (0, u64::MAX)
    }

    pub fn hungriest() -> Option<(String, f32)> {
        None
    }

    pub fn point_monitor(_x: i32, _y: i32) -> Option<(isize, Rect, Rect, f64)> {
        None
    }

    pub fn take_ctrl_wheel() -> f32 {
        0.0
    }

    pub fn keep_errors() {}

    pub fn only_one(_name: &str, _on_ask: impl Fn() + Send + 'static) -> bool {
        true
    }

    pub fn place_window(_win: &rune::WindowHandle, _r: Rect, _with_frame: bool) {}

    pub fn edge_in_sight(_id: u64, _ignore_pid: u32, _x: i32) -> Option<(i32, i32)> {
        None
    }

    pub fn query_window_candidate(
        _id: u64,
        _ignore_pid: u32,
        _probe_x: Option<i32>,
    ) -> Option<WindowCandidate> {
        None
    }

    pub fn find_sit_candidates(
        _ignore_pid: u32,
        _work_area: Rect,
        _scale: f64,
    ) -> Vec<WindowCandidate> {
        Vec::new()
    }

    #[allow(dead_code)]
    pub fn find_sit_candidate(
        _ignore_pid: u32,
        _work_area: Rect,
        _scale: f64,
    ) -> Option<WindowCandidate> {
        None
    }

    pub fn apply_tool_window_style(_win: &rune::WindowHandle) {}
}

/// See `front_window`.
pub struct FrontWindow {
    pub id: u64,
    pub rect: Rect,
    pub title: String,
    pub program: String,
    pub game: bool,
    /// He is typing a password in it.
    pub secret: bool,
}

pub use imp::{
    TimerResolutionGuard, apply_tool_window_style, cursor_position_px, ensure_dpi_awareness,
    find_sit_candidates, refresh, local_idle_and_hour, monitor_work_area_and_scale_at, primary_work_area,
    process_working_set_mb,
    front_program, front_window, glimpse, grab, window_named, health, hungriest, in_call, look_at_desktop,
    keep_errors, only_one, place_window, point_monitor, edge_in_sight, query_window_candidate, take_ctrl_wheel,
};
