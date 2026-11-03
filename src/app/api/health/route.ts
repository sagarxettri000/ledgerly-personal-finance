import { getSqlite } from "@/server/db/client";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    const sqlite = getSqlite();
    const row = sqlite.prepare("select 1 as ok").get() as { ok: number } | undefined;
    return Response.json(
      {
        status: row?.ok === 1 ? "ok" : "degraded",
        database: row?.ok === 1 ? "reachable" : "unreachable",
        timestamp: new Date().toISOString(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json(
      { status: "error", database: "unreachable", timestamp: new Date().toISOString() },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
