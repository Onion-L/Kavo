use super::{Connection, Result, STARTUP, models::STALE};
use crate::{Harness, Mode, agents};
use serde_json::{Value, json};
use std::{collections::HashSet, path::Path};

fn option<'a>(cfg: &'a Value, kind: &str) -> Result<Option<&'a Value>> {
    let mut found = None;
    for item in cfg["configOptions"].as_array().into_iter().flatten() {
        let id = item["id"].as_str().ok_or(STALE)?;
        if item["category"] == kind
            || id == kind
            || (kind == "thought_level"
                && matches!(
                    id,
                    "effort" | "reasoning_effort" | "thinking" | "thinking_level"
                ))
        {
            if item["type"] != "select" || found.is_some() {
                return Err(STALE.into());
            }
            found = Some(item);
        }
    }
    Ok(found)
}

fn choices(option: &Value) -> Result<Vec<&Value>> {
    let mut result = Vec::new();
    let mut seen = HashSet::new();
    for group in option["options"].as_array().ok_or(STALE)? {
        let entries = group["options"]
            .as_array()
            .map_or(std::slice::from_ref(group), Vec::as_slice);
        for entry in entries {
            let id = entry["value"].as_str().ok_or(STALE)?;
            if id.trim().is_empty() || !seen.insert(id) {
                return Err(STALE.into());
            }
            result.push(entry);
        }
    }
    Ok(result)
}

fn models(cfg: &Value, images: bool) -> Result<Vec<Value>> {
    let model = option(cfg, "model")?;
    let (items, id, current) = if let Some(m) = model {
        (choices(m)?, "value", &m["currentValue"])
    } else {
        (
            cfg["models"]["availableModels"]
                .as_array()
                .ok_or(STALE)?
                .iter()
                .collect(),
            "modelId",
            &cfg["models"]["currentModelId"],
        )
    };
    let mut levels = Vec::new();
    let mut default = "";
    if let Some(e) = option(cfg, "thought_level")? {
        default = e["currentValue"].as_str().ok_or(STALE)?;
        for item in choices(e)? {
            levels.push(
                json!({"id":item["value"],"description":item["name"].as_str().unwrap_or("")}),
            );
        }
        if !levels.iter().any(|v| v["id"] == default) {
            return Err(STALE.into());
        }
    }
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for item in items {
        let id = item[id].as_str().ok_or(STALE)?;
        if id.is_empty() && current == "" {
            continue;
        }
        if id.trim().is_empty() {
            return Err(STALE.into());
        }
        if !seen.insert(id) {
            return Err(STALE.into());
        }
        let name = item["name"]
            .as_str()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(id);
        let mut row = json!({"id":id,"name":name,"images":images,"isDefault":current==id,"defaultEffort":default,"efforts":levels});
        if let Some(efforts) = item["_meta"]["reasoningEfforts"]
            .as_array()
            .filter(|a| !a.is_empty())
        {
            let mut values = Vec::new();
            for entry in efforts {
                let value = entry["value"]
                    .as_str()
                    .filter(|v| !v.is_empty())
                    .ok_or(STALE)?;
                if values.iter().any(|v: &Value| v["id"] == value) {
                    return Err(STALE.into());
                }
                values.push(
                    json!({"id":value,"description":entry["description"].as_str().unwrap_or("")}),
                );
            }
            let active = &item["_meta"]["reasoningEffort"];
            row["defaultEffort"] = if values.iter().any(|e| e["id"] == *active) {
                active.clone()
            } else {
                efforts.iter().find(|e| e["default"] == true).ok_or(STALE)?["value"].clone()
            };
            row["efforts"] = json!(values);
        }
        out.push(row);
    }
    if out.is_empty() {
        return Err("未发现可用模型，请检查原 CLI 登录和配置。".into());
    }
    Ok(out)
}

