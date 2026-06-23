import { VersionVector } from 'loro-crdt';
import type { VersionVectorRecord } from '../types';

/**
 * Convert a Loro VersionVector (WASM class) to a plain Record<string, number>.
 * Uses vvToFrontiers since VersionVector has no entries() iterator.
 */
export function vvToRecord(
  doc: { vvToFrontiers(vv: VersionVector): { peer: string; counter: number }[] },
  vv: VersionVector,
): VersionVectorRecord {
  const frontiers = doc.vvToFrontiers(vv);
  const record: VersionVectorRecord = {};
  for (const { peer, counter } of frontiers) {
    record[peer] = counter;
  }
  return record;
}

/**
 * Convert a plain Record<string, number> to a Loro VersionVector.
 */
export function recordToVv(record: VersionVectorRecord): VersionVector {
  const map = new Map<string, number>();
  for (const [peer, counter] of Object.entries(record)) {
    map.set(peer, counter);
  }
  return new VersionVector(map as Map<`${number}`, number>);
}
