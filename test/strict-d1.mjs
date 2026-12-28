import { DatabaseSync } from "node:sqlite";

function executeStatement(db, statement) {
  const read = /^\s*(SELECT|WITH|EXPLAIN)/i.test(statement.sql);
  if (read) {
    return { results: db.prepare(statement.sql).all(...statement.params) };
  }
  const info = db.prepare(statement.sql).run(...statement.params);
  return {
    meta: {
      changes: Number(info.changes),
      lastRowIdx: Number(info.lastInsertRowid),
    },
  };
}

class StrictStatement {
  constructor(db, sql) {
    this.db = db;
    this.sql = sql;
    this.params = [];
  }

  bind(...params) {
    this.params = params;
    return this;
  }

  async all() {
    return { results: this.db.prepare(this.sql).all(...this.params) };
  }

  async first() {
    const rows = this.db.prepare(this.sql).all(...this.params);
    return rows[0] ?? null;
  }

  async run() {
    return executeStatement(this.db, this);
  }
}

export class StrictD1 {
  constructor() {
    this.db = new DatabaseSync(":memory:");
    this.db.exec("PRAGMA foreign_keys = ON;");
  }

  applySchema(sql) {
    this.db.exec(sql);
  }

  prepare(sql) {
    return new StrictStatement(this.db, sql);
  }

  async batch(statements) {
    const prepared = statements.map((statement) => {
      if (!(statement instanceof StrictStatement)) {
        throw new Error("StrictD1.batch requires statements created by prepare().bind()");
      }
      return statement;
    });
    const results = [];
    this.db.exec("BEGIN");
    try {
      for (const statement of prepared) {
        results.push(executeStatement(this.db, statement));
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    return results;
  }

  close() {
    this.db.close();
  }
}