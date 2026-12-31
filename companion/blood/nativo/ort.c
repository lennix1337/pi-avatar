// Bridge to the C API of ONNX Runtime. The library is opened at run time, from the given path.
#include <dlfcn.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "onnxruntime_c_api.h"

#define MAX_IN 12
#define MAX_OUT 8

static const OrtApi *api;
static OrtEnv *env;
static OrtMemoryInfo *memory;
static pthread_mutex_t gate = PTHREAD_MUTEX_INITIALIZER;

typedef struct {
    OrtSession *session;
    size_t outputs;
    char *output[MAX_OUT];
} Model;

typedef struct {
    size_t inputs, outputs;
    char *name[MAX_IN];
    void *data[MAX_IN];
    OrtValue *in[MAX_IN], *out[MAX_OUT];
} Call;

static char *text(const uint8_t *s, size_t n) {
    char *out = malloc(n + 1);
    memcpy(out, s, n);
    out[n] = 0;
    return out;
}

static int failed(OrtStatus *status) {
    if (!status) return 0;
    fprintf(stderr, "onnxruntime: %s\n", api->GetErrorMessage(status));
    api->ReleaseStatus(status);
    return 1;
}

int32_t rk_ort_open(const uint8_t *path, size_t n) {
    pthread_mutex_lock(&gate);
    int32_t ok = api != NULL;
    if (!ok) {
        char *file = text(path, n);
        void *lib = dlopen(file, RTLD_NOW | RTLD_LOCAL);
        free(file);
        const OrtApiBase *(*base)(void) = lib ? (const OrtApiBase *(*)(void))dlsym(lib, "OrtGetApiBase") : NULL;
        if (!base) fprintf(stderr, "onnxruntime: %s\n", dlerror());
        const OrtApi *found = base ? base()->GetApi(ORT_API_VERSION) : NULL;
        if (found) {
            api = found;
            ok = !failed(api->CreateEnv(ORT_LOGGING_LEVEL_WARNING, "rika", &env)) && !failed(api->DisableTelemetryEvents(env)) &&
                 !failed(api->CreateCpuMemoryInfo(OrtArenaAllocator, OrtMemTypeDefault, &memory));
            if (!ok) api = NULL;
        }
    }
    pthread_mutex_unlock(&gate);
    return ok;
}

// `inter` 0: the library's default.
uint64_t rk_ort_model(const uint8_t *path, size_t n, int32_t intra, int32_t inter) {
    if (!api) return 0;
    OrtSessionOptions *options = NULL;
    Model *m = calloc(1, sizeof *m);
    char *file = text(path, n);
    OrtAllocator *heap = NULL;
    int bad = failed(api->CreateSessionOptions(&options)) || failed(api->SetIntraOpNumThreads(options, intra)) ||
              (inter && failed(api->SetInterOpNumThreads(options, inter))) || failed(api->CreateSession(env, file, options, &m->session)) ||
              failed(api->GetAllocatorWithDefaultOptions(&heap)) || failed(api->SessionGetOutputCount(m->session, &m->outputs));
    free(file);
    if (options) api->ReleaseSessionOptions(options);
    if (!bad && m->outputs > MAX_OUT) m->outputs = MAX_OUT;
    for (size_t i = 0; !bad && i < m->outputs; i++) bad = failed(api->SessionGetOutputName(m->session, i, heap, &m->output[i]));
    if (bad) {
        if (m->session) api->ReleaseSession(m->session);
        free(m);
        return 0;
    }
    return (uint64_t)(uintptr_t)m;
}

uint64_t rk_ort_call(void) { return (uint64_t)(uintptr_t)calloc(1, sizeof(Call)); }

static int32_t put(uint64_t call, const uint8_t *name, size_t n, const int64_t *shape, size_t rank, const void *data, size_t bytes, ONNXTensorElementDataType type) {
    Call *c = (Call *)(uintptr_t)call;
    if (c->inputs == MAX_IN) return 0;
    size_t i = c->inputs;
    c->name[i] = text(name, n);
    c->data[i] = malloc(bytes ? bytes : 1);
    memcpy(c->data[i], data, bytes);
    c->inputs++;
    return !failed(api->CreateTensorWithDataAsOrtValue(memory, c->data[i], bytes, shape, rank, type, &c->in[i]));
}

int32_t rk_ort_f32(uint64_t c, const uint8_t *name, size_t n, const int64_t *shape, size_t rank, const float *data, size_t count) {
    return put(c, name, n, shape, rank, data, count * 4, ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT);
}
int32_t rk_ort_i64(uint64_t c, const uint8_t *name, size_t n, const int64_t *shape, size_t rank, const int64_t *data, size_t count) {
    return put(c, name, n, shape, rank, data, count * 8, ONNX_TENSOR_ELEMENT_DATA_TYPE_INT64);
}
int32_t rk_ort_i32(uint64_t c, const uint8_t *name, size_t n, const int64_t *shape, size_t rank, const int32_t *data, size_t count) {
    return put(c, name, n, shape, rank, data, count * 4, ONNX_TENSOR_ELEMENT_DATA_TYPE_INT32);
}

int32_t rk_ort_run(uint64_t model, uint64_t call) {
    Model *m = (Model *)(uintptr_t)model;
    Call *c = (Call *)(uintptr_t)call;
    c->outputs = m->outputs;
    return !failed(api->Run(m->session, NULL, (const char *const *)c->name, (const OrtValue *const *)c->in, c->inputs, (const char *const *)m->output, m->outputs, c->out));
}

// The output named `name` (empty: the first): how many numbers it has, its shape and its place. -1: it does not exist.
int64_t rk_ort_shape(uint64_t model, uint64_t call, const uint8_t *name, size_t n, int64_t *shape, size_t room, uint64_t *at) {
    Model *m = (Model *)(uintptr_t)model;
    Call *c = (Call *)(uintptr_t)call;
    for (size_t i = 0; i < c->outputs; i++) {
        if (n && (strlen(m->output[i]) != n || memcmp(m->output[i], name, n))) continue;
        OrtTensorTypeAndShapeInfo *info = NULL;
        size_t rank = 0, count = 0;
        int bad = failed(api->GetTensorTypeAndShape(c->out[i], &info)) || failed(api->GetDimensionsCount(info, &rank)) || rank > room ||
                  failed(api->GetDimensions(info, shape, rank)) || failed(api->GetTensorShapeElementCount(info, &count));
        if (info) api->ReleaseTensorTypeAndShapeInfo(info);
        if (bad) return -1;
        for (size_t k = rank; k < room; k++) shape[k] = 0;
        *at = i;
        return (int64_t)count;
    }
    return -1;
}

static int32_t take(uint64_t call, uint64_t at, void *out, size_t bytes) {
    void *data = NULL;
    if (failed(api->GetTensorMutableData(((Call *)(uintptr_t)call)->out[at], &data))) return 0;
    memcpy(out, data, bytes);
    return 1;
}
int32_t rk_ort_take_f32(uint64_t c, uint64_t at, float *out, size_t count) { return take(c, at, out, count * 4); }
int32_t rk_ort_take_i64(uint64_t c, uint64_t at, int64_t *out, size_t count) { return take(c, at, out, count * 8); }

void rk_ort_done(uint64_t call) {
    Call *c = (Call *)(uintptr_t)call;
    for (size_t i = 0; i < c->inputs; i++) {
        if (c->in[i]) api->ReleaseValue(c->in[i]);
        free(c->data[i]);
        free(c->name[i]);
    }
    for (size_t i = 0; i < c->outputs; i++) if (c->out[i]) api->ReleaseValue(c->out[i]);
    free(c);
}
