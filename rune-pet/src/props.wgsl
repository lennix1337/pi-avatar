struct FrameUniforms {
    view_proj: mat4x4<f32>,
    srgb_encode: u32,
    // Where she stands on the desktop, in metres: what grows there keeps its grain while she moves.
    stand_x: f32,
    stand_y: f32,
    time: f32,
}

@group(0) @binding(0) var<uniform> frame_u: FrameUniforms;

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) color: vec4<f32>,
    @location(1) world: vec3<f32>,
    // 0 light, 1 ice, 2 snow.
    @location(2) @interpolate(flat) matter: f32,
}

@vertex
fn vs_main(@location(0) position: vec3<f32>, @location(1) color: vec4<f32>, @location(2) matter: f32) -> VsOut {
    var out: VsOut;
    out.clip_pos = frame_u.view_proj * vec4<f32>(position, 1.0);
    out.color = color;
    out.world = position;
    out.matter = matter;
    return out;
}

// The eye of the small mode, the only one with ice in it.
const EYE = vec3<f32>(0.0, 1.02, 3.85);
const SUN = vec3<f32>(-0.421, 0.742, 0.522);

fn hash(p: vec3<f32>) -> f32 {
    var q = fract(p * vec3<f32>(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yxz + 33.33);
    return fract((q.x + q.y) * q.z);
}

fn noise(p: vec3<f32>) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (3.0 - 2.0 * f);
    let o = vec2<f32>(0.0, 1.0);
    let a = mix(mix(hash(i), hash(i + o.yxx), u.x), mix(hash(i + o.xyx), hash(i + o.yyx), u.x), u.y);
    let b = mix(mix(hash(i + o.xxy), hash(i + o.yxy), u.x), mix(hash(i + o.xyy), hash(i + o.yyy), u.x), u.y);
    return mix(a, b, u.z);
}

fn glints(q: vec3<f32>, grain: f32, few: f32) -> f32 {
    let h = hash(floor(q * grain));
    let near = 1.0 - smoothstep(0.1, 0.5, length(fract(q * grain) - 0.5));
    return step(few, h) * near * pow(max(sin(frame_u.time * (0.8 + 2.4 * fract(h * 91.0)) + h * 600.0), 0.0), 8.0);
}

// Clear, with cracks inside it, a cold sky on it and its rims lit.
fn ice(color: vec4<f32>, q: vec3<f32>, facet: vec3<f32>, v: vec3<f32>) -> vec4<f32> {
    let rough = vec3<f32>(noise(q * 19.0), noise(q * 19.0 + 11.0), noise(q * 19.0 + 23.0)) - 0.5;
    let n = normalize(facet + rough * 0.30);
    let rim = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.6);
    let bent = refract(-v, n, 0.76);
    var cracks = 0.0;
    for (var k = 0; k < 3; k++) {
        let s = q + bent * (0.03 + 0.07 * f32(k));
        let line = abs(noise(s * vec3<f32>(8.0, 2.6, 8.0) + f32(k) * 5.3) - 0.5);
        // Only here and there: ice is mostly clear.
        let here = smoothstep(0.50, 0.78, noise(s * 3.1 + f32(k) * 17.0));
        cracks += (1.0 - smoothstep(0.0, 0.028, line)) * here * (1.0 - 0.25 * f32(k));
    }
    let milk = noise((q + bent * 0.14) * 4.6);
    let deep = mix(vec3<f32>(0.006, 0.060, 0.30), color.rgb, 0.22 + 0.60 * milk);
    let r = reflect(-v, n);
    var sky = mix(vec3<f32>(0.03, 0.14, 0.45), vec3<f32>(0.22, 0.66, 1.0), smoothstep(-0.6, 0.35, r.y));
    sky = mix(sky, vec3<f32>(0.92, 0.98, 1.0), smoothstep(0.35, 0.9, r.y));
    let shine = pow(max(dot(r, SUN), 0.0), 48.0) * 1.5;
    // From the left, so that the sides of a tall one tell apart.
    let left = smoothstep(0.35, 1.0, dot(n, vec3<f32>(-0.80, 0.12, 0.588)));
    let light = deep * (0.62 + 0.5 * left) + vec3<f32>(0.30, 0.52, 0.66) * left * 0.45 + sky * (0.22 + 0.74 * rim) + vec3<f32>(0.48, 0.80, 1.0) * cracks * 0.55
        + vec3<f32>(0.34, 0.20, 0.62) * rim * milk * 0.35 + shine + glints(q, 34.0, 0.955) * 1.3;
    let solid = clamp(color.a * (0.70 + 0.45 * rim + 0.30 * cracks + 0.18 * milk) + shine * color.a, 0.0, 1.0);
    return vec4<f32>(min(light, vec3<f32>(1.0)), solid);
}

fn snow(color: vec4<f32>, q: vec3<f32>, facet: vec3<f32>) -> vec4<f32> {
    let soft = vec3<f32>(noise(q * 9.0), noise(q * 9.0 + 11.0), noise(q * 9.0 + 23.0)) + 0.4 * vec3<f32>(noise(q * 31.0), noise(q * 31.0 + 7.0), noise(q * 31.0 + 17.0)) - 0.7;
    let n = normalize(facet + soft * 0.55);
    let day = smoothstep(0.05, 1.0, dot(n, SUN));
    let shade = mix(vec3<f32>(0.20, 0.36, 0.70), vec3<f32>(0.86, 0.92, 0.98), day * day);
    return vec4<f32>(min(shade + glints(q, 46.0, 0.93) * 0.8, vec3<f32>(1.0)), color.a);
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let across = dpdx(in.world);
    let along = dpdy(in.world);
    var color = in.color;
    if (in.matter > 0.5) {
        let v = normalize(EYE - in.world);
        var facet = normalize(cross(across, along) + vec3<f32>(0.0, 0.0, 1e-9));
        facet = select(facet, -facet, dot(facet, v) < 0.0);
        let q = in.world + vec3<f32>(frame_u.stand_x, frame_u.stand_y, 0.0);
        if (in.matter > 1.5) {
            color = snow(color, q, facet);
        } else {
            color = ice(color, q, facet, v);
        }
    }
    var rgb = color.rgb;
    if (frame_u.srgb_encode != 0u) {
        rgb = select(1.055 * pow(rgb, vec3<f32>(1.0 / 2.4)) - 0.055, rgb * 12.92, rgb <= vec3<f32>(0.0031308));
    }
    return vec4<f32>(rgb * color.a, color.a);
}
