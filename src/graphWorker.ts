// 그래프 배치 계산(d3-force)을 화면과 다른 스레드에서 돌린다. 계산 중에도 화면이 멈추지 않는다.
// 화면은 점 위치를 받아 한 프레임에 한 번만 그린다.
import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, type Simulation, type SimulationNodeDatum } from "d3-force";

export interface WNode {
  r: number;
  x?: number;
  y?: number;
}
export interface WLink {
  s: number;
  t: number;
  tag: boolean;
}
export type ToWorker =
  | { type: "init"; nodes: WNode[]; links: WLink[]; warm: boolean }
  | { type: "drag"; i: number; x: number; y: number }
  | { type: "release"; i: number }
  | { type: "stop" };
export type FromWorker = { type: "pos"; buf: Float32Array; done: boolean };

type N = SimulationNodeDatum & { r: number };
let sim: Simulation<N, undefined> | null = null;
let nodes: N[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

function post(done: boolean) {
  const buf = new Float32Array(nodes.length * 2);
  for (let i = 0; i < nodes.length; i++) {
    buf[i * 2] = nodes[i].x ?? 0;
    buf[i * 2 + 1] = nodes[i].y ?? 0;
  }
  (self as unknown as Worker).postMessage({ type: "pos", buf, done } satisfies FromWorker, [buf.buffer]);
}

/** 30ms 동안 계산하고 위치를 보낸다. 다 자리 잡으면 멈춘다. */
function run() {
  timer = null;
  if (!sim) return;
  const end = performance.now() + 30;
  do sim.tick();
  while (performance.now() < end && sim.alpha() >= sim.alphaMin());
  const done = sim.alpha() < sim.alphaMin();
  post(done);
  if (!done) timer = setTimeout(run, 0);
}
function kick() {
  if (!timer) timer = setTimeout(run, 0);
}

self.onmessage = (ev: MessageEvent<ToWorker>) => {
  const m = ev.data;
  if (m.type === "init") {
    if (timer) clearTimeout(timer);
    timer = null;
    sim?.stop();
    nodes = m.nodes.map((n) => ({ r: n.r, x: n.x, y: n.y }));
    const big = nodes.length > 2000;
    const charge = forceManyBody<N>().strength(-160);
    if (big) charge.theta(0.95).distanceMax(600);
    sim = forceSimulation<N>(nodes)
      .force(
        "link",
        forceLink<N, { source: number; target: number; tag: boolean }>(m.links.map((l) => ({ source: l.s, target: l.t, tag: l.tag })))
          .distance((l) => (l.tag ? 50 : 70))
          .strength(0.4),
      )
      .force("charge", charge)
      .force("center", forceCenter(0, 0))
      .stop();
    // 겹침 막기는 점이 적을 때만(많으면 비용에 비해 효과가 작다).
    if (nodes.length <= 3000) sim.force("collide", forceCollide<N>((d) => d.r + 4));
    // 점이 많으면 반복 횟수를 줄인다(기본 300 → 약 120).
    if (big) sim.alphaDecay(1 - Math.pow(0.001, 1 / 120));
    // 지난번 자리를 기억해 두었으면 거의 자리 잡은 상태에서 시작한다.
    // (이미 자리 잡은 위치라 조금만 움직여 새 점을 끼워 넣는다.)
    if (m.warm) sim.alpha(0.03).alphaMin(0.005);
    post(false);
    kick();
  } else if (m.type === "drag") {
    const n = nodes[m.i];
    if (!n || !sim) return;
    n.fx = m.x;
    n.fy = m.y;
    sim.alphaTarget(0.2);
    if (sim.alpha() < 0.2) sim.alpha(0.2);
    kick();
  } else if (m.type === "release") {
    const n = nodes[m.i];
    if (!n || !sim) return;
    n.fx = null;
    n.fy = null;
    sim.alphaTarget(0);
  } else if (m.type === "stop") {
    if (timer) clearTimeout(timer);
    timer = null;
    sim?.stop();
    sim = null;
  }
};
