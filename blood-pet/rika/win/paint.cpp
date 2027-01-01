// Texts, boxes and marks into a picture in memory (Direct2D without the GPU, DirectWrite), and the window of the card,
// which shows such a picture. Nothing here decides anything.
#include <windows.h>
#include <windowsx.h>
#include <d2d1_1.h>
#include <dwrite_3.h>
#include <wincodec.h>
#include <shellapi.h>
#include <immintrin.h>
#include <math.h>
#include <string.h>
#include <list>
#include <string>
#include <unordered_map>
#include <vector>
#include <wrl/client.h>
#include "rk_utf.h"
using Microsoft::WRL::ComPtr;

static const uint8_t REGULAR[] = {
#embed "fonts/Inter-Regular.ttf"
};
static const uint8_t MEDIUM[] = {
#embed "fonts/Inter-Medium.ttf"
};
static const uint8_t SEMIBOLD[] = {
#embed "fonts/Inter-SemiBold.ttf"
};

static const uint8_t MONO[] = {
#embed "fonts/JetBrainsMono-Medium.ttf"
};
static const uint8_t MONO_BOLD[] = {
#embed "fonts/JetBrainsMono-Bold.ttf"
};

static const uint8_t ICON[] = {
#embed "pi-avatar-32.png"
};

static ComPtr<ID2D1Factory> d2d;
static ComPtr<IDWriteFactory5> dw;
static ComPtr<IDWriteFontCollection1> fonts;
static ComPtr<IWICImagingFactory> wic;
static ComPtr<IWICBitmap> page;
static ComPtr<ID2D1RenderTarget> rt;
static ComPtr<ID2D1SolidColorBrush> solid_brush;
static ComPtr<ID2D1StrokeStyle> round_;
static ComPtr<IDWriteRenderingParams> even;
static int have_w, have_h, W, H;
static float S = 1;
static uint8_t encode[4097];

static constexpr size_t FORMAT_CACHE_CAP = 64;
static constexpr size_t LAYOUT_CACHE_CAP = 128;

static uint32_t fbits(float v) {
    if (v == 0.0f) v = 0.0f;
    uint32_t u = 0;
    memcpy(&u, &v, sizeof u);
    return u;
}

struct FormatKey {
    bool mono;
    DWRITE_FONT_WEIGHT weight;
    uint32_t size_bits;
    bool wrap;
    uint32_t lines;
    bool operator==(const FormatKey &o) const {
        return mono == o.mono && weight == o.weight && size_bits == o.size_bits && wrap == o.wrap && lines == o.lines;
    }
};

struct LayoutKey {
    std::string utf8;
    FormatKey fmt;
    uint32_t room_bits;
    uint32_t align;
    bool operator==(const LayoutKey &o) const {
        return align == o.align && room_bits == o.room_bits && fmt == o.fmt && utf8 == o.utf8;
    }
};

struct LayoutKeyHash {
    size_t operator()(const LayoutKey &k) const noexcept {
        size_t h = std::hash<std::string>{}(k.utf8);
        auto mix = [&](size_t v) { h ^= v + 0x9e3779b97f4a7c15ull + (h << 6) + (h >> 2); };
        mix((size_t)k.fmt.mono);
        mix((size_t)k.fmt.weight);
        mix((size_t)k.fmt.size_bits);
        mix((size_t)k.fmt.wrap);
        mix((size_t)k.fmt.lines);
        mix((size_t)k.room_bits);
        mix((size_t)k.align);
        return h;
    }
};

struct FormatEntry {
    FormatKey key;
    ComPtr<IDWriteTextFormat> fmt;
};

struct LayoutEntry {
    LayoutKey key;
    ComPtr<IDWriteTextLayout> layout;
    DWRITE_TEXT_METRICS metrics;
};

static std::vector<FormatEntry> format_cache;
static std::list<LayoutEntry> layout_lru;
static std::unordered_map<LayoutKey, std::list<LayoutEntry>::iterator, LayoutKeyHash> layout_map;

static void clear_text_caches() {
    layout_map.clear();
    layout_lru.clear();
    format_cache.clear();
}

static void drop_rt() {
    solid_brush.Reset();
    rt.Reset();
    page.Reset();
    have_w = 0;
    have_h = 0;
}

