// Keep the protocol's exact version gates. Diagnostics may only echo a bounded
// numeric release, never a raw user agent, CLI output or prerelease suffix.
fn release(version: &str) -> bool {
    let mut parts = version.split('.');
    (0..3).all(|_| {
        parts.next().is_some_and(|part| {
            (1..=6).contains(&part.len()) && part.bytes().all(|c| c.is_ascii_digit())
        })
    }) && parts.next().is_none()
}

pub(crate) fn codex(agent: &str) -> Option<String> {
    let (client, rest) = agent.split_once('/')?;
    if !matches!(client, "kavo" | "Kavo" | "codex" | "codex_cli_rs") {
        return None;
    }
    let version = rest.split_ascii_whitespace().next()?;
    release(version).then(|| version.to_owned())
}

pub(crate) fn require(name: &str, actual: Option<&str>, verified: &str) -> Result<(), String> {
    if actual == Some(verified) {
        return Ok(());
    }
    let actual = actual.filter(|s| release(s)).unwrap_or("未知版本");
    Err(format!(
        "检测到 {name} {actual}，尚未验证此版本的权限。请使用 {verified} 后重新检测。"
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cli_version_reports_only_recognized_numeric_releases() {
        assert_eq!(
            codex("kavo/0.180.0 (OS) secret").as_deref(),
            Some("0.180.0")
        );
        for agent in [
            "fixture",
            "kavo/0.180.0-alpha",
            "kavo/1.2.3.4",
            "other/0.1.0",
            "kavo/1.2.3456789",
            "kavo/1..0",
        ] {
            assert_eq!(codex(agent), None);
        }
        for version in [None, Some("1.2.3\nsecret"), Some("1.2.3-preview")] {
            let error = require("CLI", version, "1.2.3").unwrap_err();
            assert!(error.contains("未知版本") && !error.contains("secret"));
        }
    }
}
