mod codex;
mod projects;

use nsh_core::prelude::*;
use tokio::sync::mpsc;

#[native_module("kavo-native")]
fn native(registry: &mut Registry) {
    registry
        .class::<CodexSession>()
        .module::<CodexModels>()
        .module::<projects::Projects>();
}

#[derive(JsObject)]
pub struct CodexEvent {
    kind: String,
    id: String,
    text: String,
    tool: Option<ToolInfo>,
    approval: Option<ApprovalInfo>,
}

#[derive(JsObject)]
pub struct ToolInfo {
    action: String,
    target: String,
    invocation: String,
    cwd: String,
    output: String,
    state: String,
    exit_code: Option<i32>,
}

#[derive(JsObject)]
pub struct ApprovalInfo {
    item_id: String,
    title: String,
    target: String,
    cwd: String,
    reason: String,
    choices: Vec<String>,
}

/// Local model discovery for the configured Codex CLI.
#[module]
pub struct CodexModels;

#[module]
impl CodexModels {
    /// Query the configured provider without starting a conversation.
    pub async fn list(cwd: String, command: String) -> Result<Vec<String>, String> {
        let (tx, rx) = tokio::sync::oneshot::channel();
        codex::run_worker(async move {
            let _ = tx.send(codex::list_models(&cwd, &command).await);
        })?;
        rx.await.map_err(|_| "Could not load Codex models")?
    }
}

/// One conversation. The server is started only on first send.
#[class]
pub struct CodexSession {
    cwd: String,
    command: String,
    worker: Option<mpsc::UnboundedSender<codex::Request>>,
    cancel: Option<mpsc::Sender<()>>,
    answers: Option<mpsc::UnboundedSender<codex::Answer>>,
}

impl CodexSession {
    fn begin(
        &mut self,
        text: String,
        confirm: bool,
        model: String,
    ) -> Result<mpsc::UnboundedReceiver<codex::Update>, String> {
        if self.cancel.is_some() {
            return Err("A turn is already running".into());
        }
        if text.trim().is_empty() {
            return Err("Empty message".into());
        }
        let worker = match &self.worker {
            Some(worker) => worker,
            None => self
                .worker
                .insert(codex::spawn(self.cwd.clone(), self.command.clone())?),
        };
        let (events, rx) = mpsc::unbounded_channel();
        let (cancel, cancelled) = mpsc::channel(1);
        let (tx, answers) = mpsc::unbounded_channel();
        let request = codex::Request {
            confirm,
            model,
            answers,
            text,
            events,
            cancelled,
        };
        worker
            .send(request)
            .map_err(|_| "Codex worker stopped. Start a new chat.")?;
        self.cancel = Some(cancel);
        self.answers = Some(tx);
        Ok(rx)
    }
}

#[class]
impl CodexSession {
    /// Binds the session to a local project directory.
    pub fn new(cwd: String, command: String) -> Self {
        Self {
            cwd,
            command,
            worker: None,
            cancel: None,
            answers: None,
        }
    }

    /// Streams one turn in order. Resolves on completion or interruption, rejects on failure.
    pub async fn send_message(
        this: Instance<Self>,
        text: String,
        confirm: bool,
        model: String,
        on_event: Callback<CodexEvent>,
    ) -> Result<String, String> {
        let mut events = this.with_mut(|s| s.begin(text, confirm, model))?;
        let result = loop {
            match events.recv().await {
                Some(codex::Update::Event(event)) => {
                    if let Err(error) = on_event.call_async(*event).await {
                        break Err(error);
                    }
                }
                Some(codex::Update::End(result)) => break result,
                None => break Err("Codex worker disconnected".into()),
            }
        };
        this.with_mut(|s| {
            s.cancel = None;
            s.answers = None;
        });
        result
    }

    /// Returns the decision to the worker for this turn only.
    pub fn respond_to_permission(&self, id: String, choice: String) {
        if let Some(answers) = &self.answers {
            let _ = answers.send(codex::Answer { id, choice });
        }
    }

    /// Asks Codex to interrupt the active turn. Repeated calls are harmless.
    pub fn cancel(&mut self) {
        if let Some(cancel) = &self.cancel {
            let _ = cancel.try_send(());
        }
    }

    /// Releases the server when its conversation is removed or the app closes.
    pub fn disconnect(&mut self) {
        self.cancel();
        self.worker = None;
    }
}
