import { validateExpenseInput } from "@/lib/core";
import {
  ensureSchema,
  errorResponse,
  getPool,
  HttpError,
  readJson,
  requireUser,
  rowToExpense,
  type ExpenseRow,
} from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    await ensureSchema();
    const result = await getPool().query<ExpenseRow>(
      "SELECT id, amount, category, date, description, payment, recurring, created_at FROM expenses WHERE user_id = $1 ORDER BY date DESC, created_at DESC",
      [user.id],
    );
    return Response.json(result.rows.map(rowToExpense), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    const validated = validateExpenseInput(await readJson(request));
    if (!validated.ok) throw new HttpError(400, validated.error);
    const expense = validated.value;
    const id = expense.id || crypto.randomUUID();

    await ensureSchema();
    const result = await getPool().query<ExpenseRow>(
      `INSERT INTO expenses (id, amount, category, date, description, payment, recurring, created_at, user_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, amount, category, date, description, payment, recurring, created_at`,
      [
        id,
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
    return Response.json(rowToExpense(result.rows[0]), { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireUser(request);
    await ensureSchema();
    const result = await getPool().query("DELETE FROM expenses WHERE user_id = $1", [user.id]);
    return Response.json({ success: true, deleted: result.rowCount || 0 });
  } catch (error) {
    return errorResponse(error);
  }
}
