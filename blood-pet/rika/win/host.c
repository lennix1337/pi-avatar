// The window and Direct3D 12. Nothing here decides anything: `rika/*.blood` says what to draw and when.
#define INITGUID
#include <windows.h>
#include <d3d12.h>
#include <dxgi1_6.h>
#include <dcomptypes.h>
#include <dwmapi.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include "her_shaders.h"


// dcomp.h is C++ only: the slots of the three interfaces that are used.
typedef struct { void **v; } Com;
STDAPI DCompositionCreateDevice(IUnknown *, REFIID, void **);
static const GUID IID_DComp = {0xC37EA93A, 0xE7AA, 0x450D, {0xB1, 0x6F, 0x97, 0x46, 0xCB, 0x04, 0x07, 0xF3}};
#define SLOT(o, i, ...) ((HRESULT(STDMETHODCALLTYPE *)(void *, ##__VA_ARGS__))((Com *)(o))->v[i])

enum { FRAMES = 3, PARTS = 64, PICTURES = 64, SKINS = 8, RING = 1 << 20 };
#define TRY(x) do { HRESULT h_ = (x); if (FAILED(h_)) { fprintf(stderr, "host.c:%d 0x%08lx\n", __LINE__, h_); return 0; } } while (0)

typedef struct { ID3D12Resource *vb, *ib, *live; uint8_t *map; D3D12_VERTEX_BUFFER_VIEW v; D3D12_INDEX_BUFFER_VIEW i; uint32_t n, skin, base, glow, blend; uint64_t look; } Part;
static struct {
    HWND hwnd;
    ID3D12Device *dev; ID3D12CommandQueue *q; IDXGISwapChain3 *sc; IUnknown *dc, *target, *visual; HANDLE ready;
    ID3D12CommandAllocator *alloc[FRAMES]; ID3D12GraphicsCommandList *cl; ID3D12Fence *fence; HANDLE done; uint64_t turn, at[FRAMES];
    ID3D12DescriptorHeap *rtv, *dsv, *srv; uint32_t rs, ss;
    ID3D12RootSignature *root; ID3D12PipelineState *solid, *blend, *blit;
    ID3D12Resource *back[FRAMES], *color, *depth, *flat, *looks, *ring[FRAMES]; uint8_t *lmap, *rmap[FRAMES];
    ID3D12Resource *pic[PICTURES]; Part part[PARTS]; uint32_t parts;
    int w, h, rw, rh; HANDLE timer;
} g;

