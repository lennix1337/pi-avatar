// The natural voice (nativo/pokka, in Rust), opened at run time from the given path.
#include <dlfcn.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static uint64_t (*open_)(const uint8_t *, size_t);
static int64_t (*encode_)(uint64_t, const float *, size_t, float *, size_t);
static uint64_t (*start_)(uint64_t, const uint8_t *, size_t, const uint8_t *, size_t, const uint8_t *, size_t, const float *, size_t, float);
static int64_t (*next_)(uint64_t, float *, size_t);
static void (*stop_)(uint64_t);

// `lib`: the path of the library. `dir`: the folder with the weights. 0: it failed.
uint64_t rk_pokka_open(const uint8_t *lib, size_t lib_n, const uint8_t *dir, size_t dir_n) {
    char *file = malloc(lib_n + 1);
    memcpy(file, lib, lib_n);
    file[lib_n] = 0;
    void *so = dlopen(file, RTLD_NOW | RTLD_LOCAL);
    free(file);
    if (so) {
        *(void **)&open_ = dlsym(so, "rkp_open");
        *(void **)&encode_ = dlsym(so, "rkp_encode");
        *(void **)&start_ = dlsym(so, "rkp_start");
        *(void **)&next_ = dlsym(so, "rkp_next");
        *(void **)&stop_ = dlsym(so, "rkp_stop");
    }
    if (!so || !open_ || !encode_ || !start_ || !next_ || !stop_) {
        fprintf(stderr, "pokka: %s\n", dlerror());
        return 0;
    }
    return open_(dir, dir_n);
}
int64_t rk_pokka_encode(uint64_t e, const float *audio, size_t n, float *out, size_t room) { return encode_(e, audio, n, out, room); }
uint64_t rk_pokka_start(uint64_t e, const uint8_t *words, size_t words_n, const uint8_t *lang, size_t lang_n, const uint8_t *variety, size_t variety_n, const float *voice, size_t voice_n, float temp) {
    return start_(e, words, words_n, lang, lang_n, variety, variety_n, voice, voice_n, temp);
}
int64_t rk_pokka_next(uint64_t s, float *out, size_t room) { return next_(s, out, room); }
void rk_pokka_stop(uint64_t s) { stop_(s); }
