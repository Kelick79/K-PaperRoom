// Windows 경로와 MD 링크 경로를 다루는 작은 도구들.

export const SEP = "\\";

export function dirname(p: string): string {
  const i = Math.max(p.lastIndexOf("\\"), p.lastIndexOf("/"));
  return i >= 0 ? p.slice(0, i) : p;
}

export function basename(p: string): string {
  const i = Math.max(p.lastIndexOf("\\"), p.lastIndexOf("/"));
  return i >= 0 ? p.slice(i + 1) : p;
}

export function stem(p: string): string {
  return basename(p).replace(/\.(md|markdown)$/i, "");
}

/** base 폴더에서 rel 상대 경로를 따라간 절대 경로를 만든다. ".."와 "."를 정리한다. */
export function resolveRelative(baseDir: string, rel: string): string {
  const parts = (baseDir + SEP + rel).split(/[\\/]+/);
  const out: string[] = [];
  for (const part of parts) {
    if (part === "" || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  let joined = out.join(SEP);
  // "C:" 뒤에는 구분자가 있어야 한다.
  if (/^[A-Za-z]:$/.test(out[0] ?? "")) joined = out[0] + SEP + out.slice(1).join(SEP);
  return joined;
}

export function relativeTo(root: string, p: string): string {
  return p.toLowerCase().startsWith(root.toLowerCase()) ? p.slice(root.length).replace(/^[\\/]/, "") : p;
}

export function isExternal(href: string): boolean {
  return /^(https?:|mailto:)/i.test(href);
}
