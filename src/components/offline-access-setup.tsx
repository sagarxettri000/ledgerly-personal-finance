"use client";

import { useEffect, useState } from "react";
import { Alert, Button, Field, Input } from "@/components/ui";
import { clearOfflineVault, hasOfflineVault, loadOfflineVault, saveOfflineVault } from "@/lib/offline-vault";

interface OfflineData {
  userId: string;
  pending: OfflineEntry[];
}

interface OfflineEntry {
  idempotencyKey: string;
  [key: string]: unknown;
}

export function OfflineAccessSetup() {
  const [passphrase, setPassphrase] = useState("");
  const [confirmPassphrase, setConfirmPassphrase] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [hasData, setHasData] = useState(false);

  useEffect(() => {
    void hasOfflineVault().then(setHasData).catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : "Could not check device storage.");
    });
  }, []);

  async function setup() {
    setError("");
    setMessage("");
    if (passphrase.length < 10) {
      setError("Use a passphrase with at least 10 characters.");
      return;
    }
    if (passphrase !== confirmPassphrase) {
      setError("The passphrases do not match.");
      return;
    }

    setBusy(true);
    try {
      const response = await fetch("/api/offline/snapshot", { cache: "no-store" });
      const payload = (await response.json()) as Record<string, unknown>;
      if (!response.ok) throw new Error(typeof payload.error === "string" ? payload.error : "Could not prepare offline data.");

      let pending: OfflineEntry[] = [];
      if (await hasOfflineVault()) {
        const existing = await loadOfflineVault<OfflineData>(passphrase);
        if (existing.userId !== payload.userId) {
          throw new Error("This device has offline data for another account. Sync or remove that data before switching accounts.");
        }
        pending = existing.pending;
      }

      await saveOfflineVault(passphrase, { ...payload, pending });
      setHasData(true);
      setMessage(`Encrypted offline data is ready on this device. ${pending.length} pending transaction${pending.length === 1 ? "" : "s"} kept.`);
      setPassphrase("");
      setConfirmPassphrase("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not prepare encrypted offline data.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm("Permanently remove this device's encrypted snapshot and any unsynced transactions? This cannot be undone.")) return;
    setError("");
    setMessage("");
    setBusy(true);
    try {
      await clearOfflineVault();
      setHasData(false);
      setMessage("Encrypted offline data and queued entries were removed from this device.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not remove offline data.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl border border-line p-4">
      <h3 className="text-[13px] font-bold text-ink">Offline access on this device</h3>
      <p className="mt-1 text-[12px] leading-relaxed text-muted">
        Download a recent account snapshot encrypted with a device-only passphrase. Record basic
        income and expenses using existing base-currency accounts offline; queued entries sync when you reconnect and sign in.
      </p>
      <p className="mt-2 text-[11px] leading-relaxed text-muted">
        Offline entries are limited to existing accounts and categories. Transfers, receipts and
        exchange-rate conversions require internet. Keep your passphrase safe: Ledgerly cannot
        recover it.
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="Device passphrase" htmlFor="offline-passphrase">
          <Input
            id="offline-passphrase"
            type="password"
            autoComplete="new-password"
            minLength={10}
            value={passphrase}
            onChange={(event) => setPassphrase(event.target.value)}
          />
        </Field>
        <Field label="Confirm passphrase" htmlFor="offline-passphrase-confirm">
          <Input
            id="offline-passphrase-confirm"
            type="password"
            autoComplete="new-password"
            minLength={10}
            value={confirmPassphrase}
            onChange={(event) => setConfirmPassphrase(event.target.value)}
          />
        </Field>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button type="button" size="sm" disabled={busy} onClick={() => void setup()}>
          {busy ? "Preparing…" : "Encrypt / refresh offline data"}
        </Button>
        <a className="text-[12px] font-semibold text-sky underline" href="/offline.html">
          Open offline ledger
        </a>
        {hasData ? (
          <Button type="button" size="sm" variant="danger" disabled={busy} onClick={() => void remove()}>
            Remove device data
          </Button>
        ) : null}
      </div>
      {error ? <div className="mt-3"><Alert tone="danger">{error}</Alert></div> : null}
      {message ? <div className="mt-3"><Alert tone="success">{message}</Alert></div> : null}
    </div>
  );
}
