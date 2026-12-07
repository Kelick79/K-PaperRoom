// MD 가 아닌 파일 보기(읽기 전용). 텍스트·코드·데이터는 글자 그대로(코드는 색 강조), PDF 는 WebView2 의 PDF 보기,
// Word(.docx)는 간단한 HTML 로 바꿔서 보여 준다. 코멘트·AI 수정·버전 기록은 MD 에만 있다.
// HTML 은 sandbox iframe 으로 그린다. 기본은 스크립트를 끄고(sandbox=""), 버튼을 누르면 그 파일만 스크립트를 켠다
// (allow-scripts 만, allow-same-origin 은 주지 않음 → 출처가 없는 페이지가 되어 앱 명령(IPC)과
//  다른 로컬 파일 읽기(asset 프로토콜은 앱 출처에만 CORS 허용)가 막힌다). 같은 폴더의 그림·CSS 는 그대로 보인다.
import { useEffect, useState } from "react";
import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import ReactMarkdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import DOMPurify from "dompurify";
import Icon from "./Icon";
import { t } from "./i18n";
import { basename } from "./lib/paths";
import { humanSize, kindOf, langOf } from "./lib/filetypes";

interface TextFile {
  text: string;
  truncated: boolean;
  size: number;
}

/** 이보다 크면 색 강조를 하지 않는다(느려서). */
const HIGHLIGHT_LIMIT = 300 * 1024;

type State =
  | { kind: "loading" }
  | { kind: "error"; msg: string }
  | { kind: "text"; text: string; lang: string; truncated: boolean; size: number }
  | { kind: "pdf"; src: string }
  | { kind: "html"; src: string }
  | { kind: "docx"; html: string };

/** 글 안의 가장 긴 ` 줄보다 긴 울타리로 감싸야 코드 블록이 중간에 끊기지 않는다. */
function fence(text: string, lang: string) {
  const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((m) => m.length));
  const f = "`".repeat(longest + 1);
  return `${f}${lang}\n${text}\n${f}`;
}

export default function FileView({ path, onError }: { path: string; onError: (e: string) => void }) {
  const [st, setSt] = useState<State>({ kind: "loading" });
  const kind = kindOf(path);
  /** HTML: 원문 보기 / 이 파일만 스크립트 켜기 (파일을 바꾸면 다시 꺼짐: key 로 새로 만들어짐) */
  const [source, setSource] = useState(false);
  const [scripts, setScripts] = useState(false);

  useEffect(() => {
    let alive = true;
    setSt({ kind: "loading" });
    (async () => {
      try {
        if (kind === "pdf") {
          setSt({ kind: "pdf", src: convertFileSrc(path) });
        } else if (kind === "html" && !source) {
          setSt({ kind: "html", src: convertFileSrc(path) });
        } else if (kind === "docx") {
          const buf = await invoke<ArrayBuffer>("read_binary", { path });
          const mammoth = await import("mammoth");
          const r = await mammoth.convertToHtml({ arrayBuffer: buf });
          if (alive) setSt({ kind: "docx", html: DOMPurify.sanitize(r.value) });
        } else {
          const f = await invoke<TextFile>("read_text_file", { path });
          let text = f.text;
          let lang = langOf(path);
          // JSON 은 한 줄로 몰려 있으면 보기 좋게 펼친다.
          if (lang === "json" && !f.truncated && /\.(json|ipynb)$/i.test(path)) {
            try {
              text = JSON.stringify(JSON.parse(text), null, 2);
            } catch {}
          }
          if (text.length > HIGHLIGHT_LIMIT) lang = "";
          if (alive) setSt({ kind: "text", text, lang, truncated: f.truncated, size: f.size });
        }
      } catch (e) {
        if (alive) setSt({ kind: "error", msg: t("view.err", { e: String(e) }) });
      }
    })();
    return () => {
      alive = false;
    };
  }, [path, kind, source]);

  const openExternal = () => invoke("open_external", { path }).catch((e) => onError(String(e)));

  return (
    <div className={"file-view" + (st.kind === "pdf" || st.kind === "html" ? " fill" : "")}>
      <div className="file-bar">
        <b>{basename(path)}</b>
        <span className="chip">{t("view.readOnly")}</span>
        <span style={{ flex: 1 }} />
        {kind === "html" && (
          <>
            {!source && (
              <button
                className={"btn small" + (scripts ? " on" : "")}
                onClick={() => setScripts((v) => !v)}
                title={scripts ? t("view.htmlScriptsOffTitle") : t("view.htmlScriptsOnTitle")}
              >
                {scripts ? t("view.htmlScriptsOff") : t("view.htmlScriptsOn")}
              </button>
            )}
            <button className="btn small" onClick={() => setSource((v) => !v)}>
              {source ? t("view.htmlRendered") : t("view.htmlSource")}
            </button>
          </>
        )}
        <button className="btn small" onClick={openExternal} title={t("view.openExternal")}>
          <Icon name="external" size={14} /> {t("view.openExternal")}
        </button>
      </div>
      {st.kind === "loading" && <div className="muted small">{t("view.loading")}</div>}
      {st.kind === "error" && <div className="error">{st.msg}</div>}
      {st.kind === "text" && (
        <>
          {st.truncated && <div className="muted small file-note">{t("view.truncated", { size: humanSize(2 * 1024 * 1024) })}</div>}
          {st.lang ? (
            <div className="doc file-code">
              <ReactMarkdown rehypePlugins={[[rehypeHighlight, { detect: false, ignoreMissing: true }]]}>{fence(st.text, st.lang)}</ReactMarkdown>
            </div>
          ) : (
            <pre className="file-plain">{st.text}</pre>
          )}
        </>
      )}
      {st.kind === "pdf" && <iframe className="pdf-frame" src={st.src} title={basename(path)} />}
      {st.kind === "html" && (
        <>
          {!scripts && <div className="muted small file-note">{t("view.htmlNote")}</div>}
          <iframe
            key={scripts ? "on" : "off"}
            className="pdf-frame html-frame"
            src={st.src}
            title={basename(path)}
            sandbox={scripts ? "allow-scripts" : ""}
            referrerPolicy="no-referrer"
          />
        </>
      )}
      {st.kind === "docx" && (
        <>
          <div className="muted small file-note">{t("view.docxNote")}</div>
          <article className="doc docx" dangerouslySetInnerHTML={{ __html: st.html }} />
        </>
      )}
    </div>
  );
}
