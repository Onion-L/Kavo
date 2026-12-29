use super::{
    diff::{LIMIT, changes, git, git_command, read_patch, relative},
    verify, worktrees,
};
use nsh_core::prelude::*;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeSet,
    fs::{self, File, OpenOptions},
    io::Read,
    os::unix::fs::DirBuilderExt,
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
};

const STALE: &str = "分支、暂存区或所选内容已变化，请刷新并重新核对。";
const UNKNOWN: &str = "无法确认提交结果，请先检查 Git 历史和暂存区，不要重复提交。";

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Pick {
    path: String,
    staged: bool,
    patch: String,
    hunks: Vec<usize>,
}

#[derive(JsObject)]
pub struct CommitPreview {
    repository: String,
    files: Vec<String>,
    branch: String,
    head: String,
    patch: String,
    token: String,
}

#[derive(JsObject)]
pub struct CommitResult {
    commit: String,
    warning: String,
}

struct IndexLock {
    path: PathBuf,
    published: bool,
}

impl Drop for IndexLock {
    fn drop(&mut self) {
        if !self.published {
            let _ = fs::remove_file(&self.path);
        }
    }
}

fn io_error(e: std::io::Error) -> String {
    format!("无法准备提交文件。{e}")
}

fn head(root: &Path) -> Result<String, String> {
    let out = git_command(root)
        .args(["rev-parse", "--verify", "--quiet", "HEAD"])
        .output()
        .map_err(io_error)?;
    match out.status.code() {
        Some(0) => Ok(String::from_utf8_lossy(&out.stdout).trim().to_owned()),
        Some(1) => Ok(String::new()),
        _ => Err("无法确认当前提交。".into()),
    }
}

fn branch(root: &Path) -> Result<String, String> {
    let name = git(root, &["symbolic-ref", "--quiet", "HEAD"])
        .map_err(|_| "请先切换到本地分支，再选择提交内容。")?;
    Ok(name
        .trim()
        .strip_prefix("refs/heads/")
        .ok_or("请选择本地分支。")?
        .into())
}

struct Plan {
    root: PathBuf,
    dir: PathBuf,
    temp: PathBuf,
    selected: PathBuf,
    pending: PathBuf,
    prefix: String,
}

impl Drop for Plan {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.temp);
    }
}

