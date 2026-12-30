// The same drawing as rune-pet/src/vrm.wgsl and blit.wgsl.
#define ROOT "RootFlags(ALLOW_INPUT_ASSEMBLER_INPUT_LAYOUT), CBV(b0), CBV(b1), SRV(t0), DescriptorTable(SRV(t1)), DescriptorTable(SRV(t2)), " \
  "StaticSampler(s0, filter=FILTER_ANISOTROPIC, maxAnisotropy=8, addressU=TEXTURE_ADDRESS_WRAP, addressV=TEXTURE_ADDRESS_WRAP), " \
  "StaticSampler(s1, filter=FILTER_MIN_MAG_LINEAR_MIP_POINT, addressU=TEXTURE_ADDRESS_CLAMP, addressV=TEXTURE_ADDRESS_CLAMP)"

cbuffer Frame : register(b0) { column_major float4x4 view_proj; float4 window; };
cbuffer Look : register(b1) { float4 base_color; float4 shade_color; float4 glow; float toony; float shift; uint glows; float cutoff; };
struct Joint { column_major float4x4 m; };
StructuredBuffer<Joint> joints : register(t0);
Texture2D<float4> base_tex : register(t1);
Texture2D<float4> glow_tex : register(t2);
SamplerState wrap8 : register(s0);
SamplerState clamp1 : register(s1);

struct VsIn { float3 p : P; float3 n : N; float2 uv : UV; uint4 j : J; float4 w : W; };
struct VsOut { float4 pos : SV_Position; float3 n : N; float2 uv : UV; };

[RootSignature(ROOT)]
VsOut vs_main(VsIn v) {
    float4x4 m = joints[v.j.x].m * v.w.x + joints[v.j.y].m * v.w.y + joints[v.j.z].m * v.w.z + joints[v.j.w].m * v.w.w;
    VsOut o;
    o.pos = mul(view_proj, mul(m, float4(v.p, 1)));
    o.n = normalize(mul((float3x3)m, v.n));
    o.uv = v.uv;
    return o;
}

float4 shade(VsOut i, bool front) {
    float3 n = normalize(i.n);
    if (!front) n = -n;
    float4 s = base_tex.Sample(wrap8, i.uv);
    float alpha = s.a * base_color.a;
    if (alpha < cutoff) discard;
    float3 lit = s.rgb * base_color.rgb;
    float3 dark = lit * shade_color.rgb;
    float feather = max(0.001, 1 - toony);
    float key = smoothstep(-shift - feather, -shift + feather, dot(n, normalize(float3(1.2, 2.2, 2.0))));
    float fill = saturate(dot(n, normalize(float3(-1.5, 1.2, 1.0))) * 0.5 + 0.5);
    float3 c = lerp(dark, lit, key) * (float3(0.78, 0.78, 0.80) + 0.24 * key + float3(0.08, 0.10, 0.13) * fill);
    if (glows) c += glow_tex.Sample(wrap8, i.uv).rgb * glow.rgb;
    return float4(saturate(c), alpha);
}
[RootSignature(ROOT)]
float4 fs_main(VsOut i, bool front : SV_IsFrontFace) : SV_Target { return float4(shade(i, front).rgb, 1); }
[RootSignature(ROOT)]
float4 fs_blend(VsOut i, bool front : SV_IsFrontFace) : SV_Target { float4 c = shade(i, front); return float4(c.rgb * c.a, c.a); }

struct Blit { float4 pos : SV_Position; float2 uv : UV; };
[RootSignature(ROOT)]
Blit vs_blit(uint i : SV_VertexID) {
    float2 p = float2(float(i & 1) * 4 - 1, float(i >> 1 & 1) * 4 - 1);
    Blit o;
    o.pos = float4(p, 0, 1);
    o.uv = float2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5) * window.xy;
    return o;
}
[RootSignature(ROOT)]
float4 fs_blit(Blit i) : SV_Target {
    float2 size; base_tex.GetDimensions(size.x, size.y);
    float2 t = window.w / size;
    return (base_tex.Sample(clamp1, i.uv + float2(-t.x, -t.y)) + base_tex.Sample(clamp1, i.uv + float2(t.x, -t.y))
          + base_tex.Sample(clamp1, i.uv + float2(-t.x, t.y)) + base_tex.Sample(clamp1, i.uv + float2(t.x, t.y))) * 0.25 * window.z;
}
