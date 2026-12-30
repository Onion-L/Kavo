use crate::{isolation, projects};
use std::{
    env,
    fs::{File, OpenOptions},
    io::{self, Read, Write},
    os::{
        fd::{AsRawFd, FromRawFd},
        unix::{
            fs::{MetadataExt, OpenOptionsExt},
            process::CommandExt,
        },
    },
    path::Path,
    process::{Child, Command, ExitStatus},
    ptr,
    sync::atomic::{AtomicBool, Ordering},
    thread,
    time::Duration,
};

fn shell() -> Command {
    if isolation::active() {
        let mut peer = Command::new("/bin/sh");
        peer.env_clear().args([
            "-c",
            r#"
            printf 'PTY ready\n'
            while IFS= read -r line; do
                case "$line" in
                    exit) exit 0 ;;
                    *) printf 'received [%s]\n' "$line" ;;
                esac
            done
        "#,
        ]);
        return peer;
    }
    let path = env::var_os("SHELL")
        .filter(|path| Path::new(path).is_absolute())
        .unwrap_or_else(|| {
            if cfg!(target_os = "macos") {
                "/bin/zsh"
            } else {
                "/bin/sh"
            }
            .into()
        });
    let mut command = Command::new(path);
    command.args(["-l", "-i"]);
    command
}

fn action_command(text: &str) -> Command {
    let mut command = Command::new("/bin/sh");
    let mut paths: Vec<_> = env::split_paths(&env::var_os("PATH").unwrap_or_default())
        .filter(|path| path.is_absolute())
        .collect();
    if let Some(home) = env::home_dir() {
        paths.extend([
            home.join(".bun/bin"),
            home.join(".cargo/bin"),
            home.join(".local/bin"),
        ]);
    }
    paths.extend([
        "/opt/homebrew/bin".into(),
        "/usr/local/bin".into(),
        "/usr/bin".into(),
        "/bin".into(),
    ]);
    if let Ok(path) = env::join_paths(paths) {
        command.env("PATH", path);
    }
    command.args(["-c", text]);
    command
}

fn size(rows: u16, cols: u16) -> libc::winsize {
    libc::winsize {
        ws_row: rows,
        ws_col: cols,
        ws_xpixel: 0,
        ws_ypixel: 0,
    }
}

fn checked(rc: libc::c_int) -> io::Result<()> {
    if rc < 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}

fn pair(rows: u16, cols: u16) -> io::Result<(File, File)> {
    let (mut master, mut slave) = (-1, -1);
    unsafe {
        checked(libc::openpty(
            &mut master,
            &mut slave,
            ptr::null_mut(),
            ptr::null_mut(),
            &mut size(rows, cols),
        ))?;
        let files = (File::from_raw_fd(master), File::from_raw_fd(slave));
        for fd in [master, slave] {
            checked(libc::fcntl(fd, libc::F_SETFD, libc::FD_CLOEXEC))?;
        }
        checked(libc::fcntl(master, libc::F_SETFL, libc::O_NONBLOCK))?;
        Ok(files)
    }
}

pub(super) struct Pty {
    file: Option<File>,
    child: Child,
}

impl Pty {
    pub(super) fn id(&self) -> u32 {
        self.child.id()
    }

    pub(super) fn action(
        text: &str,
        cwd: &str,
        identity: &str,
        rows: u16,
        cols: u16,
        stop: &AtomicBool,
    ) -> io::Result<Self> {
        let command = if isolation::active() {
            let mut peer = Command::new("/bin/sh");
            peer.env_clear().args([
                "-c",
                r#"printf 'action [%s]\n' "$1"; case "$1" in false) exit 1 ;; wait) read -r line ;; esac"#,
                "test-action",
                text,
            ]);
            peer
        } else {
            action_command(text)
        };
        Self::spawn(command, cwd, identity, rows, cols, stop)
    }

    pub(super) fn start(
        cwd: &str,
        identity: &str,
        rows: u16,
        cols: u16,
        stop: &AtomicBool,
    ) -> io::Result<Self> {
        Self::spawn(shell(), cwd, identity, rows, cols, stop)
    }

    fn spawn(
        mut command: Command,
        cwd: &str,
        identity: &str,
        rows: u16,
        cols: u16,
        stop: &AtomicBool,
    ) -> io::Result<Self> {
        let root = projects::verify(cwd, identity).map_err(io::Error::other)?;
        let dir = OpenOptions::new()
            .read(true)
            .custom_flags(libc::O_DIRECTORY | libc::O_NOFOLLOW)
            .open(&root)?;
        let info = dir.metadata()?;
        if format!("{}:{}", info.dev(), info.ino())
            != identity.strip_prefix("solo:").unwrap_or(identity)
        {
            return Err(io::Error::other("原项目目录已被替换。"));
        }
        let (file, slave) = pair(rows, cols)?;
        command
            .env("PWD", &root)
            .env("TERM", "xterm-256color")
            .stdin(slave.try_clone()?)
            .stdout(slave.try_clone()?)
            .stderr(slave);
        unsafe {
            command.pre_exec(move || {
                checked(libc::fchdir(dir.as_raw_fd()))?;
                checked(libc::setsid())?;
                checked(libc::ioctl(0, libc::TIOCSCTTY as _, 0))
            });
        }
        if stop.load(Ordering::Acquire) {
            return Err(io::Error::other("已取消启动终端。"));
        }
        let child = command.spawn()?;
        Ok(Self {
            file: Some(file),
            child,
        })
    }

