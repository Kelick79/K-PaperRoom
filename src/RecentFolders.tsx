// 최근에 연 폴더. 폴더 버튼 옆 ▾ 메뉴와 첫 화면 목록에 같은 줄을 쓴다.
// - Cursor처럼 첫 화면에 최근 몇 개를 바로 보이고, VS Code처럼 메뉴에서도 고를 수 있다.
// - ✕ 는 목록에서만 뺀다(폴더는 그대로). 고정한 폴더는 개수 제한·비우기에서 빠진다.
// - Ctrl+클릭은 새 창으로 연다.
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import Icon from "./Icon";
import { t } from "./i18n";
import { basename } from "./lib/paths";

export interface Recent {
  path: string;
  pinned: boolean;
  opened: number;
  exists: boolean;
}

export function RecentList(props: {
  list: Recent[];
  current: string | null;
  max?: number;
  onOpen: (p: string, newWindow: boolean) => void;
  onChange: (l: Recent[]) => void;
  onError: (e: string) => void;
}) {
  const shown = props.max ? props.list.slice(0, props.max) : props.list;
  const call = (cmd: string, args: Record<string, unknown>) =>
    invoke<Recent[]>(cmd, args).then(props.onChange).catch((e) => props.onError(String(e)));
  const cur = props.current?.toLowerCase();
  return (
    <ul className="recent-list">
      {shown.map((r) => (
        <li key={r.path} className={"recent-item" + (r.exists ? "" : " missing") + (r.path.toLowerCase() === cur ? " current" : "")}>
          <button
            className="recent-open"
            disabled={!r.exists}
            onClick={(e) => props.onOpen(r.path, e.ctrlKey || e.metaKey)}
            onAuxClick={(e) => e.button === 1 && props.onOpen(r.path, true)}
            title={r.exists ? r.path + "\n" + t("recent.openHint") : t("recent.missing")}
          >
            <Icon name="folder" size={15} />
            <span className="recent-name">{basename(r.path) || r.path}</span>
            <span className="recent-path muted small">{r.exists ? r.path : t("recent.missingShort")}</span>
          </button>
          <button
            className={"icon-btn" + (r.pinned ? " on" : "")}
            title={r.pinned ? t("recent.unpin") : t("recent.pin")}
            onClick={() => call("recent_pin", { path: r.path, pinned: !r.pinned })}
          >
            <Icon name="pin" size={14} />
          </button>
          <button className="icon-btn" title={t("recent.remove")} onClick={() => call("recent_remove", { path: r.path })}>
            <Icon name="close" size={14} />
          </button>
        </li>
      ))}
    </ul>
  );
}

export default function RecentMenu(props: {
  list: Recent[];
  current: string | null;
  onOpen: (p: string, newWindow: boolean) => void;
  onChange: (l: Recent[]) => void;
  onError: (e: string) => void;
  onRefresh: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    props.onRefresh(); // 다른 창에서 연 폴더도 보이게
    const off = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", off);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("mousedown", off);
      window.removeEventListener("keydown", esc);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const hasUnpinned = props.list.some((r) => !r.pinned);
  return (
    <div className="recent-menu" ref={ref}>
      <button className={"btn recent-toggle" + (open ? " on" : "")} onClick={() => setOpen((v) => !v)} title={t("recent.title")}>
        <Icon name="chevron-down" size={14} />
      </button>
      {open && (
        <div className="recent-pop">
          <div className="recent-head small muted">{t("recent.title")}</div>
          {props.list.length === 0 ? (
            <div className="muted small recent-none">{t("recent.none")}</div>
          ) : (
            <RecentList
              list={props.list}
              current={props.current}
              onOpen={(p, nw) => {
                setOpen(false);
                props.onOpen(p, nw);
              }}
              onChange={props.onChange}
              onError={props.onError}
            />
          )}
          {hasUnpinned && (
            <div className="recent-foot">
              <span className="muted small">{t("recent.ctrlHint")}</span>
              <button
                className="link-btn small"
                onClick={() => invoke<Recent[]>("recent_clear").then(props.onChange).catch((e) => props.onError(String(e)))}
              >
                {t("recent.clear")}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
