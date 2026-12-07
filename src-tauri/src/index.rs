// 문서 색인: 폴더 전체 문서의 제목·태그·링크를 모아 둔다. 그래프·태그 제안이 쓴다.
//
// 원칙: 색인은 버려도 되는 캐시이고 진짜는 파일이다.
// - 파일마다 (상대 경로, 수정 시각, 크기)를 기억한다. 다음에는 수정 시각·크기만 훑어보고(내용은 안 엶)
//   달라진 파일만 다시 읽는다. 시각은 "더 새로운가"가 아니라 "같은가"로 비교한다
//   (다른 PC에서 동기화된 파일은 예전 시각을 달고 올 수 있다).
// - 읽는 동안 몇 초마다 저장한다. 중간에 앱을 끄거나 PC가 잠들어도 저장된 만큼은 다음에 "안 바뀜"으로 걸러지므로
//   끊긴 데서 이어 하는 것이 따로 체크포인트 없이 된다.
// - 저장 위치는 문서 폴더가 아니라 이 PC의 앱 데이터 폴더(index/<폴더 해시>.json)다.
//   문서 폴더가 구글 드라이브면 자주 바뀌는 큰 파일이 PC 사이로 동기화되며 충돌 사본을 만들기 때문이다.
// - 파일이 깨졌거나 형식 버전이 다르면 버리고 처음부터 만든다.
// - 같은 폴더를 연 창이 여럿이어도 색인은 하나를 함께 쓰고, 갱신은 한 번에 하나만 돈다.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, UNIX_EPOCH};
use tauri::{Emitter, Manager};

use crate::graph::{frontmatter, links};
use crate::records::{root_of, RECORD_DIR};
use crate::AppState;

const INDEX_VERSION: u32 = 1;
/// 한 번에 읽는 스레드 수. 디스크·동기화 폴더를 너무 두드리지 않게 작게 둔다.
const READERS: usize = 4;
/// 읽는 동안 이 간격마다 저장한다.
const SAVE_EVERY: Duration = Duration::from_secs(3);

#[derive(Serialize, Deserialize, Clone)]
struct Entry {
    mtime: u64,
    size: u64,
    title: String,
    tags: Vec<String>,
    links: Vec<String>,
}

#[derive(Serialize, Deserialize, Default)]
struct Stored {
    version: u32,
    root: String,
    /// 작업 폴더 기준 상대 경로 → 항목
    entries: HashMap<String, Entry>,
}

#[derive(Serialize, Clone, Default)]
pub struct ScanStats {
    /// 수정 시각·크기만 훑는 데 걸린 시간(ms)
    stat_ms: u64,
    /// 바뀐 파일을 읽는 데 걸린 시간(ms)
    read_ms: u64,
    /// 이번에 다시 읽은 파일 수
    read_count: usize,
    /// 온라인 전용(내려받지 않은) 파일이라 읽지 않은 수
    skipped_online: usize,
    /// 마지막 갱신이 끝난 시각(유닉스 ms). 0이면 아직 한 번도 안 끝남
    finished_at: u64,
}

struct Index {
    root: PathBuf,
    file: Option<PathBuf>,
    entries: HashMap<String, Entry>,
    loaded: bool,
    stats: ScanStats,
}

struct Shared {
    data: Mutex<Index>,
    running: AtomicBool,
}

fn all() -> &'static Mutex<HashMap<PathBuf, Arc<Shared>>> {
    static M: OnceLock<Mutex<HashMap<PathBuf, Arc<Shared>>>> = OnceLock::new();
    M.get_or_init(Default::default)
}

