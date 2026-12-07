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
use std::sync::Mutex;

/// 지금 열려 있는 작업 폴더. 이 폴더 밖의 파일은 읽지 않는다.
#[derive(Default)]
pub struct AppState {
    /// 창 이름(label) → 그 창에서 연 작업 폴더
    pub root: Mutex<std::collections::HashMap<String, PathBuf>>,
}

#[derive(Serialize)]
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

/// 폴더를 훑어서 보여 줄 파일과, 그런 파일을 품은 폴더만 남긴 트리를 만든다.
fn build_tree(dir: &Path, depth: usize, mode: &str, since: u64) -> Vec<TreeNode> {
    if depth > 32 {
        return vec![];
    }
    let Ok(read) = fs::read_dir(dir) else { return vec![] };
    let mut dirs = vec![];
    let mut files = vec![];
    for entry in read.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        let Ok(ft) = entry.file_type() else { continue };
        if ft.is_dir() {
            if SKIP_DIRS.contains(&name.as_str()) {
                continue;
            }
            let children = build_tree(&path, depth + 1, mode, since);
            if !children.is_empty() {
                let mut d = TreeNode { name, path: path.to_string_lossy().to_string(), is_dir: true, children: vec![], size: 0, files: 0, md: 0, recent: 0, mtime: 0 };
                for c in &children {
                    d.size += c.size;
                    d.files += c.files;
                    d.md += c.md;
                    d.recent += c.recent;
                    d.mtime = d.mtime.max(c.mtime);
                }
                d.children = children;
                dirs.push(d);
            }
        } else if ft.is_file() && shown(&path, mode) {
            // Windows에서는 폴더를 훑을 때 크기·시각이 함께 오므로 따로 파일을 열지 않는다.
            let meta = entry.metadata().ok();
            let size = meta.as_ref().map(|m| m.len()).unwrap_or(0);
            let mtime = meta.map(|m| secs(m.modified())).unwrap_or(0);
            let md = is_markdown(&path) as u32;
            let recent = (mtime >= since) as u32;
            files.push(TreeNode { name, path: path.to_string_lossy().to_string(), is_dir: false, children: vec![], size, files: 1, md, recent, mtime });
        }
    }
    // 확장자를 뺀 이름으로 정렬해야 "문서" 다음에 "문서 v2"가 온다.
    let key = |n: &TreeNode| {
        let lower = n.name.to_lowercase();
        if n.is_dir { lower } else { lower.strip_suffix(".md").or_else(|| lower.strip_suffix(".markdown")).unwrap_or(&lower).to_string() }
    };
    dirs.sort_by_key(key);
    files.sort_by_key(key);
    dirs.extend(files);
    dirs
}

/// 폴더 트리를 읽는다. 큰 폴더는 오래 걸리므로 화면을 막지 않게 별도 스레드에서 한다.
#[tauri::command]
async fn open_folder(path: String, mode: Option<String>, window: tauri::Window, state: tauri::State<'_, AppState>) -> Result<Vec<TreeNode>, String> {
    let root = fs::canonicalize(&path).map_err(|e| trf("err.folderOpen", &[("e", &e)]))?;
    if !root.is_dir() {
        return Err(tr("err.notFolder"));
    }
    records::migrate_record_dir(&root);
    state.root.lock().unwrap().insert(window.label().to_string(), root);
    let p = path.clone();
    let mode = mode.unwrap_or_else(|| "md".into());
    let since = secs(Ok(std::time::SystemTime::now())).saturating_sub(RECENT_SECS);
    tauri::async_runtime::spawn_blocking(move || build_tree(Path::new(&p), 0, &mode, since)).await.map_err(|e| e.to_string())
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
        .invoke_handler(tauri::generate_handler![open_folder, set_root, read_markdown, initial_folder, ai::load_settings, ai::save_settings, ai::detect_clis, ai::test_cli, ai::codex_models, ai::run_ai, ai::cancel_ai, records::load_tasks, records::save_tasks, records::write_with_version, records::list_versions, records::read_version, records::load_branches, records::save_branches, records::path_exists, records::update_folder_index, index::scan_docs, index::index_docs, index::load_layout, index::save_layout, records::load_tag_dict, records::save_tag_dict, records::load_translation, records::save_translation, assets::save_asset, assets::generate_image, records::patch_tasks, new_window, voice::voice_status, voice::download_model, voice::delete_model, voice::add_model_file, voice::download_cuda_engine, voice::delete_cuda_engine, voice::transcribe, i18n::os_locale, i18n::set_ui_lang, files::read_text_file, files::read_binary, files::open_external, recent::recent_list, recent::recent_touch, recent::recent_remove, recent::recent_pin, recent::recent_clear])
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
        let t = build_tree(&d, 0, "docs", 0);
        let a = &t[0];
        assert_eq!((a.files, a.md, a.size, a.recent), (3, 2, 9, 3), "code.rs는 docs 모드에서 빠진다");
        let b = &a.children[0];
        assert_eq!((b.name.as_str(), b.files, b.md), ("b", 2, 1));
        let _ = fs::remove_dir_all(&d);
    }
}
