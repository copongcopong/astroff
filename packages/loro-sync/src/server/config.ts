/** DB path, set by the integration hook before any actions run. */
let dbPath = './data/app.db';

export function setDbPath(p: string): void {
  dbPath = p;
}

export function getDbPath(): string {
  return dbPath;
}