/// 바뀌지 않는 간단한 해시(FNV-1a). Rust 버전이 바뀌어도 같은 폴더는 같은 파일 이름이 되게.
fn fnv(s: &str) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in s.bytes() {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

fn cache_path(app: &tauri::AppHandle, root: &Path, ext: &str) -> Option<PathBuf> {
    let dir = app.path().app_local_data_dir().ok()?.join("index");
    let key = root.to_string_lossy().to_lowercase();
    Some(dir.join(format!("{:016x}.{ext}", fnv(&key))))
}

fn shared_for(app: &tauri::AppHandle, root: &Path) -> Arc<Shared> {
    let mut m = all().lock().unwrap();
    m.entry(root.to_path_buf())
        .or_insert_with(|| {
            Arc::new(Shared {
                data: Mutex::new(Index { root: root.to_path_buf(), file: cache_path(app, root, "json"), entries: HashMap::new(), loaded: false, stats: ScanStats::default() }),
                running: AtomicBool::new(false),
            })
        })
        .clone()
}

fn ensure_loaded(idx: &mut Index) {
    if idx.loaded {
        return;
    }
    idx.loaded = true;
    let Some(f) = &idx.file else { return };
    let Ok(bytes) = fs::read(f) else { return };
    if let Ok(s) = serde_json::from_slice::<Stored>(&bytes) {
        if s.version == INDEX_VERSION && Path::new(&s.root) == idx.root {
            idx.entries = s.entries;
        }
    }
}

/// 임시 파일에 쓰고 이름을 바꿔 덮는다. 쓰는 도중에 끊겨도 예전 색인은 멀쩡하다.
fn save(idx: &Index) {
    let Some(f) = &idx.file else { return };
    let stored = Stored { version: INDEX_VERSION, root: idx.root.to_string_lossy().to_string(), entries: idx.entries.clone() };
    let Ok(json) = serde_json::to_vec(&stored) else { return };
    if let Some(dir) = f.parent() {
        let _ = fs::create_dir_all(dir);
    }
    let tmp = f.with_extension("json.tmp");
    if fs::write(&tmp, json).is_ok() {
        let _ = fs::rename(&tmp, f);
    }
}

pub const SKIP_DIRS: &[&str] = &["node_modules", "target"];

pub fn is_md_name(lower: &str) -> bool {
    lower.ends_with(".md") || lower.ends_with(".markdown")
}

struct Seen {
    rel: String,
    abs: PathBuf,
    mtime: u64,
    size: u64,
    online_only: bool,
}

#[cfg(windows)]
fn online_only(md: &fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    // FILE_ATTRIBUTE_OFFLINE | RECALL_ON_OPEN | RECALL_ON_DATA_ACCESS: 열면 내려받기가 시작되는 파일
    md.file_attributes() & (0x1000 | 0x40000 | 0x400000) != 0
}
#[cfg(not(windows))]
fn online_only(_md: &fs::Metadata) -> bool {
    false
}

/// 내용은 열지 않고 MD 파일의 수정 시각과 크기만 모은다.
fn stat_walk(dir: &Path, root: &Path, out: &mut Vec<Seen>, depth: usize) {
    if depth > 32 {
        return;
    }
    let Ok(rd) = fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || name == RECORD_DIR {
            continue;
        }
        let Ok(ft) = e.file_type() else { continue };
        let p = e.path();
        if ft.is_dir() {
            if !SKIP_DIRS.contains(&name.as_str()) {
                stat_walk(&p, root, out, depth + 1);
            }
        } else if ft.is_file() && is_md_name(&name.to_lowercase()) {
            let Ok(md) = e.metadata() else { continue };
            let mtime = md.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_millis() as u64).unwrap_or(0);
            let rel = p.strip_prefix(root).map(|r| r.to_string_lossy().to_string()).unwrap_or_default();
            out.push(Seen { rel, abs: p, mtime, size: md.len(), online_only: online_only(&md) });
        }
    }
}

fn parse(abs: &Path, mtime: u64, size: u64) -> Option<Entry> {
    let bytes = fs::read(abs).ok()?;
    let text = String::from_utf8_lossy(&bytes);
    let (title, tags) = frontmatter(&text);
    Some(Entry { mtime, size, title, tags, links: links(&text) })
}

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

#[derive(Serialize, Clone)]
struct Progress {
    root: String,
    done: usize,
    total: usize,
}

