# Changelog

## v0.8.6 (2026-12-08)

AI features start answering sooner.

### Changes
- **Faster AI calls with Claude Code**: Paper Room now starts Claude Code without your personal add-ons: installed plugins and their startup hooks, MCP servers, claude.ai connectors, CLAUDE.md files and skills. Before, every AI call loaded all of them again, waited for MCP servers to connect, and sent their text and tool descriptions to the model with each question. Paper Room never used them. Your login, model choice and settings are not affected.
- **Codex** runs without saving a session file, without ChatGPT apps or plugins, and without sending its skills list or the folder's AGENTS.md with each question (about 10 KB less per call).
- **Codex translation model thinks less**: Calls that use the Codex translation model (translation, tag suggestions, voice cleanup) now ask for low reasoning effort instead of the default medium, so they answer sooner. The analysis model keeps your Codex settings.
- **Connection test shows where the time goes**: The result now splits the time into "CLI overhead" (starting the CLI and loading its setup) and "model answer". The test also uses the same options as real AI work, so the number you see is what each AI call costs.
- If an older CLI does not understand the new options, Paper Room tries once more without them, as before. It no longer retries a job that ran for a long time and then failed (for example at a usage limit), so you don't wait twice.

## v0.8.5 (2026-12-08)

Big folders open right away. You no longer wait on "Reading folder…" until every file has been checked.

### Changes
- **Big folders show up at once**: The top two levels of the tree appear as soon as you open a folder. The rest of each folder, and the numbers (document count, files, size, changes in the last 7 days, the bars next to each folder), fill in while you work.
- Folders that are still being counted show "…" instead of a number. A folder that turns out to have no documents disappears from the tree when its count is done.
- You can open a folder that is still being counted: its next level is read right away.
- Folders are now scanned on several threads at once, so the whole count also finishes sooner.
- If the folder has a README at the top, it opens immediately. Otherwise the folder summary is shown instead of waiting for the scan to pick a first document.

### Also new
- **Website**: Paper Room now has a home page with screenshots at https://kelick79.github.io/K-PaperRoom/ . Releases no longer include a separate intro HTML file.
- **Sponsor**: If you'd like to support the project, there is a Sponsor link on GitHub and on the website.

## v0.8.4 (2026-12-08)

The first public release. Paper Room is now open source under the GNU GPL v3.0.

### Changes
- **Open source**: The source code is public at github.com/Kelick79/K-PaperRoom under GPL-3.0. The license and the third-party notices (whisper.cpp, the Pretendard font, npm packages and Rust crates) are installed with the app.
- **English intro and release notes**: The intro page, release notes and sample documents are now in English.
- The Korean voice-terms example no longer names a company.
- Release notes built on a local PC no longer record the computer's name.

### Good to know
- Settings from version 0.8.1 or earlier are no longer moved over automatically. If you are upgrading from one of those versions, install 0.8.3 once first, or set up the options again.

## v0.8.3 (2026-12-07)

If no AI tool (Claude Code or Codex CLI) is installed, Paper Room now points you to the official install guide.

### Changes
- **Install guide window**: On first launch, if neither Claude Code nor Codex CLI is found, a guide window opens once. It offers the official install page, a copy button for the PowerShell install command, sign-in steps and a "Check again" button. You can turn it off with "Don't show at startup". Browsing and reading documents work without any AI tool.
- **When you use an AI feature**: If you start editing, analysis, translation, tagging or voice clean-up and that CLI is not installed, the same guide opens for that CLI instead of an error message.
- **Options → AI connection**: An "Open official install guide" button now appears next to a CLI that was not found, and the install command is now the officially recommended PowerShell install script.
- **Found right after installing**: A CLI installed while the app is running could be missed because PATH was not refreshed. Paper Room now also checks the official install locations directly (Claude `%USERPROFILE%\.local\bin`, Codex `%LOCALAPPDATA%\Programs\OpenAI\Codex\bin`, npm, WinGet).

## v0.8.2 (2026-12-07)

The app ID and installer publisher now use the Kelick name.

### Changes
- App ID is `com.kelick.paperroom` and the installer publisher is `Kelick`.

## v0.8.1 (2026-12-07)

Fixes for problems found while using the translation view and narrow windows.

