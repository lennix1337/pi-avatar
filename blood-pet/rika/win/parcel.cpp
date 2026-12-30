// The shell: files that leave her arms and come into them by drag and drop, and what he asks to be opened or shown.
//
// A drag has a thread of its own, joined to the input of the one that has the window: `DoDragDrop` runs its own loop until the
// drop, and she goes on being drawn meanwhile. That loop turns with mouse messages, which go on to the window that was pressed:
// so the thread is told of the pointer and the button by a clock.
#include <windows.h>
#include <windowsx.h>
#include <ole2.h>
#include <shlobj.h>
#include <shlwapi.h>
#include <shellapi.h>
#include <shobjidl.h>
#include <wrl/client.h>
#include <atomic>
#include <deque>
#include <new>
#include <string>
#include <vector>
#include <cstring>
#include <algorithm>

using Microsoft::WRL::ComPtr;

namespace {

std::wstring wide(const char* s, size_t n) {
    std::wstring out;
    int len = n ? MultiByteToWideChar(CP_UTF8, 0, s, (int)n, nullptr, 0) : 0;
    out.resize(len);
    if (len > 0) MultiByteToWideChar(CP_UTF8, 0, s, (int)n, &out[0], len);
    return out;
}

std::string utf8(const wchar_t* w, size_t n) {
    std::string out;
    int len = n ? WideCharToMultiByte(CP_UTF8, 0, w, (int)n, nullptr, 0, nullptr, nullptr) : 0;
    out.resize(len);
    if (len > 0) WideCharToMultiByte(CP_UTF8, 0, w, (int)n, &out[0], len, nullptr, nullptr);
    return out;
}

/// Each with a zero after it.
std::vector<std::wstring> split(const unsigned char* all, size_t n) {
    std::vector<std::wstring> out;
    for (size_t from = 0, i = 0; i < n; i++) {
        if (all[i]) continue;
        out.push_back(wide((const char*)all + from, i - from));
        from = i + 1;
    }
    return out;
}

/// 0 when it is not there, 1 for a file, 2 for a folder: of what a link leads to.
int what(const std::wstring& path) {
    HANDLE h = CreateFileW(path.c_str(), FILE_READ_ATTRIBUTES, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS, nullptr);
    if (h == INVALID_HANDLE_VALUE) {
        DWORD e = GetLastError();
        if (e != ERROR_SHARING_VIOLATION && e != ERROR_ACCESS_DENIED) return 0;
        WIN32_FIND_DATAW found;
        HANDLE f = FindFirstFileW(path.c_str(), &found);
        if (f == INVALID_HANDLE_VALUE) return 0;
        FindClose(f);
        return found.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY ? 2 : 1;
    }
    BY_HANDLE_FILE_INFORMATION info;
    BOOL ok = GetFileInformationByHandle(h, &info);
    CloseHandle(h);
    return ok && (info.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) ? 2 : 1;
}

// ------------------------------------------------------------------------------ open and show

struct Errand {
    std::atomic<int> holders{2};
    HANDLE done = nullptr;
    std::vector<std::wstring> paths;
    int most = 0;
    bool show = false;
    int result = 0;
};

void let_go(Errand* e) {
    if (e->holders.fetch_sub(1) == 1) {
        if (e->done) CloseHandle(e->done);
        delete e;
    }
}

bool open(const std::wstring& file) {
    // Above 32 is how this function says yes.
    return (INT_PTR)ShellExecuteW(nullptr, L"open", file.c_str(), nullptr, nullptr, SW_SHOWNORMAL) > 32;
}

/// Its folder, with it selected.
bool show(const std::wstring& file) {
    PIDLIST_ABSOLUTE item = ILCreateFromPathW(file.c_str());
    if (!item) return false;
    bool ok = SUCCEEDED(SHOpenFolderAndSelectItems(item, 0, nullptr, 0));
    ILFree(item);
    return ok;
}

DWORD WINAPI errand(void* it) {
    auto e = (Errand*)it;
    // Never given back, as the thread ends here: what was opened may still be talking to it.
    (void)CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    e->result = !e->paths.empty();
    for (auto& p : e->paths) if (!what(p)) e->result = 2;
    for (int i = 0; e->result == 1 && i < e->most && i < (int)e->paths.size(); i++) e->result = e->show ? show(e->paths[i]) : open(e->paths[i]);
    SetEvent(e->done);
    let_go(e);
    return 0;
}

// ------------------------------------------------------------------------------ out of the window

std::atomic<bool> dragging{false};
/// How the last drag ended, until it is asked for.
std::atomic<int> dragged{-1};

/// The main button is down, whichever he uses for it: as it is now, not as some queue knows it.
bool pressed() { return GetAsyncKeyState(GetSystemMetrics(SM_SWAPBUTTON) ? VK_RBUTTON : VK_LBUTTON) < 0; }

void CALLBACK turn(void* thread, BOOLEAN) {
    POINT p = {};
    GetCursorPos(&p);
    bool down = pressed();
    PostThreadMessageW((DWORD)(uintptr_t)thread, down ? WM_MOUSEMOVE : WM_LBUTTONUP, down ? MK_LBUTTON : 0, MAKELPARAM(p.x, p.y));
}

/// Ends the drag when the left button comes up, cancels it on Escape; the system's cursors.
struct Source final : IDropSource {
    LONG n = 1;
    STDMETHODIMP QueryInterface(REFIID id, void** out) override {
        if (id == IID_IUnknown || id == IID_IDropSource) { *out = this; AddRef(); return S_OK; }
        *out = nullptr;
        return E_NOINTERFACE;
    }
    STDMETHODIMP_(ULONG) AddRef() override { return InterlockedIncrement(&n); }
    STDMETHODIMP_(ULONG) Release() override { ULONG left = InterlockedDecrement(&n); if (!left) delete this; return left; }
    STDMETHODIMP QueryContinueDrag(BOOL escape, DWORD) override { return escape || GetAsyncKeyState(VK_ESCAPE) < 0 ? DRAGDROP_S_CANCEL : pressed() ? S_OK : DRAGDROP_S_DROP; }
    STDMETHODIMP GiveFeedback(DWORD) override { return DRAGDROP_S_USEDEFAULTCURSORS; }
};

HGLOBAL global(const void* bytes, size_t n) {
    HGLOBAL h = GlobalAlloc(GMEM_MOVEABLE, n ? n : 1);
    if (!h) return nullptr;
    void* p = GlobalLock(h);
    if (!p) { GlobalFree(h); return nullptr; }
    memcpy(p, bytes, n);
    GlobalUnlock(h);
    return h;
}

/// The data object owns the medium from then on.
void put(IDataObject* data, CLIPFORMAT format, HGLOBAL h) {
    if (!h) return;
    FORMATETC f = {format, nullptr, DVASPECT_CONTENT, -1, TYMED_HGLOBAL};
    STGMEDIUM m = {};
    m.tymed = TYMED_HGLOBAL;
    m.hGlobal = h;
    if (FAILED(data->SetData(&f, &m, TRUE))) GlobalFree(h);
}

/// The shell's data object for the files (their folder's items, when they share one), else an empty one with their names; the
/// shell's takes any format that is put in it, which the drag image needs.
ComPtr<IDataObject> data_object(const std::vector<std::wstring>& paths) {
    std::vector<PIDLIST_ABSOLUTE> full;
    for (auto& p : paths) full.push_back(ILCreateFromPathW(p.c_str()));
    ComPtr<IDataObject> data;
    if (!full.empty() && std::all_of(full.begin(), full.end(), [](auto f) { return f != nullptr; })) {
        PIDLIST_ABSOLUTE parent = ILClone(full[0]);
        bool ok = parent && ILRemoveLastID(parent) && std::all_of(full.begin(), full.end(), [&](auto f) { return ILIsParent(parent, f, TRUE); });
        std::vector<PCUITEMID_CHILD> children;
        for (auto f : full) children.push_back((PCUITEMID_CHILD)ILFindLastID(f));
        if (ok) SHCreateDataObject(parent, (UINT)children.size(), children.data(), nullptr, IID_PPV_ARGS(&data));
        if (parent) ILFree(parent);
    }
    for (auto f : full) if (f) ILFree(f);
    if (data) return data;
    if (FAILED(SHCreateDataObject(nullptr, 0, nullptr, nullptr, IID_PPV_ARGS(&data)))) return nullptr;
    DROPFILES head = {sizeof(DROPFILES), {0, 0}, FALSE, TRUE};
    std::string bytes((char*)&head, sizeof head);
    for (auto& p : paths) bytes.append((const char*)p.c_str(), (p.size() + 1) * 2);
    bytes.append(2, '\0');
    put(data.Get(), CF_HDROP, global(bytes.data(), bytes.size()));
    return data;
}

struct Drag {
    HWND window = nullptr;
    DWORD owner = 0;
    std::vector<std::wstring> paths;
    std::vector<unsigned char> picture;
    int w = 0, h = 0;
};

/// The picture as the drag image manager takes it: from the top, each colour times how solid it is. The pointer is in its middle.
bool drag_image(const Drag& d, SHDRAGIMAGE& out) {
    BITMAPINFO info = {};
    info.bmiHeader = {sizeof(BITMAPINFOHEADER), d.w, -d.h, 1, 32, BI_RGB, 0, 0, 0, 0, 0};
    unsigned char* bits = nullptr;
    HBITMAP bitmap = CreateDIBSection(nullptr, &info, DIB_RGB_COLORS, (void**)&bits, nullptr, 0);
    if (!bitmap || !bits) return false;
    for (size_t i = 0; i < (size_t)d.w * d.h * 4; i += 4) {
        const unsigned char* p = &d.picture[i];
        auto pre = [a = (unsigned)p[3]](unsigned c) { return (unsigned char)((c * a + 127) / 255); };
        bits[i] = pre(p[2]);
        bits[i + 1] = pre(p[1]);
        bits[i + 2] = pre(p[0]);
        bits[i + 3] = p[3];
    }
    out = {{d.w, d.h}, {(d.w + 1) / 2, (d.h + 1) / 2}, bitmap, 0xFFFFFFFF};
    return true;
}

int session(const Drag& d) {
    ComPtr<IDataObject> data = data_object(d.paths);
    if (!data) return 0;
    // For who takes no files: where the first one is.
    if (!d.paths.empty()) put(data.Get(), CF_UNICODETEXT, global(d.paths[0].c_str(), (d.paths[0].size() + 1) * 2));
    ComPtr<IDragSourceHelper> helper;
    if (SUCCEEDED(CoCreateInstance(CLSID_DragDropHelper, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&helper)))) {
        SHDRAGIMAGE image;
        if (drag_image(d, image)) {
            if (FAILED(helper->InitializeFromBitmap(&image, data.Get()))) DeleteObject(image.hbmpDragImage);
        } else {
            // The shell's own picture of the files, under the pointer.
            helper->InitializeFromWindow(nullptr, nullptr, data.Get());
        }
    }
    ComPtr<IDropSource> source;
    source.Attach(new Source);
    DWORD effect = DROPEFFECT_NONE;
    if (DoDragDrop(data.Get(), source.Get(), DROPEFFECT_COPY, &effect) != DRAGDROP_S_DROP) return 0;
    return effect & DROPEFFECT_COPY ? 1 : effect & DROPEFFECT_MOVE ? 2 : effect & DROPEFFECT_LINK ? 3 : 0;
}

