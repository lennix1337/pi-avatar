//! Her voice and his microphone, each on its own thread so a slow or missing device never costs
//! a frame. The output stream exists only while she talks and the input stream only while he
//! left the microphone open.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering, AtomicU32};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{BufferSize, ErrorKind, FromSample, SampleFormat, SizedSample, Stream, StreamConfig};

use crate::companion;
use crate::config;
use crate::protocol::{self, Sentence, Visemes};

const TICK: Duration = Duration::from_millis(10);
/// The stream outlives the last sentence by this much, so the next one starts without a gap.
const LINGER: Duration = Duration::from_millis(1500);
/// About ten minutes of queued voice; what exceeds it is dropped.
const MAX_QUEUED_SAMPLES: usize = 16 * 1024 * 1024;
const MIC_RATE: u32 = 16_000;
const MIC_CHUNK: usize = 640; // 40 ms
/// A headset that was off when the microphone should open is tried again this often.
const MIC_RETRY: Duration = Duration::from_secs(5);

struct Playing {
    sentence: Sentence,
    /// Next sample to hand to the device.
    pos: usize,
    /// When its first sample reaches the speaker; the device callback keeps correcting it.
    started: Instant,
}

type Now = Arc<Mutex<Option<Playing>>>;

enum Command {
    Play(Sentence),
    Stop,
}

struct Player {
    commands: Sender<Command>,
    now: Now,
}

/// Chunks of sound the microphone gave, and the loudest of them.
static HEARD: AtomicU32 = AtomicU32::new(0);
static LOUDEST: AtomicU32 = AtomicU32::new(0);
/// How far over the noise of the room the last chunk was, in thousandths; and when one last held any sound, in milliseconds
/// since `BEGAN`, or when the microphone was opened.
static LEVEL: AtomicU32 = AtomicU32::new(0);
static SOUNDED: AtomicU32 = AtomicU32::new(0);
static BEGAN: LazyLock<Instant> = LazyLock::new(Instant::now);
static MUTED: AtomicBool = AtomicBool::new(false);
static PLAYER: LazyLock<Player> = LazyLock::new(|| {
    let (commands, rx) = channel();
    let now = Now::default();
    let shared = now.clone();
    let _ = std::thread::Builder::new().name("voice-out".into()).spawn(move || run_player(&rx, &shared));
    Player { commands, now }
});

fn lock(now: &Now) -> MutexGuard<'_, Option<Playing>> {
    now.lock().unwrap_or_else(|e| e.into_inner())
}

pub fn play(sentence: Sentence) {
    let _ = PLAYER.commands.send(Command::Play(sentence));
}

/// Cuts the voice and forgets the queue.
pub fn stop() {
    *lock(&PLAYER.now) = None;
    let _ = PLAYER.commands.send(Command::Stop);
}

/// A new frame takes about this long to reach the screen, so the mouth is drawn a little ahead.
const LEAD_SEC: f32 = 0.020;

/// The mouth `t` seconds into a track, between its two nearest frames.
pub fn shape(track: &[[f32; 5]], fps: f32, t: f32) -> Visemes {
    let at = (t * fps).max(0.0);
    let frame = |i: usize| track.get(i).copied().unwrap_or_default();
    let (a, b, k) = (frame(at as usize), frame(at as usize + 1), at.fract());
    let [aa, ih, ou, ee, oh] = std::array::from_fn(|i| a[i] + (b[i] - a[i]) * k);
    Visemes { aa, ih, ou, ee, oh }
}

/// The mouth for the sound coming out of the speaker right now.
pub fn mouth() -> Option<Visemes> {
    let guard = lock(&PLAYER.now);
    let p = guard.as_ref()?;
    let started = p.started.checked_duration_since(Instant::now()).map_or_else(
        || p.started.elapsed().as_secs_f32(),
        |wait| -wait.as_secs_f32(),
    );
    Some(shape(&p.sentence.mouth, p.sentence.fps, started + LEAD_SEC))
}

/// Whether this body plays sound: not muted, and there is a device.
pub fn audible() -> bool {
    !muted() && cpal::default_host().default_output_device().is_some()
}

pub fn muted() -> bool {
    MUTED.load(Ordering::Relaxed)
}

pub fn set_muted(muted: bool) {
    MUTED.store(muted, Ordering::Relaxed);
    companion::send(protocol::hello_line(audible()));
}

struct Output {
    _stream: Stream,
    rate: u32,
    broken: Arc<AtomicBool>,
}

