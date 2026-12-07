// 태그·링크 제안: 프롬프트, 답 읽기, 문서에 반영하기.
import { aiLang, aiLangDirective, allTranslations, getLang, tIn } from "../i18n";

export interface Suggestion {
  tags: string[];
  newTags: string[];
  links: { target: string; reason: string }[];
}

export const SUG_START = "<<<<<<<PAPERROOM_SUGGEST";
export const SUG_END = "PAPERROOM_SUGGEST>>>>>>>";

export function suggestPrompt(rel: string, doc: string, dict: string[], currentTags: string[], candidates: { name: string; title: string }[], allowNew: boolean): string {
  return `너는 마크다운 문서 위키를 정리하는 AI다. 문서 하나에 붙일 태그와, 이어 줄 관련 문서 링크를 제안하라. 파일은 고치지 마라.

대상 문서: ${rel}
지금 붙어 있는 태그: ${currentTags.length ? currentTags.join(", ") : "(없음)"}

규칙:
- 태그는 먼저 아래 "태그 사전"에서 고른다. 사전에 맞는 것이 없을 때만 ${allowNew ? "새 태그를 제안한다(최대 3개, 짧은 명사, 사전과 같은 언어·표기 습관)" : "아무것도 더하지 않는다(새 태그 금지)"}.
- 태그는 모두 합쳐 2~6개 정도. 지금 붙은 태그 중 맞지 않는 것은 빼도 된다.
- 링크는 "후보 문서" 목록에 있는 이름만 쓴다. 내용상 실제로 관련 있는 문서만 최대 6개, 각각 이유를 한 줄로 쓴다. 이미 본문에 [[링크]]된 문서는 빼라.
- ${aiLangDirective("short")}
- 답은 아래 형식의 JSON 하나만, 표시 줄 사이에 넣는다.
${SUG_START}
{"tags": ["사전에서 고른 태그"], "new_tags": ["새 태그"], "links": [{"target": "후보 문서 이름", "reason": "왜 관련 있는지"}]}
${SUG_END}

=== 태그 사전 ===
${dict.length ? dict.join(", ") : "(비어 있음)"}

=== 후보 문서 (이름 · 제목) ===
${candidates.map((c) => `- ${c.name}${c.title && c.title !== c.name ? " · " + c.title : ""}`).join("\n")}

=== 대상 문서 ===
${doc.slice(0, 30000)}`;
}

export function parseSuggestion(out: string): Suggestion | null {
  const s = out.lastIndexOf(SUG_START);
  const e = out.lastIndexOf(SUG_END);
  let raw = s >= 0 && e > s ? out.slice(s + SUG_START.length, e) : out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1);
  raw = raw.trim().replace(/^```(json)?|```$/g, "");
  try {
    const j = JSON.parse(raw);
    const str = (a: unknown) => (Array.isArray(a) ? a.map((x) => String(x).trim().replace(/^#/, "")).filter(Boolean) : []);
    return {
      tags: str(j.tags),
      newTags: str(j.new_tags),
      links: Array.isArray(j.links)
        ? j.links.map((l: { target?: unknown; reason?: unknown }) => ({ target: String(l.target ?? "").replace(/^\[\[|\]\]$/g, "").trim(), reason: String(l.reason ?? "") })).filter((l: { target: string }) => l.target)
        : [],
    };
  } catch {
    return null;
  }
}

/** 본문 끝 "관련 문서" 칸 제목. 이미 어느 언어로든 있으면 그것을 쓰고, 없으면 AI 언어(문서 언어 모드면 화면 언어)로 만든다. */
function relatedHeading(text: string): string {
  const found = allTranslations("doc.related").map((h) => "## " + h).find((h) => text.includes(h));
  return found ?? "## " + tIn(aiLang() ?? getLang(), "doc.related");
}

/** frontmatter의 tags를 바꾸고, 본문 끝 "관련 문서" 칸에 링크를 더한다. */
export function applySuggestion(doc: string, tags: string[], links: { target: string; reason: string }[]): string {
  const nl = doc.includes("\r\n") ? "\r\n" : "\n";
  let text = doc.replace(/\r\n/g, "\n");
  const tagLine = `tags: [${tags.map((t) => (/[,:\[\]#"']/.test(t) ? JSON.stringify(t) : t)).join(", ")}]`;
  const fm = text.match(/^﻿?---\n([\s\S]*?)\n---[ \t]*(\n|$)/);
  if (fm) {
    // 기존 tags 줄(목록형 포함)을 지우고 새 줄을 넣는다.
    const lines = fm[1].split("\n");
    const out: string[] = [];
    let skipping = false;
    for (const l of lines) {
      if (/^tags?:/.test(l)) {
        skipping = /^tags?:\s*$/.test(l);
        continue;
      }
      if (skipping && /^\s*-\s/.test(l)) continue;
      skipping = false;
      out.push(l);
    }
    if (tags.length) out.push(tagLine);
    text = text.replace(fm[0], `---\n${out.join("\n")}\n---${fm[2]}`);
  } else if (tags.length) {
    text = `---\n${tagLine}\n---\n\n${text}`;
  }
  if (links.length) {
    const items = links.map((l) => `- [[${l.target}]]${l.reason ? " · " + l.reason : ""}`);
    const RELATED = relatedHeading(text);
    if (text.includes(RELATED)) {
      const idx = text.indexOf(RELATED) + RELATED.length;
      const nextH = text.slice(idx).search(/\n#{1,2} /);
      const end = nextH >= 0 ? idx + nextH : text.length;
      const section = text.slice(idx, end).replace(/\s+$/, "");
      text = text.slice(0, idx) + section + "\n" + items.join("\n") + "\n" + text.slice(end);
    } else {
      text = text.replace(/\s*$/, "") + `\n\n${RELATED}\n\n${items.join("\n")}\n`;
    }
  }
  return text.replace(/\n/g, nl);
}
