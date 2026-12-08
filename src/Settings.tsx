// 옵션 화면: Claude·Codex CLI 감지, 경로 지정, 켜기/끄기, 기본 CLI 선택, 연결 테스트.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { opts, type Options } from "./lib/options";
import { getVersion } from "@tauri-apps/api/app";
import VoiceSettings from "./VoiceSettings";
import { CLI_INSTALL } from "./lib/cliInstall";
import { openUrl } from "@tauri-apps/plugin-opener";
import { t as tr, LANGS, resolveLang, type Key } from "./i18n";
import { LIGHT_DEFAULT, MODEL_SUGGEST, modelFor, type ModelInfo, type Weight } from "./lib/models";

export interface CliSetting {
  enabled: boolean;
  path: string;
  /** 일반 작업(편집·분석·질문) 모델. 비면 CLI 기본값 */
  model?: string;
  /** 가벼운 작업(번역·태그·다듬기) 모델. 없으면 LIGHT_DEFAULT, 빈 값이면 CLI 기본값 */
  light_model?: string;
}
export interface AppSettings {
  clis: Record<string, CliSetting>;
  default_cli: string;
  /** 그 밖의 옵션은 lib/options.ts 참고 */
  [key: string]: unknown;
}
interface CliStatus {
  id: string;
  label: string;
  found: boolean;
  resolved_path: string | null;
  version: string | null;
  error: string | null;
}
interface TestResult {
  ok: boolean;
  output: string;
  seconds: number;
  /** 그중 CLI가 켜져서 질문을 보내기까지 걸린 초 */
  startup?: number;
}