/// Adds the piece to the sound playing now. Gives it back when it has to be played on its own.
fn join(now: &mut Option<Playing>, piece: Sentence) -> Option<Sentence> {
    let playing = now.as_mut().map(|p| &mut p.sentence);
    let Some(s) = playing.filter(|s| s.rate == piece.rate && s.fps == piece.fps && !s.pcm.is_empty() && !piece.pcm.is_empty()) else {
        return Some(piece);
    };
    s.mouth.resize((s.seconds * s.fps).round() as usize, [0.0; 5]);
    s.mouth.extend(piece.mouth);
    s.pcm.extend(piece.pcm);
    s.seconds = s.pcm.len() as f32 / s.rate as f32;
    None
}

fn run_player(commands: &Receiver<Command>, now: &Now) {
    let mut output: Option<Output> = None;
    let mut queue: VecDeque<Sentence> = VecDeque::new();
    loop {
        let quiet = queue.is_empty() && lock(now).is_none();
        let command = match (quiet, output.is_some()) {
            (false, _) => commands.recv_timeout(TICK),
            (true, true) => commands.recv_timeout(LINGER),
            (true, false) => commands.recv().map_err(|_| RecvTimeoutError::Disconnected),
        };
        match command {
            Ok(Command::Play(s)) => {
                // A voice made while it plays comes in pieces: joined to the one playing, there is no gap between them.
                let rest = if queue.is_empty() { join(&mut lock(now), s) } else { Some(s) };
                let Some(s) = rest else { continue };
                if queue.iter().map(|q| q.pcm.len()).sum::<usize>() + s.pcm.len() <= MAX_QUEUED_SAMPLES {
                    queue.push_back(s);
                }
            }
            Ok(Command::Stop) => {
                queue.clear();
                *lock(now) = None;
                // Closing the stream drops what Windows had already buffered.
                output = None;
            }
            Err(RecvTimeoutError::Timeout) if quiet => output = None,
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
        {
            let mut playing = lock(now);
            if playing.as_ref().is_some_and(|p| p.started.elapsed().as_secs_f32() >= p.sentence.seconds) {
                *playing = None;
            }
            if playing.is_some() {
                continue;
            }
        }
        if let Some(sentence) = queue.pop_front() {
            // Without a device the sentence still runs on the plain clock, so the mouth moves.
            let usable = output.as_ref().is_some_and(|o| o.rate == sentence.rate && !o.broken.load(Ordering::Relaxed));
            if !sentence.pcm.is_empty() && !usable {
                drop(output.take());
                output = open_output(sentence.rate, now.clone())
                    .inspect_err(|e| eprintln!("sem saída de áudio: {e}"))
                    .ok();
            }
            *lock(now) = Some(Playing { sentence, pos: 0, started: Instant::now() });
        }
    }
}

/// The stream runs at the sentence's own rate: Windows resamples it to the device's mix format.
fn open_output(rate: u32, now: Now) -> Result<Output, cpal::Error> {
    let device = cpal::default_host()
        .default_output_device()
        .ok_or(ErrorKind::DeviceNotAvailable)?;
    let broken = Arc::new(AtomicBool::new(false));
    let failed = broken.clone();
    let config = StreamConfig { channels: 1, sample_rate: rate, buffer_size: BufferSize::Default };
    let stream = device.build_output_stream(
        config,
        move |out: &mut [f32], info: &cpal::OutputCallbackInfo| {
            out.fill(0.0);
            let mut guard = lock(&now);
            let Some(p) = guard.as_mut().filter(|p| p.sentence.rate == rate && p.pos < p.sentence.pcm.len()) else { return };
            let ts = info.timestamp();
            let delay = ts.playback.duration_since(ts.callback);
            if let Some(started) = (Instant::now() + delay).checked_sub(Duration::from_secs_f64(p.pos as f64 / f64::from(rate))) {
                p.started = started;
            }
            let volume = if muted() { 0.0 } else { 1.0 / 32768.0 };
            let sound = &p.sentence.pcm[p.pos..];
            for (o, s) in out.iter_mut().zip(sound) {
                *o = f32::from(*s) * volume;
            }
            p.pos += out.len().min(sound.len());
        },
        move |e| on_stream_error(&e, &failed),
        None,
    )?;
    stream.play()?;
    eprintln!("saída de áudio aberta, {rate} Hz");
    Ok(Output { _stream: stream, rate, broken })
}

fn on_stream_error(e: &cpal::Error, broken: &AtomicBool) {
    if !matches!(e.kind(), ErrorKind::Xrun | ErrorKind::RealtimeDenied | ErrorKind::DeviceChanged) {
        eprintln!("áudio: {e}");
        broken.store(true, Ordering::Relaxed);
    }
}

// ------------------------------------------------------------------------------- microphone

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Mic {
    #[default]
    Off,
    On,
    Failed,
}

static MIC: Mutex<Mic> = Mutex::new(Mic::Off);
static MIC_THREAD: LazyLock<Sender<bool>> = LazyLock::new(|| {
    let (tx, rx) = channel();
    let _ = std::thread::Builder::new().name("mic".into()).spawn(move || run_mic(&rx));
    tx
});

pub fn mic() -> Mic {
    *MIC.lock().unwrap_or_else(|e| e.into_inner())
}

fn set_mic(mic: Mic) {
    *MIC.lock().unwrap_or_else(|e| e.into_inner()) = mic;
}

/// Opens or closes the microphone. The indicator lights before the device opens.
pub fn open_mic(on: bool) {
    set_mic(if on { Mic::On } else { Mic::Off });
    LEVEL.store(0, Ordering::Relaxed);
    sounded();
    let _ = MIC_THREAD.send(on);
}

/// His choice, by the button, the tray or a tap of the talk key: it also holds the next time she starts.
pub fn toggle_mic() {
    let on = mic() == Mic::Off;
    open_mic(on);
    config::save_mic(on);
}

/// Shorter than this, the talk key is a tap that opens or closes the microphone.
const TAP: Duration = Duration::from_millis(250);
/// Since when he holds the talk key, and whether the microphone was already open: then it stays open after.
static HELD: Mutex<Option<(Instant, bool)>> = Mutex::new(None);

fn held() -> MutexGuard<'static, Option<(Instant, bool)>> {
    HELD.lock().unwrap_or_else(|e| e.into_inner())
}

