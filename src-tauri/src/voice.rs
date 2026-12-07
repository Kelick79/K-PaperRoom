// 음성 입력: whisper.cpp(whisper-cli.exe)로 PC 안에서 받아쓰기.
// - 엔진: CPU 판은 설치 파일에 들어 있다(resources/whisper/cpu). GPU(CUDA) 판은 옵션에서 내려받는다(앱 데이터 engines/cuda).
// - 모델: 설치 파일에 넣지 않고 처음 쓸 때 앱 데이터 models/ 로 내려받는다. 모델 파일만 갈아 끼우는 구조.
// - 음성은 PC 밖으로 나가지 않는다. 임시 WAV 는 받아쓴 뒤 바로 지운다.

use crate::i18n::{tr, trf};
use base64::Engine;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};
use tauri::{Emitter, Manager};

#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub struct ModelInfo {
    pub id: &'static str,
    pub file: &'static str,
    pub url: &'static str,
    pub size_mb: u32,
    pub license: &'static str,
}

/// 내려받을 수 있는 모델 목록. 기본은 공식 small 압축본. 화면에 보이는 이름·설명은 locales/backend.json 의 model.<id>.name / .note
pub const MODELS: &[ModelInfo] = &[
    ModelInfo { id: "small-q5_1", file: "ggml-small-q5_1.bin", url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin", size_mb: 181, license: "MIT" },
    ModelInfo { id: "small", file: "ggml-small.bin", url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin", size_mb: 466, license: "MIT" },
    ModelInfo { id: "large-v3-turbo-q5_0", file: "ggml-large-v3-turbo-q5_0.bin", url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin", size_mb: 547, license: "MIT" },
    ModelInfo { id: "buzzasr-ko-q5_0", file: "ggml-buzzasr-korean-q5_0.bin", url: "https://huggingface.co/wavu/buzzasr-korean-ggml/resolve/main/ggml-buzzasr-korean-q5_0.bin", size_mb: 1080, license: "MIT" },
    ModelInfo { id: "medium-ko", file: "whisper-medium-korean.bin", url: "https://huggingface.co/royshilkrot/whisper-medium-korean-ggml/resolve/main/whisper-medium-korean.bin", size_mb: 1530, license: "apache-2.0" },
];

pub const CUDA_ZIP: &str = "https://github.com/ggml-org/whisper.cpp/releases/download/v1.8.3/whisper-cublas-12.4.0-bin-x64.zip";
pub const CUDA_ZIP_MB: u32 = 439;

fn hidden(cmd: &mut Command) {
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
}

fn data_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let d = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}

pub fn models_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let d = data_dir(app)?.join("models");
    fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}

fn cuda_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(data_dir(app)?.join("engines").join("cuda"))
}

/// 설치 파일에 든 CPU 엔진 위치. 개발 중에는 src-tauri/resources 를 쓴다.
fn cpu_cli(app: &tauri::AppHandle) -> Option<PathBuf> {
    let mut cands = vec![];
    if let Ok(r) = app.path().resource_dir() {
        cands.push(r.join("resources").join("whisper").join("cpu").join("whisper-cli.exe"));
        cands.push(r.join("whisper").join("cpu").join("whisper-cli.exe"));
    }
    cands.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources").join("whisper").join("cpu").join("whisper-cli.exe"));
    cands.into_iter().find(|p| p.is_file())
}

fn cuda_cli(app: &tauri::AppHandle) -> Option<PathBuf> {
    cuda_dir(app).ok().map(|d| d.join("whisper-cli.exe")).filter(|p| p.is_file())
}

fn has_nvidia() -> bool {
    let mut c = Command::new("nvidia-smi");
    c.arg("-L").stdout(Stdio::null()).stderr(Stdio::null());
    hidden(&mut c);
    c.status().map(|s| s.success()).unwrap_or(false)
}

/// 앱 데이터에 사용자가 직접 넣은 모델(목록에 없는 .bin)
fn custom_models(app: &tauri::AppHandle) -> Vec<String> {
    let known: Vec<&str> = MODELS.iter().map(|m| m.file).collect();
    models_dir(app)
        .ok()
        .and_then(|d| fs::read_dir(d).ok())
        .map(|rd| {
            rd.flatten()
                .map(|e| e.file_name().to_string_lossy().to_string())
                .filter(|n| n.to_lowercase().ends_with(".bin") && !known.contains(&n.as_str()))
                .collect()
        })
        .unwrap_or_default()
}

