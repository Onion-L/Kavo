use super::{
    diff::{git, relative},
    parallel_read, verify,
};
use crate::isolation;
use nsh_core::prelude::*;
use std::{
    env,
    fs::File,
    io::Read,
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

#[derive(JsObject)]
pub struct Workspace {
    editors: Vec<String>,
    repository: Option<String>,
    linked: bool,
    branch: String,
    branches: Vec<String>,
    base: String,
    added: Option<i32>,
    removed: Option<i32>,
}

const EDITORS: [(&str, &str); 5] = [
    ("cursor", "Cursor.app"),
    ("vscode", "Visual Studio Code.app"),
    ("zed", "Zed.app"),
    ("antigravity", "Antigravity.app"),
    ("finder", "Finder.app"),
];

fn bundle(name: &str) -> Option<PathBuf> {
    if !cfg!(target_os = "macos") {
        return None;
    }
    let mut folders = vec![
        PathBuf::from("/Applications"),
        PathBuf::from("/System/Library/CoreServices"),
    ];
    folders.extend(env::home_dir().map(|home| home.join("Applications")));
    folders
        .into_iter()
        .map(|folder| folder.join(name))
        .find(|app| app.is_dir())
}

fn line(root: &Path, args: &[&str]) -> Option<String> {
    let text = git(root, args).ok()?;
    let text = text.trim_end_matches('\n');
    (!text.is_empty()).then(|| text.to_owned())
}

fn repository(root: &Path) -> Option<(String, bool)> {
    let paths = git(
        root,
        &[
            "rev-parse",
            "--show-toplevel",
            "--path-format=absolute",
            "--git-dir",
            "--git-common-dir",
        ],
    )
    .ok()?;
    let mut parts = paths.split_terminator('\n');
    if let (Some(top), Some(dir), Some(common), None) =
        (parts.next(), parts.next(), parts.next(), parts.next())
        && !top.is_empty()
    {
        return Some((top.to_owned(), dir != common));
    }
    let top = line(root, &["rev-parse", "--show-toplevel"])?;
    let dir = |name| line(root, &["rev-parse", "--path-format=absolute", name]);
    Some((top, dir("--git-dir") != dir("--git-common-dir")))
}

fn branches(root: &Path) -> Result<Vec<String>, String> {
    let list = git(
        root,
        &[
            "for-each-ref",
            "--sort=-committerdate",
            "--format=%(refname:lstrip=2)",
            "refs/heads",
        ],
    )?;
    Ok(list.lines().map(str::to_owned).collect())
}

fn base(root: &Path) -> Option<String> {
    let default = line(
        root,
        &["symbolic-ref", "--quiet", "refs/remotes/origin/HEAD"],
    );
    let exists = |name: &str| {
        name.starts_with("refs/remotes/")
            && git(root, &["show-ref", "--verify", "--quiet", name]).is_ok()
    };
    for name in default
        .as_deref()
        .into_iter()
        .chain(["refs/remotes/origin/main", "refs/remotes/origin/master"])
    {
        if exists(name) {
            return Some(name.to_owned());
        }
    }
    line(root, &["rev-parse", "--symbolic-full-name", "@{upstream}"]).filter(|name| exists(name))
}

pub(super) fn baseline(root: &Path) -> Result<(String, String), String> {
    let Some(head) = line(root, &["rev-parse", "--verify", "--quiet", "HEAD"]) else {
        let empty = git(root, &["hash-object", "-t", "tree", "--stdin"])?;
        return Ok((String::new(), empty.trim().into()));
    };
    if let Some(name) = base(root)
        && let Some(commit) = line(root, &["merge-base", &head, &name])
    {
        return Ok((name.trim_start_matches("refs/remotes/").into(), commit));
    }
    Ok((String::new(), head))
}

fn count(stat: &str, unit: &str) -> usize {
    stat.split(", ")
        .find(|part| part.contains(unit))
        .and_then(|part| part.trim().split(' ').next())
        .and_then(|n| n.parse().ok())
        .unwrap_or(0)
}

pub(super) fn untracked(root: &Path, path: &str) -> Result<Vec<String>, String> {
    let names = git(
        root,
        &[
            "ls-files",
            "--others",
            "--exclude-standard",
            "-z",
            "--",
            path,
        ],
    )?;
    Ok(names
        .split_terminator('\0')
        .filter(|name| relative(name) && !name.ends_with('/'))
        .map(str::to_owned)
        .collect())
}

fn new_lines(root: &Path, files: &[String]) -> usize {
    const LIMIT: u64 = 1024 * 1024;
    let mut total = 0;
    for name in files {
        let path = root.join(name);
        if !path
            .symlink_metadata()
            .is_ok_and(|m| m.is_file() && m.len() <= LIMIT)
            || !path
                .parent()
                .and_then(|p| p.canonicalize().ok())
                .is_some_and(|p| p.starts_with(root))
        {
            continue;
        }
        let mut bytes = Vec::new();
        if File::open(path)
            .and_then(|f| f.take(LIMIT).read_to_end(&mut bytes))
            .is_err()
            || bytes.contains(&0)
        {
            continue;
        }
        total += bytes.iter().filter(|b| **b == b'\n').count();
        total += usize::from(bytes.last().is_some_and(|b| *b != b'\n'));
    }
    total
}

pub(super) fn totals(root: &Path, from: &str, files: &[String]) -> Result<(i32, i32), String> {
    let args = [
        "diff",
        "--shortstat",
        "--no-ext-diff",
        "--no-textconv",
        "--ignore-submodules=all",
        "--find-renames",
        "--relative",
        from,
        "--",
        ".",
    ];
    let stat = git(root, &args)?;
    let added = count(&stat, "insertion") + new_lines(root, files);
    let fit = |n: usize| i32::try_from(n).unwrap_or(i32::MAX);
    Ok((fit(added), fit(count(&stat, "deletion"))))
}

pub(super) fn describe(path: &str, identity: &str) -> Result<Workspace, String> {
    let root = verify(path, identity)?;
    let mut result = Workspace {
        editors: EDITORS
            .iter()
            .filter(|(_, app)| bundle(app).is_some())
            .map(|(id, _)| (*id).to_owned())
            .collect(),
        repository: None,
        linked: false,
        branch: String::new(),
        branches: Vec::new(),
        base: String::new(),
        added: None,
        removed: None,
    };
    if identity.starts_with(super::SOLO) {
        return Ok(result);
    }
    let Some((top, linked)) = repository(&root) else {
        return Ok(result);
    };
    result.repository = Some(top);
    result.linked = linked;
    let ((branch, local), range) = parallel_read(
        || {
            (
                line(&root, &["symbolic-ref", "--quiet", "--short", "HEAD"]),
                branches(&root),
            )
        },
        || baseline(&root),
    );
    result.branch = branch.unwrap_or_default();
    result.branches = local?;
    let (name, from) = range?;
    result.base = name;
    if let Ok(files) = untracked(&root, ".")
        && let Ok((added, removed)) = totals(&root, &from, &files)
    {
        result.added = Some(added);
        result.removed = Some(removed);
    }
    Ok(result)
}

pub(super) fn open(path: &str, identity: &str, editor: &str) -> Result<(), String> {
    let root = verify(path, identity)?;
    let app = EDITORS
        .iter()
        .find(|(id, _)| *id == editor)
        .and_then(|(_, name)| bundle(name))
        .ok_or("找不到该应用，请刷新后重新选择。")?;
    if isolation::active() {
        return Err("测试中不会打开外部应用。".into());
    }
    let status = Command::new("/usr/bin/open")
        .arg("-a")
        .args([app, root])
        .status()
        .map_err(|e| format!("无法打开应用：{e}"))?;
    if status.success() {
        Ok(())
    } else {
        Err("应用未能打开此目录。".into())
    }
}

pub(super) fn switch(path: &str, identity: &str, branch: &str) -> Result<(), String> {
    let root = verify(path, identity)?;
    if branch.starts_with('-') || !branches(&root)?.iter().any(|name| name == branch) {
        return Err("分支已不存在，请重新打开卡片。".into());
    }
    let out = Command::new("git")
        .current_dir(&root)
        .env_remove("GIT_DIR")
        .env_remove("GIT_WORK_TREE")
        .env_remove("GIT_INDEX_FILE")
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("LC_ALL", "C")
        .args(["switch", "--no-guess", branch])
        .stdin(Stdio::null())
        .output()
        .map_err(|_| "未找到 Git")?;
    if out.status.success() {
        return Ok(());
    }
    let reason: String = String::from_utf8_lossy(&out.stderr)
        .trim()
        .chars()
        .take(400)
        .collect();
    match line(&root, &["symbolic-ref", "--quiet", "--short", "HEAD"]) {
        Some(current) if current == branch => Err(format!(
            "当前已在 {current} 分支，但 Git 返回错误。{reason}"
        )),
        Some(current) => Err(format!("切换分支出错，当前分支为 {current}。{reason}")),
        None => Err(format!("切换分支出错，请核对当前 HEAD。{reason}")),
    }
}

#[cfg(test)]
mod tests {
    use super::super::{
        diff::tests::Repo,
        inspect,
        review::{compare, overview},
    };
    use super::*;
    use std::fs;

    fn read(repo: &Repo) -> Workspace {
        let info = inspect(repo.0.to_str().unwrap()).unwrap();
        describe(&info.path, &info.identity).unwrap()
    }

    #[test]
    #[ignore = "measure workspace card refresh with a fixed local repository"]
    fn workspace_card_refresh() {
        let repo = Repo::new("workspace-refresh");
        let info = inspect(repo.0.to_str().unwrap()).unwrap();
        fs::write(repo.0.join("tracked"), "before\n").unwrap();
        repo.cmd(&["add", "."]);
        for (name, base) in [("unborn", ""), ("local", ""), ("remote", "origin/main")] {
            if name == "local" {
                repo.cmd(&["commit", "-qm", "base"]);
            } else if name == "remote" {
                repo.cmd(&["update-ref", "refs/remotes/origin/main", "HEAD"]);
                repo.cmd(&[
                    "symbolic-ref",
                    "refs/remotes/origin/HEAD",
                    "refs/remotes/origin/main",
                ]);
            }
            fs::write(repo.0.join("tracked"), "work\n").unwrap();
            fs::write(repo.0.join("new"), "a\nb").unwrap();
            let index = fs::read(repo.0.join(".git/index")).unwrap();
            for _ in 0..23 {
                let start = std::time::Instant::now();
                let card = describe(&info.path, &info.identity).unwrap();
                let elapsed = start.elapsed();
                assert_eq!(card.repository.as_deref(), repo.0.to_str());
                assert!(!card.linked);
                assert_eq!(card.branch, "main");
                assert_eq!(card.branches.len(), usize::from(name != "unborn"));
                assert_eq!(card.base, base);
                assert_eq!(card.added, Some(3));
                assert_eq!(card.removed, Some(i32::from(name != "unborn")));
                println!("KAVO_PERF {name} {}", elapsed.as_secs_f64() * 1000.);
            }
            assert_eq!(fs::read(repo.0.join(".git/index")).unwrap(), index);
        }
    }

    #[test]
    fn remote_priority_keeps_the_default_branch_then_main_then_upstream() {
        let repo = Repo::new("workspace-priority");
        repo.cmd(&["commit", "--allow-empty", "-qm", "base"]);
        repo.cmd(&["remote", "add", "team", "."]);
        repo.cmd(&["update-ref", "refs/remotes/team/review", "HEAD"]);
        repo.cmd(&["branch", "--set-upstream-to", "team/review", "main"]);
        assert_eq!(read(&repo).base, "team/review");
        repo.cmd(&["update-ref", "refs/remotes/origin/master", "HEAD"]);
        assert_eq!(read(&repo).base, "origin/master");
        repo.cmd(&["update-ref", "refs/remotes/origin/main", "HEAD"]);
        assert_eq!(read(&repo).base, "origin/main");
        repo.cmd(&[
            "symbolic-ref",
            "refs/remotes/origin/HEAD",
            "refs/remotes/origin/master",
        ]);
        assert_eq!(read(&repo).base, "origin/master");
        repo.cmd(&["update-ref", "-d", "refs/remotes/origin/master"]);
        assert_eq!(read(&repo).base, "origin/main");
    }

    #[test]
    fn standalone_card_skips_git_even_if_the_chat_created_a_repository() {
        let repo = Repo::new("solo-card");
        let info = inspect(repo.0.to_str().unwrap()).unwrap();
        let solo = describe(&info.path, &format!("solo:{}", info.identity)).unwrap();
        assert!(solo.repository.is_none());
        assert!(solo.branch.is_empty());
        assert!(solo.added.is_none());
        assert!(read(&repo).repository.is_some());
    }

    #[test]
    fn workspace_totals_open_the_net_diff_from_the_same_merge_base() {
        let repo = Repo::new("workspace-range");
        let root = repo.0.join("sub");
        fs::create_dir(&root).unwrap();
        let write = |name: &str, text: &str| fs::write(root.join(name), text).unwrap();
        let info = inspect(root.to_str().unwrap()).unwrap();
        let read =
            |file: &str| compare(&info.path, &info.identity, "workspace", file, "", false).unwrap();
        write("edited", "base\n");
        repo.cmd(&["add", "."]);
        repo.cmd(&["commit", "-qm", "base"]);
        repo.cmd(&["checkout", "-qb", "upstream"]);
        write("remote", "not on this branch\n");
        repo.cmd(&["add", "."]);
        repo.cmd(&["commit", "-qm", "remote"]);
        repo.cmd(&["update-ref", "refs/remotes/origin/main", "HEAD"]);
        repo.cmd(&["checkout", "-q", "main"]);
        write("committed", "committed\n");
        repo.cmd(&["add", "."]);
        repo.cmd(&["commit", "-qm", "first"]);
        write("edited", "committed\n");
        repo.cmd(&["commit", "-qam", "second"]);
        assert!(
            overview(&info.path, &info.identity)
                .unwrap()
                .files
                .is_empty()
        );
        assert_eq!(read("").files, [" A committed", " M edited"]);

        write("edited", "index\n");
        repo.cmd(&["add", "."]);
        write("edited", "work\n");
        write("new file", "one\ntwo");
        fs::write(repo.0.join("outside"), "not in scope").unwrap();
        let index = fs::read(repo.0.join(".git/index")).unwrap();
        let list = read("");
        let card = describe(&info.path, &info.identity).unwrap();
        assert_eq!(list.base, "origin/main");
        assert_eq!((list.added, list.removed), (Some(4), Some(1)));
        assert_eq!(
            (list.base, list.added, list.removed),
            (card.base, card.added, card.removed)
        );
        assert_eq!(list.files, [" A committed", " M edited", "?? new file"]);
        assert!(list.work[1].contains("-base\n+work"));
        assert_eq!(read("edited").work[0], list.work[1]);
        assert!(read("new file").work[0].contains("+one\n+two"));
        assert!(
            compare(
                &info.path,
                &info.identity,
                "workspace",
                "../outside",
                "",
                false
            )
            .is_err()
        );
        write("edited", "base\n");
        assert_eq!(read("").files, [" A committed", "?? new file"]);
        repo.cmd(&["update-ref", "-d", "refs/remotes/origin/main"]);
        assert!(read("edited").work[0].contains("-committed\n+base"));
        assert_eq!(fs::read(repo.0.join(".git/index")).unwrap(), index);
    }

    #[test]
    fn workspace_before_first_commit_counts_final_content_and_keeps_deferred_files() {
        let repo = Repo::new("workspace-unborn");
        let info = inspect(repo.0.to_str().unwrap()).unwrap();
        let read =
            |file: &str| compare(&info.path, &info.identity, "workspace", file, "", false).unwrap();
        fs::write(repo.0.join("a"), "staged\n").unwrap();
        repo.cmd(&["add", "a"]);
        fs::write(repo.0.join("a"), "one\ntwo\n").unwrap();
        fs::write(repo.0.join("b"), [0, 1]).unwrap();
        for n in 0..34 {
            fs::write(repo.0.join(format!("file-{n:02}")), "new").unwrap();
        }
        let list = read("");
        let card = describe(&info.path, &info.identity).unwrap();
        assert!(list.base.is_empty());
        assert_eq!(list.branch, "main");
        assert_eq!((list.added, list.removed), (Some(36), Some(0)));
        assert_eq!((list.added, list.removed), (card.added, card.removed));
        assert_eq!(list.files.len(), 36);
        assert!(list.work[0].contains("+one\n+two"));
        assert!(list.work[1].contains("Binary files"));
        assert!(list.work.last().unwrap().is_empty());
        assert!(read("file-33").work[0].contains("+new"));
    }

    #[test]
    fn totals_cover_commits_edits_and_new_files_since_the_remote_branch() {
        let repo = Repo::new("totals");
        fs::write(repo.0.join("a"), "1\n2\n").unwrap();
        repo.cmd(&["add", "."]);
        let unborn = read(&repo);
        assert_eq!((unborn.branch.as_str(), unborn.base.as_str()), ("main", ""));
        assert_eq!((unborn.added, unborn.removed), (Some(2), Some(0)));
        repo.cmd(&["commit", "-qm", "base"]);
        repo.cmd(&["update-ref", "refs/remotes/origin/main", "HEAD"]);
        fs::write(repo.0.join("a"), "1\nchanged\n").unwrap();
        repo.cmd(&["commit", "-qam", "local"]);
        fs::write(repo.0.join("a"), "1\nchanged\nmore\n").unwrap();
        fs::write(repo.0.join("new"), "x\ny").unwrap();
        fs::write(repo.0.join("binary"), [0, b'\n']).unwrap();
        let info = read(&repo);
        assert_eq!(info.base, "origin/main");
        assert_eq!((info.added, info.removed), (Some(4), Some(1)));
        assert!(!info.linked);
        assert_eq!(info.repository.as_deref(), repo.0.to_str());
        repo.cmd(&["update-ref", "-d", "refs/remotes/origin/main"]);
        let info = read(&repo);
        assert_eq!(info.base, "");
        assert_eq!((info.added, info.removed), (Some(3), Some(0)));
    }

    #[test]
    fn switching_accepts_only_local_branches_and_keeps_conflicting_edits() {
        let repo = Repo::new("switch");
        fs::write(repo.0.join("a"), "main\n").unwrap();
        repo.cmd(&["add", "."]);
        repo.cmd(&["commit", "-qm", "base"]);
        repo.cmd(&["switch", "-qc", "topic/一"]);
        fs::write(repo.0.join("a"), "topic\n").unwrap();
        repo.cmd(&["commit", "-qam", "topic"]);
        let info = inspect(repo.0.to_str().unwrap()).unwrap();
        let go = |name: &str| switch(&info.path, &info.identity, name);
        for name in ["missing", "-f", "HEAD~1", ""] {
            assert!(go(name).is_err());
        }
        go("main").unwrap();
        let state = read(&repo);
        assert_eq!(state.branch, "main");
        assert!(state.branches.contains(&"topic/一".to_owned()));
        fs::write(repo.0.join("a"), "unsaved\n").unwrap();
        assert!(go("topic/一").unwrap_err().contains("overwritten"));
        assert_eq!(fs::read_to_string(repo.0.join("a")).unwrap(), "unsaved\n");
        assert_eq!(read(&repo).branch, "main");
        repo.cmd(&["checkout", "-q", "--detach"]);
        assert_eq!(read(&repo).branch, "");
        assert!(switch(&info.path, "0:0", "main").is_err());
    }

    #[cfg(unix)]
    #[test]
    fn failing_hook_reports_the_actual_branch_without_retrying() {
        use std::os::unix::fs::PermissionsExt;
        let repo = Repo::new("post-checkout");
        repo.cmd(&["commit", "--allow-empty", "-qm", "base"]);
        repo.cmd(&["branch", "topic"]);
        repo.cmd(&["config", "core.hooksPath", ".git/hooks"]);
        let hook = repo.0.join(".git/hooks/post-checkout");
        fs::create_dir_all(hook.parent().unwrap()).unwrap();
        fs::write(&hook, "#!/bin/sh\necho called >> .git/calls\nexit 1\n").unwrap();
        fs::set_permissions(&hook, fs::Permissions::from_mode(0o755)).unwrap();
        let info = inspect(repo.0.to_str().unwrap()).unwrap();
        let warning = switch(&info.path, &info.identity, "topic").unwrap_err();
        assert!(warning.contains("当前已在 topic 分支"));
        assert_eq!(read(&repo).branch, "topic");
        assert_eq!(
            fs::read_to_string(repo.0.join(".git/calls")).unwrap(),
            "called\n"
        );
    }

    #[test]
    fn repository_paths_preserve_embedded_newlines() {
        let repo = Repo::new("workspace-\npath");
        let info = read(&repo);
        assert_eq!(info.repository.as_deref(), repo.0.to_str());
        assert!(!info.linked);
    }

    #[test]
    fn linked_worktrees_and_plain_folders_are_told_apart() {
        let repo = Repo::new("linked");
        repo.cmd(&["commit", "-q", "--allow-empty", "-m", "base"]);
        let tree = repo.0.join("tree");
        repo.cmd(&["worktree", "add", "-q", "tree", "-b", "other"]);
        let info = inspect(tree.to_str().unwrap()).unwrap();
        let state = describe(&info.path, &info.identity).unwrap();
        assert!(state.linked);
        assert_eq!(state.branch, "other");
        let plain = env::temp_dir().join(format!("kavo-plain-{}", std::process::id()));
        fs::create_dir(&plain).unwrap();
        let info = inspect(plain.to_str().unwrap()).unwrap();
        let state = describe(&info.path, &info.identity).unwrap();
        fs::remove_dir(&plain).unwrap();
        assert!(state.repository.is_none());
        assert_eq!(state.added, None);
    }

    #[test]
    fn external_apps_are_never_opened_from_tests() {
        let dir = env::temp_dir().canonicalize().unwrap();
        let info = inspect(dir.to_str().unwrap()).unwrap();
        assert!(open(&info.path, &info.identity, "finder").is_err());
        assert!(open(&info.path, &info.identity, "antigravity").is_err());
        assert!(open(&info.path, &info.identity, "/bin/sh").is_err());
    }
}
