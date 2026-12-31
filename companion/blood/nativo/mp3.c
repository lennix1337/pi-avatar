// MP3 to numbers, with the system's libmpg123.
#include <dlfcn.h>
#include <pthread.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

enum { NEW_FORMAT = -11, NEED_MORE = -10, DONE = -12, OK = 0, ADD_FLAGS = 2, FORCE_FLOAT = 0x400, QUIET = 0x20 };

static pthread_mutex_t gate = PTHREAD_MUTEX_INITIALIZER;
static int (*init_)(void);
static void *(*new_)(const char *, int *);
static int (*param_)(void *, int, long, double);
static int (*open_feed_)(void *);
static int (*decode_)(void *, const unsigned char *, size_t, unsigned char *, size_t, size_t *);
static int (*format_)(void *, long *, int *, int *);
static void (*delete_)(void *);

static int ready(void) {
    static int fine = -1;
    pthread_mutex_lock(&gate);
    if (fine < 0) {
        void *so = dlopen("libmpg123.so.0", RTLD_NOW | RTLD_LOCAL);
        if (so) {
            *(void **)&init_ = dlsym(so, "mpg123_init");
            *(void **)&new_ = dlsym(so, "mpg123_new");
            *(void **)&param_ = dlsym(so, "mpg123_param");
            *(void **)&open_feed_ = dlsym(so, "mpg123_open_feed");
            *(void **)&decode_ = dlsym(so, "mpg123_decode");
            *(void **)&format_ = dlsym(so, "mpg123_getformat");
            *(void **)&delete_ = dlsym(so, "mpg123_delete");
        }
        fine = so && init_ && new_ && param_ && open_feed_ && decode_ && format_ && delete_ && init_() == OK;
    }
    int ok = fine;
    pthread_mutex_unlock(&gate);
    return ok;
}

// The sound of one channel. Returns how many numbers it wrote in `out`, -1 if it failed, or -2 without the library. `rate`: the samples per second.
int64_t rk_mp3(const uint8_t *mp3, size_t n, float *out, size_t room, int64_t *rate) {
    if (!ready()) return -2;
    int err = 0, channels = 1, encoding = 0;
    void *m = new_(NULL, &err);
    if (!m) return -1;
    param_(m, ADD_FLAGS, FORCE_FLOAT | QUIET, 0);
    size_t at = 0, got = 0;
    int r = open_feed_(m);
    if (r == OK) {
        r = decode_(m, mp3, n, NULL, 0, &got);
        while (r != DONE && r != -1 && r != NEED_MORE) {
            if (r == NEW_FORMAT) {
                long hz = 0;
                format_(m, &hz, &channels, &encoding);
                *rate = hz;
            }
            if (at == room) break;
            r = decode_(m, NULL, 0, (unsigned char *)(out + at), (room - at) * 4, &got);
            at += got / 4;
        }
    }
    delete_(m);
    return r == -1 || channels != 1 || at == 0 ? -1 : (int64_t)at;
}
