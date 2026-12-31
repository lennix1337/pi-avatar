// What `touch.blood` asks of Windows: where a window of his is, moving it without giving it the focus, and what its page does.
// Nothing here moves his pointer. Keys are the last resort, and only reach the window that has them.
#include <windows.h>
#include <dwmapi.h>
#include <ole2.h>
#include <uiautomation.h>
#include <wrl/client.h>
#include <stdint.h>

using Microsoft::WRL::ComPtr;

namespace {

HWND window_of(uint64_t h) { return (HWND)(uintptr_t)h; }

void put(const RECT& r, int32_t* out) { out[0] = r.left; out[1] = r.top; out[2] = r.right; out[3] = r.bottom; }

/// The integrity level a token runs at; above any when it does not say.
DWORD level(HANDLE token) {
    alignas(TOKEN_MANDATORY_LABEL) BYTE raw[sizeof(TOKEN_MANDATORY_LABEL) + SECURITY_MAX_SID_SIZE];
    DWORD got = 0;
    if (!GetTokenInformation(token, TokenIntegrityLevel, raw, sizeof raw, &got)) return MAXDWORD;
    PSID sid = ((TOKEN_MANDATORY_LABEL*)raw)->Label.Sid;
    return *GetSidSubAuthority(sid, *GetSidSubAuthorityCount(sid) - 1);
}

/// A program that runs above her, as one run as administrator, ignores what she sends.
bool out_of_reach(HWND w) {
    DWORD pid = 0;
    GetWindowThreadProcessId(w, &pid);
    HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid), token = nullptr;
    if (!process) return true;
    bool above = !OpenProcessToken(process, TOKEN_QUERY, &token);
    if (!above) {
        above = level(token) > level(GetCurrentProcessToken());
        CloseHandle(token);
    }
    CloseHandle(process);
    return above;
}

/// Maximised, or out of it, on a window that is not in use: every show command that does that makes it the active one.
/// The placement takes it to `p`'s normal place without that, but raises it, so it goes back under what was over it;
/// maximised is then the style and the work area. Not posted: the place has to be in before the style says maximised.
void quietly(HWND w, WINDOWPLACEMENT p, const RECT& work, bool max) {
    const UINT stay = SWP_NOACTIVATE | SWP_NOOWNERZORDER;
    HWND above = GetWindow(w, GW_HWNDPREV);
    LONG style = GetWindowLongW(w, GWL_STYLE) & ~WS_MAXIMIZE;
    SetWindowLongW(w, GWL_STYLE, style);
    p.showCmd = SW_SHOWNA;
    SetWindowPlacement(w, &p);
    SetWindowPos(w, above ? above : HWND_TOP, 0, 0, 0, 0, stay | SWP_NOMOVE | SWP_NOSIZE | SWP_FRAMECHANGED);
    if (!max) return;
    // Maximised, its sizing border hangs over the edges of the work area.
    UINT dpi = GetDpiForWindow(w);
    int edge = GetSystemMetricsForDpi(SM_CXSIZEFRAME, dpi) + GetSystemMetricsForDpi(SM_CXPADDEDBORDER, dpi);
    RECT r = work;
    InflateRect(&r, edge, edge);
    SetWindowLongW(w, GWL_STYLE, style | WS_MAXIMIZE);
    SetWindowPos(w, nullptr, r.left, r.top, r.right - r.left, r.bottom - r.top, stay | SWP_NOZORDER | SWP_FRAMECHANGED);
}

/// The window inside it that is under the middle of its page.
HWND inside(HWND top, POINT* at) {
    RECT r;
    GetClientRect(top, &r);
    *at = {(r.left + r.right) / 2, (r.top + r.bottom) / 2};
    ClientToScreen(top, at);
    HWND here = top;
    for (int i = 0; i < 8; i++) {
        POINT p = *at;
        ScreenToClient(here, &p);
        HWND child = ChildWindowFromPointEx(here, p, CWP_SKIPINVISIBLE | CWP_SKIPDISABLED | CWP_SKIPTRANSPARENT);
        if (!child || child == here) break;
        here = child;
    }
    return here;
}

