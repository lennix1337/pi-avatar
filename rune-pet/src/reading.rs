//! What Windows itself knows of his screen, with no model and nothing sent: the words on it and what is playing.

use windows::Globalization::Language;
use windows::Graphics::Imaging::{BitmapPixelFormat, SoftwareBitmap};
use windows::Media::Control::{GlobalSystemMediaTransportControlsSessionManager as Sessions, GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status};
use windows::Media::Ocr::OcrEngine;
use windows::Security::Cryptography::CryptographicBuffer;
use windows::core::{HSTRING, Result};

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Playing {
    pub title: String,
    pub artist: String,
    /// The program that plays it, as Windows names it.
    pub from: String,
}

impl Playing {
    pub fn is_music(&self) -> bool {
        self.from.contains("spotify") || self.from.contains("music") || self.artist.ends_with("- Topic") || self.artist.ends_with("VEVO") || self.title.to_lowercase().contains("official")
    }
}

/// What plays right now, in any program.
pub fn playing() -> Option<Playing> {
    let look = || -> Result<Option<Playing>> {
        for session in Sessions::RequestAsync()?.join()?.GetSessions()? {
            if session.GetPlaybackInfo()?.PlaybackStatus()? != Status::Playing {
                continue;
            }
            let about = session.TryGetMediaPropertiesAsync()?.join()?;
            let title = about.Title()?.to_string();
            if !title.is_empty() {
                return Ok(Some(Playing { title, artist: about.Artist()?.to_string(), from: session.SourceAppUserModelId()?.to_string().to_lowercase() }));
            }
        }
        Ok(None)
    };
    look().ok().flatten()
}

/// The lines of text in a picture of red, green and blue.
pub fn words(rgb: &[u8], size: (i32, i32)) -> Vec<String> {
    let read = || -> Result<Vec<String>> {
        let bgra: Vec<u8> = rgb.chunks_exact(3).flat_map(|p| [p[2], p[1], p[0], 255]).collect();
        let bitmap = SoftwareBitmap::CreateCopyFromBuffer(&CryptographicBuffer::CreateFromByteArray(&bgra)?, BitmapPixelFormat::Bgra8, size.0, size.1)?;
        let engine = OcrEngine::TryCreateFromLanguage(&Language::CreateLanguage(&HSTRING::from("pt-BR"))?).or_else(|_| OcrEngine::TryCreateFromUserProfileLanguages())?;
        engine.RecognizeAsync(&bitmap)?.join()?.Lines()?.into_iter().map(|l| Ok(l.Text()?.to_string())).collect()
    };
    read().unwrap_or_default()
}
