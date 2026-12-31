// The speaker and the microphone for `audio.blood`, through WASAPI in shared mode. Each stream has a thread of its own that
// opens it, serves it and closes it. What plays, when and for whom is decided there; here only samples move.
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <audioclient.h>
#include <ksmedia.h>
#include <mmdeviceapi.h>
#include <mmreg.h>
#include <propsys.h>
#include <wrl.h>
#include <algorithm>
#include <atomic>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <cwchar>
#include <deque>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

using Microsoft::WRL::ComPtr;

namespace {

/// `PKEY_Device_FriendlyName`.
const PROPERTYKEY NAME = {{0xa45c254e, 0xdf1c, 0x4efd, {0x80, 0x20, 0x67, 0xd1, 0x46, 0xa8, 0x50, 0xe0}}, 14};

/// COM on this thread, whatever another user of the thread asked for before.
struct Com {
    HRESULT h;
    explicit Com(DWORD how) : h(CoInitializeEx(nullptr, how)) {}
    ~Com() { if (SUCCEEDED(h)) CoUninitialize(); }
};

int64_t clock_ns() {
    static const int64_t per_sec = [] { LARGE_INTEGER f; QueryPerformanceFrequency(&f); return f.QuadPart; }();
    LARGE_INTEGER t; QueryPerformanceCounter(&t);
    return t.QuadPart / per_sec * 1'000'000'000 + t.QuadPart % per_sec * 1'000'000'000 / per_sec;
}

const char *const NO_DEVICE = "The requested audio device is not available. It may have been disconnected.";
const char *const INVALIDATED = "The stream configuration is no longer valid and must be rebuilt.";
const char *const UNSUPPORTED = "The requested stream configuration is not supported by the device.";

std::string narrow(const wchar_t *w) {
    int n = WideCharToMultiByte(CP_UTF8, 0, w, -1, nullptr, 0, nullptr, nullptr);
    std::string s(n > 1 ? n - 1 : 0, 0);
    if (n > 1) WideCharToMultiByte(CP_UTF8, 0, w, -1, &s[0], n, nullptr, nullptr);
    return s;
}
std::wstring wide(const uint8_t *s, size_t len) {
    if (!s || !len) return L"";
    int n = MultiByteToWideChar(CP_UTF8, 0, (const char *)s, (int)len, nullptr, 0);
    std::wstring w(n > 0 ? n : 0, 0);
    if (n > 0) MultiByteToWideChar(CP_UTF8, 0, (const char *)s, (int)len, &w[0], n);
    return w;
}
std::string sanitize_field(std::string s) {
    for (char &c : s) {
        if (c == '\t' || c == '\r' || c == '\n') c = ' ';
    }
    return s;
}
std::string friendly_name(IMMDevice *d) {
    ComPtr<IPropertyStore> store; PROPVARIANT v; PropVariantInit(&v); std::string s = "?";
    if (SUCCEEDED(d->OpenPropertyStore(STGM_READ, &store)) && SUCCEEDED(store->GetValue(NAME, &v)) && v.vt == VT_LPWSTR) s = narrow(v.pwszVal);
    PropVariantClear(&v);
    return s;
}
/// `what`, and what Windows says of it.
std::string why(const char *what, HRESULT h) {
    wchar_t *text = nullptr;
    FormatMessageW(FORMAT_MESSAGE_ALLOCATE_BUFFER | FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS, nullptr, (DWORD)h, 0, (wchar_t *)&text, 0, nullptr);
    std::string s = text ? narrow(text) : "";
    LocalFree(text);
    while (!s.empty() && (s.back() == '\n' || s.back() == '\r' || s.back() == ' ')) s.pop_back();
    return std::string(what) + ": " + s + " (os error " + std::to_string((long)h) + ")";
}

HRESULT devices(ComPtr<IMMDeviceEnumerator> &out) { return CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, IID_PPV_ARGS(&out)); }
ComPtr<IMMDevice> default_device(EDataFlow flow) {
    ComPtr<IMMDeviceEnumerator> all; ComPtr<IMMDevice> one;
    if (SUCCEEDED(devices(all))) all->GetDefaultAudioEndpoint(flow, eConsole, &one);
    return one;
}
ComPtr<IMMDevice> active_device_by_id(EDataFlow flow, const std::wstring &id) {
    if (id.empty()) return nullptr;
    ComPtr<IMMDeviceEnumerator> all; ComPtr<IMMDevice> one;
    if (FAILED(devices(all)) || FAILED(all->GetDevice(id.c_str(), &one)) || !one) return nullptr;
    DWORD state = 0;
    if (FAILED(one->GetState(&state)) || state != DEVICE_STATE_ACTIVE) return nullptr;
    ComPtr<IMMEndpoint> ep; EDataFlow actual = eAll;
    if (FAILED(one.As(&ep)) || FAILED(ep->GetDataFlow(&actual)) || actual != flow) return nullptr;
    return one;
}
ComPtr<IMMDevice> resolve_device(EDataFlow flow, const std::wstring &id, bool &pinned) {
    if (!id.empty()) {
        if (ComPtr<IMMDevice> selected = active_device_by_id(flow, id)) {
            pinned = true;
            return selected;
        }
    }
    pinned = false;
    return default_device(flow);
}