pub fn talk_down() {
    let open = mic() != Mic::Off;
    *held() = Some((Instant::now(), open));
    if !open {
        open_mic(true);
    }
}

pub fn talk_up() {
    let Some((since, was_open)) = held().take() else { return };
    if since.elapsed() < TAP {
        open_mic(!was_open);
        config::save_mic(!was_open);
    } else if was_open {
        // What he said while holding the key ends here, and is for her.
        companion::send(protocol::mic_off_line());
    } else {
        open_mic(false);
    }
}

/// He left the microphone open and since the last call it gave nothing, not even the noise of a room: the headset is off or
/// muted, or no device opens.
pub fn deaf() -> bool {
    let loudest = LOUDEST.swap(0, Ordering::Relaxed);
    match mic() {
        Mic::Off => false,
        Mic::Failed => true,
        _ => loudest == 0,
    }
}

fn sounded() {
    SOUNDED.store(BEGAN.elapsed().as_millis() as u32, Ordering::Relaxed);
}

/// How loud he is now, from 0 to 1, over the noise of his room.
pub fn level() -> f32 {
    LEVEL.load(Ordering::Relaxed) as f32 / 1000.0
}

/// Open for a while, and not even noise comes out of it.
pub fn silent() -> bool {
    (BEGAN.elapsed().as_millis() as u32).saturating_sub(SOUNDED.load(Ordering::Relaxed)) > 4000
}

/// Which microphone she would use and whether sound comes out of it, in a file: three seconds, only how loud they were.
pub fn time_mic() {
    let host = cpal::default_host();
    let name = |d: &cpal::Device| d.description().map_or_else(|e| e.to_string(), |d| d.name().to_string());
    let mut out = format!("padrão: {}\n", host.default_input_device().map_or("nenhum".into(), |d| name(&d)));
    for d in host.input_devices().into_iter().flatten() {
        out += &format!("há: {} {:?}\n", name(&d), d.default_input_config().map(|c| (c.sample_rate(), c.channels(), c.sample_format())));
    }
    match open_input() {
        Ok((_stream, broken)) => {
            std::thread::sleep(Duration::from_secs(3));
            out += &format!("abriu, quebrou: {}, trechos: {}, volume maior: {}\n", broken.load(Ordering::Relaxed), HEARD.load(Ordering::Relaxed), LOUDEST.load(Ordering::Relaxed));
        }
        Err(e) => out += &format!("não abriu: {e:?}\n"),
    }
    let _ = std::fs::write(std::env::temp_dir().join("rika-microfone.txt"), out);
}

fn run_mic(wanted: &Receiver<bool>) {
    let mut input: Option<(Stream, Arc<AtomicBool>)> = None;
    let mut on = false;
    loop {
        let wait = if input.is_some() { Duration::from_millis(500) } else if on { MIC_RETRY } else { Duration::MAX };
        on = match wanted.recv_timeout(wait) {
            Ok(on) => on,
            Err(RecvTimeoutError::Timeout) if input.as_ref().is_some_and(|(_, broken)| broken.load(Ordering::Relaxed)) => {
                // The device went away: follow the new default one.
                input = None;
                true
            }
            Err(RecvTimeoutError::Timeout) if input.is_none() => on,
            Err(RecvTimeoutError::Timeout) => continue,
            Err(RecvTimeoutError::Disconnected) => return,
        };
        if on && input.is_none() {
            match open_input() {
                Ok(stream) => {
                    input = Some(stream);
                    sounded();
                    set_mic(Mic::On);
                }
                Err(e) => {
                    if mic() != Mic::Failed {
                        eprintln!("sem microfone: {e}");
                        companion::send(protocol::mic_off_line());
                    }
                    set_mic(Mic::Failed);
                }
            }
        } else if !on && input.take().is_some() {
            companion::send(protocol::mic_off_line());
        }
    }
}

