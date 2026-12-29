import type { PoolClient } from "pg";
import { validateExpenseInput, type ExpenseInput } from "@/lib/core";
import {
  ensureSchema,
  errorResponse,
  getPool,
  HttpError,
  readJson,
  requireUser,
} from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let client: PoolClient | undefined;
  let transactionStarted = false;

  try {
    const user = await requireUser(request);
    const body = (await readJson(request)) as { expenses?: unknown };
    if (!Array.isArray(body.expenses)) {
      throw new HttpError(400, "Expected an expenses array.");
    }
    if (body.expenses.length > 5_000) {
      throw new HttpError(400, "Import is limited to 5,000 expenses at a time.");
    }

    const valid: ExpenseInput[] = [];
    let skipped = 0;
    for (const item of body.expenses) {
      const validated = validateExpenseInput(item, { requireId: true });
      if (validated.ok) valid.push(validated.value);
      else skipped += 1;
    }

    await ensureSchema();
    client = await getPool().connect();
    await client.query("BEGIN");
    transactionStarted = true;

    let imported = 0;
    for (const expense of valid) {
      const result = await client.query(
        `INSERT INTO expenses (id, amount, category, date, description, payment, recurring, created_at, user_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (id) DO NOTHING`,
        [
          expense.id,
          expense.amount,
          expense.category,
          expense.date,
          expense.description,
          expense.payment,
          expense.recurring ? 1 : 0,
          expense.createdAt,
          user.id,
        ],
      );
      imported += result.rowCount || 0;
    }

    await client.query("COMMIT");
    transactionStarted = false;
    return Response.json({
      success: true,
      imported,
      skipped: skipped + (valid.length - imported),
    });
  } catch (error) {
    if (client && transactionStarted) {
      await client.query("ROLLBACK").catch(() => undefined);
    }
    return errorResponse(error);
  } finally {
    client?.release();
  }
}
