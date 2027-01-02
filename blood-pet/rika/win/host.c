// The window and Direct3D 12. Nothing here decides anything: `rika/*.blood` says what to draw and when.
//
// Each picture, mesh and target has a place of its own, the size it needs, and it goes back as soon as no frame on its way uses it.
// Pictures and meshes may be sent from any thread; the window and the frame are of the thread that opened it.
#define INITGUID
#define COBJMACROS
#include <windows.h>
#include <windowsx.h>
#include <d3d12.h>
#include <dxgi1_6.h>
#include <dcomptypes.h>
#include <dwmapi.h>
#include <ole2.h>
#include <shellapi.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "her_shaders.h"
#include "rk_utf.h"

// dcomp.h is C++ only: the slots of the three interfaces that are used.
typedef struct { void **v; } Com;
STDAPI DCompositionCreateDevice(IUnknown *, REFIID, void **);
static const GUID IID_DComp = {0xC37EA93A, 0xE7AA, 0x450D, {0xB1, 0x6F, 0x97, 0x46, 0xCB, 0x04, 0x07, 0xF3}};
#define SLOT(o, i, ...) ((HRESULT(STDMETHODCALLTYPE *)(void *, ##__VA_ARGS__))((Com *)(o))->v[i])

enum { FRAMES = 3, SLOTS = 512, OVERLAYS = 32, STEPS = 7, EVENTS = 256, LIGHT = 2048, NO_SLOT = 0xffffffff };
// Samples a point: a room drawn at twice her size is smoothed again on its way to the canvas.
enum { FEW = 2, MANY = 4 };
enum { ROOT_FRAME, ROOT_LOOK, ROOT_OLD, ROOT_JOINTS, ROOT_BASE, ROOT_GLOW, ROOT_LIGHT, ROOT_UNDER };
// What is drawn of her, as `her.hlsl` tells them apart.
enum { PASS_HER, PASS_LINE, PASS_LIGHT, PASS_THROUGH };
enum { KIND_EYE = 4, KIND_LASH = 5 };
#define RGBA DXGI_FORMAT_B8G8R8A8_UNORM_SRGB
#define DEPTH DXGI_FORMAT_D32_FLOAT
// The tables of the root signature are open to every shader.
#define SEEN (D3D12_RESOURCE_STATE_NON_PIXEL_SHADER_RESOURCE | D3D12_RESOURCE_STATE_PIXEL_SHADER_RESOURCE)
static HRESULT told(HRESULT h, int line) { if (FAILED(h)) fprintf(stderr, "host.c:%d 0x%08lx\n", line, h); return h; }
#define TRY(x) do { if (FAILED(told((x), __LINE__))) return 0; } while (0)
#define DROP(x) do { if (x) { IUnknown_Release((IUnknown *)(x)); (x) = NULL; } } while (0)

// ------------------------------------------------------------------------------------------------ what is kept

typedef struct Pic { ID3D12Resource *r; uint32_t slot; volatile LONG refs; uint32_t device; struct Pic *next, **at; } Pic;
typedef struct { ID3D12Resource *vb, *ib; uint8_t *map; D3D12_VERTEX_BUFFER_VIEW v; D3D12_INDEX_BUFFER_VIEW i; uint32_t n, skin, look; } Part;
typedef struct { Pic *base, *glow; uint32_t blend, kind; float line, airy; } Look;
typedef struct Body { Part *part; uint32_t parts; Look *look; uint32_t looks; uint64_t *skin; uint32_t skins; uint64_t under; ID3D12Resource *mats; uint8_t *mmap; uint32_t device; struct Body *next, **at; } Body;
typedef struct { ID3D12Resource *color, *depth, *flat; uint32_t slot, w, h, samples; } Target;
/// What draws in her room, for one number of samples.
typedef struct { ID3D12PipelineState *solid, *deep, *seen, *blend, *hidden, *over, *line; } Inks;
typedef struct { ID3D12Resource *r, *up[FRAMES]; uint8_t *up_map[FRAMES]; uint64_t up_cap[FRAMES], up_at[FRAMES]; uint32_t slot, w, h, fresh, up_idx; } Overlay;
typedef struct { uint64_t at; IUnknown *what; uint32_t slot; } Dead;
typedef struct { ID3D12Resource *r; uint8_t *map; uint64_t size, used; } Ring;
typedef struct { uint32_t slot; float x, y, w, h, opacity; } Over;

/// As `HostEvent`.
typedef struct { int32_t kind, x, y, sx, sy, clicks, data; } Event;
enum { EV_PRESS = 1, EV_MOVE, EV_RELEASE, EV_DOUBLE, EV_WHEEL, EV_HOVER, EV_FILES, EV_CLOSE, EV_RCLICK };

static struct {
    HWND hwnd; int headless, w, h, lost, open; uint32_t device;
    ID3D12Device *dev; ID3D12CommandQueue *q; IDXGISwapChain3 *sc; IUnknown *dc, *target, *visual; HANDLE ready;
    ID3D12CommandAllocator *alloc[FRAMES]; ID3D12GraphicsCommandList *cl; ID3D12Fence *fence; HANDLE done; uint64_t turn, at[FRAMES];
    ID3D12DescriptorHeap *rtv, *dsv, *srv; uint32_t rs, ss;
    ID3D12RootSignature *root; Inks few, many; uint32_t least; ID3D12PipelineState *blit, *frost, *far_, *lit;
    ID3D12Resource *back[FRAMES]; Target her, strip; ID3D12Resource *light; uint32_t light_slot; Ring ring[FRAMES]; Overlay overlay[OVERLAYS]; Over list[OVERLAYS * 2]; uint32_t listed;
    D3D12_VERTEX_BUFFER_VIEW props;
    int now, begun, shown;
    // `rk_time`: when each step of a frame was done, on the card.
    ID3D12QueryHeap *clock; ID3D12Resource *ticks; double step[STEPS]; uint32_t timed[FRAMES], frames;
    HANDLE timer, wake;
} g;
/// What sends pictures and meshes, batched or one at a time. It has the lock while the device is made again.
enum { STAGE_INIT = 48u * 1024u * 1024u, STAGE_MAX = 64u * 1024u * 1024u };
static struct {
    SRWLOCK lock; volatile LONG owner;
    ID3D12CommandAllocator *alloc; ID3D12GraphicsCommandList *cl; ID3D12Fence *fence; HANDLE done; uint64_t turn;
    int batch, open, dirty;
    ID3D12Resource *stage; uint8_t *smap; uint64_t scap, sused;
    ID3D12Resource **overflow; uint32_t nover, rover;
} up;
static struct { SRWLOCK lock; Dead *all; uint32_t n, room; uint8_t taken[SLOTS]; } dead;
/// Every picture and body there is, whoever holds it.
static struct { SRWLOCK lock; Pic *pics; Body *bodies; } kept;
#define JOIN(l, x) do { AcquireSRWLockExclusive(&kept.lock); (x)->next = (l); (x)->at = &(l); if (l) (l)->at = &(x)->next; (l) = (x); ReleaseSRWLockExclusive(&kept.lock); } while (0)
#define PART(x) do { *(x)->at = (x)->next; if ((x)->next) (x)->next->at = (x)->at; } while (0)
static struct { Event all[EVENTS]; uint32_t from, n; char **files; uint32_t nfiles; int pressed, clicks, px, py; DWORD when; int quit; } in;

static void wait_for(uint64_t v) {
    if (g.fence && ID3D12Fence_GetCompletedValue(g.fence) < v) { ID3D12Fence_SetEventOnCompletion(g.fence, v, g.done); WaitForSingleObject(g.done, 2000); }
}
static uint32_t slot_new(void) {
    uint32_t s = NO_SLOT; AcquireSRWLockExclusive(&dead.lock);
    for (uint32_t i = 0; i < SLOTS; i++) if (!dead.taken[i]) { dead.taken[i] = 1; s = i; break; }
    ReleaseSRWLockExclusive(&dead.lock); return s;
}
/// It goes when the frames that may use it are done.
static void bury(void *what, uint32_t slot) {
    if (!what) return;
    AcquireSRWLockExclusive(&dead.lock);
    if (dead.n == dead.room) { dead.room = dead.room ? dead.room * 2 : 64; dead.all = realloc(dead.all, dead.room * sizeof *dead.all); }
    dead.all[dead.n++] = (Dead){g.turn + (g.begun ? 1 : 0), what, slot};
    ReleaseSRWLockExclusive(&dead.lock);
}
static void reap(void) {
    uint64_t done = g.fence ? ID3D12Fence_GetCompletedValue(g.fence) : UINT64_MAX; AcquireSRWLockExclusive(&dead.lock); uint32_t kept = 0;
    for (uint32_t i = 0; i < dead.n; i++) {
        Dead d = dead.all[i];
        if (d.at <= done) { IUnknown_Release(d.what); if (d.slot != NO_SLOT) dead.taken[d.slot] = 0; } else dead.all[kept++] = d;
    }
    dead.n = kept; ReleaseSRWLockExclusive(&dead.lock);
}

// ------------------------------------------------------------------------------------------------ Direct3D

static ID3D12Resource *make(D3D12_HEAP_TYPE type, D3D12_RESOURCE_DESC d, D3D12_RESOURCE_STATES state, const D3D12_CLEAR_VALUE *clear) {
    D3D12_HEAP_PROPERTIES hp = {.Type = type}; ID3D12Resource *r = NULL;
    told(ID3D12Device_CreateCommittedResource(g.dev, &hp, D3D12_HEAP_FLAG_NONE, &d, state, clear, &IID_ID3D12Resource, (void **)&r), __LINE__);
    return r;
}
static ID3D12Resource *buffer(D3D12_HEAP_TYPE type, uint64_t size, D3D12_RESOURCE_STATES state) {
    return make(type, (D3D12_RESOURCE_DESC){.Dimension = D3D12_RESOURCE_DIMENSION_BUFFER, .Width = size, .Height = 1, .DepthOrArraySize = 1, .MipLevels = 1, .SampleDesc = {1, 0}, .Layout = D3D12_TEXTURE_LAYOUT_ROW_MAJOR}, state, NULL);
}
static D3D12_CPU_DESCRIPTOR_HANDLE cpu(ID3D12DescriptorHeap *h, uint32_t i, uint32_t step) {
    D3D12_CPU_DESCRIPTOR_HANDLE c; ID3D12DescriptorHeap_GetCPUDescriptorHandleForHeapStart(h, &c); c.ptr += (size_t)i * step; return c;
}
static D3D12_GPU_DESCRIPTOR_HANDLE gpu(uint32_t i) {
    D3D12_GPU_DESCRIPTOR_HANDLE c; ID3D12DescriptorHeap_GetGPUDescriptorHandleForHeapStart(g.srv, &c); c.ptr += (uint64_t)i * g.ss; return c;
}
static void barrier(ID3D12GraphicsCommandList *cl, ID3D12Resource *r, D3D12_RESOURCE_STATES a, D3D12_RESOURCE_STATES b) {
    D3D12_RESOURCE_BARRIER x = {.Type = D3D12_RESOURCE_BARRIER_TYPE_TRANSITION, .Transition = {r, D3D12_RESOURCE_BARRIER_ALL_SUBRESOURCES, a, b}};
    ID3D12GraphicsCommandList_ResourceBarrier(cl, 1, &x);
}

