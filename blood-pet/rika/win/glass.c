// The panes she puts over the desktop: her marks and her lens. Each is a small layered window that lets every click
// through, takes no focus and is painted only when its picture changes. Nothing here decides anything: `mark.blood` does.
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <stdint.h>
#include <string.h>

enum { PANES = 16 };
static struct Pane { HWND h; HDC dc; HBITMAP bitmap; void *bits; int w, ht; uint64_t behind; } panes[PANES];

static void paper_drop(struct Pane *p) {
    if (p->dc) DeleteDC(p->dc);
    if (p->bitmap) DeleteObject(p->bitmap);
    p->dc = NULL; p->bitmap = NULL; p->bits = NULL; p->w = p->ht = 0;
}

/// Pane `i` at that place of the desktop with those pixels (blue, green, red and alpha, multiplied by it). `behind`: the
/// window it goes under, 0 for over everything. For the thread that pumps her messages.
int32_t rk_glass_put(uint32_t i, int32_t x, int32_t y, int32_t w, int32_t h, const uint8_t *px, size_t n, float alpha, uint64_t behind) {
    if (i >= PANES || w <= 0 || h <= 0 || n < (size_t)w * h * 4) return 0;
    struct Pane *p = &panes[i];
    int place = !p->h || p->behind != behind;
    if (!p->h) {
        WNDCLASSW wc = {.lpfnWndProc = DefWindowProcW, .hInstance = GetModuleHandleW(NULL), .lpszClassName = L"rika-pane"};
        RegisterClassW(&wc);
        p->h = CreateWindowExW(WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, wc.lpszClassName, L"", WS_POPUP, x, y, w, h, NULL, NULL, wc.hInstance, NULL);
        if (!p->h) return 0;
    }
    if (p->w != w || p->ht != h) {
        paper_drop(p);
        BITMAPINFO info = {.bmiHeader = {.biSize = sizeof info.bmiHeader, .biWidth = w, .biHeight = -h, .biPlanes = 1, .biBitCount = 32, .biCompression = BI_RGB}};
        p->dc = CreateCompatibleDC(NULL);
        p->bitmap = CreateDIBSection(p->dc, &info, DIB_RGB_COLORS, &p->bits, NULL, 0);
        if (!p->dc || !p->bitmap) { paper_drop(p); return 0; }
        SelectObject(p->dc, p->bitmap);
        p->w = w; p->ht = h;
    }
    memcpy(p->bits, px, (size_t)w * h * 4);
    POINT at = {x, y}, from = {0, 0};
    SIZE size = {w, h};
    float solid = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
    BLENDFUNCTION blend = {AC_SRC_OVER, 0, (BYTE)(solid * 255 + 0.5f), AC_SRC_ALPHA};
    if (!UpdateLayeredWindow(p->h, NULL, &at, &size, p->dc, &from, 0, &blend, ULW_ALPHA)) return 0;
    // A slot taken again may go on the other side of her.
    if (place) {
        p->behind = behind;
        SetWindowPos(p->h, behind ? (HWND)(uintptr_t)behind : HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW);
    }
    return 1;
}
void rk_glass_drop(uint32_t i) {
    if (i >= PANES || !panes[i].h) return;
    DestroyWindow(panes[i].h);
    paper_drop(&panes[i]);
    panes[i].h = NULL;
}

// Catmull-Rom a quarter of a point before and after the middle of a point, in 64ths so that a line of it fits in 16 bits:
// what twice as large asks, sharp.
static inline int clamp_to(int v, int most) { return v < 0 ? 0 : v > most ? most : v; }

