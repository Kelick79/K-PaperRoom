// AI CLI(Claude, Codex) 찾기, 버전 확인, 연결 테스트, 설정 저장.
// 앱은 사용자 PC에 깔린 CLI를 그대로 불러 쓴다. API 키를 앱이 따로 다루지 않는다.

use crate::i18n::{tr, trf};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};
use tauri::{Emitter, Manager};

#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// 앱이 기본으로 지원하는 CLI 목록: (id, 실행 파일 이름, 보이는 이름)
pub const KNOWN_CLIS: &[(&str, &str, &str)] = &[("claude", "claude", "Claude Code"), ("codex", "codex", "Codex CLI")];

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct CliSetting {
    pub enabled: bool,
    /// 비어 있으면 PATH에서 자동으로 찾는다.
    #[serde(default)]
    pub path: String,
    /// 일반 작업(편집·분석·질문) 모델. 비어 있으면 CLI 기본값.
    #[serde(default)]
    pub model: String,
    /// 가벼운 작업(번역·태그·다듬기) 모델. 없으면 화면이 정한 기본값(haiku 등), 빈 값이면 CLI 기본값.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub light_model: Option<String>,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Settings {
    pub clis: BTreeMap<String, CliSetting>,
    pub default_cli: String,
    /// 그 밖의 옵션(작업 지시, 버전, 보기 등). 화면이 모양을 정하고 Rust는 그대로 저장한다.
    #[serde(flatten)]
    pub extra: serde_json::Map<String, serde_json::Value>,
}

impl Default for Settings {
    fn default() -> Self {
        let mut clis = BTreeMap::new();
        for (id, _, _) in KNOWN_CLIS {
            clis.insert(id.to_string(), CliSetting { enabled: true, ..Default::default() });
        }
        Settings { clis, default_cli: "claude".into(), extra: Default::default() }
    }
}

#[derive(Serialize)]
pub struct CliStatus {
    id: String,
    label: String,
    found: bool,
    /// 실제로 쓰게 될 실행 파일 경로
    resolved_path: Option<String>,
    version: Option<String>,
    error: Option<String>,
}

fn settings_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("settings.json"))
}

#[tauri::command]
pub fn load_settings(app: tauri::AppHandle) -> Settings {
    let mut s: Settings = settings_file(&app)
        .ok()
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default();
    // 새로 지원하게 된 CLI가 있으면 기본값으로 채운다.
    for (id, _, _) in KNOWN_CLIS {
        s.clis.entry(id.to_string()).or_insert(CliSetting { enabled: true, ..Default::default() });
    }
    s
}

#[tauri::command]
pub fn save_settings(app: tauri::AppHandle, settings: Settings) -> Result<(), String> {
    let p = settings_file(&app)?;
    let text = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
    fs::write(p, text).map_err(|e| trf("err.settingsSave", &[("e", &e)]))
}

/// PATH에서 실행 파일을 찾는다. Windows에서는 확장자 없는 셸 스크립트보다 .exe/.cmd/.bat을 고른다.
fn find_on_path(name: &str) -> Option<PathBuf> {
    let mut cmd = Command::new("where.exe");
    cmd.arg(name).stdout(Stdio::piped()).stderr(Stdio::null());
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let out = cmd.output().ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    let candidates: Vec<PathBuf> = text.lines().map(|l| PathBuf::from(l.trim())).filter(|p| p.is_file()).collect();
    let runnable = |p: &PathBuf| {
        matches!(
            p.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).as_deref(),
            Some("exe") | Some("cmd") | Some("bat")
        )
    };
    candidates.iter().find(|p| runnable(p)).cloned().or_else(|| candidates.into_iter().next()).or_else(|| known_install_path(name))
}

/// PATH에 없을 때 공식 설치 프로그램이 쓰는 위치를 직접 살핀다.
/// 앱이 켜진 뒤에 CLI를 설치하면 이 앱의 PATH에는 아직 반영되지 않으므로, 다시 시작하지 않아도 찾게 해 준다.
fn known_install_path(name: &str) -> Option<PathBuf> {
    let env = |k: &str| std::env::var_os(k).map(PathBuf::from);
    let mut c: Vec<PathBuf> = Vec::new();
    match name {
        "claude" => {
            // 공식 설치 스크립트(install.ps1) 기본 위치
            if let Some(h) = env("USERPROFILE") {
                c.push(h.join(".local").join("bin").join("claude.exe"));
            }
        }
        "codex" => {
            // 공식 설치 스크립트(install.ps1) 기본 위치
            if let Some(l) = env("LOCALAPPDATA") {
                c.push(l.join("Programs").join("OpenAI").join("Codex").join("bin").join("codex.exe"));
            }
        }
        _ => {}
    }
    // npm 전역 설치, WinGet 링크
    if let Some(a) = env("APPDATA") {
        c.push(a.join("npm").join(format!("{name}.cmd")));
    }
    if let Some(l) = env("LOCALAPPDATA") {
        c.push(l.join("Microsoft").join("WinGet").join("Links").join(format!("{name}.exe")));
    }
    c.into_iter().find(|p| p.is_file())
}

