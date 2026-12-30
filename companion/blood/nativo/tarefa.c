// O trabalho pesado corre em uma linha própria do sistema e avisa por um descritor: quem espera não segura as tarefas do Blood.
#include <malloc.h>
#include <pthread.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/eventfd.h>
#include <sys/stat.h>
#include <unistd.h>

int32_t rk_ort_run(uint64_t model, uint64_t call);
uint64_t rk_ort_model(const uint8_t *path, size_t n, int32_t intra, int32_t inter);
uint64_t rk_pokka_open(const uint8_t *lib, size_t lib_n, const uint8_t *dir, size_t dir_n);
int64_t rk_pokka_next(uint64_t s, float *out, size_t room);
int64_t rk_pokka_encode(uint64_t e, const float *audio, size_t n, float *out, size_t room);
void rk_pokka_stop(uint64_t s);

typedef struct {
    enum { RUN, MODEL, OPEN, NEXT, ENCODE, STOP } kind;
    int fd;
    pthread_t thread;
    uint64_t a, b, result;
    uint8_t *one, *two;
    size_t one_n, two_n;
} Job;

static void *work(void *arg) {
    Job *j = arg;
    switch (j->kind) {
        case RUN: j->result = (uint64_t)rk_ort_run(j->a, j->b); break;
        case MODEL: j->result = rk_ort_model(j->one, j->one_n, (int32_t)j->a, (int32_t)j->b); break;
        case OPEN: j->result = rk_pokka_open(j->one, j->one_n, j->two, j->two_n); break;
        case NEXT: j->result = (uint64_t)rk_pokka_next(j->a, (float *)j->two, j->two_n / 4); break;
        case ENCODE: j->result = (uint64_t)rk_pokka_encode(j->a, (const float *)j->one, j->one_n / 4, (float *)j->two, j->two_n / 4); break;
        case STOP: rk_pokka_stop(j->a); break;
    }
    uint64_t done = 1;
    if (write(j->fd, &done, 8) != 8) abort();
    return NULL;
}

static uint64_t start(Job j, const void *one, const void *two) {
    Job *k = malloc(sizeof *k);
    *k = j;
    k->fd = eventfd(0, EFD_CLOEXEC | EFD_NONBLOCK);
    k->one = j.one_n ? malloc(j.one_n) : NULL;
    k->two = j.two_n ? malloc(j.two_n) : NULL;
    if (one) memcpy(k->one, one, j.one_n);
    if (two) memcpy(k->two, two, j.two_n);
    if (k->fd < 0 || pthread_create(&k->thread, NULL, work, k)) abort();
    return (uint64_t)(uintptr_t)k;
}
uint64_t rk_go_run(uint64_t model, uint64_t call) { return start((Job){.kind = RUN, .a = model, .b = call}, NULL, NULL); }
uint64_t rk_go_model(const uint8_t *path, size_t n, int32_t intra, int32_t inter) { return start((Job){.kind = MODEL, .a = (uint64_t)intra, .b = (uint64_t)inter, .one_n = n}, path, NULL); }
uint64_t rk_go_open(const uint8_t *lib, size_t lib_n, const uint8_t *dir, size_t dir_n) { return start((Job){.kind = OPEN, .one_n = lib_n, .two_n = dir_n}, lib, dir); }
uint64_t rk_go_next(uint64_t stream, uint64_t room) { return start((Job){.kind = NEXT, .a = stream, .two_n = room * 4}, NULL, NULL); }
uint64_t rk_go_encode(uint64_t engine, const float *audio, size_t n, uint64_t room) { return start((Job){.kind = ENCODE, .a = engine, .one_n = n * 4, .two_n = room * 4}, audio, NULL); }
uint64_t rk_go_stop(uint64_t stream) { return start((Job){.kind = STOP, .a = stream}, NULL, NULL); }
int32_t rk_go_fd(uint64_t job) { return ((Job *)(uintptr_t)job)->fd; }
// Junta a linha e devolve o resultado; `rk_go_take` lê os números antes, e `rk_go_free` solta tudo.
uint64_t rk_go_end(uint64_t job) {
    Job *j = (Job *)(uintptr_t)job;
    pthread_join(j->thread, NULL);
    return j->result;
}
void rk_go_take(uint64_t job, float *out, size_t n) { memcpy(out, ((Job *)(uintptr_t)job)->two, n * 4); }
void rk_go_free(uint64_t job) {
    Job *j = (Job *)(uintptr_t)job;
    close(j->fd);
    free(j->one);
    free(j->two);
    free(j);
}

// Pedaço grande volta ao sistema quando é solto, em vez de ficar no processo; e o que ele grava só o dono lê.
void rk_settle(void) {
    mallopt(M_MMAP_THRESHOLD, 128 * 1024);
    mallopt(M_ARENA_MAX, 2);
    umask(077);
}
void rk_trim(void) { malloc_trim(0); }
