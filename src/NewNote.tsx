// 새 노트 만들기: 폴더와 이름을 고르면 빈 노트를 만들고 바로 편집으로 연다.
import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { relativeTo } from "./lib/paths";
import { t } from "./i18n";

export default function NewNote(props: {
  root: string;
  folders: string[];
  defaultFolder: string;
  maxVersions: number;
  frontmatter: boolean;
  onCreated: (path: string) => void;
  onClose: () => void;
  onError: (e: string) => void;
}) {
  const [folder, setFolder] = useState(props.defaultFolder);
  const [name, setName] = useState("");
  const [newFolder, setNewFolder] = useState("");

  async function create() {
    const clean = name.trim().replace(/[\\/:*?"<>|]/g, "").replace(/\.(md|markdown)$/i, "");
    if (!clean) return;
    const sub = newFolder.trim().replace(/[:*?"<>|]/g, "").replace(/\//g, "\\").replace(/^\\+|\\+$/g, "");
    if (sub.split("\\").some((x) => x === ".." || x === "." || x.startsWith("."))) return props.onError(t("note.err.badFolder"));
    const dir = sub ? `${folder}\\${sub}` : folder;
    const path = `${dir}\\${clean}.md`;
    try {
      if (await invoke<boolean>("path_exists", { path })) return props.onError(t("note.err.exists", { name: `${clean}.md` }));
      const today = new Date().toISOString().slice(0, 10);
      await invoke("write_with_version", {
        path,
        content: (props.frontmatter ? `---\ntitle: ${clean}\ncreated: ${today}\n---\n\n` : "") + `# ${clean}\n\n`,
        reason: t("app.newNote"),
        keep: props.maxVersions,
      });
      props.onCreated(path);
    } catch (e) {
      props.onError(String(e));
    }
  }

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="modal">
        <div className="modal-head">
          <h2>＋ {t("app.newNote")}</h2>
          <button className="btn icon" onClick={props.onClose} title={t("common.close")}>
            ✕
          </button>
        </div>
        <p className="modal-desc">{t("note.desc")}</p>
        <div className="opt-row">
          <div className="opt-label">{t("note.folder")}</div>
          <div className="opt-ctrl">
            <select value={folder} onChange={(e) => setFolder(e.target.value)}>
              {props.folders.map((f) => (
                <option key={f} value={f}>
                  {relativeTo(props.root, f) || t("note.topFolder")}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="opt-row">
          <div className="opt-label">
            {t("note.newSub")} <span className="muted small">{t("common.optional")}</span>
          </div>
          <div className="opt-ctrl">
            <input className="search" style={{ margin: 0, width: 240 }} value={newFolder} onChange={(e) => setNewFolder(e.target.value)} placeholder={t("note.newSubPh")} />
          </div>
        </div>
        <div className="opt-row">
          <div className="opt-label">{t("note.name")}</div>
          <div className="opt-ctrl">
            <input
              className="search"
              style={{ margin: 0, width: 240 }}
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && create()}
              placeholder={t("note.namePh")}
            />
          </div>
        </div>
        <div className="modal-foot">
          <span style={{ flex: 1 }} />
          <button className="btn" onClick={props.onClose}>
            {t("common.quit")}
          </button>
          <button className="btn primary" onClick={create} disabled={!name.trim()}>
            {t("note.createEdit")}
          </button>
        </div>
      </div>
    </div>
  );
}