DWORD WINAPI drag(void* it) {
    auto d = (Drag*)it;
    int how = 0;
    DWORD me = GetCurrentThreadId();
    // It has a queue from here on.
    MSG none;
    PeekMessageW(&none, nullptr, WM_USER, WM_USER, PM_NOREMOVE);
    BOOL joined = AttachThreadInput(me, d->owner, TRUE);
    if (SUCCEEDED(OleInitialize(nullptr))) {
        HANDLE clock = nullptr;
        CreateTimerQueueTimer(&clock, nullptr, turn, (void*)(uintptr_t)me, 10, 10, WT_EXECUTEDEFAULT);
        how = session(*d);
        if (clock) DeleteTimerQueueTimer(nullptr, clock, INVALID_HANDLE_VALUE);
        OleUninitialize();
    }
    if (joined) AttachThreadInput(me, d->owner, FALSE);
    HWND window = d->window;
    delete d;
    dragged = how;
    dragging = false;
    // For the loop to turn, if it waits.
    PostMessageW(window, WM_NULL, 0, 0);
    return 0;
}

// ------------------------------------------------------------------------------ into the window

struct Step { int kind; std::string files; };
/// Of the thread that has the window: OLE calls it there.
std::deque<Step> steps;

/// The files a drag carries; none for any other drag, and for what she herself gives.
std::string files_of(IDataObject* data) {
    std::string out;
    if (!data || dragging) return out;
    FORMATETC f = {CF_HDROP, nullptr, DVASPECT_CONTENT, -1, TYMED_HGLOBAL};
    STGMEDIUM m = {};
    if (FAILED(data->GetData(&f, &m))) return out;
    auto drop = (HDROP)m.hGlobal;
    UINT count = DragQueryFileW(drop, 0xFFFFFFFF, nullptr, 0);
    for (UINT i = 0; i < count; i++) {
        UINT len = DragQueryFileW(drop, i, nullptr, 0);
        std::wstring path(len + 1, L'\0');
        if (DragQueryFileW(drop, i, &path[0], len + 1) != len) continue;
        out += utf8(path.c_str(), len);
        out.push_back('\0');
    }
    ReleaseStgMedium(&m);
    return out;
}