export default function Settings({
  settings,
  onChange,
  onClose,
}: {
  settings: AppSettings;
  onChange: (s: AppSettings) => void;
  onClose: () => void;
}) {
  const [section, setSection] = useState("ai");
  const [status, setStatus] = useState<CliStatus[] | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [tests, setTests] = useState<Record<string, TestState>>({});

  async function detect(s = settings) {
    setDetecting(true);
    try {
      setStatus(await invoke<CliStatus[]>("detect_clis", { settings: s }));
    } finally {
      setDetecting(false);
    }
  }

  useEffect(() => {
    detect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function update(id: string, patch: Partial<CliSetting>) {
    const next: AppSettings = {
      ...settings,
      clis: { ...settings.clis, [id]: { ...settings.clis[id], ...patch } },
    };
    // 기본 CLI를 끄면, 켜져 있는 다른 CLI로 기본을 옮긴다.
    if (patch.enabled === false && next.default_cli === id) {
      const other = Object.entries(next.clis).find(([k, v]) => k !== id && v.enabled);
      if (other) next.default_cli = other[0];
    }
    onChange(next);
    return next;
  }

  async function browse(id: string) {
    const picked = await open({
      multiple: false,
      directory: false,
      title: tr("set.pickExe", { id }),
      filters: [{ name: tr("set.exe"), extensions: ["exe", "cmd", "bat"] }],
    });
    if (typeof picked === "string") detect(update(id, { path: picked }));
  }

  /** 연결 테스트: 분석·사고용 모델과 번역용 모델로 짧은 질문을 하나씩 보낸다. */
  async function runTest(id: string) {
    setTests((t) => ({ ...t, [id]: "running" }));
    for (const w of ["heavy", "light"] as Weight[]) {
      const k = id + ":" + w;
      setTests((t) => ({ ...t, [k]: "running" }));
      try {
        const model = modelFor(settings, id, w) || null;
        const r = await invoke<TestResult>("test_cli", { id, path: settings.clis[id]?.path ?? "", model, light: w === "light" });
        setTests((t) => ({ ...t, [k]: r }));
      } catch (e) {
        setTests((t) => ({ ...t, [k]: { error: String(e) } }));
      }
    }
    setTests((t) => {
      const n = { ...t };
      delete n[id];
      return n;
    });
  }

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wide options">
        <div className="modal-head">
          <h2>{tr("set.title")}</h2>
          <button className="btn icon" onClick={onClose} title={tr("common.close")}>
            ✕
          </button>
        </div>
        <div className="opt-wrap">
        <nav className="opt-nav">
          {SECTIONS.map((s) => (
            <button key={s.id} className={section === s.id ? "on" : ""} onClick={() => setSection(s.id)}>
              {tr(s.label)}
              {s.soon && <span className="soon">{tr("set.soon")}</span>}
            </button>
          ))}
        </nav>
        <div className="opt-body">
        {section !== "ai" && <OtherSection id={section} settings={settings} onChange={onChange} />}
        {section === "ai" && <>
        <h3 className="opt-title">{tr("set.sec.ai")}</h3>
        <p className="modal-desc">
          {tr("set.aiDesc")}
        </p>

        <div className="cli-toolbar">
          <span className="muted">{tr("set.defaultAi")}</span>
          <select
            value={settings.default_cli}
            onChange={(e) => onChange({ ...settings, default_cli: e.target.value })}
          >
            {(status ?? []).map((s) => (
              <option key={s.id} value={s.id} disabled={!settings.clis[s.id]?.enabled}>
                {s.label}
              </option>
            ))}
          </select>
          <span style={{ flex: 1 }} />
          <button className="btn" onClick={() => detect()} disabled={detecting}>
            {detecting ? tr("set.detecting") : tr("set.detectAgain")}
          </button>
        </div>

        {!status && <div className="muted pad">{tr("set.detectingClis")}</div>}
        {status?.map((s) => {
          const cfg = settings.clis[s.id] ?? { enabled: true, path: "" };
          const t = tests[s.id];
          return (
            <section key={s.id} className={"cli-card" + (cfg.enabled ? "" : " off")}>
              <div className="cli-row">
                <label className="switch" title={cfg.enabled ? tr("set.turnOff") : tr("set.turnOn")}>
                  <input
                    type="checkbox"
                    checked={cfg.enabled}
                    onChange={(e) => update(s.id, { enabled: e.target.checked })}
                  />
                  <span />
                </label>
                <div className="cli-name">
                  {s.label}
                  {settings.default_cli === s.id && <span className="chip">{tr("vs.default")}</span>}
                </div>
                <span className={"badge " + (s.found ? "ok" : "bad")}>
                  {s.found ? `${tr("vs.installed")} · ${s.version}` : tr("set.notFound")}
                </span>
              </div>

              <div className="cli-field">
                <span className="muted">{tr("set.exe")}</span>
                <input
                  className="search"
                  placeholder={s.resolved_path ?? tr("set.exeAutoPh")}
                  value={cfg.path}
                  onChange={(e) => update(s.id, { path: e.target.value })}
                  onBlur={() => detect()}
                />
                <button className="btn" onClick={() => browse(s.id)}>
                  {tr("set.browse")}
                </button>
                {cfg.path && (
                  <button className="btn" onClick={() => detect(update(s.id, { path: "" }))}>
                    {tr("vs.auto")}
                  </button>
                )}
              </div>
              {!cfg.path && s.resolved_path && <div className="cli-hint">{tr("set.autoPath")} {s.resolved_path}</div>}
              {s.error && <div className="cli-hint warn">{s.error}</div>}
              {!s.found && CLI_INSTALL[s.id] && (
                <div className="cli-hint">
                  <button className="btn small" onClick={() => openUrl(CLI_INSTALL[s.id].url).catch(() => {})}>
                    {tr("cli.openGuide")}
                  </button>{" "}
                  {tr("set.installHow")} <code>{CLI_INSTALL[s.id].command}</code> · {tr("set.loginHow", { cmd: CLI_INSTALL[s.id].login })}
                </div>
              )}

              {MODEL_SUGGEST[s.id] && (
                <ModelRows
                  cli={s.id}
                  cfg={cfg}
                  found={s.found}
                  onChange={(patch) => update(s.id, patch)}
                />
              )}

              <div className="cli-test">
                <button className="btn" disabled={!s.found || t === "running"} onClick={() => runTest(s.id)}>
                  {t === "running" ? tr("set.waiting") : tr("set.test")}
                </button>
                <span className="muted">{tr("set.testDesc")}</span>
              </div>
              {(["heavy", "light"] as const).map((w) => {
                const r = tests[s.id + ":" + w];
                return r && r !== "running" ? (
                  <pre key={w} className={"test-out " + ("error" in r || !r.ok ? "bad" : "ok")}>
                    {tr(w === "light" ? "model.light" : "model.heavy")} ·{" "}
                    {"error" in r
                      ? r.error
                      : `${r.ok ? tr("set.ok") : tr("set.fail")} · ${
                          r.startup != null
                            ? tr("set.timing", { s: r.seconds.toFixed(1), a: r.startup.toFixed(1), b: Math.max(0, r.seconds - r.startup).toFixed(1) })
                            : tr("common.seconds", { s: r.seconds.toFixed(1) })
                        }\n${r.output || tr("set.noOutput")}`}
                  </pre>
                ) : null;
              })}
            </section>
          );
        })}
        </>}
        </div>
        </div>
      </div>
    </div>
  );
}

type TestState = TestResult | "running" | { error: string };

/** Codex 가 알려 준 모델 목록을 잠깐 기억해 둔다(설정 창을 다시 열 때 바로 보이게). */
const CODEX_LIST_KEY = "paperroom.codexModels";
function cachedCodexList(): ModelInfo[] | null {
  try {
    return JSON.parse(localStorage.getItem(CODEX_LIST_KEY) ?? "null");
  } catch {
    return null;
  }
}

/** CLI 하나의 모델 두 줄: 분석·사고용, 번역용. Claude 는 별칭 고르기, Codex 는 Codex 가 알려 준 목록 + 직접 입력. */
function ModelRows(props: {
  cli: string;
  cfg: CliSetting;
  found: boolean;
  onChange: (patch: Partial<CliSetting>) => void;
}) {
  const { cli, cfg, found } = props;
  const [list, setList] = useState<ModelInfo[] | null>(() => (cli === "codex" ? cachedCodexList() : null));
  const [loading, setLoading] = useState(false);
  const [listErr, setListErr] = useState<string | null>(null);
  const [custom, setCustom] = useState<Record<Weight, boolean>>({ light: false, heavy: false });

  async function refresh() {
    setLoading(true);
    setListErr(null);
    try {
      const l = await invoke<ModelInfo[]>("codex_models", { path: cfg.path ?? "" });
      if (!l.length) throw new Error(tr("model.listEmpty"));
      setList(l);
      localStorage.setItem(CODEX_LIST_KEY, JSON.stringify(l));
    } catch (e) {
      setListErr(String(e));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    if (cli === "codex" && found) refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cli, found]);

  // 고를 수 있는 값: [값, 보이는 이름]
  const choices: [string, string][] =
    cli === "codex" && list
      ? list.map((m) => [m.id, (m.name && m.name !== m.id ? `${m.id} · ${m.name}` : m.id) + (m.is_default ? ` · ${tr("model.recommended")}` : "")] as [string, string])
      : MODEL_SUGGEST[cli].map(([v, k]) => [v, `${v} · ${tr(k as Key)}`] as [string, string]);

  return (
    <>
      {(["heavy", "light"] as const).map((w) => {
        const val = (w === "heavy" ? (cfg.model ?? "") : (cfg.light_model ?? LIGHT_DEFAULT[cli] ?? "")).trim();
        const set = (v: string) => props.onChange(w === "heavy" ? { model: v } : { light_model: v });
        const known = val === "" || choices.some(([v]) => v === val);
        const typing = cli === "codex" && (custom[w] || !known);
        return (
          <div className="cli-field" key={w}>
            <span className="muted model-label" title={tr(w === "light" ? "model.lightTitle" : "model.heavyTitle")}>
              {tr(w === "light" ? "model.light" : "model.heavy")}
            </span>
            {typing ? (
              <input
                className="search"
                autoFocus={custom[w]}
                placeholder={tr("model.typeId")}
                value={val}
                onChange={(e) => set(e.target.value)}
              />
            ) : (
              <select
                value={val}
                onChange={(e) => {
                  if (e.target.value === "__custom__") setCustom((c) => ({ ...c, [w]: true }));
                  else set(e.target.value);
                }}
              >
                <option value="">
                  {tr("model.cliDefault")}
                </option>
                {!known && <option value={val}>{val}</option>}
                {choices.map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
                {cli === "codex" && <option value={"__custom__"}>{tr("model.custom")}</option>}
              </select>
            )}
            {typing && (
              <button
                className="btn"
                onClick={() => {
                  setCustom((c) => ({ ...c, [w]: false }));
                  if (!known) set("");
                }}
                title={tr("model.backToList")}
              >
                {tr("model.list")}
              </button>
            )}
          </div>
        );
      })}
      <div className="cli-hint">
        {tr(cli === "claude" ? "model.hintClaude" : "model.hintCodex")}
        {cli === "codex" && (
          <>
            {" "}
            <button className="link" disabled={loading || !found} onClick={refresh}>
              {loading ? tr("model.loading") : tr("model.refresh")}
            </button>
          </>
        )}
      </div>
      {cli === "codex" && listErr && <div className="cli-hint warn">{tr("model.listFail")} {listErr.slice(0, 200)}</div>}
    </>
  );
}

const SECTIONS: { id: string; label: Key; soon?: boolean }[] = [
  { id: "ai", label: "set.sec.ai" },
  { id: "task", label: "app.tabTasks" },
  { id: "version", label: "ver.title" },
  { id: "view", label: "set.sec.view" },
  { id: "newdoc", label: "set.sec.newdoc" },
  { id: "tags", label: "set.sec.tags" },
  { id: "voice", label: "set.sec.voice" },
  { id: "about", label: "set.sec.about" },
];

function Row(props: { label: string; desc?: string; children: React.ReactNode }) {
  return (
    <div className="opt-row">
      <div className="opt-label">
        <div>{props.label}</div>
        {props.desc && <div className="muted small">{props.desc}</div>}
      </div>
      <div className="opt-ctrl">{props.children}</div>
    </div>
  );
}

function Toggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="switch">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
      <span />
    </label>
  );
}

