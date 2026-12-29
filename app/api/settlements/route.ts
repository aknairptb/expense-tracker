import { validateSettlementInput } from "@/lib/core";
import {
  ensureSchema,
  errorResponse,
  getPool,
  HttpError,
  readJson,
  requireUser,
  rowToSettlement,
  type SettlementRow,
} from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    const validated = validateSettlementInput(await readJson(request));
    if (!validated.ok) throw new HttpError(400, validated.error);
    const settlement = validated.value;

    await ensureSchema();
    const result = await getPool().query<SettlementRow>(
      `INSERT INTO settlements (user_id, person, amount, direction, date)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id::text AS id, person, amount, direction, date, created_at`,
      [user.id, settlement.person, settlement.amount, settlement.direction, settlement.date],
    );
    return Response.json(rowToSettlement(result.rows[0]), { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
