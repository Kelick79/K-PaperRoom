// 화면 언어. 문구는 언어별 파일(locales/*.ts)에 모아 두고 t("키") 로 꺼낸다.
// - 기본: Windows 화면 언어를 따른다. 지원하지 않는 언어면 영어.
// - 옵션 → 보기 → 화면 언어에서 바꿀 수 있다(설정 값 ui_lang: "system" 또는 언어 코드).
// - 새 언어를 넣으려면: locales/<코드>.ts 를 en.ts 와 같은 키로 만들고 아래 LANGS·DICTS 에 한 줄씩 더한다.
import { useSyncExternalStore } from "react";
import en, { type Key } from "./locales/en";
import ko from "./locales/ko";
import ja from "./locales/ja";
import zhCN from "./locales/zh-CN";
import es from "./locales/es";
import de from "./locales/de";
import fr from "./locales/fr";
import ptBR from "./locales/pt-BR";
import { invoke } from "@tauri-apps/api/core";

export type { Key };
export type Lang = "en" | "ko" | "ja" | "zh-CN" | "es" | "de" | "fr" | "pt-BR";

/** 옵션 화면에 보이는 순서. native 는 그 언어로 쓴 이름, english 는 AI에게 알려 줄 이름. */
export const LANGS: { code: Lang; native: string; english: string }[] = [
  { code: "en", native: "English", english: "English" },
  { code: "ko", native: "한국어", english: "Korean" },
  { code: "ja", native: "日本語", english: "Japanese" },
  { code: "zh-CN", native: "简体中文", english: "Simplified Chinese" },
  { code: "es", native: "Español", english: "Spanish" },
  { code: "de", native: "Deutsch", english: "German" },
  { code: "fr", native: "Français", english: "French" },
  { code: "pt-BR", native: "Português (Brasil)", english: "Brazilian Portuguese" },
];

const DICTS: Record<Lang, Record<Key, string>> = { en, ko, ja, "zh-CN": zhCN, es, de, fr, "pt-BR": ptBR };

/** "ko-KR", "zh-Hans-CN", "pt_BR" 같은 OS 언어 태그를 지원 언어로 바꾼다. 지원하지 않으면 null. */
export function matchLocale(tag: string | null | undefined): Lang | null {
  if (!tag) return null;
  const t = tag.replace(/_/g, "-").toLowerCase();
  const [base] = t.split("-");
  if (base === "zh") {
    // 번체(대만·홍콩·마카오, Hant)는 지원하지 않는다 → 영어
    if (/-(hant|tw|hk|mo)\b/.test(t)) return null;
    return "zh-CN";
  }
  if (base === "pt") return "pt-BR";
  const hit = LANGS.find((l) => l.code === base);
  return hit ? hit.code : null;
}

let osLocale: string | null = typeof navigator !== "undefined" ? navigator.language : null;
let current: Lang = matchLocale(osLocale) ?? "en";
const listeners = new Set<() => void>();

/** Rust 가 알려 준 Windows 언어. navigator.language 보다 이것을 먼저 쓴다. */
export function setOsLocale(tag: string | null) {
  if (tag) osLocale = tag;
}

/** 설정 값(ui_lang)으로 실제 화면 언어를 정한다. */
export function resolveLang(setting: string | undefined): Lang {
  if (setting && setting !== "system") {
    const l = LANGS.find((x) => x.code === setting);
    if (l) return l.code;
  }
  return matchLocale(osLocale) ?? matchLocale(typeof navigator !== "undefined" ? navigator.language : null) ?? "en";
}

export function getLang(): Lang {
  return current;
}

export function setLang(l: Lang) {
  // Rust 쪽 오류 문구·색인 문서도 같은 언어로 쓰게 알려 준다.
  invoke("set_ui_lang", { lang: l }).catch(() => {});
  document.documentElement.lang = l;
  if (l === current) return;
  current = l;
  listeners.forEach((f) => f());
}

/** 화면 언어가 바뀌면 다시 그리게 한다. App 맨 위에서 한 번 부르면 아래 화면이 함께 다시 그려진다. */
export function useLang(): Lang {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => current,
  );
}

/** 문구 꺼내기. {name} 자리는 vars 로 채운다. 그 언어에 문구가 없으면 영어. */
export function t(key: Key, vars?: Record<string, string | number>): string {
  let s = DICTS[current][key] ?? en[key] ?? key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  return s;
}

/** 언어 코드 → AI에게 알려 줄 언어 이름 */
export function langName(l: Lang): string {
  return LANGS.find((x) => x.code === l)?.english ?? "English";
}

/** 날짜·시간 표시에 쓸 로캘 */
export function dateLocale(): string {
  return current;
}

// ---- AI 답·새 문서 언어 (옵션 ai_lang) ----
// "ui": 화면 언어, "doc": 대상 문서·질문의 언어에 맞춤, 그 밖은 언어 코드.
// 프롬프트 본문은 그대로 두고, 언어를 정하는 한 줄만 바꾼다. 기존 문서를 고칠 때는 그 문서의 언어를 그대로 둔다.
let aiLangSetting = "ui";
export function setAiLangSetting(s: string | undefined) {
  aiLangSetting = s || "ui";
}

/** AI가 쓸 언어. "doc"이면 null(문서·질문을 따름). */
export function aiLang(): Lang | null {
  if (aiLangSetting === "doc") return null;
  if (aiLangSetting === "ui") return current;
  return LANGS.find((l) => l.code === aiLangSetting)?.code ?? current;
}

/** 프롬프트에 넣을 언어 지시 한 줄. edit: 기존 문서를 고침 / create: 새 문서를 씀 / short: 짧은 답(태그 이유 등) */
export function aiLangDirective(kind: "edit" | "create" | "short"): string {
  const l = aiLang();
  if (!l) {
    if (kind === "edit") return "Language: write your plan and summary in the same language as the target document. Keep the document in its own language.";
    if (kind === "create") return "Language: write your answer and the new documents in the same language as the user's question.";
    return "Language: write any reasons in the same language as the target document.";
  }
  const name = langName(l);
  if (kind === "edit") return `Language: write your plan and summary in ${name}. Keep the document body in its original language unless an instruction asks to translate it.`;
  if (kind === "create") return `Language: write your answer and the new documents (titles, file names and body) in ${name}, unless the user's question asks for another language.`;
  return `Language: write any reasons in ${name}.`;
}

/** 한 키의 모든 언어 문구 (문서에 쓴 제목을 언어와 상관없이 찾을 때) */
export function allTranslations(key: Key): string[] {
  return [...new Set(Object.values(DICTS).map((d) => d[key]))];
}

/** 특정 언어로 문구 꺼내기 */
export function tIn(l: Lang, key: Key): string {
  return DICTS[l][key] ?? en[key];
}