enum { P_SOLID, P_DEPTH, P_SEEN, P_BLEND, P_BLIT, P_HIDDEN, P_OVER, P_FROST, P_FAR, P_LINE, P_LIGHT };
static ID3D12PipelineState *pipe(int kind, uint32_t samples, const void *vs, size_t vn, const void *ps, size_t pn) {
    static const D3D12_INPUT_ELEMENT_DESC body[] = {
        {"P", 0, DXGI_FORMAT_R32G32B32_FLOAT, 0, 0}, {"N", 0, DXGI_FORMAT_R32G32B32_FLOAT, 0, 12}, {"UV", 0, DXGI_FORMAT_R32G32_FLOAT, 0, 24},
        {"J", 0, DXGI_FORMAT_R32G32B32A32_UINT, 0, 32}, {"W", 0, DXGI_FORMAT_R32G32B32A32_FLOAT, 0, 48}};
    static const D3D12_INPUT_ELEMENT_DESC prop[] = {{"P", 0, DXGI_FORMAT_R32G32B32_FLOAT, 0, 0}, {"C", 0, DXGI_FORMAT_R32G32B32A32_FLOAT, 0, 12}, {"M", 0, DXGI_FORMAT_R32_FLOAT, 0, 28}};
    // What flies over the desktop has soft borders of its own: it goes straight on the canvas.
    D3D12_GRAPHICS_PIPELINE_STATE_DESC d = {.pRootSignature = g.root, .VS = {vs, vn}, .PS = {ps, pn}, .SampleMask = UINT_MAX,
        .RasterizerState = {.FillMode = D3D12_FILL_MODE_SOLID, .CullMode = D3D12_CULL_MODE_NONE, .FrontCounterClockwise = TRUE, .DepthClipEnable = TRUE},
        .PrimitiveTopologyType = D3D12_PRIMITIVE_TOPOLOGY_TYPE_TRIANGLE, .NumRenderTargets = 1, .RTVFormats = {RGBA}, .SampleDesc = {samples, 0}};
    D3D12_RENDER_TARGET_BLEND_DESC *b = &d.BlendState.RenderTarget[0]; b->RenderTargetWriteMask = 15;
    if (kind != P_SOLID && kind != P_SEEN && kind != P_LINE && kind != P_LIGHT) { b->BlendEnable = TRUE; b->SrcBlend = b->SrcBlendAlpha = D3D12_BLEND_ONE; b->DestBlend = b->DestBlendAlpha = D3D12_BLEND_INV_SRC_ALPHA; b->BlendOp = b->BlendOpAlpha = D3D12_BLEND_OP_ADD; }
    if (kind == P_SOLID || kind == P_DEPTH || kind == P_SEEN || kind == P_BLEND || kind == P_LINE || kind == P_LIGHT) d.InputLayout = (D3D12_INPUT_LAYOUT_DESC){body, 5}; else if (kind != P_BLIT) d.InputLayout = (D3D12_INPUT_LAYOUT_DESC){prop, 3};
    // Her line is the back of a slightly larger her.
    if (kind == P_LINE) d.RasterizerState.CullMode = D3D12_CULL_MODE_FRONT;
    if (kind == P_DEPTH) b->RenderTargetWriteMask = 0, b->BlendEnable = FALSE;
    if (kind == P_LIGHT) { d.NumRenderTargets = 0; d.RTVFormats[0] = DXGI_FORMAT_UNKNOWN; d.RasterizerState.DepthBias = 200; d.RasterizerState.SlopeScaledDepthBias = 1.5f; }
    if (kind != P_BLIT && kind != P_FROST && kind != P_FAR) {
        d.DSVFormat = DEPTH;
        d.DepthStencilState = (D3D12_DEPTH_STENCIL_DESC){.DepthEnable = TRUE, .DepthWriteMask = kind == P_SOLID || kind == P_DEPTH || kind == P_LINE || kind == P_LIGHT ? D3D12_DEPTH_WRITE_MASK_ALL : D3D12_DEPTH_WRITE_MASK_ZERO, .DepthFunc = kind == P_OVER ? D3D12_COMPARISON_FUNC_ALWAYS : kind == P_SEEN ? D3D12_COMPARISON_FUNC_EQUAL : D3D12_COMPARISON_FUNC_LESS_EQUAL};
    }
    ID3D12PipelineState *p = NULL; told(ID3D12Device_CreateGraphicsPipelineState(g.dev, &d, &IID_ID3D12PipelineState, (void **)&p), __LINE__); return p;
}

/// Every card draws with 4 samples; fewer is for it to say.
static uint32_t least(void) {
    DXGI_FORMAT all[] = {RGBA, DEPTH};
    for (int i = 0; i < 2; i++) {
        D3D12_FEATURE_DATA_MULTISAMPLE_QUALITY_LEVELS q = {all[i], FEW};
        if (FAILED(ID3D12Device_CheckFeatureSupport(g.dev, D3D12_FEATURE_MULTISAMPLE_QUALITY_LEVELS, &q, sizeof q)) || !q.NumQualityLevels) return MANY;
    }
    return FEW;
}
static int whole(const Inks *k) { return k->solid && k->deep && k->seen && k->blend && k->hidden && k->over && k->line; }
static void inks_drop(Inks *k) { DROP(k->solid); DROP(k->deep); DROP(k->seen); DROP(k->blend); DROP(k->hidden); DROP(k->over); DROP(k->line); }

static int backs(void) {
    for (int i = 0; i < (g.headless ? 1 : FRAMES); i++) {
        if (g.headless) {
            D3D12_CLEAR_VALUE cc = {.Format = RGBA};
            g.back[i] = make(D3D12_HEAP_TYPE_DEFAULT, (D3D12_RESOURCE_DESC){.Dimension = D3D12_RESOURCE_DIMENSION_TEXTURE2D, .Width = g.w, .Height = g.h, .DepthOrArraySize = 1, .MipLevels = 1, .Format = RGBA, .SampleDesc = {1, 0}, .Flags = D3D12_RESOURCE_FLAG_ALLOW_RENDER_TARGET}, D3D12_RESOURCE_STATE_PRESENT, &cc);
            if (!g.back[i]) return 0;
        } else TRY(IDXGISwapChain3_GetBuffer(g.sc, i, &IID_ID3D12Resource, (void **)&g.back[i]));
        D3D12_RENDER_TARGET_VIEW_DESC rv = {.Format = RGBA, .ViewDimension = D3D12_RTV_DIMENSION_TEXTURE2D};
        ID3D12Device_CreateRenderTargetView(g.dev, g.back[i], &rv, cpu(g.rtv, i, g.rs));
    }
    return 1;
}

