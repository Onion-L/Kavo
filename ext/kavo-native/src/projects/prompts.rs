use super::{Dispatch, verify};
use crate::Harness;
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
            && text
                .match_indices(&format!("${}", self.name))
                .any(|(at, token)| {
                    (at == 0 || text[..at].ends_with(char::is_whitespace))
                        && !text[at + token.len()..]
                            .starts_with(|c: char| c.is_alphanumeric() || "_.:-".contains(c))
                })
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
        ("pi", true) => roots.push(".pi/agent/skills"),
        ("pi", false) => roots.push(".pi/skills"),
        ("kimi", _) => roots.push(".kimi-code/skills"),
        ("grok", _) => roots.push(".grok/skills"),
        ("antigravity", _) => roots.push(".agent/skills"),
        ("claude" | "glm", _) => roots.extend([".claude/skills", ".claude/commands"]),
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
    let body = read_body(&root, &prompt)?;
    verify(path, identity)?;
    Ok(body)
}

fn read_body(root: &Path, prompt: &Prompt) -> Result<String, String> {
    let base = if prompt.key.starts_with("~/") {
        home().ok_or("无法打开个人指令")?
    } else {
        root.to_owned()
    };
    let raw = read(&base, &prompt.key[2..], LIMIT).ok_or("仅可打开 64 KiB 以内的 UTF-8 指令")?;
    let (header, body) = markdown(&raw);
    if prompt.skill && property(header, "name:").is_some_and(|name| name != prompt.name) {
        return Err("技能名称已变化，请重新选择。".into());
    }
    if body.is_empty() {
        return Err("指令内容为空".into());
    }
    Ok(body.to_owned())
}

pub(crate) fn append_skills(
    path: &str,
    dispatch: &Dispatch,
    text: &mut String,
) -> Result<(), String> {
    let harness = match dispatch.harness {
        Harness::Codex | Harness::Gemini => return Ok(()),
        h => h.id(),
    };
    if dispatch.skills.is_empty() {
        return Ok(());
    }
    let root = verify(path, &dispatch.identity)?;
    let entries = catalog(path, &dispatch.identity, harness)?;
    let mut instructions = String::from(
        "\n\nApply the following user-selected skills to the request above. Their instructions are included below.",
    );
    let mut selected = std::collections::HashSet::new();
    for skill in &dispatch.skills {
        let entry = entries
            .iter()
            .find(|p| p.skill && p.key == skill.key && p.name == skill.name)
            .filter(|_| skill.valid(text) && selected.insert(&skill.name))
            .ok_or_else(|| {
                format!(
                    "技能 ${} 已移除、变更或不适用于当前执行端，请重新选择。",
                    skill.name
                )
            })?;
        let body =
            read_body(&root, entry).map_err(|e| format!("无法加载技能 ${}。{e}", skill.name))?;
        instructions.push_str(&format!("\n\nSkill ${}:\n{body}", skill.name));
        if instructions.len() > 256 * 1024 {
            return Err("技能正文合计超过 256 KiB，请减少本轮技能。".into());
        }
    }
    verify(path, &dispatch.identity)?;
    text.push_str(&instructions);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn selected_skills_are_read_only_for_the_bound_provider_and_current_message() {
        let dir = env::temp_dir().join(format!("kavo-skills-{}", std::process::id()));
        for (source, name, body) in [
            ("agents", "check", "common"),
            ("claude", "check", "specific"),
            ("agents", "second", "do not expand $check"),
        ] {
            let folder = dir.join(format!(".{source}/skills/{name}"));
            fs::create_dir_all(&folder).unwrap();
            fs::write(
                folder.join("SKILL.md"),
                format!("---\nname: {name}\ndescription: meta\n---\n{body}"),
            )
            .unwrap();
        }
        let root = super::super::inspect(dir.to_str().unwrap()).unwrap();
        let mut d: Dispatch = serde_json::from_value(serde_json::json!({
            "identity":root.identity, "sessionId":"s", "bindingId":"b", "turnKey":"t", "threadId":"",
            "files":[], "harness":"claude","skills":[
                {"key":"./.claude/skills/check/SKILL.md","name":"check"},
                {"key":"./.agents/skills/second/SKILL.md","name":"second"}
            ]
        })).unwrap();
        let original = "$check $check $second 查看改动";
        let mut text = original.to_string();
        append_skills(&root.path, &d, &mut text).unwrap();
        assert!(text.starts_with(original) && text.ends_with("do not expand $check"));
        assert_eq!(text.matches("specific").count(), 1);
        assert!(!text.contains("meta") && !text.contains("common"));
        d.harness = Harness::Codex;
        let mut text = original.to_string();
        append_skills(&root.path, &d, &mut text).unwrap();
        assert_eq!(text, original);
        d.harness = Harness::Opencode;
        assert!(append_skills(&root.path, &d, &mut text).is_err());
        assert_eq!(text, original);
        d.skills[0].key = "./.agents/skills/check/SKILL.md".into();
        assert!(append_skills(&root.path, &d, &mut "$check-long $second".into()).is_err());
        append_skills(&root.path, &d, &mut text).unwrap();
        assert!(text.contains("common") && !text.contains("specific"));
        let file = dir.join(".agents/skills/second/SKILL.md");
        for invalid in [
            "".into(),
            "a".repeat(LIMIT as usize + 1),
            "---\nname: other\n---\nchanged".into(),
        ] {
            fs::write(&file, invalid).unwrap();
            let mut text = original.to_string();
            assert!(append_skills(&root.path, &d, &mut text).is_err());
            assert_eq!(text, original);
        }
        fs::remove_file(&file).unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(dir.join(".agents/skills/check/SKILL.md"), file).unwrap();
        assert!(append_skills(&root.path, &d, &mut original.into()).is_err());
        fs::remove_dir_all(dir).unwrap();
    }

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
