// What `win32.blood` asks of Windows. Nothing is decided here: rectangles, styles, names and times as Windows gives them.
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <commctrl.h>
#include <dwmapi.h>
#include <io.h>
#include <psapi.h>
#include <shellapi.h>
#include <shellscalingapi.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <timeapi.h>
#include "rk_utf.h"

#define WINDOW(h) ((HWND)(uintptr_t)(h))

static void put(const RECT *r, int32_t *out) { out[0] = r->left; out[1] = r->top; out[2] = r->right; out[3] = r->bottom; }

// ------------------------------------------------------------------------------- the process

static int32_t redirected_stderr;
int32_t rk_win32_no_stderr(void) {
    HANDLE err = GetStdHandle(STD_ERROR_HANDLE);
    return redirected_stderr || err == NULL || err == INVALID_HANDLE_VALUE;
}
/// Both the handle of the process and the one of the C library, where the drawing reports.
int32_t rk_win32_stderr_to(const uint8_t *path, size_t n) {
    WCHAR *w = rk_utf8_to_wide_alloc(path, n);
    FILE *f = w ? _wfreopen(w, L"wb", stderr) : NULL;
    free(w);
    if (!f) return 0;
    setvbuf(f, NULL, _IONBF, 0);
    int32_t ok = SetStdHandle(STD_ERROR_HANDLE, (HANDLE)_get_osfhandle(_fileno(f)));
    if (ok) redirected_stderr = 1;
    return ok;
}
uint32_t rk_win32_move_new_file(const uint8_t *from, size_t fn, const uint8_t *to, size_t tn) {
    WCHAR *a = rk_utf8_to_wide_alloc(from, fn), *b = rk_utf8_to_wide_alloc(to, tn);
    DWORD err = !a || !b ? ERROR_INVALID_NAME : MoveFileExW(a, b, 0) ? ERROR_SUCCESS : GetLastError();
    free(a); free(b);
    return err;
}
void rk_win32_error_box(const uint8_t *title, size_t tn, const uint8_t *msg, size_t mn) {
    WCHAR *wt = rk_utf8_to_wide_alloc(title, tn), *wm = rk_utf8_to_wide_alloc(msg, mn);
    MessageBoxW(NULL, wm ? wm : L"", wt ? wt : L"Rika", MB_OK | MB_ICONERROR);
    free(wt); free(wm);
}
void rk_win32_dpi_aware(void) { SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2); }
int32_t rk_win32_timer_begin(void) { return timeBeginPeriod(1) == TIMERR_NOERROR; }
void rk_win32_timer_end(void) { timeEndPeriod(1); }
uint32_t rk_win32_pid(void) { return GetCurrentProcessId(); }
uint64_t rk_win32_private_bytes(void) {
    PROCESS_MEMORY_COUNTERS_EX m = {.cb = sizeof m};
    return K32GetProcessMemoryInfo(GetCurrentProcess(), (PROCESS_MEMORY_COUNTERS *)&m, sizeof m) ? m.PrivateUsage : 0;
}
uint64_t rk_win32_working_set(void) {
    PROCESS_MEMORY_COUNTERS m = {.cb = sizeof m};
    return K32GetProcessMemoryInfo(GetCurrentProcess(), &m, sizeof m) ? m.WorkingSetSize : 0;
}

static HANDLE ask;
/// 0 when another process has the name; that one is asked to show itself. The objects stay open until the process ends.
int32_t rk_win32_only_one(const uint8_t *name, size_t n, const uint8_t *show, size_t sn) {
    WCHAR *a = rk_utf8_to_wide_alloc(name, n), *b = rk_utf8_to_wide_alloc(show, sn);
    ask = CreateEventW(NULL, FALSE, FALSE, b);
    HANDLE mine = CreateMutexW(NULL, FALSE, a);
    int32_t only = !(mine && GetLastError() == ERROR_ALREADY_EXISTS);
    if (!only) SetEvent(ask);
    free(a); free(b);
    return only;
}
int32_t rk_win32_asked(void) { return ask && WaitForSingleObject(ask, 0) == WAIT_OBJECT_0; }

// ------------------------------------------------------------------------------- monitors and clocks

