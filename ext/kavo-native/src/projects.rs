use nsh_core::prelude::*;
use std::{env, fs, path::PathBuf};

pub fn directory(cwd: &str) -> Result<PathBuf, String> {
    let path = if cwd == "~" {
        env::home_dir().ok_or("Cannot resolve the home directory")?
    } else if let Some(relative) = cwd.strip_prefix("~/") {
        env::home_dir()
            .ok_or("Cannot resolve the home directory")?
            .join(relative)
    } else {
        PathBuf::from(cwd)
    };
    if !path.is_absolute() || !path.is_dir() {
        return Err(format!(
            "Project folder not found: {cwd}. Select an existing local folder."
        ));
    }
    path.canonicalize()
        .map_err(|e| format!("Cannot open {cwd}: {e}"))
}

#[derive(JsObject)]
pub struct Folder {
    path: String,
    entries: Vec<String>,
}

fn list(path: &str) -> Result<Folder, String> {
    let full = directory(path)?;
    let mut entries: Vec<_> = fs::read_dir(&full)
        .map_err(|e| e.to_string())?
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            (!name.starts_with('.') && entry.path().is_dir()).then_some(name)
        })
        .collect();
    entries.sort_by_key(|n| n.to_lowercase());
    let path = env::home_dir()
        .and_then(|home| full.strip_prefix(home).ok())
        .map(|sub| PathBuf::from("~").join(sub))
        .unwrap_or(full);
    Ok(Folder {
        path: path
            .to_string_lossy()
            .replace(std::path::MAIN_SEPARATOR, "/"),
        entries,
    })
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
        rx.await.map_err(|_| "Directory listing failed")?
    }
}
