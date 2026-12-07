// MD 원문을 화면에 그리기 전에 손보는 단계: frontmatter 분리, [[wikilink]] 변환.
import YAML from "yaml";

export interface Parsed {
  frontmatter: Record<string, unknown> | null;
  frontmatterRaw: string | null;
  body: string;
}

const FM = /^﻿?---\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/;

export function splitFrontmatter(src: string): Parsed {
  const m = src.match(FM);
  if (!m) return { frontmatter: null, frontmatterRaw: null, body: src.replace(/^﻿/, "") };
  let data: Record<string, unknown> | null = null;
  try {
    const v = YAML.parse(m[1]);
    data = v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    data = null;
  }
  return { frontmatter: data, frontmatterRaw: m[1], body: src.slice(m[0].length) };
}

export const WIKI_PREFIX = "wikilink:";

/**
 * [[문서]], [[문서|보이는 이름]], [[문서#제목]] 을 일반 MD 링크로 바꾼다.
 * 코드 블록(``` 또는 ~~~) 안은 건드리지 않는다. ![[그림]] 은 이미지로 바꾼다.
 */
export function convertWikilinks(body: string): string {
  const lines = body.split(/\r?\n/);
  let fence: string | null = null;
  return lines
    .map((line) => {
      const f = line.match(/^\s*(```|~~~)/);
      if (f) {
        if (fence === null) fence = f[1];
        else if (f[1] === fence) fence = null;
        return line;
      }
      if (fence !== null) return line;
      return line.replace(/(!?)\[\[([^\]\n]+?)\]\]/g, (_all, bang: string, inner: string) => {
        const [target, alias] = inner.split("|");
        const t = target.trim();
        const label = (alias ?? t.replace(/#.*$/, "")).trim() || t;
        if (bang) return `![${label}](<${t}>)`;
        return `[${label}](${WIKI_PREFIX}${encodeURIComponent(t)})`;
      });
    })
    .join("\n");
}