### Changes
- **You start translation yourself**: Opening the translation view no longer starts translating right away. Pick a language in the right pane and press **Start translation**. If a saved translation exists, it is shown right away and the language list marks it as "saved".
- **No translation into the same language**: Paper Room detects the document language (shown as "document language" in the list). If you pick the same language it tells you so and disables the start button. The first suggested language is always different from the document language.
- **Narrow windows**: In a narrow window the translation view shows the original and the translation as tabs. Fixed the editor being pushed out of the window so the Close and Save buttons were cut off. Toolbar buttons show only icons when the window is narrow (hover to see the name).
- **New note folder**: Defaults to the folder you last clicked in the tree (or the folder of the document you clicked).

### Fixes
- A red "Could not translate" message appeared even when translation succeeded. It was caused by Claude CLI warnings ("blocking Bash also disables PowerShell", "MultiEdit is not a tool"). Paper Room now grants only read tools (`--tools`) instead of blocking tools, so the warnings no longer appear. If the answer contains a translation it counts as success even with warnings.
- Switching to the editor or translation view clears the previous view's error.

## v0.8.0 (2026-12-07)

Faster translation, and you can choose the AI model per kind of task.

### New
- **Choose AI models** (Options > AI connection): For each CLI, pick a model for **analysis and reasoning** (instructions, new documents, questions) and one for **translation** (translation, tag suggestions, voice clean-up). "CLI default" keeps using the model the CLI chooses.
  - Claude Code offers the haiku, sonnet and opus aliases. Aliases always point to the latest version, so nothing needs changing when a new version ships.
  - Codex asks the Codex CLI on this PC which models your account can use and fills the list with them (no paid API). New models appear after "Refresh model list". If the list cannot be fetched, a built-in list is shown, and you can also type a model ID.
  - Defaults: translation uses Claude `haiku` and Codex `gpt-6-luna`; analysis and reasoning use the CLI default.
  - If the chosen model is gone or fails, Paper Room retries once with the CLI default model and says so in the translation view.
  - The connection test tries both models.

### Improvements
- **Translation speed**: Uses a lighter model, sends three batches at once, and keeps the first batch small so the first translation appears quickly. With Claude, translation skips MCP servers, session history and slash commands for a faster start. The translation view shows which model is in use.

## v0.7.0 (2026-12-07)

Read a document written in another language side by side with its translation.

### New
- **Translation view**: Press **Translation** above a document to split the view like the editor, with the original on the left and the translation on the right. Translation runs through your connected Claude or Codex CLI (no paid API). The language follows the "AI answer language" option (screen language by default) and can be changed at the top.
  - Translations are remembered per paragraph, so reopening is instant, and only changed paragraphs are translated again when the document changes. Translations are stored in `.paperroom/translations` in the document folder; the document file itself is never touched.
  - Long documents are translated in parts, and finished parts appear first. You can stop and continue later.
  - Code blocks, [[link]] targets and URLs are not translated. Both sides scroll together.
  - Comments cannot be added in the translation view (translated sentences do not line up with the original). Add comments in the original view.

## v0.6.0 (2026-12-07)

View HTML files in the app and move straight between them from the tree.

### New
- **HTML view**: .html and .htm files are rendered inside the app (they also appear in the "Documents" tree view). Scripts are off by default; for files that need them, such as charts, **Enable scripts** turns them on for that file only. Even then the page cannot call app functions or read other files on your PC. **Source** shows the HTML source, and you can open the file in your default browser. HTML links inside Markdown also open in the app.

### Improvements
- Clicking a folder or document in the tree while the graph or folder map is open closes it and shows your selection.
- Folder rows in the tree hide a count of 0 (for example a folder with only CSV files when counting Markdown documents).

## v0.5.0 (2026-12-07)

Jump back to folders you opened before, and see at a glance what is where in a large folder.

### New
- **Recent folders**: Pick a previously opened folder from ▾ next to the folder button. Recent folders also appear on the start screen. 📌 pins a folder to the top and ✕ removes it from the list (the folder itself is untouched). Folders that were moved or whose drive is not connected appear dimmed. Ctrl+click opens in a new window. The list is kept in the app settings folder and can be turned off in Options.
- **Folder summary**: Clicking a folder shows a summary on the right: number of documents and files, size, files changed in the last 7 days, subfolders with size bars, recently changed files and the folder's file list. It does not reread the disk, so it opens instantly even for large folders. Clicking the workspace name shows the summary for everything.
- **Folder size in the tree**: Each folder row shows a count and a faint bar (its share within the parent). A blue dot means a file changed in the last 7 days. Can be turned off in Options.
- **Folder map**: The square button at the top shows subfolders as rectangles sized by Markdown documents, files or size. Folders with more recent changes are darker. Click a tile to go into that folder; small folders are grouped as "n others". A selected tile can be shown in the tree, focused, or opened in a new window.
- **Focus on this folder**: Choose ⌖ on a folder row or from the folder map and the tree, search and graph show only that folder. ✕ in the banner at the top clears it.

