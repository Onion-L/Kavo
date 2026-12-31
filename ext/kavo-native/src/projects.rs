use nsh_core::prelude::*;
use std::{
    env, fs, io,
    path::{Path, PathBuf},
};

fn resolve(cwd: &str) -> io::Result<PathBuf> {
    let path = if cwd == "~" {
        env::home_dir().ok_or_else(|| io::Error::other("Cannot resolve the home directory"))?
    } else if let Some(relative) = cwd.strip_prefix("~/") {
        env::home_dir()
            .ok_or_else(|| io::Error::other("Cannot resolve the home directory"))?
            .join(relative.trim_start_matches('/'))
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
        .and_then(|home| home.canonicalize().ok())
        .and_then(|home| full.strip_prefix(home).ok())
        .map(|sub| PathBuf::from("~").join(sub))
        .unwrap_or(full);
    Ok((
        path.to_string_lossy()
            .replace(std::path::MAIN_SEPARATOR, "/"),
        entries,
    ))
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Dispatch {
    pub(crate) harness: crate::Harness,
    #[serde(skip)]
    pub(crate) mode: crate::Mode,
    pub session_id: String,
    pub binding_id: String,
    pub turn_key: String,
    pub identity: String,
    pub files: Vec<String>,
    #[serde(default)]
    pub(crate) skills: Vec<SkillRef>,
    #[serde(default)]
    pub(crate) attachments: Vec<crate::store::Attachment>,
    pub thread_id: String,
}

impl Dispatch {
    pub(crate) fn images(&self) -> bool {
        self.attachments
            .iter()
            .any(|f| f.mime.starts_with("image/"))
    }

    pub(crate) fn binding(&self) -> [&str; 3] {
        [&self.session_id, &self.binding_id, &self.thread_id]
    }

    pub fn verify(&self, cwd: &str, thread: Option<&str>) -> Result<(), String> {
        if self.session_id.is_empty()
            || self.binding_id.is_empty()
            || self.turn_key.is_empty()
            || (!self.thread_id.is_empty() && thread != Some(self.thread_id.as_str()))
        {
            return Err("会话或原线程不匹配，已停止派发。".into());
        }
        validate_files(cwd, &self.identity, &self.files)
    }
}

#[derive(JsObject)]
pub struct ProjectInfo {
    path: String,
    identity: String,
}

#[derive(JsObject)]
pub struct Entry {
    name: String,
    directory: bool,
}

#[derive(Default, JsObject)]
pub struct Changes {
    branch: String,
    base: String,
    added: Option<i32>,
    removed: Option<i32>,
    files: Vec<String>,
    originals: Vec<String>,
    work: Vec<String>,
    index: Vec<String>,
    revision: String,
}

fn inspect(path: &str) -> Result<ProjectInfo, String> {
    let root = directory(path)?;
    #[cfg(unix)]
    let identity = {
        use std::os::unix::fs::MetadataExt;
        let m = root.metadata().map_err(|e| e.to_string())?;
        format!("{}:{}", m.dev(), m.ino())
    };
    #[cfg(not(unix))]
    let identity: String = return Err("无法确认项目目录身份".into());
    Ok(ProjectInfo {
        path: root
            .into_os_string()
            .into_string()
            .map_err(|_| "路径编码不受支持")?,
        identity,
    })
}

const SOLO: &str = "solo:";

fn outside_repositories(path: &Path) -> Result<(), String> {
    for ancestor in path.ancestors() {
        match ancestor.join(".git").symlink_metadata() {
            Err(e) if e.kind() == io::ErrorKind::NotFound => {}
            Err(_) => return Err("无法核对独立工作区的上级目录，请检查访问权限。".into()),
            Ok(_) => {
                return Err(
                    "独立工作区位于 Git 仓库内，请改用本地项目或检查 Kavo 数据目录。".into(),
                );
            }
        }
    }
    Ok(())
}

fn standalone(data: &Path) -> Result<ProjectInfo, String> {
    use std::time::{SystemTime, UNIX_EPOCH};
    let fail = |e: io::Error| format!("无法创建独立工作区，请检查目录权限。{e}");
    if !data.symlink_metadata().map_err(fail)?.is_dir() {
        return Err("Kavo 数据目录无效，无法创建独立工作区。".into());
    }
    let parent = data.canonicalize().map_err(fail)?.join("Workspaces");
    let mut builder = fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    if let Err(e) = builder.create(&parent)
        && e.kind() != io::ErrorKind::AlreadyExists
    {
        return Err(fail(e));
    }
    let meta = parent.symlink_metadata().map_err(fail)?;
    if !meta.is_dir() || parent.canonicalize().map_err(fail)? != parent {
        return Err("独立工作区目录无效，不能使用链接。".into());
    }
    outside_repositories(&parent)?;
    let time = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| e.to_string())?;
    let dir = parent.join(format!("{:x}-{:x}", time.as_nanos(), std::process::id()));
    builder.create(&dir).map_err(fail)?;
    let mut project = inspect(dir.to_str().ok_or("无法读取工作区路径")?)?;
    if Path::new(&project.path) != dir || fs::read_dir(&dir).map_err(fail)?.next().is_some() {
        return Err("新工作区已被更改，请重新创建会话。".into());
    }
    project.identity.insert_str(0, SOLO);
    Ok(project)
}

pub fn verify(path: &str, identity: &str) -> Result<PathBuf, String> {
    let project = inspect(path)?;
    let solo = identity.strip_prefix(SOLO);
    if project.path != path || project.identity != solo.unwrap_or(identity) {
        return Err("原项目目录已被替换，请核对路径或重新添加项目。".into());
    }
    if solo.is_some() {
        let parent = Path::new(path).parent().ok_or("无效的独立工作区路径")?;
        outside_repositories(parent)?;
    }
    Ok(project.path.into())
}

fn resolve_in(root: &std::path::Path, name: &str, folder: bool) -> Result<PathBuf, String> {
    use std::path::{Component, Path};
    if name.is_empty() && folder {
        return Ok(root.to_owned());
    }
    if name.is_empty()
        || name.contains(['\n', '\r', '\0'])
        || Path::new(name)
            .components()
            .any(|c| !matches!(c, Component::Normal(_)))
    {
        return Err("请输入项目内的相对路径".into());
    }
    let path = root
        .join(name)
        .canonicalize()
        .map_err(|_| format!("找不到引用：{name}"))?;
    if !path.starts_with(root)
        || !(if folder {
            path.is_dir()
        } else {
            path.is_file()
        })
    {
        return Err(format!("无效或越界的项目引用：{name}"));
    }
    Ok(path)
}

pub fn validate_files(path: &str, identity: &str, files: &[String]) -> Result<(), String> {
    let root = verify(path, identity)?;
    for file in files {
        resolve_in(&root, file, false)?;
    }
    Ok(())
}

pub(crate) async fn background<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    std::thread::Builder::new()
        .name("kavo-project".into())
        .spawn(move || {
            let _ = tx.send(f());
        })
        .map_err(|e| e.to_string())?;
    rx.await.map_err(|_| "项目查询意外中断")?
}

