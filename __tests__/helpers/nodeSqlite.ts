/**
 * テスト用：Node.js 標準の SQLite（node:sqlite）を、アプリの SqlExecutor の形でつなぐ。
 * アプリ本番の expo-sqlite と同じ SQLite エンジンなので、SQL の正しさを確かめられる。
 */
import type { SqlExecutor } from '../../src/data/db/SqlDatabase';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');

export function createNodeSqlite(path = ':memory:'): SqlExecutor & { close(): void } {
  const db = new DatabaseSync(path);
  let depth = 0;
  return {
    async execAsync(sql) {
      db.exec(sql);
    },
    async runAsync(sql, params) {
      const r = db.prepare(sql).run(...params);
      return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
    },
    async getAllAsync<T>(sql: string, params: (string | number | null)[]) {
      return db.prepare(sql).all(...params) as T[];
    },
    async getFirstAsync<T>(sql: string, params: (string | number | null)[]) {
      return (db.prepare(sql).get(...params) as T | undefined) ?? null;
    },
    async withTransactionAsync(task) {
      // expo-sqlite と同じく、入れ子にせず1つのトランザクションにまとめる
      if (depth > 0) return task();
      depth++;
      db.exec('BEGIN');
      try {
        await task();
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      } finally {
        depth--;
      }
    },
    close: () => db.close(),
  };
}
