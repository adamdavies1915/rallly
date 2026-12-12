import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export const randomToken = () => randomBytes(32).toString('base64url');
export const hash = (s: string) => createHash('sha256').update(s).digest('base64url');

// All stored payloads, including Google refresh tokens, are authenticated-encrypted.
// Token lookup keys are SHA-256 digests, never raw bearer tokens.
export class Store {
  db: DatabaseSync;
  key: Buffer;
  constructor(path: string, key: string) {
    this.key = Buffer.from(key, 'base64');
    if (this.key.length !== 32) throw new Error('STATE_ENCRYPTION_KEY must encode 32 bytes');
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS state (id TEXT PRIMARY KEY, value TEXT NOT NULL, expires INTEGER NOT NULL)');
  }
  put(id: string, value: unknown, ttl = 86400 * 365) {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(id));
    const body = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
    const encrypted = Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
    this.db.prepare('INSERT OR REPLACE INTO state VALUES (?, ?, ?)').run(id, encrypted, Date.now() + ttl * 1000);
  }
  get<T>(id: string): T | undefined {
    const row = this.db.prepare('SELECT value, expires FROM state WHERE id = ?').get(id);
    if (!row || Number(row.expires) <= Date.now()) { this.delete(id); return; }
    const bytes = Buffer.from(String(row.value), 'base64');
    const decipher = createDecipheriv('aes-256-gcm', this.key, bytes.subarray(0, 12));
    decipher.setAAD(Buffer.from(id)); decipher.setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString());
  }
  take<T>(id: string): T | undefined {
    // Synchronous SQLite operations cannot interleave within this single process.
    const value = this.get<T>(id); this.delete(id); return value;
  }
  delete(id: string) { this.db.prepare('DELETE FROM state WHERE id = ?').run(id); }
  prune() { this.db.prepare('DELETE FROM state WHERE expires <= ?').run(Date.now()); }
}
