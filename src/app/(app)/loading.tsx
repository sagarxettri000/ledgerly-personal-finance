export default function AppLoading() {
  return (
    <div className="space-y-5" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading your financial overview…</span>
      <div className="h-9 w-56 animate-pulse rounded-xl bg-line/70" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="h-32 animate-pulse rounded-card bg-white/70" />
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="h-80 animate-pulse rounded-card bg-white/70 lg:col-span-2" />
        <div className="h-80 animate-pulse rounded-card bg-white/70" />
      </div>
    </div>
  );
}
