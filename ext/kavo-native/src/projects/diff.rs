use super::{Changes, verify};
use std::{
    io::Read,
    path::{Component, Path},
    process::{Command, Stdio},
};

const LIMIT: u64 = 4 * 1024 * 1024;

fn git(root: &Path, args: &[&str]) -> Result<String, String> {
    let mut child = Command::new("git")
        .current_dir(root)
        .env_remove("GIT_DIR")
        .env_remove("GIT_WORK_TREE")
        .env_remove("GIT_INDEX_FILE")
        .env("GIT_NO_LAZY_FETCH", "1")
        .args([
            "--no-optional-locks",
            "--literal-pathspecs",
            "-c",
            "core.fsmonitor=false",
            "-c",
            "core.quotePath=false",
            "-c",
            "diff.noprefix=false",
            "-c",
            "diff.suppressBlankEmpty=false",
        ])
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "未找到 Git")?;
    let mut bytes = Vec::new();
    let read = child
        .stdout
        .take()
        .unwrap()
        .take(LIMIT + 1)
        .read_to_end(&mut bytes);
    if read.is_err() || bytes.len() as u64 > LIMIT {
        let _ = child.kill();
        let _ = child.wait();
        return Err("无法完整读取变更，单次最多显示 4 MiB。".into());
    }
    let status = child.wait().map_err(|_| "无法读取 Git 结果")?;
    if !status.success() && !(args.contains(&"--no-index") && status.code() == Some(1)) {
        return Err("无法读取 Git 变更，请检查仓库和文件状态。".into());
    }
    String::from_utf8(bytes).map_err(|_| "变更含非 UTF-8 文本，请用外部编辑器查看。".into())
}

pub(super) fn changes(root: &Path) -> Result<Changes, String> {
    let prefix =
        git(root, &["rev-parse", "--show-prefix"]).map_err(|_| "当前目录没有可读取的 Git 状态")?;
    let prefix = prefix.strip_suffix('\n').unwrap_or(&prefix);
    // Porcelain paths are repo-relative even when the user opened a subdirectory.
    let status = git(
        root,
        &[
            "status",
            "--ignore-submodules=all",
            "--porcelain=v1",
            "-b",
            "-z",
            "--find-renames",
            "--untracked-files=all",
            "--",
            ".",
        ],
    )?;
    let mut lines = status.split_terminator('\0');
    let branch = lines
        .next()
        .unwrap_or_default()
        .trim_start_matches("## ")
        .split("...")
        .next()
        .unwrap_or_default()
        .to_owned();
    let mut files = Vec::new();
    let mut originals = Vec::new();
    while let Some(line) = lines.next() {
        let code = line.get(..2).ok_or("无效的 Git 状态")?;
        let original = if code.contains(['R', 'C']) {
            lines
                .next()
                .ok_or("缺少原路径")?
                .strip_prefix(prefix)
                .unwrap_or_default()
        } else {
            ""
        };
        let Some(file) = line.get(3..).and_then(|s| s.strip_prefix(prefix)) else {
            continue;
        };
        if file.is_empty() || file.ends_with('/') {
            continue;
        }
        files.push(format!("{code} {file}"));
        originals.push(original.to_owned());
    }
    Ok(Changes {
        branch,
        files,
        originals,
    })
}

fn relative(file: &str) -> bool {
    !file.is_empty()
        && !file.contains(['\r', '\n', '\0'])
        && Path::new(file)
            .components()
            .all(|c| matches!(c, Component::Normal(name) if name != ".git"))
}

