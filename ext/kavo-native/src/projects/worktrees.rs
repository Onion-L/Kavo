use super::{
    ProjectInfo, SOLO,
    diff::{git, git_command},
    inspect, verify,
};
use nsh_core::prelude::*;
use std::path::{Path, PathBuf};

#[derive(JsObject)]
pub struct Worktree {
    path: String,
    identity: String,
    branch: String,
    commit: String,
    primary: bool,
    locked: bool,
    reason: String,
    missing: bool,
}

#[derive(JsObject)]
pub struct Worktrees {
    items: Vec<Worktree>,
    branches: Vec<String>,
    dirty: bool,
    parent: String,
    name: String,
}

fn repository(path: &str, identity: &str) -> Result<PathBuf, String> {
    if identity.starts_with(SOLO) {
        return Err("独立会话没有 Git 工作树。".into());
    }
    let root = verify(path, identity)?;
    let top =
        git(&root, &["rev-parse", "--show-toplevel"]).map_err(|_| "当前目录不是 Git 工作区。")?;
    if top.strip_suffix('\n') != Some(path) {
        return Err(format!("请先将仓库根目录添加为项目：{}", top.trim_end()));
    }
    Ok(root)
}

fn entries(root: &Path) -> Result<Vec<Worktree>, String> {
    let text = git(root, &["worktree", "list", "--porcelain", "-z"])?;
    let mut items = Vec::new();
    for (index, record) in text.split_terminator("\0\0").enumerate() {
        let fields = || record.split('\0');
        let value = |name: &str| fields().find_map(|s| s.strip_prefix(name)).unwrap_or("");
        let path = value("worktree ");
        if !Path::new(path).is_absolute() {
            return Err("无法解析 Git 工作树目录。".into());
        }
        let info = inspect(path).ok().filter(|info| info.path == path);
        let missing = info.is_none() || fields().any(|s| s.starts_with("prunable") || s == "bare");
        items.push(Worktree {
            path: path.to_owned(),
            identity: info.map(|p| p.identity).unwrap_or_default(),
            branch: value("branch refs/heads/").into(),
            commit: value("HEAD ").into(),
            primary: index == 0,
            locked: fields().any(|s| s == "locked" || s.starts_with("locked ")),
            reason: value("locked ").into(),
            missing,
        });
    }
    if !items
        .iter()
        .any(|t| Path::new(&t.path) == root && !t.missing)
    {
        return Err("此目录不在 Git 工作树列表中，请确认项目路径。".into());
    }
    Ok(items)
}

pub(super) fn list(path: &str, identity: &str) -> Result<Worktrees, String> {
    let root = repository(path, identity)?;
    let items = entries(&root)?;
    let main = Path::new(&items[0].path);
    let parent = main
        .parent()
        .and_then(Path::to_str)
        .ok_or("无法确定工作树的上级目录。")?
        .to_owned();
    let name = main
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or("无法确定仓库名称。")?
        .to_owned();
    let branches = git(
        &root,
        &[
            "for-each-ref",
            "--sort=-committerdate",
            "--format=%(objectname) %(refname:lstrip=2)",
            "refs/heads",
        ],
    )?;
    let dirty = !git(
        &root,
        &[
            "status",
            "--porcelain=v1",
            "-z",
            "--untracked-files=normal",
            "--ignore-submodules=none",
        ],
    )?
    .is_empty();
    verify(path, identity)?;
    Ok(Worktrees {
        items,
        branches: branches.lines().map(str::to_owned).collect(),
        dirty,
        parent,
        name,
    })
}

fn run(root: &Path, args: &[&str]) -> Result<(), String> {
    let result = git_command(root)
        .args([
            "-c",
            "core.hooksPath=/dev/null",
            "-c",
            "submodule.recurse=false",
            "worktree",
        ])
        .args(args)
        .output()
        .map_err(|_| "无法启动 Git。")?;
    if result.status.success() {
        return Ok(());
    }
    let reason: String = String::from_utf8_lossy(&result.stderr)
        .trim()
        .chars()
        .take(500)
        .collect();
    Err(format!("Git 操作未完成，请刷新工作树核对结果。{reason}"))
}

