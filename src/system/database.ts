import { Pool } from "pg";

const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      connectionTimeoutMillis: 2500,
      max: 5,
      idleTimeoutMillis: 30_000,
    })
  : null;

export function getDatabasePool(): Pool {
  if (!pool) throw new Error("database_not_configured");
  return pool;
}

export async function checkDatabase(): Promise<{
  status: "ok" | "not_configured" | "error";
  detail?: string;
}> {
  if (!pool) return { status: "not_configured", detail: "DATABASE_URL is not set" };
  try {
    const result = await pool.query("SELECT 1 AS healthy");
    return result.rows[0]?.healthy === 1
      ? { status: "ok" }
      : { status: "error", detail: "Unexpected database response" };
  } catch {
    return { status: "error", detail: "PostgreSQL connection failed" };
  }
}

export async function closeDatabase(): Promise<void> {
  if (pool) await pool.end();
}