/// Sets `event` when the active endpoint changes or goes away: pinned devices watch their own ID, default follows `eConsole`.
struct Watch : Microsoft::WRL::RuntimeClass<Microsoft::WRL::RuntimeClassFlags<Microsoft::WRL::ClassicCom>, IMMNotificationClient> {
    EDataFlow flow; std::wstring pinned; HANDLE event;
    Watch(EDataFlow f, std::wstring id, HANDLE e) : flow(f), pinned(std::move(id)), event(e) {}
    void gone() {
        Com com(COINIT_APARTMENTTHREADED);
        if (pinned.empty()) {
            if (!default_device(flow)) SetEvent(event);
        } else {
            if (!active_device_by_id(flow, pinned)) SetEvent(event);
        }
    }
    STDMETHODIMP OnDefaultDeviceChanged(EDataFlow f, ERole role, LPCWSTR) override {
        if (pinned.empty() && f == flow && role == eConsole) SetEvent(event);
        return S_OK;
    }
    STDMETHODIMP OnDeviceStateChanged(LPCWSTR id, DWORD state) override {
        if (state == DEVICE_STATE_DISABLED || state == DEVICE_STATE_NOTPRESENT || state == DEVICE_STATE_UNPLUGGED) {
            if (!pinned.empty() && id && _wcsicmp(id, pinned.c_str()) == 0) {
                SetEvent(event);
                return S_OK;
            }
            gone();
        }
        return S_OK;
    }
    STDMETHODIMP OnDeviceAdded(LPCWSTR) override { return S_OK; }
    STDMETHODIMP OnDeviceRemoved(LPCWSTR id) override {
        if (!pinned.empty() && id && _wcsicmp(id, pinned.c_str()) == 0) {
            SetEvent(event);
            return S_OK;
        }
        gone();
        return S_OK;
    }
    STDMETHODIMP OnPropertyValueChanged(LPCWSTR, const PROPERTYKEY) override { return S_OK; }
};

struct Activated : Microsoft::WRL::RuntimeClass<Microsoft::WRL::RuntimeClassFlags<Microsoft::WRL::ClassicCom>, Microsoft::WRL::FtmBase, IActivateAudioInterfaceCompletionHandler> {
    HANDLE done = CreateEventW(nullptr, FALSE, FALSE, nullptr);
    ~Activated() { CloseHandle(done); }
    STDMETHODIMP ActivateCompleted(IActivateAudioInterfaceAsyncOperation *) override { SetEvent(done); return S_OK; }
};
/// The default device by its role and not by its name.
HRESULT activate(EDataFlow flow, ComPtr<IAudioClient> &client) {
    // `DEVINTERFACE_AUDIO_RENDER` and `DEVINTERFACE_AUDIO_CAPTURE`.
    const wchar_t *path = flow == eRender ? L"{E6327CAD-DCEC-4949-AE8A-991E976A79D2}" : L"{2EEF81BE-33FA-4800-9670-1CD474972C3F}";
    ComPtr<Activated> handler = Microsoft::WRL::Make<Activated>();
    ComPtr<IActivateAudioInterfaceAsyncOperation> job;
    HRESULT h = ActivateAudioInterfaceAsync(path, __uuidof(IAudioClient), nullptr, handler.Get(), &job);
    if (FAILED(h)) return h;
    WaitForSingleObject(handler->done, INFINITE);
    HRESULT result = E_FAIL; ComPtr<IUnknown> got;
    h = job->GetActivateResult(&result, &got);
    if (FAILED(h)) return h;
    if (FAILED(result)) return result;
    return got ? got.As(&client) : AUDCLNT_E_DEVICE_INVALIDATED;
}

