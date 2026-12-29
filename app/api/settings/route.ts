import { validateSettingsInput } from "@/lib/core";
import {
  ensureSchema,
  errorResponse,
  getPool,
  HttpError,
  readJson,
  requireUser,
  rowsToSettings,
} from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    await ensureSchema();
    const result = await getPool().query<{ key: string; value: string }>(
      "SELECT key, value FROM settings WHERE user_id = $1",
      [user.id],
    );
    return Response.json(rowsToSettings(result.rows), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PUT(request: Request) {
  try {
    const user = await requireUser(request);
    const validated = validateSettingsInput(await readJson(request));
    if (!validated.ok) throw new HttpError(400, validated.error);

    await ensureSchema();
    const pool = getPool();
    if (validated.value.budget !== undefined) {
      await pool.query(
        `INSERT INTO settings (user_id, key, value) VALUES ($1, 'budget', $2)
         ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value`,
        [user.id, String(validated.value.budget)],
      );
    }
    if (validated.value.splitPeople !== undefined) {
      await pool.query(
        `INSERT INTO settings (user_id, key, value) VALUES ($1, 'splitPeople', $2)
         ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value`,
        [user.id, JSON.stringify(validated.value.splitPeople)],
      );
    }
    if (validated.value.currency !== undefined) {
      await pool.query(
        `INSERT INTO settings (user_id, key, value) VALUES ($1, 'currency', $2)
         ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value`,
        [user.id, validated.value.currency],
      );
    }

    const result = await pool.query<{ key: string; value: string }>(
      "SELECT key, value FROM settings WHERE user_id = $1",
      [user.id],
    );
    return Response.json(rowsToSettings(result.rows));
  } catch (error) {
    return errorResponse(error);
  }
}
