// 직접 편집: 왼쪽은 MD 원문, 오른쪽은 미리보기. 저장하면 이전 내용은 버전 기록에 남는다.
// 그림 붙여넣기(→ 문서 옆 assets 폴더), 차트·다이어그램 넣기, Codex로 그림 만들기를 지원한다.
import { useEffect, useRef, useState } from "react";
import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { SpecialPre } from "./Blocks";
import { convertWikilinks, splitFrontmatter } from "./lib/markdown";
import { dirname, resolveRelative } from "./lib/paths";
import { newId } from "./lib/tasks";
import type { AppSettings } from "./Settings";
import { MicButton } from "./Voice";
import Icon from "./Icon";
import { t } from "./i18n";

const chartTemplate = () =>
  "```chart\n" +
  JSON.stringify({ type: "bar", title: t("tpl.chartTitle"), labels: t("tpl.chartLabels").split(","), series: [{ name: t("block.value"), data: [12, 19, 7] }] }, null, 2) +
  "\n```\n";
const mermaidTemplate = () =>
  `\`\`\`mermaid\nflowchart LR\n  A[${t("tpl.start")}] --> B{${t("tpl.condition")}}\n  B -- ${t("tpl.yes")} --> C[${t("tpl.process")}]\n  B -- ${t("tpl.no")} --> D[${t("tpl.end")}]\n\`\`\`\n`;

