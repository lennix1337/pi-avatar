// Her, what she takes off while she changes, and the way down to her place on the canvas.
#define ROOT "RootFlags(ALLOW_INPUT_ASSEMBLER_INPUT_LAYOUT), CBV(b0), CBV(b1), RootConstants(num32BitConstants=1, b2), SRV(t0), DescriptorTable(SRV(t1)), DescriptorTable(SRV(t2)), " \
  "StaticSampler(s0, filter=FILTER_ANISOTROPIC, maxAnisotropy=8, addressU=TEXTURE_ADDRESS_WRAP, addressV=TEXTURE_ADDRESS_WRAP), " \
  "StaticSampler(s1, filter=FILTER_MIN_MAG_LINEAR_MIP_POINT, addressU=TEXTURE_ADDRESS_CLAMP, addressV=TEXTURE_ADDRESS_CLAMP)"

cbuffer Frame : register(b0) {
    column_major float4x4 view_proj;
    // Where she stands on the desktop, in metres, and the time: what grows there keeps its grain while she moves. w: 1 for a blood mage.
    float4 stand;
    // While she changes: how high the frost is, in metres, whether there is one, and the time.
    float4 frost;
    // xy: the part of the source in use; z: opacity; w: half a pixel in source texels.
    float4 window;
};

cbuffer Look : register(b1) { float4 base_color; float4 shade_color; float4 emissive; float shading_toony; float shading_shift; uint has_emissive_tex; float alpha_cutoff; };
// 0 what she wears, 1 what she is taking off.
cbuffer Which : register(b2) { uint old; };
struct Joint { column_major float4x4 m; };
StructuredBuffer<Joint> joints : register(t0);
Texture2D<float4> base_tex : register(t1);
Texture2D<float4> emissive_tex : register(t2);
SamplerState wrap8 : register(s0);
SamplerState clamp1 : register(s1);

struct VsIn { float3 position : P; float3 normal : N; float2 uv : UV; uint4 joints : J; float4 weights : W; };
struct VsOut { float4 pos : SV_Position; float3 normal : N; float2 uv : UV; float3 at : AT; };

[RootSignature(ROOT)]
VsOut vs_main(VsIn v) {
    float4x4 m = joints[v.joints.x].m * v.weights.x + joints[v.joints.y].m * v.weights.y + joints[v.joints.z].m * v.weights.z + joints[v.joints.w].m * v.weights.w;
    float4 world = mul(m, float4(v.position, 1));
    VsOut o;
    o.pos = mul(view_proj, world);
    o.normal = normalize(mul((float3x3)m, v.normal));
    o.uv = v.uv;
    o.at = world.xyz;
    return o;
}

float hash(float3 p) {
    float3 q = frac(p * float3(0.1031, 0.1030, 0.0973));
    float3 r = q + dot(q, q.yzx + 33.33);
    return frac((r.x + r.y) * r.z);
}

float noise(float3 p) {
    float3 i = floor(p), f = frac(p), u = f * f * (3.0 - 2.0 * f);
    float a = lerp(lerp(hash(i), hash(i + float3(1, 0, 0)), u.x), lerp(hash(i + float3(0, 1, 0)), hash(i + float3(1, 1, 0)), u.x), u.y);
    float b = lerp(lerp(hash(i + float3(0, 0, 1)), hash(i + float3(1, 0, 1)), u.x), lerp(hash(i + float3(0, 1, 1)), hash(i + float3(1, 1, 1)), u.x), u.y);
    return lerp(a, b, u.z);
}

// The magic of a blood mage: what is cold turns to blood, as deep or as bright as it was. White stays white, and no other
// colour is touched.
float3 warmed(float3 c) {
    float l = dot(c, float3(0.25, 0.55, 0.20));
    float3 r = lerp(float3(0.05, 0.002, 0.010), float3(0.36, 0.004, 0.028), smoothstep(0.0, 0.42, l));
    r = lerp(r, float3(0.80, 0.045, 0.10), smoothstep(0.38, 0.74, l));
    r = lerp(r, float3(1.0, 0.24, 0.26), smoothstep(0.72, 0.90, l));
    r = lerp(r, float3(1.0, 0.95, 0.92), smoothstep(0.88, 1.0, l));
    return lerp(c, r, smoothstep(0.05, 0.30, c.b - c.r));
}

