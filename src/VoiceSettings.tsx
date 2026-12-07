// 옵션 → 음성: 다듬기 켜기/끄기, 마이크, 단축키, 엔진(CPU/GPU), 모델 관리, 모델 비교.
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { opts, type Options } from "./lib/options";
import { newId } from "./lib/tasks";
import { kindLabel, startRecording, toWavBase64, type Recording, type VoiceKind } from "./lib/voice";
import { ModelDownload, runTranscribe, termsOf, type ModelStatus, type VoiceStatus } from "./Voice";
import type { AppSettings } from "./Settings";
import { t } from "./i18n";

const CLI_LABEL: Record<string, string> = { claude: "Claude Code", codex: "Codex CLI" };
/** 받아쓰기 언어(whisper 코드) */
const VOICE_LANGS: [string, string][] = [["en", "English"], ["ko", "한국어"], ["ja", "日本語"], ["zh", "中文"], ["es", "Español"], ["de", "Deutsch"], ["fr", "Français"], ["pt", "Português"]];

export default function VoiceSettings({ settings, onChange, onError }: { settings: AppSettings; onChange: (s: AppSettings) => void; onError: (e: string) => void }) {
  const o = opts(settings);
  const set = <K extends keyof Options>(k: K, v: Options[K]) => onChange({ ...settings, [k]: v });
  const [st, setSt] = useState<VoiceStatus | null>(null);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [dl, setDl] = useState<ModelStatus | null>(null);
  const [cuda, setCuda] = useState<{ job: string; received: number; total: number } | null>(null);
  const reload = () => invoke<VoiceStatus>("voice_status").then(setSt).catch((e) => onError(String(e)));

  useEffect(() => {
    reload();
    listMics(false);
    const un = listen<{ key: string; received: number; total: number }>("voice-download", (e) => {
      if (e.payload.key === "cuda") setCuda((c) => (c ? { ...c, received: e.payload.received, total: e.payload.total } : c));
    });
    return () => {
      un.then((f) => f());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function listMics(ask: boolean) {
    try {
      if (ask) {
        const s = await navigator.mediaDevices.getUserMedia({ audio: true });
        s.getTracks().forEach((t) => t.stop());
      }
      const d = await navigator.mediaDevices.enumerateDevices();
      setMics(d.filter((x) => x.kind === "audioinput"));
    } catch (e) {
      onError(t("vs.err.micList") + " " + String(e));
    }
  }

  async function getCuda() {
    const job = newId();
    setCuda({ job, received: 0, total: (st?.cuda_zip_mb ?? 440) * 1048576 });
    try {
      await invoke("download_cuda_engine", { jobId: job });
    } catch (e) {
      onError(String(e));
    }
    setCuda(null);
    reload();
  }

  async function addFile() {
    const p = await open({ multiple: false, directory: false, title: t("vs.pickModelTitle"), filters: [{ name: t("vs.ggmlModel"), extensions: ["bin"] }] });
    if (typeof p !== "string") return;
    try {
      const id = await invoke<string>("add_model_file", { path: p });
      await reload();
      set("voice_model", id);
    } catch (e) {
      onError(String(e));
    }
  }

  const Row = (p: { label: string; desc?: string; children: React.ReactNode }) => (
    <div className="opt-row">
      <div className="opt-label">
        <div>{p.label}</div>
        {p.desc && <div className="muted small">{p.desc}</div>}
      </div>
      <div className="opt-ctrl">{p.children}</div>
    </div>
  );
  const Toggle = ({ k }: { k: keyof Options }) => (
    <label className="switch">
      <input type="checkbox" checked={o[k] as boolean} onChange={(e) => set(k, e.target.checked as never)} />
      <span />
    </label>
  );
  const pk: Record<VoiceKind, keyof Options> = { doc: "voice_polish_doc", instruction: "voice_polish_instruction", comment: "voice_polish_comment", question: "voice_polish_question" };

  return (
    <>
      <h3 className="opt-title">{t("vs.title")}</h3>
      <p className="modal-desc">
        {t("vs.desc")} {t("vs.hotkey")} <b>Ctrl+Shift+Space</b> {t("vs.hotkeyWhen")}
      </p>

      <div className="task-scope" style={{ marginTop: 10 }}>
        {t("vs.polish")} · {CLI_LABEL[settings.default_cli] ?? settings.default_cli}
      </div>
      <p className="muted small" style={{ margin: "2px 0 4px" }}>
        {t("vs.polishDesc")}
      </p>
      {(Object.keys(pk) as VoiceKind[]).map((k) => (
        <Row key={k} label={kindLabel(k)}>
          <Toggle k={pk[k]} />
        </Row>
      ))}

      <Row label={t("vs.mic")} desc={t("vs.micDesc")}>
        <select value={o.voice_mic} onChange={(e) => set("voice_mic", e.target.value)}>
          <option value="">{t("vs.micDefault")}</option>
          {mics.map((m) => (
            <option key={m.deviceId} value={m.deviceId}>
              {m.label || t("vs.micUnnamed")}
            </option>
          ))}
        </select>
        <button className="btn small" onClick={() => listMics(true)}>
          {t("vs.refresh")}
        </button>
      </Row>
      <Row label={t("vs.maxLen")}>
        <input
          type="number"
          className="num"
          min={10}
          max={900}
          value={o.voice_max_sec}
          onChange={(e) => set("voice_max_sec", Math.min(900, Math.max(10, Math.round(Number(e.target.value) || 300))))}
        />{" "}
        <span className="muted small">{t("vs.sec")}</span>
      </Row>
      <Row label={t("vs.terms")} desc={t("vs.termsDesc")}>
        <textarea className="note" rows={2} style={{ width: 280 }} value={o.voice_terms} onChange={(e) => set("voice_terms", e.target.value)} placeholder={t("vs.termsPh")} />
      </Row>
      <Row label={t("vs.lang")} desc={t("vs.langDesc")}>
        <select value={o.voice_lang} onChange={(e) => set("voice_lang", e.target.value)}>
          <option value="ui">{t("vs.langUi")}</option>
          <option value="auto">{t("vs.langAuto")}</option>
          {VOICE_LANGS.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
      </Row>

      <div className="task-scope" style={{ marginTop: 16 }}>
        {t("vs.engineTitle")}
      </div>
      <Row label={t("vs.engine")} desc={t("vs.engineDesc")}>
        <select value={o.voice_engine} onChange={(e) => set("voice_engine", e.target.value)}>
          <option value="auto">{t("vs.auto")}</option>
          <option value="cpu">CPU</option>
          <option value="cuda" disabled={!st?.cuda_engine}>
            GPU (NVIDIA CUDA)
          </option>
        </select>
      </Row>
      <Row
        label={t("vs.gpu")}
        desc={st ? (st.nvidia ? t("vs.gpuFound", { mb: st.cuda_zip_mb }) : t("vs.gpuNone")) : ""}
      >
        {cuda ? (
          <>
            <span className="muted small">{Math.floor((cuda.received / (cuda.total || 1)) * 100)}%</span>
            <button className="btn small" onClick={() => invoke("cancel_ai", { jobId: cuda.job })}>
              {t("common.cancel")}
            </button>
          </>
        ) : st?.cuda_engine ? (
          <>
            <span className="badge ok">{t("vs.installed")}</span>
            <button className="btn small" onClick={() => invoke("delete_cuda_engine").then(reload).catch((e) => onError(String(e)))}>
              {t("common.delete")}
            </button>
          </>
        ) : (
          <button className="btn small" disabled={!st?.nvidia} onClick={getCuda}>
            {t("common.download")}
          </button>
        )}
      </Row>

      <div className="task-scope" style={{ marginTop: 16 }}>
        {t("vs.models")}
      </div>
      <div className="model-list">
        {st?.models.map((m) => (
          <div key={m.id} className={"model-row" + (o.voice_model === m.id ? " on" : "")}>
            <div className="model-main">
              <div>
                <b>{m.name}</b> {o.voice_model === m.id && <span className="chip">{t("vs.default")}</span>}
              </div>
              <div className="muted small">
                {t("voice.dl.size", { mb: m.size_mb })} · {m.license} · {m.note}
                {m.url && (
                  <>
                    {" · "}
                    <a className="link" onClick={() => openUrl(m.url.replace("/resolve/main/" + m.file, ""))}>
                      {t("vs.source")}
                    </a>
                  </>
                )}
              </div>
            </div>
            <div className="opt-ctrl">
              {m.installed ? (
                <>
                  {o.voice_model !== m.id && (
                    <button className="btn small" onClick={() => set("voice_model", m.id)}>
                      {t("vs.makeDefault")}
                    </button>
                  )}
                  <button className="btn small" onClick={() => invoke("delete_model", { id: m.id }).then(reload).catch((e) => onError(String(e)))}>
                    {t("common.delete")}
                  </button>
                </>
              ) : (
                <button className="btn small" onClick={() => setDl(m)}>
                  {t("common.download")}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
      <button className="link" onClick={addFile} style={{ marginTop: 6 }}>
        + {t("vs.addFile")}
      </button>

      <ModelCompare options={o} models={(st?.models ?? []).filter((m) => m.installed)} onPick={(id) => set("voice_model", id)} onError={onError} />

      {dl && (
        <ModelDownload
          model={dl}
          auto
          onDone={() => {
            setDl(null);
            reload();
          }}
          onError={onError}
        />
      )}
    </>
  );
}

/** 샘플을 한 번 녹음해서, 받아 둔 모델들로 받아쓴 결과와 걸린 시간을 나란히 본다. */
function ModelCompare(props: { options: Options; models: ModelStatus[]; onPick: (id: string) => void; onError: (e: string) => void }) {
  const [rec, setRec] = useState<Recording | null>(null);
  const [wav, setWav] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, { text?: string; seconds?: number; running?: boolean; error?: string }>>({});
  const startedAt = useRef(0);
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    if (!rec) return;
    const t = setInterval(() => setSecs(Math.floor((Date.now() - startedAt.current) / 1000)), 200);
    return () => clearInterval(t);
  }, [rec]);

  async function toggle() {
    if (rec) {
      const s = await rec.stop();
      setRec(null);
      setWav(toWavBase64(s));
      setResults({});
      return;
    }
    try {
      const r = await startRecording(props.options.voice_mic || undefined);
      startedAt.current = Date.now();
      setSecs(0);
      setRec(r);
    } catch (e) {
      props.onError(t("vs.err.mic") + " " + String(e));
    }
  }

  async function compare() {
    if (!wav) return;
    const terms = termsOf({ options: props.options, extraTerms: [] });
    for (const m of props.models) {
      setResults((r) => ({ ...r, [m.id]: { running: true } }));
      try {
        const t = await runTranscribe(wav, m.id, props.options, terms);
        setResults((r) => ({ ...r, [m.id]: { text: t.text, seconds: t.seconds } }));
      } catch (e) {
        setResults((r) => ({ ...r, [m.id]: { error: String(e) } }));
      }
    }
  }

  return (
    <div className="compare-box">
      <div className="task-scope">{t("vs.compare")}</div>
      <p className="muted small" style={{ margin: "2px 0 8px" }}>
        {t("vs.compareDesc")}
      </p>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <button className={"btn small" + (rec ? " primary" : "")} onClick={toggle}>
          {rec ? `● ${t("vs.stopRec")} (${t("common.seconds", { s: secs })})` : wav ? "🎤 " + t("vs.reRecord") : "🎤 " + t("vs.recordSample")}
        </button>
        <button className="btn small" disabled={!wav || props.models.length === 0} onClick={compare}>
          {t("vs.compareWith", { n: props.models.length })}
        </button>
      </div>
      {props.models.map((m) => {
        const r = results[m.id];
        if (!r) return null;
        return (
          <div key={m.id} className="compare-row">
            <div className="compare-head">
              <b>{m.name}</b>
              <span className="muted small">{r.running ? t("voice.transcribing") : r.seconds !== undefined ? t("common.seconds", { s: r.seconds.toFixed(1) }) : ""}</span>
              {r.text && (
                <button className="btn small" onClick={() => props.onPick(m.id)}>
                  {t("vs.pickThis")}
                </button>
              )}
            </div>
            <div className="compare-text">{r.error ?? r.text ?? ""}</div>
          </div>
        );
      })}
    </div>
  );
}
