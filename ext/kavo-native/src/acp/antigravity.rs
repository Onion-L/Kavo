use serde_json::{Value, json};

fn field<'a>(data: &'a Value, names: &[&str]) -> Option<Option<&'a Value>> {
    let mut values = names.iter().filter_map(|k| data.get(k));
    let value = values.next();
    values.all(|v| Some(v) == value).then_some(value)
}

pub(super) fn normalize(event: &Value) -> Option<Value> {
    let mut result = event.clone();
    let input = &event["rawInput"];
    let output = &event["rawOutput"];
    for (name, keys) in [
        (
            "command",
            &["command", "CommandLine", "commandLine", "command_line"][..],
        ),
        (
            "cwd",
            &[
                "cwd",
                "Cwd",
                "WorkingDirectory",
                "workingDirectory",
                "workingDir",
                "working_dir",
                "working_directory",
                "workdir",
            ][..],
        ),
    ] {
        let original = field(input, keys)?;
        let reported = field(output, keys)?;
        if original.is_some() && reported.is_some() && original != reported {
            return None;
        }
        if let Some(value) = original.or(reported) {
            if !result["rawInput"].is_null() && !result["rawInput"].is_object() {
                return None;
            }
            result["rawInput"][name] = json!(value.as_str()?);
        }
    }
    if field(input, &["IsDaemon", "isDaemon", "is_daemon"])?.is_some_and(|v| v != false) {
        result["rawInput"]["directories"] = json!([]);
    }
    if let Some(text) = field(output, &["combinedOutput", "combined_output"])?
        .or_else(|| output.get("formatted_output"))
        .and_then(Value::as_str)
    {
        result["content"] = json!([{"type":"content","content":{"type":"text","text":text}}]);
    }
    if let Some(code) = field(output, &["exitCode", "exit_code"])?.and_then(Value::as_i64) {
        result["exitCode"] = json!(code);
        if code != 0 && event["status"] == "completed" {
            result["status"] = json!("failed");
        }
    }
    Some(result)
}

#[test]
fn command_aliases_must_agree() {
    assert!(normalize(&json!({"rawInput":{"CommandLine":"one","command":"two"}})).is_none());
    assert!(normalize(&json!({"rawInput":{"Cwd":"here","workingDir":"there"}})).is_none());
    let end = normalize(
        &json!({"status":"completed","rawOutput":{"exitCode":1,"combinedOutput":"failed"}}),
    )
    .unwrap();
    assert_eq!(end["status"], "failed");
    assert_eq!(end["content"][0]["content"]["text"], "failed");
}
