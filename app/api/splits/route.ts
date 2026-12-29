import { computeBalances, validateSplitInput } from "@/lib/core";
import {
  ensureSchema,
  errorResponse,
  getPool,
  HttpError,
  readJson,
  requireUser,
  rowToSettlement,
  rowToSplit,
  type SettlementRow,
  type SplitRow,
} from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    await ensureSchema();
    const pool = getPool();
    const [splitsResult, settlementsResult] = await Promise.all([
      pool.query<SplitRow>(
        `SELECT id::text AS id, title, total_amount, paid_by, participants, shares, date, expense_id, created_at
         FROM splits WHERE user_id = $1 ORDER BY date DESC, created_at DESC`,
        [user.id],
      ),
      pool.query<SettlementRow>(
        `SELECT id::text AS id, person, amount, direction, date, created_at
         FROM settlements WHERE user_id = $1 ORDER BY date DESC, created_at DESC`,
        [user.id],
      ),
    ]);
    const splits = splitsResult.rows.map(rowToSplit);
    const settlements = settlementsResult.rows.map(rowToSettlement);
    return Response.json(
      { splits, settlements, balances: computeBalances(splits, settlements) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    const validated = validateSplitInput(await readJson(request));
    if (!validated.ok) throw new HttpError(400, validated.error);
    const split = validated.value;

    await ensureSchema();
    const result = await getPool().query<SplitRow>(
      `INSERT INTO splits (user_id, title, total_amount, paid_by, participants, shares, date, expense_id)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8)
       RETURNING id::text AS id, title, total_amount, paid_by, participants, shares, date, expense_id, created_at`,
      [
        user.id,
        split.title,
        split.totalAmount,
        split.paidBy,
        JSON.stringify(split.participants),
        split.shares ? JSON.stringify(split.shares) : null,
        split.date,
        split.expenseId || null,
      ],
    );
    return Response.json(rowToSplit(result.rows[0]), { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
