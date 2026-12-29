use super::{
    Changes,
    diff::{LIMIT, changes, git, read_patch, relative},
    verify, workspace,
};
use std::{collections::HashMap, path::Path};

struct Delta {
    code: char,
    path: String,
    original: String,
    text: String,
}

fn deltas(raw: &str, with_patch: bool) -> Result<Vec<Delta>, String> {
    if raw.is_empty() {
        return Ok(Vec::new());
    }
    let invalid = "Git 变更与补丁不匹配，请刷新。";
    let (records, body) = if with_patch {
        raw.split_once("\0\0").ok_or(invalid)?
    } else {
        (raw, "")
    };
    let mut fields = records.split_terminator('\0');
    let mut items = Vec::new();
    let mut patches = body.match_indices("\ndiff --git ").map(|(i, _)| i + 1);
    let mut start = 0;
    while let Some(meta) = fields.next() {
        let code = meta
            .rsplit_once(' ')
            .and_then(|(_, s)| s.chars().next())
            .ok_or(invalid)?;
        let original = if matches!(code, 'R' | 'C') {
            fields.next().ok_or(invalid)?
        } else {
            ""
        };
        let path = fields.next().ok_or(invalid)?;
        let end = patches.next().unwrap_or(body.len());
        let text = &body[start..end];
        if with_patch && !text.starts_with("diff --git ") {
            return Err(invalid.into());
        }
        start = end;
        if relative(path) && (original.is_empty() || relative(original)) {
            items.push(Delta {
                code,
                path: path.into(),
                original: original.into(),
                text: text.into(),
            });
        }
    }
    if start != body.len() {
        return Err(invalid.into());
    }
    Ok(items)
}

fn batch(
    root: &Path,
    revisions: &[&str],
    paths: &[&str],
    full: bool,
    names_only: bool,
) -> Result<Vec<Delta>, String> {
    let unified = format!("--unified={}", if full { LIMIT } else { 3 });
    let mut args = vec![
        "diff",
        "--raw",
        "-z",
        "--no-color",
        "--relative",
        "--find-renames",
        "--no-ext-diff",
        "--no-textconv",
        "--ignore-submodules=all",
        "--src-prefix=a/",
        "--dst-prefix=b/",
        "--diff-filter=ACDMRT",
    ];
    if !names_only {
        args.extend(["--patch", &unified]);
    }
    args.extend(revisions);
    args.push("--");
    args.extend(paths);
    deltas(&git(root, &args)?, !names_only)
}

pub(super) fn overview(path: &str, identity: &str) -> Result<Changes, String> {
    let root = verify(path, identity)?;
    let mut list = changes(&root)?;
    let mut budget = LIMIT as usize;
    let mut singles = 32;
    for staged in [false, true] {
        let column = usize::from(!staged);
        let revisions: &[&str] = if staged { &["--cached"] } else { &["--ours"] };
        let mut patches = HashMap::new();
        if list
            .files
            .iter()
            .any(|line| !matches!(line.as_bytes()[column], b' ' | b'?' | b'U'))
        {
            for delta in batch(&root, revisions, &["."], false, false).unwrap_or_default() {
                patches.insert(delta.path, delta.text);
            }
        }
        let mut result = Vec::with_capacity(list.files.len());
        for (i, line) in list.files.iter().enumerate() {
            let file = &line[3..];
            let special = matches!(
                &line[..2],
                "??" | "DD" | "AU" | "UD" | "UA" | "DU" | "AA" | "UU"
            );
            let mut text = if special && !staged && singles > 0 && budget > 0 && relative(file) {
                singles -= 1;
                if line.starts_with("??")
                    && root
                        .join(file)
                        .symlink_metadata()
                        .is_ok_and(|m| m.len() > LIMIT)
                {
                    String::new()
                } else {
                    read_patch(&root, &list, i, false, false).unwrap_or_default()
                }
            } else if !special && line.as_bytes()[column] != b' ' {
                patches.remove(file).unwrap_or_default()
            } else {
                String::new()
            };
            if text.len() > budget {
                text = String::new();
            }
            budget -= text.len();
            result.push(text);
        }
        if staged {
            list.index = result;
        } else {
            list.work = result;
        }
    }
    verify(path, identity)?;
    Ok(list)
}

