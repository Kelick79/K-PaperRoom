# Paper Room

![Paper Room icon](src-tauri/icons/128x128.png)

A Windows desktop app for browsing and reading folders of Markdown documents, especially the large piles that AI tools produce. Browse a folder like an Obsidian vault, read documents nicely rendered, and leave comments on parts of a document that an AI CLI (Claude Code or Codex CLI) turns into edits or new analysis documents.

Built with Tauri 2 (Rust core + WebView2 UI).

**Website and download:** https://kelick79.github.io/K-PaperRoom/

Paper Room is free. If it helps you, you can [sponsor its development](https://github.com/sponsors/Kelick79).

## Features

- **Folder library**: Folder tree with file-type icons, folder sizes and recent-change markers, recent folders, folder summary, a treemap "folder map" and "focus on this folder".
- **Markdown reading**: GFM (tables, task lists, footnotes), code highlighting, hidden YAML frontmatter with a properties view, `[[wiki links]]` and relative links with back/forward, table of contents, Mermaid diagrams and charts.
- **Graph view** of links and tags, fast even for folders with 10,000+ documents (incremental index stored in the app data folder).
- **Other files, read-only**: text, JSON/YAML, code, PDF, Word (.docx) and HTML (scripts off by default, sandboxed when enabled).
- **Comment → AI edit**: Select or long-press a sentence, write an instruction, review the AI's plan, approve it, review the diff and apply it as a new version. Every version is kept in `.paperroom/` next to your documents (50 per document).
- **Research**: Ask a question about a folder or document and the AI writes a new document and updates the folder index (`_index.md`).
- **Translation view**: Original and translation side by side, translated by your AI CLI and cached per paragraph.
- **Voice input**: On-device dictation with whisper.cpp (audio never leaves the PC), optional one-pass clean-up by your AI CLI.
- **8 display languages**: English, Korean, Japanese, Simplified Chinese, Spanish, German, French, Portuguese (Brazil). The default follows Windows, with English as fallback.

## AI tools

Paper Room does not include or sell any AI service. It runs the Claude Code or Codex CLI that you installed and signed in to on your own PC, so usage counts against your own account under that provider's terms. Without a CLI you can still browse and read everything. Claude is a trademark of Anthropic and Codex of OpenAI; this project is not affiliated with either.

## Privacy

- Documents stay on your PC. They are sent only to the AI CLI you run, and only when you start an AI task.
- Dictation runs locally. Voice models are downloaded from their original publishers only when you choose them.
- App history (`.paperroom/`) is written next to your documents; the search index and settings live in the Windows app data folder.

## Build

Requirements: Node.js 22, Rust (rustup), Visual Studio 2022 Build Tools (Desktop development with C++), WebView2.

```powershell
npm install
npm run tauri dev     # run in development mode
npm run tauri build   # build the installer (src-tauri/target/release/bundle)
```

Open the `samples/` folder to try the features quickly.

## Project layout

- `src-tauri/src/lib.rs`: folder tree and file reading (never reads outside the opened folder)
- `src-tauri/src/index.rs`: document index (titles, tags, links), rereads only changed files and saves to `index/<folder hash>.json` in the app data folder
- `src-tauri/src/ai.rs`: runs the Claude / Codex CLI
- `src-tauri/src/records.rs`: `.paperroom/` history (versions, tasks, translations)
- `src-tauri/src/voice.rs`: whisper.cpp dictation and model downloads
- `src-tauri/src/files.rs`: non-Markdown files (UTF-8, falls back to CP949)
- `src/App.tsx`: main UI (tree, document, table of contents, links)
- `src/Graph.tsx`, `src/graphWorker.ts`: graph view and layout worker
- `src/lib/`: Markdown helpers, paths, translation, tagging, tasks

## Languages

- UI strings: `src/i18n/locales/<lang>.ts`. `en.ts` defines the keys; `tsc` fails if any other language is missing a key. Use `t("key", { name: value })` in code.
- Rust strings (errors, folder index, voice model descriptions): `src-tauri/locales/backend.json`, used with `tr("key")` / `trf("key", &[("e", &e)])`. The UI reports its language through `set_ui_lang`.
- Installer languages: `nsis.languages` in `tauri.conf.json`; the Explorer context menu label is in `windows/hooks.nsh`.
- Add new strings to all 8 language files.

## Releases

1. Set the same `version` in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`.
2. Add a `## v<version> (date)` section at the top of `CHANGELOG.md`.
3. GitHub Actions → Release → Run workflow. A Windows runner runs `scripts/release.ps1 -CI` and publishes the installer and `RELEASE.md` (version, build date, commit, SHA-256, release notes) as release `v<version>` (the tag is created there). The workflow uses no secrets.
4. The website updates itself when the release is published: the **Site** workflow installs the new release on a Windows runner, takes screenshots of `samples/` (`scripts/capture-screens.cjs`), builds the page from `site/` (`scripts/make-site.cjs`) and deploys it to GitHub Pages. Edit the page text in `site/index.html`; a push to `main` that touches `site/` redeploys it. To preview locally: `node scripts/make-site.cjs --out _site` and open `_site/index.html`.

Notes:
- The About screen shows the build date and commit (`__BUILD_INFO__` in `vite.config.ts`).
- Do not change `identifier` (`com.kelick.paperroom`) or `productName` (Paper Room): Windows would treat it as a different app and the app data folders would change.
- Do not change `bundle.publisher` (`Kelick`): the installer finds the previous install location under `Software\Kelick\Paper Room`.
- Updating: running a newer installer replaces the old version and keeps settings and caches.
- Uninstalling removes the program, shortcuts, context menu, .md association and the app list entry. "Delete app data" is off by default. `.paperroom`, `_index.md`, `assets` and derived documents inside your document folders are never removed.

## License

Copyright (C) 2026 Kelick

Paper Room is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License version 3 as published by the Free Software Foundation. It is distributed WITHOUT ANY WARRANTY. See [LICENSE](LICENSE) for the full text.

Third-party components (whisper.cpp binaries, the Pretendard font, npm packages and Rust crates) keep their own licenses, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