### Fixes
- The graph could get stuck on "Reading documents…" the first time it opened. When indexing finished very quickly in a small folder, or when the folder path was opened in short-name form (for example `RUNNER~1`), the completion event was missed. Paper Room now listens before starting the index and also checks every 2 seconds.
- The "Reading documents…" label covered the graph toolbar so **Close** could not be clicked.
- The intro HTML contained only two app screenshots (the build machine runs English Windows). Screenshots are now taken in Korean.

## v0.4.0 (2026-12-07)

Large folders open quickly, and common files other than Markdown can be viewed.

### Improvements
- **The graph is much faster.** In a test folder with 3,000 documents, layout went from about 41 seconds to about 1.5 seconds; with 10,000 documents from several minutes to about 8 seconds (about 2 seconds when reopening the same folder). The screen no longer freezes while it computes.
- **Over 1,500 documents**, the graph first shows only the area around the current document (two link steps). Turn off "Only around current document" to see everything. Fixed the neighborhood view spreading to hundreds of documents through tags.
- **The folder index is remembered.** Opening the graph no longer rereads every document; only changed documents are read in the background, and an interrupted index resumes next time. When you return to the window, documents edited outside the app (Obsidian, a CLI) are checked again. The index is stored in the app data folder on this PC, not in the document folder, so it does not disturb Google Drive sync.
- The graph shows **read and layout times** and update progress. Online-only (not downloaded) documents are skipped and counted.
- Fixed the current document not being highlighted in the graph because of differences in Windows path notation.
- **Icons in the folder tree**: Folders (closed and open) and file types (Markdown, PDF, Word, text, data, code) have their own icons and colors. Folders with more than 300 files show a "Show more" button.

### New
- **View common files other than Markdown (read-only)**: text (.txt .log .csv), data such as JSON and YAML, code (.py .ts .rs .cs .cpp and more, with highlighting), PDF and Word (.docx). Word files are converted to a simple layout, so complex formatting may be lost. An "Open in default app" button is included. Comments, AI edits and version history still work only for Markdown.
- **Choose which files the tree shows**: "Markdown only / Documents (Markdown, PDF, Word, text; default) / Documents plus code and data".
- PDF and Word links inside Markdown open in the app.

## v0.3.1 (2026-12-05)

A small update that changes the author credit.