/// 색인을 파일과 맞춘다. 바뀐 파일만 읽는다. 끝나면 "index-updated" 를 모든 창에 알린다.
fn refresh(app: &tauri::AppHandle, sh: &Shared) {
    let root = sh.data.lock().unwrap().root.clone();
    let root_s = plain(&root);
    let t0 = Instant::now();
    let mut seen = vec![];
    stat_walk(&root, &root, &mut seen, 0);
    let stat_ms = t0.elapsed().as_millis() as u64;

    // 바뀐 것과 지워진 것을 고른다.
    let mut skipped_online = 0;
    let todo: Vec<Seen> = {
        let mut d = sh.data.lock().unwrap();
        ensure_loaded(&mut d);
        let keep: std::collections::HashSet<&str> = seen.iter().map(|s| s.rel.as_str()).collect();
        d.entries.retain(|k, _| keep.contains(k.as_str()));
        let mut todo = vec![];
        for s in seen {
            let same = d.entries.get(&s.rel).is_some_and(|e| e.mtime == s.mtime && e.size == s.size);
            if same {
                continue;
            }
            if s.online_only {
                skipped_online += 1;
                continue;
            }
            todo.push(s);
        }
        todo
    };

    let total = todo.len();
    let done = AtomicUsize::new(0);
    let next = AtomicUsize::new(0);
    let t1 = Instant::now();
    if total > 0 {
        let _ = app.emit("index-progress", Progress { root: root_s.clone(), done: 0, total });
        std::thread::scope(|scope| {
            for _ in 0..READERS.min(total) {
                scope.spawn(|| loop {
                    let i = next.fetch_add(1, Ordering::SeqCst);
                    let Some(s) = todo.get(i) else { break };
                    if let Some(e) = parse(&s.abs, s.mtime, s.size) {
                        sh.data.lock().unwrap().entries.insert(s.rel.clone(), e);
                    }
                    done.fetch_add(1, Ordering::SeqCst);
                });
            }
            // 진행을 알리고 몇 초마다 저장한다.
            let mut last_save = Instant::now();
            loop {
                std::thread::sleep(Duration::from_millis(250));
                let n = done.load(Ordering::SeqCst);
                let _ = app.emit("index-progress", Progress { root: root_s.clone(), done: n, total });
                if n >= total {
                    break;
                }
                if last_save.elapsed() >= SAVE_EVERY {
                    save(&sh.data.lock().unwrap());
                    last_save = Instant::now();
                }
            }
        });
    }
    let read_ms = t1.elapsed().as_millis() as u64;
    {
        let mut d = sh.data.lock().unwrap();
        d.stats = ScanStats { stat_ms, read_ms, read_count: total, skipped_online, finished_at: now_ms() };
        save(&d);
    }
    sh.running.store(false, Ordering::SeqCst);
    let _ = app.emit("index-updated", Progress { root: root_s, done: total, total });
}

#[derive(Serialize)]
pub struct DocNode {
    /// 작업 폴더 기준 상대 경로
    rel: String,
    path: String,
    title: String,
    tags: Vec<String>,
    /// [[링크]] 대상 이름(확장자 없음) 또는 상대 링크 경로
    links: Vec<String>,
}

#[derive(Serialize)]
pub struct IndexResult {
    /// 이 색인의 폴더 경로. "index-progress"·"index-updated" 이벤트의 root 와 같은 모양이라 화면이 이것으로 비교한다
    /// (화면이 가진 경로는 8.3 짧은 이름·대소문자가 다를 수 있다).
    root: String,
    docs: Vec<DocNode>,
    /// 뒤에서 갱신이 돌고 있으면 true. 끝나면 "index-updated" 이벤트가 온다.
    scanning: bool,
    stats: ScanStats,
}

/// Windows 의 canonicalize 가 붙이는 \\?\ 를 뗀다. 화면(트리)의 경로와 같은 모양이어야 지금 문서를 찾을 수 있다.
pub fn plain(p: &Path) -> String {
    let s = p.to_string_lossy();
    if let Some(r) = s.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{r}")
    } else if let Some(r) = s.strip_prefix(r"\\?\") {
        r.to_string()
    } else {
        s.to_string()
    }
}

fn docs_of(idx: &Index) -> Vec<DocNode> {
    let mut v: Vec<DocNode> = idx
        .entries
        .iter()
        .map(|(rel, e)| DocNode { rel: rel.clone(), path: plain(&idx.root.join(rel)), title: e.title.clone(), tags: e.tags.clone(), links: e.links.clone() })
        .collect();
    v.sort_by(|a, b| a.rel.cmp(&b.rel));
    v
}

fn start(app: &tauri::AppHandle, sh: &Arc<Shared>) -> bool {
    if sh.running.swap(true, Ordering::SeqCst) {
        return false;
    }
    let app = app.clone();
    let sh = sh.clone();
    std::thread::spawn(move || refresh(&app, &sh));
    true
}

