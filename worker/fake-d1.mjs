// Een D1-database zoals de Worker ze ziet, maar in het geheugen: de ingebouwde SQLite van Node
// (node:sqlite) met het echte schema.sql. Voor worker/test.mjs en src/app/scripts/check-phone.mjs.
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const SCHEMA = readFileSync(new URL("./schema.sql", import.meta.url), "utf8");

/** Een D1-database zoals de Worker ze ziet, maar in het geheugen. */
export function fakeD1() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(SCHEMA);
  const statement = (sql, args = []) => ({
    bind: (...values) => statement(sql, values),
    async first(column) {
      const row = sqlite.prepare(sql).get(...args);
      if (!row) return null;
      return column ? row[column] : { ...row };
    },
    async all() {
      return { results: sqlite.prepare(sql).all(...args).map((row) => ({ ...row })) };
    },
    async run() {
      const result = sqlite.prepare(sql).run(...args);
      return { meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
    },
    runNow() {
      return sqlite.prepare(sql).run(...args);
    },
  });
  return {
    sqlite,
    prepare: (sql) => statement(sql),
    // D1 voert een batch uit als één transactie.
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const out = statements.map((item) => item.runNow());
        sqlite.exec("COMMIT");
        return out;
      } catch (err) {
        sqlite.exec("ROLLBACK");
        throw err;
      }
    },
  };
}
