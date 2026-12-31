use super::{Connection, INVALID, Result, idle};
use crate::{
    Harness,
    agents::CANCELLED,
    codex::{self, Request},
    store,
};
use std::{
    path::Path,
    sync::{Arc, OnceLock},
    time::Duration,
};
use tokio::{
    sync::oneshot,
    time::{Instant, sleep_until},
};

const IDLE_TIMEOUT: Duration = Duration::from_secs(10);
const SHARED_IDLE_LIMITS: [(u64, u64); 2] = [(1, 512 * 1024 * 1024), (3, 480_000_000)];
const SHARED_ACTIVE_BUDGET: u64 = 800_000_000;
const MAX_SWITCHES: u8 = 24;

async fn expiry(pid: Option<u32>, shared: bool, timeout: Duration) {
    let start = Instant::now();
    let deadline = start + timeout;
    if shared {
        for (seconds, budget) in SHARED_IDLE_LIMITS {
            let check = start + Duration::from_secs(seconds);
            if check >= deadline {
                break;
            }
            sleep_until(check).await;
            if idle::footprint(pid).is_none_or(|bytes| bytes > budget) {
                return;
            }
        }
    }
    sleep_until(deadline).await;
}

struct IdlePeer {
    conn: Connection,
    source: String,
    session: String,
    binding: String,
    thread: String,
    mode: crate::Mode,
    switches: u8,
    cwd: String,
}

impl IdlePeer {
    async fn next(
        idle: &mut Option<Self>,
        mut rx: oneshot::Receiver<Box<Job>>,
        disconnected: oneshot::Receiver<()>,
        timeout: Duration,
    ) -> Option<Box<Job>> {
        let peer = idle.as_mut()?;
        let pid = peer.conn.child.id();
        tokio::select! {
            biased;
            _ = peer.conn.child.wait() => {}
            job = &mut rx => {
                if let Ok(job) = job {
                    return Some(job);
                }
            }
            _ = disconnected => {}
            _ = expiry(pid, peer.switches != 0, timeout) => {}
        }
        rx.close();
        if let Some(peer) = idle.take() {
            peer.conn.close().await;
        }
        rx.try_recv().ok()
    }

    async fn prepare(&mut self, d: &crate::projects::Dispatch, source: &str) -> bool {
        if self.mode != d.mode
            || self.source != source
            || d.thread_id.is_empty()
            || !matches!(self.conn.child.try_wait(), Ok(None))
        {
            return false;
        }
        if self.session == d.session_id {
            return self.binding == d.binding_id && self.thread == d.thread_id;
        }
        if self.thread == d.thread_id
            || self.switches >= MAX_SWITCHES
            || idle::footprint(self.conn.child.id())
                .is_some_and(|bytes| bytes > SHARED_ACTIVE_BUDGET)
        {
            return false;
        }
        if !self.conn.release(&self.cwd).await {
            return false;
        }
        self.switches += 1;
        self.session.clone_from(&d.session_id);
        self.binding.clone_from(&d.binding_id);
        true
    }
}

pub(super) struct Job {
    req: Request,
    cwd: String,
    command: String,
    pinned: Arc<OnceLock<String>>,
    disconnected: oneshot::Receiver<()>,
}

#[derive(Default)]
pub(crate) struct Worker {
    owner: Option<oneshot::Sender<()>>,
    pinned: Arc<OnceLock<String>>,
}

impl Worker {
    pub(crate) fn send(&mut self, cwd: &str, command: &str, req: Request) -> Result<()> {
        let (owner, disconnected) = oneshot::channel();
        let resume = req
            .dispatch
            .as_ref()
            .is_some_and(|d| !d.thread_id.is_empty());
        let job = Box::new(Job {
            req,
            cwd: cwd.to_owned(),
            command: command.to_owned(),
            pinned: self.pinned.clone(),
            disconnected,
        });
        let pending = if resume { idle::claim(job) } else { Some(job) };
        if let Some(job) = pending {
            codex::run_worker(serve(job))?;
        }
        self.owner = Some(owner);
        Ok(())
    }
}

