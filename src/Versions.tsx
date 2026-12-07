// 버전 기록: 이 문서가 바뀌기 전 내용들을 보고, 지금과 비교하고, 되돌린다.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { SpecialPre } from "./Blocks";
import { DiffView } from "./TaskPanel";
import { t, dateLocale } from "./i18n";

interface VersionInfo {
  id: string;
  created: number;
  reason: string;
}

export default function Versions(props: {
  path: string;
  current: string;
  onClose: () => void;
  onRestored: () => void;
  onError: (e: string) => void;
  keep?: number;
}) {
  const [list, setList] = useState<VersionInfo[] | null>(null);
  const [sel, setSel] = useState<VersionInfo | null>(null);
  const [content, setContent] = useState("");
  const [mode, setMode] = useState<"diff" | "view">("diff");

  useEffect(() => {
    invoke<VersionInfo[]>("list_versions", { path: props.path })
      .then((l) => {
        setList(l);
        if (l[0]) pick(l[0]);
      })
      .catch((e) => props.onError(String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.path]);

  async function pick(v: VersionInfo) {
    setSel(v);
    try {
      setContent(await invoke<string>("read_version", { path: props.path, id: v.id }));
    } catch (e) {
      props.onError(String(e));
    }
  }

  async function restore() {
    if (!sel) return;
    try {
      await invoke("write_with_version", {
        path: props.path,
        content,
        reason: t("ver.restoreReason", { date: new Date(sel.created).toLocaleString(dateLocale()) }),
        keep: props.keep,
      });
      props.onRestored();
    } catch (e) {
      props.onError(String(e));
    }
  }

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="modal wide versions">
        <div className="modal-head">
          <h2>{t("ver.title")}</h2>
          <button className="btn icon" onClick={props.onClose} title={t("common.close")}>
            ✕
          </button>
        </div>
        <p className="modal-desc">
          {t("ver.desc", { n: props.keep ?? 50 })}
        </p>
        {list && list.length === 0 && <div className="muted pad">{t("ver.none")}</div>}
        {list && list.length > 0 && (
          <div className="ver-wrap">
            <ul className="ver-list">
              {list.map((v, i) => (
                <li key={v.id}>
                  <button className={"ver-item" + (sel?.id === v.id ? " active" : "")} onClick={() => pick(v)}>
                    <div className="ver-date">
                      {new Date(v.created).toLocaleString(dateLocale())}
                      {i === 0 && <span className="chip">{t("ver.latest")}</span>}
                    </div>
                    <div className="ver-reason">{v.reason}</div>
                  </button>
                </li>
              ))}
            </ul>
            <div className="ver-main">
              <div className="ver-tools">
                <button className={"btn small" + (mode === "diff" ? " on" : "")} onClick={() => setMode("diff")}>
                  {t("ver.compare")}
                </button>
                <button className={"btn small" + (mode === "view" ? " on" : "")} onClick={() => setMode("view")}>
                  {t("ver.view")}
                </button>
                <span style={{ flex: 1 }} />
                <button className="btn small primary" onClick={restore} disabled={!sel}>
                  {t("ver.restore")}
                </button>
              </div>
              {mode === "diff" ? (
                <DiffView before={content} after={props.current} />
              ) : (
                <div className="doc ver-doc">
                  <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ pre: SpecialPre }}>{content.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n?/, "")}</ReactMarkdown>
                </div>
              )}
              {mode === "diff" && <div className="muted small">{t("ver.diffHelp")}</div>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
