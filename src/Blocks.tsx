// 문서 안의 특별한 코드 블록을 그림으로 그린다.
//   ```mermaid  → 다이어그램(흐름도, 순서도, 간트 등)
//   ```chart    → 차트(JSON: 막대·선·원)
//   ```svg      → SVG 그림(스크립트는 지운다)
import { useEffect, useId, useState } from "react";
import DOMPurify from "dompurify";
import { t, dateLocale } from "./i18n";

let mermaidLoader: Promise<typeof import("mermaid").default> | null = null;
function loadMermaid() {
  if (!mermaidLoader)
    mermaidLoader = import("mermaid").then((m) => {
      const dark = document.documentElement.getAttribute("data-theme") === "dark" ||
        (!document.documentElement.getAttribute("data-theme") && matchMedia("(prefers-color-scheme: dark)").matches);
      m.default.initialize({ startOnLoad: false, securityLevel: "strict", theme: dark ? "dark" : "default", fontFamily: "Pretendard, 'Malgun Gothic', sans-serif" });
      return m.default;
    });
  return mermaidLoader;
}

function BlockError({ title, msg, code }: { title: string; msg: string; code: string }) {
  return (
    <div className="block-error">
      <div>
        ⚠ {title}: {msg}
      </div>
      <pre>{code}</pre>
    </div>
  );
}

export function Mermaid({ code }: { code: string }) {
  const id = "mmd" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const [svg, setSvg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    loadMermaid()
      .then((m) => m.render(id, code))
      .then((r) => alive && (setSvg(r.svg), setErr(null)))
      .catch((e) => alive && setErr(String(e?.message ?? e).slice(0, 300)));
    return () => {
      alive = false;
    };
  }, [code, id]);
  if (err) return <BlockError title={t("block.diagramFail")} msg={err} code={code} />;
  if (!svg) return <div className="block-loading">{t("block.diagramDrawing")}</div>;
  return <div className="diagram" dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function SvgBlock({ code }: { code: string }) {
  const clean = DOMPurify.sanitize(code, { USE_PROFILES: { svg: true, svgFilters: true } });
  if (!clean.trim()) return <BlockError title={t("block.svgFail")} msg={t("block.svgEmpty")} code={code} />;
  return <div className="diagram" dangerouslySetInnerHTML={{ __html: clean }} />;
}

// ---------- 차트 ----------

interface ChartSpec {
  type?: "bar" | "line" | "pie" | "hbar";
  title?: string;
  labels: string[];
  series: { name?: string; data: number[] }[];
  unit?: string;
}

const COLORS = ["#2563eb", "#16a34a", "#d97706", "#9333ea", "#db2777", "#0891b2", "#65a30d", "#dc2626"];

function fmt(n: number) {
  return Math.abs(n) >= 1000 ? n.toLocaleString(dateLocale()) : String(Math.round(n * 100) / 100);
}

