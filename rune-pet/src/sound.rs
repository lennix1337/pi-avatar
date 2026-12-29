//! The sound of his PC when he asks for it: pause, change the song, the volume. No keys pressed, no window touched.

use windows::Media::Control::{GlobalSystemMediaTransportControlsSessionManager as Sessions, GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status};
use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::Media::Audio::{IMMDeviceEnumerator, MMDeviceEnumerator, eMultimedia, eRender};
use windows::Win32::System::Com::{CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx};
use windows::core::Result;

use crate::{companion, protocol};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Order {
    Pause,
    Play,
    Next,
    Previous,
    Mute(bool),
    /// Percent points up or down.
    By(i32),
    /// Percent.
    To(i32),
}

/// Obeys away from the frame and tells the brain whether it worked.
pub fn obey(id: u64, order: Order) {
    let _ = std::thread::Builder::new().name("sound".into()).spawn(move || {
        let ok = run(order).unwrap_or(false);
        companion::send(protocol::sound_line(id, ok));
    });
}

fn run(order: Order) -> Result<bool> {
    match order {
        Order::Mute(_) | Order::By(_) | Order::To(_) => set_volume(order).map(|()| true),
        _ => play(order),
    }
}

fn volume() -> Result<IAudioEndpointVolume> {
    // SAFETY: plain COM calls on a thread of their own; the interfaces release themselves.
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        devices.GetDefaultAudioEndpoint(eRender, eMultimedia)?.Activate(CLSCTX_ALL, None)
    }
}

fn set_volume(order: Order) -> Result<()> {
    let volume = volume()?;
    // SAFETY: as above; no event context is passed.
    unsafe {
        let level = match order {
            Order::By(points) => volume.GetMasterVolumeLevelScalar()? + points as f32 / 100.0,
            Order::To(percent) => percent as f32 / 100.0,
            Order::Mute(on) => return volume.SetMute(on, std::ptr::null()),
            _ => return Ok(()),
        };
        volume.SetMasterVolumeLevelScalar(level.clamp(0.0, 1.0), std::ptr::null())?;
        if !matches!(order, Order::By(points) if points < 0) {
            volume.SetMute(false, std::ptr::null())?;
        }
    }
    Ok(())
}

/// What plays; with nothing playing, what he paused last.
fn play(order: Order) -> Result<bool> {
    let sessions = Sessions::RequestAsync()?.join()?;
    let playing = sessions.GetSessions()?.into_iter().find(|s| s.GetPlaybackInfo().and_then(|i| i.PlaybackStatus()).is_ok_and(|s| s == Status::Playing));
    let session = match (order, playing) {
        (Order::Pause, None) => return Ok(false),
        (Order::Play, Some(_)) => return Ok(true),
        (_, Some(session)) => session,
        (_, None) => sessions.GetCurrentSession()?,
    };
    match order {
        Order::Pause => session.TryPauseAsync()?,
        Order::Play => session.TryPlayAsync()?,
        Order::Next => session.TrySkipNextAsync()?,
        _ => session.TrySkipPreviousAsync()?,
    }
    .join()
}

/// Whether the volume and the players answer here, in a file. Sets the volume to what it already is; plays nothing.
pub fn time() {
    let began = std::time::Instant::now();
    let level = || volume().and_then(|v| unsafe { Ok((v.GetMasterVolumeLevelScalar()?, v.GetMute()?.as_bool())) });
    let before = level();
    // SAFETY: as in `set_volume`.
    let same = volume().and_then(|v| unsafe { v.SetMasterVolumeLevelScalar(v.GetMasterVolumeLevelScalar()?, std::ptr::null()) });
    let took = began.elapsed();
    let players = Sessions::RequestAsync().and_then(|s| s.join()).and_then(|s| s.GetSessions()).and_then(|s| s.Size());
    let _ = std::fs::write(std::env::temp_dir().join("rika-som.txt"), format!("volume antes {before:?}, gravou o mesmo {same:?}, depois {:?}, em {took:?}; programas com controle de mídia {players:?}; pausar sem nada tocando {:?}\n", level(), sessions_idle()));
}

/// Pausing is only tried with nothing playing: it must say no.
fn sessions_idle() -> Option<bool> {
    crate::reading::playing().is_none().then(|| play(Order::Pause).unwrap_or(true))
}