static int device_on(IDXGIFactory6 *fa, IDXGIAdapter1 *ad) {
    g.device++; g.lost = 0; g.turn = 0; g.begun = 0; memset(g.at, 0, sizeof g.at); up.turn = 0; up.open = 0; up.dirty = 0; up.batch = 0; up.sused = 0;
    TRY(D3D12CreateDevice((IUnknown *)ad, D3D_FEATURE_LEVEL_11_0, &IID_ID3D12Device, (void **)&g.dev));
    D3D12_COMMAND_QUEUE_DESC qd = {0}; TRY(ID3D12Device_CreateCommandQueue(g.dev, &qd, &IID_ID3D12CommandQueue, (void **)&g.q));
    for (int i = 0; i < FRAMES; i++) TRY(ID3D12Device_CreateCommandAllocator(g.dev, D3D12_COMMAND_LIST_TYPE_DIRECT, &IID_ID3D12CommandAllocator, (void **)&g.alloc[i]));
    TRY(ID3D12Device_CreateCommandList(g.dev, 0, D3D12_COMMAND_LIST_TYPE_DIRECT, g.alloc[0], NULL, &IID_ID3D12GraphicsCommandList, (void **)&g.cl)); ID3D12GraphicsCommandList_Close(g.cl);
    TRY(ID3D12Device_CreateFence(g.dev, 0, 0, &IID_ID3D12Fence, (void **)&g.fence)); if (!g.done) g.done = CreateEventW(NULL, 0, 0, NULL);
    TRY(ID3D12Device_CreateCommandAllocator(g.dev, D3D12_COMMAND_LIST_TYPE_DIRECT, &IID_ID3D12CommandAllocator, (void **)&up.alloc));
    TRY(ID3D12Device_CreateCommandList(g.dev, 0, D3D12_COMMAND_LIST_TYPE_DIRECT, up.alloc, NULL, &IID_ID3D12GraphicsCommandList, (void **)&up.cl)); ID3D12GraphicsCommandList_Close(up.cl);
    TRY(ID3D12Device_CreateFence(g.dev, 0, 0, &IID_ID3D12Fence, (void **)&up.fence)); if (!up.done) up.done = CreateEventW(NULL, 0, 0, NULL);
    // Of the canvas, hers and the strip's.
    D3D12_DESCRIPTOR_HEAP_DESC rh = {D3D12_DESCRIPTOR_HEAP_TYPE_RTV, FRAMES + 2}, dh = {D3D12_DESCRIPTOR_HEAP_TYPE_DSV, 2}, sh = {D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV, SLOTS, D3D12_DESCRIPTOR_HEAP_FLAG_SHADER_VISIBLE};
    TRY(ID3D12Device_CreateDescriptorHeap(g.dev, &rh, &IID_ID3D12DescriptorHeap, (void **)&g.rtv));
    TRY(ID3D12Device_CreateDescriptorHeap(g.dev, &dh, &IID_ID3D12DescriptorHeap, (void **)&g.dsv));
    TRY(ID3D12Device_CreateDescriptorHeap(g.dev, &sh, &IID_ID3D12DescriptorHeap, (void **)&g.srv));
    g.rs = ID3D12Device_GetDescriptorHandleIncrementSize(g.dev, D3D12_DESCRIPTOR_HEAP_TYPE_RTV); g.ss = ID3D12Device_GetDescriptorHandleIncrementSize(g.dev, D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV);
    TRY(ID3D12Device_CreateRootSignature(g.dev, 0, g_vs_main, sizeof g_vs_main, &IID_ID3D12RootSignature, (void **)&g.root));
#define PIPE(k, n, v, p) pipe(k, n, g_##v, sizeof g_##v, g_##p, sizeof g_##p)
#define INKS(n) (Inks){PIPE(P_SOLID, n, vs_main, fs_main), PIPE(P_DEPTH, n, vs_main, fs_depth), PIPE(P_SEEN, n, vs_main, fs_seen), PIPE(P_BLEND, n, vs_main, fs_blend), PIPE(P_HIDDEN, n, vs_prop, fs_prop), PIPE(P_OVER, n, vs_prop, fs_prop), PIPE(P_LINE, n, vs_main, fs_line)}
    g.least = least(); g.few = INKS(g.least); g.many = INKS(MANY);
    g.blit = PIPE(P_BLIT, 1, vs_blit, fs_blit); g.frost = PIPE(P_FROST, MANY, vs_prop, fs_prop); g.far_ = PIPE(P_FAR, 1, vs_prop, fs_prop); g.lit = PIPE(P_LIGHT, 1, vs_main, fs_light);
    // What the light sees of her.
    D3D12_CLEAR_VALUE far_away = {.Format = DEPTH, .DepthStencil = {1, 0}};
    g.light = make(D3D12_HEAP_TYPE_DEFAULT, (D3D12_RESOURCE_DESC){.Dimension = D3D12_RESOURCE_DIMENSION_TEXTURE2D, .Width = LIGHT, .Height = LIGHT, .DepthOrArraySize = 1, .MipLevels = 1, .Format = DXGI_FORMAT_R32_TYPELESS, .SampleDesc = {1, 0}, .Flags = D3D12_RESOURCE_FLAG_ALLOW_DEPTH_STENCIL}, SEEN, &far_away);
    g.light_slot = slot_new(); if (!g.light || g.light_slot == NO_SLOT) return 0;
    D3D12_DEPTH_STENCIL_VIEW_DESC lv = {.Format = DEPTH, .ViewDimension = D3D12_DSV_DIMENSION_TEXTURE2D};
    ID3D12Device_CreateDepthStencilView(g.dev, g.light, &lv, cpu(g.dsv, 1, ID3D12Device_GetDescriptorHandleIncrementSize(g.dev, D3D12_DESCRIPTOR_HEAP_TYPE_DSV)));
    D3D12_SHADER_RESOURCE_VIEW_DESC ls = {.Format = DXGI_FORMAT_R32_FLOAT, .ViewDimension = D3D12_SRV_DIMENSION_TEXTURE2D, .Shader4ComponentMapping = D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING, .Texture2D = {.MipLevels = 1}};
    ID3D12Device_CreateShaderResourceView(g.dev, g.light, &ls, cpu(g.srv, g.light_slot, g.ss));
    if (!whole(&g.few) || !whole(&g.many) || !g.blit || !g.frost || !g.far_ || !g.lit) return 0;

    if (!g.headless) {
        DXGI_SWAP_CHAIN_DESC1 sd = {.Width = g.w, .Height = g.h, .Format = DXGI_FORMAT_B8G8R8A8_UNORM, .SampleDesc = {1, 0}, .BufferUsage = DXGI_USAGE_RENDER_TARGET_OUTPUT, .BufferCount = FRAMES, .SwapEffect = DXGI_SWAP_EFFECT_FLIP_DISCARD, .AlphaMode = DXGI_ALPHA_MODE_PREMULTIPLIED, .Flags = DXGI_SWAP_CHAIN_FLAG_FRAME_LATENCY_WAITABLE_OBJECT};
        IDXGISwapChain1 *s1; TRY(IDXGIFactory6_CreateSwapChainForComposition(fa, (IUnknown *)g.q, &sd, NULL, &s1));
        TRY(IDXGISwapChain1_QueryInterface(s1, &IID_IDXGISwapChain3, (void **)&g.sc)); IDXGISwapChain1_Release(s1);
        IDXGISwapChain3_SetMaximumFrameLatency(g.sc, 2); g.ready = IDXGISwapChain3_GetFrameLatencyWaitableObject(g.sc);
        TRY(DCompositionCreateDevice(NULL, &IID_DComp, (void **)&g.dc));
        TRY(SLOT(g.dc, 6, HWND, BOOL, void **)(g.dc, g.hwnd, TRUE, (void **)&g.target));
        TRY(SLOT(g.dc, 7, void **)(g.dc, (void **)&g.visual));
        TRY(SLOT(g.visual, 15, IUnknown *)(g.visual, (IUnknown *)g.sc));
        TRY(SLOT(g.target, 3, void *)(g.target, g.visual));
        TRY(SLOT(g.dc, 3)(g.dc));
    }
    return backs();
}
static int device(void) {
    IDXGIFactory6 *fa; TRY(CreateDXGIFactory2(0, &IID_IDXGIFactory6, (void **)&fa));
    IDXGIAdapter1 *ad = NULL; IDXGIFactory6_EnumAdapterByGpuPreference(fa, 0, DXGI_GPU_PREFERENCE_UNSPECIFIED, &IID_IDXGIAdapter1, (void **)&ad);
    int ok = device_on(fa, ad); DROP(ad); DROP(fa); return ok;
}

static void target_drop(Target *t) { bury(t->color, NO_SLOT); bury(t->depth, NO_SLOT); bury(t->flat, t->slot); memset(t, 0, sizeof *t); }

/// Everything of the device goes, with what is on it: an adapter gives the same device, the lost one too, for as long as something still holds it. The
/// handles stay good, of pictures and bodies that show nothing, until who has them drops them.
static void device_drop(void) {
    wait_for(g.turn); target_drop(&g.her); target_drop(&g.strip);
    for (int i = 0; i < OVERLAYS; i++) { Overlay *o = &g.overlay[i]; bury(o->r, o->slot); for (int f = 0; f < FRAMES; f++) bury(o->up[f], NO_SLOT); memset(o, 0, sizeof *o); }
    for (int i = 0; i < FRAMES; i++) { bury(g.ring[i].r, NO_SLOT); memset(&g.ring[i], 0, sizeof g.ring[i]); DROP(g.back[i]); DROP(g.alloc[i]); }
    AcquireSRWLockExclusive(&kept.lock);
    for (Pic *p = kept.pics; p; p = p->next) DROP(p->r);
    for (Body *b = kept.bodies; b; b = b->next) { for (uint32_t i = 0; i < b->parts; i++) { DROP(b->part[i].vb); DROP(b->part[i].ib); b->part[i].map = NULL; b->part[i].n = 0; } DROP(b->mats); b->mmap = NULL; }
    ReleaseSRWLockExclusive(&kept.lock);
    for (uint32_t i = 0; i < dead.n; i++) IUnknown_Release(dead.all[i].what);
    dead.n = 0; memset(dead.taken, 0, sizeof dead.taken); g.listed = 0;
    DROP(g.visual); DROP(g.target); DROP(g.dc); if (g.ready) { CloseHandle(g.ready); g.ready = NULL; } DROP(g.sc);
    inks_drop(&g.few); inks_drop(&g.many); DROP(g.blit); DROP(g.frost); DROP(g.far_); DROP(g.lit); DROP(g.light); DROP(g.root);
    for (uint32_t i = 0; i < up.nover; i++) DROP(up.overflow[i]);
    free(up.overflow); up.overflow = NULL; up.nover = 0; up.rover = 0;
    DROP(up.stage); up.smap = NULL; up.scap = 0; up.sused = 0; up.open = 0; up.dirty = 0; up.batch = 0;
    DROP(g.rtv); DROP(g.dsv); DROP(g.srv); DROP(g.cl); DROP(g.fence); DROP(up.cl); DROP(up.alloc); DROP(up.fence); DROP(g.q); DROP(g.dev);
}

// ------------------------------------------------------------------------------------------------ the window

static void tell(Event e) {
    if (e.kind == EV_MOVE && in.n) { Event *l = &in.all[(in.from + in.n - 1) % EVENTS]; if (l->kind == EV_MOVE) { *l = e; return; } }
    if (in.n == EVENTS) { in.from = (in.from + 1) % EVENTS; in.n--; }
    in.all[(in.from + in.n++) % EVENTS] = e;
}
static void mouse(int kind, LPARAM l, int data) { POINT p = {GET_X_LPARAM(l), GET_Y_LPARAM(l)}, s = p; ClientToScreen(g.hwnd, &s); tell((Event){kind, p.x, p.y, s.x, s.y, in.clicks, data}); }

static LRESULT CALLBACK proc(HWND h, UINT m, WPARAM w, LPARAM l) {
    switch (m) {
    case WM_DESTROY: PostQuitMessage(0); return 0;
    case WM_CLOSE: tell((Event){EV_CLOSE}); in.quit = 1; return 0;
    case WM_ERASEBKGND: return 1;
    case WM_SETCURSOR: SetCursor(LoadCursorW(NULL, (LPCWSTR)IDC_ARROW)); return TRUE;
    case WM_LBUTTONDOWN: {
        // A press that follows another in time and place is the next click of the same run.
        DWORD t = (DWORD)GetMessageTime(); int slop = MulDiv(4, GetDpiForWindow(h), 96), x = GET_X_LPARAM(l), y = GET_Y_LPARAM(l);
        in.clicks = in.clicks && t - in.when <= GetDoubleClickTime() && abs(x - in.px) <= slop && abs(y - in.py) <= slop ? in.clicks + 1 : 1;
        in.when = t; in.px = x; in.py = y; in.pressed = 1; SetCapture(h); mouse(EV_PRESS, l, 0);
        if (in.clicks % 2 == 0) mouse(EV_DOUBLE, l, 0);
        return 0;
    }
    case WM_MOUSEMOVE: {
        mouse(EV_MOVE, l, in.pressed); int slop = MulDiv(4, GetDpiForWindow(h), 96);
        // One that drags ends the run, but keeps its own number until it is over.
        if (in.pressed && (abs(GET_X_LPARAM(l) - in.px) > slop || abs(GET_Y_LPARAM(l) - in.py) > slop)) in.when = (DWORD)GetMessageTime() - 60000;
        return 0;
    }
    case WM_LBUTTONUP: if (in.pressed) { in.pressed = 0; mouse(EV_RELEASE, l, 0); ReleaseCapture(); } return 0;
    case WM_RBUTTONUP: mouse(EV_RCLICK, l, 0); return 0;
    // Something else took the mouse: `data` 1 says so.
    case WM_CAPTURECHANGED: if (in.pressed) { in.pressed = 0; POINT p; GetCursorPos(&p); POINT c = p; ScreenToClient(h, &c); tell((Event){EV_RELEASE, c.x, c.y, p.x, p.y, in.clicks, 1}); } return 0;
    case WM_MOUSEWHEEL: { POINT s = {GET_X_LPARAM(l), GET_Y_LPARAM(l)}, p = s; ScreenToClient(h, &p); tell((Event){EV_WHEEL, p.x, p.y, s.x, s.y, GET_KEYSTATE_WPARAM(w) & MK_CONTROL ? 1 : 0, GET_WHEEL_DELTA_WPARAM(w)}); return 0; }
    }
    return DefWindowProcW(h, m, w, l);
}

