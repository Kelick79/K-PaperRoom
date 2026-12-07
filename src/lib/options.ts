// 옵션 기본값. 설정 파일에 값이 없으면 이 값을 쓴다.
import type { AppSettings } from "../Settings";

export interface Options {
  /** 작업 지시: AI로 처리할 때 웹 검색 체크박스의 처음 상태 */
  web_default: boolean;
  /** 작업 지시: 실행 전에 계획을 먼저 보여 주고 승인받기 */
  require_plan: boolean;
  /** 작업 지시: 변경이 크면 파생 문서로 만들기를 권하기 */
  branch_suggest: boolean;
  /** 작업 지시: 바뀐 줄 비율(%)이 이 값 이상이면 "큰 변경"으로 본다 */
  branch_threshold: number;
  /** 버전 기록: 문서마다 남길 이전 버전 수 */
  max_versions: number;
  /** 화면 언어: "system"(Windows 언어, 미지원이면 영어) 또는 언어 코드 */
  ui_lang: string;
  /** AI 답·새 문서 언어: "ui"(화면 언어), "doc"(문서·질문 언어에 맞춤) 또는 언어 코드 */
  ai_lang: string;
  /** 보기 */
  theme: "system" | "light" | "dark";
  font_size: number;
  show_frontmatter: boolean;
  /** 태그 제안: 사전에 없는 새 태그도 제안받기 */
  tag_allow_new: boolean;
  /** 새 문서 만들기 */
  research_web_default: boolean;
  research_max_docs: number;
  auto_index: boolean;
  note_frontmatter: boolean;
  /** 그래프 */
  graph_tags: boolean;
  graph_index: boolean;
  /** 트리에 보여 줄 파일: "md" | "docs"(PDF·Word·텍스트 포함) | "all"(코드·데이터 포함) */
  tree_filter: string;
  /** 최근 연 폴더 기억하기(앱 설정 폴더 recent.json) */
  recent_enabled: boolean;
  /** 트리 폴더 줄에 규모(숫자·막대) 보이기 */
  tree_counts: boolean;
  /** 폴더 규모 기준: "md"(문서 수) | "files"(파일 수) | "size"(용량) */
  folder_metric: string;
  /** .md 더블클릭·폴더 우클릭으로 열 때 새 창으로 */
  open_new_window: boolean;
  /** 시작할 때 AI CLI가 하나도 없으면 설치 안내를 띄우지 않기 */
  cli_notice_off: boolean;
  /** 음성 입력 */
  voice_model: string;
  voice_engine: string;
  voice_lang: string;
  voice_mic: string;
  voice_max_sec: number;
  voice_terms: string;
  voice_polish_doc: boolean;
  voice_polish_instruction: boolean;
  voice_polish_comment: boolean;
  voice_polish_question: boolean;
}

export const DEFAULTS: Options = {
  web_default: false,
  require_plan: true,
  branch_suggest: true,
  branch_threshold: 30,
  max_versions: 50,
  ui_lang: "system",
  ai_lang: "ui",
  theme: "system",
  font_size: 15,
  show_frontmatter: false,
  tag_allow_new: true,
  research_web_default: true,
  research_max_docs: 5,
  auto_index: true,
  note_frontmatter: true,
  graph_tags: true,
  graph_index: false,
  tree_filter: "docs",
  open_new_window: true,
  recent_enabled: true,
  tree_counts: true,
  folder_metric: "md",
  cli_notice_off: false,
  voice_model: "small-q5_1",
  voice_engine: "auto",
  voice_lang: "ui",
  voice_mic: "",
  voice_max_sec: 300,
  voice_terms: "",
  voice_polish_doc: true,
  voice_polish_instruction: false,
  voice_polish_comment: false,
  voice_polish_question: false,
};

export function opts(s: AppSettings | null): Options {
  const o = { ...DEFAULTS };
  if (!s) return o;
  for (const k of Object.keys(DEFAULTS) as (keyof Options)[]) {
    const v = (s as Record<string, unknown>)[k];
    if (v !== undefined && typeof v === typeof DEFAULTS[k]) (o as Record<string, unknown>)[k] = v;
  }
  return o;
}
