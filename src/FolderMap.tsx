// 폴더 지도: 하위 폴더를 규모(문서 수·파일 수·용량)만큼의 사각형으로 보여 준다.
// - 구조는 옆의 트리가 맡고, 이 화면은 "어디가 큰가"만 답한다(사각형이 크기 비교에 빠르다는 비교 연구를 따름).
// - 칸을 누르면 그 폴더로 들어간다(SpaceSniffer·DaisyDisk). 위쪽 경로와 ← 로 올라온다.
// - 작은 폴더는 "기타 n개" 한 칸으로 묶고(DaisyDisk "smaller objects"), 누르면 펼친다.
// - 아래 줄에서 고른 칸을 트리에서 보기(WizTree처럼 두 화면 연결) / 이 폴더만 보기 / 새 창으로 열 수 있다.
import { useEffect, useMemo, useRef, useState } from "react";
import Icon from "./Icon";
import { t } from "./i18n";
import { humanSize } from "./lib/filetypes";
import { basename } from "./lib/paths";
import { findDir, humanCount, METRICS, metricOf, squarify, sumOf, type Metric, type Rect, type TreeNode } from "./lib/tree";

/** 이 비율보다 작은 칸은 "기타"로 묶는다 */
const SMALL = 0.012;
/** 한 화면에 그릴 최대 칸 수 */
const MAX_CELLS = 40;

interface Cell {
  key: string;
  kind: "dir" | "files" | "other";
  label: string;
  value: number;
  node?: TreeNode;
  /** files·other 칸의 합계 */
  files: number;
  md: number;
  size: number;
  recent: number;
  count?: number;
}

function fmt(v: number, m: Metric) {
  return m === "size" ? humanSize(v) : humanCount(v);
}

