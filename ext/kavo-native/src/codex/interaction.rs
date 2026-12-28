use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::HashSet,
    sync::atomic::{AtomicU64, Ordering},
};

#[derive(Debug)]
pub enum Interaction {
    Respond { id: String, answers: Vec<String> },
    Steer { turn: String, text: String },
}

// The UI receives only a local handle. Native validation and wire keys always
// come from the original request, never from text in the chat or from JS.
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Question {
    #[serde(skip_serializing)]
    id: String,
    #[serde(default)]
    header: String,
    question: String,
    #[serde(default)]
    is_secret: bool,
    #[serde(default)]
    is_other: bool,
    options: Option<Vec<Choice>>,
}

#[derive(Deserialize, Serialize)]
struct Choice {
    label: String,
    #[serde(default)]
    description: String,
}

pub(super) fn parse_questions(raw: &Value) -> Option<Vec<Question>> {
    let mut ids = HashSet::new();
    let entries = raw.as_array()?;
    if !(1..=8).contains(&entries.len()) || raw.to_string().len() > 65536 {
        return None;
    }
    let questions: Vec<Question> = serde_json::from_value(raw.clone()).ok()?;
    for q in &questions {
        // No masked field is available in the workspace yet.
        if q.is_secret
            || q.id.trim().is_empty()
            || !ids.insert(&q.id)
            || q.question.trim().is_empty()
        {
            return None;
        }
        let choices = q.options.as_deref().unwrap_or_default();
        let mut labels = HashSet::new();
        if choices.len() > 20
            || choices.iter().any(|c| {
                c.label.trim().is_empty() || c.label.len() > 4096 || !labels.insert(&c.label)
            })
        {
            return None;
        }
    }
    Some(questions)
}

pub(super) fn response(questions: &[Question], values: &[String]) -> Option<Value> {
    if questions.len() != values.len() {
        return None;
    }
    let mut answers = json!({});
    for (q, value) in questions.iter().zip(values) {
        let choices = q.options.as_deref().unwrap_or_default();
        if value.trim().is_empty()
            || value.len() > 16384
            || (!choices.is_empty() && !q.is_other && !choices.iter().any(|c| c.label == *value))
        {
            return None;
        }
        answers[&q.id] = json!({"answers":[value]});
    }
    Some(json!({"answers":answers}))
}

pub(super) struct Steer {
    pub rpc: u64,
    pub client: String,
}

pub(super) fn steer_params(thread: &str, turn: &str, text: String) -> (String, Value) {
    static NEXT: AtomicU64 = AtomicU64::new(1);
    let client = format!(
        "kavo-{}-{}",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    );
    let params = json!({
        "threadId":thread, "expectedTurnId":turn, "clientUserMessageId":client,
        "input":[{"type":"text","text":text,"text_elements":[]}]
    });
    (client, params)
}
