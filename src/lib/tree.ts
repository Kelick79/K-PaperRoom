// 폴더 트리 자료와, 폴더 규모(트리 줄 숫자·막대, 폴더 지도)를 계산하는 도구.

export interface TreeNode {
  name: string;
  path: string;
  is_dir: boolean;
  children: TreeNode[];
  /** 파일이면 크기, 폴더면 안에 보이는 파일 크기 합(바이트) */
  size?: number;
  /** 폴더 안(하위 포함)에 보이는 파일 수 / MD 수 / 최근 7일 안에 바뀐 수 */
  files?: number;
  md?: number;
  recent?: number;
  /** 마지막으로 바뀐 때(유닉스 초) */
  mtime?: number;
}

/** 규모를 잴 기준: MD 문서 수, 보이는 파일 수, 용량 */
export type Metric = "md" | "files" | "size";
export const METRICS: Metric[] = ["md", "files", "size"];

export function metricOf(n: TreeNode, m: Metric): number {
  if (m === "size") return n.size ?? 0;
  if (m === "files") return n.files ?? (n.is_dir ? 0 : 1);
  return n.md ?? 0;
}

export function flatten(nodes: TreeNode[], out: TreeNode[] = []): TreeNode[] {
  for (const n of nodes) {
    if (n.is_dir) flatten(n.children, out);
    else out.push(n);
  }
  return out;
}

export function filterTree(nodes: TreeNode[], q: string): TreeNode[] {
  if (!q) return nodes;
  const res: TreeNode[] = [];
  for (const n of nodes) {
    if (n.is_dir) {
      const c = filterTree(n.children, q);
      if (c.length) res.push({ ...n, children: c });
    } else if (n.name.toLowerCase().includes(q)) res.push(n);
  }
  return res;
}

const lower = (s: string) => s.replace(/[\\/]+$/, "").toLowerCase();

/** p 가 dir 자신이거나 그 안에 있으면 true (대소문자 무시, \ 와 / 모두) */
export function isInside(p: string, dir: string): boolean {
  const a = lower(p);
  const b = lower(dir);
  return a === b || a.startsWith(b + "\\") || a.startsWith(b + "/");
}

/** 경로로 폴더 노드를 찾는다. 가는 길의 폴더들도 함께 준다. */
export function findDir(nodes: TreeNode[], path: string): { node: TreeNode; trail: TreeNode[] } | null {
  const trail: TreeNode[] = [];
  let level = nodes;
  for (;;) {
    const next = level.find((n) => n.is_dir && isInside(path, n.path));
    if (!next) return null;
    trail.push(next);
    if (lower(next.path) === lower(path)) return { node: next, trail };
    level = next.children;
  }
}

/** 폴더 하나의 합계(맨 위 목록처럼 노드가 없는 곳에 쓴다) */
export function sumOf(nodes: TreeNode[]): Required<Pick<TreeNode, "size" | "files" | "md" | "recent">> {
  const s = { size: 0, files: 0, md: 0, recent: 0 };
  for (const n of nodes) {
    s.size += n.size ?? 0;
    s.files += n.files ?? (n.is_dir ? 0 : 1);
    s.md += n.md ?? 0;
    s.recent += n.recent ?? 0;
  }
  return s;
}

export function humanCount(n: number): string {
  if (n >= 10000) return Math.round(n / 1000) + "k";
  if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, "") + "k";
  return String(n);
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * 정사각형에 가깝게 나누는 트리맵 배치(Bruls·Huizing·van Wijk의 squarified).
 * values 는 큰 것부터 정렬되어 있어야 한다. 값이 0 이하인 항목은 빈 사각형을 받는다.
 */
export function squarify(values: number[], box: Rect): Rect[] {
  const out: Rect[] = values.map(() => ({ x: box.x, y: box.y, w: 0, h: 0 }));
  const total = values.reduce((a, v) => a + Math.max(0, v), 0);
  if (total <= 0 || box.w <= 0 || box.h <= 0) return out;
  const scale = (box.w * box.h) / total;
  const areas = values.map((v) => Math.max(0, v) * scale);
  let { x, y, w, h } = box;
  let i = 0;
  const worst = (row: number[], side: number) => {
    const s = row.reduce((a, b) => a + b, 0);
    const mx = Math.max(...row);
    const mn = Math.min(...row);
    return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn));
  };
  while (i < areas.length && areas[i] > 0) {
    const side = Math.min(w, h);
    const row = [areas[i]];
    let j = i + 1;
    while (j < areas.length && areas[j] > 0 && worst([...row, areas[j]], side) <= worst(row, side)) {
      row.push(areas[j]);
      j++;
    }
    const s = row.reduce((a, b) => a + b, 0);
    if (w >= h) {
      // 왼쪽에 세로 한 줄
      const rw = s / h;
      let yy = y;
      row.forEach((a, k) => {
        const rh = a / rw;
        out[i + k] = { x, y: yy, w: rw, h: rh };
        yy += rh;
      });
      x += rw;
      w -= rw;
    } else {
      const rh = s / w;
      let xx = x;
      row.forEach((a, k) => {
        const rw = a / rh;
        out[i + k] = { x: xx, y, w: rw, h: rh };
        xx += rw;
      });
      y += rh;
      h -= rh;
    }
    i = j;
  }
  return out;
}
