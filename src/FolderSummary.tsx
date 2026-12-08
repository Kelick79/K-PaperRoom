// 폴더 요약: 트리에서 폴더를 누르면 오른쪽에 그 폴더 안을 보여 준다.
// 새로 디스크를 읽지 않고, 폴더를 열 때 이미 받은 트리(크기·시각·개수 포함)만 쓴다. 그래서 큰 폴더에서도 바로 뜬다.
import { useMemo, useState } from "react";
import Icon from "./Icon";
import { t } from "./i18n";
import { humanSize, kindOf } from "./lib/filetypes";
import { relativeTo, stem } from "./lib/paths";
import { flatten, hasPending, humanCount, metricOf, sumOf, type Metric, type TreeNode } from "./lib/tree";

const FILE_ICON = { md: "file-md", pdf: "file-pdf", docx: "file-word", html: "file-code", text: "file-text", data: "file-data", code: "file-code" } as const;
/** 처음 보여 줄 파일 줄 수 */
const PAGE = 200;
/** "최근 바뀐 문서"에 보일 수 */
const RECENT_N = 8;

function when(sec?: number) {
  if (!sec) return "";
  return new Date(sec * 1000).toLocaleDateString(undefined, { year: "numeric", month: "2-digit", day: "2-digit" });
}

export default function FolderSummary(props: {
  root: string;
  /** 요약할 폴더. 작업 폴더 자체면 node 없이 nodes 만 */
  path: string;
  name: string;
  nodes: TreeNode[];
  metric: Metric;
  onFolder: (p: string) => void;
  onOpen: (p: string) => void;
  onMap: (p: string) => void;
  onScope: (p: string) => void;
  onAsk: (p: string) => void;
}) {
  const { nodes, metric } = props;
  const [limit, setLimit] = useState(PAGE);
  const s = useMemo(() => sumOf(nodes), [nodes]);
  /** 큰 폴더를 여는 중이면 숫자가 아직 다 모이지 않았다 */
  const counting = useMemo(() => hasPending(nodes), [nodes]);
  // 다 센 폴더를 큰 것부터, 아직 세는 폴더는 뒤에
  const dirs = useMemo(
    () => nodes.filter((n) => n.is_dir).sort((a, b) => Number(!!a.pending) - Number(!!b.pending) || metricOf(b, metric) - metricOf(a, metric)),
    [nodes, metric],
  );
  const own = useMemo(() => nodes.filter((n) => !n.is_dir), [nodes]);
  const recent = useMemo(
    () =>
      flatten(nodes)
        .filter((f) => f.mtime)
        .sort((a, b) => (b.mtime ?? 0) - (a.mtime ?? 0))
        .slice(0, RECENT_N),
    [nodes],
  );
  const max = dirs.length ? Math.max(1, metricOf(dirs[0], metric)) : 1;
  const fmt = (v: number) => (metric === "size" ? humanSize(v) : humanCount(v));
  const isRoot = props.path === props.root;

  const fileRow = (f: TreeNode, showDir: boolean) => {
    const kind = kindOf(f.name);
    const rel = relativeTo(props.path, f.path);
    return (
      <li key={f.path}>
        <button className={"fs-row ft-" + kind} onClick={() => props.onOpen(f.path)} title={relativeTo(props.root, f.path)}>
          <Icon name={FILE_ICON[kind]} size={15} className="tree-ficon" />
          <span className="fs-name">
            {kind === "md" ? stem(f.name) : f.name}
            {showDir && rel.includes("\\") && <span className="muted small"> · {rel.slice(0, rel.lastIndexOf("\\"))}</span>}
          </span>
          <span className="fs-meta muted small">{humanSize(f.size ?? 0)}</span>
          <span className="fs-meta muted small">{when(f.mtime)}</span>
        </button>
      </li>
    );
  };

  return (
    <div className="folder-summary">
      <div className="fs-head">
        <Icon name="folder-open" size={22} className="fs-icon" />
        <div className="fs-title">
          <h2>{props.name}</h2>
          <div className="muted small">{isRoot ? props.path : relativeTo(props.root, props.path)}</div>
        </div>
        <span style={{ flex: 1 }} />
        <button className="btn small" onClick={() => props.onAsk(props.path)} title={t("tree.askFolder")}>
          <Icon name="bulb" size={14} /> {t("app.analyze")}
        </button>
        {dirs.length > 0 && !counting && (
          <button className="btn small" onClick={() => props.onMap(props.path)}>
            <Icon name="map" size={14} /> {t("map.title")}
          </button>
        )}
        {!isRoot && (
          <button className="btn small" onClick={() => props.onScope(props.path)}>
            <Icon name="focus" size={14} /> {t("map.scope")}
          </button>
        )}
      </div>
      {counting && (
        <div className="muted small fs-counting">
          <span className="spinner small" /> {t("tree.counting")}
        </div>
      )}
      <div className="fs-stats">
        <div><b>{humanCount(s.md)}</b><span>{t("fs.docs")}</span></div>
        <div><b>{humanCount(s.files)}</b><span>{t("fs.files")}</span></div>
        <div><b>{humanSize(s.size)}</b><span>{t("fs.size")}</span></div>
        <div><b>{humanCount(s.recent)}</b><span>{t("fs.recent")}</span></div>
        <div><b>{humanCount(dirs.length)}</b><span>{t("fs.subfolders")}</span></div>
      </div>

      {dirs.length > 0 && (
        <section>
          <h3>
            {t("fs.subfolders")} <span className="muted small">· {t("map.metric." + metric as "map.metric.md")}</span>
          </h3>
          <ul className="fs-list">
            {dirs.map((d) => {
              const v = metricOf(d, metric);
              return (
                <li key={d.path}>
                  <button className="fs-row dir" onClick={() => props.onFolder(d.path)} title={t("map.tip", { md: d.md ?? 0, files: d.files ?? 0, size: humanSize(d.size ?? 0), recent: d.recent ?? 0 })}>
                    <Icon name="folder" size={15} className="tree-ficon" />
                    <span className="fs-name">{d.name}</span>
                    <span className="fs-bar"><span style={{ width: `${(v / max) * 100}%` }} /></span>
                    <span className="fs-meta small">{d.pending ? <span className="tree-counting">…</span> : fmt(v)}</span>
                    <span className={"fs-meta small" + ((d.recent ?? 0) > 0 ? " fs-hot" : " muted")}>{d.pending ? "" : (d.recent ?? 0) > 0 ? t("fs.changed", { n: d.recent ?? 0 }) : when(d.mtime)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {recent.length > 0 && dirs.length > 0 && (
        <section>
          <h3>{t("fs.latest")}</h3>
          <ul className="fs-list">{recent.map((f) => fileRow(f, true))}</ul>
        </section>
      )}

      {own.length > 0 && (
        <section>
          <h3>
            {t("fs.here")} <span className="muted small">· {own.length}</span>
          </h3>
          <ul className="fs-list">{own.slice(0, limit).map((f) => fileRow(f, false))}</ul>
          {own.length > limit && (
            <button className="btn small" onClick={() => setLimit((l) => l + PAGE * 3)}>
              {t("tree.more", { n: own.length - limit })}
            </button>
          )}
        </section>
      )}
      {!nodes.length && <p className="muted">{t("map.empty")}</p>}
    </div>
  );
}
