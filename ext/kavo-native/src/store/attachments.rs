use super::{StoreError, StoreResult};
use base64::prelude::*;
use image::{
    DynamicImage, ImageDecoder, ImageFormat, ImageReader, Limits, codecs::jpeg::JpegEncoder,
};
use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::io::Cursor;

const IMAGE_LIMIT: usize = 300 * 1024;
const LOGO_LIMIT: usize = 64 * 1024;
const LOGO_EDGE: u32 = 128;
const ICNS_MIN_SIZE: u32 = 96;
const TEXT_LIMIT: usize = 32 * 1024;
const BAD_IMAGE: &str = "无法读取图片，请使用有效的 PNG、JPEG 或 WebP。";
const BAD_LOGO: &str = "无法读取图标，请使用有效的 PNG、JPEG、WebP、SVG 或 ICNS。";

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub(crate) struct Attachment {
    pub id: String,
    pub name: String,
    pub mime: String,
    pub size: usize,
    #[serde(default, skip_serializing)]
    pub data: Option<String>,
}

fn decode_image(
    bytes: &[u8],
    format: ImageFormat,
    max_edge: u32,
    invalid: &'static str,
) -> Result<DynamicImage, &'static str> {
    let mut reader = ImageReader::with_format(Cursor::new(bytes), format);
    let mut limits = Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(128 << 20);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().map_err(|_| invalid)?;
    if decoder.total_bytes() > 96 << 20 {
        return Err("图片像素过多，请裁剪后再试。");
    }
    let orientation = decoder.orientation().map_err(|_| invalid)?;
    let mut img = DynamicImage::from_decoder(decoder).map_err(|_| invalid)?;
    img.apply_orientation(orientation);
    if img.width().max(img.height()) > max_edge {
        img = img.thumbnail(max_edge, max_edge);
    }
    Ok(img)
}

fn encode_within(
    mut img: DynamicImage,
    limit: usize,
    edges: &[u32],
    invalid: &'static str,
    too_large: &'static str,
) -> Result<(&'static str, Vec<u8>), &'static str> {
    let mut out = Cursor::new(Vec::new());
    img.write_to(&mut out, ImageFormat::Png)
        .map_err(|_| invalid)?;
    if out.position() <= limit as u64 {
        return Ok(("image/png", out.into_inner()));
    }
    for &edge in edges {
        if img.width().max(img.height()) > edge {
            img = img.thumbnail(edge, edge);
        }
        let mut bytes = Vec::new();
        JpegEncoder::new_with_quality(&mut bytes, 86)
            .encode_image(&img.to_rgb8())
            .map_err(|_| invalid)?;
        if bytes.len() <= limit {
            return Ok(("image/jpeg", bytes));
        }
    }
    Err(too_large)
}

fn scale(bytes: &[u8], format: ImageFormat) -> Result<(&'static str, Vec<u8>), &'static str> {
    let img = decode_image(bytes, format, 1920, BAD_IMAGE)?;
    encode_within(
        img,
        IMAGE_LIMIT,
        &[1920, 1440, 1080, 768, 512],
        BAD_IMAGE,
        "图片过大，请裁剪后再试。",
    )
}

fn extract_icns_png(bytes: &[u8]) -> Option<&[u8]> {
    if bytes.len() < 8 || &bytes[0..4] != b"icns" {
        return None;
    }
    let total = u32::from_be_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]) as usize;
    let end = total.min(bytes.len());
    let mut offset = 8usize;
    let mut best: Option<(&[u8], u32)> = None;
    while offset + 8 <= end {
        let length = u32::from_be_bytes([
            bytes[offset + 4],
            bytes[offset + 5],
            bytes[offset + 6],
            bytes[offset + 7],
        ]) as usize;
        if length < 8 || offset + length > end {
            break;
        }
        let entry = &bytes[offset + 8..offset + length];
        offset += length;
        if entry.len() < 24 || &entry[0..8] != b"\x89PNG\r\n\x1a\n" || &entry[12..16] != b"IHDR" {
            continue;
        }
        let width = u32::from_be_bytes([entry[16], entry[17], entry[18], entry[19]]);
        let height = u32::from_be_bytes([entry[20], entry[21], entry[22], entry[23]]);
        if width == 0 || height == 0 {
            continue;
        }
        let better = match best {
            None => true,
            Some((_, best_w)) => {
                if best_w < ICNS_MIN_SIZE {
                    width > best_w
                } else {
                    width >= ICNS_MIN_SIZE && width < best_w
                }
            }
        };
        if better {
            best = Some((entry, width));
        }
    }
    best.map(|(png, _)| png)
}

fn strip_svg_preamble(mut text: &str) -> &str {
    loop {
        text = text.trim_start_matches(|c: char| c.is_ascii_whitespace() || c == '\u{feff}');
        if let Some(rest) = text.strip_prefix("<?xml")
            && let Some(end) = rest.find("?>")
        {
            text = &rest[end + 2..];
            continue;
        }
        if let Some(rest) = text.strip_prefix("<!--")
            && let Some(end) = rest.find("-->")
        {
            text = &rest[end + 3..];
            continue;
        }
        return text;
    }
}

