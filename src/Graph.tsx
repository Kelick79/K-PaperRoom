// 그래프 화면: 문서는 점, [[링크]]는 선. 태그도 점으로 켤 수 있다. 점을 누르면 그 문서로 간다.
//
// 큰 폴더에서도 빠르게:
// - 문서 목록은 Rust 색인(index_docs)에서 바로 받고, 바뀐 파일만 뒤에서 다시 읽는다.
// - 배치 계산은 별도 작업자(graphWorker)에서 돌리고, 화면은 한 프레임에 한 번만 그린다.
// - 선과 점은 색별로 묶어 한 번에 그리고, 글자는 연결 많은 문서·가리킨 문서·확대했을 때 화면 안의 것만 쓴다.
// - 문서가 많으면 처음엔 지금 문서 주변(두 걸음)만 보여 준다.
// - 자리 잡은 점 위치를 기억해 두고 다음에 그 자리에서 시작한다.
import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { basename, dirname, resolveRelative, stem } from "./lib/paths";
import { t } from "./i18n";
import { isInside } from "./lib/tree";
import type { FromWorker, ToWorker } from "./graphWorker";

export interface DocNode {
  rel: string;
  path: string;
  title: string;
  tags: string[];
  links: string[];
}

interface IndexStats {
  stat_ms: number;
  read_ms: number;
  read_count: number;
  skipped_online: number;
  finished_at: number;
}
interface IndexResult {
  root: string;
  docs: DocNode[];
  scanning: boolean;
  stats: IndexStats;
}

export interface GNode {
  id: string;
  label: string;
  kind: "doc" | "tag" | "missing";
  path?: string;
  group: string;
  degree: number;
}
export interface GLink {
  source: string;
  target: string;
  kind: "link" | "tag";
}

const PALETTE = ["#2563eb", "#16a34a", "#d97706", "#9333ea", "#db2777", "#0891b2", "#65a30d", "#dc2626", "#4f46e5", "#0d9488"];
/** 문서가 이보다 많으면 처음엔 지금 문서 주변만 보여 준다. */
export const LOCAL_AUTO = 1500;
/** 늘 이름을 쓰는 "연결 많은 문서" 수 */
const TOP_LABELS = 40;
/** 확대했을 때 화면 안에서 이름을 쓰는 최대 수 */
const MAX_LABELS = 400;

/** 문서 목록에서 그래프 데이터를 만든다. */
export function buildGraph(docs: DocNode[], opts: { tags: boolean; index: boolean; missing: boolean }) {
  const visible = docs.filter((d) => opts.index || basename(d.rel) !== "_index.md");
  const byStem = new Map<string, DocNode>();
  const byPath = new Map<string, DocNode>();
  for (const d of visible) {
    const k = stem(d.rel).toLowerCase();
    if (!byStem.has(k)) byStem.set(k, d);
    byPath.set(d.path.toLowerCase(), d);
  }
  const groups = new Map<string, number>();
  const groupOf = (rel: string) => (/[\\/]/.test(rel) ? rel.split(/[\\/]/)[0] : t("graph.top"));
  const nodes = new Map<string, GNode>();
  for (const d of visible) {
    const g = groupOf(d.rel);
    if (!groups.has(g)) groups.set(g, groups.size);
    nodes.set(d.rel, { id: d.rel, label: stem(d.rel), kind: "doc", path: d.path, group: g, degree: 0 });
  }
  const links: GLink[] = [];
  const seen = new Set<string>();
  const add = (a: string, b: string, kind: GLink["kind"]) => {
    if (a === b) return;
    const key = a < b ? a + "|" + b : b + "|" + a;
    if (seen.has(key)) return;
    seen.add(key);
    links.push({ source: a, target: b, kind });
    nodes.get(a)!.degree++;
    nodes.get(b)!.degree++;
  };
  for (const d of visible) {
    for (const l of d.links) {
      let hit: DocNode | undefined;
      if (l.startsWith("./")) {
        let rel = l.slice(2);
        try {
          rel = decodeURIComponent(rel);
        } catch {}
        hit = byPath.get(resolveRelative(dirname(d.path), rel).toLowerCase());
      } else hit = byStem.get(basename(l).replace(/\.(md|markdown)$/i, "").toLowerCase());
      if (hit) add(d.rel, hit.rel, "link");
      else if (opts.missing && !l.startsWith("./")) {
        const id = "missing:" + l.toLowerCase();
        if (!nodes.has(id)) nodes.set(id, { id, label: l, kind: "missing", group: "", degree: 0 });
        add(d.rel, id, "link");
      }
    }
    if (opts.tags)
      for (const tag of d.tags) {
        const id = "tag:" + tag.toLowerCase();
        if (!nodes.has(id)) nodes.set(id, { id, label: "#" + tag, kind: "tag", group: "", degree: 0 });
        add(d.rel, id, "tag");
      }
  }
  return { nodes: [...nodes.values()], links, groups: [...groups.keys()] };
}