pub(super) fn targets(path: &str, identity: &str) -> Result<Vec<String>, String> {
    let root = verify(path, identity)?;
    let refs = git(
        &root,
        &[
            "for-each-ref",
            "--format=%(refname)",
            "refs/heads",
            "refs/remotes",
        ],
    )?;
    let history = git(
        &root,
        &[
            "log",
            "--no-show-signature",
            "-60",
            "--format=%H %s",
            "--",
            ".",
        ],
    )
    .unwrap_or_default();
    verify(path, identity)?;
    Ok(refs
        .lines()
        .filter(|s| !s.ends_with("/HEAD"))
        .chain(history.lines())
        .map(str::to_owned)
        .collect())
}

fn revisions(root: &Path, target: &str) -> Result<(String, String), String> {
    if target.starts_with("refs/heads/") || target.starts_with("refs/remotes/") {
        git(root, &["check-ref-format", target])?;
        let head = git(root, &["rev-parse", "--verify", "HEAD"])?;
        let base = git(root, &["merge-base", target, head.trim()])
            .map_err(|_| "无法找到分支的共同祖先")?;
        return Ok((base.trim().into(), head.trim().into()));
    }
    if !matches!(target.len(), 40 | 64) || !target.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("无效的提交标识".into());
    }
    git(root, &["merge-base", "--is-ancestor", target, "HEAD"])?;
    let line = git(root, &["rev-list", "--parents", "-n", "1", target, "--"])?;
    let parent = match line.split_whitespace().nth(1) {
        Some(id) => id.to_owned(),
        None => git(root, &["hash-object", "-t", "tree", "--stdin"])?
            .trim()
            .to_owned(),
    };
    Ok((parent, target.to_owned()))
}

fn include_untracked(
    root: &Path,
    list: &mut Changes,
    base: &str,
    file: &str,
    full: bool,
) -> Result<(), String> {
    let overview = file.is_empty();
    let names = workspace::untracked(root, if overview { "." } else { file })?;
    if overview {
        let (added, removed) = workspace::totals(root, base, &names)?;
        list.added = Some(added);
        list.removed = Some(removed);
    }
    let mut budget = (LIMIT as usize).saturating_sub(list.work.iter().map(String::len).sum());
    for (n, name) in names.iter().enumerate() {
        if !overview && name != file {
            continue;
        }
        let i = list.files.len();
        list.files.push(format!("?? {name}"));
        list.originals.push(String::new());
        let text = if !overview {
            read_patch(root, list, i, false, full)?
        } else if n < 32
            && budget > 0
            && root
                .join(name)
                .symlink_metadata()
                .is_ok_and(|m| m.len() <= budget as u64)
        {
            read_patch(root, list, i, false, false).unwrap_or_default()
        } else {
            String::new()
        };
        if text.len() > budget {
            list.work.push(String::new());
        } else {
            budget -= text.len();
            list.work.push(text);
        }
    }
    Ok(())
}