fn valid_branch(root: &Path, branch: &str) -> Result<(), String> {
    if branch.starts_with('-')
        || branch == "HEAD"
        || branch.starts_with("refs/")
        || git(root, &["check-ref-format", &format!("refs/heads/{branch}")]).is_err()
    {
        return Err("分支名无效，请使用类似 feature/login 的名称。".into());
    }
    Ok(())
}

pub(super) fn create(
    path: &str,
    identity: &str,
    target: &str,
    branch: &str,
    base: &str,
    commit: &str,
) -> Result<ProjectInfo, String> {
    let root = repository(path, identity)?;
    let trees = entries(&root)?;
    let folder = target.rsplit('/').next().unwrap_or_default();
    if folder.is_empty()
        || folder.trim() != folder
        || folder.contains(['/', '\\', '\0', '\n', '\r'])
        || matches!(folder, "." | "..")
        || folder.eq_ignore_ascii_case(".git")
    {
        return Err("请输入同级目录名称，不能包含路径分隔符。".into());
    }
    let main = Path::new(&trees[0].path);
    let parent = main.parent().ok_or("无法确定工作树的上级目录。")?;
    let destination = parent.join(folder);
    if destination.to_str() != Some(target)
        || parent.canonicalize().ok().as_deref() != Some(parent)
        || destination.symlink_metadata().is_ok()
        || trees.iter().any(|t| destination == Path::new(&t.path))
    {
        return Err("目标目录已存在或上级路径已变化，请换一个目录名。".into());
    }
    valid_branch(&root, branch)?;
    let existing = base.is_empty();
    if trees.iter().any(|t| t.branch == branch) {
        return Err("该分支已有工作树，请直接打开。".into());
    }
    let reference = if existing {
        format!("refs/heads/{branch}")
    } else if base == "HEAD" {
        base.to_owned()
    } else {
        valid_branch(&root, base)?;
        format!("refs/heads/{base}")
    };
    let actual = git(
        &root,
        &[
            "rev-parse",
            "--verify",
            "--end-of-options",
            &format!("{reference}^{{commit}}"),
        ],
    )
    .map_err(|_| "找不到起点提交，请刷新分支列表。")?;
    if actual.trim_end() != commit {
        return Err("分支起点已变化，请刷新后重新确认。".into());
    }
    verify(path, identity)?;
    let result = if existing {
        run(&root, &["add", "--no-guess-remote", "--", target, branch])
    } else {
        run(
            &root,
            &["add", "--no-track", "-b", branch, "--", target, commit],
        )
    };
    let after = entries(&root)?;
    if let Some(item) = after.iter().find(|t| t.path == target) {
        if result.is_err() || item.branch != branch || item.commit != commit || item.missing {
            return Err(format!(
                "Git 已登记目录 {target}，但检出结果与预期不符。请刷新后核对，勿重复创建。"
            ));
        }
        repository(target, &item.identity)?;
        return Ok(ProjectInfo {
            path: target.to_owned(),
            identity: item.identity.clone(),
        });
    }
    result?;
    Err("未能确认工作树创建结果，请刷新核对。".into())
}

pub(crate) fn verify_checkout(
    path: &str,
    identity: &str,
    branch: &str,
    commit: &str,
) -> Result<(), String> {
    let root = repository(path, identity)?;
    if !entries(&root)?.iter().any(|tree| {
        !tree.missing
            && tree.path == path
            && tree.identity == identity
            && tree.branch == branch
            && tree.commit == commit
    }) {
        return Err("工作树分支或提交已变化，请重新确认运行命令。".into());
    }
    Ok(())
}

#[derive(JsObject)]
pub struct WorktreeIssue {
    kind: String,
    count: i32,
    examples: Vec<String>,
}

fn record(issues: &mut Vec<WorktreeIssue>, kind: &str, name: &str) {
    let index = issues
        .iter()
        .position(|i| i.kind == kind)
        .unwrap_or_else(|| {
            issues.push(WorktreeIssue {
                kind: kind.into(),
                count: 0,
                examples: vec![],
            });
            issues.len() - 1
        });
    let issue = &mut issues[index];
    issue.count += 1;
    if issue.examples.len() < 5 {
        issue
            .examples
            .push(name.replace('\n', "\\n").replace('\r', "\\r"));
    }
}

pub(super) const OPERATIONS: &[&str] = &[
    "MERGE_HEAD",
    "REBASE_HEAD",
    "rebase-merge",
    "rebase-apply",
    "CHERRY_PICK_HEAD",
    "REVERT_HEAD",
    "BISECT_START",
    "sequencer",
];

