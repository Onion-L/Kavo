use nsh_core::prelude::*;
use std::{env, fs, io, path::PathBuf};

fn resolve(cwd: &str) -> io::Result<PathBuf> {
    let path = if cwd == "~" {
        env::home_dir().ok_or_else(|| io::Error::other("Cannot resolve the home directory"))?
    } else if let Some(relative) = cwd.strip_prefix("~/") {
        env::home_dir()
            .ok_or_else(|| io::Error::other("Cannot resolve the home directory"))?
            .join(relative)
    } else {
        PathBuf::from(cwd)
    };
    if !path.is_absolute() || !fs::metadata(&path)?.is_dir() {
        return Err(io::ErrorKind::NotADirectory.into());
    }
    path.canonicalize()
}

fn missing(error: &io::Error) -> bool {
    matches!(
        error.kind(),
        io::ErrorKind::NotFound | io::ErrorKind::NotADirectory
    )
}

pub fn directory(cwd: &str) -> Result<PathBuf, String> {
    resolve(cwd).map_err(|e| {
        if missing(&e) {
            format!("Project folder not found: {cwd}. Select an existing local folder.")
        } else {
            format!("Cannot open {cwd}: {e}")
        }
    })
}

#[derive(JsObject)]
pub struct Folder {
    path: String,
    entries: Vec<String>,
    error_kind: Option<String>,
}

fn list(path: &str) -> io::Result<(String, Vec<String>)> {
    let full = resolve(path)?;
    let mut entries = Vec::new();
    for entry in fs::read_dir(&full)? {
        let entry = entry?;
        if let Ok(name) = entry.file_name().into_string()
            && !name.starts_with('.')
            && entry.path().is_dir()
        {
            entries.push(name);
        }
    }
    entries.sort_by_key(|n| n.to_lowercase());
    let path = env::home_dir()
        .and_then(|home| full.strip_prefix(home).ok())
        .map(|sub| PathBuf::from("~").join(sub))
        .unwrap_or(full);
    Ok((
        path.to_string_lossy()
            .replace(std::path::MAIN_SEPARATOR, "/"),
        entries,
    ))
}

/// Directory navigation for the project picker.
#[module]
pub struct Projects;

#[module]
impl Projects {
    /// Resolves a directory and lists its visible child folders off the UI thread.
    pub async fn folders(path: String) -> Result<Folder, String> {
        let (tx, rx) = tokio::sync::oneshot::channel();
        std::thread::Builder::new()
            .name("kavo-folders".into())
            .spawn(move || {
                let _ = tx.send(list(&path));
            })
            .map_err(|e| e.to_string())?;
        Ok(match rx.await.map_err(|_| "Directory listing failed")? {
            Ok((path, entries)) => Folder {
                path,
                entries,
                error_kind: None,
            },
            Err(e) => Folder {
                path: String::new(),
                entries: vec![],
                error_kind: Some(
                    if missing(&e) {
                        "notFound"
                    } else {
                        "unavailable"
                    }
                    .into(),
                ),
            },
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn listing_uses_a_temporary_tree_and_preserves_error_categories() {
        let root = env::temp_dir().join(format!("kavo-picker-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        for name in ["Bravo", "alpha", ".hidden"] {
            fs::create_dir(root.join(name)).unwrap();
        }
        fs::write(root.join("regular"), []).unwrap();
        let (display, entries) = list(root.to_str().unwrap()).unwrap();
        assert_eq!(directory(&display).unwrap(), root.canonicalize().unwrap());
        assert_eq!(entries, ["alpha", "Bravo"]);
        for name in ["regular", "missing"] {
            assert!(missing(
                &list(root.join(name).to_str().unwrap()).unwrap_err()
            ));
        }
        assert!(!missing(&io::Error::new(
            io::ErrorKind::PermissionDenied,
            "Project folder not found: example"
        )));
        fs::remove_dir_all(root).unwrap();
    }
}
