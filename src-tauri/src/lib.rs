// MD 뷰어의 Rust 코어.
// 화면(WebView)은 폴더를 직접 만지지 않고, 아래 명령(command)을 불러서
// 폴더 트리와 문서 내용을 받아 간다. 나중에 파일 감시와 AI CLI 실행도 여기에 붙는다.

mod ai;
mod records;
mod graph;
mod index;
mod assets;
mod voice;
mod i18n;
mod files;
mod recent;

use i18n::{tr, trf};

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use tauri::ipc::Channel;

/// 지금 열려 있는 작업 폴더. 이 폴더 밖의 파일은 읽지 않는다.
#[derive(Default)]
pub struct AppState {
    /// 창 이름(label) → 그 창에서 연 작업 폴더
    pub root: Mutex<std::collections::HashMap<String, PathBuf>>,
    /// 창 이름 → 폴더 훑기 번호. 새로 훑기 시작하면 올려서, 앞서 돌던 훑기를 멈춘다.
    pub scans: Mutex<std::collections::HashMap<String, Arc<AtomicU64>>>,
}

#[derive(Serialize, Clone)]
struct TreeNode {
    name: String,
    path: String,
    is_dir: bool,
    children: Vec<TreeNode>,
    /// 파일이면 그 크기, 폴더면 안에 보이는 파일 크기의 합(바이트)
    size: u64,
    /// 폴더 안(하위 포함)에 보이는 파일 수 / 그중 MD 수 / 최근 7일 안에 바뀐 수. 파일이면 0·0·0 또는 1.
    files: u32,
    md: u32,
    recent: u32,
    /// 파일이 마지막으로 바뀐 때(유닉스 초). 폴더는 안에서 가장 최근 값.
    mtime: u64,
    /// 아직 다 훑지 않은 폴더. 숫자는 비어 있고, 안에 보일 파일이 없으면 나중에 빠진다.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pending: bool,
}

impl TreeNode {
    fn dir(name: String, path: &Path) -> Self {
        TreeNode { name, path: path.to_string_lossy().to_string(), is_dir: true, children: vec![], size: 0, files: 0, md: 0, recent: 0, mtime: 0, pending: false }
    }
    /// 자식들의 숫자를 더한다(자식은 그대로 둔다).
    fn add_up(&mut self) {
        let (mut size, mut files, mut md, mut recent, mut mtime) = (0, 0, 0, 0, 0);
        for c in &self.children {
            size += c.size;
            files += c.files;
            md += c.md;
            recent += c.recent;
            mtime = mtime.max(c.mtime);
        }
        (self.size, self.files, self.md, self.recent, self.mtime) = (size, files, md, recent, mtime);
    }
}

/// "최근에 바뀐" 파일로 보는 기간
const RECENT_SECS: u64 = 7 * 24 * 3600;

fn secs(t: std::io::Result<std::time::SystemTime>) -> u64 {
    t.ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0)
}

const SKIP_DIRS: &[&str] = &["node_modules", "target", ".git", ".obsidian", ".trash"];

fn is_markdown(p: &Path) -> bool {
    matches!(
        p.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()),
        Some(ref e) if e == "md" || e == "markdown"
    )
}

/// 트리에 보일 파일 종류. "md": MD만, "docs": + PDF·Word·HTML·텍스트, "all": + 코드·데이터.
const DOC_EXTS: &[&str] = &["pdf", "docx", "html", "htm", "txt", "text", "log", "csv", "tsv"];
const CODE_EXTS: &[&str] = &[
    "json", "jsonc", "jsonl", "ipynb", "yaml", "yml", "toml", "xml", "ini", "cfg", "conf", "sql", "graphql", "proto",
    "sh", "bash", "ps1", "psm1", "bat", "cmd", "py", "js", "mjs", "cjs", "ts", "tsx", "jsx", "rs", "go", "java", "kt", "kts",
    "c", "h", "cpp", "hpp", "cc", "cxx", "cs", "swift", "rb", "php", "lua", "css", "scss", "less", "vue",
    "svelte", "r", "dart", "scala", "gradle", "m", "mm", "pl", "ex", "exs", "hs", "clj", "zig", "nim", "fs", "vb",
    "env", "gitignore", "dockerfile", "makefile", "cmake", "hlsl", "glsl", "shader", "usf", "ush",
];