export default function Editor(props: {
  source: string;
  fileName: string;
  docPath: string;
  settings: AppSettings;
  onSave: (text: string) => Promise<void>;
  onCancel: () => void;
  onSaveAndAi: (text: string) => Promise<void>;
  onDirty: (dirty: boolean) => void;
  onError: (e: string) => void;
}) {
  const [text, setText] = useState(props.source);
  const [preview, setPreview] = useState(true);
  const [saving, setSaving] = useState(false);
  const [imgPrompt, setImgPrompt] = useState<string | null>(null);
  const [imgJob, setImgJob] = useState<{ id: string; started: number } | null>(null);
  const [now, setNow] = useState(Date.now());
  const ref = useRef<HTMLTextAreaElement>(null);
  const dirty = text !== props.source;
  const codexOn = !!props.settings.clis.codex?.enabled;

  useEffect(() => {
    props.onDirty(dirty);
  }, [dirty]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    ref.current?.focus();
  }, []);
  useEffect(() => {
    if (!imgJob) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [imgJob]);

  async function save(and?: "ai") {
    setSaving(true);
    try {
      if (and === "ai") await props.onSaveAndAi(text);
      else await props.onSave(text);
    } finally {
      setSaving(false);
    }
  }

  /** 커서 자리에 글을 넣는다. */
  function insert(snippet: string) {
    const el = ref.current;
    const s = el?.selectionStart ?? text.length;
    const e = el?.selectionEnd ?? text.length;
    const before = text.slice(0, s);
    const pre = before && !before.endsWith("\n") ? "\n" : "";
    const next = before + pre + snippet + text.slice(e);
    setText(next);
    requestAnimationFrame(() => {
      el?.focus();
      const pos = s + pre.length + snippet.length;
      el?.setSelectionRange(pos, pos);
    });
  }

  function onKey(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      if (dirty) save();
    }
    if (e.key === "Tab") {
      e.preventDefault();
      const el = e.currentTarget;
      const s = el.selectionStart, en = el.selectionEnd;
      setText(text.slice(0, s) + "  " + text.slice(en));
      requestAnimationFrame(() => el.setSelectionRange(s + 2, s + 2));
    }
  }

  /** 그림을 붙여넣으면 문서 옆 assets 폴더에 저장하고 링크를 넣는다. */
  async function onPaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const item = [...e.clipboardData.items].find((i) => i.type.startsWith("image/"));
    if (!item) return;
    e.preventDefault();
    const file = item.getAsFile();
    if (!file) return;
    const ext = (file.type.split("/")[1] || "png").replace("jpeg", "jpg").replace("svg+xml", "svg");
    const b64 = await new Promise<string>((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result).split(",")[1] ?? "");
      r.onerror = () => rej(r.error);
      r.readAsDataURL(file);
    });
    try {
      const link = await invoke<string>("save_asset", { docPath: props.docPath, ext, dataBase64: b64 });
      insert(`![${t("editor.pastedImage")}](${link})\n`);
    } catch (err) {
      props.onError(String(err));
    }
  }

  async function makeImage() {
    if (!imgPrompt?.trim()) return;
    const id = newId();
    setImgJob({ id, started: Date.now() });
    try {
      const link = await invoke<string>("generate_image", {
        jobId: id,
        cliPath: props.settings.clis.codex?.path ?? "",
        prompt: imgPrompt,
        docPath: props.docPath,
      });
      insert(`![${imgPrompt.trim().replace(/[\[\]\n]/g, " ").slice(0, 60)}](${link})\n`);
      setImgPrompt(null);
    } catch (err) {
      props.onError(String(err));
    } finally {
      setImgJob(null);
    }
  }

  const body = convertWikilinks(splitFrontmatter(text).body);
  const imgSrc = (src?: string) =>
    !src || /^(https?:|data:)/i.test(src) ? src : convertFileSrc(resolveRelative(dirname(props.docPath), decodeURIComponent(src)));

  return (
    <div className="editor">
      <div className="editor-bar">
        <b className="ed-title"><Icon name="edit" /> {props.fileName}</b>
        <span className="muted small">{dirty ? t("editor.dirty") : t("editor.clean")} · {t("editor.hint")}</span>
        <span style={{ flex: 1 }} />
        <label className="check small">
          <input type="checkbox" checked={preview} onChange={(e) => setPreview(e.target.checked)} />
          {t("editor.preview")}
        </label>
        <button className="btn small" onClick={props.onCancel} disabled={saving}>
          {dirty ? t("editor.closeNoSave") : t("common.close")}
        </button>
        <button className="btn small" onClick={() => save("ai")} disabled={saving} title={t("editor.saveAiTitle")}>
          {t("editor.saveAi")}
        </button>
        <button className="btn small primary" onClick={() => save()} disabled={!dirty || saving}>
          {t("common.save")}
        </button>
      </div>
      <div className="editor-tools">
        <MicButton target={() => ref.current} kind="doc" />
        <button className="btn small" onClick={() => insert(chartTemplate())} title={t("editor.chartTitle")}>
          <Icon name="chart" size={14} /> {t("block.chart")}
        </button>
        <button className="btn small" onClick={() => insert(mermaidTemplate())} title={t("editor.diagramTitle")}>
          <Icon name="diagram" size={14} /> {t("editor.diagram")}
        </button>
        <button className="btn small" onClick={() => insert(`| ${t("tpl.item")} | ${t("tpl.content")} |\n|---|---|\n|  |  |\n`)} title={t("editor.tableTitle")}>
          <Icon name="table" size={14} /> {t("editor.table")}
        </button>
        <button
          className="btn small"
          onClick={() => setImgPrompt(imgPrompt === null ? "" : null)}
          disabled={!codexOn || !!imgJob}
          title={codexOn ? t("editor.imageTitle") : t("editor.imageNeedsCodex")}
        >
          <Icon name="image" size={14} /> {t("editor.image")}
        </button>
        {imgPrompt !== null && !imgJob && (
          <span className="img-prompt">
            <input
              className="search"
              autoFocus
              value={imgPrompt}
              onChange={(e) => setImgPrompt(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && makeImage()}
              placeholder={t("editor.imagePlaceholder")}
            />
            <button className="btn small primary" onClick={makeImage} disabled={!imgPrompt.trim()}>
              {t("common.create")}
            </button>
          </span>
        )}
        {imgJob && (
          <span className="running small">
            <span className="spinner" /> {t("editor.imageMaking", { s: Math.floor((now - imgJob.started) / 1000) })}
            <button className="btn small" onClick={() => invoke("cancel_ai", { jobId: imgJob.id })}>
              {t("common.cancel")}
            </button>
          </span>
        )}
      </div>
      <div className={"editor-body" + (preview ? " split" : "")}>
        <textarea
          ref={ref}
          className="editor-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          onPaste={onPaste}
          spellCheck={false}
        />
        {preview && (
          <div className="editor-preview doc">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                pre: SpecialPre,
                img: ({ src, alt, node: _n, ...rest }) => <img {...rest} alt={alt} src={imgSrc(typeof src === "string" ? src : undefined)} />,
              }}
            >
              {body}
            </ReactMarkdown>
          </div>
        )}
      </div>
    </div>
  );
}