fn open_input() -> Result<(Stream, Arc<AtomicBool>), cpal::Error> {
    let device = cpal::default_host().default_input_device().ok_or(ErrorKind::DeviceNotAvailable)?;
    let config = device.default_input_config()?;
    let broken = Arc::new(AtomicBool::new(false));
    let stream = match config.sample_format() {
        SampleFormat::F32 => capture::<f32>(&device, config.config(), broken.clone()),
        SampleFormat::I16 => capture::<i16>(&device, config.config(), broken.clone()),
        SampleFormat::I24 => capture::<cpal::I24>(&device, config.config(), broken.clone()),
        SampleFormat::I32 => capture::<i32>(&device, config.config(), broken.clone()),
        _ => Err(ErrorKind::UnsupportedConfig.into()),
    }?;
    stream.play()?;
    Ok((stream, broken))
}

/// Keeps silence on this PC: only sound goes out, with the moment before it and the pause that ends a sentence.
/// The companion still decides what is speech; this only spares the network while the microphone is open all day.
#[derive(Default)]
struct Gate {
    before: VecDeque<Vec<i16>>,
    /// Loudness of the room, following quiet at once and noise slowly.
    room: f32,
    /// Chunks still to send after the last sound.
    left: u32,
}

impl Gate {
    const BEFORE: usize = 12; // 480 ms
    const AFTER: u32 = 50; // 2 s: longer than the 1.6 s she waits when he stops in the middle of an idea
    const FAINT: f32 = 40.0;

    fn pass(&mut self, chunk: Vec<i16>, always: bool) -> Vec<Vec<i16>> {
        let level = (chunk.iter().map(|s| f32::from(*s).powi(2)).sum::<f32>() / chunk.len() as f32).sqrt();
        HEARD.fetch_add(1, Ordering::Relaxed);
        LOUDEST.fetch_max(level as u32, Ordering::Relaxed);
        if level >= 1.0 {
            sounded();
        }
        self.room = if level < self.room { level } else { (self.room * 1.004 + 0.02).min(level) };
        let loud = level > (self.room * 2.0).max(Self::FAINT);
        let over = if loud { (level / self.room.max(Self::FAINT * 0.5)).log2() / 6.0 } else { 0.0 };
        LEVEL.store((over.clamp(0.0, 1.0) * 1000.0) as u32, Ordering::Relaxed);
        if always || loud {
            self.left = Self::AFTER;
        }
        self.before.push_back(chunk);
        if self.left > 0 {
            self.left -= 1;
            return self.before.drain(..).collect();
        }
        if self.before.len() > Self::BEFORE {
            self.before.pop_front();
        }
        Vec::new()
    }
}

/// Mixes to mono and averages down to 16 kHz, one `mic` line per 40 ms.
fn capture<T>(device: &cpal::Device, config: StreamConfig, broken: Arc<AtomicBool>) -> Result<Stream, cpal::Error>
where
    T: SizedSample,
    f32: FromSample<T>,
{
    let (channels, rate) = (config.channels as usize, config.sample_rate);
    let (mut sum, mut count, mut phase) = (0.0f32, 0u32, 0u32);
    let mut chunk: Vec<i16> = Vec::with_capacity(MIC_CHUNK);
    let mut waiting: Vec<Vec<i16>> = Vec::new();
    let mut gate = Gate::default();
    device.build_input_stream(
        config,
        move |data: &[T], _: &cpal::InputCallbackInfo| {
            for frame in data.chunks_exact(channels) {
                sum += frame.iter().map(|s| f32::from_sample_(*s)).sum::<f32>() / channels as f32;
                count += 1;
                phase += MIC_RATE;
                if phase < rate {
                    continue;
                }
                let sample = (sum / count as f32 * 32767.0) as i16;
                (sum, count) = (0.0, 0);
                while phase >= rate {
                    phase -= rate;
                    chunk.push(sample);
                }
                if chunk.len() >= MIC_CHUNK {
                    waiting.push(std::mem::take(&mut chunk));
                    let since = held().map(|(since, _)| since);
                    // Until it is known whether this is a tap or a hold, the sound waits here.
                    if since.is_none_or(|t| t.elapsed() >= TAP) {
                        for chunk in waiting.drain(..).flat_map(|c| gate.pass(c, since.is_some())) {
                            companion::send(protocol::mic_line(MIC_RATE, &chunk, since.is_some()));
                        }
                    }
                }
            }
        },
        move |e| on_stream_error(&e, &broken),
        None,
    )
}
