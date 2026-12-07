// 작업 지시(코멘트)의 모양, 문서 위 위치 찾기, AI에게 보낼 프롬프트.
import { aiLangDirective } from "../i18n";

export type TaskScope = "range" | "doc" | "ask";
export type TaskStatus = "open" | "done" | "dismissed";

export interface Task {
  id: string;
  /** 작업 폴더 기준 상대 경로 */
  file: string;
  scope: TaskScope;
  /** 범위 코멘트일 때 고른 문장과 앞뒤 문맥 (화면에 그려진 글자 기준) */
  quote?: string;
  prefix?: string;
  suffix?: string;
  text: string;
  status: TaskStatus;
  created: number;
  doneAt?: number;
  /** 질문(ask)일 때: 대상이 폴더인지 문서인지 */
  targetKind?: "folder" | "doc";
  /** 질문을 처리해 만든 문서들 (상대 경로) */
  outputs?: string[];
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

const CONTEXT = 40;

/** 지금 선택한 범위를 문서 영역(article) 기준 글자 위치로 바꾼다. */
export function captureSelection(article: HTMLElement): { quote: string; prefix: string; suffix: string } | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
  const range = sel.getRangeAt(0);
  if (!article.contains(range.commonAncestorContainer)) return null;
  const quote = range.toString();
  if (!quote.trim()) return null;
  const before = document.createRange();
  before.setStart(article, 0);
  before.setEnd(range.startContainer, range.startOffset);
  const start = before.toString().length;
  const full = article.textContent ?? "";
  return {
    quote,
    prefix: full.slice(Math.max(0, start - CONTEXT), start),
    suffix: full.slice(start + quote.length, start + quote.length + CONTEXT),
  };
}

/** 저장해 둔 문장을 문서에서 다시 찾아 DOM Range로 돌려준다. 문서가 바뀌어도 앞뒤 문맥으로 가장 그럴듯한 곳을 고른다. */
export function locate(article: HTMLElement, t: Task): Range | null {
  if (!t.quote) return null;
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT);
  let n: Node | null;
  while ((n = walker.nextNode())) nodes.push(n as Text);
  const full = nodes.map((x) => x.data).join("");
  let best = -1;
  let bestScore = -1;
  for (let i = full.indexOf(t.quote); i >= 0; i = full.indexOf(t.quote, i + 1)) {
    const score = common(full.slice(0, i), t.prefix ?? "", true) + common(full.slice(i + t.quote.length), t.suffix ?? "", false);
    if (score > bestScore) {
      best = i;
      bestScore = score;
    }
  }
  if (best < 0) return null;
  const toPos = (off: number): [Text, number] => {
    let acc = 0;
    for (const node of nodes) {
      if (off <= acc + node.data.length) return [node, off - acc];
      acc += node.data.length;
    }
    const last = nodes[nodes.length - 1];
    return [last, last.data.length];
  };
  const r = document.createRange();
  const [sn, so] = toPos(best);
  const [en, eo] = toPos(best + t.quote.length);
  r.setStart(sn, so);
  r.setEnd(en, eo);
  return r;
}

function common(text: string, ctx: string, fromEnd: boolean): number {
  let k = 0;
  while (k < ctx.length && k < text.length) {
    const a = fromEnd ? text[text.length - 1 - k] : text[k];
    const b = fromEnd ? ctx[ctx.length - 1 - k] : ctx[k];
    if (a !== b) break;
    k++;
  }
  return k;
}

function taskLines(tasks: Task[]): string {
  return tasks
    .map((t, i) =>
      t.scope === "range"
        ? `${i + 1}. [범위 지시] 대상 문장: "${t.quote?.trim()}"\n   (앞 문맥: "…${t.prefix?.trim() ?? ""}", 뒤 문맥: "${t.suffix?.trim() ?? ""}…")\n   지시: ${t.text.trim()}`
        : `${i + 1}. [문서 전체 지시] ${t.text.trim()}`,
    )
    .join("\n");
}

function header(rel: string, web: boolean): string {
  return [
    "너는 마크다운 문서 작업을 돕는 AI다. 현재 작업 폴더(cwd)는 사용자의 문서 폴더이고, 대상 문서는 그 안의 아래 파일이다.",
    `대상 문서: ${rel}`,
    "필요하면 같은 폴더의 다른 문서를 읽어 참고해도 된다. 그러나 어떤 파일도 직접 고치거나 만들지 마라. 결과는 답으로만 돌려준다.",
    web ? "웹 검색: 허용. 사실 확인이나 최신 정보가 필요하면 검색하고 출처를 남겨라." : "웹 검색: 금지. 문서와 폴더 안의 자료만 써라.",
    aiLangDirective("edit"),
    VISUAL_RULES,
  ].join("\n");
}

/** 계획 끝줄의 "변경 규모: 큼/작음"을 읽는다. */
export function planScale(plan: string): "large" | "small" | null {
  const m = plan.match(/(?:변경\s*규모|change\s*size)\s*[:：]\s*\**\s*(큼|작음|large|small)/i);
  return m ? (/^(큼|large)$/i.test(m[1]) ? "large" : "small") : null;
}

/** 원본 줄 수 대비 바뀐 줄 비율(%) */
export function changeRatio(before: string, added: number, removed: number): number {
  const lines = Math.max(1, before.split(/\r?\n/).length);
  return Math.min(100, Math.round((Math.max(added, removed) / lines) * 100));
}

