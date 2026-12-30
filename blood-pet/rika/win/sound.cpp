// The volume of his speaker and the players of his PC, for `sound.blood`. Each call works on a thread of its own, free of
// how COM was started on the one that asks.
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <endpointvolume.h>
#include <mmdeviceapi.h>
#include <roapi.h>
#include <windows.foundation.h>
#include <windows.media.control.h>
#include <wrl.h>
#include <wrl/wrappers/corewrappers.h>
#include <cstdint>
#include <thread>

using Microsoft::WRL::ComPtr;
namespace fn = ABI::Windows::Foundation;
namespace mc = ABI::Windows::Media::Control;
using Sessions = mc::IGlobalSystemMediaTransportControlsSessionManager;
using Session = mc::IGlobalSystemMediaTransportControlsSession;

namespace {

template <class F> void apart(F work) {
    std::thread([&] {
        HRESULT h = RoInitialize(RO_INIT_MULTITHREADED);
        work();
        if (SUCCEEDED(h)) RoUninitialize();
    }).join();
}

ComPtr<IAudioEndpointVolume> volume() {
    ComPtr<IMMDeviceEnumerator> all; ComPtr<IMMDevice> device; ComPtr<IAudioEndpointVolume> out;
    if (FAILED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, IID_PPV_ARGS(&all)))) return nullptr;
    if (FAILED(all->GetDefaultAudioEndpoint(eRender, eMultimedia, &device))) return nullptr;
    device->Activate(__uuidof(IAudioEndpointVolume), CLSCTX_ALL, nullptr, &out);
    return out;
}

/// The answer of what Windows does on its own time.
template <class T, class R> HRESULT join(fn::IAsyncOperation<T> *job, R *out) {
    HANDLE done = CreateEventW(nullptr, TRUE, FALSE, nullptr);
    auto told = Microsoft::WRL::Callback<Microsoft::WRL::Implements<Microsoft::WRL::RuntimeClassFlags<Microsoft::WRL::ClassicCom>, fn::IAsyncOperationCompletedHandler<T>, Microsoft::WRL::FtmBase>>(
        [done](fn::IAsyncOperation<T> *, AsyncStatus) { SetEvent(done); return S_OK; });
    HRESULT h = job->put_Completed(told.Get());
    if (SUCCEEDED(h)) { WaitForSingleObject(done, INFINITE); h = job->GetResults(out); }
    CloseHandle(done);
    return h;
}
ComPtr<Sessions> sessions() {
    ComPtr<mc::IGlobalSystemMediaTransportControlsSessionManagerStatics> make; ComPtr<Sessions> out;
    ComPtr<fn::IAsyncOperation<mc::GlobalSystemMediaTransportControlsSessionManager *>> job;
    Microsoft::WRL::Wrappers::HStringReference name(RuntimeClass_Windows_Media_Control_GlobalSystemMediaTransportControlsSessionManager);
    if (FAILED(RoGetActivationFactory(name.Get(), IID_PPV_ARGS(&make))) || FAILED(make->RequestAsync(&job))) return nullptr;
    join(job.Get(), out.GetAddressOf());
    return out;
}
using List = fn::Collections::IVectorView<mc::GlobalSystemMediaTransportControlsSession *>;
/// The first that plays. False when Windows does not tell.
bool playing(Sessions *all, ComPtr<Session> &out) {
    ComPtr<List> list; unsigned n = 0;
    if (!all || FAILED(all->GetSessions(&list)) || FAILED(list->get_Size(&n))) return false;
    for (unsigned i = 0; i < n; i++) {
        ComPtr<Session> one; ComPtr<mc::IGlobalSystemMediaTransportControlsSessionPlaybackInfo> info;
        mc::GlobalSystemMediaTransportControlsSessionPlaybackStatus status;
        if (FAILED(list->GetAt(i, &one)) || FAILED(one->GetPlaybackInfo(&info)) || FAILED(info->get_PlaybackStatus(&status))) continue;
        if (status == mc::GlobalSystemMediaTransportControlsSessionPlaybackStatus_Playing) { out = one; break; }
    }
    return true;
}

} // namespace

extern "C" {

int32_t rk_sound_volume(float *level, int32_t *muted) {
    int32_t ok = 0;
    apart([&] { BOOL m = FALSE; auto v = volume(); ok = v && SUCCEEDED(v->GetMasterVolumeLevelScalar(level)) && SUCCEEDED(v->GetMute(&m)); *muted = m != FALSE; });
    return ok;
}
int32_t rk_sound_set(float level) { int32_t ok = 0; apart([&] { auto v = volume(); ok = v && SUCCEEDED(v->SetMasterVolumeLevelScalar(level, nullptr)); }); return ok; }
int32_t rk_sound_mute(int32_t on) { int32_t ok = 0; apart([&] { auto v = volume(); ok = v && SUCCEEDED(v->SetMute(on != 0, nullptr)); }); return ok; }

/// How many programs have the controls of a player; -1 when Windows does not tell.
int32_t rk_sound_players(void) {
    int32_t n = -1;
    apart([&] { auto all = sessions(); ComPtr<List> list; unsigned size = 0; if (all && SUCCEEDED(all->GetSessions(&list)) && SUCCEEDED(list->get_Size(&size))) n = (int32_t)size; });
    return n;
}
/// Whether something plays; -1 when Windows does not tell.
int32_t rk_sound_playing(void) {
    int32_t is = -1;
    apart([&] { auto all = sessions(); ComPtr<Session> one; if (playing(all.Get(), one)) is = one != nullptr; });
    return is;
}
/// Pause, play, next or previous, from 0 to 3, on what plays or, with nothing playing, on what he used last.
int32_t rk_sound_press(int32_t which) {
    boolean ok = false;
    apart([&] {
        auto all = sessions(); ComPtr<Session> one; ComPtr<fn::IAsyncOperation<bool>> job;
        if (!playing(all.Get(), one) || (!one && (FAILED(all->GetCurrentSession(&one)) || !one))) return;
        HRESULT h = which == 0 ? one->TryPauseAsync(&job) : which == 1 ? one->TryPlayAsync(&job) : which == 2 ? one->TrySkipNextAsync(&job) : one->TrySkipPreviousAsync(&job);
        if (FAILED(h) || FAILED(join(job.Get(), &ok))) ok = false;
    });
    return ok != 0;
}

}
