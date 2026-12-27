// Local Markdown templates only. Listing them must not run a CLI, a plugin,
// or a shell substitution from a command file.
use super::verify;
use nsh_core::prelude::JsObject;
use std::{env, fs, io::Read, path::Path};

#[derive(JsObject)]
pub struct Prompt {
    key: String,
    name: String,
    description: String,
    skill: bool,
}

const LIMIT: u64 = 64 * 1024;

#[derive(Debug, Clone, PartialEq, serde::Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct SkillRef {
    name: String,
    key: String,
}

impl SkillRef {
    pub(crate) fn valid(&self, text: &str) -> bool {
        !self.name.is_empty()
            && self.name.chars().count() <= 80
            && (self.key.starts_with("./") || self.key.starts_with("~/"))
            && self.key.ends_with("/SKILL.md")
            && text.contains(&format!("${}", self.name))
    }
}

fn markdown(raw: &str) -> (&str, &str) {
    if let Some(front) = raw.strip_prefix("---\n")
        && let Some((header, body)) = front.split_once("\n---\n")
    {
        return (header, body.trim());
    }
    ("", raw.trim())
}

fn property<'a>(header: &'a str, key: &str) -> Option<&'a str> {
    header
        .lines()
        .find_map(|line| line.strip_prefix(key))
        .map(|value| value.trim().trim_matches(['\'', '"']))
        .filter(|value| !value.is_empty() && !matches!(*value, ">" | "|"))
}

fn sources(harness: &str, user: bool) -> Vec<&'static str> {
    let mut roots = vec![".agents/skills"];
    match (harness, user) {
        ("codex", _) => roots.extend([".codex/skills", ".codex/prompts"]),
        ("claude", _) => roots.extend([".claude/skills", ".claude/commands"]),
        ("opencode", false) => roots.extend([".opencode/skills", ".opencode/commands"]),
        ("opencode", true) => {
            roots.extend([".config/opencode/skills", ".config/opencode/commands"])
        }
        _ => {}
    }
    roots
}

fn read(root: &Path, name: &str, limit: u64) -> Option<String> {
    let file = root.join(name);
    if file.canonicalize().ok()? != file || !file.symlink_metadata().ok()?.is_file() {
        return None;
    }
    let mut bytes = Vec::new();
    fs::File::open(file)
        .ok()?
        .take(limit + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    if limit == LIMIT && bytes.len() as u64 > limit {
        return None;
    }
    let text = String::from_utf8_lossy(&bytes);
    if text.contains('\0') || (limit == LIMIT && std::str::from_utf8(&bytes).is_err()) {
        return None;
    }
    Some(text.replace("\r\n", "\n"))
}

fn scan(root: &Path, user: bool, harness: &str, list: &mut Vec<Prompt>) {
    let prefix = if user { "~/" } else { "./" };
    for source in sources(harness, user) {
        let folder = root.join(source);
        if folder.canonicalize().ok().as_ref() != Some(&folder) {
            continue;
        }
        let Ok(entries) = fs::read_dir(folder) else {
            continue;
        };
        let skill = source.ends_with("/skills");
        for entry in entries.take(512).flatten() {
            if list.len() == 256 {
                return;
            }
            let Ok(filename) = entry.file_name().into_string() else {
                continue;
            };
            if filename.starts_with('.') || filename.contains(['\r', '\n']) {
                continue;
            }
            let (path, fallback) = if skill {
                (format!("{source}/{filename}/SKILL.md"), filename.as_str())
            } else if let Some(stem) = filename.strip_suffix(".md") {
                (format!("{source}/{filename}"), stem)
            } else {
                continue;
            };
            let Some(raw) = read(root, &path, 4096) else {
                continue;
            };
            let (header, body) = markdown(&raw);
            let name = property(header, "name:").unwrap_or(fallback);
            let description = property(header, "description:")
                .or_else(|| body.lines().next())
                .unwrap_or_default();
            list.push(Prompt {
                key: format!("{prefix}{path}"),
                name: name.chars().take(80).collect(),
                description: description.chars().take(180).collect(),
                skill,
            });
        }
    }
}

fn home() -> Option<std::path::PathBuf> {
    if crate::isolation::active() {
        return None;
    }
    env::home_dir()?.canonicalize().ok()
}

pub(super) fn catalog(path: &str, identity: &str, harness: &str) -> Result<Vec<Prompt>, String> {
    let root = verify(path, identity)?;
    let mut list = vec![];
    scan(&root, false, harness, &mut list);
    if let Some(home) = home() {
        scan(&home, true, harness, &mut list);
    }
    verify(path, identity)?;
    list.sort_by(|a, b| a.name.cmp(&b.name).then(a.key.cmp(&b.key)));
    Ok(list)
}

pub(super) fn expand(
    path: &str,
    identity: &str,
    harness: &str,
    key: &str,
) -> Result<String, String> {
    let root = verify(path, identity)?;
    let prompt = catalog(path, identity, harness)?
        .into_iter()
        .find(|item| item.key == key)
        .ok_or("指令已移除或不属于当前执行端")?;
    let base = if key.starts_with("~/") {
        home().ok_or("无法打开个人指令")?
    } else {
        root
    };
    let raw = read(&base, &prompt.key[2..], LIMIT).ok_or("仅可打开 64 KiB 以内的 UTF-8 指令")?;
    verify(path, identity)?;
    let body = markdown(&raw).1;
    if body.is_empty() {
        return Err("指令内容为空".into());
    }
    Ok(body.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn prompt_catalog_is_scoped_and_never_executes_template_contents() {
        let dir = env::temp_dir().join(format!("kavo-prompts-{}", std::process::id()));
        fs::create_dir_all(dir.join(".agents/skills/check")).unwrap();
        fs::create_dir_all(dir.join(".claude/commands")).unwrap();
        fs::write(
            dir.join(".agents/skills/check/SKILL.md"),
            "---\r\nname: check\r\ndescription: '审查'\r\n---\r\n检查文件",
        )
        .unwrap();
        fs::write(
            dir.join(".claude/commands/check.md"),
            "!\u{60}touch unexpected\u{60} $ARGUMENTS",
        )
        .unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(
            dir.join(".agents/skills/check/SKILL.md"),
            dir.join(".claude/commands/link.md"),
        )
        .unwrap();
        let root = super::super::inspect(dir.to_str().unwrap()).unwrap();
        let list = catalog(&root.path, &root.identity, "claude").unwrap();
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].description, "审查");
        let get = |key, h| expand(&root.path, &root.identity, h, key);
        assert_eq!(get(&list[0].key, "codex").unwrap(), "检查文件");
        assert!(get(&list[1].key, "codex").is_err());
        assert!(get("../outside", "claude").is_err());
        assert!(
            get(&list[1].key, "claude")
                .unwrap()
                .contains("touch unexpected")
        );
        assert!(!dir.join("unexpected").exists());
        assert!(catalog(&root.path, "stale", "claude").is_err());
        fs::remove_dir_all(&dir).unwrap();
    }
}