enum class Kind { F32, I16, I24, I32, Other };

/// What a sample of the device is, by its own format.
Kind kind_of(const WAVEFORMATEX *f) {
    if (f->wFormatTag == WAVE_FORMAT_PCM) return f->wBitsPerSample == 16 ? Kind::I16 : Kind::Other;
    if (f->wFormatTag == WAVE_FORMAT_IEEE_FLOAT) return f->wBitsPerSample == 32 ? Kind::F32 : Kind::Other;
    if (f->wFormatTag != WAVE_FORMAT_EXTENSIBLE) return Kind::Other;
    auto *x = (const WAVEFORMATEXTENSIBLE *)f;
    if (IsEqualGUID(x->SubFormat, KSDATAFORMAT_SUBTYPE_IEEE_FLOAT)) return f->wBitsPerSample == 32 ? Kind::F32 : Kind::Other;
    if (!IsEqualGUID(x->SubFormat, KSDATAFORMAT_SUBTYPE_PCM)) return Kind::Other;
    if (f->wBitsPerSample == 16) return Kind::I16;
    if (f->wBitsPerSample == 24) return Kind::I24;
    if (f->wBitsPerSample == 32) return x->Samples.wValidBitsPerSample == 24 ? Kind::I24 : Kind::I32;
    return Kind::Other;
}
const char *kind_name(Kind k) { return k == Kind::F32 ? "F32" : k == Kind::I16 ? "I16" : k == Kind::I24 ? "I24" : k == Kind::I32 ? "I32" : "?"; }

/// The channels go straight through, wherever their speakers are. 24 bits come in the upper part of 32.
WAVEFORMATEXTENSIBLE format(Kind kind, WORD channels, DWORD rate) {
    WAVEFORMATEXTENSIBLE x = {};
    WORD bytes = kind == Kind::I16 ? 2 : 4;
    x.Format.wFormatTag = kind == Kind::I16 ? WAVE_FORMAT_PCM : WAVE_FORMAT_EXTENSIBLE;
    x.Format.nChannels = channels; x.Format.nSamplesPerSec = rate; x.Format.nBlockAlign = channels * bytes;
    x.Format.nAvgBytesPerSec = rate * channels * bytes; x.Format.wBitsPerSample = bytes * 8;
    x.Format.cbSize = kind == Kind::I16 ? 0 : sizeof x - sizeof x.Format;
    x.Samples.wValidBitsPerSample = kind == Kind::I24 ? 24 : bytes * 8;
    x.SubFormat = kind == Kind::F32 ? KSDATAFORMAT_SUBTYPE_IEEE_FLOAT : KSDATAFORMAT_SUBTYPE_PCM;
    return x;
}

// ------------------------------------------------------------------------------- what plays

std::mutex voice_lock;
struct {
    std::vector<int16_t> pcm;
    size_t pos = 0;
    uint32_t rate = 0;
    bool on = false;
    /// When its first sample reaches the speaker; the stream keeps correcting it.
    int64_t started = 0;
} voice;
std::atomic<bool> silenced{false};
std::atomic<float> voice_gain{1.0f};

// ------------------------------------------------------------------------------- what is heard

constexpr uint32_t MIC_RATE = 16000;
constexpr size_t MIC_CHUNK = 640; // 40 ms
std::mutex heard_lock;
std::deque<std::vector<int16_t>> heard;
std::string last_error;
/// A block is there, the stream broke, or somebody has another order for who waits.
const HANDLE heard_event = CreateEventW(nullptr, FALSE, FALSE, nullptr);

