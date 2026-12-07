// MD 가 아닌 파일 보기(읽기 전용): 텍스트·코드·데이터는 글자로, PDF·Word 는 바이트로 화면에 넘긴다.
// 모두 열린 작업 폴더 안의 파일만 읽는다.

use serde::Serialize;
use std::fs;
use std::io::Read;
use std::path::PathBuf;

use crate::i18n::{tr, trf};
use crate::records::root_of;
use crate::AppState;

/// 글자로 보여 줄 때 읽는 최대 크기. 넘으면 앞부분만.
const TEXT_LIMIT: u64 = 2 * 1024 * 1024;
/// PDF·Word 를 넘길 때의 최대 크기.
const BINARY_LIMIT: u64 = 60 * 1024 * 1024;

fn checked(path: &str, window: &tauri::Window, state: &tauri::State<AppState>) -> Result<PathBuf, String> {
    let root = root_of(state, window)?;
    let file = fs::canonicalize(path).map_err(|e| trf("err.fileMissing", &[("e", &e)]))?;
    if !file.starts_with(&root) {
        return Err(tr("err.outsideRead"));
    }
    Ok(file)
}

#[derive(Serialize)]
pub struct TextFile {
    text: String,
    /// 앞부분만 읽었으면 true
    truncated: bool,
    /// 파일 전체 크기(바이트)
    size: u64,
}

/// 바이트를 글자로. UTF-8 이 아니면 한국어 Windows 기본(CP949)으로 읽는다.
pub fn decode_text(buf: &[u8], truncated: bool) -> String {
    let buf = buf.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(buf);
    match std::str::from_utf8(buf) {
        Ok(s) => s.to_string(),
        // 앞부분만 읽다 글자 중간에서 잘렸으면 거기까지만
        Err(e) if truncated && e.error_len().is_none() => String::from_utf8_lossy(&buf[..e.valid_up_to()]).to_string(),
        Err(_) => encoding_rs::EUC_KR.decode(buf).0.to_string(),
    }
}

#[tauri::command]
pub fn read_text_file(path: String, window: tauri::Window, state: tauri::State<AppState>) -> Result<TextFile, String> {
    let file = checked(&path, &window, &state)?;
    let size = fs::metadata(&file).map(|m| m.len()).unwrap_or(0);
    let mut buf = Vec::with_capacity(size.min(TEXT_LIMIT) as usize);
    fs::File::open(&file)
        .and_then(|f| f.take(TEXT_LIMIT).read_to_end(&mut buf))
        .map_err(|e| trf("err.fileRead", &[("e", &e)]))?;
    // 앞부분에 0 바이트가 있으면 글자 파일이 아니다.
    if buf.iter().take(8192).any(|&b| b == 0) {
        return Err(tr("err.binaryFile"));
    }
    let truncated = size > TEXT_LIMIT;
    Ok(TextFile { text: decode_text(&buf, truncated), truncated, size })
}

/// PDF·Word 같은 파일을 바이트 그대로 넘긴다(화면이 ArrayBuffer 로 받는다).
#[tauri::command]
pub fn read_binary(path: String, window: tauri::Window, state: tauri::State<AppState>) -> Result<tauri::ipc::Response, String> {
    let file = checked(&path, &window, &state)?;
    let size = fs::metadata(&file).map(|m| m.len()).unwrap_or(0);
    if size > BINARY_LIMIT {
        return Err(trf("err.fileTooBig", &[("size", &format!("{} MB", size / 1024 / 1024))]));
    }
    let bytes = fs::read(&file).map_err(|e| trf("err.fileRead", &[("e", &e)]))?;
    Ok(tauri::ipc::Response::new(bytes))
}

/// Windows 기본 앱으로 연다.
#[tauri::command]
pub fn open_external(path: String, app: tauri::AppHandle, window: tauri::Window, state: tauri::State<AppState>) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let file = checked(&path, &window, &state)?;
    app.opener().open_path(crate::index::plain(&file), None::<&str>).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::decode_text;
    #[test]
    fn decodes_utf8_cp949_and_cut() {
        assert_eq!(decode_text("가나".as_bytes(), false), "가나");
        assert_eq!(decode_text(&[0xEF, 0xBB, 0xBF, b'a'], false), "a");
        let (cp, _, _) = encoding_rs::EUC_KR.encode("한글");
        assert_eq!(decode_text(&cp, false), "한글");
        let b = "가나".as_bytes();
        assert_eq!(decode_text(&b[..4], true), "가");
    }
}
