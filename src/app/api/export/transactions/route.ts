import { getCurrentUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { exportTransactionsCsv } from "@/server/services/csv";
import { todayIn } from "@/lib/dates";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) {
    return new Response("Unauthorized", { status: 401, headers: { "Cache-Control": "no-store" } });
  }

  const { csv, count } = await exportTransactionsCsv(await getDb(), user.userId);
  const filename = `ledgerly-transactions-${todayIn(user.timezone)}.csv`;

  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store, private",
      "X-Content-Type-Options": "nosniff",
      "X-Exported-Rows": String(count),
    },
  });
}