static bool ready() {
    if (fonts) return true;
    clear_text_caches();
    CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    if (FAILED(CoCreateInstance(CLSID_WICImagingFactory2, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&wic)))) return false;
    if (FAILED(D2D1CreateFactory(D2D1_FACTORY_TYPE_SINGLE_THREADED, d2d.GetAddressOf()))) return false;
    if (FAILED(DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED, __uuidof(IDWriteFactory5), (IUnknown **)dw.GetAddressOf()))) return false;
    ComPtr<IDWriteInMemoryFontFileLoader> loader; ComPtr<IDWriteFontSetBuilder1> set;
    dw->CreateInMemoryFontFileLoader(&loader); dw->RegisterFontFileLoader(loader.Get()); dw->CreateFontSetBuilder(&set);
    struct { const uint8_t *p; uint32_t n; } all[] = {{REGULAR, sizeof REGULAR}, {MEDIUM, sizeof MEDIUM}, {SEMIBOLD, sizeof SEMIBOLD}, {MONO, sizeof MONO}, {MONO_BOLD, sizeof MONO_BOLD}};
    for (auto &f : all) { ComPtr<IDWriteFontFile> file; if (SUCCEEDED(loader->CreateInMemoryFontFileReference(dw.Get(), f.p, f.n, nullptr, &file))) set->AddFontFile(file.Get()); }
    ComPtr<IDWriteFontSet> made; set->CreateFontSet(&made); dw->CreateFontCollectionFromFontSet(made.Get(), &fonts);
    D2D1_STROKE_STYLE_PROPERTIES sp = D2D1::StrokeStyleProperties(D2D1_CAP_STYLE_ROUND, D2D1_CAP_STYLE_ROUND, D2D1_CAP_STYLE_ROUND, D2D1_LINE_JOIN_ROUND);
    d2d->CreateStrokeStyle(sp, nullptr, 0, &round_);
    // The page is linear light: Windows must draw the letters as any other shape, not thicker or thinner to make up for a screen.
    dw->CreateCustomRenderingParams(1.0f, 0.0f, 0.0f, DWRITE_PIXEL_GEOMETRY_FLAT, DWRITE_RENDERING_MODE_OUTLINE, &even);
    for (int i = 0; i <= 4096; i++) { float x = i / 4096.f; encode[i] = (uint8_t)((x <= 0.0031308f ? x * 12.92f : 1.055f * powf(x, 1 / 2.4f) - 0.055f) * 255 + 0.5f); }
    return fonts != nullptr;
}
// Every value here is linear light and so is the page: that is how the pet and the card have always mixed their colours.
static D2D1_COLOR_F ink(const float *c) { return D2D1::ColorF(c[0], c[1], c[2], c[3]); }

static ID2D1SolidColorBrush *solid(const float *c) {
    if (!rt) return nullptr;
    if (!solid_brush) { if (FAILED(rt->CreateSolidColorBrush(ink(c), &solid_brush))) return nullptr; }
    else solid_brush->SetColor(ink(c));
    return solid_brush.Get();
}

static ComPtr<IDWriteTextFormat> get_format(const FormatKey &key, float size) {
    for (size_t i = 0; i < format_cache.size(); i++) {
        if (format_cache[i].key == key) {
            if (i + 1 < format_cache.size()) {
                FormatEntry e = std::move(format_cache[i]);
                format_cache.erase(format_cache.begin() + (ptrdiff_t)i);
                format_cache.push_back(std::move(e));
            }
            return format_cache.back().fmt;
        }
    }
    ComPtr<IDWriteTextFormat> f;
    if (!ready() || FAILED(dw->CreateTextFormat(key.mono ? L"JetBrains Mono" : L"Inter", fonts.Get(), key.weight, DWRITE_FONT_STYLE_NORMAL, DWRITE_FONT_STRETCH_NORMAL, size, L"pt-BR", &f))) return f;
    f->SetWordWrapping(key.wrap ? DWRITE_WORD_WRAPPING_WRAP : DWRITE_WORD_WRAPPING_NO_WRAP);
    f->SetLineSpacing(DWRITE_LINE_SPACING_METHOD_UNIFORM, size * 1.25f, size * 0.98877f);
    if (!key.wrap && key.lines) { DWRITE_TRIMMING tr = {DWRITE_TRIMMING_GRANULARITY_CHARACTER}; ComPtr<IDWriteInlineObject> dots; dw->CreateEllipsisTrimmingSign(f.Get(), &dots); f->SetTrimming(&tr, dots.Get()); }
    if (format_cache.size() >= FORMAT_CACHE_CAP) format_cache.erase(format_cache.begin());
    format_cache.push_back(FormatEntry{key, f});
    return f;
}

