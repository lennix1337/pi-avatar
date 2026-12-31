// Shared UTF-8 <-> UTF-16 conversion helpers for the Windows shims under `win/`.
#ifndef RK_UTF_H
#define RK_UTF_H

#include <limits.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <wchar.h>
#include <windows.h>

/// Counted UTF-8 to heap-allocated NUL-terminated UTF-16; caller frees with `free()`.
static inline WCHAR *rk_utf8_to_wide_alloc(const uint8_t *s, size_t n) {
    if (n == 0) return (WCHAR *)calloc(1, sizeof(WCHAR));
    if (!s || n > (size_t)INT_MAX) return NULL;
    int len = MultiByteToWideChar(CP_UTF8, 0, (const char *)s, (int)n, NULL, 0);
    if (len <= 0) return NULL;
    WCHAR *w = (WCHAR *)calloc((size_t)len + 1, sizeof(WCHAR));
    if (!w) return NULL;
    if (MultiByteToWideChar(CP_UTF8, 0, (const char *)s, (int)n, w, len) <= 0) {
        free(w);
        return NULL;
    }
    return w;
}

/// Byte length of counted UTF-16 encoded as UTF-8 (without a trailing NUL).
static inline int rk_utf16_utf8_len(const WCHAR *w, int n) {
    if (!w || n <= 0) return 0;
    int len = WideCharToMultiByte(CP_UTF8, 0, w, n, NULL, 0, NULL, NULL);
    return len > 0 ? len : 0;
}

/// Counted UTF-16 to caller-provided UTF-8 buffer; returns bytes written.
static inline uint32_t rk_utf16_to_utf8_buf(const WCHAR *w, int n, uint8_t *out, size_t room) {
    if (!w || n <= 0 || !out || room == 0) return 0;
    int cap = room > (size_t)INT_MAX ? INT_MAX : (int)room;
    int wrote = WideCharToMultiByte(CP_UTF8, 0, w, n, (char *)out, cap, NULL, NULL);
    return wrote > 0 ? (uint32_t)wrote : 0;
}

/// NUL-terminated UTF-16 to heap-allocated NUL-terminated UTF-8; caller frees with `free()`.
static inline char *rk_utf16_z_to_utf8_alloc(const WCHAR *w) {
    if (!w) return NULL;
    if (w[0] == L'\0') return (char *)calloc(1, 1);
    int n = WideCharToMultiByte(CP_UTF8, 0, w, -1, NULL, 0, NULL, NULL);
    if (n <= 0) return NULL;
    char *out = (char *)malloc((size_t)n);
    if (!out) return NULL;
    if (WideCharToMultiByte(CP_UTF8, 0, w, -1, out, n, NULL, NULL) <= 0) {
        free(out);
        return NULL;
    }
    return out;
}

#ifdef __cplusplus
#include <string>

static inline std::wstring rk_utf8_to_wstring(const char *s, size_t n) {
    std::wstring out;
    if (!s || n == 0 || n > (size_t)INT_MAX) return out;
    int len = MultiByteToWideChar(CP_UTF8, 0, s, (int)n, nullptr, 0);
    if (len <= 0) return out;
    out.resize((size_t)len);
    if (MultiByteToWideChar(CP_UTF8, 0, s, (int)n, &out[0], len) <= 0) out.clear();
    return out;
}

static inline std::wstring rk_utf8_to_wstring(const uint8_t *s, size_t n) {
    return rk_utf8_to_wstring(reinterpret_cast<const char *>(s), n);
}

static inline std::string rk_utf16_to_string(const wchar_t *w, int n) {
    std::string out;
    int len = rk_utf16_utf8_len(w, n);
    if (len <= 0) return out;
    out.resize((size_t)len);
    if (rk_utf16_to_utf8_buf(w, n, reinterpret_cast<uint8_t *>(&out[0]), (size_t)len) == 0) out.clear();
    return out;
}

static inline std::string rk_utf16_z_to_string(const wchar_t *w) {
    if (!w || w[0] == L'\0') return std::string();
    size_t wlen = wcslen(w);
    if (wlen > (size_t)INT_MAX) return std::string();
    return rk_utf16_to_string(w, (int)wlen);
}
#endif

#endif
