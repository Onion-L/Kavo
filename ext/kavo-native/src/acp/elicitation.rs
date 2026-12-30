use super::{Connection, INVALID, Result};
use crate::codex::{
    Interaction, Request,
    interaction::{Question, parse_questions, valid_answers},
};
use serde_json::{Value, json};
use std::collections::HashMap;

struct Form {
    rpc: Value,
    prompts: Vec<Question>,
    fields: Value,
    choices: Option<HashMap<String, String>>,
}

fn options(field: &Value, titled: &str) -> Option<Vec<Value>> {
    if let Some(values) = field["enum"].as_array() {
        values
            .iter()
            .map(|v| Some(json!({"label":v.as_str()?})))
            .collect()
    } else {
        field[titled]
            .as_array()?
            .iter()
            .map(|v| {
                Some(json!({
                    "label":v["const"].as_str()?, "description":v["title"].as_str()?
                }))
            })
            .collect()
    }
}

impl Form {
    fn antigravity(msg: &Value) -> Option<Self> {
        let p = &msg["params"];
        let call = &p["toolCall"];
        let id = call["toolCallId"].as_str()?;
        let options = p["options"].as_array()?;
        if !id.starts_with("interaction_")
            || p.to_string().len() > 65536
            || p.get("subject").is_some()
            || call.get("kind").is_some()
            || call.get("rawInput").is_some_and(|v| v != &json!({}))
            || !(2..=20).contains(&options.len())
        {
            return None;
        }
        let mut choices = HashMap::new();
        let mut labels = Vec::new();
        for option in options {
            let label = option["name"].as_str()?;
            let key = option["optionId"].as_str()?;
            if option["kind"] != "allow_once"
                || key.trim().is_empty()
                || choices.values().any(|v| v == key)
            {
                return None;
            }
            labels.push(json!({"label":label}));
            choices.insert(label.to_owned(), key.to_owned());
        }
        Some(Self {
            rpc: msg["id"].clone(),
            prompts: parse_questions(
                &json!([{"id":id,"question":call["title"],"options":labels}]),
            )?,
            fields: Value::Null,
            choices: Some(choices),
        })
    }

    fn parse(msg: &Value) -> Option<Self> {
        let p = &msg["params"];
        let schema = &p["requestedSchema"];
        if p["mode"] != "form"
            || !p["_meta"].is_null()
            || schema["type"] != "object"
            || p.to_string().len() > 65536
        {
            return None;
        }
        let fields = schema["properties"].as_object()?;
        let required = match schema.get("required") {
            Some(list) => list
                .as_array()?
                .iter()
                .map(Value::as_str)
                .collect::<Option<Vec<_>>>()?,
            None => vec![],
        };
        if required.iter().any(|id| !fields.contains_key(*id)) {
            return None;
        }
        let mut raw = vec![];
        for (id, field) in fields {
            if field["isSecret"] == true
                || field["writeOnly"] == true
                || field["format"] == "password"
            {
                return None;
            }
            let kind = field["type"].as_str()?;
            let choices = match kind {
                "string" if field["enum"].is_null() && field["oneOf"].is_null() => None,
                "string" => Some(options(field, "oneOf")?),
                "array" => Some(options(&field["items"], "anyOf")?),
                "boolean" => Some(vec![json!({"label":"true"}), json!({"label":"false"})]),
                "number" | "integer" => None,
                _ => return None,
            };
            let min = field["minItems"].as_u64().unwrap_or(0);
            let max = field["maxItems"].as_u64().unwrap_or(20).min(20);
            if choices
                .as_ref()
                .is_some_and(|opts| opts.is_empty() || min > opts.len() as u64)
                || max == 0
                || min > max
            {
                return None;
            }
            raw.push(json!({
                "id":id, "header":field["title"].as_str().unwrap_or(id),
                "question":field["description"].as_str().unwrap_or(p["message"].as_str()?),
                "options":choices, "multiSelect":kind == "array",
                "required":required.contains(&id.as_str()) && (kind != "array" || min > 0),
                "minSelections":min, "maxSelections":max
            }));
        }
        Some(Self {
            rpc: msg["id"].clone(),
            prompts: parse_questions(&Value::Array(raw))?,
            fields: schema["properties"].clone(),
            choices: None,
        })
    }

