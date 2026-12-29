import { supabaseConfig } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const { url, anonKey } = supabaseConfig();
  return Response.json(
    { supabaseUrl: url, supabaseAnonKey: anonKey, configured: Boolean(url && anonKey) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
