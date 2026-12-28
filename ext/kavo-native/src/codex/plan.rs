use super::{Request, Result};
use serde_json::{Value, json};

const LIMIT: usize = 32;
const TITLE: usize = 240;

fn title(value: &Value) -> Option<String> {
    let text = value.as_str()?.trim();
    if text.is_empty() {
        return None;
    }
    Some(text.chars().take(TITLE).collect())
}

fn status(value: &Value) -> Option<&'static str> {
    match value.as_str()? {
        "pending" | "queued" => Some("pending"),
        "in_progress" | "inProgress" | "running" => Some("in_progress"),
        "done" | "completed" => Some("done"),
        _ => None,
    }
}

fn item(value: &Value) -> Option<Value> {
    let title = title(&value["title"])
        .or_else(|| title(&value["step"]))
        .or_else(|| title(&value["content"]))?;
    Some(json!({ "title": title, "status": status(&value["status"])? }))
}

pub(crate) fn todos(source: &Value) -> Vec<Value> {
    let list = source
        .as_array()
        .or_else(|| source["todos"].as_array())
        .or_else(|| source["plan"].as_array())
        .or_else(|| source["entries"].as_array())
        .or_else(|| source["plan"]["entries"].as_array());
    list.into_iter()
        .flatten()
        .filter_map(item)
        .take(LIMIT)
        .collect()
}

pub(crate) fn emit(request: &Request, source: &Value) -> Result<()> {
    // Plans are optional snapshots. Keep room for approvals and the final outcome.
    if request.events.capacity() <= super::CONTROL_SLOTS {
        return Ok(());
    }
    request.emit("plan", "", &json!({ "todos": todos(source) }).to_string())
}

#[cfg(test)]
mod tests {
    use super::todos;
    use serde_json::json;

    #[test]
    fn plan_snapshots_keep_known_steps_and_drop_invalid_rows() {
        let parsed = todos(&json!({
            "plan": [
                {"step": "one", "status": "completed"},
                {"step": "", "status": "pending"},
                {"content": "two", "status": "in_progress"},
                {"title": "skip", "status": "mystery"}
            ]
        }));
        assert_eq!(
            parsed,
            vec![
                json!({"title":"one","status":"done"}),
                json!({"title":"two","status":"in_progress"})
            ]
        );
    }
}
