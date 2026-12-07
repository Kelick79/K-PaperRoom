// Rust 쪽 문구(오류 메시지, 폴더 색인, 음성 모델 설명)의 언어.
// 화면이 set_ui_lang 으로 화면 언어를 알려 준다. 알려 주기 전에는 Windows 언어를 따르고, 지원하지 않으면 영어.
// 문구는 locales/backend.json 에 언어별로 모아 두고 앱에 넣어 빌드한다(추가 다운로드 없음).

use std::collections::HashMap;
use std::sync::{OnceLock, RwLock};

type Table = HashMap<String, HashMap<String, String>>;

const SUPPORTED: &[&str] = &["en", "ko", "ja", "zh-CN", "es", "de", "fr", "pt-BR"];

fn table() -> &'static Table {
    static T: OnceLock<Table> = OnceLock::new();
    T.get_or_init(|| serde_json::from_str(include_str!("../locales/backend.json")).unwrap_or_default())
}

fn lang_cell() -> &'static RwLock<String> {
    static L: OnceLock<RwLock<String>> = OnceLock::new();
    L.get_or_init(|| RwLock::new(match_locale(&os_locale_tag()).unwrap_or("en").to_string()))
}

fn os_locale_tag() -> String {
    sys_locale::get_locale().unwrap_or_default()
}

/// "ko-KR", "zh-Hans-CN", "pt_BR" 같은 태그를 지원 언어로. 번체 중국어는 지원하지 않는다.
pub fn match_locale(tag: &str) -> Option<&'static str> {
    let t = tag.replace('_', "-").to_lowercase();
    let base = t.split('-').next().unwrap_or("");
    match base {
        "zh" => {
            if ["-hant", "-tw", "-hk", "-mo"].iter().any(|x| t.contains(x)) { None } else { Some("zh-CN") }
        }
        "pt" => Some("pt-BR"),
        _ => SUPPORTED.iter().copied().find(|l| *l == base),
    }
}

/// 문구 꺼내기. 그 언어에 없으면 영어, 영어에도 없으면 키 그대로.
pub fn tr(key: &str) -> String {
    let lang = lang_cell().read().map(|l| l.clone()).unwrap_or_else(|_| "en".into());
    let t = table();
    t.get(&lang)
        .and_then(|m| m.get(key))
        .or_else(|| t.get("en").and_then(|m| m.get(key)))
        .cloned()
        .unwrap_or_else(|| key.to_string())
}

/// {name} 자리를 채워서 꺼내기
pub fn trf(key: &str, args: &[(&str, &dyn std::fmt::Display)]) -> String {
    let mut s = tr(key);
    for (k, v) in args {
        s = s.replace(&format!("{{{k}}}"), &v.to_string());
    }
    s
}

/// Windows 화면 언어 태그(예: "ko-KR"). 화면이 기본 언어를 정할 때 쓴다.
#[tauri::command]
pub fn os_locale() -> Option<String> {
    sys_locale::get_locale()
}

/// 화면 언어가 정해지거나 바뀌면 화면이 알려 준다.
#[tauri::command]
pub fn set_ui_lang(lang: String) {
    if SUPPORTED.contains(&lang.as_str()) {
        if let Ok(mut l) = lang_cell().write() {
            *l = lang;
        }
    }
}
