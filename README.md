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
        │  SSE (real-time)  ┌────────────┐   │  └───────┬────────┘  │
        │  or poll (3s)     │  Broadcast │   │          │           │
        ▼                   │ EventEmitter│   │  ┌───────▼────────┐  │
┌──────────────┐            └─────┬──────┘   │  │   SQLite DB    │  │
│  Browser B   │────── sync.pull ──────────►│  │  (snapshot +   │  │
│  LoroDoc     │◄─── event: update (SSE) ──│  │   update log)  │  │
│  (CRDT)      │                             │  └────────────────┘  │
└──────────────┘                             └──────────────────────┘
```

**Delta sync over Actions**: clients send their version vector, server returns only missing operations. First pull = full snapshot.

**Real-time via SSE**: after each push, the server broadcasts an `update` event to all connected clients. SSE is purely a **signal** — it carries no CRDT data, just a notification. Each client then pulls the actual delta bytes through `sync.pull`, the same action used in polling mode.

**Snapshot compaction**: after each push, the server exports a fresh snapshot, saves it to SQLite, and purges the update log — O(1) cold-start.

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

### 3a. Real-time sync (SSE) — recommended

Add an SSE endpoint that broadcasts push events to connected clients:

```ts
// src/pages/api/sse.ts
import { sseBroadcast } from '../../lib/sse-broadcast';

export const prerender = false;

export async function GET({ request }: { request: Request }) {
  const url = new URL(request.url);
  const docName = url.searchParams.get('documentName') || 'default';
  const encoder = new TextEncoder();
  let closed = false;

  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(`event: connected\ndata: ${JSON.stringify({ documentName: docName })}\n\n`));

      const handler = () => {
        if (closed) return;
        controller.enqueue(encoder.encode(`event: update\ndata: ${JSON.stringify({ documentName: docName, ts: Date.now() })}\n\n`));
      };

      sseBroadcast.on(`doc:${docName}`, handler);

      const keepAlive = setInterval(() => {
        if (closed) return;
        controller.enqueue(encoder.encode(': keepalive\n\n'));
      }, 15000);

      const cleanup = () => {
        if (closed) return;
        closed = true;
        sseBroadcast.off(`doc:${docName}`, handler);
        clearInterval(keepAlive);
        controller.close();
      };
      request.signal.addEventListener('abort', cleanup);
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
  });
}
```

```ts
// src/lib/sse-broadcast.ts
import { EventEmitter } from 'node:events';

class SseBroadcast extends EventEmitter {
  notify(name: string): void {
    this.emit(`doc:${name}`);
  }
}

export const sseBroadcast = new SseBroadcast();
sseBroadcast.setMaxListeners(1000);
```

Then on the client, replace polling with an `EventSource`:

```html
<script type="module">
  import { initClientDoc, pullFromServer, subscribeAndAutoPush } from '@astroff/loro-sync/client';

  const docId = new URLSearchParams(location.search).get('docId') || crypto.randomUUID().slice(0, 8);
  const doc = initClientDoc();
  const list = doc.getList('items');
  let serverVersion = {};

  doc.subscribe(() => { /* re-render */ });

  pullFromServer(doc, docId).then((version) => {
    serverVersion = version;
    subscribeAndAutoPush(doc, docId, () => serverVersion, (v) => { serverVersion = v; }, 500);

    // SSE is a signal only — on 'update', pull the actual delta via the same action
    const sse = new EventSource(`/api/sse?documentName=${encodeURIComponent(docId)}`);
    sse.addEventListener('update', async () => {
      serverVersion = await pullFromServer(doc, docId);
    });
  });
</script>
```

### 3b. Polling (simpler, no SSE endpoint needed)

```html
<script type="module">
  import { initClientDoc, pullFromServer, subscribeAndAutoPush } from '@astroff/loro-sync/client';

  const doc = initClientDoc();
  const list = doc.getList('items');
  let serverVersion = {};

  pullFromServer(doc).then((version) => {
    serverVersion = version;

    subscribeAndAutoPush(doc, 'default',
      () => serverVersion,
      (v) => { serverVersion = v; },
      500
    );

    // Poll every 3s for remote changes
    setInterval(async () => {
      serverVersion = await pullFromServer(doc);
    }, 3000);
  });

  function addItem(value) {
    list.insert(list.length, value);
    doc.commit();
  }
</script>
```

### Multiple documents

Pass `docId` via the URL query string (`?docId=my-doc`) and forward it as `documentName` to `pullFromServer` / `subscribeAndAutoPush`. Each document is isolated in the same SQLite file.

---

## Running the demo

```bash
npm install
npm run dev
```

Open `http://localhost:4321/example` (polling) or `http://localhost:4321/example-sse` (real-time) in two browser tabs. Add items — they appear in the other tab within 3 seconds (polling) or near-instantly (SSE).

---

## API Reference

### Integration options

```ts
interface LoroSyncOptions {
  /** SQLite file path. Default: './data/app.db' */
  dbPath?: string;
  /** Max bytes for a full snapshot before switching to shallow snapshots.
   *  Default: 1MB. Set to Infinity to always use full snapshots. */
  maxSnapshotBytes?: number;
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
4. Server broadcasts an `update` event via SSE to all connected clients
5. Returns new version vector

### SSE broadcast

SSE is a **signal, not the data transport**. The stream carries lightweight JSON notifications (`{"documentName":"...", "ts":...}`). Actual CRDT bytes always flow through `sync.pull`.

1. After each `sync.push`, the server emits `doc:<name>` on an in-process `EventEmitter`
2. Each SSE connection (per-client `EventSource`) listens for its document's events
3. On receiving `update`, the client calls `pullFromServer` — the exact same action used in polling mode — to fetch the delta
4. Keepalive comments (`: keepalive`) every 15s prevent proxy timeouts

The SSE endpoint is a standard Astro server route (`src/pages/api/sse.ts`). No WebSocket server, no separate process — the EventEmitter is scoped to the Astro SSR process.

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
- **SSE connections**: each connected client holds an open HTTP connection. For hundreds of concurrent clients, add a reverse proxy (nginx, Caddy) with HTTP/2 to multiplex SSE streams

---

## Limitations

- **SSE is in-process**: the `EventEmitter` broadcast only reaches clients connected to the same SSR process. For multi-process deployments, replace with Redis pub/sub or an external message broker
- **No auth**: actions are unauthenticated. Add middleware or `context` checks to `sync.push` for production
- **Single-server**: SQLite is local to one server. For horizontal scale, swap `db.ts` for a PostgreSQL adapter and replace the in-process EventEmitter
