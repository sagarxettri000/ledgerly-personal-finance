import { requireUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { getProfile } from "@/server/services/users";
import { listNotifications, syncNotifications } from "@/server/services/notifications";
import { AppHeader } from "@/components/app-header";
import { ServiceWorkerRegister } from "@/components/service-worker";
import { todayIn } from "@/lib/dates";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const db = await getDb();
  await syncNotifications(db, user.userId, todayIn(user.timezone), user.baseCurrency);
  const [profile, notificationSummary] = await Promise.all([
    getProfile(db, user.userId),
    listNotifications(db, user.userId, 1),
  ]);
  const { unread } = notificationSummary;

  return (
    <div className="min-h-dvh bg-canvas pb-24 lg:pb-10">
      <ServiceWorkerRegister />
      <AppHeader
        displayName={profile?.fullName ?? user.displayName}
        email={user.email}
        unread={unread}
      />
      <main id="main" className="mx-auto w-full max-w-[1200px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        {children}
      </main>
    </div>
  );
}