/// .cmd/.bat 은 cmd.exe 를 거쳐야 실행된다.
fn command_for(exe: &Path) -> Command {
    let ext = exe.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase());
    let mut cmd = if matches!(ext.as_deref(), Some("cmd") | Some("bat")) {
        let mut c = Command::new("cmd.exe");
        c.arg("/C").arg(exe);
        c
    } else {
        Command::new(exe)
    };
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd
}

/// 명령을 실행하고 제한 시간 안에 끝나면 (성공 여부, 표준 출력, 표준 오류)를 돌려준다.
fn run_with_timeout(mut cmd: Command, timeout: Duration) -> Result<(bool, String, String), String> {
    cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| trf("err.runFailed", &[("e", &e)]))?;
    let mut stdout = child.stdout.take().unwrap();
    let mut stderr = child.stderr.take().unwrap();
    let out_t = std::thread::spawn(move || {
        let mut s = Vec::new();
        let _ = stdout.read_to_end(&mut s);
        s
    });
    let err_t = std::thread::spawn(move || {
        let mut s = Vec::new();
        let _ = stderr.read_to_end(&mut s);
        s
    });
    let start = Instant::now();
    let status = loop {
        if let Some(st) = child.try_wait().map_err(|e| e.to_string())? {
            break st;
        }
        if start.elapsed() > timeout {
            let _ = child.kill();
            return Err(trf("err.timeout", &[("s", &timeout.as_secs())]));
        }
        std::thread::sleep(Duration::from_millis(100));
    };
    let o = decode_output(&out_t.join().unwrap_or_default()).trim().to_string();
    let e = decode_output(&err_t.join().unwrap_or_default()).trim().to_string();
    Ok((status.success(), o, e))
}

fn resolve(id: &str, custom: &str) -> Result<PathBuf, String> {
    let custom = custom.trim().trim_matches('"');
    if !custom.is_empty() {
        let p = PathBuf::from(custom);
        return if p.is_file() { Ok(p) } else { Err(trf("err.pathMissing", &[("path", &custom)])) };
    }
    let exe = KNOWN_CLIS.iter().find(|c| c.0 == id).map(|c| c.1).unwrap_or(id);
    find_on_path(exe).ok_or_else(|| tr("err.notOnPath"))
}

/// 각 CLI가 설치되어 있는지, 어떤 버전인지 확인한다.
#[tauri::command]
pub async fn detect_clis(settings: Settings) -> Vec<CliStatus> {
    tauri::async_runtime::spawn_blocking(move || {
        KNOWN_CLIS
            .iter()
            .map(|(id, _, label)| {
                let custom = settings.clis.get(*id).map(|c| c.path.clone()).unwrap_or_default();
                match resolve(id, &custom) {
                    Err(e) => CliStatus { id: id.to_string(), label: label.to_string(), found: false, resolved_path: None, version: None, error: Some(e) },
                    Ok(path) => {
                        let mut cmd = command_for(&path);
                        cmd.arg("--version");
                        let (version, error) = match run_with_timeout(cmd, Duration::from_secs(20)) {
                            Ok((true, o, e)) => (Some(if o.is_empty() { e } else { o }.lines().next().unwrap_or("").to_string()), None),
                            Ok((false, o, e)) => (None, Some(trf("err.versionCheck", &[("e", &if e.is_empty() { o } else { e })]))),
                            Err(e) => (None, Some(e)),
                        };
                        CliStatus { id: id.to_string(), label: label.to_string(), found: version.is_some(), resolved_path: Some(path.to_string_lossy().to_string()), version, error }
                    }
                }
            })
            .collect()
    })
    .await
    .unwrap_or_default()
}

#[derive(Serialize)]
pub struct TestResult {
    ok: bool,
    output: String,
    seconds: f32,
}

