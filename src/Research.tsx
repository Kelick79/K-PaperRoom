// 폴더나 문서에 질문을 던지면: 계획과 만들 문서 목록 제안 → 사람이 경로를 고치고 승인 → AI가 조사해 문서 작성
// → 미리 보고 확인 → 앱이 저장하고 폴더 색인을 갱신한다.
import { aiArgs } from "./lib/models";
import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { SpecialPre } from "./Blocks";
import { newId, type Task } from "./lib/tasks";
import {
  cleanRelPath,
  parsePlannedFiles,
  parseWrittenFiles,
  researchExecutePrompt,
  researchPlanPrompt,
  type PlannedFile,
  type WrittenFile,
} from "./lib/research";
import { basename, dirname, relativeTo, resolveRelative, stem } from "./lib/paths";
import type { AppSettings } from "./Settings";
import type { Options } from "./lib/options";
import { MicButton } from "./Voice";
import { t as tr } from "./i18n";

interface AiResult {
  ok: boolean;
  output: string;
  log: string;
  seconds: number;
  cancelled: boolean;
}

type Stage =
  | { s: "questions" }
  | { s: "running"; what: "plan" | "write"; jobId: string; started: number }
  | { s: "plan"; plan: string; files: PlannedFile[] }
  | { s: "review"; summary: string; files: (WrittenFile & { note?: string })[]; plan: string; planned: PlannedFile[] };

const CLI_LABEL: Record<string, string> = { claude: "Claude Code", codex: "Codex CLI" };

