# `@astroff/loro-sync` — Offline-First Sync for Astro v7

**Loro CRDT + Astro Actions + SQLite** — ship collaborative, offline-first apps with a single integration.

- **Client**: [`loro-crdt`](https://github.com/loro-dev/loro) (WASM) for local-first CRDT state
- **Wire protocol**: Astro Actions (`sync.pull` / `sync.push`) — no WebSocket, no separate server
- **Persistence**: `better-sqlite3` on the server — snapshot compaction, WAL mode
- **Config**: one Vite plugin block auto-configured (WASM + top-level-await)

---

## Architecture

```
┌──────────────┐       Astro Actions        ┌──────────────────────┐
│  Browser A   │◄───── sync.pull ──────────►│                      │
│  LoroDoc     │────── sync.push ──────────►│  Astro Server (SSR)  │
│  (CRDT)      │                             │  ┌────────────────┐  │
└──────────────┘                             │  │  LoroDoc cache │  │
        │                                    │  │  (in-memory)   │  │
        │  periodic pull (3s)                │  └───────┬────────┘  │
        ▼                                    │          │           │
┌──────────────┐                             │  ┌───────▼────────┐  │
│  Browser B   │────── sync.pull ──────────►│  │   SQLite DB    │  │
│  LoroDoc     │                             │  │  (snapshot +   │  │
│  (CRDT)      │                             │  │   update log)  │  │
└──────────────┘                             │  └────────────────┘  │
                                             └──────────────────────┘
```

**Pull-based delta sync**: clients send their version vector, server returns only missing operations. The first pull for a new client returns a full snapshot.

**Snapshot compaction**: after each push, the server exports a fresh snapshot, saves it to SQLite, and purges the update log — O(1) cold-start.

---

## Installation

```bash
# In your Astro v7 project:
npm install @astroff/loro-sync @astrojs/node
```

The integration brings `loro-crdt`, `better-sqlite3`, `uuid`, `vite-plugin-wasm`, and `vite-plugin-top-level-await` as transitive dependencies.

**prereqs**: Node ≥ 20, Astro v7, a C++ compiler for `better-sqlite3` (Xcode CLI tools on macOS, `build-essential` on Linux).

---

## Quick Start

### 1. Configure Astro

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import loroSync from '@astroff/loro-sync';

export default defineConfig({
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  integrations: [
    loroSync({
      dbPath: './data/app.db',   // SQLite file path (default)
    }),
  ],
});
```

### 2. Wire the actions

```ts
// src/actions/index.ts
import { sync } from '@astroff/loro-sync/actions';
export const server = { sync };
```

That's it — `sync.pull` and `sync.push` are now callable from the client.

### 3. Use on the client

```html
<script type="module">
  import {
    initClientDoc,
    pullFromServer,
    subscribeAndAutoPush,
  } from '@astroff/loro-sync/client';

  const doc = initClientDoc();
  const list = doc.getList('items');
  let serverVersion = {};

  doc.subscribe(() => {
    // Re-render UI from list state
  });

  pullFromServer(doc).then((version) => {
    serverVersion = version;
    // Initial render

    subscribeAndAutoPush(doc, 'default',
      () => serverVersion,
      (v) => { serverVersion = v; },
      500  // debounce ms
    );

    // Poll for remote changes
    setInterval(async () => {
      serverVersion = await pullFromServer(doc);
    }, 3000);
  });

  // Mutations must call doc.commit()
  function addItem(value) {
    list.insert(list.length, value);
    doc.commit();
  }
</script>
```

---

## API Reference

### Integration options

```ts
interface LoroSyncOptions {
  /** SQLite file path. Default: './data/app.db' */
  dbPath?: string;
}
```

### Server actions (`@astroff/loro-sync/actions`)

| Action | Input | Returns |
|---|---|---|
| `sync.pull` | `{ documentName, clientVersion }` | `{ mode: 'full' \| 'delta', snapshot?, updates?, version }` |
| `sync.push` | `{ documentName, updates: number[] }` | `{ version }` |

**`sync.pull`**
- `clientVersion: Record<string, number>` — the client's version vector
- Empty `clientVersion` → full snapshot
- Non-empty → delta (only missing ops)

**`sync.push`**
- `updates: number[]` — serialized update bytes
- Throws `BAD_REQUEST` on invalid CRDT data

### Client helpers (`@astroff/loro-sync/client`)

| Function | Signature | Description |
|---|---|---|
| `getPeerId` | `() => string` | Stable peer ID from `sessionStorage` |
| `initClientDoc` | `() => LoroDoc` | Creates LoroDoc with peer ID |
| `pullFromServer` | `(doc, docName?) => Promise<VersionVectorRecord>` | Pulls latest state; full snapshot on first call, delta after |
| `pushToServer` | `(doc, serverVersion, docName?) => Promise<VersionVectorRecord>` | Pushes local changes; no-op if nothing to push |
| `subscribeAndAutoPush` | `(doc, docName, getVV, setVV, debounceMs?) => () => void` | Auto-pushes on local changes; returns unsubscribe |

---

## How sync works

### Pull

1. Client sends its `oplogVersion()` as `Record<string, number>`
2. Server loads the document (cache hit or cold from SQLite)
3. If client version is empty → export full snapshot, return `{ mode: 'full', snapshot, version }`
4. Otherwise → `doc.export({ mode: 'update', from: clientVersion })`, return `{ mode: 'delta', updates, version }`

### Push

1. Client diffs local doc against last-known server version → exports update bytes
2. Server imports update into cached LoroDoc, persists to SQLite `updates` table
3. Server runs **snapshot compaction**: exports a fresh snapshot, saves it to `documents.snapshot`, purges the update log
4. Returns new version vector

### Storage

```
SQLite tables:
  documents (id, name, snapshot BLOB, version_json TEXT)
  updates   (id, document_id FK, data BLOB, created_at)
```

- `documents.snapshot` is the compacted full state — cold start reads this directly
- `updates` holds operations since the last compaction; purged after each push
- WAL mode enabled for concurrent read/write

---

## Important: `doc.commit()`

Loro CRDT batches operations. Mutations (`.insert()`, `.delete()`, `.set()`) are **staged** — they must be committed for:

- Subscribers to fire (`.subscribe()` callback)
- Updates to be exportable (`.export({ mode: 'update' })`)

```ts
list.insert(0, 'hello');
doc.commit(); // ← required
```

---

## Production

- **DB path**: use an absolute path or a volume mount (`/data/app.db` in Docker)
- **Multiple documents**: the `documentName` parameter in `pullFromServer` / `pushToServer` isolates separate documents in the same SQLite file
- **Concurrency**: SQLite WAL mode supports concurrent readers. Writes serialize — fine for moderate-collaboration workloads
- **Memory**: the in-memory LoroDoc cache holds one doc per document. Add LRU eviction to `sync-engine.ts` if you have many documents

---

## Limitations

- **Pull-based**: cross-client sync relies on periodic polling (3s in the demo). For real-time push, replace the `setInterval` with SSE or WebSocket
- **No auth**: actions are unauthenticated. Add middleware or `context` checks to `sync.push` for production
- **Single-server**: SQLite is local to one process. For horizontal scale, swap `db.ts` for a PostgreSQL adapter