struct Target final : IDropTarget {
    LONG n = 1;
    HWND window;
    bool files = false;
    explicit Target(HWND w) : window(w) {}
    void push(int kind, std::string what = {}) {
        steps.push_back({kind, std::move(what)});
        PostMessageW(window, WM_NULL, 0, 0);
    }
    STDMETHODIMP QueryInterface(REFIID id, void** out) override {
        if (id == IID_IUnknown || id == IID_IDropTarget) { *out = this; AddRef(); return S_OK; }
        *out = nullptr;
        return E_NOINTERFACE;
    }
    STDMETHODIMP_(ULONG) AddRef() override { return InterlockedIncrement(&n); }
    STDMETHODIMP_(ULONG) Release() override { ULONG left = InterlockedDecrement(&n); if (!left) delete this; return left; }
    STDMETHODIMP DragEnter(IDataObject* data, DWORD, POINTL, DWORD* effect) override {
        files = !files_of(data).empty();
        *effect = files ? DROPEFFECT_COPY : DROPEFFECT_NONE;
        if (files) push(1);
        return S_OK;
    }
    STDMETHODIMP DragOver(DWORD, POINTL, DWORD* effect) override {
        *effect = files ? DROPEFFECT_COPY : DROPEFFECT_NONE;
        return S_OK;
    }
    STDMETHODIMP DragLeave() override {
        if (files) push(2);
        files = false;
        return S_OK;
    }
    STDMETHODIMP Drop(IDataObject* data, DWORD, POINTL, DWORD* effect) override {
        std::string all = files_of(data);
        *effect = all.empty() ? DROPEFFECT_NONE : DROPEFFECT_COPY;
        if (files) push(2);
        files = false;
        if (!all.empty()) push(3, std::move(all));
        return S_OK;
    }
};

}

