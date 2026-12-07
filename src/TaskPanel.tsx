// 오른쪽 "작업 지시" 패널과, AI 처리 흐름(계획 → 승인 → 실행 → 바뀐 부분 확인 → 반영).
import { aiArgs } from "./lib/models";
import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { diffLines } from "diff";
import {
  branchBase,
  changeRatio,
  executePrompt,
  locate,
  newId,
  parseExecuteOutput,
  planPrompt,
  planScale,
  withDerivedFrom,
  type Task,
} from "./lib/tasks";
import { basename, dirname, stem } from "./lib/paths";
import type { Options } from "./lib/options";
import { MicButton } from "./Voice";
import type { AppSettings } from "./Settings";
import { t as tr } from "./i18n";

interface AiResult {
  ok: boolean;
  output: string;
  log: string;
  seconds: number;
  cancelled: boolean;
}

type Run =
  | { phase: "planning" | "executing"; jobId: string; started: number; plan?: string }
  | { phase: "plan"; plan: string }
  | { phase: "review"; plan: string; summary: string; before: string; after: string }
  | null;

const CLI_LABEL: Record<string, string> = { claude: "Claude Code", codex: "Codex CLI" };

export default function TaskPanel(props: {
  tasks: Task[];
  setTasks: (f: (t: Task[]) => Task[]) => void;
  rel: string;
  path: string;
  source: string;
  settings: AppSettings;
  articleRef: React.RefObject<HTMLElement | null>;
  focusId: string | null;
  onApplied: () => void;
  onError: (e: string) => void;
  options: Options;
  onBranched: (newPath: string, newRel: string, origRel: string) => void;
  onBusy?: (busy: boolean) => void;
}) {
  const options = props.options;
  const { tasks, setTasks, rel, path, source, settings } = props;
  const mine = useMemo(() => tasks.filter((t) => t.file === rel && t.scope !== "ask"), [tasks, rel]);
  const open = mine.filter((t) => t.status === "open");
  const done = mine.filter((t) => t.status !== "open").sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0));
  const [docNote, setDocNote] = useState("");
  const [web, setWeb] = useState(options.web_default);
  /** true면 원본을 그대로 두고 파생 문서(v2, v3…)로 만든다 */
  const [branch, setBranch] = useState(false);
  const [aiSaysLarge, setAiSaysLarge] = useState(false);
  const [run, setRun] = useState<Run>(null);
  const [note, setNote] = useState("");
  const [now, setNow] = useState(Date.now());
  const [showDone, setShowDone] = useState(false);
  const refs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const docRef = useRef<HTMLTextAreaElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  /** AI 작업을 시작할 때의 문서와 지시. 작업 중에 다른 문서로 옮겨 가도 이 문서에 반영한다. */
  const ctx = useRef<{ path: string; rel: string; source: string; ready: Task[] } | null>(null);
  const cli = settings.default_cli;
  const cliOn = settings.clis[cli]?.enabled;

  // 새로 단 코멘트의 입력 칸으로 바로 이동
  useEffect(() => {
    if (props.focusId) setTimeout(() => refs.current[props.focusId!]?.focus(), 30);
  }, [props.focusId]);

  // 문서 위에 코멘트 범위를 형광펜처럼 칠한다 (CSS Custom Highlight API).
  useEffect(() => {
    const H = (window as any).Highlight;
    const reg = (CSS as any).highlights;
    const article = props.articleRef.current;
    if (!H || !reg) return;
    if (!article) {
      reg.delete("mdv-comment");
      return;
    }
    const id = requestAnimationFrame(() => {
      const ranges = open.map((t) => locate(article, t)).filter(Boolean);
      reg.set("mdv-comment", new H(...ranges));
    });
    return () => cancelAnimationFrame(id);
  });

  useEffect(() => {
    if (!run || (run.phase !== "planning" && run.phase !== "executing")) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [run]);

  function update(id: string, patch: Partial<Task>) {
    setTasks((all) => all.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  }
  function remove(id: string) {
    setTasks((all) => all.filter((t) => t.id !== id));
  }
  function addDocTask() {
    if (!docNote.trim()) return;
    setTasks((all) => [...all, { id: newId(), file: rel, scope: "doc", text: docNote, status: "open", created: Date.now() }]);
    setDocNote("");
  }
  function scrollTo(t: Task) {
    const a = props.articleRef.current;
    const r = a && locate(a, t);
    if (!r) return;
    (r.startContainer.parentElement ?? a)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  const ready = open.filter((t) => t.text.trim());

  async function callAi(prompt: string, phase: "planning" | "executing", plan?: string): Promise<AiResult | null> {
    const jobId = newId();
    setRun({ phase, jobId, started: Date.now(), plan });
    try {
      const r = await invoke<AiResult>("run_ai", { jobId, ...aiArgs(settings, cli, "heavy"), prompt, web });
      if (r.cancelled) {
        setRun(plan ? { phase: "plan", plan } : null);
        return null;
      }
      if (!r.ok || !r.output.trim()) {
        props.onError(`${tr("task.err.run")} ${(r.log || r.output).slice(-600)}`);
        setRun(plan ? { phase: "plan", plan } : null);
        return null;
      }
      return r;
    } catch (e) {
      props.onError(String(e));
      setRun(plan ? { phase: "plan", plan } : null);
      return null;
    }
  }

  async function makePlan() {
    setBranch(false);
    setAiSaysLarge(false);
    ctx.current = { path, rel, source, ready };
    const c = ctx.current;
    if (!options.require_plan) {
      setNote("");
      return execute("(사용자가 계획 단계를 생략했다. 작업 지시대로 바로 고쳐라.)");
    }
    const r = await callAi(planPrompt(c.rel, c.source, c.ready, web, options.branch_threshold), "planning");
    if (r) {
      setNote("");
      const large = planScale(r.output) === "large";
      setAiSaysLarge(large);
      setBranch(options.branch_suggest && large);
      setRun({ phase: "plan", plan: r.output });
    }
  }

  async function execute(plan: string) {
    const c = ctx.current!;
    const source = c.source;
    const r = await callAi(executePrompt(c.rel, c.source, c.ready, plan, note, web), "executing", plan);
    if (!r) return;
    const parsed = parseExecuteOutput(r.output);
    if (!parsed) {
      props.onError(tr("task.err.noDoc"));
      setRun({ phase: "plan", plan });
      return;
    }
    const crlf = source.includes("\r\n");
    let after = parsed.doc.replace(/\r\n/g, "\n");
    if (/\n$/.test(source)) after += "\n";
    if (crlf) after = after.replace(/\n/g, "\r\n");
    setRun({ phase: "review", plan, summary: parsed.summary, before: source, after });
  }

  function cancel() {
    if (run && "jobId" in run) invoke("cancel_ai", { jobId: run.jobId });
  }

  async function apply(after: string) {
    const { path, rel, ready } = ctx.current!;
    const reason = tr("task.reasonAi") + " " + ready.map((t) => t.text.trim().replace(/\s+/g, " ").slice(0, 40)).join(" / ");
    try {
      const ids = new Set(ready.map((t) => t.id));
      if (branch) {
        // 원본은 그대로 두고, 같은 폴더에 "이름 vN.md"로 새 문서를 만든다.
        const dir = dirname(path);
        const { base, next, ext } = branchBase(basename(path));
        let n = next;
        let target = `${dir}\\${base} v${n}${ext}`;
        while (await invoke<boolean>("path_exists", { path: target })) target = `${dir}\\${base} v${++n}${ext}`;
        await invoke("write_with_version", {
          path: target,
          content: withDerivedFrom(after, stem(path)),
          reason: tr("task.reasonBranch") + " " + reason,
          keep: options.max_versions,
        });
        const newRel = (rel.includes("\\") ? rel.slice(0, rel.lastIndexOf("\\") + 1) : "") + basename(target);
        setTasks((all) =>
          all.map((t) => (ids.has(t.id) ? { ...t, status: "done", doneAt: Date.now(), text: t.text + `\n(→ ${tr("task.appliedTo", { name: basename(target) })})` } : t)),
        );
        setRun(null);
        props.onBranched(target, newRel, rel);
        return;
      }
      await invoke("write_with_version", { path, content: after, reason, keep: options.max_versions });
      setTasks((all) => all.map((t) => (ids.has(t.id) ? { ...t, status: "done", doneAt: Date.now() } : t)));
      setRun(null);
      props.onApplied();
    } catch (e) {
      props.onError(String(e));
    }
  }

  const busy = run && (run.phase === "planning" || run.phase === "executing");
  // 계획·실행 중이거나 결과 확인을 기다리는 동안은 "작업 중"으로 알린다.
  useEffect(() => {
    props.onBusy?.(!!run);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run]);

  return (
    <div className="tasks">
      <div className="task-hint">{tr("task.hint")}</div>

      {open.map((t) => (
        <div key={t.id} className={"task" + (props.focusId === t.id ? " focus" : "")}>
          {t.scope === "range" ? (
            <blockquote className="task-quote" onClick={() => scrollTo(t)} title={tr("task.showInDoc")}>
              {t.quote!.length > 120 ? t.quote!.slice(0, 120) + "…" : t.quote}
            </blockquote>
          ) : (
            <div className="task-scope">{tr("task.wholeDoc")}</div>
          )}
          <textarea
            ref={(el) => {
              refs.current[t.id] = el;
            }}
            rows={3}
            placeholder={tr("task.howPh")}
            value={t.text}
            disabled={!!busy}
            onChange={(e) => update(t.id, { text: e.target.value })}
          />
          <div className="task-actions">
            <MicButton target={() => refs.current[t.id]} kind="comment" disabled={!!busy} compact />
            <span style={{ flex: 1 }} />
            <button className="link" onClick={() => remove(t.id)} disabled={!!busy}>
              {tr("common.remove")}
            </button>
          </div>
        </div>
      ))}

      <div className="task doc-task">
        <div className="task-scope">{tr("task.wholeDocInstr")}</div>
        <textarea
          ref={docRef}
          rows={2}
          placeholder={tr("task.wholePh")}
          value={docNote}
          disabled={!!busy}
          onChange={(e) => setDocNote(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) addDocTask();
          }}
        />
        <div className="task-actions">
          <MicButton target={() => docRef.current} kind="instruction" disabled={!!busy} compact />
          <span style={{ flex: 1 }} />
          <button className="btn small" onClick={addDocTask} disabled={!docNote.trim() || !!busy}>
            {tr("common.add")}
          </button>
        </div>
      </div>

      <div className="run-box">
        <label className="check">
          <input type="checkbox" checked={web} onChange={(e) => setWeb(e.target.checked)} disabled={!!busy} />
          {tr("task.allowWeb")}
        </label>
        <div className="muted small">
          {CLI_LABEL[cli] ?? cli}
          {!cliOn && " " + tr("task.cliOff")}
        </div>
        {busy ? (
          <div className="running">
            <span className="spinner" />
            {ctx.current && ctx.current.path !== path ? `"${basename(ctx.current.path)}" ` : ""}
            {run!.phase === "planning" ? tr("task.planning") : tr("task.editing")} ·{" "}
            {tr("common.seconds", { s: Math.floor((now - (run as { started: number }).started) / 1000) })}
            <button className="btn small" onClick={cancel}>
              {tr("common.cancel")}
            </button>
          </div>
        ) : (
          <button className="btn primary wide" disabled={!ready.length || !cliOn} onClick={makePlan}>
            {tr("task.run")} {ready.length ? `(${ready.length})` : ""}
          </button>
        )}
        <div className="muted small">{options.require_plan ? tr("task.planNote") : tr("task.noPlanNote")}</div>
      </div>

      {done.length > 0 && (
        <div className="done-list">
          <button className="link" onClick={() => setShowDone((v) => !v)}>
            {showDone ? "▾" : "▸"} {tr("task.doneCount", { n: done.length })}
          </button>
          {showDone &&
            done.map((t) => (
              <div key={t.id} className="task done">
                {t.quote && <blockquote className="task-quote">{t.quote.slice(0, 80)}</blockquote>}
                <div className="small">{t.text}</div>
                <div className="task-actions">
                  <span className="muted small">{t.doneAt ? new Date(t.doneAt).toLocaleString() : ""}</span>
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

      {run?.phase === "plan" && (
        <div className="modal-back">
          <div className="modal wide">
            <div className="modal-head">
              <h2>{tr("task.planTitle")} · {basename(ctx.current?.path ?? path)}</h2>
              <button className="btn icon" onClick={() => setRun(null)} title={tr("common.close")}>
                ✕
              </button>
            </div>
            <p className="modal-desc">{tr("task.planDesc")}</p>
            <div className="plan doc">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{run.plan}</ReactMarkdown>
            </div>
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
            <BranchChoice
              branch={branch}
              setBranch={setBranch}
              file={basename(ctx.current?.path ?? path)}
              hint={aiSaysLarge ? tr("task.aiLarge") : null}
            />
            <div className="modal-foot">
              <label className="check">
                <input type="checkbox" checked={web} onChange={(e) => setWeb(e.target.checked)} />
                {tr("task.allowWeb")}
              </label>
              <span style={{ flex: 1 }} />
              <button className="btn" onClick={() => setRun(null)}>
                {tr("common.quit")}
              </button>
              <button className="btn" onClick={makePlan}>
                {tr("task.replan")}
              </button>
              <button className="btn primary" onClick={() => execute(run.plan)}>
                {tr("task.approve")}
              </button>
            </div>
          </div>
        </div>
      )}

      {run?.phase === "review" && (
        <div className="modal-back">
          <div className="modal wide">
            <div className="modal-head">
              <h2>{tr("task.diffTitle")} · {basename(ctx.current?.path ?? path)}</h2>
              <button className="btn icon" onClick={() => setRun(null)} title={tr("common.close")}>
                ✕
              </button>
            </div>
            {run.summary && (
              <div className="plan doc small-doc">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{run.summary}</ReactMarkdown>
              </div>
            )}
            <DiffView before={run.before} after={run.after} />
            {(() => {
              const parts = diffLines(run.before.replace(/\r\n/g, "\n"), run.after.replace(/\r\n/g, "\n"));
              const add = parts.filter((p) => p.added).reduce((n, p) => n + (p.count ?? 0), 0);
              const del = parts.filter((p) => p.removed).reduce((n, p) => n + (p.count ?? 0), 0);
              const ratio = changeRatio(run.before, add, del);
              const big = options.branch_suggest && ratio >= options.branch_threshold;
              return (
                <BranchChoice
                  branch={branch}
                  setBranch={setBranch}
                  file={basename(ctx.current?.path ?? path)}
                  hint={
                    big
                      ? tr("task.bigChange", { ratio, th: options.branch_threshold })
                      : aiSaysLarge
                        ? tr("task.aiLargePlan")
                        : null
                  }
                />
              );
            })()}
            <div className="modal-foot">
              <span className="muted small">
                {branch ? tr("task.branchNote") : tr("task.applyNote")}
              </span>
              <span style={{ flex: 1 }} />
              <button className="btn" onClick={() => setRun(null)}>
                {tr("task.discard")}
              </button>
              <button className="btn" onClick={() => setRun({ phase: "plan", plan: run.plan })}>
                {tr("task.backToPlan")}
              </button>
              <button className="btn primary" onClick={() => apply(run.after)}>
                {branch ? tr("task.saveBranch") : tr("common.applySave")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** 원본에 반영할지, 파생 문서로 만들지 고르는 칸 */
function BranchChoice(props: { branch: boolean; setBranch: (v: boolean) => void; file: string; hint: string | null }) {
  const { base, next, ext } = branchBase(props.file);
  return (
    <div className={"branch-choice" + (props.hint ? " suggest" : "")}>
      {props.hint && <div className="branch-hint">💡 {props.hint}</div>}
      <label className="check">
        <input type="radio" checked={!props.branch} onChange={() => props.setBranch(false)} />
        {tr("task.applyOrig")} <span className="muted small">{tr("task.applyOrigNote")}</span>
      </label>
      <label className="check">
        <input type="radio" checked={props.branch} onChange={() => props.setBranch(true)} />
        {tr("task.makeBranch")}{" "}
        <span className="muted small">{tr("task.makeBranchNote", { name: `${base} v${next}${ext}` })}</span>
      </label>
    </div>
  );
}

/** 줄 단위로 바뀐 부분을 보여 준다. 안 바뀐 긴 구간은 접는다. */
export function DiffView({ before, after }: { before: string; after: string }) {
  const parts = useMemo(() => diffLines(before.replace(/\r\n/g, "\n"), after.replace(/\r\n/g, "\n")), [before, after]);
  const added = parts.filter((p) => p.added).reduce((n, p) => n + (p.count ?? 0), 0);
  const removed = parts.filter((p) => p.removed).reduce((n, p) => n + (p.count ?? 0), 0);
  return (
    <div className="diff">
      <div className="diff-stat">
        <span className="plus">+{tr("diff.lines", { n: added })}</span> <span className="minus">−{tr("diff.lines", { n: removed })}</span>
        {added + removed === 0 && <span className="muted"> {tr("diff.none")}</span>}
      </div>
      <div className="diff-body">
        {parts.map((p, i) => {
          const lines = p.value.replace(/\n$/, "").split("\n");
          if (!p.added && !p.removed) {
            if (lines.length <= 6) return lines.map((l, j) => <div key={i + "-" + j} className="dl">{l || " "}</div>);
            return (
              <div key={i}>
                {lines.slice(0, 2).map((l, j) => (
                  <div key={j} className="dl">{l || " "}</div>
                ))}
                <div className="dl fold">… {tr("diff.unchanged", { n: lines.length - 4 })} …</div>
                {lines.slice(-2).map((l, j) => (
                  <div key={"e" + j} className="dl">{l || " "}</div>
                ))}
              </div>
            );
          }
          return lines.map((l, j) => (
            <div key={i + "-" + j} className={"dl " + (p.added ? "add" : "del")}>
              <span className="sign">{p.added ? "+" : "−"}</span>
              {l || " "}
            </div>
          ));
        })}
      </div>
    </div>
  );
}