fn shown(p: &Path, mode: &str) -> bool {
    if is_markdown(p) {
        return true;
    }
    if mode == "md" {
        return false;
    }
    let ext = p.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).unwrap_or_default();
    if DOC_EXTS.contains(&ext.as_str()) {
        return true;
    }
    if mode != "all" {
        return false;
    }
    if CODE_EXTS.contains(&ext.as_str()) {
        return true;
    }
    // 확장자 없는 흔한 파일
    let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("").to_ascii_lowercase();
    matches!(name.as_str(), "dockerfile" | "makefile" | "license" | "readme")
}

/// 폴더 안 항목 하나를 트리 노드 재료로 본다. 숨김·건너뛸 폴더·보이지 않을 파일이면 None.
enum Entry {
    Dir(String, PathBuf),
    File(TreeNode),
}

fn read_entries(dir: &Path, mode: &str, since: u64) -> Vec<Entry> {
    let Ok(read) = fs::read_dir(dir) else { return vec![] };
    let mut out = vec![];
    for entry in read.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        let Ok(ft) = entry.file_type() else { continue };
        let path = entry.path();
        if ft.is_dir() {
            if !SKIP_DIRS.contains(&name.as_str()) {
                out.push(Entry::Dir(name, path));
            }
        } else if ft.is_file() && shown(&path, mode) {
            // Windows에서는 폴더를 훑을 때 크기·시각이 함께 오므로 따로 파일을 열지 않는다.
            let meta = entry.metadata().ok();
            let size = meta.as_ref().map(|m| m.len()).unwrap_or(0);
            let mtime = meta.map(|m| secs(m.modified())).unwrap_or(0);
            let md = is_markdown(&path) as u32;
            let recent = (mtime >= since) as u32;
            out.push(Entry::File(TreeNode { name, path: path.to_string_lossy().to_string(), is_dir: false, children: vec![], size, files: 1, md, recent, mtime, pending: false }));
        }
    }
    out
}

/// 폴더 먼저, 그다음 파일. 확장자를 뺀 이름으로 정렬해야 "문서" 다음에 "문서 v2"가 온다.
fn sorted(mut dirs: Vec<TreeNode>, mut files: Vec<TreeNode>) -> Vec<TreeNode> {
    let key = |n: &TreeNode| {
        let lower = n.name.to_lowercase();
        if n.is_dir { lower } else { lower.strip_suffix(".md").or_else(|| lower.strip_suffix(".markdown")).unwrap_or(&lower).to_string() }
    };
    dirs.sort_by_key(key);
    files.sort_by_key(key);
    dirs.extend(files);
    dirs
}

/// 폴더를 끝까지 훑어서 보여 줄 파일과, 그런 파일을 품은 폴더만 남긴 트리를 만든다.
/// stop() 이 참이 되면(다른 폴더를 열었으면) 그만 훑는다.
fn build_tree(dir: &Path, depth: usize, mode: &str, since: u64, stop: &dyn Fn() -> bool) -> Vec<TreeNode> {
    if depth > 32 || stop() {
        return vec![];
    }
    let mut dirs = vec![];
    let mut files = vec![];
    for e in read_entries(dir, mode, since) {
        match e {
            Entry::Dir(name, path) => {
                let children = build_tree(&path, depth + 1, mode, since, stop);
                if !children.is_empty() {
                    let mut d = TreeNode::dir(name, &path);
                    d.children = children;
                    d.add_up();
                    dirs.push(d);
                }
            }
            Entry::File(f) => files.push(f),
        }
    }
    sorted(dirs, files)
}

/// 한 단계만 읽는다. 파일은 다 채우고, 하위 폴더는 "아직 훑는 중"(pending)으로 둔다.
fn list_level(dir: &Path, mode: &str, since: u64) -> Vec<TreeNode> {
    let mut dirs = vec![];
    let mut files = vec![];
    for e in read_entries(dir, mode, since) {
        match e {
            Entry::Dir(name, path) => {
                let mut d = TreeNode::dir(name, &path);
                d.pending = true;
                dirs.push(d);
            }
            Entry::File(f) => files.push(f),
        }
    }
    sorted(dirs, files)
}

/// 처음 바로 보여 줄 뼈대: 맨 위 단계와 그 아래 한 단계. 폴더 수만큼만 읽으므로 금방 끝난다.
fn skeleton(root: &Path, mode: &str, since: u64) -> Vec<TreeNode> {
    let mut top = list_level(root, mode, since);
    for d in top.iter_mut().filter(|d| d.is_dir) {
        d.children = list_level(Path::new(&d.path), mode, since);
    }
    top
}

