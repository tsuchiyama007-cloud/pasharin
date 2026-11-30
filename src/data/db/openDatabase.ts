/** スマホアプリ版：端末内の SQLite（pasharin.db）を開く */
import { openDatabaseAsync } from 'expo-sqlite';

import type { AppDatabase } from './AppDatabase';
import { SqlDatabase, type SqlExecutor } from './SqlDatabase';

export const DATABASE_NAME = 'pasharin.db';

export async function openAppDatabase(): Promise<AppDatabase> {
  const db = await openDatabaseAsync(DATABASE_NAME);
  const executor: SqlExecutor = {
    execAsync: (sql) => db.execAsync(sql),
    runAsync: (sql, params) => db.runAsync(sql, params),
    getAllAsync: (sql, params) => db.getAllAsync(sql, params),
    getFirstAsync: (sql, params) => db.getFirstAsync(sql, params),
    withTransactionAsync: (task) => db.withTransactionAsync(task),
  };
  return SqlDatabase.open(executor);
}
