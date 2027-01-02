// The icon, the window to choose a file and the links of `tray.blood`. `Shell_NotifyIcon` on a window that is never shown,
// with a thread of its own, so it answers while hers is closed or busy; what he does waits here until Blood asks.
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef COBJMACROS
#define COBJMACROS
#endif
#include <windows.h>
#include <objbase.h>
#include <shellapi.h>
#include <shobjidl.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "rk_utf.h"

enum { CALLBACK_ = WM_APP + 1, UPDATE = WM_APP + 2, POPUP = WM_APP + 3, ICON = 1, MOST = 64, ID = 64, EVENTS = 64 };
typedef struct { WCHAR *label; char id[ID]; uint32_t id_len; int enabled, chosen, checked, separator; } Item;

static SRWLOCK lock = SRWLOCK_INIT;
// Under the lock.
static Item menu[MOST], draft[MOST];
static uint32_t items, drafted;
static WCHAR tip[128];
static struct { char id[ID]; uint32_t len; } events[EVENTS];
static uint32_t first, waiting;
// Of the thread of the icon, but for what it hands over when it begins.
static HWND window;
static HANDLE worker, ready;
static HICON icon;
static UINT taskbar_created;
static DWORD failed_with;

/// `id` of nothing: a click on the icon itself.
static void tell(const char *id, uint32_t n) {
    AcquireSRWLockExclusive(&lock);
    if (waiting < EVENTS) {
        uint32_t at = (first + waiting++) % EVENTS;
        memcpy(events[at].id, id, n); events[at].len = n;
    }
    ReleaseSRWLockExclusive(&lock);
}

static BOOL notify(HWND h, DWORD message) {
    NOTIFYICONDATAW d = {.cbSize = sizeof d, .hWnd = h, .uID = ICON, .uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP, .uCallbackMessage = CALLBACK_, .hIcon = icon};
    AcquireSRWLockShared(&lock);
    memcpy(d.szTip, tip, sizeof tip);
    ReleaseSRWLockShared(&lock);
    return Shell_NotifyIconW(message, &d);
}

/// Shows the menu at the cursor and tells what he picked, by the menu that was shown.
static void pick(HWND h) {
    static int picking;
    if (picking) return;
    HMENU popup = CreatePopupMenu();
    if (!popup) return;
    picking = 1;
    static char ids[MOST][ID]; static uint32_t lens[MOST];
    AcquireSRWLockShared(&lock);
    for (uint32_t i = 0; i < items; i++) {
        if (menu[i].separator) AppendMenuW(popup, MF_SEPARATOR, 0, NULL);
        else AppendMenuW(popup, MF_STRING | (menu[i].enabled ? 0 : MF_GRAYED) | (menu[i].checked ? MF_CHECKED : 0), i + 1, menu[i].label);
        // One out of several: a round mark, as Windows shows a choice.
        if (menu[i].chosen) CheckMenuRadioItem(popup, i + 1, i + 1, i + 1, MF_BYCOMMAND);
        memcpy(ids[i], menu[i].id, ID); lens[i] = menu[i].id_len;
    }
    ReleaseSRWLockShared(&lock);
    POINT at = {0};
    GetCursorPos(&at);
    // Without the foreground, the menu doesn't close when he clicks elsewhere.
    SetForegroundWindow(h);
    int picked = (int)TrackPopupMenu(popup, TPM_RETURNCMD | TPM_NONOTIFY | TPM_RIGHTBUTTON | TPM_LEFTALIGN, at.x, at.y, 0, h, NULL);
    PostMessageW(h, WM_NULL, 0, 0);
    DestroyMenu(popup);
    picking = 0;
    if (picked > 0) tell(ids[picked - 1], lens[picked - 1]);
}

