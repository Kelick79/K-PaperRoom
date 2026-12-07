// 앱 전용 기록 폴더(<작업 폴더>/.paperroom)에 작업 지시와 문서 버전을 남긴다.
// git을 쓰지 않는 이유: 문서 폴더가 Google Drive 같은 곳일 수 있어서다.
//
// .paperroom/
//   tasks.json                      작업 지시(코멘트) 목록. 화면이 모양을 정하고 Rust는 그대로 저장한다.
//   versions/<문서 상대 경로>/       문서가 바뀌기 직전의 내용
//       <id>.md
//       index.json                  [{id, created, reason}]

use crate::i18n::{tr, trf};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::AppState;

pub const RECORD_DIR: &str = ".paperroom";
/// 예전 이름(MD Viewer 시절)의 기록 폴더. 폴더를 열 때 .paperroom 으로 옮긴다.
pub const OLD_RECORD_DIR: &str = ".mdviewer";
/// 문서 하나에 남기는 이전 버전의 최대 개수. 넘으면 가장 오래된 것부터 지운다.
pub const MAX_VERSIONS: usize = 50;

#[derive(Serialize, Deserialize, Clone)]
pub struct VersionInfo {
    pub id: String,
    /// 유닉스 시간(밀리초)
    pub created: u64,
    pub reason: String,
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// 창마다 따로 연 작업 폴더를 돌려준다.
pub fn root_of(state: &tauri::State<AppState>, window: &tauri::Window) -> Result<PathBuf, String> {
    state.root.lock().unwrap().get(window.label()).cloned().ok_or_else(|| tr("err.openFolderFirst"))
}

/// 열린 폴더 안의 파일인지 확인하고 (절대 경로, 폴더 기준 상대 경로)를 돌려준다.
pub fn inside_root(root: &Path, path: &str) -> Result<(PathBuf, PathBuf), String> {
    let p = Path::new(path);
    let abs = if p.exists() {
        fs::canonicalize(p).map_err(|e| e.to_string())?
    } else {
        // 아직 없는 파일(새 문서, 새 폴더 포함)이면 가장 가까운 실제 상위 폴더로 확인하고 나머지를 붙인다.
        use std::path::Component;
        if p.components().any(|c| matches!(c, Component::ParentDir | Component::CurDir)) {
            return Err(tr("err.badPath"));
        }
        let mut existing = p.to_path_buf();
        let mut rest: Vec<std::ffi::OsString> = vec![];
        while !existing.exists() {
            rest.push(existing.file_name().ok_or_else(|| tr("err.badPath"))?.to_os_string());
            existing = existing.parent().ok_or_else(|| tr("err.badPath"))?.to_path_buf();
        }
        let mut abs = fs::canonicalize(&existing).map_err(|e| trf("err.folderMissing", &[("e", &e)]))?;
        for part in rest.iter().rev() {
            abs.push(part);
        }
        abs
    };
    let rel = abs.strip_prefix(root).map_err(|_| tr("err.outsideRoot"))?.to_path_buf();
    if rel.components().next().map(|c| c.as_os_str() == RECORD_DIR || c.as_os_str() == OLD_RECORD_DIR).unwrap_or(false) {
        return Err(tr("err.recordFolder"));
    }
    Ok((abs, rel))
}

/// 예전 기록 폴더(.mdviewer)가 있으면 .paperroom 으로 옮긴다. 둘 다 있으면 없는 것만 옮겨 합친다.
pub fn migrate_record_dir(root: &Path) {
    let old = root.join(OLD_RECORD_DIR);
    if !old.is_dir() {
        return;
    }
    let new = root.join(RECORD_DIR);
    if !new.exists() {
        if fs::rename(&old, &new).is_ok() {
            return;
        }
    }
    fn merge(from: &Path, to: &Path) {
        let _ = fs::create_dir_all(to);
        if let Ok(rd) = fs::read_dir(from) {
            for e in rd.flatten() {
                let src = e.path();
                let dst = to.join(e.file_name());
                if src.is_dir() {
                    merge(&src, &dst);
                } else if !dst.exists() {
                    let _ = fs::rename(&src, &dst).or_else(|_| fs::copy(&src, &dst).map(|_| ()));
                }
            }
        }
    }
    merge(&old, &new);
    let _ = fs::remove_dir_all(&old);
}

fn versions_dir(root: &Path, rel: &Path) -> PathBuf {
    root.join(RECORD_DIR).join("versions").join(rel)
}

fn read_index(dir: &Path) -> Vec<VersionInfo> {
    fs::read_to_string(dir.join("index.json")).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

fn write_index(dir: &Path, list: &[VersionInfo]) -> Result<(), String> {
    fs::write(dir.join("index.json"), serde_json::to_string_pretty(list).unwrap()).map_err(|e| e.to_string())
}

// ---------- 작업 지시 ----------

#[tauri::command]
pub fn load_tasks(window: tauri::Window, state: tauri::State<AppState>) -> Result<serde_json::Value, String> {
    let root = root_of(&state, &window)?;
    let p = root.join(RECORD_DIR).join("tasks.json");
    Ok(fs::read_to_string(p).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(serde_json::json!([])))
}

#[tauri::command]
pub fn save_tasks(tasks: serde_json::Value, window: tauri::Window, state: tauri::State<AppState>) -> Result<(), String> {
    let root = root_of(&state, &window)?;
    let dir = root.join(RECORD_DIR);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let tmp = dir.join("tasks.json.tmp");
    fs::write(&tmp, serde_json::to_string_pretty(&tasks).unwrap()).map_err(|e| e.to_string())?;
    fs::rename(&tmp, dir.join("tasks.json")).map_err(|e| trf("err.tasksSave", &[("e", &e)]))
}

// ---------- 버전 ----------

/// 문서를 새 내용으로 바꾼다. 바꾸기 전 내용은 버전으로 남긴다.
#[tauri::command]
pub fn write_with_version(path: String, content: String, reason: String, keep: Option<usize>, window: tauri::Window, state: tauri::State<AppState>) -> Result<(), String> {
    let root = root_of(&state, &window)?;
    let (abs, rel) = inside_root(&root, &path)?;
    if abs.exists() {
        let old = fs::read(&abs).map_err(|e| e.to_string())?;
        if old == content.as_bytes() {
            return Ok(());
        }
        let dir = versions_dir(&root, &rel);
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let created = now_ms();
        let id = created.to_string();
        fs::write(dir.join(format!("{id}.md")), &old).map_err(|e| trf("err.versionSave", &[("e", &e)]))?;
        let mut list = read_index(&dir);
        list.push(VersionInfo { id, created, reason });
        // 폐기 규칙: 오래된 것부터 지운다.
        let keep = keep.unwrap_or(MAX_VERSIONS).clamp(1, 1000);
        while list.len() > keep {
            let gone = list.remove(0);
            let _ = fs::remove_file(dir.join(format!("{}.md", gone.id)));
        }
        write_index(&dir, &list)?;
    } else if let Some(parent) = abs.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(&abs, content.as_bytes()).map_err(|e| trf("err.docSave", &[("e", &e)]))
}

#[tauri::command]
pub fn list_versions(path: String, window: tauri::Window, state: tauri::State<AppState>) -> Result<Vec<VersionInfo>, String> {
    let root = root_of(&state, &window)?;
    let (_, rel) = inside_root(&root, &path)?;
    let mut list = read_index(&versions_dir(&root, &rel));
    list.reverse(); // 최신이 먼저
    Ok(list)
}

#[tauri::command]
pub fn read_version(path: String, id: String, window: tauri::Window, state: tauri::State<AppState>) -> Result<String, String> {
    if !id.chars().all(|c| c.is_ascii_digit()) {
        return Err(tr("err.badVersion"));
    }
    let root = root_of(&state, &window)?;
    let (_, rel) = inside_root(&root, &path)?;
    let bytes = fs::read(versions_dir(&root, &rel).join(format!("{id}.md"))).map_err(|e| trf("err.versionRead", &[("e", &e)]))?;
    Ok(String::from_utf8_lossy(&bytes).to_string())
}

// ---------- 파생 문서(브랜치) 기록, 파일 확인 ----------

/// 원본 → 파생 문서 목록. {"원본 상대 경로": ["파생 상대 경로", ...]}
#[tauri::command]
pub fn load_branches(window: tauri::Window, state: tauri::State<AppState>) -> Result<serde_json::Value, String> {
    let root = root_of(&state, &window)?;
    let p = root.join(RECORD_DIR).join("branches.json");
    Ok(fs::read_to_string(p).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(serde_json::json!({})))
}

#[tauri::command]
pub fn save_branches(branches: serde_json::Value, window: tauri::Window, state: tauri::State<AppState>) -> Result<(), String> {
    let root = root_of(&state, &window)?;
    let dir = root.join(RECORD_DIR);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    fs::write(dir.join("branches.json"), serde_json::to_string_pretty(&branches).unwrap()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn path_exists(path: String, window: tauri::Window, state: tauri::State<AppState>) -> Result<bool, String> {
    let root = root_of(&state, &window)?;
    let (abs, _) = inside_root(&root, &path)?;
    Ok(abs.exists())
}
// ---------- 폴더 색인 ----------

pub const INDEX_FILE: &str = "_index.md";

fn doc_title(p: &Path) -> String {
    let text = fs::read_to_string(p).unwrap_or_default();
    let mut lines = text.lines();
    // frontmatter의 title을 먼저 본다.
    if text.starts_with("---") {
        lines.next();
        for l in lines.by_ref() {
            if l.trim() == "---" {
                break;
            }
            if let Some(v) = l.strip_prefix("title:") {
                let v = v.trim().trim_matches('"').trim_matches('\'');
                if !v.is_empty() {
                    return v.to_string();
                }
            }
        }
    }
    for l in lines {
        if let Some(h) = l.strip_prefix("# ") {
            return h.trim().to_string();
        }
    }
    String::new()
}

fn md_stem(name: &str) -> Option<&str> {
    let lower = name.to_ascii_lowercase();
    if lower.ends_with(".md") {
        Some(&name[..name.len() - 3])
    } else if lower.ends_with(".markdown") {
        Some(&name[..name.len() - 9])
    } else {
        None
    }
}

/// 폴더 안 문서와 하위 폴더 목록으로 _index.md 를 다시 만든다. AI와 사람이 "있는데 못 찾는" 일을 막는다.
#[tauri::command]
pub fn update_folder_index(dir: String, keep: Option<usize>, window: tauri::Window, state: tauri::State<AppState>) -> Result<String, String> {
    let root = root_of(&state, &window)?;
    let abs = fs::canonicalize(&dir).map_err(|e| trf("err.folderMissing", &[("e", &e)]))?;
    if !abs.starts_with(&root) || !abs.is_dir() {
        return Err(tr("err.notInRoot"));
    }
    let mut docs = vec![];
    let mut subs = vec![];
    for e in fs::read_dir(&abs).map_err(|e| e.to_string())?.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || name == INDEX_FILE {
            continue;
        }
        let p = e.path();
        if p.is_dir() {
            let count = fs::read_dir(&p).map(|r| r.flatten().filter(|x| { let n = x.file_name().to_string_lossy().to_string(); n != INDEX_FILE && md_stem(&n).is_some() }).count()).unwrap_or(0);
            subs.push((name, count));
        } else if let Some(stem) = md_stem(&name) {
            docs.push((stem.to_string(), doc_title(&p)));
        }
    }
    docs.sort_by_key(|d| d.0.to_lowercase());
    subs.sort_by_key(|d| d.0.to_lowercase());
    let folder_name = abs.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let mut out = String::new();
    out.push_str("---\ngenerated_by: paperroom\nkind: folder-index\n---\n\n");
    out.push_str(&format!("# {}\n\n", trf("index.title", &[("folder", &folder_name)])));
    out.push_str(&format!("> {}\n\n", tr("index.note")));
    if !subs.is_empty() {
        out.push_str(&format!("## {}\n\n", tr("index.subfolders")));
        for (s, c) in &subs {
            out.push_str(&format!("- [{s}](<./{s}/{INDEX_FILE}>) · {}\n", trf("index.docCount", &[("n", c)])));
        }
        out.push('\n');
    }
    out.push_str(&format!("## {}\n\n", trf("index.docs", &[("n", &docs.len())])));
    for (stem, title) in &docs {
        if title.is_empty() || title == stem {
            out.push_str(&format!("- [[{stem}]]\n"));
        } else {
            out.push_str(&format!("- [[{stem}]] · {title}\n"));
        }
    }
    let target = abs.join(INDEX_FILE);
    let path = target.to_string_lossy().to_string();
    // 내용이 같으면 쓰지 않는다(버전도 안 늘어남).
    if fs::read_to_string(&target).map(|t| t == out).unwrap_or(false) {
        return Ok(path);
    }
    write_with_version(path.clone(), out, tr("index.reason"), keep, window, state)?;
    Ok(path)
}
// ---------- 폴더별 태그 사전 ----------

/// {"폴더 상대 경로(맨 위 폴더 단위, 맨 위는 \"\")": ["태그", ...]}
#[tauri::command]
pub fn load_tag_dict(window: tauri::Window, state: tauri::State<AppState>) -> Result<serde_json::Value, String> {
    let root = root_of(&state, &window)?;
    let p = root.join(RECORD_DIR).join("tags.json");
    Ok(fs::read_to_string(p).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(serde_json::json!({})))
}

#[tauri::command]
pub fn save_tag_dict(dict: serde_json::Value, window: tauri::Window, state: tauri::State<AppState>) -> Result<(), String> {
    let root = root_of(&state, &window)?;
    let dir = root.join(RECORD_DIR);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    fs::write(dir.join("tags.json"), serde_json::to_string_pretty(&dict).unwrap()).map_err(|e| e.to_string())
}
// ---------- 작업 지시 부분 저장 (여러 창이 같은 폴더를 열어도 서로 덮어쓰지 않게) ----------

fn tasks_lock() -> &'static std::sync::Mutex<()> {
    static L: std::sync::OnceLock<std::sync::Mutex<()>> = std::sync::OnceLock::new();
    L.get_or_init(|| std::sync::Mutex::new(()))
}

/// 바뀐 지시(upserts)와 지운 지시(removes)만 파일에 반영하고, 합쳐진 전체 목록을 돌려준다.
#[tauri::command]
pub fn patch_tasks(upserts: Vec<serde_json::Value>, removes: Vec<String>, window: tauri::Window, state: tauri::State<AppState>) -> Result<serde_json::Value, String> {
    let root = root_of(&state, &window)?;
    let _guard = tasks_lock().lock().unwrap();
    let dir = root.join(RECORD_DIR);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = dir.join("tasks.json");
    let mut list: Vec<serde_json::Value> = fs::read_to_string(&file).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    let id_of = |v: &serde_json::Value| v.get("id").and_then(|x| x.as_str()).unwrap_or("").to_string();
    list.retain(|v| !removes.contains(&id_of(v)));
    for u in upserts {
        let id = id_of(&u);
        if let Some(slot) = list.iter_mut().find(|v| id_of(v) == id) {
            *slot = u;
        } else {
            list.push(u);
        }
    }
    let out = serde_json::Value::Array(list);
    let tmp = dir.join("tasks.json.tmp");
    fs::write(&tmp, serde_json::to_string_pretty(&out).unwrap()).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &file).map_err(|e| trf("err.tasksSave", &[("e", &e)]))?;
    Ok(out)
}
// ---------- 번역본 캐시 ----------
// .paperroom/translations/<언어>/<문서 상대 경로>.json = {"<원문 문단 해시>": "<번역>"}
// 문서 파일에는 아무것도 쓰지 않는다. 바뀐 문단만 다시 번역하려고 문단 해시를 열쇠로 쓴다.

fn translation_file(root: &Path, path: &str, lang: &str) -> Result<PathBuf, String> {
    if lang.is_empty() || lang.len() > 16 || !lang.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err(tr("err.badPath"));
    }
    let (_, rel) = inside_root(root, path)?;
    let mut p = root.join(RECORD_DIR).join("translations").join(lang).join(rel);
    let name = format!("{}.json", p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default());
    p.set_file_name(name);
    Ok(p)
}

#[tauri::command]
pub fn load_translation(path: String, lang: String, window: tauri::Window, state: tauri::State<AppState>) -> Result<serde_json::Value, String> {
    let root = root_of(&state, &window)?;
    let p = translation_file(&root, &path, &lang)?;
    Ok(fs::read_to_string(p).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(serde_json::json!({})))
}

/// 번역 묶음 하나가 끝날 때마다 부른다. 지금 원문에 없는 문단의 번역은 화면이 빼고 보낸다.
#[tauri::command]
pub fn save_translation(path: String, lang: String, map: serde_json::Value, window: tauri::Window, state: tauri::State<AppState>) -> Result<(), String> {
    let root = root_of(&state, &window)?;
    let p = translation_file(&root, &path, &lang)?;
    if let Some(dir) = p.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let tmp = p.with_extension("json.tmp");
    fs::write(&tmp, serde_json::to_string(&map).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &p).map_err(|e| e.to_string())
}
