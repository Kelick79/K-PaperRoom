// 파일 종류: 트리 아이콘과 보기 방식을 정한다. (어떤 파일을 트리에 넣을지는 Rust 의 open_folder 가 정한다.)

export type FileKind = "md" | "pdf" | "docx" | "html" | "text" | "data" | "code";

const TEXT = ["txt", "text", "log", "csv", "tsv"];
const DATA = ["json", "jsonc", "jsonl", "ipynb", "yaml", "yml", "toml", "xml", "ini", "cfg", "conf", "env"];

export function extOf(name: string): string {
  const i = name.lastIndexOf(".");
  const slash = Math.max(name.lastIndexOf("\\"), name.lastIndexOf("/"));
  return i > slash ? name.slice(i + 1).toLowerCase() : "";
}

export function kindOf(name: string): FileKind {
  const e = extOf(name);
  if (e === "md" || e === "markdown") return "md";
  if (e === "pdf") return "pdf";
  if (e === "docx") return "docx";
  if (e === "html" || e === "htm") return "html";
  if (TEXT.includes(e)) return "text";
  if (DATA.includes(e)) return "data";
  return "code";
}

export const isMd = (p: string) => /\.(md|markdown)$/i.test(p);

/** highlight.js 언어 이름(rehype-highlight 가 아는 것). 모르면 빈 문자열. */
const LANG: Record<string, string> = {
  json: "json", jsonc: "json", jsonl: "json", ipynb: "json", yaml: "yaml", yml: "yaml", toml: "ini", ini: "ini", cfg: "ini", conf: "ini",
  xml: "xml", html: "xml", htm: "xml", vue: "xml", svelte: "xml", sql: "sql", graphql: "graphql",
  sh: "bash", bash: "bash", ps1: "powershell", psm1: "powershell", bat: "dos", cmd: "dos",
  py: "python", js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "javascript", ts: "typescript", tsx: "typescript",
  rs: "rust", go: "go", java: "java", kt: "kotlin", kts: "kotlin", c: "c", h: "c", cpp: "cpp", hpp: "cpp", cc: "cpp", cxx: "cpp",
  hlsl: "cpp", glsl: "cpp", usf: "cpp", ush: "cpp", shader: "cpp", cs: "csharp", swift: "swift", rb: "ruby", php: "php", lua: "lua",
  css: "css", scss: "scss", less: "less", r: "r", dart: "dart", scala: "scala", gradle: "gradle", m: "objectivec", mm: "objectivec",
  pl: "perl", ex: "elixir", exs: "elixir", hs: "haskell", clj: "clojure", fs: "fsharp", vb: "vbnet", cmake: "cmake", makefile: "makefile",
  dockerfile: "dockerfile", csv: "", tsv: "", txt: "", log: "",
};
export function langOf(name: string): string {
  const e = extOf(name) || name.split(/[\\/]/).pop()!.toLowerCase();
  return LANG[e] ?? "";
}

export function humanSize(n: number): string {
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(0) + " KB";
  return (n / 1024 / 1024).toFixed(1) + " MB";
}
