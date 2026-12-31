use super::{MAX_FRAME, Result, executable, list_models, models};
use crate::Harness;
use rusqlite::params;
use serde_json::Value;
use std::{
    env,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, Weak},
};

pub(crate) struct Catalog {
    path: PathBuf,
    key: String,
    cli: String,
    harness: Harness,
    claude_settings: Option<crate::claude::Settings>,
}

const UNAVAILABLE: &str = "无法保存 Codex 模型列表，请检查 Kavo 数据目录。";
const RELOAD: &str = "Codex 模型列表已变更，请在设置的提供商中刷新并重新选择。";

impl Catalog {
    pub(crate) fn new(cwd: &str, command: &str, identity: &str) -> Result<Self> {
        Self::new_in(cwd, command, identity, crate::store::data_directory()?)
    }

    fn new_in(cwd: &str, command: &str, identity: &str, dir: PathBuf) -> Result<Self> {
        let cli = executable(command)?
            .canonicalize()
            .map_err(|e| e.to_string())?;
        let scope = scope(&cli, Path::new(cwd), identity);
        let key = serde_json::to_string(&(&cli, env::var_os("CODEX_HOME"), scope))
            .map_err(|e| e.to_string())?;
        Ok(Self {
            path: dir,
            harness: Harness::Codex,
            claude_settings: None,
            key,
            cli: cli.to_str().ok_or("Invalid Codex path")?.to_owned(),
        })
    }

    pub(crate) fn opencode(command: &str, identity: &str) -> Result<Self> {
        Self::opencode_in(command, identity, crate::store::data_directory()?)
    }

    fn opencode_in(command: &str, identity: &str, path: PathBuf) -> Result<Self> {
        Self::scoped(
            crate::opencode::executable(command)?,
            identity,
            path,
            Harness::Opencode,
            "opencode-pure-v1",
            crate::opencode::data_home()?,
        )
    }

    pub(crate) fn agent(h: Harness, command: &str, identity: &str) -> Result<Self> {
        if h == Harness::Opencode {
            return Self::opencode(command, identity);
        }
        let home = env::home_dir()
            .filter(|d| d.is_absolute())
            .ok_or("无法核对 CLI 主目录。")?;
        let path = crate::agents::executable(h, command)?;
        let profile = crate::agents::profile(h, &home, &path)?;
        Self::scoped(
            path,
            identity,
            crate::store::data_directory()?,
            h,
            &profile,
            home,
        )
    }

    pub(crate) fn claude(command: &str, identity: &str) -> Result<Self> {
        let home = crate::claude::data_home()?;
        let mut catalog = Self::scoped(
            crate::claude::executable(command)?,
            identity,
            crate::store::data_directory()?,
            Harness::Claude,
            "claude-restricted-v1",
            home.clone(),
        )?;
        catalog.claude_settings = Some(crate::claude::Settings::load(&home)?);
        Ok(catalog)
    }

    pub(crate) fn claude_settings(&self) -> Result<&crate::claude::Settings> {
        self.claude_settings
            .as_ref()
            .ok_or_else(|| "缺少 Claude Code 配置。".into())
    }

    fn scoped(
        cli: PathBuf,
        identity: &str,
        path: PathBuf,
        harness: Harness,
        profile: &str,
        home: PathBuf,
    ) -> Result<Self> {
        let scope = Self::project_scope(identity);
        let meta = cli.metadata().map_err(|_| "无法核对 CLI 程序。")?;
        #[cfg(unix)]
        let file = {
            use std::os::unix::fs::MetadataExt;
            (
                meta.dev(),
                meta.ino(),
                meta.mtime(),
                meta.mtime_nsec(),
                meta.len(),
            )
        };
        #[cfg(not(unix))]
        let file = (meta.modified().ok(), meta.len());
        let key = serde_json::to_string(&(profile, &cli, file, home, scope))
            .map_err(|e| e.to_string())?;
        Ok(Self {
            path,
            key,
            cli: cli.to_str().ok_or("Invalid CLI path")?.to_owned(),
            harness,
            claude_settings: None,
        })
    }

    fn project_scope(identity: &str) -> &str {
        if identity.starts_with("solo:") {
            "solo"
        } else {
            identity
        }
    }

    pub(crate) fn move_source(source: &str, from: &str, to: &str) -> Option<String> {
        let (profile, cli, file, home, scope): (String, String, Value, String, String) =
            serde_json::from_str(source).ok()?;
        if scope != Self::project_scope(from) {
            return None;
        }
        serde_json::to_string(&(profile, cli, file, home, Self::project_scope(to))).ok()
    }