static ID3D12Resource *make(D3D12_HEAP_TYPE type, D3D12_RESOURCE_DESC d, D3D12_RESOURCE_STATES state, const D3D12_CLEAR_VALUE *clear) {
    D3D12_HEAP_PROPERTIES hp = {.Type = type}; ID3D12Resource *r = NULL;
    HRESULT h = ID3D12Device_CreateCommittedResource(g.dev, &hp, D3D12_HEAP_FLAG_NONE, &d, state, clear, &IID_ID3D12Resource, (void **)&r);
    if (FAILED(h)) fprintf(stderr, "resource 0x%08lx\n", h);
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
static void barrier(ID3D12Resource *r, D3D12_RESOURCE_STATES a, D3D12_RESOURCE_STATES b) {
    D3D12_RESOURCE_BARRIER x = {.Type = D3D12_RESOURCE_BARRIER_TYPE_TRANSITION, .Transition = {r, D3D12_RESOURCE_BARRIER_ALL_SUBRESOURCES, a, b}};
    ID3D12GraphicsCommandList_ResourceBarrier(g.cl, 1, &x);
}
static void wait_for(uint64_t v) {
    if (ID3D12Fence_GetCompletedValue(g.fence) < v) { ID3D12Fence_SetEventOnCompletion(g.fence, v, g.done); WaitForSingleObject(g.done, INFINITE); }
}
static void run(void) {
    ID3D12GraphicsCommandList_Close(g.cl); ID3D12CommandList *l = (ID3D12CommandList *)g.cl;
    ID3D12CommandQueue_ExecuteCommandLists(g.q, 1, &l); ID3D12CommandQueue_Signal(g.q, g.fence, ++g.turn);
}
static void begin(int f) { ID3D12CommandAllocator_Reset(g.alloc[f]); ID3D12GraphicsCommandList_Reset(g.cl, g.alloc[f], NULL); }

static LRESULT CALLBACK proc(HWND h, UINT m, WPARAM w, LPARAM l) {
    if (m == WM_DESTROY) { PostQuitMessage(0); return 0; }
    if (m == WM_NCHITTEST) return HTTRANSPARENT;
    return DefWindowProcW(h, m, w, l);
}

static ID3D12PipelineState *pipe(const void *vs, size_t vn, const void *ps, size_t pn, int mode) {
    static const D3D12_INPUT_ELEMENT_DESC in[] = {
        {"P", 0, DXGI_FORMAT_R32G32B32_FLOAT, 0, 0}, {"N", 0, DXGI_FORMAT_R32G32B32_FLOAT, 0, 12}, {"UV", 0, DXGI_FORMAT_R32G32_FLOAT, 0, 24},
        {"J", 0, DXGI_FORMAT_R32G32B32A32_UINT, 0, 32}, {"W", 0, DXGI_FORMAT_R32G32B32A32_FLOAT, 0, 48}};
    D3D12_GRAPHICS_PIPELINE_STATE_DESC d = {.pRootSignature = g.root, .VS = {vs, vn}, .PS = {ps, pn}, .SampleMask = UINT_MAX,
        .RasterizerState = {.FillMode = D3D12_FILL_MODE_SOLID, .CullMode = D3D12_CULL_MODE_NONE, .FrontCounterClockwise = TRUE, .DepthClipEnable = TRUE},
        .PrimitiveTopologyType = D3D12_PRIMITIVE_TOPOLOGY_TYPE_TRIANGLE, .NumRenderTargets = 1, .RTVFormats = {DXGI_FORMAT_B8G8R8A8_UNORM_SRGB}, .SampleDesc = {mode == 2 ? 1 : 4, 0}};
    D3D12_RENDER_TARGET_BLEND_DESC *b = &d.BlendState.RenderTarget[0]; b->RenderTargetWriteMask = 15;
    if (mode) { b->BlendEnable = TRUE; b->SrcBlend = b->SrcBlendAlpha = D3D12_BLEND_ONE; b->DestBlend = b->DestBlendAlpha = D3D12_BLEND_INV_SRC_ALPHA; b->BlendOp = b->BlendOpAlpha = D3D12_BLEND_OP_ADD; }
    if (mode != 2) { d.InputLayout = (D3D12_INPUT_LAYOUT_DESC){in, 5}; d.DSVFormat = DXGI_FORMAT_D32_FLOAT; d.DepthStencilState = (D3D12_DEPTH_STENCIL_DESC){.DepthEnable = TRUE, .DepthWriteMask = mode ? D3D12_DEPTH_WRITE_MASK_ZERO : D3D12_DEPTH_WRITE_MASK_ALL, .DepthFunc = D3D12_COMPARISON_FUNC_LESS_EQUAL}; }
    ID3D12PipelineState *p = NULL; HRESULT h = ID3D12Device_CreateGraphicsPipelineState(g.dev, &d, &IID_ID3D12PipelineState, (void **)&p);
    if (FAILED(h)) fprintf(stderr, "pipeline 0x%08lx\n", h);
    return p;
}

/// The window, clear and over everything, and the device. `rw` by `rh`: the most she takes of it.
int32_t rk_open(int32_t x, int32_t y, int32_t w, int32_t h, int32_t rw, int32_t rh, uint32_t shown) {
    g.w = w; g.h = h; g.rw = rw; g.rh = rh;
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    g.timer = CreateWaitableTimerExW(NULL, NULL, CREATE_WAITABLE_TIMER_HIGH_RESOLUTION, TIMER_ALL_ACCESS);
    IDXGIFactory6 *fa; TRY(CreateDXGIFactory2(0, &IID_IDXGIFactory6, (void **)&fa));
    IDXGIAdapter1 *ad = NULL; IDXGIFactory6_EnumAdapterByGpuPreference(fa, 0, DXGI_GPU_PREFERENCE_UNSPECIFIED, &IID_IDXGIAdapter1, (void **)&ad);
    TRY(D3D12CreateDevice((IUnknown *)ad, D3D_FEATURE_LEVEL_11_0, &IID_ID3D12Device, (void **)&g.dev));
    D3D12_COMMAND_QUEUE_DESC qd = {0}; TRY(ID3D12Device_CreateCommandQueue(g.dev, &qd, &IID_ID3D12CommandQueue, (void **)&g.q));
    for (int i = 0; i < FRAMES; i++) {
        TRY(ID3D12Device_CreateCommandAllocator(g.dev, D3D12_COMMAND_LIST_TYPE_DIRECT, &IID_ID3D12CommandAllocator, (void **)&g.alloc[i]));
        g.ring[i] = buffer(D3D12_HEAP_TYPE_UPLOAD, RING, D3D12_RESOURCE_STATE_GENERIC_READ); TRY(ID3D12Resource_Map(g.ring[i], 0, NULL, (void **)&g.rmap[i]));
    }
    TRY(ID3D12Device_CreateCommandList(g.dev, 0, D3D12_COMMAND_LIST_TYPE_DIRECT, g.alloc[0], NULL, &IID_ID3D12GraphicsCommandList, (void **)&g.cl));
    ID3D12GraphicsCommandList_Close(g.cl);
    TRY(ID3D12Device_CreateFence(g.dev, 0, 0, &IID_ID3D12Fence, (void **)&g.fence)); g.done = CreateEventW(NULL, 0, 0, NULL);
    D3D12_DESCRIPTOR_HEAP_DESC rh_ = {D3D12_DESCRIPTOR_HEAP_TYPE_RTV, FRAMES + 1}, dh = {D3D12_DESCRIPTOR_HEAP_TYPE_DSV, 1}, sh = {D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV, PICTURES + 1, D3D12_DESCRIPTOR_HEAP_FLAG_SHADER_VISIBLE};
    TRY(ID3D12Device_CreateDescriptorHeap(g.dev, &rh_, &IID_ID3D12DescriptorHeap, (void **)&g.rtv));
    TRY(ID3D12Device_CreateDescriptorHeap(g.dev, &dh, &IID_ID3D12DescriptorHeap, (void **)&g.dsv));
    TRY(ID3D12Device_CreateDescriptorHeap(g.dev, &sh, &IID_ID3D12DescriptorHeap, (void **)&g.srv));
    g.rs = ID3D12Device_GetDescriptorHandleIncrementSize(g.dev, D3D12_DESCRIPTOR_HEAP_TYPE_RTV); g.ss = ID3D12Device_GetDescriptorHandleIncrementSize(g.dev, D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV);
    TRY(ID3D12Device_CreateRootSignature(g.dev, 0, g_vs_main, sizeof g_vs_main, &IID_ID3D12RootSignature, (void **)&g.root));
    g.solid = pipe(g_vs_main, sizeof g_vs_main, g_fs_main, sizeof g_fs_main, 0);
    g.blend = pipe(g_vs_main, sizeof g_vs_main, g_fs_blend, sizeof g_fs_blend, 1);
    g.blit = pipe(g_vs_blit, sizeof g_vs_blit, g_fs_blit, sizeof g_fs_blit, 2);
    g.looks = buffer(D3D12_HEAP_TYPE_UPLOAD, PARTS * 256, D3D12_RESOURCE_STATE_GENERIC_READ); TRY(ID3D12Resource_Map(g.looks, 0, NULL, (void **)&g.lmap));

    D3D12_CLEAR_VALUE cc = {.Format = DXGI_FORMAT_B8G8R8A8_UNORM_SRGB}, cd = {.Format = DXGI_FORMAT_D32_FLOAT, .DepthStencil = {1, 0}};
    D3D12_RESOURCE_DESC t = {.Dimension = D3D12_RESOURCE_DIMENSION_TEXTURE2D, .Width = rw * 2, .Height = rh * 2, .DepthOrArraySize = 1, .MipLevels = 1, .Format = cc.Format, .SampleDesc = {4, 0}, .Flags = D3D12_RESOURCE_FLAG_ALLOW_RENDER_TARGET};
    g.color = make(D3D12_HEAP_TYPE_DEFAULT, t, D3D12_RESOURCE_STATE_RENDER_TARGET, &cc);
    ID3D12Device_CreateRenderTargetView(g.dev, g.color, NULL, cpu(g.rtv, FRAMES, g.rs));
    t.Format = cd.Format; t.Flags = D3D12_RESOURCE_FLAG_ALLOW_DEPTH_STENCIL | D3D12_RESOURCE_FLAG_DENY_SHADER_RESOURCE;
    g.depth = make(D3D12_HEAP_TYPE_DEFAULT, t, D3D12_RESOURCE_STATE_DEPTH_WRITE, &cd); ID3D12Device_CreateDepthStencilView(g.dev, g.depth, NULL, cpu(g.dsv, 0, 0));
    t.Format = cc.Format; t.Flags = 0; t.SampleDesc.Count = 1; g.flat = make(D3D12_HEAP_TYPE_DEFAULT, t, D3D12_RESOURCE_STATE_RESOLVE_DEST, NULL);
    ID3D12Device_CreateShaderResourceView(g.dev, g.flat, NULL, cpu(g.srv, PICTURES, g.ss));

    WNDCLASSW wc = {.lpfnWndProc = proc, .hInstance = GetModuleHandleW(NULL), .lpszClassName = L"rika-blood"}; RegisterClassW(&wc);
    g.hwnd = CreateWindowExW(WS_EX_NOREDIRECTIONBITMAP | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_LAYERED | WS_EX_TRANSPARENT, wc.lpszClassName, L"Rika", WS_POPUP, x, y, w, h, NULL, NULL, wc.hInstance, NULL);
    DXGI_SWAP_CHAIN_DESC1 sd = {.Width = w, .Height = h, .Format = DXGI_FORMAT_B8G8R8A8_UNORM, .SampleDesc = {1, 0}, .BufferUsage = DXGI_USAGE_RENDER_TARGET_OUTPUT, .BufferCount = FRAMES, .SwapEffect = DXGI_SWAP_EFFECT_FLIP_DISCARD, .AlphaMode = DXGI_ALPHA_MODE_PREMULTIPLIED, .Flags = DXGI_SWAP_CHAIN_FLAG_FRAME_LATENCY_WAITABLE_OBJECT};
    IDXGISwapChain1 *s1; TRY(IDXGIFactory6_CreateSwapChainForComposition(fa, (IUnknown *)g.q, &sd, NULL, &s1));
    TRY(IDXGISwapChain1_QueryInterface(s1, &IID_IDXGISwapChain3, (void **)&g.sc)); IDXGISwapChain1_Release(s1);
    IDXGISwapChain3_SetMaximumFrameLatency(g.sc, 2); g.ready = IDXGISwapChain3_GetFrameLatencyWaitableObject(g.sc);
    for (int i = 0; i < FRAMES; i++) {
        TRY(IDXGISwapChain3_GetBuffer(g.sc, i, &IID_ID3D12Resource, (void **)&g.back[i]));
        D3D12_RENDER_TARGET_VIEW_DESC rv = {.Format = DXGI_FORMAT_B8G8R8A8_UNORM_SRGB, .ViewDimension = D3D12_RTV_DIMENSION_TEXTURE2D};
        ID3D12Device_CreateRenderTargetView(g.dev, g.back[i], &rv, cpu(g.rtv, i, g.rs));
    }
    TRY(DCompositionCreateDevice(NULL, &IID_DComp, (void **)&g.dc));
    TRY(SLOT(g.dc, 6, HWND, BOOL, void **)(g.dc, g.hwnd, TRUE, (void **)&g.target));
    TRY(SLOT(g.dc, 7, void **)(g.dc, (void **)&g.visual));
    TRY(SLOT(g.visual, 15, IUnknown *)(g.visual, (IUnknown *)g.sc));
    TRY(SLOT(g.target, 3, void *)(g.target, g.visual));
    TRY(SLOT(g.dc, 3)(g.dc));
    IDXGIAdapter1_Release(ad); IDXGIFactory6_Release(fa);
    (void)shown;
    return 1;
}

static ID3D12Resource *carried(const void *data, uint64_t size) {
    ID3D12Resource *up = buffer(D3D12_HEAP_TYPE_UPLOAD, size, D3D12_RESOURCE_STATE_GENERIC_READ); void *m;
    ID3D12Resource_Map(up, 0, NULL, &m); memcpy(m, data, size); ID3D12Resource_Unmap(up, 0, NULL); return up;
}

/// Every level of a picture, in BC7 blocks.
int32_t rk_picture(uint32_t slot, uint32_t w, uint32_t h, uint32_t levels, const uint8_t *blocks, size_t size) {
    D3D12_RESOURCE_DESC t = {.Dimension = D3D12_RESOURCE_DIMENSION_TEXTURE2D, .Width = w, .Height = h, .DepthOrArraySize = 1, .MipLevels = levels, .Format = DXGI_FORMAT_BC7_UNORM_SRGB, .SampleDesc = {1, 0}};
    D3D12_PLACED_SUBRESOURCE_FOOTPRINT fp[16]; UINT rows[16]; UINT64 rb[16], total;
    ID3D12Device_GetCopyableFootprints(g.dev, &t, 0, levels, 0, fp, rows, rb, &total);
    ID3D12Resource *up = buffer(D3D12_HEAP_TYPE_UPLOAD, total, D3D12_RESOURCE_STATE_GENERIC_READ); uint8_t *m; TRY(ID3D12Resource_Map(up, 0, NULL, (void **)&m));
    const uint8_t *from = blocks; (void)size;
    for (uint32_t l = 0; l < levels; l++) for (UINT r = 0; r < rows[l]; r++, from += rb[l]) memcpy(m + fp[l].Offset + (size_t)r * fp[l].Footprint.RowPitch, from, rb[l]);
    g.pic[slot] = make(D3D12_HEAP_TYPE_DEFAULT, t, D3D12_RESOURCE_STATE_COPY_DEST, NULL);
    begin(0);
    for (uint32_t l = 0; l < levels; l++) {
        D3D12_TEXTURE_COPY_LOCATION a = {g.pic[slot], D3D12_TEXTURE_COPY_TYPE_SUBRESOURCE_INDEX, .SubresourceIndex = l}, b = {up, D3D12_TEXTURE_COPY_TYPE_PLACED_FOOTPRINT, .PlacedFootprint = fp[l]};
        ID3D12GraphicsCommandList_CopyTextureRegion(g.cl, &a, 0, 0, 0, &b, NULL);
    }
    barrier(g.pic[slot], D3D12_RESOURCE_STATE_COPY_DEST, D3D12_RESOURCE_STATE_PIXEL_SHADER_RESOURCE); run(); wait_for(g.turn); ID3D12Resource_Release(up);
    ID3D12Device_CreateShaderResourceView(g.dev, g.pic[slot], NULL, cpu(g.srv, slot, g.ss));
    return 1;
}

/// One mesh with its material. `moves`: its vertices change while she speaks.
int32_t rk_part(const float *v, size_t vn, const uint32_t *i, size_t in, const float *look, uint32_t skin, uint32_t base, uint32_t glow, uint32_t blend, uint32_t moves) {
    Part *p = &g.part[g.parts]; uint64_t vs = vn * 4, is = in * 4;
    p->n = (uint32_t)in; p->skin = skin; p->base = base; p->glow = glow; p->blend = blend;
    memcpy(g.lmap + g.parts * 256, look, 64); p->look = ID3D12Resource_GetGPUVirtualAddress(g.looks) + g.parts * 256; g.parts++;
    ID3D12Resource *ui = carried(i, is), *uv = NULL; p->ib = buffer(D3D12_HEAP_TYPE_DEFAULT, is, D3D12_RESOURCE_STATE_COMMON);
    begin(0); ID3D12GraphicsCommandList_CopyBufferRegion(g.cl, p->ib, 0, ui, 0, is);
    if (moves) { p->vb = buffer(D3D12_HEAP_TYPE_UPLOAD, vs * FRAMES, D3D12_RESOURCE_STATE_GENERIC_READ); ID3D12Resource_Map(p->vb, 0, NULL, (void **)&p->map); for (int f = 0; f < FRAMES; f++) memcpy(p->map + vs * f, v, vs); }
    else { uv = carried(v, vs); p->vb = buffer(D3D12_HEAP_TYPE_DEFAULT, vs, D3D12_RESOURCE_STATE_COMMON); ID3D12GraphicsCommandList_CopyBufferRegion(g.cl, p->vb, 0, uv, 0, vs); }
    run(); wait_for(g.turn); ID3D12Resource_Release(ui); if (uv) ID3D12Resource_Release(uv);
    p->v = (D3D12_VERTEX_BUFFER_VIEW){ID3D12Resource_GetGPUVirtualAddress(p->vb), (UINT)vs, 64}; p->i = (D3D12_INDEX_BUFFER_VIEW){ID3D12Resource_GetGPUVirtualAddress(p->ib), (UINT)is, DXGI_FORMAT_R32_UINT};
    return 1;
}

static uint32_t used; static uint64_t skins[SKINS]; static int now_;
/// Waits for a free frame. The calls below fill it and `rk_show` sends it.
int32_t rk_begin(void) {
    WaitForSingleObject(g.ready, 100);
    now_ = (int)IDXGISwapChain3_GetCurrentBackBufferIndex(g.sc); wait_for(g.at[now_]); begin(now_); used = 0; return 1;
}
int32_t rk_skin(uint32_t i, const float *m, size_t n) {
    memcpy(g.rmap[now_] + used, m, n * 4); skins[i] = ID3D12Resource_GetGPUVirtualAddress(g.ring[now_]) + used; used += (uint32_t)(n * 4 + 255) & ~255u; return 1;
}
int32_t rk_face(uint32_t part, const float *v, size_t n) { Part *p = &g.part[part]; memcpy(p->map + n * 4 * now_, v, n * 4); return 1; }

/// She, through `camera`, in the part `x, y, w, h` of the window.
int32_t rk_show(const float *camera, float x, float y, float w, float h, float presence) {
    static int seen; ID3D12GraphicsCommandList *c = g.cl;
    float u[20]; memcpy(u, camera, 64); u[16] = w / g.rw; u[17] = h / g.rh; u[18] = presence; u[19] = 0.5f;
    memcpy(g.rmap[now_] + used, u, sizeof u); uint64_t frame = ID3D12Resource_GetGPUVirtualAddress(g.ring[now_]) + used;
    ID3D12GraphicsCommandList_SetDescriptorHeaps(c, 1, &g.srv); ID3D12GraphicsCommandList_SetGraphicsRootSignature(c, g.root);
    ID3D12GraphicsCommandList_SetGraphicsRootConstantBufferView(c, 0, frame); ID3D12GraphicsCommandList_IASetPrimitiveTopology(c, D3D_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
    D3D12_CPU_DESCRIPTOR_HANDLE rt = cpu(g.rtv, FRAMES, g.rs), ds = cpu(g.dsv, 0, 0); float zero[4] = {0};
    ID3D12GraphicsCommandList_OMSetRenderTargets(c, 1, &rt, FALSE, &ds); ID3D12GraphicsCommandList_ClearRenderTargetView(c, rt, zero, 0, NULL); ID3D12GraphicsCommandList_ClearDepthStencilView(c, ds, D3D12_CLEAR_FLAG_DEPTH, 1, 0, 0, NULL);
    D3D12_VIEWPORT vp = {0, 0, w * 2, h * 2, 0, 1}; D3D12_RECT sr = {0, 0, (LONG)(w * 2), (LONG)(h * 2)}; ID3D12GraphicsCommandList_RSSetViewports(c, 1, &vp); ID3D12GraphicsCommandList_RSSetScissorRects(c, 1, &sr);
    for (uint32_t b = 0; b < 2; b++) {
        ID3D12GraphicsCommandList_SetPipelineState(c, b ? g.blend : g.solid);
        for (uint32_t i = 0; i < g.parts; i++) {
            Part *p = &g.part[i]; if (p->blend != b) continue;
            D3D12_VERTEX_BUFFER_VIEW v = p->v; if (p->map) v.BufferLocation += (uint64_t)v.SizeInBytes * now_;
            ID3D12GraphicsCommandList_SetGraphicsRootConstantBufferView(c, 1, p->look); ID3D12GraphicsCommandList_SetGraphicsRootShaderResourceView(c, 2, skins[p->skin]);
            ID3D12GraphicsCommandList_SetGraphicsRootDescriptorTable(c, 3, gpu(p->base)); ID3D12GraphicsCommandList_SetGraphicsRootDescriptorTable(c, 4, gpu(p->glow));
            ID3D12GraphicsCommandList_IASetVertexBuffers(c, 0, 1, &v); ID3D12GraphicsCommandList_IASetIndexBuffer(c, &p->i); ID3D12GraphicsCommandList_DrawIndexedInstanced(c, p->n, 1, 0, 0, 0);
        }
    }
    barrier(g.color, D3D12_RESOURCE_STATE_RENDER_TARGET, D3D12_RESOURCE_STATE_RESOLVE_SOURCE);
    ID3D12GraphicsCommandList_ResolveSubresource(c, g.flat, 0, g.color, 0, DXGI_FORMAT_B8G8R8A8_UNORM_SRGB);
    barrier(g.color, D3D12_RESOURCE_STATE_RESOLVE_SOURCE, D3D12_RESOURCE_STATE_RENDER_TARGET); barrier(g.flat, D3D12_RESOURCE_STATE_RESOLVE_DEST, D3D12_RESOURCE_STATE_PIXEL_SHADER_RESOURCE);
    barrier(g.back[now_], D3D12_RESOURCE_STATE_PRESENT, D3D12_RESOURCE_STATE_RENDER_TARGET);
    rt = cpu(g.rtv, now_, g.rs); ID3D12GraphicsCommandList_OMSetRenderTargets(c, 1, &rt, FALSE, NULL); ID3D12GraphicsCommandList_ClearRenderTargetView(c, rt, zero, 0, NULL);
    vp = (D3D12_VIEWPORT){x, y, w, h, 0, 1}; sr = (D3D12_RECT){0, 0, g.w, g.h}; ID3D12GraphicsCommandList_RSSetViewports(c, 1, &vp); ID3D12GraphicsCommandList_RSSetScissorRects(c, 1, &sr);
    ID3D12GraphicsCommandList_SetPipelineState(c, g.blit); ID3D12GraphicsCommandList_SetGraphicsRootDescriptorTable(c, 3, gpu(PICTURES)); ID3D12GraphicsCommandList_DrawInstanced(c, 3, 1, 0, 0);
    barrier(g.back[now_], D3D12_RESOURCE_STATE_RENDER_TARGET, D3D12_RESOURCE_STATE_PRESENT); barrier(g.flat, D3D12_RESOURCE_STATE_PIXEL_SHADER_RESOURCE, D3D12_RESOURCE_STATE_RESOLVE_DEST);
    run(); g.at[now_] = g.turn; TRY(IDXGISwapChain3_Present(g.sc, 1, 0));
    if (!seen) { seen = 1; ShowWindow(g.hwnd, SW_SHOWNOACTIVATE); SLOT(g.dc, 3)(g.dc); }
    return 1;
}

/// Sleeps until the next frame is due, `gap` nanoseconds after the last, just after a refresh. 0 when she has to leave.
int32_t rk_rest(uint64_t gap) {
    static int64_t due; static LARGE_INTEGER hz; LARGE_INTEGER t; if (!hz.QuadPart) QueryPerformanceFrequency(&hz);
    QueryPerformanceCounter(&t); int64_t step = (int64_t)(gap * hz.QuadPart / 1000000000ull);
    DWM_TIMING_INFO ti = {.cbSize = sizeof ti};
    if (!due || due + step < t.QuadPart) due = t.QuadPart;
    due += step;
    if (SUCCEEDED(DwmGetCompositionTimingInfo(NULL, &ti)) && ti.qpcRefreshPeriod) { int64_t p = (int64_t)ti.qpcRefreshPeriod, a = (int64_t)ti.qpcVBlank + hz.QuadPart / 500; int64_t n = (due - a + p / 2) / p; due = a + n * p; }
    LARGE_INTEGER d = {.QuadPart = -((due - t.QuadPart) * 10000000 / hz.QuadPart)}; if (d.QuadPart < 0) SetWaitableTimer(g.timer, &d, 0, NULL, NULL, 0);
    MSG m; int open = 1;
    for (;;) {
        DWORD r = MsgWaitForMultipleObjects(d.QuadPart < 0 ? 1 : 0, &g.timer, FALSE, d.QuadPart < 0 ? INFINITE : 0, QS_ALLINPUT);
        while (PeekMessageW(&m, NULL, 0, 0, PM_REMOVE)) { if (m.message == WM_QUIT) open = 0; DispatchMessageW(&m); }
        if (r != WAIT_OBJECT_0 + (d.QuadPart < 0 ? 1 : 0) || !open) return open;
    }
}
int32_t rk_screen(int32_t which) {
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2); RECT r; SystemParametersInfoW(SPI_GETWORKAREA, 0, &r, 0);
    return which == 0 ? r.right - r.left : r.bottom - r.top;
}
/// Saves what the window shows, with its transparency, as raw BGRA.
int32_t rk_save(const char *path) {
    D3D12_RESOURCE_DESC d; ((void(STDMETHODCALLTYPE *)(ID3D12Resource *, D3D12_RESOURCE_DESC *))g.back[now_]->lpVtbl->GetDesc)(g.back[now_], &d);
    D3D12_PLACED_SUBRESOURCE_FOOTPRINT fp; UINT64 total; ID3D12Device_GetCopyableFootprints(g.dev, &d, 0, 1, 0, &fp, NULL, NULL, &total);
    ID3D12Resource *rb = buffer(D3D12_HEAP_TYPE_READBACK, total, D3D12_RESOURCE_STATE_COPY_DEST); wait_for(g.turn); begin(now_);
    barrier(g.back[now_], D3D12_RESOURCE_STATE_PRESENT, D3D12_RESOURCE_STATE_COPY_SOURCE);
    D3D12_TEXTURE_COPY_LOCATION a = {rb, D3D12_TEXTURE_COPY_TYPE_PLACED_FOOTPRINT, .PlacedFootprint = fp}, b = {g.back[now_], D3D12_TEXTURE_COPY_TYPE_SUBRESOURCE_INDEX};
    ID3D12GraphicsCommandList_CopyTextureRegion(g.cl, &a, 0, 0, 0, &b, NULL); barrier(g.back[now_], D3D12_RESOURCE_STATE_COPY_SOURCE, D3D12_RESOURCE_STATE_PRESENT); run(); wait_for(g.turn);
    uint8_t *m; ID3D12Resource_Map(rb, 0, NULL, (void **)&m); FILE *f = fopen(path, "wb"); if (!f) return 0;
    for (int r = 0; r < g.h; r++) fwrite(m + (size_t)r * fp.Footprint.RowPitch, 4, g.w, f);
    fclose(f); ID3D12Resource_Release(rb); return 1;
}