// Files over the window: a drop target of its own, for `WM_DROPFILES` says nothing until they fall.
static int has_files;
static HRESULT STDMETHODCALLTYPE dt_query(IDropTarget *t, REFIID id, void **o) { if (IsEqualIID(id, &IID_IUnknown) || IsEqualIID(id, &IID_IDropTarget)) { *o = t; return S_OK; } *o = NULL; return E_NOINTERFACE; }
static ULONG STDMETHODCALLTYPE dt_ref(IDropTarget *t) { (void)t; return 1; }
static FORMATETC hdrop = {CF_HDROP, NULL, DVASPECT_CONTENT, -1, TYMED_HGLOBAL};
static void over_at(int kind, POINTL p, int data) { POINT s = {p.x, p.y}, c = s; ScreenToClient(g.hwnd, &c); tell((Event){kind, c.x, c.y, s.x, s.y, 0, data}); }
static HRESULT STDMETHODCALLTYPE dt_enter(IDropTarget *t, IDataObject *d, DWORD k, POINTL p, DWORD *e) { (void)t; (void)k; /* Her own drag marks the window: it does not fall back on her. */ has_files = !GetPropW(g.hwnd, L"rika.drag") && IDataObject_QueryGetData(d, &hdrop) == S_OK; *e = has_files ? DROPEFFECT_COPY : DROPEFFECT_NONE; if (has_files) over_at(EV_HOVER, p, 1); return S_OK; }
static HRESULT STDMETHODCALLTYPE dt_over(IDropTarget *t, DWORD k, POINTL p, DWORD *e) { (void)t; (void)k; (void)p; *e = has_files ? DROPEFFECT_COPY : DROPEFFECT_NONE; return S_OK; }
static HRESULT STDMETHODCALLTYPE dt_leave(IDropTarget *t) { (void)t; if (has_files) tell((Event){EV_HOVER}); has_files = 0; return S_OK; }
static HRESULT STDMETHODCALLTYPE dt_drop(IDropTarget *t, IDataObject *d, DWORD k, POINTL p, DWORD *e) {
    (void)t; (void)k; *e = DROPEFFECT_NONE; STGMEDIUM m; if (!has_files) return S_OK;
    has_files = 0; over_at(EV_HOVER, p, 0); if (FAILED(IDataObject_GetData(d, &hdrop, &m))) return S_OK;
    UINT n = DragQueryFileW((HDROP)m.hGlobal, 0xffffffff, NULL, 0);
    for (uint32_t i = 0; i < in.nfiles; i++) free(in.files[i]);
    in.files = realloc(in.files, (n + 1) * sizeof *in.files); in.nfiles = 0;
    for (UINT i = 0; i < n; i++) {
        UINT c = DragQueryFileW((HDROP)m.hGlobal, i, NULL, 0);
        wchar_t *wide = malloc((size_t)(c + 1) * sizeof *wide);
        if (!wide) continue;
        DragQueryFileW((HDROP)m.hGlobal, i, wide, c + 1);
        char *u = rk_utf16_z_to_utf8_alloc(wide);
        free(wide);
        if (u) in.files[in.nfiles++] = u;
    }
    ReleaseStgMedium(&m); *e = DROPEFFECT_COPY; over_at(EV_FILES, p, (int)in.nfiles); return S_OK;
}
static IDropTargetVtbl dt_v = {dt_query, dt_ref, dt_ref, dt_enter, dt_over, dt_leave, dt_drop};
static IDropTarget dt = {&dt_v};

/// The window, clear and over everything, not seen until its first frame, and the device. `headless`: no window, a picture of that size.
int32_t rk_open(int32_t x, int32_t y, int32_t w, int32_t h, uint32_t headless) {
    g.w = w; g.h = h; g.headless = headless != 0;
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    g.timer = CreateWaitableTimerExW(NULL, NULL, CREATE_WAITABLE_TIMER_HIGH_RESOLUTION, TIMER_ALL_ACCESS); g.wake = CreateEventW(NULL, 0, 0, NULL);
    if (!g.headless) {
        OleInitialize(NULL);
        WNDCLASSW wc = {.lpfnWndProc = proc, .hInstance = GetModuleHandleW(NULL), .lpszClassName = L"rika-pet"}; RegisterClassW(&wc);
        // A click goes through until the first mask says where she is.
        g.hwnd = CreateWindowExW(WS_EX_NOREDIRECTIONBITMAP | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_LAYERED | WS_EX_TRANSPARENT, wc.lpszClassName, L"Rika", WS_POPUP, x, y, w, h, NULL, NULL, wc.hInstance, NULL);
        if (!g.hwnd) return 0;
        RegisterDragDrop(g.hwnd, &dt);
    }
    g.open = 1; return device();
}
void rk_close(void) {
    if (!g.open) return;
    AcquireSRWLockExclusive(&up.lock); device_drop(); ReleaseSRWLockExclusive(&up.lock);
    if (g.hwnd) { RevokeDragDrop(g.hwnd); DestroyWindow(g.hwnd); g.hwnd = NULL; OleUninitialize(); }
    g.open = 0;
}
uint64_t rk_window(void) { return (uint64_t)(uintptr_t)g.hwnd; }
/// Moves and sizes the canvas, without activating it. The next frame is of its new size.
int32_t rk_place(int32_t x, int32_t y, int32_t w, int32_t h) {
    if (g.headless) { if (w != g.w || h != g.h) { wait_for(g.turn); DROP(g.back[0]); g.w = w; g.h = h; return g.lost || backs(); } return 1; }
    return SetWindowPos(g.hwnd, NULL, x, y, w, h, SWP_NOZORDER | SWP_NOACTIVATE);
}
int32_t rk_visible(uint32_t on) { if (!g.hwnd) return 1; g.shown = 1; ShowWindow(g.hwnd, on ? SW_SHOWNOACTIVATE : SW_HIDE); return 1; }
/// Keeps her window above other windows, or lets other windows cover her.
int32_t rk_topmost(uint32_t on) {
    if (!g.hwnd) return 1;
    return SetWindowPos(g.hwnd, on ? HWND_TOPMOST : HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE) != 0;
}
/// Clicks go to what is behind her, or to her.
int32_t rk_through(uint32_t on) {
    if (!g.hwnd) return 1;
    LONG_PTR ex = GetWindowLongPtrW(g.hwnd, GWL_EXSTYLE), both = WS_EX_TRANSPARENT | WS_EX_LAYERED, want = on ? ex | both : ex & ~both;
    if (want == ex) return 1;
    SetLastError(0); return SetWindowLongPtrW(g.hwnd, GWL_EXSTYLE, want) || !GetLastError();
}
/// Sleeps `ns`, or until something comes. 0: she has to leave; 1: the time is up; 2: there are events, or `rk_wake` was called.
int32_t rk_wait(uint64_t ns) {
    LARGE_INTEGER d = {.QuadPart = -(int64_t)(ns / 100)}; if (d.QuadPart) SetWaitableTimer(g.timer, &d, 0, NULL, NULL, 0);
    HANDLE on[2] = {g.wake, g.timer}; DWORD n = d.QuadPart ? 2 : 1; MSG m; int came = 0;
    for (;;) {
        DWORD r = g.hwnd ? MsgWaitForMultipleObjectsEx(n, on, d.QuadPart ? INFINITE : 0, QS_ALLINPUT, MWMO_INPUTAVAILABLE) : WaitForMultipleObjects(n, on, FALSE, d.QuadPart ? INFINITE : 0);
        while (g.hwnd && PeekMessageW(&m, NULL, 0, 0, PM_REMOVE)) { if (m.message == WM_QUIT) in.quit = 1; TranslateMessage(&m); DispatchMessageW(&m); }
        if (in.quit) return 0;
        if (r == WAIT_OBJECT_0) came = 1;
        if (in.n || came) return 2;
        if (r == WAIT_TIMEOUT || r == WAIT_OBJECT_0 + 1 || r == WAIT_FAILED) return 1;
    }
}
/// From any thread: the wait ends now.
void rk_wake(void) { if (g.wake) SetEvent(g.wake); }
/// The oldest event that was not read yet. 0: none.
int32_t rk_event(Event *e) { if (!in.n) return 0; *e = in.all[in.from]; in.from = (in.from + 1) % EVENTS; in.n--; return 1; }
/// The path of a file that fell on her, in UTF-8. Gives its length, or 0.
uint64_t rk_dropped(uint32_t i, uint8_t *out, size_t n) { if (i >= in.nfiles) return 0; size_t l = strlen(in.files[i]); if (l <= n) memcpy(out, in.files[i], l); return l; }

/// The device is gone: everything that was on it has to be sent again after `rk_recover`.
int32_t rk_lost(void) { return g.lost; }
int32_t rk_recover(void) { AcquireSRWLockExclusive(&up.lock); device_drop(); int ok = device(); if (!ok) g.lost = 1; ReleaseSRWLockExclusive(&up.lock); return ok; }
/// Waits for the frames on their way and gives back what they held.
void rk_settle(void) { if (!g.begun) wait_for(g.turn); reap(); }

// ------------------------------------------------------------------------------------------------ what is sent