export default function Research(props: {
  root: string;
  target: { path: string; isDir: boolean };
  tasks: Task[];
  setTasks: (f: (t: Task[]) => Task[]) => void;
  settings: AppSettings;
  options: Options;
  onClose: () => void;
  onCreated: (paths: string[]) => void;
  onOpen: (path: string) => void;
  onError: (e: string) => void;
  /** 백그라운드로 보내 둔 상태(창은 그대로 두고 화면만 감춤) */
  hidden?: boolean;
  onHide?: () => void;
  onStatus?: (s: { busy: boolean; label: string; ready: boolean }) => void;
}) {
  const { settings, options } = props;
  // 작업을 시작한 폴더와 대상을 고정한다. 작업 중에 창의 폴더가 바뀌어도 결과는 처음 대상 폴더에 저장한다.
  const [root] = useState(props.root);
  const [target] = useState(props.target);
  const rel = relativeTo(root, target.path);
  const label = target.isDir ? tr("res.labelFolder", { name: rel || basename(root) }) : tr("res.labelDoc", { name: rel });
  /** 새 문서를 둘 기준 폴더(작업 폴더 기준 상대 경로) */
  const baseRel = target.isDir ? rel : rel.includes("\\") ? rel.slice(0, rel.lastIndexOf("\\")) : "";
  const mine = useMemo(() => props.tasks.filter((t) => t.scope === "ask" && t.file === rel), [props.tasks, rel]);
  const open = mine.filter((t) => t.status === "open");
  const done = mine.filter((t) => t.status === "done");
  const ready = open.filter((t) => t.text.trim());
  const [draft, setDraft] = useState("");
  const draftRef = useRef<HTMLTextAreaElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const [web, setWeb] = useState(options.research_web_default);
  const [note, setNote] = useState("");
  const [stage, setStage] = useState<Stage>({ s: "questions" });
  const [now, setNow] = useState(Date.now());
  const [preview, setPreview] = useState(0);
  const cli = settings.default_cli;

  useEffect(() => {
    if (stage.s !== "running") return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [stage.s]);

  function add() {
    if (!draft.trim()) return;
    props.setTasks((all) => [
      ...all,
      { id: newId(), file: rel, scope: "ask", targetKind: target.isDir ? "folder" : "doc", text: draft, status: "open", created: Date.now() },
    ]);
    setDraft("");
  }
  const update = (id: string, patch: Partial<Task>) => props.setTasks((all) => all.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const remove = (id: string) => props.setTasks((all) => all.filter((t) => t.id !== id));

  async function callAi(prompt: string, what: "plan" | "write", back: Stage): Promise<string | null> {
    const jobId = newId();
    setStage({ s: "running", what, jobId, started: Date.now() });
    try {
      const r = await invoke<AiResult>("run_ai", { jobId, ...aiArgs(settings, cli, "heavy"), prompt, web });
      if (r.cancelled) {
        setStage(back);
        return null;
      }
      if (!r.ok || !r.output.trim()) {
        props.onError(`${tr("task.err.run")} ${(r.log || r.output).slice(-600)}`);
        setStage(back);
        return null;
      }
      return r.output;
    } catch (e) {
      props.onError(String(e));
      setStage(back);
      return null;
    }
  }

  async function makePlan() {
    const out = await callAi(researchPlanPrompt(label, baseRel, ready.map((t) => t.text), web, options.research_max_docs), "plan", { s: "questions" });
    if (!out) return;
    const { plan, files } = parsePlannedFiles(out);
    setNote("");
    setStage({ s: "plan", plan, files: files.length ? files : [{ path: (baseRel ? baseRel + "\\" : "") + tr("res.newDocName") + ".md", title: "", purpose: "" }] });
  }

  async function write(plan: string, files: PlannedFile[]) {
    const clean = files.map((f) => ({ ...f, path: cleanRelPath(f.path) ?? "" })).filter((f) => f.path);
    if (!clean.length) return props.onError(tr("res.err.noPath"));
    const back: Stage = { s: "plan", plan, files };
    const out = await callAi(researchExecutePrompt(label, ready.map((t) => t.text), plan, clean, note, web), "write", back);
    if (!out) return;
    const { summary, files: written } = parseWrittenFiles(out);
    if (!written.length) {
      props.onError(tr("res.err.noDoc"));
      setStage(back);
      return;
    }
    // 이미 있는 이름이면 "이름 v2.md"처럼 비켜 간다.
    const taken = new Set<string>();
    for (const w of written as (WrittenFile & { note?: string })[]) {
      let p = w.path;
      let n = 2;
      while (taken.has(p.toLowerCase()) || (await invoke<boolean>("path_exists", { path: resolveRelative(root, p) }).catch(() => false))) {
        p = w.path.replace(/\.(md|markdown)$/i, "") + ` v${n++}.md`;
        w.note = tr("res.renamed");
      }
      taken.add(p.toLowerCase());
      w.path = p;
    }
    setPreview(0);
    setStage({ s: "review", summary, files: written, plan, planned: clean });
  }

  async function save(files: WrittenFile[]) {
    const reason = tr("res.reason") + " " + ready.map((t) => t.text.trim().replace(/\s+/g, " ").slice(0, 40)).join(" / ");
    const created: string[] = [];
    try {
      for (const f of files) {
        const p = cleanRelPath(f.path);
        if (!p) continue;
        const abs = resolveRelative(root, p);
        await invoke("write_with_version", { path: abs, content: f.content, reason, keep: options.max_versions });
        created.push(abs);
      }
      // 새 문서가 들어간 폴더와, 기준 폴더까지의 상위 폴더 색인을 갱신한다.
      const baseAbs = baseRel ? resolveRelative(root, baseRel) : root;
      const dirs = new Set<string>();
      for (const c of created) {
        let d = dirname(c);
        while (d.length >= baseAbs.length && d.toLowerCase().startsWith(baseAbs.toLowerCase())) {
          dirs.add(d);
          if (d.toLowerCase() === baseAbs.toLowerCase()) break;
          d = dirname(d);
        }
      }
      if (options.auto_index) for (const d of [...dirs].sort((a, b) => b.length - a.length)) {
        await invoke("update_folder_index", { dir: d, keep: options.max_versions }).catch(() => {});
      }
      const ids = new Set(ready.map((t) => t.id));
      const outs = created.map((c) => relativeTo(root, c));
      props.setTasks((all) => all.map((t) => (ids.has(t.id) ? { ...t, status: "done", doneAt: Date.now(), outputs: outs } : t)));
      setStage({ s: "questions" });
      props.onCreated(created);
    } catch (e) {
      props.onError(String(e));
    }
  }

  const running = stage.s === "running";

  // 앱 위쪽 "백그라운드 작업" 표시에 지금 상태를 알린다.
  useEffect(() => {
    const sec = stage.s === "running" ? Math.floor((now - stage.started) / 1000) : 0;
    props.onStatus?.(
      stage.s === "running"
        ? { busy: true, label: `${stage.what === "plan" ? tr("res.bgPlanning") : tr("res.bgWriting")} ${tr("common.seconds", { s: sec })}`, ready: false }
        : stage.s === "plan"
          ? { busy: false, label: tr("res.bgPlanReady"), ready: true }
          : stage.s === "review"
            ? { busy: false, label: tr("res.bgDocsReady"), ready: true }
            : { busy: false, label: tr("res.bgWindow"), ready: false },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, now]);
  const hideOrClose = () => (running || stage.s !== "questions" ? props.onHide?.() : props.onClose());

  return (
    <div className="modal-back" style={{ display: props.hidden ? "none" : undefined }} onMouseDown={(e) => e.target === e.currentTarget && hideOrClose()}>
      <div className="modal wide research">
        <div className="modal-head">
          <h2>💡 {tr("res.title")}</h2>
          <button className="btn icon" onClick={hideOrClose} title={running || stage.s !== "questions" ? tr("res.toBg") : tr("common.close")}>
            ✕
          </button>
        </div>
        <p className="modal-desc">
          {tr("res.target")} <b>{label}</b>. {tr("res.desc")}
        </p>

        {stage.s === "questions" && (
          <>
            {open.map((t) => (
              <div key={t.id} className="task">
                <textarea rows={2} value={t.text} onChange={(e) => update(t.id, { text: e.target.value })} />
                <div className="task-actions">
                  <button className="link" onClick={() => remove(t.id)}>
                    {tr("common.remove")}
                  </button>
                </div>
              </div>
            ))}
            <div className="task doc-task">
              <div className="task-scope">{tr("res.newQ")}</div>
              <textarea
                ref={draftRef}
                rows={3}
                placeholder={tr("res.qPh")}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) add();
                }}
              />
              <div className="task-actions">
                <MicButton target={() => draftRef.current} kind="question" />
                <span style={{ flex: 1 }} />
                <button className="btn small" onClick={add} disabled={!draft.trim()}>
                  {tr("res.leaveQ")}
                </button>
              </div>
            </div>
            <div className="modal-foot">
              <label className="check">
                <input type="checkbox" checked={web} onChange={(e) => setWeb(e.target.checked)} />
                {tr("task.allowWeb")}
              </label>
              <span className="muted small">{CLI_LABEL[cli] ?? cli}</span>
              <span style={{ flex: 1 }} />
              <button className="btn primary" disabled={!ready.length || !settings.clis[cli]?.enabled} onClick={makePlan}>
                {tr("task.run")} {ready.length ? `(${ready.length})` : ""}
              </button>
            </div>
            {done.length > 0 && (
              <div className="done-list">
                <div className="task-scope">{tr("res.doneQ")}</div>
                {done.map((t) => (
                  <div key={t.id} className="task done">
                    <div className="small">{t.text}</div>
                    <div className="outs">
                      {(t.outputs ?? []).map((o) => (
                        <a key={o} className="wikilink" onClick={() => props.onOpen(resolveRelative(root, o))}>
                          {stem(o)}
                        </a>
                      ))}
                    </div>
                    <div className="task-actions">
                      <button className="link" onClick={() => update(t.id, { status: "open", doneAt: undefined })}>
                        {tr("task.reopen")}
                      </button>
                      <button className="link" onClick={() => remove(t.id)}>
                        {tr("common.remove")}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {stage.s === "running" && (
          <div className="running big-run">
            <span className="spinner" />
            {stage.what === "plan" ? tr("res.planning") : tr("res.writing")} ·{" "}
            {tr("common.seconds", { s: Math.floor((now - stage.started) / 1000) })}
            <button className="btn small" onClick={() => invoke("cancel_ai", { jobId: stage.jobId })}>
              {tr("common.cancel")}
            </button>
            <button className="btn small primary" onClick={() => props.onHide?.()}>
              {tr("res.toBg")}
            </button>
          </div>
        )}
        {stage.s === "running" && (
          <div className="muted small" style={{ textAlign: "center" }}>
            {tr("res.bgNote")}
          </div>
        )}

        {stage.s === "plan" && (
          <>
            <div className="plan doc">
              <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ pre: SpecialPre }}>{stage.plan}</ReactMarkdown>
            </div>
            <div className="task-scope">{tr("res.files")}</div>
            {stage.files.map((f, i) => (
              <div key={i} className="file-row">
                <input
                  className="search"
                  value={f.path}
                  onChange={(e) => {
                    const files = stage.files.slice();
                    files[i] = { ...f, path: e.target.value };
                    setStage({ ...stage, files });
                  }}
                />
                <span className="muted small file-purpose">{f.purpose}</span>
                <button className="link" onClick={() => setStage({ ...stage, files: stage.files.filter((_, j) => j !== i) })}>
                  {tr("common.remove")}
                </button>
              </div>
            ))}
            <button
              className="link"
              onClick={() => setStage({ ...stage, files: [...stage.files, { path: (baseRel ? baseRel + "\\" : "") + tr("res.newDocName") + ".md", title: "", purpose: "" }] })}
            >
              + {tr("res.addDoc")}
            </button>
            <textarea
              ref={noteRef}
              className="note"
              rows={2}
              placeholder={tr("task.notePh")}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <div style={{ marginTop: 4 }}>
              <MicButton target={() => noteRef.current} kind="instruction" />
            </div>
            <div className="modal-foot">
              <label className="check">
                <input type="checkbox" checked={web} onChange={(e) => setWeb(e.target.checked)} />
                {tr("task.allowWeb")}
              </label>
              <span style={{ flex: 1 }} />
              <button className="btn" onClick={() => setStage({ s: "questions" })}>
                {tr("common.quit")}
              </button>
              <button className="btn" onClick={() => props.onHide?.()}>
                {tr("res.later")}
              </button>
              <button className="btn" onClick={makePlan}>
                {tr("task.replan")}
              </button>
              <button className="btn primary" onClick={() => write(stage.plan, stage.files)} disabled={!stage.files.length}>
                {tr("res.approve")}
              </button>
            </div>
          </>
        )}

        {stage.s === "review" && (
          <>
            {stage.summary && (
              <div className="plan doc small-doc">
                <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ pre: SpecialPre }}>{stage.summary}</ReactMarkdown>
              </div>
            )}
            <div className="review-wrap">
              <ul className="ver-list">
                {stage.files.map((f, i) => (
                  <li key={i}>
                    <button className={"ver-item" + (preview === i ? " active" : "")} onClick={() => setPreview(i)}>
                      <div className="ver-date">{basename(f.path)}</div>
                      <div className="ver-reason">{dirname(f.path) === f.path ? tr("note.topFolder") : dirname(f.path)}</div>
                      {f.note && <div className="ver-reason warn-text">{f.note}</div>}
                    </button>
                  </li>
                ))}
              </ul>
              <div className="ver-main">
                {stage.files[preview] && (
                  <>
                    <input
                      className="search"
                      value={stage.files[preview].path}
                      onChange={(e) => {
                        const files = stage.files.slice();
                        files[preview] = { ...files[preview], path: e.target.value };
                        setStage({ ...stage, files });
                      }}
                    />
                    <div className="doc ver-doc">
                      <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ pre: SpecialPre }}>
                        {stage.files[preview].content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "")}
                      </ReactMarkdown>
                    </div>
                  </>
                )}
              </div>
            </div>
            <div className="modal-foot">
              <span className="muted small">{tr("res.saveNote", { n: stage.files.length })}{options.auto_index ? " " + tr("res.saveNoteIndex") : ""}</span>
              <span style={{ flex: 1 }} />
              <button className="btn" onClick={() => setStage({ s: "questions" })}>
                {tr("task.discard")}
              </button>
              <button className="btn" onClick={() => setStage({ s: "plan", plan: stage.plan, files: stage.planned })}>
                {tr("task.backToPlan")}
              </button>
              <button className="btn primary" onClick={() => save(stage.files)}>
                {tr("res.save")}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
