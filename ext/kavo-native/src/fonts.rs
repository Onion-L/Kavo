use nsh_core::prelude::{blocking, module};
use serde::Serialize;
use std::{
    collections::BTreeMap,
    env,
    fs::{self, File},
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    sync::OnceLock,
};

const MAX_FILES: usize = 4000;
const MAX_NAME_RECORDS: usize = 4096;
const MAX_NAME_BYTES: usize = 1024 * 1024;
const MAX_FACES_PER_FILE: usize = 512;
const MAX_FAMILY_CHARS: usize = 200;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct FontInfo {
    pub family: String,
    pub monospace: bool,
}

/// Installed font families and whether each is monospace.
#[module]
pub struct Fonts;

#[module]
impl Fonts {
    /// Installed font families from local font directories, without launching external tools.
    pub async fn installed() -> Result<String, String> {
        blocking(|| {
            static CACHE: OnceLock<Vec<FontInfo>> = OnceLock::new();
            let fonts = CACHE.get_or_init(|| collect_fonts(&default_font_dirs()));
            serde_json::to_string(fonts).map_err(|e| format!("序列化字体列表失败：{e}"))
        })
        .await
        .map_err(|_| "读取系统字体中断".to_owned())?
    }
}

fn default_font_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if cfg!(target_os = "macos") {
        dirs.extend([
            PathBuf::from("/System/Library/Fonts"),
            PathBuf::from("/System/Library/Fonts/Supplemental"),
            PathBuf::from("/Library/Fonts"),
        ]);
        if let Some(home) = env::var_os("HOME") {
            dirs.push(PathBuf::from(home).join("Library/Fonts"));
        }
    } else if cfg!(target_os = "linux") {
        dirs.extend([
            PathBuf::from("/usr/share/fonts"),
            PathBuf::from("/usr/local/share/fonts"),
        ]);
        if let Some(home) = env::var_os("HOME") {
            dirs.push(PathBuf::from(&home).join(".local/share/fonts"));
            dirs.push(PathBuf::from(&home).join(".fonts"));
        }
    }
    dirs
}

fn is_font_file(path: &Path) -> bool {
    path.extension()
        .and_then(|s| s.to_str())
        .map(|ext| {
            let lower = ext.to_ascii_lowercase();
            matches!(lower.as_str(), "ttf" | "otf" | "ttc" | "otc")
        })
        .unwrap_or(false)
}

fn font_files(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    if out.len() >= MAX_FILES || depth > 2 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut paths: Vec<PathBuf> = entries.filter_map(|e| e.ok().map(|e| e.path())).collect();
    paths.sort();
    for path in paths {
        if out.len() >= MAX_FILES {
            break;
        }
        let Ok(meta) = fs::metadata(&path) else {
            continue;
        };
        if meta.is_dir() {
            font_files(&path, depth + 1, out);
        } else if is_font_file(&path) {
            out.push(path);
        }
    }
}

fn collect_fonts(dirs: &[PathBuf]) -> Vec<FontInfo> {
    let mut files = Vec::new();
    for dir in dirs {
        font_files(dir, 0, &mut files);
    }
    files.sort();
    files.dedup();
    let mut by_lower: BTreeMap<String, FontInfo> = BTreeMap::new();
    for path in files {
        for (family, mono) in read_font_file(&path) {
            by_lower
                .entry(family.to_lowercase())
                .and_modify(|existing| existing.monospace |= mono)
                .or_insert(FontInfo {
                    family,
                    monospace: mono,
                });
        }
    }
    by_lower.into_values().collect()
}

fn read_u16(file: &mut File, pos: u64) -> Option<u16> {
    let mut buf = [0u8; 2];
    file.seek(SeekFrom::Start(pos)).ok()?;
    file.read_exact(&mut buf).ok()?;
    Some(u16::from_be_bytes(buf))
}

fn read_u32(file: &mut File, pos: u64) -> Option<u32> {
    let mut buf = [0u8; 4];
    file.seek(SeekFrom::Start(pos)).ok()?;
    file.read_exact(&mut buf).ok()?;
    Some(u32::from_be_bytes(buf))
}

fn clean_family(value: &str) -> Option<String> {
    let name = value.trim().trim_matches('\0').trim();
    if name.is_empty()
        || name.chars().count() > MAX_FAMILY_CHARS
        || name.starts_with('.')
        || name.eq_ignore_ascii_case("LastResort")
        || name.chars().any(|c| c.is_control())
    {
        return None;
    }
    Some(name.to_owned())
}

