//! She hears what the PC plays and finds its beat. The sound is measured and forgotten: nothing is kept or sent.

use std::collections::VecDeque;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};

use crate::{companion, eyes, protocol, reading};

/// Measures of loudness in a second, and how many are kept: 8 seconds.
const RATE: usize = 100;
const KEPT: usize = 8 * RATE;
/// Between 60 and 200 beats in a minute, the time from one to the next.
const FASTEST: usize = 30;
const SLOWEST: usize = 100;
/// Below this the sound has no beat to dance to: speech, a calm piano.
const CLEAR: f32 = 0.16;
/// This long without a beat and she stops waiting for the next.
const FORGET: Duration = Duration::from_secs(4);

/// When a beat falls and how far it is to the next, in seconds.
#[derive(Clone, Copy, Debug)]
pub struct Beat {
    pub at: Instant,
    pub period: f32,
}

static BEAT: Mutex<Option<(Beat, Instant)>> = Mutex::new(None);

pub fn now() -> Option<Beat> {
    BEAT.lock().unwrap_or_else(|e| e.into_inner()).filter(|b| b.1.elapsed() < FORGET).map(|b| b.0)
}

pub fn start() {
    let _ = std::thread::Builder::new().name("beat".into()).spawn(run);
}

fn run() {
    let mut ear: Option<Ear> = None;
    let mut asked = Instant::now();
    let mut music = false;
    let mut tempo = Tempo::default();
    let mut told = None;
    loop {
        std::thread::sleep(Duration::from_millis(if music { 500 } else { 2000 }));
        if asked.elapsed() > Duration::from_secs(2) {
            asked = Instant::now();
            music = eyes::open() && reading::playing().is_some_and(|p| p.is_music());
        }
        if !music {
            if ear.is_some() {
                companion::send(protocol::beat_line(0.0, 0.0));
            }
            (ear, tempo) = (None, Tempo::default());
            continue;
        }
        if ear.as_ref().is_none_or(|e| e.broken()) {
            ear = Ear::open();
        }
        // Her own voice is in the same sound: what she says is not the drums.
        if let Some(ear) = ear.as_ref().filter(|_| crate::audio::mouth().is_none()) {
            let (onsets, heard) = ear.take();
            if let Some((period, ago)) = find(&onsets).filter(|f| tempo.agrees(f.0)) {
                let at = heard.checked_sub(Duration::from_secs_f32(ago)).unwrap_or(heard);
                *BEAT.lock().unwrap_or_else(|e| e.into_inner()) = Some((Beat { at, period }, Instant::now()));
                if told.is_none_or(|t: Instant| t.elapsed() > Duration::from_secs(3)) {
                    told = Some(Instant::now());
                    companion::send(protocol::beat_line(period, at.elapsed().as_secs_f32()));
                }
            }
        }
    }
}

/// One odd measure does not change the dance: another tempo has to be heard again and again.
#[derive(Default)]
struct Tempo {
    period: f32,
    odd: u32,
}

impl Tempo {
    fn agrees(&mut self, period: f32) -> bool {
        let same = (period / self.period - 1.0).abs() < 0.04;
        self.odd = if same { 0 } else { self.odd + 1 };
        if same || self.period == 0.0 || self.odd >= 6 {
            (self.period, self.odd) = (period, 0);
            return true;
        }
        false
    }
}

struct Heard {
    onsets: VecDeque<f32>,
    /// Loudness of everything and of the band of voices, until `sofa` takes them.
    levels: VecDeque<[f32; 2]>,
    until: Instant,
    broken: bool,
}

pub struct Ear {
    _stream: cpal::Stream,
    heard: Arc<Mutex<Heard>>,
}