/// A line of the screen twice as wide, in 64ths of a shade, four to a point.
static void wider(const uint8_t *src, int32_t sw, int16_t *to) {
    for (int x = 0; x < sw; x++, to += 8) {
        const uint8_t *a = src + (size_t)clamp_to(x - 2, sw - 1) * 4, *b = src + (size_t)clamp_to(x - 1, sw - 1) * 4, *c = src + (size_t)x * 4,
                      *d = src + (size_t)clamp_to(x + 1, sw - 1) * 4, *e = src + (size_t)clamp_to(x + 2, sw - 1) * 4;
        for (int k = 0; k < 4; k++) {
            to[k] = (int16_t)(-2 * a[k] + 15 * b[k] + 55 * c[k] - 4 * d[k]);
            to[k + 4] = (int16_t)(-4 * b[k] + 55 * c[k] + 15 * d[k] - 2 * e[k]);
        }
    }
}

/// That line so widened, from the four kept in `ring`: made once while the picture goes down.
static const int16_t *across(const uint8_t *src, int32_t sw, int y, int16_t *ring, int *held) {
    int16_t *to = ring + (size_t)(y & 3) * sw * 8;
    if (held[y & 3] != y) {
        wider(src + (size_t)y * sw * 4, sw, to);
        held[y & 3] = y;
    }
    return to;
}

/// Her lens: `rim` (a picture of `pw` by `pw`) with `src` twice as large in the circle of radius `r` around `cx, cy`, under it.
void rk_glass_magnify(const uint8_t *src, size_t sn, int32_t sw, int32_t sh, const uint8_t *rim, size_t rn, uint8_t *out, size_t on, int32_t pw, int32_t cx, int32_t cy, int32_t r) {
    if (sw <= 0 || sh <= 0 || pw <= 0 || sn < (size_t)sw * sh * 4 || rn < (size_t)pw * pw * 4 || on < (size_t)pw * pw * 4) return;
    memcpy(out, rim, (size_t)pw * pw * 4);
    // First across, a line at a time; then down, from four of those. They live only as long as this picture: nothing of
    // the screen stays with her once it is painted.
    size_t line = (size_t)sw * 8;
    int16_t *ring = __builtin_alloca(4 * line * sizeof *ring);
    int held[4] = {-1, -1, -1, -1};
    int ox = cx - sw, oy = cy - sh;
    for (int y = cy - r - 1 < 0 ? 0 : cy - r - 1; y < pw && y <= cy + r; y++) {
        float dy = y + 0.5f - cy;
        float span = (float)(r + 1) * (r + 1) - dy * dy;
        if (span <= 0) continue;
        int v = clamp_to(y - oy, 2 * sh - 1), row = v / 2 - 2 + (v & 1);
        const int16_t *l0 = across(src, sw, clamp_to(row, sh - 1), ring, held), *l1 = across(src, sw, clamp_to(row + 1, sh - 1), ring, held),
                      *l2 = across(src, sw, clamp_to(row + 2, sh - 1), ring, held), *l3 = across(src, sw, clamp_to(row + 3, sh - 1), ring, held);
        int w0 = v & 1 ? -4 : -2, w1 = v & 1 ? 55 : 15, w2 = v & 1 ? 15 : 55, w3 = v & 1 ? -2 : -4;
        int half = (int)__builtin_sqrtf(span) + 1;
        for (int x = cx - half < 0 ? 0 : cx - half; x < pw && x < cx + half; x++) {
            float dx = x + 0.5f - cx, d = r - __builtin_sqrtf(dx * dx + dy * dy) + 0.5f;
            if (d <= 0) continue;
            int at = clamp_to(x - ox, 2 * sw - 1) * 4;
            uint8_t *to = out + ((size_t)y * pw + x) * 4;
            // What is already there is the rim: the screen goes under it.
            int under = (int)((255 - to[3]) * (d > 1 ? 1 : d));
            for (int c = 0; c < 3; c++) {
                int shade = clamp_to((w0 * l0[at + c] + w1 * l1[at + c] + w2 * l2[at + c] + w3 * l3[at + c] + 2048) >> 12, 255);
                to[c] = (uint8_t)clamp_to(to[c] + shade * under / 255, 255);
            }
            to[3] = (uint8_t)(to[3] + under);
        }
    }
}