/// 뼈대를 받은 뒤 화면에 차례로 보내는 소식.
#[derive(Serialize, Clone)]
#[serde(tag = "kind", rename_all = "snake_case")]
enum TreeMsg {
    /// 폴더 하나를 끝까지 훑었다. node 가 없으면 보일 파일이 없어 트리에서 뺀다.
    Part { path: String, node: Option<TreeNode> },
    /// 맨 위 폴더의 숫자가 다 모였다. node 의 children 은 비어 있고, 화면에 있는 자식을 그대로 쓴다.
    Totals { path: String, node: Option<TreeNode> },
    /// 다 끝났다. cancelled 면 다른 폴더를 여느라 중간에 멈췄다.
    Done { cancelled: bool },
}

/// 뼈대의 나머지를 여러 스레드로 훑어 send 로 차례로 보낸다.
/// 일 단위는 "맨 위 폴더 바로 아래 폴더"라서, 큰 폴더 하나가 있어도 여러 스레드가 나눠 훑는다.
fn fill_tree(top: &[TreeNode], mode: &str, since: u64, workers: usize, stop: &(dyn Fn() -> bool + Sync), send: &(dyn Fn(TreeMsg) + Sync)) {
    struct Top {
        node: TreeNode,
        left: usize,
        done: Vec<Option<TreeNode>>,
    }
    let tops: Vec<Mutex<Top>> = top
        .iter()
        .filter(|d| d.is_dir)
        .map(|d| {
            let left = d.children.iter().filter(|c| c.pending).count();
            Mutex::new(Top { node: d.clone(), left, done: vec![None; d.children.len()] })
        })
        .collect();
    let finish_top = |t: &mut Top| {
        let mut node = std::mem::replace(&mut t.node, TreeNode::dir(String::new(), Path::new("")));
        let path = node.path.clone();
        let done = std::mem::take(&mut t.done);
        node.children = node.children.into_iter().zip(done).filter_map(|(c, d)| if c.pending { d } else { Some(c) }).collect();
        node.pending = false;
        node.add_up();
        let node = if node.children.is_empty() {
            None
        } else {
            node.children.clear();
            Some(node)
        };
        send(TreeMsg::Totals { path, node });
    };
    // 하위 폴더가 없는 맨 위 폴더는 이미 다 안다.
    let mut units = vec![];
    for (ti, t) in tops.iter().enumerate() {
        let mut g = t.lock().unwrap();
        if g.left == 0 {
            finish_top(&mut g);
        } else {
            for (ci, c) in g.node.children.iter().enumerate().filter(|(_, c)| c.pending) {
                units.push((ti, ci, c.name.clone(), PathBuf::from(&c.path)));
            }
        }
    }
    let next = AtomicUsize::new(0);
    std::thread::scope(|s| {
        for _ in 0..workers.max(1) {
            s.spawn(|| loop {
                let i = next.fetch_add(1, Ordering::Relaxed);
                let Some((ti, ci, name, path)) = units.get(i) else { break };
                if stop() {
                    break;
                }
                let children = build_tree(path, 2, mode, since, stop);
                if stop() {
                    break;
                }
                let node = (!children.is_empty()).then(|| {
                    let mut d = TreeNode::dir(name.clone(), path);
                    d.children = children;
                    d.add_up();
                    d
                });
                send(TreeMsg::Part { path: path.to_string_lossy().to_string(), node: node.clone() });
                let mut g = tops[*ti].lock().unwrap();
                g.done[*ci] = node;
                g.left -= 1;
                if g.left == 0 {
                    finish_top(&mut g);
                }
            });
        }
    });
    send(TreeMsg::Done { cancelled: stop() });
}