static LRESULT CALLBACK proc(HWND h, UINT m, WPARAM w, LPARAM l) {
    switch (m) {
        case CALLBACK_:
            if ((UINT)l == WM_LBUTTONUP) tell("", 0);
            else if ((UINT)l == WM_RBUTTONUP) pick(h);
            return 0;
        case UPDATE: notify(h, NIM_MODIFY); return 0;
        case POPUP: pick(h); return 0;
        case WM_DESTROY: {
            NOTIFYICONDATAW d = {.cbSize = sizeof d, .hWnd = h, .uID = ICON};
            Shell_NotifyIconW(NIM_DELETE, &d);
            PostQuitMessage(0);
            return 0;
        }
    }
    // Explorer started again.
    if (taskbar_created && m == taskbar_created) { notify(h, NIM_ADD); return 0; }
    return DefWindowProcW(h, m, w, l);
}

static DWORD WINAPI serve(void *unused) {
    (void)unused;
    SetThreadDescription(GetCurrentThread(), L"tray");
    taskbar_created = RegisterWindowMessageW(L"TaskbarCreated");
    WNDCLASSW c = {.lpfnWndProc = proc, .hInstance = GetModuleHandleW(NULL), .lpszClassName = L"RikaTray"};
    failed_with = 0;
    HWND h = NULL;
    if (!RegisterClassW(&c) && GetLastError() != ERROR_CLASS_ALREADY_EXISTS) failed_with = GetLastError();
    // A window of messages alone does not hear that Explorer is back: this one is only never shown.
    else if (!(h = CreateWindowExW(WS_EX_TOOLWINDOW, c.lpszClassName, L"", WS_POPUP, 0, 0, 0, 0, NULL, NULL, c.hInstance, NULL))) failed_with = GetLastError();
    else if (!notify(h, NIM_ADD)) { failed_with = GetLastError(); if (!failed_with) failed_with = ERROR_GEN_FAILURE; DestroyWindow(h); h = NULL; }
    window = h;
    SetEvent(ready);
    if (h) for (MSG m; GetMessageW(&m, NULL, 0, 0) > 0;) { TranslateMessage(&m); DispatchMessageW(&m); }
    return 0;
}

/// A 32-bit icon from straight RGBA rows; the mask is the inverted alpha, which Windows ignores beside alpha.
static HICON made(uint32_t w, uint32_t h, const uint8_t *rgba) {
    size_t n = (size_t)w * h;
    uint8_t *bgra = malloc(n * 4), *mask = malloc(n);
    HICON out = NULL;
    if (bgra && mask) {
        for (size_t i = 0; i < n; i++) {
            bgra[i * 4] = rgba[i * 4 + 2]; bgra[i * 4 + 1] = rgba[i * 4 + 1]; bgra[i * 4 + 2] = rgba[i * 4]; bgra[i * 4 + 3] = rgba[i * 4 + 3];
            mask[i] = (uint8_t)(rgba[i * 4 + 3] - 255);
        }
        out = CreateIcon(NULL, (int)w, (int)h, 1, 32, mask, bgra);
    }
    free(bgra); free(mask);
    return out;
}

