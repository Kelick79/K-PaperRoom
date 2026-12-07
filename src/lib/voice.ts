// 음성 입력 공통 도구: 녹음(16kHz 모노), WAV 만들기, 입력 칸에 글 넣기, 다듬기 프롬프트.
import { t, getLang, type Key } from "../i18n";

export type VoiceKind = "doc" | "instruction" | "comment" | "question";

export function kindLabel(k: VoiceKind): string {
  return k === "question" ? "💡 " + t("voice.kind.question") : t(`voice.kind.${k}` as Key);
}

/** 옵션 voice_lang("ui" = 화면 언어, "auto" = 자동 감지, 그 밖은 whisper 언어 코드)을 whisper 에 줄 코드로 */
export function voiceLangCode(setting: string): string {
  if (setting && setting !== "ui") return setting;
  const l = getLang();
  return l === "zh-CN" ? "zh" : l === "pt-BR" ? "pt" : l;
}

/** whisper 언어 코드 → AI 에게 알려 줄 언어 이름. 자동 감지면 null. */
export function voiceLangName(code: string): string | null {
  const map: Record<string, string> = { en: "English", ko: "Korean", ja: "Japanese", zh: "Chinese", es: "Spanish", de: "German", fr: "French", pt: "Portuguese" };
  return map[code] ?? null;
}

const WORKLET = `
class Rec extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor("paperroom-rec", Rec);
`;

export interface Recording {
  stop: () => Promise<Float32Array>;
  cancel: () => void;
  /** 0~1 소리 크기 */
  level: () => number;
}

/** 마이크 녹음을 시작한다. deviceId 가 비면 기본 마이크. */
export async function startRecording(deviceId?: string): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { deviceId: deviceId ? { exact: deviceId } : undefined, channelCount: 1, echoCancellation: true, noiseSuppression: true },
  });
  const ctx = new AudioContext({ sampleRate: 16000 });
  const url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
  await ctx.audioWorklet.addModule(url);
  URL.revokeObjectURL(url);
  const src = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, "paperroom-rec");
  const chunks: Float32Array[] = [];
  let lvl = 0;
  node.port.onmessage = (e) => {
    const d = e.data as Float32Array;
    chunks.push(d);
    let s = 0;
    for (let i = 0; i < d.length; i++) s += d[i] * d[i];
    lvl = Math.min(1, Math.sqrt(s / d.length) * 6);
  };
  src.connect(node);
  const close = () => {
    try {
      src.disconnect();
      node.disconnect();
    } catch {}
    stream.getTracks().forEach((t) => t.stop());
    ctx.close().catch(() => {});
  };
  return {
    level: () => lvl,
    cancel: close,
    stop: async () => {
      close();
      const len = chunks.reduce((n, c) => n + c.length, 0);
      const all = new Float32Array(len);
      let o = 0;
      for (const c of chunks) {
        all.set(c, o);
        o += c.length;
      }
      return trimSilence(all);
    },
  };
}

/** 앞뒤 무음을 잘라 낸다(받아쓰기 환각 줄이기). 앞뒤 0.2초는 남긴다. */
function trimSilence(a: Float32Array, rate = 16000): Float32Array {
  const win = Math.floor(rate * 0.05);
  const th = 0.01;
  const loud = (i: number) => {
    let s = 0;
    for (let k = i; k < Math.min(a.length, i + win); k++) s += a[k] * a[k];
    return Math.sqrt(s / win) > th;
  };
  let st = 0;
  while (st < a.length && !loud(st)) st += win;
  let en = a.length - win;
  while (en > st && !loud(en)) en -= win;
  const pad = Math.floor(rate * 0.2);
  return a.slice(Math.max(0, st - pad), Math.min(a.length, en + win + pad));
}

/** 16kHz 모노 PCM16 WAV 를 base64 로 */
export function toWavBase64(samples: Float32Array, rate = 16000): string {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF");
  v.setUint32(4, 36 + samples.length * 2, true);
  w(8, "WAVE");
  w(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  w(36, "data");
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** React 가 관리하는 textarea/input 에 커서 자리로 글을 넣는다(onChange 가 불리게). */
export function insertIntoField(el: HTMLTextAreaElement | HTMLInputElement, text: string) {
  const s = el.selectionStart ?? el.value.length;
  const e = el.selectionEnd ?? el.value.length;
  const before = el.value.slice(0, s);
  const sep = before && !/\s$/.test(before) ? " " : "";
  const next = before + sep + text + el.value.slice(e);
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, next);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  const pos = s + sep.length + text.length;
  el.focus();
  requestAnimationFrame(() => el.setSelectionRange(pos, pos));
}

export const POLISH_START = "<<<<<<<PAPERROOM_TEXT";
export const POLISH_END = "PAPERROOM_TEXT>>>>>>>";

export function polishPrompt(raw: string, kind: VoiceKind, terms: string, spoken: string | null): string {
  return `아래는 사용자가 ${spoken ? spoken + "(으)로 " : ""}말한 것을 음성 인식으로 받아쓴 글이다. 받아쓰기 오류만 고쳐라.
규칙:
- 띄어쓰기, 맞춤법, 문장부호, 잘못 들린 단어만 고친다. 뜻을 바꾸거나 내용을 더하거나 빼지 않는다.
- 업무 용어는 원래 표기로 쓴다(예: 클로드 → Claude). 용어 목록: ${terms || "(없음)"}
- 말투는 그대로 둔다. ${kind === "doc" ? "문서 본문이므로 문장을 매끄럽게 다듬어도 된다." : "짧은 지시나 메모이므로 짧게 둔다."}
- 말한 언어를 그대로 쓴다. 다른 언어로 옮기지 않는다.
- 파일을 읽거나 고치지 말고, 고친 글만 아래 표시 줄 사이에 넣는다.
${POLISH_START}
(고친 글)
${POLISH_END}

받아쓴 글:
${raw}`;
}

export function parsePolish(out: string): string | null {
  const s = out.indexOf(POLISH_START);
  const e = out.lastIndexOf(POLISH_END);
  if (s < 0 || e < s) return null;
  return out.slice(s + POLISH_START.length, e).replace(/\(고친 글\)/, "").trim() || null;
}

/** 받아쓰기 힌트로 줄 업무 용어: 기본 용어 + 사용자가 옵션에 적은 용어 + 폴더 태그 */
export function baseTerms(code: string): string[] {
  const base = ["Paper Room", "Claude", "Codex", "frontmatter", "PR"];
  return code === "ko" ? [...base, "마크다운", "코멘트"] : [...base, "Markdown"];
}
