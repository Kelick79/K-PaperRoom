// 🎤 음성 입력 버튼과, 앱 전체가 함께 쓰는 음성 상태(모델 내려받기 창 포함).
import { aiArgs } from "./lib/models";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { newId } from "./lib/tasks";
import { baseTerms, insertIntoField, kindLabel, voiceLangCode, voiceLangName, parsePolish, polishPrompt, startRecording, toWavBase64, type Recording, type VoiceKind } from "./lib/voice";
import type { AppSettings } from "./Settings";
import type { Options } from "./lib/options";
import Icon from "./Icon";
import { t } from "./i18n";

export interface ModelStatus {
  id: string;
  name: string;
  file: string;
  size_mb: number;
  license: string;
  note: string;
  url: string;
  installed: boolean;
  custom: boolean;
}
export interface VoiceStatus {
  cpu_engine: boolean;
  cuda_engine: boolean;
  nvidia: boolean;
  cuda_zip_mb: number;
  models: ModelStatus[];
}
interface Transcript {
  text: string;
  seconds: number;
  engine: string;
  model: string;
}
interface AiResult {
  ok: boolean;
  output: string;
  log: string;
  seconds: number;
  cancelled: boolean;
}

interface VoiceCtx {
  settings: AppSettings;
  options: Options;
  /** 폴더 태그 등 추가 용어 */
  extraTerms: string[];
  onError: (e: string) => void;
  /** 모델이 없으면 내려받기 창을 띄우고, 준비되면 true */
  ensureModel: () => Promise<boolean>;
}
const Ctx = createContext<VoiceCtx | null>(null);

export function termsOf(c: { options: Options; extraTerms: string[] }): string {
  const user = c.options.voice_terms.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
  return [...new Set([...baseTerms(voiceLangCode(c.options.voice_lang)), ...user, ...c.extraTerms])].slice(0, 60).join(", ");
}

/** 받아쓰기 한 번 (모델 비교에서도 쓴다) */
export async function runTranscribe(wavB64: string, model: string, options: Options, terms: string, jobId = newId()): Promise<Transcript> {
  return invoke<Transcript>("transcribe", { wavBase64: wavB64, model, engine: options.voice_engine, lang: voiceLangCode(options.voice_lang), prompt: terms, jobId });
}

export function VoiceProvider(props: { settings: AppSettings; options: Options; extraTerms: string[]; onError: (e: string) => void; children: React.ReactNode }) {
  const [dialog, setDialog] = useState<{ model: ModelStatus; resolve: (ok: boolean) => void } | null>(null);
  const ensureModel = useCallback(async () => {
    const st = await invoke<VoiceStatus>("voice_status");
    const m = st.models.find((x) => x.id === props.options.voice_model) ?? st.models[0];
    if (m.installed) return true;
    return new Promise<boolean>((resolve) => setDialog({ model: m, resolve }));
  }, [props.options.voice_model]);
  return (
    <Ctx.Provider value={{ settings: props.settings, options: props.options, extraTerms: props.extraTerms, onError: props.onError, ensureModel }}>
      {props.children}
      {dialog && (
        <ModelDownload
          model={dialog.model}
          onDone={(ok) => {
            dialog.resolve(ok);
            setDialog(null);
          }}
          onError={props.onError}
        />
      )}
    </Ctx.Provider>
  );
}