fn entries(path: &str, identity: &str, folder: &str) -> Result<Vec<Entry>, String> {
    let root = verify(path, identity)?;
    let dir = resolve_in(&root, folder, true)?;
    let mut result = Vec::new();
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())?.flatten() {
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        if name == ".git" || name.contains(['\r', '\n']) {
            continue;
        }
        let Ok(p) = entry.path().canonicalize() else {
            continue;
        };
        if p.starts_with(&root) && (p.is_dir() || p.is_file()) {
            result.push(Entry {
                name,
                directory: p.is_dir(),
            });
        }
    }
    result.sort_by_cached_key(|e| (!e.directory, e.name.to_lowercase()));
    Ok(result)
}

fn references(path: &str, identity: &str) -> Result<Vec<String>, String> {
    let root = verify(path, identity)?;
    let mut folders = std::collections::VecDeque::from([String::new()]);
    let mut files = Vec::new();
    let mut remaining = 8192;
    let mut directories = 512;
    while let Some(folder) = folders.pop_front() {
        if remaining == 0 {
            break;
        }
        let Ok(dir) = resolve_in(&root, &folder, true) else {
            continue;
        };
        let Ok(list) = fs::read_dir(dir) else {
            continue;
        };
        for item in list.take(remaining) {
            remaining -= 1;
            let Ok(entry) = item else { continue };
            let (Ok(name), Ok(kind)) = (entry.file_name().into_string(), entry.file_type()) else {
                continue;
            };
            if name.starts_with('.') || name.contains(['\r', '\n']) {
                continue;
            }
            let relative = if folder.is_empty() {
                name.clone()
            } else {
                format!("{folder}/{name}")
            };
            if kind.is_file() && !folder.is_empty() {
                files.push(relative);
            } else if kind.is_dir()
                && directories > 0
                && !matches!(
                    name.as_str(),
                    "node_modules" | "target" | "vendor" | "dist" | "build"
                )
            {
                directories -= 1;
                folders.push_back(relative);
            }
        }
    }
    verify(path, identity)?;
    files.sort_unstable();
    Ok(files)
}