    pub(crate) fn source(&self) -> &str {
        &self.key
    }

    pub(crate) fn cache_key(&self) -> String {
        if let Some(settings) = &self.claude_settings {
            format!("{}:{}", settings.cache_tag(), self.key)
        } else if self.harness == Harness::Opencode {
            format!("effort-v2:{}", self.key)
        } else {
            self.key.clone()
        }
    }

    pub(crate) fn read(&self) -> Option<String> {
        self.entry().map(|(raw, _)| raw)
    }

    fn entry(&self) -> Option<(String, Vec<Value>)> {
        let db = crate::store::model_cache(&self.path, true).ok()?;
        let raw: String = db.query_row(
            "SELECT options FROM catalogs WHERE provider=?1 AND length(CAST(options AS BLOB))<=?2",
            params![self.cache_key(), MAX_FRAME as i64], |row| row.get(0),
        ).ok()?;
        let items: Vec<Value> = serde_json::from_str(&raw).ok()?;
        (!items.is_empty() && items.iter().all(valid)).then_some((raw, items))
    }

    fn write(&self, raw: &str) -> Result<()> {
        if raw.len() > MAX_FRAME {
            return Err("model/list: catalog too large".into());
        }
        let mut db = crate::store::model_cache(&self.path, false).map_err(|_| UNAVAILABLE)?;
        let tx = db.transaction().map_err(|_| UNAVAILABLE)?;
        tx.execute_batch("CREATE TABLE IF NOT EXISTS catalogs(provider TEXT PRIMARY KEY, options TEXT NOT NULL);")
            .map_err(|_| UNAVAILABLE)?;
        tx.execute(
            "INSERT OR REPLACE INTO catalogs(provider,options) VALUES(?1,?2)",
            params![self.cache_key(), raw],
        )
        .map_err(|_| UNAVAILABLE)?;
        tx.execute("DELETE FROM catalogs WHERE rowid NOT IN (SELECT rowid FROM catalogs ORDER BY rowid DESC LIMIT 32)", [])
            .map_err(|_| UNAVAILABLE)?;
        tx.commit().map_err(|_| UNAVAILABLE.into())
    }

    pub(crate) fn check(&self, model: &str, effort: &str) -> Result<()> {
        let (_, options) = self.entry().ok_or(RELOAD)?;
        models::validate_effort(&options, model, effort).map_err(|_| RELOAD.into())
    }

    pub(crate) async fn load(&self, cwd: &str, identity: &str, refresh: bool) -> Result<String> {
        let lock = provider_lock(&self.cache_key());
        let mut shared = lock.lock().await;
        crate::projects::verify(cwd, identity)?;
        if let Some((forced, result)) = &*shared
            && (*forced || !refresh)
        {
            return result.clone();
        }
        let result = self.discover(cwd, identity, refresh).await;
        *shared = Some((refresh, result.clone()));
        result
    }

    async fn discover(&self, cwd: &str, identity: &str, refresh: bool) -> Result<String> {
        if !refresh && let Some(raw) = self.read() {
            return Ok(raw);
        }
        let (options, version) = match self.harness {
            Harness::Codex => list_models(cwd, &self.cli).await?,
            Harness::Opencode => (
                crate::opencode::list_models(cwd, Path::new(&self.cli), refresh, &self.path)
                    .await?,
                Some(crate::opencode::VERSION.to_owned()),
            ),
            Harness::Claude => (
                crate::claude::list_models(cwd, &self.cli, self.claude_settings()?).await?,
                Some(crate::claude::VERSION.to_owned()),
            ),
            Harness::Gemini => return Err("Unsupported harness".into()),
            Harness::Pi => crate::pi::list_models(Path::new(&self.cli), &self.path).await?,
            h => crate::acp::agent_models(h, Path::new(&self.cli), &self.path).await?,
        };
        crate::projects::verify(cwd, identity)?;
        let raw = serde_json::to_string(&options).map_err(|e| e.to_string())?;
        if !options.is_empty() {
            self.write(&raw).map_err(|e| {
                if self.harness == Harness::Opencode {
                    "无法保存 OpenCode 模型列表。".into()
                } else if self.harness == Harness::Claude {
                    "无法保存 Claude Code 模型列表。".into()
                } else if self.harness.extra() {
                    format!("无法保存 {} 模型列表。", self.harness.label())
                } else {
                    e
                }
            })?;
        }
        #[derive(serde::Serialize)]
        struct Discovery<'a> {
            cli: &'a str,
            version: Option<String>,
            options: Vec<Value>,
        }
        serde_json::to_string(&Discovery {
            cli: &self.cli,
            version,
            options,
        })
        .map_err(|e| e.to_string())
    }
}