/// 짧은 질문을 하나 보내서 CLI가 실제로 답하는지(로그인 상태 포함) 확인한다.
#[tauri::command]
pub async fn test_cli(id: String, path: String, model: Option<String>) -> Result<TestResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let exe = resolve(&id, &path)?;
        let prompt = "Reply with exactly the word OK and nothing else.";
        let model = clean_model(model.as_deref());
        let mut cmd = command_for(&exe);
        match id.as_str() {
            "claude" => {
                cmd.args(["-p", prompt]);
                if let Some(m) = &model {
                    cmd.arg("--model").arg(m);
                }
            }
            "codex" => {
                cmd.args(["exec", "--skip-git-repo-check"]);
                if let Some(m) = &model {
                    cmd.arg("-m").arg(m);
                }
                cmd.arg(prompt);
            }
            _ => return Err(tr("err.unknownCli")),
        }
        cmd.current_dir(std::env::temp_dir());
        let start = Instant::now();
        let (ok, o, e) = run_with_timeout(cmd, Duration::from_secs(120))?;
        let output = if ok && !o.is_empty() { o } else if e.is_empty() { o } else { format!("{o}\n{e}").trim().to_string() };
        Ok(TestResult { ok, output, seconds: start.elapsed().as_secs_f32() })
    })
    .await
    .map_err(|e| e.to_string())?
}


// ---------- 문서 작업 실행 (계획 짜기, 고치기) ----------

use std::collections::HashMap;
use std::io::Write;
use std::sync::{Mutex, OnceLock};

/// 실행 중인 AI 작업: 작업 id → 프로세스 id. 취소할 때 쓴다.
fn jobs() -> &'static Mutex<HashMap<String, u32>> {
    static JOBS: OnceLock<Mutex<HashMap<String, u32>>> = OnceLock::new();
    JOBS.get_or_init(|| Mutex::new(HashMap::new()))
}

/// 모델 이름을 다듬는다. 비었거나 이상한 글자가 있으면 지정하지 않는다(CLI 기본값).
fn clean_model(m: Option<&str>) -> Option<String> {
    let m = m?.trim();
    let ok = !m.is_empty() && m.len() <= 80 && m.chars().all(|c| c.is_ascii_alphanumeric() || "-_.:[]/@".contains(c));
    ok.then(|| m.to_string())
}

/// 한 번 실행한 결과: (끝난 상태, 표준 출력, 표준 오류, 답, 취소 여부)
struct Run {
    ok: bool,
    finished: bool,
    stdout: String,
    stderr: String,
    output: String,
    cancelled: bool,
}

