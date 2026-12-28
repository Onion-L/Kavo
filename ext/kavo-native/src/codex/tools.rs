use super::ToolInfo;
use serde_json::Value;

pub(super) fn string(v: &Value) -> &str {
    v.as_str().unwrap_or_default()
}

fn display(v: &Value) -> String {
    match v {
        Value::Null => String::new(),
        Value::String(s) => s.clone(),
        _ => serde_json::to_string_pretty(v).unwrap_or_default(),
    }
}

fn change_path(change: &Value) -> String {
    let path = string(&change["path"]);
    match change["kind"]["move_path"].as_str() {
        Some(dest) => format!("{path} → {dest}"),
        None => path.to_owned(),
    }
}

fn state(kind: &str, item: &Value, done: bool) -> &'static str {
    if !done {
        return "running";
    }
    match (kind, string(&item["status"])) {
        ("commandExecution" | "fileChange", "declined") => "denied",
        ("collabAgentToolCall", "interrupted") => "stopped",
        (_, "failed" | "errored") => "failed",
        _ if item["success"] == false || item["result"]["isError"] == true => "failed",
        ("mcpToolCall", _) if !item["error"].is_null() => "failed",
        ("commandExecution", _) if item["exitCode"].as_i64().is_some_and(|n| n != 0) => "failed",
        (_, "completed") => "done",
        // Only these two item types have no status in the app-server protocol.
        ("webSearch" | "imageView", _) if item.get("status").is_none() => "done",
        _ => "unknown",
    }
}

pub(super) fn describe(item: &Value, done: bool) -> Option<ToolInfo> {
    let kind = item["type"].as_str()?;
    let mut tool = ToolInfo {
        action: String::new(),
        target: String::new(),
        invocation: String::new(),
        cwd: string(&item["cwd"]).into(),
        output: String::new(),
        state: state(kind, item, done).into(),
        exit_code: None,
        background: None,
    };
    match kind {
        "commandExecution" => {
            tool.invocation = string(&item["command"]).into();
            tool.output = string(&item["aggregatedOutput"]).into();
            tool.exit_code = item["exitCode"]
                .as_i64()
                .and_then(|n| i32::try_from(n).ok());
            let actions = item["commandActions"]
                .as_array()
                .map_or(&[][..], Vec::as_slice);
            let (action, target) = match actions {
                [a] if a["type"] == "read" => ("Read", string(&a["path"])),
                [a] if a["type"] == "search" => ("Search", string(&a["query"])),
                [a] if a["type"] == "listFiles" => ("List", string(&a["path"])),
                _ => ("Run", ""),
            };
            tool.action = action.into();
            tool.target = if target.is_empty() {
                tool.invocation.clone()
            } else {
                target.to_owned()
            };
        }
        "fileChange" => {
            tool.action = "Patch".into();
            let Some(changes) = item["changes"].as_array().filter(|changes| {
                !changes.is_empty()
                    && changes
                        .iter()
                        .all(|c| !string(&c["path"]).trim().is_empty())
            }) else {
                if !done {
                    return None;
                }
                if tool.state == "done" {
                    tool.state = "unknown".into();
                }
                return Some(tool);
            };
            tool.target = changes
                .iter()
                .map(change_path)
                .collect::<Vec<_>>()
                .join("\n");
            tool.invocation = changes
                .iter()
                .map(|c| {
                    let op = string(&c["kind"]["type"]);
                    let diff = string(&c["diff"]);
                    format!("{op} {}\n{diff}", change_path(c))
                })
                .collect::<Vec<_>>()
                .join("\n");
        }
        "mcpToolCall" | "dynamicToolCall" | "collabAgentToolCall" => {
            tool.action = "Tool".into();
            let server = string(&item["server"]);
            let name = string(&item["tool"]);
            tool.target = if server.is_empty() {
                name.into()
            } else {
                format!("{server}.{name}")
            };
            tool.invocation = display(item.get("arguments").unwrap_or(&item["prompt"]));
            tool.output = ["error", "result", "contentItems", "agentsStates"]
                .iter()
                .find_map(|key| item.get(key).filter(|v| !v.is_null()))
                .map_or_else(String::new, display);
        }
        "webSearch" => {
            tool.action = "Web".into();
            tool.target = string(&item["query"]).into();
            tool.output = display(&item["action"]);
        }
        "imageView" => {
            tool.action = "Read".into();
            tool.target = string(&item["path"]).into();
        }
        _ => return None,
    }
    Some(tool)
}

#[cfg(test)]
mod tests {
    use super::describe;
    use serde_json::json;

    #[test]
    fn completed_tools_require_a_result_supported_by_their_protocol() {
        for (item, expected) in [
            (
                json!({"type":"commandExecution","status":"completed","exitCode":0}),
                "done",
            ),
            (
                json!({"type":"commandExecution","status":"completed","exitCode":1}),
                "failed",
            ),
            (json!({"type":"commandExecution","exitCode":0}), "unknown"),
            (
                json!({"type":"dynamicToolCall","status":"completed","success":false}),
                "failed",
            ),
            (
                json!({"type":"mcpToolCall","status":"completed","result":{"isError":true}}),
                "failed",
            ),
            (
                json!({"type":"collabAgentToolCall","status":"interrupted"}),
                "stopped",
            ),
            (json!({"type":"imageView"}), "done"),
            (json!({"type":"webSearch"}), "done"),
        ] {
            assert_eq!(describe(&item, true).unwrap().state, expected, "{item}");
        }
    }

    #[test]
    fn patch_results_do_not_depend_on_the_availability_of_display_details() {
        for (status, expected) in [
            (json!(null), "unknown"),
            (json!("inProgress"), "unknown"),
            (json!("failed"), "failed"),
            (json!("declined"), "denied"),
        ] {
            let mut item = json!({"type":"fileChange","status":status,"changes":[{"path":"x"}]});
            assert_eq!(describe(&item, true).unwrap().state, expected);
            item["changes"] = json!(null);
            assert_eq!(describe(&item, true).unwrap().state, expected);
        }
        let incomplete = json!({"type":"fileChange","status":"completed","changes":[]});
        assert_eq!(describe(&incomplete, true).unwrap().state, "unknown");
    }
}
