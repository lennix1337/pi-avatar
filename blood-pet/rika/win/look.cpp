// The film as the card already has it. Asking GDI for a piece of the screen makes the whole desktop wait, her included;
// the duplicate of the screen is only one more copy in the card, and only a small picture leaves it.
#define NOMINMAX
#include <windows.h>
#include <d3d11.h>
#include <dxgi1_2.h>
#include <wrl/client.h>
#include <algorithm>
#include <cstdint>
#include <cstring>
#include <mutex>

using Microsoft::WRL::ComPtr;

namespace {

struct Eye {
    ComPtr<ID3D11Device> device;
    ComPtr<ID3D11DeviceContext> context;
    ComPtr<IDXGIOutputDuplication> screen;
    RECT place{};
    /// The last frame of the whole screen: a frame is given out once, and two look.
    ComPtr<ID3D11Texture2D> whole;
    /// How many frames came, and when this duplicate was opened.
    uint32_t frame = 0;
    /// The film, with every half of its size below it, and the half that leaves the card.
    ComPtr<ID3D11Texture2D> film, little;
    ComPtr<ID3D11ShaderResourceView> view;
    UINT w = 0, h = 0, level = 0;
    /// Her lens: the piece she shows, on its way out of the card, and the frame it is of.
    ComPtr<ID3D11Texture2D> piece;
    UINT piece_w = 0, piece_h = 0;
};

/// One for all who look: Windows gives a program few of these.
std::mutex turn;
Eye* eye = nullptr;

void shut() { delete eye; eye = nullptr; }

bool open(int32_t x, int32_t y) {
    ComPtr<IDXGIFactory1> factory;
    if (FAILED(CreateDXGIFactory1(IID_PPV_ARGS(&factory)))) return false;
    ComPtr<IDXGIAdapter1> card;
    for (UINT i = 0; factory->EnumAdapters1(i, &card) == S_OK; i++, card.Reset()) {
        ComPtr<IDXGIOutput> output;
        for (UINT k = 0; card->EnumOutputs(k, &output) == S_OK; k++, output.Reset()) {
            DXGI_OUTPUT_DESC d;
            if (FAILED(output->GetDesc(&d)) || !PtInRect(&d.DesktopCoordinates, {x, y})) continue;
            // A screen on its side comes lying down: GDI knows better.
            if (d.Rotation > DXGI_MODE_ROTATION_IDENTITY) return false;
            ComPtr<IDXGIOutput1> whole;
            if (FAILED(output.As(&whole))) return false;
            if (FAILED(D3D11CreateDevice(card.Get(), D3D_DRIVER_TYPE_UNKNOWN, nullptr, D3D11_CREATE_DEVICE_BGRA_SUPPORT, nullptr, 0, D3D11_SDK_VERSION, &eye->device, nullptr, &eye->context))) return false;
            ComPtr<IDXGIDevice> behind;
            // What she draws goes first.
            if (SUCCEEDED(eye->device.As(&behind))) behind->SetGPUThreadPriority(-2);
            if (FAILED(whole->DuplicateOutput(eye->device.Get(), &eye->screen))) return false;
            eye->place = d.DesktopCoordinates;
            D3D11_TEXTURE2D_DESC all{(UINT)(d.DesktopCoordinates.right - d.DesktopCoordinates.left), (UINT)(d.DesktopCoordinates.bottom - d.DesktopCoordinates.top), 1, 1, DXGI_FORMAT_B8G8R8A8_UNORM, {1, 0}, D3D11_USAGE_DEFAULT, 0, 0, 0};
            if (FAILED(eye->device->CreateTexture2D(&all, nullptr, &eye->whole))) return false;
            return true;
        }
    }
    return false;
}

bool room(UINT w, UINT h, UINT to_w, UINT to_h) {
    UINT level = 0;
    while ((w >> (level + 1)) >= to_w && (h >> (level + 1)) >= to_h) level++;
    if (eye->film && eye->w == w && eye->h == h && eye->level == level) return true;
    eye->film.Reset(); eye->little.Reset(); eye->view.Reset();
    D3D11_TEXTURE2D_DESC d{w, h, level + 1, 1, DXGI_FORMAT_B8G8R8A8_UNORM, {1, 0}, D3D11_USAGE_DEFAULT, D3D11_BIND_SHADER_RESOURCE | D3D11_BIND_RENDER_TARGET, 0, D3D11_RESOURCE_MISC_GENERATE_MIPS};
    if (FAILED(eye->device->CreateTexture2D(&d, nullptr, &eye->film)) || FAILED(eye->device->CreateShaderResourceView(eye->film.Get(), nullptr, &eye->view))) { eye->film.Reset(); return false; }
    D3D11_TEXTURE2D_DESC s{std::max(w >> level, 1u), std::max(h >> level, 1u), 1, 1, DXGI_FORMAT_B8G8R8A8_UNORM, {1, 0}, D3D11_USAGE_STAGING, 0, D3D11_CPU_ACCESS_READ, 0};
    if (FAILED(eye->device->CreateTexture2D(&s, nullptr, &eye->little))) { eye->film.Reset(); return false; }
    eye->w = w; eye->h = h; eye->level = level;
    return true;
}

/// The duplicate of the screen at that point, with its last frame taken in: waits `ms` for the first one only. False when
/// there is none to be had.
bool fresh(int32_t x, int32_t y, UINT ms) {
    if (eye && !PtInRect(&eye->place, {x, y})) shut();
    if (!eye) { eye = new Eye; if (!open(x, y)) { shut(); return false; } }
    DXGI_OUTDUPL_FRAME_INFO info;
    ComPtr<IDXGIResource> frame;
    HRESULT r = eye->screen->AcquireNextFrame(eye->frame ? 0 : ms, &info, &frame);
    if (r == S_OK) {
        ComPtr<ID3D11Texture2D> now;
        // A frame of the pointer alone has no new picture.
        if ((info.LastPresentTime.QuadPart || !eye->frame) && SUCCEEDED(frame.As(&now))) {
            eye->context->CopyResource(eye->whole.Get(), now.Get());
            eye->frame++;
        }
        eye->screen->ReleaseFrame();
    } else if (r != DXGI_ERROR_WAIT_TIMEOUT) { shut(); return false; }   // another desktop, another mode: it opens again
    return true;
}

}

