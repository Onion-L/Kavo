use serde_json::{Value, json};

const STATUSES: [&str; 6] = [
    "active",
    "paused",
    "blocked",
    "usageLimited",
    "budgetLimited",
    "complete",
];

#[derive(Clone, Debug, PartialEq)]
pub(super) struct Goal {
    pub objective: String,
    pub status: &'static str,
    pub tokens_used: u64,
    pub token_budget: Option<u64>,
    pub time_used_seconds: u64,
}

impl Goal {
    fn parse(value: &Value) -> Option<Self> {
        let objective = value["objective"].as_str()?.trim();
        if objective.is_empty() {
            return None;
        }
        Some(Self {
            objective: objective.to_owned(),
            status: STATUSES.iter().copied().find(|s| value["status"] == *s)?,
            tokens_used: value["tokensUsed"].as_u64()?,
            token_budget: value["tokenBudget"].as_u64(),
            time_used_seconds: value["timeUsedSeconds"].as_u64()?,
        })
    }

    pub fn active(&self) -> bool {
        self.status == "active"
    }

    fn payload(goal: Option<&Self>) -> String {
        goal.map_or_else(String::new, |goal| {
            json!({
                "objective": goal.objective,
                "status": goal.status,
                "tokensUsed": goal.tokens_used,
                "tokenBudget": goal.token_budget,
                "timeUsedSeconds": goal.time_used_seconds,
            })
            .to_string()
        })
    }
}

#[derive(Clone, Debug, PartialEq)]
pub(super) enum GoalCommand {
    Show,
    Clear,
    Pause,
    Resume,
    Set(String),
}

const MAX_OBJECTIVE: usize = 16 * 1024;

impl GoalCommand {
    fn parse(text: &str) -> Option<Self> {
        let trimmed = text.trim();
        let rest = trimmed.strip_prefix("/goal")?;
        if !rest.is_empty() && !rest.starts_with(char::is_whitespace) {
            return None;
        }
        Some(match rest.trim().to_ascii_lowercase().as_str() {
            "" | "edit" => Self::Show,
            "clear" => Self::Clear,
            "pause" => Self::Pause,
            "resume" => Self::Resume,
            _ => Self::Set(rest.trim().to_owned()),
        })
    }

    pub fn input(&self) -> Option<Vec<Value>> {
        match self {
            Self::Set(objective) => Some(vec![json!({"type":"text","text":format!(
                "This thread's goal is already set. Do not call create_goal. Start working on it now: {objective}"
            )})]),
            Self::Resume => Some(Vec::new()),
            _ => None,
        }
    }
}

#[derive(Debug, PartialEq)]
pub(super) enum GoalReply {
    Goal(Goal),
    Cleared,
}

pub(super) fn goal_reply(method: &str, result: &Value) -> GoalReply {
    if method == "thread/goal/clear" {
        return GoalReply::Cleared;
    }
    Goal::parse(&result["goal"]).map_or(GoalReply::Cleared, GoalReply::Goal)
}

pub(super) fn parse_goal(value: &Value) -> Option<Goal> {
    Goal::parse(value)
}

pub(super) fn goal_payload(goal: Option<&Goal>) -> String {
    Goal::payload(goal)
}

pub(super) fn goal_command(text: &str) -> Option<GoalCommand> {
    let command = GoalCommand::parse(text)?;
    if matches!(&command, GoalCommand::Set(objective) if objective.len() > MAX_OBJECTIVE) {
        return None;
    }
    Some(command)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn goal_commands_follow_t3_code() {
        use GoalCommand::{Clear, Pause, Resume, Set, Show};
        assert_eq!(goal_command("/goal"), Some(Show));
        assert_eq!(goal_command("  /goal edit "), Some(Show));
        assert_eq!(goal_command("/goal clear"), Some(Clear));
        assert_eq!(goal_command("/goal PAUSE"), Some(Pause));
        assert_eq!(goal_command("/goal resume"), Some(Resume));
        assert_eq!(
            goal_command("/goal all tests pass\n"),
            Some(Set("all tests pass".into()))
        );
        assert_eq!(goal_command("/goalship it"), None);
        assert_eq!(goal_command("please /goal x"), None);
        assert_eq!(goal_command("goal"), None);
        let long = format!("/goal {}", "x".repeat(MAX_OBJECTIVE + 1));
        assert!(goal_command(&long).is_none());
    }

    #[test]
    fn a_goal_turn_opens_with_the_objective_or_nothing_to_resume() {
        assert_eq!(
            GoalCommand::input(&GoalCommand::Set("ship it".into())).unwrap()[0]["text"],
            "This thread's goal is already set. Do not call create_goal. Start working on it now: ship it"
        );
        assert!(GoalCommand::input(&GoalCommand::Resume).unwrap().is_empty());
        assert!(GoalCommand::input(&GoalCommand::Pause).is_none());
    }

    #[test]
    fn goal_replies_come_from_codex_or_mean_no_goal() {
        let active = Goal::parse(&json!({
            "objective":" ship it ","status":"active","tokensUsed":1200,"tokenBudget":null,"timeUsedSeconds":77
        }))
        .unwrap();
        assert_eq!(active.objective, "ship it");
        assert!(active.active());
        assert_eq!(active.time_used_seconds, 77);
        let empty = json!({"objective":"","status":"active","tokensUsed":0,"timeUsedSeconds":0});
        assert!(Goal::parse(&empty).is_none());
        let unknown = json!({"objective":"x","status":"done","tokensUsed":0,"timeUsedSeconds":0});
        assert!(Goal::parse(&unknown).is_none());
        assert!(Goal::parse(&Value::Null).is_none());
        let payload: Value = serde_json::from_str(&goal_payload(Some(&active))).unwrap();
        assert_eq!(
            payload,
            json!({"objective":"ship it","status":"active","tokensUsed":1200,"tokenBudget":null,"timeUsedSeconds":77})
        );
        assert_eq!(goal_payload(None), "");
        assert_eq!(
            goal_reply("thread/goal/get", &json!({"goal":null})),
            GoalReply::Cleared
        );
        let paused = json!({"goal":{"objective":"x","status":"paused","tokensUsed":1,"timeUsedSeconds":2}});
        assert!(matches!(
            goal_reply("thread/goal/set", &paused),
            GoalReply::Goal(Goal { status: "paused", .. })
        ));
        assert_eq!(
            goal_reply("thread/goal/clear", &json!({"cleared":true})),
            GoalReply::Cleared
        );
    }
}
