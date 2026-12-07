// 번역본 보기: 편집 화면처럼 좌우로 나눠 왼쪽에 원문, 오른쪽에 번역본을 보여 준다.
// - 번역은 구독 CLI(Claude·Codex)를 읽기 전용으로 불러서 한다. 문서 파일에는 쓰지 않는다.
// - 문단마다 원문 해시를 열쇠로 .paperroom/translations/<언어>/<문서>.json 에 모아 두고, 바뀐 문단만 다시 번역한다.
// - 긴 문서는 묶음으로 나눠 동시에 몇 개씩 번역하고, 끝난 묶음부터 바로 보인다. 첫 묶음은 작게 잘라 빨리 뜨게 한다.
// - 번역은 "번역용" 모델(기본 Claude haiku, Codex gpt-6-luna)을 쓴다. 설정 > AI 연결에서 바꾼다.
// - 번역 화면에서는 코멘트를 받지 않는다(번역 문장에 단 코멘트는 원문 위치와 어긋나서). 코멘트는 원문 보기에서.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import Icon from "./Icon";
import { t, LANGS, aiLang, getLang } from "./i18n";
import type { AppSettings } from "./Settings";
import { assemble, chunk, detectLang, parseTranslation, pool, splitBlocks, translatePrompt } from "./lib/translate";
import { aiArgs, modelFor } from "./lib/models";
import { newId } from "./lib/tasks";

interface AiResult {
  ok: boolean;
  output: string;
  log: string;
  seconds: number;
  cancelled: boolean;
  fallback_from?: string;
}

/** 실패 이유로 보여 줄 글: 답이 있으면 답, 없으면 오류 출력의 끝부분 */
function errText(r: AiResult): string {
  const text = (r.ok ? r.output : r.log || r.output).trim();
  return text.slice(-300);
}

/** 동시에 보낼 번역 묶음 수 */
const PARALLEL = 3;

