// 릴리스마다 앱 소개 HTML(파일 하나, 그림 내장)을 만든다.
// 쓰는 법: node scripts/make-intro.cjs <버전> <빌드 일시> <화면 폴더> <저장 경로>
// 결과는 독립형이다: 그림·글꼴을 모두 파일 안에 넣고, 바깥 파일이나 인터넷 주소를 하나도 부르지 않는다.
// - 화면 폴더: capture-screens.cjs 가 찍은 PNG(01-main.png …)
// - docs/intro-static/: AI 흐름처럼 자동으로 찍기 어려운 화면(계획, 바뀐 부분, 음성 비교 등)
// - CHANGELOG.md 에서 이 버전 절을 꺼내 "이번 버전" 칸에 넣는다.
const fs = require("fs");
const path = require("path");

const [version, buildDate, screensDir, outPath] = process.argv.slice(2);
const root = path.resolve(__dirname, "..");
const staticDir = path.join(root, "docs", "intro-static");

const img = (file) => {
  if (!fs.existsSync(file)) return "";
  return "data:image/png;base64," + fs.readFileSync(file).toString("base64");
};
const S = (n) => img(path.join(screensDir, n + ".png"));
const T = (n) => img(path.join(staticDir, n + ".png"));
// 글꼴(Pretendard, SIL OFL)도 파일 안에 넣어 인터넷 없이도 같은 모양으로 열리게 한다.
const fontData = () => {
  const f = path.join(staticDir, "fonts", "PretendardVariable.woff2");
  return fs.existsSync(f) ? "data:font/woff2;base64," + fs.readFileSync(f).toString("base64") : "";
};
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// CHANGELOG 의 이 버전 절 → 간단한 HTML
function changelogHtml() {
  const log = fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8").replace(/\r\n/g, "\n");
  const start = log.indexOf(`## v${version}`);
  if (start < 0) return "<p>패치 노트가 없습니다.</p>";
  const rest = log.slice(start);
  const next = rest.indexOf("\n## ", 3);
  const sec = (next > 0 ? rest.slice(0, next) : rest).split("\n").slice(1).join("\n").trim();
  const inline = (s) =>
    esc(s)
      .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
      .replace(/`(.+?)`/g, "<code>$1</code>");
  let html = "";
  let inList = false;
  for (const line of sec.split("\n")) {
    if (/^- /.test(line)) {
      if (!inList) (html += "<ul>"), (inList = true);
      html += `<li>${inline(line.slice(2))}</li>`;
      continue;
    }
    if (inList) (html += "</ul>"), (inList = false);
    if (/^### /.test(line)) html += `<h4>${inline(line.slice(4))}</h4>`;
    else if (line.trim()) html += `<p>${inline(line)}</p>`;
  }
  if (inList) html += "</ul>";
  return html;
}

const features = [
  { t: "폴더를 서재처럼", d: "AI가 만든 MD 문서 폴더를 열면 왼쪽에 폴더 트리, 가운데에 보기 좋게 그린 문서, 오른쪽에 목차와 작업 지시가 나옵니다. [[위키 링크]]와 상대 링크로 문서 사이를 오갑니다. PDF·Word·HTML·텍스트·코드 파일도 읽기 전용으로 열 수 있습니다(HTML 스크립트는 기본으로 꺼 두고 필요할 때만 켭니다).", img: S("01-main") },
  { t: "번역본을 나란히", d: "다른 언어로 쓴 문서는 번역본 버튼을 누르고 언어를 골라 번역 시작. 원문과 번역을 좌우로 보고, 창이 좁으면 탭으로 넘겨 봅니다. 한 번 번역한 언어는 저장돼 다음엔 바로 보이고, 문서와 같은 언어는 번역하지 않습니다.", img: S("01-main") },
  { t: "작업마다 AI 모델 고르기", d: "번역은 빠른 모델로, 분석과 편집은 강한 모델로. Claude는 haiku·sonnet·opus 별칭을 고르면 새 버전을 알아서 따라가고, Codex는 PC의 Codex가 알려 주는 최신 모델 목록에서 고릅니다. 번역은 여러 조각을 동시에 보내 더 빨라졌습니다.", img: S("01-main") },
  { t: "큰 폴더도 한눈에", d: "최근 폴더로 바로 돌아가고, 폴더를 누르면 오른쪽에 문서 수·용량·최근 변경과 하위 폴더 규모가 나옵니다. 폴더 지도는 하위 폴더를 크기만큼의 사각형으로 보여 주고, 원하는 폴더만 골라 트리·검색·그래프를 좁힐 수 있습니다.", img: S("08-folder") || S("09-map") || S("01-main") },
  { t: "문장에 코멘트 → AI가 고침", d: "문장을 드래그하거나 0.5초 꾹 누르면 코멘트를 달 수 있습니다. AI로 처리!를 누르면 계획부터 보여 주고, 승인하면 고친 뒤 바뀐 부분을 확인하고 반영합니다.", img: T("comment") },
  { t: "계획 먼저, 반영은 확인 후", d: "AI는 바로 고치지 않고 계획을 먼저 보여 줍니다. 웹 검색 허용은 체크박스로 정합니다. 큰 변경이면 원본을 두고 파생 문서(v2)를 만들자고 권합니다.", img: T("ai-plan") },
  { t: "바뀐 부분 확인과 버전 기록", d: "고친 줄을 빨강/초록으로 보여 주고, 반영하면 이전 내용이 버전 기록에 남습니다. 언제든 비교하고 되돌릴 수 있습니다.", img: T("ai-diff") },
  { t: "💡 질문하면 조사해서 새 문서로", d: "폴더나 문서에 질문을 던지면 AI가 주변 문서를 읽고(필요하면 웹 검색) 조사해서, 알맞은 하위 폴더에 새 문서를 만들고 폴더 색인을 갱신합니다.", img: T("research") },
  { t: "도표·차트·그림", d: "Mermaid 다이어그램, 막대·선·원 차트, SVG를 문서 안에서 그립니다. 그림은 붙여넣거나 Codex로 만들 수 있습니다.", img: S("02-diagram") },
  { t: "문서 연결 그래프", d: "문서는 점, 링크는 선, 태그는 노란 점으로 보입니다. AI가 태그와 관련 문서 링크도 제안해 위키처럼 자랍니다. 문서가 수천 개여도 바뀐 문서만 다시 읽고, 많으면 지금 문서 주변부터 보여 줍니다.", img: S("03-graph") },
  { t: "🎤 말로 입력", d: "모든 입력 칸의 🎤를 누르고 말하면 PC 안에서 받아써 넣습니다(whisper.cpp). 편집기에서는 AI가 한 번 다듬은 글과 나란히 보여 주고 고르게 합니다.", img: T("voice-compare") },
  { t: "직접 편집과 새 노트", d: "원문과 미리보기를 나란히 보며 고치고 Ctrl+S로 저장합니다. 저장도 버전 기록에 남습니다.", img: S("04-editor") },
  { t: "옵션 한곳에", d: "Claude·Codex CLI 연결과 연결 테스트, 음성 모델(한국어 특화 포함)과 GPU 가속, 작업 지시·버전·보기 설정을 분류해 모았습니다.", img: S("05-voice-options") },
];

const hero = S("02-diagram") || S("01-main") || T("comment");
const html = `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="author" content="Kelick - Directed by Human">
<title>Paper Room ${esc(version)}</title>
<style>@font-face { font-family: Pretendard; font-weight: 45 920; font-style: normal; font-display: swap; src: url(${fontData()}) format("woff2"); }</style>
<style>
:root { --bg:#FAFBFC; --card:#fff; --text:#1f2328; --muted:#6b7280; --border:#e3e7ed; --accent:#2563eb; --accent-soft:#e8efff; --code:#f4f6f9; }
@media (prefers-color-scheme: dark) { :root { --bg:#16181c; --card:#1f2329; --text:#e6e8eb; --muted:#9aa3af; --border:#2c313a; --accent:#6ea0ff; --accent-soft:#23304a; --code:#252a32; } }
* { box-sizing: border-box; }
body { margin:0; background:var(--bg); color:var(--text); font-family: Pretendard, "Segoe UI", "Malgun Gothic", system-ui, sans-serif; line-height:1.7; word-break: keep-all; }
.wrap { max-width: 1120px; margin: 0 auto; padding: 0 20px; }
header { padding: 48px 0 24px; }
.brand { display:flex; align-items:center; gap:14px; }
.logo { width:52px; height:52px; border-radius:12px; background:#22305a; position:relative; flex:none; }
.logo::before { content:""; position:absolute; left:14px; top:11px; width:22px; height:30px; background:#fbf5e4; clip-path: polygon(0 0, 66% 0, 100% 28%, 100% 100%, 0 100%); }
.logo::after { content:""; position:absolute; right:9px; top:7px; width:14px; height:14px; border-radius:50%; background:#ffc94d; }
h1 { font-size: 40px; margin: 0; letter-spacing:-0.02em; }
.lead { font-size: 20px; margin: 14px 0 6px; }
.meta { color: var(--muted); font-size: 14px; }
.tiles { display:grid; grid-template-columns: repeat(4, 1fr); gap:12px; margin: 26px 0; }
.tile { background:var(--card); border:1px solid var(--border); border-radius:12px; padding:16px; }
.tile b { display:block; font-size: 26px; color: var(--accent); line-height:1.2; }
.tile span { color: var(--muted); font-size: 13.5px; }
.shot { width:100%; border-radius:12px; border:1px solid var(--border); box-shadow: 0 12px 40px rgba(15,23,42,.12); display:block; background:var(--card); }
section { margin: 48px 0; }
h2 { font-size: 26px; margin: 0 0 16px; letter-spacing:-0.01em; }
.changes { background:var(--card); border:1px solid var(--border); border-radius:12px; padding: 20px 26px; }
.changes h4 { margin: 14px 0 6px; font-size: 16px; color: var(--accent); }
.changes ul { margin: 0; padding-left: 20px; }
.changes li { margin: 4px 0; }
code { background: var(--code); padding: 1px 6px; border-radius: 4px; font-size: .9em; }
.feature { display:grid; grid-template-columns: 1fr 1.6fr; gap: 26px; align-items:center; background:var(--card); border:1px solid var(--border); border-radius:14px; padding: 22px; margin-bottom: 18px; }
.feature:nth-child(even) { grid-template-columns: 1.6fr 1fr; }
.feature:nth-child(even) .ftext { order: 2; }
.feature h3 { margin: 0 0 8px; font-size: 20px; }
.feature p { margin: 0; color: var(--muted); }
.feature img { width:100%; border-radius:10px; border:1px solid var(--border); cursor: zoom-in; }
.steps { display:grid; grid-template-columns: repeat(3, 1fr); gap:12px; }
.step { background:var(--card); border:1px solid var(--border); border-radius:12px; padding:16px; font-size:14.5px; }
.step b { display:block; margin-bottom:4px; }
footer { color: var(--muted); font-size: 13px; padding: 30px 0 50px; border-top: 1px solid var(--border); margin-top: 40px; }
.zoom { position:fixed; inset:0; background:rgba(0,0,0,.75); display:none; align-items:center; justify-content:center; padding:24px; z-index:9; cursor: zoom-out; }
.zoom img { max-width:100%; max-height:100%; border-radius:8px; }
@media (max-width: 760px) { .tiles, .steps { grid-template-columns: 1fr 1fr; } .feature, .feature:nth-child(even) { grid-template-columns: 1fr; } .feature:nth-child(even) .ftext { order: 0; } h1 { font-size: 32px; } }
</style>
</head>
<body>
<div class="wrap">
<header>
  <div class="brand"><div class="logo" aria-hidden="true"></div><div><h1>Paper Room</h1><div class="meta">버전 ${esc(version)} · 빌드 ${esc(buildDate)} · 작성 Kelick - Directed by Human</div></div></div>
  <p class="lead">AI가 만든 마크다운 문서 폴더를 서재처럼 읽고, 코멘트와 말로 AI에게 맡겨 다듬는 Windows 업무 보조 앱입니다.</p>
  <div class="tiles">
    <div class="tile"><b>2종</b><span>구독 중인 Claude Code · Codex CLI로 AI 작업</span></div>
    <div class="tile"><b>계획 → 확인</b><span>AI는 계획을 먼저 보여 주고, 반영은 바뀐 부분을 확인한 뒤</span></div>
    <div class="tile"><b>최근 50개</b><span>문서마다 이전 버전을 보관하고 되돌리기</span></div>
    <div class="tile"><b>PC 안에서</b><span>음성 받아쓰기는 whisper.cpp로 로컬 처리</span></div>
  </div>
  ${hero ? `<img class="shot" src="${hero}" alt="Paper Room 기본 화면">` : ""}
</header>

<section>
  <h2>이번 버전 (${esc(version)})에서 바뀐 점</h2>
  <div class="changes">${changelogHtml()}</div>
</section>

<section>
  <h2>무엇을 할 수 있나</h2>
  ${features
    .filter((f) => f.img)
    .map((f) => `<div class="feature"><div class="ftext"><h3>${esc(f.t)}</h3><p>${esc(f.d)}</p></div><img src="${f.img}" alt="${esc(f.t)}" loading="lazy"></div>`)
    .join("\n  ")}
</section>

<section>
  <h2>설치와 업데이트</h2>
  <div class="steps">
    <div class="step"><b>설치</b>같은 폴더의 <code>Paper Room_${esc(version)}_x64-setup.exe</code>를 실행합니다. 관리자 권한은 필요 없습니다.</div>
    <div class="step"><b>업데이트</b>더 높은 버전 설치 파일을 실행하면 설정과 문서 기록을 유지한 채 바뀝니다.</div>
    <div class="step"><b>AI 연결</b>PC에 로그인된 Claude Code 또는 Codex CLI를 그대로 씁니다. 옵션에서 연결 테스트를 할 수 있습니다.</div>
  </div>
</section>

<footer>Paper Room ${esc(version)} · Made by Kelick - Directed by Human · 이 파일은 릴리스할 때 자동으로 만들어집니다.</footer>
</div>
<div class="zoom" id="zoom"><img alt=""></div>
<script>
const z = document.getElementById("zoom");
document.querySelectorAll(".feature img, .shot").forEach((im) => im.addEventListener("click", () => { z.querySelector("img").src = im.src; z.style.display = "flex"; }));
z.addEventListener("click", () => (z.style.display = "none"));
</script>
</body>
</html>`;
fs.writeFileSync(outPath, html, "utf8");
console.log("소개 HTML:", outPath, Math.round(html.length / 1024) + "KB");