mod commit;
mod diff;
pub(crate) mod edits;
mod prompts;
mod review;
mod workspace;
mod worktrees;
use commit::{CommitPreview, CommitResult};
pub(crate) use diff::git;
use prompts::Prompt;
pub(crate) use prompts::{SkillRef, append_skills};
use workspace::Workspace;
pub(crate) use worktrees::verify_checkout;
use worktrees::{WorktreeIssue, Worktrees};

pub(crate) fn parallel_read<T: Send, U>(
    first: impl Fn() -> T + Sync,
    second: impl FnOnce() -> U,
) -> (T, U) {
    std::thread::scope(|scope| {
        let Ok(worker) = std::thread::Builder::new().spawn_scoped(scope, &first) else {
            return (first(), second());
        };
        let other = second();
        let result = worker
            .join()
            .unwrap_or_else(|error| std::panic::resume_unwind(error));
        (result, other)
    })
}

#[module]
pub struct Projects;

#[module]
impl Projects {
    pub async fn standalone() -> Result<ProjectInfo, String> {
        background(|| standalone(&crate::store::data_directory()?)).await
    }

    pub async fn inspect(path: String) -> Result<ProjectInfo, String> {
        background(move || inspect(&path)).await
    }

    pub async fn entries(
        path: String,
        identity: String,
        dir: String,
    ) -> Result<Vec<Entry>, String> {
        background(move || entries(&path, &identity, &dir)).await
    }

    pub async fn references(path: String, identity: String) -> Result<Vec<String>, String> {
        background(move || references(&path, &identity)).await
    }

    pub async fn validate(
        path: String,
        identity: String,
        files: Vec<String>,
    ) -> Result<(), String> {
        background(move || validate_files(&path, &identity, &files)).await
    }

    pub async fn read(path: String, identity: String, file: String) -> Result<String, String> {
        background(move || {
            use std::io::Read;
            let path = resolve_in(&verify(&path, &identity)?, &file, false)?;
            let mut text = String::new();
            fs::File::open(path)
                .map_err(|e| e.to_string())?
                .take(131073)
                .read_to_string(&mut text)
                .map_err(|_| "仅可预览 UTF-8 文本")?;
            if text.len() > 131072 {
                return Err("文件超过 128 KiB，请在编辑器中打开".into());
            }
            Ok(text)
        })
        .await
    }

    pub async fn changes(path: String, identity: String) -> Result<Changes, String> {
        background(move || review::overview(&path, &identity)).await
    }

    pub async fn preview_commit(
        path: String,
        identity: String,
        data: String,
        message: String,
    ) -> Result<CommitPreview, String> {
        background(move || commit::preview(&path, &identity, &data, &message)).await
    }

    pub async fn commit_selected(
        path: String,
        identity: String,
        data: String,
        message: String,
        token: String,
    ) -> Result<CommitResult, String> {
        background(move || commit::submit(&path, &identity, &data, &message, &token)).await
    }

    pub async fn review_targets(path: String, identity: String) -> Result<Vec<String>, String> {
        background(move || review::targets(&path, &identity)).await
    }

