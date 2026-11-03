import { getDb, queryOne } from "@/server/db/client";
import { sql } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    const row = await queryOne<{ ok: number }>(await getDb(), sql`select 1 as ok`);
    return Response.json(
      row?.ok === 1
        ? {
            status: "ok",
            database: "reachable",
            timestamp: new Date().toISOString(),
          }
        : {
            status: "degraded",
            database: "unreachable",
            timestamp: new Date().toISOString(),
          },
      {
        status: row?.ok === 1 ? 200 : 503,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch {
    return Response.json(
      { status: "error", database: "unreachable", timestamp: new Date().toISOString() },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
