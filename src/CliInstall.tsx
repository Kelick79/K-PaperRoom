// AI CLI(Claude Code, Codex CLI) 설치 안내 창.
// - 처음 켰을 때 둘 다 없으면 한 번 보여 준다("시작할 때 보지 않기"로 끌 수 있다).
// - AI 기능을 쓰려는데 그 CLI가 설치되어 있지 않으면 바로 이 창을 띄운다.
// 공식 설치 안내 페이지를 브라우저로 열어 주고, PowerShell 설치 명령을 복사할 수 있게 한다.
import { useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { t } from "./i18n";
import { CLI_INSTALL, type CliStatus } from "./lib/cliInstall";

export default function CliInstall(props: {
  /** null = 확인 중 */
  status: CliStatus[] | null;
  /** AI 기능에서 못 찾은 CLI. 없으면 처음 실행 안내. */
  focus?: string;
  onRecheck: () => void;
  onOpenOptions: () => void;
  onClose: (dontShowAtStart: boolean) => void;
}) {
  const [dontShow, setDontShow] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const firstRun = !props.focus;
  const ids = Object.keys(CLI_INSTALL);
  const anyFound = props.status?.some((s) => s.found) ?? false;
  const focusLabel = props.focus ? CLI_INSTALL[props.focus]?.label ?? props.focus : "";

  function copy(id: string, text: string) {
    navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopied(id);
        setTimeout(() => setCopied((c) => (c === id ? null : c)), 1500);
      })
      .catch(() => {});
  }

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && props.onClose(dontShow)}>
      <div className="modal cli-install">
        <div className="modal-head">
          <h2>{t("cli.title")}</h2>
          <button className="btn icon" onClick={() => props.onClose(dontShow)} title={t("common.close")}>
            ✕
          </button>
        </div>
        <p className="modal-desc">{firstRun ? t("cli.descFirst") : t("cli.descMissing", { name: focusLabel })}</p>

        {ids.map((id) => {
          const info = CLI_INSTALL[id];
          const st = props.status?.find((s) => s.id === id);
          const highlight = props.focus === id;
          return (
            <section key={id} className={"cli-card" + (highlight ? " focus" : "")}>
              <div className="cli-row">
                <div className="cli-name">{info.label}</div>
                {props.status === null ? (
                  <span className="badge">{t("cli.checking")}</span>
                ) : (
                  <span className={"badge " + (st?.found ? "ok" : "bad")}>
                    {st?.found ? `${t("vs.installed")} · ${st.version ?? ""}` : t("set.notFound")}
                  </span>
                )}
                <span style={{ flex: 1 }} />
                {!st?.found && (
                  <button className="btn primary" onClick={() => openUrl(info.url).catch(() => {})}>
                    {t("cli.openGuide")}
                  </button>
                )}
              </div>
              {!st?.found && (
                <>
                  <div className="cli-cmd">
                    <span className="muted">{t("cli.orRun")}</span>
                    <code>{info.command}</code>
                    <button className="btn" onClick={() => copy(id, info.command)}>
                      {copied === id ? t("cli.copied") : t("cli.copy")}
                    </button>
                  </div>
                  <div className="cli-hint">{t("cli.login", { cmd: info.login })}</div>
                </>
              )}
            </section>
          );
        })}

        <p className="modal-desc small">{t("cli.billing")}</p>
        <p className="modal-desc small">{t("cli.restart")}</p>

        <div className="modal-foot">
          {firstRun && !anyFound && (
            <label className="muted small" style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <input type="checkbox" checked={dontShow} onChange={(e) => setDontShow(e.target.checked)} />
              {t("cli.dontShow")}
            </label>
          )}
          <span style={{ flex: 1 }} />
          <button className="btn" onClick={props.onOpenOptions}>
            {t("cli.openOptions")}
          </button>
          <button className="btn" onClick={props.onRecheck} disabled={props.status === null}>
            {t("cli.recheck")}
          </button>
          <button className="btn primary" onClick={() => props.onClose(dontShow)}>
            {anyFound && firstRun ? t("common.close") : t("common.later")}
          </button>
        </div>
      </div>
    </div>
  );
}
