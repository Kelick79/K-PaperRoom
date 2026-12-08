# Meeting notes (2026-11-30)

Kelick is the only attendee. You can go back to [[README]].

## Discussion

We decided to build the app with Tauri 2. The UI is drawn with web technology (WebView2), and Rust handles file work.

## Decisions

1. The default AI is called with `claude -p`.
2. The secondary AI is `codex exec`.
3. The app writes files itself.
