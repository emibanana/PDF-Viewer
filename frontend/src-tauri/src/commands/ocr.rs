//! Text recognition for scanned pages through the engine built into Windows
//! (`Windows.Media.Ocr`): offline, and it adds nothing to the installer. Only the languages whose
//! OCR pack is installed in Windows Settings are available.

use serde::Serialize;
use tauri::ipc::{InvokeBody, Request};

#[derive(Serialize, Debug)]
pub struct Word {
    pub text: String,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}

#[derive(Serialize, Debug)]
pub struct Reading {
    pub lines: Vec<Vec<Word>>,
    /// Clockwise turn of the text in degrees; word boxes are in the straightened frame.
    pub angle: f64,
}

#[cfg(windows)]
mod engine {
    use super::{Reading, Word};
    use windows::core::HSTRING;
    use windows::Globalization::Language;
    use windows::Graphics::Imaging::{BitmapPixelFormat, SoftwareBitmap};
    use windows::Media::Ocr::OcrEngine;
    use windows::Storage::Streams::DataWriter;

    pub fn languages() -> windows::core::Result<Vec<String>> {
        let mut tags = Vec::new();
        for language in OcrEngine::AvailableRecognizerLanguages()? {
            tags.push(language.LanguageTag()?.to_string());
        }
        Ok(tags)
    }

    pub fn recognise(
        gray: &[u8],
        width: i32,
        height: i32,
        language: Option<&str>,
    ) -> windows::core::Result<Reading> {
        let engine = match language {
            Some(tag) => {
                OcrEngine::TryCreateFromLanguage(&Language::CreateLanguage(&HSTRING::from(tag))?)?
            }
            None => OcrEngine::TryCreateFromUserProfileLanguages()?,
        };
        let writer = DataWriter::new()?;
        writer.WriteBytes(gray)?;
        let bitmap = SoftwareBitmap::CreateCopyFromBuffer(
            &writer.DetachBuffer()?,
            BitmapPixelFormat::Gray8,
            width,
            height,
        )?;
        let result = engine.RecognizeAsync(&bitmap)?.get()?;
        let mut lines = Vec::new();
        for line in result.Lines()? {
            let mut words = Vec::new();
            for word in line.Words()? {
                let rect = word.BoundingRect()?;
                words.push(Word {
                    text: word.Text()?.to_string(),
                    x: rect.X,
                    y: rect.Y,
                    width: rect.Width,
                    height: rect.Height,
                });
            }
            lines.push(words);
        }
        let angle = result.TextAngle().and_then(|a| a.Value()).unwrap_or(0.0);
        Ok(Reading { lines, angle })
    }
}

#[cfg(not(windows))]
mod engine {
    use super::Reading;

    pub fn languages() -> Result<Vec<String>, String> {
        Ok(Vec::new())
    }

    pub fn recognise(_: &[u8], _: i32, _: i32, _: Option<&str>) -> Result<Reading, String> {
        Err("Text recognition is only available on Windows".to_string())
    }
}

/// Tags of the installed recognition languages; empty where recognition is unavailable.
#[tauri::command]
pub async fn ocr_languages() -> Result<Vec<String>, String> {
    engine::languages().map_err(|err| err.to_string())
}

fn read_header(request: &Request<'_>, name: &str) -> Option<String> {
    request
        .headers()
        .get(name)
        .and_then(|value| value.to_str().ok())
        .map(str::to_string)
}

/// The body is one byte of grey per pixel; `width`, `height` and `language` travel as headers.
#[tauri::command]
pub async fn ocr_image(request: Request<'_>) -> Result<Reading, String> {
    let InvokeBody::Raw(gray) = request.body() else {
        return Err("expected raw pixels".to_string());
    };
    let side = |name| {
        read_header(&request, name)
            .and_then(|value| value.parse::<i32>().ok())
            .filter(|v| (1..=10_000).contains(v))
            .ok_or_else(|| format!("bad {name}"))
    };
    let (width, height) = (side("width")?, side("height")?);
    if gray.len() as i64 != i64::from(width) * i64::from(height) {
        return Err("pixel count does not match the size".to_string());
    }
    let language = read_header(&request, "language");
    let gray = gray.clone();
    tauri::async_runtime::spawn_blocking(move || {
        engine::recognise(&gray, width, height, language.as_deref()).map_err(|err| err.to_string())
    })
    .await
    .map_err(|err| err.to_string())?
}

#[cfg(all(test, windows))]
mod tests {
    use super::engine;

    #[test]
    fn a_blank_page_reads_as_nothing() {
        if engine::languages().expect("languages").is_empty() {
            return; // no OCR pack installed on this machine
        }
        let reading = engine::recognise(&vec![255; 200 * 100], 200, 100, None).expect("reading");
        assert!(reading.lines.is_empty());
    }
}
