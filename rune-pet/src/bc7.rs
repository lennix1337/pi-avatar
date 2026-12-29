//! Textures at a quarter of their memory: BC7, mode 6 only. Each block of 4x4 pixels becomes two colours of 7 bits a
//! channel, one more bit each, and sixteen steps between them, which is all that drawn hair, skin and cloth need.

use std::thread;

const STEPS: [i32; 16] = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64];

type Color = [f32; 4];

/// The blocks of a picture of red, green, blue and alpha, row by row. What a small level lacks repeats its edge.
pub fn encode(rgba: &[u8], width: u32, height: u32) -> Vec<u8> {
    let (w, h) = (width as usize, height as usize);
    let (across, down) = (w.div_ceil(4), h.div_ceil(4));
    let mut out = vec![0u8; across * down * 16];
    // Half of the processor: she starts while he works.
    let workers = thread::available_parallelism().map_or(2, |n| n.get() / 2).clamp(1, 8);
    let rows = down.div_ceil(workers).max(1);
    thread::scope(|s| {
        for (part, blocks) in out.chunks_mut(rows * across * 16).enumerate() {
            s.spawn(move || {
                for (i, block) in blocks.chunks_exact_mut(16).enumerate() {
                    let (bx, by) = (i % across, part * rows + i / across);
                    let pixels: [[u8; 4]; 16] = std::array::from_fn(|k| {
                        let at = ((by * 4 + k / 4).min(h - 1) * w + (bx * 4 + k % 4).min(w - 1)) * 4;
                        [rgba[at], rgba[at + 1], rgba[at + 2], rgba[at + 3]]
                    });
                    block.copy_from_slice(&encode_block(&pixels).to_le_bytes());
                }
            });
        }
    });
    out
}

fn encode_block(pixels: &[[u8; 4]; 16]) -> u128 {
    if pixels.iter().all(|p| *p == pixels[0]) {
        let c = pixels[0].map(f32::from);
        return pack(best_ends(c, c, pixels));
    }
    let colors = pixels.map(|p| p.map(f32::from));
    // The line through the colours along which they differ most.
    let mean: Color = std::array::from_fn(|c| colors.iter().map(|p| p[c]).sum::<f32>() / 16.0);
    let mut spread = [[0.0f32; 4]; 4];
    for p in &colors {
        for a in 0..4 {
            for b in 0..4 {
                spread[a][b] += (p[a] - mean[a]) * (p[b] - mean[b]);
            }
        }
    }
    let mut way: Color = std::array::from_fn(|c| spread[c][c] + 1e-3);
    for _ in 0..6 {
        let next: Color = std::array::from_fn(|a| (0..4).map(|b| spread[a][b] * way[b]).sum());
        let long = next.iter().map(|v| v * v).sum::<f32>().sqrt();
        if long < 1e-6 {
            break;
        }
        way = next.map(|v| v / long);
    }
    let long = way.iter().map(|v| v * v).sum::<f32>().sqrt().max(1e-6);
    let way = way.map(|v| v / long);
    let along = colors.map(|p| (0..4).map(|c| (p[c] - mean[c]) * way[c]).sum::<f32>());
    let (from, to) = along.iter().fold((f32::MAX, f32::MIN), |(a, b), v| (a.min(*v), b.max(*v)));
    let end = |t: f32| -> Color { std::array::from_fn(|c| (mean[c] + way[c] * t).clamp(0.0, 255.0)) };
    let first = best_ends(end(from), end(to), pixels);
    // Once more, with the ends that fit those steps best.
    let second = refit(&first.steps, &colors).map(|(a, b)| best_ends(a, b, pixels));
    pack(second.filter(|s| s.error < first.error).unwrap_or(first))
}

struct Block {
    /// Seven bits a channel, and the last bit of each end.
    ends: [[u32; 4]; 2],
    last: [u32; 2],
    steps: [u8; 16],
    error: i32,
}

fn best_ends(a: Color, b: Color, pixels: &[[u8; 4]; 16]) -> Block {
    // The bit both share with every channel: the one that comes closer.
    let round = |c: Color| {
        [0u32, 1].map(|bit| {
            let q = c.map(|v| (((v - bit as f32) * 0.5).round().clamp(0.0, 127.0)) as u32);
            let off: f32 = (0..4).map(|i| ((q[i] * 2 + bit) as f32 - c[i]).powi(2)).sum();
            (off, q, bit)
        }).into_iter().min_by(|x, y| x.0.total_cmp(&y.0)).map_or(([0; 4], 0), |(_, q, bit)| (q, bit))
    };
    let ((qa, pa), (qb, pb)) = (round(a), round(b));
    let (ea, eb) = (qa.map(|v| (v * 2 + pa) as i32), qb.map(|v| (v * 2 + pb) as i32));
    let shades: [[i32; 4]; 16] = std::array::from_fn(|s| std::array::from_fn(|c| ((64 - STEPS[s]) * ea[c] + STEPS[s] * eb[c] + 32) >> 6));
    let line: [i32; 4] = std::array::from_fn(|c| eb[c] - ea[c]);
    let long: i32 = line.iter().map(|v| v * v).sum();
    let mut error = 0;
    let steps = pixels.map(|p| {
        let guess = if long == 0 { 0 } else { ((0..4).map(|c| (i32::from(p[c]) - ea[c]) * line[c]).sum::<i32>() * 15 + long / 2).div_euclid(long).clamp(0, 15) };
        let off = |s: i32| (0..4).map(|c| (i32::from(p[c]) - shades[s as usize][c]).pow(2)).sum::<i32>();
        let (e, s) = (guess.max(1) - 1..=guess.min(14) + 1).map(|s| (off(s), s)).min().unwrap_or((0, 0));
        error += e;
        s as u8
    });
    Block { ends: [qa, qb], last: [pa, pb], steps, error }
}

/// The two ends with the least error for steps already chosen.
fn refit(steps: &[u8; 16], colors: &[Color; 16]) -> Option<(Color, Color)> {
    let (mut aa, mut ab, mut bb, mut ca, mut cb) = (0.0f32, 0.0, 0.0, [0.0f32; 4], [0.0f32; 4]);
    for (s, p) in steps.iter().zip(colors) {
        let b = STEPS[*s as usize] as f32 / 64.0;
        let a = 1.0 - b;
        (aa, ab, bb) = (aa + a * a, ab + a * b, bb + b * b);
        for c in 0..4 {
            ca[c] += a * p[c];
            cb[c] += b * p[c];
        }
    }
    let det = aa * bb - ab * ab;
    (det.abs() > 1e-4).then(|| {
        let fit = |x: f32, y: f32, c: usize| ((x * ca[c] + y * cb[c]) / det).clamp(0.0, 255.0);
        (std::array::from_fn(|c| fit(bb, -ab, c)), std::array::from_fn(|c| fit(-ab, aa, c)))
    })
}

fn pack(mut block: Block) -> u128 {
    // The first step has only three bits: its highest has to be 0.
    if block.steps[0] >= 8 {
        block.ends.swap(0, 1);
        block.last.swap(0, 1);
        block.steps = block.steps.map(|s| 15 - s);
    }
    let (mut bits, mut at) = (1u128 << 6, 7);
    let mut put = |value: u32, count: u32| {
        bits |= u128::from(value) << at;
        at += count;
    };
    for c in 0..4 {
        put(block.ends[0][c], 7);
        put(block.ends[1][c], 7);
    }
    put(block.last[0], 1);
    put(block.last[1], 1);
    for (i, s) in block.steps.iter().enumerate() {
        put(u32::from(*s), if i == 0 { 3 } else { 4 });
    }
    bits
}
