import { defineAction, ActionError } from 'astro:actions';
import { z } from 'astro/zod';
import { getDbPath } from './server/config';
import { initDb, getOrCreateDocument } from './server/db';
import { sseBroadcast } from '../../../src/lib/sse-broadcast';
import {
  loadDoc,
  getMissingUpdates,
  getOplogVersion,
  applyUpdates,
  flushAndCompact,
} from './server/sync-engine';

let initialized = false;

function ensureInit(): void {
  if (!initialized) {
    initDb(getDbPath());
    initialized = true;
  }
}

export const sync = {
  pull: defineAction({
    input: z.object({
      documentName: z.string().default('default'),
      clientVersion: z.record(z.string(), z.number()).default({}),
    }),
    handler: async ({ documentName, clientVersion }) => {
      const t0 = performance.now();
      ensureInit();
      const doc = getOrCreateDocument(documentName);
      const loroDoc = loadDoc(doc.id, doc.snapshot ? new Uint8Array(doc.snapshot) : null);
      const vv = getOplogVersion(loroDoc);

      if (Object.keys(clientVersion).length === 0) {
        const snapshot = loroDoc.export({ mode: 'snapshot' });
        return {
          mode: 'full' as const,
          snapshot: Array.from(snapshot),
          version: vv,
          _debug: {
            serverMs: Math.round(performance.now() - t0),
            snapshotBytes: snapshot.length,
            docPeers: Object.keys(vv).length,
            mode: 'full',
            coldStart: doc.snapshot === null,
          },
        };
      }

      const missingBytes = getMissingUpdates(loroDoc, clientVersion);
      return {
        mode: 'delta' as const,
        updates: Array.from(missingBytes),
        version: vv,
        _debug: {
          serverMs: Math.round(performance.now() - t0),
          updateBytes: missingBytes.length,
          docPeers: Object.keys(vv).length,
          mode: 'delta',
          coldStart: false,
        },
      };
    },
  }),

  push: defineAction({
    input: z.object({
      documentName: z.string().default('default'),
      updates: z.array(z.number()),
    }),
    handler: async ({ documentName, updates }) => {
      const t0 = performance.now();
      ensureInit();
      const doc = getOrCreateDocument(documentName);
      const updateBytes = new Uint8Array(updates);

      loadDoc(doc.id, doc.snapshot ? new Uint8Array(doc.snapshot) : null);

      try {
        applyUpdates(doc.id, updateBytes);
      } catch {
        throw new ActionError({
          code: 'BAD_REQUEST',
          message: 'Invalid update data',
        });
      }

      const loroDoc = loadDoc(doc.id, doc.snapshot ? new Uint8Array(doc.snapshot) : null);
      flushAndCompact(doc.id);
      const vv = getOplogVersion(loroDoc);

      sseBroadcast.notify(documentName);

      return {
        version: vv,
        _debug: {
          serverMs: Math.round(performance.now() - t0),
          recvBytes: updateBytes.length,
          docPeers: Object.keys(vv).length,
          compacted: true,
        },
      };
    },
  }),
};