extern "C" {

int rk_parcel_what(const unsigned char* path, size_t n) { return what(wide((const char*)path, n)); }

int rk_parcel_dangerous(const unsigned char* ending, size_t n) { return AssocIsDangerous(wide((const char*)ending, n).c_str()) != FALSE; }

unsigned long long rk_parcel_start(const unsigned char* paths, size_t n, int most, int show_it) {
    auto e = new (std::nothrow) Errand;
    if (!e) return 0;
    e->paths = split(paths, n);
    e->most = most;
    e->show = show_it != 0;
    e->done = CreateEventW(nullptr, TRUE, FALSE, nullptr);
    HANDLE thread = e->done ? CreateThread(nullptr, 0, errand, e, 0, nullptr) : nullptr;
    if (!thread) {
        e->holders = 1;
        let_go(e);
        return 0;
    }
    SetThreadDescription(thread, L"file");
    CloseHandle(thread);
    return (unsigned long long)(uintptr_t)e;
}

int rk_parcel_wait(unsigned long long h, unsigned ms) {
    auto e = (Errand*)(uintptr_t)h;
    return WaitForSingleObject(e->done, ms) == WAIT_OBJECT_0 ? e->result : -1;
}

void rk_parcel_leave(unsigned long long h) { let_go((Errand*)(uintptr_t)h); }

int rk_parcel_drag(unsigned long long window, const unsigned char* paths, size_t n, const unsigned char* picture, size_t bytes, unsigned w, unsigned h) {
    if (dragging.exchange(true)) return 0;
    auto d = new (std::nothrow) Drag;
    if (d) {
        d->window = (HWND)(uintptr_t)window;
        d->owner = GetWindowThreadProcessId(d->window, nullptr);
        // As the shell reads them.
        d->paths = split(paths, n);
        for (auto& p : d->paths) std::replace(p.begin(), p.end(), L'/', L'\\');
        if (bytes == (size_t)w * h * 4) {
            d->picture.assign(picture, picture + bytes);
            d->w = (int)w;
            d->h = (int)h;
        }
        HANDLE thread = CreateThread(nullptr, 0, drag, d, 0, nullptr);
        if (thread) {
            SetThreadDescription(thread, L"drag");
            CloseHandle(thread);
            return 1;
        }
        delete d;
    }
    dragging = false;
    return 0;
}

int rk_parcel_dragged() { return dragged.load() < 0 ? -1 : dragged.exchange(-1); }

int rk_parcel_accept(unsigned long long window) {
    if (FAILED(OleInitialize(nullptr))) return 0;
    auto target = new (std::nothrow) Target((HWND)(uintptr_t)window);
    if (!target) return 0;
    bool ok = SUCCEEDED(RegisterDragDrop((HWND)(uintptr_t)window, target));
    target->Release();
    return ok;
}

void rk_parcel_refuse(unsigned long long window) { RevokeDragDrop((HWND)(uintptr_t)window); }

int rk_parcel_next(unsigned* size) {
    if (steps.empty()) return 0;
    int kind = steps.front().kind;
    *size = (unsigned)steps.front().files.size();
    if (kind != 3) steps.pop_front();
    return kind;
}

void rk_parcel_files(unsigned char* out, size_t room) {
    if (steps.empty()) return;
    const std::string& all = steps.front().files;
    memcpy(out, all.data(), all.size() < room ? all.size() : room);
    steps.pop_front();
}

}
