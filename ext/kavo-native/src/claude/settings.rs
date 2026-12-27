use super::Result;
use base64::prelude::*;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, env, fs, io::Read, path::Path};

const AUTH: [&str; 4] = [
    "ANTHROPIC_BASE_URL",
    "ANTHROPIC_AUTH_TOKEN",
    "ANTHROPIC_API_KEY",
    "CLAUDE_CODE_OAUTH_TOKEN",
];
const MODELS: [&str; 5] = [
    "ANTHROPIC_MODEL",
    "ANTHROPIC_DEFAULT_OPUS_MODEL",
    "ANTHROPIC_DEFAULT_SONNET_MODEL",
    "ANTHROPIC_DEFAULT_HAIKU_MODEL",
    "ANTHROPIC_DEFAULT_FABLE_MODEL",
];
const INVALID: &str = "无法读取 Claude Code 用户配置，请检查 settings.json 的格式和权限。";

// Safe mode skips user settings. Only restore the connection and model aliases
// to the CLI process, never project settings, hooks or arbitrary environment.
#[derive(Default)]
pub(crate) struct Settings(BTreeMap<&'static str, String>);

impl Settings {
    pub(crate) fn load(home: &Path) -> Result<Self> {
        let file = home.join("settings.json");
        let settings = match fs::metadata(&file) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Value::Null,
            Ok(meta) if meta.is_file() => {
                let mut bytes = Vec::new();
                fs::File::open(file)
                    .and_then(|f| f.take(super::FRAME as u64 + 1).read_to_end(&mut bytes))
                    .map_err(|_| INVALID)?;
                if bytes.len() > super::FRAME {
                    return Err(INVALID.into());
                }
                serde_json::from_slice(&bytes).map_err(|_| INVALID)?
            }
            _ => return Err(INVALID.into()),
        };
        Self::resolve(&settings["env"], |key| env::var(key).ok())
    }

    fn resolve(file: &Value, inherited: impl Fn(&str) -> Option<String>) -> Result<Self> {
        if !file.is_null() && !file.is_object() {
            return Err(INVALID.into());
        }
        let mut values = BTreeMap::new();
        for key in AUTH.into_iter().chain(MODELS) {
            if let Some(value) = inherited(key).filter(|s| !s.trim().is_empty()) {
                values.insert(key, value);
            }
        }
        // A credential must never be paired with an endpoint from another source.
        let inherited_connection = AUTH.iter().any(|key| values.contains_key(key));
        for key in AUTH
            .into_iter()
            .filter(|_| !inherited_connection)
            .chain(MODELS)
        {
            if values.contains_key(key) || file[key].is_null() {
                continue;
            }
            let value = file[key]
                .as_str()
                .filter(|s| !s.contains('\0'))
                .ok_or(INVALID)?;
            if !value.trim().is_empty() {
                values.insert(key, value.to_owned());
            }
        }
        Ok(Self(values))
    }

    pub(super) fn apply(&self, process: &mut tokio::process::Command) {
        process.envs(&self.0);
    }

    // Keep credentials and raw endpoint URLs out of persistent model catalogs.
    pub(crate) fn cache_tag(&self) -> String {
        let mut hash = Sha256::new();
        for key in ["ANTHROPIC_BASE_URL"].into_iter().chain(MODELS) {
            if let Some(value) = self.0.get(key) {
                hash.update(key);
                hash.update([0]);
                hash.update(value);
                hash.update([0]);
            }
        }
        format!(
            "claude-env-v2:{}",
            BASE64_URL_SAFE_NO_PAD.encode(hash.finalize())
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn claude_settings_keep_credentials_and_endpoint_together() {
        let file = json!({
            "ANTHROPIC_BASE_URL": "https://example.invalid",
            "ANTHROPIC_AUTH_TOKEN": "fixture",
            "ANTHROPIC_MODEL": "configured",
            "ANTHROPIC_DEFAULT_SONNET_MODEL": "sonnet",
            "NODE_OPTIONS": "blocked",
            "CLAUDE_CONFIG_DIR": "blocked",
            "PATH": "blocked"
        });
        let from_file = Settings::resolve(&file, |_| None).unwrap();
        assert_eq!(from_file.0.len(), 4);
        let process = Settings::resolve(&file, |k| match k {
            "ANTHROPIC_API_KEY" => Some("explicit".into()),
            "ANTHROPIC_MODEL" => Some("preferred".into()),
            _ => None,
        })
        .unwrap();
        assert_eq!(process.0["ANTHROPIC_MODEL"], "preferred");
        assert_eq!(process.0["ANTHROPIC_API_KEY"], "explicit");
        assert!(!process.0.contains_key("ANTHROPIC_BASE_URL"));
        assert!(!process.0.contains_key("ANTHROPIC_AUTH_TOKEN"));
        let other = Settings::resolve(&file, |k| {
            (k == "ANTHROPIC_BASE_URL").then(|| "https://other.invalid".into())
        })
        .unwrap();
        assert!(!other.0.contains_key("ANTHROPIC_AUTH_TOKEN"));
        assert_ne!(other.cache_tag(), from_file.cache_tag());
    }

    #[test]
    fn claude_catalog_scope_tracks_models_but_never_credentials() {
        let mut file = json!({"ANTHROPIC_API_KEY":"first","ANTHROPIC_DEFAULT_OPUS_MODEL":"one"});
        let tag = |v: &Value| Settings::resolve(v, |_| None).unwrap().cache_tag();
        let first = tag(&file);
        // Drop lists cached before the verified 5.5 image models were added.
        assert!(first.starts_with("claude-env-v2:"));
        file["ANTHROPIC_API_KEY"] = json!("second");
        assert_eq!(tag(&file), first);
        file["ANTHROPIC_DEFAULT_OPUS_MODEL"] = json!("two");
        assert_ne!(tag(&file), first);
    }

    #[test]
    fn claude_settings_allow_missing_files_and_report_invalid_data_without_contents() {
        let dir = env::temp_dir().join(format!("kavo-claude-settings-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        assert!(Settings::load(&dir).is_ok());
        for data in [
            "{\"env\":\"private".into(),
            "x".repeat(super::super::FRAME + 1),
        ] {
            fs::write(dir.join("settings.json"), data).unwrap();
            assert_eq!(Settings::load(&dir).err().as_deref(), Some(INVALID));
        }
        fs::remove_dir_all(dir).unwrap();
    }
}