export function Chart({ code }: { code: string }) {
  let spec: ChartSpec;
  try {
    spec = JSON.parse(code);
    if (!Array.isArray(spec.labels) || !Array.isArray(spec.series)) throw new Error(t("block.chartNeedsData"));
  } catch (e) {
    return <BlockError title={t("block.chartFail")} msg={String((e as Error).message)} code={code} />;
  }
  const type = spec.type ?? "bar";
  const unit = spec.unit ?? "";
  const series = spec.series.map((s) => ({ name: s.name ?? "", data: s.data.map((v) => Number(v) || 0) }));
  const legend = series.length > 1 || type === "pie";

  if (type === "pie") {
    const data = series[0]?.data ?? [];
    const total = data.reduce((a, b) => a + b, 0) || 1;
    let a0 = -Math.PI / 2;
    const R = 90, C = 110;
    return (
      <figure className="chart">
        {spec.title && <figcaption>{spec.title}</figcaption>}
        <div className="chart-pie">
          <svg viewBox="0 0 220 220" width="220" height="220">
            {data.map((v, i) => {
              const a1 = a0 + (v / total) * Math.PI * 2;
              const large = a1 - a0 > Math.PI ? 1 : 0;
              const d = `M${C},${C} L${C + R * Math.cos(a0)},${C + R * Math.sin(a0)} A${R},${R} 0 ${large} 1 ${C + R * Math.cos(a1)},${C + R * Math.sin(a1)} Z`;
              a0 = a1;
              return <path key={i} d={d} fill={COLORS[i % COLORS.length]} stroke="var(--bg)" strokeWidth="2" />;
            })}
          </svg>
          <ul className="chart-legend">
            {spec.labels.map((l, i) => (
              <li key={i}>
                <i style={{ background: COLORS[i % COLORS.length] }} />
                {l} <b>{fmt(data[i] ?? 0)}{unit}</b> <span className="muted">({Math.round(((data[i] ?? 0) / total) * 100)}%)</span>
              </li>
            ))}
          </ul>
        </div>
      </figure>
    );
  }

  const W = 640, H = type === "hbar" ? Math.max(160, spec.labels.length * 34 + 40) : 280;
  const pad = { l: type === "hbar" ? 110 : 48, r: 16, t: 14, b: type === "hbar" ? 24 : 40 };
  const all = series.flatMap((s) => s.data);
  const max = Math.max(0, ...all), min = Math.min(0, ...all);
  const span = max - min || 1;
  const ticks = 4;
  const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
  const n = spec.labels.length;

  return (
    <figure className="chart">
      {spec.title && <figcaption>{spec.title}</figcaption>}
      <svg viewBox={`0 0 ${W} ${H}`} className="chart-svg" role="img" aria-label={spec.title ?? t("block.chart")}>
        {type !== "hbar" &&
          Array.from({ length: ticks + 1 }, (_, i) => {
            const v = min + (span * i) / ticks;
            const y = pad.t + ih - (ih * i) / ticks;
            return (
              <g key={i}>
                <line x1={pad.l} x2={W - pad.r} y1={y} y2={y} className="grid" />
                <text x={pad.l - 6} y={y + 4} textAnchor="end" className="axis">
                  {fmt(v)}
                </text>
              </g>
            );
          })}
        {type === "bar" &&
          spec.labels.map((l, i) => {
            const gw = iw / n, bw = (gw * 0.7) / series.length;
            return (
              <g key={i}>
                {series.map((s, k) => {
                  const v = s.data[i] ?? 0;
                  const y0 = pad.t + ih - ((0 - min) / span) * ih;
                  const y1 = pad.t + ih - ((v - min) / span) * ih;
                  const x = pad.l + gw * i + gw * 0.15 + bw * k;
                  return (
                    <g key={k}>
                      <rect x={x} y={Math.min(y0, y1)} width={bw - 2} height={Math.abs(y1 - y0)} fill={COLORS[k % COLORS.length]} rx="2" />
                      {series.length === 1 && (
                        <text x={x + bw / 2} y={Math.min(y0, y1) - 4} textAnchor="middle" className="val">
                          {fmt(v)}
                        </text>
                      )}
                    </g>
                  );
                })}
                <text x={pad.l + gw * i + gw / 2} y={H - pad.b + 16} textAnchor="middle" className="axis">
                  {l}
                </text>
              </g>
            );
          })}
        {type === "hbar" &&
          spec.labels.map((l, i) => {
            const gh = ih / n;
            const v = series[0]?.data[i] ?? 0;
            const w = (Math.max(0, v) / (max || 1)) * (iw - 50);
            const y = pad.t + gh * i + gh * 0.15;
            return (
              <g key={i}>
                <text x={pad.l - 8} y={y + gh * 0.35 + 4} textAnchor="end" className="axis">
                  {l}
                </text>
                <rect x={pad.l} y={y} width={w} height={gh * 0.7} fill={COLORS[0]} rx="2" />
                <text x={pad.l + w + 6} y={y + gh * 0.35 + 4} className="val">
                  {fmt(v)}
                  {unit}
                </text>
              </g>
            );
          })}
        {type === "line" &&
          series.map((s, k) => {
            const pts = s.data.map((v, i) => [pad.l + (n === 1 ? iw / 2 : (iw * i) / (n - 1)), pad.t + ih - ((v - min) / span) * ih]);
            return (
              <g key={k}>
                <polyline points={pts.map((p) => p.join(",")).join(" ")} fill="none" stroke={COLORS[k % COLORS.length]} strokeWidth="2.5" />
                {pts.map((p, i) => (
                  <circle key={i} cx={p[0]} cy={p[1]} r="3.5" fill={COLORS[k % COLORS.length]} />
                ))}
                {/* 끝점에 값 */}
                <text x={pts[pts.length - 1][0]} y={pts[pts.length - 1][1] - 8} textAnchor="end" className="val">
                  {s.name ? s.name + " " : ""}
                  {fmt(s.data[s.data.length - 1] ?? 0)}
                  {unit}
                </text>
              </g>
            );
          })}
        {type === "line" &&
          spec.labels.map((l, i) => (
            <text key={i} x={pad.l + (n === 1 ? iw / 2 : (iw * i) / (n - 1))} y={H - pad.b + 16} textAnchor="middle" className="axis">
              {l}
            </text>
          ))}
      </svg>
      {legend && type !== "hbar" && (
        <ul className="chart-legend row">
          {series.map((s, k) => (
            <li key={k}>
              <i style={{ background: COLORS[k % COLORS.length] }} />
              {s.name}
            </li>
          ))}
        </ul>
      )}
      <details className="chart-table">
        <summary>{t("block.asTable")}</summary>
        <table>
          <thead>
            <tr>
              <th></th>
              {series.map((s, k) => (
                <th key={k}>{s.name || t("block.value")}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {spec.labels.map((l, i) => (
              <tr key={i}>
                <td>{l}</td>
                {series.map((s, k) => (
                  <td key={k}>
                    {fmt(s.data[i] ?? 0)}
                    {unit}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

/** react-markdown 의 pre 자리에 끼워서, 특별한 언어의 코드 블록이면 그림으로 바꾼다. */
export function renderSpecialBlock(lang: string, code: string) {
  if (lang === "mermaid") return <Mermaid code={code} />;
  if (lang === "chart") return <Chart code={code} />;
  if (lang === "svg") return <SvgBlock code={code} />;
  return null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function hastText(n: any): string {
  if (!n) return "";
  if (n.type === "text") return n.value;
  return (n.children ?? []).map(hastText).join("");
}

/** react-markdown components 의 pre 에 넣는다. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function SpecialPre({ node, children, ...rest }: any) {
  const code = node?.children?.[0];
  const cls: string[] = code?.properties?.className ?? [];
  const lang = (cls.find((c: string) => String(c).startsWith("language-")) ?? "").toString().slice(9).toLowerCase();
  if (lang) {
    const special = renderSpecialBlock(lang, hastText(code).replace(/\n$/, ""));
    if (special) return special;
  }
  return <pre {...rest}>{children}</pre>;
}