fn looks_like_svg(bytes: &[u8]) -> bool {
    let Ok(text) = std::str::from_utf8(bytes) else {
        return false;
    };
    let body = strip_svg_preamble(text);
    body.len() >= 4
        && body[..4].eq_ignore_ascii_case("<svg")
        && body
            .as_bytes()
            .get(4)
            .is_some_and(|b| b.is_ascii_whitespace() || *b == b'>' || *b == b'/')
}

fn has_unsafe_attr_value(lower: &str, name: &str) -> bool {
    let mut rest = lower;
    while let Some(pos) = rest.find(name) {
        let before = rest.as_bytes()[..pos].last().copied();
        let boundary = before.is_none_or(|b| b.is_ascii_whitespace() || matches!(b, b':' | b'/'));
        let after = &rest[pos + name.len()..];
        rest = after;
        if !boundary {
            continue;
        }
        let trimmed = after.trim_start();
        let Some(after_eq) = trimmed.strip_prefix('=') else {
            continue;
        };
        let value_start = after_eq.trim_start();
        let value = if let Some(quote) = value_start.as_bytes().first().copied()
            && matches!(quote, b'"' | b'\'')
        {
            let inner = &value_start[1..];
            let Some(end) = inner.find(quote as char) else {
                return true;
            };
            &inner[..end]
        } else {
            value_start
                .split(|c: char| c.is_ascii_whitespace() || c == '>' || c == '/')
                .next()
                .unwrap_or("")
        };
        if !value.trim().starts_with('#') {
            return true;
        }
    }
    false
}

fn has_unsafe_url_func(lower: &str) -> bool {
    let mut rest = lower;
    while let Some(pos) = rest.find("url(") {
        let after = &rest[pos + 4..];
        rest = after;
        let Some(end) = after.find(')') else {
            return true;
        };
        let target = after[..end]
            .trim()
            .trim_matches(|c| c == '"' || c == '\'')
            .trim();
        if !target.starts_with('#') {
            return true;
        }
    }
    false
}

fn has_event_handler_attr(lower: &str) -> bool {
    let bytes = lower.as_bytes();
    let mut i = 0;
    while i + 4 < bytes.len() {
        if bytes[i] == b'o'
            && bytes[i + 1] == b'n'
            && (i == 0 || bytes[i - 1].is_ascii_whitespace() || bytes[i - 1] == b'/')
            && bytes[i + 2].is_ascii_alphabetic()
        {
            let mut j = i + 2;
            while j < bytes.len() && bytes[j].is_ascii_alphabetic() {
                j += 1;
            }
            while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                j += 1;
            }
            if j < bytes.len() && bytes[j] == b'=' {
                return true;
            }
        }
        i += 1;
    }
    false
}

fn prepare_svg_logo(bytes: &[u8]) -> Result<String, String> {
    if bytes.len() > LOGO_LIMIT {
        return Err("SVG 图标超过 64 KiB，请精简或改用 PNG/WebP。".into());
    }
    let text = std::str::from_utf8(bytes).map_err(|_| BAD_LOGO.to_owned())?;
    if text.contains('\0') {
        return Err(BAD_LOGO.into());
    }
    let body = strip_svg_preamble(text);
    let lower = text.to_ascii_lowercase();
    let body_lower = body.to_ascii_lowercase();
    if !(body_lower.starts_with("<svg") && (body_lower.contains("</svg>") || body_lower.contains("/>"))) {
        return Err(BAD_LOGO.into());
    }
    for forbidden in [
        "<!doctype",
        "<!entity",
        "xml-stylesheet",
        "xml:base",
        "@import",
        "<script",
        "<foreignobject",
        "<iframe",
        "<object",
        "<embed",
        "<audio",
        "<video",
        "<image",
        "javascript:",
        "vbscript:",
    ] {
        if lower.contains(forbidden) {
            return Err("SVG 图标包含不受支持的内容，请改用纯矢量 SVG 或 PNG。".into());
        }
    }
    if has_event_handler_attr(&lower)
        || has_unsafe_attr_value(&lower, "href")
        || has_unsafe_url_func(&lower)
    {
        return Err("SVG 图标包含不受支持的外部引用或脚本，请改用纯矢量 SVG 或 PNG。".into());
    }
    Ok(format!(
        "data:image/svg+xml;base64,{}",
        BASE64_STANDARD.encode(bytes)
    ))
}

