// 문서 한 개에서 제목·태그(frontmatter)와 연결(위키 링크, 상대 링크)을 뽑는다. 폴더 전체 색인은 index.rs.

/// frontmatter에서 title과 tags를 읽는다. tags는 [a, b] 꼴과 "- a" 목록 꼴을 모두 받는다.
pub fn frontmatter(text: &str) -> (String, Vec<String>) {
    let text = text.trim_start_matches('\u{feff}');
    let mut title = String::new();
    let mut tags = vec![];
    if text.starts_with("---") {
        let mut in_tags = false;
        for l in text.lines().skip(1) {
            if l.trim() == "---" {
                break;
            }
            let clean = |s: &str| s.trim().trim_matches('"').trim_matches('\'').trim_start_matches('#').to_string();
            if in_tags {
                if let Some(v) = l.trim_start().strip_prefix("- ") {
                    tags.push(clean(v));
                    continue;
                }
                in_tags = false;
            }
            if let Some(v) = l.strip_prefix("title:") {
                title = clean(v);
            } else if let Some(v) = l.strip_prefix("tags:").or_else(|| l.strip_prefix("tag:")) {
                let v = v.trim();
                if v.is_empty() {
                    in_tags = true;
                } else {
                    tags.extend(v.trim_start_matches('[').trim_end_matches(']').split(',').map(clean).filter(|s| !s.is_empty()));
                }
            }
        }
    }
    if title.is_empty() {
        if let Some(h) = text.lines().find_map(|l| l.strip_prefix("# ")) {
            title = h.trim().to_string();
        }
    }
    (title, tags)
}

pub fn links(text: &str) -> Vec<String> {
    let mut out = vec![];
    let mut in_code = false;
    for line in text.lines() {
        let t = line.trim_start();
        if t.starts_with("```") || t.starts_with("~~~") {
            in_code = !in_code;
            continue;
        }
        if in_code {
            continue;
        }
        // [[대상|별칭]] / [[대상#제목]]
        let mut rest = line;
        while let Some(s) = rest.find("[[") {
            let after = &rest[s + 2..];
            let Some(e) = after.find("]]") else { break };
            let inner = &after[..e];
            let target = inner.split('|').next().unwrap_or("").split('#').next().unwrap_or("").trim();
            if !target.is_empty() {
                out.push(target.to_string());
            }
            rest = &after[e + 2..];
        }
        // [글](상대경로.md)
        let mut rest = line;
        while let Some(s) = rest.find("](") {
            let after = &rest[s + 2..];
            let Some(e) = after.find(')') else { break };
            let href = after[..e].trim().trim_start_matches('<').trim_end_matches('>');
            let path = href.split('#').next().unwrap_or("");
            let lower = path.to_lowercase();
            if !href.contains("://") && (lower.ends_with(".md") || lower.ends_with(".markdown")) {
                out.push(format!("./{path}"));
            }
            rest = &after[e + 1..];
        }
    }
    out
}