impl Plan {
    fn new(path: &str, identity: &str) -> Result<Self, String> {
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let root = verify(path, identity)?;
        let dir =
            PathBuf::from(git(&root, &["rev-parse", "--absolute-git-dir"])?.trim_end_matches('\n'));
        let prefix = git(&root, &["rev-parse", "--show-prefix"])?
            .trim_end_matches('\n')
            .to_owned();
        let temp = dir.join(format!(
            "kavo-commit-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        fs::DirBuilder::new()
            .mode(0o700)
            .create(&temp)
            .map_err(io_error)?;
        Ok(Self {
            root,
            dir,
            selected: temp.join("selected"),
            pending: temp.join("pending"),
            temp,
            prefix,
        })
    }

    fn run(&self, index: &Path, args: &[&str], input: Option<&str>) -> Result<String, String> {
        let mut cmd = git_command(&self.root);
        cmd.env("GIT_INDEX_FILE", index).args(args);
        if crate::isolation::active() {
            cmd.env("GIT_CONFIG_GLOBAL", "/dev/null")
                .env("GIT_CONFIG_NOSYSTEM", "1");
        }
        if let Some(data) = input {
            let file = self.temp.join("input");
            fs::write(&file, data).map_err(io_error)?;
            cmd.stdin(File::open(file).map_err(io_error)?);
        }
        let output = self.temp.join("output");
        let errors = self.temp.join("errors");
        let status = cmd
            .stdout(File::create(&output).map_err(io_error)?)
            .stderr(File::create(&errors).map_err(io_error)?)
            .status()
            .map_err(io_error)?;
        if !status.success() {
            let mut error = Vec::new();
            File::open(&errors)
                .map_err(io_error)?
                .take(2048)
                .read_to_end(&mut error)
                .map_err(io_error)?;
            return Err(format!(
                "Git 执行失败。{}",
                String::from_utf8_lossy(&error).trim()
            ));
        }
        if args[0] == "commit" {
            return Ok(String::new());
        }
        if fs::metadata(&output).map_err(io_error)?.len() > LIMIT {
            return Err("补丁超过 4 MiB，请减少本次选择。".into());
        }
        fs::read_to_string(output).map_err(io_error)
    }

    fn tree(&self, index: &Path) -> Result<String, String> {
        Ok(self.run(index, &["write-tree"], None)?.trim().into())
    }

    fn apply(&self, index: &Path, patch: &str) -> Result<(), String> {
        if patch.is_empty() {
            return Ok(());
        }
        let directory = format!("--directory={}", self.prefix);
        let mut args = vec!["apply", "--cached", "--whitespace=nowarn"];
        if !self.prefix.is_empty() {
            args.push(&directory);
        }
        args.push("-");
        self.run(index, &args, Some(patch))
            .map_err(|_| "所选差异块无法独立应用，请同时选择依赖的暂存内容，或刷新后重选。")?;
        Ok(())
    }

    fn prepare(&self, data: &str, message: &str) -> Result<CommitPreview, String> {
        if message.trim().is_empty() || message.len() > 16384 || message.contains('\0') {
            return Err("请输入有效的提交说明，最多 16 KiB。".into());
        }
        if data.len() > 2 * LIMIT as usize {
            return Err("提交内容过大，请减少本次选择。".into());
        }
        let picks: Vec<Pick> = serde_json::from_str(data).map_err(|_| "无法识别提交选择。")?;
        if picks.is_empty() {
            return Err("请先选择要提交的变更。".into());
        }
        let root = &self.root;
        let branch = branch(root)?;
        let head = head(root)?;
        for name in worktrees::OPERATIONS {
            if self.dir.join(name).try_exists().map_err(io_error)? {
                return Err(format!("Git 操作尚未结束，请先处理 {name}。"));
            }
        }
        if !git(root, &["ls-files", "--unmerged", "-z"])?.is_empty() {
            return Err("请先解决 Git 冲突。".into());
        }
        let index = self.dir.join("index");
        if index.try_exists().map_err(io_error)? {
            if !index.symlink_metadata().map_err(io_error)?.is_file() {
                return Err("无法安全读取 Git 暂存区。".into());
            }
            fs::copy(index, &self.pending).map_err(io_error)?;
        } else {
            self.run(&self.pending, &["read-tree", "--empty"], None)?;
        }
        let original = self.tree(&self.pending)?;
        let base = if head.is_empty() { "--empty" } else { &head };
        self.run(&self.selected, &["read-tree", base], None)?;
        let list = changes(root)?;
        let mut included = BTreeSet::new();
        let mut paths = BTreeSet::new();
        let mut staged = Vec::new();
        let mut work = Vec::new();
        let mut partial = [String::new(), String::new()];
        for pick in &picks {
            let file = pick.path.as_str();
            if !relative(file) || !included.insert((pick.staged, file)) {
                return Err("提交选择中有无效或重复的文件。".into());
            }
            let i = list
                .files
                .iter()
                .position(|s| &s[3..] == file)
                .ok_or(STALE)?;
            let code = list.files[i].as_bytes()[usize::from(!pick.staged)];
            if code == b' '
                || code == b'U'
                || pick.patch.is_empty()
                || read_patch(root, &list, i, pick.staged, false)? != pick.patch
            {
                return Err(STALE.into());
            }
            paths.insert(file);
            if !pick.hunks.is_empty() {
                partial[usize::from(!pick.staged)].push_str(&selected_hunks(pick, code)?);
            } else if pick.staged {
                staged.push(file);
                if code == b'R' {
                    let old = list.originals[i].as_str();
                    if !relative(old) {
                        return Err("无法在项目范围外提交重命名。".into());
                    }
                    staged.push(old);
                    paths.insert(old);
                }
            } else {
                work.push(file);
            }
        }
        if !staged.is_empty() {
            let mut args = vec!["reset", "-q", &original, "--"];
            args.extend(staged);
            self.run(&self.selected, &args, None)?;
        }
        if !work.is_empty() {
            let mut args = vec!["add", "--all", "--"];
            args.extend(work);
            self.run(&self.pending, &args, None)?;
        }
        self.apply(&self.selected, &partial[0])?;
        self.apply(&self.pending, &partial[1])?;
        let pending = self.tree(&self.pending)?;
        if original != pending {
            let patch = self.run(
                &self.pending,
                &[
                    "diff",
                    "--cached",
                    "--binary",
                    "--no-renames",
                    "--no-color",
                    "--no-textconv",
                    "--no-ext-diff",
                    "--relative",
                    "--src-prefix=a/",
                    "--dst-prefix=b/",
                    &original,
                    "--",
                    ".",
                ],
                None,
            )?;
            self.apply(&self.selected, &patch)?;
        }
        let tree = self.tree(&self.selected)?;
        let names = self.run(
            &self.selected,
            &[
                "diff",
                "--cached",
                "--name-only",
                "--no-relative",
                "--no-renames",
                "--ignore-submodules=none",
                "-z",
            ],
            None,
        )?;
        if names.is_empty() {
            return Err("所选内容没有可提交的净变更。".into());
        }
        let files = names
            .split_terminator('\0')
            .map(|name| {
                let path = name
                    .strip_prefix(&self.prefix)
                    .filter(|p| paths.contains(p))
                    .ok_or(STALE)?;
                Ok::<_, String>(path.to_owned())
            })
            .collect::<Result<Vec<_>, _>>()?;
        let patch = self.run(
            &self.selected,
            &[
                "diff",
                "--cached",
                "--full-index",
                "--no-renames",
                "--ignore-submodules=none",
                "--relative",
                "--no-color",
                "--no-ext-diff",
                "--no-textconv",
                "--src-prefix=a/",
                "--dst-prefix=b/",
            ],
            None,
        )?;
        let mut hash = Sha256::new();
        hash.update(root.as_os_str().as_encoded_bytes());
        hash.update([0]);
        hash.update(self.dir.as_os_str().as_encoded_bytes());
        hash.update([0]);
        for value in [
            &branch, &head, &original, &pending, &tree, &patch, message, data,
        ] {
            hash.update(value.as_bytes());
            hash.update([0]);
        }
        Ok(CommitPreview {
            files,
            repository: git(root, &["rev-parse", "--show-toplevel"])?
                .trim_end_matches('\n')
                .to_owned(),
            branch,
            head,
            patch,
            token: base64::Engine::encode(
                &base64::prelude::BASE64_URL_SAFE_NO_PAD,
                hash.finalize(),
            ),
        })
    }
}

fn selected_hunks(pick: &Pick, code: u8) -> Result<String, String> {
    let invalid = "此文件需要整份提交，或差异块已变化。";
    let mut parts = pick.patch.split("\n@@ ");
    let header = parts.next().ok_or(invalid)?;
    if code != b'M' || header.contains("\nold mode ") || pick.patch.contains("\ndiff --git ") {
        return Err(invalid.into());
    }
    let mut patch = header.to_owned();
    let mut indices = pick.hunks.iter().peekable();
    for (i, hunk) in parts.enumerate() {
        if indices.next_if_eq(&&i).is_some() {
            patch.push_str("\n@@ ");
            patch.push_str(hunk.trim_end_matches('\n'));
        }
    }
    if indices.next().is_some() {
        return Err(invalid.into());
    }
    patch.push('\n');
    Ok(patch)
}

pub(super) fn preview(
    path: &str,
    identity: &str,
    data: &str,
    message: &str,
) -> Result<CommitPreview, String> {
    let plan = Plan::new(path, identity)?;
    let preview = plan.prepare(data, message)?;
    verify(path, identity)?;
    Ok(preview)
}

pub(super) fn submit(
    path: &str,
    identity: &str,
    data: &str,
    message: &str,
    token: &str,
) -> Result<CommitResult, String> {
    let plan = Plan::new(path, identity)?;
    let lock_path = plan.dir.join("index.lock");
    OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&lock_path)
        .map_err(|_| "暂存区正被占用或不可写，请稍后重新核对。")?;
    let mut lock = IndexLock {
        path: lock_path,
        published: false,
    };
    let preview = plan.prepare(data, message)?;
    if token != preview.token {
        return Err(STALE.into());
    }
    let expected = plan.tree(&plan.selected)?;
    fs::copy(&plan.pending, &lock.path).map_err(io_error)?;
    let root = verify(path, identity)?;
    if branch(&root)? != preview.branch || head(&root)? != preview.head {
        return Err(STALE.into());
    }
    let result = plan.run(
        &plan.selected,
        &["commit", "--cleanup=verbatim", "-F", "-"],
        Some(message),
    );
    let Ok(commit) = head(&root) else {
        return Ok(CommitResult {
            commit: String::new(),
            warning: UNKNOWN.into(),
        });
    };
    if commit == preview.head {
        result?;
        return Ok(CommitResult {
            commit: String::new(),
            warning: UNKNOWN.into(),
        });
    }
    let verified = branch(&root).as_ref() == Ok(&preview.branch)
        && git(&root, &["show", "-s", "--format=%P%n%T", &commit])
            .is_ok_and(|s| s == format!("{}\n{expected}\n", preview.head));
    let warning = if !verified || result.is_err() {
        "HEAD 已改变，实际结果与预览可能不同。已保留原暂存区，请核对提交和暂存内容，不要重复提交。"
    } else if fs::rename(&lock.path, plan.dir.join("index")).is_err() {
        "提交已创建，但未能更新暂存区。请检查 Git 状态，不要重复提交。"
    } else {
        lock.published = true;
        ""
    };
    Ok(CommitResult {
        commit,
        warning: warning.into(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::projects::{diff::tests::Repo, inspect, review};
    use serde_json::json;

    fn repo(name: &str) -> Repo {
        let repo = Repo::new(name);
        repo.cmd(&["config", "user.name", "Review"]);
        repo.cmd(&["config", "user.email", "review@example.invalid"]);
        repo.cmd(&["config", "commit.gpgSign", "false"]);
        repo
    }

    fn pick(root: &Path, path: &str, staged: bool, hunks: &[usize]) -> serde_json::Value {
        let info = inspect(root.to_str().unwrap()).unwrap();
        let list = review::overview(&info.path, &info.identity).unwrap();
        let i = list.files.iter().position(|s| &s[3..] == path).unwrap();
        let patch = if staged {
            &list.index[i]
        } else {
            &list.work[i]
        };
        json!({"path":path, "staged":staged,"hunks":hunks, "patch":patch})
    }

    fn commit(root: &Path, picks: serde_json::Value) -> CommitResult {
        let info = inspect(root.to_str().unwrap()).unwrap();
        let data = picks.to_string();
        let before = git(root, &["status", "--porcelain=v1", "-z"]).unwrap();
        let next = preview(&info.path, &info.identity, &data, "fix: selected changes").unwrap();
        assert_eq!(
            git(root, &["status", "--porcelain=v1", "-z"]).unwrap(),
            before
        );
        assert_eq!(next.branch, "main");
        let result = submit(
            &info.path,
            &info.identity,
            &data,
            "fix: selected changes",
            &next.token,
        )
        .unwrap();
        assert_eq!(result.commit, head(root).unwrap());
        assert!(!result.commit.is_empty());
        assert!(!root.join(".git/index.lock").exists());
        result
    }

    #[test]
    fn commits_separate_staged_and_working_hunks_without_touching_exclusions() {
        let repo = repo("commit-parts");
        let root = &repo.0;
        let file = root.join("both");
        let base = (0..65).map(|n| format!("line {n}\n")).collect::<String>();
        fs::write(&file, &base).unwrap();
        repo.cmd(&["add", "both"]);
        repo.cmd(&["commit", "-qm", "base"]);
        let staged = base
            .replace("line 2\n", "staged early\n")
            .replace("line 20\n", "staged late\n");
        fs::write(&file, &staged).unwrap();
        fs::write(root.join("excluded"), "index\n").unwrap();
        repo.cmd(&["add", "."]);
        fs::write(root.join("excluded"), "uncommitted\n").unwrap();
        let working = staged
            .replace("line 35\n", "work early\n")
            .replace("line 60\n", "work late\n");
        fs::write(&file, &working).unwrap();
        let result = commit(
            root,
            json!([
                pick(root, "both", true, &[1]),
                pick(root, "both", false, &[0])
            ]),
        );
        assert_eq!(result.warning, "");
        assert_eq!(
            git(root, &["show", "HEAD:both"]).unwrap(),
            base.replace("line 20\n", "staged late\n")
                .replace("line 35\n", "work early\n")
        );
        assert_eq!(
            git(root, &["show", ":both"]).unwrap(),
            staged.replace("line 35\n", "work early\n")
        );
        assert_eq!(fs::read_to_string(&file).unwrap(), working);
        assert_eq!(git(root, &["show", ":excluded"]).unwrap(), "index\n");
        assert_eq!(
            fs::read_to_string(root.join("excluded")).unwrap(),
            "uncommitted\n"
        );
        assert!(git(root, &["show", "HEAD:excluded"]).is_err());
    }

    #[test]
    fn nested_project_commits_only_the_selected_paths_with_literal_names() {
        let repo = repo("commit-nested");
        let root = repo.0.join("nested");
        fs::create_dir(&root).unwrap();
        let name = "[first].txt";
        let text = (0..30).map(|n| format!("line {n}\n")).collect::<String>();
        fs::write(root.join(name), &text).unwrap();
        repo.cmd(&["add", "."]);
        repo.cmd(&["commit", "-qm", "base"]);
        fs::write(repo.0.join("other"), "outside").unwrap();
        repo.cmd(&["add", "other"]);
        fs::write(
            root.join(name),
            text.replace("line 1\n", "early\n")
                .replace("line 25\n", "late\n"),
        )
        .unwrap();
        let result = commit(&root, json!([pick(&root, name, false, &[1])]));
        assert_eq!(result.warning, "");
        assert_eq!(
            git(&root, &["show", "HEAD:nested/[first].txt"]).unwrap(),
            text.replace("line 25\n", "late\n")
        );
        assert_eq!(
            git(&repo.0, &["diff", "--cached", "--name-only"]).unwrap(),
            "other\n"
        );
    }

    #[test]
    fn hooks_can_reject_a_commit_and_failed_index_publication_retains_the_receipt() {
        use std::os::unix::fs::PermissionsExt;
        let repo = repo("commit-hooks");
        let root = &repo.0;
        let hooks = root.join(".git/hooks");
        fs::create_dir_all(&hooks).unwrap();
        repo.cmd(&["config", "core.hooksPath", hooks.to_str().unwrap()]);
        let hook = |name: &str, script: &str| {
            fs::write(hooks.join(name), format!("#!/bin/sh\n{script}\n")).unwrap();
            fs::set_permissions(hooks.join(name), fs::Permissions::from_mode(0o700)).unwrap();
        };
        repo.cmd(&["commit", "--allow-empty", "-qm", "base"]);
        fs::write(root.join("new"), "contents\n").unwrap();
        let info = inspect(root.to_str().unwrap()).unwrap();
        let data = json!([pick(root, "new", false, &[])]).to_string();
        let next = preview(&info.path, &info.identity, &data, "requested").unwrap();
        let attempt = || submit(&info.path, &info.identity, &data, "requested", &next.token);
        hook("pre-commit", "echo rejected >&2\nexit 1");
        assert!(attempt().err().unwrap().contains("rejected"));
        assert_eq!(head(root).unwrap(), next.head);
        assert!(!root.join(".git/index.lock").exists());
        fs::remove_file(hooks.join("pre-commit")).unwrap();
        hook("post-commit", "mv .git/index.lock .git/unpublished");
        let result = attempt().unwrap();
        assert_eq!(result.commit, head(root).unwrap());
        assert!(result.warning.contains("提交已创建"));
        assert!(attempt().is_err());
        assert_eq!(git(root, &["rev-list", "--count", "HEAD"]).unwrap(), "2\n");
    }

    #[test]
    fn handles_unborn_branch_renames_binary_deletion_and_new_files() {
        let repo = repo("commit-files");
        let root = &repo.0;
        fs::write(root.join("original"), "one\n").unwrap();
        fs::write(root.join("deleted"), "two\n").unwrap();
        assert!(
            commit(
                root,
                json!([
                    pick(root, "original", false, &[]),
                    pick(root, "deleted", false, &[])
                ])
            )
            .warning
            .is_empty()
        );
        repo.cmd(&["mv", "original", "new name"]);
        fs::remove_file(root.join("deleted")).unwrap();
        fs::write(root.join("logo"), b"\0png").unwrap();
        let result = commit(
            root,
            json!([
                pick(root, "new name", true, &[]),
                pick(root, "deleted", false, &[]),
                pick(root, "logo", false, &[])
            ]),
        );
        assert_eq!(result.warning, "");
        assert_eq!(git(root, &["status", "--porcelain"]).unwrap(), "");
        assert_eq!(git(root, &["show", "HEAD:new name"]).unwrap(), "one\n");
    }

    #[test]
    fn validates_the_message_head_index_and_work_again_before_committing() {
        let repo = repo("commit-stale");
        let root = &repo.0;
        repo.cmd(&["commit", "--allow-empty", "-qm", "base"]);
        fs::write(root.join("change"), "first\n").unwrap();
        let info = inspect(root.to_str().unwrap()).unwrap();
        let data = json!([pick(root, "change", false, &[])]).to_string();
        let next = preview(&info.path, &info.identity, &data, "requested").unwrap();
        let attempt = |msg| submit(&info.path, &info.identity, &data, msg, &next.token);
        assert!(attempt("other").is_err());
        fs::write(root.join("change"), "other\n").unwrap();
        assert!(attempt("requested").is_err());
        fs::write(root.join("change"), "first\n").unwrap();
        fs::write(root.join("excluded"), "another\n").unwrap();
        repo.cmd(&["add", "excluded"]);
        assert!(attempt("requested").is_err());
        repo.cmd(&["reset", "-q", "--", "excluded"]);
        repo.cmd(&["checkout", "-qb", "different"]);
        assert!(attempt("requested").is_err());
        repo.cmd(&["checkout", "-q", "main"]);
        repo.cmd(&["commit", "--allow-empty", "-qm", "advanced"]);
        assert!(attempt("requested").is_err());
        assert_eq!(git(root, &["rev-list", "--count", "HEAD"]).unwrap(), "2\n");
        assert!(!root.join(".git/index.lock").exists());
    }
}
