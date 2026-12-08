// Builds the GitHub Pages site (site/ → output folder). Runs in the "Site" workflow; also works locally for a preview.
// Usage: node scripts/make-site.cjs --out <folder> [--release <release.json>] [--screens <folder>] [--base <site address>]
//   --release: output of `gh release view --json tagName,publishedAt,assets` for the latest release.
//              Without it the download buttons point to the "latest release" page and the version comes from tauri.conf.json.
//   --screens: PNGs taken by capture-screens.cjs from that release. Missing files fall back to site/screens/.
// The page loads nothing from other sites: fonts, icons and screenshots are served from the site itself.
const fs = require("fs");
const path = require("path");

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, "")] = process.argv[i + 1];
if (!args.out) {
  console.error("Usage: node scripts/make-site.cjs --out <folder> [--release <release.json>] [--screens <folder>]");
  process.exit(2);
}
const root = path.resolve(__dirname, "..");
const src = path.join(root, "site");
const out = path.resolve(args.out);
const REPO = "https://github.com/Kelick79/K-PaperRoom";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Release facts
let release = null;
if (args.release && fs.existsSync(args.release)) {
  try {
    release = JSON.parse(fs.readFileSync(args.release, "utf8"));
  } catch (e) {
    console.warn("Could not read the release JSON, using fallbacks:", e.message);
  }
}
const confVersion = JSON.parse(fs.readFileSync(path.join(root, "src-tauri", "tauri.conf.json"), "utf8")).version;
const tag = release?.tagName || `v${confVersion}`;
const version = tag.replace(/^v/, "");
const setup = (release?.assets || []).find((a) => /x64-setup\.exe$/i.test(a.name));
const downloadUrl = setup?.url || `${REPO}/releases/latest`;
const published = release?.publishedAt ? new Date(release.publishedAt).toISOString().slice(0, 10) : "";
const downloadMeta = [
  `Version ${version}`,
  setup ? `${(setup.size / 1048576).toFixed(1)} MB installer` : "",
  "Windows 10 / 11, 64-bit",
  published ? `Released ${published}` : "",
].filter(Boolean).join(" · ");

// Release notes: the "## v<version>" section of CHANGELOG.md, as simple HTML
function notesHtml() {
  const log = fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8").replace(/\r\n/g, "\n");
  const start = log.indexOf(`## ${tag}`);
  if (start < 0) return `<p>See the <a href="${REPO}/releases/latest">release page</a>.</p>`;
  const rest = log.slice(start);
  const next = rest.indexOf("\n## ", 3);
  const sec = (next > 0 ? rest.slice(0, next) : rest).split("\n").slice(1).join("\n").trim();
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`(.+?)`/g, "<code>$1</code>");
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
  return html + `<p class="muted">Full history: <a href="${REPO}/blob/main/CHANGELOG.md">CHANGELOG.md</a></p>`;
}

// Output folder
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, "screens"), { recursive: true });
fs.cpSync(path.join(src, "fonts"), path.join(out, "fonts"), { recursive: true });
fs.copyFileSync(path.join(src, "style.css"), path.join(out, "style.css"));
fs.copyFileSync(path.join(root, "src-tauri", "icons", "32x32.png"), path.join(out, "icon-32.png"));
fs.copyFileSync(path.join(root, "src-tauri", "icons", "128x128.png"), path.join(out, "icon-128.png"));

// Screenshots: fresh ones from --screens first, then the committed ones in site/screens
let fresh = 0;
const findShot = (name) => {
  const a = args.screens && path.join(args.screens, name + ".png");
  if (a && fs.existsSync(a)) return a;
  const b = path.join(src, "screens", name + ".png");
  return fs.existsSync(b) ? b : null;
};
const copied = new Set();
const useShot = (name) => {
  const f = findShot(name);
  if (!f) return false;
  if (!copied.has(name)) {
    fs.copyFileSync(f, path.join(out, "screens", name + ".png"));
    copied.add(name);
    if (args.screens && f.startsWith(path.resolve(args.screens))) fresh++;
  }
  return true;
};

let html = fs.readFileSync(path.join(src, "index.html"), "utf8");
// <figure class="…" data-shot="name"><img alt="…"></figure>: fill in the picture, or drop the figure if there is none
html = html.replace(/<figure class="([^"]+)" data-shot="([\w-]+)"><img alt="([^"]*)"><\/figure>/g, (_, cls, name, alt) =>
  useShot(name) ? `<figure class="${cls}"><img src="screens/${name}.png" alt="${alt}" width="1440" height="900"${cls.includes("hero") ? "" : ' loading="lazy"'}></figure>` : "");
// A feature whose picture is missing becomes a text-only card
html = html.replace(/<article class="feature">([\s\S]*?)<\/article>/g, (m, body) => (body.includes("<figure") ? m : `<article class="feature text-only">${body}</article>`));
// Link previews need an absolute picture address: --base is the Pages address (configure-pages base_url)
if (args.base && useShot("02-diagram")) html = html.replace('content="screens/02-diagram.png"', `content="${esc(args.base.replace(/\/?$/, "/"))}screens/02-diagram.png"`);
else html = html.replace(/\s*<meta property="og:image"[^>]*>/, "");

const screensFrom = fresh ? `${tag}, taken ${new Date().toISOString().slice(0, 10)}` : "saved copies";
const fill = { version: esc(version), download_url: esc(downloadUrl), download_meta: esc(downloadMeta), notes: notesHtml(), screens_from: esc(screensFrom) };
html = html.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in fill ? fill[k] : m));
const left = html.match(/\{\{\w+\}\}/g);
if (left) throw new Error("Unfilled placeholders: " + left.join(", "));
fs.writeFileSync(path.join(out, "index.html"), html, "utf8");
fs.writeFileSync(path.join(out, ".nojekyll"), "");

console.log(`Site: ${out} (${tag}, download ${setup ? setup.name : "latest release page"}, ${copied.size} screenshots, ${fresh} fresh)`);
