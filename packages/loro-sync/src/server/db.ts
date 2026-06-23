import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

let db: Database.Database | null = null;
let dbPath: string | null = null;

export function initDb(_dbPath: string): void {
  if (db && dbPath === _dbPath) return;

  if (db) {
    db.close();
    db = null;
  }

  const dir = path.dirname(_dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  db = new Database(_dbPath);
  dbPath = _dbPath;
  db.pragma('journal_mode = WAL');

  db.exec(`
    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      snapshot BLOB,
      version_json TEXT NOT NULL DEFAULT '{}'
    );

    CREATE TABLE IF NOT EXISTS updates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      data BLOB NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_updates_document_id ON updates(document_id);
  `);
}

export function getDb(): Database.Database {
  if (!db) throw new Error('DB not initialized. Call initDb() first.');
  return db;
}

export interface DocumentRow {
  id: number;
  snapshot: Buffer | null;
  version_json: string;
}

export function getOrCreateDocument(name: string): DocumentRow {
  const database = getDb();

  let row = database
    .prepare('SELECT id, snapshot, version_json FROM documents WHERE name = ?')
    .get(name) as DocumentRow | undefined;

  if (!row) {
    const info = database
      .prepare('INSERT INTO documents (name) VALUES (?)')
      .run(name);
    row = {
      id: Number(info.lastInsertRowid),
      snapshot: null,
      version_json: '{}',
    };
  }

  return row;
}

export function saveSnapshot(
  docId: number,
  snapshot: Uint8Array,
  versionJson: string,
): void {
  getDb()
    .prepare('UPDATE documents SET snapshot = ?, version_json = ? WHERE id = ?')
    .run(Buffer.from(snapshot), versionJson, docId);
}

export function saveUpdate(docId: number, data: Uint8Array): void {
  getDb()
    .prepare('INSERT INTO updates (document_id, data) VALUES (?, ?)')
    .run(docId, Buffer.from(data));
}

export function getAllUpdates(docId: number): Uint8Array[] {
  const rows = getDb()
    .prepare('SELECT data FROM updates WHERE document_id = ? ORDER BY id ASC')
    .all(docId) as { data: Buffer }[];

  return rows.map((r) => new Uint8Array(r.data));
}

export function purgeUpdates(docId: number): void {
  getDb()
    .prepare('DELETE FROM updates WHERE document_id = ?')
    .run(docId);
}
