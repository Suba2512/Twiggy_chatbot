import initSqlJs, { Database, SqlValue } from "sql.js";
import fs from "fs";
import path from "path";
import { CONFIG } from "../config.js";

let dbInstance: Database | null = null;
let inTransaction = false;

/**
 * Initializes SQLite (via pure-JS sql.js so it works on any OS/Node version
 * without native C++ build issues). Loads existing DB file if present,
 * otherwise creates a new one and runs schema.sql.
 */
export async function getDb(): Promise<Database> {
  if (dbInstance) return dbInstance;

  const SQL = await initSqlJs();
  const dir = path.dirname(CONFIG.dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  if (fs.existsSync(CONFIG.dbPath)) {
    const fileBuffer = fs.readFileSync(CONFIG.dbPath);
    dbInstance = new SQL.Database(fileBuffer);
  } else {
    dbInstance = new SQL.Database();
  }

  // Always enforce foreign keys & ensure schema exists
  dbInstance.run("PRAGMA foreign_keys = ON;");
  const schemaPath = path.resolve(process.cwd(), "src", "db", "schema.sql");
  const schemaSql = fs.readFileSync(schemaPath, "utf8");
  dbInstance.exec(schemaSql);

  // Lightweight migration for existing DB files created before high_value_approved_at existed
  const colsStmt = dbInstance.prepare("PRAGMA table_info(order_confirmations);");
  const colNames: string[] = [];
  while (colsStmt.step()) {
    const row = colsStmt.getAsObject() as { name?: string };
    if (row.name) colNames.push(row.name);
  }
  colsStmt.free();
  if (!colNames.includes("high_value_approved_at")) {
    dbInstance.run("ALTER TABLE order_confirmations ADD COLUMN high_value_approved_at TEXT;");
  }

  persistDb();

  return dbInstance;
}

/**
 * Writes the in-memory SQLite database buffer back to disk.
 */
export function persistDb(): void {
  if (!dbInstance || inTransaction) return;
  const data = dbInstance.export();
  const buffer = Buffer.from(data);
  const dir = path.dirname(CONFIG.dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(CONFIG.dbPath, buffer);
}

/**
 * Runs a SELECT query and returns all matching rows as typed JS objects.
 */
export async function queryAll<T = Record<string, unknown>>(
  sql: string,
  params: SqlValue[] = []
): Promise<T[]> {
  const db = await getDb();
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    return rows;
  } finally {
    stmt.free();
  }
}

/**
 * Runs a SELECT query and returns the first row or null.
 */
export async function queryOne<T = Record<string, unknown>>(
  sql: string,
  params: SqlValue[] = []
): Promise<T | null> {
  const rows = await queryAll<T>(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

/**
 * Runs an INSERT / UPDATE / DELETE statement and persists the DB to disk.
 */
export async function execute(
  sql: string,
  params: SqlValue[] = []
): Promise<void> {
  const db = await getDb();
  db.run(sql, params);
  persistDb();
}

/**
 * Runs multiple DB operations inside a single atomic transaction.
 */
export async function withTransaction<T>(fn: () => Promise<T>): Promise<T> {
  const db = await getDb();
  inTransaction = true;
  db.run("BEGIN TRANSACTION;");
  try {
    const result = await fn();
    db.run("COMMIT;");
    inTransaction = false;
    persistDb();
    return result;
  } catch (err) {
    try {
      db.run("ROLLBACK;");
    } catch {
      // ignore rollback error if already aborted
    }
    inTransaction = false;
    throw err;
  }
}

/**
 * Utility for tests to reset the database to a fresh isolated file.
 */
export function resetDbInstanceForTests(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}
