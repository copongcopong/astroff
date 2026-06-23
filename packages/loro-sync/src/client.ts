import { LoroDoc, VersionVector } from 'loro-crdt';
import { actions } from 'astro:actions';

/**
 * Gets or creates a stable peer ID for this client session.
 * Uses sessionStorage so it persists across page refreshes but
 * resets when the tab is closed.
 */
export function getPeerId(): string {
  if (typeof sessionStorage === 'undefined') {
    return crypto.randomUUID();
  }

  let peerId = sessionStorage.getItem('loro-peer-id');
  if (!peerId) {
    peerId = crypto.randomUUID();
    sessionStorage.setItem('loro-peer-id', peerId);
  }
  return peerId;
}

/**
 * Creates a new LoroDoc initialized with this client's peer ID.
 */
export function initClientDoc(): LoroDoc {
  const doc = new LoroDoc();
  // Generate a numeric peer ID from the session's random UUID.
  // loro-crdt expects decimal number strings for peer IDs.
  const raw = getPeerId().replace(/-/g, '');
  const num = BigInt('0x' + raw.slice(0, 15));
  doc.setPeerId(Number(num % BigInt(Number.MAX_SAFE_INTEGER)));
  return doc;
}

type VersionVectorRecord = Record<string, number>;

/**
 * Convert a Loro VersionVector to a plain record for wire transport.
 */
function vvToRecord(doc: LoroDoc, vv: VersionVector): VersionVectorRecord {
  const frontiers = doc.vvToFrontiers(vv);
  const record: VersionVectorRecord = {};
  for (const { peer, counter } of frontiers) {
    record[peer] = counter;
  }
  return record;
}

/**
 * Convert a plain record to a Loro VersionVector.
 */
function recordToVv(record: VersionVectorRecord): VersionVector {
  const map = new Map<string, number>();
  for (const [peer, counter] of Object.entries(record)) {
    map.set(peer, counter);
  }
  // Cast: keys are decimal number strings from vvToFrontiers / wire protocol
  return new VersionVector(map as Map<`${number}`, number>);
}

/**
 * Pulls the latest document state from the server.
 * On first pull (empty clientVersion), receives a full snapshot.
 * On subsequent pulls, receives only missing updates (delta sync).
 */
export async function pullFromServer(
  doc: LoroDoc,
  docName = 'default',
): Promise<VersionVectorRecord> {
  const clientVersion = vvToRecord(doc, doc.oplogVersion());

  const result = await (actions.sync as any).pull({
    documentName: docName,
    clientVersion,
  });

  if (result.error) throw result.error;

  const data = result.data as {
    mode: 'full' | 'delta';
    snapshot?: number[];
    updates?: number[];
    version: VersionVectorRecord;
  };

  if (data.mode === 'full' && data.snapshot) {
    doc.import(new Uint8Array(data.snapshot));
  } else if (data.mode === 'delta' && data.updates) {
    doc.import(new Uint8Array(data.updates));
  }

  return data.version;
}

/**
 * Pushes local changes to the server and returns the new server version vector.
 */
export async function pushToServer(
  doc: LoroDoc,
  serverVersion: VersionVectorRecord,
  docName = 'default',
): Promise<VersionVectorRecord> {
  const serverVV = recordToVv(serverVersion);
  const updates = doc.export({ mode: 'update', from: serverVV });

  if (updates.length === 0) return serverVersion;

  const result = await (actions.sync as any).push({
    documentName: docName,
    updates: Array.from(updates),
  });

  if (result.error) throw result.error;
  return (result.data as { version: VersionVectorRecord }).version;
}

/**
 * Subscribes to local document changes and automatically pushes
 * them to the server after a debounce period.
 * Returns an unsubscribe function.
 */
export function subscribeAndAutoPush(
  doc: LoroDoc,
  docName: string,
  getServerVersion: () => VersionVectorRecord,
  setServerVersion: (v: VersionVectorRecord) => void,
  debounceMs = 300,
): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending = false;

  const sub = doc.subscribe(() => {
    pending = true;
    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => {
      if (!pending) return;
      pending = false;
      try {
        const newVersion = await pushToServer(
          doc,
          getServerVersion(),
          docName,
        );
        setServerVersion(newVersion);
      } catch (err) {
        console.error('Auto-push failed:', err);
      }
    }, debounceMs);
  });

  return () => {
    if (timer) clearTimeout(timer);
    sub();
  };
}