static int up_enter(void) {
    LONG me = (LONG)GetCurrentThreadId();
    if (InterlockedOr(&up.owner, 0) == me) return 0;
    AcquireSRWLockExclusive(&up.lock);
    InterlockedExchange(&up.owner, me);
    return 1;
}
static void up_leave(int took) {
    if (took) { InterlockedExchange(&up.owner, 0); ReleaseSRWLockExclusive(&up.lock); }
}
static void up_drop_overflow(void) {
    for (uint32_t i = 0; i < up.nover; i++) DROP(up.overflow[i]);
    up.nover = 0;
}
static int up_begin(void) {
    if (g.lost || !up.cl) return 0;
    if (FAILED(told(ID3D12CommandAllocator_Reset(up.alloc), __LINE__)) || FAILED(told(ID3D12GraphicsCommandList_Reset(up.cl, up.alloc, NULL), __LINE__))) return 0;
    up.open = 1; up.dirty = 0; up.sused = 0; return 1;
}
static int up_end(void) {
    if (!up.open) return 0;
    up.open = 0;
    int ok = SUCCEEDED(told(ID3D12GraphicsCommandList_Close(up.cl), __LINE__));
    if (ok && up.dirty) {
        ID3D12CommandList *l = (ID3D12CommandList *)up.cl; ID3D12CommandQueue_ExecuteCommandLists(g.q, 1, &l);
        ID3D12CommandQueue_Signal(g.q, up.fence, ++up.turn); ID3D12Fence_SetEventOnCompletion(up.fence, up.turn, up.done); WaitForSingleObject(up.done, INFINITE);
        ok = ID3D12Device_GetDeviceRemovedReason(g.dev) == S_OK;
        if (!ok) g.lost = 1;
    }
    up.dirty = 0; up.sused = 0; up_drop_overflow(); return ok;
}
static int up_flush(void) { return up_end() && up_begin(); }
static uint8_t *up_overflow(uint64_t size, ID3D12Resource **buf, uint64_t *off) {
    ID3D12Resource *o = buffer(D3D12_HEAP_TYPE_UPLOAD, size, D3D12_RESOURCE_STATE_GENERIC_READ); void *m = NULL;
    if (!o || FAILED(ID3D12Resource_Map(o, 0, NULL, &m))) { DROP(o); return NULL; }
    if (up.nover == up.rover) {
        uint32_t room = up.rover ? up.rover * 2 : 8;
        ID3D12Resource **next = realloc(up.overflow, room * sizeof *up.overflow);
        if (!next) { DROP(o); return NULL; }
        up.overflow = next; up.rover = room;
    }
    up.overflow[up.nover++] = o; *buf = o; *off = 0; return (uint8_t *)m;
}
static uint8_t *up_stage(uint64_t size, uint64_t align, ID3D12Resource **buf, uint64_t *off) {
    if (!size || !up.open) return NULL;
    uint64_t at = (up.sused + align - 1) & ~(align - 1);
    if (up.stage && at + size <= up.scap) { up.sused = at + size; *buf = up.stage; *off = at; return up.smap + at; }
    if (up.stage && up.dirty) {
        if (!up_flush()) return NULL;
        if (size <= up.scap) { up.sused = size; *buf = up.stage; *off = 0; return up.smap; }
    }
    if (size <= STAGE_MAX) {
        uint64_t cap = up.scap ? up.scap : (uint64_t)STAGE_INIT;
        while (cap < size) cap *= 2;
        if (cap > STAGE_MAX) cap = STAGE_MAX;
        DROP(up.stage); up.smap = NULL; up.scap = 0; up.sused = 0;
        ID3D12Resource *s = buffer(D3D12_HEAP_TYPE_UPLOAD, cap, D3D12_RESOURCE_STATE_GENERIC_READ); void *m = NULL;
        if (s && SUCCEEDED(ID3D12Resource_Map(s, 0, NULL, &m))) {
            up.stage = s; up.smap = (uint8_t *)m; up.scap = cap; up.sused = size; *buf = up.stage; *off = 0; return up.smap;
        }
        DROP(s);
    }
    return up_overflow(size, buf, off);
}

/// Starts a batched GPU upload on this thread: `rk_picture` and `rk_part` share one command list until `rk_upload_end`.
int32_t rk_upload_begin(void) {
    int took = up_enter();
    if (up.batch > 0) { up.batch++; return 1; }
    if (!up_begin()) { up_leave(took); return 0; }
    up.batch = 1; return 1;
}
/// Submits and waits on the active upload batch started by `rk_upload_begin`.
int32_t rk_upload_end(void) {
    if (InterlockedOr(&up.owner, 0) != (LONG)GetCurrentThreadId() || up.batch <= 0) return 0;
    if (--up.batch > 0) return 1;
    int ok = up_end();
    up_leave(1); return ok;
}

/// Every level of a picture, in BC7 blocks. Gives its handle, or 0. Who asks for it holds it: `rk_picture_drop`.
uint64_t rk_picture(uint32_t w, uint32_t h, uint32_t levels, const uint8_t *blocks, size_t size) {
    int took = up_enter(); Pic *p = NULL; uint32_t slot = NO_SLOT; ID3D12Resource *r = NULL; int opened = 0;
    if (g.lost || !up.cl || !w || !h || !levels || levels > 16) goto out;
    if (up.batch && !up.open) goto out;
    slot = slot_new(); if (slot == NO_SLOT) goto out;
    D3D12_RESOURCE_DESC t = {.Dimension = D3D12_RESOURCE_DIMENSION_TEXTURE2D, .Width = w, .Height = h, .DepthOrArraySize = 1, .MipLevels = (UINT16)levels, .Format = DXGI_FORMAT_BC7_UNORM_SRGB, .SampleDesc = {1, 0}};
    D3D12_PLACED_SUBRESOURCE_FOOTPRINT fp[16]; UINT rows[16]; UINT64 rb[16], total = 0, asks = 0;
    ID3D12Device_GetCopyableFootprints(g.dev, &t, 0, levels, 0, fp, rows, rb, &total);
    for (uint32_t l = 0; l < levels; l++) asks += rows[l] * rb[l];
    if (asks > size) goto out;
    r = make(D3D12_HEAP_TYPE_DEFAULT, t, D3D12_RESOURCE_STATE_COPY_DEST, NULL);
    p = calloc(1, sizeof *p);
    if (!r || !p) { free(p); p = NULL; goto out; }
    if (!up.batch) { if (!up_begin()) { free(p); p = NULL; goto out; } opened = 1; }
    ID3D12Resource *u = NULL; uint64_t off = 0;
    uint8_t *m = up_stage(total, D3D12_TEXTURE_DATA_PLACEMENT_ALIGNMENT, &u, &off);
    if (!m) { free(p); p = NULL; goto out; }
    const uint8_t *from = blocks;
    for (uint32_t l = 0; l < levels; l++) for (UINT i = 0; i < rows[l]; i++, from += rb[l]) memcpy(m + fp[l].Offset + (size_t)i * fp[l].Footprint.RowPitch, from, rb[l]);
    for (uint32_t l = 0; l < levels; l++) {
        D3D12_PLACED_SUBRESOURCE_FOOTPRINT placed = fp[l]; placed.Offset += off;
        D3D12_TEXTURE_COPY_LOCATION a = {r, D3D12_TEXTURE_COPY_TYPE_SUBRESOURCE_INDEX, .SubresourceIndex = l}, b = {u, D3D12_TEXTURE_COPY_TYPE_PLACED_FOOTPRINT, .PlacedFootprint = placed};
        ID3D12GraphicsCommandList_CopyTextureRegion(up.cl, &a, 0, 0, 0, &b, NULL);
    }
    barrier(up.cl, r, D3D12_RESOURCE_STATE_COPY_DEST, SEEN);
    up.dirty = 1;
    ID3D12Device_CreateShaderResourceView(g.dev, r, NULL, cpu(g.srv, slot, g.ss));
    *p = (Pic){r, slot, 1, g.device}; r = NULL; JOIN(kept.pics, p);
out:
    if (opened) up_end();
    if (!p && slot != NO_SLOT) { AcquireSRWLockExclusive(&dead.lock); dead.taken[slot] = 0; ReleaseSRWLockExclusive(&dead.lock); }
    DROP(r); up_leave(took); return (uint64_t)(uintptr_t)p;
}
void rk_picture_keep(uint64_t h) { if (h) InterlockedIncrement(&((Pic *)(uintptr_t)h)->refs); }
void rk_picture_drop(uint64_t h) {
    Pic *p = (Pic *)(uintptr_t)h; if (!p || InterlockedDecrement(&p->refs)) return;
    AcquireSRWLockExclusive(&kept.lock); PART(p); bury(p->r, p->slot); ReleaseSRWLockExclusive(&kept.lock); free(p);
}

/// One model on the GPU, empty: `rk_look` and `rk_part` fill it.
uint64_t rk_body(uint32_t looks, uint32_t skins) {
    int took = up_enter(); Body *b = NULL;
    if (!g.lost && g.dev) {
        b = calloc(1, sizeof *b); b->device = g.device; b->looks = looks; b->skins = skins; b->look = calloc(looks + 1, sizeof *b->look); b->skin = calloc(skins + 1, sizeof *b->skin);
        b->mats = buffer(D3D12_HEAP_TYPE_UPLOAD, (uint64_t)(looks + 1) * 256, D3D12_RESOURCE_STATE_GENERIC_READ); if (b->mats) ID3D12Resource_Map(b->mats, 0, NULL, (void **)&b->mmap);
        JOIN(kept.bodies, b);
    }
    up_leave(took); return (uint64_t)(uintptr_t)b;
}
/// A material with its two pictures, which stay as long as it does.
int32_t rk_look(uint64_t body, uint32_t i, const float *look, uint64_t base, uint64_t glow, uint32_t blend) {
    Body *b = (Body *)(uintptr_t)body; if (!b || i >= b->looks || !base || !glow) return 0;
    int took = up_enter(); int ok = b->mmap != NULL;
    if (ok) { memcpy(b->mmap + i * 256, look, 96); rk_picture_keep(base); rk_picture_keep(glow); b->look[i] = (Look){(Pic *)(uintptr_t)base, (Pic *)(uintptr_t)glow, blend, ((const uint32_t *)look)[20], look[19], look[22]}; }
    up_leave(took); return ok;
}
/// One mesh. `moves`: its vertices change while she speaks.
int32_t rk_part(uint64_t body, const void *v, size_t vn, const uint32_t *i, size_t n, uint32_t skin, uint32_t look, uint32_t moves) {
    Body *b = (Body *)(uintptr_t)body; if (!b) return 0;
    int took = up_enter(); int ok = 0, opened = 0; Part p = {.n = (uint32_t)n, .skin = skin, .look = look}; uint64_t vs = (uint64_t)vn * 64, is = (uint64_t)n * 4;
    // An empty one keeps its place.
    if (!vn || !n) { p.n = 0; ok = 1; goto out; }
    if (b->device != g.device || g.lost || !up.cl || (up.batch && !up.open)) goto out;
    p.ib = buffer(D3D12_HEAP_TYPE_DEFAULT, is, D3D12_RESOURCE_STATE_COMMON);
    if (moves) {
        p.vb = buffer(D3D12_HEAP_TYPE_UPLOAD, vs * FRAMES, D3D12_RESOURCE_STATE_GENERIC_READ);
        if (p.vb && SUCCEEDED(ID3D12Resource_Map(p.vb, 0, NULL, (void **)&p.map))) for (int f = 0; f < FRAMES; f++) memcpy(p.map + vs * f, v, vs);
    } else {
        p.vb = buffer(D3D12_HEAP_TYPE_DEFAULT, vs, D3D12_RESOURCE_STATE_COMMON);
    }
    if (!p.ib || !p.vb || (moves && !p.map)) goto out;
    if (!up.batch) { if (!up_begin()) goto out; opened = 1; }
    ID3D12Resource *u = NULL; uint64_t off = 0;
    uint8_t *m = up_stage(moves ? is : is + vs, 4, &u, &off);
    if (!m) goto out;
    memcpy(m, i, is);
    ID3D12GraphicsCommandList_CopyBufferRegion(up.cl, p.ib, 0, u, off, is);
    if (!moves) {
        memcpy(m + is, v, vs);
        ID3D12GraphicsCommandList_CopyBufferRegion(up.cl, p.vb, 0, u, off + is, vs);
    }
    up.dirty = 1;
    p.v = (D3D12_VERTEX_BUFFER_VIEW){ID3D12Resource_GetGPUVirtualAddress(p.vb), (UINT)vs, 64};
    p.i = (D3D12_INDEX_BUFFER_VIEW){ID3D12Resource_GetGPUVirtualAddress(p.ib), (UINT)is, DXGI_FORMAT_R32_UINT};
    ok = 1;
out:
    if (opened) up_end();
    if (!ok) { DROP(p.vb); DROP(p.ib); p.n = 0; p.map = NULL; }
    b->part = realloc(b->part, (b->parts + 1) * sizeof p); b->part[b->parts++] = p; up_leave(took); return ok;
}
/// Its memory goes back once no frame uses it.
void rk_body_drop(uint64_t body) {
    Body *b = (Body *)(uintptr_t)body; if (!b) return;
    AcquireSRWLockExclusive(&kept.lock); PART(b);
    for (uint32_t i = 0; i < b->parts; i++) { bury(b->part[i].vb, NO_SLOT); bury(b->part[i].ib, NO_SLOT); }
    bury(b->mats, NO_SLOT); ReleaseSRWLockExclusive(&kept.lock);
    for (uint32_t i = 0; i < b->looks; i++) { rk_picture_drop((uint64_t)(uintptr_t)b->look[i].base); rk_picture_drop((uint64_t)(uintptr_t)b->look[i].glow); }
    free(b->part); free(b->look); free(b->skin); free(b);
}