    pub async fn comparison(
        path: String,
        identity: String,
        target: String,
        file: String,
        original: String,
        full: bool,
    ) -> Result<Changes, String> {
        background(move || review::compare(&path, &identity, &target, &file, &original, full)).await
    }

    pub async fn workspace(path: String, identity: String) -> Result<Workspace, String> {
        background(move || workspace::describe(&path, &identity)).await
    }

    pub async fn worktrees(path: String, identity: String) -> Result<Worktrees, String> {
        background(move || worktrees::list(&path, &identity)).await
    }

    pub async fn create_worktree(
        path: String,
        identity: String,
        target: String,
        branch: String,
        base: String,
        commit: String,
    ) -> Result<ProjectInfo, String> {
        background(move || worktrees::create(&path, &identity, &target, &branch, &base, &commit)).await
    }

    pub async fn remove_worktree(
        path: String,
        identity: String,
        target: String,
        expected: String,
        branch: String,
        commit: String,
    ) -> Result<(), String> {
        background(move || worktrees::remove(&path, &identity, &target, &expected, &branch, &commit)).await
    }

    pub async fn worktree_issues(
        path: String,
        identity: String,
        target: String,
        expected: String,
        branch: String,
        commit: String,
    ) -> Result<Vec<WorktreeIssue>, String> {
        background(move || worktrees::issues(&path, &identity, &target, &expected, &branch, &commit)).await
    }

    pub async fn open_in(path: String, identity: String, editor: String) -> Result<(), String> {
        background(move || workspace::open(&path, &identity, &editor)).await
    }

    pub async fn switch_branch(
        path: String,
        identity: String,
        branch: String,
    ) -> Result<(), String> {
        background(move || workspace::switch(&path, &identity, &branch)).await
    }

    pub async fn prompts(
        path: String,
        identity: String,
        harness: String,
    ) -> Result<Vec<Prompt>, String> {
        background(move || prompts::catalog(&path, &identity, &harness)).await
    }

    pub async fn expand(
        path: String,
        identity: String,
        harness: String,
        key: String,
    ) -> Result<String, String> {
        background(move || prompts::expand(&path, &identity, &harness, &key)).await
    }

    pub async fn patch(
        path: String,
        identity: String,
        file: String,
        staged: bool,
        full: bool,
    ) -> Result<String, String> {
        background(move || diff::patch(&path, &identity, &file, staged, full)).await
    }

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
    fn extra_slashes_after_tilde_stay_in_home() {
        assert_eq!(resolve("~//.").unwrap(), resolve("~").unwrap());
    }

    #[test]
    fn standalone_chats_have_private_roots_and_recheck_identity_and_git_ancestors() {
        use std::os::unix::fs::{PermissionsExt, symlink};
        let data = env::temp_dir().join(format!("kavo-standalone-{}", std::process::id()));
        fs::create_dir(&data).unwrap();
        let a = standalone(&data).unwrap();
        let first = verify(&a.path, &a.identity).unwrap();
        assert!(first.starts_with(data.canonicalize().unwrap().join("Workspaces")));
        assert_eq!(
            first.metadata().unwrap().permissions().mode() & 0o777,
            0o700
        );
        fs::write(first.join("only-a"), "first").unwrap();
        let b = standalone(&data).unwrap();
        assert_ne!(a.path, b.path);
        assert_ne!(a.identity, b.identity);
        assert_eq!(fs::read_dir(&b.path).unwrap().count(), 0);
        assert!(validate_files(&b.path, &b.identity, &["only-a".into()]).is_err());
        assert!(validate_files(&a.path, &a.identity, &["only-a".into()]).is_ok());
        fs::create_dir(first.join(".git")).unwrap();
        assert!(verify(&a.path, &a.identity).is_ok());
        let git = data.join(".git");
        for create in [0, 1, 2] {
            match create {
                0 => fs::create_dir(&git).unwrap(),
                1 => fs::write(&git, "gitdir: elsewhere").unwrap(),
                _ => symlink("missing", &git).unwrap(),
            }
            assert!(standalone(&data).is_err());
            assert!(verify(&a.path, &a.identity).is_err());
            if git.is_dir() {
                fs::remove_dir(&git).unwrap()
            } else {
                fs::remove_file(&git).unwrap()
            }
        }
        fs::rename(&first, data.join("old")).unwrap();
        assert!(verify(&a.path, &a.identity).is_err());
        fs::create_dir(&first).unwrap();
        assert!(verify(&a.path, &a.identity).is_err());
        let workspaces = data.join("Workspaces");
        fs::rename(&workspaces, data.join("moved")).unwrap();
        symlink(data.join("moved"), &workspaces).unwrap();
        assert!(standalone(&data).is_err());
        assert!(verify(&b.path, &b.identity).is_err());
        fs::remove_dir_all(data).unwrap();
    }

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