uint32_t rk_win32_system_dpi(void) { return GetDpiForSystem(); }
uint64_t rk_win32_monitor_at(int32_t x, int32_t y, int32_t primary) {
    return (uint64_t)(uintptr_t)MonitorFromPoint((POINT){x, y}, primary ? MONITOR_DEFAULTTOPRIMARY : MONITOR_DEFAULTTONEAREST);
}
uint64_t rk_win32_monitor_of(uint64_t h) { return (uint64_t)(uintptr_t)MonitorFromWindow(WINDOW(h), MONITOR_DEFAULTTONEAREST); }
int32_t rk_win32_monitor_info(uint64_t m, int32_t *bounds, int32_t *work) {
    MONITORINFO info = {.cbSize = sizeof info};
    if (!m || !GetMonitorInfoW((HMONITOR)(uintptr_t)m, &info)) return 0;
    put(&info.rcMonitor, bounds); put(&info.rcWork, work);
    return 1;
}
/// 0 when Windows does not say.
uint32_t rk_win32_monitor_dpi(uint64_t m) {
    UINT x = 0, y = 0;
    return GetDpiForMonitor((HMONITOR)(uintptr_t)m, MDT_EFFECTIVE_DPI, &x, &y) == S_OK ? x : 0;
}
int32_t rk_win32_work_area(int32_t *out) {
    RECT r;
    if (!SystemParametersInfoW(SPI_GETWORKAREA, 0, &r, 0)) return 0;
    put(&r, out);
    return 1;
}
/// The compositor's own clock is the performance counter.
int32_t rk_win32_refresh(uint64_t *period, uint64_t *vblank, int64_t *now, int64_t *per_sec) {
    DWM_TIMING_INFO info = {.cbSize = sizeof info};
    LARGE_INTEGER f, t;
    if (DwmGetCompositionTimingInfo(NULL, &info) != S_OK || !QueryPerformanceFrequency(&f) || !QueryPerformanceCounter(&t)) return 0;
    *period = info.qpcRefreshPeriod; *vblank = info.qpcVBlank; *now = t.QuadPart; *per_sec = f.QuadPart;
    return 1;
}
int32_t rk_win32_last_input(uint32_t *at) {
    LASTINPUTINFO info = {.cbSize = sizeof info};
    if (!GetLastInputInfo(&info)) return 0;
    *at = info.dwTime;
    return 1;
}
/// The thread that draws her takes her turn before the compilers and the packers: it works a few hundredths of each second.
void rk_win32_draws(void) { SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_HIGHEST); }
uint32_t rk_win32_tick(void) { return GetTickCount(); }
uint32_t rk_win32_hour(void) { SYSTEMTIME t; GetLocalTime(&t); return t.wHour; }
/// Hundreds of nanoseconds since 1601, as the registry keeps them.
uint64_t rk_win32_file_time(void) { FILETIME t; GetSystemTimeAsFileTime(&t); return (uint64_t)t.dwHighDateTime << 32 | t.dwLowDateTime; }
int32_t rk_win32_carry_cursor(int32_t x, int32_t y) { return SetCursorPos(x, y); }
int32_t rk_win32_cursor(int32_t *x, int32_t *y) {
    POINT p;
    if (!GetCursorPos(&p)) return 0;
    *x = p.x; *y = p.y;
    return 1;
}
int32_t rk_win32_pressed(void) { return GetAsyncKeyState(VK_LBUTTON) < 0; }
/// 1: a button is down; 2: one went down since the last call, so that a click shorter than a frame counts; 4: Esc.
uint32_t rk_win32_taps(void) {
    SHORT left = GetAsyncKeyState(VK_LBUTTON), right = GetAsyncKeyState(VK_RBUTTON), escape = GetAsyncKeyState(VK_ESCAPE);
    return (left < 0 || right < 0 ? 1u : 0u) | ((left & 1) || (right & 1) ? 2u : 0u) | (escape != 0 ? 4u : 0u);
}

// ------------------------------------------------------------------------------- the windows of the desktop

