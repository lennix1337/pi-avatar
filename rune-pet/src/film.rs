//! What a film or a game does, felt and not understood: a cut, a burst of movement, a flash, a bang, a sudden silence. It
//! takes pictures of 40 by 24 points and the loudness of the sound, and gives back a moment and how strong it was.

use std::collections::VecDeque;

/// Of the small picture, and the seconds between two of them.
pub const SMALL: (i32, i32) = (40, 24);
pub const EVERY: f64 = 0.2;
/// Measures of loudness in a second.
const RATE: f32 = 100.0;
/// She needs this long to know how loud and how restless this film is.
const LEARNS: f64 = 8.0;
/// Two moments never come closer than this, and what it takes for one grows after each and falls back in so long.
const APART: f64 = 6.0;
const CALMS: f64 = 8.0;
const ENOUGH: f32 = 0.55;
const AGAIN: f32 = 0.3;
/// A mean difference like this between two pictures, almost everywhere at once, is a cut.
const CUT: f32 = 22.0;
/// So little light in the middle and for so long, while the sound goes on, is a film that Windows does not show.
const BLACK: f32 = 1.5;
const HIDDEN: f64 = 12.0;
/// Speech goes up and down with its syllables: over this much of it, somebody talks.
const TALK: f32 = 0.0;
const TALK_SPAN: usize = 160;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    /// Loud, all of a sudden.
    Bang,
    /// Much moves or it cuts fast.
    Burst,
    Flash,
    /// The light went out.
    Dark,
    /// The sound went away.
    Hush,
}

impl Kind {
    pub fn name(self) -> &'static str {
        match self { Self::Bang => "bang", Self::Burst => "burst", Self::Flash => "flash", Self::Dark => "dark", Self::Hush => "hush" }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Moment {
    pub kind: Kind,
    /// From 0 to 1.
    pub strength: f32,
}

/// The usual value of something and how far it strays from it, over about a minute.
#[derive(Clone, Copy, Debug, Default)]
struct Usual {
    mean: f32,
    away: f32,
    n: f32,
}

impl Usual {
    fn learn(&mut self, x: f32, span: f32) {
        self.n = (self.n + 1.0).min(span);
        self.mean += (x - self.mean) / self.n;
        self.away += ((x - self.mean).abs() - self.away) / self.n;
    }
}

#[derive(Default)]
pub struct Film {
    began: Option<f64>,
    // The sound, in natural logarithms: 1 is about 9 dB.
    fast: f32,
    slow: f32,
    peak: f32,
    usual_sound: Usual,
    voice: VecDeque<f32>,
    /// Of the last measures: how much the voices go up and down, and how much of the sound they are.
    flutter: VecDeque<(f32, f32)>,
    sums: (f32, f32),
    jump: f32,
    loud_at: Option<f64>,
    hush: f32,
    // The picture.
    last: Vec<u8>,
    lights: VecDeque<f32>,
    moves: f32,
    usual_moves: Usual,
    cuts: VecDeque<f64>,
    flash: f32,
    dark: f32,
    lit_at: Option<f64>,
    sounded_at: Option<f64>,
    told: Option<f64>,
}

impl Film {
    /// Loudness of everything and of the band of voices, a hundred times a second.
    pub fn hears(&mut self, now: f64, levels: &[[f32; 2]]) {
        let ago = |i: usize| now - (levels.len() - i) as f64 / f64::from(RATE);
        for (i, &[all, voice]) in levels.iter().enumerate() {
            let before = self.fast;
            self.fast += (all - self.fast) * 0.12;
            // It gets used to loud slowly and to quiet sooner.
            self.slow += (self.fast - self.slow) * if self.fast > self.slow { 0.006 } else { 0.012 };
            let usual = self.usual_sound;
            self.usual_sound.learn(self.fast, 60.0 * RATE);
            // As loud as the loudest of the last minutes, from much less.
            self.peak = (self.peak - 0.000_08).max(self.fast);
            let high = (1.0 - (self.peak - self.fast) / 1.1).clamp(0.0, 1.0);
            let jump = (self.fast - self.slow - 0.4).max(0.0) * high;
            self.jump = (self.jump * 0.985).max(jump);
            if self.fast > 1.0 {
                self.sounded_at = Some(ago(i));
            }
            if self.fast > usual.mean + 0.4 * usual.away {
                self.loud_at = Some(ago(i));
            }
            let fell = before - all > 0.0 && self.slow - self.fast > 1.8 && self.loud_at.is_some_and(|t| ago(i) - t < 0.9);
            self.hush = (self.hush * 0.985).max(if fell { 1.0 } else { 0.0 });

            let smooth = self.voice.back().map_or(voice, |v| v + (voice - v) * 0.33);
            self.voice.push_back(smooth);
            let was = if self.voice.len() > 8 { self.voice.pop_front().unwrap_or(smooth) } else { smooth };
            let new = ((smooth - was).abs(), voice - all);
            self.flutter.push_back(new);
            self.sums = (self.sums.0 + new.0, self.sums.1 + new.1);
            if self.flutter.len() > TALK_SPAN && let Some(old) = self.flutter.pop_front() {
                self.sums = (self.sums.0 - old.0, self.sums.1 - old.1);
            }
        }
    }