// ------------------------------------------------------------------------------- a stream

struct Stream {
    EDataFlow flow;
    uint32_t rate;
    std::wstring wanted_id;
    std::wstring pinned_id;
    std::string error;
    std::atomic<bool> broken{false};
    HANDLE stop = CreateEventW(nullptr, TRUE, FALSE, nullptr), sound = CreateEventW(nullptr, FALSE, FALSE, nullptr);
    HANDLE changed = CreateEventW(nullptr, FALSE, FALSE, nullptr), opened = CreateEventW(nullptr, TRUE, FALSE, nullptr);
    ComPtr<IAudioClient> client; ComPtr<IAudioRenderClient> render; ComPtr<IAudioCaptureClient> capture; ComPtr<IAudioClock> clock;
    UINT32 room = 0; UINT64 frequency = 0, written = 0; int64_t latency = 0, floor = 0;
    Kind kind = Kind::F32; WORD channels = 1;
    float sum = 0; uint32_t count = 0, phase = 0; std::vector<int16_t> chunk;
    std::thread thread;

    Stream(EDataFlow f, uint32_t r, std::wstring id) : flow(f), rate(r), wanted_id(std::move(id)) {}
    ~Stream() {
        SetEvent(stop);
        if (thread.joinable()) thread.join();
        for (HANDLE h : {stop, sound, changed, opened}) CloseHandle(h);
    }
    bool open() {
        thread = std::thread([this] { serve(); });
        WaitForSingleObject(opened, INFINITE);
        return error.empty();
    }
    void failed(const std::string &e) {
        std::fprintf(stderr, "áudio: %s\n", e.c_str());
        { std::lock_guard<std::mutex> hold(heard_lock); last_error = e; }
        broken = true;
        if (flow == eCapture) SetEvent(heard_event);
    }

    std::string prepare() {
        bool pinned = false;
        ComPtr<IMMDevice> dev = resolve_device(flow, wanted_id, pinned);
        if (!dev) return NO_DEVICE;
        pinned_id = pinned ? wanted_id : L"";
        HRESULT h = pinned ? dev->Activate(__uuidof(IAudioClient), CLSCTX_ALL, nullptr, &client) : activate(flow, client);
        if (FAILED(h)) return why("Failed to build audio client", h);
        DWORD flags = AUDCLNT_STREAMFLAGS_EVENTCALLBACK;
        if (flow == eRender) {
            // The stream runs at the rate of the sentence: Windows takes it to the one of the device.
            flags |= AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM;
            if (!rate) return UNSUPPORTED;
        } else {
            WAVEFORMATEX *mix = nullptr;
            h = client->GetMixFormat(&mix);
            if (FAILED(h)) return why("Failed to get mix format", h);
            kind = kind_of(mix); channels = mix->nChannels; rate = mix->nSamplesPerSec;
            CoTaskMemFree(mix);
            if (kind == Kind::Other || !channels || !rate) return UNSUPPORTED;
        }
        WAVEFORMATEXTENSIBLE f = format(kind, channels, rate);
        if (FAILED(h = client->Initialize(AUDCLNT_SHAREMODE_SHARED, flags, 0, 0, &f.Format, nullptr))) return why("Failed to initialize audio client", h);
        if (FAILED(h = client->SetEventHandle(sound))) return why("Failed to set event handle", h);
        if (FAILED(h = client->GetBufferSize(&room))) return why("Failed to get buffer size", h);
        h = flow == eRender ? client->GetService(IID_PPV_ARGS(&render)) : client->GetService(IID_PPV_ARGS(&capture));
        if (FAILED(h)) return why(flow == eRender ? "Failed to get render client" : "Failed to get capture client", h);
        if (FAILED(h = client->GetService(IID_PPV_ARGS(&clock)))) return why("Failed to get audio clock", h);
        REFERENCE_TIME late = 0;
        if (FAILED(h = client->GetStreamLatency(&late))) return why("Failed to get stream latency", h);
        latency = std::max<int64_t>(late, 0) * 100;
        return "";
    }