// ------------------------------------------------------------------------------------------------ where she is drawn

static int target_make(Target *t, uint32_t w, uint32_t h, uint32_t samples, uint32_t rtv, int depth) {
    Target n = {.w = w, .h = h, .samples = samples, .slot = slot_new()}; if (n.slot == NO_SLOT) return 0;
    D3D12_CLEAR_VALUE cc = {.Format = RGBA}, cd = {.Format = DEPTH, .DepthStencil = {1, 0}};
    D3D12_RESOURCE_DESC d = {.Dimension = D3D12_RESOURCE_DIMENSION_TEXTURE2D, .Width = w, .Height = h, .DepthOrArraySize = 1, .MipLevels = 1, .Format = RGBA, .SampleDesc = {samples, 0}, .Flags = D3D12_RESOURCE_FLAG_ALLOW_RENDER_TARGET};
    n.color = make(D3D12_HEAP_TYPE_DEFAULT, d, D3D12_RESOURCE_STATE_RENDER_TARGET, &cc);
    if (depth) { d.Format = DEPTH; d.Flags = D3D12_RESOURCE_FLAG_ALLOW_DEPTH_STENCIL | D3D12_RESOURCE_FLAG_DENY_SHADER_RESOURCE; n.depth = make(D3D12_HEAP_TYPE_DEFAULT, d, D3D12_RESOURCE_STATE_DEPTH_WRITE, &cd); }
    d.Format = RGBA; d.Flags = 0; d.SampleDesc.Count = 1; n.flat = make(D3D12_HEAP_TYPE_DEFAULT, d, D3D12_RESOURCE_STATE_RESOLVE_DEST, NULL);
    target_drop(t); *t = n; if (!n.color || !n.flat || (depth && !n.depth)) return 0;
    ID3D12Device_CreateRenderTargetView(g.dev, n.color, NULL, cpu(g.rtv, rtv, g.rs)); if (depth) ID3D12Device_CreateDepthStencilView(g.dev, n.depth, NULL, cpu(g.dsv, 0, 0));
    ID3D12Device_CreateShaderResourceView(g.dev, n.flat, NULL, cpu(g.srv, n.slot, g.ss)); return 1;
}
/// The room she is drawn in, in pixels of its own. 0 by 0: none. `twice`: at twice her size.
int32_t rk_target(uint32_t w, uint32_t h, uint32_t twice) { if (!w || !h) { target_drop(&g.her); return 1; } return target_make(&g.her, w, h, twice ? g.least : MANY, FRAMES, 1); }
/// Where the frost is drawn before she is: as wide as the edge she sits on, and low.
int32_t rk_strip(uint32_t w, uint32_t h) { if (!w || !h) { target_drop(&g.strip); return 1; } return target_make(&g.strip, w, h, MANY, FRAMES + 1, 0); }

/// A picture to lay over her: `w` by `h` pixels of blue, green, red and alpha, as they go to the screen, already multiplied by their alpha. It goes
/// with the next frame. 0 by 0 gives its memory back.
int32_t rk_overlay(uint32_t i, uint32_t w, uint32_t h, const uint8_t *px, size_t size) {
    if (i >= OVERLAYS || g.lost) return 0;
    Overlay *o = &g.overlay[i];
    if (!w || !h) { bury(o->r, o->slot); for (int f = 0; f < FRAMES; f++) bury(o->up[f], NO_SLOT); memset(o, 0, sizeof *o); return 1; }
    if (size < (size_t)w * h * 4) return 0;
    D3D12_RESOURCE_DESC d = {.Dimension = D3D12_RESOURCE_DIMENSION_TEXTURE2D, .Width = w, .Height = h, .DepthOrArraySize = 1, .MipLevels = 1, .Format = RGBA, .SampleDesc = {1, 0}};
    if (!o->r || o->w != w || o->h != h) {
        bury(o->r, o->slot); o->r = NULL; o->w = 0; o->h = 0; o->fresh = 0;
        uint32_t s = slot_new(); if (s == NO_SLOT) return 0;
        ID3D12Resource *r = make(D3D12_HEAP_TYPE_DEFAULT, d, SEEN, NULL);
        if (!r) { AcquireSRWLockExclusive(&dead.lock); dead.taken[s] = 0; ReleaseSRWLockExclusive(&dead.lock); return 0; }
        o->r = r; o->slot = s; o->w = w; o->h = h;
        ID3D12Device_CreateShaderResourceView(g.dev, o->r, NULL, cpu(g.srv, s, g.ss));
    }
    uint32_t f = o->fresh ? o->up_idx : (o->up_idx + 1) % FRAMES;
    wait_for(o->up_at[f]);
    uint32_t pitch = (w * 4 + 255) & ~255u;
    uint64_t need = (uint64_t)pitch * h;
    if (!o->up[f] || o->up_cap[f] < need) {
        ID3D12Resource *b = buffer(D3D12_HEAP_TYPE_UPLOAD, need, D3D12_RESOURCE_STATE_GENERIC_READ);
        uint8_t *m = NULL;
        if (!b || FAILED(ID3D12Resource_Map(b, 0, NULL, (void **)&m))) { DROP(b); return 0; }
        bury(o->up[f], NO_SLOT);
        o->up[f] = b; o->up_map[f] = m; o->up_cap[f] = need; o->up_at[f] = 0;
    }
    for (uint32_t y = 0; y < h; y++) memcpy(o->up_map[f] + (size_t)y * pitch, px + (size_t)y * w * 4, (size_t)w * 4);
    o->up_idx = f; o->fresh = 1; return 1;
}
/// Lays it over her in the next frame, after the ones before.
int32_t rk_over(uint32_t i, float x, float y, float w, float h, float opacity) { if (i >= OVERLAYS || g.listed == OVERLAYS * 2) return 0; g.list[g.listed++] = (Over){i, x, y, w, h, opacity}; return 1; }

// ------------------------------------------------------------------------------------------------ one frame

/// Room for what one frame brings. It grows with what she carries.
static uint8_t *room(uint64_t n, uint64_t *at) {
    Ring *r = &g.ring[g.now]; n = (n + 255) & ~255ull;
    if (r->used + n > r->size) {
        uint64_t size = r->size ? r->size * 2 : 65536; while (size < n) size *= 2;
        ID3D12Resource *b = buffer(D3D12_HEAP_TYPE_UPLOAD, size, D3D12_RESOURCE_STATE_GENERIC_READ); void *m;
        if (!b || FAILED(ID3D12Resource_Map(b, 0, NULL, &m))) { DROP(b); return NULL; }
        bury(r->r, NO_SLOT); *r = (Ring){b, m, size, 0};
    }
    *at = ID3D12Resource_GetGPUVirtualAddress(r->r) + r->used; uint8_t *p = r->map + r->used; r->used += n; return p;
}

/// Adds up what the frame that held this place took.
static void tally(void) {
    uint64_t *t, rate; if (!g.clock || !g.timed[g.now]) return;
    D3D12_RANGE r = {g.now * STEPS * 8, (g.now + 1) * STEPS * 8}, none = {0, 0};
    if (FAILED(ID3D12Resource_Map(g.ticks, 0, &r, (void **)&t)) || FAILED(ID3D12CommandQueue_GetTimestampFrequency(g.q, &rate))) return;
    t += g.now * STEPS; for (int i = 1; i < STEPS; i++) g.step[i] += (double)(t[i] - t[i - 1]) / rate; g.step[0] += (double)(t[STEPS - 1] - t[0]) / rate;
    ID3D12Resource_Unmap(g.ticks, 0, &none); g.timed[g.now] = 0; g.frames++;
}
/// From now on the card tells how long each step takes. `out`: microseconds a frame since the last call, the whole and then light, solid, line,
/// see-through, smoothing and canvas. Only the `--time-` runs ask.
int32_t rk_time(double *out, size_t n) {
    if (!g.clock) {
        D3D12_QUERY_HEAP_DESC d = {D3D12_QUERY_HEAP_TYPE_TIMESTAMP, FRAMES * STEPS}; TRY(ID3D12Device_CreateQueryHeap(g.dev, &d, &IID_ID3D12QueryHeap, (void **)&g.clock));
        g.ticks = buffer(D3D12_HEAP_TYPE_READBACK, FRAMES * STEPS * 8, D3D12_RESOURCE_STATE_COPY_DEST);
    }
    for (size_t i = 0; i < STEPS && i < n; i++) { out[i] = g.frames ? g.step[i] / g.frames * 1e6 : 0; g.step[i] = 0; }
    g.frames = 0; return 1;
}