/** 시작 점에서 문서 링크로 steps 걸음 안에 있는 문서와, 그 문서들의 태그만 남긴다.
 *  (태그를 걸음에 넣으면 태그 하나가 수백 문서를 끌어와 "주변"이 아니게 된다.) */
export function neighborhood(g: ReturnType<typeof buildGraph>, startId: string, steps: number) {
  const adj = new Map<string, string[]>();
  for (const l of g.links) {
    if (l.kind !== "link") continue;
    (adj.get(l.source) ?? adj.set(l.source, []).get(l.source)!).push(l.target);
    (adj.get(l.target) ?? adj.set(l.target, []).get(l.target)!).push(l.source);
  }
  const near = new Set([startId]);
  let frontier = [startId];
  for (let s = 0; s < steps; s++) {
    const next: string[] = [];
    for (const id of frontier)
      for (const n of adj.get(id) ?? [])
        if (!near.has(n)) {
          near.add(n);
          next.push(n);
        }
    frontier = next;
  }
  for (const l of g.links) if (l.kind === "tag" && near.has(l.source)) near.add(l.target);
  const nodes = g.nodes.filter((n) => near.has(n.id));
  const links = g.links.filter((l) => near.has(l.source) && near.has(l.target));
  // 보이는 연결 수로 점 크기를 다시 정한다.
  const deg = new Map<string, number>();
  for (const l of links) {
    deg.set(l.source, (deg.get(l.source) ?? 0) + 1);
    deg.set(l.target, (deg.get(l.target) ?? 0) + 1);
  }
  return { ...g, nodes: nodes.map((n) => ({ ...n, degree: deg.get(n.id) ?? 0 })), links };
}

function radius(n: GNode) {
  return n.kind === "doc" ? 4 + Math.min(10, Math.sqrt(n.degree) * 2.2) : n.kind === "tag" ? 3.5 : 3;
}
const sec = (ms: number) => (ms / 1000).toFixed(ms < 10000 ? 1 : 0);

