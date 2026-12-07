// AI 모델 고르기. 모델 이름은 앱에 박아 두지 않고 사용자가 바꿀 수 있게 한다.
// - Claude Code: haiku / sonnet / opus 별칭은 늘 최신판을 가리켜서, 새 버전이 나와도 바꿀 게 없다.
// - Codex: 별칭이 없어 모델 ID를 쓴다. 새 모델이 나오면 새 ID를 입력하고, 비우면 Codex 설정(config.toml)의 기본값.
import type { AppSettings } from "../Settings";

export type Weight = "light" | "heavy";

/** Codex app-server 의 model/list 로 받은 모델 */
export interface ModelInfo {
  id: string;
  name: string;
  is_default: boolean;
  description: string;
}

/** 가벼운 작업(번역·태그 제안·음성 다듬기)의 처음 기본값 */
export const LIGHT_DEFAULT: Record<string, string> = { claude: "haiku", codex: "gpt-6-luna" };

/** 고르기 목록: [값, 설명 키]. Claude 는 이 별칭만. Codex 는 Codex 에서 목록을 못 받을 때의 예비 목록. */
export const MODEL_SUGGEST: Record<string, [string, string][]> = {
  claude: [
    ["haiku", "model.fastest"],
    ["sonnet", "model.balanced"],
    ["opus", "model.strongest"],
  ],
  codex: [
    ["gpt-6-luna", "model.fastest"],
    ["gpt-6.1-terra", "model.fast"],
    ["gpt-6.2-sol", "model.balanced"],
    ["gpt-6.2-astra", "model.strongest"],
  ],
};

/** 이 CLI로 이 작업에 쓸 모델. 빈 문자열이면 CLI 기본값. */
export function modelFor(settings: AppSettings, cli: string, w: Weight): string {
  const c = settings.clis[cli];
  if (w === "heavy") return (c?.model ?? "").trim();
  const v = c?.light_model;
  return (v === undefined || v === null ? LIGHT_DEFAULT[cli] ?? "" : v).trim();
}

/** run_ai 에 넘길 CLI 관련 인자 */
export function aiArgs(settings: AppSettings, cli: string, w: Weight) {
  return { cli, path: settings.clis[cli]?.path ?? "", model: modelFor(settings, cli, w) || null, light: w === "light" };
}