/// Waits for a free frame. The calls below fill it and `rk_show` sends it. 0: the device is lost.
int32_t rk_begin(void) {
    if (g.begun) return 1;
    if (g.lost || ID3D12Device_GetDeviceRemovedReason(g.dev) != S_OK) { g.lost = 1; return 0; }
    if (!g.headless) {
        RECT c; GetClientRect(g.hwnd, &c);
        if ((c.right != g.w || c.bottom != g.h) && c.right > 0 && c.bottom > 0) {
            wait_for(g.turn); for (int i = 0; i < FRAMES; i++) DROP(g.back[i]);
            g.w = c.right; g.h = c.bottom; if (FAILED(told(IDXGISwapChain3_ResizeBuffers(g.sc, FRAMES, g.w, g.h, DXGI_FORMAT_UNKNOWN, DXGI_SWAP_CHAIN_FLAG_FRAME_LATENCY_WAITABLE_OBJECT), __LINE__)) || !backs()) { g.lost = 1; return 0; }
        }
        WaitForSingleObject(g.ready, 100); g.now = (int)IDXGISwapChain3_GetCurrentBackBufferIndex(g.sc);
    } else g.now = (g.now + 1) % FRAMES;
    wait_for(g.at[g.now]); tally(); reap(); ID3D12CommandAllocator_Reset(g.alloc[g.now]); ID3D12GraphicsCommandList_Reset(g.cl, g.alloc[g.now], NULL);
    g.ring[g.now].used = 0; g.props.SizeInBytes = 0; g.begun = 1; return 1;
}
/// The size of the canvas now.
void rk_size(int32_t *w, int32_t *h) { *w = g.w; *h = g.h; }
/// No matrices: the parts on that skin are not drawn.
int32_t rk_skin(uint64_t body, uint32_t i, const float *m, size_t n) { Body *b = (Body *)(uintptr_t)body; if (!b || i >= b->skins) return 0; if (!n) { b->skin[i] = 0; return 1; } uint8_t *p = room(n * 4, &b->skin[i]); if (!p) return 0; memcpy(p, m, n * 4); return 1; }
/// What the hair of a body lies on, for this frame.
int32_t rk_under(uint64_t body, const float *v, size_t n) { Body *b = (Body *)(uintptr_t)body; if (!b) return 0; b->under = 0; uint8_t *p = n ? room(n * 4, &b->under) : NULL; if (!p) return 0; memcpy(p, v, n * 4); return 1; }
/// The vertices of a part that moves, for this frame alone: each of the `FRAMES` has its own.
int32_t rk_face(uint64_t body, uint32_t part, const void *v, size_t n) { Body *b = (Body *)(uintptr_t)body; if (!b || part >= b->parts) return 0; Part *p = &b->part[part]; if (!p->map || n * 64 != p->v.SizeInBytes) return 0; memcpy(p->map + n * 64 * g.now, v, n * 64); return 1; }
int32_t rk_props(const void *v, size_t n) { uint64_t at; if (!n) return 1; uint8_t *p = room(n * 32, &at); if (!p) return 0; memcpy(p, v, n * 32); g.props = (D3D12_VERTEX_BUFFER_VIEW){at, (UINT)(n * 32), 32}; return 1; }

/// As `Shot` in `renderer.blood`.
typedef struct {
    float camera[16], strip_camera[16], far_camera[16], light[16], stand[4], frost[4], mood[4], region[4], strip[4]; float presence, factor; uint32_t hidden, over, frosted, all; uint64_t body, before, familiar, held;
} Shot;
typedef struct { float view_proj[16], stand[4], frost[4], window[4], light[16], pixel[4]; } FrameU;
static void frame(const Shot *s, const float *camera, float a, float b, float c, float d) {
    uint64_t at; FrameU *u = (FrameU *)room(sizeof *u, &at); if (!u) return;
    memcpy(u->view_proj, camera, 64); memcpy(u->stand, s->stand, 16); memcpy(u->frost, s->frost, 16); u->window[0] = a; u->window[1] = b; u->window[2] = c; u->window[3] = d;
    memcpy(u->light, s->light, 64); u->pixel[0] = 1 / max(s->region[3], 1.0f); u->pixel[1] = s->mood[0]; u->pixel[2] = s->mood[1];
    ID3D12GraphicsCommandList_SetGraphicsRootConstantBufferView(g.cl, ROOT_FRAME, at);
}
static void look_at(float x, float y, float w, float h) {
    D3D12_VIEWPORT vp = {x, y, w, h, 0, 1}; D3D12_RECT sr = {0, 0, 16384, 16384}; ID3D12GraphicsCommandList_RSSetViewports(g.cl, 1, &vp); ID3D12GraphicsCommandList_RSSetScissorRects(g.cl, 1, &sr);
}
static void clear(uint32_t rtv, int depth) {
    D3D12_CPU_DESCRIPTOR_HANDLE rt = cpu(g.rtv, rtv, g.rs), ds = cpu(g.dsv, 0, 0); float zero[4] = {0};
    ID3D12GraphicsCommandList_OMSetRenderTargets(g.cl, 1, &rt, FALSE, depth ? &ds : NULL); ID3D12GraphicsCommandList_ClearRenderTargetView(g.cl, rt, zero, 0, NULL);
    if (depth) ID3D12GraphicsCommandList_ClearDepthStencilView(g.cl, ds, D3D12_CLEAR_FLAG_DEPTH, 1, 0, 0, NULL);
}
static void flatten(Target *t) {
    barrier(g.cl, t->color, D3D12_RESOURCE_STATE_RENDER_TARGET, D3D12_RESOURCE_STATE_RESOLVE_SOURCE);
    ID3D12GraphicsCommandList_ResolveSubresource(g.cl, t->flat, 0, t->color, 0, RGBA);
    barrier(g.cl, t->color, D3D12_RESOURCE_STATE_RESOLVE_SOURCE, D3D12_RESOURCE_STATE_RENDER_TARGET); barrier(g.cl, t->flat, D3D12_RESOURCE_STATE_RESOLVE_DEST, SEEN);
}
static void mark(uint32_t i) { if (g.clock) ID3D12GraphicsCommandList_EndQuery(g.cl, g.clock, D3D12_QUERY_TYPE_TIMESTAMP, g.now * STEPS + i); }
static void lay(uint32_t slot) { ID3D12GraphicsCommandList_SetGraphicsRootDescriptorTable(g.cl, ROOT_BASE, gpu(slot)); ID3D12GraphicsCommandList_DrawInstanced(g.cl, 3, 1, 0, 0); }
static void triangles(ID3D12PipelineState *p, uint32_t from, uint32_t to) {
    if (from >= to || !g.props.SizeInBytes) return;
    ID3D12GraphicsCommandList_SetPipelineState(g.cl, p); ID3D12GraphicsCommandList_IASetVertexBuffers(g.cl, 0, 1, &g.props); ID3D12GraphicsCommandList_DrawInstanced(g.cl, to - from, 1, from, 0);
}
/// `pass`: one of PASS_. `blend`: the see-through parts, or the solid ones.
static void wear(Body *b, uint32_t blend, uint32_t old, uint32_t pass) {
    ID3D12GraphicsCommandList *c = g.cl; if (!b || !b->mats) return;
    ID3D12GraphicsCommandList_SetGraphicsRoot32BitConstant(c, ROOT_OLD, old | pass << 1, 0);
    // Who has nothing under her hair says so.
    uint64_t under = b->under; if (!under) { uint8_t *none = room(16, &under); if (!none) return; memset(none, 0, 16); }
    ID3D12GraphicsCommandList_SetGraphicsRootShaderResourceView(c, ROOT_UNDER, under);
    for (uint32_t i = 0; i < b->parts; i++) {
        Part *p = &b->part[i]; if (!p->n || p->look >= b->looks || p->skin >= b->skins) continue;
        Look *l = &b->look[p->look]; if (!l->base || l->blend != blend || !b->skin[p->skin] || (pass == PASS_LINE && l->line <= 0) || (pass == PASS_LIGHT && l->airy > 0) || (pass == PASS_THROUGH && l->kind != KIND_LASH && l->kind != KIND_EYE)) continue;
        D3D12_VERTEX_BUFFER_VIEW v = p->v; if (p->map) v.BufferLocation += (uint64_t)v.SizeInBytes * g.now;
        ID3D12GraphicsCommandList_SetGraphicsRootConstantBufferView(c, ROOT_LOOK, ID3D12Resource_GetGPUVirtualAddress(b->mats) + p->look * 256); ID3D12GraphicsCommandList_SetGraphicsRootShaderResourceView(c, ROOT_JOINTS, b->skin[p->skin]);
        ID3D12GraphicsCommandList_SetGraphicsRootDescriptorTable(c, ROOT_BASE, gpu(l->base->slot)); ID3D12GraphicsCommandList_SetGraphicsRootDescriptorTable(c, ROOT_GLOW, gpu(l->glow->slot));
        ID3D12GraphicsCommandList_IASetVertexBuffers(c, 0, 1, &v); ID3D12GraphicsCommandList_IASetIndexBuffer(c, &p->i); ID3D12GraphicsCommandList_DrawIndexedInstanced(c, p->n, 1, 0, 0, 0);
    }
}

