/** DB path, set by the integration hook before any actions run. */
let dbPath = './data/app.db';

/** Max bytes for a full snapshot before switching to shallow snapshots. */
let maxSnapshotBytes = 1_000_000; // 1MB

export function setDbPath(p: string): void { dbPath = p; }
export function getDbPath(): string { return dbPath; }

export function setMaxSnapshotBytes(n: number): void { maxSnapshotBytes = n; }
export function getMaxSnapshotBytes(): number { return maxSnapshotBytes; }
