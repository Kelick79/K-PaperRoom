// 최근에 연 폴더 목록. 앱 설정 폴더의 recent.json 에 둔다(문서 폴더에는 아무것도 쓰지 않는다).
// 여러 창이 동시에 고칠 수 있으므로 읽고-고치고-쓰기를 한 번에 잠근다.
// 목록에서 빼도 폴더와 파일은 그대로다(Obsidian "목록에서 빼기"와 같은 뜻).

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::Manager;

/// 고정하지 않은 항목은 이 수까지만 남긴다(오래된 것부터 빠짐).
const KEEP: usize = 20;

static LOCK: Mutex<()> = Mutex::new(());

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Recent {
    pub path: String,
    #[serde(default)]
    pub pinned: bool,
    /// 마지막으로 연 때(유닉스 초)
    #[serde(default)]
    pub opened: u64,
    /// 화면에 줄 때만 채운다: 지금도 폴더가 있는지
    #[serde(default, skip_deserializing)]
    pub exists: bool,
}

fn file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("recent.json"))
}

fn load(p: &Path) -> Vec<Recent> {
    fs::read_to_string(p).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

fn save(p: &Path, list: &[Recent]) -> Result<(), String> {
    let tmp = p.with_extension("json.tmp");
    fs::write(&tmp, serde_json::to_string_pretty(list).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    fs::rename(&tmp, p).map_err(|e| e.to_string())
}

/// 같은 폴더를 다르게 적어도(대소문자, 끝의 \, \\?\) 한 항목으로 본다.
fn key(p: &str) -> String {
    let s = crate::index::plain(Path::new(p));
    s.trim_end_matches(['\\', '/']).replace('/', "\\").to_lowercase()
}

fn now() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// 목록 순서: 고정한 것 먼저, 그 안에서는 최근에 연 순.
fn sort(list: &mut [Recent]) {
    list.sort_by(|a, b| b.pinned.cmp(&a.pinned).then(b.opened.cmp(&a.opened)));
}

fn touch_in(list: &mut Vec<Recent>, path: &str, at: u64) {
    let shown = fs::canonicalize(path).map(|p| crate::index::plain(&p)).unwrap_or_else(|_| path.to_string());
    let k = key(&shown);
    let pinned = list.iter().any(|r| key(&r.path) == k && r.pinned);
    list.retain(|r| key(&r.path) != k);
    list.push(Recent { path: shown, pinned, opened: at, exists: true });
    sort(list);
    let mut unpinned = 0;
    list.retain(|r| {
        if r.pinned {
            return true;
        }
        unpinned += 1;
        unpinned <= KEEP
    });
}

fn edit(app: &tauri::AppHandle, f: impl FnOnce(&mut Vec<Recent>)) -> Result<Vec<Recent>, String> {
    let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let p = file(app)?;
    let mut list = load(&p);
    f(&mut list);
    sort(&mut list);
    save(&p, &list)?;
    Ok(with_exists(list))
}

fn with_exists(mut list: Vec<Recent>) -> Vec<Recent> {
    for r in &mut list {
        r.exists = Path::new(&r.path).is_dir();
    }
    list
}

#[tauri::command]
pub fn recent_list(app: tauri::AppHandle) -> Result<Vec<Recent>, String> {
    let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut list = load(&file(&app)?);
    sort(&mut list);
    Ok(with_exists(list))
}

/// 폴더를 열 때마다 부른다. 맨 앞으로 올리고 연 시각을 갱신한다.
#[tauri::command]
pub fn recent_touch(app: tauri::AppHandle, path: String) -> Result<Vec<Recent>, String> {
    let at = now();
    edit(&app, |l| touch_in(l, &path, at))
}

#[tauri::command]
pub fn recent_remove(app: tauri::AppHandle, path: String) -> Result<Vec<Recent>, String> {
    let k = key(&path);
    edit(&app, |l| l.retain(|r| key(&r.path) != k))
}

#[tauri::command]
pub fn recent_pin(app: tauri::AppHandle, path: String, pinned: bool) -> Result<Vec<Recent>, String> {
    let k = key(&path);
    edit(&app, |l| {
        for r in l.iter_mut().filter(|r| key(&r.path) == k) {
            r.pinned = pinned;
        }
    })
}

/// 고정하지 않은 항목만 비운다.
#[tauri::command]
pub fn recent_clear(app: tauri::AppHandle) -> Result<Vec<Recent>, String> {
    edit(&app, |l| l.retain(|r| r.pinned))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn touch_dedupes_keeps_pin_and_caps() {
        let mut l = vec![];
        touch_in(&mut l, "/tmp/a", 1);
        touch_in(&mut l, "/tmp/b", 2);
        l[1].pinned = true; // a
        touch_in(&mut l, "/tmp/A/", 3); // 같은 폴더로 본다(대소문자·끝 슬래시)
        assert_eq!(l.len(), 2);
        assert!(l[0].pinned, "고정은 유지되고 맨 앞");
        for i in 0..30 {
            touch_in(&mut l, &format!("/tmp/x{i}"), 10 + i);
        }
        assert_eq!(l.iter().filter(|r| !r.pinned).count(), KEEP);
        assert!(l.iter().any(|r| r.pinned), "고정한 건 개수 제한에서 빠지지 않는다");
        assert_eq!(l[1].path, "/tmp/x29", "고정 다음은 가장 최근");
    }
}