fn scope<'a>(cli: &Path, cwd: &Path, identity: &'a str) -> &'a str {
    let standard = matches!(
        cli.file_name().and_then(|s| s.to_str()),
        Some("codex" | "codex.exe" | "codex.js")
    );
    if cwd
        .ancestors()
        .any(|d| d.join(".codex/config.toml").is_file() && Some(d) != env::home_dir().as_deref())
    {
        return identity;
    }
    if standard {
        ""
    } else if identity.starts_with("solo:") {
        "solo"
    } else {
        identity
    }
}

fn valid(item: &Value) -> bool {
    item["id"].as_str().is_some_and(|s| !s.is_empty())
        && item["name"].is_string()
        && item["isDefault"].is_boolean()
        && item["defaultEffort"].is_string()
        && item["efforts"].as_array().is_some_and(|levels| {
            levels
                .iter()
                .all(|e| e["id"].is_string() && e["description"].is_string())
        })
}

type Lock = tokio::sync::Mutex<Option<(bool, Result<String>)>>;
fn provider_lock(key: &str) -> Arc<Lock> {
    static LOCKS: Mutex<Vec<(String, Weak<Lock>)>> = Mutex::new(Vec::new());
    let mut locks = LOCKS.lock().unwrap_or_else(|e| e.into_inner());
    locks.retain(|(_, w)| w.strong_count() > 0);
    if let Some(lock) = locks
        .iter()
        .find(|(k, _)| k == key)
        .and_then(|(_, w)| w.upgrade())
    {
        return lock;
    }
    let lock = Arc::new(Lock::new(None));
    locks.push((key.to_owned(), Arc::downgrade(&lock)));
    lock
}

#[cfg(all(test, unix))]
#[tokio::test]
async fn provider_catalog_survives_reopen_and_only_refresh_replaces_it() {
    use std::{
        fs,
        os::unix::fs::{DirBuilderExt, MetadataExt},
    };
    let root = env::temp_dir()
        .canonicalize()
        .unwrap()
        .join(format!("kavo-catalog-{}", std::process::id()));
    fs::DirBuilder::new().mode(0o700).create(&root).unwrap();
    let executable = root.join("codex.js");
    fs::copy(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/app-server.sh"),
        &executable,
    )
    .unwrap();
    crate::isolation::register_peer(&executable);
    let provider = |path: &str, id: &str| {
        Catalog::new_in(path, executable.to_str().unwrap(), id, root.clone()).unwrap()
    };
    let folder = |name: &str| {
        let dir = root.join(name);
        fs::create_dir(&dir).unwrap();
        let meta = dir.metadata().unwrap();
        (
            dir.to_str().unwrap().to_owned(),
            format!("{}:{}", meta.dev(), meta.ino()),
        )
    };
    let (one, id) = folder("tests");
    let first = provider(&one, &id);
    assert!(first.read().is_none());
    let (other, other_id) = folder("other");
    let reopened = provider(&other, &other_id);
    let (loaded, reused) =
        tokio::join!(biased; first.load(&one,&id,false), reopened.load(&other,&other_id,false));
    let saved = loaded.unwrap();
    let live: Value = serde_json::from_str(&saved).unwrap();
    assert_eq!(live["version"], "0.180.0");
    assert_eq!(live["cli"], executable.to_str().unwrap());
    assert!(!saved.contains("local-test"));
    assert!(saved.contains("only-here"));
    assert_eq!(reused.unwrap(), saved);
    assert!(reopened.check("only-here", "high").is_ok());
    assert!(reopened.check("no-effort", "").is_ok());
    assert!(reopened.check("only-here", "invalid").is_err());
    assert!(reopened.check("hidden-model", "").is_err());
    let updated = reopened.load(&other, &other_id, true).await.unwrap();
    assert!(updated.contains("other-folder"));
    assert!(first.check("only-here", "high").is_err());
    let (empty, empty_id) = folder("no-models");
    let result = provider(&empty, &empty_id)
        .load(&empty, &empty_id, true)
        .await
        .unwrap();
    assert_eq!(
        serde_json::from_str::<Value>(&result).unwrap()["options"],
        serde_json::json!([])
    );
    let (offline, offline_id) = folder("no-login");
    assert!(
        provider(&offline, &offline_id)
            .load(&offline, &offline_id, true)
            .await
            .is_err()
    );
    let cached = provider(&one, &id).read().unwrap();
    assert_eq!(
        cached,
        provider(&one, &id).load(&one, &id, false).await.unwrap()
    );
    assert_eq!(
        serde_json::from_str::<Value>(&cached).unwrap(),
        serde_json::from_str::<Value>(&updated).unwrap()["options"]
    );
    let config = Path::new(&one).join(".codex");
    fs::create_dir(&config).unwrap();
    fs::write(config.join("config.toml"), "").unwrap();
    assert!(provider(&one, &id).read().is_none());
    fs::remove_dir_all(root).unwrap();
}