pub(super) fn compare(
    path: &str,
    identity: &str,
    target: &str,
    file: &str,
    original: &str,
    full: bool,
) -> Result<Changes, String> {
    let root = verify(path, identity)?;
    if (!file.is_empty() && !relative(file)) || (!original.is_empty() && !relative(original)) {
        return Err("请输入项目内的相对路径".into());
    }
    let mut list = Changes {
        branch: git(&root, &["rev-parse", "--abbrev-ref", "HEAD"])
            .or_else(|_| git(&root, &["symbolic-ref", "--short", "HEAD"]))?
            .trim()
            .into(),
        ..Changes::default()
    };
    let working = target == "workspace";
    let (base, head) = if working {
        let (name, from) = workspace::baseline(&root)?;
        list.base = name;
        list.revision = format!("{}...workspace", &from[..12]);
        (from, None)
    } else {
        let (base, head) = revisions(&root, target)?;
        list.revision = if target.starts_with("refs/") {
            format!("{}...{}", &base[..12], &head[..12])
        } else {
            head.clone()
        };
        (base, Some(head))
    };
    let mut revisions = vec![base.as_str()];
    revisions.extend(head.as_deref());
    let paths = if file.is_empty() {
        vec!["."]
    } else if original.is_empty() {
        vec![file]
    } else {
        vec![file, original]
    };
    let results = match batch(&root, &revisions, &paths, full, false) {
        Err(_) if file.is_empty() => batch(&root, &revisions, &paths, false, true)?,
        other => other?,
    };
    for delta in results {
        if file.is_empty() || delta.path == file {
            list.files.push(format!(" {} {}", delta.code, delta.path));
            list.originals.push(delta.original);
            list.work.push(delta.text);
        }
    }
    if working {
        include_untracked(&root, &mut list, &base, file, full)?;
    }
    if !file.is_empty() && list.files.is_empty() {
        return Err("文件已无变更，请刷新列表。".into());
    }
    verify(path, identity)?;
    Ok(list)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::projects::{diff::tests::Repo, inspect};
    use std::fs;

    #[test]
    fn real_overview_and_history_keep_scopes_and_project_paths_separate() {
        let repo = Repo::new("overview");
        let root = repo.0.join("sub");
        fs::create_dir(&root).unwrap();
        let write = |name: &str, text: &str| fs::write(root.join(name), text).unwrap();
        write("a file", "first\n");
        write("old", "rename\n");
        fs::write(repo.0.join("outside"), "secret").unwrap();
        repo.cmd(&["add", "."]);
        repo.cmd(&["commit", "-qm", "initial"]);
        repo.cmd(&["checkout", "-qb", "topic"]);
        write("a file", "second\n");
        fs::rename(root.join("old"), root.join("新 name")).unwrap();
        repo.cmd(&["add", "-A"]);
        repo.cmd(&["commit", "-qm", "change"]);
        write("a file", "staged\n");
        repo.cmd(&["add", "."]);
        write("a file", "edited\n");
        write("new", "untracked\n");
        write("binary", "\0hidden");
        let info = inspect(root.to_str().unwrap()).unwrap();
        let (path, id) = (&info.path, &info.identity);
        let index = fs::read(repo.0.join(".git/index")).unwrap();
        let list = overview(path, id).unwrap();
        assert_eq!(list.files, ["MM a file", "?? binary", "?? new"]);
        assert!(list.index[0].contains("-second\n+staged"));
        assert!(list.work[0].contains("-staged\n+edited"));
        assert!(list.work[1].contains("Binary files"));
        assert!(list.work[2].contains("+untracked"));
        let options = targets(path, id).unwrap();
        assert!(options.contains(&"refs/heads/main".into()));
        let initial = options
            .iter()
            .find(|s| s.ends_with(" initial"))
            .unwrap()
            .split_once(' ')
            .unwrap()
            .0;
        let first = compare(path, id, initial, "", "", false).unwrap();
        assert_eq!(first.files, [" A a file", " A old"]);
        let comparison = compare(path, id, "refs/heads/main", "", "", false).unwrap();
        assert_eq!(comparison.files, [" M a file", " R 新 name"]);
        assert_eq!(comparison.originals, ["", "old"]);
        assert!(comparison.work[0].contains("-first\n+second"));
        assert!(comparison.work[1].contains("rename from old"));
        let head = git(&root, &["rev-parse", "HEAD"]).unwrap();
        let single = compare(path, id, head.trim(), "新 name", "old", true).unwrap();
        assert_ne!(single.revision, comparison.revision);
        assert_eq!(single.work[0], comparison.work[1]);
        for invalid in ["--output=unsafe", "refs/heads/main~1", "HEAD"] {
            assert!(compare(path, id, invalid, "", "", false).is_err());
        }
        assert!(compare(path, id, initial, "../outside", "", true).is_err());
        assert!(overview(path, "wrong").is_err());
        assert_eq!(fs::read(repo.0.join(".git/index")).unwrap(), index);
    }
}