/** 모델 내려받기 창 (처음 쓸 때, 옵션에서도 씀) */
export function ModelDownload(props: { model: ModelStatus; onDone: (ok: boolean) => void; onError: (e: string) => void; auto?: boolean }) {
  const [prog, setProg] = useState<{ received: number; total: number } | null>(null);
  const job = useRef<string | null>(null);
  useEffect(() => {
    const un = listen<{ key: string; received: number; total: number }>("voice-download", (e) => {
      if (e.payload.key === props.model.id) setProg({ received: e.payload.received, total: e.payload.total });
    });
    return () => {
      un.then((f) => f());
    };
  }, [props.model.id]);
  async function start() {
    job.current = newId();
    setProg({ received: 0, total: props.model.size_mb * 1048576 });
    try {
      await invoke("download_model", { id: props.model.id, jobId: job.current });
      props.onDone(true);
    } catch (e) {
      props.onError(String(e));
      props.onDone(false);
    }
  }
  useEffect(() => {
    if (props.auto) start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const pct = prog && prog.total ? Math.floor((prog.received / prog.total) * 100) : 0;
  return (
    <div className="modal-back" style={{ zIndex: 80 }}>
      <div className="modal">
        <div className="modal-head">
          <h2>🎤 {t("voice.dl.title")}</h2>
        </div>
        <p className="modal-desc">
          {t("voice.dl.desc")}
          <br />
          <b>{props.model.name}</b> · {t("voice.dl.size", { mb: props.model.size_mb })} · {props.model.license}
        </p>
        {prog ? (
          <>
            <div className="progress">
              <div style={{ width: pct + "%" }} />
            </div>
            <div className="muted small">
              {(prog.received / 1048576).toFixed(0)} / {(prog.total / 1048576).toFixed(0)}MB ({pct}%)
            </div>
          </>
        ) : null}
        <div className="modal-foot">
          <span style={{ flex: 1 }} />
          {prog ? (
            <button className="btn" onClick={() => job.current && invoke("cancel_ai", { jobId: job.current })}>
              {t("common.cancel")}
            </button>
          ) : (
            <>
              <button className="btn" onClick={() => props.onDone(false)}>
                {t("common.later")}
              </button>
              <button className="btn primary" onClick={start}>
                {t("common.download")}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

type Phase = "idle" | "recording" | "transcribing" | "polishing" | "compare";

/**
 * 🎤 버튼. target 으로 넣을 입력 칸을 준다. 누르면 녹음, 다시 누르면 받아쓰기 → (켜져 있으면) 다듬기 → 넣기.
 * Ctrl+Shift+Space: 이 버튼이 붙은 칸에 포커스가 있으면 같은 동작.
 */
export function MicButton(props: { target: () => HTMLTextAreaElement | HTMLInputElement | null; kind: VoiceKind; disabled?: boolean; compact?: boolean }) {
  const c = useContext(Ctx);
  const [phase, setPhase] = useState<Phase>("idle");
  const [secs, setSecs] = useState(0);
  const [level, setLevel] = useState(0);
  const [cmp, setCmp] = useState<{ raw: string; polished: string } | null>(null);
  const rec = useRef<Recording | null>(null);
  const job = useRef<string | null>(null);
  const started = useRef(0);
  const savedField = useRef<HTMLTextAreaElement | HTMLInputElement | null>(null);

  useEffect(() => {
    if (phase !== "recording") return;
    const t = setInterval(() => {
      const s = Math.floor((Date.now() - started.current) / 1000);
      setSecs(s);
      setLevel(rec.current?.level() ?? 0);
      if (c && s >= c.options.voice_max_sec) stop();
    }, 120);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // 단축키
  useEffect(() => {
    const on = () => {
      const t = props.target();
      if (t && document.activeElement === t) toggle();
    };
    window.addEventListener("paperroom-voice-hotkey", on);
    return () => window.removeEventListener("paperroom-voice-hotkey", on);
  });

  if (!c) return null;
  const ctx = c;

  async function toggle() {
    if (phase === "idle") return start();
    if (phase === "recording") return stop();
    if (phase === "transcribing" || phase === "polishing") {
      if (job.current) invoke("cancel_ai", { jobId: job.current });
    }
  }

  async function start() {
    savedField.current = props.target();
    if (!(await ctx.ensureModel())) return;
    try {
      rec.current = await startRecording(ctx.options.voice_mic || undefined);
      started.current = Date.now();
      setSecs(0);
      setPhase("recording");
    } catch (e) {
      ctx.onError(t("voice.err.mic") + " " + String(e));
    }
  }

  async function stop() {
    const r = rec.current;
    rec.current = null;
    if (!r) return;
    const samples = await r.stop();
    if (samples.length < 16000 * 0.3) {
      setPhase("idle");
      ctx.onError(t("voice.err.silent"));
      return;
    }
    setPhase("transcribing");
    const terms = termsOf(ctx);
    try {
      job.current = newId();
      const tr = await runTranscribe(toWavBase64(samples), ctx.options.voice_model, ctx.options, terms, job.current);
      const raw = tr.text.trim();
      if (!raw) {
        setPhase("idle");
        ctx.onError(t("voice.err.nothing"));
        return;
      }
      if (!polishOn()) return insert(raw);
      setPhase("polishing");
      const cli = ctx.settings.default_cli;
      job.current = newId();
      const res = await invoke<AiResult>("run_ai", {
        jobId: job.current,
        ...aiArgs(ctx.settings, cli, "light"),
        prompt: polishPrompt(raw, props.kind, terms, voiceLangName(voiceLangCode(ctx.options.voice_lang))),
        web: false,
      }).catch((e) => ({ ok: false, output: "", log: String(e), seconds: 0, cancelled: false }) as AiResult);
      if (res.cancelled) return insert(raw);
      const polished = res.ok ? parsePolish(res.output) : null;
      if (!polished) {
        ctx.onError(t("voice.err.polish"));
        return insert(raw);
      }
      if (polished === raw) return insert(raw);
      setCmp({ raw, polished });
      setPhase("compare");
    } catch (e) {
      setPhase("idle");
      if (!String(e).includes("__cancelled__")) ctx.onError(String(e));
    }
  }

  function polishOn(): boolean {
    const o = ctx.options;
    const on = { doc: o.voice_polish_doc, instruction: o.voice_polish_instruction, comment: o.voice_polish_comment, question: o.voice_polish_question }[props.kind];
    return on && !!ctx.settings.clis[ctx.settings.default_cli]?.enabled;
  }

  function insert(text: string) {
    const el = savedField.current ?? props.target();
    if (el) insertIntoField(el, text);
    setCmp(null);
    setPhase("idle");
  }

  const label =
    phase === "recording"
      ? `● ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`
      : phase === "transcribing"
        ? t("voice.transcribing")
        : phase === "polishing"
          ? t("voice.polishing")
          : props.compact
            ? ""
            : t("voice.speak");

  return (
    <span className="mic-wrap">
      <button
        type="button"
        className={"mic-btn " + phase}
        disabled={props.disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={toggle}
        title={
          phase === "recording"
            ? t("voice.stopTitle") + " (Ctrl+Shift+Space)"
            : `${t("voice.inputTitle")} · ${kindLabel(props.kind)} · ${polishOn() ? t("voice.polishOn") : t("voice.polishOff")} (Ctrl+Shift+Space)`
        }
      >
        {phase === "idle" && <Icon name="mic" size={14} />}
        {label}
        {phase === "recording" && <span className="mic-level" style={{ width: Math.round(level * 28) + 2 }} />}
      </button>
      {phase === "recording" && (
        <button
          type="button"
          className="link small"
          onClick={() => {
            rec.current?.cancel();
            rec.current = null;
            setPhase("idle");
          }}
        >
          {t("common.cancel")}
        </button>
      )}
      {phase === "compare" && cmp && (
        <div className="mic-compare">
          <div className="mic-col">
            <div className="task-scope">{t("voice.raw")}</div>
            <div className="mic-text">{cmp.raw}</div>
            <button className="btn small" onClick={() => insert(cmp.raw)}>
              {t("voice.insertRaw")}
            </button>
          </div>
          <div className="mic-col">
            <div className="task-scope">{t("voice.polished")}</div>
            <div className="mic-text">{cmp.polished}</div>
            <button className="btn small primary" onClick={() => insert(cmp.polished)}>
              {t("voice.insertPolished")}
            </button>
          </div>
          <button className="link small" onClick={() => (setCmp(null), setPhase("idle"))}>
            {t("common.quit")}
          </button>
        </div>
      )}
    </span>
  );
}