impl Ear {
    /// Windows gives back what an output device plays when it is opened as an input.
    pub fn open() -> Option<Self> {
        let device = cpal::default_host().default_output_device()?;
        let config = device.default_output_config().ok()?;
        if config.sample_format() != cpal::SampleFormat::F32 {
            return None;
        }
        let heard = Arc::new(Mutex::new(Heard { onsets: VecDeque::with_capacity(KEPT), levels: VecDeque::new(), until: Instant::now(), broken: false }));
        let (to, failed) = (heard.clone(), heard.clone());
        let mut meter = Meter::new(config.sample_rate() as usize, config.channels() as usize);
        let stream = device.build_input_stream(
            config.config(),
            move |data: &[f32], _: &cpal::InputCallbackInfo| {
                let mut h = to.lock().unwrap_or_else(|e| e.into_inner());
                meter.push(data, |onset, level| {
                    if h.onsets.len() == KEPT {
                        h.onsets.pop_front();
                    }
                    h.onsets.push_back(onset);
                    if h.levels.len() == KEPT {
                        h.levels.pop_front();
                    }
                    h.levels.push_back(level);
                });
                h.until = Instant::now();
            },
            move |_| failed.lock().unwrap_or_else(|e| e.into_inner()).broken = true,
            None,
        ).ok()?;
        stream.play().ok()?;
        Some(Self { _stream: stream, heard })
    }

    pub fn broken(&self) -> bool {
        self.heard.lock().unwrap_or_else(|e| e.into_inner()).broken
    }

    /// What came since the last time.
    pub fn levels(&self) -> Vec<[f32; 2]> {
        self.heard.lock().unwrap_or_else(|e| e.into_inner()).levels.drain(..).collect()
    }

    fn take(&self) -> (Vec<f32>, Instant) {
        let h = self.heard.lock().unwrap_or_else(|e| e.into_inner());
        // Paused, Windows sends nothing at all: the old sound is not the present one.
        if h.until.elapsed() > Duration::from_millis(400) { (Vec::new(), h.until) } else { (h.onsets.iter().copied().collect(), h.until) }
    }
}

/// How much louder the drums and the rest got, a hundred times a second.
pub struct Meter {
    channels: usize,
    size: usize,
    low: f32,
    smooth: f32,
    sums: (f32, f32),
    /// Voices are between these two: how fast each follows and where it is. And the sums of everything and of what is between.
    voice: [(f32, f32); 2],
    levels: [f32; 2],
    n: usize,
    before: (f32, f32),
}

impl Meter {
    pub fn new(rate: usize, channels: usize) -> Self {
        let follows = |hz: f32| 1.0 - (-std::f32::consts::TAU * hz / rate as f32).exp();
        let voice = [(follows(300.0), 0.0), (follows(3000.0), 0.0)];
        Self { channels: channels.max(1), size: rate / RATE, low: 0.0, smooth: follows(150.0), sums: (0.0, 0.0), voice, levels: [0.0; 2], n: 0, before: (0.0, 0.0) }
    }

    pub fn push(&mut self, data: &[f32], mut onset: impl FnMut(f32, [f32; 2])) {
        for frame in data.chunks_exact(self.channels) {
            let x = frame.iter().sum::<f32>() / self.channels as f32;
            self.low += (x - self.low) * self.smooth;
            self.sums.0 += self.low * self.low;
            self.sums.1 += (x - self.low) * (x - self.low);
            for (follows, at) in &mut self.voice {
                *at += (x - *at) * *follows;
            }
            let voice = self.voice[1].1 - self.voice[0].1;
            self.levels = [self.levels[0] + x * x, self.levels[1] + voice * voice];
            self.n += 1;
            if self.n == self.size {
                let loud = |sum: f32| (1.0 + 1000.0 * (sum / self.size as f32).sqrt()).ln();
                let (bass, rest) = (loud(self.sums.0), loud(self.sums.1));
                onset((bass - self.before.0).max(0.0) * 1.5 + (rest - self.before.1).max(0.0), self.levels.map(loud));
                (self.before, self.sums, self.levels, self.n) = ((bass, rest), (0.0, 0.0), [0.0; 2], 0);
            }
        }
    }
}