// `weight` over 1000: that much less, in the typewriter face.
// One text at one style. Lines are 1.25 sizes high. `lines` 0: as many as it takes; else the last one ends in "…".
static const LayoutEntry *lay(const uint8_t *t, size_t n, float size, float weight, float room, bool wrap, uint32_t lines, uint32_t align) {
    bool mono = weight > 1000; if (mono) weight -= 1000;
    auto w = mono ? (weight < 600 ? DWRITE_FONT_WEIGHT_MEDIUM : DWRITE_FONT_WEIGHT_BOLD) : weight < 450 ? DWRITE_FONT_WEIGHT_REGULAR : weight < 550 ? DWRITE_FONT_WEIGHT_MEDIUM : DWRITE_FONT_WEIGHT_SEMI_BOLD;
    FormatKey fk = {mono, w, fbits(size), wrap, lines};
    LayoutKey lk = {std::string((const char *)t, n), fk, fbits(room), align ? 1u : 0u};
    auto it = layout_map.find(lk);
    if (it != layout_map.end()) {
        layout_lru.splice(layout_lru.begin(), layout_lru, it->second);
        return &(*it->second);
    }
    auto f = get_format(fk, size); if (!f) return nullptr;
    std::wstring wide = rk_utf8_to_wstring(t, n);
    ComPtr<IDWriteTextLayout> l;
    dw->CreateTextLayout(wide.data(), (UINT32)wide.size(), f.Get(), room, 1e6f, &l);
    if (l && wrap && lines) {
        UINT32 count = 0; l->GetLineMetrics(nullptr, 0, &count);
        if (count > lines) {
            std::vector<DWRITE_LINE_METRICS> m(count); l->GetLineMetrics(m.data(), count, &count); UINT32 cut = 0; for (uint32_t i = 0; i < lines; i++) cut += m[i].length;
            std::wstring s = wide.substr(0, cut);
            for (;;) { while (!s.empty() && (s.back() == L' ' || s.back() == L'\n')) s.pop_back(); ComPtr<IDWriteTextLayout> c; std::wstring e = s + L"…"; dw->CreateTextLayout(e.data(), (UINT32)e.size(), f.Get(), room, 1e6f, &c); UINT32 k = 0; if (c) c->GetLineMetrics(nullptr, 0, &k); if (!c || k <= lines || s.empty()) { l = std::move(c); break; } s.pop_back(); }
        }
    }
    if (!l) return nullptr;
    if (lk.align) l->SetTextAlignment(DWRITE_TEXT_ALIGNMENT_CENTER);
    DWRITE_TEXT_METRICS metrics = {};
    l->GetMetrics(&metrics);
    if (layout_lru.size() >= LAYOUT_CACHE_CAP) {
        layout_map.erase(layout_lru.back().key);
        layout_lru.pop_back();
    }
    layout_lru.push_front(LayoutEntry{std::move(lk), std::move(l), metrics});
    layout_map.emplace(layout_lru.front().key, layout_lru.begin());
    return &layout_lru.front();
}

struct Pen final : IDWriteTextRenderer {
    ID2D1Brush *b;
    explicit Pen(ID2D1Brush *b) : b(b) {}
    HRESULT __stdcall QueryInterface(REFIID i, void **o) noexcept override { if (i == __uuidof(IUnknown) || i == __uuidof(IDWritePixelSnapping) || i == __uuidof(IDWriteTextRenderer)) { *o = this; return S_OK; } *o = nullptr; return E_NOINTERFACE; }
    ULONG __stdcall AddRef() noexcept override { return 1; }
    ULONG __stdcall Release() noexcept override { return 1; }
    HRESULT __stdcall IsPixelSnappingDisabled(void *, BOOL *o) noexcept override { *o = TRUE; return S_OK; }
    HRESULT __stdcall GetCurrentTransform(void *, DWRITE_MATRIX *m) noexcept override { *m = {S, 0, 0, S, 0, 0}; return S_OK; }
    HRESULT __stdcall GetPixelsPerDip(void *, FLOAT *o) noexcept override { *o = 1; return S_OK; }
    HRESULT __stdcall DrawGlyphRun(void *, FLOAT x, FLOAT y, DWRITE_MEASURING_MODE m, const DWRITE_GLYPH_RUN *r, const DWRITE_GLYPH_RUN_DESCRIPTION *, IUnknown *) noexcept override {
        // On a whole pixel, with the height of the letters over and under the line in whole pixels too.
        float z = r->fontEmSize * S, over = floorf(0.96875f * z + 0.5f), under = floorf(0.24121f * z + 0.5f), py = floorf(y * S - 0.98877f * z + over + (1.25f * z - over - under) / 2);
        rt->DrawGlyphRun(D2D1::Point2F(x, py / S), r, b, m); return S_OK; }
    HRESULT __stdcall DrawUnderline(void *, FLOAT, FLOAT, const DWRITE_UNDERLINE *, IUnknown *) noexcept override { return S_OK; }
    HRESULT __stdcall DrawStrikethrough(void *, FLOAT, FLOAT, const DWRITE_STRIKETHROUGH *, IUnknown *) noexcept override { return S_OK; }
    HRESULT __stdcall DrawInlineObject(void *c, FLOAT x, FLOAT y, IDWriteInlineObject *o, BOOL side, BOOL rtl, IUnknown *e) noexcept override { return o->Draw(c, this, x, y, side, rtl, e); }
};

