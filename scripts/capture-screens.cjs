// Paper Room 을 samples 폴더로 켜서 웹사이트(site/)용 화면을 찍는다. AI 는 부르지 않는다. Site 워크플로가 최신 릴리스를 설치해 부른다.
// 쓰는 법: node scripts/capture-screens.cjs <PaperRoom.exe 경로> <저장 폴더>
const { chromium } = require("playwright-core");
const { spawn, execSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const exe = process.argv[2];
const out = process.argv[3];
// 샘플 폴더를 임시 폴더로 복사해서 연다(내가 단 코멘트·기록이 화면에 섞이지 않게).
const os = require("os");
const samples = path.join(os.tmpdir(), "paperroom-intro", "samples");
fs.rmSync(samples, { recursive: true, force: true });
fs.cpSync(path.resolve(__dirname, "..", "samples"), samples, { recursive: true, filter: (src) => !/[\\/]\.(paperroom|mdviewer)([\\/]|$)/.test(src) });
const PORT = 9341;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const child = spawn(exe, [samples], {
    detached: true,
    stdio: "ignore",
    env: { ...process.env, PAPERROOM_CDP_PORT: String(PORT), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
  });
  let exited = null;
  child.on("exit", (code) => (exited = code));
  child.unref();
  let b;
  for (let i = 0; i < 300 && !b && exited === null; i++) {
    try {
      b = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
    } catch {
      await sleep(200);
    }
  }
  if (!b) throw new Error(exited !== null ? `앱이 바로 꺼졌습니다(종료 코드 ${exited})` : "앱에 연결하지 못했습니다(60초)");
  // 디버깅 포트가 열린 직후에는 창(페이지)이 아직 없을 수 있다. 생길 때까지 기다린다.
  let p;
  for (let i = 0; i < 150 && !p; i++) {
    p = b.contexts()[0]?.pages()[0];
    if (!p) await sleep(200);
  }
  if (!p) throw new Error("앱 창이 열리지 않았습니다(30초)");
  await p.setViewportSize({ width: 1440, height: 900 }).catch(() => {});
  p.on("dialog", (d) => d.dismiss());
  await p.waitForSelector(".tree-label", { timeout: 20000 });
  // The website is in English, so screens are taken with the English UI (the steps below find buttons by English names).
  // Settings are restored when done.
  const tauriInvoke = (cmd, args) => p.evaluate(([c, a]) => window.__TAURI_INTERNALS__.invoke(c, a), [cmd, args]);
  const origSettings = await tauriInvoke("load_settings").catch(() => null);
  // 빌드 PC 에는 AI CLI 가 없어서 시작할 때 설치 안내 창이 뜬다. 촬영 중에는 끈다(cli_notice_off).
  if (origSettings && (origSettings.ui_lang !== "en" || !origSettings.cli_notice_off)) {
    await tauriInvoke("save_settings", { settings: { ...origSettings, ui_lang: "en", cli_notice_off: true } });
    await p.reload();
    await p.waitForSelector(".tree-label", { timeout: 20000 });
  }
  // 마지막으로 연 폴더 기억을 원래대로 돌려놓기 위해 지금 값을 알아 둔다(임시 폴더로 바뀌므로).
  const prevLast = await p.evaluate(() => sessionStorage.getItem("prevLast"));
  await sleep(1200);
  const shot = async (name) => {
    await sleep(500);
    await p.screenshot({ path: path.join(out, name + ".png") });
    console.log("찍음:", name);
  };
  const closeModal = async () => {
    const x = await p.$(".modal-head .btn.icon");
    if (x) await x.click();
    await sleep(300);
  };

  // 1) 기본 화면: README, 작업 지시 패널
  await p.click('.tree-item:has-text("README")');
  await p.click(".side-tabs >> text=Instructions").catch(() => {});
  await shot("01-main");
  // 2) 도표·차트
  await p.click('.tree-item:has-text("Diagrams")');
  await sleep(2500);
  await shot("02-diagram");
  // 3) 그래프
  await p.click('button[title="Document link graph"]');
  await sleep(3500);
  await shot("03-graph");
  await p.click(".graph-bar >> text=Close").catch(() => {});
  // 4) 편집기 (미리보기·🎤·도표 버튼)
  await p.click('.tree-item:has-text("Meeting notes")');
  await sleep(500);
  await p.click('button[title="Edit the Markdown source directly"]');
  await p.waitForSelector(".editor-text");
  await shot("04-editor");
  await p.click(".editor-bar >> text=Close").catch(() => {});
  // 5) 옵션 → 음성, 작업 지시
  await p.click('button[title="Options (AI connection)"]');
  await p.click(".opt-nav >> text=Voice");
  await sleep(1500);
  await shot("05-voice-options");
  await p.click(".opt-nav >> text=AI connection");
  await p.waitForSelector(".badge", { timeout: 30000 }).catch(() => {});
  await sleep(500);
  await shot("06-ai-options");
  await closeModal();
  // 6) 💡 질문 창
  await p.hover('.tree-row:has(.tree-item.dir:has-text("Analysis"))');
  await p.click('.tree-row:has(.tree-item.dir:has-text("Analysis")) .tree-ask');
  await p.waitForSelector(".research");
  await shot("07-question");
  await closeModal();
  // 7) 폴더 요약(작업 폴더 이름을 누름)과 폴더 지도
  await p.click(".root-label").catch(() => {});
  await sleep(400);
  await shot("08-folder");
  await p.click('button[title^="Folder map"]').catch(() => {});
  await sleep(600);
  await shot("09-map");
  await p.click(".map-wrap .graph-bar >> text=Close").catch(() => {});
  // 촬영용 임시 폴더가 최근 폴더 목록에 남지 않게 뺀다.
  await tauriInvoke("recent_remove", { path: samples }).catch(() => {});

  // 마지막으로 연 폴더를 저장소 samples 로 돌려놓는다(임시 폴더가 남지 않게).
  await p.evaluate((s) => localStorage.setItem("paperroom.lastFolder", s), path.resolve(__dirname, "..", "samples")).catch(() => {});
  void prevLast;
  if (origSettings && (origSettings.ui_lang !== "en" || !origSettings.cli_notice_off)) await tauriInvoke("save_settings", { settings: origSettings }).catch(() => {});
  await b.close();
  try {
    execSync(`taskkill /PID ${child.pid} /T /F`, { stdio: "ignore" });
  } catch {}
  await sleep(800);
  fs.rmSync(samples, { recursive: true, force: true });
})().catch((e) => {
  console.error("화면 찍기 실패:", e.message);
  process.exit(1);
});
