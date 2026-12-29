use super::{Result, STARTUP, Server, SessionDirectory, cli};
use serde_json::{Value, json};
use std::collections::HashSet;
use tokio::time::timeout;

const INVALID: &str = "model/list: invalid model catalog";
const TIMED_OUT: &str = "model/list: request timed out";

fn option(item: &Value) -> Result<Value> {
    let id = item["model"]
        .as_str()
        .filter(|s| !s.trim().is_empty())
        .ok_or(INVALID)?;
    let name = item["displayName"]
        .as_str()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(id);
    let mut efforts = Vec::new();
    let mut seen = HashSet::new();
    if !item["supportedReasoningEfforts"].is_null() {
        for entry in item["supportedReasoningEfforts"]
            .as_array()
            .ok_or(INVALID)?
        {
            let level = entry["reasoningEffort"]
                .as_str()
                .filter(|v| !v.trim().is_empty())
                .ok_or(INVALID)?;
            if !seen.insert(level) {
                return Err(INVALID.into());
            }
            efforts.push(json!({"id":level, "description":entry["description"].as_str().unwrap_or_default()}));
        }
    }
    let default = item["defaultReasoningEffort"]
        .as_str()
        .filter(|v| seen.contains(v))
        .unwrap_or_default();
    let images = item["inputModalities"]
        .as_array()
        .is_some_and(|m| m.iter().any(|v| v == "image"));
    Ok(
        json!({"id":id, "images":images, "name":name, "isDefault":item["isDefault"]==true, "efforts":efforts, "defaultEffort":default}),
    )
}

pub fn validate_effort(options: &[Value], model: &str, effort: &str) -> Result<()> {
    let option = options
        .iter()
        .find(|item| item["id"] == model)
        .ok_or("Codex model unavailable. Reload the model list.")?;
    if effort.is_empty() {
        return Ok(());
    }
    if !option["efforts"]
        .as_array()
        .is_some_and(|levels| levels.iter().any(|e| e["id"] == effort))
    {
        return Err("Unsupported reasoning effort for the selected Codex model.".into());
    }
    Ok(())
}

pub async fn list_models(folder: &str, command: &str) -> Result<(Vec<Value>, Option<String>)> {
    let directory = SessionDirectory::bind(folder)?;
    timeout(STARTUP, async {
        let mut server = Server::initialize(cli(command)?, &directory.path).await?;
        let options = server.model_options().await?;
        directory.verify()?;
        Ok((options, server.version))
    })
    .await
    .map_err(|_| TIMED_OUT)?
}

impl Server {
    pub(super) async fn check_effort(&mut self, effort: &str) -> Result<()> {
        if effort.is_empty() {
            return Ok(());
        }
        let options = timeout(STARTUP, self.model_options())
            .await
            .map_err(|_| TIMED_OUT)??;
        validate_effort(&options, &self.selected, effort)
    }

    async fn model_options(&mut self) -> Result<Vec<Value>> {
        let mut options = Vec::new();
        let mut ids = HashSet::new();
        let mut cursors = HashSet::new();
        let mut cursor = Value::Null;
        let mut bytes = 0;
        loop {
            let frame = self.prepare(
                "model/list",
                json!({"cursor":cursor,"limit":100,"includeHidden":false}),
            )?;
            let response = self.rpc_frame(frame, super::MAX_FRAME).await?;
            if let Some(error) = response.get("error") {
                let message = error["message"]
                    .as_str()
                    .unwrap_or_default()
                    .to_ascii_lowercase();
                let auth = matches!(error["code"].as_i64(), Some(401 | 403))
                    || [
                        "unauthorized",
                        "not logged in",
                        "sign in",
                        "login required",
                        "authentication",
                    ]
                    .iter()
                    .any(|s| message.contains(s));
                return Err(if auth {
                    "model/list: authentication required"
                } else {
                    "model/list: provider request failed"
                }
                .into());
            }
            let page = &response["result"];
            bytes += page.to_string().len();
            if bytes > super::MAX_FRAME {
                return Err("model/list: catalog too large".into());
            }
            for item in page["data"].as_array().ok_or(INVALID)? {
                if item["hidden"] == true {
                    continue;
                }
                let model = option(item)?;
                if !ids.insert(model["id"].as_str().unwrap().to_owned()) {
                    return Err(INVALID.into());
                }
                options.push(model);
            }
            if page["nextCursor"].is_null() {
                return Ok(options);
            }
            let next = page["nextCursor"]
                .as_str()
                .filter(|s| !s.is_empty())
                .ok_or(INVALID)?;
            if !cursors.insert(next.to_owned()) {
                return Err(INVALID.into());
            }
            cursor = json!(next);
        }
    }
}