    pub(super) fn resize(&self, rows: u16, cols: u16) -> io::Result<()> {
        unsafe {
            checked(libc::ioctl(
                self.file.as_ref().unwrap().as_raw_fd(),
                libc::TIOCSWINSZ as _,
                &size(rows, cols),
            ))
        }
    }

    pub(super) fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        match self.file.as_mut().unwrap().read(buf) {
            Err(e)
                if e.kind() == io::ErrorKind::WouldBlock || e.raw_os_error() == Some(libc::EIO) =>
            {
                Ok(0)
            }
            result => result,
        }
    }

    pub(super) fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        match self.file.as_mut().unwrap().write(bytes) {
            Err(e) if e.kind() == io::ErrorKind::WouldBlock => Ok(0),
            result => result,
        }
    }

    pub(super) fn status(&mut self) -> io::Result<Option<ExitStatus>> {
        self.child.try_wait()
    }
}

impl Drop for Pty {
    fn drop(&mut self) {
        if !matches!(self.child.try_wait(), Ok(None)) {
            return;
        }
        let shell = self.child.id() as i32;
        let group = unsafe { libc::tcgetpgrp(self.file.as_ref().unwrap().as_raw_fd()) };
        let owns_job = || group > 1 && group != shell && unsafe { libc::getsid(group) == shell };
        unsafe {
            if owns_job() {
                libc::killpg(group, libc::SIGHUP);
            }
            libc::killpg(shell, libc::SIGHUP);
        }
        drop(self.file.take());
        for _ in 0..15 {
            if !matches!(self.child.try_wait(), Ok(None)) && !owns_job() {
                return;
            }
            thread::sleep(Duration::from_millis(10));
        }
        if owns_job() {
            unsafe {
                libc::killpg(group, libc::SIGKILL);
            }
        }
        if matches!(self.child.try_wait(), Ok(None)) {
            unsafe { libc::killpg(shell, libc::SIGKILL) };
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, path::PathBuf, time::Instant};

    struct Root {
        dir: PathBuf,
        identity: String,
    }
    impl Root {
        fn new(name: &str) -> Self {
            let dir = env::temp_dir()
                .canonicalize()
                .unwrap()
                .join(format!("kavo pty {name} {}", std::process::id()));
            fs::create_dir(&dir).unwrap();
            let meta = dir.metadata().unwrap();
            Self {
                dir,
                identity: format!("{}:{}", meta.dev(), meta.ino()),
            }
        }

        fn interactive(&self) -> Pty {
            let mut command = Command::new("/bin/sh");
            command
                .env_clear()
                .arg("-i")
                .env("HOME", self.path())
                .env("PS1", "shell> ");
            let mut pty = Pty::spawn(
                command,
                self.path(),
                &self.identity,
                12,
                92,
                &AtomicBool::new(false),
            )
            .unwrap();
            until(&mut pty, "shell> ");
            pty
        }

        fn path(&self) -> &str {
            self.dir.to_str().unwrap()
        }
    }
    impl Drop for Root {
        fn drop(&mut self) {
            fs::remove_dir_all(&self.dir).unwrap();
        }
    }

    fn until(shell: &mut Pty, marker: &str) -> String {
        let start = Instant::now();
        let mut out = String::new();
        while !out.contains(marker) && start.elapsed() < Duration::from_secs(4) {
            let mut buf = [0; 1024];
            let n = shell.read(&mut buf).unwrap();
            out.push_str(&String::from_utf8_lossy(&buf[..n]));
            thread::sleep(Duration::from_millis(5));
        }
        assert!(out.contains(marker), "missing {marker:?}: {out:?}");
        out
    }

    #[test]
    #[ignore = "run with bun run perf:score"]
    fn perf_score_terminal() {
        let root = Root::new("score");
        for _ in 0..23 {
            let start = Instant::now();
            let mut terminal = root.interactive();
            println!("KAVO_PERF terminal {}", start.elapsed().as_secs_f64() * 1000.0);
            terminal.write(b"exit 0\r").unwrap();
            let deadline = Instant::now() + Duration::from_secs(3);
            loop {
                terminal.read(&mut [0; 1024]).unwrap();
                if let Some(status) = terminal.status().unwrap() {
                    assert!(status.success());
                    break;
                }
                assert!(Instant::now() < deadline);
                thread::sleep(Duration::from_millis(5));
            }
        }
    }

    #[test]
    fn environment_action_uses_a_dedicated_tty_and_reports_the_actual_exit_code() {
        let root = Root::new("environment");
        let mut command =
            action_command("test -t 0 && test -t 1 && pwd && printf 'complete\\n'; exit 17");
        command.env_clear().env("PATH", "/usr/bin:/bin");
        let mut action = Pty::spawn(
            command,
            root.path(),
            &root.identity,
            12,
            92,
            &AtomicBool::new(false),
        )
        .unwrap();
        assert!(until(&mut action, "complete").contains(root.path()));
        assert_eq!(action.child.wait().unwrap().code(), Some(17));
    }

    #[test]
    fn shell_has_a_real_tty_pinned_cwd_and_job_control() {
        let root = Root::new("interactive");
        let mut pty = root.interactive();
        pty.resize(20, 75).unwrap();
        pty.write(b"test -t 0 && test -t 1 && pwd && stty size\r")
            .unwrap();
        let out = until(&mut pty, "20 75");
        assert!(out.contains(root.path()), "{out:?}");
        pty.write(b"sh -c 'echo running $0; exec sleep 5' job\r")
            .unwrap();
        until(&mut pty, "running job");
        pty.write(b"\x03").unwrap();
        until(&mut pty, "shell> ");
        pty.write(b"exit 17\r").unwrap();
        let start = Instant::now();
        loop {
            pty.read(&mut [0; 1024]).unwrap();
            if let Some(status) = pty.status().unwrap() {
                assert_eq!(status.code(), Some(17));
                break;
            }
            assert!(start.elapsed() < Duration::from_secs(3));
            thread::sleep(Duration::from_millis(5));
        }
    }

    #[test]
    fn split_shells_resize_and_close_independently_with_pending_output() {
        let root = Root::new("split");
        let mut panes: Vec<_> = (0..4).map(|_| root.interactive()).collect();
        let pids: Vec<_> = panes.iter().map(|p| p.child.id() as i32).collect();
        for (i, pane) in panes.iter_mut().enumerate() {
            pane.resize(10 + i as u16, 75).unwrap();
            pane.write(b"stty size\r").unwrap();
        }
        for (i, pane) in panes.iter_mut().enumerate() {
            until(pane, &format!("{} 75", 10 + i));
        }
        for pane in &mut panes[1..] {
            pane.write(b"while :; do echo 0123456789abcdef0123456789abcdef; done\r")
                .unwrap();
            until(pane, "0123456789abcdef0123456789abcdef\r\n0123");
        }
        let start = Instant::now();
        panes.truncate(1);
        assert!(start.elapsed() < Duration::from_secs(2));
        panes[0].write(b"echo still-$$\r").unwrap();
        until(&mut panes[0], &format!("still-{}", pids[0]));
        drop(panes);
        for pid in pids {
            assert_eq!(unsafe { libc::kill(pid, 0) }, -1);
            assert_eq!(io::Error::last_os_error().raw_os_error(), Some(libc::ESRCH));
        }
    }

    #[test]
    fn closing_reaps_a_foreground_job_that_ignores_hangup() {
        let root = Root::new("foreground");
        let mut pty = root.interactive();
        pty.write(b"sh -c 'trap \"\" HUP; echo pid-$$ ready-$0; exec sleep 5' fg\r")
            .unwrap();
        let text = until(&mut pty, "ready-fg");
        let id: i32 = text
            .split("pid-")
            .last()
            .unwrap()
            .split_whitespace()
            .next()
            .unwrap()
            .parse()
            .unwrap();
        assert_eq!(unsafe { libc::getsid(id) }, pty.child.id() as i32);
        assert_eq!(
            unsafe { libc::tcgetpgrp(pty.file.as_ref().unwrap().as_raw_fd()) },
            id
        );
        drop(pty);
        for _ in 0..50 {
            if unsafe { libc::kill(id, 0) } == -1 {
                return;
            }
            thread::sleep(Duration::from_millis(10));
        }
        panic!("foreground job outlived the PTY");
    }

    #[test]
    fn invalid_or_cancelled_launches_never_spawn_and_drop_reaps_shell() {
        let root = Root::new("stale");
        let stop = AtomicBool::new(true);
        assert!(Pty::start(root.path(), &root.identity, 10, 80, &stop).is_err());
        stop.store(false, Ordering::Release);
        assert!(Pty::start(root.path(), "stale", 10, 80, &stop).is_err());
        let mut pty = Pty::start(root.path(), &root.identity, 10, 80, &stop).unwrap();
        until(&mut pty, "PTY ready");
        let id = pty.child.id();
        drop(pty);
        assert_eq!(unsafe { libc::kill(id as i32, 0) }, -1);
    }
}