// The frost that climbs over her while she changes: above it the old clothes, below it the new ones. Gives its colour and
// how much of it there is here.
float4 climb(float3 at) {
    float around = atan2(at.x, at.z);
    float crystals = noise(at * 26.0) * 0.6 + noise(at * 61.0) * 0.4;
    float above = at.y - frost.x - 0.045 * sin(around * 3.0 + frost.z * 5.0) - 0.10 * (crystals - 0.5);
    if ((above < 0.0) == (old == 1u)) discard;
    // Needles reach up first; under the edge the ice is whole and melts away from the new cloth.
    float ahead = smoothstep(0.16, 0.0, above) * step(0.52, noise(at * float3(70.0, 17.0, 70.0)) + 0.35 * smoothstep(0.10, 0.0, above));
    float behind = smoothstep(-0.46, -0.03, above + 0.16 * (crystals - 0.5));
    float ice = above > 0.0 ? ahead : behind;
    float edge = exp(-above * above * 2600.0);
    float glint = pow(noise(at * 120.0 + frost.z * 3.0), 7.0) * 1.6;
    float3 c = lerp(float3(0.42, 0.70, 0.93), float3(0.94, 0.985, 1.0), saturate(crystals * 0.9 + edge + glint));
    if (stand.w > 0.5) c = warmed(c * float3(0.50, 0.55, 0.85));
    return float4(c, saturate(ice * 0.94 + edge));
}

float4 shade(VsOut i, bool front) {
    float3 n = normalize(i.normal);
    if (!front) n = -n;
    float4 s = base_tex.Sample(wrap8, i.uv);
    float3 glow = emissive_tex.Sample(wrap8, i.uv).rgb;
    float alpha = s.a * base_color.a;
    if (alpha < alpha_cutoff) discard;
    float3 lit = s.rgb * base_color.rgb;
    float3 dark = lit * shade_color.rgb;
    // Studio lighting: key + fill + ambient.
    float feather = max(0.001, 1.0 - shading_toony);
    float key = smoothstep(-shading_shift - feather, -shading_shift + feather, dot(n, normalize(float3(1.2, 2.2, 2.0))));
    float fill = saturate(dot(n, normalize(float3(-1.5, 1.2, 1.0))) * 0.5 + 0.5);
    // MToon-style blend between shade and lit with gentle key/fill/ambient illumination
    float3 c = lerp(dark, lit, key) * (float3(0.78, 0.78, 0.80) + 0.24 * key + float3(0.08, 0.10, 0.13) * fill);
    if (has_emissive_tex) c += glow * emissive.rgb;
    if (frost.y > 0.0) {
        float4 ice = climb(i.at);
        c = lerp(c, ice.rgb * (0.82 + 0.2 * key), ice.a);
    }
    return float4(saturate(c), alpha);
}
[RootSignature(ROOT)]
float4 fs_main(VsOut i, bool front : SV_IsFrontFace) : SV_Target { return float4(shade(i, front).rgb, 1); }
// BLEND materials (iris, eye highlight), premultiplied for the transparent window.
[RootSignature(ROOT)]
float4 fs_blend(VsOut i, bool front : SV_IsFrontFace) : SV_Target { float4 c = shade(i, front); return float4(c.rgb * c.a, c.a); }

// High-quality 4-tap supersample downsample blit from 2x offscreen target into the final window target.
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
    // 4-tap box filter over the 2x supersampled source, one tap when it is not
    return (base_tex.Sample(clamp1, i.uv + float2(-t.x, -t.y)) + base_tex.Sample(clamp1, i.uv + float2(t.x, -t.y))
          + base_tex.Sample(clamp1, i.uv + float2(-t.x, t.y)) + base_tex.Sample(clamp1, i.uv + float2(t.x, t.y))) * 0.25 * window.z;
}
