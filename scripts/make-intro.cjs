// 릴리스마다 앱 소개 HTML(파일 하나, 그림 내장)을 만든다.
// 쓰는 법: node scripts/make-intro.cjs <버전> <빌드 일시> <화면 폴더> <저장 경로>
// 결과는 독립형이다: 그림·글꼴을 모두 파일 안에 넣고, 바깥 파일이나 인터넷 주소를 하나도 부르지 않는다.
// - 화면 폴더: capture-screens.cjs 가 찍은 PNG(01-main.png …)
// - docs/intro-static/fonts/: 내장 글꼴(Pretendard, SIL OFL)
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
  if (start < 0) return "<p>No release notes.</p>";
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

// Features without a screenshot are shown as text-only cards (AI flows cannot be captured automatically on the build machine).
const features = [
  { t: "Your folder as a library", d: "Open a folder of Markdown documents made by AI: the folder tree on the left, the document nicely rendered in the middle, the table of contents and instructions on the right. Move between documents with [[wiki links]] and relative links. PDF, Word, HTML, text and code files open read-only (HTML scripts stay off unless you turn them on).", img: S("01-main") },
  { t: "Large folders at a glance", d: "Jump back to recent folders. Click a folder to see its documents, size, recent changes and subfolder sizes. The folder map shows subfolders as rectangles sized by content, and you can narrow the tree, search and graph to one folder.", img: S("08-folder") || S("09-map") },
  { t: "Comment on a sentence, the AI edits", d: "Drag across a sentence or press and hold for half a second to leave a comment. Press Run with AI: the AI shows its plan first, and after you approve it edits the document and shows you what changed before anything is applied." },
  { t: "Plan first, apply after review", d: "The AI never edits right away. You decide whether it may search the web. For large changes it suggests a derived document (v2) and leaves the original alone." },
  { t: "Diffs and version history", d: "Changed lines are shown in red and green. When you apply them, the previous content is kept in the version history (50 versions per document), ready to compare or restore." },
  { t: "Ask a question, get a new document", d: "Ask about a folder or document and the AI reads the surrounding documents (and the web if you allow it), writes a new document in a fitting subfolder and updates the folder index." },
  { t: "Translation side by side", d: "Pick a language and press Start translation to read the original and the translation side by side, or as tabs in a narrow window. Saved translations open instantly next time." },
  { t: "Diagrams, charts and images", d: "Mermaid diagrams, bar, line and pie charts and SVG are drawn inside the document. Paste images, or create them with Codex.", img: S("02-diagram") },
  { t: "Document link graph", d: "Documents are dots, links are lines and tags are yellow dots. The AI can suggest tags and related links so the folder grows like a wiki. Even with thousands of documents only changed ones are reread.", img: S("03-graph") },
  { t: "Edit directly, add notes", d: "Edit the source with a live preview next to it and save with Ctrl+S. Saves are kept in the version history too.", img: S("04-editor") },
  { t: "Speak instead of typing", d: "Press 🎤 in any input box and speak. Dictation runs on your PC with whisper.cpp; in the editor the AI can tidy the text once and show both versions for you to pick.", img: S("05-voice-options") },
  { t: "Choose a model per task", d: "A fast model for translation, a stronger one for analysis and editing. Claude uses the haiku, sonnet and opus aliases; Codex lists the models your account can use.", img: S("06-ai-options") },
];

const hero = S("02-diagram") || S("01-main");
const html = `<!DOCTYPE html>
<html lang="en">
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
body { margin:0; background:var(--bg); color:var(--text); font-family: Pretendard, "Segoe UI", "Malgun Gothic", system-ui, sans-serif; line-height:1.7; word-break: normal; }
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
.feature.text-only { grid-template-columns: 1fr; }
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
  <div class="brand"><div class="logo" aria-hidden="true"></div><div><h1>Paper Room</h1><div class="meta">Version ${esc(version)} · Built ${esc(buildDate)} KST · by Kelick - Directed by Human</div></div></div>
  <p class="lead">A Windows app for reading folders of AI-made Markdown documents like a library, and handing edits to your AI with comments or your voice.</p>
  <div class="tiles">
    <div class="tile"><b>2 CLIs</b><span>AI work runs through your own Claude Code or Codex CLI</span></div>
    <div class="tile"><b>Plan → review</b><span>The AI shows a plan first; changes apply only after you review them</span></div>
    <div class="tile"><b>50 versions</b><span>Earlier versions of every document are kept and can be restored</span></div>
    <div class="tile"><b>On your PC</b><span>Dictation runs locally with whisper.cpp</span></div>
  </div>
  ${hero ? `<img class="shot" src="${hero}" alt="Paper Room main screen">` : ""}
</header>

<section>
  <h2>What's new in ${esc(version)}</h2>
  <div class="changes">${changelogHtml()}</div>
</section>

<section>
  <h2>What you can do</h2>
  ${features
    .map((f) => f.img
      ? `<div class="feature"><div class="ftext"><h3>${esc(f.t)}</h3><p>${esc(f.d)}</p></div><img src="${f.img}" alt="${esc(f.t)}" loading="lazy"></div>`
      : `<div class="feature text-only"><div class="ftext"><h3>${esc(f.t)}</h3><p>${esc(f.d)}</p></div></div>`)
    .join("\n  ")}
</section>

<section>
  <h2>Install and update</h2>
  <div class="steps">
    <div class="step"><b>Install</b>Run <code>PaperRoom_${esc(version)}_x64-setup.exe</code>. No administrator rights needed.</div>
    <div class="step"><b>Update</b>Run a newer installer; your settings and document history are kept.</div>
    <div class="step"><b>Connect AI</b>Paper Room uses the Claude Code or Codex CLI signed in on your PC. Test the connection in Options.</div>
  </div>
</section>

<section>
  <h2>License</h2>
  <div class="changes"><p>Paper Room is free software under the GNU General Public License v3.0. Source code: <code>github.com/Kelick79/K-PaperRoom</code>. Third-party licenses are listed in THIRD_PARTY_NOTICES.md in the install folder.</p></div>
</section>

<footer>Paper Room ${esc(version)} · Made by Kelick - Directed by Human · This file is generated automatically for each release.</footer>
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