uint64_t rk_win32_foreground(void) { return (uint64_t)(uintptr_t)GetForegroundWindow(); }
uint64_t rk_win32_above(uint64_t h) { return (uint64_t)(uintptr_t)GetWindow(WINDOW(h), GW_HWNDPREV); }
uint64_t rk_win32_below(uint64_t h) { return (uint64_t)(uintptr_t)GetWindow(WINDOW(h), GW_HWNDNEXT); }
int32_t rk_win32_is_window(uint64_t h) { return IsWindow(WINDOW(h)) != 0; }
int32_t rk_win32_visible(uint64_t h) { return IsWindowVisible(WINDOW(h)) != 0; }
int32_t rk_win32_iconic(uint64_t h) { return IsIconic(WINDOW(h)) != 0; }
int32_t rk_win32_cloaked(uint64_t h) {
    DWORD cloaked = 0;
    return DwmGetWindowAttribute(WINDOW(h), DWMWA_CLOAKED, &cloaked, sizeof cloaked) == S_OK && cloaked;
}
/// The thread that made the window; `pid` stays as it was for no window.
uint32_t rk_win32_owner(uint64_t h, uint32_t *pid) {
    DWORD p = *pid, thread = GetWindowThreadProcessId(WINDOW(h), &p);
    *pid = p;
    return thread;
}
uint32_t rk_win32_style(uint64_t h) { return (uint32_t)GetWindowLongPtrW(WINDOW(h), GWL_STYLE); }
uint32_t rk_win32_ex_style(uint64_t h) { return (uint32_t)GetWindowLongPtrW(WINDOW(h), GWL_EXSTYLE); }
/// What is seen of it: the frame without its shadow, or the whole of it when the compositor does not know.
int32_t rk_win32_frame(uint64_t h, int32_t *out) {
    RECT r = {0};
    if (DwmGetWindowAttribute(WINDOW(h), DWMWA_EXTENDED_FRAME_BOUNDS, &r, sizeof r) != S_OK && !GetWindowRect(WINDOW(h), &r)) return 0;
    put(&r, out);
    return 1;
}
/// `most`: characters of it, the zero at the end included, up to 128.
uint32_t rk_win32_class(uint64_t h, int32_t most, uint8_t *out, size_t room) {
    WCHAR w[128];
    return rk_utf16_to_utf8_buf(w, GetClassNameW(WINDOW(h), w, most), out, room);
}
uint32_t rk_win32_title(uint64_t h, uint8_t *out, size_t room) {
    WCHAR w[512];
    return rk_utf16_to_utf8_buf(w, GetWindowTextW(WINDOW(h), w, 512), out, room);
}
/// Where the thread types: the window with the keys, the one with the caret, and the caret in it.
int32_t rk_win32_typing(uint32_t thread, uint64_t *focus, uint64_t *in, int32_t *caret) {
    GUITHREADINFO g = {.cbSize = sizeof g};
    if (!GetGUIThreadInfo(thread, &g)) return 0;
    *focus = (uint64_t)(uintptr_t)g.hwndFocus; *in = (uint64_t)(uintptr_t)g.hwndCaret;
    put(&g.rcCaret, caret);
    return 1;
}
void rk_win32_to_screen(uint64_t h, int32_t *x, int32_t *y) {
    POINT p = {*x, *y};
    ClientToScreen(WINDOW(h), &p);
    *x = p.x; *y = p.y;
}
typedef struct { uint64_t *at; size_t n, room; } List;
static BOOL CALLBACK each(HWND h, LPARAM l) {
    List *list = (List *)l;
    if (list->n == list->room) return FALSE;
    list->at[list->n++] = (uint64_t)(uintptr_t)h;
    return TRUE;
}
/// Every window of the desktop, the one on top first.
uint32_t rk_win32_windows(uint64_t *out, size_t room) {
    List list = {out, 0, room};
    EnumWindows(each, (LPARAM)&list);
    return (uint32_t)list.n;
}
uint64_t rk_win32_named(const uint8_t *title, size_t n) {
    WCHAR *w = rk_utf8_to_wide_alloc(title, n);
    HWND h = FindWindowW(NULL, w);
    free(w);
    return (uint64_t)(uintptr_t)h;
}

// ------------------------------------------------------------------------------- programs