async fn serve(first: Box<Job>) {
    let mut idle = None;
    let mut next = Some(first);
    while let Some(job) = next.take() {
        let Job {
            mut req,
            cwd,
            command,
            pinned,
            disconnected,
        } = *job;
        let mut thread = pinned.get().cloned();
        let result = run_opencode(&mut req, &cwd, &command, &mut thread, &mut idle).await;
        if let Some(id) = thread {
            pinned.get_or_init(|| id.clone());
            if let Some(peer) = &mut idle {
                peer.thread = id;
            }
        }
        if result.is_err()
            && let Some(peer) = idle.take()
        {
            peer.conn.close().await;
        }
        let rx = idle.as_ref().map(|_| idle::reserve());
        req.end(result);
        if let Some(rx) = rx {
            next = IdlePeer::next(&mut idle, rx, disconnected, IDLE_TIMEOUT).await;
        }
    }
}

async fn run_opencode(
    req: &mut Request,
    cwd: &str,
    command: &str,
    thread: &mut Option<String>,
    idle: &mut Option<IdlePeer>,
) -> Result<String> {
    if req.cancellation_pending() {
        return Err(CANCELLED.into());
    }
    let (prior, fork) =
        req.verify_binding(cwd, command, thread, store::DispatchHistory::Replies)?;
    let (h, catalog) = crate::agents::verified_catalog(req, command)?;
    if let Some(point) = &fork {
        let origin = point.opencode.as_ref().ok_or(INVALID)?;
        store::verify_cli_source(
            "OpenCode",
            [&origin.session, &origin.binding, &point.thread],
            catalog.source(),
        )?;
    }
    if h != Harness::Opencode {
        return Err(INVALID.into());
    }
    let dispatch = req.dispatch.as_ref().ok_or(INVALID)?;
    if dispatch.thread_id.is_empty() {
        idle::release();
    }
    if let Some(mut peer) = idle.take() {
        if peer.prepare(dispatch, catalog.source()).await {
            peer.cwd = cwd.to_owned();
            *idle = Some(peer);
        } else {
            peer.conn.close().await;
        }
    }
    let mut peer = if let Some(peer) = idle.take() {
        peer
    } else {
        let home = store::data_directory()?.join("opencode");
        let conn = tokio::select! {
            biased;
            _=req.cancelled.recv()=>return Err(CANCELLED.into()),
            c=Connection::start(Path::new(command),&home,cwd,req.mode)=>c?,
        };
        IdlePeer {
            conn,
            source: catalog.source().to_owned(),
            session: dispatch.session_id.clone(),
            binding: dispatch.binding_id.clone(),
            mode: req.mode,
            thread: String::new(),
            switches: 0,
            cwd: cwd.to_owned(),
        }
    };
    let result = peer
        .conn
        .dispatch(req, cwd, command, thread, &catalog, (prior, fork))
        .await;
    if !req.cancellation_pending() && result.as_deref() == Ok("completed") {
        *idle = Some(peer);
    } else {
        peer.conn.close().await;
    }
    result
}

#[cfg(all(test, unix))]
#[tokio::test]
async fn idle_timeout_reaps_the_peer_and_retires_the_worker() {
    let home = std::env::temp_dir().join(format!("kavo idle {}", std::process::id()));
    let exe =
        crate::opencode::executable(concat!(env!("CARGO_MANIFEST_DIR"), "/../../tests/acp.py"))
            .unwrap();
    let mode = crate::Mode::ReadOnly;
    let conn = Connection::start(&exe, &home, home.to_str().unwrap(), mode)
        .await
        .unwrap();
    let pid = conn.child.id().unwrap();
    let mut idle = Some(IdlePeer {
        conn,
        mode,
        source: "source".into(),
        session: "session".into(),
        binding: "binding".into(),
        thread: "a".into(),
        switches: 0,
        cwd: home.to_string_lossy().into(),
    });
    let (tx, rx) = oneshot::channel();
    let (_owner, disconnected) = oneshot::channel();
    let next = tokio::time::timeout(
        Duration::from_secs(2),
        IdlePeer::next(&mut idle, rx, disconnected, Duration::from_millis(10)),
    )
    .await;
    assert!(matches!(next, Ok(None)));
    assert!(tx.is_closed());
    assert!(idle.is_none());
    assert!(
        !std::process::Command::new("/bin/kill")
            .args(["-0", &pid.to_string()])
            .output()
            .unwrap()
            .status
            .success()
    );
    std::fs::remove_dir_all(home).unwrap();
}