/// The largest part of the window that says it scrolls up and down.
ComPtr<IUIAutomationScrollPattern> scrolls(IUIAutomation* ui, HWND w) {
    ComPtr<IUIAutomationScrollPattern> found;
    ComPtr<IUIAutomationElement> root;
    ComPtr<IUIAutomationCondition> condition;
    ComPtr<IUIAutomationElementArray> all;
    VARIANT yes;
    VariantInit(&yes);
    yes.vt = VT_BOOL;
    yes.boolVal = VARIANT_TRUE;
    if (FAILED(ui->ElementFromHandle(w, &root)) || !root) return found;
    if (FAILED(ui->CreatePropertyCondition(UIA_ScrollVerticallyScrollablePropertyId, yes, &condition))) return found;
    if (FAILED(root->FindAll(TreeScope_Subtree, condition.Get(), &all)) || !all) return found;
    int n = 0;
    all->get_Length(&n);
    long long most = 0;
    for (int i = 0; i < n && i < 200; i++) {
        ComPtr<IUIAutomationElement> one;
        ComPtr<IUIAutomationScrollPattern> pattern;
        RECT r = {};
        if (FAILED(all->GetElement(i, &one)) || !one) continue;
        if (FAILED(one->get_CurrentBoundingRectangle(&r))) continue;
        long long area = (long long)(r.right - r.left) * (r.bottom - r.top);
        if (area <= most) continue;
        if (FAILED(one->GetCurrentPatternAs(UIA_ScrollPatternId, IID_PPV_ARGS(&pattern))) || !pattern) continue;
        most = area;
        found = pattern;
    }
    return found;
}

bool by_automation(HWND w, int how) {
    ComPtr<IUIAutomation2> ui;
    if (FAILED(CoCreateInstance(__uuidof(CUIAutomation8), nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&ui)))) return false;
    ui->put_AutoSetFocus(FALSE);
    ui->put_ConnectionTimeout(700);
    ui->put_TransactionTimeout(700);
    ComPtr<IUIAutomationScrollPattern> page;
    // A browser makes these names only after the first time it is asked.
    for (int tries = 0; tries < 3 && !page; tries++) {
        if (tries) Sleep(120);
        page = scrolls(ui.Get(), w);
    }
    if (!page) return false;
    if (how < 2) return SUCCEEDED(page->Scroll(ScrollAmount_NoAmount, how == 0 ? ScrollAmount_LargeIncrement : ScrollAmount_LargeDecrement));
    return SUCCEEDED(page->SetScrollPercent(UIA_ScrollPatternNoScroll, how == 2 ? 0.0 : 100.0));
}

struct Monitors { HMONITOR own; RECT work[8]; int n, at; };

BOOL CALLBACK each(HMONITOR m, HDC, LPRECT, LPARAM l) {
    auto all = (Monitors*)l;
    MONITORINFO info = {sizeof info};
    if (all->n < 8 && GetMonitorInfoW(m, &info)) {
        if (m == all->own) all->at = all->n;
        all->work[all->n++] = info.rcWork;
    }
    return TRUE;
}

}

/// `out`: what is seen of it (left, top, right, bottom), what Windows moves, then flags: 1 maximised, 2 minimised, 4 it can
/// be sized, 8 it can be maximised, 16 it has a title bar, 32 hung, 64 he is moving or sizing it, 128 out of her reach.
extern "C" int32_t rk_hand_look(uint64_t h, int32_t* out) {
    HWND w = window_of(h);
    RECT all = {}, seen = {};
    if (!IsWindow(w) || !GetWindowRect(w, &all)) return 0;
    if (DwmGetWindowAttribute(w, DWMWA_EXTENDED_FRAME_BOUNDS, &seen, sizeof seen) != S_OK) seen = all;
    LONG style = GetWindowLongW(w, GWL_STYLE);
    GUITHREADINFO g = {sizeof g};
    bool held = GetGUIThreadInfo(GetWindowThreadProcessId(w, nullptr), &g) && (g.flags & GUI_INMOVESIZE) && g.hwndMoveSize == w;
    put(seen, out);
    put(all, out + 4);
    out[8] = (IsZoomed(w) ? 1 : 0) | (IsIconic(w) ? 2 : 0) | (style & WS_THICKFRAME ? 4 : 0) | (style & WS_MAXIMIZEBOX ? 8 : 0)
        | ((style & WS_CAPTION) == WS_CAPTION ? 16 : 0) | (IsHungAppWindow(w) ? 32 : 0) | (held ? 64 : 0) | (out_of_reach(w) ? 128 : 0);
    return 1;
}

/// Posted to its own thread: a slow program does not hold her.
extern "C" void rk_hand_place(uint64_t h, int32_t x, int32_t y, int32_t w, int32_t ht) {
    SetWindowPos(window_of(h), nullptr, x, y, w, ht, SWP_NOZORDER | SWP_NOOWNERZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS);
}

extern "C" void rk_hand_show(uint64_t h, int32_t how) { ShowWindowAsync(window_of(h), how); }