/// The file of a process and the memory it holds. The length of the name, or -1 for a process that does not open.
int32_t rk_win32_process(uint32_t pid, uint8_t *path, size_t room, uint64_t *memory) {
    HANDLE p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (!p) return -1;
    PROCESS_MEMORY_COUNTERS m = {.cb = sizeof m};
    K32GetProcessMemoryInfo(p, &m, sizeof m);
    *memory = m.WorkingSetSize;
    WCHAR w[512]; DWORD n = 512;
    int32_t got = QueryFullProcessImageNameW(p, 0, w, &n) ? (int32_t)rk_utf16_to_utf8_buf(w, (int)n, path, room) : 0;
    CloseHandle(p);
    return got;
}
uint32_t rk_win32_processes(uint32_t *out, size_t room) {
    DWORD used = 0;
    K32EnumProcesses((DWORD *)out, (DWORD)(room * sizeof *out), &used);
    return used / sizeof *out;
}
uint32_t rk_win32_memory_load(void) { MEMORYSTATUSEX m = {.dwLength = sizeof m}; GlobalMemoryStatusEx(&m); return m.dwMemoryLoad; }
uint64_t rk_win32_disk_free(void) {
    ULARGE_INTEGER free_ = {.QuadPart = UINT64_MAX};
    GetDiskFreeSpaceExW(L"C:", &free_, NULL, NULL);
    return free_.QuadPart;
}
/// The program number `i` that asked for the microphone, under `path` of his registry: when it began and when it stopped
/// listening, all ones for what is not there. The length of its name, or -1 after the last.
int32_t rk_win32_listener(const uint8_t *path, size_t n, uint32_t i, uint8_t *name, size_t room, uint64_t *began, uint64_t *stopped) {
    WCHAR *w = rk_utf8_to_wide_alloc(path, n), key_name[512]; DWORD len = 512; HKEY key = NULL;
    LSTATUS s = RegOpenKeyExW(HKEY_CURRENT_USER, w, 0, KEY_READ, &key);
    free(w);
    if (s != ERROR_SUCCESS) return -1;
    int32_t got = -1;
    if (RegEnumKeyExW(key, i, key_name, &len, NULL, NULL, NULL, NULL) == ERROR_SUCCESS) {
        DWORD size = sizeof *began;
        if (RegGetValueW(key, key_name, L"LastUsedTimeStart", RRF_RT_REG_QWORD, NULL, began, &size) != ERROR_SUCCESS) *began = UINT64_MAX;
        size = sizeof *stopped;
        if (RegGetValueW(key, key_name, L"LastUsedTimeStop", RRF_RT_REG_QWORD, NULL, stopped, &size) != ERROR_SUCCESS) *stopped = UINT64_MAX;
        got = (int32_t)rk_utf16_to_utf8_buf(key_name, (int)len, name, room);
    }
    RegCloseKey(key);
    return got;
}

static const WCHAR AUTOSTART_KEY[] = L"SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run";
static const WCHAR AUTOSTART_VALUE[] = L"Rika";

/// 1 when `Rika` has a non-empty string value in `HKCU\SOFTWARE\Microsoft\Windows\CurrentVersion\Run`.
int32_t rk_win32_autostart_get(void) {
    DWORD size = 0;
    LSTATUS s = RegGetValueW(HKEY_CURRENT_USER, AUTOSTART_KEY, AUTOSTART_VALUE, RRF_RT_REG_SZ, NULL, NULL, &size);
    return s == ERROR_SUCCESS && size > sizeof(WCHAR) ? 1 : 0;
}

/// Registers or removes the quoted executable path under `HKCU\SOFTWARE\Microsoft\Windows\CurrentVersion\Run` (`Rika`).
/// Returns `ERROR_SUCCESS` (0) on success or a Win32 error code on failure.
uint32_t rk_win32_autostart_set(int32_t on) {
    HKEY key = NULL;
    if (on) {
        WCHAR exe[4096];
        DWORD len = GetModuleFileNameW(NULL, exe, 4096);
        if (len == 0 || len >= 4096) return len == 0 ? GetLastError() : ERROR_INSUFFICIENT_BUFFER;
        WCHAR quoted[4096 + 3];
        quoted[0] = L'"';
        memcpy(quoted + 1, exe, len * sizeof(WCHAR));
        quoted[len + 1] = L'"';
        quoted[len + 2] = L'\0';
        LSTATUS s = RegCreateKeyExW(HKEY_CURRENT_USER, AUTOSTART_KEY, 0, NULL, 0, KEY_SET_VALUE, NULL, &key, NULL);
        if (s != ERROR_SUCCESS) return (uint32_t)s;
        DWORD bytes = (len + 3) * (DWORD)sizeof(WCHAR);
        s = RegSetValueExW(key, AUTOSTART_VALUE, 0, REG_SZ, (const BYTE *)quoted, bytes);
        RegCloseKey(key);
        return (uint32_t)s;
    }
    LSTATUS s = RegOpenKeyExW(HKEY_CURRENT_USER, AUTOSTART_KEY, 0, KEY_SET_VALUE, &key);
    if (s == ERROR_FILE_NOT_FOUND) return ERROR_SUCCESS;
    if (s != ERROR_SUCCESS) return (uint32_t)s;
    s = RegDeleteValueW(key, AUTOSTART_VALUE);
    RegCloseKey(key);
    return s == ERROR_FILE_NOT_FOUND ? ERROR_SUCCESS : (uint32_t)s;
}