pub(super) fn patch(
    path: &str,
    identity: &str,
    file: &str,
    staged: bool,
    full: bool,
) -> Result<String, String> {
    let root = verify(path, identity)?;
    if !relative(file) {
        return Err("请输入项目内的相对路径".into());
    }
    // Re-read the exact change, including both names of a rename. Never trust
    // a path supplied by a previous panel or a previous index.
    let list = changes(&root)?;
    let i = list
        .files
        .iter()
        .position(|s| &s[3..] == file)
        .ok_or("文件已无变更，请刷新列表。")?;
    let code = &list.files[i][..2];
    let mut args = vec![
        "diff",
        "--no-color",
        "--no-ext-diff",
        "--no-textconv",
        "--src-prefix=a/",
        "--dst-prefix=b/",
        if full {
            "--unified=1000000"
        } else {
            "--unified=3"
        },
    ];
    if code == "??" {
        if staged {
            return Err("文件尚未暂存".into());
        }
        let item = root.join(file);
        let meta = item.symlink_metadata().map_err(|_| "文件已失效")?;
        if !meta.is_symlink() && !meta.is_file()
            || !item
                .parent()
                .and_then(|p| p.canonicalize().ok())
                .is_some_and(|p| p.starts_with(&root))
        {
            return Err("无法预览项目外文件或特殊文件".into());
        }
        args.extend(["--no-index", "--", "/dev/null", file]);
    } else {
        args.extend(["--relative", "--find-renames", "--ignore-submodules=all"]);
        if matches!(code, "DD" | "AU" | "UD" | "UA" | "DU" | "AA" | "UU") {
            args.push("--ours");
        } else if staged {
            args.push("--cached");
        }
        args.extend(["--", file]);
        if staged && relative(&list.originals[i]) {
            args.push(&list.originals[i]);
        }
    }
    let patch = git(&root, &args)?;
    verify(path, identity)?;
    Ok(patch)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    #[test]
    fn diff_review_separates_index_worktree_and_new_files_in_a_subproject() {
        let base = std::env::temp_dir().join(format!("kavo-review-{}", std::process::id()));
        let root = base.join("sub dir");
        fs::create_dir_all(&root).unwrap();
        let cmd = |args: &[&str]| {
            assert!(
                Command::new("git")
                    .current_dir(&base)
                    .args([
                        "-c",
                        "core.hooksPath=/dev/null",
                        "-c",
                        "user.email=test@example.invalid",
                        "-c",
                        "user.name=Review",
                        "-c",
                        "commit.gpgSign=false"
                    ])
                    .args(args)
                    .status()
                    .unwrap()
                    .success()
            );
        };
        cmd(&["init", "-q"]);
        fs::write(root.join("tracked"), "base\n").unwrap();
        fs::write(root.join("old"), "removed\n").unwrap();
        fs::write(root.join("from"), "original\n").unwrap();
        cmd(&["add", "."]);
        cmd(&["commit", "-qm", "base"]);
        fs::write(root.join("tracked"), "index\n").unwrap();
        fs::rename(root.join("from"), root.join("新 name")).unwrap();
        cmd(&["add", "-A"]);
        fs::write(root.join("tracked"), "work\n").unwrap();
        fs::remove_file(root.join("old")).unwrap();
        fs::write(root.join("--no-index"), "new\n").unwrap();
        fs::write(root.join("binary"), [0, 1, 2]).unwrap();
        fs::write(base.join("outside"), "hidden").unwrap();
        let root = root.canonicalize().unwrap();
        let info = super::super::inspect(root.to_str().unwrap()).unwrap();
        let read = |name, staged| patch(&info.path, &info.identity, name, staged, true);
        assert!(read("tracked", true).unwrap().contains("-base\n+index"));
        assert!(read("tracked", false).unwrap().contains("-index\n+work"));
        assert!(read("old", false).unwrap().contains("-removed"));
        assert!(read("新 name", true).unwrap().contains("rename from from"));
        assert!(read("--no-index", false).unwrap().contains("+new"));
        assert!(read("binary", false).unwrap().contains("Binary files"));
        assert!(read("../outside", false).is_err());
        assert!(read(":(glob)*", false).is_err());
        assert!(patch(&info.path, "wrong", "tracked", false, false).is_err());
        fs::remove_dir_all(base).unwrap();
    }
}
