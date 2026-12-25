use crate::ToolInfo;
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

pub(super) fn describe(item: &Value, done: bool) -> Option<ToolInfo> {
    let mut tool = ToolInfo {
        action: String::new(),
        target: String::new(),
        invocation: String::new(),
        cwd: string(&item["cwd"]).into(),
        output: String::new(),
        state: match string(&item["status"]) {
            "declined" => "denied",
            "failed" | "errored" => "failed",
            _ if item["success"] == false || item["result"]["isError"] == true => "failed",
            _ if done => "done",
            _ => "running",
        }
        .into(),
        exit_code: None,
    };
    match item["type"].as_str()? {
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
            let changes = item["changes"].as_array()?;
            tool.action = "Patch".into();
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