### Changes
- The author credit is now **Kelick - Directed by Human** (Options → About, the executable's copyright information and the intro document).

## v0.3.0 (2026-12-05)

The app is now available in 8 languages.

### New
- **8 languages**: English, Korean, Japanese, Simplified Chinese, Spanish, German, French and Portuguese (Brazil). Translations are built in; nothing extra is downloaded.
- **The default language follows Windows.** Unsupported languages (for example Traditional Chinese) fall back to English. You can choose a language in **Options → View → Display language**, and the change applies immediately.
- **AI answer and new document language** (Options → View): Same as the display language by default. You can also match the language of the document or question, or pick a specific language. When editing an existing document, its language is kept.
- **Spoken language** (Options → Voice): Set the dictation language separately from the display language, or leave it on automatic detection.
- The installer, the Explorer context menu ("Open this folder in Paper Room"), error messages, the folder index (_index.md) and voice model descriptions use the same language.

## v0.2.1 (2026-12-03)

An update that redraws the icons so they are crisp.

### Improvements
- **Toolbar icons**: Refresh, graph, new window and options at the top left, and edit, analyze, tags, versions, properties and back/forward at the top, now use crisp line icons of the same weight instead of blurry text symbols. The editor's chart, diagram, table and image buttons, the 🎤 button and the folder tree's question button match them.
- Every toolbar button shows a tooltip on hover.
- The "Change folder" button label no longer wraps onto two lines.
- **App icon in the title bar and taskbar**: Separate pixel-aligned images were drawn for small sizes such as 16, 24 and 32 px, so the paper and lamp stay clear when small.

## v0.2.0 (2026-12-03)

Voice input, and documents show immediately when you open a file.

### New
- **🎤 Voice input**: The comment box, whole-document instruction box, 💡 question box, plan note box and the editor now have a 🎤 button. Press it, speak, and press it again to insert the transcript at the cursor. You can also press **Ctrl+Shift+Space** with the cursor in an input box.
- **On-device dictation**: Speech is transcribed on this PC with whisper.cpp. Audio never leaves the PC and no paid speech service is used. The first time you press 🎤, a voice model (official small, compressed, about 181 MB) is downloaded once.
- **One AI clean-up pass**: In boxes where clean-up is on, your subscribed AI (Claude or Codex) fixes only spacing, spelling and terms, then the raw and cleaned text are shown side by side for you to choose. By default only the editor (document body) has clean-up on; AI instructions, comments and questions have it off (changeable in Options).
- **Options → Voice**: Per-box clean-up, microphone, maximum recording length, custom terms (dictation hints), dictation engine (auto/CPU/GPU) and model management in one place.
- **Korean-tuned models**: Besides the official small and large-v3-turbo models, you can download **BuzzASR Korean** and **medium Korean**, which were retrained for Korean. You can also add your own ggml model file (.bin).
- **Model comparison**: Record a typical sentence once and see each downloaded model's transcript and time side by side, then make your favorite the default.
- **GPU engine**: With an NVIDIA graphics card, download the GPU engine (about 440 MB) in Options to dictate several times faster. Measured on a test PC with 32 seconds of speech: small went from 8 s on CPU to 2 s on GPU, BuzzASR Korean from 37 s to 5 s.

### Improvements
- **Opening a .md file shows the document right away.** Previously the "Open folder" screen stayed in the middle until the whole folder structure was read. Now the document appears first and the folder tree fills in behind it ("Reading folder…"). The bigger the folder, the bigger the difference.
- The screen no longer freezes while the folder tree is read.
- Options → About shows the build date and commit.

### Good to know
- In testing, **BuzzASR Korean + GPU** gave the best dictation quality (English terms written in English, 3 to 5 seconds). The official small model is fast but sometimes writes English terms in Hangul; clean-up makes up for it.
- If custom-term hints make a transcript go wrong, the app transcribes once more without hints (this takes a little longer).

## v0.1.1 (2026-11-30)

An update so the app never blocks you while you work. Installing over the previous version keeps your settings and document history.

### New
- **Open in a new window**: While the app is running, double-clicking a .md file in Explorer or using the folder context menu opens it in a new window without touching the window you are working in. Each window can have a different folder open. To open in the same window as before, turn this off in Options → View.
- **⧉ New window button**: The button at the top left opens an empty new window.
- **Background tasks**: Long AI tasks such as 💡 question research can be sent to the background. You can read or edit other documents meanwhile, and the elapsed time is shown at the top. When a plan or result is ready, the indicator turns into a green "Review" and the taskbar icon flashes.
- Moving to another document while an instruction (comment) is being processed still applies the result to the document where you started.

### Improvements
- **Renaming**: The history folder inside document folders was renamed from `.mdviewer` to `.paperroom`. An old `.mdviewer` folder is moved to `.paperroom` automatically the first time you open that folder, keeping comments and version history.
- The internal app ID was also renamed to match Paper Room. Old settings are moved automatically on first launch.
- With the same folder open in two windows, comments added in each window are all saved without erasing each other. Returning to a window rereads changes made in another window.
- When running the AI fails, Korean error text from Windows programs is no longer garbled.

### Bug fixes
- **Opening another .md file during a task could create the result document in the wrong folder.** The folder and target are now fixed when 💡 research starts, so results are always saved to the original target folder. While an AI task is running or waiting for review, that window's folder does not change and files from other folders open in a new window.
- Fixed the app freezing when the new window button was pressed.

## v0.1.0 (2026-11-30)

First release.

- Folder tree browsing, Markdown viewing (tables, code, frontmatter, [[wiki links]]), graph view
- Comment by dragging or long-pressing a sentence → approve the AI's plan → review the changes → apply as a new version; version history and rollback
- Derived documents (v2) suggested for large changes; ask a question about a folder or document → research into a new document and folder index
- Tag and related-link suggestions, direct editing and new notes, Mermaid, charts and SVG, image paste, image generation with Codex
- .md file association and the Explorer folder context menu "Open this folder in Paper Room"
