// 선명한 선 아이콘. 24×24 격자, 선 굵기 1.8, 둥근 끝. 글자 크기를 따라가고 색은 currentColor.
type Name =
  | "refresh"
  | "graph"
  | "window"
  | "settings"
  | "edit"
  | "bulb"
  | "tag"
  | "history"
  | "chevron-down"
  | "chevron-up"
  | "back"
  | "forward"
  | "plus"
  | "folder"
  | "mic"
  | "chart"
  | "diagram"
  | "table"
  | "image"
  | "close"
  | "folder-open"
  | "file-md"
  | "file-text"
  | "file-code"
  | "file-data"
  | "file-pdf"
  | "file-word"
  | "external"
  | "map"
  | "focus"
  | "pin"
  | "globe";

const PATHS: Record<Name, string> = {
  globe: "M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0-18 0 M3 12h18 M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9 M12 3c-2.5 2.5-3.8 5.5-3.8 9s1.3 6.5 3.8 9",
  map: "M4 4h16v16H4z M12 4v16 M12 11h8 M4 14h8 M16 11v9",
  focus: "M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0 M12 3v3 M12 18v3 M3 12h3 M18 12h3",
  pin: "M9 4h6 M10 4v6l-3 4h10l-3-4V4 M12 14v6",
  refresh: "M20 11a8 8 0 1 0-2.3 5.7 M20 4v7h-7",
  graph: "M6 6m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0 M18 8m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0 M10 18m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0 M8.4 6.6l7.2 1 M7.2 8.2l1.8 7.5 M16.3 9.9l-4.6 6",
  window: "M8 8h11a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z M17 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h2",
  settings:
    "M12 15a3 3 0 1 0 0-6a3 3 0 0 0 0 6z M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  edit: "M4 20h4l10.5-10.5a2.1 2.1 0 0 0-4-4L4 16v4z M13.5 6.5l4 4",
  bulb: "M9 18h6 M10 21h4 M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z",
  tag: "M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9-9-9z M7.5 7.5h.01",
  history: "M3 12a9 9 0 1 0 2.6-6.4 M3 4v5h5 M12 7v5l3 2",
  "chevron-down": "M6 9l6 6 6-6",
  "chevron-up": "M6 15l6-6 6 6",
  back: "M19 12H5 M11 6l-6 6 6 6",
  forward: "M5 12h14 M13 6l6 6-6 6",
  plus: "M12 5v14 M5 12h14",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z",
  mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z M19 11a7 7 0 0 1-14 0 M12 18v3",
  chart: "M4 20h16 M7 16v-5 M12 16V7 M17 16v-8",
  diagram: "M4 4h6v5H4z M14 15h6v5h-6z M7 9v3a2 2 0 0 0 2 2h8v1",
  table: "M4 5h16v14H4z M4 10h16 M10 5v14",
  image: "M4 5h16v14H4z M8.5 10.5m-1.5 0a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0 M20 15l-5-5-9 9",
  close: "M6 6l12 12 M18 6L6 18",
  "folder-open": "M3 17V7a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v1 M3 17l2.4-5.6A2 2 0 0 1 7.2 10H20a1 1 0 0 1 .9 1.4l-2.3 5.4A2 2 0 0 1 16.8 18H4a1 1 0 0 1-1-1z",
  "file-md": "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z M14 3v5h5 M8.5 17.5v-4l1.75 2 1.75-2v4 M15.5 13.5v4 M14 16l1.5 1.5 1.5-1.5",
  "file-text": "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z M14 3v5h5 M9 13h6 M9 17h4",
  "file-code": "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z M14 3v5h5 M10 13l-2 2 2 2 M14 13l2 2-2 2",
  "file-data": "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z M14 3v5h5 M10.5 12.5c-1 0-1.2.6-1.2 1.4s-.3 1.1-.8 1.1c.5 0 .8.3.8 1.1s.2 1.4 1.2 1.4 M13.5 12.5c1 0 1.2.6 1.2 1.4s.3 1.1.8 1.1c-.5 0-.8.3-.8 1.1s-.2 1.4-1.2 1.4",
  "file-pdf": "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z M14 3v5h5 M8.5 18v-4.5h1.3a1.2 1.2 0 0 1 0 2.4H8.5 M13 18v-4.5h1a2.2 2.2 0 0 1 0 4.5z",
  "file-word": "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z M14 3v5h5 M8 13l1.2 4.5L10.6 14l1.4 3.5L13.2 13",
  external: "M14 4h6v6 M20 4l-9 9 M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
};

export default function Icon({ name, size = 16, className }: { name: Name; size?: number; className?: string }) {
  return (
    <svg
      className={"icon" + (className ? " " + className : "")}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