export default function TranslateView(props: {
  path: string;
  title: string;
  /** frontmatter 를 뺀 원문 Markdown */
  body: string;
  settings: AppSettings;
  render: (md: string) => ReactNode;
  onClose: () => void;
  onError: (e: string) => void;
}) {
  const { path, body, settings } = props;
  const blocks = useMemo(() => splitBlocks(body), [body]);
  // 문서 언어(대강). 번역할 언어와 같으면 번역 대신 안내만 한다.
  const docLang = useMemo(() => detectLang(blocks), [blocks]);
  // 저장된 번역본이 있는 언어들. 처음엔 그중 하나를 바로 보여 주고, 없으면 언어를 고르고 "번역 시작"을 누르게 한다.
  const [saved, setSaved] = useState<Record<string, boolean> | null>(null);
  const [lang, setLang] = useState<string | null>(null);
  const [cache, setCache] = useState<Record<string, string> | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const jobs = useRef<Set<string>>(new Set());
  const gen = useRef(0);
  const [fellBack, setFellBack] = useState<string | null>(null);
  // 창이 좁으면 좌우 대신 원문/번역 탭으로 하나씩 보여 준다.
  const box = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  const [tab, setTab] = useState<"orig" | "tr">("tr");
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setNarrow(el.clientWidth < 760));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const cli = settings.default_cli;
  const langCode = lang ?? "";
  const langName = LANGS.find((l) => l.code === langCode)?.english ?? langCode;
  const same = !!docLang && docLang === lang;

  // 문서가 바뀌면 어느 언어 번역본이 저장돼 있는지 보고, 처음 보여 줄 언어를 고른다(번역은 시작하지 않는다).
  useEffect(() => {
    let alive = true;
    setSaved(null);
    (async () => {
      const found: Record<string, boolean> = {};
      for (const l of LANGS) {
        const m = await invoke<Record<string, string>>("load_translation", { path, lang: l.code }).catch(() => ({}));
        if (m && Object.keys(m).length) found[l.code] = true;
      }
      if (!alive) return;
      setSaved(found);
      const pref = [aiLang() ?? getLang(), getLang(), "en", ...LANGS.map((l) => l.code)].filter((l) => l !== docLang);
      setLang(pref.find((l) => found[l]) ?? pref[0] ?? "en");
    })();
    return () => {
      alive = false;
    };
  }, [path, docLang]);

  // 언어가 바뀌면 그 언어의 저장된 번역본만 읽는다.
  useEffect(() => {
    if (!lang) return;
    const my = ++gen.current;
    setCache(null);
    setProgress(null);
    setFellBack(null);
    invoke<Record<string, string>>("load_translation", { path, lang })
      .catch((e) => {
        props.onError(String(e));
        return {};
      })
      .then((c) => gen.current === my && setCache(c ?? {}));
    return () => {
      gen.current++;
      cancelAll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, lang]);

  function cancelAll() {
    for (const id of jobs.current) invoke("cancel_ai", { jobId: id }).catch(() => {});
    jobs.current.clear();
  }

  async function translateMissing(start: Record<string, string>, alive: () => boolean) {
    const seen = new Set<string>();
    const missing = blocks.filter((b) => b.key && !start[b.key] && !seen.has(b.key) && seen.add(b.key));
    if (!missing.length) return;
    const groups = chunk(missing, 4000, 1500);
    let c = { ...start };
    let done = 0;
    let failed = false;
    let cancelled = false;
    let saving = Promise.resolve();
    setFellBack(null);
    setProgress({ done: 0, total: groups.length });
    const args = aiArgs(settings, cli, "light");
    await pool(
      groups,
      PARALLEL,
      async (group) => {
        const id = newId();
        jobs.current.add(id);
        let r: AiResult;
        try {
          r = await invoke<AiResult>("run_ai", { jobId: id, ...args, prompt: translatePrompt(group, langName, props.title), web: false });
        } catch (e) {
          if (alive() && !failed) props.onError(String(e));
          failed = true;
          return;
        } finally {
          jobs.current.delete(id);
        }
        if (!alive() || r.cancelled) {
          cancelled = true;
          return;
        }
        if (r.fallback_from !== undefined) setFellBack(r.fallback_from);
        // 답에 번역이 들어 있으면 성공으로 본다(CLI가 경고를 내거나 끝 코드가 0이 아니어도).
        const got = parseTranslation(r.output, group);
        if (!Object.keys(got).length) {
          if (!failed) props.onError(t("tr.err") + " " + errText(r));
          failed = true;
          return;
        }
        c = { ...c, ...got };
        setCache(c);
        setProgress({ done: ++done, total: groups.length });
        // 지금 원문에 있는 문단만 남겨 저장한다(옛 문단 번역이 쌓이지 않게). 저장은 차례로.
        const keep: Record<string, string> = {};
        for (const b of blocks) if (b.key && c[b.key]) keep[b.key] = c[b.key];
        saving = saving.then(() => invoke("save_translation", { path, lang: langCode, map: keep }).then(() => {}, (e) => props.onError(String(e))));
      },
      () => failed || cancelled || !alive(),
    );
    await saving;
    if (failed) cancelAll();
    if (alive()) setProgress(null);
  }

  function stop() {
    cancelAll();
    setProgress(null);
  }

  /** 번역 시작(또는 이어서): 없는 문단만 번역한다. 언어·문서가 바뀌면 그 회차는 멈춘다. */
  async function start(from: Record<string, string>) {
    const my = gen.current;
    setSaved((v) => ({ ...v, [langCode]: true }));
    await translateMissing(from, () => gen.current === my);
  }

  async function retranslate() {
    stop();
    await invoke("save_translation", { path, lang: langCode, map: {} }).catch(() => {});
    setCache({});
    await start({});
  }

  const translated = useMemo(() => (cache ? assemble(blocks, cache) : ""), [blocks, cache]);
  const todo = blocks.filter((b) => b.key).length;
  const doneCount = cache ? blocks.filter((b) => b.key && cache[b.key]).length : 0;

  // 좌우 스크롤 맞추기(같은 비율)
  const left = useRef<HTMLDivElement>(null);
  const right = useRef<HTMLDivElement>(null);
  const syncing = useRef<HTMLDivElement | null>(null);
  const onScroll = (from: HTMLDivElement | null, to: HTMLDivElement | null) => {
    if (!from || !to) return;
    if (syncing.current && syncing.current !== from) return;
    syncing.current = from;
    const max = from.scrollHeight - from.clientHeight;
    to.scrollTop = max > 0 ? (from.scrollTop / max) * (to.scrollHeight - to.clientHeight) : 0;
    requestAnimationFrame(() => (syncing.current = null));
  };

  return (
    <div className="editor translate" ref={box}>
      <div className="editor-bar">
        <b>{t("tr.title")}</b>
        <label className="small muted">
          {t("tr.lang")}{" "}
          <select value={langCode} onChange={(e) => setLang(e.target.value)} disabled={!!progress || !lang}>
            {LANGS.map((l) => (
              <option key={l.code} value={l.code}>
                {l.native}
                {saved?.[l.code] ? ` · ${t("tr.savedMark")}` : ""}
                {docLang === l.code ? ` · ${t("tr.docLangMark")}` : ""}
              </option>
            ))}
          </select>
        </label>
        {progress ? (
          <span className="small muted running">
            <span className="spinner" /> {t("tr.progress", { done: progress.done, total: progress.total })}
            <button className="btn small" onClick={stop}>
              {t("tr.stop")}
            </button>
          </span>
        ) : (
          cache && doneCount > 0 && (
            <span className="small muted">
              {doneCount < todo ? t("tr.partial", { done: doneCount, total: todo }) : t("tr.cached")}
            </span>
          )
        )}
        {narrow && (
          <span className="tr-tabs">
            <button className={tab === "orig" ? "on" : ""} onClick={() => setTab("orig")}>
              {t("tr.original")}
            </button>
            <button className={tab === "tr" ? "on" : ""} onClick={() => setTab("tr")}>
              {t("tr.translated")}
            </button>
          </span>
        )}
        <span style={{ flex: 1 }} />
        <span className="small muted" title={t("tr.modelTitle")}>
          {t("tr.model", { m: modelFor(settings, cli, "light") || t("model.cliDefault") })}
        </span>
        {fellBack !== null && (
          <span className="small warn-text" title={t("tr.fellBackTitle")}>
            {t("tr.fellBack", { m: fellBack || "—" })}
          </span>
        )}
        <span className="small muted">{t("tr.noComment")}</span>
        {!progress && cache && doneCount > 0 && doneCount < todo && (
          <button className="btn small" onClick={() => start(cache)}>
            {t("tr.resume")}
          </button>
        )}
        {!progress && cache && doneCount > 0 && (
          <button className="btn small" onClick={retranslate} title={t("tr.redoTitle")}>
            <Icon name="refresh" size={14} /> {t("tr.redo")}
          </button>
        )}
        <button className="btn small" onClick={props.onClose}>
          {t("common.close")}
        </button>
      </div>
      <div className={"editor-body split" + (narrow ? " narrow" : "")}>
        {(!narrow || tab === "orig") && (
          <div className="tr-pane" ref={left} onScroll={() => onScroll(left.current, right.current)}>
            <div className="tr-head muted small">{t("tr.original")}</div>
            <article className="doc">{props.render(body)}</article>
          </div>
        )}
        {(!narrow || tab === "tr") && (
          <div className="tr-pane" ref={right} onScroll={() => onScroll(right.current, left.current)}>
            <div className="tr-head muted small">{LANGS.find((l) => l.code === langCode)?.native ?? langCode}</div>
            {cache === null ? (
              <p className="muted">{t("tr.loading")}</p>
            ) : doneCount === 0 && !progress ? (
              <div className="tr-start">
                {same && <p className="tr-same">{t("tr.sameLang", { lang: LANGS.find((l) => l.code === langCode)?.native ?? langCode })}</p>}
                <p className="muted">{t("tr.startDesc")}</p>
                <div className="tr-start-row">
                  <select value={langCode} onChange={(e) => setLang(e.target.value)}>
                    {LANGS.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.native}
                        {saved?.[l.code] ? ` · ${t("tr.savedMark")}` : ""}
                        {docLang === l.code ? ` · ${t("tr.docLangMark")}` : ""}
                      </option>
                    ))}
                  </select>
                  <button className="btn primary" disabled={same || todo === 0} onClick={() => start(cache)}>
                    <Icon name="globe" size={14} /> {t("tr.start")}
                  </button>
                </div>
                <p className="muted small">{t("tr.model", { m: modelFor(settings, cli, "light") || t("model.cliDefault") })}</p>
              </div>
            ) : (
              <article className="doc">{props.render(translated)}</article>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
