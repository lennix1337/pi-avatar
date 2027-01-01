// Her, what she takes off while she changes, and the way down to her place on the canvas.
#define ROOT "RootFlags(ALLOW_INPUT_ASSEMBLER_INPUT_LAYOUT), CBV(b0), CBV(b1), RootConstants(num32BitConstants=1, b2), SRV(t0), DescriptorTable(SRV(t1)), DescriptorTable(SRV(t2)), DescriptorTable(SRV(t3)), SRV(t4), " \
  "StaticSampler(s0, filter=FILTER_ANISOTROPIC, maxAnisotropy=8, addressU=TEXTURE_ADDRESS_WRAP, addressV=TEXTURE_ADDRESS_WRAP), " \
  "StaticSampler(s1, filter=FILTER_MIN_MAG_LINEAR_MIP_POINT, addressU=TEXTURE_ADDRESS_CLAMP, addressV=TEXTURE_ADDRESS_CLAMP), " \
  "StaticSampler(s2, filter=FILTER_COMPARISON_MIN_MAG_LINEAR_MIP_POINT, comparisonFunc=COMPARISON_LESS_EQUAL, borderColor=STATIC_BORDER_COLOR_OPAQUE_WHITE, addressU=TEXTURE_ADDRESS_BORDER, addressV=TEXTURE_ADDRESS_BORDER)"

cbuffer Frame : register(b0) {
    column_major float4x4 view_proj;
    // Where she stands on the desktop, in metres, and the time: what grows there keeps its grain while she moves. w: 1 for a blood mage.
    float4 stand;
    // While she changes: how high the frost is, in metres, whether there is one, and the time.
    float4 frost;
    // xy: the part of the source in use; z: opacity; w: half a pixel in source texels.
    float4 window;
    // From the world to what the light sees of her.
    column_major float4x4 light;
    // x: one over how many pixels tall she is on the canvas; y: how much she blushes; z: how much shade falls from her brow.
    float4 pixel;
};

cbuffer Look : register(b1) { float4 base_color; float4 shade_color; float4 emissive; float shading_toony; float shading_shift; uint has_emissive_tex; float alpha_cutoff;
    // Her drawn line: its colour, and how wide it is in metres.
    float4 ink;
    // What it is made of: one of the KIND_ below.
    uint kind; float3 spare; };
#define KIND_CLOTH 0u
#define KIND_SKIN 1u
#define KIND_FACE 2u
#define KIND_HAIR 3u
#define KIND_EYE 4u
#define KIND_LASH 5u
#define KIND_METAL 6u
// `old`: 0 what she wears, 1 what she is taking off. The rest says what is being drawn of her.
cbuffer Which : register(b2) { uint which; };
#define old (which & 1u)
#define PASS (which >> 1)
#define PASS_LINE 1u
#define PASS_LIGHT 2u
#define PASS_THROUGH 3u
struct Joint { column_major float4x4 m; };
StructuredBuffer<Joint> joints : register(t0);
Texture2D<float4> base_tex : register(t1);
Texture2D<float4> emissive_tex : register(t2);
SamplerState wrap8 : register(s0);
Texture2D<float> light_map : register(t3);
SamplerState clamp1 : register(s1);
SamplerComparisonState nearer : register(s2);

// To the camera, which is far enough for one direction to do.
float3 pixel_eye() { return -normalize(view_proj[3].xyz); }
// To where her light comes from.
float3 key_way() { return -normalize(light[2].xyz); }

// What her hair lies on, as `shield.blood` lays it out: how many tubes and how large she is, then each of them.
StructuredBuffer<float4> under : register(t4);
#define WAYS 48
#define ROWS 56
#define FIRST 16
#define TUBE 716
static const float SHIELD_ROOM = 0.0025, SHIELD_ENDS = 3, SHIELD_FAR = 0.45, SHIELD_BENDS = 0.05;

