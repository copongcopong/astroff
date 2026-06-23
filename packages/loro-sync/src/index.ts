import type { AstroIntegration } from 'astro';
import wasm from 'vite-plugin-wasm';
import topLevelAwait from 'vite-plugin-top-level-await';
import { setDbPath } from './server/config';

export interface LoroSyncOptions {
  dbPath?: string;
  documentName?: string;
}

export default function loroSync(opts: LoroSyncOptions = {}): AstroIntegration {
  const dbPath = opts.dbPath || './data/app.db';

  return {
    name: '@astroff/loro-sync',
    hooks: {
      'astro:config:setup': ({ updateConfig }) => {
        updateConfig({
          vite: {
            plugins: [wasm(), topLevelAwait()],
            optimizeDeps: {
              exclude: ['loro-crdt'],
            },
          },
        });

        if (dbPath) {
          setDbPath(dbPath);
        }
      },
      'astro:config:done': ({ injectTypes }) => {
        injectTypes({
          filename: 'loro-sync.d.ts',
          content: `declare module '@astroff/loro-sync/actions' {
  export const sync: {
    pull: import('astro:actions').ActionClient<
      { mode: 'full' | 'delta'; snapshot?: number[]; updates?: number[]; version: Record<string, number> },
      undefined,
      import('zod/v4').ZodObject<{
        documentName: import('zod/v4').ZodDefault<import('zod/v4').ZodString>;
        clientVersion: import('zod/v4').ZodDefault<import('zod/v4').ZodRecord<import('zod/v4').ZodString, import('zod/v4').ZodNumber>>;
      }>
    >;
    push: import('astro:actions').ActionClient<
      { version: Record<string, number> },
      undefined,
      import('zod/v4').ZodObject<{
        documentName: import('zod/v4').ZodDefault<import('zod/v4').ZodString>;
        updates: import('zod/v4').ZodArray<import('zod/v4').ZodNumber>;
      }>
    >;
  };
}

declare module '@astroff/loro-sync/client' {
  export function getPeerId(): string;
  export function initClientDoc(): import('loro-crdt').LoroDoc;
  export function pullFromServer(doc: import('loro-crdt').LoroDoc, docName?: string): Promise<Record<string, number>>;
  export function pushToServer(doc: import('loro-crdt').LoroDoc, serverVersion: Record<string, number>, docName?: string): Promise<Record<string, number>>;
  export function subscribeAndAutoPush(
    doc: import('loro-crdt').LoroDoc,
    docName: string,
    getServerVersion: () => Record<string, number>,
    setServerVersion: (v: Record<string, number>) => void,
    debounceMs?: number,
  ): () => void;
}
`,
        });
      },
    },
  };
}
