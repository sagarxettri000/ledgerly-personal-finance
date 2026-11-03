import type { Metadata } from "next";
import Link from "next/link";
import { Bell, CheckCheck } from "lucide-react";
import { requireUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { listNotifications, syncNotifications } from "@/server/services/notifications";
import { todayIn } from "@/lib/dates";
import { Button, Card, EmptyState, PageHeader } from "@/components/ui";
import { markNotificationsReadAction } from "@/server/actions/settings";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const user = await requireUser();
  const db = await getDb();
  await syncNotifications(db, user.userId, todayIn(user.timezone), user.baseCurrency);
  const { rows, unread } = await listNotifications(db, user.userId, 50);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow="Updates"
        title="Notifications"
        description="Bill reminders, budget warnings and goal milestones. Notifications are deduplicated so you never get the same alert twice."
        actions={
          unread > 0 ? (
            <form action={markNotificationsReadAction}>
              <Button type="submit" variant="secondary" size="sm">
                <CheckCheck size={15} aria-hidden="true" />
                Mark all read
              </Button>
            </form>
          ) : null
        }
      />

      {rows.length === 0 ? (
        <EmptyState
          icon={<Bell size={20} />}
          title="Nothing to report"
          description="When a bill is due, a budget nears its limit or a goal is reached, it will appear here."
        />
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-line">
            {rows.map((notification) => (
              <li key={notification.id}>
                <Link
                  href={notification.href ?? "/dashboard"}
                  className="flex gap-3 px-4 py-3.5 transition-colors hover:bg-canvas/60 sm:px-5"
                >
                  <span
                    className={`mt-1 h-2 w-2 shrink-0 rounded-full ${
                      notification.readAt ? "bg-line" : "bg-sky"
                    }`}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-semibold text-ink">{notification.title}</span>
                      {!notification.readAt ? (
                        <span className="rounded-full bg-sky-soft px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-navy">
                          New
                        </span>
                      ) : null}
                    </span>
                    <span className="mt-0.5 block text-[12px] leading-relaxed text-muted">
                      {notification.body}
                    </span>
                    <span className="mt-1 block text-[10.5px] text-faint">
                      {new Intl.DateTimeFormat("en-US", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      }).format(notification.createdAt)}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <p className="mt-4 text-[11px] leading-relaxed text-faint">
        In this build notifications are generated when you open the app, not by a background worker.
        A scheduled job can call the same generator without changing the data model.
      </p>
    </div>
  );
}
