mod ports;
mod pty;

use nsh_core::prelude::*;
use std::{
    io,
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicU32, Ordering},
        mpsc::{self, Receiver, RecvTimeoutError, SyncSender},
    },
    time::Duration,
};
use tokio::sync::{mpsc as output, oneshot};

enum Operation {
    Input(String),
    Resize(i32, i32),
}

struct Worker {
    incoming: Receiver<Operation>,
    outgoing: output::Sender<String>,
    stop: Arc<AtomicBool>,
    pid: Arc<AtomicU32>,
}

struct Action {
    command: String,
    branch: String,
    commit: String,
}

fn size(rows: i32, cols: i32) -> (u16, u16) {
    (rows.clamp(1, 256) as u16, cols.clamp(1, 512) as u16)
}

fn decode(buf: &mut Vec<u8>, eof: bool) -> String {
    let mut text = String::with_capacity(buf.len());
    let mut rest = buf.as_slice();
    for chunk in buf.utf8_chunks() {
        text.push_str(chunk.valid());
        rest = &rest[chunk.valid().len()..];
        if chunk.invalid().is_empty() {
            break;
        }
        if !eof
            && rest.len() == chunk.invalid().len()
            && std::str::from_utf8(rest).is_err_and(|e| e.error_len().is_none())
        {
            break;
        }
        text.push(char::REPLACEMENT_CHARACTER);
        rest = &rest[chunk.invalid().len()..];
    }
    buf.drain(..buf.len() - rest.len());
    text
}

impl Worker {
    fn run(
        self,
        cwd: &str,
        identity: &str,
        rows: i32,
        cols: i32,
        action: Option<Action>,
    ) -> io::Result<i32> {
        let (rows, cols) = size(rows, cols);
        let mut shell = if let Some(action) = action {
            if action.command.trim().is_empty()
                || action.command.len() > 16384
                || action.command.contains('\0')
            {
                return Err(io::Error::other("请输入有效的工作树命令。"));
            }
            crate::projects::verify_checkout(cwd, identity, &action.branch, &action.commit)
                .map_err(io::Error::other)?;
            pty::Pty::action(&action.command, cwd, identity, rows, cols, &self.stop)?
        } else {
            pty::Pty::start(cwd, identity, rows, cols, &self.stop)?
        };
        self.pid.store(shell.id(), Ordering::Release);
        let mut buf = [0; 16384];
        let mut pending = Vec::new();
        let mut input = Vec::new();
        let mut wait = Duration::ZERO;
        while !self.stop.load(Ordering::Acquire) && !self.outgoing.is_closed() {
            if input.is_empty() {
                match self.incoming.recv_timeout(wait) {
                    Ok(Operation::Input(data)) => input = data.into_bytes(),
                    Ok(Operation::Resize(rows, cols)) => {
                        let (rows, cols) = size(rows, cols);
                        shell.resize(rows, cols)?;
                    }
                    Err(RecvTimeoutError::Disconnected) => break,
                    Err(RecvTimeoutError::Timeout) => {}
                }
            } else {
                std::thread::sleep(Duration::from_millis(4));
            }
            if self.stop.load(Ordering::Acquire) {
                break;
            }
            if !input.is_empty() {
                let n = shell.write(&input)?;
                input.drain(..n);
            }
            wait = Duration::from_millis(16);
            let Ok(slot) = self.outgoing.try_reserve() else {
                continue;
            };
            let status = shell.status()?;
            let n = shell.read(&mut buf)?;
            if n > 0 {
                wait = Duration::ZERO;
                pending.extend_from_slice(&buf[..n]);
                let text = decode(&mut pending, false);
                if !text.is_empty() {
                    slot.send(text);
                }
            } else if let Some(status) = status {
                if !pending.is_empty() {
                    slot.send(decode(&mut pending, true));
                }
                return Ok(status.code().unwrap_or(-1));
            }
        }
        Ok(-1)
    }
}

#[class]
pub struct LocalTerminal {
    cwd: String,
    identity: String,
    sender: SyncSender<Operation>,
    incoming: Option<Receiver<Operation>>,
    stop: Arc<AtomicBool>,
    pid: Arc<AtomicU32>,
}

impl LocalTerminal {
    fn send(&self, op: Operation) -> bool {
        !self.stop.load(Ordering::Acquire) && self.sender.try_send(op).is_ok()
    }
}

#[class]
impl LocalTerminal {
    pub fn new(cwd: String, identity: String) -> Self {
        let (sender, incoming) = mpsc::sync_channel(32);
        Self {
            cwd,
            identity,
            sender,
            incoming: Some(incoming),
            stop: Arc::new(AtomicBool::new(false)),
            pid: Arc::new(AtomicU32::new(0)),
        }
    }

