use std::{fs, path::Path};

// A missing destination is different from an existing empty file.
pub(crate) fn absent(path: &Path) -> bool {
    path.is_absolute()
        && !path
            .components()
            .any(|c| c == std::path::Component::ParentDir)
        && path
            .symlink_metadata()
            .is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound)
        && path
            .parent()
            .is_some_and(|p| p.is_dir() && p.canonicalize().ok().as_deref() == Some(p))
}

pub(crate) fn unchanged(path: &Path, old: &str) -> bool {
    if !path.is_absolute() || path.canonicalize().ok().as_deref() != Some(path) {
        return false;
    }
    let Ok(meta) = path.symlink_metadata() else {
        return false;
    };
    #[cfg(unix)]
    if std::os::unix::fs::MetadataExt::nlink(&meta) != 1 {
        return false;
    }
    meta.is_file()
        && meta.len() == old.len() as u64
        && fs::read(path).is_ok_and(|b| b == old.as_bytes())
}

// Derive the preview from the exact two versions supplied by the permission
// request. A title or an unverified raw diff cannot authorize an edit.
pub(crate) fn preview(old: &str, new: &str) -> String {
    let mut out = String::new();
    for (sign, body) in [('-', old), ('+', new)] {
        for line in body.split_inclusive('\n') {
            out.push(sign);
            out.push_str(line);
            if !line.ends_with('\n') {
                out.push_str("\n\\ No newline at end of file\n")
            }
        }
    }
    out
}