extern "C" {

void rk_screen_close(void) { std::lock_guard<std::mutex> mine(turn); shut(); }

/// That part of the screen in `to_w` by `to_h` points of red, green and blue. 0 when the card will not: then it is for GDI.
int32_t rk_screen_look(int32_t x, int32_t y, int32_t w, int32_t h, int32_t to_w, int32_t to_h, uint8_t* out, size_t size) {
    if (w <= 0 || h <= 0 || to_w <= 0 || to_h <= 0 || size < (size_t)to_w * to_h * 3) return 0;
    std::lock_guard<std::mutex> mine(turn);
    if (!fresh(x + w / 2, y + h / 2, 100) || !eye->frame) return 0;
    const RECT& s = eye->place;
    D3D11_BOX box{(UINT)std::max<LONG>(x - s.left, 0), (UINT)std::max<LONG>(y - s.top, 0), 0, (UINT)std::min<LONG>(x + w, s.right) - s.left, (UINT)std::min<LONG>(y + h, s.bottom) - s.top, 1};
    if (box.right <= box.left || box.bottom <= box.top || !room(box.right - box.left, box.bottom - box.top, to_w, to_h)) return 0;
    eye->context->CopySubresourceRegion(eye->film.Get(), 0, 0, 0, 0, eye->whole.Get(), 0, &box);
    eye->context->GenerateMips(eye->view.Get());
    eye->context->CopySubresourceRegion(eye->little.Get(), 0, 0, 0, 0, eye->film.Get(), eye->level, nullptr);
    eye->context->Flush();
    HRESULT r = S_OK;
    D3D11_MAPPED_SUBRESOURCE m;
    // It sleeps for the card instead of spinning on it.
    for (int i = 0; (r = eye->context->Map(eye->little.Get(), 0, D3D11_MAP_READ, D3D11_MAP_FLAG_DO_NOT_WAIT, &m)) == DXGI_ERROR_WAS_STILL_DRAWING && i < 100; i++) Sleep(1);
    if (FAILED(r)) { shut(); return 0; }
    const UINT fw = std::max(eye->w >> eye->level, 1u), fh = std::max(eye->h >> eye->level, 1u);
    for (int32_t j = 0; j < to_h; j++) {
        const uint8_t* row = (const uint8_t*)m.pData + (size_t)(j * fh / to_h) * m.RowPitch;
        for (int32_t i = 0; i < to_w; i++, out += 3) { const uint8_t* p = row + (size_t)(i * fw / to_w) * 4; out[0] = p[2]; out[1] = p[1]; out[2] = p[0]; }
    }
    eye->context->Unmap(eye->little.Get(), 0);
    return 1;
}

/// That piece of the screen at its own size, blue green red and alpha, for her lens and for what her marks stand on.
/// 0: not now; 1: as at the last call, for who has it still (`have`), and `out` is left as it was; 2: copied.
int32_t rk_screen_pixels(int32_t x, int32_t y, int32_t w, int32_t h, int32_t have, uint8_t* out, size_t size) {
    static RECT was{};
    static uint32_t was_frame = 0;
    if (w <= 0 || h <= 0 || size < (size_t)w * h * 4) return 0;
    std::unique_lock<std::mutex> mine(turn, std::try_to_lock);
    if (!mine.owns_lock()) return 0;
    if (!fresh(x + w / 2, y + h / 2, 0) || !eye->frame) return 0;
    const RECT& s = eye->place;
    if (x < s.left || y < s.top || x + w > s.right || y + h > s.bottom) return 0;
    RECT now{x, y, x + w, y + h};
    if (have && was_frame == eye->frame && EqualRect(&was, &now)) return 1;
    if (!eye->piece || eye->piece_w != (UINT)w || eye->piece_h != (UINT)h) {
        D3D11_TEXTURE2D_DESC d{(UINT)w, (UINT)h, 1, 1, DXGI_FORMAT_B8G8R8A8_UNORM, {1, 0}, D3D11_USAGE_STAGING, 0, D3D11_CPU_ACCESS_READ, 0};
        eye->piece.Reset();
        if (FAILED(eye->device->CreateTexture2D(&d, nullptr, &eye->piece))) return 0;
        eye->piece_w = w; eye->piece_h = h;
    }
    D3D11_BOX box{(UINT)(x - s.left), (UINT)(y - s.top), 0, (UINT)(x + w - s.left), (UINT)(y + h - s.top), 1};
    eye->context->CopySubresourceRegion(eye->piece.Get(), 0, 0, 0, 0, eye->whole.Get(), 0, &box);
    eye->context->Flush();
    D3D11_MAPPED_SUBRESOURCE m;
    HRESULT r = eye->context->Map(eye->piece.Get(), 0, D3D11_MAP_READ, D3D11_MAP_FLAG_DO_NOT_WAIT, &m);
    // Most often it is there at once; a card that is busy with her is not waited for past a few milliseconds.
    for (int i = 0; r == DXGI_ERROR_WAS_STILL_DRAWING && i < 3; i++) { Sleep(1); r = eye->context->Map(eye->piece.Get(), 0, D3D11_MAP_READ, D3D11_MAP_FLAG_DO_NOT_WAIT, &m); }
    if (r == DXGI_ERROR_WAS_STILL_DRAWING) return 0;
    if (FAILED(r)) { shut(); return 0; }
    for (int32_t j = 0; j < h; j++) memcpy(out + (size_t)j * w * 4, (const uint8_t*)m.pData + (size_t)j * m.RowPitch, (size_t)w * 4);
    eye->context->Unmap(eye->piece.Get(), 0);
    was = now; was_frame = eye->frame;
    return 2;
}

}
