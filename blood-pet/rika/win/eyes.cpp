// What Windows itself reads for her: the words in a picture and what plays. Nothing is kept: `take` empties it.
#include <windows.h>
#include <roapi.h>
#include <stdint.h>
#include <string.h>
#include <mutex>
#include <vector>
#include <wrl/client.h>
#include <wrl/event.h>
#include <wrl/implements.h>
#include <wrl/wrappers/corewrappers.h>
#include <windows.foundation.h>
#include <windows.foundation.collections.h>
#include <windows.globalization.h>
#include <windows.graphics.imaging.h>
#include <windows.media.control.h>
#include <windows.media.ocr.h>
#include <windows.security.cryptography.h>
#include <windows.storage.streams.h>

namespace {
    using Microsoft::WRL::ComPtr;
    using Microsoft::WRL::Wrappers::HString;
    namespace found = ABI::Windows::Foundation;
    namespace media = ABI::Windows::Media::Control;
    namespace ocr = ABI::Windows::Media::Ocr;
    namespace imaging = ABI::Windows::Graphics::Imaging;
    namespace globe = ABI::Windows::Globalization;
    namespace crypt = ABI::Windows::Security::Cryptography;
    namespace streams = ABI::Windows::Storage::Streams;

    thread_local std::vector<uint8_t> left;

    // Any thread can call: the process has a multithreaded apartment as long as it lives.
    void apartment() {
        static std::once_flag once;
        std::call_once(once, [] { CO_MTA_USAGE_COOKIE c; CoIncrementMTAUsage(&c); });
    }
    void number(int32_t v) {
        uint8_t b[4];
        memcpy(b, &v, 4);
        left.insert(left.end(), b, b + 4);
    }
    void text(HString const& s) {
        UINT32 n = 0;
        wchar_t const* w = s.GetRawBuffer(&n);
        int size = n ? WideCharToMultiByte(CP_UTF8, 0, w, int(n), nullptr, 0, nullptr, nullptr) : 0;
        number(size);
        size_t at = left.size();
        left.resize(at + size_t(size));
        if (size) WideCharToMultiByte(CP_UTF8, 0, w, int(n), reinterpret_cast<char*>(left.data() + at), size, nullptr, nullptr);
    }
    void forget() {
        if (!left.empty()) SecureZeroMemory(left.data(), left.size());
        std::vector<uint8_t>().swap(left);
    }
    // What is there is all or nothing.
    template <class F> int64_t whole(F f) {
        forget();
        apartment();
        if (!f()) forget();
        return int64_t(left.size());
    }
    template <class I> bool factory(wchar_t const* name, ComPtr<I>& out) {
        HString h;
        return SUCCEEDED(h.Set(name)) && SUCCEEDED(RoGetActivationFactory(h.Get(), IID_PPV_ARGS(out.ReleaseAndGetAddressOf()))) && out;
    }
    // Waits for the end of an operation and takes what it gives.
    template <class T, class R> bool waits(ComPtr<found::IAsyncOperation<T>> const& op, ComPtr<R>& out) {
        if (!op) return false;
        Microsoft::WRL::Wrappers::Event done(CreateEventW(nullptr, TRUE, FALSE, nullptr));
        if (!done.IsValid()) return false;
        using Handler = Microsoft::WRL::Implements<Microsoft::WRL::RuntimeClassFlags<Microsoft::WRL::ClassicCom>, found::IAsyncOperationCompletedHandler<T>, Microsoft::WRL::FtmBase>;
        HANDLE raw = done.Get();
        auto ends = Microsoft::WRL::Callback<Handler>([raw](found::IAsyncOperation<T>*, AsyncStatus) -> HRESULT {
            SetEvent(raw);
            return S_OK;
        });
        if (!ends || FAILED(op->put_Completed(ends.Get()))) return false;
        WaitForSingleObject(raw, INFINITE);
        return SUCCEEDED(op->GetResults(out.ReleaseAndGetAddressOf())) && out;
    }
}