fn local_files(root: &Path) -> Result<Vec<WorktreeIssue>, String> {
    let mut issues = vec![];
    let status = git(
        root,
        &[
            "status",
            "--porcelain=v1",
            "-z",
            "--ignored=matching",
            "--untracked-files=all",
            "--ignore-submodules=none",
        ],
    )?;
    let mut records = status.split_terminator('\0');
    while let Some(line) = records.next() {
        let code = line.get(..2).ok_or("无法核对工作树状态。")?;
        let name = line
            .get(3..)
            .filter(|s| !s.is_empty())
            .ok_or("无法核对文件路径。")?;
        let kind = if code == "!!" || code == "??" {
            let leaf = name.rsplit('/').next().unwrap_or_default();
            if leaf == ".env"
                || leaf.starts_with(".env.")
                || matches!(leaf, ".npmrc" | ".netrc" | ".envrc")
            {
                "config"
            } else if name.split('/').any(|part| {
                matches!(
                    part,
                    "node_modules"
                        | "target"
                        | "dist"
                        | "build"
                        | ".next"
                        | ".nuxt"
                        | ".venv"
                        | "__pycache__"
                        | "coverage"
                        | ".cache"
                )
            }) {
                "generated"
            } else if code == "!!" {
                "ignored"
            } else {
                "untracked"
            }
        } else {
            if code.contains(['R', 'C']) {
                records.next().ok_or("无法核对重命名文件。")?;
            }
            "modified"
        };
        record(&mut issues, kind, name);
    }
    let files = git(root, &["ls-files", "-v", "-z"])?;
    for file in files
        .split_terminator('\0')
        .filter(|line| !line.starts_with("H "))
    {
        record(&mut issues, "unchecked", file.get(2..).unwrap_or(file));
    }
    let dir = git(root, &["rev-parse", "--absolute-git-dir"])?;
    let dir = Path::new(dir.trim_end());
    for name in OPERATIONS.iter().copied().chain(["index.lock"]) {
        if dir.join(name).try_exists().map_err(|e| e.to_string())? {
            record(&mut issues, "operation", name);
        }
    }
    Ok(issues)
}

pub(super) fn issues(
    path: &str,
    identity: &str,
    target: &str,
    expected: &str,
    branch: &str,
    commit: &str,
) -> Result<Vec<WorktreeIssue>, String> {
    let root = repository(path, identity)?;
    let destination = repository(target, expected)?;
    if root.starts_with(&destination) || destination.starts_with(&root) {
        return Err("不能移除当前目录或与之重叠的工作树。".into());
    }
    let common = |dir: &Path| {
        git(
            dir,
            &["rev-parse", "--path-format=absolute", "--git-common-dir"],
        )
    };
    if common(&root)? != common(&destination)?
        || !destination
            .join(".git")
            .symlink_metadata()
            .is_ok_and(|info| info.is_file())
    {
        return Err("目标不是此仓库的关联工作树。".into());
    }
    let check = || -> Result<(), String> {
        let trees = entries(&root)?;
        let item = trees
            .iter()
            .find(|t| t.path == target)
            .ok_or("工作树已不在此仓库中。")?;
        if item.primary || item.locked || item.missing || item.branch.is_empty() {
            return Err("主工作树、锁定、失效或分离 HEAD 的工作树不可直接移除。".into());
        }
        if item.identity != expected || item.branch != branch || item.commit != commit {
            return Err("工作树目录、分支或提交已改变，请刷新后核对。".into());
        }
        if trees
            .iter()
            .any(|t| t.path != target && Path::new(&t.path).starts_with(&destination))
        {
            return Err("目标中还包含其他工作树。".into());
        }
        Ok(())
    };
    check()?;
    let issues = local_files(&destination)?;
    verify(path, identity)?;
    check()?;
    Ok(issues)
}