function OtherSection({
  id,
  settings,
  onChange,
}: {
  id: string;
  settings: AppSettings;
  onChange: (s: AppSettings) => void;
}) {
  const o = opts(settings);
  const set = <K extends keyof Options>(k: K, v: Options[K]) => onChange({ ...settings, [k]: v });
  const num = (k: keyof Options, min: number, max: number) => (
    <input
      type="number"
      className="num"
      min={min}
      max={max}
      value={o[k] as number}
      onChange={(e) => {
        const v = Math.round(Number(e.target.value));
        if (!Number.isNaN(v)) set(k, Math.min(max, Math.max(min, v)) as never);
      }}
    />
  );

  if (id === "task")
    return (
      <>
        <h3 className="opt-title">{tr("app.tabTasks")}</h3>
        <Row label={tr("set.planFirst")} desc={tr("set.planFirstDesc")}>
          <Toggle value={o.require_plan} onChange={(v) => set("require_plan", v)} />
        </Row>
        <Row label={tr("set.webDefault")} desc={tr("set.webDefaultDesc")}>
          <Toggle value={o.web_default} onChange={(v) => set("web_default", v)} />
        </Row>
        <Row label={tr("set.branch")} desc={tr("set.branchDesc")}>
          <Toggle value={o.branch_suggest} onChange={(v) => set("branch_suggest", v)} />
        </Row>
        <Row label={tr("set.threshold")} desc={tr("set.thresholdDesc")}>
          {num("branch_threshold", 5, 100)} <span className="muted small">{tr("set.percentOrMore")}</span>
        </Row>
      </>
    );
  if (id === "version")
    return (
      <>
        <h3 className="opt-title">{tr("ver.title")}</h3>
        <Row label={tr("set.maxVersions")} desc={tr("set.maxVersionsDesc")}>
          {num("max_versions", 5, 1000)}
        </Row>
        <Row label={tr("set.location")} desc={tr("set.locationDesc")}>
          <code>.paperroom/versions</code>
        </Row>
      </>
    );
  if (id === "view")
    return (
      <>
        <h3 className="opt-title">{tr("set.sec.view")}</h3>
        <Row label={tr("set.uiLang")} desc={tr("set.uiLangDesc")}>
          <select value={o.ui_lang} onChange={(e) => set("ui_lang", e.target.value)}>
            <option value="system">{tr("set.uiLangSystem", { lang: LANGS.find((l) => l.code === resolveLang("system"))?.native ?? "English" })}</option>
            {LANGS.map((l) => (
              <option key={l.code} value={l.code}>
                {l.native}
              </option>
            ))}
          </select>
        </Row>
        <Row label={tr("set.aiLang")} desc={tr("set.aiLangDesc")}>
          <select value={o.ai_lang} onChange={(e) => set("ai_lang", e.target.value)}>
            <option value="ui">{tr("set.aiLangUi")}</option>
            <option value="doc">{tr("set.aiLangDoc")}</option>
            {LANGS.map((l) => (
              <option key={l.code} value={l.code}>
                {l.native}
              </option>
            ))}
          </select>
        </Row>
        <Row label={tr("set.theme")}>
          <select value={o.theme} onChange={(e) => set("theme", e.target.value as Options["theme"])}>
            <option value="system">{tr("set.themeSystem")}</option>
            <option value="light">{tr("set.themeLight")}</option>
            <option value="dark">{tr("set.themeDark")}</option>
          </select>
        </Row>
        <Row label={tr("set.fontSize")}>
          {num("font_size", 12, 22)} <span className="muted small">px</span>
        </Row>
        <Row label={tr("set.newWindow")} desc={tr("set.newWindowDesc")}>
          <Toggle value={o.open_new_window} onChange={(v) => set("open_new_window", v)} />
        </Row>
        <Row label={tr("set.recent")} desc={tr("set.recentDesc")}>
          <Toggle value={o.recent_enabled} onChange={(v) => set("recent_enabled", v)} />
        </Row>
        <Row label={tr("set.treeCounts")} desc={tr("set.treeCountsDesc")}>
          <Toggle value={o.tree_counts} onChange={(v) => set("tree_counts", v)} />
        </Row>
        <Row label={tr("set.fmOpen")}>
          <Toggle value={o.show_frontmatter} onChange={(v) => set("show_frontmatter", v)} />
        </Row>
      </>
    );
  if (id === "about") return <About />;
  if (id === "voice") return <VoiceSettings settings={settings} onChange={onChange} onError={(e) => alert(e)} />;
  if (id === "newdoc")
    return (
      <>
        <h3 className="opt-title">{tr("set.sec.newdoc")}</h3>
        <p className="modal-desc">{tr("set.newdocDesc")}</p>
        <Row label={tr("set.rWeb")} desc={tr("set.rWebDesc")}>
          <Toggle value={o.research_web_default} onChange={(v) => set("research_web_default", v)} />
        </Row>
        <Row label={tr("set.rMax")} desc={tr("set.rMaxDesc")}>
          {num("research_max_docs", 1, 10)}
        </Row>
        <Row label={tr("set.autoIndex")} desc={tr("set.autoIndexDesc")}>
          <Toggle value={o.auto_index} onChange={(v) => set("auto_index", v)} />
        </Row>
        <Row label={tr("set.noteFm")} desc={tr("set.noteFmDesc")}>
          <Toggle value={o.note_frontmatter} onChange={(v) => set("note_frontmatter", v)} />
        </Row>
        <Row label={tr("set.naming")} desc={tr("set.namingDesc")}>
          <span className="muted small">{tr("vs.auto")}</span>
        </Row>
      </>
    );
  return (
    <>
      <h3 className="opt-title">{tr("set.sec.tags")}</h3>
      <Row label={tr("set.tagNew")} desc={tr("set.tagNewDesc")}>
        <Toggle value={o.tag_allow_new} onChange={(v) => set("tag_allow_new", v)} />
      </Row>
      <Row label={tr("set.tagDict")} desc={tr("set.tagDictDesc")}>
        <code>.paperroom/tags.json</code>
      </Row>
      <Row label={tr("set.graphTags")} desc={tr("set.graphTagsDesc")}>
        <Toggle value={o.graph_tags} onChange={(v) => set("graph_tags", v)} />
      </Row>
      <Row label={tr("set.graphIndex")} desc={tr("set.graphIndexDesc")}>
        <Toggle value={o.graph_index} onChange={(v) => set("graph_index", v)} />
      </Row>
    </>
  );
}

function About() {
  const [version, setVersion] = useState("");
  useEffect(() => {
    getVersion().then(setVersion).catch(() => {});
  }, []);
  return (
    <div className="about">
      <img src="/app-icon.png" alt="" />
      <h3>Paper Room</h3>
      <div className="muted">{tr("set.version", { v: version })}</div>
      <p>{tr("set.tagline")}</p>
      <p className="made-by">Made by Kelick - Directed by Human</p>
      <div className="muted small">© 2026 Kelick - Directed by Human</div>
      <div className="build-info muted small">
        {tr("set.build", { date: __BUILD_INFO__.date, commit: __BUILD_INFO__.commit })}
        {__BUILD_INFO__.dirty ? " " + tr("set.dirty") : ""}
      </div>
    </div>
  );
}