    /// The small picture, red, green and blue.
    pub fn sees(&mut self, now: f64, rgb: &[u8]) {
        self.began.get_or_insert(now);
        let light = rgb.iter().map(|v| f32::from(*v)).sum::<f32>() / rgb.len().max(1) as f32;
        // Around a film in a window there is still the page.
        let (w, h) = (SMALL.0 as usize, SMALL.1 as usize);
        let middle = (h / 4..h * 3 / 4).filter_map(|y| rgb.get((y * w + w / 4) * 3..(y * w + w * 3 / 4) * 3)).flatten();
        if middle.map(|v| f32::from(*v)).sum::<f32>() > BLACK * (w * h * 3 / 4) as f32 {
            self.lit_at = Some(now);
        }
        if self.last.len() == rgb.len() {
            let apart = |a: &[u8], b: &[u8]| a.iter().zip(b).map(|(a, b)| f32::from(a.abs_diff(*b))).sum::<f32>() / 3.0;
            let points: Vec<f32> = rgb.chunks_exact(3).zip(self.last.chunks_exact(3)).map(|(a, b)| apart(a, b)).collect();
            let mean = points.iter().sum::<f32>() / points.len() as f32;
            let changed = points.iter().filter(|d| **d > 12.0).count() as f32 / points.len() as f32;
            // After a cut the next picture is still again; what goes on changing is movement.
            let cut = mean > CUT && changed > 0.55 && mean > 2.5 * self.moves;
            if cut {
                self.cuts.push_back(now);
            } else {
                self.moves += (mean.min(60.0) - self.moves) * 0.3;
                self.usual_moves.learn(self.moves, 60.0 / EVERY as f32);
            }
            let back = |n: usize| self.lights.len().checked_sub(n).and_then(|i| self.lights.get(i)).copied();
            let (one, three) = (back(1).unwrap_or(light), back(3).unwrap_or(light));
            // Brighter than just before by much, or gone from a lit picture to nothing.
            self.flash = (self.flash * 0.6).max(((light - one.max(three) - 38.0) / 45.0).clamp(0.0, 1.0));
            self.dark = (self.dark * 0.6).max(if light < 24.0 && back(8).is_some_and(|l| l > 3.0 * light.max(6.0)) { 1.0 } else { 0.0 });
        }
        while self.cuts.front().is_some_and(|t| now - t > 3.0) {
            self.cuts.pop_front();
        }
        self.lights.push_back(light);
        if self.lights.len() > 10 {
            self.lights.pop_front();
        }
        self.last = rgb.to_vec();
    }

    /// Each sign and how much it weighs now.
    fn signs(&self) -> [(Kind, f32); 5] {
        let m = self.usual_moves;
        let restless = ((self.moves - m.mean) / (m.away + 2.0) - 0.8).max(0.0) * 0.5 * (self.moves / 10.0).min(1.0);
        let hasty = match self.cuts.len() { 0..=2 => 0.0, 3 => 0.3, _ => 0.5 };
        [(Kind::Bang, self.jump.min(1.4)), (Kind::Burst, restless.min(1.0) + hasty), (Kind::Flash, 0.7 * self.flash), (Kind::Dark, 0.8 * self.dark), (Kind::Hush, 0.6 * self.hush)]
    }

    /// Whether something just happened. What the picture and the sound do together counts together.
    pub fn moment(&mut self, now: f64) -> Option<Moment> {
        if self.began.is_none_or(|t| now - t < LEARNS) {
            return None;
        }
        let signs = self.signs();
        let score: f32 = signs.iter().map(|s| s.1).sum();
        let since = self.told.map_or(f64::MAX, |t| now - t);
        let bar = ENOUGH + AGAIN * (-(since - APART) / CALMS).exp() as f32;
        if since < APART || score < bar {
            return None;
        }
        self.told = Some(now);
        let kind = signs.iter().max_by(|a, b| a.1.total_cmp(&b.1))?.0;
        Some(Moment { kind, strength: (score / 2.2).clamp(0.0, 1.0) })
    }

    /// Somebody seems to be talking in it.
    pub fn talks(&self) -> bool {
        let n = self.flutter.len().max(1) as f32;
        self.flutter.len() == TALK_SPAN && 3.0 * self.sums.0 / n + self.sums.1 / n > TALK
    }

    /// The film is there and its picture is not: Windows keeps it from everybody.
    pub fn hidden(&self, now: f64) -> bool {
        self.lit_at.or(self.began).is_some_and(|t| now - t > HIDDEN) && self.sounded_at.is_some_and(|t| now - t < 3.0)
    }
}
