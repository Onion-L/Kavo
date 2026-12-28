use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::HashSet,
    sync::atomic::{AtomicU64, Ordering},
};

#[derive(Debug)]
pub enum Interaction {
    Respond {
        id: String,
        answers: Vec<Vec<String>>,
    },
    Steer {
        turn: String,
        text: String,
    },
}

// The UI receives only a local handle. Native validation and wire keys always
// come from the original request, never from text in the chat or from JS.
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Question {
    #[serde(default, skip_serializing)]
    pub(crate) id: String,
    #[serde(default)]
    header: String,
    question: String,
    #[serde(default)]
    is_secret: bool,
    #[serde(default)]
    is_other: bool,
    #[serde(default)]
    multi_select: bool,
    #[serde(default)]
    required: Option<bool>,
    #[serde(default)]
    min_selections: Option<usize>,
    #[serde(default)]
    max_selections: Option<usize>,
    options: Option<Vec<Choice>>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Choice {
    label: String,
    #[serde(default)]
    description: String,
}

pub(crate) fn parse_questions(raw: &Value) -> Option<Vec<Question>> {
    if raw.to_string().len() > 65536 {
        return None;
    }
    let questions: Vec<Question> = serde_json::from_value(raw.clone()).ok()?;
    let mut ids = HashSet::new();
    (valid_prompts(&questions)
        && questions
            .iter()
            .all(|q| !q.id.trim().is_empty() && ids.insert(&q.id)))
    .then_some(questions)
}

// Only the display fields survive in the local inbox. A saved question has
// neither a native request id nor any authority to send a tool response.
pub(crate) fn valid_prompts(questions: &[Question]) -> bool {
    (1..=8).contains(&questions.len())
        && serde_json::to_vec(questions).is_ok_and(|bytes| bytes.len() <= 65536)
        && questions.iter().all(|q| {
            let choices = q.options.as_deref().unwrap_or_default();
            let mut labels = HashSet::new();
            let max = if q.multi_select {
                choices.len() + usize::from(q.is_other)
            } else {
                1
            };
            !q.is_secret
                && !q.question.trim().is_empty()
                && choices.len() <= 20
                && q.min_selections.unwrap_or(0) <= q.max_selections.unwrap_or(max).min(max)
                && q.max_selections != Some(0)
                && choices.iter().all(|c| {
                    !c.label.trim().is_empty() && c.label.len() <= 4096 && labels.insert(&c.label)
                })
        })
}

pub(super) fn message_questions(raw: &Value) -> Option<String> {
    if raw.to_string().len() > 65536 {
        return None;
    }
    let mut form = raw.clone();
    for (index, q) in form.as_array_mut()?.iter_mut().enumerate() {
        let obj = q.as_object_mut()?;
        let title = obj.remove("title")?;
        obj.insert("id".into(), json!(index.to_string()));
        obj.insert("question".into(), title);
        obj.entry("isOther").or_insert(json!(true));
        if let Some(opts) = obj.get_mut("options").filter(|v| !v.is_null()) {
            for opt in opts.as_array_mut()? {
                *opt = json!({"label":opt.as_str()?});
            }
        }
    }
    serde_json::to_string(&parse_questions(&form)?).ok()
}

pub(crate) fn valid_answers(questions: &[Question], values: &[Vec<String>]) -> bool {
    questions.len() == values.len()
        && questions.iter().zip(values).all(|(q, selected)| {
            let choices = q.options.as_deref().unwrap_or_default();
            let mut seen = HashSet::new();
            let mut other = 0;
            if selected.is_empty() {
                return q.required == Some(false);
            }
            selected.len() >= q.min_selections.unwrap_or(0)
                && selected.len() <= q.max_selections.unwrap_or(21)
                && (q.multi_select || selected.len() == 1)
                && selected.iter().all(|value| {
                    if value.trim().is_empty()
                        || value.encode_utf16().count() > 4096
                        || !seen.insert(value)
                    {
                        return false;
                    }
                    if !choices.iter().any(|c| c.label == *value) {
                        other += 1;
                        return other == 1 && (choices.is_empty() || q.is_other);
                    }
                    true
                })
        })
}

pub(super) fn response(questions: &[Question], values: &[Vec<String>]) -> Option<Value> {
    if values.is_empty() {
        return Some(json!({"answers":{}}));
    }
    if !valid_answers(questions, values) {
        return None;
    }
    let mut answers = json!({});
    for (q, value) in questions.iter().zip(values) {
        answers[&q.id] = json!({"answers":value});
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
