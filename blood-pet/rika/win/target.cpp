// The names a window gives its parts, by UI Automation. Each search has a thread of its own, with its own apartment: what a
// program that hangs holds up is only that.
#include <windows.h>
#include <ole2.h>
#include <uiautomation.h>
#include <wrl/client.h>
#include <atomic>
#include <new>
#include <string>
#include <vector>
#include <cstring>

using Microsoft::WRL::ComPtr;

namespace {

struct Part { RECT at; std::string name; };

struct Search {
    std::atomic<int> holders{2};
    HANDLE done = nullptr;
    HWND window = nullptr;
    std::wstring text;
    unsigned ms = 0;
    int most = 0;
    HRESULT result = S_OK;
    std::vector<Part> parts;
};

void let_go(Search* s) {
    if (s->holders.fetch_sub(1) == 1) {
        if (s->done) CloseHandle(s->done);
        delete s;
    }
}

std::string utf8(const wchar_t* w, int n) {
    std::string out;
    int len = n > 0 ? WideCharToMultiByte(CP_UTF8, 0, w, n, nullptr, 0, nullptr, nullptr) : 0;
    out.resize(len);
    if (len > 0) WideCharToMultiByte(CP_UTF8, 0, w, n, &out[0], len, nullptr, nullptr);
    return out;
}

#define TRY(call) do { HRESULT hr_ = (call); if (FAILED(hr_)) return hr_; } while (0)

HRESULT look(Search* s) {
    ComPtr<IUIAutomation2> ui;
    TRY(CoCreateInstance(__uuidof(CUIAutomation8), nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&ui)));
    TRY(ui->put_AutoSetFocus(FALSE));
    TRY(ui->put_ConnectionTimeout(s->ms));
    TRY(ui->put_TransactionTimeout(s->ms));
    VARIANT words, no;
    VariantInit(&words);
    words.vt = VT_BSTR;
    words.bstrVal = SysAllocStringLen(s->text.data(), (UINT)s->text.size());
    if (!words.bstrVal) return E_OUTOFMEMORY;
    VariantInit(&no);
    no.vt = VT_BOOL;
    no.boolVal = VARIANT_FALSE;
    ComPtr<IUIAutomationCondition> named, seen, both;
    HRESULT hr = ui->CreatePropertyConditionEx(UIA_NamePropertyId, words, (PropertyConditionFlags)(PropertyConditionFlags_IgnoreCase | PropertyConditionFlags_MatchSubstring), &named);
    VariantClear(&words);
    TRY(hr);
    TRY(ui->CreatePropertyCondition(UIA_IsOffscreenPropertyId, no, &seen));
    ComPtr<IUIAutomationCacheRequest> keep;
    TRY(ui->CreateCacheRequest(&keep));
    TRY(keep->AddProperty(UIA_NamePropertyId));
    TRY(keep->AddProperty(UIA_BoundingRectanglePropertyId));
    ComPtr<IUIAutomationElement> root;
    TRY(ui->ElementFromHandle(s->window, &root));
    if (!root) return E_POINTER;
    TRY(ui->CreateAndCondition(named.Get(), seen.Get(), &both));
    ComPtr<IUIAutomationElementArray> all;
    TRY(root->FindAllBuildCache(TreeScope_Descendants, both.Get(), keep.Get(), &all));
    if (!all) return E_POINTER;
    int n = 0;
    TRY(all->get_Length(&n));
    if (n > s->most) n = s->most;
    for (int i = 0; i < n; i++) {
        ComPtr<IUIAutomationElement> one;
        TRY(all->GetElement(i, &one));
        if (!one) return E_POINTER;
        BSTR name = nullptr;
        TRY(one->get_CachedName(&name));
        Part p;
        p.name = utf8(name, (int)SysStringLen(name));
        SysFreeString(name);
        TRY(one->get_CachedBoundingRectangle(&p.at));
        s->parts.push_back(std::move(p));
    }
    return S_OK;
}

DWORD WINAPI body(void* it) {
    auto s = (Search*)it;
    HRESULT began = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    s->result = look(s);
    if (SUCCEEDED(began)) CoUninitialize();
    SetEvent(s->done);
    let_go(s);
    return 0;
}

}

extern "C" unsigned long long rk_target_start(unsigned long long window, const unsigned char* text, size_t len, unsigned ms, int most) {
    auto s = new (std::nothrow) Search;
    if (!s) return 0;
    s->window = (HWND)(uintptr_t)window;
    s->ms = ms;
    s->most = most;
    int n = len ? MultiByteToWideChar(CP_UTF8, 0, (const char*)text, (int)len, nullptr, 0) : 0;
    s->text.resize(n);
    if (n > 0) MultiByteToWideChar(CP_UTF8, 0, (const char*)text, (int)len, &s->text[0], n);
    s->done = CreateEventW(nullptr, TRUE, FALSE, nullptr);
    HANDLE thread = s->done ? CreateThread(nullptr, 0, body, s, 0, nullptr) : nullptr;
    if (!thread) {
        s->holders = 1;
        let_go(s);
        return 0;
    }
    SetThreadDescription(thread, L"target");
    CloseHandle(thread);
    return (unsigned long long)(uintptr_t)s;
}

extern "C" int rk_target_wait(unsigned long long h, unsigned ms) {
    auto s = (Search*)(uintptr_t)h;
    if (WaitForSingleObject(s->done, ms) != WAIT_OBJECT_0) return -1;
    return FAILED(s->result) ? -2 : (int)s->parts.size();
}

extern "C" unsigned rk_target_part(unsigned long long h, int i, int* r, unsigned char* name, size_t room) {
    auto s = (Search*)(uintptr_t)h;
    const Part& p = s->parts[i];
    r[0] = p.at.left; r[1] = p.at.top; r[2] = p.at.right; r[3] = p.at.bottom;
    memcpy(name, p.name.data(), p.name.size() < room ? p.name.size() : room);
    return (unsigned)p.name.size();
}

extern "C" unsigned rk_target_why(unsigned long long h, unsigned char* text, size_t room) {
    auto s = (Search*)(uintptr_t)h;
    wchar_t w[512];
    int n = (int)FormatMessageW(FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS, nullptr, (DWORD)s->result, 0, w, 480, nullptr);
    while (n > 0 && w[n - 1] <= L' ') n--;
    n += swprintf(w + n, 512 - n, L" (0x%08X)", (unsigned)s->result);
    std::string out = utf8(w, n);
    size_t len = out.size() < room ? out.size() : room;
    memcpy(text, out.data(), len);
    return (unsigned)len;
}

extern "C" void rk_target_leave(unsigned long long h) { let_go((Search*)(uintptr_t)h); }
