// The registered keys of `keys.blood`. A hotkey belongs to the thread that asks for it: all but `down` and `out_of_reach`
// are called by the same one.
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <stdint.h>

int32_t rk_keys_register(int32_t id, uint32_t mods, uint32_t key) { return RegisterHotKey(NULL, id, mods, key) != 0; }
void rk_keys_unregister(int32_t id) { UnregisterHotKey(NULL, id); }
int32_t rk_keys_down(uint32_t key) { return GetAsyncKeyState((int)key) < 0; }

/// Waits for this thread's messages, `ms` at the most, and takes them: how often the hotkey `id` came, and how often any other.
void rk_keys_wait(uint32_t ms, int32_t id, uint32_t *of_id, uint32_t *others) {
    MsgWaitForMultipleObjectsEx(0, NULL, ms, QS_ALLINPUT, 0);
    MSG m;
    while (PeekMessageW(&m, NULL, 0, 0, PM_REMOVE)) {
        if (m.message != WM_HOTKEY) continue;
        if (m.wParam == (WPARAM)id) ++*of_id; else ++*others;
    }
}

uint64_t rk_keys_front(uint32_t *pid) {
    HWND h = GetForegroundWindow();
    DWORD p = 0;
    GetWindowThreadProcessId(h, &p);
    *pid = p;
    return (uint64_t)(uintptr_t)h;
}
/// Its token is kept from her.
int32_t rk_keys_out_of_reach(uint32_t pid) {
    HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid), token = NULL;
    if (!process) return 1;
    int32_t read = OpenProcessToken(process, TOKEN_QUERY, &token) != 0;
    if (read) CloseHandle(token);
    CloseHandle(process);
    return !read;
}