    pub async fn run(
        this: Instance<Self>,
        rows: i32,
        cols: i32,
        command: String,
        branch: String,
        commit: String,
        on_data: Callback<String>,
    ) -> Result<i32, String> {
        let action = (!command.is_empty() || !commit.is_empty()).then_some(Action {
            command,
            branch,
            commit,
        });
        let (outgoing, mut updates) = output::channel(4);
        let (done, status) = oneshot::channel();
        let (cwd, identity, stop, incoming, pid) = this.with_mut(|s| {
            if s.stop.load(Ordering::Acquire) {
                return Err("该终端无法再次启动。");
            }
            let incoming = s.incoming.take().ok_or("该终端无法再次启动。")?;
            Ok((
                s.cwd.clone(),
                s.identity.clone(),
                s.stop.clone(),
                incoming,
                s.pid.clone(),
            ))
        })?;
        let worker = Worker {
            incoming,
            outgoing,
            stop: stop.clone(),
            pid: pid.clone(),
        };
        std::thread::Builder::new()
            .name("kavo-terminal".into())
            .spawn(move || {
                let result = worker.run(&cwd, &identity, rows, cols, action);
                pid.store(0, Ordering::Release);
                let _ = done.send(result);
            })
            .map_err(|e| e.to_string())?;
        while let Some(text) = updates.recv().await {
            if on_data.call_async(text).await.is_err() {
                stop.store(true, Ordering::Release);
                break;
            }
        }
        status
            .await
            .map_err(|_| "终端连接已断开。")?
            .map_err(|e| e.to_string())
    }

    pub async fn ports(this: Instance<Self>) -> Result<Vec<i32>, String> {
        let pid = this.with_mut(|s| s.pid.clone());
        crate::projects::background(move || {
            let root = pid.load(Ordering::Acquire);
            if root == 0 {
                return Err("终端进程尚未就绪。".into());
            }
            let ports = ports::listening(root)?;
            Ok(if pid.load(Ordering::Acquire) == root {
                ports
            } else {
                vec![]
            })
        })
        .await
    }

    pub fn input(&self, text: String) -> bool {
        text.len() <= 16384 && self.send(Operation::Input(text))
    }

    pub fn resize(&self, rows: i32, cols: i32) -> bool {
        self.send(Operation::Resize(rows, cols))
    }

    pub fn stop(&self) {
        self.stop.store(true, Ordering::Release);
    }
}

impl Drop for LocalTerminal {
    fn drop(&mut self) {
        self.stop();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::MetadataExt;

    #[test]
    fn input_has_backpressure_and_stop_is_not_queued() {
        let mut terminal = LocalTerminal::new(String::new(), String::new());
        assert!(terminal.resize(24, 100));
        let incoming = terminal.incoming.take().unwrap();
        assert!(matches!(
            incoming.try_recv(),
            Ok(Operation::Resize(24, 100))
        ));
        assert!(!terminal.input("x".repeat(16385)));
        for _ in 0..32 {
            assert!(terminal.input("a".into()));
        }
        assert!(!terminal.input("b".into()));
        terminal.stop();
        assert!(!terminal.input("c".into()));
        assert!(terminal.stop.load(Ordering::Acquire));
    }

    #[test]
    fn output_preserves_split_utf8_even_after_invalid_data() {
        let mut buf = vec![255, 0xe4];
        assert_eq!(decode(&mut buf, false), "�");
        buf.extend_from_slice(&[0xb8, 0xad, 0xe6, 0x96]);
        assert_eq!(decode(&mut buf, false), "中");
        buf.extend_from_slice(&[0x87, 0x1b, 0xe4]);
        assert_eq!(decode(&mut buf, true), "文\x1b�");
        assert!(buf.is_empty());
    }

    #[test]
    fn full_output_queue_cannot_prevent_shutdown() {
        let dir = std::env::temp_dir().canonicalize().unwrap();
        let info = dir.metadata().unwrap();
        let identity = format!("{}:{}", info.dev(), info.ino());
        let (tx, incoming) = mpsc::sync_channel(32);
        let (outgoing, rx) = output::channel(1);
        let stop = Arc::new(AtomicBool::new(false));
        let worker = Worker {
            incoming,
            outgoing,
            stop: stop.clone(),
            pid: Arc::new(AtomicU32::new(0)),
        };
        let (done, status) = mpsc::channel();
        let thread = std::thread::spawn(move || {
            let _ = done.send(worker.run(dir.to_str().unwrap(), &identity, 10, 60, None));
        });
        for _ in 0..20 {
            tx.send(Operation::Input("line\r".repeat(100))).unwrap();
        }
        for _ in 0..400 {
            if rx.is_empty() {
                std::thread::sleep(Duration::from_millis(5));
            } else {
                break;
            }
        }
        assert!(!rx.is_empty());
        stop.store(true, Ordering::Release);
        assert_eq!(
            status
                .recv_timeout(Duration::from_secs(2))
                .unwrap()
                .unwrap(),
            -1
        );
        thread.join().unwrap();
    }
}