// ------------------------------------------------------------------------------- the picture on the screen

/// A piece of the desktop at another size, as red, green and blue. `smooth`: every point counts, not one in many.
int32_t rk_win32_copy(int32_t x, int32_t y, int32_t w, int32_t h, int32_t to_w, int32_t to_h, int32_t smooth, uint8_t *out, size_t room) {
    if (to_w <= 0 || to_h <= 0 || room < (size_t)to_w * to_h * 3) return 0;
    HDC screen = GetDC(NULL);
    if (!screen) return 0;
    HDC memory = CreateCompatibleDC(screen);
    BITMAPINFO info = {.bmiHeader = {.biSize = sizeof info.bmiHeader, .biWidth = to_w, .biHeight = -to_h, .biPlanes = 1, .biBitCount = 32, .biCompression = BI_RGB}};
    void *bits = NULL; int32_t ok = 0;
    HBITMAP bitmap = CreateDIBSection(memory, &info, DIB_RGB_COLORS, &bits, NULL, 0);
    if (bitmap && bits) {
        HGDIOBJ before = SelectObject(memory, bitmap);
        SetStretchBltMode(memory, smooth ? HALFTONE : COLORONCOLOR);
        if (StretchBlt(memory, 0, 0, to_w, to_h, screen, x, y, w, h, SRCCOPY)) {
            GdiFlush();
            const uint8_t *p = bits;
            for (size_t i = 0, n = (size_t)to_w * to_h; i < n; i++) { out[i * 3] = p[i * 4 + 2]; out[i * 3 + 1] = p[i * 4 + 1]; out[i * 3 + 2] = p[i * 4]; }
            ok = 1;
        }
        SelectObject(memory, before);
    }
    if (bitmap) DeleteObject(bitmap);
    DeleteDC(memory);
    ReleaseDC(NULL, screen);
    return ok;
}

// ------------------------------------------------------------------------------- her own window

static volatile LONG ctrl_wheel;
/// What the wheel turned with Ctrl since the last call, 120 for each notch.
int32_t rk_win32_wheel(void) { return InterlockedExchange(&ctrl_wheel, 0); }

static DWORD tool_style(DWORD ex) { return (ex | WS_EX_TOOLWINDOW) & ~(DWORD)WS_EX_APPWINDOW; }
static LRESULT CALLBACK tool_proc(HWND h, UINT m, WPARAM w, LPARAM l, UINT_PTR id, DWORD_PTR data) {
    (void)data;
    if (m == WM_STYLECHANGING && (int)w == GWL_EXSTYLE) {
        // The extended styles are built again when the transparent-area hit test changes.
        STYLESTRUCT *s = (STYLESTRUCT *)l;
        s->styleNew = tool_style(s->styleNew);
    } else if (m == WM_MOUSEWHEEL && (w & MK_CONTROL)) {
        InterlockedExchangeAdd(&ctrl_wheel, (SHORT)HIWORD(w));
        return 0;
    } else if (m == WM_NCDESTROY) {
        RemoveWindowSubclass(h, tool_proc, id);
    }
    return DefSubclassProc(h, m, w, l);
}
void rk_win32_tool_window(uint64_t window) {
    HWND h = WINDOW(window);
    SetWindowSubclass(h, tool_proc, 0, 0);
    DWORD ex = (DWORD)GetWindowLongPtrW(h, GWL_EXSTYLE), next = tool_style(ex);
    if (next == ex) return;
    SetWindowLongPtrW(h, GWL_EXSTYLE, (LONG_PTR)next);
    SetWindowPos(h, NULL, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
}
/// `with_frame` waits for the compositor. If there is none, there is nothing to wait for.
void rk_win32_place(uint64_t h, int32_t x, int32_t y, int32_t w, int32_t ht, int32_t with_frame) {
    if (with_frame) DwmFlush();
    if (h) SetWindowPos(WINDOW(h), NULL, x, y, w, ht, SWP_NOZORDER | SWP_NOACTIVATE);
}
