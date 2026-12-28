pub struct CodexEvent {
    pub kind: String,
    pub id: String,
    pub text: String,
    pub tool: Option<ToolInfo>,
    pub approval: Option<ApprovalInfo>,
}

impl CodexEvent {
    pub(super) fn bytes(&self) -> usize {
        let mut size = self.kind.len() + self.id.len() + self.text.len();
        if let Some(t) = &self.tool {
            size += t.action.len()
                + t.target.len()
                + t.invocation.len()
                + t.cwd.len()
                + t.output.len()
                + t.state.len();
        }
        if let Some(a) = &self.approval {
            size += a.item_id.len()
                + a.title.len()
                + a.target.len()
                + a.cwd.len()
                + a.reason.len()
                + a.choices.iter().map(String::len).sum::<usize>();
        }
        size
    }
}

#[derive(Clone)]
pub struct ToolInfo {
    pub action: String,
    pub target: String,
    pub invocation: String,
    pub cwd: String,
    pub output: String,
    pub state: String,
    pub exit_code: Option<i32>,
    /// A command the CLI keeps running after the turn, as Claude's background Bash.
    pub background: Option<BackgroundInfo>,
}

#[derive(Clone, Default)]
pub struct BackgroundInfo {
    /// The CLI's task id, known once the launch is confirmed.
    pub task_id: Option<String>,
    /// What the agent said the command does.
    pub description: Option<String>,
    /// Milliseconds since the epoch.
    pub started_at: Option<f64>,
    pub completed_at: Option<f64>,
    /// Where the CLI writes the command's output.
    pub output_file: Option<String>,
}

pub struct ApprovalInfo {
    pub item_id: String,
    pub title: String,
    pub target: String,
    pub cwd: String,
    pub reason: String,
    pub choices: Vec<String>,
}

pub struct TurnOutcome {
    pub restore_draft: bool,
    pub status: String,
    pub error: String,
}