#[derive(Serialize)]
pub struct ModelStatus {
    id: String,
    name: String,
    file: String,
    size_mb: u32,
    license: String,
    note: String,
    url: String,
    installed: bool,
    custom: bool,
}

#[derive(Serialize)]
pub struct VoiceStatus {
    cpu_engine: bool,
    cuda_engine: bool,
    nvidia: bool,
    cuda_zip_mb: u32,
    models: Vec<ModelStatus>,
}

#[tauri::command]
pub async fn voice_status(app: tauri::AppHandle) -> Result<VoiceStatus, String> {
    let dir = models_dir(&app)?;
    let mut models: Vec<ModelStatus> = MODELS
        .iter()
        .map(|m| ModelStatus {
            id: m.id.into(),
            name: tr(&format!("model.{}.name", m.id)),
            file: m.file.into(),
            size_mb: m.size_mb,
            license: m.license.into(),
            note: tr(&format!("model.{}.note", m.id)),
            url: m.url.into(),
            installed: dir.join(m.file).is_file(),
            custom: false,
        })
        .collect();
    for f in custom_models(&app) {
        let size = fs::metadata(dir.join(&f)).map(|m| (m.len() / 1_048_576) as u32).unwrap_or(0);
        models.push(ModelStatus { id: format!("file:{f}"), name: f.clone(), file: f, size_mb: size, license: tr("model.custom.license"), note: tr("model.custom.note"), url: String::new(), installed: true, custom: true });
    }
    let nvidia = tauri::async_runtime::spawn_blocking(has_nvidia).await.unwrap_or(false);
    Ok(VoiceStatus { cpu_engine: cpu_cli(&app).is_some(), cuda_engine: cuda_cli(&app).is_some(), nvidia, cuda_zip_mb: CUDA_ZIP_MB, models })
}

fn model_path(app: &tauri::AppHandle, id: &str) -> Result<PathBuf, String> {
    let dir = models_dir(app)?;
    let file = if let Some(f) = id.strip_prefix("file:") {
        if f.contains(['\\', '/']) || f.contains("..") {
            return Err(tr("err.badModelName"));
        }
        f.to_string()
    } else {
        MODELS.iter().find(|m| m.id == id).ok_or_else(|| tr("err.unknownModel"))?.file.to_string()
    };
    Ok(dir.join(file))
}

// ---------- 내려받기 (curl.exe 사용, 진행률은 파일 크기로) ----------

fn content_length(url: &str) -> Option<u64> {
    let mut c = Command::new("curl.exe");
    c.args(["-sIL", url]).stdout(Stdio::piped()).stderr(Stdio::null());
    hidden(&mut c);
    let out = c.output().ok()?;
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter_map(|l| {
            let l = l.to_ascii_lowercase();
            l.strip_prefix("content-length:").and_then(|v| v.trim().parse::<u64>().ok())
        })
        .last()
}

/// url 을 target 으로 내려받는다. 진행률 이벤트 "voice-download" {key, received, total}. 취소는 cancel_ai(job_id).
fn download(app: &tauri::AppHandle, key: &str, job_id: &str, url: &str, target: &Path) -> Result<(), String> {
    let total = content_length(url).unwrap_or(0);
    let tmp = target.with_extension("part");
    let _ = fs::remove_file(&tmp);
    let mut c = Command::new("curl.exe");
    c.args(["-sL", "--fail", "-o"]).arg(&tmp).arg(url).stdout(Stdio::null()).stderr(Stdio::piped());
    hidden(&mut c);
    let mut child = c.spawn().map_err(|e| trf("err.dlStart", &[("e", &e)]))?;
    crate::ai::register_job(job_id, child.id());
    let status = loop {
        if let Some(st) = child.try_wait().map_err(|e| e.to_string())? {
            break Some(st);
        }
        if !crate::ai::job_alive(job_id) {
            let _ = child.kill();
            break None;
        }
        let received = fs::metadata(&tmp).map(|m| m.len()).unwrap_or(0);
        let _ = app.emit("voice-download", serde_json::json!({ "key": key, "received": received, "total": total }));
        std::thread::sleep(Duration::from_millis(300));
    };
    crate::ai::finish_job(job_id);
    match status {
        None => {
            let _ = fs::remove_file(&tmp);
            Err(tr("err.dlStopped"))
        }
        Some(st) if !st.success() => {
            let _ = fs::remove_file(&tmp);
            Err(tr("err.dlFailed"))
        }
        Some(_) => {
            let got = fs::metadata(&tmp).map(|m| m.len()).unwrap_or(0);
            if total > 0 && got != total {
                let _ = fs::remove_file(&tmp);
                return Err(trf("err.dlSize", &[("got", &got), ("total", &total)]));
            }
            fs::rename(&tmp, target).map_err(|e| e.to_string())?;
            let _ = app.emit("voice-download", serde_json::json!({ "key": key, "received": got, "total": got, "done": true }));
            Ok(())
        }
    }
}

