#![cfg(test)]

use std::{collections::HashSet, fs, path::Path};
use tree_sitter::Parser;

#[derive(Default)]
struct Inventory {
    symbols: HashSet<String>,
    comments: Vec<String>,
    documents: Vec<String>,
    files: usize,
}

impl Inventory {
    fn visit(&mut self, root: &Path, dir: &Path) {
        for entry in fs::read_dir(root.join(dir)).unwrap() {
            let entry = entry.unwrap();
            let path = dir.join(entry.file_name());
            let name = entry.file_name();
            let name = name.to_str().unwrap();
            let kind = entry.file_type().unwrap();
            if kind.is_dir() {
                if matches!(name, "target" | "node_modules")
                    || (name.starts_with('.') && name != ".github")
                    || matches!(
                        path.to_str().unwrap(),
                        "docs/archive" | "docs/research" | "tests/perf/editor"
                    )
                {
                    continue;
                }
                self.visit(root, &path);
            } else if kind.is_file() {
                let file = path.to_str().unwrap();
                let ext = path.extension().and_then(|s| s.to_str()).unwrap_or("");
                if ext == "md" {
                    if !matches!(file, "assets/NOTICE.md" | "docs/perf/SESSION-SELECTION.md") {
                        self.documents.push(file.to_owned());
                    }
                } else if let Some(mut parser) = parser_for(ext) {
                    self.files += 1;
                    self.symbols.insert(name.to_owned());
                    self.scan(
                        &mut parser,
                        file,
                        ext,
                        &fs::read_to_string(entry.path()).unwrap(),
                        0,
                    );
                } else if ext == "json" {
                    self.symbols.insert(name.to_owned());
                }
            }
        }
    }

    fn scan(&mut self, parser: &mut Parser, file: &str, ext: &str, source: &str, offset: usize) {
        let tree = parser.parse(source, None).unwrap();
        let mut cursor = tree.walk();
        loop {
            let node = cursor.node();
            let text = &source[node.byte_range()];
            let kind = node.kind();
            let line = offset + node.start_position().row + 1;
            if matches!(kind, "comment" | "line_comment" | "block_comment") {
                if !(node.start_byte() == 0 && text.starts_with("#!") && matches!(ext, "py" | "sh"))
                {
                    self.comments.push(format!("{file}:{line}"));
                }
            } else if (ext == "py"
                && kind == "expression_statement"
                && node
                    .named_child(0)
                    .is_some_and(|child| child.kind() == "string"))
                || (ext == "rs"
                    && kind == "attribute"
                    && node
                        .named_child(0)
                        .is_some_and(|child| &source[child.byte_range()] == "doc"))
            {
                self.comments.push(format!("{file}:{line}"));
            } else if ext == "html" && kind == "raw_text" {
                let language = if node.parent().unwrap().kind() == "style_element" {
                    "css"
                } else {
                    "js"
                };
                self.scan(
                    &mut parser_for(language).unwrap(),
                    file,
                    language,
                    text,
                    line - 1,
                );
            } else if kind.ends_with("identifier")
                && text.len() > 1
                && (text.contains('_')
                    || (text.chars().skip(1).any(char::is_uppercase)
                        && (text.starts_with(char::is_lowercase)
                            || kind == "type_identifier" && text.contains(char::is_lowercase))))
            {
                self.symbols.insert(text.to_owned());
            }
            if !cursor.goto_first_child() {
                while !cursor.goto_next_sibling() {
                    if !cursor.goto_parent() {
                        return;
                    }
                }
            }
        }
    }

    fn leaks(&self, line: &str) -> bool {
        let s = line.trim_start();
        s.starts_with("```")
            || s.starts_with("~~~")
            || s.split(|ch: char| !ch.is_ascii_alphanumeric() && !matches!(ch, '_' | '.' | '-'))
                .any(|word| {
                    let name = word.trim_matches(['.', '-']);
                    self.symbols.contains(name)
                        || name.split('.').any(|part| self.symbols.contains(part))
                })
    }
}

fn parser_for(ext: &str) -> Option<Parser> {
    let grammar = match ext {
        "ts" => tree_sitter_typescript::LANGUAGE_TYPESCRIPT,
        "tsx" => tree_sitter_typescript::LANGUAGE_TSX,
        "mjs" | "js" | "cjs" => tree_sitter_javascript::LANGUAGE,
        "rs" => tree_sitter_rust::LANGUAGE,
        "py" => tree_sitter_python::LANGUAGE,
        "sh" => tree_sitter_bash::LANGUAGE,
        "css" => tree_sitter_css::LANGUAGE,
        "html" => tree_sitter_html::LANGUAGE,
        "c" | "m" | "h" => tree_sitter_c::LANGUAGE,
        "toml" => tree_sitter_toml_ng::LANGUAGE,
        "yml" | "yaml" => tree_sitter_yaml::LANGUAGE,
        _ => return None,
    };
    let mut parser = Parser::new();
    parser.set_language(&grammar.into()).unwrap();
    Some(parser)
}

#[test]
fn project_boundaries() {
    let mut inventory = Inventory::default();
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap();
    inventory.visit(root, Path::new(""));
    let mut overlaps = Vec::new();
    for file in &inventory.documents {
        for (i, line) in fs::read_to_string(root.join(file))
            .unwrap()
            .lines()
            .enumerate()
        {
            if inventory.leaks(line) {
                overlaps.push(format!("{file}:{}", i + 1));
            }
        }
    }
    assert!(inventory.files > 0 && !inventory.documents.is_empty());
    for (kind, paths) in [
        ("source comments", &mut inventory.comments),
        ("implementation details in documents", &mut overlaps),
    ] {
        paths.sort();
        eprintln!("{} {kind}", paths.len());
        for path in paths {
            eprintln!("{path}");
        }
    }
    assert!(inventory.comments.is_empty() && overlaps.is_empty());
}

#[test]
fn distinguishes_syntax_from_content() {
    let mut inventory = Inventory::default();
    for (ext, code) in [
        ("ts", "type ProjectState = { ready: boolean }; // note"),
        (
            "tsx",
            "const viewUrl = <a href='https://example.org'>{/* note */}</a>",
        ),
        (
            "rs",
            "const X: &str = r#\"// data\"#; /* outer /* inner */ */",
        ),
        ("py", "#!/usr/bin/env python3\nprint('# data') # note"),
        ("sh", "#!/bin/sh\necho '# data' # note"),
        (
            "html",
            "<script>let link = 'https://example.org'; // note\n</script>",
        ),
    ] {
        inventory.scan(&mut parser_for(ext).unwrap(), "sample", ext, code, 0);
        assert_eq!(inventory.comments.len(), 1, "{ext}");
        inventory.comments.clear();
    }
    inventory.symbols.insert("workspace.ts".into());
    assert!(inventory.leaks("调用 viewUrl"));
    assert!(inventory.leaks("读取 state.viewUrl。"));
    assert!(inventory.leaks("使用 ProjectState 保存目录。"));
    assert!(inventory.leaks("参考 src/workspace.ts"));
    assert!(!inventory.leaks("用户必须能核对链接目标。"));
}
