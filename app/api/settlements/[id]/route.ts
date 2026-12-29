import {
  ensureSchema,
  errorResponse,
  getPool,
  HttpError,
  requireUser,
} from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, { params }: Context) {
  try {
    const user = await requireUser(request);
    const { id } = await params;
    if (!/^\d+$/.test(id)) throw new HttpError(404, "Settlement not found.");
    await ensureSchema();
    const result = await getPool().query(
      "DELETE FROM settlements WHERE id = $1 AND user_id = $2",
      [id, user.id],
    );
    if (!result.rowCount) throw new HttpError(404, "Settlement not found.");
    return Response.json({ success: true });
  } catch (error) {
    return errorResponse(error);
  }
}
