// 폴더/문서에 던진 질문을 조사해서 새 문서를 만드는 흐름의 프롬프트와 답 읽기.
import { VISUAL_RULES } from "./tasks";
import { aiLangDirective } from "../i18n";

export interface PlannedFile {
  /** 작업 폴더 기준 상대 경로 (예: 시장\경쟁사\A사 분석.md) */
  path: string;
  title: string;
  purpose: string;
}

export interface WrittenFile {
  path: string;
  content: string;
}

export const FILES_START = "<<<<<<<PAPERROOM_FILES";
export const FILES_END = "PAPERROOM_FILES>>>>>>>";
export const FILE_START = "<<<<<<<PAPERROOM_FILE path=";
export const FILE_END = "PAPERROOM_FILE>>>>>>>";

function header(targetLabel: string, web: boolean): string {
  return [
    "너는 사용자의 마크다운 문서 폴더에서 조사와 문서 작성을 돕는 AI다. 현재 작업 폴더(cwd)가 그 문서 폴더다.",
    `질문의 대상: ${targetLabel}`,
    "먼저 대상과 그 주변 폴더의 문서들(특히 _index.md 색인)을 읽어 이미 있는 내용과 이름 규칙을 파악하라.",
    "어떤 파일도 직접 만들거나 고치지 마라. 결과는 답으로만 돌려준다. 파일 저장은 사용자가 확인한 뒤 앱이 한다.",
    web
      ? "웹 검색: 허용. 필요한 만큼 검색하고, 문서에 쓴 사실에는 출처 링크를 남겨라."
      : "웹 검색: 금지. 폴더 안의 자료와 일반 지식만 쓰고, 확인이 필요한 사실은 그렇다고 적어라.",
    aiLangDirective("create"),
    VISUAL_RULES,
  ].join("\n");
}

export function researchPlanPrompt(targetLabel: string, baseDir: string, questions: string[], web: boolean, maxDocs = 5): string {
  return `${header(targetLabel, web)}

할 일: 아래 질문에 답하기 위한 "조사 계획"과 "만들 문서 목록"만 제안하라. 아직 문서를 쓰지 마라.
- 계획은 마크다운으로 짧게: 무엇을 조사하고, 어떤 기존 문서를 참고하고, 문서를 어떻게 나눌지.
- 새 문서는 "${baseDir || "(작업 폴더 맨 위)"}" 아래에 둔다. 주제가 크면 그 아래에 주제 이름의 하위 폴더를 만든다.
- 폴더와 파일 이름은 주변 문서의 이름 규칙(언어, 띄어쓰기, 번호 붙이기)을 따른다. 이미 있는 문서와 겹치지 않게 한다.
- 문서는 1~${maxDocs}개 정도로, 각자 하나의 주제를 다룬다.
- 답의 맨 끝에 만들 문서 목록을 아래 형식의 JSON 배열로 넣는다. path는 작업 폴더 기준 상대 경로이고 .md로 끝난다.
${FILES_START}
[{"path": "폴더/하위폴더/문서 이름.md", "title": "문서 제목", "purpose": "이 문서가 다룰 내용 한 줄"}]
${FILES_END}

=== 질문 ===
${questions.map((q, i) => `${i + 1}. ${q.trim()}`).join("\n")}`;
}

export function researchExecutePrompt(
  targetLabel: string,
  questions: string[],
  plan: string,
  files: PlannedFile[],
  note: string,
  web: boolean,
): string {
  return `${header(targetLabel, web)}

할 일: 사용자가 승인한 계획과 문서 목록대로 조사하고, 각 문서의 내용을 써라.
규칙:
- 승인된 경로와 이름을 그대로 쓴다. 목록에 없는 문서를 더하지 않는다.
- 각 문서는 frontmatter로 시작한다: title, created(오늘 날짜), source_question(질문 요약), tags(2~5개).
- 관련 문서끼리, 그리고 참고한 기존 문서로 [[문서 이름]] 위키 링크를 건다(확장자 없이 파일 이름만).
- 웹에서 가져온 사실에는 출처 링크를 단다.
- 답의 맨 앞에 무엇을 조사해 어떻게 정리했는지 3줄 이내로 요약한다.
- 그다음 문서마다 아래 형식으로 넣는다. 표시 줄 사이에는 그 문서 내용만 넣는다.
${FILE_START}폴더/문서 이름.md
(문서 전체)
${FILE_END}

=== 질문 ===
${questions.map((q, i) => `${i + 1}. ${q.trim()}`).join("\n")}

=== 승인된 계획 ===
${plan}

=== 승인된 문서 목록 ===
${files.map((f) => `- ${f.path} : ${f.title} — ${f.purpose}`).join("\n")}
${note.trim() ? `\n=== 사용자가 덧붙인 말 ===\n${note.trim()}\n` : ""}`;
}

/** 경로를 정리한다. 위험하거나 이상한 경로면 null. */
export function cleanRelPath(p: string): string | null {
  let s = p.trim().replace(/^["'`]|["'`]$/g, "").replace(/\//g, "\\").replace(/^\.\\/, "").replace(/^\\+/, "");
  if (!s || /^[A-Za-z]:/.test(s) || s.split("\\").some((x) => x === ".." || x === "." || x.startsWith("."))) return null;
  s = s.replace(/[<>:"|?*]/g, "");
  if (!/\.(md|markdown)$/i.test(s)) s += ".md";
  return s;
}

export function parsePlannedFiles(out: string): { plan: string; files: PlannedFile[] } {
  const s = out.lastIndexOf(FILES_START);
  const e = out.lastIndexOf(FILES_END);
  if (s < 0 || e < s) return { plan: out.trim(), files: [] };
  const plan = (out.slice(0, s) + out.slice(e + FILES_END.length)).trim();
  let files: PlannedFile[] = [];
  try {
    const raw = JSON.parse(out.slice(s + FILES_START.length, e).trim().replace(/^```(json)?|```$/g, ""));
    if (Array.isArray(raw))
      files = raw
        .map((f) => ({ path: cleanRelPath(String(f.path ?? "")) ?? "", title: String(f.title ?? ""), purpose: String(f.purpose ?? "") }))
        .filter((f) => f.path);
  } catch {
    files = [];
  }
  return { plan, files };
}

export function parseWrittenFiles(out: string): { summary: string; files: WrittenFile[] } {
  const files: WrittenFile[] = [];
  let summary = "";
  let rest = out;
  const first = out.indexOf(FILE_START);
  summary = (first >= 0 ? out.slice(0, first) : out).trim();
  while (true) {
    const s = rest.indexOf(FILE_START);
    if (s < 0) break;
    const lineEnd = rest.indexOf("\n", s);
    const e = rest.indexOf(FILE_END, lineEnd);
    if (lineEnd < 0 || e < 0) break;
    const path = cleanRelPath(rest.slice(s + FILE_START.length, lineEnd));
    const content = rest.slice(lineEnd + 1, e).replace(/\r?\n$/, "") + "\n";
    if (path) files.push({ path, content });
    rest = rest.slice(e + FILE_END.length);
  }
  return { summary, files };
}
