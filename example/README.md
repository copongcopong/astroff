# Example — Collaborative List with Basecoat UI

A running demo of `@astroff/loro-sync` styled with [Basecoat](https://basecoatui.com/) (Tailwind CSS v4 component library).

## Quick start

```bash
# From repo root
pnpm install
pnpm dev
```

Open `http://localhost:4321/example` in two browser tabs. Add items in one tab — they appear in the other within 3 seconds.

## Stack

| Layer | Technology |
|---|---|
| Framework | Astro v7 (SSR mode) |
| Styling | Tailwind CSS v4 + Basecoat UI |
| CRDT | loro-crdt v1.13 (WebAssembly) |
| Sync transport | Astro Actions |
| Persistence | better-sqlite3 (WAL mode) |
| Adapter | @astrojs/node (standalone) |

## How it works

```
Browser A ──sync.push──►  Astro Server  ──SQLite──►  disk
    │                      (LoroDoc cache)
    │ ◄──sync.pull───      (Actions handler)
    │
Browser B ──sync.push──►
    ◄──sync.pull─── (poll every 3s)
```

1. Each browser creates a local `LoroDoc` (CRDT) with a unique peer ID
2. On load, the client pulls a full snapshot or delta from the server
3. Local mutations (`list.insert`, `list.delete`) are staged, then `doc.commit()` publishes them
4. `subscribeAndAutoPush` detects local changes and pushes update bytes to the server (debounced 500ms)
5. A 3-second `setInterval` pulls remote changes from other clients
6. The server compacts snapshots after each push — cold starts read a single BLOB from SQLite

## Key files

| File | Purpose |
|---|---|
| `src/pages/example.astro` | Demo page with Basecoat-styled UI |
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
pnpm build
node dist/server/entry.mjs
```