    fn result(&self, answers: &[Vec<String>]) -> Option<Value> {
        if answers.is_empty() {
            return Some(if self.choices.is_some() {
                json!({"outcome":{"outcome":"cancelled"}})
            } else {
                json!({"action":"cancel"})
            });
        }
        if !valid_answers(&self.prompts, answers) {
            return None;
        }
        if let Some(choices) = &self.choices {
            let option = choices.get(answers.first()?.first()?)?;
            return Some(json!({"outcome":{"outcome":"selected","optionId":option}}));
        }
        let mut content = json!({});
        for (q, values) in self.prompts.iter().zip(answers) {
            let field = &self.fields[&q.id];
            if field["type"] == "array" {
                if !values.is_empty() || field["minItems"].as_u64().unwrap_or(0) == 0 {
                    content[&q.id] = json!(values);
                }
                continue;
            }
            let Some(value) = values.first() else {
                continue;
            };
            content[&q.id] = match field["type"].as_str()? {
                "boolean" => json!(value.parse::<bool>().ok()?),
                "number" | "integer" => {
                    let parsed: serde_json::Number = value.parse().ok()?;
                    if field["type"] == "integer" && !parsed.is_i64() && !parsed.is_u64() {
                        return None;
                    }
                    let n = parsed.as_f64()?;
                    if field["minimum"].as_f64().is_some_and(|x| n < x)
                        || field["maximum"].as_f64().is_some_and(|x| n > x)
                    {
                        return None;
                    }
                    Value::Number(parsed)
                }
                _ => {
                    let len = value.chars().count() as u64;
                    if field["minLength"].as_u64().is_some_and(|x| len < x)
                        || field["maxLength"].as_u64().is_some_and(|x| len > x)
                    {
                        return None;
                    }
                    json!(value)
                }
            };
        }
        Some(json!({"action":"accept","content":content}))
    }
}

#[derive(Default)]
pub(super) struct Forms(HashMap<String, Form>);

impl Forms {
    pub fn waiting(&self) -> bool {
        !self.0.is_empty()
    }

    pub fn request(
        &mut self,
        req: &mut Request,
        msg: &Value,
        turn: &str,
        ordinal: usize,
    ) -> Result<bool> {
        if self.0.len() == 8 {
            return Ok(false);
        }
        let form = if msg["method"] == "session/request_permission" {
            Form::antigravity(msg)
        } else {
            Form::parse(msg)
        };
        let Some(form) = form else {
            return Ok(false);
        };
        let token = format!("{turn}/question/{ordinal}");
        req.flush_text()?;
        req.emit(
            "question",
            &token,
            &serde_json::to_string(&form.prompts).map_err(|_| INVALID)?,
        )?;
        self.0.insert(token, form);
        Ok(true)
    }

    pub async fn respond(
        &mut self,
        conn: &mut Connection,
        req: &Request,
        reply: Interaction,
    ) -> Result<()> {
        let Interaction::Respond { id, answers } = reply else {
            return Ok(());
        };
        let Some(form) = self.0.get(&id) else {
            return Ok(());
        };
        if req.cancellation_pending() {
            return Ok(());
        }
        let Some(result) = form.result(&answers) else {
            return req.emit("answerRejected", &id, "");
        };
        conn.write(json!({"jsonrpc":"2.0","id":form.rpc,"result":result}))
            .await?;
        self.0.remove(&id);
        req.emit("resolved", &id, "")
    }

    pub async fn cancel(&mut self, conn: &mut Connection) -> Result<()> {
        for (_, form) in self.0.drain() {
            conn.write(
                json!({"jsonrpc":"2.0","id":form.rpc,"result":form.result(&[]).ok_or(INVALID)?}),
            )
            .await?;
        }
        Ok(())
    }
}

#[test]
fn acp_questions_preserve_types_and_reject_tagged_or_secret_requests() {
    let mut msg = json!({"id": 1, "params":{"mode":"form", "message":"Preferences",
        "requestedSchema":{"type":"object","required":["colors","count"],"properties":{
            "colors":{"type":"array","minItems":2,"items":{"type":"string","enum":["A","B"]}},
            "count":{"type":"integer","minimum":1}, "flag":{"type":"boolean"},
            "notes":{"type":"string"}
        }}
    }});
    let form = Form::parse(&msg).unwrap();
    let mut answers = vec![
        vec!["A".to_string(), "B".into()],
        vec!["2".into()],
        vec!["false".into()],
        vec![],
    ];
    assert_eq!(
        form.result(&answers),
        Some(json!({"action":"accept","content":{
            "colors":["A","B"],"count":2,"flag":false
        }}))
    );
    answers[1] = vec!["0".into()];
    assert!(form.result(&answers).is_none());
    answers[1] = vec!["2".into()];
    answers[0] = vec!["A".into()];
    assert!(form.result(&answers).is_none());
    assert_eq!(form.result(&[]), Some(json!({"action":"cancel"})));
    msg["params"]["_meta"] = json!({"codex_approval_kind":"mcp_tool_call"});
    assert!(Form::parse(&msg).is_none());
    msg["params"]["_meta"] = Value::Null;
    msg["params"]["requestedSchema"]["properties"]["notes"]["format"] = json!("password");
    assert!(Form::parse(&msg).is_none());
}