/// 저장된 색인을 바로 돌려준다. refresh 면 뒤에서 파일과 맞추기를 시작한다(이미 돌고 있으면 그대로 둔다).
#[tauri::command]
pub async fn index_docs(refresh: bool, app: tauri::AppHandle, window: tauri::Window, state: tauri::State<'_, AppState>) -> Result<IndexResult, String> {
    let root = root_of(&state, &window)?;
    let sh = shared_for(&app, &root);
    let sh2 = sh.clone();
    // 처음 불러오기(디스크 읽기)는 화면을 막지 않게 별도 스레드에서.
    let (docs, stats) = tauri::async_runtime::spawn_blocking(move || {
        let mut d = sh2.data.lock().unwrap();
        ensure_loaded(&mut d);
        (docs_of(&d), d.stats.clone())
    })
    .await
    .map_err(|e| e.to_string())?;
    if refresh {
        start(&app, &sh);
    }
    Ok(IndexResult { root: plain(&root), docs, scanning: sh.running.load(Ordering::SeqCst), stats })
}

/// 파일과 맞춘 뒤의 문서 목록(태그 제안처럼 최신 목록이 꼭 필요할 때).
#[tauri::command]
pub async fn scan_docs(app: tauri::AppHandle, window: tauri::Window, state: tauri::State<'_, AppState>) -> Result<Vec<DocNode>, String> {
    let root = root_of(&state, &window)?;
    let sh = shared_for(&app, &root);
    tauri::async_runtime::spawn_blocking(move || {
        if !sh.running.swap(true, Ordering::SeqCst) {
            refresh(&app, &sh);
        } else {
            while sh.running.load(Ordering::SeqCst) {
                std::thread::sleep(Duration::from_millis(50));
            }
        }
        docs_of(&sh.data.lock().unwrap())
    })
    .await
    .map_err(|e| e.to_string())
}

/// 그래프 점 위치(상대 경로 → [x, y]). 다음에 열 때 그 자리에서 시작한다.
#[tauri::command]
pub fn load_layout(app: tauri::AppHandle, window: tauri::Window, state: tauri::State<AppState>) -> Result<serde_json::Value, String> {
    let root = root_of(&state, &window)?;
    let Some(f) = cache_path(&app, &root, "layout.json") else { return Ok(serde_json::Value::Null) };
    Ok(fs::read(f).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(serde_json::Value::Null))
}

#[tauri::command]
pub fn save_layout(layout: serde_json::Value, app: tauri::AppHandle, window: tauri::Window, state: tauri::State<AppState>) -> Result<(), String> {
    let root = root_of(&state, &window)?;
    let Some(f) = cache_path(&app, &root, "layout.json") else { return Ok(()) };
    if let Some(dir) = f.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let tmp = f.with_extension("tmp");
    fs::write(&tmp, serde_json::to_vec(&layout).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &f).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plain_strips_verbatim_prefix() {
        assert_eq!(plain(Path::new(r"\\?\C:\docs\a.md")), r"C:\docs\a.md");
        assert_eq!(plain(Path::new(r"\\?\UNC\server\share\a.md")), r"\\server\share\a.md");
        assert_eq!(plain(Path::new("/tmp/a.md")), "/tmp/a.md");
    }

    #[test]
    fn stat_walk_finds_only_markdown_outside_skipped_dirs() {
        let root = std::env::temp_dir().join(format!("pr-index-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        for d in ["a/b", ".paperroom", "node_modules/x", ".git"] {
            fs::create_dir_all(root.join(d)).unwrap();
        }
        fs::write(root.join("top.md"), "---\ntitle: T\ntags: [x, y]\n---\n[[a]] [b](b/c.md)").unwrap();
        fs::write(root.join("a/b/deep.markdown"), "# Deep").unwrap();
        fs::write(root.join("a/note.txt"), "no").unwrap();
        fs::write(root.join(".paperroom/v.md"), "no").unwrap();
        fs::write(root.join("node_modules/x/r.md"), "no").unwrap();
        let mut seen = vec![];
        stat_walk(&root, &root, &mut seen, 0);
        let mut rels: Vec<_> = seen.iter().map(|s| s.rel.replace('\\', "/")).collect();
        rels.sort();
        assert_eq!(rels, vec!["a/b/deep.markdown", "top.md"]);
        let top = seen.iter().find(|s| s.rel == "top.md").unwrap();
        let e = parse(&top.abs, top.mtime, top.size).unwrap();
        assert_eq!(e.title, "T");
        assert_eq!(e.tags, vec!["x", "y"]);
        assert_eq!(e.links, vec!["a", "./b/c.md"]);
        let _ = fs::remove_dir_all(&root);
    }
}