/// What she hears for 14 seconds, and only its measures, in a file.
pub fn time() {
    let mut out = String::new();
    let ear = Ear::open();
    out += &format!("ouvido aberto: {}\n", ear.is_some());
    for _ in 0..7 {
        std::thread::sleep(Duration::from_secs(2));
        let Some(ear) = &ear else { break };
        let from = Instant::now();
        let (onsets, heard) = ear.take();
        let found = find(&onsets);
        out += &format!("{} medidas, som há {} ms, batida {:?}, conta em {:.1} ms\n", onsets.len(), heard.elapsed().as_millis(), found.map(|(p, a)| (60.0 / p, a)), from.elapsed().as_secs_f32() * 1000.0);
    }
    let _ = std::fs::write(std::env::temp_dir().join("rika-batida.txt"), out);
}

/// The time between beats and how long ago the last one was, in seconds.
fn find(onsets: &[f32]) -> Option<(f32, f32)> {
    if onsets.len() < KEPT / 2 {
        return None;
    }
    let mean = onsets.iter().sum::<f32>() / onsets.len() as f32;
    // A beat found a hundredth of a second off is the same beat.
    let x: Vec<f32> = (0..onsets.len()).map(|i| {
        let near = |k: usize| onsets.get(k).copied().unwrap_or(mean) - mean;
        0.5 * near(i) + 0.25 * (near(i.wrapping_sub(1)) + near(i + 1))
    }).collect();
    let alike = |lag: usize| x.iter().zip(&x[lag.min(x.len())..]).map(|(a, b)| a * b).sum::<f32>() / (x.len() - lag) as f32;
    let whole = alike(0);
    if whole <= 1e-6 {
        return None;
    }
    // One hears about two beats in a second where a song allows more than one count.
    let score = |lag: usize| {
        let octaves = (lag as f32 / 50.0).log2();
        (alike(lag) + 0.5 * alike(2 * lag) + 0.25 * alike(4 * lag)) / whole * (-0.9 * octaves * octaves).exp()
    };
    let best = (FASTEST..=SLOWEST).max_by(|a, b| score(*a).total_cmp(&score(*b)))?;
    if score(best) < CLEAR {
        return None;
    }
    // Four beats later the same peak tells the tempo four times as finely.
    let far = (4 * best - 6..=4 * best + 6).filter(|l| *l + 1 < x.len()).max_by(|a, b| alike(*a).total_cmp(&alike(*b)))?;
    let (a, b, c) = (alike(far - 1), alike(far), alike(far + 1));
    let bend = a - 2.0 * b + c;
    let period = (far as f32 + if bend < -1e-9 { (0.5 * (a - c) / bend).clamp(-0.5, 0.5) } else { 0.0 }) / 4.0;
    let end = x.len() as f32 - 1.0;
    let on_beat = |ago: f32| {
        let (mut sum, mut at, mut weight) = (0.0, end - ago, 1.0);
        while at >= 0.0 {
            sum += x[at.round() as usize] * weight;
            at -= period;
            weight *= 0.93;
        }
        sum
    };
    let ago = (0..(period * 2.0) as usize).map(|i| i as f32 * 0.5).max_by(|a, b| on_beat(*a).total_cmp(&on_beat(*b)))?;
    Some((period / RATE as f32, ago / RATE as f32))
}

/// Counts the beats for her body: it catches up with the music, it never jumps.
#[derive(Clone, Copy, Debug, Default)]
pub struct Count {
    pub at: f64,
}

impl Count {
    pub fn step(&mut self, dt: f32, beat: Beat, now: Instant) {
        let since = now.saturating_duration_since(beat.at).as_secs_f64() / f64::from(beat.period);
        let ahead = (since - self.at).rem_euclid(1.0);
        let off = if ahead > 0.5 { ahead - 1.0 } else { ahead };
        let pace = f64::from(dt / beat.period);
        self.at += pace + (off * f64::from(dt) * 3.0).clamp(-0.35 * pace, 0.35 * pace);
    }
}

/// Dances, how many beats each has from start to start, and how long it takes as it was made.
const DANCES: [(&str, f32, f32); 5] = [("dance", 8.0, 4.2), ("dance_bounce", 16.0, 6.733), ("dance_point", 16.0, 9.267), ("dance_sway", 16.0, 7.667), ("dance_wave", 12.0, 7.2)];
const SEATED: (&str, f32, f32) = ("sit_hum", 16.0, 7.2);

