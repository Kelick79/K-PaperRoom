// 태그·링크 제안 창: AI가 폴더 태그 사전과 문서 목록을 보고 제안 → 사람이 골라서 반영.
import { aiArgs } from "./lib/models";
import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { newId } from "./lib/tasks";
import { applySuggestion, parseSuggestion, suggestPrompt, type Suggestion } from "./lib/tagging";
import { basename, relativeTo, stem } from "./lib/paths";
import { DiffView } from "./TaskPanel";
import type { DocNode } from "./Graph";
import type { AppSettings } from "./Settings";
import type { Options } from "./lib/options";
import { t as tr } from "./i18n";

interface AiResult {
  ok: boolean;
  output: string;
  log: string;
  seconds: number;
  cancelled: boolean;
}

function fmTags(src: string): string[] {
  const fm = src.match(/^﻿?---\r?\n([\s\S]*?)\r?\n---/);
  if (!fm) return [];
  const inline = fm[1].match(/^tags?:\s*\[(.*)\]\s*$/m);
  if (inline) return inline[1].split(",").map((s) => s.trim().replace(/^["'#]+|["']+$/g, "")).filter(Boolean);
  const block = fm[1].match(/^tags?:\s*\n((?:\s*-\s.*\n?)+)/m);
  if (block) return block[1].split("\n").map((l) => l.replace(/^\s*-\s*/, "").trim().replace(/^["'#]+|["']+$/g, "")).filter(Boolean);
  const single = fm[1].match(/^tags?:\s*(\S.*)$/m);
  return single ? [single[1].trim()] : [];
}

export default function TagSuggest(props: {
  root: string;
  path: string;
  source: string;
  settings: AppSettings;
  options: Options;
  onClose: () => void;
  onApplied: () => void;
  onError: (e: string) => void;
}) {
  const { root, path, source, settings, options } = props;
  const rel = relativeTo(root, path);
  const folderKey = rel.includes("\\") ? rel.split("\\")[0] : "";
  const current = useMemo(() => fmTags(source), [source]);
  const [docs, setDocs] = useState<DocNode[] | null>(null);
  const [dict, setDict] = useState<Record<string, string[]>>({});
  const [job, setJob] = useState<{ id: string; started: number } | null>(null);
  const [now, setNow] = useState(Date.now());
  const [sug, setSug] = useState<Suggestion | null>(null);
  const [tagOn, setTagOn] = useState<Record<string, boolean>>({});
  const [linkOn, setLinkOn] = useState<Record<string, boolean>>({});
  const [showDiff, setShowDiff] = useState(false);
  const cli = settings.default_cli;

  useEffect(() => {
    Promise.all([invoke<DocNode[]>("scan_docs"), invoke<Record<string, string[]>>("load_tag_dict")])
      .then(([d, t]) => {
        setDocs(d);
        setDict(t ?? {});
      })
      .catch((e) => props.onError(String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!job) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [job]);

  /** 이 폴더의 태그 사전 = 저장된 사전 + 같은 폴더 문서들이 이미 쓰는 태그 */
  const folderTags = useMemo(() => {
    const s = new Set<string>(dict[folderKey] ?? []);
    for (const d of docs ?? []) if ((d.rel.includes("\\") ? d.rel.split("\\")[0] : "") === folderKey) d.tags.forEach((t) => s.add(t));
    return [...s].sort();
  }, [dict, docs, folderKey]);

  const candidates = useMemo(() => {
    const list = (docs ?? []).filter((d) => d.path.toLowerCase() !== path.toLowerCase() && basename(d.rel) !== "_index.md");
    const same = list.filter((d) => d.rel.startsWith(folderKey));
    const other = list.filter((d) => !d.rel.startsWith(folderKey));
    return [...same, ...other].slice(0, 250).map((d) => ({ name: stem(d.rel), title: d.title }));
  }, [docs, path, folderKey]);
  const candidateSet = useMemo(() => new Set(candidates.map((c) => c.name.toLowerCase())), [candidates]);

  async function run() {
    const id = newId();
    setJob({ id, started: Date.now() });
    setSug(null);
    try {
      const prompt = suggestPrompt(rel, source, folderTags, current, candidates, options.tag_allow_new);
      const r = await invoke<AiResult>("run_ai", { jobId: id, ...aiArgs(settings, cli, "light"), prompt, web: false });
      if (r.cancelled) return;
      const s = r.ok ? parseSuggestion(r.output) : null;
      if (!s) {
        props.onError(tr("tag.err.parse") + " " + (r.log || r.output).slice(-300));
        return;
      }
      // 후보에 없는 링크와, 이미 본문에 있는 링크는 뺀다.
      const already = new Set([...source.matchAll(/\[\[([^\]|#]+)/g)].map((m) => m[1].trim().toLowerCase()));
      s.links = s.links.filter((l) => candidateSet.has(l.target.toLowerCase()) && !already.has(l.target.toLowerCase()));
      if (!options.tag_allow_new) s.newTags = [];
      const t: Record<string, boolean> = {};
      for (const x of current) t[x] = s.tags.includes(x) || s.newTags.includes(x);
      for (const x of [...s.tags, ...s.newTags]) t[x] = true;
      setTagOn(t);
      setLinkOn(Object.fromEntries(s.links.map((l) => [l.target, true])));
      setSug(s);
    } catch (e) {
      props.onError(String(e));
    } finally {
      setJob(null);
    }
  }

  useEffect(() => {
    if (docs) run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docs]);

  const chosenTags = Object.keys(tagOn).filter((t) => tagOn[t]);
  const chosenLinks = (sug?.links ?? []).filter((l) => linkOn[l.target]);
  const after = useMemo(() => applySuggestion(source, chosenTags, chosenLinks), [source, chosenTags.join("|"), chosenLinks.map((l) => l.target).join("|")]);

  async function apply() {
    try {
      await invoke("write_with_version", {
        path,
        content: after,
        reason: tr("tag.reason", { tags: chosenTags.join(", ") }) + (chosenLinks.length ? " / " + tr("graph.degree", { n: chosenLinks.length }) : ""),
        keep: options.max_versions,
      });
      const newOnes = chosenTags.filter((t) => !folderTags.includes(t));
      if (newOnes.length) {
        const next = { ...dict, [folderKey]: [...new Set([...(dict[folderKey] ?? []), ...newOnes])].sort() };
        await invoke("save_tag_dict", { dict: next });
      }
      props.onApplied();
    } catch (e) {
      props.onError(String(e));
    }
  }

  const isNew = (t: string) => !folderTags.includes(t);

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && !job && props.onClose()}>
      <div className="modal wide">
        <div className="modal-head">
          <h2>🏷 {tr("tag.title")}</h2>
          <button className="btn icon" onClick={props.onClose} disabled={!!job} title={tr("common.close")}>
            ✕
          </button>
        </div>
        <p className="modal-desc">
          {tr("tag.desc", { folder: folderKey || basename(root), tags: folderTags.length, docs: candidates.length })}
        </p>
        {(job || !docs) && (
          <div className="running big-run">
            <span className="spinner" />
            {docs ? tr("tag.running") : tr("tag.readingDocs")}
            {job && ` · ${tr("common.seconds", { s: Math.floor((now - job.started) / 1000) })}`}
            {job && (
              <button className="btn small" onClick={() => invoke("cancel_ai", { jobId: job.id })}>
                {tr("common.cancel")}
              </button>
            )}
          </div>
        )}
        {sug && !job && (
          <>
            <div className="task-scope">{tr("app.tags")}</div>
            <div className="chips-pick">
              {Object.keys(tagOn).map((t) => (
                <label key={t} className={"pick" + (tagOn[t] ? " on" : "")}>
                  <input type="checkbox" checked={tagOn[t]} onChange={(e) => setTagOn({ ...tagOn, [t]: e.target.checked })} />#{t}
                  {isNew(t) && <span className="soon">{tr("tag.new")}</span>}
                  {current.includes(t) && !sug.tags.includes(t) && !sug.newTags.includes(t) && <span className="soon">{tr("tag.removeSuggested")}</span>}
                </label>
              ))}
            </div>
            <div className="task-scope" style={{ marginTop: 14 }}>
              {tr("tag.links")} <span className="muted">{tr("tag.linksNote")}</span>
            </div>
            {sug.links.length === 0 && <div className="muted small">{tr("tag.noLinks")}</div>}
            {sug.links.map((l) => (
              <label key={l.target} className="check link-pick">
                <input type="checkbox" checked={!!linkOn[l.target]} onChange={(e) => setLinkOn({ ...linkOn, [l.target]: e.target.checked })} />
                <b>[[{l.target}]]</b> <span className="muted small">{l.reason}</span>
              </label>
            ))}
            <button className="link" style={{ marginTop: 10 }} onClick={() => setShowDiff((v) => !v)}>
              {showDiff ? "▾" : "▸"} {tr("common.showChanges")}
            </button>
            {showDiff && <DiffView before={source} after={after} />}
            <div className="modal-foot">
              <button className="btn" onClick={run}>
                {tr("tag.again")}
              </button>
              <span style={{ flex: 1 }} />
              <button className="btn" onClick={props.onClose}>
                {tr("common.quit")}
              </button>
              <button className="btn primary" onClick={apply} disabled={after === source}>
                {tr("common.applySave")}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
