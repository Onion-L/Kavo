// The editor imports bytes, never a path to reopen after send. Re-encode images
// off the UI thread so large screenshots and EXIF data stay out of CLI frames.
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
const TEXT_LIMIT: usize = 32 * 1024;
const BAD_IMAGE: &str = "无法读取图片，请使用有效的 PNG、JPEG 或 WebP。";

#[derive(Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub(crate) struct Attachment {
    pub id: String,
    pub name: String,
    pub mime: String,
    pub size: usize,
    // Only present between preparing a file and committing its first revision.
    #[serde(default, skip_serializing)]
    pub data: Option<String>,
}

fn scale(bytes: &[u8], format: ImageFormat) -> Result<(&'static str, Vec<u8>), &'static str> {
    let mut reader = ImageReader::with_format(Cursor::new(bytes), format);
    let mut limits = Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(128 << 20);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().map_err(|_| BAD_IMAGE)?;
    if decoder.total_bytes() > 96 << 20 {
        return Err("图片像素过多，请裁剪后再试。");
    }
    let orientation = decoder.orientation().map_err(|_| BAD_IMAGE)?;
    let mut img = DynamicImage::from_decoder(decoder).map_err(|_| BAD_IMAGE)?;
    img.apply_orientation(orientation);
    if img.width().max(img.height()) > 1920 {
        img = img.thumbnail(1920, 1920);
    }
    // Keep flat graphics lossless when they fit. Use JPEG for dense photos.
    let mut out = Cursor::new(Vec::new());
    img.write_to(&mut out, ImageFormat::Png)
        .map_err(|_| BAD_IMAGE)?;
    if out.position() <= IMAGE_LIMIT as u64 {
        return Ok(("image/png", out.into_inner()));
    }
    for edge in [1920, 1440, 1080, 768, 512] {
        if img.width().max(img.height()) > edge {
            img = img.thumbnail(edge, edge);
        }
        let mut bytes = Vec::new();
        JpegEncoder::new_with_quality(&mut bytes, 86)
            .encode_image(&img.to_rgb8())
            .map_err(|_| BAD_IMAGE)?;
        if bytes.len() <= IMAGE_LIMIT {
            return Ok(("image/jpeg", bytes));
        }
    }
    Err("图片过大，请裁剪后再试。")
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
    files.len() <= 4
        && files.iter().all(|file| {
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
        })
        && files.iter().map(|f| f.size).sum::<usize>() <= 600 * 1024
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
