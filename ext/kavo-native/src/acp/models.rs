use super::{Connection, Result, command, output};
use indexmap::IndexMap;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{collections::HashSet, path::Path};

const BAD: &str = "OpenCode 模型列表格式无效，请检查 CLI 版本。";
pub(super) const STALE: &str = "OpenCode 模型或推理强度已变更，请刷新列表并重新选择。";

pub(crate) async fn list_models(
    cwd: &str,
    exe: &Path,
    refresh: bool,
    dir: &Path,
) -> Result<Vec<Value>> {
    let home = dir.join("opencode");
    Connection::start(exe, &home, cwd, crate::Mode::ReadOnly)
        .await?
        .close()
        .await;
    let mut c = command(exe, &home, crate::Mode::ReadOnly)?;
    c.args(["models", "--pure", "--verbose"]);
    if refresh {
        c.arg("--refresh");
    }
    let bytes = output(c, 16 * 1024 * 1024).await?;
    parse(std::str::from_utf8(&bytes).map_err(|_| BAD)?)
}

// ACP 1.19.6 selects the first variant in provider order unless it has a
// named default. A serde_json::Value map would reorder the keys alphabetically.
#[derive(Deserialize)]
struct ListedModel {
    #[serde(rename = "providerID")]
    provider: String,
    id: String,
    name: Option<String>,
    status: Option<String>,
    #[serde(default)]
    disabled: bool,
    #[serde(default)]
    variants: IndexMap<String, Value>,
    #[serde(default)]
    capabilities: Value,
}

// Never cache or display the provider options inside the variants.
fn parse(mut rest: &str) -> Result<Vec<Value>> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    while !rest.trim().is_empty() {
        let (line, tail) = rest.trim_start().split_once('\n').ok_or(BAD)?;
        let id = line.trim();
        let mut stream = serde_json::Deserializer::from_str(tail).into_iter::<ListedModel>();
        let v = stream.next().ok_or(BAD)?.map_err(|_| BAD)?;
        rest = &tail[stream.byte_offset()..];
        let provider = v.provider;
        let model = v.id;
        let name = v
            .name
            .as_deref()
            .filter(|s| !s.is_empty())
            .unwrap_or(&model);
        if provider.is_empty()
            || model.is_empty()
            || id != format!("{provider}/{model}")
            || !seen.insert(id)
        {
            return Err(BAD.into());
        }
        if v.status.as_deref() == Some("deprecated") || v.disabled {
            continue;
        }
        let mut levels = Vec::new();
        let mut named_default = false;
        for (key, option) in &v.variants {
            if key.is_empty() || option["disabled"] == true {
                continue;
            }
            if key == "default" {
                named_default = true;
            } else {
                levels.push(key.as_str());
            }
        }
        let default = if named_default {
            "default"
        } else {
            levels.first().copied().unwrap_or("")
        };
        if !default.is_empty() {
            levels.sort_by_key(|s| {
                ["minimal", "low", "medium", "high", "xhigh", "max"]
                    .iter()
                    .position(|x| x == s)
                    .unwrap_or(99)
            });
            // Keep ACP's no-override value valid for already saved requests.
            levels.push("default");
        }
        let efforts: Vec<_> = levels
            .into_iter()
            .map(|id| json!({"id":id,"description":""}))
            .collect();
        let images = v.capabilities["input"]["image"] == true;
        out.push(json!({"id":id,"images": images,"name":format!("{provider} / {name}"),"efforts":efforts,"defaultEffort":default,"isDefault":false}));
    }
    if out.is_empty() {
        return Err("OpenCode 暂无可用模型，请检查登录后手动刷新。".into());
    }
    Ok(out)
}

