// What the PC plays, as Windows gives it back when an output device is opened as an input. The sound waits in the
// buffer of Windows until it is measured and is never kept here.
#include <windows.h>
#include <mmdeviceapi.h>
#include <audioclient.h>
#include <mmreg.h>
#include <ks.h>
#include <ksmedia.h>
#include <stdint.h>
#include <string.h>
#include <wchar.h>
#include <mutex>
#include <wrl/client.h>

namespace {
    using Microsoft::WRL::ComPtr;

    // As long as the slowest who listens takes to come back, with room to spare.
    constexpr REFERENCE_TIME HOLDS = 30000000;

    struct Ear {
        ComPtr<IMMDeviceEnumerator> all;
        ComPtr<IAudioClient> client;
        ComPtr<IAudioCaptureClient> capture;
        LPWSTR id = nullptr;
        uint32_t rate = 0, channels = 0;
        bool broken = false;
        ~Ear() {
            if (client) client->Stop();
            if (id) CoTaskMemFree(id);
        }
    };

    void apartment() {
        static std::once_flag once;
        std::call_once(once, [] { CO_MTA_USAGE_COOKIE c; CoIncrementMTAUsage(&c); });
    }

    bool floats(WAVEFORMATEX const* f) {
        if (f->wBitsPerSample != 32) return false;
        if (f->wFormatTag == WAVE_FORMAT_IEEE_FLOAT) return true;
        return f->wFormatTag == WAVE_FORMAT_EXTENSIBLE && f->cbSize >= 22 && IsEqualGUID(reinterpret_cast<WAVEFORMATEXTENSIBLE const*>(f)->SubFormat, KSDATAFORMAT_SUBTYPE_IEEE_FLOAT);
    }

    // The device he listens to is still the one that was opened.
    bool same_device(Ear& e) {
        ComPtr<IMMDevice> now;
        LPWSTR id = nullptr;
        if (FAILED(e.all->GetDefaultAudioEndpoint(eRender, eConsole, &now)) || FAILED(now->GetId(&id))) return false;
        bool same = wcscmp(id, e.id) == 0;
        CoTaskMemFree(id);
        return same;
    }

    int64_t now_100ns() {
        LARGE_INTEGER now, hz;
        QueryPerformanceCounter(&now);
        QueryPerformanceFrequency(&hz);
        return now.QuadPart / hz.QuadPart * 10000000 + now.QuadPart % hz.QuadPart * 10000000 / hz.QuadPart;
    }
}

extern "C" uint64_t rk_film_ear_open(uint32_t* rate, uint32_t* channels) {
    apartment();
    Ear* e = new Ear;
    ComPtr<IMMDevice> device;
    WAVEFORMATEX* f = nullptr;
    bool ok = SUCCEEDED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, IID_PPV_ARGS(&e->all)))
        && SUCCEEDED(e->all->GetDefaultAudioEndpoint(eRender, eConsole, &device))
        && SUCCEEDED(device->GetId(&e->id))
        && SUCCEEDED(device->Activate(__uuidof(IAudioClient), CLSCTX_ALL, nullptr, reinterpret_cast<void**>(e->client.GetAddressOf())))
        && SUCCEEDED(e->client->GetMixFormat(&f)) && floats(f)
        && SUCCEEDED(e->client->Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, HOLDS, 0, f, nullptr))
        && SUCCEEDED(e->client->GetService(IID_PPV_ARGS(&e->capture)))
        && SUCCEEDED(e->client->Start());
    if (ok) {
        *rate = e->rate = f->nSamplesPerSec;
        *channels = e->channels = f->nChannels;
    }
    if (f) CoTaskMemFree(f);
    if (!ok) {
        delete e;
        return 0;
    }
    return reinterpret_cast<uint64_t>(e);
}

extern "C" int64_t rk_film_ear_pull(uint64_t ear, float* out, size_t len, int64_t* age) {
    Ear* e = reinterpret_cast<Ear*>(ear);
    if (e->broken || !same_device(*e)) return -1;
    size_t n = 0;
    for (;;) {
        UINT32 frames = 0;
        if (FAILED(e->capture->GetNextPacketSize(&frames))) {
            e->broken = true;
            break;
        }
        size_t count = size_t(frames) * e->channels;
        if (frames == 0 || n + count > len) break;
        BYTE* data = nullptr;
        DWORD flags = 0;
        UINT64 at = 0, when = 0;
        HRESULT hr = e->capture->GetBuffer(&data, &frames, &flags, &at, &when);
        if (hr == AUDCLNT_S_BUFFER_EMPTY) break;
        if (FAILED(hr)) {
            e->broken = true;
            break;
        }
        count = size_t(frames) * e->channels;
        if (flags & AUDCLNT_BUFFERFLAGS_SILENT) memset(out + n, 0, count * sizeof(float));
        else memcpy(out + n, data, count * sizeof(float));
        n += count;
        int64_t ago = now_100ns() - int64_t(when) - int64_t(frames) * 10000000 / e->rate;
        *age = (ago > 0 ? ago : 0) * 100;
        if (FAILED(e->capture->ReleaseBuffer(frames))) {
            e->broken = true;
            break;
        }
    }
    return n == 0 && e->broken ? -1 : int64_t(n);
}

extern "C" void rk_film_ear_close(uint64_t ear) { delete reinterpret_cast<Ear*>(ear); }