/// 0 when the icon is there; otherwise the error of Windows.
uint32_t rk_tray_open(uint32_t w, uint32_t h, const uint8_t *rgba, size_t n) {
    if (worker || n != (size_t)w * h * 4) return ERROR_INVALID_PARAMETER;
    icon = made(w, h, rgba);
    ready = CreateEventW(NULL, TRUE, FALSE, NULL);
    worker = CreateThread(NULL, 0, serve, NULL, 0, NULL);
    if (!worker) { uint32_t e = GetLastError(); CloseHandle(ready); if (icon) DestroyIcon(icon); icon = NULL; return e; }
    WaitForSingleObject(ready, INFINITE);
    CloseHandle(ready);
    if (!window) { WaitForSingleObject(worker, INFINITE); CloseHandle(worker); worker = NULL; if (icon) DestroyIcon(icon); icon = NULL; }
    return failed_with;
}
void rk_tray_close(void) {
    if (!worker) return;
    PostMessageW(window, WM_CLOSE, 0, 0);
    WaitForSingleObject(worker, INFINITE);
    CloseHandle(worker);
    if (icon) DestroyIcon(icon);
    worker = NULL; window = NULL; icon = NULL;
}
/// What does not fit is left out, and no character is cut in two.
void rk_tray_tip(const uint8_t *s, size_t n) {
    WCHAR *w = rk_utf8_to_wide_alloc(s, n);
    AcquireSRWLockExclusive(&lock);
    memset(tip, 0, sizeof tip);
    size_t len = w ? wcslen(w) : 0;
    if (len > 127) len = IS_HIGH_SURROGATE(w[126]) ? 126 : 127;
    if (len) memcpy(tip, w, len * sizeof *w);
    ReleaseSRWLockExclusive(&lock);
    free(w);
    if (window) PostMessageW(window, UPDATE, 0, 0);
}
/// One more item of the menu to come; no label is a line between two. `state`: 0 grey, 1 to pick, 2 radio-checked, 3 checked.
void rk_tray_item(const uint8_t *id, size_t id_len, const uint8_t *label, size_t n, int32_t state) {
    if (drafted == MOST || id_len > ID) return;
    Item *i = &draft[drafted++];
    int line = !id_len && !n;
    *i = (Item){.label = line ? NULL : rk_utf8_to_wide_alloc(label, n), .id_len = (uint32_t)id_len, .enabled = state != 0, .chosen = state == 2, .checked = state == 3, .separator = line};
    memcpy(i->id, id, id_len);
}
/// From now on the menu is what `rk_tray_item` was told.
void rk_tray_menu(void) {
    AcquireSRWLockExclusive(&lock);
    for (uint32_t i = 0; i < items; i++) free(menu[i].label);
    memcpy(menu, draft, sizeof menu); items = drafted; drafted = 0;
    ReleaseSRWLockExclusive(&lock);
}
/// Shows the menu at the cursor on the icon's thread.
void rk_tray_popup(void) {
    if (window) PostMessageW(window, POPUP, 0, 0);
}
/// The oldest thing he did: the length of the `id` he picked, 0 for the icon itself, -1 for nothing.
int32_t rk_tray_event(uint8_t *out, size_t room) {
    int32_t n = -1;
    AcquireSRWLockExclusive(&lock);
    if (waiting) {
        n = (int32_t)events[first].len;
        if ((size_t)n > room) n = (int32_t)room;
        memcpy(out, events[first].id, (size_t)n);
        first = (first + 1) % EVENTS; waiting--;
    }
    ReleaseSRWLockExclusive(&lock);
    return n;
}

// ------------------------------------------------------------------------------- the window to choose a file

typedef struct { HWND owner; WCHAR *title, *filter, *pattern; } Ask;
enum { CLOSED, OPEN, PICKED, GAVE_UP, FAILED_ };
static volatile LONG dialog = CLOSED;
static char *chosen;
static HRESULT why;