/** 파생 문서 이름: "문서.md" → "문서 v2.md", "문서 v2.md" → "문서 v3.md" */
export function branchBase(fileName: string): { base: string; next: number; ext: string } {
  const ext = fileName.match(/\.(md|markdown)$/i)?.[0] ?? ".md";
  const stemName = fileName.slice(0, fileName.length - ext.length);
  const m = stemName.match(/^(.*?)\s+v(\d+)$/i);
  return m ? { base: m[1], next: Number(m[2]) + 1, ext } : { base: stemName, next: 2, ext };
}

/** 파생 문서 frontmatter에 원본 링크를 적는다. */
export function withDerivedFrom(doc: string, originStem: string): string {
  const today = new Date().toISOString().slice(0, 10);
  const lines = `derived_from: "[[${originStem}]]"\nderived_at: ${today}`;
  const nl = doc.includes("\r\n") ? "\r\n" : "\n";
  const fm = doc.match(/^﻿?---\r?\n([\s\S]*?)\r?\n---/);
  if (fm) {
    const body = fm[1].replace(/^derived_(from|at):.*$/gm, "").replace(/\n{2,}/g, "\n").trim();
    return doc.replace(fm[0], `---${nl}${body ? body + nl : ""}${lines.replace(/\n/g, nl)}${nl}---`);
  }
  return `---${nl}${lines.replace(/\n/g, nl)}${nl}---${nl}${nl}${doc}`;
}

export function planPrompt(rel: string, doc: string, tasks: Task[], web: boolean, threshold = 30): string {
  return planPromptRaw(rel, doc, tasks, web).replace("${THRESHOLD}", String(threshold));
}

function planPromptRaw(rel: string, doc: string, tasks: Task[], web: boolean): string {
  return `${header(rel, web)}

할 일: 아래 작업 지시를 문서에 어떻게 반영할지 "계획"만 세워라. 아직 문서를 고쳐 쓰지 마라.
계획은 마크다운으로 짧게 쓴다.
- 지시마다: 무엇을, 어떻게 바꿀지
- 참고할 다른 문서나 조사할 것 (있으면)
- 사용자에게 확인이 필요한 점 (있으면)

계획의 맨 마지막 줄에는 반드시 아래 둘 중 하나만 그대로 쓴다.
변경 규모: 작음
변경 규모: 큼
"큼"은 문서 구조(제목 순서·섹션)를 크게 바꾸거나, 원본 줄의 대략 ${"${THRESHOLD}"}% 이상을 고치거나, 다른 방향의 새 판을 쓰는 경우다. 이때는 원본을 그대로 두고 파생 문서(새 버전 문서)로 만들기를 권한다는 문장을 계획에 한 줄 넣는다.

=== 작업 지시 ===
${taskLines(tasks)}

=== 대상 문서 전체 ===
${doc}`;
}

export const DOC_START = "<<<<<<<PAPERROOM_DOCUMENT";
export const DOC_END = "PAPERROOM_DOCUMENT>>>>>>>";

export function executePrompt(rel: string, doc: string, tasks: Task[], plan: string, note: string, web: boolean): string {
  return `${header(rel, web)}

할 일: 사용자가 승인한 계획대로 문서를 고쳐라.
규칙:
- 지시와 관계없는 부분은 한 글자도 바꾸지 마라. frontmatter와 [[위키 링크]]도 그대로 둔다.
- 답의 맨 앞에 무엇을 바꿨는지 3줄 이내로 요약한다.
- 그다음 고친 문서 "전체"를 아래 두 표시 줄 사이에 넣는다. 표시 줄 사이에는 문서 내용만 넣는다.
${DOC_START}
(고친 문서 전체)
${DOC_END}

=== 작업 지시 ===
${taskLines(tasks)}

=== 승인된 계획 ===
${plan}
${note.trim() ? `\n=== 사용자가 덧붙인 말 ===\n${note.trim()}\n` : ""}
=== 지금 문서 전체 ===
${doc}`;
}

export function parseExecuteOutput(out: string): { summary: string; doc: string } | null {
  const s = out.indexOf(DOC_START);
  const e = out.lastIndexOf(DOC_END);
  if (s < 0 || e < 0 || e < s) return null;
  let doc = out.slice(s + DOC_START.length, e);
  doc = doc.replace(/^\r?\n/, "").replace(/\r?\n$/, "");
  const summary = (out.slice(0, s) + "\n" + out.slice(e + DOC_END.length)).trim();
  return { summary, doc };
}

/** AI가 문서에 도표·차트를 넣을 때 쓰는 형식. 앱이 그림으로 그린다. */
export const VISUAL_RULES = [
  "도표가 내용을 더 잘 전달하면 써도 된다. 앱은 다음 코드 블록을 그림으로 그린다.",
  "- 흐름·구조·순서·일정: ```mermaid (flowchart, sequenceDiagram, gantt, mindmap 등)",
  '- 수치 비교: ```chart 안에 JSON {"type":"bar|line|pie|hbar","title":"…","labels":[…],"series":[{"name":"…","data":[숫자…]}],"unit":"…"}',
  "- 비교·정리: 마크다운 표",
].join("\n");