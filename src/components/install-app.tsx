"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Download, Smartphone } from "lucide-react";
import { Button } from "@/components/ui";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export function InstallApp({ compact = false }: { compact?: boolean }) {
  const promptRef = useRef<InstallPromptEvent | null>(null);
  const [canPrompt, setCanPrompt] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      ("standalone" in navigator && navigator.standalone === true);
    setInstalled(standalone);

    const onPrompt = (event: Event) => {
      event.preventDefault();
      promptRef.current = event as InstallPromptEvent;
      setCanPrompt(true);
    };
    const onInstalled = () => {
      promptRef.current = null;
      setCanPrompt(false);
      setInstalled(true);
      setShowInstructions(false);
      setMessage("Ledgerly is installed on this device.");
    };

    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  async function install() {
    const prompt = promptRef.current;
    if (!prompt) {
      setShowInstructions((visible) => !visible);
      setMessage("");
      return;
    }

    await prompt.prompt();
    const choice = await prompt.userChoice;
    promptRef.current = null;
    setCanPrompt(false);
    if (choice.outcome === "accepted") {
      setInstalled(true);
      setMessage("Ledgerly is installed on this device.");
    } else {
      setMessage("Installation was cancelled. You can install Ledgerly later from this button.");
    }
  }

  return (
    <div className={compact ? "max-w-xl" : "rounded-2xl border border-line bg-canvas/60 p-4"}>
      {!compact ? (
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-soft text-navy">
            <Smartphone size={19} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-[13px] font-bold text-ink">Install Ledgerly on this device</h3>
            <p className="mt-1 text-[12px] leading-relaxed text-muted">
              Add Ledgerly to your home screen for an app-like experience. The app shell opens
              offline. Set up encrypted offline access in Settings to queue supported transactions.
            </p>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="mt-3"
              onClick={install}
              disabled={installed}
            >
              {installed ? <Check size={15} aria-hidden="true" /> : <Download size={15} aria-hidden="true" />}
              {installed ? "Installed" : canPrompt ? "Install Ledgerly" : "Install or get instructions"}
            </Button>
            <a
              href="https://github.com/sagarxettri000/ledgerly-personal-finance/actions/workflows/android-apk.yml"
              target="_blank"
              rel="noreferrer"
              className="ml-3 inline-flex h-9 items-center text-[12px] font-semibold text-sky underline"
            >
              Get Android APK
            </a>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-start gap-3 rounded-2xl border border-white/25 bg-white/10 p-4 text-white sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-[15px] font-bold">Take Ledgerly with you</h2>
            <p className="mt-1 text-[12px] leading-relaxed text-white/80">
              Install on your phone for an app-like home-screen shortcut. The app shell opens
              offline. Set up encrypted offline access to queue supported transactions.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="shrink-0 border-transparent bg-white text-ink hover:bg-white/90"
            onClick={install}
            disabled={installed}
          >
            {installed ? <Check size={15} aria-hidden="true" /> : <Download size={15} aria-hidden="true" />}
            {installed ? "Installed" : canPrompt ? "Install app" : "Install"}
          </Button>
          <a
            href="https://github.com/sagarxettri000/ledgerly-personal-finance/actions/workflows/android-apk.yml"
            target="_blank"
            rel="noreferrer"
            className="text-[12px] font-semibold text-white underline"
          >
            Get Android APK
          </a>
        </div>
      )}
      {showInstructions ? (
        <div className="mt-3 rounded-xl bg-white p-3 text-[12px] leading-relaxed text-muted" role="status">
          <p className="font-semibold text-ink">Install from your browser</p>
          <p className="mt-1">
            Android: open the browser menu and choose <strong>Install app</strong> or{" "}
            <strong>Add to Home screen</strong>. iPhone/iPad: in Safari tap <strong>Share</strong>,
            then <strong>Add to Home Screen</strong>.
          </p>
        </div>
      ) : null}
      {message ? (
        <p className="mt-2 text-[12px] text-muted" role="status" aria-live="polite">
          {message}
        </p>
      ) : null}
    </div>
  );
}
