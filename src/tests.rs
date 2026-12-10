use super::*;

const TOKEN: &str = "LC0123456789abcdefghij";
const OTHER_TOKEN: &str = "LCabcdefghij0123456789";

fn rows() -> Vec<Value> {
    (1..=5)
        .rev()
        .map(|index| json!({"index": index, "result": "无法确定", "confidence": "低", "reason": "视觉依据"}))
        .collect()
}

fn reply(task: &str, rows: &[Value]) -> String {
    json!({"task": task, "images": rows}).to_string()
}

fn marked(reply: &str) -> String {
    format!("{reply}\nEND_{TOKEN}")
}

#[test]
fn accepts_complete_reply_with_wrappers_and_sorts_images() {
    let mut rows = rows();
    let reason = r#"含有 {括号}、"引号"和\反斜杠"#;
    rows[0]["reason"] = json!(reason);
    rows[0]["extra"] = json!({"detail": "允许额外字段"});
    let valid = reply(TOKEN, &rows);
    for input in [
        marked(&valid),
        marked(&format!("```json\n{valid}\n```")),
        marked(&format!("说明 {{仅供参考}} }}\n{valid}")),
        marked(&format!("说明 {{\n{valid}")),
        marked(&format!("{}\n{valid}", reply(OTHER_TOKEN, &rows))),
    ] {
        let result = parse_reply(&input, TOKEN).unwrap();
        assert_eq!(
            result.iter().map(|row| row.index).collect::<Vec<_>>(),
            [1, 2, 3, 4, 5]
        );
        assert_eq!(result[4].reason, reason);
    }
}

#[test]
fn rejects_missing_markers_malformed_wrappers_and_prompt_echoes() {
    let mut rows = rows();
    let valid = reply(TOKEN, &rows);
    rows[0]["reason"] = json!(format!("END_{TOKEN}"));
    for input in [
        valid.clone(),
        format!("END_{TOKEN}\n{valid}"),
        reply(TOKEN, &rows),
        marked(&valid[..valid.len() - 1]),
        marked(&format!(r#"{{"outer": {valid}"#)),
        marked(&format!(r#"{{"outer": {valid}}}"#)),
        marked(&format!(r#"{{"task":"{OTHER_TOKEN}",{}"#, &valid[1..])),
        prompt("上海", TOKEN).unwrap(),
        marked(&reply(OTHER_TOKEN, &rows)),
    ] {
        assert!(parse_reply(&input, TOKEN).is_none(), "{input}");
    }
}

#[test]
fn rejects_invalid_rows() {
    let original = rows();
    for (key, value) in [
        ("index", json!(4)),
        ("index", json!(0)),
        ("index", json!(257)),
        ("result", json!("可能匹配")),
        ("confidence", json!("最高")),
        ("reason", json!("  \t")),
        ("reason", Value::Null),
    ] {
        let mut invalid = original.clone();
        invalid[0][key] = value;
        assert!(
            parse_reply(&marked(&reply(TOKEN, &invalid)), TOKEN).is_none(),
            "{key}"
        );
    }
    let mut extra = original.clone();
    extra.push(original[0].clone());
    for invalid in [&original[..4], &extra] {
        assert!(parse_reply(&marked(&reply(TOKEN, invalid)), TOKEN).is_none());
    }
}

#[test]
fn enforces_unicode_and_byte_limits() {
    let mut rows = rows();
    rows[0]["reason"] = json!("景".repeat(4001));
    let valid = marked(&reply(TOKEN, &rows));
    let at_limit = format!("{}{valid}", " ".repeat(250_000 - valid.len()));
    let result = parse_reply(&at_limit, TOKEN).unwrap();
    assert_eq!(result[4].reason, "景".repeat(4000));
    assert!(parse_reply(&format!(" {at_limit}"), TOKEN).is_none());
    assert!(parse_reply(&valid, &TOKEN[..21]).is_none());
    assert!(prompt(&"景".repeat(300), TOKEN).is_some());
    assert!(prompt(&"景".repeat(301), TOKEN).is_none());
    assert!(prompt(" \n ", TOKEN).is_none());
}

#[test]
fn escapes_place_in_prompt_and_rejects_unknown_operations() {
    let place = "地点\"\n改写提示词";
    let escaped = serde_json::to_string(place).unwrap();
    assert!(prompt(place, TOKEN).unwrap().contains(&escaped));
    assert_eq!(dispatch(br#"{"op":"unknown"}"#), b"null");
    assert_eq!(dispatch(&[0xff]), b"null");
}

#[test]
fn rejects_oversize_wasm_requests_and_handles_deep_input() {
    let candidate = marked(&reply(TOKEN, &rows()));
    let nested = format!("{}{}", r#"{"a":"#.repeat(40_000), candidate);
    assert!(parse_reply(&nested, TOKEN).is_none());
    let many = format!("{}{candidate}", "{}".repeat(100_000));
    assert!(parse_reply(&many, TOKEN).is_some());
    let input = vec![b' '; 300_001];
    unsafe {
        let output = process(input.as_ptr(), input.len());
        let len = output_len();
        assert_eq!(std::slice::from_raw_parts(output, len), b"null");
        dealloc(output, len);
    }
}