    void serve() {
        SetThreadDescription(GetCurrentThread(), flow == eRender ? L"voice" : L"microphone");
        Com com(COINIT_MULTITHREADED);
        error = prepare();
        ComPtr<IMMDeviceEnumerator> all; ComPtr<Watch> watch = Microsoft::WRL::Make<Watch>(flow, pinned_id, changed);
        HRESULT h = S_OK;
        if (error.empty() && (FAILED(h = devices(all)) || FAILED(h = all->RegisterEndpointNotificationCallback(watch.Get())))) error = why("Failed to watch the devices", h);
        bool good = error.empty(), watched = good;
        SetEvent(opened);
        if (good) {
            if (FAILED(h = client->Start())) { failed(why("Failed to start audio client", h)); good = false; }
            if (good && flow == eRender && (FAILED(h = clock->GetFrequency(&frequency)) || !frequency)) { failed(why("Failed to get audio clock frequency", h)); good = false; }
            HANDLE wait[] = {stop, sound, changed};
            while (good) {
                DWORD at = WaitForMultipleObjects(3, wait, FALSE, INFINITE);
                if (at == WAIT_OBJECT_0) break;
                if (at == WAIT_OBJECT_0 + 2) {
                    bool still = !pinned_id.empty() ? (active_device_by_id(flow, pinned_id) != nullptr) : (default_device(flow) != nullptr);
                    failed(still ? INVALIDATED : NO_DEVICE);
                    break;
                }
                if (at != WAIT_OBJECT_0 + 1) { failed("Failed to wait for audio event"); break; }
                std::string e = flow == eRender ? play() : hear();
                if (!e.empty()) { failed(e); break; }
            }
            client->Stop();
        }
        // It waits for a notice on its way, so nothing uses `changed` after.
        if (watched) all->UnregisterEndpointNotificationCallback(watch.Get());
        render.Reset(); capture.Reset(); clock.Reset(); client.Reset();
    }

    /// Fills what the speaker has room for, and learns when that will be heard.
    std::string play() {
        UINT32 waiting = 0;
        HRESULT h = client->GetCurrentPadding(&waiting);
        if (FAILED(h)) return why("Failed to get current padding", h);
        UINT32 frames = room - waiting;
        if (!frames) return "";
        BYTE *to = nullptr;
        if (FAILED(h = render->GetBuffer(frames, &to))) return why("Failed to get buffer", h);
        float *out = (float *)to;
        std::fill(out, out + frames, 0.0f);
        UINT64 position = 0, at = 0;
        if (FAILED(h = clock->GetPosition(&position, &at))) return why("Failed to get clock position", h);
        // What was handed over and is not out yet comes first.
        auto ns = [](UINT64 n, UINT64 per_sec) { return (int64_t)(n / per_sec * 1'000'000'000 + n % per_sec * 1'000'000'000 / per_sec); };
        int64_t now = (int64_t)at * 100, buffered = std::max<int64_t>(ns(written, rate) - ns(position, frequency), 0);
        // An underrun would pull it back.
        floor = std::max(floor, now + buffered + latency);
        int64_t delay = std::max<int64_t>(floor - now, 0);
        {
            std::lock_guard<std::mutex> hold(voice_lock);
            if (voice.on && voice.rate == rate && voice.pos < voice.pcm.size()) {
                voice.started = clock_ns() + delay - ns(voice.pos, rate);
                float gain = silenced.load(std::memory_order_relaxed) ? 0.0f : voice_gain.load(std::memory_order_relaxed);
                float volume = gain / 32768.0f;
                size_t n = std::min<size_t>(frames, voice.pcm.size() - voice.pos);
                for (size_t i = 0; i < n; i++) out[i] = voice.pcm[voice.pos + i] * volume;
                voice.pos += n;
            }
        }
        if (FAILED(h = render->ReleaseBuffer(frames, 0))) return why("Failed to release buffer", h);
        written += frames;
        return "";
    }