float3 turned(float4 q, float3 v) { return v + 2 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
float3 on_bone(uint t, int k, float scale, float3 p) { return under[t + 4 + k].xyz + turned(under[t + 12 + k] * float4(-1, -1, -1, 1), p - under[t + 8 + k].xyz) / scale; }
float2 middle_of(uint t, uint row) { float4 m = under[t + 16 + row / 2]; return row & 1 ? m.zw : m.xy; }
float worn_at(uint t, uint i) { return under[t + 44 + i / 4][i & 3]; }

/// How far `p` has to go to be out of the tube at `t`, and which way.
float3 out_of(uint t, float scale, float3 p) {
    float3 along = under[t + 1].xyz, one = under[t + 2].xyz, two = under[t + 3].xyz, q = 0;
    int k = 1; float low = 0, high = 0;
    [unroll] for (int i = 0; i < 3; i++) {
        q = on_bone(t, k, scale, p);
        low = dot(q - under[t + 4 + k].xyz, along); high = k < 3 ? dot(under[t + 4 + min(k + 1, 3)].xyz - q, along) : 1;
        if (i == 2) break;
        if (k > 0 && low < 0) k--; else if (high < 0) k++;
    }
    float4 turn = under[t + 12 + k];
    int next = k > 0 && low < SHIELD_BENDS ? k - 1 : high < SHIELD_BENDS ? k + 1 : k;
    if (next != k) {
        float much = 0.5 - 0.5 * max(next < k ? low : high, 0) / SHIELD_BENDS;
        float4 other = under[t + 12 + next];
        q = lerp(q, on_bone(t, next, scale, p), much); turn = normalize(lerp(turn, dot(turn, other) < 0 ? -other : other, much));
    }
    q -= under[t].xyz;
    float row_high = under[t].w, up = dot(q, along) / row_high - 0.5;
    if (up < 0 || up >= ROWS - 1.001) return 0;
    uint row = (uint)up; float v = up - row;
    float2 c = float2(dot(q, one), dot(q, two)) - lerp(middle_of(t, row), middle_of(t, row + 1), v);
    float far = max(length(c), 0.001);
    if (far > SHIELD_FAR) return 0;
    float way = (atan2(c.x, c.y) / 6.2831853 + 1) * WAYS, u = frac(way);
    uint a = (uint)way % WAYS, b = (a + 1) % WAYS;
    float la = worn_at(t, row * WAYS + a), lb = worn_at(t, row * WAYS + b), ha = worn_at(t, (row + 1) * WAYS + a), hb = worn_at(t, (row + 1) * WAYS + b);
    float deep = lerp(lerp(la, lb, u), lerp(ha, hb, u), v) + SHIELD_ROOM - far;
    if (deep <= 0) return 0;
    // Straight out of the cloth, not out of the middle of it: over a shoulder that is up.
    float across = clamp((lerp(lb, hb, v) - lerp(la, ha, v)) * WAYS / 6.2831853 / far, -1.5, 1.5), rises = clamp((lerp(ha, hb, u) - lerp(la, lb, u)) / row_high, -1.5, 1.5);
    // What is deep goes away from the middle, which turns less than the cloth does.
    float straight = 1 - smoothstep(0, 0.020, deep); across *= straight; rises *= straight;
    float2 w = c / far;
    float3 way_out = one * (w.x - across * w.y) + two * (w.y + across * w.x) - along * rises;
    float l = length(way_out), much = deep / l;
    // From near the middle of an arm it would come out now on one side of it and now on the other.
    much *= (1 - smoothstep(0.50, 0.85, deep / (deep + far))) * smoothstep(0, SHIELD_ENDS, min(up, ROWS - 1.001 - up));
    return turned(turn, way_out * (much * scale / l));
}

/// Where a point of what lies over all of it is drawn: a lock never goes into what she wears.
float3 over_clothes(float3 p) {
    uint n = (uint)under[0].x;
    for (uint i = 0; i < n; i++) p += out_of(FIRST + (n - 1 - i) * TUBE, under[0].y, p);
    return p;
}

// How far cloth that lies over her raised thighs sinks at `p`: not at all along the top of each, more between them, at their outer sides and past her knees.
float sunk(float3 p, float3 side) {
    float3 a0 = under[1].xyz, a1 = under[3].xyz, d0 = under[2].xyz - a0, d1 = under[4].xyz - a1;
    float t0 = dot(p - a0, d0) / dot(d0, d0), t1 = dot(p - a1, d1) / dot(d1, d1), size = under[0].y;
    // From the line along the middle of each, to her left.
    float x0 = dot(p - a0 - d0 * clamp(t0, 0, 1.3), side) / size, x1 = dot(p - a1 - d1 * clamp(t1, 0, 1.3), side) / size, half_gap = max((x1 - x0) * 0.5, 0.01);
    float between = saturate(min(-x0, x1) / half_gap), outside = max(max(x0, -x1), 0), left = saturate(x1 / (2 * half_gap)), t = lerp(t1, t0, left);
    // Knees that are up: it goes down beside them more than between them, where her hands are.
    float up = smoothstep(0.05, 0.45, normalize(d0 + d1).y);
    float sag = clamp((half_gap - 0.04) * 1.0, 0.010, 0.080) * (1 - 0.55 * up) * smoothstep(0.30, 1, between) + 0.045 * (1 + 0.9 * up) * smoothstep(0.065 - 0.03 * up, 0.17, outside) + 0.065 * (1 - 0.75 * up) * smoothstep(0.92, 1.30, t);
    return sag * smoothstep(0.1, 0.55, t) * lerp(under[3].w, under[1].w, left) * size;
}

/// Lays cloth on her lap, and turns its light with it.
void lap(inout float3 p, inout float3 normal, float much) {
    float3 side = normalize(under[1].xyz - under[3].xyz), ahead = normalize(under[2].xyz + under[4].xyz - under[1].xyz - under[3].xyz);
    // Off the thighs, not into them.
    float3 down = -normalize(float3(0, 1, 0) - ahead * ahead.y * 0.8);
    float s = sunk(p, side); const float e = 0.004;
    float3 slope = side * (sunk(p + side * e, side) - s) + ahead * (sunk(p + ahead * e, side) - s);
    p += down * s * much; normal = normalize(normal - slope / e * dot(down, normal) * much);
}

/// Whether a point is on top of her raised thighs, from 0 to 1.
float on_lap(float3 p) {
    float3 a = (under[1].xyz + under[3].xyz) * 0.5, d = (under[2].xyz + under[4].xyz) * 0.5 - a; float t = dot(p - a, d) / dot(d, d);
    return max(under[1].w, under[3].w) * smoothstep(0.10, 0.25, t) * smoothstep(-0.02, 0.02, (p - a - d * t).y / under[0].y);
}

/// What nobody sees gives way: under a skirt that lies on her lap her thighs are thinner, and never come through it.
float3 slimmed(float3 p, float leg) {
    float3 a0 = under[1].xyz, d0 = under[2].xyz - a0, a1 = under[3].xyz, d1 = under[4].xyz - a1;
    float t0 = dot(p - a0, d0) / dot(d0, d0), t1 = dot(p - a1, d1) / dot(d1, d1);
    float3 v0 = p - a0 - d0 * t0, v1 = p - a1 - d1 * t1; bool left = dot(v0, v0) < dot(v1, v1);
    float t = left ? t0 : t1; float3 away = left ? v0 : v1;
    return p - away * leg * (left ? under[1].w : under[3].w) * smoothstep(0.05, 0.30, t) * lerp(0.40, 0.72, smoothstep(0.6, 0.9, t)) * (1 - smoothstep(1.10, 1.28, t)) * (1 - smoothstep(0.140, 0.200, length(away) / under[0].y))
        // Only what is on top: her shins are seen.
        * smoothstep(-0.30, 0.15, away.y / max(length(away), 0.001));
}

// The joint slots have room for four bind-pose mask samples. No extra stream.
float3 give(float x, uint4 packed) {
    uint4 part = packed >> 28;
    float4 w = ((packed >> 16) & 4095) * (1.0 / 4095.0);
    float4 d = under[part.x] * w.x + under[part.y] * w.y;
    if (w.z > 0) d += under[part.z] * w.z + under[part.w] * w.w;
    d.x += d.w * (2 * smoothstep(-0.045, 0.045, x) - 1);
    return d.xyz;
}

struct VsIn { float3 position : P; float3 normal : N; float2 uv : UV; uint4 joints : J; float4 weights : W; };
struct VsOut { float4 pos : SV_Position; float3 normal : N; float2 uv : UV; float3 at : AT; };

[RootSignature(ROOT)]
VsOut vs_main(VsIn v) {
    uint4 packed = v.joints; v.joints &= 65535;
    float4x4 m = joints[v.joints.x].m * v.weights.x + joints[v.joints.y].m * v.weights.y + joints[v.joints.z].m * v.weights.z + joints[v.joints.w].m * v.weights.w;
    // The last row says how much of this point lies over her trunk, as her sleeves do, and how much of it is skirt.
    float over_her = m[3][0], skirt = m[3][1]; m[3] = float4(0, 0, 0, 1);
    if (packed.x > 65535) v.position += give(v.position.x, packed);
    float4 world = mul(m, float4(v.position, 1));
    VsOut o;
    o.normal = normalize(mul((float3x3)m, v.normal));
    if (skirt != 0 && under[0].x > 0 && under[1].w + under[3].w > 0) {
        if (skirt > 0) lap(world.xyz, o.normal, skirt); else world.xyz = slimmed(world.xyz, -skirt);
    }
    if (kind == KIND_HAIR) world.xyz = over_clothes(world.xyz);
    else if (over_her > 0 && under[0].x > 0) {
        // It grows out of her shoulder.
        float near = min(distance(world.xyz, under[FIRST + TUBE + 8].xyz), distance(world.xyz, under[FIRST + 2 * TUBE + 8].xyz)) / under[0].y;
        world.xyz += out_of(FIRST, under[0].y, world.xyz) * over_her * smoothstep(0.05, 0.13, near);
    }
    if (PASS == PASS_LIGHT) {
        // Her face stands back: it shades her neck, and her nose does not shade her cheek.
        if (kind == KIND_FACE) world.xyz -= key_way() * 0.048;
        o.pos = mul(light, world);
        o.uv = v.uv; o.at = world.xyz;
        return o;
    }
    // Small as she may be, the line keeps most of a pixel.
    if (PASS == PASS_LINE) world.xyz += o.normal * max(ink.w, 1.1 * pixel.x * dot(view_proj[3], world) / length(view_proj[1].xyz));
    o.pos = mul(view_proj, world);
    // A lining stays behind what covers it, however they swing; and so do her legs under the skirt on her lap.
    // Of a skirt only what is on top of her lap: seen from within, its lining is what one sees.
    float hidden = max(kind == KIND_HAIR ? spare.y : spare.y > 0 && under[0].x > 0 ? spare.y * on_lap(world.xyz) : 0, skirt < 0 && under[0].x > 0 ? 0.045 * -skirt * max(under[1].w, under[3].w) : 0);
    if (hidden > 0) { float4 far = mul(view_proj, float4(world.xyz - pixel_eye() * hidden, 1)); o.pos.z = far.z / far.w * o.pos.w; }
    // Of her face only the outer edge has a line: the one of her lips and lids is drawn on it.
    if (PASS == PASS_LINE && kind == KIND_FACE) { float4 far = mul(view_proj, float4(world.xyz - pixel_eye() * 0.012, 1)); o.pos.z = far.z / far.w * o.pos.w; }
    // Her brows and lashes come forward through the hair that falls over them, and through nothing thicker. Her eyes only through a clear
    // fringe, which leaves no depth behind: a lid lies nearer to them than any hair.
    if (PASS == PASS_THROUGH && kind != KIND_EYE) { float4 near = mul(view_proj, float4(world.xyz + pixel_eye() * 0.035, 1)); o.pos.z = near.z / near.w * o.pos.w; }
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

// How much of the light reaches a point: 0 behind something of hers, 1 in the open. `wide`: over how many points of the map the edge is
// smoothed before it is drawn sharp again, so that pleats and lace leave one clean curve.
float reached(float3 at, float3 n, float away, float wide) {
    float4 p = mul(light, float4(at + n * away + key_way() * 0.002, 1));
    float2 uv = float2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
    float size, h; light_map.GetDimensions(size, h);
    if (wide <= 1) {
        // Five by five looks a point apart touch six by six points: nine reads of four, with the weight each point has in all of them.
        float2 q = uv * size - 0.5, f = frac(q), c = (floor(q) + 1) / size;
        float3 xa = float3(1 - f.x, 3 - f.x, 1 + f.x), xb = float3(2 - f.x, 2 + f.x, f.x), ya = float3(1 - f.y, 3 - f.y, 1 + f.y), yb = float3(2 - f.y, 2 + f.y, f.y);
        float s = 0;
        [unroll] for (int j = 0; j < 3; j++) [unroll] for (int i = 0; i < 3; i++) {
            float4 g = light_map.GatherCmpRed(nearer, c + float2(i * 2 - 2, j * 2 - 2) / size, p.z);
            s += (g.w * xa[i] + g.z * xb[i]) * ya[j] + (g.x * xa[i] + g.y * xb[i]) * yb[j];
        }
        return smoothstep(0.36, 0.64, s / 81);
    }
    // Looks far apart would leave steps in the edge: a wide one takes more of them.
    int r = wide > 4 ? 5 : 2;
    float sum = 0, all = (r + 1) * (r + 1), apart = wide * 2 / r / size;
    [loop] for (int y = -r; y <= r; y++) [loop] for (int x = -r; x <= r; x++) sum += (r + 1 - abs(x)) * (r + 1 - abs(y)) * light_map.SampleCmpLevelZero(nearer, uv + float2(x, y) * apart, p.z);
    return smoothstep(0.36, 0.64, sum / (all * all));
}

// As it is painted for a drawing: a light tone and a shade tone with a clean edge between them, never grey, what stands
// before the light throws its own shade, and a thread of light on the side it comes from.
// Goes away where the picture on her has a hole.
void cut(float2 uv, float3 normal, bool front) {
    float a = base_tex.SampleBias(wrap8, uv, kind == KIND_FACE || kind == KIND_EYE || kind == KIND_LASH ? -0.8 : 0).a;
    if (kind == KIND_HAIR && spare.x > 0) { if (!front) discard; a = lerp(1, a, smoothstep(0.55, 0.80, saturate(dot(normalize(normal), pixel_eye())))); }
    if (a * base_color.a < alpha_cutoff) discard;
}
float4 shade(VsOut i, bool front) {
    float3 n = normalize(i.normal);
    if (!front) n = -n;
    float4 s = base_tex.SampleBias(wrap8, i.uv, kind == KIND_FACE || kind == KIND_EYE || kind == KIND_LASH ? -0.8 : 0);
    // Small as she lives on the desktop, the drawing of her face runs together to grey: its lines and colours are brought back.
    float small = smoothstep(1.0 / 520, 1.0 / 260, pixel.x);
    if (small > 0 && (kind == KIND_FACE || kind == KIND_LASH)) {
        // A line is drawn at least a pixel wide: the darkest of what lies half a pixel around.
        float2 du = ddx(i.uv) * 0.5, dv = ddy(i.uv) * 0.5;
        float4 around[4] = { base_tex.SampleBias(wrap8, i.uv + du, -1.6), base_tex.SampleBias(wrap8, i.uv - du, -1.6), base_tex.SampleBias(wrap8, i.uv + dv, -1.6), base_tex.SampleBias(wrap8, i.uv - dv, -1.6) };
        if (kind == KIND_LASH) s.a = lerp(s.a, max(s.a, max(max(around[0].a, around[1].a), max(around[2].a, around[3].a))), small);
        else {
            float3 grey = float3(0.3, 0.59, 0.11);
            float dark = min(min(dot(around[0].rgb, grey), dot(around[1].rgb, grey)), min(dot(around[2].rgb, grey), dot(around[3].rgb, grey)));
            float skin = dot(base_tex.SampleBias(wrap8, i.uv, 2.6).rgb, grey);
            s.rgb *= lerp(1, saturate(1 - 1.5 * saturate((skin - dark) / skin - 0.06)), small);
        }
    }
    // The drops of light on her hair stay under the lamp: they slide up her head when she looks down, and down when she looks up.
    float2 lamp = kind == KIND_HAIR ? float2(0, clamp((normalize(i.normal).y - 0.55) * 0.055, -0.022, 0.022)) : 0;
    float3 glow = emissive_tex.Sample(wrap8, i.uv + lamp).rgb;
    float3 eye = pixel_eye();
    float facing = saturate(dot(n, eye));
    // The tips of a clear fringe let her skin through where her face is behind them; seen from the side they are hair to the end.
    if (kind == KIND_HAIR && spare.x > 0) { if (!front) discard; s.a = lerp(1, s.a, smoothstep(0.55, 0.80, facing)); }
    float alpha = s.a * base_color.a;
    if (alpha < alpha_cutoff) discard;
    float3 lit = s.rgb * base_color.rgb;
    float key = 1.0;
    float3 c = lit;
    if (kind != KIND_EYE && kind != KIND_LASH) {
        float ndl = dot(n, key_way());
        float feather = max(0.012, 0.16 * (1.0 - shading_toony));
        float turned = smoothstep(-feather, feather, ndl + shading_shift);
        // Her face is one tone whatever way she turns, as it is drawn: any edge of shade on it reads as a bone. The shade begins at her neck.
        key = 1;
        // What is turned from the light is dark whatever stands before it.
        [branch] if (kind != KIND_FACE) { key = turned; [branch] if (turned > 0) key = min(turned, reached(i.at, n, kind == KIND_HAIR ? 0.030 : 0.004, max(1, spare.z))); } // locks that lie on each other throw no shade on each other: it would fall in patches
        if (kind == KIND_FACE) {
            // The picture of her moods: red where she blushes, green where the shade of her brow falls, blue the strokes on her cheeks.
            float red = glow.r * min(pixel.y, 1);
            lit = lerp(lit, lit * float3(1.0, 0.52, 0.50), red);
            lit = lerp(lit, float3(0.62, 0.10, 0.13), glow.b * smoothstep(0.35, 0.9, pixel.y) * step(pixel.y, 1) * 0.75);
            // It thins out towards her eyes: an edge there would be a mask.
            key = min(key, 1.0 - 0.75 * smoothstep(0.0, 1.0, glow.g * min(pixel.z, 1) * 1.25));
            // Past what a calm face shows it is a flat shade with an edge, down to under her eyes: violet for a fright, red where she also burns.
            float struck = saturate(pixel.z - 1) * smoothstep(0.02, lerp(0.75, 0.05, saturate(pixel.y - 1)), glow.g); // a rage ends on an edge, a fright fades
            lit = lerp(lit, lit * lerp(float3(0.56, 0.58, 0.92), float3(0.93, 0.50, 0.48), saturate(pixel.y - 1)), struck);
            key = lerp(key, 1, struck);
        }
        float3 dark = lit * shade_color.rgb;
        // Where the edge runs over skin the blood shows through it.
        if (kind == KIND_SKIN) dark = lerp(dark, lit * float3(1.0, 0.62, 0.52), 0.55 * smoothstep(0.02, 0.30, key) * (1.0 - smoothstep(0.55, 1.0, key)));
        // The shade of her brow is a mood, not the sun: cool, and half as deep.
        if (kind == KIND_FACE) dark = lerp(lit, dark * float3(0.92, 0.94, 1.06), 0.7);
        // A second, deeper tone far from the light, where nothing comes back from around her.
        dark *= lerp(0.86, 1.0, smoothstep(-0.62, -0.50, ndl + 0.35 * n.y));
        c = lerp(dark, lit, key);
        if (kind == KIND_HAIR) c += glow * emissive.rgb * (0.18 + 0.82 * key) * smoothstep(0.25, 0.75, facing);
        if (kind == KIND_METAL) {
            // Metal is a band of dark between two of light.
            float m = dot(reflect(-eye, n), normalize(float3(0.25, 0.85, 0.45)));
            c = c * lerp(0.62, 1.0, smoothstep(-0.25, 0.05, m)) + lit * 0.9 * smoothstep(0.80, 0.88, m) * (0.3 + 0.7 * key);
        }
        float edge = smoothstep(0.66, 0.74, 1.0 - facing) * smoothstep(0.05, 0.35, dot(n, normalize(float3(0.9, 0.7, -0.2))));
        // On what is dark the thread is brighter, or she would sink into a dark desktop.
        float deep = 1.0 - smoothstep(0.02, 0.12, dot(lit, float3(0.3, 0.59, 0.11)));
        c += (lit * 0.55 + (kind == KIND_HAIR ? 0.015 : 0.06) + (kind == KIND_HAIR ? 0.05 : 0.16) * deep) * edge * (kind == KIND_FACE ? 0 : 0.6) * (0.35 + 0.65 * key);
    }
    if (kind == KIND_EYE) { c = lerp(c, saturate(lerp(dot(c, float3(0.3, 0.59, 0.11)).xxx, c, 1.75) * 1.12), small); }
    if (has_emissive_tex && kind != KIND_HAIR && kind != KIND_FACE) c += glow * emissive.rgb;
    if (frost.y > 0.0) {
        float4 ice = climb(i.at);
        c = lerp(c, ice.rgb * (0.82 + 0.2 * key), ice.a);
    }
    return float4(saturate(c), alpha);
}
[RootSignature(ROOT)]
float4 fs_main(VsOut i, bool front : SV_IsFrontFace) : SV_Target { return float4(shade(i, front).rgb, 1); }
// Her depth alone, first: then only what is seen of her is painted, once. It leaves out exactly what `shade` leaves out.
[RootSignature(ROOT)]
void fs_depth(VsOut i, bool front : SV_IsFrontFace) { cut(i.uv, i.normal, front); if (frost.y > 0.0) climb(i.at); }
[RootSignature(ROOT)] [earlydepthstencil]
float4 fs_seen(VsOut i, bool front : SV_IsFrontFace) : SV_Target { return float4(shade(i, front).rgb, 1); }
// BLEND materials (iris, eye highlight), premultiplied for the transparent window.
[RootSignature(ROOT)]
float4 fs_blend(VsOut i, bool front : SV_IsFrontFace) : SV_Target { float4 c = shade(i, front); return float4(c.rgb * c.a, c.a); }
// Her line has the colour of what it closes, much deeper.
[RootSignature(ROOT)]
float4 fs_line(VsOut i) : SV_Target {
    float4 s = base_tex.Sample(wrap8, i.uv);
    if (s.a * base_color.a < alpha_cutoff) discard;
    float3 c = lerp(ink.rgb, s.rgb * base_color.rgb * shade_color.rgb * 0.30, 0.35);
    if (frost.y > 0.0) { float4 ice = climb(i.at); c = lerp(c, ice.rgb, ice.a); }
    return float4(c, 1);
}
// What the light sees of her: only where she is.
[RootSignature(ROOT)]
void fs_light(VsOut i) { if (base_tex.Sample(wrap8, i.uv).a * base_color.a < alpha_cutoff) discard; }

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
