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

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    const user = await requireUser(request);
    const { id } = await params;
    const validated = validateExpenseInput(await readJson(request));
    if (!validated.ok) throw new HttpError(400, validated.error);
    const expense = validated.value;

    await ensureSchema();
    const result = await getPool().query<ExpenseRow>(
      `UPDATE expenses
       SET amount = $1, category = $2, date = $3, description = $4, payment = $5, recurring = $6
       WHERE id = $7 AND user_id = $8
       RETURNING id, amount, category, date, description, payment, recurring, created_at`,
      [
        expense.amount,
        expense.category,
        expense.date,
        expense.description,
        expense.payment,
        expense.recurring ? 1 : 0,
        id,
        user.id,
      ],
    );
    if (!result.rows[0]) throw new HttpError(404, "Expense not found.");
    return Response.json(rowToExpense(result.rows[0]));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const user = await requireUser(request);
    const { id } = await params;
    await ensureSchema();
    const result = await getPool().query(
      "DELETE FROM expenses WHERE id = $1 AND user_id = $2",
      [id, user.id],
    );
    if (!result.rowCount) throw new HttpError(404, "Expense not found.");
    return Response.json({ success: true });
  } catch (error) {
    return errorResponse(error);
  }
}