/// 폴더 트리를 읽는다. 큰 폴더도 바로 보이도록, 위쪽 두 단계 뼈대만 먼저 돌려주고
/// 나머지(하위 폴더 내용과 문서 수·용량 같은 숫자)는 뒤에서 훑어 on_event 로 차례로 보낸다.
#[tauri::command]
async fn open_folder(path: String, mode: Option<String>, on_event: Channel<TreeMsg>, window: tauri::Window, state: tauri::State<'_, AppState>) -> Result<Vec<TreeNode>, String> {
    let root = fs::canonicalize(&path).map_err(|e| trf("err.folderOpen", &[("e", &e)]))?;
    if !root.is_dir() {
        return Err(tr("err.notFolder"));
    }
    records::migrate_record_dir(&root);
    let label = window.label().to_string();
    state.root.lock().unwrap().insert(label.clone(), root);
    // 이 창에서 앞서 돌던 훑기는 멈춘다.
    let scan = state.scans.lock().unwrap().entry(label).or_default().clone();
    let my = scan.fetch_add(1, Ordering::SeqCst) + 1;
    let p = PathBuf::from(path);
    let mode = mode.unwrap_or_else(|| "md".into());
    let since = secs(Ok(std::time::SystemTime::now())).saturating_sub(RECENT_SECS);
    let (p2, m2) = (p.clone(), mode.clone());
    let top = tauri::async_runtime::spawn_blocking(move || skeleton(&p2, &m2, since)).await.map_err(|e| e.to_string())?;
    let rest = top.clone();
    std::thread::spawn(move || {
        let stop = move || scan.load(Ordering::SeqCst) != my;
        let workers = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(2).clamp(2, 4);
        fill_tree(&rest, &mode, since, workers, &stop, &|m| {
            let _ = on_event.send(m);
        });
    });
    Ok(top)
}

/// 아직 훑는 중인 폴더를 펼치면, 그 폴더 한 단계만 바로 읽어 보여 준다.
#[tauri::command]
async fn list_folder(path: String, mode: Option<String>, window: tauri::Window, state: tauri::State<'_, AppState>) -> Result<Vec<TreeNode>, String> {
    let root = records::root_of(&state, &window)?;
    let dir = fs::canonicalize(&path).map_err(|e| trf("err.folderOpen", &[("e", &e)]))?;
    if !dir.starts_with(&root) {
        return Err(tr("err.outsideRead"));
    }
    let mode = mode.unwrap_or_else(|| "md".into());
    let since = secs(Ok(std::time::SystemTime::now())).saturating_sub(RECENT_SECS);
    tauri::async_runtime::spawn_blocking(move || list_level(Path::new(&path), &mode, since)).await.map_err(|e| e.to_string())
}

/// 작업 폴더만 먼저 정한다(트리는 아직 읽지 않음). 파일을 바로 열 때 문서부터 보이게 하려고 쓴다.
#[tauri::command]
fn set_root(path: String, window: tauri::Window, state: tauri::State<AppState>) -> Result<(), String> {
    let root = fs::canonicalize(&path).map_err(|e| trf("err.folderOpen", &[("e", &e)]))?;
    if !root.is_dir() {
        return Err(tr("err.notFolder"));
    }
    records::migrate_record_dir(&root);
    state.root.lock().unwrap().insert(window.label().to_string(), root);
    Ok(())
}

#[tauri::command]
fn read_markdown(path: String, window: tauri::Window, state: tauri::State<AppState>) -> Result<String, String> {
    let root = records::root_of(&state, &window)?;
    let file = fs::canonicalize(&path).map_err(|e| trf("err.fileMissing", &[("e", &e)]))?;
    if !file.starts_with(&root) {
        return Err(tr("err.outsideRead"));
    }
    let bytes = fs::read(&file).map_err(|e| trf("err.fileRead", &[("e", &e)]))?;
    Ok(String::from_utf8_lossy(&bytes).to_string())
}

/// 실행 인자에서 열 폴더나 .md 파일을 찾는다. (예: PaperRoom.exe C:\docs, 또는 .md 더블클릭)
fn path_from_args<I: IntoIterator<Item = String>>(args: I) -> Option<String> {
    args.into_iter().skip(1).find(|a| {
        let p = Path::new(a);
        !a.starts_with('-') && (p.is_dir() || (p.is_file() && is_markdown(p)))
    })
}

#[tauri::command]
fn initial_folder() -> Option<String> {
    path_from_args(std::env::args())
}

/// 새 창을 연다. path가 있으면 그 폴더(또는 .md 파일)를 열게 주소에 실어 보낸다.
fn open_window(app: &tauri::AppHandle, path: Option<&str>) {
    use std::sync::atomic::{AtomicU32, Ordering};
    static N: AtomicU32 = AtomicU32::new(1);
    let label = format!("w{}", N.fetch_add(1, Ordering::SeqCst));
    let url = match path {
        Some(p) => format!("index.html?open={}", urlencode(p)),
        None => "index.html?blank=1".to_string(),
    };
    let _ = tauri::WebviewWindowBuilder::new(app, label, tauri::WebviewUrl::App(url.into()))
        .title("Paper Room")
        .inner_size(1280.0, 820.0)
        .build();
}

