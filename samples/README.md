---
title: Sample documents
tags: [sample, test, wiki]
created: 2026-11-30
---

# Sample documents

A **sample folder** for checking that Paper Room renders everything well. Press the `Properties` button above to see the frontmatter as a table.

## Wiki links

- [[Meeting notes]] opens another document.
- [[Market analysis|A link with an alias]] goes to a document in a subfolder.
- [[Meeting notes#Decisions]] jumps straight to a heading inside a document.
- [[Missing document]] has no target, so it looks faded.

## Tables (GFM)

| Item | Status | Owner |
|---|:---:|---|
| Folder tree | Done | Rust |
| Markdown rendering | Done | React |
| AI comments | Planned | Claude CLI |

## Task list

- [x] Open a folder
- [x] Read a document
- [ ] Mark a passage and hand it to the AI

## Code

```rust
fn main() {
    println!("Hello, Paper Room!");
}
```

> Quotes look like this. A regular Markdown link [to the meeting notes](./Meeting%20notes.md) works too.