    float sample(const BYTE *p, size_t i) const {
        switch (kind) {
            case Kind::F32: return ((const float *)p)[i];
            case Kind::I16: return ((const int16_t *)p)[i] / 32768.0f;
            case Kind::I24: return (((const int32_t *)p)[i] >> 8) / 8388608.0f;
            default: return (float)((const int32_t *)p)[i] / 2147483648.0f;
        }
    }
    /// Mixes to mono and averages down to 16 kHz.
    std::string hear() {
        for (;;) {
            UINT32 frames = 0;
            HRESULT h = capture->GetNextPacketSize(&frames);
            if (FAILED(h)) return why("Failed to get packet", h);
            if (!frames) return "";
            BYTE *p = nullptr; DWORD flags = 0;
            h = capture->GetBuffer(&p, &frames, &flags, nullptr, nullptr);
            if (h == AUDCLNT_S_BUFFER_EMPTY) continue;
            if (FAILED(h)) return why("Failed to get buffer", h);
            for (size_t i = 0; i < frames; i++) {
                float mono = 0;
                for (WORD c = 0; c < channels; c++) mono += sample(p, i * channels + c);
                sum += mono / channels;
                count++;
                phase += MIC_RATE;
                if (phase < rate) continue;
                float loud = sum / count * 32767.0f;
                int16_t one = loud != loud ? 0 : (int16_t)std::min(std::max(loud, -32768.0f), 32767.0f);
                sum = 0; count = 0;
                while (phase >= rate) { phase -= rate; chunk.push_back(one); }
                if (chunk.size() >= MIC_CHUNK) {
                    { std::lock_guard<std::mutex> hold(heard_lock); heard.push_back(std::move(chunk)); }
                    chunk = {}; chunk.reserve(MIC_CHUNK);
                    SetEvent(heard_event);
                }
            }
            if (FAILED(h = capture->ReleaseBuffer(frames))) return why("Failed to release capture buffer", h);
        }
    }
};

// Each is opened, asked and closed by one thread alone.
Stream *speaker, *microphone;

int32_t open(Stream *&slot, EDataFlow flow, uint32_t rate, std::wstring id) {
    delete slot;
    slot = new Stream(flow, rate, std::move(id));
    if (slot->open()) return 1;
    { std::lock_guard<std::mutex> hold(heard_lock); last_error = slot->error; }
    delete slot;
    slot = nullptr;
    return 0;
}
uint32_t give(const std::string &s, uint8_t *out, size_t size) {
    size_t n = std::min(s.size(), size);
    std::memcpy(out, s.data(), n);
    return (uint32_t)n;
}

} // namespace

