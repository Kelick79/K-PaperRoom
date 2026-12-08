---
title: Diagrams
tags: [sample, diagram]
---

# Diagrams

Paper Room draws the code blocks below as pictures. When the AI works on a document, it adds diagrams in the same format.

## Diagram (mermaid)

```mermaid
flowchart LR
  A[Document folder] --> B[Comment or question]
  B --> C{AI plan}
  C -- approve --> D[Run]
  D --> E[Review changes]
  E -- apply --> F[New version]
```

## Charts (chart)

```chart
{
  "type": "bar",
  "title": "Work time by feature (min)",
  "labels": ["Viewer", "AI connection", "Instructions", "Graph"],
  "series": [{ "name": "Time", "data": [40, 25, 60, 30] }],
  "unit": "min"
}
```

```chart
{
  "type": "line",
  "title": "Documents per week",
  "labels": ["Week 1", "Week 2", "Week 3", "Week 4"],
  "series": [{ "name": "Documents", "data": [3, 8, 15, 24] }, { "name": "Links", "data": [1, 6, 20, 41] }]
}
```

```chart
{ "type": "pie", "title": "Document types", "labels": ["Analysis", "Meeting notes", "Memos"], "series": [{ "data": [5, 2, 3] }] }
```

## SVG

```svg
<svg viewBox="0 0 200 60" xmlns="http://www.w3.org/2000/svg"><rect x="5" y="10" width="190" height="40" rx="8" fill="#e8efff" stroke="#2563eb"/><text x="100" y="36" text-anchor="middle" font-size="14" fill="#2563eb">SVG shows as is</text></svg>
```