static HRESULT choose(const Ask *a, PWSTR *path) {
    IFileOpenDialog *d = NULL; IShellItem *one = NULL;
    HRESULT h = CoCreateInstance(&CLSID_FileOpenDialog, NULL, CLSCTX_INPROC_SERVER, &IID_IFileOpenDialog, (void **)&d);
    if (FAILED(h)) return h;
    COMDLG_FILTERSPEC f = {a->filter, a->pattern};
    FILEOPENDIALOGOPTIONS o = 0;
    if (SUCCEEDED(h = IFileOpenDialog_GetOptions(d, &o))) h = IFileOpenDialog_SetOptions(d, o | FOS_FORCEFILESYSTEM | FOS_FILEMUSTEXIST);
    if (SUCCEEDED(h)) h = IFileOpenDialog_SetFileTypes(d, 1, &f);
    if (SUCCEEDED(h)) h = IFileOpenDialog_SetTitle(d, a->title);
    if (SUCCEEDED(h)) h = IFileOpenDialog_Show(d, a->owner);
    if (SUCCEEDED(h)) h = IFileOpenDialog_GetResult(d, &one);
    if (SUCCEEDED(h)) { h = IShellItem_GetDisplayName(one, SIGDN_FILESYSPATH, path); IShellItem_Release(one); }
    IFileOpenDialog_Release(d);
    return h;
}
static DWORD WINAPI ask_file(void *p) {
    Ask *a = p; PWSTR path = NULL;
    HRESULT c = CoInitializeEx(NULL, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE), h = choose(a, &path);
    LONG end = FAILED_;
    if (SUCCEEDED(h)) {
        chosen = rk_utf16_z_to_utf8_alloc(path);
        if (chosen) end = PICKED; else h = E_OUTOFMEMORY;
        CoTaskMemFree(path);
    } else if (h == HRESULT_FROM_WIN32(ERROR_CANCELLED)) end = GAVE_UP;
    why = h;
    if (SUCCEEDED(c)) CoUninitialize();
    free(a->title); free(a->filter); free(a->pattern); free(a);
    InterlockedExchange(&dialog, end);
    return 0;
}
/// 1 when it is on its way, 0 when another is open or its answer was not taken, -1 when it cannot be.
int32_t rk_tray_ask_file(uint64_t owner, const uint8_t *title, size_t tn, const uint8_t *filter, size_t fn, const uint8_t *pattern, size_t pn) {
    if (InterlockedCompareExchange(&dialog, OPEN, CLOSED) != CLOSED) return 0;
    Ask *a = malloc(sizeof *a);
    if (a) {
        *a = (Ask){(HWND)(uintptr_t)owner, rk_utf8_to_wide_alloc(title, tn), rk_utf8_to_wide_alloc(filter, fn), rk_utf8_to_wide_alloc(pattern, pn)};
        HANDLE t = CreateThread(NULL, 0, ask_file, a, 0, NULL);
        if (t) { CloseHandle(t); return 1; }
        free(a->title); free(a->filter); free(a->pattern); free(a);
    }
    InterlockedExchange(&dialog, CLOSED);
    return -1;
}
/// Whether `rk_tray_file` has something to give.
int32_t rk_tray_answered(void) { return dialog > OPEN; }
/// Once for each window: the length of the path, 0 when he gave up, -1 when there is no answer yet, -2 with the error in `error`.
int32_t rk_tray_file(uint8_t *out, size_t room, uint32_t *error) {
    LONG now = InterlockedCompareExchange(&dialog, OPEN, OPEN);
    if (now == CLOSED || now == OPEN) return -1;
    int32_t n = 0;
    if (now == PICKED) {
        size_t len = strlen(chosen);
        if (len <= room) { memcpy(out, chosen, len); n = (int32_t)len; } else { n = -2; *error = ERROR_BUFFER_OVERFLOW; }
        free(chosen); chosen = NULL;
    } else if (now == FAILED_) { n = -2; *error = (uint32_t)why; }
    InterlockedExchange(&dialog, CLOSED);
    return n;
}

// ------------------------------------------------------------------------------- links

static DWORD WINAPI open_link(void *p) {
    WCHAR *url = p;
    HRESULT c = CoInitializeEx(NULL, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
    INT_PTR said = (INT_PTR)ShellExecuteW(NULL, L"open", url, NULL, NULL, SW_SHOWNORMAL);
    // Above 32 is how it says yes.
    if (said <= 32) fprintf(stderr, "open_url: couldn't open the link: ShellExecute returned %d\n", (int)said);
    if (SUCCEEDED(c)) CoUninitialize();
    free(url);
    return 0;
}
int32_t rk_tray_open_url(const uint8_t *url, size_t n) {
    WCHAR *w = rk_utf8_to_wide_alloc(url, n);
    HANDLE t = w ? CreateThread(NULL, 0, open_link, w, 0, NULL) : NULL;
    if (!t) { free(w); return 0; }
    CloseHandle(t);
    return 1;
}
