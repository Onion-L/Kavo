mod pty;

use nsh_core::prelude::*;
use std::{
    io,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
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
}

fn size(rows: i32, cols: i32) -> (u16, u16) {
    (rows.clamp(1, 256) as u16, cols.clamp(1, 512) as u16)
}

// Keep up to three bytes of a split character for the next PTY read. Invalid
// bytes from programs using other encodings become replacement characters.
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
    fn run(self, cwd: &str, identity: &str, rows: i32, cols: i32) -> io::Result<String> {
        let (rows, cols) = size(rows, cols);
        let mut shell = pty::Pty::start(cwd, identity, rows, cols, &self.stop)?;
        let mut buf = [0; 16384];
        let mut pending = Vec::new();
        let mut input = Vec::new();
        let mut wait = Duration::ZERO;
        while !self.stop.load(Ordering::Acquire) && !self.outgoing.is_closed() {
            // Do not dequeue more input until the PTY accepts the previous
            // write. Stopping bypasses both queues, even with a slow consumer.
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
                return Ok(status
                    .code()
                    .map_or_else(|| "进程已结束".into(), |c| format!("退出码 {c}")));
            }
        }
        Ok("已结束".into())
    }
}

/// A single-use PTY. Only an explicit user action can launch it.
#[class]
pub struct LocalTerminal {
    cwd: String,
    identity: String,
    sender: SyncSender<Operation>,
    incoming: Option<Receiver<Operation>>,
    stop: Arc<AtomicBool>,
}

impl LocalTerminal {
    fn send(&self, op: Operation) -> bool {
        !self.stop.load(Ordering::Acquire) && self.sender.try_send(op).is_ok()
    }
}

#[class]
impl LocalTerminal {
    /// Records the canonical working directory without starting a shell.
    pub fn new(cwd: String, identity: String) -> Self {
        // Layout may report the first size before the async run() is polled.
        let (sender, incoming) = mpsc::sync_channel(32);
        Self {
            cwd,
            identity,
            sender,
            incoming: Some(incoming),
            stop: Arc::new(AtomicBool::new(false)),
        }
    }

    /// Launch once and forward output in order until the shell is reaped.
    pub async fn run(
        this: Instance<Self>,
        rows: i32,
        cols: i32,
        on_data: Callback<String>,
    ) -> Result<String, String> {
        let (outgoing, mut updates) = output::channel(4);
        let (done, status) = oneshot::channel();
        let (cwd, identity, stop, incoming) = this.with_mut(|s| {
            if s.stop.load(Ordering::Acquire) {
                return Err("该终端无法再次启动。");
            }
            let incoming = s.incoming.take().ok_or("该终端无法再次启动。")?;
            Ok((s.cwd.clone(), s.identity.clone(), s.stop.clone(), incoming))
        })?;
        let worker = Worker {
            incoming,
            outgoing,
            stop: stop.clone(),
        };
        std::thread::Builder::new()
            .name("kavo-terminal".into())
            .spawn(move || {
                let _ = done.send(worker.run(&cwd, &identity, rows, cols));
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

    /// Queue a keyboard or paste event. A rejected event was not queued.
    pub fn input(&self, text: String) -> bool {
        text.len() <= 16384 && self.send(Operation::Input(text))
    }

    /// Notify the PTY of the measured cell dimensions.
    pub fn resize(&self, rows: i32, cols: i32) -> bool {
        self.send(Operation::Resize(rows, cols))
    }

    /// Interrupt launch or request shutdown even when input is backlogged.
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
        };
        let (done, status) = mpsc::channel();
        let thread = std::thread::spawn(move || {
            let _ = done.send(worker.run(dir.to_str().unwrap(), &identity, 10, 60));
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
            "已结束"
        );
        thread.join().unwrap();
    }
}
