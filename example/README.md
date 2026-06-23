# Example — Collaborative List with Basecoat UI

A running demo of `@astroff/loro-sync` styled with [Basecoat](https://basecoatui.com/) (Tailwind CSS v4 component library).

## Quick start

```bash
# From repo root
npm install
npm run dev
```
Open `http://localhost:4321/example` (polling) or `http://localhost:4321/example-sse` (real-time SSE) in two browser tabs. Add items in one tab — they appear in the other within 3 seconds (polling) or near-instantly (SSE).

## Stack

| Layer | Technology |
|---|---|
| Framework | Astro v7 (SSR mode) |
| Styling | Tailwind CSS v4 + Basecoat UI |
| CRDT | loro-crdt v1.13 (WebAssembly) |
| Persistence | better-sqlite3 (WAL mode) |
| Sync transport | Astro Actions + SSE (real-time) or polling |

## How it works

```
Browser A ──sync.push──►  Astro Server  ──SQLite──►  disk
    │                      (LoroDoc cache)
    │ ◄──sync.pull───      (Actions handler)
    │ ◄──event: update─    (SSE — real-time)
    │
Browser B ──sync.push──►
    ◄──sync.pull─── (poll every 3s, or SSE push)

1. Each browser creates a local `LoroDoc` (CRDT) with a unique peer ID
2. On load, the client pulls a full snapshot or delta from the server
3. Local mutations (`list.insert`, `list.delete`) are staged, then `doc.commit()` publishes them
4. `subscribeAndAutoPush` detects local changes and pushes update bytes to the server (debounced 500ms)
5. **SSE mode**: the server broadcasts an `update` event to all connected clients — each pulls the delta immediately
6. **Polling mode**: a 3-second `setInterval` pulls remote changes from other clients
7. The server compacts snapshots after each push — cold starts read a single BLOB from SQLite

## Key files

| File | Purpose |
|---|---|
| `src/pages/example.astro` | Polling demo with Basecoat-styled UI |
| `src/pages/example-sse.astro` | SSE (real-time) variant |
| `src/pages/api/sse.ts` | SSE endpoint — broadcasts push events to clients |
| `src/lib/sse-broadcast.ts` | In-process EventEmitter for SSE notifications |
| `src/layouts/BaseLayout.astro` | Base layout with Tailwind + Basecoat CSS imports |
| `src/styles/global.css` | Tailwind v4 + Basecoat entry point |
| `src/actions/index.ts` | Action wiring (3 lines) |
| `astro.config.mjs` | Astro config with loro-sync + Tailwind Vite plugin |

## Offline test

1. Open the page in two tabs
2. In Chrome DevTools → Network → check "Offline"
3. Add items — they appear locally (CRDT works offline)
4. Go back online — items sync to the server and appear in the other tab on next poll

## Production build

```bash
npm run build
node dist/server/entry.mjs
```