pub(crate) async fn agent_models(
    h: Harness,
    path: &Path,
    dir: &Path,
) -> Result<(Vec<Value>, Option<String>)> {
    let probe = dir.join(h.id()).join("probe");
    std::fs::create_dir_all(&probe).map_err(|_| "无法准备模型检测目录。")?;
    let cwd = probe.to_str().ok_or("路径无效。")?;
    let mut conn = Connection::agent(h, path, cwd, None)
        .await
        .map_err(|e| e.replace("OpenCode", h.label()))?;
    let result = tokio::time::timeout(STARTUP * 2, async {
        let cfg = if h == Harness::Grok && conn.initial_models["availableModels"].is_array() {
            json!({"models":conn.initial_models})
        } else {
            conn.session(cwd, "", None).await?.1
        };
        let mut options = models(&cfg, conn.images)?;
        if matches!(h, Harness::Glm | Harness::Kimi) && option(&cfg, "model")?.is_some() {
            if options.len() > 128 {
                return Err(STALE.into());
            }
            for row in &mut options {
                if row["isDefault"] == true {
                    continue;
                }
                let updated = conn
                    .set_option(
                        cfg["sessionId"].as_str().ok_or(STALE)?,
                        &cfg,
                        "model",
                        row["id"].as_str().ok_or(STALE)?,
                    )
                    .await?;
                *row = models(&updated, conn.images)?
                    .into_iter()
                    .find(|v| v["id"] == row["id"] && v["isDefault"] == true)
                    .ok_or(STALE)?;
                row["isDefault"] = json!(false);
            }
        }
        Ok((options, conn.version.clone()))
    })
    .await;
    conn.close().await;
    result
        .map_err(|_| format!("{} 模型检测超时。", h.label()))?
        .map_err(|e: String| e.replace("OpenCode", h.label()))
}

impl Connection {
    pub(super) async fn agent(
        h: Harness,
        path: &Path,
        cwd: &str,
        selection: Option<(&str, &str)>,
    ) -> Result<Self> {
        let mut cmd = agents::command(h, path, cwd)?;
        match h {
            Harness::Glm => {
                cmd.env("ACP_GLM_STREAM_THINKING", "false");
            }
            Harness::Kimi => {
                cmd.arg("acp");
            }
            Harness::Antigravity => {
                cmd.args([
                    "acp",
                    "--disable-telemetry",
                    "--include-default-customizations=false",
                ]);
            }
            Harness::Grok => {
                cmd.args(["agent", "--no-leader"]);
                if let Some((model, effort)) = selection
                    && (!effort.is_empty() || agents::grok_sdk(path))
                {
                    cmd.args(["--model", model]);
                    if !effort.is_empty() {
                        cmd.args(["--reasoning-effort", effort]);
                    }
                }
                cmd.arg("stdio");
            }
            _ => return Err("执行端不支持 ACP。".into()),
        }
        let conn = Self::open(h, &mut cmd)?.initialize(STARTUP).await?;
        if h == Harness::Glm {
            crate::cli_version::require(h.label(), conn.version.as_deref(), "1.21.1")?;
        }
        Ok(conn)
    }

    async fn set_option(
        &mut self,
        sid: &str,
        cfg: &Value,
        kind: &str,
        value: &str,
    ) -> Result<Value> {
        let opt = option(cfg, kind)?.ok_or(STALE)?;
        if !choices(opt)?.iter().any(|v| v["value"] == value) {
            return Err(STALE.into());
        }
        let result = self
            .call(
                "session/set_config_option",
                json!({"sessionId":sid,"configId":opt["id"],"value":value}),
            )
            .await?;
        if option(&result, kind)?.ok_or(STALE)?["currentValue"] != value {
            return Err(STALE.into());
        }
        Ok(result)
    }

