import fs from "node:fs/promises";
import { getCurrentUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { getAttachment } from "@/server/services/attachments";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });

  const { id } = await params;
  const attachment = await getAttachment(await getDb(), user.userId, id);
  if (!attachment) return new Response("Not found", { status: 404 });

  try {
    const buffer = await fs.readFile(attachment.path);
    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": attachment.mimeType,
        "Content-Disposition": `inline; filename="${encodeURIComponent(attachment.originalName)}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        // Sandbox untrusted documents even if a MIME type is misreported.
        "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      },
    });
  } catch {
    return new Response("File is no longer available", { status: 410 });
  }
}