extern "C" int64_t rk_eyes_playing(void) {
    return whole([]() -> bool {
        ComPtr<media::IGlobalSystemMediaTransportControlsSessionManagerStatics> statics;
        ComPtr<found::IAsyncOperation<media::GlobalSystemMediaTransportControlsSessionManager*>> asked;
        ComPtr<media::IGlobalSystemMediaTransportControlsSessionManager> manager;
        ComPtr<found::Collections::IVectorView<media::GlobalSystemMediaTransportControlsSession*>> sessions;
        unsigned count = 0;
        if (!factory(RuntimeClass_Windows_Media_Control_GlobalSystemMediaTransportControlsSessionManager, statics) || FAILED(statics->RequestAsync(&asked)) || !waits(asked, manager)
            || FAILED(manager->GetSessions(&sessions)) || !sessions || FAILED(sessions->get_Size(&count))) return false;
        for (unsigned i = 0; i < count; i++) {
            ComPtr<media::IGlobalSystemMediaTransportControlsSession> session;
            ComPtr<media::IGlobalSystemMediaTransportControlsSessionPlaybackInfo> info;
            media::GlobalSystemMediaTransportControlsSessionPlaybackStatus status;
            if (FAILED(sessions->GetAt(i, &session)) || !session || FAILED(session->GetPlaybackInfo(&info)) || !info || FAILED(info->get_PlaybackStatus(&status))) return false;
            if (status != media::GlobalSystemMediaTransportControlsSessionPlaybackStatus_Playing) continue;
            ComPtr<found::IAsyncOperation<media::GlobalSystemMediaTransportControlsSessionMediaProperties*>> looks;
            ComPtr<media::IGlobalSystemMediaTransportControlsSessionMediaProperties> about;
            HString title, artist, from;
            if (FAILED(session->TryGetMediaPropertiesAsync(&looks)) || !waits(looks, about) || FAILED(about->get_Title(title.GetAddressOf()))) return false;
            if (WindowsIsStringEmpty(title.Get())) continue;
            if (FAILED(about->get_Artist(artist.GetAddressOf())) || FAILED(session->get_SourceAppUserModelId(from.GetAddressOf()))) return false;
            text(title);
            text(artist);
            text(from);
            return true;
        }
        return false;
    });
}

extern "C" int64_t rk_eyes_read(uint8_t const* rgb, size_t len, int32_t width, int32_t height, bool each) {
    return whole([&]() -> bool {
        std::vector<uint8_t> bgra(len / 3 * 4);
        for (size_t i = 0, n = len / 3; i < n; i++) {
            bgra[i * 4] = rgb[i * 3 + 2];
            bgra[i * 4 + 1] = rgb[i * 3 + 1];
            bgra[i * 4 + 2] = rgb[i * 3];
            bgra[i * 4 + 3] = 255;
        }
        ComPtr<crypt::ICryptographicBufferStatics> buffers;
        ComPtr<streams::IBuffer> buffer;
        ComPtr<imaging::ISoftwareBitmapStatics> bitmaps;
        ComPtr<imaging::ISoftwareBitmap> bitmap;
        if (!factory(RuntimeClass_Windows_Security_Cryptography_CryptographicBuffer, buffers) || FAILED(buffers->CreateFromByteArray(UINT32(bgra.size()), bgra.data(), &buffer)) || !buffer
            || !factory(RuntimeClass_Windows_Graphics_Imaging_SoftwareBitmap, bitmaps)
            || FAILED(bitmaps->CreateCopyFromBuffer(buffer.Get(), imaging::BitmapPixelFormat_Bgra8, width, height, &bitmap)) || !bitmap) return false;
        ComPtr<ocr::IOcrEngineStatics> engines;
        ComPtr<ocr::IOcrEngine> engine;
        ComPtr<globe::ILanguageFactory> languages;
        ComPtr<globe::ILanguage> language;
        HString name;
        if (!factory(RuntimeClass_Windows_Media_Ocr_OcrEngine, engines) || !factory(RuntimeClass_Windows_Globalization_Language, languages) || FAILED(name.Set(L"pt-BR"))
            || FAILED(languages->CreateLanguage(name.Get(), &language)) || !language) return false;
        if (FAILED(engines->TryCreateFromLanguage(language.Get(), &engine)) || !engine) {
            if (FAILED(engines->TryCreateFromUserProfileLanguages(engine.ReleaseAndGetAddressOf())) || !engine) return false;
        }
        ComPtr<found::IAsyncOperation<ocr::OcrResult*>> reads;
        ComPtr<ocr::IOcrResult> result;
        ComPtr<found::Collections::IVectorView<ocr::OcrLine*>> lines;
        unsigned count = 0;
        if (FAILED(engine->RecognizeAsync(bitmap.Get(), &reads)) || !waits(reads, result) || FAILED(result->get_Lines(&lines)) || !lines || FAILED(lines->get_Size(&count))) return false;
        for (unsigned i = 0; i < count; i++) {
            ComPtr<ocr::IOcrLine> line;
            if (FAILED(lines->GetAt(i, &line)) || !line) return false;
            if (!each) {
                HString t;
                if (FAILED(line->get_Text(t.GetAddressOf()))) return false;
                text(t);
                continue;
            }
            ComPtr<found::Collections::IVectorView<ocr::OcrWord*>> words;
            unsigned n = 0;
            if (FAILED(line->get_Words(&words)) || !words || FAILED(words->get_Size(&n))) return false;
            number(int32_t(n));
            for (unsigned k = 0; k < n; k++) {
                ComPtr<ocr::IOcrWord> word;
                found::Rect b;
                HString t;
                if (FAILED(words->GetAt(k, &word)) || !word || FAILED(word->get_BoundingRect(&b)) || FAILED(word->get_Text(t.GetAddressOf()))) return false;
                number(int32_t(b.X));
                number(int32_t(b.Y));
                number(int32_t(b.Width));
                number(int32_t(b.Height));
                text(t);
            }
        }
        return true;
    });
}

extern "C" void rk_eyes_take(uint8_t* out, size_t len) {
    if (!left.empty()) memcpy(out, left.data(), len < left.size() ? len : left.size());
    forget();
}
