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

// Catmull-Rom a quarter of a point before and after the middle of a point, in 128ths: what twice as large asks, sharp.
static const int TAPS[2][4] = {{-3, 29, 111, -9}, {-9, 111, 29, -3}};
static inline int clamp_to(int v, int most) { return v < 0 ? 0 : v > most ? most : v; }

/// Her lens: `rim` (a picture of `pw` by `pw`) with `src` twice as large in the circle of radius `r` around `cx, cy`, under it.
void rk_glass_magnify(const uint8_t *src, size_t sn, int32_t sw, int32_t sh, const uint8_t *rim, size_t rn, uint8_t *out, size_t on, int32_t pw, int32_t cx, int32_t cy, int32_t r) {
    if (sw <= 0 || sh <= 0 || pw <= 0 || sn < (size_t)sw * sh * 4 || rn < (size_t)pw * pw * 4 || on < (size_t)pw * pw * 4) return;
    memcpy(out, rim, (size_t)pw * pw * 4);
    int ox = cx - sw, oy = cy - sh;
    float inner = (float)(r - 1) * (r - 1), outer = (float)(r + 1) * (r + 1);
    for (int y = cy - r - 1 < 0 ? 0 : cy - r - 1; y < pw && y <= cy + r; y++) {
        float dy = y + 0.5f - cy;
        if (dy * dy > outer) continue;
        int v = clamp_to(y - oy, 2 * sh - 1), row = v / 2 - 2 + (v & 1);
        const uint8_t *lines[4];
        for (int k = 0; k < 4; k++) lines[k] = src + (size_t)clamp_to(row + k, sh - 1) * sw * 4;
        const int *down = TAPS[v & 1];
        for (int x = cx - r - 1 < 0 ? 0 : cx - r - 1; x < pw && x <= cx + r; x++) {
            float dx = x + 0.5f - cx, d2 = dx * dx + dy * dy;
            if (d2 > outer) continue;
            float cover = 1.0f;
            if (d2 > inner) {
                float d = r - __builtin_sqrtf(d2) + 0.5f;
                if (d <= 0) continue;
                cover = d > 1 ? 1 : d;
            }
            int u = clamp_to(x - ox, 2 * sw - 1), col = u / 2 - 2 + (u & 1);
            const int *across = TAPS[u & 1];
            int i0 = clamp_to(col, sw - 1) * 4, i1 = clamp_to(col + 1, sw - 1) * 4, i2 = clamp_to(col + 2, sw - 1) * 4, i3 = clamp_to(col + 3, sw - 1) * 4;
            uint8_t *to = out + ((size_t)y * pw + x) * 4;
            // What is already there is the rim: the screen goes under it.
            int under = (int)((255 - to[3]) * cover);
            for (int c = 0; c < 3; c++) {
                int sum = 0;
                for (int k = 0; k < 4; k++) sum += down[k] * (across[0] * lines[k][i0 + c] + across[1] * lines[k][i1 + c] + across[2] * lines[k][i2 + c] + across[3] * lines[k][i3 + c]);
                to[c] = (uint8_t)clamp_to(to[c] + clamp_to((sum + 8192) >> 14, 255) * under / 255, 255);
            }
            to[3] = (uint8_t)(to[3] + under);
        }
    }
}
