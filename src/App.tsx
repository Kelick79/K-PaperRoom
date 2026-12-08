import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke, convertFileSrc, Channel } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import rehypeSlug from "rehype-slug";
import GithubSlugger from "github-slugger";
import "highlight.js/styles/github.css";
import "./App.css";
import { convertWikilinks, splitFrontmatter, WIKI_PREFIX } from "./lib/markdown";
import { basename, dirname, isExternal, relativeTo, resolveRelative, stem } from "./lib/paths";
import Settings, { type AppSettings } from "./Settings";
import TaskPanel from "./TaskPanel";
import Versions from "./Versions";
import Research from "./Research";
import Graph from "./Graph";
import TagSuggest from "./TagSuggest";
import Editor from "./Editor";
import NewNote from "./NewNote";
import { SpecialPre } from "./Blocks";
import { VoiceProvider } from "./Voice";
import Icon from "./Icon";
import FileView from "./FileView";
import FolderMap from "./FolderMap";
import FolderSummary from "./FolderSummary";
import TranslateView from "./TranslateView";
import CliInstall from "./CliInstall";
import type { CliStatus } from "./lib/cliInstall";
import RecentMenu, { RecentList, type Recent } from "./RecentFolders";
import { applyTreeMsg, fillPending, filterTree, findDir, flatten, humanCount, isInside, metricOf, sumOf, type Metric, type TreeMsg, type TreeNode } from "./lib/tree";
import { humanSize } from "./lib/filetypes";
import { isMd, kindOf } from "./lib/filetypes";
import { captureSelection, newId, type Task } from "./lib/tasks";
import { opts } from "./lib/options";
import { t, useLang, setLang, setOsLocale, resolveLang, setAiLangSetting } from "./i18n";

const LAST_FOLDER_KEY = "paperroom.lastFolder";
/** 폴더를 다시 읽기 시작해서 앞서 읽던 것이 멈췄다는 표시(오류로 보이지 않는다) */
const SUPERSEDED = "tree-scan-superseded";

/** 한 폴더에서 처음 보여 줄 최대 줄 수. 넘으면 "더 보기". */
const TREE_PAGE = 300;
const FILE_ICON = { md: "file-md", pdf: "file-pdf", docx: "file-word", html: "file-code", text: "file-text", data: "file-data", code: "file-code" } as const;

function TreeView(props: {
  nodes: TreeNode[];
  current: string | null;
  expanded: Set<string>;
  forceOpen: boolean;
  onToggle: (p: string) => void;
  onOpen: (p: string) => void;
  onAsk: (p: string, isDir: boolean) => void;
  asks: Set<string>;
  /** 폴더 규모 표시(null이면 숨김)와 같은 부모 안 합계 */
  metric: Metric | null;
  parentTotal: number;
  flash: string | null;
  onScope: (p: string) => void;
  /** 폴더를 누르면 오른쪽에 그 폴더 요약 */
  onDir: (p: string) => void;
  depth?: number;
}) {
  const depth = props.depth ?? 0;
  const [limit, setLimit] = useState(TREE_PAGE);
  const shown = props.nodes.length > limit ? props.nodes.slice(0, limit) : props.nodes;
  return (
    <ul className="tree">
      {shown.map((n) => {
        const isOpen = props.forceOpen || props.expanded.has(n.path);
        const kind = n.is_dir ? null : kindOf(n.name);
        const m = n.is_dir && props.metric ? props.metric : null;
        const v = m ? metricOf(n, m) : 0;
        const share = m && props.parentTotal > 0 ? v / props.parentTotal : 0;
        return (
          <li key={n.path}>
            <div className="tree-row" data-path={n.path}>
              <button
                className={"tree-item" + (n.is_dir ? " dir" : " ft-" + kind) + (props.current === n.path ? " active" : "") + (props.flash === n.path ? " flash" : "")}
                style={{ paddingLeft: 6 + depth * 14 }}
                onClick={() => {
                  if (!n.is_dir) return props.onOpen(n.path);
                  props.onToggle(n.path);
                  props.onDir(n.path);
                }}
                title={n.name}
              >
                <span className="tree-caret">{n.is_dir ? (isOpen ? "▾" : "▸") : ""}</span>
                <Icon name={n.is_dir ? (isOpen ? "folder-open" : "folder") : FILE_ICON[kind!]} size={15} className="tree-ficon" />
                <span className={"tree-label" + (n.name === "_index.md" ? " index-label" : "") + (n.pending ? " pending" : "")}>
                  {n.is_dir ? n.name : n.name === "_index.md" ? t("tree.index") : kind === "md" ? stem(n.name) : n.name}
                </span>
                {n.pending && props.metric && <span className="tree-count tree-counting" title={t("tree.counting")}>…</span>}
                {m && v > 0 && (
                  <span
                    className={"tree-count" + ((n.recent ?? 0) > 0 ? " hot" : "")}
                    title={t("map.tip", { md: n.md ?? 0, files: n.files ?? 0, size: humanSize(n.size ?? 0), recent: n.recent ?? 0 })}
                  >
                    {m === "size" ? humanSize(v) : humanCount(v)}
                  </span>
                )}
              </button>
              {m && share > 0 && <span className="tree-share" style={{ left: 26 + depth * 14, width: `calc((100% - ${32 + depth * 14}px) * ${share.toFixed(3)})` }} />}
              {n.is_dir && (
                <button className="tree-scope" title={t("tree.scope")} onClick={() => props.onScope(n.path)}>
                  <Icon name="focus" size={13} />
                </button>
              )}
              {(n.is_dir || kind === "md") && (
                <button
                  className={"tree-ask" + (props.asks.has(n.path) ? " has" : "")}
                  title={n.is_dir ? t("tree.askFolder") : t("tree.askDoc")}
                  onClick={() => props.onAsk(n.path, n.is_dir)}
                >
                  <Icon name="bulb" size={14} />
                </button>
              )}
            </div>
            {n.is_dir && isOpen && <TreeView {...props} nodes={n.children} depth={depth + 1} parentTotal={v} />}
          </li>
        );
      })}
      {props.nodes.length > limit && (
        <li>
          <button className="tree-item tree-more" style={{ paddingLeft: 26 + depth * 14 }} onClick={() => setLimit((l) => l + TREE_PAGE * 3)}>
            {t("tree.more", { n: props.nodes.length - limit })}
          </button>
        </li>
      )}
    </ul>
  );
}