/// She, in the part `region` of the canvas, with what is around and over her.
int32_t rk_show(const Shot *s) {
    if (!g.begun || !g.her.color) return 0;
    ID3D12GraphicsCommandList *c = g.cl; const Inks *ink = g.her.samples == g.least ? &g.few : &g.many; int back = g.headless ? 0 : g.now; float w = s->region[2], h = s->region[3];
    for (int i = 0; i < OVERLAYS; i++) {
        Overlay *o = &g.overlay[i]; if (!o->fresh || !o->r || !o->up[o->up_idx]) continue;
        D3D12_TEXTURE_COPY_LOCATION a = {o->r, D3D12_TEXTURE_COPY_TYPE_SUBRESOURCE_INDEX}, b = {o->up[o->up_idx], D3D12_TEXTURE_COPY_TYPE_PLACED_FOOTPRINT, .PlacedFootprint = {0, {RGBA, o->w, o->h, 1, (o->w * 4 + 255) & ~255u}}};
        barrier(c, o->r, SEEN, D3D12_RESOURCE_STATE_COPY_DEST); ID3D12GraphicsCommandList_CopyTextureRegion(c, &a, 0, 0, 0, &b, NULL);
        barrier(c, o->r, D3D12_RESOURCE_STATE_COPY_DEST, SEEN); o->up_at[o->up_idx] = g.turn + 1; o->fresh = 0;
    }
    ID3D12GraphicsCommandList_SetDescriptorHeaps(c, 1, &g.srv); ID3D12GraphicsCommandList_SetGraphicsRootSignature(c, g.root); ID3D12GraphicsCommandList_IASetPrimitiveTopology(c, D3D_PRIMITIVE_TOPOLOGY_TRIANGLELIST);

    mark(0);
    // First from where the light is, for the shade she throws on herself.
    Body *on = (Body *)(uintptr_t)s->body, *off = (Body *)(uintptr_t)s->before, *pet = (Body *)(uintptr_t)s->familiar, *held = (Body *)(uintptr_t)s->held;
    {
        D3D12_CPU_DESCRIPTOR_HANDLE ds = cpu(g.dsv, 1, ID3D12Device_GetDescriptorHandleIncrementSize(g.dev, D3D12_DESCRIPTOR_HEAP_TYPE_DSV));
        barrier(c, g.light, SEEN, D3D12_RESOURCE_STATE_DEPTH_WRITE); ID3D12GraphicsCommandList_OMSetRenderTargets(c, 0, NULL, FALSE, &ds); ID3D12GraphicsCommandList_ClearDepthStencilView(c, ds, D3D12_CLEAR_FLAG_DEPTH, 1, 0, 0, NULL);
        look_at(0, 0, LIGHT, LIGHT); frame(s, s->camera, 1, 1, 1, 0); ID3D12GraphicsCommandList_SetPipelineState(c, g.lit); wear(on, 0, 0, PASS_LIGHT); wear(pet, 0, 0, PASS_LIGHT); wear(held, 0, 0, PASS_LIGHT);
        barrier(c, g.light, D3D12_RESOURCE_STATE_DEPTH_WRITE, SEEN); ID3D12GraphicsCommandList_SetGraphicsRootDescriptorTable(c, ROOT_LIGHT, gpu(g.light_slot));
    }

    mark(1);
    // In a corner of targets that may be larger than she is right now. Everything solid first, then the see-through parts in the model's own order.
    clear(FRAMES, 1); look_at(0, 0, w * s->factor, h * s->factor);
    frame(s, s->camera, w * s->factor / g.her.w, h * s->factor / g.her.h, s->presence, s->factor > 1 ? 0.5f : 0.0f);
    D3D12_GPU_VIRTUAL_ADDRESS hers = ID3D12Resource_GetGPUVirtualAddress(g.ring[g.now].r) + g.ring[g.now].used - ((sizeof(FrameU) + 255) & ~255ull);
    ID3D12GraphicsCommandList_SetPipelineState(c, ink->deep); wear(on, 0, 0, PASS_HER); wear(off, 0, 1, PASS_HER);
    ID3D12GraphicsCommandList_SetPipelineState(c, ink->seen); wear(on, 0, 0, PASS_HER); wear(off, 0, 1, PASS_HER);
    mark(2); ID3D12GraphicsCommandList_SetPipelineState(c, ink->line); wear(on, 0, 0, PASS_LINE); wear(off, 0, 1, PASS_LINE);
    if (pet || held) {
        // The frost of her change of clothes is hers alone.
        Shot calm = *s; memset(calm.frost, 0, sizeof calm.frost); frame(&calm, s->camera, 1, 1, 1, 0);
        ID3D12GraphicsCommandList_SetPipelineState(c, ink->solid); wear(pet, 0, 0, PASS_HER); wear(held, 0, 0, PASS_HER); ID3D12GraphicsCommandList_SetPipelineState(c, ink->line); wear(pet, 0, 0, PASS_LINE); wear(held, 0, 0, PASS_LINE);
        ID3D12GraphicsCommandList_SetGraphicsRootConstantBufferView(c, ROOT_FRAME, hers);
    }
    mark(3); ID3D12GraphicsCommandList_SetPipelineState(c, ink->blend); wear(on, 1, 0, PASS_HER); wear(on, 1, 0, PASS_THROUGH); wear(off, 1, 1, PASS_HER);
    triangles(ink->hidden, 0, s->hidden); triangles(ink->over, s->hidden, s->over); mark(4); flatten(&g.her); mark(5);
    int frosted = g.strip.color && s->strip[2] > 0;
    if (frosted) { clear(FRAMES + 1, 0); look_at(0, 0, s->strip[2], s->strip[3]); frame(s, s->strip_camera, 1, 1, s->presence, 0); triangles(g.frost, s->over, s->frosted); flatten(&g.strip); }

    // Down to her place on the canvas, over the frost.
    barrier(c, g.back[back], D3D12_RESOURCE_STATE_PRESENT, D3D12_RESOURCE_STATE_RENDER_TARGET); clear(back, 0);
    ID3D12GraphicsCommandList_SetPipelineState(c, g.blit);
    if (frosted) { look_at(s->strip[0], s->strip[1], s->strip[2], s->strip[3]); lay(g.strip.slot); }
    ID3D12GraphicsCommandList_SetGraphicsRootConstantBufferView(c, ROOT_FRAME, hers); look_at(s->region[0], s->region[1], w, h); lay(g.her.slot);
    if (s->all > s->frosted) { look_at(0, 0, (float)g.w, (float)g.h); frame(s, s->far_camera, 1, 1, 1, 0); triangles(g.far_, s->frosted, s->all); }
    ID3D12GraphicsCommandList_SetPipelineState(c, g.blit);
    for (uint32_t i = 0; i < g.listed; i++) { Over *o = &g.list[i]; Overlay *p = &g.overlay[o->slot]; if (!p->r || o->opacity <= 0) continue; look_at(o->x, o->y, o->w, o->h); frame(s, s->camera, 1, 1, o->opacity, 0); lay(p->slot); }
    g.listed = 0;
    barrier(c, g.back[back], D3D12_RESOURCE_STATE_RENDER_TARGET, D3D12_RESOURCE_STATE_PRESENT); barrier(c, g.her.flat, SEEN, D3D12_RESOURCE_STATE_RESOLVE_DEST);
    if (frosted) barrier(c, g.strip.flat, SEEN, D3D12_RESOURCE_STATE_RESOLVE_DEST);

    mark(6); if (g.clock) { ID3D12GraphicsCommandList_ResolveQueryData(c, g.clock, D3D12_QUERY_TYPE_TIMESTAMP, g.now * STEPS, STEPS, g.ticks, g.now * STEPS * 8); g.timed[g.now] = 1; }
    HRESULT e = ID3D12GraphicsCommandList_Close(c); g.begun = 0; if (FAILED(e)) { told(e, __LINE__); g.lost = ID3D12Device_GetDeviceRemovedReason(g.dev) != S_OK; return 0; }
    ID3D12CommandList *l = (ID3D12CommandList *)c; ID3D12CommandQueue_ExecuteCommandLists(g.q, 1, &l); ID3D12CommandQueue_Signal(g.q, g.fence, ++g.turn); g.at[g.now] = g.turn;
    if (g.headless) return 1;
    e = IDXGISwapChain3_Present(g.sc, 1, 0);
    if (FAILED(e)) { told(e, __LINE__); if (e == DXGI_ERROR_DEVICE_REMOVED || e == DXGI_ERROR_DEVICE_RESET) g.lost = 1; return 0; }
    if (!g.shown) { g.shown = 1; ShowWindow(g.hwnd, SW_SHOWNOACTIVATE); SLOT(g.dc, 3)(g.dc); }
    return 1;
}
/// What the last frame shows, with its transparency: `w * h * 4` bytes of blue, green, red and alpha.
int32_t rk_read(uint8_t *out, size_t n) {
    if (g.begun || g.lost || n < (size_t)g.w * g.h * 4) return 0;
    ID3D12Resource *b = g.back[g.headless ? 0 : g.now]; D3D12_RESOURCE_DESC d = {.Dimension = D3D12_RESOURCE_DIMENSION_TEXTURE2D, .Width = g.w, .Height = g.h, .DepthOrArraySize = 1, .MipLevels = 1, .Format = RGBA, .SampleDesc = {1, 0}};
    D3D12_PLACED_SUBRESOURCE_FOOTPRINT fp; UINT64 total; ID3D12Device_GetCopyableFootprints(g.dev, &d, 0, 1, 0, &fp, NULL, NULL, &total);
    int took = up_enter(); ID3D12Resource *rb = buffer(D3D12_HEAP_TYPE_READBACK, total, D3D12_RESOURCE_STATE_COPY_DEST); int ok = 0;
    if (rb && up_begin()) {
        barrier(up.cl, b, D3D12_RESOURCE_STATE_PRESENT, D3D12_RESOURCE_STATE_COPY_SOURCE);
        D3D12_TEXTURE_COPY_LOCATION a = {rb, D3D12_TEXTURE_COPY_TYPE_PLACED_FOOTPRINT, .PlacedFootprint = fp}, f = {b, D3D12_TEXTURE_COPY_TYPE_SUBRESOURCE_INDEX};
        ID3D12GraphicsCommandList_CopyTextureRegion(up.cl, &a, 0, 0, 0, &f, NULL); barrier(up.cl, b, D3D12_RESOURCE_STATE_COPY_SOURCE, D3D12_RESOURCE_STATE_PRESENT); up.dirty = 1; up_end();
        uint8_t *m; if (SUCCEEDED(ID3D12Resource_Map(rb, 0, NULL, (void **)&m))) { for (int y = 0; y < g.h; y++) memcpy(out + (size_t)y * g.w * 4, m + (size_t)y * fp.Footprint.RowPitch, (size_t)g.w * 4); ok = 1; }
    }
    DROP(rb); up_leave(took); return ok;
}
/// The memory of the graphics card this program uses, in bytes.
uint64_t rk_memory(void) {
    IDXGIFactory4 *f; IDXGIAdapter3 *a; DXGI_QUERY_VIDEO_MEMORY_INFO i = {0}; if (!g.dev || FAILED(CreateDXGIFactory2(0, &IID_IDXGIFactory4, (void **)&f))) return 0;
    LUID id; ((void(STDMETHODCALLTYPE *)(ID3D12Device *, LUID *))g.dev->lpVtbl->GetAdapterLuid)(g.dev, &id);
    if (SUCCEEDED(IDXGIFactory4_EnumAdapterByLuid(f, id, &IID_IDXGIAdapter3, (void **)&a))) { IDXGIAdapter3_QueryVideoMemoryInfo(a, 0, DXGI_MEMORY_SEGMENT_GROUP_LOCAL, &i); IDXGIAdapter3_Release(a); }
    IDXGIFactory4_Release(f); return i.CurrentUsage;
}
/// For the tests: the device goes as if the driver had been restarted.
void rk_break(void) { ID3D12Device5 *d; if (g.dev && SUCCEEDED(ID3D12Device_QueryInterface(g.dev, &IID_ID3D12Device5, (void **)&d))) { ID3D12Device5_RemoveDevice(d); ID3D12Device5_Release(d); } }