extern "C" {

/// Whether there is a speaker.
int32_t rk_audio_has_output(const uint8_t *id, size_t n) {
    Com com(COINIT_APARTMENTTHREADED);
    bool pinned = false;
    return resolve_device(eRender, wide(id, n), pinned) != nullptr;
}
void rk_audio_silence(int32_t on) { silenced.store(on != 0, std::memory_order_relaxed); }
void rk_audio_volume(float gain) {
    float v = gain != gain ? 1.0f : std::min(std::max(gain, 0.0f), 1.0f);
    voice_gain.store(v, std::memory_order_relaxed);
}
/// Why the last stream did not open.
uint32_t rk_audio_error(uint8_t *out, size_t room) { std::lock_guard<std::mutex> hold(heard_lock); return give(last_error, out, room); }

int32_t rk_audio_out_open(uint32_t rate, const uint8_t *id, size_t n) { return open(speaker, eRender, rate, wide(id, n)); }
/// What Windows had already buffered is not heard.
void rk_audio_out_close(void) { delete speaker; speaker = nullptr; }
int32_t rk_audio_out_broken(void) { return speaker && speaker->broken; }

/// From now on this is what plays, from its beginning.
void rk_audio_voice(const int16_t *pcm, size_t n, uint32_t rate) {
    std::lock_guard<std::mutex> hold(voice_lock);
    voice.pcm.assign(pcm, pcm + n);
    voice.pos = 0; voice.rate = rate; voice.on = true; voice.started = clock_ns();
}
void rk_audio_voice_more(const int16_t *pcm, size_t n) {
    std::lock_guard<std::mutex> hold(voice_lock);
    voice.pcm.insert(voice.pcm.end(), pcm, pcm + n);
}
void rk_audio_voice_end(void) {
    std::lock_guard<std::mutex> hold(voice_lock);
    voice.on = false; voice.pcm = {};
}
/// Nanoseconds since its first sample came out of the speaker; negative while it is on its way.
int64_t rk_audio_voice_time(void) { std::lock_guard<std::mutex> hold(voice_lock); return clock_ns() - voice.started; }

int32_t rk_audio_in_open(const uint8_t *id, size_t n) {
    { std::lock_guard<std::mutex> hold(heard_lock); heard.clear(); }
    return open(microphone, eCapture, 0, wide(id, n));
}
void rk_audio_in_close(void) {
    delete microphone; microphone = nullptr;
    std::lock_guard<std::mutex> hold(heard_lock);
    heard.clear();
}
int32_t rk_audio_in_broken(void) { return microphone && microphone->broken; }
void rk_audio_in_wait(uint32_t ms) { WaitForSingleObject(heard_event, ms); }
void rk_audio_in_wake(void) { SetEvent(heard_event); }
/// The oldest block of what was heard: 40 ms at 16 kHz. Its samples, 0 when there is none.
uint32_t rk_audio_in_take(int16_t *out, size_t room) {
    std::lock_guard<std::mutex> hold(heard_lock);
    if (heard.empty()) return 0;
    size_t n = std::min(heard.front().size(), room);
    std::memcpy(out, heard.front().data(), n * sizeof *out);
    heard.pop_front();
    return (uint32_t)n;
}
/// Active endpoints of `capture` (1) or render (0), one per line as `<id>\t<friendly name>\n`.
uint32_t rk_audio_devices(int32_t capture, uint8_t *out, size_t room) {
    Com com(COINIT_APARTMENTTHREADED);
    EDataFlow flow = capture != 0 ? eCapture : eRender;
    std::string s;
    ComPtr<IMMDeviceEnumerator> all; ComPtr<IMMDeviceCollection> list; UINT n = 0;
    if (SUCCEEDED(devices(all)) && SUCCEEDED(all->EnumAudioEndpoints(flow, DEVICE_STATE_ACTIVE, &list))) list->GetCount(&n);
    for (UINT i = 0; i < n; i++) {
        ComPtr<IMMDevice> d;
        if (FAILED(list->Item(i, &d)) || !d) continue;
        LPWSTR raw_id = nullptr;
        if (FAILED(d->GetId(&raw_id)) || !raw_id) continue;
        std::string id = sanitize_field(narrow(raw_id));
        CoTaskMemFree(raw_id);
        if (id.empty()) continue;
        s += id + "\t" + sanitize_field(friendly_name(d.Get())) + "\n";
    }
    return give(s, out, room);
}
/// The microphones, one in each line, the default one first.
uint32_t rk_audio_in_list(uint8_t *out, size_t room) {
    Com com(COINIT_APARTMENTTHREADED);
    ComPtr<IMMDevice> first = default_device(eCapture);
    std::string s = "padrão: " + (first ? friendly_name(first.Get()) : "nenhum") + "\n";
    ComPtr<IMMDeviceEnumerator> all; ComPtr<IMMDeviceCollection> list; UINT n = 0;
    if (SUCCEEDED(devices(all)) && SUCCEEDED(all->EnumAudioEndpoints(eCapture, DEVICE_STATE_ACTIVE, &list))) list->GetCount(&n);
    for (UINT i = 0; i < n; i++) {
        ComPtr<IMMDevice> d; ComPtr<IAudioClient> client; WAVEFORMATEX *mix = nullptr;
        if (FAILED(list->Item(i, &d))) continue;
        HRESULT h = d->Activate(__uuidof(IAudioClient), CLSCTX_ALL, nullptr, &client);
        if (SUCCEEDED(h)) h = client->GetMixFormat(&mix);
        s += "há: " + friendly_name(d.Get()) + " ";
        s += SUCCEEDED(h) ? "(" + std::to_string(mix->nSamplesPerSec) + ", " + std::to_string(mix->nChannels) + ", " + kind_name(kind_of(mix)) + ")\n" : why("Failed to get mix format", h) + "\n";
        CoTaskMemFree(mix);
    }
    return give(s, out, room);
}

}