fn decode_name_string(platform: u16, encoding: u16, raw: &[u8]) -> Option<String> {
    if raw.is_empty() {
        return None;
    }
    if platform == 3 || platform == 0 || (platform == 2 && encoding != 0) {
        if !raw.len().is_multiple_of(2) {
            return None;
        }
        let units: Vec<u16> = raw
            .chunks_exact(2)
            .map(|b| u16::from_be_bytes([b[0], b[1]]))
            .collect();
        String::from_utf16(&units).ok()
    } else if platform == 1 && encoding == 0 {
        if raw.iter().any(|b| *b < 0x20 || *b > 0x7e) {
            return None;
        }
        Some(String::from_utf8_lossy(raw).into_owned())
    } else {
        None
    }
}

fn read_sfnt(file: &mut File, base: u64, file_len: u64) -> Option<(String, bool)> {
    let tag = read_u32(file, base)?;
    if !matches!(tag, 0x0001_0000 | 0x7472_7565 | 0x4f54_544f | 0x7479_7031) {
        return None;
    }
    let num_tables = usize::from(read_u16(file, base + 4)?);
    if num_tables > 512 {
        return None;
    }
    let mut name_range: Option<(u64, u64)> = None;
    let mut post_pos: Option<u64> = None;
    for i in 0..num_tables {
        let rec = base + 12 + (i as u64) * 16;
        if rec + 16 > file_len {
            return None;
        }
        let table_tag = read_u32(file, rec)?;
        let offset = u64::from(read_u32(file, rec + 8)?);
        let length = u64::from(read_u32(file, rec + 12)?);
        if offset.checked_add(length)? > file_len {
            continue;
        }
        if table_tag == u32::from_be_bytes(*b"name") {
            name_range = Some((offset, length.min(MAX_NAME_BYTES as u64)));
        } else if table_tag == u32::from_be_bytes(*b"post") && length >= 16 {
            post_pos = Some(offset);
        }
    }
    let mono = post_pos
        .and_then(|p| read_u32(file, p + 12))
        .map(|flags| flags != 0)
        .unwrap_or(false);

    let (name_pos, name_len) = name_range?;
    if name_len < 6 {
        return None;
    }
    let format = read_u16(file, name_pos)?;
    if format > 1 || name_pos + name_len > file_len {
        return None;
    }
    let count = usize::from(read_u16(file, name_pos + 2)?).min(MAX_NAME_RECORDS);
    let string_offset = u64::from(read_u16(file, name_pos + 4)?);
    if string_offset > name_len {
        return None;
    }

    let mut best: Option<(u8, String)> = None;
    for i in 0..count {
        let rec = name_pos + 6 + (i as u64) * 12;
        if rec + 12 > name_pos + name_len || rec + 12 > file_len {
            break;
        }
        let platform = read_u16(file, rec)?;
        let encoding = read_u16(file, rec + 2)?;
        let language = read_u16(file, rec + 4)?;
        let name_id = read_u16(file, rec + 6)?;
        let length = u64::from(read_u16(file, rec + 8)?);
        let offset = u64::from(read_u16(file, rec + 10)?);
        if name_id != 1 && name_id != 16 {
            continue;
        }
        let start = string_offset.checked_add(offset)?;
        if start + length > name_len {
            continue;
        }
        file.seek(SeekFrom::Start(name_pos + start)).ok()?;
        let mut raw = vec![0u8; length as usize];
        file.read_exact(&mut raw).ok()?;
        let Some(text) = decode_name_string(platform, encoding, &raw).and_then(|s| clean_family(&s))
        else {
            continue;
        };
        let id_rank = if name_id == 16 { 0u8 } else { 1u8 };
        let lang_penalty = if platform == 3 && language != 0x0409 { 2u8 } else { 0u8 };
        let score = id_rank * 10 + lang_penalty;
        if best.as_ref().map(|(s, _)| score < *s).unwrap_or(true) {
            best = Some((score, text));
        }
    }
    best.map(|(_, family)| (family, mono))
}

fn read_font_file(path: &Path) -> Vec<(String, bool)> {
    let Ok(file) = File::open(path) else {
        return Vec::new();
    };
    read_fonts_from_file(file).unwrap_or_default()
}

