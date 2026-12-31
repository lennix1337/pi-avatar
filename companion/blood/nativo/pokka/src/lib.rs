//! The engine of the natural voice (`pokka-core`, in Rust) behind a C API. The Python package only added to this the splitting
//! of the text, the pause between the parts and the trimming of the silence, which are in `Stream::start`.
use pokka_core::{chunking, mimi::MimiEncoder, GenParams, PokkaFrontend, PokkaModel, SilenceStopMonitor, StreamSilenceTrimmer};
use std::{
    panic::{catch_unwind, AssertUnwindSafe},
    path::PathBuf,
    sync::mpsc::{sync_channel, Receiver},
    sync::OnceLock,
    thread::JoinHandle,
};

const RATE: f64 = 24_000.0;
const FADE: usize = 120; // 5 ms
const SEED: u64 = 470;

pub struct Engine {
    model: PokkaModel,
    frontend: PokkaFrontend,
    encoder: OnceLock<Result<MimiEncoder, String>>,
    bundle: PathBuf,
}

pub struct Stream {
    sound: Option<Receiver<Result<Vec<f32>, String>>>,
    worker: Option<JoinHandle<()>>,
    rest: Vec<f32>,
}

unsafe fn slice<'a, T>(p: *const T, n: usize) -> &'a [T] {
    if n == 0 {
        &[]
    } else {
        std::slice::from_raw_parts(p, n)
    }
}
unsafe fn text(p: *const u8, n: usize) -> String {
    String::from_utf8_lossy(slice(p, n)).into_owned()
}
fn guarded<T>(fallback: T, run: impl FnOnce() -> Result<T, String>) -> T {
    match catch_unwind(AssertUnwindSafe(run)) {
        Ok(Ok(v)) => return v,
        Ok(Err(e)) => eprintln!("pokka: {e}"),
        Err(_) => eprintln!("pokka: parou"),
    }
    fallback
}

/// Opens the voice in the folder; it stays open until the process ends. 0: it failed.
#[no_mangle]
pub unsafe extern "C" fn rkp_open(dir: *const u8, n: usize) -> u64 {
    let dir = text(dir, n);
    guarded(0, || {
        let engine = Engine { model: PokkaModel::from_dir(&dir, true)?, frontend: PokkaFrontend::from_bundle_dir(&dir)?, encoder: OnceLock::new(), bundle: PathBuf::from(dir) };
        Ok(Box::into_raw(Box::new(engine)) as u64)
    })
}

/// The tone of a recording at 24 kHz: how many numbers it wrote in `out` (32 per frame), or -1.
#[no_mangle]
pub unsafe extern "C" fn rkp_encode(engine: u64, audio: *const f32, n: usize, out: *mut f32, room: usize) -> i64 {
    let (e, samples) = (&*(engine as *const Engine), slice(audio, n));
    guarded(-1, || {
        let encoder = e.encoder.get_or_init(|| MimiEncoder::from_file(e.bundle.join("model.safetensors"))).as_ref().map_err(Clone::clone)?;
        let tone = encoder.encode(samples)?;
        if tone.len() > room {
            return Err("o tom não cabe".into());
        }
        std::ptr::copy_nonoverlapping(tone.as_ptr(), out, tone.len());
        Ok(tone.len() as i64)
    })
}

/// Speaks `words` in `lang` (and `variety`, if any), with the tone `voice`, in pieces that `emit` receives; `false` stops everything.
fn say(e: &Engine, words: &str, lang: &str, variety: Option<&str>, voice: &[f32], temp: f32, mut emit: impl FnMut(Vec<f32>) -> bool) -> Result<(), String> {
    if voice.is_empty() || voice.len() % 32 != 0 {
        return Err("tom inválido".into());
    }
    let most = chunking::default_max_tokens(lang);
    let encode = |s: &str| e.frontend.encode(lang, s, variety);
    let plan = chunking::split(words, most, true, 25, |s| Ok::<usize, String>(encode(s).len()))?;
    let count = plan.len();
    for (index, (part, paragraph)) in plan.into_iter().enumerate() {
        let ids = encode(&part);
        if ids.len() > most {
            return Err("um trecho não cabe".into());
        }
        let params = GenParams { temp, max_steps: pokka_core::default_chunk_max_steps(ids.len()), chunk_frames: 4, seed: SEED + index as u64, ..GenParams::default() };
        let mut trimmer = StreamSilenceTrimmer::new(FADE);
        let mut monitor = pokka_core::short_chunk_silence_samples(&part, ids.len()).map(SilenceStopMonitor::new);
        let mut wanted = true;
        e.model.stream_until(&ids, voice, voice.len() / 32, &params, None, |pcm| {
            let kept = monitor.as_mut().and_then(|m| m.check(pcm));
            let pcm = &pcm[..kept.unwrap_or(pcm.len())];
            if !pcm.is_empty() {
                if let Some(out) = trimmer.push(pcm) {
                    wanted = out.is_empty() || emit(out);
                }
            }
            wanted && kept.is_none()
        });
        if !wanted || !trimmer.finish().is_none_or(&mut emit) {
            return Ok(());
        }
        let pause = if paragraph { 0.45 } else { 0.22 };
        if index + 1 < count && !emit(vec![0.0; (pause * RATE).round() as usize]) {
            return Ok(());
        }
    }
    Ok(())
}

#[no_mangle]
pub unsafe extern "C" fn rkp_start(engine: u64, words: *const u8, words_n: usize, lang: *const u8, lang_n: usize, variety: *const u8, variety_n: usize, voice: *const f32, voice_n: usize, temp: f32) -> u64 {
    let e: &'static Engine = &*(engine as *const Engine);
    let (words, lang, variety, voice) = (text(words, words_n), text(lang, lang_n), text(variety, variety_n), slice(voice, voice_n).to_vec());
    // One piece of slack: the engine does not run ahead of the listener, and dropping the channel makes it stop.
    let (to, sound) = sync_channel(1);
    let worker = std::thread::spawn(move || {
        let variety = (!variety.is_empty()).then_some(variety.as_str());
        let done = catch_unwind(AssertUnwindSafe(|| say(e, &words, &lang, variety, &voice, temp, |pcm| to.send(Ok(pcm)).is_ok())));
        if let Some(why) = done.map_or(Some("parou".to_string()), Result::err) {
            let _ = to.send(Err(why));
        }
    });
    Box::into_raw(Box::new(Stream { sound: Some(sound), worker: Some(worker), rest: Vec::new() })) as u64
}

/// Waits for the next piece and writes up to `room` numbers in `out`. 0: it is over. -1: it failed.
#[no_mangle]
pub unsafe extern "C" fn rkp_next(stream: u64, out: *mut f32, room: usize) -> i64 {
    let s = &mut *(stream as *mut Stream);
    if s.rest.is_empty() {
        match s.sound.as_ref().unwrap().recv() {
            Ok(Ok(pcm)) => s.rest = pcm,
            Ok(Err(why)) => {
                eprintln!("pokka: {why}");
                return -1;
            }
            Err(_) => return 0,
        }
    }
    let n = s.rest.len().min(room);
    std::ptr::copy_nonoverlapping(s.rest.as_ptr(), out, n);
    s.rest.drain(..n);
    n as i64
}

/// Stops the speech, if it is still running, and lets go of all of it.
#[no_mangle]
pub unsafe extern "C" fn rkp_stop(stream: u64) {
    let mut s = Box::from_raw(stream as *mut Stream);
    s.sound.take();
    if let Some(worker) = s.worker.take() {
        let _ = worker.join();
    }
}