fn sha256_of(path: &Path) -> String {
    let mut c = Command::new("certutil");
    c.args(["-hashfile"]).arg(path).arg("SHA256").stdout(Stdio::piped()).stderr(Stdio::null());
    hidden(&mut c);
    c.output()
        .ok()
        .and_then(|o| String::from_utf8_lossy(&o.stdout).lines().nth(1).map(|l| l.replace(' ', "").trim().to_lowercase()))
        .unwrap_or_default()
}

/// 받은 모델의 출처·라이선스·해시를 models.json 에 적어 둔다.
fn record_model(app: &tauri::AppHandle, m: &ModelInfo, path: &Path) {
    let Ok(dir) = models_dir(app) else { return };
    let file = dir.join("models.json");
    let mut j: serde_json::Value = fs::read_to_string(&file).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(serde_json::json!({}));
    j[m.id] = serde_json::json!({ "file": m.file, "url": m.url, "license": m.license, "sha256": sha256_of(path), "downloaded": chrono_now() });
    let _ = fs::write(file, serde_json::to_string_pretty(&j).unwrap());
}

fn chrono_now() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

#[tauri::command]
pub async fn download_model(app: tauri::AppHandle, id: String, job_id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let m = MODELS.iter().find(|m| m.id == id).ok_or_else(|| tr("err.unknownModel"))?;
        let target = models_dir(&app)?.join(m.file);
        download(&app, &id, &job_id, m.url, &target)?;
        record_model(&app, m, &target);
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn delete_model(app: tauri::AppHandle, id: String) -> Result<(), String> {
    let p = model_path(&app, &id)?;
    fs::remove_file(&p).map_err(|e| trf("err.delete", &[("e", &e)]))
}

/// 사용자가 고른 ggml .bin 파일을 모델 폴더로 복사한다.
#[tauri::command]
pub async fn add_model_file(app: tauri::AppHandle, path: String) -> Result<String, String> {
    let src = PathBuf::from(&path);
    let name = src.file_name().ok_or_else(|| tr("err.noFileName"))?.to_string_lossy().to_string();
    if !name.to_lowercase().ends_with(".bin") {
        return Err(tr("err.binOnly"));
    }
    let dst = models_dir(&app)?.join(&name);
    tauri::async_runtime::spawn_blocking(move || fs::copy(&src, &dst).map(|_| ()).map_err(|e| trf("err.copy", &[("e", &e)])))
        .await
        .map_err(|e| e.to_string())??;
    Ok(format!("file:{name}"))
}

/// GPU(CUDA) 판 엔진을 내려받아 앱 데이터에 푼다.
#[tauri::command]
pub async fn download_cuda_engine(app: tauri::AppHandle, job_id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = cuda_dir(&app)?;
        let base = dir.parent().ok_or_else(|| tr("err.folder"))?.to_path_buf();
        fs::create_dir_all(&base).map_err(|e| e.to_string())?;
        let zip = base.join("cuda.zip");
        download(&app, "cuda", &job_id, CUDA_ZIP, &zip)?;
        let unpack = base.join("cuda-unpack");
        let _ = fs::remove_dir_all(&unpack);
        fs::create_dir_all(&unpack).map_err(|e| e.to_string())?;
        let mut c = Command::new("tar");
        c.arg("-xf").arg(&zip).arg("-C").arg(&unpack).stdout(Stdio::null()).stderr(Stdio::null());
        hidden(&mut c);
        if !c.status().map(|s| s.success()).unwrap_or(false) {
            return Err(tr("err.gpuUnzip"));
        }
        // whisper-cli.exe 가 든 폴더를 찾아 그 안의 exe·dll 을 엔진 폴더로 옮긴다.
        fn find(dir: &Path) -> Option<PathBuf> {
            for e in fs::read_dir(dir).ok()?.flatten() {
                let p = e.path();
                if p.is_dir() {
                    if let Some(f) = find(&p) {
                        return Some(f);
                    }
                } else if p.file_name().map(|n| n == "whisper-cli.exe").unwrap_or(false) {
                    return p.parent().map(|x| x.to_path_buf());
                }
            }
            None
        }
        let src = find(&unpack).ok_or_else(|| tr("err.gpuNoCli"))?;
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        for e in fs::read_dir(&src).map_err(|e| e.to_string())?.flatten() {
            let n = e.file_name().to_string_lossy().to_lowercase();
            if n == "whisper-cli.exe" || n.ends_with(".dll") {
                fs::rename(e.path(), dir.join(e.file_name())).map_err(|e| e.to_string())?;
            }
        }
        let _ = fs::remove_dir_all(&unpack);
        let _ = fs::remove_file(&zip);
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn delete_cuda_engine(app: tauri::AppHandle) -> Result<(), String> {
    fs::remove_dir_all(cuda_dir(&app)?).map_err(|e| trf("err.delete", &[("e", &e)]))
}

// ---------- 받아쓰기 ----------

#[derive(Serialize)]
pub struct Transcript {
    text: String,
    seconds: f32,
    engine: String,
    model: String,
}

/// wav_base64: 16kHz 모노 16bit WAV. engine: "auto"|"cpu"|"cuda". prompt: 업무 용어(받아쓰기 힌트).
#[tauri::command]
pub async fn transcribe(app: tauri::AppHandle, wav_base64: String, model: String, engine: String, lang: String, prompt: String, job_id: String) -> Result<Transcript, String> {
    // 용어 힌트(--prompt)를 주면 작은 모델이 가끔 "· · ·" 같은 헛글자를 낸다(GPU 판에서 실측).
    // 결과가 글자가 거의 없는 헛글자면 힌트 없이 한 번 더 받아쓴다.
    let first = transcribe_once(app.clone(), wav_base64.clone(), model.clone(), engine.clone(), lang.clone(), prompt.clone(), job_id.clone()).await?;
    // 소리 길이(초): 16kHz 16bit 모노 WAV 이므로 (바이트-44)/32000
    let audio_sec = (wav_base64.len() as f32 * 0.75 - 44.0).max(0.0) / 32000.0;
    if prompt.trim().is_empty() || !looks_garbled(&first.text, &lang, audio_sec) {
        return Ok(first);
    }
    let mut again = transcribe_once(app, wav_base64, model, engine, lang, String::new(), format!("{job_id}-2")).await?;
    again.seconds += first.seconds;
    Ok(again)
}

/// 헛글자 판정: 글자(한글·영문·숫자)가 30% 미만이거나, 한국어로 받아쓰는데 한글이 글자의 30% 미만이면 헛글자로 본다.
fn looks_garbled(text: &str, lang: &str, audio_sec: f32) -> bool {
    let total = text.chars().filter(|c| !c.is_whitespace()).count();
    if total == 0 {
        return true;
    }
    // 같은 토막이 4번 넘게 이어지면 헛글자 (예: "Ĺ Ĺ Ĺ Ĺ")
    let toks: Vec<&str> = text.split_whitespace().collect();
    let mut run = 1;
    for w in toks.windows(2) {
        run = if w[0] == w[1] { run + 1 } else { 1 };
        if run >= 4 {
            return true;
        }
    }
    // 말한 시간에 비해 글자가 너무 적으면(초당 1자 미만) 받아쓰기가 끊긴 것으로 본다
    if audio_sec > 8.0 && (total as f32) < audio_sec {
        return true;
    }
    let letters = text.chars().filter(|c| c.is_alphanumeric()).count();
    if letters * 10 < total * 3 {
        return true;
    }
    if lang.trim().is_empty() || lang.trim() == "ko" {
        let hangul = text.chars().filter(|c| ('\u{AC00}'..='\u{D7A3}').contains(c)).count();
        return hangul * 10 < letters * 3;
    }
    false
}

async fn transcribe_once(app: tauri::AppHandle, wav_base64: String, model: String, engine: String, lang: String, prompt: String, job_id: String) -> Result<Transcript, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mpath = model_path(&app, &model)?;
        if !mpath.is_file() {
            return Err(tr("err.noModel"));
        }
        let (cli, eng) = match engine.as_str() {
            "cpu" => (cpu_cli(&app), "cpu"),
            "cuda" => (cuda_cli(&app), "cuda"),
            _ => match cuda_cli(&app) {
                Some(p) => (Some(p), "cuda"),
                None => (cpu_cli(&app), "cpu"),
            },
        };
        let cli = cli.ok_or_else(|| if eng == "cuda" { tr("err.noGpuEngine") } else { tr("err.noEngine") })?;
        let bytes = base64::engine::general_purpose::STANDARD.decode(wav_base64.trim()).map_err(|e| e.to_string())?;
        let wav = std::env::temp_dir().join(format!("paperroom-voice-{job_id}.wav"));
        fs::write(&wav, &bytes).map_err(|e| e.to_string())?;
        let threads = std::thread::available_parallelism().map(|n| n.get().saturating_sub(4).clamp(2, 16)).unwrap_or(4);
        let mut c = Command::new(&cli);
        c.arg("-m").arg(&mpath).arg("-f").arg(&wav);
        c.args(["-l", if lang.trim().is_empty() { "ko" } else { lang.trim() }, "-nt", "-np", "-t", &threads.to_string()]);
        if !prompt.trim().is_empty() {
            c.arg("--prompt").arg(prompt.trim());
        }
        if let Some(d) = cli.parent() {
            c.current_dir(d);
        }
        c.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
        hidden(&mut c);
        let start = Instant::now();
        let mut child = c.spawn().map_err(|e| trf("err.asrStart", &[("e", &e)]))?;
        crate::ai::register_job(&job_id, child.id());
        let mut so = child.stdout.take().unwrap();
        let mut se = child.stderr.take().unwrap();
        let ot = std::thread::spawn(move || { let mut s = Vec::new(); let _ = std::io::Read::read_to_end(&mut so, &mut s); s });
        let et = std::thread::spawn(move || { let mut s = Vec::new(); let _ = std::io::Read::read_to_end(&mut se, &mut s); s });
        let status = loop {
            if let Some(st) = child.try_wait().map_err(|e| e.to_string())? {
                break Some(st);
            }
            if !crate::ai::job_alive(&job_id) || start.elapsed() > Duration::from_secs(600) {
                let _ = child.kill();
                break None;
            }
            std::thread::sleep(Duration::from_millis(80));
        };
        crate::ai::finish_job(&job_id);
        let _ = fs::remove_file(&wav);
        // whisper 는 항상 UTF-8 로 쓰지만, 토큰 경계에서 한글 바이트가 잘려 나올 때가 있어 깨진 바이트만 버리고 읽는다.
        let out = String::from_utf8_lossy(&ot.join().unwrap_or_default()).replace('\u{FFFD}', "");
        let err = crate::ai::decode_output(&et.join().unwrap_or_default());
        match status {
            // 화면이 이 표시로 "멈춤"을 알아보고 오류로 띄우지 않는다.
            None => Err("__cancelled__".into()),
            Some(st) if !st.success() => {
                let tail: String = err.chars().rev().take(300).collect::<Vec<_>>().into_iter().rev().collect();
                Err(trf("err.asrFailed", &[("tail", &tail)]))
            }
            Some(_) => {
                let text = out.lines().map(|l| l.trim()).filter(|l| !l.is_empty()).collect::<Vec<_>>().join(" ");
                Ok(Transcript { text, seconds: start.elapsed().as_secs_f32(), engine: eng.into(), model })
            }
        }
    })
    .await
    .map_err(|e| e.to_string())?
}