#[allow(clippy::too_many_arguments)]
fn run_once(exe: &Path, cli: &str, root: &Path, job_id: &str, prompt: &str, web: bool, model: Option<&str>, light: bool, start: Instant) -> Result<Run, String> {
    let mut cmd = command_for(exe);
    let last_msg = std::env::temp_dir().join(format!("paperroom-{job_id}.txt"));
    match cli {
        "claude" => {
            // 쓸 수 있는 기본 도구 자체를 읽기 도구로만 좁힌다(--tools). 고치기·명령 실행 도구는 아예 없다.
            // 예전처럼 --disallowedTools 로 막으면 새 CLI가 "Bash를 막으면 PowerShell도 꺼진다",
            // "MultiEdit 은 없는 도구" 같은 경고를 내서 쓰지 않는다.
            let mut tools = vec!["Read", "Glob", "Grep"];
            if web {
                tools.extend(["WebSearch", "WebFetch"]);
            }
            cmd.arg("-p").arg("--output-format").arg("text");
            cmd.arg("--tools").arg(tools.join(","));
            cmd.arg("--allowedTools").arg(tools.join(","));
            if let Some(m) = model {
                cmd.arg("--model").arg(m);
            }
            if light {
                // 가벼운 작업은 MCP 서버를 띄우지 않고, 세션 기록·슬래시 명령도 건너뛰어 시작을 빠르게 한다.
                // (--bare 가 가장 빠르지만 구독 로그인을 쓰지 않고 API 키만 받아서 쓰지 않는다.)
                cmd.args(["--strict-mcp-config", "--no-session-persistence", "--disable-slash-commands"]);
            }
        }
        "codex" => {
            cmd.args(["exec", "--skip-git-repo-check", "--sandbox", "read-only", "--color", "never"]);
            if web {
                cmd.args(["-c", "tools.web_search=true"]);
            }
            if let Some(m) = model {
                cmd.arg("-m").arg(m);
            }
            cmd.arg("--output-last-message").arg(&last_msg);
            cmd.arg("-");
        }
        _ => return Err(tr("err.unknownCli")),
    }
    cmd.current_dir(root);
    cmd.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| trf("err.runFailed", &[("e", &e)]))?;
    jobs().lock().unwrap().insert(job_id.to_string(), child.id());
    {
        let mut stdin = child.stdin.take().unwrap();
        let _ = stdin.write_all(prompt.as_bytes());
    } // stdin을 닫아야 CLI가 입력이 끝난 걸 안다.
    let mut stdout = child.stdout.take().unwrap();
    let mut stderr = child.stderr.take().unwrap();
    let out_t = std::thread::spawn(move || {
        let mut s = Vec::new();
        let _ = stdout.read_to_end(&mut s);
        s
    });
    let err_t = std::thread::spawn(move || {
        let mut s = Vec::new();
        let _ = stderr.read_to_end(&mut s);
        s
    });
    let timeout = Duration::from_secs(30 * 60);
    let status = loop {
        if let Some(st) = child.try_wait().map_err(|e| e.to_string())? {
            break Some(st);
        }
        if !jobs().lock().unwrap().contains_key(job_id) || start.elapsed() > timeout {
            let _ = child.kill();
            break None;
        }
        std::thread::sleep(Duration::from_millis(150));
    };
    let cancelled = status.is_none() && !jobs().lock().unwrap().contains_key(job_id);
    let o = decode_output(&out_t.join().unwrap_or_default()).trim().to_string();
    let e = decode_output(&err_t.join().unwrap_or_default()).trim().to_string();
    let output = match fs::read_to_string(&last_msg) {
        Ok(t) if !t.trim().is_empty() => t.trim().to_string(),
        _ => o.clone(),
    };
    let _ = fs::remove_file(&last_msg);
    Ok(Run { ok: status.map(|s| s.success()).unwrap_or(false), finished: status.is_some(), stdout: o, stderr: e, output, cancelled })
}

#[derive(Serialize)]
pub struct AiResult {
    ok: bool,
    output: String,
    log: String,
    seconds: f32,
    cancelled: bool,
    /// 지정한 모델(또는 빠른 시작 옵션)로 실패해서 CLI 기본값으로 다시 했으면 그 모델 이름
    #[serde(skip_serializing_if = "Option::is_none")]
    fallback_from: Option<String>,
}