fn selected<'a>(config: &'a Value, id: &str, value: &str, current: bool) -> Result<&'a Value> {
    let mut matches = config["configOptions"]
        .as_array()
        .ok_or(STALE)?
        .iter()
        .filter(|v| v["id"] == id);
    let opt = matches.next().ok_or(STALE)?;
    if matches.next().is_some()
        || opt["type"] != "select"
        || (current && opt["currentValue"] != value)
        || !opt["options"]
            .as_array()
            .is_some_and(|a| a.iter().any(|o| o["value"] == value))
    {
        return Err(STALE.into());
    }
    Ok(opt)
}

impl Connection {
    pub(super) async fn configure(
        &mut self,
        sid: &str,
        config: &Value,
        model: &str,
        effort: &str,
    ) -> Result<()> {
        selected(config, "model", model, false)?;
        let mut cfg = self
            .call(
                "session/set_config_option",
                json!({"sessionId":sid,"configId":"model","value":model}),
            )
            .await?;
        selected(&cfg, "model", model, true)?;
        if !effort.is_empty() {
            selected(&cfg, "effort", effort, false)?;
            cfg = self
                .call(
                    "session/set_config_option",
                    json!({"sessionId":sid,"configId":"effort","value":effort}),
                )
                .await?;
        }
        confirmed(&cfg, model, effort)
    }
}

pub(super) fn confirmed(cfg: &Value, model: &str, effort: &str) -> Result<()> {
    selected(cfg, "model", model, true)?;
    if !effort.is_empty() {
        selected(cfg, "effort", effort, true)?;
    } else if cfg["configOptions"]
        .as_array()
        .is_some_and(|a| a.iter().any(|v| v["id"] == "effort"))
    {
        return Err(STALE.into());
    }
    selected(cfg, "mode", "build", true)?;
    Ok(())
}

#[cfg(test)]
#[test]
fn minimal_catalog_only() {
    let raw = "p/a\n{\"providerID\":\"p\",\"id\":\"a\",\"options\":{\"token\":\"private\"}}\np/b\n{\"providerID\":\"p\",\"id\":\"b\",\"variants\":{\"low\":{},\"high\":{},\"off\":{\"disabled\":true}}}";
    let rows = parse(raw).unwrap();
    assert_eq!(rows[0]["defaultEffort"], "");
    assert_eq!(rows[1]["defaultEffort"], "low");
    assert_eq!(rows[1]["efforts"][0]["id"], "low");
    assert_eq!(rows[1]["efforts"].as_array().unwrap().len(), 3);
    assert!(!serde_json::to_string(&rows).unwrap().contains("private"));
    assert!(parse(&format!("{raw}\n{raw}")).is_err());
    assert!(parse("empty").is_err());
}

#[cfg(test)]
#[test]
fn default_effort_precedes_display_sorting() {
    let raw = r#"p/a
{"providerID":"p","id":"a","variants":{"off":{"disabled":true},"medium":{"token":"private"},"low":{},"high":{}}}
p/b
{"providerID":"p","id":"b","variants":{"low":{},"default":{},"max":{}}}"#;
    let rows = parse(raw).unwrap();
    assert_eq!(rows[0]["defaultEffort"], "medium");
    assert_eq!(rows[0]["efforts"][0]["id"], "low");
    assert_eq!(rows[1]["defaultEffort"], "default");
    assert!(!serde_json::to_string(&rows).unwrap().contains("private"));
}

#[cfg(test)]
#[test]
fn image_input_is_declared_by_each_provider_and_model() {
    let rows = parse(
        r#"one/basic
{"providerID":"one","id":"basic","capabilities":{"input":{"image":true}}}
two/basic
{"providerID":"two","id":"basic","capabilities":{"output":{"image":true}}}
one/other
{"providerID":"one","id":"other","capabilities":{"input":{"image":"true"}}}
one/old
{"providerID":"one","id":"old","status":"deprecated","capabilities":{"input":{"image":true}}}"#,
    )
    .unwrap();
    assert_eq!(rows.len(), 3);
    assert_eq!(rows[0]["id"], "one/basic");
    assert_eq!(rows[0]["images"], true);
    assert_eq!(rows[1]["images"], false);
    assert_eq!(rows[2]["images"], false);
}
