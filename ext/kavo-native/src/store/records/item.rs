use super::{Body, Item, Reply, StoredTool};
use serde::de::{Error, MapAccess, Visitor, value::MapAccessDeserializer};
use serde::{Deserialize, Deserializer};
use std::fmt;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[serde(bound(deserialize = "T: Deserialize<'de>"))]
struct Fields<T> {
    id: String,
    native_id: String,
    kind: String,
    #[serde(default, deserialize_with = "present")]
    text: Option<String>,
    #[serde(default, deserialize_with = "present")]
    calls: Option<Vec<T>>,
    #[serde(default, deserialize_with = "present")]
    updated_at: Option<Option<u64>>,
}

fn present<'de, T: Deserialize<'de>, D: Deserializer<'de>>(d: D) -> Result<Option<T>, D::Error> {
    T::deserialize(d).map(Some)
}

struct ItemVisitor;

impl<'de> Visitor<'de> for ItemVisitor {
    type Value = Item;

    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("a message object")
    }

    fn visit_map<A: MapAccess<'de>>(self, map: A) -> Result<Item, A::Error> {
        let fields = Fields::<StoredTool>::deserialize(MapAccessDeserializer::new(map))?;
        fields
            .into_item(|calls| calls)
            .ok_or_else(|| A::Error::custom("invalid message fields"))
    }
}

impl<T> Fields<T> {
    fn into_item(self, tools: impl FnOnce(Vec<T>) -> Vec<StoredTool>) -> Option<Item> {
        let body = match (self.kind.as_str(), self.text, self.calls, self.updated_at) {
            ("user", Some(text), None, None) => Body::User { text },
            ("reply", Some(text), None, updated_at) => Body::Reply(Reply {
                text,
                updated_at: updated_at.flatten(),
            }),
            ("error", Some(text), None, None) => Body::Error { text },
            ("status", Some(text), None, None) => Body::Status { text },
            ("tools", None, Some(calls), None) => Body::Tools {
                calls: tools(calls),
            },
            _ => return None,
        };
        Some(Item {
            id: self.id,
            native_id: self.native_id,
            body,
        })
    }
}

pub(super) fn replay(raw: &str) -> super::StoreResult<Item> {
    if !raw.trim_start().starts_with('{') {
        return Err(super::StoreError::Incompatible);
    }
    serde_json::from_str::<Fields<serde::de::IgnoredAny>>(raw)
        .ok()
        .and_then(|fields| fields.into_item(|_| Vec::new()))
        .ok_or(super::StoreError::Incompatible)
}

impl<'de> Deserialize<'de> for Item {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        d.deserialize_map(ItemVisitor)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde::Serialize;

    #[derive(Deserialize, Serialize)]
    #[serde(rename_all = "camelCase")]
    struct Original {
        id: String,
        native_id: String,
        #[serde(flatten)]
        body: Body,
    }

    #[test]
    fn message_fields_match_the_persisted_format() {
        let check = |input: &str| {
            let before = serde_json::from_str::<Original>(input)
                .map(|value| serde_json::to_string(&value).unwrap())
                .ok();
            let now = serde_json::from_str::<Item>(input)
                .map(|value| serde_json::to_string(&value).unwrap())
                .ok();
            assert_eq!(now, before, "{input}");
        };
        check(r#"["a","b","user","hello"]"#);
        for kind in ["user", "reply", "error", "status", "tools", "invalid"] {
            for fields in [
                "",
                r#","text":"hello""#,
                r#","calls":[]"#,
                r#","text":"hello","calls":[]"#,
                r#","text":null"#,
                r#","calls":null"#,
                r#","text":"x","updatedAt":null"#,
                r#","text":"x","updatedAt":42"#,
                r#","text":"x","extra":0"#,
                r#","text":"x","kind":"reply""#,
                r#","text":"x","text":"y""#,
                r#","calls":[{"id":"1","action":"read","target":"x","invocation":"","cwd":"","output":"a","state":"done"}]"#,
            ] {
                check(&format!(
                    r#"{{"id":"1","nativeId":"2","kind":"{kind}"{fields}}}"#
                ));
                check(&format!(
                    r#"{{"id":"1"{fields},"kind":"{kind}","nativeId":"2"}}"#
                ));
            }
        }
    }
}
