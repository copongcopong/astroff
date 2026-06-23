import { LoroDoc, type VersionVector } from 'loro-crdt';
import { getAllUpdates, purgeUpdates, saveSnapshot, saveUpdate } from './db';
import { vvToRecord, recordToVv } from './vv-utils';
import type { VersionVectorRecord } from '../types';

const docCache = new Map<number, LoroDoc>();

export function loadDoc(
  docId: number,
  snapshot: Uint8Array | null,
): LoroDoc {
  const cached = docCache.get(docId);
  if (cached) return cached;

  const doc = new LoroDoc();

  if (snapshot && snapshot.length > 0) {
    doc.import(snapshot);
  }

  const updates = getAllUpdates(docId);
  for (const update of updates) {
    doc.import(update);
  }

  docCache.set(docId, doc);
  return doc;
}

export function applyUpdates(docId: number, update: Uint8Array): void {
  const cached = docCache.get(docId);
  if (!cached) throw new Error(`Document ${docId} not loaded`);

  // Import first — if this throws, we don't persist bad data
  cached.import(update);
  saveUpdate(docId, update);
}

export function getMissingUpdates(
  doc: LoroDoc,
  clientVersion: VersionVectorRecord,
): Uint8Array {
  const vv = recordToVv(clientVersion);
  return doc.export({ mode: 'update', from: vv });
}

export function getOplogVersion(doc: LoroDoc): VersionVectorRecord {
  return vvToRecord(doc, doc.oplogVersion());
}

export function flushAndCompact(docId: number): void {
  const doc = docCache.get(docId);
  if (!doc) return;

  const snapshot = doc.export({ mode: 'snapshot' });
  const version = vvToRecord(doc, doc.oplogVersion());
  saveSnapshot(docId, snapshot, JSON.stringify(version));
  purgeUpdates(docId);
}