pub(super) fn remove(
    path: &str,
    identity: &str,
    target: &str,
    expected: &str,
    branch: &str,
    commit: &str,
) -> Result<(), String> {
    if !issues(path, identity, target, expected, branch, commit)?.is_empty() {
        return Err("工作树仍有本地文件或未完成的操作，请重新检查。".into());
    }
    let root = verify(path, identity)?;
    verify(target, expected)?;
    run(&root, &["remove", "--", target])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::projects::diff::tests::Repo;
    use std::fs;

    fn fixture(name: &str) -> (Repo, Repo, ProjectInfo, String) {
        let outer = Repo::new(name);
        let repo = Repo(outer.0.join("repo"));
        fs::create_dir(&repo.0).unwrap();
        fs::rename(outer.0.join(".git"), repo.0.join(".git")).unwrap();
        fs::write(repo.0.join("file"), "base\n").unwrap();
        fs::write(repo.0.join(".gitignore"), ".env\n").unwrap();
        repo.cmd(&["add", "."]);
        repo.cmd(&["commit", "-qm", "base"]);
        repo.cmd(&["branch", "available"]);
        let project = inspect(repo.0.to_str().unwrap()).unwrap();
        let commit = git(&repo.0, &["rev-parse", "HEAD"]).unwrap();
        (outer, repo, project, commit.trim().into())
    }

    #[test]
    #[ignore = "run with bun run perf:score"]
    fn perf_score_project() {
        use std::time::Instant;
        let (outer, repo, source, sha) = fixture("score");
        let (path, id) = (&source.path, &source.identity);
        let sibling = outer.0.join("checkout");
        let folder = repo.0.join("fixtures");
        fs::create_dir(&folder).unwrap();
        for i in 0..200 {
            fs::write(folder.join(format!("note-{i}")), "content").unwrap();
        }
        fs::write(repo.0.join("file"), "updated\n").unwrap();
        for _ in 0..23 {
            let start = Instant::now();
            let files = crate::projects::entries(path, id, "fixtures").unwrap();
            println!("KAVO_PERF files {}", start.elapsed().as_secs_f64() * 1000.0);
            assert_eq!(files.len(), 200);
            let start = Instant::now();
            let patch = crate::projects::diff::patch(path, id, "file", false, false).unwrap();
            println!("KAVO_PERF diff {}", start.elapsed().as_secs_f64() * 1000.0);
            assert!(patch.contains("+updated"));
            let start = Instant::now();
            let tree = create(path, id, sibling.to_str().unwrap(), "available", "", &sha).unwrap();
            println!("KAVO_PERF checkout {}", start.elapsed().as_secs_f64() * 1000.0);
            assert_eq!(fs::read_to_string(sibling.join("file")).unwrap(), "base\n");
            remove(path, id, &tree.path, &tree.identity, "available", &sha).unwrap();
            assert!(!sibling.exists());
        }
    }

    #[test]
    fn independent_checkout_uses_pinned_commit_and_preserves_branches() {
        let (outer, repo, source, sha) = fixture("trees-create");
        let (path, id) = (&source.path, &source.identity);
        let sibling = |folder: &str| outer.0.join(folder).to_str().unwrap().to_owned();
        fs::write(repo.0.join("file"), "draft").unwrap();
        let before = list(path, id).unwrap();
        assert!(before.dirty && before.items[0].primary);
        let added = create(path, id, &sibling("新 tree"), "feature/test", "main", &sha).unwrap();
        let tree = Path::new(&added.path);
        assert_eq!(fs::read_to_string(tree.join("file")).unwrap(), "base\n");
        assert_ne!(added.identity, *id);
        let linked = list(&added.path, &added.identity).unwrap();
        assert_eq!(linked.items.len(), 2);
        assert_eq!(linked.parent, before.parent);
        assert!(!linked.dirty);
        assert!(create(path, id, &sibling("other"), "feature/test", "", &sha).is_err());
        let existing = create(
            &added.path,
            &added.identity,
            &sibling("other"),
            "available",
            "",
            &sha,
        )
        .unwrap();
        remove(
            path,
            id,
            &existing.path,
            &existing.identity,
            "available",
            &sha,
        )
        .unwrap();
        remove(path, id, &added.path, &added.identity, "feature/test", &sha).unwrap();
        assert!(!tree.exists());
        assert_eq!(fs::read_to_string(repo.0.join("file")).unwrap(), "draft");
        repo.cmd(&["show-ref", "--verify", "--quiet", "refs/heads/feature/test"]);
        assert_eq!(list(path, id).unwrap().items.len(), 1);
    }

    #[test]
    fn environment_checks_pin_the_checkout_and_report_all_local_blockers() {
        let (outer, _repo, source, sha) = fixture("trees-environment");
        let path = outer.0.join("environment");
        let added = create(
            &source.path,
            &source.identity,
            path.to_str().unwrap(),
            "env",
            "HEAD",
            &sha,
        )
        .unwrap();
        let (target, id) = (&added.path, &added.identity);
        let scan = || issues(&source.path, &source.identity, target, id, "env", &sha).unwrap();
        verify_checkout(target, id, "env", &sha).unwrap();
        assert!(verify_checkout(target, id, "main", &sha).is_err());
        assert!(verify_checkout(target, id, "env", "stale").is_err());
        assert!(verify_checkout(target, "different", "env", &sha).is_err());
        assert!(scan().is_empty());
        fs::write(path.join(".env"), "must not read or delete").unwrap();
        assert!(remove(&source.path, &source.identity, target, id, "env", &sha).is_err());
        assert_eq!(scan()[0].examples, [".env"]);
        fs::write(path.join(".gitignore"), ".env\nnode_modules/\n*.ignored\n").unwrap();
        fs::create_dir(path.join("node_modules")).unwrap();
        fs::write(path.join("node_modules/example"), "data").unwrap();
        fs::write(path.join("local.ignored"), "private").unwrap();
        fs::write(path.join("file"), "modified").unwrap();
        for i in 0..9 {
            fs::write(path.join(format!("draft-{i}")), "draft").unwrap();
        }
        let dir = git(&path, &["rev-parse", "--absolute-git-dir"]).unwrap();
        let lock = Path::new(dir.trim_end()).join("index.lock");
        fs::write(&lock, "").unwrap();
        let checks = scan();
        let group = |kind: &str| checks.iter().find(|entry| entry.kind == kind).unwrap();
        assert_eq!(group("config").examples, [".env"]);
        assert_eq!(group("generated").examples, ["node_modules/"]);
        assert_eq!(group("modified").count, 2);
        assert_eq!(group("untracked").count, 9);
        assert_eq!(group("untracked").examples.len(), 5);
        assert_eq!(group("ignored").examples, ["local.ignored"]);
        assert_eq!(group("operation").examples, ["index.lock"]);
        assert!(remove(&source.path, &source.identity, target, id, "env", &sha).is_err());
        assert_eq!(
            fs::read_to_string(path.join(".env")).unwrap(),
            "must not read or delete"
        );
        assert!(path.join("node_modules/example").exists());
    }

    #[test]
    fn invalid_targets_stale_state_and_local_files_block_cleanup() {
        let (outer, repo, source, sha) = fixture("trees-safety");
        let (path, id) = (&source.path, &source.identity);
        let sibling = |folder: &str| outer.0.join(folder).to_str().unwrap().to_owned();
        fs::create_dir(outer.0.join("empty")).unwrap();
        for folder in ["", "../outside", ".git", "empty", "a/b", "."] {
            assert!(create(path, id, &sibling(folder), "test", "HEAD", &sha).is_err());
        }
        assert!(create(path, id, "/unexpected/new", "test", "HEAD", &sha).is_err());
        for name in ["--force", "HEAD", "main", "a..b", "@{-1}"] {
            assert!(create(path, id, &sibling("new"), name, "HEAD", &sha).is_err());
        }
        assert!(create(path, id, &sibling("new"), "test", "HEAD", "wrong").is_err());
        let added = create(path, id, &sibling("new"), "test", "HEAD", &sha).unwrap();
        let root = Path::new(&added.path);
        let discard = || remove(path, id, &added.path, &added.identity, "test", &sha);
        assert!(remove(path, id, path, id, "main", &sha).is_err());
        assert!(remove(path, id, &added.path, "wrong", "test", &sha).is_err());
        assert!(remove(path, id, &added.path, &added.identity, "test", "changed").is_err());
        assert!(remove(path, id, &added.path, &added.identity, "old", &sha).is_err());
        repo.cmd(&["worktree", "lock", "--reason", "busy", &added.path]);
        assert!(discard().is_err());
        repo.cmd(&["worktree", "unlock", &added.path]);
        for file in ["new", ".env", "file"] {
            fs::write(root.join(file), "keep").unwrap();
            assert!(discard().is_err());
            assert_eq!(fs::read_to_string(root.join(file)).unwrap(), "keep");
            fs::remove_file(root.join(file)).unwrap();
        }
        assert!(discard().is_err());
        assert!(repo.0.join("file").is_file());
    }
}