/// AI CLI에 프롬프트를 stdin으로 넘기고 답을 받는다. 문서 파일은 AI가 직접 고치지 못하게 막고,
/// 바뀐 내용은 답으로만 받는다. 실제 파일 쓰기는 앱이 승인 후에 한다.
/// model: 비어 있으면 CLI 기본 모델. light: 가벼운 작업(번역 등)이라 시작을 빠르게 하는 옵션을 붙인다.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn run_ai(
    job_id: String,
    cli: String,
    path: String,
    prompt: String,
    web: bool,
    model: Option<String>,
    light: Option<bool>,
    window: tauri::Window,
    state: tauri::State<'_, crate::AppState>,
) -> Result<AiResult, String> {
    let root = crate::records::root_of(&state, &window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let exe = match resolve(&cli, &path) {
            Ok(p) => p,
            Err(e) => {
                // 경로를 직접 지정하지 않았는데 못 찾았으면 = 설치가 안 된 것. 화면이 설치 안내를 띄운다.
                if path.trim().trim_matches('"').is_empty() {
                    let _ = window.emit("cli-missing", &cli);
                }
                return Err(e);
            }
        };
        let model = clean_model(model.as_deref());
        let light = light.unwrap_or(false);
        let start = Instant::now();
        let mut r = run_once(&exe, &cli, &root, &job_id, &prompt, web, model.as_deref(), light, start)?;
        let mut fallback_from = None;
        // 지정한 모델이 없어졌거나(새 버전으로 바뀜 등) 옛 CLI가 빠른 시작 옵션을 모르면,
        // CLI 기본값 그대로 한 번만 다시 한다. 끝까지 실행됐는데 실패한 경우에만.
        if !r.ok && r.finished && !r.cancelled && job_alive(&job_id) && (model.is_some() || light) {
            fallback_from = Some(model.clone().unwrap_or_default());
            r = run_once(&exe, &cli, &root, &job_id, &prompt, web, None, false, start)?;
            if !r.ok {
                fallback_from = None;
            }
        }
        jobs().lock().unwrap().remove(&job_id);
        Ok(AiResult {
            ok: r.ok,
            output: r.output,
            log: if cli == "codex" { format!("{}\n{}", r.stdout, r.stderr).trim().to_string() } else { r.stderr },
            seconds: start.elapsed().as_secs_f32(),
            cancelled: r.cancelled,
            fallback_from,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 실행 중인 작업을 멈춘다. cmd.exe 를 거친 경우 자식 프로세스까지 함께 끈다.
#[tauri::command]
pub fn cancel_ai(job_id: String) {
    let pid = jobs().lock().unwrap().remove(&job_id);
    if let Some(pid) = pid {
        let mut k = Command::new("taskkill");
        k.args(["/T", "/F", "/PID", &pid.to_string()]).stdout(Stdio::null()).stderr(Stdio::null());
        #[cfg(windows)]
        k.creation_flags(CREATE_NO_WINDOW);
        let _ = k.status();
    }
}
// ---------- Codex 모델 목록 ----------

#[derive(Serialize, Clone)]
pub struct ModelInfo {
    id: String,
    name: String,
    is_default: bool,
    description: String,
}

/// Codex CLI 의 app-server(표준 입출력 JSON-RPC)에 model/list 를 물어 지금 계정에서 고를 수 있는 모델을 받는다.
/// 유료 API 를 쓰지 않고, 사용자가 로그인해 둔 Codex 가 스스로 받아 둔 목록이다. 실패하면 오류(화면은 내장 추천 목록을 씀).
#[tauri::command]
pub async fn codex_models(path: String) -> Result<Vec<ModelInfo>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        use std::io::{BufRead, BufReader};
        use std::sync::mpsc;
        let exe = resolve("codex", &path)?;
        let mut cmd = command_for(&exe);
        cmd.arg("app-server");
        cmd.current_dir(std::env::temp_dir());
        cmd.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
        let mut child = cmd.spawn().map_err(|e| trf("err.runFailed", &[("e", &e)]))?;
        let mut stdin = child.stdin.take().unwrap();
        let stdout = child.stdout.take().unwrap();
        let (tx, rx) = mpsc::channel::<serde_json::Value>();
        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines() {
                let Ok(line) = line else { break };
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(line.trim()) {
                    if tx.send(v).is_err() {
                        break;
                    }
                }
            }
        });
        let deadline = Instant::now() + Duration::from_secs(25);
        let mut send = |v: serde_json::Value| -> Result<(), String> {
            writeln!(stdin, "{v}").and_then(|_| stdin.flush()).map_err(|e| e.to_string())
        };
        // id 가 맞는 응답이 올 때까지 읽는다(그 사이 알림은 버린다).
        let wait = |id: i64| -> Result<serde_json::Value, String> {
            loop {
                let left = deadline.saturating_duration_since(Instant::now());
                let v = rx.recv_timeout(left).map_err(|_| trf("err.timeout", &[("s", &25)]))?;
                if v.get("id").and_then(|x| x.as_i64()) == Some(id) {
                    if let Some(e) = v.get("error") {
                        return Err(e.get("message").and_then(|m| m.as_str()).unwrap_or("error").to_string());
                    }
                    return Ok(v.get("result").cloned().unwrap_or_default());
                }
            }
        };
        let result = (|| {
            send(serde_json::json!({"method": "initialize", "id": 0, "params": {"clientInfo": {"name": "paperroom", "title": "Paper Room", "version": env!("CARGO_PKG_VERSION")}}}))?;
            wait(0)?;
            send(serde_json::json!({"method": "initialized", "params": {}}))?;
            let mut out = Vec::new();
            let mut cursor: Option<String> = None;
            for page in 0..5 {
                let mut params = serde_json::json!({"limit": 100, "includeHidden": false});
                if let Some(c) = &cursor {
                    params["cursor"] = serde_json::json!(c);
                }
                let id = 1 + page;
                send(serde_json::json!({"method": "model/list", "id": id, "params": params}))?;
                let r = wait(id)?;
                for m in r.get("data").and_then(|d| d.as_array()).cloned().unwrap_or_default() {
                    if m.get("hidden").and_then(|h| h.as_bool()).unwrap_or(false) {
                        continue;
                    }
                    let id = m.get("model").or_else(|| m.get("id")).and_then(|x| x.as_str()).unwrap_or("").to_string();
                    if id.is_empty() {
                        continue;
                    }
                    out.push(ModelInfo {
                        name: m.get("displayName").and_then(|x| x.as_str()).unwrap_or(&id).to_string(),
                        is_default: m.get("isDefault").and_then(|x| x.as_bool()).unwrap_or(false),
                        description: m.get("description").and_then(|x| x.as_str()).unwrap_or("").to_string(),
                        id,
                    });
                }
                cursor = r.get("nextCursor").and_then(|c| c.as_str()).map(String::from);
                if cursor.is_none() {
                    break;
                }
            }
            Ok(out)
        })();
        drop(send);
        drop(stdin); // 입력을 닫으면 app-server 가 스스로 끝난다. 그래도 남으면 프로세스 묶음째 끈다.
        let job = format!("codex-models-{}", child.id());
        register_job(&job, child.id());
        cancel_ai(job);
        let _ = child.kill();
        let _ = child.wait();
        result
    })
    .await
    .map_err(|e| e.to_string())?
}