function FrontmatterCard({ data, raw }: { data: Record<string, unknown> | null; raw: string }) {
  if (!data) return <pre className="fm-raw">{raw}</pre>;
  return (
    <table className="fm-table">
      <tbody>
        {Object.entries(data).map(([k, v]) => (
          <tr key={k}>
            <th>{k}</th>
            <td>
              {Array.isArray(v) ? (
                v.map((x, i) => (
                  <span className="chip" key={i}>
                    {String(x)}
                  </span>
                ))
              ) : typeof v === "object" && v !== null ? (
                <code>{JSON.stringify(v)}</code>
              ) : (
                String(v)
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function App() {
  const [root, setRoot] = useState<string | null>(null);
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [treeLoading, setTreeLoading] = useState(false);
  /** 켜질 때 무엇을 열지 정하는 동안은 "폴더 열기" 빈 화면을 보이지 않는다. */
  const [booting, setBooting] = useState(true);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState("");
  const [current, setCurrent] = useState<string | null>(null);
  const [source, setSource] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [showFm, setShowFm] = useState(false);
  const [history, setHistory] = useState<{ list: string[]; idx: number }>({ list: [], idx: -1 });
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  // 화면 언어: 설정(ui_lang)이 "system"이면 Windows 언어를 따르고, 지원하지 않는 언어면 영어.
  useLang();
  useEffect(() => {
    Promise.all([invoke<string | null>("os_locale").catch(() => null), invoke<AppSettings>("load_settings")])
      .then(([loc, s]) => {
        setOsLocale(loc);
        setLang(resolveLang(s.ui_lang as string | undefined));
        setSettings(s);
      })
      .catch((e) => setError(String(e)));
  }, []);
  const uiLang = settings?.ui_lang as string | undefined;
  useEffect(() => {
    if (settings) setLang(resolveLang(uiLang));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uiLang]);

  // AI CLI 설치 안내: 처음 켰을 때 둘 다 없으면 한 번, AI 기능에서 못 찾으면 그때마다.
  const [cliHelp, setCliHelp] = useState<{ focus?: string } | null>(null);
  const [cliStatus, setCliStatus] = useState<CliStatus[] | null>(null);
  const settingsRef = useRef<AppSettings | null>(null);
  settingsRef.current = settings;
  const checkClis = useCallback((s: AppSettings | null) => {
    if (!s) return Promise.resolve<CliStatus[]>([]);
    setCliStatus(null);
    return invoke<CliStatus[]>("detect_clis", { settings: s })
      .then((st) => {
        setCliStatus(st);
        return st;
      })
      .catch(() => {
        setCliStatus([]);
        return [] as CliStatus[];
      });
  }, []);
  const startupCliChecked = useRef(false);
  useEffect(() => {
    if (!settings || startupCliChecked.current) return;
    startupCliChecked.current = true;
    if (settings.cli_notice_off) return;
    checkClis(settings).then((st) => {
      if (st.length > 0 && !st.some((x) => x.found)) setCliHelp({});
    });
  }, [settings, checkClis]);
  useEffect(() => {
    const un = listen<string>("cli-missing", (e) => {
      setCliHelp({ focus: e.payload });
      checkClis(settingsRef.current);
    });
    return () => {
      un.then((f) => f());
    };
  }, [checkClis]);

  function changeSettings(s: AppSettings) {
    setSettings(s);
    invoke("save_settings", { settings: s }).catch((e) => setError(String(e)));
  }

  /** 트리에 보여 줄 파일 종류(옵션 tree_filter). */
  const treeMode = useRef("docs");
  const lastTreeMode = useRef<string | null>(null);
  const treeSeq = useRef(0);
  /**
   * 폴더 트리를 읽는다. Rust 가 위쪽 두 단계 뼈대를 먼저 주고, 나머지는 뒤에서 조각으로 보낸다.
   * onPart 를 주면 뼈대와 조각이 올 때마다(잦으면 묶어서) 그때까지 맞춘 트리를 넘긴다.
   * 다 오면 완성된 트리로 끝난다. 그사이 다시 읽기 시작하면 앞의 것은 SUPERSEDED 로 끝난다.
   */
  const readTree = (p: string, onPart?: (t: TreeNode[]) => void) => {
    lastTreeMode.current = treeMode.current;
    const seq = ++treeSeq.current;
    const latest = () => seq === treeSeq.current;
    return new Promise<TreeNode[]>((resolve, reject) => {
      let cur: TreeNode[] | null = null;
      const early: TreeMsg[] = [];
      let timer = 0;
      const flush = () => {
        timer = 0;
        if (cur && latest()) onPart?.(cur);
      };
      const handle = (m: TreeMsg) => {
        if (m.kind !== "done") {
          cur = applyTreeMsg(cur!, m);
          if (onPart && !timer) timer = window.setTimeout(flush, 150);
          return;
        }
        if (timer) window.clearTimeout(timer);
        if (m.cancelled || !latest()) return reject(new Error(SUPERSEDED));
        setTreeLoading(false);
        resolve(cur!);
      };
      const ch = new Channel<TreeMsg>();
      ch.onmessage = (m) => (cur === null ? early.push(m) : handle(m));
      invoke<TreeNode[]>("open_folder", { path: p, mode: treeMode.current, onEvent: ch })
        .then((top) => {
          cur = top;
          if (latest()) onPart?.(top);
          early.splice(0).forEach(handle);
        })
        .catch((e) => {
          if (latest()) setTreeLoading(false);
          reject(e);
        });
    });
  };
  /** 아직 훑는 중인 폴더를 펼치면 그 폴더 한 단계를 바로 읽어 끼운다. */
  const ensureListed = (p: string) => {
    const hit = findDir(tree, p);
    if (!hit?.node.pending || hit.node.children.length) return;
    const seq = treeSeq.current;
    invoke<TreeNode[]>("list_folder", { path: p, mode: treeMode.current })
      .then((kids) => seq === treeSeq.current && setTree((t) => fillPending(t, p, kids)))
      .catch(() => {});
  };

  const CLI_LABEL: Record<string, string> = { claude: "Claude Code", codex: "Codex CLI" };
  const pendingAnchor = useRef<string | null>(null);

  // ---- 작업 지시(코멘트) ----
  const [tasks, setTasksState] = useState<Task[]>([]);
  const tasksLoaded = useRef(false);
  const [sideTab, setSideTab] = useState<"tasks" | "outline">("tasks");
  const [focusTask, setFocusTask] = useState<string | null>(null);
  const [selBtn, setSelBtn] = useState<{ x: number; y: number } | null>(null);
  const [showVersions, setShowVersions] = useState(false);
  const articleRef = useRef<HTMLElement>(null);

  const setTasks = useCallback((f: (t: Task[]) => Task[]) => {
    setTasksState((prev) => {
      const next = f(prev);
      if (tasksLoaded.current) {
        // 바뀐 것만 보낸다. 다른 창이 같은 폴더를 열어 두어도 서로의 지시를 지우지 않는다.
        const before = new Map(prev.map((t) => [t.id, t]));
        const upserts = next.filter((t) => before.get(t.id) !== t);
        const keep = new Set(next.map((t) => t.id));
        const removes = prev.filter((t) => !keep.has(t.id)).map((t) => t.id);
        if (upserts.length || removes.length) invoke("patch_tasks", { upserts, removes }).catch((e) => setError(String(e)));
      }
      return next;
    });
  }, []);

  // 창으로 돌아오면 다른 창에서 바뀐 작업 지시를 다시 읽는다.
  useEffect(() => {
    const onFocus = () => {
      if (!tasksLoaded.current) return;
      invoke<Task[]>("load_tasks").then((t) => Array.isArray(t) && setTasksState(t)).catch(() => {});
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  useEffect(() => {
    tasksLoaded.current = false;
    setTasksState([]);
    if (!root) return;
    invoke<Task[]>("load_tasks")
      .then((t) => {
        setTasksState(Array.isArray(t) ? t : []);
        tasksLoaded.current = true;
      })
      .catch((e) => setError(String(e)));
  }, [root]);

  function onDocMouseUp() {
    setTimeout(() => {
      const sel = window.getSelection();
      const a = articleRef.current;
      if (!sel || sel.isCollapsed || !a || !a.contains(sel.anchorNode)) return setSelBtn(null);
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      setSelBtn({ x: rect.left + rect.width / 2, y: rect.top });
    }, 0);
  }

  // 꾹 누르기(0.5초): 누른 자리의 문장을 골라 코멘트 버튼을 띄운다.
  const press = useRef<{ x: number; y: number; timer: number } | null>(null);
  function onDocMouseDown(e: React.MouseEvent) {
    const a = articleRef.current;
    if (e.button !== 0 || !a || !a.contains(e.target as Node) || (e.target as HTMLElement).closest("a, button, input, textarea, .diagram, .chart")) return;
    const x = e.clientX, y = e.clientY;
    const timer = window.setTimeout(() => {
      press.current = null;
      const pos = (document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null }).caretRangeFromPoint?.(x, y);
      const node = pos?.startContainer;
      if (!pos || !node || node.nodeType !== Node.TEXT_NODE || !a.contains(node)) return;
      const data = (node as Text).data;
      const off = pos.startOffset;
      // 누른 자리를 품은 문장(마침표·물음표·느낌표 또는 줄 끝까지)
      let s = off, en = off;
      while (s > 0 && !/[.!?。\n]/.test(data[s - 1])) s--;
      while (en < data.length && !/[.!?。\n]/.test(data[en])) en++;
      if (en < data.length) en++;
      while (s < en && /\s/.test(data[s])) s++;
      if (en <= s) return;
      const r = document.createRange();
      r.setStart(node, s);
      r.setEnd(node, en);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(r);
      const rect = r.getBoundingClientRect();
      setSelBtn({ x: rect.left + rect.width / 2, y: rect.top });
    }, 500);
    press.current = { x, y, timer };
  }
  function onDocMouseMove(e: React.MouseEvent) {
    const p = press.current;
    if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 6) {
      clearTimeout(p.timer);
      press.current = null;
    }
  }
  function cancelPress() {
    if (press.current) {
      clearTimeout(press.current.timer);
      press.current = null;
    }
  }

  function addRangeComment() {
    const a = articleRef.current;
    if (!a || !current || !root) return;
    const cap = captureSelection(a);
    setSelBtn(null);
    if (!cap) return;
    const id = newId();
    setTasks((all) => [
      ...all,
      { id, file: relativeTo(root, current), scope: "range", ...cap, text: "", status: "open", created: Date.now() },
    ]);
    window.getSelection()?.removeAllRanges();
    setSideTab("tasks");
    setFocusTask(id);
  }

  async function reloadCurrent() {
    if (current) await openFile(current, false);
  }

  // ---- 옵션 적용 ----
  const o = opts(settings);
  treeMode.current = o.tree_filter;
  setAiLangSetting(o.ai_lang);
  useEffect(() => {
    const el = document.documentElement;
    if (o.theme === "system") el.removeAttribute("data-theme");
    else el.setAttribute("data-theme", o.theme);
    el.style.fontSize = o.font_size + "px";
  }, [o.theme, o.font_size]);
  useEffect(() => {
    setShowFm(o.show_frontmatter);
  }, [o.show_frontmatter, current]);

  const [showGraph, setShowGraph] = useState(false);
  /** 폴더 지도: 열려 있으면 처음 보여 줄 폴더 */
  const [mapAt, setMapAt] = useState<string | null>(null);
  /** 범위 좁히기: 이 폴더 안만 트리·검색·그래프에 보인다 */
  const [scope, setScope] = useState<string | null>(null);
  /** 트리에서 찾아간 줄을 잠깐 반짝인다 */
  const [flash, setFlash] = useState<string | null>(null);
  /** 오른쪽에 요약을 보여 줄 폴더(문서를 열면 비운다) */
  const [folderView, setFolderView] = useState<string | null>(null);
  const [recent, setRecent] = useState<Recent[]>([]);
  const recentOn = useRef(true);
  recentOn.current = o.recent_enabled;
  const refreshRecent = useCallback(() => {
    invoke<Recent[]>("recent_list").then(setRecent).catch(() => {});
  }, []);
  useEffect(refreshRecent, [refreshRecent]);

  // ---- 직접 편집과 새 노트 ----
  const [editing, setEditing] = useState(false);
  /** 번역본 보기(좌우: 원문 | 번역본). 다른 문서를 열면 끈다(CLI 호출을 아끼려고). */
  const [translating, setTranslating] = useState(false);
  // 보기 방식(편집·번역본)을 바꾸면 앞 화면에서 난 오류는 지운다.
  useEffect(() => setError(null), [editing, translating]);
  const editDirty = useRef(false);
  const [showNewNote, setShowNewNote] = useState(false);
  const folders = useMemo(() => {
    const out: string[] = root ? [root] : [];
    const walk = (ns: TreeNode[]) => ns.forEach((n) => n.is_dir && (out.push(n.path), walk(n.children)));
    walk(tree);
    return out;
  }, [tree, root]);

  async function saveEdit(text: string) {
    if (!current) return;
    try {
      await invoke("write_with_version", { path: current, content: text, reason: t("reason.directEdit"), keep: o.max_versions });
      editDirty.current = false;
      setEditing(false);
      await openFile(current, false);
    } catch (e) {
      setError(String(e));
      throw e;
    }
  }

  async function onNoteCreated(path: string) {
    setShowNewNote(false);
    if (root) {
      try {
        setTree(await readTree(root));
      } catch {}
    }
    await openFile(path);
    setEditing(true);
  }
  const [showTags, setShowTags] = useState(false);

  // ---- 질문 던지기 · 추가 분석 ----
  const [research, setResearchRaw] = useState<{ path: string; isDir: boolean } | null>(null);
  const [researchHidden, setResearchHidden] = useState(false);
  const [researchStatus, setResearchStatus] = useState<{ busy: boolean; label: string; ready: boolean } | null>(null);
  /** 조사가 진행 중이거나 결과 확인을 기다리면, 다른 대상을 눌러도 그 작업을 다시 보여 준다. */
  function setResearch(target: { path: string; isDir: boolean } | null) {
    if (target && research && researchStatus && (researchStatus.busy || researchStatus.ready) && research.path !== target.path) {
      setResearchHidden(false);
      setError(t("app.err.askBusy"));
      return;
    }
    setResearchRaw(target);
    setResearchHidden(false);
  }
  const prevReady = useRef(false);
  function onResearchStatus(s: { busy: boolean; label: string; ready: boolean }) {
    setResearchStatus(s);
    // 숨겨 둔 사이에 결과가 나오면 작업 표시줄에서 깜빡여 알린다.
    if (s.ready && !prevReady.current) getCurrentWindow().requestUserAttention(2).catch(() => {});
    prevReady.current = s.ready;
  }
  /** 열린 질문이 있는 대상(절대 경로) */
  const askTargets = useMemo(() => {
    const s = new Set<string>();
    if (root)
      for (const t of tasks)
        if (t.scope === "ask" && t.status === "open") s.add(t.file ? resolveRelative(root, t.file) : root);
    return s;
  }, [tasks, root]);

  async function onResearchCreated(paths: string[]) {
    if (!root) return;
    try {
      const t = await readTree(root);
      setTree(t);
    } catch {}
    setResearch(null);
    setResearchStatus(null);
    if (paths[0]) openFile(paths[0]);
  }

  // ---- 파생 문서(브랜치) ----
  const [branches, setBranches] = useState<Record<string, string[]>>({});
  useEffect(() => {
    setBranches({});
    if (root) invoke<Record<string, string[]>>("load_branches").then(setBranches).catch(() => {});
  }, [root]);

  async function onBranched(newPath: string, newRel: string, origRel: string) {
    if (!root) return;
    const next = { ...branches, [origRel]: [...(branches[origRel] ?? []).filter((x) => x !== newRel), newRel] };
    setBranches(next);
    invoke("save_branches", { branches: next }).catch((e) => setError(String(e)));
    try {
      setTree(await readTree(root));
    } catch {}
    openFile(newPath);
  }

  const allFiles = useMemo(() => flatten(tree), [tree]);
  /** MD 문서만(문서 수, [[링크]] 찾기, 파생 문서) */
  const files = useMemo(() => allFiles.filter((f) => isMd(f.name)), [allFiles]);
  // 보여 줄 파일 종류를 바꾸면(또는 옵션을 늦게 읽어 다르면) 트리를 다시 읽는다.
  useEffect(() => {
    if (!root || treeLoading || lastTreeMode.current === null || lastTreeMode.current === o.tree_filter) return;
    setTreeLoading(true);
    readTree(root, setTree)
      .then(setTree)
      .catch((e) => String(e).includes(SUPERSEDED) || setError(String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o.tree_filter, root, treeLoading]);
  // 이름(확장자 제외, 소문자) → 경로. [[wikilink]] 를 찾을 때 쓴다.
  const byName = useMemo(() => {
    const m = new Map<string, string>();
    for (const f of files) {
      const k = stem(f.name).toLowerCase();
      if (!m.has(k)) m.set(k, f.path);
    }
    return m;
  }, [files]);

  const loadFolder = useCallback(async (path: string, openPath?: string) => {
    try {
      // 1) 작업 폴더만 먼저 정하고, 열 파일이 있으면 바로 보여 준다.
      await invoke("set_root", { path });
      setRoot(path);
      setBooting(false);
      setTree([]);
      setTreeLoading(true);
      setError(null);
      try {
        localStorage.setItem(LAST_FOLDER_KEY, path);
      } catch {}
      setScope(null);
      setMapAt(null);
      setShowGraph(false);
      setFolderView(null);
      if (recentOn.current) invoke<Recent[]>("recent_touch", { path }).then(setRecent).catch(() => {});
      setHistory({ list: [], idx: -1 });
      setCurrent(null);
      setSource("");
      if (openPath) openFile(openPath, true);
      // 2) 폴더 트리는 뒤에서 읽어 채운다. 큰 폴더도 기다리지 않게, 위쪽 뼈대가 오면 바로 보이고
      //    하위 폴더 내용과 숫자(문서 수·용량·막대)는 다 훑은 폴더부터 차례로 채워진다.
      let first = true;
      const onPart = (t: TreeNode[]) => {
        setTree(t);
        if (!first) return;
        first = false;
        setExpanded((prev) => new Set([...prev, ...t.filter((n) => n.is_dir).map((n) => n.path)]));
        if (!openPath) {
          // 맨 위 README 가 있으면 열고, 없으면 폴더 요약을 보인다(다 훑을 때까지 기다리지 않는다).
          const readme = t.find((f) => !f.is_dir && /^(readme|index|home)\.md$/i.test(f.name));
          if (readme) openFile(readme.path, true, t);
          else setFolderView(path);
        }
      };
      const t = await readTree(path, onPart);
      setTree(t);
      if (first) onPart(t);
    } catch (e) {
      if (String(e).includes(SUPERSEDED)) return;
      setTreeLoading(false);
      setBooting(false);
      setError(String(e));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    (async () => {
      let last: string | null = null;
      try {
        last = localStorage.getItem(LAST_FOLDER_KEY);
      } catch {}
      // 새 창이면 주소에 열 경로가 실려 온다(?open=…). 빈 새 창은 ?blank=1.
      const params = new URLSearchParams(window.location.search);
      const fromUrl = params.get("open");
      if (fromUrl) return openPathArg(fromUrl, last);
      if (params.has("blank")) return setBooting(false);
      const fromArg = await invoke<string | null>("initial_folder").catch(() => null);
      if (fromArg) openPathArg(fromArg, last);
      else if (last) loadFolder(last);
      else setBooting(false);
    })();
    // 앱이 켜져 있을 때 .md 를 더블클릭하면 Rust가 이 이벤트로 알려 준다.
    const un = listen<string>("open-path", (e) => openPathArg(e.payload, rootRef.current));
    return () => {
      un.then((f) => f());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadFolder]);

  // 음성 입력: 폴더 태그 사전을 받아쓰기 용어 힌트로 쓴다. Ctrl+Shift+Space 단축키.
  const [voiceTerms, setVoiceTerms] = useState<string[]>([]);
  useEffect(() => {
    setVoiceTerms([]);
    if (!root) return;
    invoke<Record<string, string[]>>("load_tag_dict")
      .then((d) => setVoiceTerms([...new Set(Object.values(d ?? {}).flat())].slice(0, 40)))
      .catch(() => {});
  }, [root]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.code === "Space") {
        e.preventDefault();
        window.dispatchEvent(new Event("paperroom-voice-hotkey"));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const rootRef = useRef<string | null>(null);
  const taskBusy = useRef(false);
  const researchActive = useRef(false);
  researchActive.current = !!(research && researchStatus && (researchStatus.busy || researchStatus.ready));
  /** AI 작업이 진행 중이거나 결과 확인을 기다리면 이 창의 폴더를 바꾸지 않는다. */
  const jobActive = () => taskBusy.current || researchActive.current;
  rootRef.current = root;

  /** 폴더면 그 폴더를 열고, .md 파일이면 지금(또는 지난번) 폴더 안일 때 그대로, 아니면 그 파일의 폴더를 연다. */
  function openPathArg(p: string, knownRoot: string | null) {
    // 작업 중인 창의 폴더를 바꾸면 결과가 엉뚱한 곳에 저장될 수 있으므로 새 창으로 연다.
    if (rootRef.current && jobActive() && !(/\.(md|markdown)$/i.test(p) && p.toLowerCase().startsWith(rootRef.current.toLowerCase() + "\\"))) {
      invoke("new_window", { path: p });
      return;
    }
    if (!/\.(md|markdown)$/i.test(p)) return loadFolder(p);
    if (knownRoot && p.toLowerCase().startsWith(knownRoot.toLowerCase() + "\\")) {
      if (rootRef.current === knownRoot) openFile(p);
      else loadFolder(knownRoot, p);
    } else loadFolder(dirname(p), p);
  }

  async function pickFolder() {
    if (jobActive()) {
      setError(t("app.err.jobBusyFolder"));
      return;
    }
    const picked = await open({ directory: true, multiple: false, title: t("app.pickFolderTitle") });
    if (typeof picked === "string") loadFolder(picked);
  }

  async function openFile(path: string, pushHistory = true, _tree?: TreeNode[], anchor?: string) {
    if (editDirty.current && !window.confirm(t("app.confirmDiscardMove"))) return;
    editDirty.current = false;
    setEditing(false);
    setTranslating(false);
    try {
      // MD 가 아닌 파일은 FileView 가 직접 읽는다.
      const text = isMd(path) ? await invoke<string>("read_markdown", { path }) : "";
      setSource(text);
      setCurrent(path);
      setFolderView(null);
      setError(null);
      pendingAnchor.current = anchor ?? null;
      if (pushHistory) {
        setHistory((h) => {
          const list = h.list.slice(0, h.idx + 1);
          if (list[list.length - 1] !== path) list.push(path);
          return { list, idx: list.length - 1 };
        });
      }
      // 트리에서 이 파일이 들어 있는 폴더들을 펼친다.
      setExpanded((prev) => {
        const next = new Set(prev);
        let d = dirname(path);
        while (d.length > 3 && !next.has(d)) {
          next.add(d);
          d = dirname(d);
        }
        return next;
      });
    } catch (e) {
      setError(String(e));
    }
  }

  function go(delta: number) {
    const idx = history.idx + delta;
    if (idx < 0 || idx >= history.list.length) return;
    setHistory({ ...history, idx });
    openFile(history.list[idx], false);
  }

  useEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    if (pendingAnchor.current) {
      const target = el.querySelector("#" + CSS.escape(pendingAnchor.current));
      if (target) target.scrollIntoView();
      pendingAnchor.current = null;
    } else {
      el.scrollTop = 0;
    }
  }, [source, current]);

  /** 지금 문서가 MD 면 그 경로. 코멘트·편집·분석·태그·버전은 MD 에서만. */
  const currentMd = !folderView && current && isMd(current) ? current : null;
  const parsed = useMemo(() => splitFrontmatter(source), [source]);
  const body = useMemo(() => convertWikilinks(parsed.body), [parsed.body]);

  const outline = useMemo(() => {
    const slugger = new GithubSlugger();
    const items: { depth: number; text: string; id: string }[] = [];
    let fence = false;
    for (const line of parsed.body.split(/\r?\n/)) {
      if (/^\s*(```|~~~)/.test(line)) fence = !fence;
      if (fence) continue;
      const m = line.match(/^(#{1,4})\s+(.+?)\s*#*\s*$/);
      if (m) {
        const text = m[2].replace(/\[\[([^\]|]+)\|?([^\]]*)\]\]/g, (_a, t, l) => l || t).replace(/[*_`]/g, "");
        items.push({ depth: m[1].length, text, id: slugger.slug(text) });
      }
    }
    return items;
  }, [parsed.body]);

  const title = (parsed.frontmatter?.title as string | undefined) ?? (current ? stem(current) : "");

  function resolveWiki(target: string): { path: string | null; anchor?: string } {
    const [name, anchor] = target.split("#");
    const key = basename(name.trim()).replace(/\.(md|markdown)$/i, "").toLowerCase();
    const slug = anchor ? new GithubSlugger().slug(anchor) : undefined;
    if (!key && current) return { path: current, anchor: slug };
    return { path: byName.get(key) ?? null, anchor: slug };
  }

  function onLinkClick(e: React.MouseEvent, href: string | undefined) {
    if (!href) return;
    e.preventDefault();
    if (href.startsWith(WIKI_PREFIX)) {
      const { path, anchor } = resolveWiki(decodeURIComponent(href.slice(WIKI_PREFIX.length)));
      if (path) openFile(path, true, undefined, anchor);
      else setError(t("app.err.linkNotFound", { name: decodeURIComponent(href.slice(WIKI_PREFIX.length)) }));
      return;
    }
    if (isExternal(href)) {
      openUrl(href);
      return;
    }
    if (href.startsWith("#")) {
      const t = contentRef.current?.querySelector("#" + CSS.escape(decodeURIComponent(href.slice(1))));
      t?.scrollIntoView({ behavior: "smooth" });
      return;
    }
    if (!current) return;
    const [rel, anchor] = decodeURIComponent(href).split("#");
    const abs = resolveRelative(dirname(current), rel);
    if (/\.(md|markdown)$/i.test(abs)) {
      const hit = files.find((f) => f.path.toLowerCase() === abs.toLowerCase());
      if (hit) openFile(hit.path, true, undefined, anchor);
      else setError(t("app.err.linkNotFound", { name: rel }));
    } else {
      // PDF·Word·텍스트 같은 파일이 트리에 있으면 그 파일을 연다.
      const hit = allFiles.find((f) => f.path.toLowerCase() === abs.toLowerCase());
      if (hit) return void openFile(hit.path);
      const { path } = resolveWiki(rel);
      if (path) openFile(path, true, undefined, anchor);
    }
  }

  function imageSrc(src: string | undefined): string | undefined {
    if (!src || !current) return src;
    if (/^(https?:|data:)/i.test(src)) return src;
    return convertFileSrc(resolveRelative(dirname(current), decodeURIComponent(src)));
  }

  /** 문서 본문 그리기(위키 링크 바꾼 Markdown). 번역본 보기의 좌우 칸도 같은 모양으로 그린다. */
  const mdView = (md: string) => (
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          rehypePlugins={[rehypeSlug, [rehypeHighlight, { detect: false, ignoreMissing: true }]]}
          urlTransform={(url) => (/^\s*javascript:/i.test(url) ? "" : url)}
          components={{
            a: ({ href, children, node: _n, ...rest }) => {
              const wiki = href?.startsWith(WIKI_PREFIX);
              const broken = wiki && !resolveWiki(decodeURIComponent(href!.slice(WIKI_PREFIX.length))).path;
              return (
                <a
                  {...rest}
                  href={href}
                  className={(wiki ? "wikilink" : "") + (broken ? " broken" : "")}
                  onClick={(e) => onLinkClick(e, href)}
                >
                  {children}
                </a>
              );
            },
            pre: SpecialPre,
            img: ({ src, alt, node: _n, ...rest }) => (
              <img {...rest} alt={alt} src={imageSrc(typeof src === "string" ? src : undefined)} />
            ),
          }}
        >
          {md}
        </ReactMarkdown>
  );

  const q = filter.trim().toLowerCase();
  const scopeHit = useMemo(() => (scope ? findDir(tree, scope) : null), [tree, scope]);
  // 범위 폴더가 사라지면(다시 읽기·이름 변경) 범위를 푼다
  useEffect(() => {
    if (scope && !treeLoading && tree.length && !scopeHit) setScope(null);
  }, [scope, scopeHit, tree, treeLoading]);
  const scopedTree = scopeHit ? [scopeHit.node] : tree;
  const folderNodes = useMemo(() => {
    if (!root || !folderView) return null;
    if (folderView.toLowerCase() === root.toLowerCase()) return tree;
    return findDir(tree, folderView)?.node.children ?? null;
  }, [tree, folderView, root]);
  const visibleTree = useMemo(() => filterTree(scopedTree, q), [scopedTree, q]);
  const metric = (["md", "files", "size"].includes(o.folder_metric) ? o.folder_metric : "md") as Metric;
  const topTotal = useMemo(() => metricOf({ ...sumOf(scopedTree), name: "", path: "", is_dir: true, children: [] }, metric), [scopedTree, metric]);

  /** 범위를 그 폴더로 좁히고 펼친다 */
  function scopeTo(p: string) {
    if (root && p.toLowerCase() === root.toLowerCase()) return setScope(null);
    setScope(p);
    setExpanded((prev) => new Set([...prev, p]));
    setFolderView(p);
  }

  /** 트리에서 그 폴더를 찾아가 펼치고 반짝인다(WizTree처럼 지도 ↔ 트리 연결) */
  function reveal(p: string) {
    const hit = findDir(tree, p);
    if (!hit) return;
    if (scope && !isInside(p, scope)) setScope(null);
    setFilter("");
    setExpanded((prev) => new Set([...prev, ...hit.trail.map((n) => n.path)]));
    setMapAt(null);
    setShowGraph(false);
    setFlash(p);
    setFolderView(p);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const el = Array.from(document.querySelectorAll<HTMLElement>(".tree-row")).find((e) => e.dataset.path === p);
        el?.scrollIntoView({ block: "center" });
      }),
    );
    window.setTimeout(() => setFlash((f) => (f === p ? null : f)), 1700);
  }

  /** 왼쪽 트리에서 폴더·문서를 고르면 그 자리를 보겠다는 뜻이므로 그래프·폴더 지도를 닫는다. */
  function closeOverlays() {
    setShowGraph(false);
    setMapAt(null);
  }

  function openRecent(p: string, newWindow: boolean) {
    if (newWindow) invoke("new_window", { path: p });
    else openPathArg(p, null);
  }
  const changeMetric = (m: Metric) => settings && changeSettings({ ...settings, folder_metric: m });

  return (
    <VoiceProvider settings={settings ?? { clis: {}, default_cli: "claude" }} options={o} extraTerms={voiceTerms} onError={setError}>
    <div className="app">
      <aside className="sidebar">
        <div className="sidebar-head">
          <button className={"btn primary folder-btn" + (root ? " compact" : "")} onClick={pickFolder} title={root ? t("app.openOtherFolder") : t("app.openDocFolder")}>
            <Icon name="folder" />
            {!root && t("app.openFolder")}
          </button>
          {o.recent_enabled && (
            <RecentMenu list={recent} current={root} onOpen={openRecent} onChange={setRecent} onError={setError} onRefresh={refreshRecent} />
          )}
          {root && (
            <button className="btn" onClick={() => loadFolder(root)} title={t("app.reloadFolder")}>
              <Icon name="refresh" />
            </button>
          )}
          {root && (
            <button className={"btn" + (showGraph ? " on" : "")} onClick={() => { setMapAt(null); setShowGraph((v) => !v); }} title={t("app.graph")}>
              <Icon name="graph" />
            </button>
          )}
          {root && (
            <button
              className={"btn" + (mapAt ? " on" : "")}
              onClick={() => { setShowGraph(false); setMapAt((m) => (m ? null : scope ?? root)); }}
              title={t("map.open")}
              disabled={treeLoading}
            >
              <Icon name="map" />
            </button>
          )}
          <button className="btn" onClick={() => invoke("new_window", { path: null })} title={t("app.newWindow")}>
            <Icon name="window" />
          </button>
          <button className="btn" onClick={() => setShowSettings(true)} title={t("app.options")}>
            <Icon name="settings" />
          </button>
        </div>
        {root && (
          <>
            <div className="root-name tree-row" title={root}>
              <span className="root-label" onClick={() => {
                  closeOverlays();
                  setFolderView(root);
                }} role="button" title={t("fs.showRoot")}>
                {basename(root)} <span className="muted">· {t("app.docCount", { n: files.length })}{treeLoading && tree.length > 0 && <span className="spinner small" title={t("tree.counting")} />}</span>
              </span>
              <button
                className={"tree-ask" + (askTargets.has(root) ? " has" : "")}
                title={t("tree.askRoot")}
                onClick={() => setResearch({ path: root, isDir: true })}
              >
                <Icon name="bulb" size={14} />
              </button>
            </div>
            {scopeHit && (
              <div className="scope-banner" title={scope!}>
                <Icon name="focus" size={14} />
                <span>{t("scope.banner", { name: scopeHit.node.name })}</span>
                <button className="icon-btn link-btn" onClick={() => setScope(null)} title={t("scope.clear")}>
                  <Icon name="close" size={14} />
                </button>
              </div>
            )}
            <div className="search-row">
              <input
                className="search"
                placeholder={t("app.searchPlaceholder")}
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
              <button className="btn small" onClick={() => setShowNewNote(true)} title={t("app.newNoteTitle")}>
                <Icon name="plus" size={14} /> {t("app.newNote")}
              </button>
            </div>
            <div className="tree-filter-row">
              <select
                className="tree-filter"
                value={o.tree_filter}
                title={t("tree.filter")}
                onChange={(e) => settings && changeSettings({ ...settings, tree_filter: e.target.value })}
              >
                <option value="md">{t("tree.filter.md")}</option>
                <option value="docs">{t("tree.filter.docs")}</option>
                <option value="all">{t("tree.filter.all")}</option>
              </select>
            </div>
            <nav className="tree-wrap">
              {treeLoading && !tree.length && <div className="muted small tree-loading"><span className="spinner" /> {t("app.readingFolder")}</div>}
              <TreeView
                nodes={visibleTree}
                current={current}
                expanded={expanded}
                forceOpen={!!q}
                onToggle={(p) => {
                  ensureListed(p);
                  setExpanded((prev) => {
                    const n = new Set(prev);
                    n.has(p) ? n.delete(p) : n.add(p);
                    return n;
                  });
                }}
                onOpen={(p) => {
                  closeOverlays();
                  openFile(p);
                }}
                onAsk={(p, isDir) => setResearch({ path: p, isDir })}
                asks={askTargets}
                metric={o.tree_counts ? metric : null}
                parentTotal={topTotal}
                flash={flash}
                onScope={scopeTo}
                onDir={(p) => {
                  closeOverlays();
                  setFolderView(p);
                }}
              />
            </nav>
          </>
        )}
      </aside>

      <main className="main">
        {showGraph && root && (
          <Graph
            root={root}
            current={currentMd}
            onOpen={(p) => {
              setShowGraph(false);
              openFile(p);
            }}
            onClose={() => setShowGraph(false)}
            showTags={o.graph_tags}
            showIndex={o.graph_index}
            scope={scopeHit ? scope : null}
          />
        )}
        {mapAt && root && (
          <FolderMap
            root={root}
            tree={tree}
            start={mapAt}
            metric={metric}
            onMetric={changeMetric}
            onReveal={reveal}
            onScope={(p) => {
              scopeTo(p);
              setMapAt(null);
            }}
            onNewWindow={(p) => invoke("new_window", { path: p })}
            onClose={() => setMapAt(null)}
          />
        )}
        <header className="topbar">
          <button className="btn icon" disabled={history.idx <= 0} onClick={() => go(-1)} title={t("app.back")}>
            <Icon name="back" />
          </button>
          <button
            className="btn icon"
            disabled={history.idx >= history.list.length - 1}
            onClick={() => go(1)}
            title={t("app.forward")}
          >
            <Icon name="forward" />
          </button>
          <div className="crumb">{root && folderView ? relativeTo(root, folderView) || basename(root) : current && root ? relativeTo(root, current) : ""}</div>
          {research && researchHidden && researchStatus && (
            <button className={"bg-job" + (researchStatus.ready ? " ready" : "")} onClick={() => setResearchHidden(false)} title={t("app.showBgJob")}>
              {researchStatus.busy && <span className="spinner" />}
              💡 {researchStatus.label}
            </button>
          )}
          {settings && (
            <button className="ai-pill" onClick={() => setShowSettings(true)} title={t("app.openAiOptions")}>
              AI · {CLI_LABEL[settings.default_cli] ?? settings.default_cli}
            </button>
          )}
          {currentMd && !editing && (
            <button className="btn" onClick={() => setEditing(true)} title={t("app.editTitle")}>
              <Icon name="edit" /> <span className="lbl">{t("app.edit")}</span>
            </button>
          )}
          {currentMd && !editing && (
            <button className={"btn" + (translating ? " on" : "")} onClick={() => setTranslating((v) => !v)} title={t("tr.buttonTitle")}>
              <Icon name="globe" /> <span className="lbl">{t("tr.button")}</span>
            </button>
          )}
          {currentMd && (
            <button className="btn" onClick={() => setResearch({ path: currentMd, isDir: false })} title={t("app.analyzeTitle")}>
              <Icon name="bulb" /> <span className="lbl">{t("app.analyze")}</span>
            </button>
          )}
          {currentMd && settings && (
            <button className="btn" onClick={() => setShowTags(true)} title={t("app.tagsTitle")}>
              <Icon name="tag" /> <span className="lbl">{t("app.tags")}</span>
            </button>
          )}
          {currentMd && (
            <button className="btn" onClick={() => setShowVersions(true)} title={t("app.versionsTitle")}>
              <Icon name="history" /> <span className="lbl">{t("app.versions")}</span>
            </button>
          )}
          {currentMd && parsed.frontmatterRaw !== null && (
            <button className={"btn" + (showFm ? " on" : "")} onClick={() => setShowFm((v) => !v)} title={showFm ? t("app.fmHide") : t("app.fmShow")}>
              <span className="lbl">{t("app.properties")}</span> <Icon name={showFm ? "chevron-up" : "chevron-down"} size={14} />
            </button>
          )}
        </header>

        {error && (
          <div className="error" onClick={() => setError(null)}>
            {error}
          </div>
        )}

        <div className="content" ref={contentRef} onMouseDown={onDocMouseDown} onMouseMove={onDocMouseMove} onMouseUp={() => { cancelPress(); onDocMouseUp(); }} onScroll={() => selBtn && setSelBtn(null)}>
          {!root && booting && <div className="empty muted">{t("app.opening")}</div>}
          {!root && !booting && (
            <div className="empty">
              <img src="/app-icon.png" alt="" className="empty-icon" />
              <h1>Paper Room</h1>
              <p>{t("app.emptyIntro")}</p>
              <button className="btn primary big" onClick={pickFolder}>
                {t("app.openFolder")}
              </button>
              {o.recent_enabled && recent.length > 0 && (
                <div className="empty-recent">
                  <h3>{t("recent.title")}</h3>
                  <RecentList list={recent} current={null} max={8} onOpen={openRecent} onChange={setRecent} onError={setError} />
                </div>
              )}
            </div>
          )}
          {root && folderView && folderNodes && (
            <FolderSummary
              key={folderView}
              root={root}
              path={folderView}
              name={folderView === root ? basename(root) : basename(folderView)}
              nodes={folderNodes}
              metric={metric}
              onFolder={(p) => {
                ensureListed(p);
                setExpanded((prev) => new Set([...prev, p]));
                setFolderView(p);
              }}
              onOpen={(p) => openFile(p)}
              onMap={(p) => {
                setShowGraph(false);
                setMapAt(p);
              }}
              onScope={scopeTo}
              onAsk={(p) => setResearch({ path: p, isDir: true })}
            />
          )}
          {current && !folderView && !currentMd && <FileView key={current} path={current} onError={setError} />}
          {currentMd && editing && (
            <Editor
              key={current}
              source={source}
              fileName={basename(currentMd)}
              docPath={currentMd}
              settings={settings!}
              onError={setError}
              onDirty={(d) => (editDirty.current = d)}
              onCancel={() => {
                if (editDirty.current && !window.confirm(t("app.confirmDiscard"))) return;
                editDirty.current = false;
                setEditing(false);
              }}
              onSave={async (text) => {
                await saveEdit(text);
              }}
              onSaveAndAi={async (text) => {
                await saveEdit(text);
                setSideTab("tasks");
                setTimeout(() => (document.querySelector(".doc-task textarea") as HTMLTextAreaElement | null)?.focus(), 300);
              }}
            />
          )}
          {currentMd && translating && !editing && settings && (
            <TranslateView
              key={currentMd}
              path={currentMd}
              title={title}
              body={parsed.body}
              settings={settings}
              render={(md) => mdView(convertWikilinks(md))}
              onClose={() => setTranslating(false)}
              onError={setError}
            />
          )}
          {currentMd && !editing && !translating && (
            <article className="doc" ref={articleRef}>
              {!/^#\s/m.test(parsed.body.slice(0, 400)) && <h1 className="doc-title">{title}</h1>}
              {root && (() => {
                const rel = relativeTo(root, currentMd);
                const kids = (branches[rel] ?? []).filter((r) => files.some((f) => relativeTo(root, f.path) === r));
                const from = typeof parsed.frontmatter?.derived_from === "string" ? (parsed.frontmatter.derived_from as string) : null;
                const fromName = from?.replace(/^\[\[|\]\]$/g, "");
                if (!kids.length && !fromName) return null;
                return (
                  <div className="branch-bar">
                    {fromName && (
                      <span>
                        🌿 {t("app.derivedFrom")}{" "}
                        <a className="wikilink" onClick={(e) => onLinkClick(e, WIKI_PREFIX + encodeURIComponent(fromName))}>
                          {fromName}
                        </a>
                      </span>
                    )}
                    {kids.length > 0 && (
                      <span>
                        🌿 {t("app.derivedList")}{" "}
                        {kids.map((k) => (
                          <a key={k} className="wikilink" onClick={() => openFile(resolveRelative(root, k))}>
                            {stem(k)}
                          </a>
                        ))}
                      </span>
                    )}
                  </div>
                );
              })()}
              {showFm && parsed.frontmatterRaw !== null && (
                <FrontmatterCard data={parsed.frontmatter} raw={parsed.frontmatterRaw} />
              )}
              {mdView(body)}
            </article>
          )}
        </div>
      </main>

      {selBtn && (
        <button
          className="sel-btn"
          style={{ left: selBtn.x, top: selBtn.y }}
          onMouseDown={(e) => e.preventDefault()}
          onClick={addRangeComment}
        >
          💬 {t("app.commentHere")}
        </button>
      )}

      {currentMd && root && (
        <aside className="outline">
          <div className="side-tabs">
            <button className={sideTab === "tasks" ? "on" : ""} onClick={() => setSideTab("tasks")}>
              {t("app.tabTasks")}
              {(() => {
                const n = tasks.filter((x) => x.file === relativeTo(root, currentMd) && x.status === "open").length;
                return n ? <span className="count">{n}</span> : null;
              })()}
            </button>
            <button className={sideTab === "outline" ? "on" : ""} onClick={() => setSideTab("outline")}>
              {t("app.tabOutline")}
            </button>
          </div>
          {settings && (
            <div style={{ display: sideTab === "tasks" ? "block" : "none" }}>
            <TaskPanel
              tasks={tasks}
              setTasks={setTasks}
              rel={relativeTo(root, currentMd)}
              path={currentMd}
              source={source}
              settings={settings}
              articleRef={articleRef}
              focusId={focusTask}
              onApplied={reloadCurrent}
              onError={setError}
              options={o}
              onBranched={onBranched}
              onBusy={(b) => (taskBusy.current = b)}
            />
            </div>
          )}
          {sideTab === "outline" && outline.length === 0 && <div className="muted small">{t("app.noHeadings")}</div>}
          {sideTab === "outline" && outline.map((h, i) => (
            <a
              key={i}
              className={"outline-item d" + h.depth}
              onClick={() =>
                contentRef.current?.querySelector("#" + CSS.escape(h.id))?.scrollIntoView({ behavior: "smooth" })
              }
            >
              {h.text}
            </a>
          ))}
        </aside>
      )}
      {showNewNote && root && (
        <NewNote
          root={root}
          folders={folders}
          defaultFolder={folderView ?? (current ? dirname(current) : root)}
          maxVersions={o.max_versions}
          frontmatter={o.note_frontmatter}
          onCreated={onNoteCreated}
          onClose={() => setShowNewNote(false)}
          onError={setError}
        />
      )}
      {showTags && root && currentMd && settings && (
        <TagSuggest
          root={root}
          path={currentMd}
          source={source}
          settings={settings}
          options={o}
          onClose={() => setShowTags(false)}
          onApplied={() => {
            setShowTags(false);
            reloadCurrent();
          }}
          onError={setError}
        />
      )}
      {research && root && settings && (
        <Research
          key={research.path}
          hidden={researchHidden}
          onHide={() => setResearchHidden(true)}
          onStatus={onResearchStatus}
          root={root}
          target={research}
          tasks={tasks}
          setTasks={setTasks}
          settings={settings}
          options={o}
          onClose={() => {
            setResearch(null);
            setResearchStatus(null);
          }}
          onCreated={onResearchCreated}
          onOpen={(p) => {
            setResearch(null);
            setResearchStatus(null);
            openFile(p);
          }}
          onError={setError}
        />
      )}
      {showVersions && currentMd && (
        <Versions
          path={currentMd}
          current={source}
          keep={o.max_versions}
          onClose={() => setShowVersions(false)}
          onRestored={() => {
            setShowVersions(false);
            reloadCurrent();
          }}
          onError={setError}
        />
      )}
      {showSettings && settings && (
        <Settings settings={settings} onChange={changeSettings} onClose={() => setShowSettings(false)} />
      )}
      {cliHelp && settings && (
        <CliInstall
          status={cliStatus}
          focus={cliHelp.focus}
          onRecheck={() => checkClis(settings)}
          onOpenOptions={() => {
            setCliHelp(null);
            setShowSettings(true);
          }}
          onClose={(dontShow) => {
            setCliHelp(null);
            if (dontShow) changeSettings({ ...settings, cli_notice_off: true });
          }}
        />
      )}
    </div>
    </VoiceProvider>
  );
}