export default function FolderMap(props: {
  root: string;
  tree: TreeNode[];
  start: string;
  metric: Metric;
  onMetric: (m: Metric) => void;
  onReveal: (p: string) => void;
  onScope: (p: string) => void;
  onNewWindow: (p: string) => void;
  onClose: () => void;
}) {
  const { root, tree, metric } = props;
  const [at, setAt] = useState(props.start);
  const [showSmall, setShowSmall] = useState(false);
  const [pick, setPick] = useState<Cell | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 트리를 다시 읽어 지금 폴더가 사라지면 맨 위로
  const here = useMemo(() => (at === root ? null : findDir(tree, at)), [tree, at, root]);
  useEffect(() => {
    if (at !== root && !here) setAt(root);
  }, [here, at, root]);
  useEffect(() => {
    setShowSmall(false);
    setPick(null);
  }, [at, metric]);

  const level = here ? here.node.children : tree;
  const total = here ? metricOf(here.node, metric) : metricOf({ ...sumOf(tree), name: "", path: root, is_dir: true, children: [] }, metric);

  const cells = useMemo(() => {
    const dirs = level.filter((n) => n.is_dir && metricOf(n, metric) > 0);
    const own = level.filter((n) => !n.is_dir);
    const list: Cell[] = dirs.map((n) => ({
      key: n.path,
      kind: "dir",
      label: n.name,
      value: metricOf(n, metric),
      node: n,
      files: n.files ?? 0,
      md: n.md ?? 0,
      size: n.size ?? 0,
      recent: n.recent ?? 0,
    }));
    if (own.length) {
      const s = sumOf(own);
      const v = metric === "size" ? s.size : metric === "files" ? s.files : s.md;
      if (v > 0) list.push({ key: "#files", kind: "files", label: t("map.ownFiles", { n: own.length }), value: v, ...s, count: own.length });
    }
    list.sort((a, b) => b.value - a.value);
    if (showSmall) return list;
    const sum = list.reduce((a, c) => a + c.value, 0);
    const keep: Cell[] = [];
    const rest: Cell[] = [];
    for (const c of list) (keep.length < MAX_CELLS - 1 && c.value / sum >= SMALL ? keep : rest).push(c);
    if (rest.length === 1) keep.push(rest[0]);
    else if (rest.length) {
      const o: Cell = { key: "#other", kind: "other", label: t("map.other", { n: rest.length }), value: 0, files: 0, md: 0, size: 0, recent: 0, count: rest.length };
      for (const c of rest) {
        o.value += c.value;
        o.files += c.files;
        o.md += c.md;
        o.size += c.size;
        o.recent += c.recent;
      }
      keep.push(o);
    }
    return keep.sort((a, b) => b.value - a.value);
  }, [level, metric, showSmall]);

  const rects: Rect[] = useMemo(() => squarify(cells.map((c) => c.value), { x: 0, y: 0, w: size.w, h: size.h }), [cells, size]);

  const crumbs = [{ path: root, name: basename(root) }, ...(here?.trail ?? []).map((n) => ({ path: n.path, name: n.name }))];
  const up = () => crumbs.length > 1 && setAt(crumbs[crumbs.length - 2].path);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "SELECT") return;
      if (e.key === "Escape") props.onClose();
      else if (e.key === "Backspace") up();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function click(c: Cell) {
    setPick(c);
    if (c.kind === "other") setShowSmall(true);
    else if (c.kind === "dir" && c.node!.children.some((k) => k.is_dir)) setAt(c.node!.path);
  }

  const target = pick?.kind === "dir" ? pick.node!.path : pick?.kind === "files" ? at : null;

  return (
    <div className="map-wrap">
      <div className="graph-bar">
        <b>{t("map.title")}</b>
        <button className="btn small" disabled={crumbs.length < 2} onClick={up} title={t("map.up")}>
          <Icon name="back" size={14} />
        </button>
        <span className="map-crumbs">
          {crumbs.map((c, i) => (
            <span key={c.path}>
              {i > 0 && <span className="muted"> › </span>}
              <button className="link-btn" onClick={() => setAt(c.path)} disabled={i === crumbs.length - 1}>
                {c.name}
              </button>
            </span>
          ))}
          <span className="muted small"> · {fmt(total, metric)}</span>
        </span>
        <span style={{ flex: 1 }} />
        <label className="small muted">
          {t("map.metric")}{" "}
          <select value={metric} onChange={(e) => props.onMetric(e.target.value as Metric)}>
            {METRICS.map((m) => (
              <option key={m} value={m}>
                {t(("map.metric." + m) as "map.metric.md")}
              </option>
            ))}
          </select>
        </label>
        <button className="btn small" onClick={props.onClose}>
          {t("common.close")}
        </button>
      </div>
      <div className="map-box" ref={boxRef}>
        {cells.length === 0 && <div className="graph-empty muted">{t("map.empty")}</div>}
        {cells.map((c, i) => {
          const r = rects[i];
          if (!r || r.w < 1 || r.h < 1) return null;
          // 최근 7일 안에 바뀐 파일 비율만큼 진하게
          const heat = c.files ? Math.min(1, c.recent / c.files) : 0;
          const share = total ? Math.round((c.value / total) * 100) : 0;
          return (
            <button
              key={c.key}
              className={"map-cell k-" + c.kind + (pick?.key === c.key ? " on" : "")}
              style={{
                left: r.x,
                top: r.y,
                width: r.w,
                height: r.h,
                background: `color-mix(in srgb, var(--accent) ${Math.round(10 + heat * 45)}%, var(--card))`,
              }}
              onClick={() => click(c)}
              onMouseEnter={() => setPick(c)}
              title={`${c.label}\n${t("map.tip", { md: c.md, files: c.files, size: humanSize(c.size), recent: c.recent })}`}
            >
              {r.w > 54 && r.h > 22 && (
                <span className="map-label">
                  {c.kind === "dir" && <Icon name="folder" size={13} />} {c.label}
                  {r.h > 40 && (
                    <span className="map-num">
                      {fmt(c.value, metric)} · {share}%
                    </span>
                  )}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="map-foot small">
        {pick ? (
          <>
            <b>{pick.label}</b>
            <span className="muted">{t("map.tip", { md: pick.md, files: pick.files, size: humanSize(pick.size), recent: pick.recent })}</span>
            <span style={{ flex: 1 }} />
            {target && (
              <>
                <button className="btn small" onClick={() => props.onReveal(target)}>
                  {t("map.reveal")}
                </button>
                <button className="btn small" onClick={() => props.onScope(target)}>
                  <Icon name="focus" size={14} /> {t("map.scope")}
                </button>
                <button className="btn small" onClick={() => props.onNewWindow(target)} title={t("map.newWindowTitle")}>
                  <Icon name="window" size={14} />
                </button>
              </>
            )}
          </>
        ) : (
          <span className="muted">{t("map.hint")}</span>
        )}
        {showSmall && (
          <button className="btn small" onClick={() => setShowSmall(false)}>
            {t("map.groupSmall")}
          </button>
        )}
      </div>
    </div>
  );
}
