// NSH loads the native module without cfg(test), even for headless tests.
use std::{
    env, fs,
    io::Write,
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
};

static HEADLESS: AtomicBool = AtomicBool::new(cfg!(test));

pub(super) struct Headless;

impl nsh_core::fake::Fake for Headless {
    fn install(&self) {
        HEADLESS.store(true, Ordering::Relaxed);
    }

    fn call(&self, method: &str, args: &[serde_json::Value]) -> Result<serde_json::Value, String> {
        if method != "finishAcpCancel"
            || !args.is_empty()
            || !crate::store::LocalStore::is_test_store()
        {
            return Err("Unsupported test command".into());
        }
        let pending = crate::store::data_directory()?.join("opencode/cancel-pending");
        fs::remove_file(pending).map_err(|e| format!("No pending ACP cancellation: {e}"))?;
        Ok(serde_json::Value::Null)
    }
}

pub(super) fn active() -> bool {
    HEADLESS.load(Ordering::Relaxed) || env::var_os("KAVO_LAUNCH_LOG").is_some()
}

#[cfg(test)]
static TEMP_PEERS: std::sync::Mutex<Vec<std::path::PathBuf>> = std::sync::Mutex::new(Vec::new());

#[cfg(test)]
pub(super) fn register_peer(path: &Path) {
    TEMP_PEERS
        .lock()
        .unwrap()
        .push(path.canonicalize().unwrap());
}

fn fixtures() -> std::path::PathBuf {
    #[cfg(test)]
    let tests = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests");
    #[cfg(not(test))]
    let tests = Path::new("tests");
    tests.to_path_buf()
}

// Source resolution also happens for offline cache reads. Only count a launch.
pub(super) fn default_cli() -> Result<std::path::PathBuf, String> {
    let path = fixtures()
        .canonicalize()
        .map_err(|e| e.to_string())?
        .join("no-launch.sh");
    check(path.to_str().ok_or("Invalid fixture path")?)?;
    Ok(path)
}

fn fixture(path: &Path) -> bool {
    #[cfg(test)]
    if TEMP_PEERS.lock().unwrap().iter().any(|p| p == path) {
        return true;
    }
    fixtures().canonicalize().is_ok_and(|dir| {
        ["app-server.sh", "acp.py", "claude.py", "no-launch.sh"]
            .iter()
            .any(|name| dir.join(name) == path)
    })
}

// Reject bare names before PATH, home or bundled app discovery. Check canonical
// paths too, since a restored binding can bypass name lookup entirely.
pub(super) fn check(command: &str) -> Result<(), String> {
    if !active() {
        return Ok(());
    }
    let path = Path::new(command);
    if path.is_absolute() && path.canonicalize().is_ok_and(|p| fixture(&p)) {
        return Ok(());
    }
    if let Some(log) = env::var_os("KAVO_LAUNCH_LOG") {
        fs::OpenOptions::new()
            .append(true)
            .open(log)
            .and_then(|mut f| f.write_all(b"unexpected\n"))
            .expect("record blocked CLI");
    }
    Err("Tests may only launch local CLI fixtures".into())
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::process::{Command, Stdio};

    #[test]
    fn acp_fixture_initializes_over_stdio() {
        let peer = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/acp.py");
        check(peer.to_str().unwrap()).unwrap();
        let mut child = Command::new(peer)
            .arg("acp")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        writeln!(
            child.stdin.take().unwrap(),
            "{}",
            serde_json::json!({
                "jsonrpc":"2.0", "id":1, "method":"initialize",
                "params":{"protocolVersion":1, "clientCapabilities":{}}
            })
        )
        .unwrap();
        let output = child.wait_with_output().unwrap();
        assert!(output.status.success());
        let frame: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
        assert_eq!(frame["id"], 1);
        assert_eq!(frame["result"]["protocolVersion"], 1);
    }

    #[test]
    fn automatic_lookup_and_explicit_installs_are_blocked() {
        // A child run keeps intentional failures out of the suite's launch counts.
        if env::var_os("KAVO_ISOLATION_PROBE").is_some() {
            let default = crate::codex::executable("codex").unwrap();
            assert_eq!(default, default_cli().unwrap());
            assert!(!Command::new(default).status().unwrap().success());
            assert!(check("opencode").is_err());
            let fallback = env::home_dir().unwrap().join(".local/bin/codex");
            assert!(crate::codex::executable(fallback.to_str().unwrap()).is_err());
            assert!(crate::store::data_directory().is_err());
            return;
        }
        let root = env::temp_dir().join(format!("kavo-isolation-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let local = root.join(".local/bin");
        fs::create_dir_all(&local).unwrap();
        fs::write(local.join("codex"), "").unwrap();
        let log = root.join("starts");
        fs::write(&log, "").unwrap();
        let result = Command::new(env::current_exe().unwrap())
            .args([
                "--exact",
                "isolation::tests::automatic_lookup_and_explicit_installs_are_blocked",
            ])
            .env("KAVO_ISOLATION_PROBE", "1")
            .env("KAVO_LAUNCH_LOG", &log)
            .env("KAVO_DATA_DIR", root.join("existing-user-library"))
            .env("PATH", "")
            .env("HOME", &root)
            .output()
            .unwrap();
        let counts = fs::read_to_string(log).unwrap();
        fs::remove_dir_all(root).unwrap();
        assert!(result.status.success());
        assert_eq!(counts, "unexpected\n".repeat(3));
    }
}
