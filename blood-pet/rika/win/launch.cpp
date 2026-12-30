// Opens things and reads the Start menu for `launch.blood`. The shell wants a thread of its own, with a queue of its own.
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <objbase.h>
#include <shellapi.h>
#include <shlobj.h>
#include <shobjidl.h>
#include <wrl/client.h>
#include <cstdint>
#include <cstring>
#include <mutex>
#include <string>
#include <thread>

using Microsoft::WRL::ComPtr;

namespace {

template <class F> void apart(F work) {
    std::thread([&] {
        HRESULT h = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
        work();
        if (SUCCEEDED(h)) CoUninitialize();
    }).join();
}
bool named(IShellItem *item, SIGDN kind, std::string &s) {
    wchar_t *w = nullptr;
    if (FAILED(item->GetDisplayName(kind, &w))) return false;
    int n = WideCharToMultiByte(CP_UTF8, 0, w, -1, nullptr, 0, nullptr, nullptr);
    s.assign(n > 0 ? n : 1, 0);
    WideCharToMultiByte(CP_UTF8, 0, w, -1, &s[0], n, nullptr, nullptr);
    CoTaskMemFree(w);
    s.resize(s.size() - 1);
    return true;
}

} // namespace

extern "C" {

/// Above 32 is how the shell says yes.
int32_t rk_launch_open(const uint8_t *target, size_t n) {
    std::wstring w(MultiByteToWideChar(CP_UTF8, 0, (const char *)target, (int)n, nullptr, 0), 0);
    if (w.empty()) return 0;
    MultiByteToWideChar(CP_UTF8, 0, (const char *)target, (int)n, &w[0], (int)w.size());
    bool ok = false;
    apart([&] { ok = (intptr_t)ShellExecuteW(nullptr, L"open", w.c_str(), nullptr, nullptr, SW_SHOWNORMAL) > 32; });
    return ok;
}

/// Everything the Start menu can open: the name he reads and the one Windows opens, each ending in a zero. The length of it
/// all, however much of it fits; -1 when there is no menu.
int64_t rk_launch_programs(uint8_t *out, size_t room) {
    std::string all; bool ok = false;
    apart([&] {
        ComPtr<IShellItem> folder; ComPtr<IEnumShellItems> items;
        if (FAILED(SHGetKnownFolderItem(FOLDERID_AppsFolder, KF_FLAG_DEFAULT, nullptr, IID_PPV_ARGS(&folder)))) return;
        if (FAILED(folder->BindToHandler(nullptr, BHID_EnumItems, IID_PPV_ARGS(&items)))) return;
        ok = true;
        for (;;) {
            ComPtr<IShellItem> one; ULONG got = 0;
            if (FAILED(items->Next(1, &one, &got)) || !got) break;
            std::string name, id;
            if (!named(one.Get(), SIGDN_NORMALDISPLAY, name) || !named(one.Get(), SIGDN_PARENTRELATIVEPARSING, id)) continue;
            all += name; all += '\0'; all += id; all += '\0';
        }
    });
    if (!ok) return -1;
    if (all.size() <= room) std::memcpy(out, all.data(), all.size());
    return (int64_t)all.size();
}

}