export default function Graph(props: { root: string; current: string | null; onOpen: (p: string) => void; onClose: () => void; showTags?: boolean; showIndex?: boolean; scope?: string | null }) {
  const [docs, setDocs] = useState<DocNode[] | null>(null);
  const [readMs, setReadMs] = useState<number | null>(null);
  const [stats, setStats] = useState<IndexStats | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [layoutMs, setLayoutMs] = useState<number | null>(null);
  const [showTags, setShowTags] = useState(props.showTags ?? true);
  const [showIndex, setShowIndex] = useState(props.showIndex ?? false);
  const [showMissing, setShowMissing] = useState(false);
  /** null = 자동(문서가 많으면 주변만) */
  const [localPick, setLocalPick] = useState<boolean | null>(null);
  const [hover, setHover] = useState<GNode | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const view = useRef({ x: 0, y: 0, k: 1 });
  /** 점 위치 기억(상대 경로·태그 id → [x, y]). 색인이 갱신돼 다시 그릴 때도 이어 쓴다. */
  const memory = useRef<Map<string, [number, number]> | null>(null);
  const currentRef = useRef(props.current);
  currentRef.current = props.current;
  const redraw = useRef<() => void>(() => {});

  // 색인 받기: 저장된 것을 바로 받고, 뒤에서 바뀐 파일만 다시 읽는다. 끝나면 다시 받는다.
  // - 이벤트 듣기를 먼저 걸어 둔 뒤에 색인을 부른다(작은 폴더는 갱신이 너무 빨리 끝나 알림을 놓칠 수 있다).
  // - 이벤트의 폴더는 Rust 가 돌려준 root 와 비교한다(화면 경로와 모양이 다를 수 있다).
  useEffect(() => {
    let alive = true;
    let indexRoot: string | null = null;
    const mine = (r: string) => indexRoot !== null && sameRoot(r, indexRoot);
    const t0 = performance.now();
    const fetchIndex = (refresh: boolean, first = false) =>
      invoke<IndexResult>("index_docs", { refresh })
        .then((r) => {
          if (!alive) return;
          indexRoot = r.root;
          if (first) setReadMs(performance.now() - t0);
          setStats(r.stats);
          // 처음 여는 폴더면(색인이 비어 있음) 다 읽을 때까지 기다린다.
          if (r.docs.length || !r.scanning) setDocs(r.docs);
          if (!r.scanning) setProgress(null);
          return r;
        })
        .catch(() => {
          if (alive) setDocs([]);
          return null;
        });
    const pending: Promise<() => void>[] = [
      listen<{ root: string; done: number; total: number }>("index-progress", (e) => {
        if (alive && mine(e.payload.root)) setProgress({ done: e.payload.done, total: e.payload.total });
      }),
      listen<{ root: string; total: number }>("index-updated", (e) => {
        if (!alive || !mine(e.payload.root)) return;
        setProgress(null);
        // 바뀐 게 없으면 문서 목록은 그대로 둔다(그래프를 다시 배치하지 않게).
        if (e.payload.total > 0) fetchIndex(false, true);
        else invoke<IndexResult>("index_docs", { refresh: false }).then((r) => alive && setStats(r.stats)).catch(() => {});
      }),
    ];
    Promise.all(pending)
      // 기억해 둔 점 위치를 먼저 받아야 그 자리에서 시작할 수 있다.
      .then(() => invoke<Record<string, [number, number]> | null>("load_layout").catch(() => null))
      .then((lay) => {
        if (!memory.current) memory.current = new Map(Object.entries(lay ?? {}));
        return fetchIndex(true, true);
      })
      .then((r) => {
        // 그래도 알림을 놓쳤을 때를 위한 안전망: 첫 갱신이 끝날 때까지 2초마다 확인한다.
        if (!r || !r.scanning) return;
        const tick = () =>
          alive &&
          invoke<IndexResult>("index_docs", { refresh: false })
            .then((x) => {
              if (!alive) return;
              if (x.scanning) return void setTimeout(tick, 2000);
              setDocs((d) => (d && d.length === x.docs.length ? d : x.docs));
              setStats(x.stats);
              setProgress(null);
            })
            .catch(() => {});
        setTimeout(tick, 2000);
      });
    // 창으로 돌아오면 바깥(Obsidian, CLI)에서 바뀐 파일이 있는지 다시 훑는다.
    const onFocus = () => invoke("index_docs", { refresh: true }).catch(() => {});
    window.addEventListener("focus", onFocus);
    return () => {
      alive = false;
      pending.forEach((u) => u.then((f) => f()));
      window.removeEventListener("focus", onFocus);
    };
  }, [props.root]);

  const docCount = docs?.length ?? 0;
  const big = docCount > LOCAL_AUTO;
  const local = (localPick ?? big) && !!props.current;
  const localKey = local ? props.current : null;

  const graph = useMemo(() => {
    if (!docs) return null;
    // 범위 좁히기: 그 폴더 안 문서만(밖으로 나가는 링크는 "없는 문서"로 보이지 않게 지운다)
    const scope = props.scope;
    const g = buildGraph(scope ? docs.filter((d) => isInside(d.path, scope)) : docs, { tags: showTags, index: showIndex, missing: showMissing && !scope });
    if (localKey) {
      const cur = g.nodes.find((n) => n.path?.toLowerCase() === localKey.toLowerCase());
      if (cur) return neighborhood(g, cur.id, 2);
    }
    return g;
  }, [docs, showTags, showIndex, showMissing, localKey, props.scope]);

  // 지금 문서가 바뀌면 다시 배치하지 않고 강조만 옮긴다.
  useEffect(() => redraw.current(), [props.current]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !graph) return;
    const ctx = canvas.getContext("2d")!;
    const dpr = window.devicePixelRatio || 1;
    let W = 0, H = 0;
    const resize = () => {
      W = canvas.clientWidth;
      H = canvas.clientHeight;
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      schedule();
    };
    const nodes = graph.nodes;
    const N = nodes.length;
    const idx = new Map(nodes.map((n, i) => [n.id, i]));
    const ls = graph.links.map((l) => ({ s: idx.get(l.source)!, t: idx.get(l.target)!, tag: l.kind === "tag" }));
    const adj: number[][] = nodes.map(() => []);
    for (const l of ls) {
      adj[l.s].push(l.t);
      adj[l.t].push(l.s);
    }
    const rad = nodes.map(radius);
    const pos = new Float32Array(N * 2);

    // 기억해 둔 자리에서 시작한다. 처음 보는 점은 연결된 점 옆에 둔다.
    const mem = memory.current ?? new Map<string, [number, number]>();
    let known = 0;
    const has = new Uint8Array(N);
    nodes.forEach((n, i) => {
      const p = mem.get(n.id);
      if (p) {
        pos[i * 2] = p[0];
        pos[i * 2 + 1] = p[1];
        has[i] = 1;
        known++;
      }
    });
    const warm = N > 0 && known / N > 0.8;
    const init = nodes.map((_, i) => {
      if (has[i]) return { r: rad[i], x: pos[i * 2], y: pos[i * 2 + 1] };
      if (warm) {
        const j = adj[i].find((j) => has[j]);
        if (j !== undefined) return { r: rad[i], x: pos[j * 2] + (Math.random() - 0.5) * 30, y: pos[j * 2 + 1] + (Math.random() - 0.5) * 30 };
      }
      return { r: rad[i] };
    });

    const css = getComputedStyle(document.documentElement);
    const text = css.getPropertyValue("--text").trim() || "#222";
    const muted = css.getPropertyValue("--muted").trim() || "#888";
    const border = css.getPropertyValue("--border").trim() || "#ddd";
    const colorOf = nodes.map((n) => (n.kind === "tag" ? "#f5b400" : n.kind === "missing" ? muted : PALETTE[graph.groups.indexOf(n.group) % PALETTE.length]));
    const colors = [...new Set(colorOf)];
    const top = nodes.map((_, i) => i).sort((a, b) => nodes[b].degree - nodes[a].degree).slice(0, TOP_LABELS);
    let hovered = -1;

    function draw() {
      const { x, y, k } = view.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.translate(x, y);
      ctx.scale(k, k);
      // 화면에 보이는 영역(월드 좌표)
      const x0 = -x / k - 20, y0 = -y / k - 20, x1 = (W - x) / k + 20, y1 = (H - y) / k + 20;
      const inView = (i: number) => {
        const px = pos[i * 2], py = pos[i * 2 + 1];
        return px > x0 && px < x1 && py > y0 && py < y1;
      };
      const near = new Set<number>();
      if (hovered >= 0) {
        near.add(hovered);
        for (const j of adj[hovered]) near.add(j);
      }
      const dimAll = hovered >= 0;
      // 선: 종류별로 한 번에
      ctx.lineWidth = 1 / k;
      ctx.strokeStyle = border;
      for (const tag of [false, true]) {
        ctx.globalAlpha = dimAll ? 0.25 : tag ? 0.6 : 0.9;
        if (tag) ctx.setLineDash([3 / k, 3 / k]);
        ctx.beginPath();
        for (const l of ls) {
          if (l.tag !== tag) continue;
          ctx.moveTo(pos[l.s * 2], pos[l.s * 2 + 1]);
          ctx.lineTo(pos[l.t * 2], pos[l.t * 2 + 1]);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (hovered >= 0) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = colorOf[hovered];
        ctx.lineWidth = 1.6 / k;
        ctx.beginPath();
        for (const j of adj[hovered]) {
          ctx.moveTo(pos[hovered * 2], pos[hovered * 2 + 1]);
          ctx.lineTo(pos[j * 2], pos[j * 2 + 1]);
        }
        ctx.stroke();
      }
      // 점: 색별로 한 번에
      for (const c of colors) {
        for (const pass of dimAll ? [0, 1] : [1]) {
          ctx.globalAlpha = pass ? 1 : 0.25;
          ctx.fillStyle = c;
          ctx.beginPath();
          for (let i = 0; i < N; i++) {
            if (colorOf[i] !== c || !inView(i)) continue;
            if (dimAll && (pass === 1) !== near.has(i)) continue;
            const px = pos[i * 2], py = pos[i * 2 + 1];
            ctx.moveTo(px + rad[i], py);
            ctx.arc(px, py, rad[i], 0, Math.PI * 2);
          }
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      // 지금 문서 테두리
      const cur = currentRef.current?.toLowerCase();
      const curIdx = cur ? nodes.findIndex((n) => n.path?.toLowerCase() === cur) : -1;
      if (curIdx >= 0) {
        ctx.strokeStyle = text;
        ctx.lineWidth = 2 / k;
        ctx.beginPath();
        ctx.arc(pos[curIdx * 2], pos[curIdx * 2 + 1], rad[curIdx], 0, Math.PI * 2);
        ctx.stroke();
      }
      // 이름: 가리킨 점과 이웃, 지금 문서, 연결 많은 문서, 확대했으면 화면 안의 점
      const labels = new Set<number>(near);
      if (curIdx >= 0) labels.add(curIdx);
      for (const i of top) if (!dimAll || near.has(i)) labels.add(i);
      if (N < 120 || k > 1.4) {
        for (let i = 0; i < N && labels.size < MAX_LABELS; i++) if (inView(i) && (!dimAll || near.has(i))) labels.add(i);
      }
      const fs = 1 / Math.max(1, k * 0.8);
      ctx.textAlign = "center";
      for (const i of labels) {
        if (!inView(i)) continue;
        const n = nodes[i];
        ctx.fillStyle = n.kind === "doc" ? text : muted;
        ctx.font = `${(n.kind === "doc" ? 11 : 10) * fs}px Pretendard, "Malgun Gothic", sans-serif`;
        ctx.fillText(n.label, pos[i * 2], pos[i * 2 + 1] + rad[i] + 11 * fs);
      }
    }
    let raf = 0;
    function schedule() {
      if (!raf)
        raf = requestAnimationFrame(() => {
          raf = 0;
          draw();
        });
    }
    redraw.current = schedule;

    // 배치 계산 작업자
    const worker = new Worker(new URL("./graphWorker.ts", import.meta.url), { type: "module" });
    const send = (m: ToWorker) => worker.postMessage(m);
    const tStart = performance.now();
    let timed = false;
    let saveTimer = 0;
    // 사용자가 끌거나 확대하기 전까지는 전체가 화면에 들어오게 맞춘다.
    let touched = false;
    const fit = () => {
      if (touched || N === 0) return;
      let ax = Infinity, ay = Infinity, bx = -Infinity, by = -Infinity;
      for (let i = 0; i < N; i++) {
        const px = pos[i * 2], py = pos[i * 2 + 1];
        if (px < ax) ax = px;
        if (px > bx) bx = px;
        if (py < ay) ay = py;
        if (py > by) by = py;
      }
      const k = Math.min(2, Math.max(0.05, Math.min((W - 60) / Math.max(1, bx - ax), (H - 90) / Math.max(1, by - ay))));
      view.current = { k, x: W / 2 - ((ax + bx) / 2) * k, y: H / 2 - ((ay + by) / 2) * k };
    };
    worker.onmessage = (ev: MessageEvent<FromWorker>) => {
      pos.set(ev.data.buf);
      fit();
      schedule();
      if (ev.data.done) {
        if (!timed) {
          timed = true;
          setLayoutMs(performance.now() - tStart);
        }
        // 자리 잡은 위치를 기억한다(문서 점만 파일에 저장).
        const m = memory.current ?? (memory.current = new Map());
        nodes.forEach((n, i) => m.set(n.id, [Math.round(pos[i * 2]), Math.round(pos[i * 2 + 1])]));
        clearTimeout(saveTimer);
        saveTimer = window.setTimeout(() => {
          const out: Record<string, [number, number]> = {};
          for (const [id, p] of m) if (!id.startsWith("tag:") && !id.startsWith("missing:")) out[id] = p;
          invoke("save_layout", { layout: out }).catch(() => {});
        }, 800);
      }
    };
    send({ type: "init", nodes: init, links: ls, warm });

    W = canvas.clientWidth;
    H = canvas.clientHeight;
    view.current = { x: W / 2, y: H / 2, k: 1 };
    resize();

    const toWorld = (ev: MouseEvent) => {
      const r = canvas.getBoundingClientRect();
      const { x, y, k } = view.current;
      return [(ev.clientX - r.left - x) / k, (ev.clientY - r.top - y) / k];
    };
    const pick = (ev: MouseEvent) => {
      const [wx, wy] = toWorld(ev);
      let best = -1, bd = Infinity;
      for (let i = 0; i < N; i++) {
        const d = Math.hypot(pos[i * 2] - wx, pos[i * 2 + 1] - wy);
        if (d < rad[i] + 6 && d < bd) (best = i), (bd = d);
      }
      return best;
    };
    let drag: { node: number; sx: number; sy: number; vx: number; vy: number; moved: boolean } | null = null;
    const down = (ev: MouseEvent) => {
      const n = pick(ev);
      drag = { node: n, sx: ev.clientX, sy: ev.clientY, vx: view.current.x, vy: view.current.y, moved: false };
      touched = true;
    };
    const move = (ev: MouseEvent) => {
      if (drag) {
        if (Math.hypot(ev.clientX - drag.sx, ev.clientY - drag.sy) > 3) drag.moved = true;
        if (drag.node >= 0) {
          if (!drag.moved) return;
          const [wx, wy] = toWorld(ev);
          pos[drag.node * 2] = wx;
          pos[drag.node * 2 + 1] = wy;
          send({ type: "drag", i: drag.node, x: wx, y: wy });
        } else {
          view.current.x = drag.vx + ev.clientX - drag.sx;
          view.current.y = drag.vy + ev.clientY - drag.sy;
        }
        schedule();
        return;
      }
      const n = pick(ev);
      if (n !== hovered) {
        hovered = n;
        setHover(n >= 0 ? nodes[n] : null);
        canvas.style.cursor = n >= 0 ? "pointer" : "grab";
        schedule();
      }
    };
    const up = () => {
      if (drag && drag.node >= 0) {
        if (drag.moved) send({ type: "release", i: drag.node });
        else if (nodes[drag.node].path) props.onOpen(nodes[drag.node].path!);
      }
      drag = null;
    };
    const wheel = (ev: WheelEvent) => {
      ev.preventDefault();
      touched = true;
      const r = canvas.getBoundingClientRect();
      const mx = ev.clientX - r.left, my = ev.clientY - r.top;
      const v = view.current;
      const nk = Math.min(5, Math.max(0.05, v.k * (ev.deltaY < 0 ? 1.12 : 1 / 1.12)));
      v.x = mx - ((mx - v.x) * nk) / v.k;
      v.y = my - ((my - v.y) * nk) / v.k;
      v.k = nk;
      schedule();
    };
    canvas.addEventListener("mousedown", down);
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    canvas.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("resize", resize);
    return () => {
      send({ type: "stop" });
      worker.terminate();
      cancelAnimationFrame(raf);
      redraw.current = () => {};
      canvas.removeEventListener("mousedown", down);
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      canvas.removeEventListener("wheel", wheel);
      window.removeEventListener("resize", resize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph]);

  const shownDocs = graph?.nodes.filter((n) => n.kind === "doc").length ?? 0;
  const isolated = graph?.nodes.filter((n) => n.kind === "doc" && n.degree === 0).length ?? 0;

  return (
    <div className="graph-wrap">
      <div className="graph-bar">
        <b>{t("graph.title")}</b>
        {props.scope && <span className="chip">{t("scope.chip", { name: basename(props.scope) })}</span>}
        <span className="muted small">
          {t("graph.stats", { docs: shownDocs, links: graph?.links.filter((l) => l.kind === "link").length ?? 0, isolated })}
        </span>
        <span style={{ flex: 1 }} />
        <label className="check small" title={big ? t("graph.autoLocal", { n: LOCAL_AUTO }) : undefined}>
          <input type="checkbox" checked={local} onChange={(e) => setLocalPick(e.target.checked)} disabled={!props.current} />
          {t("graph.local")}
        </label>
        <label className="check small">
          <input type="checkbox" checked={showTags} onChange={(e) => setShowTags(e.target.checked)} />
          {t("app.tags")}
        </label>
        <label className="check small">
          <input type="checkbox" checked={showMissing} onChange={(e) => setShowMissing(e.target.checked)} />
          {t("graph.missing")}
        </label>
        <label className="check small">
          <input type="checkbox" checked={showIndex} onChange={(e) => setShowIndex(e.target.checked)} />
          {t("tree.index")}
        </label>
        <button className="btn small" onClick={props.onClose}>
          {t("common.close")}
        </button>
      </div>
      <canvas ref={canvasRef} className="graph-canvas" />
      {graph && (
        <div className="graph-legend">
          {graph.groups.slice(0, 12).map((g, i) => (
            <span key={g}>
              <i style={{ background: PALETTE[i % PALETTE.length] }} />
              {g}
            </span>
          ))}
          {showTags && (
            <span>
              <i style={{ background: "#f5b400" }} />
              {t("app.tags")}
            </span>
          )}
        </div>
      )}
      {hover && <div className="graph-hover">{hover.kind === "doc" ? hover.id : hover.label} · {t("graph.degree", { n: hover.degree })}</div>}
      {!docs && <div className="graph-empty muted">{progress ? t("graph.firstIndex", { done: progress.done, total: progress.total }) : t("graph.reading")}</div>}
      <div className="graph-help muted small">
        {big && local && <div>{t("graph.autoLocal", { n: LOCAL_AUTO })}</div>}
        {docs && progress && <div>{t("graph.updating", { done: progress.done, total: progress.total })}</div>}
        {stats && stats.skipped_online > 0 && <div>{t("graph.skippedOnline", { n: stats.skipped_online })}</div>}
        {readMs !== null && (
          <div title={stats ? t("graph.timingDetail", { stat: sec(stats.stat_ms), read: sec(stats.read_ms), n: stats.read_count }) : undefined}>
            {t("graph.timing", { read: sec(readMs), layout: layoutMs === null ? "…" : sec(layoutMs) })}
          </div>
        )}
        <div>{t("graph.help")}</div>
      </div>
    </div>
  );
}

function sameRoot(a: string, b: string) {
  const norm = (s: string) => s.replace(/^\\\\\?\\/, "").replace(/[\\/]+$/, "").toLowerCase();
  return norm(a) === norm(b);
}