/// Sets where it goes when it is not maximised, and how it is shown: out of maximised, or maximised keeping the size it
/// had. In the window he is in Windows does it; any other is changed where it is, and what he types in stays on top.
/// `WINDOWPLACEMENT` counts from the work area.
extern "C" void rk_hand_set(uint64_t h, int32_t x, int32_t y, int32_t w, int32_t ht, int32_t how) {
    WINDOWPLACEMENT p = {sizeof p};
    MONITORINFO m = {sizeof m};
    RECT to = {x, y, x + w, y + ht};
    if (!GetWindowPlacement(window_of(h), &p) || !GetMonitorInfoW(MonitorFromRect(&to, MONITOR_DEFAULTTONEAREST), &m)) return;
    OffsetRect(&to, m.rcMonitor.left - m.rcWork.left, m.rcMonitor.top - m.rcWork.top);
    p.rcNormalPosition = to;
    if (GetForegroundWindow() != window_of(h)) return quietly(window_of(h), p, m.rcWork, how == SW_MAXIMIZE);
    p.showCmd = how;
    p.flags |= WPF_ASYNCWINDOWPLACEMENT;
    SetWindowPlacement(window_of(h), &p);
}

/// Where it goes when it is not maximised.
extern "C" int32_t rk_hand_normal(uint64_t h, int32_t* out) {
    WINDOWPLACEMENT p = {sizeof p};
    MONITORINFO m = {sizeof m};
    if (!GetWindowPlacement(window_of(h), &p) || !GetMonitorInfoW(MonitorFromWindow(window_of(h), MONITOR_DEFAULTTONEAREST), &m)) return 0;
    OffsetRect(&p.rcNormalPosition, m.rcWork.left - m.rcMonitor.left, m.rcWork.top - m.rcMonitor.top);
    put(p.rcNormalPosition, out);
    return 1;
}

/// How many monitors there are, and in `out` the work area of the one after its own.
extern "C" int32_t rk_hand_other(uint64_t h, int32_t* out) {
    Monitors all = {MonitorFromWindow(window_of(h), MONITOR_DEFAULTTONEAREST)};
    EnumDisplayMonitors(nullptr, nullptr, each, (LPARAM)&all);
    if (all.n > 1) put(all.work[(all.at + 1) % all.n], out);
    return all.n;
}

/// A key to the window that has them, `times` over, with Ctrl or alone. When one of hers has the keys, they go back to it
/// first. Nothing while he holds a modifier: it would be another command.
extern "C" int32_t rk_hand_keys(uint64_t h, int32_t ctrl, uint32_t key, int32_t times) {
    HWND w = window_of(h), front = GetForegroundWindow();
    if (front != w) {
        DWORD pid = 0;
        GetWindowThreadProcessId(front, &pid);
        if (pid != GetCurrentProcessId() || !SetForegroundWindow(w)) return 0;
    }
    static const int modifiers[] = {VK_CONTROL, VK_MENU, VK_SHIFT, VK_LWIN, VK_RWIN};
    for (int held : modifiers) if (GetAsyncKeyState(held) < 0) return 0;
    INPUT in[12] = {};
    int n = 0;
    auto press = [&](WORD vk, bool up) {
        in[n].type = INPUT_KEYBOARD;
        in[n].ki.wVk = vk;
        in[n].ki.dwFlags = up ? KEYEVENTF_KEYUP : 0;
        n++;
    };
    if (ctrl) press(VK_CONTROL, false);
    for (int i = 0; i < times && i < 4; i++) { press((WORD)key, false); press((WORD)key, true); }
    if (ctrl) press(VK_CONTROL, true);
    return SendInput(n, in, sizeof *in) == (UINT)n;
}

/// 0 a page down, 1 a page up, 2 to the top, 3 to the end. Where no part of it says it scrolls, the wheel and the scroll
/// bar are posted to what is under its middle. May take a while: never on the thread that draws her.
extern "C" int32_t rk_hand_scroll(uint64_t h, int32_t how) {
    HWND w = window_of(h);
    HRESULT began = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    bool done = by_automation(w, how);
    if (SUCCEEDED(began)) CoUninitialize();
    if (done) return 1;
    POINT at;
    HWND under = inside(w, &at);
    short turn = how == 0 ? -480 : how == 1 ? 480 : how == 2 ? 32640 : -32640;
    if (how >= 2) PostMessageW(under, WM_VSCROLL, how == 2 ? SB_TOP : SB_BOTTOM, 0);
    return PostMessageW(under, WM_MOUSEWHEEL, MAKEWPARAM(0, turn), MAKELPARAM(at.x, at.y)) != 0;
}

/// The wheel with Ctrl, a notch at a time, for the programs where keys may mean something else.
extern "C" void rk_hand_wheel(uint64_t h, int32_t notches) {
    POINT at;
    HWND under = inside(window_of(h), &at);
    for (int i = 0; i < abs(notches) && i < 8; i++)
        PostMessageW(under, WM_MOUSEWHEEL, MAKEWPARAM(MK_CONTROL, notches > 0 ? WHEEL_DELTA : -WHEEL_DELTA), MAKELPARAM(at.x, at.y));
}

extern "C" void rk_hand_back(uint64_t h) {
    SendNotifyMessageW(window_of(h), WM_APPCOMMAND, (WPARAM)h, MAKELPARAM(0, APPCOMMAND_BROWSER_BACKWARD));
}