    #[cfg(unix)]
    #[test]
    fn references_follow_the_original_root_and_revalidate_the_target() {
        use std::os::unix::fs::symlink;
        let base = env::temp_dir().join(format!("kavo-files-{}", std::process::id()));
        let folder = base.join("中文 project");
        fs::create_dir_all(folder.join("docs")).unwrap();
        let info = inspect(folder.to_str().unwrap()).unwrap();
        let file = folder.join("docs/one.md");
        fs::write(&file, "text").unwrap();
        let outside = base.join("outside");
        fs::write(&outside, "unrelated").unwrap();
        symlink(&outside, folder.join("escape")).unwrap();
        symlink(base.as_path(), folder.join("up")).unwrap();
        let names = entries(&info.path, &info.identity, "").unwrap();
        assert_eq!(names.len(), 1);
        assert_eq!(names[0].name, "docs");
        let valid =
            |name: &str| validate_files(&info.path, &info.identity, &[name.to_owned()]).is_ok();
        assert!(valid("docs/one.md"));
        for forbidden in [
            "../outside",
            "up/outside",
            "escape",
            "/etc/passwd",
            "docs",
            "",
        ] {
            assert!(!valid(forbidden));
        }
        fs::remove_file(&file).unwrap();
        assert!(!valid("docs/one.md"));
        symlink(&outside, &file).unwrap();
        assert!(!valid("docs/one.md"));
        fs::rename(&folder, base.join("old")).unwrap();
        fs::create_dir_all(folder.join("docs")).unwrap();
        fs::write(&file, "text").unwrap();
        assert!(!valid("docs/one.md"));
        assert!(entries(&info.path, &info.identity, "").is_err());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn reference_search_distinguishes_names_and_skips_links_and_dependencies() {
        use std::os::unix::fs::symlink;
        let base = env::temp_dir().join(format!("kavo-search-{}", std::process::id()));
        let folder = base.join("project");
        for dir in ["src", "tests", "src/.hidden", "target", "node_modules/lib"] {
            fs::create_dir_all(folder.join(dir)).unwrap();
            fs::write(folder.join(dir).join("Composer.tsx"), "test").unwrap();
        }
        fs::write(folder.join("root.txt"), "root").unwrap();
        symlink(&base, folder.join("src/out")).unwrap();
        symlink(folder.join("tests"), folder.join("alias")).unwrap();
        symlink(folder.join("root.txt"), folder.join("src/link")).unwrap();
        let info = inspect(folder.to_str().unwrap()).unwrap();
        let find = || references(&info.path, &info.identity);
        assert_eq!(find().unwrap(), ["src/Composer.tsx", "tests/Composer.tsx"]);
        fs::rename(&folder, base.join("old")).unwrap();
        fs::create_dir(&folder).unwrap();
        assert!(find().is_err());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn status_is_relative_to_the_selected_subproject_even_for_new_folders() {
        let base = env::temp_dir().join(format!("kavo-changes-{}", std::process::id()));
        let root = base.join("docs");
        fs::create_dir_all(root.join("新目录")).unwrap();
        assert!(
            std::process::Command::new("git")
                .current_dir(&base)
                .args(["init", "-q"])
                .status()
                .unwrap()
                .success()
        );
        fs::write(base.join("elsewhere"), "outside").unwrap();
        fs::write(root.join("新目录/one.md"), "inside").unwrap();
        let delta = diff::changes(&root).unwrap();
        assert_eq!(delta.files, ["?? 新目录/one.md"]);
        fs::remove_dir_all(base).unwrap();
    }
}
