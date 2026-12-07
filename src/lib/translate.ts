// 번역본 보기: 문서를 문단 단위로 나누고, 바뀐 문단만 AI CLI로 번역해 캐시에 모은다.
// 원문 파일은 건드리지 않는다. 코드 블록·표 구분선·빈 줄은 번역하지 않는다.

export interface Block {
  text: string;
  /** 번역할 문단이면 해시, 아니면 null(코드 블록 등은 그대로 보인다) */
  key: string | null;
}

/** 32비트 FNV-1a를 두 번(앞뒤 다른 씨앗) 돌려 16자리 열쇠를 만든다. 충돌 걱정 없이 짧게. */
export function hashText(s: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 15);
  }
  return (a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
}

/** 글자(문자)가 있어야 번역할 가치가 있다. 그림·링크 한 줄이나 구분선은 그대로 둔다. */
function worth(text: string): boolean {
  const t = text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\]\([^)]*\)/g, "]")
    .replace(/<[^>]+>/g, "")
    .replace(/[`*_#>\-|:=~\s\d.,;()[\]{}/\\]+/g, "");
  return /\p{L}/u.test(t);
}

/** 본문(frontmatter 제외)을 문단 단위로 나눈다. 울타리(```) 코드 블록은 통째로 한 덩어리, 번역 안 함. */
export function splitBlocks(body: string): Block[] {
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  const out: Block[] = [];
  let buf: string[] = [];
  const flush = () => {
    if (!buf.length) return;
    const text = buf.join("\n");
    out.push({ text, key: worth(text) ? hashText(text) : null });
    buf = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (fence) {
      flush();
      const mark = fence[1];
      const code = [line];
      for (i++; i < lines.length; i++) {
        code.push(lines[i]);
        if (lines[i].trimStart().startsWith(mark)) break;
      }
      out.push({ text: code.join("\n"), key: null });
      continue;
    }
    if (!line.trim()) flush();
    else buf.push(line);
  }
  flush();
  return out;
}

/** 번역 대상 문단을 묶음으로 나눈다(한 번의 CLI 호출에 너무 길지 않게). */
/** 문단들을 묶음으로 나눈다. 첫 묶음은 작게 잘라 첫 번역이 빨리 보이게 한다. */
export function chunk(blocks: Block[], max = 4000, first = max): Block[][] {
  const res: Block[][] = [];
  let cur: Block[] = [];
  let len = 0;
  for (const b of blocks) {
    const limit = res.length ? max : first;
    if (cur.length && len + b.text.length > limit) {
      res.push(cur);
      cur = [];
      len = 0;
    }
    cur.push(b);
    len += b.text.length;
  }
  if (cur.length) res.push(cur);
  return res;
}

/** 일을 동시에 n개까지 돌린다. stop() 이 true 를 돌려주면 새 일을 집지 않는다. */
export async function pool<T>(items: T[], n: number, work: (item: T, i: number) => Promise<void>, stop: () => boolean) {
  let next = 0;
  const runner = async () => {
    while (next < items.length && !stop()) {
      const i = next++;
      await work(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, runner));
}

const MARK = (n: number) => `<<<P${n}>>>`;

export function translatePrompt(blocks: Block[], langName: string, title: string): string {
  return [
    `Translate the Markdown passages below into ${langName}. They come from the document "${title}".`,
    "Rules:",
    "- Keep all Markdown syntax as it is: headings, lists, tables, emphasis, links, images, footnotes.",
    "- Do not translate code spans, URLs, file paths, or the target inside [[wiki links]]. You may translate the label after | in [[target|label]].",
    "- Keep names of people, products and companies as they are unless there is a well-known form in the target language.",
    "- If a passage is already in the target language, return it unchanged.",
    "- Do not read or change any files. Do not add notes or explanations.",
    `- Output every passage, in the same order, each starting with its marker line exactly as given (for example ${MARK(1)}), followed by the translation.`,
    "",
    ...blocks.flatMap((b, i) => [MARK(i + 1), b.text, ""]),
  ].join("\n");
}

/** 답에서 표시(<<<Pn>>>)마다 번역을 꺼낸다. 빠진 문단은 결과에 없다. */
export function parseTranslation(output: string, blocks: Block[]): Record<string, string> {
  const res: Record<string, string> = {};
  const re = /^[ \t]*<<<P(\d+)>>>[ \t]*$/gm;
  const marks = [...output.matchAll(re)];
  marks.forEach((m, i) => {
    const n = Number(m[1]);
    const b = blocks[n - 1];
    if (!b?.key) return;
    const start = m.index! + m[0].length;
    const end = i + 1 < marks.length ? marks[i + 1].index! : output.length;
    let text = output.slice(start, end).replace(/^\n+|\s+$/g, "");
    // 답 전체를 코드 블록으로 감싼 경우 끝의 울타리를 떼어 낸다.
    if (i === marks.length - 1) text = text.replace(/\n?```\s*$/, "");
    if (text) res[b.key] = text;
  });
  return res;
}

/** 번역본 Markdown: 번역이 있으면 번역, 없으면 원문. */
export function assemble(blocks: Block[], cache: Record<string, string>): string {
  return blocks.map((b) => (b.key && cache[b.key]) || b.text).join("\n\n");
}

const STOP: Record<string, string[]> = {
  en: ["the", "and", "is", "of", "to", "that", "with", "for", "this", "are"],
  es: ["el", "la", "los", "las", "que", "y", "es", "del", "para", "una"],
  de: ["der", "die", "das", "und", "ist", "nicht", "mit", "ein", "eine", "auch"],
  fr: ["le", "la", "les", "et", "est", "des", "une", "pour", "dans", "pas"],
  "pt-BR": ["o", "os", "que", "não", "uma", "para", "com", "são", "dos", "você"],
};

/** 문서가 주로 어떤 언어로 쓰였는지 대강 알아낸다(코드·링크 주소 제외). 글이 너무 적으면 null. */
export function detectLang(blocks: Block[]): string | null {
  const text = blocks
    .filter((b) => b.key)
    .map((b) => b.text)
    .join("\n")
    .replace(/`[^`]*`/g, " ")
    .replace(/\]\([^)]*\)/g, "]")
    .replace(/https?:\/\/\S+/g, " ")
    .slice(0, 20000);
  let hangul = 0, kana = 0, han = 0, latin = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (c >= 0xac00 && c <= 0xd7a3) hangul++;
    else if (c >= 0x3040 && c <= 0x30ff) kana++;
    else if (c >= 0x4e00 && c <= 0x9fff) han++;
    else if (/[A-Za-zÀ-ÿ]/.test(ch)) latin++;
  }
  // 한글·가나·한자는 한 글자가 한 음절이라 로마자보다 글자 수가 적다. 그래서 비율을 낮게 잡는다.
  if (hangul >= 20 && hangul >= latin * 0.25) return "ko";
  if (kana >= 20 && kana + han >= latin * 0.25) return "ja";
  if (han >= 20 && han >= latin * 0.25) return "zh-CN";
  if (latin < 40) return null;
  const words = text.toLowerCase().match(/[a-zà-ÿ]+/g) ?? [];
  let best = "en", score = 0;
  for (const [lang, list] of Object.entries(STOP)) {
    const set = new Set(list);
    const n = words.reduce((a, w) => a + (set.has(w) ? 1 : 0), 0);
    if (n > score) [best, score] = [lang, n];
  }
  return best;
}
