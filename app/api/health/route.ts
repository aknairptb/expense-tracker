import { ensureSchema, errorResponse, getPool, supabaseConfig } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { url, anonKey } = supabaseConfig();
    await ensureSchema();
    await getPool().query("SELECT 1");
    return Response.json(
      {
        ok: true,
        database: "connected",
        supabaseConfigured: Boolean(url && anonKey),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
