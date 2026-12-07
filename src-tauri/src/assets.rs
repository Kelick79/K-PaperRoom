// 그림: 붙여넣은 그림을 문서 옆 assets 폴더에 저장하고, Codex로 그림을 만든다.

use crate::i18n::{tr, trf};
use base64::Engine;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use crate::records::{inside_root, root_of};
use crate::AppState;

const ALLOWED: &[&str] = &["png", "jpg", "jpeg", "gif", "webp", "svg"];

/// 문서 옆 assets 폴더에 새 그림 파일 이름을 정해 준다. (절대 경로, 문서 기준 상대 링크)
fn asset_target(root: &Path, doc_path: &str, ext: &str) -> Result<(PathBuf, String), String> {
    let (abs, _) = inside_root(root, doc_path)?;
    let dir = abs.parent().ok_or_else(|| tr("err.docFolderMissing"))?.join("assets");
    fs::create_dir_all(&dir).map_err(|e| trf("err.assetsDir", &[("e", &e)]))?;
    let stem: String = abs.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "image".into())
        .chars().map(|c| if c.is_whitespace() || "\\/:*?\"<>|#".contains(c) { '-' } else { c }).collect();
    let ts = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let name = format!("{stem}-{ts}.{ext}");
    Ok((dir.join(&name), format!("assets/{name}")))
}

/// 붙여넣은 그림(base64)을 저장하고 문서에 넣을 상대 링크를 돌려준다.
#[tauri::command]
pub fn save_asset(doc_path: String, ext: String, data_base64: String, window: tauri::Window, state: tauri::State<AppState>) -> Result<String, String> {
    let ext = ext.to_ascii_lowercase();
    if !ALLOWED.contains(&ext.as_str()) {
        return Err(tr("err.imageFormat"));
    }
    let root = root_of(&state, &window)?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(data_base64.trim()).map_err(|e| e.to_string())?;
    if bytes.len() > 30 * 1024 * 1024 {
        return Err(tr("err.imageTooBig"));
    }
    let (target, link) = asset_target(&root, &doc_path, &ext)?;
    fs::write(&target, bytes).map_err(|e| trf("err.imageSave", &[("e", &e)]))?;
    Ok(link)
}

/// Codex CLI로 그림을 만든다. 빈 임시 폴더에서 실행해 result.png 를 받고, 문서 옆 assets 로 옮긴다.
#[tauri::command]
pub async fn generate_image(job_id: String, cli_path: String, prompt: String, doc_path: String, window: tauri::Window, state: tauri::State<'_, AppState>) -> Result<String, String> {
    let root = root_of(&state, &window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let exe = crate::ai::resolve_pub("codex", &cli_path)?;
        let work = std::env::temp_dir().join(format!("paperroom-img-{job_id}"));
        fs::create_dir_all(&work).map_err(|e| e.to_string())?;
        let mut cmd = crate::ai::command_for_pub(&exe);
        cmd.args(["exec", "--skip-git-repo-check", "--sandbox", "workspace-write", "--color", "never", "-"]);
        cmd.current_dir(&work);
        cmd.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
        let full = format!(
            "이미지 생성 도구로 아래 설명의 그림을 한 장 만들어라. 만든 그림은 현재 폴더에 result.png 라는 이름으로 저장하라. 다른 파일은 만들지 마라. 답은 파일 이름만.\n\n그림 설명:\n{prompt}"
        );
        let start = Instant::now();
        let mut child = cmd.spawn().map_err(|e| trf("err.codexRun", &[("e", &e)]))?;
        crate::ai::register_job(&job_id, child.id());
        {
            use std::io::Write;
            let mut stdin = child.stdin.take().unwrap();
            let _ = stdin.write_all(full.as_bytes());
        }
        let mut out = child.stdout.take().unwrap();
        let mut err = child.stderr.take().unwrap();
        let ot = std::thread::spawn(move || { let mut s = Vec::new(); let _ = std::io::Read::read_to_end(&mut out, &mut s); s });
        let et = std::thread::spawn(move || { let mut s = Vec::new(); let _ = std::io::Read::read_to_end(&mut err, &mut s); s });
        let status = loop {
            if let Some(st) = child.try_wait().map_err(|e| e.to_string())? { break Some(st); }
            if !crate::ai::job_alive(&job_id) || start.elapsed() > Duration::from_secs(600) {
                let _ = child.kill();
                break None;
            }
            std::thread::sleep(Duration::from_millis(200));
        };
        crate::ai::finish_job(&job_id);
        let log = format!("{}\n{}", String::from_utf8_lossy(&ot.join().unwrap_or_default()), String::from_utf8_lossy(&et.join().unwrap_or_default()));
        let result = work.join("result.png");
        if status.is_none() {
            let _ = fs::remove_dir_all(&work);
            return Err(tr("err.imageStopped"));
        }
        if !result.is_file() {
            let _ = fs::remove_dir_all(&work);
            let tail: String = log.chars().rev().take(400).collect::<Vec<_>>().into_iter().rev().collect();
            return Err(trf("err.imageNotMade", &[("tail", &tail)]));
        }
        let (target, link) = asset_target(&root, &doc_path, "png")?;
        fs::copy(&result, &target).map_err(|e| trf("err.imageMove", &[("e", &e)]))?;
        let _ = fs::remove_dir_all(&work);
        Ok(link)
    })
    .await
    .map_err(|e| e.to_string())?
}