// ---------- 다른 모듈(그림 만들기)에서 쓰는 도우미 ----------

pub fn resolve_pub(id: &str, custom: &str) -> Result<PathBuf, String> {
    resolve(id, custom)
}
pub fn command_for_pub(exe: &Path) -> Command {
    command_for(exe)
}
pub fn register_job(id: &str, pid: u32) {
    jobs().lock().unwrap().insert(id.to_string(), pid);
}
pub fn job_alive(id: &str) -> bool {
    jobs().lock().unwrap().contains_key(id)
}
pub fn finish_job(id: &str) {
    jobs().lock().unwrap().remove(id);
}
/// CLI 출력 글자를 읽는다. UTF-8이 아니면(Windows 기본 프로그램의 한국어 오류 등) CP949로 읽는다.
pub fn decode_output(bytes: &[u8]) -> String {
    match std::str::from_utf8(bytes) {
        Ok(s) => s.to_string(),
        Err(_) => encoding_rs::EUC_KR.decode(bytes).0.to_string(),
    }
}
#[cfg(test)]
mod tests {
    use super::clean_model;

    #[test]
    fn model_names() {
        assert_eq!(clean_model(Some(" haiku ")), Some("haiku".into()));
        assert_eq!(clean_model(Some("sonnet[1m]")), Some("sonnet[1m]".into()));
        assert_eq!(clean_model(Some("gpt-6.1-terra")), Some("gpt-6.1-terra".into()));
        assert_eq!(clean_model(Some("")), None);
        assert_eq!(clean_model(Some("a b")), None);
        assert_eq!(clean_model(Some("x;rm")), None);
        assert_eq!(clean_model(None), None);
    }

    /// 가짜 app-server 로 주고받기 확인(알림 섞임, 숨긴 모델 빼기, 기본 표시)
    #[cfg(unix)]
    #[test]
    fn codex_model_list() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("pr-codex-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let fake = dir.join("codex");
        std::fs::write(
            &fake,
            r#"#!/usr/bin/env python3
import sys, json
for line in sys.stdin:
    m = json.loads(line)
    if m.get("method") == "initialize":
        print(json.dumps({"method": "noise", "params": {}}), flush=True)
        print(json.dumps({"id": m["id"], "result": {"userAgent": "x"}}), flush=True)
    elif m.get("method") == "model/list":
        print(json.dumps({"id": m["id"], "result": {"data": [
            {"id": "a", "model": "gpt-6.2-sol", "displayName": "GPT-6.2 Sol", "isDefault": True, "hidden": False},
            {"id": "b", "model": "gpt-6-luna", "displayName": "GPT-6 Luna", "hidden": False},
            {"id": "c", "model": "secret", "hidden": True}], "nextCursor": None}}), flush=True)
"#,
        )
        .unwrap();
        std::fs::set_permissions(&fake, std::fs::Permissions::from_mode(0o755)).unwrap();
        let r = tauri::async_runtime::block_on(super::codex_models(fake.to_string_lossy().to_string())).unwrap();
        let ids: Vec<_> = r.iter().map(|m| m.id.as_str()).collect();
        assert_eq!(ids, ["gpt-6.2-sol", "gpt-6-luna"]);
        assert!(r[0].is_default && !r[1].is_default);
        assert_eq!(r[1].name, "GPT-6 Luna");
        let _ = std::fs::remove_dir_all(dir);
    }
}