pub(super) fn prepare_logo(bytes: Vec<u8>) -> Result<String, String> {
    if bytes.is_empty() || bytes.len() > 12 << 20 {
        return Err("图标文件为空或超过 12 MiB。".into());
    }
    let (mime, data) = match image::guess_format(&bytes) {
        Ok(format @ (ImageFormat::Png | ImageFormat::Jpeg | ImageFormat::WebP)) => {
            let img = decode_image(&bytes, format, LOGO_EDGE, BAD_LOGO)?;
            encode_within(
                img,
                LOGO_LIMIT,
                &[128, 96, 64],
                BAD_LOGO,
                "图标处理后过大，请更换图片后重试。",
            )?
        }
        _ if bytes.starts_with(b"icns") => {
            let png = extract_icns_png(&bytes)
                .ok_or("无法读取 ICNS 中的 PNG 图标，请使用包含 PNG 的 ICNS 或其他格式。")?;
            let img = decode_image(png, ImageFormat::Png, LOGO_EDGE, BAD_LOGO)?;
            encode_within(
                img,
                LOGO_LIMIT,
                &[128, 96, 64],
                BAD_LOGO,
                "图标处理后过大，请更换图片后重试。",
            )?
        }
        _ if looks_like_svg(&bytes) => return prepare_svg_logo(&bytes),
        _ => return Err(BAD_LOGO.into()),
    };
    Ok(format!("data:{mime};base64,{}", BASE64_STANDARD.encode(data)))
}

fn digest(bytes: &[u8]) -> String {
    BASE64_URL_SAFE_NO_PAD.encode(Sha256::digest(bytes))
}

pub(super) fn prepare(name: &str, bytes: Vec<u8>, image: bool) -> Result<String, String> {
    if bytes.is_empty() || bytes.len() > 12 << 20 || !valid_name(name) {
        return Err("附件为空、文件名无效或超过 12 MiB。".into());
    }
    let (mime, data) = match image::guess_format(&bytes) {
        Ok(format @ (ImageFormat::Png | ImageFormat::Jpeg | ImageFormat::WebP)) => {
            scale(&bytes, format)?
        }
        Ok(_) => return Err(BAD_IMAGE.into()),
        Err(_) if image => return Err(BAD_IMAGE.into()),
        Err(_) => {
            if bytes.len() > TEXT_LIMIT
                || bytes.contains(&0)
                || std::str::from_utf8(&bytes).is_err()
            {
                return Err("请选用 PNG、JPEG、WebP 或不超过 32 KiB 的 UTF-8 文本文件。".into());
            }
            ("text/plain", bytes)
        }
    };
    Ok(json!({"id":digest(&data), "name":name, "mime":mime, "size":data.len(), "data": BASE64_STANDARD.encode(data)}).to_string())
}

fn valid_name(name: &str) -> bool {
    !name.trim().is_empty()
        && name.len() <= 512
        && !name.contains(['/', '\\'])
        && !name.contains(char::is_control)
}

pub(super) fn valid(files: &[Attachment]) -> bool {
    files.iter().all(|file| {
        let limit = match file.mime.as_str() {
            "text/plain" => TEXT_LIMIT,
            "image/jpeg" | "image/png" => IMAGE_LIMIT,
            _ => return false,
        };
        valid_name(&file.name)
            && file.id.len() == 43
            && file
                .id
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
            && (1..=limit).contains(&file.size)
    }) && files.iter().map(|f| f.size).sum::<usize>() <= 600 * 1024
}

impl Attachment {
    fn check(&self, bytes: &[u8]) -> StoreResult<()> {
        if self.size != bytes.len()
            || digest(bytes) != self.id
            || !match self.mime.as_str() {
                "text/plain" => !bytes.contains(&0) && std::str::from_utf8(bytes).is_ok(),
                "image/jpeg" => matches!(image::guess_format(bytes), Ok(ImageFormat::Jpeg)),
                "image/png" => matches!(image::guess_format(bytes), Ok(ImageFormat::Png)),
                _ => false,
            }
        {
            return Err(StoreError::Invalid);
        }
        Ok(())
    }

    pub(super) fn save(&mut self, db: &Connection) -> StoreResult<()> {
        let data = self.data.take().ok_or(StoreError::Invalid)?;
        if data.len() > IMAGE_LIMIT * 4 / 3 {
            return Err(StoreError::Invalid);
        }
        let bytes = BASE64_STANDARD
            .decode(&data)
            .map_err(|_| StoreError::Invalid)?;
        self.check(&bytes)?;
        db.execute_batch(
            "CREATE TABLE IF NOT EXISTS attachments (
            id TEXT PRIMARY KEY, data BLOB NOT NULL
        ) WITHOUT ROWID;",
        )?;
        db.execute(
            "INSERT OR IGNORE INTO attachments VALUES (?1, ?2)",
            params![self.id, bytes],
        )?;
        Ok(())
    }

    pub(super) fn read(&self, db: &Connection) -> StoreResult<Vec<u8>> {
        let bytes: Vec<u8> = db.query_one(
            "SELECT data FROM attachments WHERE id = ?1 AND length(data) = ?2",
            params![self.id, self.size as i64],
            |row| row.get(0),
        )?;
        self.check(&bytes)?;
        Ok(bytes)
    }

    pub(super) fn preview(&self, db: &Connection) -> StoreResult<String> {
        if !valid(std::slice::from_ref(self)) {
            return Err(StoreError::Invalid);
        }
        let bytes = self.read(db)?;
        if self.mime == "text/plain" {
            return String::from_utf8(bytes).map_err(|_| StoreError::Invalid);
        }
        Ok(format!(
            "data:{};base64,{}",
            self.mime,
            BASE64_STANDARD.encode(bytes)
        ))
    }
}
