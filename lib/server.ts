import { createClient } from "@supabase/supabase-js";
import { Pool } from "pg";
import { DEFAULT_SETTINGS, type Expense, type Settings } from "./core";

export function supabaseConfig() {
  return {
    url:
      process.env.NEXT_PUBLIC_SUPABASE_URL ||
      process.env.SUPABASE_URL ||
      process.env.VITE_SUPABASE_URL ||
      "",
    anonKey:
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      process.env.SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      "",
  };
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

declare global {
  // eslint-disable-next-line no-var
  var __chilavPool: Pool | undefined;
  // eslint-disable-next-line no-var
  var __chilavSchemaReady: Promise<void> | undefined;
}

export function getPool(): Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new HttpError(503, "DATABASE_URL is not configured.");
  }

  if (!global.__chilavPool) {
    const isLocal = /localhost|127\.0\.0\.1/.test(connectionString);
    global.__chilavPool = new Pool({
      connectionString,
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      ssl: isLocal ? undefined : { rejectUnauthorized: false },
    });
  }
  return global.__chilavPool;
}

export async function ensureSchema(): Promise<void> {
  if (!global.__chilavSchemaReady) {
    global.__chilavSchemaReady = (async () => {
      const pool = getPool();
      await pool.query(`
        CREATE TABLE IF NOT EXISTS expenses (
          id VARCHAR(255) PRIMARY KEY,
          amount DECIMAL(10, 2) NOT NULL,
          category VARCHAR(255) NOT NULL,
          date VARCHAR(255) NOT NULL,
          description TEXT,
          payment VARCHAR(255),
          recurring INTEGER DEFAULT 0,
          created_at VARCHAR(255) NOT NULL,
          user_id VARCHAR(255) NOT NULL DEFAULT 'default'
        )
      `);
      await pool.query(
        "ALTER TABLE expenses ADD COLUMN IF NOT EXISTS user_id VARCHAR(255) NOT NULL DEFAULT 'default'",
      );
      await pool.query(`
        CREATE TABLE IF NOT EXISTS settings (
          user_id VARCHAR(255) NOT NULL,
          key VARCHAR(255) NOT NULL,
          value VARCHAR(255) NOT NULL,
          PRIMARY KEY (user_id, key)
        )
      `);
      await pool.query(
        "CREATE INDEX IF NOT EXISTS expenses_user_date_idx ON expenses (user_id, date DESC, created_at DESC)",
      );
    })().catch((error) => {
      global.__chilavSchemaReady = undefined;
      throw error;
    });
  }
  return global.__chilavSchemaReady;
}

export async function requireUser(request: Request): Promise<{ id: string; email?: string }> {
  const authorization = request.headers.get("authorization") || "";
  if (!authorization.startsWith("Bearer ")) {
    throw new HttpError(401, "Missing or invalid Authorization header.");
  }

  const { url, anonKey } = supabaseConfig();
  if (!url || !anonKey) {
    throw new HttpError(503, "Supabase is not configured.");
  }

  const supabase = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const token = authorization.slice("Bearer ".length);
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser(token);

  if (error || !user) {
    throw new HttpError(401, "Invalid or expired token.");
  }
  return { id: user.id, email: user.email };
}

export function errorResponse(error: unknown): Response {
  if (error instanceof HttpError) {
    return Response.json({ error: error.message }, { status: error.status });
  }
  console.error(error);
  return Response.json({ error: "Something went wrong. Please try again." }, { status: 500 });
}

export interface ExpenseRow {
  id: string;
  amount: string;
  category: string;
  date: string;
  description: string | null;
  payment: string | null;
  recurring: number | boolean | null;
  created_at: string;
}

export function rowToExpense(row: ExpenseRow): Expense {
  return {
    id: row.id,
    amount: Number(row.amount),
    category: row.category,
    date: row.date,
    description: row.description || row.category,
    payment: row.payment || "",
    recurring: row.recurring === true || row.recurring === 1,
    createdAt: row.created_at,
  };
}

export function rowsToSettings(rows: Array<{ key: string; value: string }>): Settings {
  const settings = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    if (row.key === "budget") settings.budget = Number(row.value) || 0;
    if (row.key === "currency") settings.currency = row.value || DEFAULT_SETTINGS.currency;
  }
  return settings;
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new HttpError(400, "Request body must be valid JSON.");
  }
}
