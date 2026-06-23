import { defineAction, ActionError } from 'astro:actions';
import { z } from 'astro/zod';
import { getDbPath } from './server/config';
import { initDb, getOrCreateDocument } from './server/db';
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
      ensureInit();
      const doc = getOrCreateDocument(documentName);
      const loroDoc = loadDoc(doc.id, doc.snapshot ? new Uint8Array(doc.snapshot) : null);

      if (Object.keys(clientVersion).length === 0) {
        return {
          mode: 'full' as const,
          snapshot: Array.from(loroDoc.export({ mode: 'snapshot' })),
          version: getOplogVersion(loroDoc),
        };
      }

      const missingBytes = getMissingUpdates(loroDoc, clientVersion);
      return {
        mode: 'delta' as const,
        updates: Array.from(missingBytes),
        version: getOplogVersion(loroDoc),
      };
    },
  }),

  push: defineAction({
    input: z.object({
      documentName: z.string().default('default'),
      updates: z.array(z.number()),
    }),
    handler: async ({ documentName, updates }) => {
      ensureInit();
      const doc = getOrCreateDocument(documentName);
      const updateBytes = new Uint8Array(updates);

      // Pre-load to ensure doc is in cache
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

      return { version: getOplogVersion(loroDoc) };
    },
  }),
};