/// The moment of a dance that goes with a count of beats.
fn moment((clip, beats, seconds): (&'static str, f32, f32), count: f64) -> crate::gait::Cue {
    crate::gait::Cue { clip, t: (count.rem_euclid(f64::from(beats)) as f32) / beats * seconds, mirror: false, whole: false }
}

pub fn on_beat(name: &str, count: f32) -> Option<crate::gait::Cue> {
    DANCES.into_iter().chain([SEATED]).find(|d| d.0 == name).map(|d| moment(d, f64::from(count)))
}

pub struct Dancer {
    count: Count,
    clip: Option<(&'static str, f32, f32)>,
    /// Beats left of this dance, or of the rest after it.
    left: f64,
    resting: bool,
    turn: usize,
}

impl Default for Dancer {
    fn default() -> Self {
        Self { count: Count::default(), clip: None, left: 0.0, resting: true, turn: 0 }
    }
}

impl Dancer {
    /// The clip and the moment of it for this beat; None while she only listens.
    pub fn step(&mut self, dt: f32, beat: Option<Beat>, free: bool, seated: bool) -> Option<crate::gait::Cue> {
        let Some(beat) = beat.filter(|_| free) else {
            self.clip = None;
            return None;
        };
        let before = self.count.at;
        self.count.step(dt, beat, Instant::now());
        self.left -= self.count.at - before;
        let bar = self.count.at.rem_euclid(4.0) < before.rem_euclid(4.0);
        if self.left <= 0.0 && bar {
            self.resting = !self.resting;
            self.left = if self.resting { 48.0 } else { 64.0 };
            self.clip = None;
        }
        if self.resting && !seated {
            return None;
        }
        if self.clip.is_none_or(|c| (c.0 == SEATED.0) != seated) {
            // The ones made for about this tempo, in turn.
            let fits = |c: &(&str, f32, f32)| (0.72..1.35).contains(&(c.2 / c.1 / beat.period));
            let near: Vec<_> = DANCES.into_iter().filter(fits).collect();
            self.turn += 1;
            self.clip = if seated { Some(SEATED) } else { near.get(self.turn % near.len().max(1)).copied().or(Some(DANCES[3])) };
        }
        self.clip.map(|dance| moment(dance, self.count.at))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn song(period: f32, seconds: f32, hats: bool) -> Vec<f32> {
        let rate = 48_000;
        let mut meter = Meter::new(rate, 2);
        let mut seed = 7u32;
        let sound: Vec<f32> = (0..(seconds * rate as f32) as usize).flat_map(|i| {
            let t = i as f32 / rate as f32;
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let noise = (seed >> 8) as f32 / (1u32 << 23) as f32 - 1.0;
            let (kick, hat) = (t.rem_euclid(period), t.rem_euclid(period / 2.0));
            let x = 0.5 * (-kick * 18.0).exp() * (kick * 60.0 * std::f32::consts::TAU).sin() + 0.02 * noise
                + if hats { 0.12 * (-hat * 70.0).exp() * noise } else { 0.0 } + 0.08 * (t * 220.0 * std::f32::consts::TAU).sin();
            [x, x]
        }).collect();
        let mut out = Vec::new();
        meter.push(&sound, |o, _| out.push(o));
        out
    }

    #[test]
    fn the_beat_is_found_where_it_falls() {
        for bpm in [84.0, 100.0, 118.0, 128.0, 150.0] {
            let period = 60.0 / bpm;
            let (found, ago) = find(&song(period, 8.0, true)).expect("a beat");
            let ratio = found / period;
            assert!((ratio - 1.0).abs() < 0.01 || (ratio - 2.0).abs() < 0.02 || (ratio - 0.5).abs() < 0.005, "{bpm}: {found}");
            let off = ((8.0 - ago) / period).rem_euclid(1.0);
            assert!(!(0.08..0.92).contains(&off) || ratio < 0.6, "{bpm}: {off} of a beat away");
        }
        assert!(find(&[0.0; KEPT]).is_none(), "silence has no beat");
    }
}
