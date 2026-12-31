use serde_json::Value;
use std::time::Duration;
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    process::{Child, ChildStdin, ChildStdout, Command},
    time::timeout,
};

pub(crate) const PROMPT_LIMIT: usize = 1 << 20;

pub(crate) struct Pipe {
    child: Child,
    input: ChildStdin,
    out: BufReader<ChildStdout>,
    frame: Vec<u8>,
    limit: usize,
}

impl Pipe {
    pub(crate) fn open(command: &mut Command, limit: usize) -> Result<Self, String> {
        let mut child = command
            .spawn()
            .map_err(|_| "无法启动 CLI，请检查路径和执行权限。")?;
        Ok(Self {
            input: child.stdin.take().ok_or("无法打开 CLI 输入。")?,
            out: BufReader::new(child.stdout.take().ok_or("无法打开 CLI 输出。")?),
            child,
            frame: Vec::new(),
            limit,
        })
    }

    pub(crate) async fn close(mut self) {
        drop(self.input);
        if timeout(Duration::from_secs(1), self.child.wait())
            .await
            .is_err()
        {
            let _ = self.child.kill().await;
        }
    }

    pub(crate) async fn write(&mut self, msg: Value) -> Result<(), String> {
        let mut bytes = serde_json::to_vec(&msg).map_err(|_| "请求格式无效。")?;
        if bytes.len() > self.limit {
            return Err("请求超过 CLI 消息上限。".into());
        }
        bytes.push(b'\n');
        timeout(Duration::from_secs(2), self.input.write_all(&bytes))
            .await
            .map_err(|_| "CLI 写入超时。")?
            .map_err(|_| "CLI 连接已断开。".into())
    }

    pub(crate) async fn read(&mut self) -> Result<Value, String> {
        let left = self.limit + 1 - self.frame.len();
        let n = (&mut self.out)
            .take(left as u64)
            .read_until(b'\n', &mut self.frame)
            .await
            .map_err(|_| "CLI 连接已断开。")?;
        if n == 0 {
            return Err("CLI 连接已断开。".into());
        }
        if !self.frame.ends_with(b"\n") {
            return Err("CLI 消息超过上限。".into());
        }
        let msg = serde_json::from_slice(&self.frame).map_err(|_| "CLI 消息格式无效。")?;
        self.frame.clear();
        Ok(msg)
    }
}

pub(crate) async fn output(mut c: Command, limit: usize) -> Result<Vec<u8>, String> {
    timeout(Duration::from_secs(20), async {
        let mut child = c
            .spawn()
            .map_err(|_| "找不到 OpenCode，请在设置的提供商中指定 CLI 绝对路径。")?;
        let mut bytes = Vec::new();
        child
            .stdout
            .take()
            .ok_or("CLI 连接已断开。")?
            .take(limit as u64 + 1)
            .read_to_end(&mut bytes)
            .await
            .map_err(|_| "CLI 连接已断开。")?;
        if bytes.len() > limit {
            return Err("OpenCode 输出过大，请缩小模型范围。".into());
        }
        if !child
            .wait()
            .await
            .map_err(|_| "CLI 连接已断开。")?
            .success()
        {
            return Err("OpenCode 命令失败，请检查 CLI 配置和登录。".into());
        }
        Ok(bytes)
    })
    .await
    .map_err(|_| "OpenCode 启动超时。")?
}