    pub(super) async fn configure_agent(
        &mut self,
        sid: &str,
        mut cfg: Value,
        selected: &str,
        effort: &str,
        permission: Mode,
    ) -> Result<()> {
        if option(&cfg, "model")?.is_none()
            && cfg["models"].is_null()
            && self.harness == Harness::Grok
        {
            cfg["models"] = self.initial_models.clone();
        }
        if let Some(m) = option(&cfg, "model")? {
            if !choices(m)?.iter().any(|v| v["value"] == selected) {
                return Err(STALE.into());
            }
            if m["currentValue"] != selected || self.harness == Harness::Antigravity {
                cfg = self.set_option(sid, &cfg, "model", selected).await?;
            }
        } else {
            if !models(&cfg, self.images)?
                .iter()
                .any(|v| v["id"] == selected)
            {
                return Err(STALE.into());
            }
            if cfg["models"]["currentModelId"] != selected {
                let result = self
                    .call(
                        "session/set_model",
                        json!({"sessionId":sid,"modelId":selected}),
                    )
                    .await?;
                if result
                    .get("currentModelId")
                    .is_some_and(|id| id != selected)
                {
                    return Err(STALE.into());
                }
                cfg["models"]["currentModelId"] = json!(selected);
            }
        }
        if self.harness == Harness::Glm {
            let mode = glm_mode(permission);
            if option(&cfg, "mode")?.ok_or(STALE)?["currentValue"] != mode {
                cfg = self.set_option(sid, &cfg, "mode", mode).await?;
            }
        }
        if !effort.is_empty()
            && option(&cfg, "thought_level")?.is_some_and(|e| e["currentValue"] != effort)
        {
            cfg = self.set_option(sid, &cfg, "thought_level", effort).await?;
        }
        self.confirm_agent(&cfg, selected, effort, permission)
    }

    pub(super) fn confirm_agent(
        &self,
        cfg: &Value,
        selected: &str,
        effort: &str,
        permission: Mode,
    ) -> Result<()> {
        let model =
            option(cfg, "model")?.map_or(&cfg["models"]["currentModelId"], |m| &m["currentValue"]);
        let level = match option(cfg, "thought_level")? {
            Some(e) => e["currentValue"].as_str(),
            None if self.harness == Harness::Grok && !effort.is_empty() => {
                let state = if cfg["models"]["availableModels"]
                    .as_array()
                    .is_some_and(|a| a.iter().any(|m| m["_meta"]["reasoningEffort"].is_string()))
                {
                    &cfg["models"]
                } else {
                    &self.initial_models
                };
                if state["currentModelId"] != selected {
                    return Err(STALE.into());
                }
                state["availableModels"]
                    .as_array()
                    .ok_or(STALE)?
                    .iter()
                    .find(|m| m["modelId"] == selected)
                    .and_then(|m| m["_meta"]["reasoningEffort"].as_str())
            }
            _ => None,
        };
        if model != selected
            || (!effort.is_empty() && level != Some(effort))
            || (self.harness == Harness::Glm
                && option(cfg, "mode")?.ok_or(STALE)?["currentValue"] != glm_mode(permission))
        {
            return Err(STALE.into());
        }
        Ok(())
    }
}

fn glm_mode(mode: Mode) -> &'static str {
    if mode == Mode::FullAccess {
        "bypass_permissions"
    } else {
        "default"
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn grouped_models_reject_duplicate_choices_and_preserve_reasoning_defaults() {
        let mut cfg = json!({"configOptions":[
            {"type":"select","category":"model","id":"models","currentValue":"b",
            "options":[{"group":"local","options":[{"value":"a"},{"value":"b"}]}]},
            {"type":"select","id":"thinking","currentValue":"high",
            "options":[{"value":"off"},{"value":"high"}]}
        ]});
        let rows = models(&cfg, true).unwrap();
        assert_eq!(rows[1]["defaultEffort"], "high");
        assert_eq!(rows[1]["isDefault"], true);
        assert_eq!(rows[0]["images"], true);
        cfg["configOptions"][0]["options"][0]["options"][0]["value"] = json!("b");
        assert!(models(&cfg, true).is_err());
    }
}
