// What she holds, the signs around her, and her ice.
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

struct VsIn { float3 position : P; float4 color : C; float matter : M; };
// `matter`: 0 light, 1 ice, 2 snow, 3 blood, 4 black lacquer, 5 her moon, 6 bone, 7 flesh, -1 light that keeps its colour. The colour of 3, 4, 6 and 7 is where the surface looks.
struct VsOut { float4 pos : SV_Position; float4 color : C; float3 world : W; nointerpolation float matter : M; };

[RootSignature(ROOT)]
VsOut vs_prop(VsIn v) {
    VsOut o;
    o.pos = mul(view_proj, float4(v.position, 1));
    o.color = v.color;
    o.world = v.position;
    o.matter = v.matter;
    return o;
}

// The eye of the small mode, the only one with ice in it.
static const float3 EYE = float3(0.0, 1.02, 3.85);
static const float3 SUN = float3(-0.421, 0.742, 0.522);

float hash(float3 p) {
    float3 q = frac(p * float3(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yxz + 33.33);
    return frac((q.x + q.y) * q.z);
}

float noise(float3 p) {
    float3 i = floor(p), f = frac(p), u = f * f * (3.0 - 2.0 * f);
    float a = lerp(lerp(hash(i), hash(i + float3(1, 0, 0)), u.x), lerp(hash(i + float3(0, 1, 0)), hash(i + float3(1, 1, 0)), u.x), u.y);
    float b = lerp(lerp(hash(i + float3(0, 0, 1)), hash(i + float3(1, 0, 1)), u.x), lerp(hash(i + float3(0, 1, 1)), hash(i + float3(1, 1, 1)), u.x), u.y);
    return lerp(a, b, u.z);
}

float glints(float3 q, float grain, float few) {
    float h = hash(floor(q * grain));
    float near_ = 1.0 - smoothstep(0.1, 0.5, length(frac(q * grain) - 0.5));
    return step(few, h) * near_ * pow(max(sin(stand.z * (0.8 + 2.4 * frac(h * 91.0)) + h * 600.0), 0.0), 8.0);
}

// Clear, with cracks inside it, a cold sky on it and its rims lit.
float4 ice(float4 color, float3 q, float3 facet, float3 v) {
    float3 rough = float3(noise(q * 19.0), noise(q * 19.0 + 11.0), noise(q * 19.0 + 23.0)) - 0.5;
    float3 n = normalize(facet + rough * 0.30);
    float rim = pow(1.0 - saturate(dot(n, v)), 2.6);
    float3 bent = refract(-v, n, 0.76);
    float cracks = 0.0;
    [unroll] for (int k = 0; k < 3; k++) {
        float3 s = q + bent * (0.03 + 0.07 * float(k));
        float crack = abs(noise(s * float3(8.0, 2.6, 8.0) + float(k) * 5.3) - 0.5);
        // Only here and there: ice is mostly clear.
        float here = smoothstep(0.50, 0.78, noise(s * 3.1 + float(k) * 17.0));
        cracks += (1.0 - smoothstep(0.0, 0.028, crack)) * here * (1.0 - 0.25 * float(k));
    }
    float milk = noise((q + bent * 0.14) * 4.6);
    float3 deep = lerp(float3(0.006, 0.060, 0.30), color.rgb, 0.22 + 0.60 * milk);
    float3 r = reflect(-v, n);
    float3 sky = lerp(float3(0.03, 0.14, 0.45), float3(0.22, 0.66, 1.0), smoothstep(-0.6, 0.35, r.y));
    sky = lerp(sky, float3(0.92, 0.98, 1.0), smoothstep(0.35, 0.9, r.y));
    float shine = pow(max(dot(r, SUN), 0.0), 48.0) * 1.5;
    // From the left, so that the sides of a tall one tell apart.
    float left = smoothstep(0.35, 1.0, dot(n, float3(-0.80, 0.12, 0.588)));
    float3 light = deep * (0.62 + 0.5 * left) + float3(0.30, 0.52, 0.66) * left * 0.45 + sky * (0.22 + 0.74 * rim) + float3(0.48, 0.80, 1.0) * cracks * 0.55
        + float3(0.34, 0.20, 0.62) * rim * milk * 0.35 + shine + glints(q, 34.0, 0.955) * 1.3;
    float solid = saturate(color.a * (0.70 + 0.45 * rim + 0.30 * cracks + 0.18 * milk) + shine * color.a);
    return float4(min(light, 1.0), solid);
}

float4 snow(float4 color, float3 q, float3 facet) {
    float3 soft = float3(noise(q * 9.0), noise(q * 9.0 + 11.0), noise(q * 9.0 + 23.0)) + 0.4 * float3(noise(q * 31.0), noise(q * 31.0 + 7.0), noise(q * 31.0 + 17.0)) - 0.7;
    float3 n = normalize(facet + soft * 0.55);
    float day = smoothstep(0.05, 1.0, dot(n, SUN));
    float3 shade = lerp(float3(0.20, 0.36, 0.70), float3(0.86, 0.92, 0.98), day * day);
    return float4(min(shade + glints(q, 46.0, 0.93) * 0.8, 1.0), color.a);
}

// Liquid, or lacquer as black as it is deep: smooth, wet, lit from the left and through its thin borders.
float4 wet(float4 color, float3 q, float3 v, bool lacquer) {
    float3 n = normalize(color.rgb * 2.0 - 1.0);
    float3 flow = q * (lacquer ? 3.0 : 8.0) + float3(0.0, lacquer ? 0.0 : stand.z * 0.55, 0.0);
    n = normalize(n + (float3(noise(flow), noise(flow + 11.0), noise(flow + 23.0)) - 0.5) * (lacquer ? 0.06 : 0.34));
    float rim = pow(1.0 - saturate(dot(n, v)), 2.4);
    float day = smoothstep(-0.35, 1.05, dot(n, SUN));
    float3 c = lacquer ? lerp(float3(0.004, 0.002, 0.003), float3(0.045, 0.012, 0.016), day) : lerp(float3(0.030, 0.0, 0.003), float3(0.40, 0.003, 0.016), day * day);
    c += (lacquer ? float3(0.34, 0.006, 0.018) * rim : float3(0.55, 0.010, 0.030)) * rim * (0.25 + 0.75 * day);
    float3 r = reflect(-v, n);
    float pane = smoothstep(0.86, 0.93, dot(r, float3(-0.76, 0.33, 0.56)));
    float sky = smoothstep(0.35, 0.95, r.y);
    float shine = pow(max(dot(r, SUN), 0.0), 110.0) * 1.8;
    c += shine * float3(1.0, 0.90, 0.88) + pane * float3(0.62, 0.36, 0.36) + sky * (lacquer ? float3(0.10, 0.02, 0.025) : float3(0.12, 0.014, 0.020));
    return float4(min(c, 1.0), color.a);
}

// A full moon, red: `color.xy` is the place on its face. Seas, craters with a lit wall, and light that wraps around it.
float4 moon(float4 color) {
    float2 p = color.xy * 2.0 - 1.0; float d = length(p); float3 n = float3(p, sqrt(saturate(1.0 - d * d)));
    float3 q = n * 1.9 + 4.0;
    float sea = smoothstep(0.42, 0.62, noise(q) * 0.62 + noise(q * 2.3 + 7.0) * 0.28 + noise(q * 6.1 + 3.0) * 0.14);
    float rough = noise(q * 9.0) * 0.5 + noise(q * 21.0) * 0.35 + noise(q * 45.0) * 0.2, pits = 0.0;
    [unroll] for (int k = 0; k < 3; k++) {
        float size = 3.2 + 3.4 * float(k); float2 g = n.xy * size + float(k) * 5.7, i = floor(g), f = frac(g) - 0.5;
        float h = hash(float3(i, float(k) + 2.0)); float2 at = f - (float2(frac(h * 17.0), frac(h * 53.0)) - 0.5) * 0.5; float r = 0.10 + 0.16 * frac(h * 91.0), e = length(at);
        pits += step(0.45, h) * (smoothstep(r, r * 0.6, e) * dot(at / r, float2(0.75, -0.65)) * 0.9 + smoothstep(r * 0.35, 0.0, abs(e - r)) * 0.32) * (1.0 - 0.25 * float(k));
    }
    float light = 0.42 + 0.48 * saturate(dot(n, normalize(float3(-0.5, 0.45, 0.75)))) + 0.22 * (rough - 0.5) + 0.30 * pits;
    float3 c = lerp(float3(0.74, 0.050, 0.040), float3(0.20, 0.004, 0.010), sea) * light * 1.25 + float3(0.55, 0.055, 0.05) * pow(d, 10.0);
    return float4(saturate(c), color.a * smoothstep(1.0, 0.985, d));
}

// What her soldiers are made of: `old` bone, stained where it is deep, or dark flesh in strands, wet with blood.
float4 body(float4 color, float3 q, float3 v, bool old) {
    float3 n = normalize(color.rgb * 2.0 - 1.0);
    float3 g = old ? q * 26.0 : q * float3(46.0, 13.0, 46.0);
    float grain = noise(g) * 0.6 + noise(g * 2.3 + 5.0) * 0.4;
    n = normalize(n + (float3(noise(g + 3.0), noise(g + 17.0), noise(g + 29.0)) - 0.5) * (old ? 0.35 : 0.75));
    float day = smoothstep(-0.6, 1.0, dot(n, SUN)), rim = pow(1.0 - saturate(dot(n, v)), 2.2);
    float shine = pow(max(dot(reflect(-v, n), SUN), 0.0), old ? 26.0 : 44.0);
    if (old) {
        float stain = smoothstep(0.50, 0.72, noise(q * 11.0 + 9.0) * 0.7 + noise(q * 31.0) * 0.3 + 0.30 * rim);
        float3 c = lerp(float3(0.10, 0.045, 0.030), float3(0.80, 0.69, 0.53), day * (0.80 + 0.20 * grain)) * (1.0 - 0.55 * rim);
        color.rgb = lerp(c, float3(0.17, 0.004, 0.010) * (0.5 + day), stain * 0.75) + shine * 0.22;
    } else {
    float3 c = lerp(float3(0.010, 0.001, 0.003), float3(0.115, 0.012, 0.018), day * day) * (0.55 + 0.9 * grain);
    float runs = smoothstep(0.60, 0.70, noise(q * float3(24.0, 4.0, 24.0) + float3(0.0, stand.z * 0.35, 0.0)));
    c = lerp(c, float3(0.30, 0.002, 0.012) * (0.35 + day), runs * 0.75) + float3(0.42, 0.012, 0.030) * rim * (0.30 + 0.70 * day);
    color.rgb = c + shine * float3(0.80, 0.55, 0.55) * (0.35 + 0.65 * runs);
    }
    return float4(min(color.rgb, 1.0), color.a);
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

[RootSignature(ROOT)]
float4 fs_prop(VsOut i) : SV_Target {
    float3 across = ddx(i.world), along = ddy(i.world);
    float4 color = i.color;
    if (i.matter > 0.5) {
        float3 v = normalize(EYE - i.world);
        float3 facet = normalize(cross(across, along) + float3(0.0, 0.0, 1e-9));
        if (dot(facet, v) < 0.0) facet = -facet;
        float3 q = i.world + float3(stand.xy, 0.0);
        if (i.matter > 5.5) color = body(color, q, v, i.matter < 6.5);
        else if (i.matter > 4.5) return float4(moon(color).rgb, 1.0) * moon(color).a;
        else if (i.matter > 2.5) color = wet(color, q, v, i.matter > 3.5);
        else if (i.matter > 1.5) color = snow(color, q, facet);
        else color = ice(color, q, facet, v);
    }
    if (stand.w > 0.5 && i.matter > -0.5) color.rgb = warmed(color.rgb);
    return float4(color.rgb * color.a, color.a);
}