#[cfg(all(test, unix))]
#[tokio::test]
async fn acp_first_load_coalesces_and_a_failed_refresh_keeps_the_cache() {
    use std::{
        fs,
        os::unix::fs::{DirBuilderExt, MetadataExt},
    };
    let dir = env::temp_dir()
        .canonicalize()
        .unwrap()
        .join(format!("kavo-oc-cache-{}", std::process::id()));
    fs::DirBuilder::new().mode(0o700).create(&dir).unwrap();
    let cwd = dir.to_str().unwrap();
    let meta = dir.metadata().unwrap();
    let id = format!("{}:{}", meta.dev(), meta.ino());
    let cli =
        crate::opencode::executable(concat!(env!("CARGO_MANIFEST_DIR"), "/../../tests/acp.py"))
            .unwrap();
    let catalog = Catalog {
        cli: cli.to_str().unwrap().into(),
        path: dir.clone(),
        harness: Harness::Opencode,
        claude_settings: None,
        key: "isolated".into(),
    };
    let (a, b) = tokio::join!(catalog.load(cwd, &id, false), catalog.load(cwd, &id, false));
    let raw = a.unwrap();
    assert_eq!(raw, b.unwrap());
    assert_eq!(catalog.source(), "isolated");
    assert_ne!(catalog.cache_key(), catalog.source());
    let live: Value = serde_json::from_str(&raw).unwrap();
    assert_eq!(live["version"], "1.19.6");
    assert_eq!(live["cli"], cli.to_str().unwrap());
    let models = live["options"].as_array().unwrap();
    let smart = models.iter().find(|m| m["id"] == "local/smart").unwrap();
    assert_eq!(smart["defaultEffort"], "high");
    assert_eq!(smart["efforts"][0]["id"], "low");
    let (a, b) = tokio::join!(catalog.load(cwd, &id, true), catalog.load(cwd, &id, true));
    assert_eq!(a.unwrap(), raw);
    assert_eq!(b.unwrap(), raw);
    fs::write(dir.join("opencode/empty"), "").unwrap();
    let (a, b) = tokio::join!(catalog.load(cwd, &id, true), catalog.load(cwd, &id, true));
    assert!(a.is_err() && b.is_err());
    assert_eq!(
        serde_json::from_str::<Value>(&catalog.read().unwrap()).unwrap(),
        live["options"]
    );
    assert_eq!(
        fs::read_to_string(dir.join("opencode/lists")).unwrap(),
        "first\nrefresh\nrefresh\n"
    );
    fs::remove_dir_all(dir).unwrap();
}

#[cfg(all(test, unix))]
#[test]
fn acp_replacing_an_executable_at_the_same_path_changes_its_source() {
    let dir = std::env::temp_dir().join(format!("kavo-replaced-{}", std::process::id()));
    std::fs::create_dir(&dir).unwrap();
    let file = dir.join("opencode");
    std::fs::write(&file, "v1").unwrap();
    crate::isolation::register_peer(&file);
    let source = |scope| Catalog::opencode_in(file.to_str().unwrap(), scope, dir.clone()).unwrap();
    let before = source("solo:one");
    let moved = Catalog::move_source(before.source(), "solo:one", "1:2").unwrap();
    assert_eq!(moved, source("1:2").source());
    assert!(Catalog::move_source(&moved, "1:3", "1:4").is_none());
    assert_eq!(
        Catalog::move_source(&moved, "1:2", "1:4").unwrap(),
        source("1:4").source()
    );
    std::fs::rename(&file, dir.join("old")).unwrap();
    std::fs::write(&file, "v2").unwrap();
    assert_ne!(before.source(), source("solo:one").source());
    assert_ne!(moved, source("1:2").source());
    std::fs::remove_dir_all(dir).unwrap();
}