fn urlencode(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

/// 화면에서 "새 창" 버튼을 눌렀을 때
/// Windows에서는 창을 만드는 명령이 동기(sync)면 멈춘다(교착). 반드시 async 로 둔다.
#[tauri::command]
async fn new_window(app: tauri::AppHandle, path: Option<String>) {
    open_window(&app, path.as_deref());
}

/// 첫 창(main)을 만든다. 설정(tauri.conf.json)의 창은 create:false 로 두고 여기서 만든다.
/// 소개 화면 자동 촬영(scripts/capture-screens.cjs)이 PAPERROOM_CDP_PORT 를 주면 그 포트로 원격 디버깅을 연다.
/// (WebView2 의 WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS 는 앱이 브라우저 인자를 직접 주면 무시될 수 있어서)
fn create_main_window(app: &tauri::AppHandle) -> tauri::Result<()> {
    let Some(cfg) = app.config().app.windows.iter().find(|w| w.label == "main").cloned() else {
        return Ok(());
    };
    let mut b = tauri::WebviewWindowBuilder::from_config(app, &cfg)?;
    if let Some(port) = std::env::var("PAPERROOM_CDP_PORT").ok().and_then(|p| p.parse::<u16>().ok()) {
        // wry 기본 인자를 그대로 두고 디버깅 포트만 더한다.
        b = b.additional_browser_args(&format!(
            "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-port={port}"
        ));
    }
    b.build()?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    use tauri::{Emitter, Manager};
    tauri::Builder::default()
        // 이미 켜져 있으면 새 창을 띄우지 않고, 켜진 창에서 그 파일을 연다.
        // 이미 켜져 있을 때 .md 를 더블클릭하거나 우클릭 메뉴로 폴더를 열면:
        // 옵션 "새 창에서 열기"(기본 켬)면 새 창을, 끄면 켜진 창에서 연다.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            let Some(p) = path_from_args(argv) else {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.unminimize();
                    let _ = w.set_focus();
                }
                return;
            };
            let new_window = ai::load_settings(app.clone()).extra.get("open_new_window").and_then(|v| v.as_bool()).unwrap_or(true);
            if new_window || app.webview_windows().is_empty() {
                open_window(app, Some(&p));
            } else if let Some((_, w)) = app.webview_windows().into_iter().next() {
                let _ = w.emit("open-path", p);
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .manage(AppState::default())
        .setup(|app| {
            create_main_window(app.handle())?;
            Ok(())
        })
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![open_folder, list_folder, set_root, read_markdown, initial_folder, ai::load_settings, ai::save_settings, ai::detect_clis, ai::test_cli, ai::codex_models, ai::run_ai, ai::cancel_ai, records::load_tasks, records::save_tasks, records::write_with_version, records::list_versions, records::read_version, records::load_branches, records::save_branches, records::path_exists, records::update_folder_index, index::scan_docs, index::index_docs, index::load_layout, index::save_layout, records::load_tag_dict, records::save_tag_dict, records::load_translation, records::save_translation, assets::save_asset, assets::generate_image, records::patch_tasks, new_window, voice::voice_status, voice::download_model, voice::delete_model, voice::add_model_file, voice::download_cuda_engine, voice::delete_cuda_engine, voice::transcribe, i18n::os_locale, i18n::set_ui_lang, files::read_text_file, files::read_binary, files::open_external, recent::recent_list, recent::recent_touch, recent::recent_remove, recent::recent_pin, recent::recent_clear])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tree_totals_add_up() {
        let d = std::env::temp_dir().join(format!("pr-tree-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(d.join("a/b")).unwrap();
        fs::write(d.join("a/one.md"), "12345").unwrap();
        fs::write(d.join("a/b/two.md"), "123").unwrap();
        fs::write(d.join("a/b/note.txt"), "1").unwrap();
        fs::write(d.join("a/b/code.rs"), "fn").unwrap();
        let t = build_tree(&d, 0, "docs", 0, &|| false);
        let a = &t[0];
        assert_eq!((a.files, a.md, a.size, a.recent), (3, 2, 9, 3), "code.rs는 docs 모드에서 빠진다");
        let b = &a.children[0];
        assert_eq!((b.name.as_str(), b.files, b.md), ("b", 2, 1));
        let _ = fs::remove_dir_all(&d);
    }

    /// 뼈대 + 뒤에서 온 소식을 화면처럼 맞춰 끼우면, 한 번에 다 훑은 트리와 같아야 한다.
    fn assemble(mut top: Vec<TreeNode>, msgs: Vec<TreeMsg>) -> Vec<TreeNode> {
        fn put(nodes: &mut Vec<TreeNode>, path: &str, node: Option<TreeNode>, totals: bool) -> bool {
            if let Some(i) = nodes.iter().position(|n| n.path == path) {
                match node {
                    None => {
                        nodes.remove(i);
                    }
                    Some(mut n) => {
                        if totals {
                            n.children = std::mem::take(&mut nodes[i].children);
                        }
                        nodes[i] = n;
                    }
                }
                return true;
            }
            nodes.iter_mut().filter(|n| n.pending).any(|n| put(&mut n.children, path, node.clone(), totals))
        }
        for m in msgs {
            match m {
                TreeMsg::Part { path, node } => assert!(put(&mut top, &path, node, false), "{path}"),
                TreeMsg::Totals { path, node } => assert!(put(&mut top, &path, node, true), "{path}"),
                TreeMsg::Done { cancelled } => assert!(!cancelled),
            }
        }
        top
    }

    fn progressive(d: &Path, mode: &str) -> (Vec<TreeNode>, usize) {
        let top = skeleton(d, mode, 0);
        let msgs = Mutex::new(vec![]);
        fill_tree(&top, mode, 0, 4, &|| false, &|m| msgs.lock().unwrap().push(m));
        let msgs = msgs.into_inner().unwrap();
        let n = msgs.len();
        (assemble(top, msgs), n)
    }

    #[test]
    fn progressive_matches_full_scan() {
        let d = std::env::temp_dir().join(format!("pr-prog-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        for dir in ["a/b/c", "a/empty/deeper", "b", "c/x", "c/y/z", "nodocs/sub", "node_modules/m"] {
            fs::create_dir_all(d.join(dir)).unwrap();
        }
        for (f, body) in [
            ("root.md", "r"), ("a/one.md", "12345"), ("a/b/two.md", "123"), ("a/b/c/deep.txt", "1"), ("a/b/code.rs", "fn"),
            ("b/only.md", "1"), ("c/x/x.md", "11"), ("c/y/z/z.pdf", "111"), ("nodocs/sub/pic.png", "p"), ("node_modules/m/r.md", "no"),
        ] {
            fs::write(d.join(f), body).unwrap();
        }
        for mode in ["md", "docs", "all"] {
            let full = serde_json::to_string(&build_tree(&d, 0, mode, 0, &|| false)).unwrap();
            let (got, _) = progressive(&d, mode);
            assert_eq!(serde_json::to_string(&got).unwrap(), full, "mode {mode}");
        }
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn stop_cancels_scan() {
        let d = std::env::temp_dir().join(format!("pr-stop-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(d.join("a/b")).unwrap();
        fs::write(d.join("a/b/x.md"), "x").unwrap();
        let top = skeleton(&d, "md", 0);
        let msgs = Mutex::new(vec![]);
        fill_tree(&top, "md", 0, 2, &|| true, &|m| msgs.lock().unwrap().push(m));
        let msgs = msgs.into_inner().unwrap();
        assert!(matches!(msgs.last(), Some(TreeMsg::Done { cancelled: true })));
        assert!(!msgs.iter().any(|m| matches!(m, TreeMsg::Part { .. })));
        let _ = fs::remove_dir_all(&d);
    }

    /// 큰 폴더 시간 재기: PR_BENCH_DIR=<폴더> cargo test --release bench_big -- --ignored --nocapture
    #[test]
    #[ignore]
    fn bench_big() {
        let Ok(dir) = std::env::var("PR_BENCH_DIR") else { return };
        let d = Path::new(&dir);
        for _ in 0..2 {
            let t = std::time::Instant::now();
            let full = build_tree(d, 0, "docs", 0, &|| false);
            let full_ms = t.elapsed().as_millis();
            let json = serde_json::to_string(&full).unwrap().len();
            let t = std::time::Instant::now();
            let top = skeleton(d, "docs", 0);
            let skel_ms = t.elapsed().as_millis();
            let t = std::time::Instant::now();
            let (got, n) = progressive(d, "docs");
            let prog_ms = t.elapsed().as_millis();
            assert_eq!(serde_json::to_string(&got).unwrap().len(), json);
            println!("full {full_ms} ms ({json} bytes) | skeleton {skel_ms} ms ({} top) | rest in parallel {prog_ms} ms ({n} messages)", top.len());
        }
    }
}