fn read_fonts_from_file(mut file: File) -> Option<Vec<(String, bool)>> {
    let file_len = file.metadata().ok()?.len();
    let tag = read_u32(&mut file, 0)?;
    let mut offsets = Vec::new();
    if tag == u32::from_be_bytes(*b"ttcf") {
        let count = usize::try_from(read_u32(&mut file, 8)?)
            .ok()?
            .min(MAX_FACES_PER_FILE);
        for i in 0..count {
            if let Some(off) = read_u32(&mut file, 12 + (i as u64) * 4) {
                offsets.push(u64::from(off));
            }
        }
    } else {
        offsets.push(0);
    }
    let mut out = Vec::new();
    for base in offsets {
        if base >= file_len {
            continue;
        }
        if let Some(found) = read_sfnt(&mut file, base, file_len) {
            out.push(found);
        }
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    struct SfntSpec {
        family: &'static str,
        name_id: u16,
        fixed_pitch: u32,
    }

    fn push_u16(out: &mut Vec<u8>, v: u16) {
        out.extend_from_slice(&v.to_be_bytes());
    }

    fn push_u32(out: &mut Vec<u8>, v: u32) {
        out.extend_from_slice(&v.to_be_bytes());
    }

    fn single_sfnt(spec: &SfntSpec, base_offset: usize) -> Vec<u8> {
        let units: Vec<u16> = spec.family.encode_utf16().collect();
        let mut raw = Vec::new();
        for u in &units {
            push_u16(&mut raw, *u);
        }
        let mut name = Vec::new();
        push_u16(&mut name, 0);
        push_u16(&mut name, 1);
        push_u16(&mut name, 18);
        push_u16(&mut name, 3);
        push_u16(&mut name, 1);
        push_u16(&mut name, 0x0409);
        push_u16(&mut name, spec.name_id);
        push_u16(&mut name, raw.len() as u16);
        push_u16(&mut name, 0);
        name.extend_from_slice(&raw);

        let mut post = vec![0u8; 16];
        post[12..16].copy_from_slice(&spec.fixed_pitch.to_be_bytes());

        let header_len = 12 + 16 * 2;
        let name_offset = base_offset + header_len;
        let post_offset = name_offset + name.len();
        let mut sfnt = Vec::new();
        push_u32(&mut sfnt, 0x0001_0000);
        push_u16(&mut sfnt, 2);
        push_u16(&mut sfnt, 0);
        push_u16(&mut sfnt, 0);
        push_u16(&mut sfnt, 0);
        sfnt.extend_from_slice(b"name");
        push_u32(&mut sfnt, 0);
        push_u32(&mut sfnt, name_offset as u32);
        push_u32(&mut sfnt, name.len() as u32);
        sfnt.extend_from_slice(b"post");
        push_u32(&mut sfnt, 0);
        push_u32(&mut sfnt, post_offset as u32);
        push_u32(&mut sfnt, 16);
        sfnt.extend_from_slice(&name);
        sfnt.extend_from_slice(&post);
        sfnt
    }

    fn sfnt_bytes(specs: &[SfntSpec]) -> Vec<u8> {
        let first = single_sfnt(&specs[0], 0);
        if specs.len() == 1 {
            return first;
        }
        let header_len = 12 + 4 * specs.len();
        let mut ttc = Vec::new();
        ttc.extend_from_slice(b"ttcf");
        push_u32(&mut ttc, 0x0001_0000);
        push_u32(&mut ttc, specs.len() as u32);
        let mut cursor = header_len;
        let mut parts = Vec::new();
        for spec in specs {
            let part = single_sfnt(spec, cursor);
            cursor += part.len();
            parts.push(part);
        }
        let mut running = header_len;
        for part in &parts {
            push_u32(&mut ttc, running as u32);
            running += part.len();
        }
        for part in parts {
            ttc.extend_from_slice(&part);
        }
        ttc
    }

    fn write_temp(bytes: &[u8], ext: &str) -> PathBuf {
        use std::sync::atomic::{AtomicU64, Ordering};
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        let dir = env::temp_dir().join(format!("kavo-font-test-{}-{id}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join(format!("sample.{ext}"));
        let mut f = File::create(&path).unwrap();
        f.write_all(bytes).unwrap();
        drop(f);
        path
    }

    #[test]
    fn parses_sfnt_family_and_fixed_pitch() {
        let path = write_temp(
            &sfnt_bytes(&[SfntSpec {
                family: "Sample Mono",
                name_id: 16,
                fixed_pitch: 1,
            }]),
            "ttf",
        );
        let fonts = read_font_file(&path);
        assert_eq!(
            fonts,
            vec![("Sample Mono".to_owned(), true)]
        );
        let _ = fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn prefers_typographic_family_and_decodes_utf16() {
        let mut bytes = Vec::new();
        // Build one font with nameID 1 "Fallback", nameID 16 Chinese family.
        let header_len = 12 + 32;
        let family: Vec<u16> = "苹方测试".encode_utf16().collect();
        let fallback: Vec<u16> = "Fallback".encode_utf16().collect();
        let mut raw1 = Vec::new();
        for u in &fallback {
            push_u16(&mut raw1, *u);
        }
        let mut raw16 = Vec::new();
        for u in &family {
            push_u16(&mut raw16, *u);
        }
        let mut name = Vec::new();
        push_u16(&mut name, 0);
        push_u16(&mut name, 2);
        push_u16(&mut name, 30);
        push_u16(&mut name, 3);
        push_u16(&mut name, 1);
        push_u16(&mut name, 0x0409);
        push_u16(&mut name, 1);
        push_u16(&mut name, raw1.len() as u16);
        push_u16(&mut name, 0);
        push_u16(&mut name, 3);
        push_u16(&mut name, 1);
        push_u16(&mut name, 0x0409);
        push_u16(&mut name, 16);
        push_u16(&mut name, raw16.len() as u16);
        push_u16(&mut name, raw1.len() as u16);
        name.extend_from_slice(&raw1);
        name.extend_from_slice(&raw16);

        let post = vec![0u8; 16];
        let name_off = header_len;
        let post_off = name_off + name.len();
        push_u32(&mut bytes, 0x0001_0000);
        push_u16(&mut bytes, 2);
        push_u16(&mut bytes, 0);
        push_u16(&mut bytes, 0);
        push_u16(&mut bytes, 0);
        bytes.extend_from_slice(b"name");
        push_u32(&mut bytes, 0);
        push_u32(&mut bytes, name_off as u32);
        push_u32(&mut bytes, name.len() as u32);
        bytes.extend_from_slice(b"post");
        push_u32(&mut bytes, 0);
        push_u32(&mut bytes, post_off as u32);
        push_u32(&mut bytes, 16);
        bytes.extend_from_slice(&name);
        bytes.extend_from_slice(&post);

        let path = write_temp(&bytes, "otf");
        assert_eq!(read_font_file(&path), vec![("苹方测试".to_owned(), false)]);
        let _ = fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn parses_ttc_faces_with_shared_family_dedup() {
        let path = write_temp(
            &sfnt_bytes(&[
                SfntSpec { family: "Mono One", name_id: 1, fixed_pitch: 1 },
                SfntSpec { family: "Sans Two", name_id: 1, fixed_pitch: 0 },
            ]),
            "ttc",
        );
        let mut found = read_font_file(&path);
        found.sort();
        assert_eq!(
            found,
            vec![("Mono One".to_owned(), true), ("Sans Two".to_owned(), false)]
        );
        let _ = fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn skips_hidden_fonts_and_survives_truncation() {
        let hidden = sfnt_bytes(&[SfntSpec {
            family: ".HiddenSystem",
            name_id: 1,
            fixed_pitch: 0,
        }]);
        let path = write_temp(&hidden[..hidden.len() - 3], "ttf");
        assert!(read_font_file(&path).is_empty());
        let bad = write_temp(b"not a font", "ttf");
        assert!(read_font_file(&bad).is_empty());
        let _ = fs::remove_dir_all(path.parent().unwrap());
        let _ = fs::remove_dir_all(bad.parent().unwrap());
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn reads_installed_macos_fonts_and_menlo_monospace() {
        let fonts = collect_fonts(&default_font_dirs());
        assert!(fonts.len() > 40, "expected system fonts, got {}", fonts.len());
        assert!(fonts.iter().all(|f| !f.family.starts_with('.')));
        let menlo = fonts.iter().find(|f| f.family.eq_ignore_ascii_case("Menlo"));
        assert!(menlo.is_some(), "Menlo missing from system font scan");
        assert!(menlo.unwrap().monospace, "Menlo should be detected as monospace");
    }
}