extern "C" {
/// Width, height and number of lines, in points.
int32_t rk_paint_measure(const uint8_t *t, size_t n, float size, float weight, float room, uint32_t wrap, uint32_t lines, float *out) {
    const LayoutEntry *e = lay(t, n, size, weight, room, wrap != 0, lines, 0); if (!e) return 0;
    out[0] = ceilf(e->metrics.widthIncludingTrailingWhitespace * 4) / 4; out[1] = e->metrics.lineCount * size * 1.25f; out[2] = (float)e->metrics.lineCount; return 1;
}

/// A new, clear picture of `w` by `h` pixels.
int32_t rk_paint_begin(int32_t w, int32_t h, float scale) {
    if (!ready() || w <= 0 || h <= 0) return 0;
    if (w > have_w || h > have_h || !rt) {
        drop_rt(); have_w = w; have_h = h; if (FAILED(wic->CreateBitmap(w, h, GUID_WICPixelFormat64bppPRGBAHalf, WICBitmapCacheOnLoad, &page))) { have_w = have_h = 0; return 0; }
        D2D1_RENDER_TARGET_PROPERTIES p = D2D1::RenderTargetProperties(D2D1_RENDER_TARGET_TYPE_SOFTWARE, D2D1::PixelFormat(DXGI_FORMAT_R16G16B16A16_FLOAT, D2D1_ALPHA_MODE_PREMULTIPLIED), 96, 96);
        if (FAILED(d2d->CreateWicBitmapRenderTarget(page.Get(), p, &rt))) { drop_rt(); return 0; }
    }
    W = w; H = h; S = scale;
    rt->BeginDraw(); rt->SetTransform(D2D1::Matrix3x2F::Identity()); rt->PushAxisAlignedClip(D2D1::RectF(0, 0, (float)w, (float)h), D2D1_ANTIALIAS_MODE_ALIASED); rt->Clear(D2D1::ColorF(0, 0)); rt->PopAxisAlignedClip();
    rt->SetTransform(D2D1::Matrix3x2F::Scale(S, S)); rt->SetTextAntialiasMode(D2D1_TEXT_ANTIALIAS_MODE_GRAYSCALE); rt->SetTextRenderingParams(even.Get()); return 1;
}

// Uneven all around, most at its two ends, and always the same for the same place in the same box.
static void brush(float x, float y, float w, float h, float rough, ID2D1Brush *b) {
    ComPtr<ID2D1PathGeometry> g; ComPtr<ID2D1GeometrySink> s; d2d->CreatePathGeometry(&g); g->Open(&s); uint32_t k = (uint32_t)(w * 7 + h * 131);
    auto off = [&](float most) { k = k * 1664525u + 1013904223u; return ((k >> 12) / 1048575.f - 0.5f) * 2 * most; };
    s->BeginFigure(D2D1::Point2F(x + off(rough), y + off(rough * 0.3f)), D2D1_FIGURE_BEGIN_FILLED);
    float step = 7; for (float i = step; i < w - 2; i += step) s->AddLine(D2D1::Point2F(x + i, y + off(rough * 0.28f)));
    for (float i = 0; i < h; i += 2.6f) s->AddLine(D2D1::Point2F(x + w + off(rough), y + i));
    for (float i = w - 2; i > 2; i -= step) s->AddLine(D2D1::Point2F(x + i, y + h + off(rough * 0.28f)));
    for (float i = h; i > 0; i -= 2.6f) s->AddLine(D2D1::Point2F(x + off(rough), y + i));
    s->EndFigure(D2D1_FIGURE_END_CLOSED); s->Close(); rt->FillGeometry(g.Get(), b);
}
int32_t rk_paint_box(float x, float y, float w, float h, float r, const float *fill, float edge, const float *line) {
    if (r < 0) { ID2D1SolidColorBrush *b = solid(fill); if (!b) return 0; brush(x, y, w, h, -r, b); return 1; }
    r = fminf(r, fminf(w, h) / 2);
    if (fill[3] > 0) { ID2D1SolidColorBrush *b = solid(fill); if (!b) return 0; rt->FillRoundedRectangle(D2D1::RoundedRect(D2D1::RectF(x, y, x + w, y + h), r, r), b); }
    // Inside the box, as its padding expects.
    if (edge > 0 && line[3] > 0) { float e = edge / 2; ID2D1SolidColorBrush *b = solid(line); if (!b) return 0; rt->DrawRoundedRectangle(D2D1::RoundedRect(D2D1::RectF(x + e, y + e, x + w - e, y + h - e), fmaxf(r - e, 0), fmaxf(r - e, 0)), b, edge); }
    return 1;
}
/// What falls under a box: `down` lower, `blur` is two sigmas. Comes before the box.
int32_t rk_paint_shadow(float x, float y, float w, float h, float r, float down, float blur, const float *c) {
    float s = blur / 2 * S, bx = (x + w / 2) * S, by = (y + down + h / 2) * S, hw = w / 2 * S, hh = h / 2 * S, rr = fminf(r * S, fminf(hw, hh)), far_ = s * 3;
    int x0 = (int)fmaxf(bx - hw - far_, 0), x1 = (int)fminf(bx + hw + far_ + 1, (float)W), y0 = (int)fmaxf(by - hh - far_, 0), y1 = (int)fminf(by + hh + far_ + 1, (float)H);
    std::vector<uint8_t> px((size_t)(x1 > x0 ? x1 - x0 : 0) * (y1 > y0 ? y1 - y0 : 0)); if (px.empty()) return 1; size_t k = 0;
    for (int j = y0; j < y1; j++) for (int i = x0; i < x1; i++, k++) {
        float qx = fabsf(i + 0.5f - bx) - hw + rr, qy = fabsf(j + 0.5f - by) - hh + rr, d = hypotf(fmaxf(qx, 0), fmaxf(qy, 0)) + fminf(fmaxf(qx, qy), 0) - rr;
        px[k] = (uint8_t)(127.5f * erfcf(d / (s * 1.41421356f)) + 0.5f);
    }
    ComPtr<ID2D1Bitmap> bm; auto p = D2D1::BitmapProperties(D2D1::PixelFormat(DXGI_FORMAT_A8_UNORM, D2D1_ALPHA_MODE_PREMULTIPLIED));
    if (FAILED(rt->CreateBitmap(D2D1::SizeU(x1 - x0, y1 - y0), px.data(), x1 - x0, p, &bm))) return 0;
    ID2D1SolidColorBrush *b = solid(c); if (!b) return 0; rt->SetAntialiasMode(D2D1_ANTIALIAS_MODE_ALIASED); rt->FillOpacityMask(bm.Get(), b, D2D1_OPACITY_MASK_CONTENT_GRAPHICS, D2D1::RectF(x0 / S, y0 / S, x1 / S, y1 / S), D2D1::RectF(0, 0, (float)(x1 - x0), (float)(y1 - y0))); rt->SetAntialiasMode(D2D1_ANTIALIAS_MODE_PER_PRIMITIVE);
    return 1;
}
/// `align` 0 left, 1 middle. In the room `w` wide.
int32_t rk_paint_text(float x, float y, float w, const uint8_t *t, size_t n, float size, float weight, uint32_t wrap, uint32_t lines, uint32_t align, const float *c) {
    const LayoutEntry *e = lay(t, n, size, weight, w, wrap != 0, lines, align); if (!e) return 0;
    ID2D1SolidColorBrush *b = solid(c); if (!b) return 0; Pen pen(b); return SUCCEEDED(e->layout->Draw(nullptr, &pen, x, y));
}
/// A line through `n / 2` points with round ends.
int32_t rk_paint_line(const float *p, size_t n, float width, const float *c) {
    ComPtr<ID2D1PathGeometry> g; ComPtr<ID2D1GeometrySink> s; d2d->CreatePathGeometry(&g); g->Open(&s);
    s->BeginFigure(D2D1::Point2F(p[0], p[1]), D2D1_FIGURE_BEGIN_HOLLOW); for (size_t i = 2; i + 1 < n; i += 2) s->AddLine(D2D1::Point2F(p[i], p[i + 1])); s->EndFigure(D2D1_FIGURE_END_OPEN); s->Close();
    ID2D1SolidColorBrush *b = solid(c); if (!b) return 0; rt->DrawGeometry(g.Get(), b, width, round_.Get()); return 1;
}
int32_t rk_paint_clip(float x, float y, float w, float h) { rt->PushAxisAlignedClip(D2D1::RectF(x, y, x + w, y + h), D2D1_ANTIALIAS_MODE_PER_PRIMITIVE); return 1; }
int32_t rk_paint_unclip(void) { rt->PopAxisAlignedClip(); return 1; }

__attribute__((target("f16c"))) static bool taken(uint8_t *out, int stride) {
    if (FAILED(rt->EndDraw())) { drop_rt(); clear_text_caches(); return false; }
    ComPtr<IWICBitmapLock> l; WICRect r = {0, 0, W, H}; UINT st = 0, n = 0; BYTE *p = nullptr; if (FAILED(page->Lock(&r, WICBitmapLockRead, &l))) return false; l->GetStride(&st); l->GetDataPointer(&n, &p);
    const __m128 top = _mm_set1_ps(4096), one = _mm_set1_ps(1), zero = _mm_setzero_ps();
    for (int y = 0; y < H; y++) {
        const uint64_t *s = (const uint64_t *)(p + (size_t)y * st); uint8_t *d = out + (size_t)y * stride;
        for (int x = 0; x < W; x++, d += 4) {
            if (!s[x]) { memset(d, 0, 4); continue; }
            __m128 v = _mm_min_ps(_mm_max_ps(_mm_cvtph_ps(_mm_cvtsi64_si128((long long)s[x])), zero), one); alignas(16) int q[4]; _mm_store_si128((__m128i *)q, _mm_cvtps_epi32(_mm_mul_ps(v, top)));
            d[0] = encode[q[2]]; d[1] = encode[q[1]]; d[2] = encode[q[0]]; d[3] = (uint8_t)((q[3] * 255 + 2048) >> 12);
        }
    }
    return true;
}
/// Done. The pixels, `w * h * 4` bytes of blue, green, red and alpha: multiplied by it in linear light, then encoded, as the GPU leaves its own.
int32_t rk_paint_end(uint8_t *out, size_t n) { return n >= (size_t)W * H * 4 && taken(out, W * 4); }
/// Such pixels, into a file.
int32_t rk_paint_png(const uint8_t *path, size_t n, int32_t w, int32_t h, const uint8_t *px, size_t bytes) {
    if (!ready() || bytes < (size_t)w * h * 4) return 0; std::vector<uint8_t> s(px, px + (size_t)w * h * 4);
    auto lin = [](float x) { return x <= 0.04045f ? x / 12.92f : powf((x + 0.055f) / 1.055f, 2.4f); };
    for (size_t i = 0; i < s.size(); i += 4) { int a = s[i + 3]; if (a && a < 255) for (int k = 0; k < 3; k++) s[i + k] = encode[(int)(fminf(lin(s[i + k] / 255.f) * 255 / a, 1) * 4096 + 0.5f)]; }
    ComPtr<IWICStream> f; ComPtr<IWICBitmapEncoder> e; ComPtr<IWICBitmapFrameEncode> fr; GUID pf = GUID_WICPixelFormat32bppBGRA; wic->CreateStream(&f);
    if (FAILED(f->InitializeFromFilename(rk_utf8_to_wstring(path, n).c_str(), GENERIC_WRITE))) return 0; wic->CreateEncoder(GUID_ContainerFormatPng, nullptr, &e); e->Initialize(f.Get(), WICBitmapEncoderNoCache); e->CreateNewFrame(&fr, nullptr); fr->Initialize(nullptr);
    fr->SetSize(w, h); fr->SetPixelFormat(&pf); fr->WritePixels(h, w * 4, (UINT)s.size(), s.data()); fr->Commit(); return SUCCEEDED(e->Commit());
}
/// The picture of the notification area: 32 by 32, red, green, blue and alpha.
int32_t rk_paint_icon(uint8_t *out, size_t n) {
    ComPtr<IWICStream> f; ComPtr<IWICBitmapDecoder> d; ComPtr<IWICBitmapFrameDecode> fr; ComPtr<IWICBitmapSource> c; if (!ready() || n < 4096) return 0; wic->CreateStream(&f); f->InitializeFromMemory((BYTE *)ICON, sizeof ICON);
    if (FAILED(wic->CreateDecoderFromStream(f.Get(), nullptr, WICDecodeMetadataCacheOnLoad, &d)) || FAILED(d->GetFrame(0, &fr)) || FAILED(WICConvertBitmapSource(GUID_WICPixelFormat32bppRGBA, fr.Get(), &c))) return 0; return SUCCEEDED(c->CopyPixels(nullptr, 128, 4096, out));
}
/// Shows a folder of his in the Explorer.
int32_t rk_paint_folder(const uint8_t *path, size_t n) { std::wstring w = rk_utf8_to_wstring(path, n); for (auto &c : w) if (c == L'/') c = L'\\'; return (INT_PTR)ShellExecuteW(nullptr, L"explore", w.c_str(), nullptr, nullptr, SW_SHOWNORMAL) > 32; }
/// Where this program is.
int32_t rk_paint_self(uint8_t *out, size_t n) { wchar_t w[1024]; DWORD k = GetModuleFileNameW(nullptr, w, 1024); std::string s = rk_utf16_to_string(w, (int)k); if (s.size() > n) return 0; memcpy(out, s.data(), s.size()); return (int32_t)s.size(); }
/// Where in a line of text a point falls, and where a place in it is: for the field he types in. Places count UTF-8 bytes.
float rk_paint_caret(const uint8_t *t, size_t n, size_t at, float size, float weight) {
    const LayoutEntry *e = lay(t, n, size, weight, 1e6f, false, 0, 0); if (!e) return 0; UINT32 k = (UINT32)rk_utf8_to_wstring(t, at).size(); float x, y; DWRITE_HIT_TEST_METRICS m; e->layout->HitTestTextPosition(k, FALSE, &x, &y, &m); return x;
}
size_t rk_paint_place(const uint8_t *t, size_t n, float x, float size, float weight) {
    const LayoutEntry *e = lay(t, n, size, weight, 1e6f, false, 0, 0); if (!e) return 0; std::wstring w = rk_utf8_to_wstring(t, n); BOOL after, in; DWRITE_HIT_TEST_METRICS m; e->layout->HitTestPoint(x, 1, &after, &in, &m);
    size_t cut = (size_t)m.textPosition + (after ? (size_t)m.length : 0); if (cut > w.size()) cut = w.size(); return (size_t)rk_utf16_utf8_len(w.data(), (int)cut);
}

// ------------------------------------------------------------------------------------------------ the window of the card

struct Did { int32_t kind, x, y, key; }; // 1 press, 2 moved, 3 released, 4 wheel (key), 5 key, 6 letter (key), 7 left, 8 lost the keys, 9 he went to another program
static HWND card; static std::vector<Did> did; static bool inside; static HWND behind; static HCURSOR beam, hand, arrow; static int cursor_;
static LRESULT CALLBACK proc(HWND h, UINT m, WPARAM w, LPARAM l) {
    auto say = [&](int k, int key = 0) { did.push_back({k, GET_X_LPARAM(l), GET_Y_LPARAM(l), key}); };
    switch (m) {
    case WM_MOUSEACTIVATE: return MA_ACTIVATE;
    case WM_LBUTTONDOWN: SetCapture(h); say(1, GetKeyState(VK_SHIFT) < 0); return 0;
    case WM_LBUTTONUP: ReleaseCapture(); say(3); return 0;
    case WM_MOUSEMOVE: if (!inside) { inside = true; TRACKMOUSEEVENT t = {sizeof t, TME_LEAVE, h}; TrackMouseEvent(&t); } say(2, (w & MK_LBUTTON) != 0); return 0;
    case WM_MOUSELEAVE: inside = false; did.push_back({7}); return 0;
    case WM_MOUSEWHEEL: did.push_back({4, 0, 0, GET_WHEEL_DELTA_WPARAM(w)}); return 0;
    case WM_KEYDOWN:
    case WM_SYSKEYDOWN: {
        int mods = (GetKeyState(VK_MENU) < 0 ? 1 : 0) | (GetKeyState(VK_CONTROL) < 0 ? 2 : 0) | (GetKeyState(VK_SHIFT) < 0 ? 4 : 0) | ((GetKeyState(VK_LWIN) < 0 || GetKeyState(VK_RWIN) < 0) ? 8 : 0);
        // Use the same scan code in the key and text events, including repeats and surrogate pairs.
        const int scan = (l >> 16) & 0x1ff;
        did.push_back({5, mods, scan * 2 + (int)((l >> 30) & 1), (int)w});
        return 0;
    }
    case WM_SYSCHAR: return 0;
    case WM_CHAR: if (w >= 32 && w != 127) did.push_back({6, (int)((l >> 16) & 0x1ff), 0, (int)w}); return 0;
    case WM_KILLFOCUS: did.push_back({8}); return 0;
    case WM_SETCURSOR: SetCursor(cursor_ == 1 ? hand : cursor_ == 2 ? beam : arrow); return TRUE;
    }
    return DefWindowProcW(h, m, w, l);
}
static void made() {
    if (card) return; behind = GetForegroundWindow(); WNDCLASSW c = {0, proc, 0, 0, GetModuleHandleW(nullptr), nullptr, nullptr, nullptr, nullptr, L"rika-card"}; RegisterClassW(&c);
    arrow = LoadCursorW(nullptr, IDC_ARROW); hand = LoadCursorW(nullptr, IDC_HAND); beam = LoadCursorW(nullptr, IDC_IBEAM);
    card = CreateWindowExW(WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_TOOLWINDOW, c.lpszClassName, L"Rika", WS_POPUP, 0, 0, 10, 10, nullptr, nullptr, c.hInstance, nullptr);
}
/// The card in another place, as it is.
int32_t rk_card_move(int32_t x, int32_t y) { if (card) SetWindowPos(card, HWND_TOPMOST, x, y, 0, 0, SWP_NOSIZE | SWP_NOACTIVATE); return 1; }
/// The picture just drawn becomes the card, at `x, y` of the desktop. `keys`: he is about to type.
int32_t rk_card_show(int32_t x, int32_t y, uint32_t keys) {
    made(); HDC dc = CreateCompatibleDC(nullptr); BITMAPINFO bi = {{sizeof(BITMAPINFOHEADER), W, -H, 1, 32}}; uint8_t *bits = nullptr; HBITMAP dib = CreateDIBSection(dc, &bi, DIB_RGB_COLORS, (void **)&bits, nullptr, 0); HGDIOBJ old = SelectObject(dc, dib);
    bool ok = bits && taken(bits, W * 4);
    if (ok) { POINT at = {x, y}, from = {0, 0}; SIZE sz = {W, H}; BLENDFUNCTION bf = {AC_SRC_OVER, 0, 255, AC_SRC_ALPHA}; UpdateLayeredWindow(card, nullptr, &at, &sz, dc, &from, 0, &bf, ULW_ALPHA); }
    SelectObject(dc, old); DeleteObject(dib); DeleteDC(dc); if (!ok) return 0;
    if (!IsWindowVisible(card)) ShowWindow(card, SW_SHOWNOACTIVATE); if (keys) { SetForegroundWindow(card); SetFocus(card); if (GetForegroundWindow() == card) behind = nullptr; } return 1;
}
int32_t rk_card_hide(void) { if (card) { DestroyWindow(card); card = nullptr; } did.clear(); inside = false; return 1; }
int32_t rk_card_cursor(int32_t which) { cursor_ = which; return 1; }
/// What he did on it since the last time: four numbers each. How many.
int32_t rk_card_events(int32_t *out, size_t n) {
    // The card, she and the windows they open are this program's: what he uses next that is not one of them ends the card.
    // The program that was in front when it opened does not count until he was here. Between two windows there is a moment with none in front.
    if (HWND front = GetForegroundWindow()) { DWORD whose = 0; GetWindowThreadProcessId(front, &whose); bool ours = whose == GetCurrentProcessId(); if (ours) behind = nullptr; else if (front != behind) did.push_back({9}); }
    size_t k = did.size() < n / 4 ? did.size() : n / 4; memcpy(out, did.data(), k * sizeof(Did)); did.erase(did.begin(), did.begin() + k); return (int32_t)k; }
int64_t rk_card_paste(uint8_t *out, size_t n) {
    if (!OpenClipboard(card)) return 0; size_t k = 0; if (HANDLE h = GetClipboardData(CF_UNICODETEXT)) { if (auto p = (const wchar_t *)GlobalLock(h)) { std::string s = rk_utf16_z_to_string(p); k = s.size() < n ? s.size() : 0; memcpy(out, s.data(), k); GlobalUnlock(h); } } CloseClipboard(); return (int64_t)k;
}
int32_t rk_card_copy(const uint8_t *t, size_t n) {
    std::wstring w = rk_utf8_to_wstring(t, n); if (!OpenClipboard(card)) return 0; EmptyClipboard(); HGLOBAL g = GlobalAlloc(GMEM_MOVEABLE, (w.size() + 1) * 2); memcpy(GlobalLock(g), w.c_str(), (w.size() + 1) * 2); GlobalUnlock(g); SetClipboardData(CF_UNICODETEXT, g); CloseClipboard(); return 1;
}
}
